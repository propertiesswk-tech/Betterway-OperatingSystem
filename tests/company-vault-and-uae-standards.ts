import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

process.env.NODE_ENV = 'test'
process.env.BW_DEFAULT_STAFF_PASSWORD = 'BetterwayVaultUaeTest2026!'
process.env.BW_SESSION_SECRET = 'bw-vault-uae-test-secret-2026'

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bw-vault-uae-'))
const dbPath = path.join(tmpDir, 'betterway-vault.db')
const uploadsDir = path.join(tmpDir, 'uploads')
fs.mkdirSync(uploadsDir, { recursive: true })

const { isPg, openDatabase, openPg, q, runInDb } = await import('../src/server/db')
const { pgPubSub } = await import('../src/server/lib/pg-pubsub')
const { syncSchema } = await import('../src/server/schema')
const { seedReference } = await import('../src/server/seed')
const { SETTING_DEFAULTS } = await import('../src/server/settings')
const { setLocalStorageRootForTests } = await import('../src/server/integrations/storage')
const { buildApp, COOKIE } = await import('../src/server/app')
const {
  COMPANY_VAULT_CHECKLIST,
  evaluateDubaiArrival,
  getDutyScheduleForDate,
  isLateArrivalDubai,
  isWithinDubaiDutyHours,
  STAFF_VAULT_CHECKLIST,
  UAE_PUBLIC_HOLIDAYS_REF,
  UAE_STANDARD_SETTINGS,
} = await import('../src/shared/uae-company-standards')

setLocalStorageRootForTests(uploadsDir)
const pgSchema = `bw_test_vault_${Date.now().toString(36)}`
const testDb = isPg ? openPg(pgSchema) : openDatabase(dbPath)

function extractSessionCookie(res: { headers: Record<string, any> }): string {
  const raw = res.headers['set-cookie']
  const list = Array.isArray(raw) ? raw : raw ? [String(raw)] : []
  for (const line of list) {
    const first = line.split(';')[0] ?? ''
    if (first.startsWith(`${COOKIE}=`)) return first
  }
  return ''
}

function isoDateOffsetDays(daysFromNow: number): string {
  const d = new Date(Date.now() + daysFromNow * 86_400_000)
  return d.toISOString().slice(0, 10)
}

try {
  // -------------------------------------------------------------------------
  // 1. Unit tests: UAE Standard Duty Schedule (Asia/Dubai)
  // -------------------------------------------------------------------------
  // 2026-12-16 is Wednesday; 10:00 GST = 06:00 UTC
  const wedMorningDubai = new Date('2026-12-16T06:00:00.000Z')
  const wedSched = getDutyScheduleForDate(wedMorningDubai)
  assert.equal(wedSched.dayOfWeek, 'Wed')
  assert.equal(wedSched.isWorkingDay, true)
  assert.equal(wedSched.start, '09:30')
  assert.equal(wedSched.end, '18:30')
  assert.equal(wedSched.expectedHours, 9)
  assert.equal(isWithinDubaiDutyHours(wedMorningDubai), true)
  assert.equal(isLateArrivalDubai(new Date('2026-12-16T05:40:00.000Z')), false, 'Wed 09:40 GST is within 15m grace')
  assert.equal(isLateArrivalDubai(new Date('2026-12-16T05:50:00.000Z')), true, 'Wed 09:50 GST is late past 09:45 cutoff')

  // 2026-12-19 is Saturday; 10:00 GST = 06:00 UTC, 16:00 GST = 12:00 UTC
  const satOnTimeDubai = new Date('2026-12-19T06:10:00.000Z') // Sat 10:10 GST
  const satSched = getDutyScheduleForDate(satOnTimeDubai)
  assert.equal(satSched.dayOfWeek, 'Sat')
  assert.equal(satSched.isWorkingDay, true)
  assert.equal(satSched.isSaturday, true)
  assert.equal(satSched.label, 'Saturday Duty')
  assert.equal(satSched.start, '10:00', 'Saturday duty must start at 10:00 GST')
  assert.equal(satSched.end, '16:00', 'Saturday duty must end at 16:00 GST')
  assert.equal(satSched.expectedHours, 6, 'Saturday duty must be 6 hours (10:00–16:00)')
  assert.equal(satSched.display, '10:00 AM – 04:00 PM GST')
  assert.equal(isWithinDubaiDutyHours(satOnTimeDubai), true)
  assert.equal(isLateArrivalDubai(satOnTimeDubai), false, 'Sat 10:10 GST is within 15m grace')
  assert.equal(isLateArrivalDubai(new Date('2026-12-19T06:25:00.000Z')), true, 'Sat 10:25 GST is late')
  assert.equal(isWithinDubaiDutyHours(new Date('2026-12-19T12:30:00.000Z')), false, 'Sat 16:30 GST is after 16:00 close')

  // Ramadan -2h reduction check on Saturday
  const satRamadan = getDutyScheduleForDate(satOnTimeDubai, { duty_ramadan_active: 'true', duty_ramadan_reduction_hours: '2' })
  assert.equal(satRamadan.start, '10:00')
  assert.equal(satRamadan.end, '14:00')
  assert.equal(satRamadan.expectedHours, 4)

  // 2026-12-20 is Sunday; Weekly Off
  const sunDubai = new Date('2026-12-20T07:00:00.000Z') // Sun 11:00 GST
  const sunSched = getDutyScheduleForDate(sunDubai)
  assert.equal(sunSched.dayOfWeek, 'Sun')
  assert.equal(sunSched.isWorkingDay, false)
  assert.equal(sunSched.isSunday, true)
  assert.equal(sunSched.start, null)
  assert.equal(sunSched.end, null)
  assert.equal(sunSched.expectedHours, 0)
  assert.equal(isWithinDubaiDutyHours(sunDubai), false)
  assert.equal(evaluateDubaiArrival(sunDubai).isLate, false)

  // -------------------------------------------------------------------------
  // 2. Unit tests: SETTING_DEFAULTS & Checklists
  // -------------------------------------------------------------------------
  for (const [k, v] of Object.entries(UAE_STANDARD_SETTINGS)) {
    assert.equal(SETTING_DEFAULTS[k], v, `SETTING_DEFAULTS.${k} must equal ${JSON.stringify(v)}`)
  }
  assert.equal(SETTING_DEFAULTS.duty_sat_start, '10:00')
  assert.equal(SETTING_DEFAULTS.duty_sat_end, '16:00')
  assert.equal(SETTING_DEFAULTS.company_timezone, 'Asia/Dubai')
  assert.equal(SETTING_DEFAULTS.company_currency, 'AED')
  assert.equal(SETTING_DEFAULTS.company_vat_rate, '5')
  assert.equal(SETTING_DEFAULTS.hr_annual_leave_days, '30')

  assert.equal(COMPANY_VAULT_CHECKLIST.length, 12, 'COMPANY_VAULT_CHECKLIST must contain 12 UAE corporate slots')
  assert.equal(STAFF_VAULT_CHECKLIST.length, 11, 'STAFF_VAULT_CHECKLIST must contain 11 UAE HR staff slots')
  assert.equal(UAE_PUBLIC_HOLIDAYS_REF.length, 8, 'UAE_PUBLIC_HOLIDAYS_REF must contain 8 official UAE holidays')
  const checklistText = JSON.stringify([...COMPANY_VAULT_CHECKLIST, ...STAFF_VAULT_CHECKLIST])
  assert.equal(/\bejari\b/i.test(checklistText), false, 'Vault checklists must never contain forbidden term Ejari')

  // -------------------------------------------------------------------------
  // 3. Full Live Server Integration (SQLite & PostgreSQL 16)
  // -------------------------------------------------------------------------
  await runInDb(testDb, async () => {
    syncSchema()
    await seedReference()

    // 2b. Migration 027: only the old saved weekday pair (09:00–18:00) moves to 09:30–18:30; other saved hours stay.
    {
      const { setSettings } = await import('../src/server/settings')
      const setRaw = (k: string, v: string) =>
        q.run(
          'INSERT INTO settings(key, value, updated_at) VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
          k,
          JSON.stringify(v),
          new Date().toISOString(),
        )
      const weekday = () =>
        ['duty_mon_fri_start', 'duty_mon_fri_end'].map(k => JSON.parse(q.get<{ value: string }>('SELECT value FROM settings WHERE key = ?', k)!.value))
      const rerun027 = (start: string, end: string) => {
        setRaw('duty_mon_fri_start', start)
        setRaw('duty_mon_fri_end', end)
        q.run(`DELETE FROM schema_migrations WHERE id = '027_weekday_duty_hours_0930_1830'`)
        syncSchema()
        return weekday()
      }
      assert.deepEqual(rerun027('09:00', '18:00'), ['09:30', '18:30'], 'saved old defaults 09:00–18:00 move to 09:30–18:30')
      assert.deepEqual(rerun027('09:00', '17:00'), ['09:00', '17:00'], 'other saved weekday hours stay as they are')
      assert.deepEqual(rerun027('09:00', '18:30'), ['09:00', '18:30'], 'only the exact old pair moves')
      assert.deepEqual(rerun027('08:30', '18:00'), ['08:30', '18:00'], 'only the exact old pair moves')
      q.run(`DELETE FROM settings WHERE key IN ('duty_mon_fri_start', 'duty_mon_fri_end')`)
      setSettings({}) // drop the cached settings so the rest of this test reads the defaults
    }

    const app = await buildApp()
    const password = process.env.BW_DEFAULT_STAFF_PASSWORD!

    const loginAs = async (email: string) => {
      const res = await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: { email, password },
      })
      assert.equal(res.statusCode, 200, `Login failed for ${email}: ${res.body}`)
      const cookie = extractSessionCookie(res)
      assert.ok(cookie.includes(`${COOKIE}=`), `Missing cookie for ${email}`)
      return { cookie, body: JSON.parse(res.body) }
    }

    const owner = await loginAs('warda@betterwaymortgages.ae')
    const hrMgr = await loginAs('hr@betterwaymortgages.ae')
    const advisor1 = await loginAs('advisor1@betterwaymortgages.ae')
    const hdrs = (cookie: string) => ({ cookie, 'x-bw-client': 'web' })
    const ownerH = hdrs(owner.cookie)
    const hrH = hdrs(hrMgr.cookie)
    const advH = hdrs(advisor1.cookie)
    const adv1Id = Number(advisor1.body.user.id)

    // 3a. Upload genuine PDF (magic bytes %PDF-1.4) + reject spoofed non-PDF
    const samplePdfBytes = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n', 'utf8')
    const spoofRes = await app.inject({
      method: 'POST',
      url: '/api/v1/company-vault/upload',
      headers: ownerH,
      payload: {
        name: 'spoofed.pdf',
        mime: 'application/pdf',
        dataBase64: Buffer.from('NOT-A-REAL-PDF-HEADER').toString('base64'),
      },
    })
    assert.equal(spoofRes.statusCode, 400, 'Upload must reject files with mismatched magic bytes')

    const upRes = await app.inject({
      method: 'POST',
      url: '/api/v1/company-vault/upload',
      headers: ownerH,
      payload: {
        name: 'DET-Trade-Licence-1193921.pdf',
        mime: 'application/pdf',
        dataBase64: samplePdfBytes.toString('base64'),
      },
    })
    assert.equal(upRes.statusCode, 201, `PDF upload failed: ${upRes.body}`)
    const uploaded = upRes.json()
    assert.ok(String(uploaded.url).startsWith('/api/v1/company-vault/media/'))
    assert.equal(uploaded.mime, 'application/pdf')

    // 3b. Create Company DET Licence doc (expiring in 20 days -> expiring_30)
    const exp20 = isoDateOffsetDays(20)
    const coCreateRes = await app.inject({
      method: 'POST',
      url: '/api/v1/company-vault/docs',
      headers: ownerH,
      payload: {
        scope: 'company',
        doc_key: 'det_trade_licence',
        title: 'DET Trade Licence',
        category: 'Licensing',
        doc_number: '1193921',
        issuing_authority: 'Department of Economy and Tourism (DET), Dubai',
        issue_date: '2025-06-01',
        expiry_date: exp20,
        file_url: uploaded.url,
        file_name: uploaded.name,
        file_mime: uploaded.mime,
        file_size_bytes: uploaded.sizeBytes,
      },
    })
    assert.equal(coCreateRes.statusCode, 201, `Create company doc failed: ${coCreateRes.body}`)
    const coDoc = coCreateRes.json().doc
    assert.equal(coDoc.docNumber, '1193921')
    assert.equal(coDoc.expiryState, 'expiring_30')

    // 3c. Create Staff Passport doc for Advisor 1 (expiring in 45 days -> expiring_60)
    const exp45 = isoDateOffsetDays(45)
    const staffCreateRes = await app.inject({
      method: 'POST',
      url: '/api/v1/company-vault/docs',
      headers: hrH,
      payload: {
        scope: 'staff',
        staff_user_id: adv1Id,
        doc_key: 'passport_copy',
        title: 'Passport Copy',
        category: 'Identity',
        doc_number: 'P9876543',
        issuing_authority: 'National Passport Authority',
        issue_date: '2020-01-10',
        expiry_date: exp45,
        file_url: uploaded.url,
        file_name: 'Advisor-Passport.pdf',
        file_mime: 'application/pdf',
        file_size_bytes: samplePdfBytes.byteLength,
      },
    })
    assert.equal(staffCreateRes.statusCode, 201, `Create staff doc failed: ${staffCreateRes.body}`)
    const staffDoc = staffCreateRes.json().doc
    assert.equal(staffDoc.staffUserId, adv1Id)
    assert.equal(staffDoc.expiryState, 'expiring_60')

    // 3d. Create expired custom Company doc to test Expired Radar detection
    const customExpRes = await app.inject({
      method: 'POST',
      url: '/api/v1/company-vault/docs',
      headers: ownerH,
      payload: {
        scope: 'company',
        title: 'Legacy Office NOC Addendum',
        category: 'Facilities & Lease',
        doc_number: 'NOC-2024-01',
        expiry_date: '2024-01-15',
      },
    })
    assert.equal(customExpRes.statusCode, 201)
    const customExpDoc = customExpRes.json().doc
    assert.equal(customExpDoc.expiryState, 'expired')

    // 3e. Verify both DET Licence & Staff Passport via PATCH
    const verCoRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/company-vault/docs/${coDoc.id}`,
      headers: ownerH,
      payload: { status: 'verified', notes: 'Verified against DET portal' },
    })
    assert.equal(verCoRes.statusCode, 200)
    assert.equal(verCoRes.json().doc.status, 'verified')
    assert.ok(verCoRes.json().doc.verifiedAt)

    const verStaffRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/company-vault/docs/${staffDoc.id}`,
      headers: hrH,
      payload: { status: 'verified' },
    })
    assert.equal(verStaffRes.statusCode, 200)
    assert.equal(verStaffRes.json().doc.status, 'verified')

    // 3f. Overview & Expiry Radar check (Owner + HR Manager)
    const ovRes = await app.inject({ method: 'GET', url: '/api/v1/company-vault/overview', headers: ownerH })
    assert.equal(ovRes.statusCode, 200)
    const ov = ovRes.json()
    assert.equal(ov.canManage, true)
    assert.ok(ov.staffRoster.length >= 9, 'Staff roster must be loaded dynamically from users')
    assert.ok(ov.summary.expiredCount >= 1, 'Expiry Radar must detect expired doc')
    assert.ok(ov.summary.expiring30Count >= 1, 'Expiry Radar must detect <=30d expiring doc')
    assert.ok(ov.summary.expiring60Count >= 2, 'Expiry Radar must detect <=60d expiring docs')
    assert.ok(ov.summary.verifiedCount >= 2, 'Verified count must include both verified docs')
    assert.ok(ov.summary.companyCompletionPct > 0, 'Company completion % must reflect uploaded DET licence')

    // Media preview streaming works for authorized Owner
    const mediaRes = await app.inject({ method: 'GET', url: uploaded.url, headers: ownerH })
    assert.equal(mediaRes.statusCode, 200)
    assert.equal(mediaRes.headers['content-type'], 'application/pdf')
    assert.ok(mediaRes.rawPayload.subarray(0, 5).toString('ascii') === '%PDF-')

    // 3g. STRICT RBAC: Unauthorized Advisor MUST get 403 across Company & Staff Documents endpoints!
    for (const reqSpec of [
      { method: 'GET' as const, url: '/api/v1/company-vault/overview' },
      { method: 'POST' as const, url: '/api/v1/company-vault/docs', payload: { scope: 'company', title: 'Rogue' } },
      { method: 'PATCH' as const, url: `/api/v1/company-vault/docs/${coDoc.id}`, payload: { status: 'rejected' } },
      { method: 'DELETE' as const, url: `/api/v1/company-vault/docs/${coDoc.id}` },
      { method: 'POST' as const, url: '/api/v1/company-vault/upload', payload: { name: 'a.pdf', dataBase64: samplePdfBytes.toString('base64') } },
      { method: 'GET' as const, url: uploaded.url },
    ]) {
      const r = await app.inject({ ...reqSpec, headers: advH })
      assert.equal(r.statusCode, 403, `Unauthorized ADVISOR must receive 403 on ${reqSpec.method} ${reqSpec.url}, got ${r.statusCode}`)
    }

    // 3h. Delete custom expired doc as Owner
    const delRes = await app.inject({
      method: 'DELETE',
      url: `/api/v1/company-vault/docs/${customExpDoc.id}`,
      headers: ownerH,
    })
    assert.equal(delRes.statusCode, 200)
    assert.equal(delRes.json().deletedId, customExpDoc.id)

    // 3i. Settings API (/api/settings) persists UAE standards & blocks Advisor
    const setGetOwner = await app.inject({ method: 'GET', url: '/api/settings', headers: ownerH })
    assert.equal(setGetOwner.statusCode, 200)
    assert.equal(setGetOwner.json().settings.duty_sat_start, '10:00')
    assert.equal(setGetOwner.json().settings.duty_sat_end, '16:00')

    const setPutOwner = await app.inject({
      method: 'PUT',
      url: '/api/settings',
      headers: ownerH,
      payload: { duty_grace_minutes: '15', duty_sat_start: '10:00', duty_sat_end: '16:00' },
    })
    assert.equal(setPutOwner.statusCode, 200)
    assert.equal(setPutOwner.json().settings.duty_sat_start, '10:00')

    const setGetAdv = await app.inject({ method: 'GET', url: '/api/settings', headers: advH })
    assert.equal(setGetAdv.statusCode, 403, 'Advisor must receive 403 on GET /api/settings')

    // 3j. Hikvision Saturday punch evaluates against Saturday 10:00–16:00 GST
    const hikRes = await app.inject({
      method: 'POST',
      url: '/api/v1/attendance/hikvision',
      headers: ownerH,
      payload: {
        employeeNoString: 'BW-007',
        eventTime: '2026-12-19T06:05:00.000Z', // Sat 10:05 GST -> on time
        deviceSerial: 'HIK-OUDMETHA-TEST',
      },
    })
    assert.equal(hikRes.statusCode, 201, `Hikvision Saturday punch failed: ${hikRes.body}`)
    const hikItem = hikRes.json().results[0]
    assert.equal(hikItem.matched, true)
    assert.equal(hikItem.shiftName, 'Saturday 10:00–16:00')
    assert.equal(hikItem.is_within_work_hours, true)
    assert.equal(hikItem.lateMinutes, 0)

    await app.close()
  })

  console.log('PASS: company-vault-and-uae-standards verified (Saturday 10:00-16:00 GST, UAE settings defaults, Company & Staff Documents lifecycle, Expiry Radar, strict RBAC 403).')
} finally {
  if (isPg) {
    try {
      runInDb(testDb, () => {
        q.run(`DROP SCHEMA IF EXISTS "${pgSchema}" CASCADE`)
      })
    } catch {
      /* ignore cleanup error */
    }
  }
  await pgPubSub.close().catch(() => {})
  try {
    testDb.close()
  } catch {
    /* ignore */
  }
  setLocalStorageRootForTests(null)
  fs.rmSync(tmpDir, { recursive: true, force: true })
}
