import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

process.env.NODE_ENV = 'test'
process.env.BW_DEFAULT_STAFF_PASSWORD = 'BetterwayCallTest2026!'
process.env.BW_SESSION_SECRET = 'bw-call-test-session-secret-2026'
process.env.LIVEKIT_URL = 'wss://mortgagesbetterway-test.livekit.cloud'
process.env.LIVEKIT_API_KEY = 'APItestBetterwayKey123'
process.env.LIVEKIT_API_SECRET = 'SecretBetterwayLiveKitTestKey0123456789abcdef'

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bw-inside-calls-'))
const dbPath = path.join(tmpDir, 'betterway-calls.db')
const uploadsDir = path.join(tmpDir, 'uploads')
fs.mkdirSync(uploadsDir, { recursive: true })

const { isPg, openDatabase, openPg, q, runInDb } = await import('../src/server/db')
const { pgPubSub } = await import('../src/server/lib/pg-pubsub')
const { liveScope, notify } = await import('../src/server/notify')
const { syncSchema } = await import('../src/server/schema')
const { seedReference } = await import('../src/server/seed')
const { setLocalStorageRootForTests } = await import('../src/server/integrations/storage')
const { buildApp } = await import('../src/server/app')

setLocalStorageRootForTests(uploadsDir)
const pgSchema = `bw_test_calls_${Date.now().toString(36)}`
const testDb = isPg ? openPg(pgSchema) : openDatabase(dbPath)

try {
  await runInDb(testDb, async () => {
    syncSchema()
    await seedReference()
    await pgPubSub.awaitReady()

    const app = await buildApp(testDb)
    const pw = process.env.BW_DEFAULT_STAFF_PASSWORD!

    async function loginBearer(email: string): Promise<{ token: string; userId: number; headers: Record<string, string> }> {
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: { email, password: pw },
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
          'x-bw-app': 'inside',
        },
      }
    }

    const caller = await loginBearer('manager@betterwaymortgages.ae')
    const callee = await loginBearer('operations@betterwaymortgages.ae')
    const peer3 = await loginBearer('advisor1@betterwaymortgages.ae')

    // -----------------------------------------------------------------------
    // 1. Live notification channel parity (`notify:<scope>:<uid>`)
    // -----------------------------------------------------------------------
    const receivedNotifs: any[] = []
    const unsubNotif = pgPubSub.subscribe(`notify:${liveScope()}:${callee.userId}`, ev => {
      receivedNotifs.push(ev)
    })
    notify(callee.userId, 'Desk Call Ping', 'Testing inside SSE notification channel', '/inside', 'call')
    await new Promise(r => setTimeout(r, 80))
    unsubNotif()
    assert.ok(receivedNotifs.length >= 1, 'notify() must publish to notify:<scope>:<userId> so /api/inside/stream receives live notifications')

    // -----------------------------------------------------------------------
    // 2. 1:1 Betterway Inside call (`POST /api/v1/calls`) rings callee via SSE & GET /api/v1/calls
    // -----------------------------------------------------------------------
    const calleeEvents: any[] = []
    const callerEvents: any[] = []
    const unsubCallee = pgPubSub.subscribe(`chat:${liveScope()}:${callee.userId}`, ev => calleeEvents.push(ev))
    const unsubCaller = pgPubSub.subscribe(`chat:${liveScope()}:${caller.userId}`, ev => callerEvents.push(ev))

    const startRes = await app.inject({
      method: 'POST',
      url: '/api/v1/calls',
      headers: caller.headers,
      payload: {
        entity: 'team_call',
        record_id: callee.userId,
        title: 'Operations Desk',
        callee_user_id: callee.userId,
        kind: 'video',
      },
    })
    assert.equal(startRes.statusCode, 201, `POST /api/v1/calls failed: ${startRes.body}`)
    const startBody = startRes.json()
    assert.equal(startBody.ok, true)
    assert.ok(startBody.id, 'POST /api/v1/calls must return call id')
    assert.ok(startBody.roomName, 'POST /api/v1/calls must return LiveKit roomName')
    assert.ok(startBody.call, 'POST /api/v1/calls must also return normalized call record')
    assert.equal(startBody.call.status, 'ringing')
    assert.equal(startBody.call.video, true)
    const callId = String(startBody.id)

    await new Promise(r => setTimeout(r, 80))
    const ringEvt = calleeEvents.find(e => e?.type === 'call' && String(e?.call?.id ?? e?.id) === callId)
    assert.ok(ringEvt, 'POST /api/v1/calls must publish SSE chat { type: "call" } event to callee')
    assert.equal(ringEvt.call.status, 'ringing')
    assert.equal(ringEvt.call.roomName, startBody.roomName)
    assert.equal(String(ringEvt.call.calleeId), String(callee.userId))
    assert.equal(String(ringEvt.call.callerId), String(caller.userId))

    // GET /api/v1/calls returns ringing call for callee, null for unrelated peer3
    const ringingForCallee = await app.inject({
      method: 'GET',
      url: '/api/v1/calls',
      headers: callee.headers,
    })
    assert.equal(ringingForCallee.statusCode, 200, `GET /api/v1/calls failed: ${ringingForCallee.body}`)
    assert.equal(String(ringingForCallee.json().call?.id), callId)
    assert.equal(ringingForCallee.json().call?.status, 'ringing')

    const ringingForPeer3 = await app.inject({
      method: 'GET',
      url: '/api/v1/calls',
      headers: peer3.headers,
    })
    assert.equal(ringingForPeer3.statusCode, 200)
    assert.equal(ringingForPeer3.json().call, null, 'Uninvited user must not see someone else ringing call')

    // GET /api/v1/calls?id=<callId> returns call state + minted LiveKit credentials
    const detailCaller = await app.inject({
      method: 'GET',
      url: `/api/v1/calls?id=${encodeURIComponent(callId)}`,
      headers: caller.headers,
    })
    assert.equal(detailCaller.statusCode, 200)
    assert.equal(String(detailCaller.json().call?.id), callId)
    assert.ok(detailCaller.json().livekit?.token, 'Caller GET /api/v1/calls?id= must include minted LiveKit JWT')
    assert.equal(detailCaller.json().livekit?.url, process.env.LIVEKIT_URL)

    // Callee accepts call
    const acceptRes = await app.inject({
      method: 'POST',
      url: '/api/v1/calls',
      headers: callee.headers,
      payload: { action: 'accept', callId },
    })
    assert.equal(acceptRes.statusCode, 200, `Accept failed: ${acceptRes.body}`)
    assert.equal(acceptRes.json().call?.status, 'accepted')
    assert.ok(acceptRes.json().call?.answeredAt, 'Accepted call must record answeredAt timestamp')

    await new Promise(r => setTimeout(r, 80))
    assert.ok(
      callerEvents.some(e => e?.type === 'call' && String(e?.call?.id) === callId && e?.call?.status === 'accepted'),
      'Caller must receive SSE accepted state update when callee answers',
    )

    // Caller ends call
    const endRes = await app.inject({
      method: 'POST',
      url: '/api/v1/calls',
      headers: caller.headers,
      payload: { action: 'end', callId },
    })
    assert.equal(endRes.statusCode, 200)
    assert.equal(endRes.json().call?.status, 'ended')

    await new Promise(r => setTimeout(r, 80))
    assert.ok(
      calleeEvents.some(e => e?.type === 'call' && String(e?.call?.id) === callId && e?.call?.status === 'ended'),
      'Callee must receive SSE ended state update when caller hangs up',
    )

    // -----------------------------------------------------------------------
    // 3. Lock-screen / notification Decline via /api/inside/live-ack transitions call to declined
    // -----------------------------------------------------------------------
    callerEvents.length = 0
    const call2Res = await app.inject({
      method: 'POST',
      url: '/api/v1/calls',
      headers: caller.headers,
      payload: {
        action: 'start',
        calleeId: String(callee.userId),
        video: false,
      },
    })
    assert.equal(call2Res.statusCode, 201)
    const call2Id = String(call2Res.json().call.id)

    const ackDeclineRes = await app.inject({
      method: 'POST',
      url: '/api/inside/live-ack',
      headers: callee.headers,
      payload: { eventId: `call:decline:${call2Id}`, ttlSec: 120 },
    })
    assert.equal(ackDeclineRes.statusCode, 200)

    await new Promise(r => setTimeout(r, 80))
    const call2Detail = await app.inject({
      method: 'GET',
      url: `/api/v1/calls?id=${encodeURIComponent(call2Id)}`,
      headers: caller.headers,
    })
    assert.equal(call2Detail.json().call?.status, 'declined', 'Lock-screen live-ack call:decline:<id> must mark 1:1 call declined')
    assert.ok(
      callerEvents.some(e => e?.type === 'call' && String(e?.call?.id) === call2Id && e?.call?.status === 'declined'),
      'Caller must be notified immediately when callee declines from lock screen',
    )

    // -----------------------------------------------------------------------
    // 4. Group Call (`user_ids`) rings all invitees; 1 decline keeps group call alive
    // -----------------------------------------------------------------------
    calleeEvents.length = 0
    const peer3Events: any[] = []
    const unsubPeer3 = pgPubSub.subscribe(`chat:${liveScope()}:${peer3.userId}`, ev => peer3Events.push(ev))

    const grpRes = await app.inject({
      method: 'POST',
      url: '/api/v1/calls',
      headers: caller.headers,
      payload: {
        entity: 'team_call',
        title: 'Group Advisory Standup',
        user_ids: [callee.userId, peer3.userId],
        kind: 'voice',
      },
    })
    assert.equal(grpRes.statusCode, 201)
    const grpId = String(grpRes.json().id)
    assert.ok(grpRes.json().call?.group, 'Group call must include group metadata')

    await new Promise(r => setTimeout(r, 80))
    assert.ok(calleeEvents.some(e => e?.type === 'call' && String(e?.call?.id) === grpId), 'Invitee 1 must receive group call ring')
    assert.ok(peer3Events.some(e => e?.type === 'call' && String(e?.call?.id) === grpId), 'Invitee 2 must receive group call ring')

    // Invitee 1 declines -> call stays ringing for Invitee 2
    const grpDecline1 = await app.inject({
      method: 'POST',
      url: '/api/v1/calls',
      headers: callee.headers,
      payload: { action: 'decline', callId: grpId },
    })
    assert.equal(grpDecline1.statusCode, 200)
    assert.equal(grpDecline1.json().call?.status, 'ringing', 'Group call must continue ringing for remaining invitees after 1 decline')

    // Invitee 2 accepts -> call becomes accepted
    const grpAccept2 = await app.inject({
      method: 'POST',
      url: '/api/v1/calls',
      headers: peer3.headers,
      payload: { action: 'accept', callId: grpId },
    })
    assert.equal(grpAccept2.statusCode, 200)
    assert.equal(grpAccept2.json().call?.status, 'accepted')
    assert.ok(grpAccept2.json().call?.group?.joined?.includes(String(peer3.userId)))

    // -----------------------------------------------------------------------
    // 5. Outbound `/api/pbx/call` exposes `pbxConfigured` for native/web tel: fallback
    // -----------------------------------------------------------------------
    const pbxRes = await app.inject({
      method: 'POST',
      url: '/api/pbx/call',
      headers: caller.headers,
      payload: { to: '+971501234567', contact_name: 'Dubai Marina Borrower' },
    })
    assert.equal(pbxRes.statusCode, 201)
    assert.equal(pbxRes.json().ok, true)
    assert.equal(pbxRes.json().pbxConfigured, false, 'POST /api/pbx/call must report pbxConfigured=false when SIP trunk is not configured')

    unsubCallee()
    unsubCaller()
    unsubPeer3()
    await app.close()
  })

  console.log('PASS: Betterway Inside & Mobile LiveKit 1:1/group calling, SSE ringing, lock-screen decline, and PBX fallback verified!')
} finally {
  await pgPubSub.close()
  if (isPg) {
    try {
      await (testDb as any).pool?.query?.(`DROP SCHEMA IF EXISTS "${pgSchema}" CASCADE`)
    } catch {
      /* ignore */
    }
  }
  testDb.close()
  fs.rmSync(tmpDir, { recursive: true, force: true })
}
