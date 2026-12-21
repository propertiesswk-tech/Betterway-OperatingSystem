// Files on a record (task, enquiry, mortgage case, case file, Owner approval): who may list, open, add and remove them,
// which file types are refused, and that a file opens inline in its own format.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

process.env.BW_DEFAULT_STAFF_PASSWORD = 'BetterwayRecordFiles2026!'
process.env.BW_SESSION_SECRET = 'bw-record-files-session-secret-2026'

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bw-record-files-'))
const { isPg, openDatabase, openPg, q, runInDb } = await import('../src/server/db')
const { pgPubSub } = await import('../src/server/lib/pg-pubsub')
const { syncSchema } = await import('../src/server/schema')
const { seedReference } = await import('../src/server/seed')
const { setLocalStorageRootForTests } = await import('../src/server/integrations/storage')
const { buildApp, COOKIE } = await import('../src/server/app')
const { liveDataArea } = await import('../src/server/lib/live-data')

setLocalStorageRootForTests(path.join(tmpDir, 'uploads'))
const testDb = isPg ? openPg(`bw_test_recfiles_${Date.now().toString(36)}`) : openDatabase(path.join(tmpDir, 'record-files.db'))

const PDF = Buffer.from('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n', 'utf8')

/** A multipart body: text fields in order, then one file. */
function multipart(fields: Record<string, string>, file: { name: string; type: string; body: Buffer } | null) {
  const boundary = `----bwtest${Math.random().toString(16).slice(2)}`
  const parts: Buffer[] = []
  for (const [k, v] of Object.entries(fields)) {
    parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`, 'utf8'))
  }
  if (file) {
    parts.push(
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${file.name}"\r\nContent-Type: ${file.type}\r\n\r\n`, 'utf8'),
      file.body,
      Buffer.from('\r\n', 'utf8'),
    )
  }
  parts.push(Buffer.from(`--${boundary}--\r\n`, 'utf8'))
  return { payload: Buffer.concat(parts), contentType: `multipart/form-data; boundary=${boundary}` }
}

try {
  await runInDb(testDb, async () => {
    syncSchema()
    await seedReference()
    const app = await buildApp()
    const password = process.env.BW_DEFAULT_STAFF_PASSWORD!

    type Who = { id: number; headers: Record<string, string> }
    const login = async (email: string): Promise<Who> => {
      const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password } })
      assert.equal(res.statusCode, 200, `Login failed for ${email}: ${res.body}`)
      const raw = res.headers['set-cookie']
      const list = Array.isArray(raw) ? raw : raw ? [String(raw)] : []
      const cookie = list.map(l => l.split(';')[0] ?? '').find(c => c.startsWith(`${COOKIE}=`)) ?? ''
      return { id: Number(JSON.parse(res.body).user?.id), headers: { cookie, 'x-bw-client': 'web' } }
    }
    const call = async (who: Who, method: string, url: string, payload?: unknown) => {
      const res = await app.inject({ method: method as 'GET', url, headers: who.headers, ...(payload ? { payload: payload as object } : {}) })
      let json: any = {}
      try {
        json = JSON.parse(res.body)
      } catch {
        /* not json */
      }
      return { status: res.statusCode, json, body: res.body, headers: res.headers, raw: res.rawPayload }
    }
    const upload = async (who: Who, fields: Record<string, string>, file: { name: string; type: string; body: Buffer } | null, url = '/api/v1/files') => {
      const { payload, contentType } = multipart(fields, file)
      const res = await app.inject({ method: 'POST', url, headers: { ...who.headers, 'content-type': contentType }, payload })
      let json: any = {}
      try {
        json = JSON.parse(res.body)
      } catch {
        /* not json */
      }
      return { status: res.statusCode, json, body: res.body }
    }
    const pdf = (name = 'payslip.pdf') => ({ name, type: 'application/pdf', body: PDF })
    const list = (who: Who, type: string, id: string | number) => call(who, 'GET', `/api/v1/files?type=${type}&id=${encodeURIComponent(String(id))}`)
    const fileRows = () => Number(q.val<number>(`SELECT COUNT(*) FROM attachments WHERE link_entity IS NOT NULL AND deleted_at IS NULL`) ?? 0)

    const owner = await login('warda@betterwaymortgages.ae')
    const manager = await login('manager@betterwaymortgages.ae')
    const advisor = await login('advisor1@betterwaymortgages.ae')
    const advisor2 = await login('advisor2@betterwaymortgages.ae')

    // ---- 1. Task: the assignee adds a file and opens it inline, in its own format ----
    const created = await call(advisor, 'POST', '/api/v1/tasks', { title: 'Collect salary certificate', assignedTo: advisor.id })
    assert.equal(created.status, 201, created.body)
    const taskId = String(created.json.task.id)

    const up = await upload(advisor, { type: 'task', id: taskId, category: 'KYC' }, pdf())
    assert.equal(up.status, 201, up.body)
    const file = up.json.file
    assert.equal(file.name, 'payslip.pdf')
    assert.equal(file.mimeType, 'application/pdf')
    assert.equal(file.category, 'KYC')
    assert.equal(file.sizeBytes, PDF.byteLength)
    assert.equal(file.url, `/api/v1/files/${file.id}`)
    assert.equal(file.canDelete, true)

    const listed = await list(advisor, 'task', taskId)
    assert.equal(listed.status, 200, listed.body)
    assert.equal(listed.json.files.length, 1)
    assert.ok(listed.json.files[0].uploadedBy, 'shows who added it')

    const view = await call(advisor, 'GET', file.url)
    assert.equal(view.status, 200, view.body)
    assert.equal(view.headers['content-type'], 'application/pdf')
    assert.match(String(view.headers['content-disposition']), /^inline; filename="payslip\.pdf"/)
    assert.equal(view.headers['x-content-type-options'], 'nosniff')
    assert.match(String(view.headers['content-security-policy']), /sandbox/)
    assert.match(String(view.headers['cache-control']), /no-store/)
    assert.ok(view.raw.toString('utf8').startsWith('%PDF-1.4'), 'the stored bytes come back unchanged')

    // ---- 2. Someone who cannot open the task cannot see, open, add to or remove its files ----
    assert.equal((await list(advisor2, 'task', taskId)).status, 404)
    assert.equal((await call(advisor2, 'GET', file.url)).status, 404)
    assert.equal((await call(advisor2, 'DELETE', file.url)).status, 404)
    const before = fileRows()
    assert.equal((await upload(advisor2, { type: 'task', id: taskId }, pdf())).status, 404)
    assert.equal(fileRows(), before, 'a refused upload stores nothing')
    assert.equal((await call(advisor2, 'GET', `/api/v1/tasks/${taskId}`)).status, 404)
    const taskView = await call(advisor, 'GET', `/api/v1/tasks/${taskId}`)
    assert.equal(taskView.status, 200, taskView.body)
    assert.equal(taskView.json.task.attachmentCount, 1)

    // ---- 3. File types that could run in a browser are refused; bad requests are refused ----
    for (const bad of [
      { name: 'page.html', type: 'text/html' },
      { name: 'logo.svg', type: 'image/svg+xml' },
      { name: 'invoice.pdf', type: 'text/html' },
      { name: 'setup.apk', type: 'application/octet-stream' },
      { name: 'run.js', type: 'application/javascript' },
    ]) {
      const res = await upload(advisor, { type: 'task', id: taskId }, { ...bad, body: Buffer.from('<b>x</b>') })
      assert.equal(res.status, 400, `${bad.name} (${bad.type}) must be refused: ${res.body}`)
    }
    for (const ok of [
      { name: 'Liabilities letter.docx', type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' },
      { name: 'Bank statement.xlsx', type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' },
      { name: 'Offer.pptx', type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' },
      { name: 'Scan.heic', type: 'image/heic' },
      { name: 'Voice note.m4a', type: 'audio/mp4' },
    ]) {
      const res = await upload(advisor, { type: 'task', id: taskId }, { ...ok, body: Buffer.from('PK\x03\x04') })
      assert.equal(res.status, 201, `${ok.name} must be accepted: ${res.body}`)
      assert.equal((await call(advisor, 'DELETE', res.json.file.url)).status, 200)
    }
    const charset = await upload(advisor, { type: 'task', id: taskId }, { name: 'note.htm.txt', type: 'text/html; charset=utf-8', body: Buffer.from('<b>x</b>') })
    assert.equal(charset.status, 400, 'a type with parameters is still checked')
    assert.equal((await upload(advisor, {}, pdf())).status, 400, 'type and id come before the file')
    assert.equal((await upload(advisor, { type: 'task', id: taskId }, null)).status, 400, 'no file')
    assert.equal((await upload(advisor, { type: 'task', id: taskId }, { name: 'empty.pdf', type: 'application/pdf', body: Buffer.alloc(0) })).status, 400)
    assert.equal((await upload(advisor, { type: 'nope', id: taskId }, pdf())).status, 400, 'unknown record type')
    assert.equal((await call(advisor, 'POST', '/api/v1/files', { type: 'task', id: taskId })).status, 400, 'JSON is not a file')
    const big = await upload(advisor, { type: 'task', id: taskId }, { name: 'scan.pdf', type: 'application/pdf', body: Buffer.alloc(25 * 1024 * 1024 + 1, 1) })
    assert.equal(big.status, 413, big.body)
    assert.equal((await list(advisor, 'task', taskId)).json.files.length, 1, 'refused uploads leave the list as it was')

    // ---- 4. Removing: whoever added the file, or an Owner ----
    const mgrUp = await upload(manager, { type: 'task', id: taskId }, { name: 'site-visit.jpg', type: 'image/jpeg', body: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]) })
    assert.equal(mgrUp.status, 201, 'a team manager may add to the task')
    const mgrFile = mgrUp.json.file
    const advisorSees = (await list(advisor, 'task', taskId)).json.files.find((f: any) => f.id === mgrFile.id)
    assert.equal(advisorSees.canDelete, false)
    assert.equal((await call(advisor, 'DELETE', mgrFile.url)).status, 403, 'the assignee cannot remove the manager’s file')
    assert.equal((await call(advisor, 'GET', mgrFile.url)).headers['content-type'], 'image/jpeg', 'a photo opens as a photo')

    const tasks = await call(advisor, 'GET', '/api/v1/tasks')
    assert.equal(tasks.status, 200, tasks.body)
    const row = (tasks.json.tasks ?? []).find((t: any) => String(t.id) === taskId)
    assert.ok(row, 'the task is in the list')
    assert.equal(row.attachmentCount, 2, 'task rows carry their file count')

    assert.equal((await call(manager, 'DELETE', mgrFile.url)).status, 200)
    assert.equal((await call(owner, 'DELETE', file.url)).status, 200, 'an Owner may remove any file')
    assert.equal((await list(advisor, 'task', taskId)).json.files.length, 0)
    assert.equal((await call(advisor, 'GET', file.url)).status, 404, 'a removed file no longer opens')

    // ---- 5. Enquiry: same rule as the enquiry screen ----
    const lead = await call(advisor, 'POST', '/api/e/leads', { company: 'Omar Saleh', contact_name: 'Omar Saleh', phone: '+971502223344', source: 'Referral', owner_id: advisor.id })
    assert.equal(lead.status, 201, lead.body)
    const leadId = String(lead.json.id ?? lead.json.row?.id ?? lead.json.record?.id)
    assert.ok(Number(leadId) > 0, `lead id from ${lead.body}`)
    assert.equal((await upload(advisor, { type: 'enquiry', id: leadId }, pdf('emirates-id.pdf'))).status, 201)
    assert.equal((await list(advisor2, 'enquiry', leadId)).status, 404, 'another advisor cannot see it')
    const mgrLeadList = await list(manager, 'enquiry', leadId)
    assert.equal(mgrLeadList.status, 200, mgrLeadList.body)
    assert.equal(mgrLeadList.json.files.length, 1)

    // ---- 6. Mortgage case: the advisor on the case, leaders and Owners ----
    const now = new Date().toISOString()
    const caseId = q.insert(
      `INSERT INTO mortgage_cases (case_no, client_name, stage, advisor_id, created_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?)`,
      'BW-REF-2026-FILES1',
      'Omar Saleh',
      '01_LEAD',
      advisor.id,
      advisor.id,
      now,
      now,
    )
    assert.equal((await upload(advisor, { type: 'case', id: String(caseId) }, pdf('valuation.pdf'))).status, 201)
    assert.equal((await list(advisor2, 'case', caseId)).status, 404)
    assert.equal((await list(manager, 'case', caseId)).json.files.length, 1)
    assert.equal((await list(owner, 'case', caseId)).json.files.length, 1)
    assert.equal((await list(advisor, 'case', 999_999)).status, 404, 'a missing case is not found')

    // ---- 7. Case file: checklist documents show next to the other files ----
    const cl = await call(advisor, 'POST', '/api/v1/case-logins', {
      propertyDetails: { emirate: 'Dubai', community: 'JVC', propertyValueAed: 1_800_000, requestedLoanAed: 1_440_000 },
      mainApplicant: { fullName: 'Omar Saleh', phone: '+971502223344', monthlyIncomeAed: 30_000 },
    })
    assert.equal(cl.status, 201, cl.body)
    const caseLogin = cl.json.caseLogin
    const docId = String(caseLogin.documents[0].id)
    const docUp = await upload(advisor, { docId }, pdf('passport.pdf'), `/api/v1/case-logins/${caseLogin.id}/documents`)
    assert.ok(docUp.status < 300, docUp.body)
    assert.equal((await upload(advisor, { type: 'case_file', id: String(caseLogin.id) }, pdf('bank-statement.pdf'))).status, 201)
    const clFiles = await list(advisor, 'case_file', caseLogin.id)
    assert.equal(clFiles.status, 200, clFiles.body)
    const checklist = clFiles.json.files.filter((f: any) => f.checklist)
    assert.equal(checklist.length, 1, 'the uploaded checklist document is listed')
    assert.equal(checklist[0].name, 'passport.pdf')
    assert.equal(checklist[0].canDelete, false, 'checklist documents are replaced from the checklist, not removed here')
    assert.match(checklist[0].url, new RegExp(`^/api/v1/case-logins/${caseLogin.id}/documents/[^/]+/file$`))
    assert.equal((await call(advisor, 'GET', checklist[0].url)).status, 200, 'the checklist link opens')
    assert.equal(clFiles.json.files.filter((f: any) => !f.checklist).length, 1)
    assert.equal((await list(advisor2, 'case_file', caseLogin.id)).status, 404)

    // ---- 8. Owner approvals: Owners only ----
    assert.equal((await list(owner, 'approval', 'payout:1')).status, 200)
    assert.equal((await list(advisor, 'approval', 'payout:1')).status, 404)
    assert.equal((await list(manager, 'approval', 'payout:1')).status, 404)
    assert.equal((await list(owner, 'approval', 'nonsense:1')).status, 404, 'unknown decision kind')
    const appr = await upload(owner, { type: 'approval', id: 'payout:1' }, pdf('payout-sheet.pdf'))
    assert.equal(appr.status, 201, appr.body)
    assert.equal((await call(owner, 'GET', appr.json.file.url)).status, 200)
    assert.equal((await call(manager, 'GET', appr.json.file.url)).status, 404, 'staff cannot open an Owner decision file')

    // ---- 9. A saved file refreshes open phones' Files lists ----
    assert.equal(liveDataArea('/api/v1/files'), 'files')
    assert.equal(liveDataArea('/api/v1/files/12'), 'files')

    // ---- 10. The web file link /api/files/:id follows the same rules (it used to open any file for any login) ----
    const webUp = async (who: Who, fields: Record<string, string>, file = pdf('note.pdf')) => upload(who, fields, file, '/api/files/upload')
    const loose = await webUp(advisor, { entity: 'attachments', category: 'General' })
    assert.equal(loose.status, 201, loose.body)
    const looseUrl = `/api/files/${loose.json.id}`
    assert.equal((await call(advisor, 'GET', looseUrl)).status, 200, 'the person who added it')
    assert.equal((await call(owner, 'GET', looseUrl)).status, 200, 'an Owner')
    assert.equal((await call(advisor2, 'GET', looseUrl)).status, 404, 'anyone else: not found')
    assert.equal((await call(manager, 'GET', looseUrl)).status, 404)

    // Chat: members of a chat where the file was shared may open it; nobody else.
    const at = new Date().toISOString()
    const threadId = q.insert(`INSERT INTO chat_threads (title, kind, created_by, created_at) VALUES (?,?,?,?)`, 'Files test', 'group', advisor.id, at)
    for (const u of [advisor, advisor2]) q.run(`INSERT INTO chat_members (thread_id, user_id, joined_at) VALUES (?,?,?)`, threadId, u.id, at)
    const sent = await call(advisor, 'POST', `/api/chat/threads/${threadId}/messages`, { body: 'Payslip attached', file_id: loose.json.id })
    assert.ok(sent.status < 300, sent.body)
    assert.equal((await call(advisor2, 'GET', looseUrl)).status, 200, 'a member of the chat')
    assert.equal((await call(manager, 'GET', looseUrl)).status, 404, 'not in the chat')
    // Sharing a file into a chat by id: only the person who added it (or an Owner).
    const mgrFileUp = await webUp(manager, { entity: 'attachments' }, pdf('manager-only.pdf'))
    const hijack = await call(advisor, 'POST', `/api/chat/threads/${threadId}/messages`, { body: 'look', file_id: mgrFileUp.json.id })
    assert.equal(hijack.status, 403, 'cannot share another person’s file into a chat')
    assert.equal((await call(advisor, 'GET', `/api/files/${mgrFileUp.json.id}`)).status, 404)
    // Removing: the uploader or an Owner; a chat member who can open it cannot remove it.
    assert.equal((await call(advisor2, 'DELETE', looseUrl)).status, 403)
    assert.equal((await call(manager, 'DELETE', `/api/files/${mgrFileUp.json.id}`)).status, 200)

    // Files on a record: whoever can open the record. Advisors only see their own enquiries.
    const leadFile = await webUp(advisor, { entity: 'leads', record_id: leadId }, pdf('salary.pdf'))
    assert.equal(leadFile.status, 201, leadFile.body)
    const leadUrl = `/api/files/${leadFile.json.id}`
    assert.equal((await call(advisor2, 'GET', leadUrl)).status, 404, 'another advisor')
    assert.equal((await call(manager, 'GET', leadUrl)).status, 200, 'a manager who can open the enquiry')
    const before2 = fileRows()
    assert.equal((await webUp(advisor2, { entity: 'leads', record_id: leadId })).status, 404, 'cannot add to someone else’s enquiry')
    assert.equal(fileRows(), before2, 'nothing stored')
    // Phone-app files open on the web link with the phone's rules.
    const phoneFile = await upload(advisor, { type: 'task', id: taskId }, pdf('task-note.pdf'))
    assert.equal((await call(advisor, 'GET', `/api/files/${phoneFile.json.file.id}`)).status, 200)
    assert.equal((await call(advisor2, 'GET', `/api/files/${phoneFile.json.file.id}`)).status, 404)
    // HR records stay with HR and the Owners.
    const hrFile = q.insert(
      `INSERT INTO attachments(file_name, category, link_entity, link_id, size, mime, stored_name, doc_version, created_at, updated_at, created_by)
       VALUES ('visa.pdf', 'HR', 'employees', 1, 10, 'application/pdf', 'missing-key', 1, ?, ?, ?)`,
      at,
      at,
      owner.id,
    )
    assert.equal((await call(advisor, 'GET', `/api/files/${hrFile}`)).status, 404)
    assert.equal((await call(manager, 'GET', `/api/files/${hrFile}`)).status, 404)

    // A file stored as a web page is downloaded, never shown on this site; such uploads are refused.
    assert.equal((await webUp(advisor, { entity: 'attachments' }, { name: 'invoice.pdf', type: 'text/html', body: Buffer.from('<script>x</script>') })).status, 400)
    assert.equal((await webUp(advisor, { entity: 'attachments' }, { name: 'logo.svg', type: 'image/svg+xml', body: Buffer.from('<svg/>') })).status, 400)
    const { storage } = await import('../src/server/integrations/storage')
    const htmlKey = `attachments/test-${Date.now()}.html`
    await storage.putObject(htmlKey, Buffer.from('<script>alert(1)</script>'), 'text/html')
    const htmlId = q.insert(
      `INSERT INTO attachments(file_name, category, link_entity, link_id, size, mime, stored_name, doc_version, created_at, updated_at, created_by)
       VALUES ('page.html', 'Chat Attachment', 'attachments', NULL, 25, 'text/html', ?, 1, ?, ?, ?)`,
      htmlKey,
      at,
      at,
      advisor.id,
    )
    const htmlView = await call(advisor, 'GET', `/api/files/${htmlId}`)
    assert.equal(htmlView.status, 200, htmlView.body)
    assert.equal(htmlView.headers['content-type'], 'application/octet-stream')
    assert.match(String(htmlView.headers['content-disposition']), /^attachment;/)
    assert.equal(htmlView.headers['x-content-type-options'], 'nosniff')

    await app.close()
  })
  console.log('PASS: record files (task, enquiry, case, case file and approval files: access, file types, inline view, removal)')
} finally {
  await pgPubSub.close()
  if (isPg) (testDb as any).dropSchema?.()
  testDb.close()
  fs.rmSync(tmpDir, { recursive: true, force: true })
}
