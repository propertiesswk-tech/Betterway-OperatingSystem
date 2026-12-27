import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

process.env.NODE_ENV = 'test'
process.env.BW_DEFAULT_STAFF_PASSWORD = 'BetterwaySuite2026!'
process.env.BW_SESSION_SECRET = 'bw-suite-session-secret-2026'
process.env.APP_SECRET = 'bw-suite-app-secret-2026-hmac-key'

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bw-zero-glitch-suite-'))
const dbPath = path.join(tmpDir, 'betterway-suite.db')
const uploadsDir = path.join(tmpDir, 'uploads')
fs.mkdirSync(uploadsDir, { recursive: true })

const { isPg, openDatabase, openPg, q, runInDb } = await import('../src/server/db')
const { pgPubSub } = await import('../src/server/lib/pg-pubsub')
const { liveScope } = await import('../src/server/notify')
const { syncSchema } = await import('../src/server/schema')
const { seedReference } = await import('../src/server/seed')
const { setLocalStorageRootForTests } = await import('../src/server/integrations/storage')
const { buildApp } = await import('../src/server/app')
const { testPhone } = await import('./check-in-kit')

setLocalStorageRootForTests(uploadsDir)
const pgSchema = `bw_test_suite_${Date.now().toString(36)}`
const testDb = isPg ? openPg(pgSchema) : openDatabase(dbPath)

try {
  await runInDb(testDb, async () => {
    syncSchema()
    await seedReference()
    await pgPubSub.awaitReady()

    const app = await buildApp(testDb)
    const pw = process.env.BW_DEFAULT_STAFF_PASSWORD!

    async function loginBearer(
      email: string,
      password = pw,
    ): Promise<{ token: string; userId: number; headers: Record<string, string> }> {
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: { email, password },
      })
      assert.equal(res.statusCode, 200, `Login failed for ${email}: ${res.body}`)
      const body = res.json()
      assert.ok(body.token, `Missing bearer token for ${email}`)
      const uid = Number(body.user?.id ?? q.val<number>(`SELECT id FROM users WHERE lower(email) = ?`, email.toLowerCase()))
      assert.ok(uid > 0, `Invalid userId for ${email}`)
      return {
        token: body.token,
        userId: uid,
        headers: {
          authorization: `Bearer ${body.token}`,
          'x-bw-client': 'native',
        },
      }
    }

    const adminUsers = q.all<{ email: string }>(`SELECT email FROM users WHERE active = 1 AND deleted_at IS NULL ORDER BY id ASC`)
    assert.ok(adminUsers.length >= 3, 'Expected seeded staff users')
    const ownerRow =
      q.get<{ email: string }>(`SELECT u.email FROM users u LEFT JOIN roles r ON r.id = u.role_id WHERE u.active = 1 AND u.deleted_at IS NULL AND lower(COALESCE(r.name, '')) LIKE '%owner%' ORDER BY u.id ASC LIMIT 1`) ||
      adminUsers[0]!

    const owner = await loginBearer(ownerRow.email)
    const manager = await loginBearer('manager@betterwaymortgages.ae')
    const ops = await loginBearer('operations@betterwaymortgages.ae')
    const advisor = await loginBearer('advisor1@betterwaymortgages.ae')

    // =========================================================================
    // PART 1: ZERO-GLITCH CHECK-IN, QR BADGE, ROTATING QR, POSTER QR & CHECKOUT
    // =========================================================================
    {
      const statusBefore = await app.inject({
        method: 'GET',
        url: '/api/v1/attendance/checkin',
        headers: advisor.headers,
      })
      assert.equal(statusBefore.statusCode, 200, `GET /api/v1/attendance/checkin failed: ${statusBefore.body}`)
      const sb = statusBefore.json()
      assert.equal(sb.ok, true)
      assert.ok(sb.branch?.name, 'Expected branch config in GET /api/v1/attendance/checkin')
      assert.ok(Number(sb.branch?.geofenceRadiusM) >= 150, 'Expected geofenceRadiusM')
      assert.ok(sb.schedule?.display, 'Expected UAE duty schedule in GET /api/v1/attendance/checkin')
      assert.equal(sb.checkedInToday, false)

      const badgeRes = await app.inject({
        method: 'GET',
        url: '/api/v1/attendance/qr-terminal',
        headers: advisor.headers,
      })
      assert.equal(badgeRes.statusCode, 200, `GET /api/v1/attendance/qr-terminal failed: ${badgeRes.body}`)
      const badge = badgeRes.json()
      assert.ok(
        String(badge.staffBadgeQrDataUrl || '').startsWith('data:image/png;base64,'),
        'Expected PNG data URL in staffBadgeQrDataUrl',
      )
      assert.ok(badge.badgeCode, 'Expected signed badgeCode')

      // Staff Wi-Fi check-in (even if employee row wasn't manually pre-linked). The server sees the office line itself.
      const LINE = { remoteAddress: '10.255.254.44' }
      const phone = await testPhone(app, advisor.headers)
      const wifiCheckin = await phone.post('/api/v1/attendance/checkin', { action: 'wifi_checkin', ...(await phone.proof()) }, LINE)
      assert.ok(
        wifiCheckin.statusCode === 200 || wifiCheckin.statusCode === 201,
        `Wi-Fi check-in failed: ${wifiCheckin.body}`,
      )
      const wc = wifiCheckin.json()
      assert.equal(wc.ok, true)
      assert.equal(wc.eventKind, 'CHECK_IN')
      assert.ok(String(wc.dubaiTimeStr || '').length >= 4, 'Expected non-empty dubaiTimeStr')
      assert.equal(typeof wc.lateMinutes, 'number')

      const statusAfter = await app.inject({
        method: 'GET',
        url: '/api/v1/attendance/checkin',
        headers: advisor.headers,
        ...LINE,
      })
      assert.equal(statusAfter.statusCode, 200)
      const sa = statusAfter.json()
      assert.equal(sa.checkedInToday, true)
      assert.equal(sa.onOfficeWifiIp, true)
      assert.equal(typeof sa.scansBadges, 'boolean', 'the app shows "Scan a badge" only to reception, HR and Owners')
      assert.ok(Array.isArray(sa.events) && sa.events.length >= 1, 'Expected CHECK_IN event in today events')

      // Rotating 20s Reception Kiosk HMAC QR check-in for ops user
      const kioskTokRes = await app.inject({
        method: 'GET',
        url: '/api/reception-qr/token',
        headers: owner.headers,
      })
      assert.equal(kioskTokRes.statusCode, 200)
      const kioskToken = kioskTokRes.json().token as string
      assert.ok(kioskToken)

      const opsPhone = await testPhone(app, ops.headers)
      const qrCheckin = await opsPhone.post('/api/v1/attendance/checkin', { qrToken: kioskToken, ...(await opsPhone.proof()) })
      assert.ok(qrCheckin.statusCode === 200 || qrCheckin.statusCode === 201, `Rotating QR check-in failed: ${qrCheckin.body}`)
      assert.equal(qrCheckin.json().eventKind, 'CHECK_IN')
      assert.equal(qrCheckin.json().waiting, false, qrCheckin.body)

      // Printed Wall Poster URL scan for manager user
      const posterCheckin = await app.inject({
        method: 'POST',
        url: '/api/v1/attendance/checkin',
        headers: manager.headers,
        payload: {
          qrToken: 'https://os.betterwaymortgages.ae/reception-qr?poster=1',
          latitude: 25.2359,
          longitude: 55.3118,
        },
      })
      assert.ok(
        posterCheckin.statusCode === 200 || posterCheckin.statusCode === 201,
        `Printed poster QR check-in failed: ${posterCheckin.body}`,
      )
      assert.equal(posterCheckin.json().eventKind, 'CHECK_IN')
      assert.equal(posterCheckin.json().waiting, true, 'the poster never changes, so somebody approves it')

      // Daily close + Check-out flow
      const closeRes = await app.inject({
        method: 'POST',
        url: '/api/v1/attendance/checkin',
        headers: advisor.headers,
        payload: {
          action: 'daily_close',
          callsMade: 24,
          enquiriesLogged: 5,
          casesProgressed: 3,
          summaryToday: 'Completed 3 bank logins and 2 AIP reviews',
          planTomorrow: 'Chase valuation report and FOL issuance',
        },
      })
      assert.ok(closeRes.statusCode === 200 || closeRes.statusCode === 201, `daily_close failed: ${closeRes.body}`)

      const outRes = await app.inject({
        method: 'POST',
        url: '/api/v1/attendance/checkin',
        headers: advisor.headers,
        payload: { action: 'checkout' },
      })
      assert.ok(outRes.statusCode === 200 || outRes.statusCode === 201, `checkout failed: ${outRes.body}`)
      assert.equal(outRes.json().eventKind, 'CHECK_OUT')

      const afterOut = await app.inject({
        method: 'GET',
        url: '/api/v1/attendance/checkin',
        headers: advisor.headers,
      })
      assert.equal(afterOut.json().checkedOutToday, true)

      // ---- Back from a visit: on duty again, not late again, and the same scan sent twice counts once ----
      const punch = async (payload: object) => phone.post('/api/v1/attendance/checkin', { ...(await phone.proof()), ...payload }, LINE)
      const today = async () => (await app.inject({ method: 'GET', url: '/api/v1/attendance/checkin', headers: advisor.headers })).json()
      const wifi = { action: 'wifi_checkin' }
      const emp = q.get<{ id: number }>(`SELECT id FROM employees WHERE user_id = (SELECT id FROM users WHERE email = 'advisor1@betterwaymortgages.ae')`)!.id
      q.run(`UPDATE attendance_events SET late_minutes = 7 WHERE employee_id = ? AND check_out_at IS NULL`, emp)
      q.run(`UPDATE attendance SET status = 'Late' WHERE employee_id = ?`, emp)
      assert.equal((await punch(wifi)).json().lateMinutes, 7, 'the first arrival of the day stays the one that counts')
      const back = await today()
      assert.equal(back.checkedOutToday, false, 'on duty again')
      assert.deepEqual([back.events.length, back.events.at(-1).late_minutes, back.events.at(-1).duty_status], [3, 0, 'On Duty'])
      assert.equal((await punch(wifi)).statusCode, 200, 'the second of two equal scans is answered like the first')
      assert.equal((await today()).events.length, 3, 'and is not written again')
      // A record from before this rule, with a wrong "late" on the way back, no longer changes the sheet or the salary.
      q.run(`UPDATE attendance_events SET late_minutes = 156 WHERE id = ?`, Number(back.events.at(-1).id))
      const { lateArrivals } = await import('../src/server/domain/late-arrivals')
      assert.equal(lateArrivals(back.today, back.today, emp).get(`${emp}|${back.today}`), 7)
      const month = (await import('../src/server/domain/attendance-month')).attendanceMonth(back.today.slice(0, 7), { employeeIds: new Set([emp]) })
      assert.ok([0, 7].includes(month[0]!.days.find((d: any) => d.date === back.today)!.lateMinutes), 'a day off is never late')
      assert.equal((await punch({ action: 'checkout' })).json().eventKind, 'CHECK_OUT')
      assert.equal((await today()).checkedOutToday, true)
    }

    // =========================================================================
    // PART 2: WHATSAPP-GRADE INTERNAL + EXTERNAL STAFF CHAT E2E
    // =========================================================================
    {
      // Onboard an External Partner / Bank RM collaborator for Inside chat
      const extPass = 'ExternalPartner2026!'
      const onboardExt = await app.inject({
        method: 'POST',
        url: '/api/chat/external-contact',
        headers: manager.headers,
        payload: {
          name: 'Marina Partner Desk',
          companyName: 'Prime Marina Realty LLC',
          roleLabel: 'External RERA Partner',
          email: 'partner.desk@externalbroker.ae',
          phone: '+971501122334',
          enableLogin: true,
          password: extPass,
        },
      })
      assert.ok(onboardExt.statusCode === 200 || onboardExt.statusCode === 201, `External contact onboarding failed: ${onboardExt.body}`)
      const extContact = onboardExt.json().contact
      assert.ok(extContact?.userId > 0, 'Expected provisioned external collaborator userId')
      assert.equal(extContact.isExternal, true)

      // Directory lists both internal staff and external collaborators
      const dirRes = await app.inject({
        method: 'GET',
        url: '/api/chat/directory',
        headers: advisor.headers,
      })
      assert.equal(dirRes.statusCode, 200, `GET /api/chat/directory failed: ${dirRes.body}`)
      const dir = dirRes.json()
      assert.ok(Array.isArray(dir.internal) && dir.internal.length >= 3, 'Expected internal staff in directory')
      assert.ok(
        Array.isArray(dir.external) && dir.external.some((c: any) => Number(c.userId) === Number(extContact.userId)),
        'Expected external collaborator in directory',
      )

      // External collaborator logs into Inside safely (isolated from internal vault!)
      const extAuth = await loginBearer('partner.desk@externalbroker.ae', extPass)
      const extBoot = await app.inject({
        method: 'GET',
        url: '/api/inside/bootstrap',
        headers: extAuth.headers,
      })
      assert.equal(extBoot.statusCode, 200, `External user must be allowed in /api/inside/bootstrap: ${extBoot.body}`)
      assert.deepEqual(extBoot.json().photos, {}, 'a partner gets no photos of the staff')
      assert.equal(extBoot.json().isExternal, true)

      // 1:1 DM between Internal Advisor & External Partner (with deduplication!)
      const dmCreate1 = await app.inject({
        method: 'POST',
        url: '/api/chat/threads',
        headers: advisor.headers,
        payload: { kind: 'dm', memberIds: [extAuth.userId] },
      })
      assert.ok(dmCreate1.statusCode === 200 || dmCreate1.statusCode === 201)
      const dmThreadId = Number(dmCreate1.json().thread.id)
      assert.ok(dmThreadId > 0)

      const dmCreate2 = await app.inject({
        method: 'POST',
        url: '/api/chat/threads',
        headers: advisor.headers,
        payload: { kind: 'dm', memberIds: [extAuth.userId] },
      })
      assert.equal(Number(dmCreate2.json().thread.id), dmThreadId, '1:1 DM thread must be deduplicated')

      // Group chat mixing Internal Advisor + Internal Ops + External Partner
      const grpRes = await app.inject({
        method: 'POST',
        url: '/api/chat/threads',
        headers: advisor.headers,
        payload: {
          kind: 'group',
          title: 'Marina Referral Deal Room',
          description: 'Joint internal advisory + external partner coordination',
          memberIds: [ops.userId, extAuth.userId],
        },
      })
      assert.equal(grpRes.statusCode, 201)
      const groupThreadId = Number(grpRes.json().thread.id)

      // Live SSE events check (typing + message + receipt + reaction)
      const extSseEvents: any[] = []
      const advSseEvents: any[] = []
      const unsubExt = pgPubSub.subscribe(`chat:${liveScope()}:${extAuth.userId}`, ev => extSseEvents.push(ev))
      const unsubAdv = pgPubSub.subscribe(`chat:${liveScope()}:${advisor.userId}`, ev => advSseEvents.push(ev))

      // Typing indicator
      const typingRes = await app.inject({
        method: 'POST',
        url: `/api/chat/threads/${dmThreadId}/typing`,
        headers: advisor.headers,
        payload: { isTyping: true },
      })
      assert.equal(typingRes.statusCode, 200)

      // Send Message 1 (text)
      const msg1Res = await app.inject({
        method: 'POST',
        url: `/api/chat/threads/${dmThreadId}/messages`,
        headers: advisor.headers,
        payload: { body: 'Hello! Please share the signed Form F MOU for the Marina unit.' },
      })
      assert.equal(msg1Res.statusCode, 201)
      const msg1Id = Number(msg1Res.json().id)

      // Verify unread_count for external recipient
      const extThreadsBeforeRead = await app.inject({
        method: 'GET',
        url: '/api/chat/threads',
        headers: extAuth.headers,
      })
      assert.equal(extThreadsBeforeRead.statusCode, 200)
      const dmForExt = extThreadsBeforeRead.json().threads.find((t: any) => Number(t.id) === dmThreadId)
      assert.ok(dmForExt, 'External user should see their shared DM thread')
      assert.equal(Number(dmForExt.unread_count), 1, 'Expected unread_count === 1 before reading')
      assert.equal(dmForExt.is_external_thread, true)

      // External user sends Message 2 with PDF attachment + quoted reply to msg1Id!
      const fakePdfB64 = Buffer.from('%PDF-1.4 Betterway MOU Test').toString('base64')
      const msg2Res = await app.inject({
        method: 'POST',
        url: `/api/chat/threads/${dmThreadId}/messages`,
        headers: extAuth.headers,
        payload: {
          body: 'Attached the signed MOU PDF.',
          kind: 'document',
          reply_to_id: msg1Id,
          file_name: 'Signed-MOU-Marina.pdf',
          file_mime: 'application/pdf',
          attachment_base64: fakePdfB64,
        },
      })
      assert.equal(msg2Res.statusCode, 201, `Attachment + reply message failed: ${msg2Res.body}`)
      const msg2Id = Number(msg2Res.json().id)

      // External user marks thread read -> delivery_status on msg1 becomes 'read' (double blue/emerald ticks!)
      const readRes = await app.inject({
        method: 'POST',
        url: `/api/chat/threads/${dmThreadId}/read`,
        headers: extAuth.headers,
        payload: {},
      })
      assert.equal(readRes.statusCode, 200)

      // Emoji reaction toggle on msg2
      const react1 = await app.inject({
        method: 'POST',
        url: `/api/chat/messages/${msg2Id}/react`,
        headers: advisor.headers,
        payload: { emoji: '✅' },
      })
      assert.equal(react1.statusCode, 200)

      // Fetch thread messages as advisor -> verify quoted reply, attachment, reaction, and 'read' ticks!
      const msgsRes = await app.inject({
        method: 'GET',
        url: `/api/chat/threads/${dmThreadId}/messages`,
        headers: advisor.headers,
      })
      assert.equal(msgsRes.statusCode, 200)
      const msgs = msgsRes.json().messages as any[]
      const m1 = msgs.find(m => Number(m.id) === msg1Id)
      const m2 = msgs.find(m => Number(m.id) === msg2Id)
      assert.ok(m1 && m2)
      assert.equal(m1.delivery_status, 'read', 'Expected msg1 delivery_status === read after recipient /read')
      assert.equal(Number(m2.reply_to?.id), msg1Id, 'Expected inline reply_to object on msg2')
      assert.equal(m2.attachment?.file_name, 'Signed-MOU-Marina.pdf', 'Expected attachment metadata on msg2')
      assert.ok(String(m2.attachment?.url || '').startsWith('/api/files/'), 'Expected downloadable attachment URL')
      assert.ok(
        Array.isArray(m2.reactions) && m2.reactions.some((r: any) => r.emoji === '✅' && r.count === 1),
        'Expected aggregated emoji reaction on msg2',
      )

      // Toggle same emoji off
      await app.inject({
        method: 'POST',
        url: `/api/chat/messages/${msg2Id}/react`,
        headers: advisor.headers,
        payload: { emoji: '✅' },
      })
      const msgsAfterToggle = (
        await app.inject({
          method: 'GET',
          url: `/api/chat/threads/${dmThreadId}/messages`,
          headers: advisor.headers,
        })
      ).json().messages as any[]
      const m2After = msgsAfterToggle.find(m => Number(m.id) === msg2Id)
      assert.equal((m2After.reactions || []).filter((r: any) => r.emoji === '✅').length, 0, 'Same reaction should toggle off')

      // Forward msg2 into the Group Deal Room
      const fwdRes = await app.inject({
        method: 'POST',
        url: `/api/chat/messages/${msg2Id}/forward`,
        headers: advisor.headers,
        payload: { threadIds: [groupThreadId] },
      })
      assert.equal(fwdRes.statusCode, 200, `Forward failed: ${fwdRes.body}`)
      const grpMsgs = (
        await app.inject({
          method: 'GET',
          url: `/api/chat/threads/${groupThreadId}/messages`,
          headers: ops.headers,
        })
      ).json().messages as any[]
      assert.ok(grpMsgs.some(m => Boolean(m.forwarded) && m.attachment?.file_name === 'Signed-MOU-Marina.pdf'))

      // Edit msg1 & Soft-delete a message
      const editRes = await app.inject({
        method: 'PATCH',
        url: `/api/chat/messages/${msg1Id}`,
        headers: advisor.headers,
        payload: { body: 'Hello! MOU received and verified — submitting to bank now.' },
      })
      assert.equal(editRes.statusCode, 200)

      const tempMsg = await app.inject({
        method: 'POST',
        url: `/api/chat/threads/${dmThreadId}/messages`,
        headers: advisor.headers,
        payload: { body: 'Accidental message to delete' },
      })
      const tempMsgId = Number(tempMsg.json().id)
      const delRes = await app.inject({
        method: 'DELETE',
        url: `/api/chat/messages/${tempMsgId}`,
        headers: advisor.headers,
      })
      assert.equal(delRes.statusCode, 200)

      const msgsFinal = (
        await app.inject({
          method: 'GET',
          url: `/api/chat/threads/${dmThreadId}/messages`,
          headers: advisor.headers,
        })
      ).json().messages as any[]
      assert.ok(msgsFinal.find(m => Number(m.id) === msg1Id)?.edited_at, 'Expected edited_at timestamp')
      assert.equal(Boolean(msgsFinal.find(m => Number(m.id) === tempMsgId)?.deleted), true, 'Expected deleted tombstone')

      // Pin & Mute preferences
      const prefRes = await app.inject({
        method: 'PATCH',
        url: `/api/chat/threads/${dmThreadId}/prefs`,
        headers: advisor.headers,
        payload: { pinned: true, muted: true },
      })
      assert.equal(prefRes.statusCode, 200)
      const advThreads = (
        await app.inject({
          method: 'GET',
          url: '/api/chat/threads',
          headers: advisor.headers,
        })
      ).json().threads as any[]
      assert.equal(Number(advThreads[0]?.id), dmThreadId, 'Pinned thread must sort to top of WhatsApp chat list')

      // Persistent External Client WhatsApp thread
      const waSend = await app.inject({
        method: 'POST',
        url: '/api/chat/whatsapp/%2B971509998877',
        headers: advisor.headers,
        payload: {
          mode: 'WHATSAPP',
          contactName: 'Marina Buyer Client',
          body: 'Good morning! Your 3-Bank Mortgage Proposal is ready.',
        },
      })
      assert.ok(waSend.statusCode === 200 || waSend.statusCode === 201, `External WhatsApp send failed: ${waSend.body}`)
      const waNote = await app.inject({
        method: 'POST',
        url: '/api/chat/whatsapp/%2B971509998877',
        headers: advisor.headers,
        payload: {
          mode: 'INTERNAL_NOTE',
          contactName: 'Marina Buyer Client',
          body: 'Client prefers 3Y fixed Islamic home finance.',
        },
      })
      assert.ok(waNote.statusCode === 200 || waNote.statusCode === 201)

      const waHist = await app.inject({
        method: 'GET',
        url: '/api/chat/whatsapp/%2B971509998877',
        headers: advisor.headers,
      })
      assert.equal(waHist.statusCode, 200)
      assert.ok((waHist.json().messages || []).length >= 2, 'External WhatsApp messages must persist in DB')

      await new Promise(r => setTimeout(r, 60))
      unsubExt()
      unsubAdv()
      assert.ok(extSseEvents.some(e => e.type === 'typing'), 'Expected live typing SSE event')
      assert.ok(advSseEvents.some(e => e.type === 'receipt'), 'Expected live read receipt SSE event')
    }

    // =========================================================================
    // PART 3: 12-STAGE MORTGAGE PIPELINE & WORKFLOW LOGIC E2E
    // =========================================================================
    {
      // Create lead with AED amounts (2.5M property, 2.0M loan)
      const createLead = await app.inject({
        method: 'POST',
        url: '/api/e/leads',
        headers: advisor.headers,
        payload: {
          company: 'Khalid Al Mansoori',
          phone: '+971504445566',
          email: 'khalid.mansoori@example.ae',
          source: 'Website Calculator',
          status: 'Qualified',
          target_community: 'Dubai Hills Estate',
          property_value_aed: 2_500_000,
          est_value: 2_000_000,
          monthly_income_aed: 55_000,
          owner_id: advisor.userId,
        },
      })
      assert.equal(createLead.statusCode, 201, `Lead creation failed: ${createLead.body}`)
      const leadRec = createLead.json()
      const permanentRef = String(leadRec.permanent_ref || leadRec.lead_no)
      assert.ok(permanentRef.startsWith('BW-REF-'), `Expected BW-REF permanent reference, got ${permanentRef}`)

      // Verify GET /api/v1/leads normalizes AED amounts & DTO shape
      const v1Leads = await app.inject({
        method: 'GET',
        url: '/api/v1/leads',
        headers: advisor.headers,
      })
      assert.equal(v1Leads.statusCode, 200)
      const mobLead = (v1Leads.json().leads as any[]).find(l => String(l.id) === String(leadRec.id))
      assert.ok(mobLead, 'Created lead must appear in GET /api/v1/leads')
      assert.equal(mobLead.reference_code, permanentRef)
      assert.equal(mobLead.contact_name, 'Khalid Al Mansoori')
      assert.equal(Number(mobLead.property_price_aed), 2_500_000, 'Lead property_price_aed must be in AED, not cents')

      // Create mortgage case using legacy stage alias '03_PROPOSAL_SENT' & high DBR first to test workflow guard
      const createCase = await app.inject({
        method: 'POST',
        url: '/api/e/mortgage_cases',
        headers: advisor.headers,
        payload: {
          lead_id: leadRec.id,
          client_name: 'Khalid Al Mansoori',
          advisor_id: advisor.userId,
          property_type: 'Villa',
          transaction_type: 'Resale Purchase (Secondary)',
          residency: 'uae_national',
          employment_profile: 'salaried',
          property_value_aed: 2_500_000,
          loan_amount_aed: 2_000_000,
          assessed_income_aed: 55_000,
          dbr_pct: 54.5,
          stage: '02_ELIGIBILITY',
        },
      })
      assert.equal(createCase.statusCode, 201, `Case creation failed: ${createCase.body}`)
      const caseId = String(createCase.json().id)

      // Verify GET /api/v1/pipeline/cases exists and returns normalized AED amounts +BW-REF
      const pipeRes = await app.inject({
        method: 'GET',
        url: '/api/v1/pipeline/cases',
        headers: advisor.headers,
      })
      assert.equal(pipeRes.statusCode, 200, `GET /api/v1/pipeline/cases failed: ${pipeRes.body}`)
      const mobCase = (pipeRes.json().cases as any[]).find(c => String(c.id) === caseId)
      assert.ok(mobCase, 'Case must appear in GET /api/v1/pipeline/cases')
      assert.equal(mobCase.case_code, permanentRef, 'Mortgage case must inherit permanent BW-REF from lead')
      assert.equal(Number(mobCase.property_price_aed), 2_500_000)
      assert.equal(Number(mobCase.requested_loan_aed), 2_000_000)
      assert.equal(Number(mobCase.ltv_pct), 80)
      assert.equal(Number(mobCase.monthly_income_aed), 55_000, 'The case income is in AED')

      // A case with no income of its own shows the income declared on its enquiry (stored in fils), so the
      // phone's Eligibility button opens with the client's income.
      const bare = await app.inject({
        method: 'POST',
        url: '/api/e/mortgage_cases',
        headers: advisor.headers,
        payload: { lead_id: leadRec.id, client_name: 'Khalid Al Mansoori', advisor_id: advisor.userId, property_value_aed: 2_500_000, loan_amount_aed: 2_000_000, stage: '01_ENQUIRY' },
      })
      assert.equal(bare.statusCode, 201, `Case creation failed: ${bare.body}`)
      const bareId = String(bare.json().id)
      const bareList = await app.inject({ method: 'GET', url: '/api/v1/pipeline/cases', headers: advisor.headers })
      const bareCase = (bareList.json().cases as any[]).find(c => String(c.id) === bareId)
      assert.equal(Number(bareCase?.monthly_income_aed), 55_000, 'A case without income must show the enquiry income in AED')
      const bareDel = await app.inject({ method: 'DELETE', url: `/api/e/mortgage_cases/${bareId}`, headers: owner.headers })
      assert.ok(bareDel.statusCode < 300, `Removing the extra case failed: ${bareDel.statusCode} ${bareDel.body}`)

      // Workflow Rule 1: Missing exit evidence must fail with 400
      const noEvidence = await app.inject({
        method: 'POST',
        url: `/api/v1/pipeline/cases/${caseId}/advance`,
        headers: advisor.headers,
        payload: { stage_code: '03_PICK_BANKS', evidence: '' },
      })
      assert.equal(noEvidence.statusCode, 400, 'Advancing forward without exit evidence must return 400')

      // Workflow Rule 2: CBUAE 50% DBR cap blocks advancing past 02_ELIGIBILITY unless DBR <= 50% or exceptionApproved
      const dbrBlocked = await app.inject({
        method: 'POST',
        url: `/api/v1/pipeline/cases/${caseId}/advance`,
        headers: advisor.headers,
        payload: {
          stage_code: '03_PICK_BANKS',
          evidence: 'Fact-find completed with salary certificate',
        },
      })
      assert.equal(dbrBlocked.statusCode, 400, 'DBR > 50% without CBUAE exception note must block eligibility advance')

      // Fix DBR to compliant 38.2% and advance 02_ELIGIBILITY -> 03_PICK_BANKS -> 04_COLLECT_PAPERS -> 05_SUBMIT -> 06_PRE_APPROVAL
      await app.inject({
        method: 'PATCH',
        url: `/api/e/mortgage_cases/${caseId}`,
        headers: advisor.headers,
        payload: { dbr_pct: 38.2 },
      })

      const adv3 = await app.inject({
        method: 'POST',
        url: `/api/v1/pipeline/cases/${caseId}/advance`,
        headers: advisor.headers,
        payload: {
          stage_code: '03_PICK_BANKS',
          evidence: 'CBUAE stress test passed at 38.2% DBR and 80% LTV; 3 banks shortlisted.',
        },
      })
      assert.equal(adv3.statusCode, 200, `Advance to 03_PICK_BANKS failed: ${adv3.body}`)
      assert.equal(adv3.json().case.stage_code, '03_PICK_BANKS')

      // Also test legacy alias '09_NOC_TRUSTEE' normalization & milestone date stamping via web endpoint /api/pipeline/cases/:id/advance
      for (const step of [
        { code: '04_COLLECT_PAPERS', ev: 'Passport, EID, 6m bank statements and salary certificate verified in Vault.' },
        { code: '05_SUBMIT', ev: 'Submitted login package to ENBD RM; portal ref ENBD-2026-9912.' },
        { code: '06_PRE_APPROVAL', ev: 'Written AIP uploaded, valid 60 days.' },
        { code: '07_VALUATION', ev: 'Panel valuer inspected villa; appraised at AED 2,550,000.' },
        { code: '08_FOL', ev: 'Final Offer Letter & CBUAE KFS signed by applicant.' },
        { code: '09_NOC_TRUSTEE', ev: 'Developer e-NOC issued and DLD Trustee slot booked.' },
      ]) {
        const r = await app.inject({
          method: 'POST',
          url: `/api/pipeline/cases/${caseId}/advance`,
          headers: ops.headers,
          payload: { stage_code: step.code, evidence: step.ev },
        })
        assert.equal(r.statusCode, 200, `Advance to ${step.code} failed: ${r.body}`)
      }

      const afterAdv = await app.inject({
        method: 'GET',
        url: '/api/v1/pipeline/cases',
        headers: advisor.headers,
      })
      const updatedCase = (afterAdv.json().cases as any[]).find(c => String(c.id) === caseId)
      assert.equal(updatedCase.stage_code, '09_DEVELOPER_NOC', '09_NOC_TRUSTEE alias must normalize to 09_DEVELOPER_NOC')
      assert.ok(
        Array.isArray(updatedCase.stage_evidence_log) && updatedCase.stage_evidence_log.length >= 6,
        'Expected full stage_evidence_log trail on case',
      )

      const rawCaseRow = q.get<any>(`SELECT submitted_date, preapproval_date, valuation_date, fol_date, bank_status FROM mortgage_cases WHERE id = ?`, Number(caseId))
      assert.ok(rawCaseRow?.submitted_date, 'Expected submitted_date milestone auto-stamped')
      assert.ok(rawCaseRow?.preapproval_date, 'Expected preapproval_date milestone auto-stamped')
      assert.ok(rawCaseRow?.valuation_date, 'Expected valuation_date milestone auto-stamped')
      assert.ok(rawCaseRow?.fol_date, 'Expected fol_date milestone auto-stamped')
    }

    // =========================================================================
    // PART 4: FULL ZERO-GLITCH MOBILE /api/v1/* ENDPOINT SWEEP (ZERO 404s!)
    // =========================================================================
    {
      const checkGet = async (url: string) => {
        const r = await app.inject({ method: 'GET', url, headers: owner.headers })
        assert.equal(r.statusCode, 200, `Expected 200 on GET ${url}, got ${r.statusCode}: ${r.body}`)
        return r.json()
      }

      await checkGet('/api/v1/chat?summary=1')
      const sendCh = await app.inject({
        method: 'POST',
        url: '/api/v1/chat',
        headers: owner.headers,
        payload: { channel: 'general', body: 'Morning mortgage rate briefing ready.' },
      })
      assert.ok(sendCh.statusCode === 200 || sendCh.statusCode === 201)
      const genCh = await checkGet('/api/v1/chat?channel=general')
      assert.ok(Array.isArray(genCh.messages) && genCh.messages.length >= 1)

      const stCh = await app.inject({
        method: 'POST',
        url: '/api/v1/chat/state',
        headers: advisor.headers,
        payload: { channel: 'general', read: true, delivered: true },
      })
      assert.equal(stCh.statusCode, 200)

      await checkGet('/api/v1/notifications')
      await checkGet('/api/v1/office/board')
      await checkGet('/api/v1/office/notes')
      await checkGet('/api/v1/office/commissions')
      await checkGet('/api/v1/office/invoices')
      await checkGet('/api/v1/office/warnings')
      await checkGet('/api/v1/day-log')
      await checkGet('/api/v1/field-gps')
      await checkGet('/api/v1/inside/lead-vault')
      await checkGet('/api/v1/utilities/word-studio')
      await checkGet('/api/v1/utilities/search?q=Khalid')
      await checkGet('/api/v1/pbx/calls')
      await checkGet('/api/v1/external-lines')

      const newTaskRes = await app.inject({
        method: 'POST',
        url: '/api/v1/tasks',
        headers: owner.headers,
        payload: { title: 'Verify FOL conditions', priority: 'High', dueDate: '2026-12-20' },
      })
      assert.ok(newTaskRes.statusCode === 200 || newTaskRes.statusCode === 201)
      const tid = newTaskRes.json().task?.id
      assert.ok(tid)
      const patchTask = await app.inject({
        method: 'PATCH',
        url: `/api/v1/tasks/${tid}`,
        headers: owner.headers,
        payload: { status: 'Done' },
      })
      assert.equal(patchTask.statusCode, 200)
    }

    await app.close()
    console.log('PASS: checkin-whatsapp-and-pipeline-e2e (all 4 parts verified)')
  })
} finally {
  await pgPubSub.close().catch(() => {})
  try {
    ;(testDb as any)?.close?.()
  } catch {
    /* ignore */
  }
  try {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  } catch {
    /* Windows SQLite WAL handle cleanup */
  }
}
