import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

process.env.NODE_ENV = 'test'
process.env.BW_DISABLE_GITHUB_RELEASE_LOOKUP = '1'

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bw-batch-d-'))
process.env.DATA_DIR = tmpDir

const { mainDb, openDatabase, q, runInDb } = await import('../src/server/db')
const { syncSchema } = await import('../src/server/schema')
const { seedReference } = await import('../src/server/seed')
const { createSession } = await import('../src/server/auth')
const { buildApp, COOKIE } = await import('../src/server/app')
const { setLocalStorageRootForTests } = await import('../src/server/integrations/storage')

const uploadDir = path.join(tmpDir, 'uploads')
fs.mkdirSync(uploadDir, { recursive: true })
setLocalStorageRootForTests(uploadDir)

const db = openDatabase(path.join(tmpDir, 'batch-d.db'))

try {
  await runInDb(db, async () => {
    syncSchema()
    await seedReference()
    const app = await buildApp(db)

    const ownerUser = db.prepare(`SELECT id, email FROM users WHERE lower(email) = 'warda@betterwaymortgages.ae'`).get() as {
      id: number
      email: string
    }
    const marketingUser = db.prepare(`SELECT id, email FROM users WHERE lower(email) = 'marketing@betterwaymortgages.ae'`).get() as {
      id: number
      email: string
    }
    const advisorUser = db.prepare(`SELECT id, email FROM users WHERE lower(email) = 'advisor1@betterwaymortgages.ae'`).get() as {
      id: number
      email: string
    }
    assert.ok(ownerUser && marketingUser && advisorUser, 'Seeded staff seats must exist')

    const ownerSess = createSession(ownerUser.id, '127.0.0.1', 'batch-d-owner')
    const mktSess = createSession(marketingUser.id, '127.0.0.1', 'batch-d-mkt')
    const advSess = createSession(advisorUser.id, '127.0.0.1', 'batch-d-adv')

    const authHeaders = (tok: string) => ({
      cookie: `${COOKIE}=${tok}`,
      'x-bw-client': 'web',
    })

    // 1. Advisor must NOT be allowed to create team campaigns
    const deniedCamp = await app.inject({
      method: 'POST',
      url: '/api/v1/social-media/campaigns',
      headers: authHeaders(advSess.token),
      payload: { title: 'Unauthorized Campaign', platforms: ['instagram'] },
    })
    assert.equal(deniedCamp.statusCode, 403, 'Regular advisor must be forbidden from creating team campaigns')

    // 2. Owner/Marketing creates a multi-platform campaign
    const createCamp = await app.inject({
      method: 'POST',
      url: '/api/v1/social-media/campaigns',
      headers: authHeaders(ownerSess.token),
      payload: {
        title: 'UAE Q4 Fixed Rate Mortgage Campaign',
        caption: 'Lock competitive UAE fixed mortgage rates across 24 banks with Betterway.',
        hashtags: '#BetterwayMortgages #DubaiMortgage #CBUAE',
        platforms: ['instagram', 'linkedin', 'tiktok'],
        due_date: '2026-12-31',
        priority: 'high',
      },
    })
    assert.equal(createCamp.statusCode, 201, `Campaign creation failed: ${createCamp.body}`)
    const campaign = createCamp.json().campaign
    assert.equal(campaign.title, 'UAE Q4 Fixed Rate Mortgage Campaign')
    assert.deepEqual(campaign.platforms, ['instagram', 'linkedin', 'tiktok'])

    // Verify notification dispatched to advisor
    const advNotif = db
      .prepare(`SELECT id, title FROM notifications WHERE user_id = ? AND link = '/social-media' ORDER BY id DESC LIMIT 1`)
      .get(advisorUser.id) as { id: number; title: string } | undefined
    assert.ok(advNotif && advNotif.title.includes('UAE Q4 Fixed Rate'), 'Staff must receive in-app notification on new campaign')

    // 3. Advisor marks Instagram & LinkedIn posted with proof URLs
    const markIg = await app.inject({
      method: 'POST',
      url: `/api/v1/social-media/campaigns/${campaign.id}/mark-posted`,
      headers: authHeaders(advSess.token),
      payload: {
        platform: 'instagram',
        status: 'posted',
        post_url: 'https://instagram.com/p/betterway-q4-ig',
        notes: 'Posted on feed + story',
      },
    })
    assert.equal(markIg.statusCode, 200, markIg.body)
    assert.equal(markIg.json().post.status, 'posted')

    const markLi = await app.inject({
      method: 'POST',
      url: `/api/v1/social-media/campaigns/${campaign.id}/mark-posted`,
      headers: authHeaders(advSess.token),
      payload: {
        platform: 'linkedin',
        status: 'posted',
        post_url: 'https://linkedin.com/posts/betterway-q4-li',
      },
    })
    assert.equal(markLi.statusCode, 200, markLi.body)

    // 4. Advisor overview shows 2/3 posted, canManage=false, empty complianceMatrix
    const advOverview = await app.inject({
      method: 'GET',
      url: '/api/v1/social-media/overview',
      headers: authHeaders(advSess.token),
    })
    assert.equal(advOverview.statusCode, 200)
    const advBody = advOverview.json()
    assert.equal(advBody.canManage, false)
    assert.deepEqual(advBody.complianceMatrix, [])
    assert.equal(advBody.summary.myPostedCount, 2)
    assert.equal(advBody.summary.myPendingPosts, 1)

    // 5. Marketing overview includes live Team x Platform Compliance Matrix with exact counts & proof links
    const mktOverview = await app.inject({
      method: 'GET',
      url: '/api/v1/social-media/overview',
      headers: authHeaders(mktSess.token),
    })
    assert.equal(mktOverview.statusCode, 200)
    const mktBody = mktOverview.json()
    assert.equal(mktBody.canManage, true)
    assert.ok(mktBody.complianceMatrix.length >= 5, 'Compliance matrix must include active Betterway staff')
    const advMatrixRow = mktBody.complianceMatrix.find((r: any) => Number(r.userId) === advisorUser.id)
    assert.ok(advMatrixRow, 'Advisor row must appear in compliance matrix')
    assert.equal(advMatrixRow.postedCount, 2)
    assert.equal(advMatrixRow.requiredCount, 3)
    assert.equal(advMatrixRow.campaigns[String(campaign.id)].instagram.status, 'posted')
    assert.equal(advMatrixRow.campaigns[String(campaign.id)].instagram.postUrl, 'https://instagram.com/p/betterway-q4-ig')
    assert.equal(advMatrixRow.campaigns[String(campaign.id)].linkedin.status, 'posted')
    assert.equal(advMatrixRow.campaigns[String(campaign.id)].tiktok.status, 'pending')

    // 6. Advisor uploads a video/reel asset via /api/v1/social-media/upload
    const fakeMp4 = Buffer.from('00000018667479706d703432000000006d70343269736f6d', 'hex')
    const uploadRes = await app.inject({
      method: 'POST',
      url: '/api/v1/social-media/upload',
      headers: authHeaders(advSess.token),
      payload: {
        name: 'dubai-mortgage-explainer.mp4',
        mime: 'video/mp4',
        dataBase64: fakeMp4.toString('base64'),
      },
    })
    assert.equal(uploadRes.statusCode, 201, uploadRes.body)
    const uploaded = uploadRes.json()
    assert.match(uploaded.url, /^\/api\/v1\/social-media\/media\/[a-z0-9._-]+\.mp4$/i)
    assert.equal(uploaded.sizeBytes, fakeMp4.byteLength)

    // Media fetch streams exact bytes back for authenticated staff
    const mediaRes = await app.inject({
      method: 'GET',
      url: uploaded.url,
      headers: authHeaders(mktSess.token),
    })
    assert.equal(mediaRes.statusCode, 200)
    assert.equal(mediaRes.headers['content-type'], 'video/mp4')
    assert.deepEqual(mediaRes.rawPayload, fakeMp4)

    // Path traversal guard rejects bad filename
    const badMediaRes = await app.inject({
      method: 'GET',
      url: '/api/v1/social-media/media/..%2F..%2Fetc%2Fpasswd',
      headers: authHeaders(mktSess.token),
    })
    assert.equal(badMediaRes.statusCode, 400, 'Path traversal attempt on social media route must return 400')

    // 7. Advisor submits a reel using the uploaded video
    const subRes = await app.inject({
      method: 'POST',
      url: '/api/v1/social-media/submissions',
      headers: authHeaders(advSess.token),
      payload: {
        title: 'First-Time Buyer 80% LTV Dubai Reel',
        content_type: 'reel',
        target_platforms: ['instagram', 'tiktok', 'youtube_shorts'],
        caption_idea: 'How expat buyers unlock up to 80% LTV under CBUAE rules in Dubai.',
        media_url: uploaded.url,
        media_name: uploaded.name,
        media_mime: uploaded.mime,
        media_size_bytes: uploaded.sizeBytes,
      },
    })
    assert.equal(subRes.statusCode, 201, subRes.body)
    const submission = subRes.json().submission
    assert.equal(submission.status, 'submitted')
    assert.equal(submission.mediaUrl, uploaded.url)

    // 8. Marketing approves & promotes submission directly into a live team campaign!
    const promoteRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/social-media/submissions/${submission.id}/review`,
      headers: authHeaders(mktSess.token),
      payload: {
        status: 'published',
        reviewer_notes: 'Great hook and crisp CBUAE accuracy — promoting to all advisors!',
        promoteToCampaign: true,
      },
    })
    assert.equal(promoteRes.statusCode, 200, promoteRes.body)
    const promoJson = promoteRes.json()
    assert.equal(promoJson.submission.status, 'published')
    assert.ok(promoJson.promotedCampaign, 'promoteToCampaign must create a live social_campaigns row')
    assert.equal(promoJson.promotedCampaign.title, 'First-Time Buyer 80% LTV Dubai Reel')
    assert.equal(promoJson.promotedCampaign.mediaUrl, uploaded.url)
    assert.deepEqual(promoJson.promotedCampaign.platforms, ['instagram', 'tiktok', 'youtube_shorts'])

    // Verify promoted campaign appears in active overview
    const afterPromote = await app.inject({
      method: 'GET',
      url: '/api/v1/social-media/overview',
      headers: authHeaders(advSess.token),
    })
    assert.equal(afterPromote.json().campaigns.length, 2)

    // 9. Public latest-release endpoints return strictly single current latest deployment with 3D icons & zero history arrays
    const mobRel = await app.inject({ method: 'GET', url: '/api/v1/public/mobile-release' })
    assert.equal(mobRel.statusCode, 200)
    const mobJson = mobRel.json()
    assert.equal(mobJson.currentLatestOnly, true)
    assert.equal(mobJson.version, '4.15.0')
    assert.equal(mobJson.build, 68)
    assert.equal(mobJson.iconUrl, '/brand/betterway-os-ios-icon-3d.png')
    assert.equal('releases' in mobJson, false, 'mobile-release must NOT return historical releases array')
    assert.equal('history' in mobJson, false, 'mobile-release must NOT return history array')

    const insideRel = await app.inject({ method: 'GET', url: '/api/v1/public/inside-release' })
    assert.equal(insideRel.statusCode, 200)
    const insideJson = insideRel.json()
    assert.equal(insideJson.currentLatestOnly, true)
    assert.equal(insideJson.version, '1.3.6')
    assert.equal(insideJson.build, 15)
    assert.equal(insideJson.iconUrl, '/brand/betterway-inside-ios-icon-3d.png')
    // The update text belongs to the version: each release needs its own, and an old one is never shown again.
    const { APP_RELEASE_NOTES, releaseNotesFor } = await import('../src/shared/app-release-notes')
    for (const [channel, json] of [['mobile', mobJson], ['inside', insideJson]] as const) {
      const text = APP_RELEASE_NOTES[channel][json.version]
      assert.ok(text, `write what is new in ${channel} ${json.version} in src/shared/app-release-notes.ts before releasing it`)
      assert.equal(json.release.notes, text)
      assert.ok(text.length <= 260, 'the update text fits in a pop-up')
      assert.equal(new Set(Object.values(APP_RELEASE_NOTES[channel])).size, Object.keys(APP_RELEASE_NOTES[channel]).length, 'every version has its own text')
    }
    const kept = q.get<{ value: string }>(`SELECT value FROM settings WHERE key = 'release:mobile_latest'`)?.value
    q.run(`INSERT INTO settings(key, value, updated_at) VALUES ('release:mobile_latest', ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`, JSON.stringify({ version: '4.14.0', build: 67, notes: 'Text of an older version.', publishedAt: '' }), new Date().toISOString())
    const phone = await app.inject({ method: 'GET', url: '/api/v1/mobile/update-status', headers: { ...authHeaders(advSess.token), 'x-bw-client': 'native', 'x-bw-app-build': '63' } })
    assert.equal(phone.json().latestVersion, '4.14.0')
    assert.equal(phone.json().releaseNotes, APP_RELEASE_NOTES.mobile['4.14.0'], 'a text saved with an earlier release does not hide the text of this version')
    if (kept) q.run(`UPDATE settings SET value = ? WHERE key = 'release:mobile_latest'`, kept)
    else q.run(`DELETE FROM settings WHERE key = 'release:mobile_latest'`)
    assert.equal(releaseNotesFor('mobile', '9.9.9', ' Sent with the release. '), 'Sent with the release.')
    assert.equal(releaseNotesFor('mobile', '9.9.9'), 'Improvements and small fixes.')
    assert.equal('releases' in insideJson, false, 'inside-release must NOT return historical releases array')
    assert.equal('history' in insideJson, false, 'inside-release must NOT return history array')

    await app.close()
    console.log(
      'PASS: Batch D Social Media lifecycle (campaign, mark-posted, compliance matrix, video upload, promote-to-campaign) & Latest-Only 3D App Releases verified!',
    )
  })
} finally {
  setLocalStorageRootForTests(null)
  try {
    db.close()
  } catch {
    /* ignore */
  }
  try {
    mainDb.close()
  } catch {
    /* ignore */
  }
  try {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  } catch {
    /* ignore Windows file-lock race */
  }
}
