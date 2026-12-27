import { q, currentDb, inDemo, isDemoWorkspace } from './db'
import { nowIso, safeJson } from './util'
import { config, dirs } from './config'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

import { CONNECTOR_FIELDS, CONNECTOR_SECRET_KEYS } from './integrations/connectors'
import {
  BW_COMPANY_ADDRESS,
  BW_COMPANY_EMAIL,
  BW_COMPANY_NAME,
  BW_COMPANY_PHONE,
  BW_DET_LICENCE,
  BW_DUL_NUMBER,
  corporateFooterDetails,
} from '../shared/corporate-footer'
import { UAE_STANDARD_SETTINGS } from '../shared/uae-company-standards'

export const SETTING_DEFAULTS: Record<string, any> = {
  ...Object.fromEntries(CONNECTOR_FIELDS.map(f => [f.key, f.type === 'bool' ? false : ''])),
  ...UAE_STANDARD_SETTINGS,
  lead_sla_minutes: 5,
  lead_pool_after_minutes: 30,
  company_name: BW_COMPANY_NAME,
  branch_scoped_roles: '',
  masked_fields: '',
  unit_hold_hours: 48,
  company_address: BW_COMPANY_ADDRESS,
  company_phone: BW_COMPANY_PHONE,
  company_email: BW_COMPANY_EMAIL,
  company_info_email: BW_COMPANY_EMAIL,
  company_website: 'betterwaymortgages.ae · os.betterwaymortgages.ae',
  company_trn: '',
  company_trade_license: BW_DET_LICENCE,
  company_dul: BW_DUL_NUMBER,
  // Company-wide menu layout: hidden / renamed built-in sections and items, plus Owner custom sections.
  nav_layout: {},
  // Monthly attendance: late days that cost one day of pay (0 = never), and public holidays set by HR.
  attendance_policy: {},
  base_currency: config.baseCurrency,
  quote_validity_days: 14,
  min_margin_pct: 8,
  bill_approval_limit: 25000,
  payment_approval_limit: 25000,
  lock_date: '',
  quote_terms:
    'Mortgage brokerage and advisory services are provided at AED 0 Client Broker Fee. Government and panel charges (DLD transfer, mortgage registration 0.25% + AED 290, trustee office, bank valuation, and developer NOC) are collected directly by the relevant authority or lending bank.',
  invoice_terms:
    'Payment is due by the due date shown. Please quote the invoice number on remittance. Queries must be raised within 7 days of the invoice date.',
  invoice_footer: '',
  invoice_no_pattern: '{prefix}{YY}{seq:5}',
  document_seal: '',
  document_signature: '',
  document_seal_default: false,
  bank_details: '',
  smtp_host: '',
  smtp_port: 587,
  smtp_user: '',
  smtp_pass: '',
  smtp_from: '',
  smtp_secure: false,
  tracking_public_enabled: true,
  free_days_default: 7,
  // --- e-mail (Resend / SMTP)
  mail_accounts: '',
  mail_provider: 'auto',
  resend_api_key: '',
  resend_from: '',
  // --- file storage (Supabase Storage / Cloudflare R2 / S3 compatible)
  storage_provider: 'local',
  r2_account_id: '',
  r2_access_key_id: '',
  r2_secret_access_key: '',
  r2_bucket: '',
  r2_backup_nightly: true,
  // --- Supabase
  supabase_url: config.supabaseUrl,
  supabase_service_key: config.supabaseServiceRoleKey,
  supabase_sync: false,
  supabase_cursors: {},
  // --- WhatsApp Cloud API
  wa_enabled: false,
  wa_phone_number_id: '',
  wa_access_token: '',
  wa_verify_token: '',
  wa_app_secret: '',
  wa_owner_numbers: '',
  wa_default_country_code: '971',
  wa_template_lang: 'en',
  wa_tpl_notify: '',
  wa_tpl_reminder: '',
  wa_tpl_report: '',
  wa_auto_leads: true,
  wa_auto_milestones: false,
  wa_auto_overdue: false,
  wa_owner_daily_report: false,
  wa_staff_bot: true,
  wa_customer_bot: true,
  // --- Voice / Review requests
  review_request_link: '',
  voice_enabled: false,
  voice_secret: '',
  lead_webhook_secret: '',
  voice_transfer_number: '',
  voice_greeting_en: '',
  voice_greeting_ar: '',
  voice_record_notice: true,
  voice_retention_days: 90,
  // --- Hard-Masked Agent Bridge Calling (Zero Phone History Exposure)
  masked_call_provider: 'none',
  masked_call_caller_id: '',
  masked_call_twilio_sid: '',
  masked_call_twilio_token: '',
  masked_call_webhook_url: '',
  masked_call_webhook_secret: '',
  masked_call_record: true,
  // --- AI (with PDPL PII Shield & Multi-Provider Omni-Router)
  ai_enabled: false,
  ai_provider: 'groq',
  ai_base_url: '',
  ai_api_key: '',
  ai_model: '',
  ai_openai_api_key: '',
  ai_openai_model: 'gpt-4.1',
  ai_anthropic_api_key: '',
  ai_anthropic_model: 'claude-sonnet-4-20250514',
  ai_gemini_api_key: '',
  ai_gemini_model: 'gemini-2.5-pro',
  ai_openrouter_api_key: '',
  ai_openrouter_model: 'anthropic/claude-sonnet-4',
  ai_groq_api_key: '',
  ai_groq_model: 'llama-3.3-70b-versatile',
  ai_perplexity_api_key: '',
  ai_perplexity_model: 'sonar-pro',
  ai_custom_omni_base_url: '',
  ai_custom_omni_api_key: '',
  ai_custom_omni_model: '',
  ai_omni_route_order: ['openai', 'anthropic', 'gemini', 'openrouter', 'groq', 'perplexity', 'custom_omni'],
  ai_omni_task_routing: {},
  ai_fallback_provider: '',
  ai_fallback_base_url: '',
  ai_fallback_api_key: '',
  ai_fallback_model: '',
  ai_fallback2_provider: '',
  ai_fallback2_base_url: '',
  ai_fallback2_api_key: '',
  ai_fallback2_model: '',
  ai_cloudflare_account_id: '',
  ai_cloudflare_gateway_token: '',
  ai_company_context: '',
  ai_blocked_providers: ['deepseek'],
  ai_allow_nonvault_vision_free: false,
  ai_staff_daily_req_limit: 150,
  ai_staff_rpm_limit: 10,
  // --- Web Search
  web_search_provider: 'duckduckgo',
  web_search_api_key: '',
  web_search_searxng_url: '',
  // --- SIP / VoIP Softphone
  sip_enabled: false,
  sip_ws_url: '',
  sip_domain: '',
  sip_outbound_proxy: '',
  sip_ice_servers: '[]',
  sip_caller_id_mode: 'company_main',
  sip_vault_bridge_prefix: '',
  sip_webhook_secret: '',
  sip_ws_token_secret: '',
  sip_ws_token_ttl_s: 900,
  sip_turn_urls: '',
  sip_turn_secret: '',
  sip_turn_ttl_s: 3600,
  sip_turn_region: 'UAE / Dubai (me-central-1)',
  sip_ice_transport_policy: 'all',
  // --- LiveKit SFU
  livekit_url: '',
  livekit_api_key: '',
  livekit_api_secret: '',
  // --- Zadarma Cloud PBX & WebRTC Extensions (Standalone Betterway Inside App)
  pbx_enabled: false,
  pbx_api_key: '',
  pbx_api_secret: '',
  pbx_id: '',
  pbx_default_did: '',
  pbx_sms_sender_id: '',
  pbx_webhook_secret: '',
  pbx_auto_leads: true,
  pbx_auto_route: true,
  pbx_webrtc_enabled: true,
  pbx_recording_default: true,
  pbx_direct_numbers: '[]',
  pbx_numbers: '[]',
  // --- Push Notifications (Web Push VAPID & FCM)
  vapid_public_key: '',
  vapid_private_key: '',
  fcm_service_account_json: '',
  push_hide_preview_global: false,
  // --- Office Reception QR & Office Wi-Fi Anti-Loophole Security (Oud Metha / Umm Hurair 2)
  office_wifi_ssid: 'Betterway_Mortgage',
  office_wifi_bssid: '9C:C7:D3:B8:75:FC',
  office_wifi_public_ips: '',
  office_wifi_gateway_ip: '10.255.254.1',
  office_wifi_strict_ip: true,
  office_gps_name: 'Office 603, B1, Abdulla Ali Hamad Saeed Bu Haleeba Building, Umm Hurair 2, Dubai',
  office_gps_lat: '25.2397',
  office_gps_lng: '55.3119',
  office_gps_radius_m: 150,
  office_gps_enforce: false,
  qr_token_secret: '',
  qr_mode: 'rotating',
  qr_step_seconds: 20,
  qr_require_live_camera: true,
  qr_fixed_version: 1,
  device_binding_enforce: true,
  gps_max_accuracy_m: 150,
  mobile_require_device_approval: false,
  gps_retention_days: 90,
  field_duty_auto_stop_hour: 21,
  // --- e-invoicing (UAE PINT AE / Peppol)
  einv_enabled: false,
  einv_asp_name: '',
  einv_asp_appointed_on: '',
  einv_endpoint: '',
  einv_api_key: '',
  einv_endpoint_id: '',
  einv_scheme_id: '0235',
  einv_auto_submit: false,
  // --- bank feed
  bank_webhook_secret: '',
  // --- WPS
  wps_employer_id: '',
  wps_bank_routing: '',
  wps_employer_ref: '',
  // --- UAE compliance
  company_address_ar: '',
  establishment_card_no: '',
  establishment_card_expiry: '',
  ct_application_reference: '',
  ct_application_date: '',
  ct_application_status: '',
  company_name_ar: '',
  licence_name_en: BW_COMPANY_NAME,
  licence_authority: 'Department of Economy and Tourism (DET), Dubai',
  licence_issue_date: '2023-06-01',
  licence_expiry_date: '2027-05-31',
  dcci_no: '',
  commercial_register_no: '',
  company_legal_form: 'Limited Liability Company (L.L.C)',
  vat_registered: true,
  vat_filing_frequency: 'Quarterly',
  ct_registered: false,
  ct_trn: '',
  financial_year_end: '12-31',
  einv_revenue_over_50m: false,
  compliance_mode: 'enforce',
  activity_scope_mode: 'warn',
  sanctions_review_days: 365,
  // --- Google Workspace (betterwaymortgages.ae) SSO, Gmail, Calendar & Directory Sync
  gws_domain: 'betterwaymortgages.ae',
  gws_client_id: '',
  gws_client_secret: '',
  gws_service_account_json: '',
  gws_admin_email: 'warda@betterwaymortgages.ae',
  gws_sso_enabled: false,
  gws_gmail_enabled: false,
  gws_calendar_enabled: false,
  gws_directory_sync_enabled: false,
  gws_last_sync_at: '',
  gws_last_sync_count: 0,
  gws_synced_emails: {},
  // --- UAE mortgage rules (CBUAE 2026 ceilings)
  aml_cash_threshold: 55000,
  aml_filing_days: 5,
  ui_lang: 'en',
  // Outside contacts who may use Betterway Inside chat (user ids).
  inside_collaborators: [],
  // No longer used for staff: access is fixed per role in shared/rbac-matrix.ts. Kept so earlier collaborator grants are still read.
  rbac_matrix_overrides: {},
  rbac_user_overrides: {},
  seeded: {},
}

export const SECRET_SETTINGS = new Set([
  'qr_token_secret',
  ...CONNECTOR_SECRET_KEYS,
  'meta_verify_token',
  'mail_accounts',
  'smtp_pass',
  'resend_api_key',
  'r2_secret_access_key',
  'supabase_service_key',
  'wa_access_token',
  'wa_app_secret',
  'wa_verify_token',
  'ai_api_key',
  'ai_openai_api_key',
  'ai_anthropic_api_key',
  'ai_gemini_api_key',
  'ai_openrouter_api_key',
  'ai_groq_api_key',
  'ai_perplexity_api_key',
  'ai_custom_omni_api_key',
  'ai_fallback_api_key',
  'ai_fallback2_api_key',
  'ai_cloudflare_gateway_token',
  'voice_secret',
  'lead_webhook_secret',
  'einv_api_key',
  'bank_webhook_secret',
  'masked_call_twilio_token',
  'masked_call_webhook_secret',
  'web_search_api_key',
  'sip_webhook_secret',
  'sip_ws_token_secret',
  'sip_turn_secret',
  'sip_ice_servers',
  'livekit_api_secret',
  'pbx_api_key',
  'pbx_api_secret',
  'pbx_webhook_secret',
  'vapid_private_key',
  'fcm_service_account_json',
  'gws_client_secret',
  'gws_service_account_json',
])

const caches = new WeakMap<object, Record<string, any>>()

export function loadSettings(): Record<string, any> {
  let cache = caches.get(currentDb()) ?? null
  if (!cache) {
    cache = { ...SETTING_DEFAULTS }
    // The company's storage is not part of the demo account, not even its address.
    if (isDemoWorkspace()) Object.assign(cache, { supabase_url: '', supabase_service_key: '' })
    caches.set(currentDb(), cache)
    for (const r of q.all<{ key: string; value: string }>('SELECT key, value FROM settings')) {
      const val = safeJson(r.value, null)
      cache[r.key] = SECRET_SETTINGS.has(r.key) && typeof val === 'string' ? decryptSecret(val) : val
    }
    const s = config.smtp
    if (s.host && !cache.smtp_host && !inDemo()) {
      cache.smtp_host = s.host
      cache.smtp_port = s.port
      cache.smtp_user = s.user
      cache.smtp_pass = s.pass
      cache.smtp_from = s.from
      cache.smtp_secure = s.secure
    }
  }
  return cache
}

export const getSetting = <T = any>(key: string): T => loadSettings()[key] as T

export function setSettings(patch: Record<string, any>) {
  for (const [k, v] of Object.entries(patch)) {
    if (!(k in SETTING_DEFAULTS)) continue
    const stored = SECRET_SETTINGS.has(k) && typeof v === 'string' && v ? encryptSecret(v) : v
    q.run(
      `INSERT INTO settings(key, value, updated_at) VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      k,
      JSON.stringify(stored),
      nowIso(),
    )
  }
  caches.delete(currentDb())
}

/** Company details and app preferences every signed-in person may see. All other settings stay with the administrators. */
const EVERYONE_SETTINGS = [
  'company_name',
  'company_name_ar',
  'company_address',
  'company_address_ar',
  'company_phone',
  'company_email',
  'company_info_email',
  'company_website',
  'company_trade_license',
  'company_dul',
  'base_currency',
  'ui_lang',
  'nav_layout',
] as const

export function everyoneSettings(): Record<string, unknown> {
  const loaded = loadSettings()
  return Object.fromEntries(EVERYONE_SETTINGS.map(k => [k, loaded[k]]))
}

export function publicSettings(includeSecrets = false) {
  const loaded = loadSettings()
  const s = Object.fromEntries(Object.keys(SETTING_DEFAULTS).map(k => [k, loaded[k]]))
  delete s.seeded
  delete s.supabase_cursors
  delete s.inside_collaborators
  delete s.rbac_matrix_overrides
  delete s.rbac_user_overrides
  s.has_document_seal = Boolean(loaded.document_seal)
  s.has_document_signature = Boolean(loaded.document_signature)
  if (!includeSecrets) {
    for (const k of SECRET_SETTINGS) s[k] = s[k] ? '********' : ''
    s.document_seal = ''
    s.document_signature = ''
  }
  return s
}

// ---- secret encryption (AES-256-GCM). Key: APP_SECRET env var, or an auto-generated key file in the data directory.
let key: Buffer | null = null
let warnedMissingAppSecret = false

function secretKey(): Buffer {
  if (key) return key
  const env = (process.env.APP_SECRET || '').trim()
  if (env) {
    if (config.isProd && env.length < 32 && process.env.REQUIRE_APP_SECRET === 'true') {
      throw new Error('APP_SECRET must be at least 32 characters when REQUIRE_APP_SECRET=true in production')
    }
    key = crypto.createHash('sha256').update(env).digest()
  } else {
    if (config.isProd && process.env.REQUIRE_APP_SECRET === 'true') {
      throw new Error('APP_SECRET is required in production when REQUIRE_APP_SECRET=true')
    }
    if (config.isProd && !warnedMissingAppSecret) {
      warnedMissingAppSecret = true
      console.warn(
        '[security] APP_SECRET is not set in production; falling back to data/.secret. Set a 32+ char APP_SECRET env var so encrypted secrets survive volume resets.',
      )
    }
    const f = path.join(dirs.data, '.secret')
    if (!fs.existsSync(f)) fs.writeFileSync(f, crypto.randomBytes(32).toString('hex'), { mode: 0o600 })
    key = Buffer.from(fs.readFileSync(f, 'utf8').trim(), 'hex')
  }
  return key
}

export function encryptSecret(v: string): string {
  if (!v || v.startsWith('enc:v1:')) return v
  const iv = crypto.randomBytes(12)
  const c = crypto.createCipheriv('aes-256-gcm', secretKey(), iv)
  const enc = Buffer.concat([c.update(v, 'utf8'), c.final()])
  return 'enc:v1:' + Buffer.concat([iv, c.getAuthTag(), enc]).toString('base64')
}

export function decryptSecret(v: string): string {
  if (typeof v !== 'string' || !v.startsWith('enc:v1:')) return v
  try {
    const b = Buffer.from(v.slice(7), 'base64')
    const d = crypto.createDecipheriv('aes-256-gcm', secretKey(), b.subarray(0, 12))
    d.setAuthTag(b.subarray(12, 28))
    return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8')
  } catch {
    console.error('[security] Failed to decrypt enc:v1 secret — check that APP_SECRET / data/.secret matches the key that encrypted it.')
    return ''
  }
}

/** For values that say themselves whether they belong to the demo account (stream tickets, demo sign-ins). */
export function hmacAnyWorkspace(payload: string): string {
  return crypto.createHmac('sha256', secretKey()).update(payload).digest('hex')
}

/** Signs a value for this workspace only: a badge, QR code or link made in the demo account is worth nothing in the real system. */
export function hmacWithAppSecret(payload: string): string {
  return hmacAnyWorkspace(isDemoWorkspace() ? `demo:${payload}` : payload)
}

/** Company details as currently saved in Settings (falling back to the official defaults), for pages and documents. */
export function companyDetails() {
  return corporateFooterDetails({
    company_name: getSetting('company_name'),
    company_address: getSetting('company_address'),
    company_phone: getSetting('company_phone'),
    company_email: getSetting('company_email'),
    company_info_email: getSetting('company_info_email'),
    company_website: getSetting('company_website'),
    company_trade_license: getSetting('company_trade_license'),
    company_dul: getSetting('company_dul'),
  })
}
