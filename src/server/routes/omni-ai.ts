import type { FastifyPluginAsync } from 'fastify'
import { q } from '../db'
import { can } from '../engine'
import { isOwnerBwUser, resolveBwRole } from '../../shared/bw-staff-access'
import {
  callAiOmniRouter,
  getAiOmniConfigView,
  isAiProviderId,
  saveAiOmniConfig,
  testAiProviderConnection,
  type SaveAiOmniInput,
} from '../integrations/ai-omni-router'
import { bad, forbidden, notFound, nowIso, todayStr } from '../util'
import { body, logAudit, reqCtx } from './helpers'

function isAiAdminUser(user: any): boolean {
  if (!user || user.party_id) return false
  const role = resolveBwRole(user)
  return isOwnerBwUser(user) || role === 'OFFICE_ADMIN' || can(user, 'admin', 'edit')
}

export const omniAiRoutes: FastifyPluginAsync = async app => {
  // Which AI services are connected is for the administrators only; everyone else sees whether the assistant is on.
  const viewFor = (user: any) => {
    const view = getAiOmniConfigView(isAiAdminUser(user))
    const enabled = view.configuredCount > 0
    if (isAiAdminUser(user)) return { isAdmin: true, enabled, ...view }
    return { isAdmin: false, enabled, tasks: view.tasks.map(t => ({ key: t.key, label: t.label })), piiShieldActive: true }
  }

  app.get('/api/ai/status', async req => {
    if (!req.user || req.user.party_id) throw forbidden('Staff only')
    return { ok: true, ...viewFor(req.user) }
  })

  app.get('/api/integrations/ai-omni', async req => {
    const user = req.user!
    if (user.party_id) throw forbidden('Staff only')
    return { ok: true, ...viewFor(user) }
  })

  app.put('/api/integrations/ai-omni', async req => {
    const user = req.user!
    if (!isAiAdminUser(user)) {
      throw forbidden('Only Owners or Office Admins can configure AI Omni-Router providers and keys')
    }
    const payload = body<SaveAiOmniInput>(req)
    const saved = saveAiOmniConfig(payload)
    logAudit(reqCtx(req), 'settings', 0, 'ai_omni_config_update', {
      configuredCount: saved.configuredCount,
      primaryProvider: saved.primaryProvider,
      routeOrder: saved.routeOrder,
      taskKeys: Object.keys(saved.taskRouting || {}),
    })
    return {
      ok: true,
      isAdmin: true,
      ...saved,
    }
  })

  app.post('/api/integrations/ai-omni/test', async req => {
    const user = req.user!
    if (!isAiAdminUser(user)) {
      throw forbidden('Only Owners or Office Admins can test AI provider credentials')
    }
    const b = body<{ provider?: string; model?: string; apiKey?: string; baseUrl?: string }>(req)
    if (!isAiProviderId(b.provider)) {
      throw bad('Valid AI provider id is required (openai, anthropic, gemini, openrouter, groq, perplexity, custom_omni)')
    }
    const result = await testAiProviderConnection({
      provider: b.provider,
      model: b.model,
      apiKey: b.apiKey,
      baseUrl: b.baseUrl,
    })
    return result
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
    const b = body<{
      prompt?: string
      message?: string
      conversationId?: number
      mode?: string
      task?: string
      preferredProvider?: string
      preferredModel?: string
      maxTokens?: number
      temperature?: number
    }>(req)
    const rawPrompt = String(b.prompt ?? b.message ?? '').trim()
    if (!rawPrompt) throw bad('Prompt text is required')

    let convId = b.conversationId ? Number(b.conversationId) : 0
    if (convId && !q.get(`SELECT id FROM ai_conversations WHERE id = ? AND user_id = ?`, convId, user.id)) {
      throw notFound('Conversation not found')
    }

    const result = await callAiOmniRouter({
      prompt: rawPrompt,
      task: b.task || (b.mode === 'translation' ? 'translation' : b.mode === 'drafting' ? 'document_drafting' : 'underwriting'),
      preferredProvider: b.preferredProvider,
      preferredModel: b.preferredModel,
      maxTokens: b.maxTokens,
      temperature: b.temperature,
    })

    const now = nowIso()
    if (!convId) {
      convId = q.insert(
        `INSERT INTO ai_conversations(user_id, title, mode, created_at, updated_at) VALUES (?, ?, ?, ?, ?)`,
        user.id,
        result.sanitizedPrompt.slice(0, 72) || 'Mortgage Advisory Chat',
        b.task || b.mode || 'mortgage',
        now,
        now,
      )
    }

    q.insert(
      `INSERT INTO ai_messages(conversation_id, user_id, role, content, pii_redacted, created_at) VALUES (?, ?, 'user', ?, ?, ?)`,
      convId,
      user.id,
      result.sanitizedPrompt,
      result.piiRedactions,
      now,
    )

    q.insert(
      `INSERT INTO ai_messages(conversation_id, user_id, role, content, model_used, provider_used, pii_redacted, created_at)
       VALUES (?, ?, 'assistant', ?, ?, ?, ?, ?)`,
      convId,
      user.id,
      result.reply,
      result.model,
      result.provider,
      result.piiRedactions,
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
      sanitizedPrompt: result.sanitizedPrompt,
      piiRedactions: result.piiRedactions,
      ...(isAiAdminUser(user)
        ? {
            providerUsed: result.provider,
            modelUsed: result.model,
            provider: result.provider,
            model: result.model,
            latencyMs: result.latencyMs,
            attemptedProviders: result.attemptedProviders,
            usedFallback: result.usedFallback,
          }
        : {}),
      reply: result.reply,
    }
  }

  app.post('/api/ai/chat', handleChat)
  app.post('/api/omni-ai/chat', handleChat)
}
