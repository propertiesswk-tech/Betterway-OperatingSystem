import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { openDatabase, runInDb } from '../src/server/db'
import { syncSchema } from '../src/server/schema'
import { checkDbRateLimit, hasLiveAck, pgPubSub, recordLiveAck } from '../src/server/lib/pg-pubsub'
import { setLocalStorageRootForTests, storage } from '../src/server/integrations/storage'

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bw-ecs-multitask-'))
const dbPath = path.join(tmpDir, 'betterway-ecs.db')
const uploadsDir = path.join(tmpDir, 'uploads')
fs.mkdirSync(uploadsDir, { recursive: true })

// Simulate two independent ECS Fargate task DB handles sharing the same backing database
const taskADb = openDatabase(dbPath)
const taskBDb = openDatabase(dbPath)

try {
  runInDb(taskADb, () => {
    syncSchema()
  })

  // 1. DB-backed multi-task rate limiting (app_rate_limits) across Task A and Task B
  const key = 'intake:1.2.3.4'
  for (let i = 1; i <= 5; i++) {
    const dbForHit = i % 2 === 1 ? taskADb : taskBDb
    const res = runInDb(dbForHit, () => checkDbRateLimit(key, 5, 900))
    assert.equal(res.allowed, true, `Hit #${i} must be allowed`)
    assert.equal(res.remaining, 5 - i, `Hit #${i} remaining count mismatch`)
    assert.ok(!Number.isNaN(Date.parse(res.resetAt)), 'resetAt must be valid ISO timestamp')
  }
  const hit6 = runInDb(taskBDb, () => checkDbRateLimit(key, 5, 900))
  assert.equal(hit6.allowed, false, 'Hit #6 across Task B must be blocked by shared DB rate limit')
  assert.equal(hit6.remaining, 0)

  // Window expiry reset check (0 sec / past expiry)
  const shortKey = 'intake:window-reset'
  const r1 = runInDb(taskADb, () => checkDbRateLimit(shortKey, 1, 1))
  assert.equal(r1.allowed, true)
  const r2 = runInDb(taskBDb, () => checkDbRateLimit(shortKey, 1, 1))
  assert.equal(r2.allowed, false)
  // Force window expiry in DB and confirm next hit is allowed again
  runInDb(taskADb, () => {
    taskADb.prepare(`UPDATE app_rate_limits SET expires_at = ? WHERE key = ?`).run(Date.now() - 1000, shortKey)
  })
  const r3 = runInDb(taskBDb, () => checkDbRateLimit(shortKey, 1, 60))
  assert.equal(r3.allowed, true, 'Expired rate-limit window must reset cleanly')

  // 2. DB-backed multi-task FCM live-ack deduplication (live_ack_tokens)
  assert.equal(
    runInDb(taskADb, () => hasLiveAck(101, 'chat:555')),
    false,
    'Unacknowledged event must return false',
  )
  const firstRecorded = runInDb(taskADb, () => recordLiveAck(101, 'chat:555', 'fcm-device-token-1'))
  assert.equal(firstRecorded, true, 'First recordLiveAck must return true')

  // Task B checks before dispatching FCM push -> sees ack from Task A!
  assert.equal(
    runInDb(taskBDb, () => hasLiveAck(101, 'chat:555')),
    true,
    'Task B must see live-ack recorded on Task A to prevent duplicate FCM push',
  )
  const dupRecorded = runInDb(taskBDb, () => recordLiveAck(101, 'chat:555', 'fcm-device-token-1'))
  assert.equal(dupRecorded, false, 'Duplicate recordLiveAck must return false')

  // 3. pgPubSub event delivery & unsubscribe
  const receivedA: unknown[] = []
  const receivedB: unknown[] = []
  const unsubA = pgPubSub.subscribe('chat:thread:7', payload => receivedA.push(payload))
  const unsubB = pgPubSub.subscribe('chat:thread:7', payload => receivedB.push(payload))

  await pgPubSub.publish('chat:thread:7', { messageId: 10, text: 'Hi from Task A' })
  assert.deepEqual(receivedA, [{ messageId: 10, text: 'Hi from Task A' }])
  assert.deepEqual(receivedB, [{ messageId: 10, text: 'Hi from Task A' }])

  unsubA()
  await pgPubSub.publish('chat:thread:7', { messageId: 11, text: 'Follow-up' })
  assert.equal(receivedA.length, 1, 'Unsubscribed handler must not receive subsequent events')
  assert.equal(receivedB.length, 2, 'Active handler must receive subsequent events')
  unsubB()
  await pgPubSub.close()

  // 4. Unified storage adapter local fallback + containment + delete
  setLocalStorageRootForTests(uploadsDir)
  const relPath = 'case-logins/1/doc-01/emirates-id.pdf'
  const sampleBytes = Buffer.from('%PDF-1.4\nBetterway Vault Test\n')
  await storage.putObject(relPath, sampleBytes, 'application/pdf')

  const readBack = await storage.getObject(relPath)
  assert.ok(readBack && readBack.equals(sampleBytes), 'storage.getObject must return exact written bytes')

  const stream = await storage.getStream(relPath)
  assert.ok(stream, 'storage.getStream must return a readable stream')
  const chunks: Buffer[] = []
  for await (const chunk of stream!) chunks.push(Buffer.from(chunk))
  assert.ok(Buffer.concat(chunks).equals(sampleBytes), 'storage.getStream must stream exact written bytes')

  // Path traversal rejections
  for (const badPath of ['../outside.txt', 'case-logins/../../outside.txt', '..\\outside.txt', '/etc/passwd']) {
    await assert.rejects(() => storage.putObject(badPath, sampleBytes, 'application/pdf'), /invalid|traversal/i)
    await assert.rejects(() => storage.getObject(badPath), /invalid|traversal/i)
    await assert.rejects(() => storage.deleteObject(badPath), /invalid|traversal/i)
  }

  await storage.deleteObject(relPath)
  const afterDelete = await storage.getObject(relPath)
  assert.equal(afterDelete, null, 'Deleted object must return null on getObject')
} finally {
  setLocalStorageRootForTests(null)
  taskADb.close()
  taskBDb.close()
  fs.rmSync(tmpDir, { recursive: true, force: true })
}

console.log('PASS: Task 3 ecs-multitask-state verified (DB rate limiting, live-ack deduplication, pgPubSub, local storage containment).')
