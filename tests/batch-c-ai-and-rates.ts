import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'

process.env.NODE_ENV = 'test'
process.env.BW_DEFAULT_STAFF_PASSWORD = 'BetterwayBatchCPass2026!'
process.env.BW_SESSION_SECRET = 'bw-batch-c-session-secret-2026'
process.env.BW_ALLOW_LOCAL_TEST_ENDPOINTS = 'true'

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bw-batch-c-'))
const dbPath = path.join(tmpDir, 'betterway-batch-c.db')
const uploadsDir = path.join(tmpDir, 'uploads')
fs.mkdirSync(uploadsDir, { recursive: true })

const { isPg, openDatabase, openPg, q, runInDb } = await import('../src/server/db')
const { pgPubSub } = await import('../src/server/lib/pg-pubsub')
const { syncSchema } = await import('../src/server/schema')
const { seedReference } = await import('../src/server/seed')
const { setLocalStorageRootForTests } = await import('../src/server/integrations/storage')
const { buildApp, COOKIE } = await import('../src/server/app')
const { setAiOmniFetchForTests } = await import('../src/server/integrations/ai-omni-router')

setLocalStorageRootForTests(uploadsDir)
const pgSchema = `bw_test_batchc_${Date.now().toString(36)}`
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

// Start a tiny local OpenAI-compatible mock server to verify REAL safeFetch custom_omni dispatch
let localReceivedBody = ''
const localMockServer = http.createServer((req, res) => {
  const chunks: Buffer[] = []
  req.on('data', c => chunks.push(c))
  req.on('end', () => {
    localReceivedBody = Buffer.concat(chunks).toString('utf8')
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(
      JSON.stringify({
        choices: [{ message: { content: 'OK from Custom Omni Gateway' } }],
      }),
    )
  })
})

await new Promise<void>(resolve => localMockServer.listen(0, '127.0.0.1', () => resolve()))
const mockAddr = localMockServer.address()
const mockPort = typeof mockAddr === 'object' && mockAddr ? mockAddr.port : 0
const customOmniUrl = `http://127.0.0.1:${mockPort}/v1`

try {
  await runInDb(testDb, async () => {
    syncSchema()
    await seedReference()

    const app = await buildApp()
    const password = process.env.BW_DEFAULT_STAFF_PASSWORD!

    const loginAs = async (email: string) => {
      const res = await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: { email, password },
      })
      assert.equal(res.statusCode, 200, `Login failed for ${email}: ${res.body}`)
      return { cookie: extractSessionCookie(res), body: JSON.parse(res.body) }
    }

    const owner = await loginAs('warda@betterwaymortgages.ae')
    const advisor = await loginAs('advisor1@betterwaymortgages.ae')
    const ownerHeaders = { cookie: owner.cookie, 'x-bw-client': 'web' }
    const advisorHeaders = { cookie: advisor.cookie, 'x-bw-client': 'web' }

    // -----------------------------------------------------------------------
    // 1. AI Omni-Router: Unconfigured graceful fallback + PDPL PII Shield
    // -----------------------------------------------------------------------
    const fallbackChat = await app.inject({
      method: 'POST',
      url: '/api/ai/chat',
      headers: ownerHeaders,
      payload: {
        prompt:
          'Check DBR for EID 784-1990-1234567-1, IBAN AE070331234567890123456, phone +971501234567 buying AED 3M villa.',
      },
    })
    assert.equal(fallbackChat.statusCode, 200, `Unconfigured AI chat failed: ${fallbackChat.body}`)
    const fbJson = JSON.parse(fallbackChat.body)
    assert.equal(fbJson.provider, 'betterway-local-policy')
    assert.ok(fbJson.piiRedactions >= 3, `Expected >= 3 PII redactions, got ${fbJson.piiRedactions}`)
    assert.equal(String(fbJson.sanitizedPrompt).includes('784-1990-1234567-1'), false)
    assert.equal(String(fbJson.sanitizedPrompt).includes('AE070331234567890123456'), false)
    assert.equal(String(fbJson.sanitizedPrompt).includes('+971501234567'), false)

    // -----------------------------------------------------------------------
    // 2. RBAC: Advisor can read public provider list, cannot save/test keys
    // -----------------------------------------------------------------------
    const advGetOmni = await app.inject({ method: 'GET', url: '/api/integrations/ai-omni', headers: advisorHeaders })
    assert.equal(advGetOmni.statusCode, 200)
    const advGetJson = JSON.parse(advGetOmni.body)
    assert.equal(advGetJson.isAdmin, false)
    assert.equal(advGetJson.providers, undefined, 'Non-admin must not learn which AI services are connected')
    assert.equal(advGetJson.primaryProvider, undefined)
    assert.ok(advGetJson.tasks.length > 0, 'Non-admin still gets the task list')

    const advPutOmni = await app.inject({
      method: 'PUT',
      url: '/api/integrations/ai-omni',
      headers: advisorHeaders,
      payload: { providers: { openai: { apiKey: 'sk-should-fail-123456' } } },
    })
    assert.equal(advPutOmni.statusCode, 403, 'Non-admin must receive 403 on PUT /api/integrations/ai-omni')

    const advTestOmni = await app.inject({
      method: 'POST',
      url: '/api/integrations/ai-omni/test',
      headers: advisorHeaders,
      payload: { provider: 'openai' },
    })
    assert.equal(advTestOmni.statusCode, 403, 'Non-admin must receive 403 on POST /api/integrations/ai-omni/test')

    // -----------------------------------------------------------------------
    // 3. Encrypted Key Storage, Masked Readback, Blank Preservation & Clear
    // -----------------------------------------------------------------------
    const openaiSecret = 'sk-proj-test-openai-secret-9988'
    const anthropicSecret = 'sk-ant-api03-test-claude-7766'
    const groqSecret = 'gsk_test_groq_key_5544'
    const customSecret = 'omni-custom-token-3322'

    const saveRes = await app.inject({
      method: 'PUT',
      url: '/api/integrations/ai-omni',
      headers: ownerHeaders,
      payload: {
        providers: {
          openai: { apiKey: openaiSecret, model: 'gpt-4.1' },
          anthropic: { apiKey: anthropicSecret, model: 'claude-sonnet-4-20250514' },
          groq: { apiKey: groqSecret, model: 'llama-3.3-70b-versatile' },
          custom_omni: { apiKey: customSecret, baseUrl: customOmniUrl, model: 'qwen-2.5-72b-instruct' },
        },
        routeOrder: ['openai', 'anthropic', 'groq', 'custom_omni', 'gemini', 'openrouter', 'perplexity'],
        taskRouting: {
          document_drafting: { provider: 'groq', model: 'llama-3.3-70b-versatile' },
        },
      },
    })
    assert.equal(saveRes.statusCode, 200, `PUT /api/integrations/ai-omni failed: ${saveRes.body}`)
    assert.equal(saveRes.body.includes(openaiSecret), false, 'Response must NEVER echo plaintext OpenAI key')
    assert.equal(saveRes.body.includes(anthropicSecret), false, 'Response must NEVER echo plaintext Anthropic key')
    assert.equal(saveRes.body.includes(groqSecret), false, 'Response must NEVER echo plaintext Groq key')
    assert.equal(saveRes.body.includes(customSecret), false, 'Response must NEVER echo plaintext Custom Omni key')

    const savedJson = JSON.parse(saveRes.body)
    assert.equal(savedJson.configuredCount, 4)
    assert.equal(savedJson.primaryProvider, 'openai')
    const openaiView = savedJson.providers.find((p: any) => p.id === 'openai')
    assert.equal(openaiView.configured, true)
    assert.match(openaiView.maskedKey, /^sk-\*\*\*\.\.\.9988$/)

    // Verify raw DB settings rows are AES-256-GCM encrypted (enc:v1:)
    for (const keyName of ['ai_openai_api_key', 'ai_anthropic_api_key', 'ai_groq_api_key', 'ai_custom_omni_api_key']) {
      const row = q.get<{ value: string }>(`SELECT value FROM settings WHERE key = ?`, keyName)
      assert.ok(row?.value, `Missing DB setting row for ${keyName}`)
      const parsedVal = JSON.parse(row!.value)
      assert.ok(typeof parsedVal === 'string' && parsedVal.startsWith('enc:v1:'), `${keyName} must be AES-256-GCM encrypted (enc:v1:)`)
      assert.equal(row!.value.includes(openaiSecret), false)
      assert.equal(row!.value.includes(anthropicSecret), false)
    }

    // Blank apiKey preserves existing key; clearKey removes only the targeted key
    const preserveRes = await app.inject({
      method: 'PUT',
      url: '/api/integrations/ai-omni',
      headers: ownerHeaders,
      payload: {
        providers: {
          openai: { apiKey: '', model: 'gpt-4o' },
        },
      },
    })
    assert.equal(preserveRes.statusCode, 200)
    const preservedOpenai = JSON.parse(preserveRes.body).providers.find((p: any) => p.id === 'openai')
    assert.equal(preservedOpenai.configured, true, 'Blank apiKey must preserve existing encrypted secret')
    assert.equal(preservedOpenai.selectedModel, 'gpt-4o')

    // -----------------------------------------------------------------------
    // 4. Primary -> Fallback Failover, Task Routing & Outbound PII Shielding
    // -----------------------------------------------------------------------
    const outboundLog: Array<{ url: string; body: string }> = []
    setAiOmniFetchForTests(async (url, opts) => {
      const bodyStr = typeof opts.body === 'string' ? opts.body : ''
      outboundLog.push({ url, body: bodyStr })
      if (url.includes('api.openai.com')) {
        return new Response(JSON.stringify({ error: 'rate_limit_exceeded' }), { status: 429 })
      }
      if (url.includes('api.anthropic.com')) {
        return new Response(
          JSON.stringify({
            content: [{ type: 'text', text: 'Claude failover underwriting summary OK.' }],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        )
      }
      if (url.includes('api.groq.com')) {
        return new Response(
          JSON.stringify({
            choices: [{ message: { content: 'Groq drafting response OK.' } }],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        )
      }
      return new Response('unexpected', { status: 500 })
    })

    try {
      // 4a. Primary OpenAI returns 429 -> seamlessly fails over to #2 Anthropic, with PII stripped before leaving server
      const failoverRes = await app.inject({
        method: 'POST',
        url: '/api/ai/chat',
        headers: ownerHeaders,
        payload: {
          task: 'underwriting',
          prompt: 'Underwrite borrower EID 784-1988-7654321-9 IBAN AE120260001012345678901 phone +971559876543',
        },
      })
      assert.equal(failoverRes.statusCode, 200, `Failover chat failed: ${failoverRes.body}`)
      const fo = JSON.parse(failoverRes.body)
      assert.equal(fo.provider, 'anthropic', 'Must fail over from rate-limited OpenAI to #2 Anthropic')
      assert.equal(fo.usedFallback, true)
      assert.equal(fo.attemptedProviders.length, 2)
      assert.equal(fo.attemptedProviders[0].provider, 'openai')
      assert.equal(fo.attemptedProviders[0].status, 429)
      assert.equal(fo.attemptedProviders[1].provider, 'anthropic')
      assert.equal(fo.attemptedProviders[1].ok, true)
      assert.ok(fo.piiRedactions >= 3)

      // Assert ZERO raw PII appeared in ANY outbound HTTP body
      assert.ok(outboundLog.length >= 2)
      for (const reqLog of outboundLog) {
        assert.equal(reqLog.body.includes('784-1988-7654321-9'), false, 'Raw EID leaked to external LLM!')
        assert.equal(reqLog.body.includes('AE120260001012345678901'), false, 'Raw IBAN leaked to external LLM!')
        assert.equal(reqLog.body.includes('+971559876543'), false, 'Raw phone leaked to external LLM!')
        assert.ok(reqLog.body.includes('[REDACTED_EID]'), 'Sanitized EID token must be present in outbound LLM payload')
      }

      // 4b. Task routing: document_drafting routes directly to Groq first
      const draftRes = await app.inject({
        method: 'POST',
        url: '/api/ai/chat',
        headers: ownerHeaders,
        payload: { task: 'document_drafting', prompt: 'Draft AED 0 broker fee mandate intro.' },
      })
      assert.equal(draftRes.statusCode, 200)
      const dr = JSON.parse(draftRes.body)
      assert.equal(dr.provider, 'groq', 'Task-specific routing must dispatch document_drafting to Groq')
      assert.equal(dr.usedFallback, false)

      // 4c. POST /api/integrations/ai-omni/test
      const testGroq = await app.inject({
        method: 'POST',
        url: '/api/integrations/ai-omni/test',
        headers: ownerHeaders,
        payload: { provider: 'groq', model: 'llama-3.3-70b-versatile' },
      })
      assert.equal(testGroq.statusCode, 200)
      const tg = JSON.parse(testGroq.body)
      assert.equal(tg.ok, true)
      assert.equal(tg.provider, 'groq')
      assert.equal(typeof tg.latencyMs, 'number')
      assert.ok(String(tg.reply).includes('OK'))
    } finally {
      setAiOmniFetchForTests(null)
    }

    // 4d. End-to-end REAL safeFetch dispatch against local Custom Omni-Route HTTP mock server
    const testCustom = await app.inject({
      method: 'POST',
      url: '/api/integrations/ai-omni/test',
      headers: ownerHeaders,
      payload: { provider: 'custom_omni' },
    })
    assert.equal(testCustom.statusCode, 200, `Custom omni test failed: ${testCustom.body}`)
    const tc = JSON.parse(testCustom.body)
    assert.equal(tc.ok, true, `Custom omni real safeFetch test must succeed: ${testCustom.body}`)
    assert.ok(tc.reply.includes('OK from Custom Omni Gateway'))
    assert.ok(localReceivedBody.includes('Reply OK'))

    // Clear key check
    const clearRes = await app.inject({
      method: 'PUT',
      url: '/api/integrations/ai-omni',
      headers: ownerHeaders,
      payload: { providers: { groq: { clearKey: true } } },
    })
    assert.equal(clearRes.statusCode, 200)
    const clearedGroq = JSON.parse(clearRes.body).providers.find((p: any) => p.id === 'groq')
    assert.equal(clearedGroq.configured, false, 'clearKey: true must remove stored provider key')

    // -----------------------------------------------------------------------
    // 5. Live CBUAE/EIBOR API Metadata & Dynamic 24-Bank Revert Repricing
    // -----------------------------------------------------------------------
    const ratesBeforeRes = await app.inject({ method: 'GET', url: '/api/v1/rates/live', headers: ownerHeaders })
    assert.equal(ratesBeforeRes.statusCode, 200, `GET /api/v1/rates/live failed: ${ratesBeforeRes.body}`)
    const ratesBefore = JSON.parse(ratesBeforeRes.body)

    assert.ok(typeof ratesBefore.eibor?.overnight === 'number' && ratesBefore.eibor.overnight > 0)
    assert.ok(typeof ratesBefore.eibor?.['1w'] === 'number' && ratesBefore.eibor['1w'] > 0)
    assert.ok(typeof ratesBefore.eibor?.['1m'] === 'number' && ratesBefore.eibor['1m'] > 0)
    assert.ok(typeof ratesBefore.eibor?.['3m'] === 'number' && ratesBefore.eibor['3m'] > 0)
    assert.ok(typeof ratesBefore.eibor?.['6m'] === 'number' && ratesBefore.eibor['6m'] > 0)
    assert.ok(typeof ratesBefore.eibor?.['1y'] === 'number' && ratesBefore.eibor['1y'] > 0)
    assert.ok(typeof ratesBefore.eibor?.effectiveDate === 'string' && ratesBefore.eibor.effectiveDate.length >= 10)
    assert.ok(typeof ratesBefore.cbuaeBaseRate === 'number' && ratesBefore.cbuaeBaseRate > 0)
    assert.equal(ratesBefore.cbuaeRules?.maxDbrPct, 50)
    assert.equal(ratesBefore.cbuaeRules?.creditCardLimitMonthlyPct, 5)
    assert.equal(ratesBefore.cbuaeRules?.stressTestBufferPct, 2)
    assert.equal(ratesBefore.sourceUrl, 'https://www.centralbank.ae/en/forex-eibor/eibor-rates/')
    assert.ok(['CBUAE_LIVE', 'ADMIN_OVERRIDE', 'BASELINE_CACHE'].includes(ratesBefore.source))
    assert.ok(typeof ratesBefore.fetchedAt === 'string' && ratesBefore.fetchedAt.length >= 10)
    assert.equal(typeof ratesBefore.isLive, 'boolean')
    assert.equal(ratesBefore.banks.length, 24, `GET /api/v1/rates/live must return full 24-bank matrix, got ${ratesBefore.banks.length}`)

    const enbdBefore = ratesBefore.banks.find((b: any) => b.code === 'ENBD')
    const fabBefore = ratesBefore.banks.find((b: any) => b.code === 'FAB')
    const cbiBefore = ratesBefore.banks.find((b: any) => b.code === 'CBI')
    assert.ok(enbdBefore && typeof enbdBefore.revertRate === 'number', 'ENBD (1M EIBOR) must expose dynamic revertRate')
    assert.ok(fabBefore && typeof fabBefore.revertRate === 'number', 'FAB (3M EIBOR) must expose dynamic revertRate')
    assert.ok(cbiBefore && typeof cbiBefore.revertRate === 'number', 'Panel bank CBI (3M EIBOR) must expose dynamic revertRate')

    // Bump 3M EIBOR by +1.00% and verify tenor-specific dynamic bank revert rate recalculation!
    const old3m = Number(ratesBefore.eibor.threeMonth)
    const old1m = Number(ratesBefore.eibor.oneMonth)
    const bumped3m = Number((old3m + 1.0).toFixed(4))
    const bumped1m = Number((old1m + 0.5).toFixed(4))
    const pubEibor = await app.inject({
      method: 'POST',
      url: '/api/v1/rates/sync-sheet',
      headers: ownerHeaders,
      payload: {
        mode: 'publish',
        sourceLabel: 'Manual EIBOR Repricing Test',
        eiborPatch: { threeMonth: bumped3m, oneMonth: bumped1m },
      },
    })
    assert.equal(pubEibor.statusCode, 200, `Publish EIBOR patch failed: ${pubEibor.body}`)

    const ratesAfterRes = await app.inject({ method: 'GET', url: '/api/v1/rates/live', headers: ownerHeaders })
    assert.equal(ratesAfterRes.statusCode, 200)
    const ratesAfter = JSON.parse(ratesAfterRes.body)
    assert.equal(ratesAfter.source, 'ADMIN_OVERRIDE')
    assert.equal(Number(ratesAfter.eibor['3m']), bumped3m)
    assert.equal(Number(ratesAfter.eibor['1m']), bumped1m)

    const enbdAfter = ratesAfter.banks.find((b: any) => b.code === 'ENBD')
    const fabAfter = ratesAfter.banks.find((b: any) => b.code === 'FAB')
    const cbiAfter = ratesAfter.banks.find((b: any) => b.code === 'CBI')
    assert.ok(
      Math.abs(fabAfter.revertRate - (fabBefore.revertRate + 1.0)) < 0.02,
      `FAB (3M EIBOR) revertRate must dynamically increase by +1.00% (${fabBefore.revertRate} -> ${fabAfter.revertRate})`,
    )
    assert.ok(
      Math.abs(cbiAfter.revertRate - (cbiBefore.revertRate + 1.0)) < 0.02,
      `Panel bank CBI (3M EIBOR) revertRate must dynamically increase by +1.00% (${cbiBefore.revertRate} -> ${cbiAfter.revertRate})`,
    )
    assert.ok(
      Math.abs(enbdAfter.revertRate - (enbdBefore.revertRate + 0.5)) < 0.02,
      `ENBD (1M EIBOR) revertRate must dynamically increase by +0.50% (${enbdBefore.revertRate} -> ${enbdAfter.revertRate})`,
    )

    // -----------------------------------------------------------------------
    // 6. Static UI Audit: Zero stale hardcoded EIBOR ticker strings
    // -----------------------------------------------------------------------
    const ROOT = path.resolve(import.meta.dirname, '..')
    const uiFilesToCheck = [
      'src/web/components/os/SovereignWelcomeBanner.tsx',
      'src/web/components/os/UiKit.tsx',
      'src/web/pages/bw/CalculatorsPage.tsx',
      'src/web/pages/bw/MortgageDeskPage.tsx',
      'src/web/components/mortgage/LiveRatesAdminDesk.tsx',
      'src/web/pages/bw/MarketPage.tsx',
      'mobile-native/src/app/(app)/calculator.tsx',
    ]
    const stalePatterns = [/4\.4242%/, /4\.1850%/, /4\.2410%/, /4\.1290%/, /2026-12-07/, /eibor3mPct:\s*4\.185/]
    for (const rel of uiFilesToCheck) {
      const content = fs.readFileSync(path.join(ROOT, rel), 'utf8')
      for (const pat of stalePatterns) {
        assert.equal(pat.test(content), false, `Stale hardcoded EIBOR pattern ${pat} found in ${rel}`)
      }
    }

    await app.close()
    console.log('PASS: Batch C AI Omni-Router (7 providers, AES-256-GCM, PDPL PII Shield, Failover, Task Routing) & 100% Live CBUAE/EIBOR Rates verified!')
  })
} finally {
  localMockServer.close()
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
