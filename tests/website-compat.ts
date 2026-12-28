import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { isPg, openDatabase, openPg, type PgDatabase, q, runInDb } from '../src/server/db'
import { pgPubSub } from '../src/server/lib/pg-pubsub'
import { syncSchema } from '../src/server/schema'
import { seedReference } from '../src/server/seed'
import { createSession, loadUser } from '../src/server/auth'
import { setLocalStorageRootForTests } from '../src/server/integrations/storage'
import { buildApp, COOKIE } from '../src/server/app'

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bw-website-compat-'))
const dbPath = path.join(tmpDir, 'betterway-compat.db')
const uploadsDir = path.join(tmpDir, 'uploads')
fs.mkdirSync(uploadsDir, { recursive: true })
setLocalStorageRootForTests(uploadsDir)

const pgSchema = `bw_test_compat_${Date.now().toString(36)}`
const testDb = isPg ? openPg(pgSchema) : openDatabase(dbPath)

const INTAKE_SECRET = 'bw-test-intake-hmac-secret-2026'
const HIKVISION_SECRET = 'bw-test-hikvision-secret-2026'
const BANK_MAIL_SECRET = 'bw-test-bank-mail-secret-2026'
const CRON_SECRET = 'bw-test-cron-secret-2026'
const SESSION_SECRET = 'bw-test-session-secret-2026'

const prevEnv: Record<string, string | undefined> = {
  BW_INTAKE_HMAC_SECRET: process.env.BW_INTAKE_HMAC_SECRET,
  BW_HIKVISION_HMAC_SECRET: process.env.BW_HIKVISION_HMAC_SECRET,
  BW_BANK_MAIL_WEBHOOK_SECRET: process.env.BW_BANK_MAIL_WEBHOOK_SECRET,
  CRON_SECRET: process.env.CRON_SECRET,
  BW_SESSION_SECRET: process.env.BW_SESSION_SECRET,
  BW_CLOUDFLARE_EDGE_SECRET: process.env.BW_CLOUDFLARE_EDGE_SECRET,
  NODE_ENV: process.env.NODE_ENV,
}

process.env.BW_INTAKE_HMAC_SECRET = INTAKE_SECRET
process.env.BW_HIKVISION_HMAC_SECRET = HIKVISION_SECRET
process.env.BW_BANK_MAIL_WEBHOOK_SECRET = BANK_MAIL_SECRET
process.env.CRON_SECRET = CRON_SECRET
process.env.BW_SESSION_SECRET = SESSION_SECRET
delete process.env.BW_CLOUDFLARE_EDGE_SECRET

function signIntake(rawBody: string, secret = INTAKE_SECRET, ts?: string): Record<string, string> {
  const payload = ts ? `${ts}.${rawBody}` : rawBody
  const sig = `sha256=${crypto.createHmac('sha256', secret).update(payload).digest('hex')}`
  return ts ? { 'x-betterway-signature': sig, 'x-betterway-timestamp': ts } : { 'x-betterway-signature': sig }
}

function signRelayIp(ip: string, ts = String(Date.now()), secret = INTAKE_SECRET): Record<string, string> {
  const sig = crypto.createHmac('sha256', secret).update(`${ip}|${ts}`).digest('hex')
  return {
    'x-betterway-client-ip': ip,
    'x-betterway-relay-ts': ts,
    'x-betterway-relay-sig': sig,
  }
}

function signHikvision(rawBody: string, secret = HIKVISION_SECRET): string {
  return `sha256=${crypto.createHmac('sha256', secret).update(rawBody).digest('hex')}`
}

function parseSetCookies(res: { headers: Record<string, any> }): Record<string, string> {
  const raw = res.headers['set-cookie']
  const list = Array.isArray(raw) ? raw : raw ? [String(raw)] : []
  const out: Record<string, string> = {}
  for (const line of list) {
    const first = line.split(';')[0] ?? ''
    const eq = first.indexOf('=')
    if (eq > 0) out[first.slice(0, eq).trim()] = first.slice(eq + 1).trim()
  }
  return out
}

function buildMultipartPdf(boundary: string, docId: string, filename: string, contentType: string, content: Buffer): Buffer {
  const head1 = Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="docId"\r\n\r\n${docId}\r\n`,
    'utf8',
  )
  const head2 = Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: ${contentType}\r\n\r\n`,
    'utf8',
  )
  const tail = Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8')
  return Buffer.concat([head1, head2, content, tail])
}

try {
  await runInDb(testDb, async () => {
    syncSchema()
    await seedReference()

    const app = await buildApp()

    const userByEmail = (email: string) => {
      const id = q.val<number>(`SELECT id FROM users WHERE lower(email) = ? AND deleted_at IS NULL`, email.toLowerCase())
      assert.ok(id, `Seeded user missing: ${email}`)
      const u = loadUser(id)
      assert.ok(u, `Failed to load user: ${email}`)
      return u
    }

    const warda = userByEmail('warda@betterwaymortgages.ae')
    const shabib = userByEmail('shabib@betterwaymortgages.ae')
    const daniel = userByEmail('manager@betterwaymortgages.ae')
    const elton = userByEmail('operations@betterwaymortgages.ae')
    const asif = userByEmail('advisor1@betterwaymortgages.ae')
    const reshma = userByEmail('advisor2@betterwaymortgages.ae')
    const rahaba = userByEmail('hr@betterwaymortgages.ae')

    const cookieFor = (userId: number) => `${COOKIE}=${createSession(userId, '127.0.0.1', 'compat-test').token}`
    const wardaCookie = cookieFor(warda.id)
    const shabibCookie = cookieFor(shabib.id)
    const danielCookie = cookieFor(daniel.id)
    const eltonCookie = cookieFor(elton.id)
    const asifCookie = cookieFor(asif.id)
    const reshmaCookie = cookieFor(reshma.id)
    const rahabaCookie = cookieFor(rahaba.id)

    // -----------------------------------------------------------------------
    // 1. Health & Cloudflare Origin Lock & CORS
    // -----------------------------------------------------------------------
    {
      const healthRes = await app.inject({ method: 'GET', url: '/api/health' })
      assert.equal(healthRes.statusCode, 200)
      const healthBody = healthRes.json()
      assert.equal(healthBody.status, 'operational')
      for (const k of ['db', 'service', 'version', 'originLocked', 'v1BaseModel']) assert.equal(k in healthBody, false, `a stranger does not see ${k}`)
      const ownHealth = (await app.inject({ method: 'GET', url: '/api/health', headers: { cookie: wardaCookie } })).json()
      assert.equal(ownHealth.db, isPg ? 'postgres' : 'sqlite')
      assert.ok(typeof healthBody.time === 'string' && healthBody.time.length > 10)

      // CORS checks
      const corsAe = await app.inject({
        method: 'OPTIONS',
        url: '/api/v1/public/rates',
        headers: { origin: 'https://betterwaymortgages.ae' },
      })
      assert.equal(corsAe.statusCode, 204)
      assert.equal(corsAe.headers['access-control-allow-origin'], 'https://betterwaymortgages.ae')
      assert.equal(corsAe.headers['access-control-allow-credentials'], 'true')

      const corsLocal = await app.inject({
        method: 'GET',
        url: '/api/health',
        headers: { origin: 'http://localhost:5173' },
      })
      assert.equal(corsLocal.headers['access-control-allow-origin'], 'http://localhost:5173')
      assert.equal(corsLocal.headers['access-control-allow-credentials'], 'true')

      const corsNull = await app.inject({
        method: 'GET',
        url: '/api/health',
        headers: { origin: 'null' },
      })
      assert.equal(corsNull.headers['access-control-allow-origin'], undefined)
      assert.equal(corsNull.headers['access-control-allow-credentials'], undefined)

      process.env.BW_CLOUDFLARE_EDGE_SECRET = 'edge-lock-secret-xyz'
      try {
        const lockedRes = await app.inject({ method: 'GET', url: '/api/v1/public/rates' })
        assert.equal(lockedRes.statusCode, 403, 'Non-health request without X-Betterway-Edge-Secret must return 403')
        assert.equal(lockedRes.json().error, 'Access denied')

        const lockedOptions = await app.inject({
          method: 'OPTIONS',
          url: '/api/v1/public/rates',
          headers: { origin: 'https://betterwaymortgages.ae' },
        })
        assert.equal(lockedOptions.statusCode, 403, 'OPTIONS must also fail closed when Origin Lock is active')

        const badEdgeRes = await app.inject({
          method: 'GET',
          url: '/api/v1/public/rates',
          headers: { 'x-betterway-edge-secret': 'wrong-secret' },
        })
        assert.equal(badEdgeRes.statusCode, 403)
        assert.equal(badEdgeRes.json().error, 'Access denied')

        const exemptHealthRes = await app.inject({ method: 'GET', url: '/api/health' })
        assert.equal(exemptHealthRes.statusCode, 200, '/api/health must always remain exempt from Origin Lock')
        assert.equal(exemptHealthRes.json().status, 'operational')

        const unlockedRes = await app.inject({
          method: 'GET',
          url: '/api/v1/public/rates',
          headers: { 'x-betterway-edge-secret': 'edge-lock-secret-xyz' },
        })
        assert.equal(unlockedRes.statusCode, 200)
      } finally {
        delete process.env.BW_CLOUDFLARE_EDGE_SECRET
      }
    }

    // -----------------------------------------------------------------------
    // 2. Production Demo Lockdown & Prototype Pollution Stripping
    // -----------------------------------------------------------------------
    {
      const prevNodeEnv = process.env.NODE_ENV
      process.env.NODE_ENV = 'production'
      try {
        const demoBlocked = await app.inject({
          method: 'GET',
          url: '/api/advisor-desk/today',
          headers: { cookie: `${COOKIE}=demo.fake-token` },
        })
        assert.equal(demoBlocked.statusCode, 403, 'Demo sessions must be refused with 403 when NODE_ENV=production')
      } finally {
        if (prevNodeEnv === undefined) delete process.env.NODE_ENV
        else process.env.NODE_ENV = prevNodeEnv
      }

      const protoRes = await app.inject({
        method: 'POST',
        url: '/api/mortgage-desk/eligibility',
        headers: {
          cookie: asifCookie,
          'x-bw-client': 'web',
          'content-type': 'application/json',
        },
        payload: '{"__proto__":{"polluted":"yes"},"monthlyIncomeAed":-10,"propertyValueAed":2000000}',
      })
      assert.equal(({} as any).polluted, undefined, 'Prototype pollution keys must be stripped by parser')
      assert.equal(protoRes.statusCode, 400)
      assert.ok(protoRes.json().error && protoRes.json().fields, 'Validation errors must return { error, fields }')
    }

    // -----------------------------------------------------------------------
    // 3. Intake Leads (HMAC, Replay Timestamp, Relay IP, Deduplication)
    // -----------------------------------------------------------------------
    {
      const leadPayload = JSON.stringify({
        contactName: 'Rami Al Khoury',
        contactPhone: '+971 50 777 8899',
        contactEmail: 'rami.khoury@example.com',
        formId: 'calculator-lead',
        source: 'betterwaymortgages.ae',
        propertyPriceAed: 3_000_000,
        monthlyIncomeAed: 55_000,
      })

      const unsignedRes = await app.inject({
        method: 'POST',
        url: '/api/v1/intake/leads',
        headers: { 'content-type': 'application/json' },
        payload: leadPayload,
      })
      assert.equal(unsignedRes.statusCode, 401, 'Unsigned intake lead must be rejected')

      const badHmacRes = await app.inject({
        method: 'POST',
        url: '/api/v1/intake/leads',
        headers: { 'content-type': 'application/json', 'x-betterway-signature': 'sha256=deadbeef' },
        payload: leadPayload,
      })
      assert.equal(badHmacRes.statusCode, 401, 'Bad-HMAC intake lead must be rejected')

      const staleTs = String(Date.now() - 10 * 60_000)
      const staleRes = await app.inject({
        method: 'POST',
        url: '/api/v1/intake/leads',
        headers: { 'content-type': 'application/json', ...signIntake(leadPayload, INTAKE_SECRET, staleTs) },
        payload: leadPayload,
      })
      assert.equal(staleRes.statusCode, 401, 'Stale timestamp (>5m) intake lead must be rejected')

      const freshTs = String(Date.now())
      const okLeadRes = await app.inject({
        method: 'POST',
        url: '/api/v1/intake/leads',
        headers: {
          'content-type': 'application/json',
          ...signIntake(leadPayload, INTAKE_SECRET, freshTs),
          ...signRelayIp('203.0.113.10'),
        },
        payload: leadPayload,
      })
      assert.equal(okLeadRes.statusCode, 201)
      const okLead = okLeadRes.json()
      assert.equal(okLead.ok, true)
      assert.match(okLead.referenceCode, /^BW-REF-2026-[A-Z0-9]{6,}$/)

      // Deduplicate by phone/email across channels
      const dupPayload = JSON.stringify({
        contactName: 'Rami Al Khoury',
        contactPhone: '+971507778899',
        contactEmail: 'rami.khoury@example.com',
        formId: 'whatsapp-callback',
        source: 'WhatsApp',
      })
      const dupRes = await app.inject({
        method: 'POST',
        url: '/api/v1/intake/leads',
        headers: { 'content-type': 'application/json', ...signIntake(dupPayload) },
        payload: dupPayload,
      })
      assert.equal(dupRes.statusCode, 200)
      assert.equal(dupRes.json().duplicate, true)
      assert.equal(dupRes.json().referenceCode, okLead.referenceCode)
    }

    // -----------------------------------------------------------------------
    // 4. Online Applications + Client Portal Isolation + Upload + 429 Rate Limit
    // -----------------------------------------------------------------------
    let appRefId = ''
    let appCaseId = ''
    let clientPortalCookie = ''
    let uploadDocId = ''
    const clientPassword = 'ClientStrongPass!2026'

    {
      const makeAppBody = (idx: number, email = `priya.nair.${idx}@example.com`, phone = `+971 50 123 45${String(idx).padStart(2, '0')}`) =>
        JSON.stringify({
          applicant: {
            fullName: `Priya Raman Nair ${idx}`,
            email,
            phone,
            nationality: 'Indian',
            residency: 'expat_resident',
            employmentType: 'salaried',
            employerOrCompanyName: 'Acme FZ LLC',
            monthlyIncomeAed: 42_000,
            existingEmisAed: 1_500,
            creditCardLimitsAed: 30_000,
          },
          property: {
            emirate: 'Dubai',
            community: 'Dubai Hills Estate',
            propertyType: 'Apartment',
            transactionType: 'Resale Purchase (Secondary)',
            propertyValueAed: 2_000_000,
            requestedLoanAed: 1_600_000,
          },
          consent: { creditCheck: true, shareWithBanks: true, privacyNotice: true },
          password: clientPassword,
          sourcePage: '/apply',
        })

      const body1 = makeAppBody(1)
      const unsignedApp = await app.inject({
        method: 'POST',
        url: '/api/v1/intake/applications',
        headers: { 'content-type': 'application/json' },
        payload: body1,
      })
      assert.equal(unsignedApp.statusCode, 401)

      const badHmacApp = await app.inject({
        method: 'POST',
        url: '/api/v1/intake/applications',
        headers: { 'content-type': 'application/json', 'x-betterway-signature': 'sha256=bad' },
        payload: body1,
      })
      assert.equal(badHmacApp.statusCode, 401)

      const staleTs = String(Date.now() - 8 * 60_000)
      const staleApp = await app.inject({
        method: 'POST',
        url: '/api/v1/intake/applications',
        headers: { 'content-type': 'application/json', ...signIntake(body1, INTAKE_SECRET, staleTs) },
        payload: body1,
      })
      assert.equal(staleApp.statusCode, 401)

      const appIp = '198.51.100.42'
      const okAppRes = await app.inject({
        method: 'POST',
        url: '/api/v1/intake/applications',
        headers: {
          'content-type': 'application/json',
          ...signIntake(body1, INTAKE_SECRET, String(Date.now())),
          ...signRelayIp(appIp),
        },
        payload: body1,
      })
      assert.equal(okAppRes.statusCode, 201)
      const okApp = okAppRes.json()
      assert.equal(okApp.ok, true)
      assert.match(okApp.refId, /^BW-(?:REF|LGN)-2026-[A-Z0-9]{6,}$/)
      assert.ok(okApp.caseLoginId)
      appRefId = okApp.refId
      appCaseId = String(okApp.caseLoginId)

      const setCookies = parseSetCookies(okAppRes)
      assert.ok(setCookies.bw_client_portal_session, 'Must set signed bw_client_portal_session cookie')
      clientPortalCookie = `bw_client_portal_session=${setCookies.bw_client_portal_session}`

      // Verify DB row has stage 02_ELIGIBILITY, Team Manager Daniel, and NEVER stores plaintext password
      const dbCaseRow = q.get<any>(`SELECT * FROM case_logins WHERE id = ?`, Number(appCaseId))
      assert.ok(dbCaseRow)
      assert.equal(dbCaseRow.pipeline_stage, '02_ELIGIBILITY')
      assert.equal(dbCaseRow.team_manager_user_id, daniel.id)
      assert.ok(!JSON.stringify(dbCaseRow).includes(clientPassword), 'Plaintext password must NEVER be stored in DB')

      // Internal staff note added by Daniel must NOT leak to client portal
      const staffNoteRes = await app.inject({
        method: 'PATCH',
        url: `/api/v1/case-logins/${appCaseId}`,
        headers: { cookie: danielCookie, 'x-bw-client': 'web', 'content-type': 'application/json' },
        payload: JSON.stringify({
          addNote: { message: 'INTERNAL_STAFF_RATE_NOTE: 0.90% DSA margin check', clientVisible: false },
        }),
      })
      assert.equal(staffNoteRes.statusCode, 200)

      // GET /api/v1/portal/me strictly sanitized
      const portalMeRes = await app.inject({
        method: 'GET',
        url: '/api/v1/portal/me',
        headers: { cookie: clientPortalCookie },
      })
      assert.equal(portalMeRes.statusCode, 200)
      const portalMe = portalMeRes.json()
      assert.equal(portalMe.authenticated, true)
      assert.equal(portalMe.application.refId, appRefId)
      assert.equal(portalMe.application.pipelineStage, '02_ELIGIBILITY')
      assert.ok(Array.isArray(portalMe.application.documents) && portalMe.application.documents.length > 0)
      uploadDocId = String(portalMe.application.documents[0].id)

      const serializedMe = JSON.stringify(portalMe)
      assert.ok(!serializedMe.includes('INTERNAL_STAFF_RATE_NOTE'), 'Staff internal notes must NEVER leak to /api/v1/portal/me')
      assert.ok(!serializedMe.includes('storagePath') && !serializedMe.includes('storage_path'), 'Raw storage paths must NEVER leak')
      assert.ok(!serializedMe.includes('passwordHash') && !serializedMe.includes('tempPassword'), 'Password hashes must NEVER leak')

      // Cross-case query attempt -> 403
      const crossCaseRes = await app.inject({
        method: 'GET',
        url: `/api/v1/portal/me?refId=BW-LGN-2026-OTHER1`,
        headers: { cookie: clientPortalCookie },
      })
      assert.equal(crossCaseRes.statusCode, 403)

      // Client note append
      const clientNoteRes = await app.inject({
        method: 'POST',
        url: '/api/v1/portal/notes',
        headers: { cookie: clientPortalCookie, 'content-type': 'application/json' },
        payload: JSON.stringify({ message: 'Uploaded my salary certificate, please check.' }),
      })
      assert.equal(clientNoteRes.statusCode, 200)
      assert.ok(
        clientNoteRes.json().application.notes.some((n: any) => n.message.includes('Uploaded my salary certificate')),
      )

      // Document upload: reject fake .pdf containing plain text -> 400
      const fakeBoundary = '----bwFakePdfBoundary'
      const fakePdfPayload = buildMultipartPdf(
        fakeBoundary,
        uploadDocId,
        'payslip.pdf',
        'application/pdf',
        Buffer.from('This is plain text pretending to be a PDF', 'utf8'),
      )
      const badUploadRes = await app.inject({
        method: 'POST',
        url: '/api/v1/portal/documents/file',
        headers: {
          cookie: clientPortalCookie,
          'content-type': `multipart/form-data; boundary=${fakeBoundary}`,
        },
        payload: fakePdfPayload,
      })
      assert.equal(badUploadRes.statusCode, 400, 'Fake .pdf containing plain text must be rejected with 400')

      // Document upload: accept valid PDF magic bytes
      const validBoundary = '----bwValidPdfBoundary'
      const validPdfPayload = buildMultipartPdf(
        validBoundary,
        uploadDocId,
        'passport.pdf',
        'application/pdf',
        Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n', 'utf8'),
      )
      const okUploadRes = await app.inject({
        method: 'POST',
        url: '/api/v1/portal/documents/file',
        headers: {
          cookie: clientPortalCookie,
          'content-type': `multipart/form-data; boundary=${validBoundary}`,
        },
        payload: validPdfPayload,
      })
      assert.equal(okUploadRes.statusCode, 200)
      const uploadedDoc = okUploadRes.json().application.documents.find((d: any) => String(d.id) === uploadDocId)
      assert.equal(uploadedDoc.status, 'uploaded')
      assert.equal(uploadedDoc.fileName, 'passport.pdf')
      assert.equal(uploadedDoc.storagePath, undefined)

      // Logout + re-login via /api/v1/portal/auth
      const logoutRes = await app.inject({
        method: 'POST',
        url: '/api/v1/portal/logout',
        headers: { cookie: clientPortalCookie },
      })
      assert.equal(logoutRes.statusCode, 200)

      const authRes = await app.inject({
        method: 'POST',
        url: '/api/v1/portal/auth',
        headers: { 'content-type': 'application/json' },
        payload: JSON.stringify({ refId: appRefId, password: clientPassword }),
      })
      assert.equal(authRes.statusCode, 200)
      assert.ok(parseSetCookies(authRes).bw_client_portal_session)

      // 6th signed /api/v1/intake/applications within 15m from same relayed IP must return 429
      for (let i = 2; i <= 5; i++) {
        const b = makeAppBody(i)
        const r = await app.inject({
          method: 'POST',
          url: '/api/v1/intake/applications',
          headers: { 'content-type': 'application/json', ...signIntake(b), ...signRelayIp(appIp) },
          payload: b,
        })
        assert.equal(r.statusCode, 201, `Application #${i} within 5/15m cap should succeed`)
      }
      const b6 = makeAppBody(6)
      const r6 = await app.inject({
        method: 'POST',
        url: '/api/v1/intake/applications',
        headers: { 'content-type': 'application/json', ...signIntake(b6), ...signRelayIp(appIp) },
        payload: b6,
      })
      assert.equal(r6.statusCode, 429, '6th signed /api/v1/intake/applications within 15m from same IP must return 429')
    }

    // -----------------------------------------------------------------------
    // 5. Public Rates, CMS, vCard & Mobile Update Status (Legacy Build 48)
    // -----------------------------------------------------------------------
    {
      const pubRates = await app.inject({ method: 'GET', url: '/api/v1/public/rates' })
      assert.equal(pubRates.statusCode, 200)
      assert.equal(pubRates.json().banks.length, 12)
      assert.ok(pubRates.json().eibor.threeMonth > 0)

      const pubCms = await app.inject({ method: 'GET', url: '/api/v1/public/cms' })
      assert.equal(pubCms.statusCode, 200)
      assert.equal(pubCms.json().team.length, 9)

      const vcard = await app.inject({ method: 'GET', url: '/api/v1/public/vcard/managing-partner' })
      assert.equal(vcard.statusCode, 200)
      assert.match(String(vcard.headers['content-type']), /text\/vcard/i)
      assert.ok(vcard.body.includes('BEGIN:VCARD') && vcard.body.includes('Co-Owner'))

      const mob48 = await app.inject({
        method: 'GET',
        url: '/api/v1/mobile/update-status',
        headers: { 'x-bw-client': 'native', 'x-bw-app-build': '48', 'x-bw-app-version': '4.0.0' },
      })
      assert.equal(mob48.statusCode, 200)
      assert.equal(mob48.json().updateRequired, false, 'nobody is pushed to update, also not with an old app')
      assert.equal(mob48.json().myBuild, 48)
      assert.ok(Number(mob48.json().latestBuild) > 48)

      const mobNew = await app.inject({
        method: 'GET',
        url: '/api/v1/mobile/update-status',
        headers: { 'x-bw-client': 'native', 'x-bw-app-build': '999' },
      })
      assert.equal(mobNew.statusCode, 200)
      assert.equal(mobNew.json().updateRequired, false)

      // The update check follows the published release. The Apps page names the newer file; nobody is asked.
      const info = (await app.inject({ method: 'GET', url: '/api/public/app/info' })).json()
      const mobPrev = await app.inject({
        method: 'GET',
        url: '/api/v1/mobile/update-status',
        headers: { 'x-bw-client': 'native', 'x-bw-app-build': String(info.build - 1) },
      })
      assert.equal(mobPrev.json().latestBuild, info.build, 'update-status must report the same latest build as the download page')
      assert.equal(mobPrev.json().latestVersion, info.version)
      assert.deepEqual([mobPrev.json().newerFile, mobPrev.json().updateRequired, mobPrev.json().needsUpdate, mobPrev.json().forceUpdate], [true, false, false, false], 'the previous build is not pushed')
      const mobCurrent = await app.inject({
        method: 'GET',
        url: '/api/v1/mobile/update-status',
        headers: { 'x-bw-client': 'native', 'x-bw-app-build': String(info.build) },
      })
      assert.deepEqual([mobCurrent.json().newerFile, mobCurrent.json().updateRequired], [false, false])
    }

    // -----------------------------------------------------------------------
    // 6. Partner Portal Flow (Register -> Approve -> Login -> Referral -> Payout -> Sanitized /me)
    // -----------------------------------------------------------------------
    {
      const partnerPass = 'PartnerSecret!2026'
      const regBody = JSON.stringify({
        contactName: 'Omar Haddad',
        agencyName: 'Haddad Luxury Realty LLC',
        email: 'omar@haddadrealty.ae',
        phone: '+971 55 400 1122',
        reraOrn: 'ORN-7788',
        reraBrn: 'BRN-12345',
        tradeLicense: 'DED-987654',
        corporateBankName: 'Emirates NBD',
        corporateIban: 'AE070331234567890123456',
        password: partnerPass,
        agreement: true,
      })

      const unsignedReg = await app.inject({
        method: 'POST',
        url: '/api/v1/partner-portal/register',
        headers: { 'content-type': 'application/json' },
        payload: regBody,
      })
      assert.equal(unsignedReg.statusCode, 401)

      const regRes = await app.inject({
        method: 'POST',
        url: '/api/v1/partner-portal/register',
        headers: { 'content-type': 'application/json', ...signIntake(regBody) },
        payload: regBody,
      })
      assert.equal(regRes.statusCode, 201)
      const partnerId = String(regRes.json().partnerId)

      // Pending partner cannot sign in yet
      const pendingAuth = await app.inject({
        method: 'POST',
        url: '/api/v1/partner-portal/auth',
        headers: { 'content-type': 'application/json' },
        payload: JSON.stringify({ email: 'omar@haddadrealty.ae', password: partnerPass }),
      })
      assert.equal(pendingAuth.statusCode, 403)

      // Advisor cannot approve partner -> 403
      const advisorApprove = await app.inject({
        method: 'PATCH',
        url: `/api/v1/partners/${partnerId}`,
        headers: { cookie: asifCookie, 'x-bw-client': 'web', 'content-type': 'application/json' },
        payload: JSON.stringify({ action: 'approve' }),
      })
      assert.equal(advisorApprove.statusCode, 403)

      // Team Manager approves partner -> 200
      const tmApprove = await app.inject({
        method: 'PATCH',
        url: `/api/v1/partners/${partnerId}`,
        headers: { cookie: danielCookie, 'x-bw-client': 'web', 'content-type': 'application/json' },
        payload: JSON.stringify({ action: 'approve', note: 'Verified RERA ORN & DED licence' }),
      })
      assert.equal(tmApprove.statusCode, 200)
      assert.equal(tmApprove.json().partner.status, 'Approved')

      // Partner logs in
      const partnerAuth = await app.inject({
        method: 'POST',
        url: '/api/v1/partner-portal/auth',
        headers: { 'content-type': 'application/json' },
        payload: JSON.stringify({ email: 'omar@haddadrealty.ae', password: partnerPass }),
      })
      assert.equal(partnerAuth.statusCode, 200)
      const pCookies = parseSetCookies(partnerAuth)
      assert.ok(pCookies.bw_partner_session)
      const partnerCookie = `bw_partner_session=${pCookies.bw_partner_session}`

      // Partner submits referral
      const refRes = await app.inject({
        method: 'POST',
        url: '/api/v1/partner-portal/referrals',
        headers: { cookie: partnerCookie, 'content-type': 'application/json' },
        payload: JSON.stringify({
          clientName: 'Layla Al Mansoor',
          clientPhone: '+971 52 999 8877',
          clientEmail: 'layla.secret@example.com',
          propertyPriceAed: 3_500_000,
          propertyCommunity: 'Palm Jumeirah',
          clientConsent: true,
        }),
      })
      assert.equal(refRes.statusCode, 201)
      const referralRef = refRes.json().referenceCode
      assert.match(referralRef, /^BW-REF-2026-[A-Z0-9]{6,}$/)

      // Reject personal account payout; create valid corporate payout subject to 2-of-2 Dual-Owner approval
      const badPayout = await app.inject({
        method: 'POST',
        url: `/api/v1/partners/${partnerId}/payouts`,
        headers: { cookie: wardaCookie, 'x-bw-client': 'web', 'content-type': 'application/json' },
        payload: JSON.stringify({
          caseRefId: referralRef,
          amountAed: 6_500,
          payeeAccountType: 'PERSONAL',
          destinationIban: 'AE070331234567890123456',
          ornVerified: true,
          bankLetterVerified: true,
        }),
      })
      assert.equal(badPayout.statusCode, 400)

      const okPayout = await app.inject({
        method: 'POST',
        url: `/api/v1/partners/${partnerId}/payouts`,
        headers: { cookie: wardaCookie, 'x-bw-client': 'web', 'content-type': 'application/json' },
        payload: JSON.stringify({
          caseRefId: referralRef,
          amountAed: 6_500,
          payeeAccountType: 'CORPORATE',
          destinationIban: 'AE070331234567890123456',
          ornVerified: true,
          bankLetterVerified: true,
        }),
      })
      assert.equal(okPayout.statusCode, 201)
      assert.equal(okPayout.json().approval.requires_dual_owner, 1)
      assert.equal(okPayout.json().approval.approval_mode, '2_OF_2')

      // Partner /me strictly returns first name + stage + dates + payouts ONLY
      const partnerMe = await app.inject({
        method: 'GET',
        url: '/api/v1/partner-portal/me',
        headers: { cookie: partnerCookie },
      })
      assert.equal(partnerMe.statusCode, 200)
      const pmBody = partnerMe.json()
      assert.equal(pmBody.referrals.length, 1)
      assert.equal(pmBody.referrals[0].clientFirstName, 'Layla')
      assert.ok(pmBody.referrals[0].stage)
      assert.deepEqual(Object.keys(pmBody.referrals[0]).sort(), ['clientFirstName', 'ref', 'stage', 'stageOrder', 'submittedAt', 'updatedAt'])
      assert.equal(pmBody.payouts.length, 1)
      assert.equal(pmBody.payouts[0].amountAed, 6_500)
      const pmStr = JSON.stringify(pmBody)
      assert.ok(!pmStr.includes('999 8877') && !pmStr.includes('layla.secret@example.com'), 'Partner /me must NEVER expose client phone/email/income/docs')
    }

    // -----------------------------------------------------------------------
    // 6b. Affiliate partners (no RERA card) and agents without an agency ORN, as the website sends them
    // -----------------------------------------------------------------------
    {
      const register = (body: Record<string, unknown>) => {
        const raw = JSON.stringify(body)
        return app.inject({
          method: 'POST',
          url: '/api/v1/partner-portal/register',
          headers: { 'content-type': 'application/json', ...signIntake(raw) },
          payload: raw,
        })
      }
      const affiliate = {
        partnerType: 'affiliate',
        contactName: 'Sara Nasser',
        agencyName: '',
        email: 'sara.affiliate@example.ae',
        phone: '+971 50 123 4567',
        introducerSource: 'financial_adviser',
        password: 'AffiliatePass!2026',
        agreement: true,
        affiliateDeclaration: true,
      }

      const noDeclaration = await register({ ...affiliate, email: 'nodecl@example.ae', affiliateDeclaration: false })
      assert.equal(noDeclaration.statusCode, 400)
      const badSource = await register({ ...affiliate, email: 'badsrc@example.ae', introducerSource: 'cold_calling' })
      assert.equal(badSource.statusCode, 400)

      const affRes = await register(affiliate)
      assert.equal(affRes.statusCode, 201, affRes.body)
      const aff = affRes.json().partner
      assert.equal(aff.partnerType, 'Affiliate')
      assert.equal(aff.companyName, 'Sara Nasser', 'an affiliate without a company is titled by name')
      assert.equal(aff.introducerSource, 'financial_adviser')
      assert.equal(aff.reraOrn, '')
      assert.equal(aff.tradeLicense, '')
      assert.equal(aff.status, 'Pending Approval')

      // An agent still needs an agency name and a RERA reference, but the agency ORN is optional (BRN is enough).
      const agentBase = {
        partnerType: 'agent',
        contactName: 'Rami Aziz',
        agencyName: 'Aziz Homes',
        email: 'rami@azizhomes.ae',
        phone: '+971 52 765 4321',
        reraBrn: 'BRN-55501',
        reraOrn: '',
        password: 'AgentPass!2026',
        agreement: true,
      }
      assert.equal((await register({ ...agentBase, email: 'noagency@azizhomes.ae', agencyName: '' })).statusCode, 400)
      assert.equal((await register({ ...agentBase, email: 'norera@azizhomes.ae', reraBrn: '' })).statusCode, 400)
      const agentRes = await register(agentBase)
      assert.equal(agentRes.statusCode, 201, agentRes.body)
      assert.equal(agentRes.json().partner.partnerType, 'RERA Agent')
    }

    // -----------------------------------------------------------------------
    // 6c. Partner portal plans: dashboard metrics, per-partner customisation, feature gates, privacy
    // -----------------------------------------------------------------------
    {
      const register = (body: Record<string, unknown>) => {
        const raw = JSON.stringify(body)
        return app.inject({
          method: 'POST',
          url: '/api/v1/partner-portal/register',
          headers: { 'content-type': 'application/json', ...signIntake(raw) },
          payload: raw,
        })
      }
      const staff = (cookie: string, method: 'GET' | 'POST' | 'PUT' | 'PATCH', url: string, body?: unknown) =>
        app.inject({
          method,
          url,
          headers: { cookie, 'x-bw-client': 'web', 'content-type': 'application/json' },
          ...(body === undefined ? {} : { payload: JSON.stringify(body) }),
        })

      // An approved agent (the inviter) signs in.
      const noorRes = await register({
        partnerType: 'agent',
        contactName: 'Noor Hamdan',
        agencyName: 'Hamdan Prime Properties',
        email: 'noor@hamdanprime.ae',
        phone: '+971 50 222 3344',
        reraBrn: 'BRN-70001',
        tradeLicense: 'DED-700001',
        corporateIban: 'AE070331234567890123456',
        password: 'NoorPass!2026',
        agreement: true,
      })
      assert.equal(noorRes.statusCode, 201, noorRes.body)
      const noorId = Number(noorRes.json().partnerId)
      const noorCode = String(noorRes.json().partnerCode)
      assert.equal((await staff(danielCookie, 'PATCH', `/api/v1/partners/${noorId}`, { action: 'approve' })).statusCode, 200)
      const noorAuth = await app.inject({
        method: 'POST',
        url: '/api/v1/partner-portal/auth',
        headers: { 'content-type': 'application/json' },
        payload: JSON.stringify({ email: 'noor@hamdanprime.ae', password: 'NoorPass!2026' }),
      })
      assert.equal(noorAuth.statusCode, 200)
      // Approval gives a new partner the starting plan for their type (agents: RERA Agent Standard), and logs it.
      const agentPlanId = q.val<number>(`SELECT id FROM partner_plans WHERE name = 'RERA Agent Standard'`)
      assert.equal(q.val<number>(`SELECT plan_id FROM partner_agencies WHERE id = ?`, noorId), agentPlanId)
      const approvalAudits = q.val<number>(
        `SELECT COUNT(*) FROM audit_log WHERE entity = 'partner_agencies' AND record_id = ? AND record_label LIKE '%RERA Agent Standard on approval'`,
        noorId,
      )
      assert.ok(Number(approvalAudits) > 0)
      assert.equal(noorAuth.json().terms.payoutModel, 'Share of Betterway fee')
      assert.equal(noorAuth.json().terms.splitPct, 40)
      assert.equal(noorAuth.json().terms.payoutDays, 14)
      assert.equal(noorAuth.json().features.clients, true)
      assert.equal(noorAuth.json().features.lender_names, false)
      assert.match(String(noorAuth.json().clientLink), new RegExp(`^https://hub\\.betterwaymortgages\\.ae/\\?for=client&do=apply&ref=${noorCode}$`))
      const noor = `bw_partner_session=${parseSetCookies(noorAuth).bw_partner_session}`
      const portal = (url: string, method: 'GET' | 'POST' = 'GET', body?: unknown) =>
        app.inject({
          method,
          url,
          headers: { cookie: noor, 'content-type': 'application/json' },
          ...(body === undefined ? {} : { payload: JSON.stringify(body) }),
        })

      // Refer and earn: an affiliate registers through Noor's invite link.
      const invitedRes = await register({
        partnerType: 'affiliate',
        contactName: 'Karim Aziz',
        email: 'karim.invited@example.ae',
        phone: '+971 55 111 2233',
        introducerSource: 'community',
        password: 'KarimPass!2026',
        agreement: true,
        affiliateDeclaration: true,
        invitedBy: noorCode.toLowerCase(),
      })
      assert.equal(invitedRes.statusCode, 201, invitedRes.body)
      assert.equal(
        q.val<number>(`SELECT invited_by_partner_id FROM partner_agencies WHERE id = ?`, Number(invitedRes.json().partnerId)),
        noorId,
      )
      // Staff see which plan a pending partner will get on approval; approved partners show their plan.
      const directory = (await staff(danielCookie, 'GET', '/api/v1/partners')).json().partners
      const karimRow = directory.find((p: any) => p.id === Number(invitedRes.json().partnerId))
      assert.equal(karimRow.planName, null)
      assert.equal(karimRow.approvalPlanName, 'Affiliate Standard')
      const noorRow = directory.find((p: any) => p.id === noorId)
      assert.equal(noorRow.planName, 'RERA Agent Standard')
      assert.equal(noorRow.approvalPlanName, null)

      // Plans hold payout terms: Owners and Office Admin create them; a Team Manager cannot.
      const planBody = {
        name: 'Gold Agents',
        audience: 'RERA agents only',
        payout_model: 'Percent of loan',
        loan_pct: 0.25,
        payout_days: 21,
        invite_bonus_aed: 1000,
        feature_documents: false,
      }
      assert.equal((await staff(danielCookie, 'POST', '/api/e/partner_plans', planBody)).statusCode, 403)
      const planRes = await staff(wardaCookie, 'POST', '/api/e/partner_plans', planBody)
      assert.ok([200, 201].includes(planRes.statusCode), planRes.body)
      const planId = Number(planRes.json().id ?? planRes.json().record?.id)
      assert.ok(planId > 0)
      const plansList = await staff(danielCookie, 'GET', '/api/v1/partners/plans')
      assert.equal(plansList.statusCode, 200)
      assert.equal(plansList.json().plans.find((p: any) => p.id === planId).terms.flatFeeAed, 0)

      // The starting plans: agents and affiliates both get 40% of the bank-paid fee within 14 days.
      for (const [name, audience] of [
        ['RERA Agent Standard', 'RERA agents only'],
        ['Affiliate Standard', 'Affiliates only'],
      ]) {
        const seeded = plansList.json().plans.find((p: any) => p.name === name)
        assert.ok(seeded, `missing starting plan ${name}`)
        assert.equal(seeded.audience, audience)
        assert.equal(seeded.status, 'Active')
        assert.equal(seeded.terms.payoutModel, 'Share of Betterway fee')
        assert.equal(seeded.terms.splitPct, 40)
        assert.equal(seeded.terms.payoutDays, 14)
        assert.equal(seeded.defaultForNew, true)
        assert.equal(seeded.features.lender_names, false)
        assert.equal(seeded.features.clients, true)
      }

      // An affiliates-only partner cannot be put on an agents-only plan.
      const karimId = Number(invitedRes.json().partnerId)
      assert.equal((await staff(wardaCookie, 'PUT', `/api/v1/partners/${karimId}/terms`, { planId })).statusCode, 400)

      // A Team Manager may switch features but not payout terms or plans.
      assert.equal((await staff(danielCookie, 'PUT', `/api/v1/partners/${noorId}/terms`, { planId })).statusCode, 403)
      assert.equal(
        (await staff(danielCookie, 'PUT', `/api/v1/partners/${noorId}/terms`, { custom: { splitPct: 50 } })).statusCode,
        403,
      )
      const tmFeatures = await staff(danielCookie, 'PUT', `/api/v1/partners/${noorId}/terms`, {
        features: { tutorials: false },
      })
      assert.equal(tmFeatures.statusCode, 200, tmFeatures.body)
      assert.equal(tmFeatures.json().effective.features.tutorials, false)
      assert.equal(
        (await staff(danielCookie, 'PUT', `/api/v1/partners/${noorId}/terms`, { features: { not_a_feature: true } })).statusCode,
        400,
      )

      // An Owner assigns the plan and a custom payout target for this one partner.
      const ownerTerms = await staff(wardaCookie, 'PUT', `/api/v1/partners/${noorId}/terms`, {
        planId,
        accountManagerId: daniel.id,
        custom: { payoutDays: 14 },
      })
      assert.equal(ownerTerms.statusCode, 200, ownerTerms.body)
      const eff = ownerTerms.json().effective
      assert.equal(eff.plan.name, 'Gold Agents')
      assert.equal(eff.terms.payoutModel, 'Percent of loan')
      assert.equal(eff.terms.loanPct, 0.25)
      assert.equal(eff.terms.payoutDays, 14)
      assert.equal(eff.features.documents, false)
      assert.ok(eff.customised.includes('payoutDays') && eff.customised.includes('feature:tutorials'))
      // Custom terms cannot be changed through the generic record API.
      await staff(danielCookie, 'PATCH', `/api/e/partner_agencies/${noorId}`, { custom_split_pct: 90 })
      assert.equal(q.val(`SELECT custom_split_pct FROM partner_agencies WHERE id = ?`, noorId), null)

      // One referral from the portal, and one disbursed case Betterway attributed to the partner.
      const ref1 = await portal('/api/v1/partner-portal/referrals', 'POST', {
        clientName: 'Mariam Qasim',
        clientPhone: '+971 52 444 5566',
        clientEmail: 'mariam.private@example.com',
        propertyPriceAed: 2_000_000,
        clientConsent: true,
      })
      assert.equal(ref1.statusCode, 201)
      const today = new Date(Date.now() + 4 * 3600_000).toISOString().slice(0, 10)
      const bankId = q.val<number>(`SELECT id FROM banks WHERE deleted_at IS NULL ORDER BY id LIMIT 1`)
      const bankName = String(q.val<string>(`SELECT name FROM banks WHERE id = ?`, bankId))
      assert.ok(bankName.length > 2)
      q.run(
        `INSERT INTO mortgage_cases (case_no, client_name, partner_agency_id, stage, loan_amount_aed, property_value_aed,
           disbursed_date, bank_id, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?)`,
        'BW-REF-2026-PTNR01',
        'Huda Karimi',
        noorId,
        '10_DISBURSAL',
        100_000_000,
        125_000_000,
        today,
        bankId,
        `${today}T08:00:00.000Z`,
        `${today}T09:00:00.000Z`,
      )

      const dash = await portal('/api/v1/partner-portal/dashboard')
      assert.equal(dash.statusCode, 200, dash.body)
      const d = dash.json()
      assert.equal(d.revenue.gmvAed, 1_000_000)
      assert.equal(d.revenue.expectedAed, 2_500, '0.25% of a AED 1M loan')
      assert.equal(d.keyMetrics.disbursedCases, 1)
      assert.equal(d.keyMetrics.clientsReferred, 2)
      assert.equal(d.distribution.total, 2)
      assert.equal(d.distribution.buckets.find((b: any) => b.key === 'disbursed').count, 1)
      assert.equal(d.byBank, null, 'lender names stay hidden unless the plan allows them')
      const dStr = JSON.stringify(d)
      assert.ok(!dStr.includes('444 5566') && !dStr.includes('mariam.private') && !dStr.includes('Karimi'))
      assert.ok(!dStr.includes(bankName))

      const clients = await portal('/api/v1/partner-portal/clients')
      assert.equal(clients.statusCode, 200)
      const huda = clients.json().clients.find((c: any) => c.clientFirstName === 'Huda')
      assert.equal(huda.payoutState, 'Due')
      assert.equal(huda.expectedPayoutAed, 2_500)
      const due = new Date(`${today}T00:00:00Z`)
      due.setUTCDate(due.getUTCDate() + 14)
      assert.equal(huda.payoutDueOn, due.toISOString().slice(0, 10))
      assert.ok(!('bankName' in huda))
      assert.ok(!JSON.stringify(clients.json()).includes('444 5566'))

      const payouts = await portal('/api/v1/partner-portal/payouts')
      assert.equal(payouts.statusCode, 200)
      assert.equal(payouts.json().upcoming.length, 1)
      assert.equal(payouts.json().summary.expectedAed, 2_500)
      assert.ok(payouts.json().readiness.every((r: any) => r.done), JSON.stringify(payouts.json().readiness))

      // Feature switches are enforced by the server, not only hidden in the menu.
      assert.equal((await portal('/api/v1/partner-portal/resources?kind=documents')).statusCode, 403)
      assert.equal((await portal('/api/v1/partner-portal/resources?kind=tutorials')).statusCode, 403)
      await staff(danielCookie, 'PUT', `/api/v1/partners/${noorId}/terms`, { features: { lender_names: true, tutorials: null } })
      const withBanks = (await portal('/api/v1/partner-portal/dashboard')).json()
      assert.equal(withBanks.byBank[0].bank, bankName)
      assert.equal((await portal('/api/v1/partner-portal/resources?kind=tutorials')).statusCode, 200)

      // Bank updates respect the audience.
      for (const [title, audience] of [
        ['Affiliate-only news', 'Affiliates only'],
        ['ENBD fixed rate update', 'Agents and affiliates'],
      ]) {
        const r = await staff(wardaCookie, 'POST', '/api/e/partner_announcements', {
          title,
          body: 'Details for partners.',
          audience,
        })
        assert.ok([200, 201].includes(r.statusCode), r.body)
      }
      const updates = (await portal('/api/v1/partner-portal/updates')).json().updates
      assert.deepEqual(
        updates.map((u: any) => u.title),
        ['ENBD fixed rate update'],
      )

      const refer = await portal('/api/v1/partner-portal/refer-earn')
      assert.equal(refer.statusCode, 200)
      assert.equal(refer.json().invited.length, 1)
      assert.equal(refer.json().invited[0].name, 'Karim')
      assert.equal(refer.json().bonusAed, 1000)
      assert.ok(String(refer.json().inviteLink).endsWith(`invite=${noorCode}`))

      const ask = await portal(`/api/v1/partner-portal/clients/${encodeURIComponent(huda.ref)}/update-request`, 'POST', {
        message: 'Any news on the payout?',
      })
      assert.equal(ask.statusCode, 200, ask.body)
      assert.ok(q.val<number>(`SELECT COUNT(*) FROM notifications WHERE user_id = ? AND title LIKE 'Partner asks for an update%'`, daniel.id))
      assert.equal((await portal('/api/v1/partner-portal/clients/BW-REF-NOPE/update-request', 'POST', {})).statusCode, 404)

      // Partners cannot reach staff endpoints, and signed-out visitors cannot reach the portal.
      assert.ok([401, 403].includes((await portal('/api/v1/partners/plans')).statusCode))
      assert.equal((await app.inject({ method: 'GET', url: '/api/v1/partner-portal/dashboard' })).statusCode, 401)
    }

    // -----------------------------------------------------------------------
    // 7. Hikvision Biometric Attendance
    // -----------------------------------------------------------------------
    {
      const ev1 = JSON.stringify({
        employeeNoString: 'BW-007',
        eventTime: new Date().toISOString(),
        deviceSerial: 'DS-K1T342MFX-OUDMETHA',
      })
      const badHik = await app.inject({
        method: 'POST',
        url: '/api/v1/attendance/hikvision',
        headers: { 'content-type': 'application/json', 'x-betterway-hikvision-sig': 'sha256=bad' },
        payload: ev1,
      })
      assert.equal(badHik.statusCode, 401)

      const hik1 = await app.inject({
        method: 'POST',
        url: '/api/v1/attendance/hikvision',
        headers: { 'content-type': 'application/json', 'x-betterway-hikvision-sig': signHikvision(ev1) },
        payload: ev1,
      })
      assert.equal(hik1.statusCode, 201)
      assert.equal(hik1.json().results[0].eventKind, 'CHECK_IN')

      const ev2 = JSON.stringify({
        employeeNoString: 'BW-007',
        eventTime: new Date(Date.now() + 30_000).toISOString(),
        deviceSerial: 'DS-K1T342MFX-OUDMETHA',
      })
      const hik2 = await app.inject({
        method: 'POST',
        url: '/api/v1/attendance/hikvision',
        headers: { 'content-type': 'application/json', 'x-betterway-hikvision-sig': signHikvision(ev2) },
        payload: ev2,
      })
      assert.equal(hik2.statusCode, 201)
      assert.equal(hik2.json().results[0].eventKind, 'DOOR_REENTRY')
    }

    // -----------------------------------------------------------------------
    // 8. Rates Cron-Sync, Template & Sync-Sheet Drafts
    // -----------------------------------------------------------------------
    {
      const noCronAuth = await app.inject({ method: 'GET', url: '/api/v1/rates/cron-sync' })
      assert.equal(noCronAuth.statusCode, 401)

      const badCronAuth = await app.inject({
        method: 'GET',
        url: '/api/v1/rates/cron-sync',
        headers: { authorization: 'Bearer wrong-cron-secret' },
      })
      assert.equal(badCronAuth.statusCode, 401)

      const okCron = await app.inject({
        method: 'GET',
        url: '/api/v1/rates/cron-sync',
        headers: { authorization: `Bearer ${CRON_SECRET}` },
      })
      assert.equal(okCron.statusCode, 200)
      assert.equal(okCron.json().ok, true)

      // The hourly job inside the server asks for new rates only when they are due.
      {
        const { runRatesUpdateIfDue } = await import('../src/server/routes/rates')
        const { latestDbEiborSnapshot, upsertEiborSnapshotRow } = await import('../src/server/domain/live-rates-db')
        const { getDefaultLiveRatesSnapshot } = await import('../src/shared/mortgage/live-rates')
        const { expectedLatestCbuaeFixingDateDubai } = await import('../src/shared/mortgage/live-eibor-engine')
        const now = latestDbEiborSnapshot(getDefaultLiveRatesSnapshot())
        const withRate = (id: string, asOfDate: string) =>
          upsertEiborSnapshotRow({
            ...now,
            snapshotId: id,
            version: now.version + 1,
            effectiveFromIso: new Date().toISOString(),
            eibor: { ...now.eibor, asOfDate, fetchedAtIso: new Date().toISOString() },
          })
        withRate('SNAP-TEST-FRESH', expectedLatestCbuaeFixingDateDubai())
        assert.equal(await runRatesUpdateIfDue(), false, 'today’s rate is there: nothing to ask for')
      }

      const tplRes = await app.inject({
        method: 'GET',
        url: '/api/v1/rates/template',
        headers: { cookie: wardaCookie },
      })
      assert.equal(tplRes.statusCode, 200)
      assert.ok(tplRes.rawPayload.subarray(0, 2).toString('ascii') === 'PK', 'Template must be valid XLSX zip archive')

      const draftSheetRes = await app.inject({
        method: 'POST',
        url: '/api/v1/rates/sync-sheet',
        headers: { cookie: wardaCookie, 'x-bw-client': 'web', 'content-type': 'application/json' },
        payload: JSON.stringify({
          mode: 'draft',
          circularText: 'ENBD STL: 3.79% fixed for 3 years, follow-on 1.49% + 3M EIBOR',
        }),
      })
      assert.equal(draftSheetRes.statusCode, 200)
      assert.ok(draftSheetRes.json().draftsCreated >= 1)
    }

    // -----------------------------------------------------------------------
    // 9. Mortgage Applications Parity, Isolation, Staff Download & Bank Mail Webhook
    // -----------------------------------------------------------------------
    {
      const clRes = await app.inject({
        method: 'POST',
        url: '/api/v1/case-logins',
        headers: { cookie: asifCookie, 'x-bw-client': 'web', 'content-type': 'application/json' },
        payload: JSON.stringify({
          propertyDetails: {
            emirate: 'Dubai',
            community: 'Dubai Marina',
            propertyType: 'Apartment',
            transactionType: 'Resale Purchase (Secondary)',
            propertyValueAed: 3_000_000,
            requestedLoanAed: 2_400_000,
          },
          mainApplicant: {
            fullName: 'Tariq Mansoor',
            workEmail: 'tariq@corp.ae',
            phone: '+971 50 333 4455',
            residency: 'expat_resident',
            employmentType: 'salaried',
            monthlyIncomeAed: 50_000,
          },
          coBorrower: {
            fullName: 'Nadia Mansoor',
            relationshipToMain: 'Spouse',
            workEmail: 'nadia@corp.ae',
            phone: '+971 50 333 4456',
            residency: 'expat_resident',
            employmentType: 'salaried',
            monthlyIncomeAed: 30_000,
          },
        }),
      })
      assert.equal(clRes.statusCode, 201)
      const createdCl = clRes.json().caseLogin
      assert.ok(createdCl.documents.some((d: any) => d.owner === 'main_applicant'))
      assert.ok(createdCl.documents.some((d: any) => d.owner === 'co_borrower'), 'Must generate Co-Borrower checklist parity')

      // Reshma (other ADVISOR) must get 403
      const reshmaBlocked = await app.inject({
        method: 'GET',
        url: `/api/v1/case-logins/${createdCl.id}`,
        headers: { cookie: reshmaCookie },
      })
      assert.equal(reshmaBlocked.statusCode, 403)

      // Elton (Operations Manager) can download uploaded document from client portal case
      const staffDownload = await app.inject({
        method: 'GET',
        url: `/api/v1/case-logins/${appCaseId}/documents/${uploadDocId}/file`,
        headers: { cookie: eltonCookie },
      })
      assert.equal(staffDownload.statusCode, 200)
      assert.ok(staffDownload.rawPayload.toString('utf8').startsWith('%PDF-1.4'))

      // Bank Mail Webhook
      const badMail = await app.inject({
        method: 'POST',
        url: '/api/v1/case-logins/bank-mail-webhook',
        headers: { 'content-type': 'application/json', 'x-webhook-secret': 'bad-secret' },
        payload: JSON.stringify({ subject: 'Test', body: 'Hello' }),
      })
      assert.equal(badMail.statusCode, 401)

      const okMail = await app.inject({
        method: 'POST',
        url: '/api/v1/case-logins/bank-mail-webhook',
        headers: { 'content-type': 'application/json', 'x-webhook-secret': BANK_MAIL_SECRET },
        payload: JSON.stringify({
          caseRefId: createdCl.refId,
          bankName: 'Emirates NBD',
          fromEmail: 'mortgages@emiratesnbd.com',
          subject: `${createdCl.refId} Additional Documents Required`,
          body: 'Please provide updated Salary Certificate and 6 months Bank Statements and AECB Report.',
          messageId: 'msg-enbd-001',
        }),
      })
      assert.equal(okMail.statusCode, 201)
      assert.equal(okMail.json().caseRefId, createdCl.refId)
      assert.ok(okMail.json().analysis)
    }

    // -----------------------------------------------------------------------
    // 10. Eligibility, Bank Offers & Advisor Desk
    // -----------------------------------------------------------------------
    {
      const eligRes = await app.inject({
        method: 'POST',
        url: '/api/mortgage-desk/eligibility',
        headers: { cookie: asifCookie, 'x-bw-client': 'web', 'content-type': 'application/json' },
        payload: JSON.stringify({
          monthlyIncomeAed: 45_000,
          propertyValueAed: 2_500_000,
          existingEmisAed: 1_500,
          creditCardLimitsAed: 40_000,
          residency: 'expat_resident',
          employment: 'salaried',
          firstProperty: true,
        }),
      })
      assert.equal(eligRes.statusCode, 200)
      assert.equal(eligRes.json().summary.overallStatus, 'Eligible')
      assert.equal(eligRes.json().banks.length, 12)

      const dbrRes = await app.inject({
        method: 'POST',
        url: '/api/mortgage-desk/dbr',
        headers: { cookie: asifCookie, 'x-bw-client': 'web', 'content-type': 'application/json' },
        payload: JSON.stringify({
          cards: [{ bank: 'ENBD', oldLimitAed: 100_000, newLimitAed: 0 }],
        }),
      })
      assert.equal(dbrRes.statusCode, 200)
      assert.equal(dbrRes.json().impact.monthlyDbrFreedAed, 5_000)

      const deskPost = await app.inject({
        method: 'POST',
        url: '/api/advisor-desk/entries',
        headers: { cookie: asifCookie, 'x-bw-client': 'web', 'content-type': 'application/json' },
        payload: JSON.stringify({
          kind: 'case',
          contact_name: 'Salman Tariq',
          community: 'Jumeirah Village Circle',
          property_value_aed: 1_800_000,
          loan_amount_aed: 1_440_000,
        }),
      })
      assert.equal(deskPost.statusCode, 200)
      assert.equal(deskPost.json().row.ltv_pct, 80)

      const deskToday = await app.inject({
        method: 'GET',
        url: '/api/advisor-desk/today',
        headers: { cookie: asifCookie },
      })
      assert.equal(deskToday.statusCode, 200)
      assert.equal(deskToday.json().counts.case, 1)

      // ---------------------------------------------------------------------
      // 11. Security & Contract Regressions (Fix Round 1)
      // ---------------------------------------------------------------------
      // A. Partner registration WITHOUT corporateBankName / corporateIban + preferredSplitPct, and no internal notes leak
      const minimalPartnerBody = JSON.stringify({
        contactName: 'Zara Siddiqui',
        agencyName: 'Marina Horizon Realty LLC',
        email: 'zara@marinahorizon.ae',
        phone: '+971 50 888 7766',
        reraOrn: 'ORN-9911',
        preferredSplitPct: 25,
        password: 'PartnerPass!2026',
        agreement: true,
        notes: 'INTERNAL_ADMIN_NOTE_MUST_NOT_LEAK',
      })
      const minPartnerRes = await app.inject({
        method: 'POST',
        url: '/api/v1/partner-portal/register',
        headers: { 'content-type': 'application/json', ...signIntake(minimalPartnerBody) },
        payload: minimalPartnerBody,
      })
      assert.equal(minPartnerRes.statusCode, 201, 'Partner registration without optional bank/IBAN fields must succeed')
      const minPartnerJson = minPartnerRes.json()
      assert.equal(minPartnerJson.partner.defaultSplitPct, 25)
      assert.equal(minPartnerJson.partner.notes, undefined, 'sanitizePartnerPublic must omit internal admin notes')

      // B. Unverified cf-connecting-ip spoofing must NOT bypass rate limits (on intake applications)
      for (let i = 10; i <= 14; i++) {
        const b = JSON.stringify({
          applicant: {
            fullName: `Spoof Applicant ${i}`,
            email: `spoof.${i}@example.com`,
            phone: `+971 50 900 10${i}`,
            residency: 'expat_resident',
            employmentType: 'salaried',
            monthlyIncomeAed: 35_000,
          },
          property: {
            emirate: 'Dubai',
            community: 'JVC',
            propertyValueAed: 1_500_000,
            requestedLoanAed: 1_200_000,
          },
          consent: { creditCheck: true, shareWithBanks: true, privacyNotice: true },
        })
        const okRes = await app.inject({
          method: 'POST',
          url: '/api/v1/intake/applications',
          headers: {
            'content-type': 'application/json',
            ...signIntake(b),
            'cf-connecting-ip': `198.51.100.${100 + i}`,
          },
          payload: b,
        })
        assert.equal(okRes.statusCode, 201)
      }
      const spoofed6Body = JSON.stringify({
        applicant: {
          fullName: 'Spoof Applicant 15',
          email: 'spoof.15@example.com',
          phone: '+971 50 900 1015',
          residency: 'expat_resident',
          employmentType: 'salaried',
          monthlyIncomeAed: 35_000,
        },
        property: { emirate: 'Dubai', community: 'JVC', propertyValueAed: 1_500_000, requestedLoanAed: 1_200_000 },
        consent: { creditCheck: true, shareWithBanks: true, privacyNotice: true },
      })
      const spoofed6Res = await app.inject({
        method: 'POST',
        url: '/api/v1/intake/applications',
        headers: {
          'content-type': 'application/json',
          ...signIntake(spoofed6Body),
          'cf-connecting-ip': '198.51.100.250',
        },
        payload: spoofed6Body,
      })
      assert.equal(spoofed6Res.statusCode, 429, 'Unverified cf-connecting-ip spoofing must NOT bypass 5/15m IP cap')

      // C. Portal auth allows valid login even after many valid sessions and blocks 16th failed attempt across references
      for (let i = 1; i <= 15; i++) {
        const failRes = await app.inject({
          method: 'POST',
          url: '/api/v1/portal/auth',
          headers: { 'content-type': 'application/json', ...signRelayIp('203.0.113.88') },
          payload: JSON.stringify({ refId: `BW-LGN-2026-FAKE${String(i).padStart(2, '0')}`, password: 'WrongPassword1!' }),
        })
        assert.equal(failRes.statusCode, 401)
      }
      const locked16 = await app.inject({
        method: 'POST',
        url: '/api/v1/portal/auth',
        headers: { 'content-type': 'application/json', ...signRelayIp('203.0.113.88') },
        payload: JSON.stringify({ refId: 'BW-LGN-2026-FAKE99', password: 'WrongPassword1!' }),
      })
      assert.equal(locked16.statusCode, 429, '16th failed portal auth across different refIds must be blocked with 429')

      const validPortalRetry = await app.inject({
        method: 'POST',
        url: '/api/v1/portal/auth',
        headers: { 'content-type': 'application/json', ...signRelayIp('203.0.113.89') },
        payload: JSON.stringify({ refId: appRefId, password: clientPassword }),
      })
      assert.equal(validPortalRetry.statusCode, 200)

      // D. POST /api/mortgage-desk/proposal persists to mortgage_proposals
      const propRes = await app.inject({
        method: 'POST',
        url: '/api/mortgage-desk/proposal',
        headers: { cookie: asifCookie, 'x-bw-client': 'web', 'content-type': 'application/json' },
        payload: JSON.stringify({
          clientName: 'Hassan Al Maktoum',
          propertyValueAed: 2_500_000,
          options: [
            { bankCode: 'ENBD', loanProfile: 'STL', financePct: 80, tenureMonths: 300 },
            { bankCode: 'FAB', loanProfile: 'STL', financePct: 80, tenureMonths: 300 },
          ],
        }),
      })
      assert.equal(propRes.statusCode, 200)
      const propJson = propRes.json()
      assert.ok(propJson.id > 0 && propJson.proposalNo, 'Proposal endpoint must persist record in mortgage_proposals')
      assert.equal(propJson.proposal.ready, true)
      const dbProp = q.get<any>(`SELECT * FROM mortgage_proposals WHERE id = ?`, propJson.id)
      assert.ok(dbProp && dbProp.client_name === 'Hassan Al Maktoum')

      // E. Hikvision HR Manager session fallback (CSRF enforced) + employee email lookup
      const hikNoCsrf = await app.inject({
        method: 'POST',
        url: '/api/v1/attendance/hikvision',
        headers: { cookie: rahabaCookie, 'content-type': 'application/json' },
        payload: JSON.stringify({ email: 'advisor1@betterwaymortgages.ae', eventTime: new Date().toISOString() }),
      })
      assert.equal(hikNoCsrf.statusCode, 403, 'Cookie-authenticated Hikvision request without X-BW-Client must return 403')

      const hikHrOk = await app.inject({
        method: 'POST',
        url: '/api/v1/attendance/hikvision',
        headers: { cookie: rahabaCookie, 'x-bw-client': 'web', 'content-type': 'application/json' },
        payload: JSON.stringify({ email: 'advisor1@betterwaymortgages.ae', eventTime: new Date().toISOString(), deviceSerial: 'HR-OVERRIDE' }),
      })
      assert.equal(hikHrOk.statusCode, 201)
      assert.equal(hikHrOk.json().results[0].matched, true)
      assert.equal(hikHrOk.json().results[0].employeeId > 0, true)

      // F. Advisor Desk opens for every department with the person's own work & allows clearing scheduled_at to null
      const hrDesk = await app.inject({
        method: 'GET',
        url: '/api/advisor-desk/today',
        headers: { cookie: rahabaCookie },
      })
      assert.equal(hrDesk.statusCode, 200)

      const scheduledPost = await app.inject({
        method: 'POST',
        url: '/api/advisor-desk/entries',
        headers: { cookie: asifCookie, 'x-bw-client': 'web', 'content-type': 'application/json' },
        payload: JSON.stringify({
          kind: 'valuation',
          title: 'Palm Valuation',
          scheduled_at: '2026-12-20T10:00:00Z',
        }),
      })
      assert.equal(scheduledPost.statusCode, 200)
      const clearedPatch = await app.inject({
        method: 'PATCH',
        url: `/api/advisor-desk/entries/${scheduledPost.json().row.id}`,
        headers: { cookie: asifCookie, 'x-bw-client': 'web', 'content-type': 'application/json' },
        payload: JSON.stringify({ scheduled_at: null }),
      })
      assert.equal(clearedPatch.statusCode, 200)
      assert.equal(clearedPatch.json().row.scheduled_at, null)
    }
    await app.close()
  })
} finally {
  await pgPubSub.close()
  setLocalStorageRootForTests(null)
  for (const [k, v] of Object.entries(prevEnv)) {
    if (v === undefined) delete process.env[k]
    else process.env[k] = v
  }
  if (isPg) (testDb as unknown as PgDatabase).dropSchema()
  testDb.close()
  fs.rmSync(tmpDir, { recursive: true, force: true })
}

console.log('PASS: Task 4 website-compat verified (health, Origin Lock, HMAC/replay/relay, 5/15m rate limit, portal isolation, magic-byte upload, partner portal, Hikvision, live EIBOR cron, case logins, mortgage/advisor desk).')
