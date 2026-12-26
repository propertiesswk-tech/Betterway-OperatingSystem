import { latestDbEiborSnapshot } from '../domain/live-rates-db'
import { getDefaultLiveRatesSnapshot } from '../../shared/mortgage/live-rates'
import { safeFetch, type SafeFetchOptions } from '../lib/net-guard'
import { hideClientNames } from '../lib/client-names'
import { redactPiiForExternalLlm } from '../lib/pii-shield'
import { isDemoWorkspace } from '../db'
import { decryptSecret, getSetting, setSettings } from '../settings'
import { bad } from '../util'

export type AiProviderId =
  | 'openai'
  | 'anthropic'
  | 'gemini'
  | 'openrouter'
  | 'groq'
  | 'perplexity'
  | 'custom_omni'

export type AiTaskKey =
  | 'underwriting'
  | 'document_drafting'
  | 'translation'
  | 'fast_chat'
  | 'circular_parser'

export interface AiProviderDefinition {
  id: AiProviderId
  label: string
  shortLabel: string
  description: string
  settingKey: string
  modelSettingKey: string
  baseUrlSettingKey?: string
  envKey: string
  envBaseUrlKey?: string
  envModelKey?: string
  defaultModel: string
  models: string[]
  supportsCustomModel: boolean
  requiresBaseUrl?: boolean
}

export interface AiTaskDefinition {
  key: AiTaskKey
  label: string
  description: string
}

export const AI_PROVIDER_IDS: readonly AiProviderId[] = [
  'openai',
  'anthropic',
  'gemini',
  'openrouter',
  'groq',
  'perplexity',
  'custom_omni',
] as const

export const AI_TASK_DEFINITIONS: readonly AiTaskDefinition[] = [
  {
    key: 'underwriting',
    label: 'Underwriting & Eligibility',
    description: 'CBUAE LTV/DBR analysis, self-employed CTO structuring & lender matching',
  },
  {
    key: 'document_drafting',
    label: 'Document Drafting',
    description: 'Mandates, Key Facts Statements (KFS), bank cover letters & client emails',
  },
  {
    key: 'translation',
    label: 'Translation (EN ↔ AR)',
    description: 'Bilingual English / Arabic mortgage & DLD terminology translation',
  },
  {
    key: 'fast_chat',
    label: 'Fast Chat',
    description: 'Instant desk Q&A, quick fee explanations & advisor copilot queries',
  },
  {
    key: 'circular_parser',
    label: 'Bank Circular Parser',
    description: 'Extracting structured rate changes from UAE bank RM WhatsApp/email circulars',
  },
] as const

export const AI_PROVIDER_CATALOG: readonly AiProviderDefinition[] = [
  {
    id: 'openai',
    label: 'OpenAI',
    shortLabel: 'OpenAI',
    description: 'GPT-4.1, GPT-4o & o3-mini reasoning models via api.openai.com',
    settingKey: 'ai_openai_api_key',
    modelSettingKey: 'ai_openai_model',
    envKey: 'OPENAI_API_KEY',
    defaultModel: 'gpt-4.1',
    models: ['gpt-4.1', 'gpt-4o', 'gpt-4o-mini', 'o3-mini'],
    supportsCustomModel: true,
  },
  {
    id: 'anthropic',
    label: 'Anthropic Claude',
    shortLabel: 'Claude',
    description: 'Claude Sonnet 4, Opus 4 & Haiku via api.anthropic.com',
    settingKey: 'ai_anthropic_api_key',
    modelSettingKey: 'ai_anthropic_model',
    envKey: 'ANTHROPIC_API_KEY',
    defaultModel: 'claude-sonnet-4-20250514',
    models: [
      'claude-sonnet-4-20250514',
      'claude-opus-4-20250514',
      'claude-3-7-sonnet-latest',
      'claude-3-5-haiku-latest',
    ],
    supportsCustomModel: true,
  },
  {
    id: 'gemini',
    label: 'Google Gemini',
    shortLabel: 'Gemini',
    description: 'Gemini 2.5 Pro & 2.5 Flash via generativelanguage.googleapis.com',
    settingKey: 'ai_gemini_api_key',
    modelSettingKey: 'ai_gemini_model',
    envKey: 'GEMINI_API_KEY',
    defaultModel: 'gemini-2.5-pro',
    models: ['gemini-2.5-pro', 'gemini-2.5-flash'],
    supportsCustomModel: true,
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    shortLabel: 'OpenRouter',
    description: 'Unified gateway to Claude, GPT, Gemini, DeepSeek & Llama + any custom model ID',
    settingKey: 'ai_openrouter_api_key',
    modelSettingKey: 'ai_openrouter_model',
    envKey: 'OPENROUTER_API_KEY',
    defaultModel: 'anthropic/claude-sonnet-4',
    models: [
      'anthropic/claude-sonnet-4',
      'openai/gpt-4.1',
      'google/gemini-2.5-pro',
      'deepseek/deepseek-r1',
      'meta-llama/llama-4-maverick',
    ],
    supportsCustomModel: true,
  },
  {
    id: 'groq',
    label: 'Groq',
    shortLabel: 'Groq',
    description: 'Ultra-low-latency Llama 3.3 70B & DeepSeek R1 Distill via api.groq.com',
    settingKey: 'ai_groq_api_key',
    modelSettingKey: 'ai_groq_model',
    envKey: 'GROQ_API_KEY',
    defaultModel: 'llama-3.3-70b-versatile',
    models: ['llama-3.3-70b-versatile', 'deepseek-r1-distill-llama-70b'],
    supportsCustomModel: true,
  },
  {
    id: 'perplexity',
    label: 'Perplexity',
    shortLabel: 'Perplexity',
    description: 'Live web-grounded Sonar Pro & Sonar models via api.perplexity.ai',
    settingKey: 'ai_perplexity_api_key',
    modelSettingKey: 'ai_perplexity_model',
    envKey: 'PERPLEXITY_API_KEY',
    defaultModel: 'sonar-pro',
    models: ['sonar-pro', 'sonar'],
    supportsCustomModel: true,
  },
  {
    id: 'custom_omni',
    label: 'Custom Omni-Route Gateway',
    shortLabel: 'Custom Omni',
    description: 'Any OpenAI-compatible HTTPS router (LiteLLM, vLLM, Azure OpenAI, Qwen, DeepSeek)',
    settingKey: 'ai_custom_omni_api_key',
    modelSettingKey: 'ai_custom_omni_model',
    baseUrlSettingKey: 'ai_custom_omni_base_url',
    envKey: 'AI_CUSTOM_OMNI_API_KEY',
    envBaseUrlKey: 'AI_CUSTOM_OMNI_BASE_URL',
    envModelKey: 'AI_CUSTOM_OMNI_MODEL',
    defaultModel: 'gpt-4o-mini',
    models: ['gpt-4o-mini', 'gpt-4.1', 'qwen-2.5-72b-instruct', 'deepseek-chat'],
    supportsCustomModel: true,
    requiresBaseUrl: true,
  },
] as const

const PROVIDER_BY_ID = new Map<AiProviderId, AiProviderDefinition>(
  AI_PROVIDER_CATALOG.map(p => [p.id, p]),
)
const VALID_TASK_SET = new Set<string>(AI_TASK_DEFINITIONS.map(t => t.key))

export type AiTaskRoutingMap = Partial<Record<AiTaskKey, { provider?: AiProviderId | ''; model?: string }>>

export interface AiProviderPublicView {
  id: AiProviderId
  label: string
  shortLabel: string
  description: string
  configured: boolean
  selectedModel: string
  defaultModel: string
  models: string[]
  supportsCustomModel: boolean
  requiresBaseUrl: boolean
}

export interface AiProviderAdminView extends AiProviderPublicView {
  keySource: 'db' | 'env' | 'none'
  maskedKey: string
  hasSavedKey: boolean
  customBaseUrl?: string
}

export interface AiOmniConfigView {
  piiShieldActive: true
  configuredCount: number
  primaryProvider: AiProviderId | null
  providers: Array<AiProviderPublicView | AiProviderAdminView>
  routeOrder: AiProviderId[]
  taskRouting: AiTaskRoutingMap
  tasks: readonly AiTaskDefinition[]
}

export interface AiAttemptLog {
  provider: AiProviderId
  model: string
  ok: boolean
  status?: number
  error?: string
  latencyMs: number
}

export interface CallAiOmniInput {
  prompt: string
  systemPrompt?: string
  task?: AiTaskKey | string
  preferredProvider?: AiProviderId | string
  preferredModel?: string
  maxTokens?: number
  temperature?: number
}

export interface CallAiOmniResult {
  reply: string
  provider: AiProviderId | 'betterway-local-policy'
  model: string
  latencyMs: number
  attemptedProviders: AiAttemptLog[]
  piiRedactions: number
  sanitizedPrompt: string
  usedFallback: boolean
}

export type AiFetchTransport = (url: string, opts: SafeFetchOptions) => Promise<Response>

let customFetchTransport: AiFetchTransport | null = null

/** Test-only hook to intercept outbound AI provider fetches while preserving production safeFetch SSRF protection. */
export function setAiOmniFetchForTests(fn: AiFetchTransport | null): void {
  customFetchTransport = fn
}

function getFetchTransport(): AiFetchTransport {
  return customFetchTransport ?? safeFetch
}

export function isAiProviderId(val: unknown): val is AiProviderId {
  return typeof val === 'string' && PROVIDER_BY_ID.has(val as AiProviderId)
}

export function isAiTaskKey(val: unknown): val is AiTaskKey {
  return typeof val === 'string' && VALID_TASK_SET.has(val)
}

export function maskApiKey(raw: string): string {
  const clean = String(raw || '').trim()
  if (!clean) return ''
  if (clean.length <= 6) return '***'
  const dashIdx = clean.indexOf('-')
  const prefix = dashIdx > 0 && dashIdx <= 6 ? clean.slice(0, dashIdx + 1) : clean.slice(0, 3)
  const suffix = clean.slice(-4)
  return `${prefix}***...${suffix}`
}

function normalizeRouteOrder(raw: unknown): AiProviderId[] {
  const out: AiProviderId[] = []
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (isAiProviderId(item) && !out.includes(item)) out.push(item)
    }
  }
  for (const id of AI_PROVIDER_IDS) {
    if (!out.includes(id)) out.push(id)
  }
  return out
}

function normalizeTaskRouting(raw: unknown): AiTaskRoutingMap {
  const out: AiTaskRoutingMap = {}
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!isAiTaskKey(k) || !v || typeof v !== 'object') continue
    const rec = v as Record<string, unknown>
    const provider = isAiProviderId(rec.provider) ? rec.provider : ''
    const model = typeof rec.model === 'string' ? rec.model.trim().slice(0, 120) : ''
    if (provider || model) {
      out[k] = {
        ...(provider ? { provider } : {}),
        ...(model ? { model } : {}),
      }
    }
  }
  return out
}

interface ResolvedProviderCreds {
  def: AiProviderDefinition
  apiKey: string
  keySource: 'db' | 'env' | 'none'
  model: string
  baseUrl: string
  configured: boolean
}

function resolveProviderCreds(id: AiProviderId): ResolvedProviderCreds {
  const def = PROVIDER_BY_ID.get(id)!
  const rawDbKey = String(getSetting(def.settingKey) || '').trim()
  const dbKey = rawDbKey ? decryptSecret(rawDbKey).trim() : ''

  // Backwards compatibility with legacy single ai_api_key / ai_provider
  let legacyDbKey = ''
  if (!dbKey && Boolean(getSetting('ai_enabled')) && String(getSetting('ai_provider') || '').trim().toLowerCase() === id) {
    const legacyRaw = String(getSetting('ai_api_key') || '').trim()
    legacyDbKey = legacyRaw ? decryptSecret(legacyRaw).trim() : ''
  }

  // The company's own keys are not for the demo account.
  const envKey = isDemoWorkspace() ? '' : String(process.env[def.envKey] || '').trim()
  const apiKey = dbKey || legacyDbKey || envKey
  const keySource: 'db' | 'env' | 'none' = dbKey || legacyDbKey ? 'db' : envKey ? 'env' : 'none'

  const dbModel = String(getSetting(def.modelSettingKey) || '').trim()
  const envModel = def.envModelKey ? String(process.env[def.envModelKey] || '').trim() : ''
  const model = dbModel || envModel || def.defaultModel

  const dbBaseUrl = def.baseUrlSettingKey ? String(getSetting(def.baseUrlSettingKey) || '').trim() : ''
  const envBaseUrl = def.envBaseUrlKey ? String(process.env[def.envBaseUrlKey] || '').trim() : ''
  const baseUrl = dbBaseUrl || envBaseUrl

  const configured = def.requiresBaseUrl ? Boolean(apiKey && baseUrl) : Boolean(apiKey)

  return {
    def,
    apiKey,
    keySource,
    model,
    baseUrl,
    configured,
  }
}

export function getAiOmniConfigView(isAdmin: boolean): AiOmniConfigView {
  const routeOrder = normalizeRouteOrder(getSetting('ai_omni_route_order'))
  const taskRouting = normalizeTaskRouting(getSetting('ai_omni_task_routing'))

  const providers = AI_PROVIDER_CATALOG.map(def => {
    const resolved = resolveProviderCreds(def.id)
    const base: AiProviderPublicView = {
      id: def.id,
      label: def.label,
      shortLabel: def.shortLabel,
      description: def.description,
      configured: resolved.configured,
      selectedModel: resolved.model,
      defaultModel: def.defaultModel,
      models: [...def.models],
      supportsCustomModel: def.supportsCustomModel,
      requiresBaseUrl: Boolean(def.requiresBaseUrl),
    }
    if (!isAdmin) return base
    const adminView: AiProviderAdminView = {
      ...base,
      keySource: resolved.keySource,
      maskedKey: maskApiKey(resolved.apiKey),
      hasSavedKey: resolved.keySource === 'db',
      ...(def.requiresBaseUrl ? { customBaseUrl: resolved.baseUrl } : {}),
    }
    return adminView
  })

  const configuredOrdered = routeOrder.filter(id => resolveProviderCreds(id).configured)

  return {
    piiShieldActive: true,
    configuredCount: configuredOrdered.length,
    primaryProvider: configuredOrdered[0] ?? null,
    providers,
    routeOrder,
    taskRouting,
    tasks: AI_TASK_DEFINITIONS,
  }
}

function validateCustomBaseUrl(raw: string): string {
  const trimmed = raw.trim()
  if (!trimmed) return ''
  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    throw bad('Custom Omni-Route Base URL must be a valid URL (e.g. https://gateway.example.com/v1)')
  }
  const isLoopbackTest =
    process.env.BW_ALLOW_LOCAL_TEST_ENDPOINTS === 'true' &&
    (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost')
  if (parsed.protocol !== 'https:' && !(isLoopbackTest && parsed.protocol === 'http:')) {
    throw bad('Custom Omni-Route Base URL must use HTTPS')
  }
  if (parsed.username || parsed.password) {
    throw bad('Custom Omni-Route Base URL must not contain embedded credentials')
  }
  return trimmed.replace(/\/+$/, '')
}

export interface SaveAiOmniInput {
  providers?: Partial<
    Record<
      AiProviderId,
      {
        apiKey?: string
        clearKey?: boolean
        model?: string
        baseUrl?: string
      }
    >
  >
  routeOrder?: string[]
  taskRouting?: Record<string, { provider?: string; model?: string }>
}

export function saveAiOmniConfig(input: SaveAiOmniInput): AiOmniConfigView {
  const patch: Record<string, unknown> = {}

  if (input.providers && typeof input.providers === 'object') {
    for (const def of AI_PROVIDER_CATALOG) {
      const cfg = input.providers[def.id]
      if (!cfg || typeof cfg !== 'object') continue

      if (cfg.clearKey === true) {
        patch[def.settingKey] = ''
      } else if (typeof cfg.apiKey === 'string') {
        const trimmedKey = cfg.apiKey.trim()
        // Blank or masked placeholder preserves existing encrypted secret
        if (trimmedKey && !trimmedKey.includes('***...') && trimmedKey !== '********') {
          patch[def.settingKey] = trimmedKey
        }
      }

      if (typeof cfg.model === 'string') {
        const cleanModel = cfg.model.trim().slice(0, 140)
        if (cleanModel) {
          patch[def.modelSettingKey] = cleanModel
        } else if (def.id === 'custom_omni') {
          patch[def.modelSettingKey] = ''
        }
      }

      if (def.baseUrlSettingKey && typeof cfg.baseUrl === 'string') {
        patch[def.baseUrlSettingKey] = validateCustomBaseUrl(cfg.baseUrl)
      }
    }
  }

  if (Array.isArray(input.routeOrder)) {
    patch.ai_omni_route_order = normalizeRouteOrder(input.routeOrder)
  }

  if (input.taskRouting && typeof input.taskRouting === 'object') {
    patch.ai_omni_task_routing = normalizeTaskRouting(input.taskRouting)
  }

  if (Object.keys(patch).length > 0) {
    setSettings(patch)
  }

  return getAiOmniConfigView(true)
}

function resolveCustomOmniEndpoint(baseUrl: string): string {
  const clean = baseUrl.trim().replace(/\/+$/, '')
  if (/\/chat\/completions$/i.test(clean)) return clean
  if (/\/v\d+(?:alpha|beta)?$/i.test(clean)) return `${clean}/chat/completions`
  return `${clean}/v1/chat/completions`
}

const DEFAULT_SYSTEM_PROMPT =
  'You are Betterway Mortgages AI Desk Assistant in Dubai, UAE (DET Licence 1193921 · DUL CC5804). Strictly follow Central Bank of the UAE (CBUAE) LTV/DBR rules (50% max DBR, 5% monthly credit card limit impact, +2% stress test) and AED 0 Client Broker Fee policy. Never request or echo raw Emirates IDs, IBANs, or passport numbers.'

async function dispatchToProvider(params: {
  provider: AiProviderId
  apiKey: string
  model: string
  baseUrl?: string
  systemPrompt: string
  sanitizedPrompt: string
  maxTokens: number
  temperature: number
  timeoutMs?: number
}): Promise<{ ok: true; reply: string; status: number } | { ok: false; status?: number; error: string }> {
  const fetcher = getFetchTransport()
  const timeoutMs = params.timeoutMs ?? 25_000
  const { provider, apiKey, model, systemPrompt, sanitizedPrompt, maxTokens, temperature } = params

  try {
    if (provider === 'anthropic') {
      const res = await fetcher('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        label: 'Omni AI Anthropic Dispatch',
        timeoutMs,
        headers: {
          'content-type': 'application/json',
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model,
          system: systemPrompt,
          max_tokens: maxTokens,
          temperature,
          messages: [{ role: 'user', content: sanitizedPrompt }],
        }),
      })
      if (!res.ok) {
        const errTxt = (await res.text().catch(() => '')).slice(0, 240)
        return { ok: false, status: res.status, error: `HTTP ${res.status}${errTxt ? `: ${errTxt}` : ''}` }
      }
      const json = (await res.json()) as any
      const text = Array.isArray(json?.content)
        ? json.content
            .filter((b: any) => b?.type === 'text' && typeof b?.text === 'string')
            .map((b: any) => b.text)
            .join('\n')
            .trim()
        : ''
      if (!text) return { ok: false, status: res.status, error: 'Empty response content from Anthropic' }
      return { ok: true, reply: text, status: res.status }
    }

    if (provider === 'gemini') {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`
      const res = await fetcher(url, {
        method: 'POST',
        label: 'Omni AI Gemini Dispatch',
        timeoutMs,
        headers: {
          'content-type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents: [{ role: 'user', parts: [{ text: sanitizedPrompt }] }],
          generationConfig: {
            maxOutputTokens: maxTokens,
            temperature,
          },
        }),
      })
      if (!res.ok) {
        const errTxt = (await res.text().catch(() => '')).slice(0, 240)
        return { ok: false, status: res.status, error: `HTTP ${res.status}${errTxt ? `: ${errTxt}` : ''}` }
      }
      const json = (await res.json()) as any
      const parts = json?.candidates?.[0]?.content?.parts
      const text = Array.isArray(parts)
        ? parts
            .map((p: any) => (typeof p?.text === 'string' ? p.text : ''))
            .join('')
            .trim()
        : ''
      if (!text) return { ok: false, status: res.status, error: 'Empty response content from Gemini' }
      return { ok: true, reply: text, status: res.status }
    }

    // OpenAI-compatible providers: openai, openrouter, groq, perplexity, custom_omni
    let url = ''
    const extraHeaders: Record<string, string> = {}
    if (provider === 'openai') {
      url = 'https://api.openai.com/v1/chat/completions'
    } else if (provider === 'openrouter') {
      url = 'https://openrouter.ai/api/v1/chat/completions'
      extraHeaders['http-referer'] = 'https://os.betterwaymortgages.ae'
      extraHeaders['x-title'] = 'Betterway Mortgages OS'
    } else if (provider === 'groq') {
      url = 'https://api.groq.com/openai/v1/chat/completions'
    } else if (provider === 'perplexity') {
      url = 'https://api.perplexity.ai/chat/completions'
    } else {
      if (!params.baseUrl) return { ok: false, error: 'The address of your own AI service is not set' }
      url = resolveCustomOmniEndpoint(params.baseUrl)
    }

    const isReasoningModel = provider === 'openai' && /^o\d/i.test(model)
    const bodyObj: Record<string, unknown> = {
      model,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: sanitizedPrompt },
      ],
    }
    if (isReasoningModel) {
      bodyObj.max_completion_tokens = maxTokens
    } else {
      bodyObj.max_tokens = maxTokens
      bodyObj.temperature = temperature
    }

    const res = await fetcher(url, {
      method: 'POST',
      label: `Omni AI ${provider} Dispatch`,
      timeoutMs,
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${apiKey}`,
        ...extraHeaders,
      },
      body: JSON.stringify(bodyObj),
    })

    if (!res.ok) {
      const errTxt = (await res.text().catch(() => '')).slice(0, 240)
      return { ok: false, status: res.status, error: `HTTP ${res.status}${errTxt ? `: ${errTxt}` : ''}` }
    }
    const json = (await res.json()) as any
    const content = json?.choices?.[0]?.message?.content
    const text =
      typeof content === 'string'
        ? content.trim()
        : Array.isArray(content)
          ? content
              .map((p: any) => (typeof p?.text === 'string' ? p.text : ''))
              .join('')
              .trim()
          : ''
    if (!text) return { ok: false, status: res.status, error: `Empty response content from ${provider}` }
    return { ok: true, reply: text, status: res.status }
  } catch (err: any) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err || 'Network error'),
    }
  }
}

function buildLocalCbuaeFallbackReply(sanitizedPrompt: string, piiRedactions: number): string {
  const snap = latestDbEiborSnapshot(getDefaultLiveRatesSnapshot())
  return [
    `The AI helper is not connected, so this is a standard answer. ${piiRedactions ? `${piiRedactions} personal detail(s) were hidden.` : ''}`.trim(),
    `You asked: "${sanitizedPrompt.slice(0, 180)}"`,
    `Current 3-month EIBOR: ${snap.eibor.threeMonth.toFixed(4)}% (as of ${snap.eibor.asOfDate}) · CBUAE Base Rate: ${snap.eibor.baseRatePct.toFixed(2)}%.`,
    `Central Bank rules: Max DBR 50% (including 5% credit card limit impact & +2% variable stress test); UAE Nationals 85% LTV <= AED 5M; Expat Residents 80% LTV <= AED 5M; Second/Investment 60% LTV; AED 0 Client Broker Fee.`,
  ].join('\n\n')
}

export async function callAiOmniRouter(input: CallAiOmniInput): Promise<CallAiOmniResult> {
  const startTotal = Date.now()

  // Mandatory UAE PDPL Decree-Law 45/2021 PII Shield BEFORE any external dispatch
  const promptShield = redactPiiForExternalLlm(input.prompt)
  const sysShield = input.systemPrompt ? redactPiiForExternalLlm(input.systemPrompt) : null
  const names = hideClientNames(promptShield.sanitized, sysShield?.sanitized ?? '')
  const totalRedactions = promptShield.redactions + (sysShield?.redactions ?? 0) + names.hidden
  const sanitizedPrompt = names.texts[0]!
  const sanitizedSystem = sysShield ? names.texts[1]! : DEFAULT_SYSTEM_PROMPT

  const maxTokens = Math.max(16, Math.min(4096, Number(input.maxTokens) || 900))
  const temperature =
    typeof input.temperature === 'number' && Number.isFinite(input.temperature)
      ? Math.max(0, Math.min(1.5, input.temperature))
      : 0.25

  // Build ordered candidate chain:
  // 1. explicit preferredProvider -> 2. task-specific override -> 3. global ai_omni_route_order
  const routeOrder = normalizeRouteOrder(getSetting('ai_omni_route_order'))
  const taskRouting = normalizeTaskRouting(getSetting('ai_omni_task_routing'))
  const candidates: Array<{ provider: AiProviderId; modelOverride?: string }> = []
  const seen = new Set<AiProviderId>()

  const pushCandidate = (provider: unknown, modelOverride?: string) => {
    if (!isAiProviderId(provider) || seen.has(provider)) return
    seen.add(provider)
    candidates.push({ provider, modelOverride: modelOverride?.trim() || undefined })
  }

  if (input.preferredProvider && input.preferredProvider !== 'auto') {
    pushCandidate(input.preferredProvider, input.preferredModel)
  }

  if (isAiTaskKey(input.task)) {
    const taskCfg = taskRouting[input.task]
    if (taskCfg?.provider) {
      pushCandidate(taskCfg.provider, taskCfg.model)
    }
  }

  for (const id of routeOrder) {
    pushCandidate(id)
  }

  const configuredCandidates = candidates
    .map(c => ({ creds: resolveProviderCreds(c.provider), modelOverride: c.modelOverride }))
    .filter(c => c.creds.configured)

  const attemptedProviders: AiAttemptLog[] = []

  for (let idx = 0; idx < configuredCandidates.length; idx++) {
    const { creds, modelOverride } = configuredCandidates[idx]!
    const model = modelOverride || creds.model
    const t0 = Date.now()
    const res = await dispatchToProvider({
      provider: creds.def.id,
      apiKey: creds.apiKey,
      model,
      baseUrl: creds.baseUrl,
      systemPrompt: sanitizedSystem,
      sanitizedPrompt,
      maxTokens,
      temperature,
    })
    const latencyMs = Date.now() - t0

    if (res.ok) {
      attemptedProviders.push({
        provider: creds.def.id,
        model,
        ok: true,
        status: res.status,
        latencyMs,
      })
      return {
        reply: names.restore(res.reply),
        provider: creds.def.id,
        model,
        latencyMs: Date.now() - startTotal,
        attemptedProviders,
        piiRedactions: totalRedactions,
        sanitizedPrompt,
        usedFallback: idx > 0,
      }
    }

    attemptedProviders.push({
      provider: creds.def.id,
      model,
      ok: false,
      status: res.status,
      error: res.error,
      latencyMs,
    })
  }

  return {
    reply: buildLocalCbuaeFallbackReply(sanitizedPrompt, totalRedactions),
    provider: 'betterway-local-policy',
    model: 'cbuae-advisory-engine',
    latencyMs: Date.now() - startTotal,
    attemptedProviders,
    piiRedactions: totalRedactions,
    sanitizedPrompt,
    usedFallback: configuredCandidates.length > 0,
  }
}

export async function testAiProviderConnection(params: {
  provider: AiProviderId
  model?: string
  apiKey?: string
  baseUrl?: string
}): Promise<{
  ok: boolean
  provider: AiProviderId
  model: string
  latencyMs: number
  reply?: string
  error?: string
}> {
  const resolved = resolveProviderCreds(params.provider)
  const rawProvidedKey = typeof params.apiKey === 'string' ? params.apiKey.trim() : ''
  const useProvidedKey = rawProvidedKey && !rawProvidedKey.includes('***...') && rawProvidedKey !== '********'
  const apiKey = useProvidedKey ? rawProvidedKey : resolved.apiKey
  const model = (params.model || '').trim() || resolved.model
  const baseUrl = params.baseUrl?.trim() ? validateCustomBaseUrl(params.baseUrl) : resolved.baseUrl

  if (!apiKey) {
    return {
      ok: false,
      provider: params.provider,
      model,
      latencyMs: 0,
      error: `No API key configured for ${resolved.def.label}. Enter an API key first.`,
    }
  }
  if (resolved.def.requiresBaseUrl && !baseUrl) {
    return {
      ok: false,
      provider: params.provider,
      model,
      latencyMs: 0,
      error: 'Add the address of your own AI service. It must start with https.',
    }
  }

  const t0 = Date.now()
  const res = await dispatchToProvider({
    provider: params.provider,
    apiKey,
    model,
    baseUrl,
    systemPrompt: 'You are a connectivity test endpoint. Reply with only: OK',
    sanitizedPrompt: 'Reply OK',
    maxTokens: 16,
    temperature: 0,
    timeoutMs: 15_000,
  })
  const latencyMs = Date.now() - t0

  if (res.ok) {
    return {
      ok: true,
      provider: params.provider,
      model,
      latencyMs,
      reply: res.reply.slice(0, 120),
    }
  }
  return {
    ok: false,
    provider: params.provider,
    model,
    latencyMs,
    error: res.error,
  }
}
