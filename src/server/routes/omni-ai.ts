import type { FastifyPluginAsync } from 'fastify'
import { q } from '../db'
import { scrubPiiForLlm } from '../lib/pii-shield'
import { safeFetch } from '../lib/net-guard'
import { latestDbEiborSnapshot } from '../domain/live-rates-db'
import { getDefaultLiveRatesSnapshot } from '../../shared/mortgage/live-rates'
import { decryptSecret, getSetting } from '../settings'
import { bad, forbidden, nowIso, todayStr } from '../util'
import { body } from './helpers'

export const omniAiRoutes: FastifyPluginAsync = async app => {
  app.get('/api/ai/status', async req => {
    if (req.user?.party_id) throw forbidden('Staff only')
    const configured = Boolean(getSetting('ai_api_key'))
    const provider = String(getSetting('ai_provider') || 'groq')
    return {
      ok: true,
      enabled: Boolean(getSetting('ai_enabled')),
      configured,
      provider,
      piiShieldActive: true,
    }
  })

  app.get('/api/ai/conversations', async req => {
    const convs = q.all(
      `SELECT * FROM ai_conversations WHERE user_id = ? ORDER BY updated_at DESC LIMIT 50`,
      req.user!.id,
    )
    return { ok: true, conversations: convs }
  })

  const handleChat = async (req: any) => {
    const user = req.user!
    if (user.party_id) throw forbidden('Betterway Omni AI is for staff only')
    const b = body<{ prompt?: string; message?: string; conversationId?: number; mode?: string }>(req)
    const rawPrompt = String(b.prompt ?? b.message ?? '').trim()
    if (!rawPrompt) throw bad('Prompt text is required')

    // Mandatory PDPL Decree-Law 45/2021 PII redaction BEFORE any external AI dispatch
    const shielded = scrubPiiForLlm(rawPrompt)
    const now = nowIso()

    let convId = b.conversationId ? Number(b.conversationId) : 0
    if (!convId) {
      convId = q.insert(
        `INSERT INTO ai_conversations(user_id, title, mode, created_at, updated_at) VALUES (?, ?, ?, ?, ?)`,
        user.id,
        shielded.sanitized.slice(0, 72) || 'Mortgage Advisory Chat',
        b.mode || 'mortgage',
        now,
        now,
      )
    }

    q.insert(
      `INSERT INTO ai_messages(conversation_id, user_id, role, content, pii_redacted, created_at) VALUES (?, ?, 'user', ?, ?, ?)`,
      convId,
      user.id,
      shielded.sanitized,
      shielded.redactions,
      now,
    )

    const apiKey = decryptSecret(String(getSetting('ai_api_key') || ''))
    const baseUrl = String(getSetting('ai_base_url') || 'https://api.groq.com/openai/v1/chat/completions').trim()
    const model = String(getSetting('ai_model') || 'llama-3.3-70b-versatile').trim()

    let replyText = ''
    let providerUsed = 'betterway-local-policy'
    let modelUsed = 'cbuae-advisory-engine'

    if (apiKey && getSetting('ai_enabled')) {
      try {
        const res = await safeFetch(baseUrl, {
          method: 'POST',
          label: 'Omni AI LLM Dispatch',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${apiKey}`,
          },
          body: JSON.stringify({
            model,
            messages: [
              {
                role: 'system',
                content:
                  'You are Betterway Mortgages AI Desk Assistant in Dubai, UAE. Strictly follow CBUAE LTV/DBR rules and AED 0 broker fee policy. Never ask for or echo raw Emirates IDs or IBANs.',
              },
              { role: 'user', content: shielded.sanitized },
            ],
            max_tokens: 800,
          }),
          timeoutMs: 20_000,
        })
        if (res.ok) {
          const json = (await res.json()) as any
          const content = json?.choices?.[0]?.message?.content
          if (typeof content === 'string' && content.trim()) {
            replyText = content.trim()
            providerUsed = String(getSetting('ai_provider') || 'external')
            modelUsed = model
          }
        }
      } catch {
        /* fallback cleanly to local CBUAE advisory response */
      }
    }

    if (!replyText) {
      const snap = latestDbEiborSnapshot(getDefaultLiveRatesSnapshot())
      replyText = [
        `PDPL PII Shield active (${shielded.redactions} identifier(s) redacted prior to processing).`,
        `Sanitized query summary: "${shielded.sanitized.slice(0, 180)}"`,
        `Current CBUAE 3M EIBOR benchmark: ${snap.eibor.threeMonth}% (as of ${snap.eibor.asOfDate}).`,
        `CBUAE Core Rules: Max DBR 50% (including 5% credit card limit impact & +2% variable stress test); UAE Nationals 85% LTV <= AED 5M; Expat Residents 80% LTV <= AED 5M; Second/Investment 60% LTV.`,
      ].join('\n\n')
    }

    q.insert(
      `INSERT INTO ai_messages(conversation_id, user_id, role, content, model_used, provider_used, pii_redacted, created_at)
       VALUES (?, ?, 'assistant', ?, ?, ?, ?, ?)`,
      convId,
      user.id,
      replyText,
      modelUsed,
      providerUsed,
      shielded.redactions,
      nowIso(),
    )

    q.run(
      `INSERT INTO ai_usage_daily(user_id, usage_date, req_count, token_count, updated_at) VALUES (?, ?, 1, 0, ?)
       ON CONFLICT(user_id, usage_date) DO UPDATE SET req_count = ai_usage_daily.req_count + 1, updated_at = excluded.updated_at`,
      user.id,
      todayStr(),
      nowIso(),
    )

    return {
      ok: true,
      conversationId: convId,
      sanitizedPrompt: shielded.sanitized,
      piiRedactions: shielded.redactions,
      providerUsed,
      modelUsed,
      reply: replyText,
    }
  }

  app.post('/api/ai/chat', handleChat)
  app.post('/api/omni-ai/chat', handleChat)
}
