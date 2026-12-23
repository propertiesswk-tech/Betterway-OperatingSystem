import path from 'node:path'
import fs from 'node:fs'
import crypto from 'node:crypto'

const env = process.env
const bool = (v: string | undefined, d: boolean) =>
  v === undefined || v === '' ? d : ['1', 'true', 'yes', 'on'].includes(v.toLowerCase())

if (process.env.REQUIRE_DATABASE_URL === 'true' && !process.env.DATABASE_URL) {
  // Hosts with a disposable disk (e.g. ECS Fargate / Cloudflare Containers) set this so a missing secret can never silently create a throw-away SQLite database.
  throw new Error('DATABASE_URL is required on this host but is not set. Refusing to start on a local database file.')
}

/** In production well-known defaults are never used: explicit env var, BW_DEFAULT_STAFF_PASSWORD (12+ chars), or random one-time password at first seed. */
export function resolveAccountsConfig(sourceEnv: Record<string, string | undefined>) {
  const isProdEnv = (sourceEnv.NODE_ENV ?? 'development') === 'production'
  const rawDefaultStaffPw = sourceEnv.BW_DEFAULT_STAFF_PASSWORD?.trim() ?? ''
  const sharedStaffPassword = rawDefaultStaffPw.length >= 12 ? rawDefaultStaffPw : undefined
  if (rawDefaultStaffPw && rawDefaultStaffPw.length < 12) {
    console.warn('[Betterway Config] Ignoring BW_DEFAULT_STAFF_PASSWORD shorter than 12 characters.')
  }

  const initialPassword = (value: string | undefined, fallback: string) => {
    const clean = value?.trim()
    if (clean) return { password: clean, generated: false }
    if (sharedStaffPassword) return { password: sharedStaffPassword, generated: false }
    return isProdEnv
      ? { password: crypto.randomBytes(12).toString('base64url') + 'aA1', generated: true }
      : { password: fallback, generated: false }
  }

  const ownerInit = initialPassword(sourceEnv.OWNER_PASSWORD, 'Owner1@betterway2026')
  const owner2Init = initialPassword(sourceEnv.OWNER2_PASSWORD, 'Owner2@betterway2026')
  const adminInit = initialPassword(sourceEnv.ADMIN_PASSWORD, 'Admin@betterway2026')
  const teamManagerInit = initialPassword(sourceEnv.TEAM_MANAGER_PASSWORD, 'Manager@betterway2026')
  const opsManagerInit = initialPassword(sourceEnv.OPS_MANAGER_PASSWORD, 'Ops@betterway2026')
  const hrInit = initialPassword(sourceEnv.HR_PASSWORD, 'Hr@betterway2026')
  const itMarketingInit = initialPassword(sourceEnv.IT_MARKETING_PASSWORD, 'Marketing@betterway2026')
  const advisorInit = initialPassword(sourceEnv.ADVISOR_PASSWORD, 'Advisor@betterway2026')

  return {
    ownerEmail: (sourceEnv.OWNER_EMAIL ?? 'warda@betterwaymortgages.ae').toLowerCase(),
    ownerName: sourceEnv.OWNER_NAME ?? 'Co-Owner — Managing Partner',
    ownerPassword: ownerInit.password,
    ownerPasswordGenerated: ownerInit.generated,
    owner2Email: (sourceEnv.OWNER2_EMAIL ?? 'shabib@betterwaymortgages.ae').toLowerCase(),
    owner2Name: sourceEnv.OWNER2_NAME ?? 'Co-Owner — Founder',
    owner2Password: owner2Init.password,
    owner2PasswordGenerated: owner2Init.generated,
    adminEmail: (sourceEnv.ADMIN_EMAIL ?? 'admin@betterwaymortgages.ae').toLowerCase(),
    adminName: sourceEnv.ADMIN_NAME ?? 'Office Administrator',
    adminPassword: adminInit.password,
    adminPasswordGenerated: adminInit.generated,
    teamManagerEmail: (sourceEnv.TEAM_MANAGER_EMAIL ?? 'manager@betterwaymortgages.ae').toLowerCase(),
    teamManagerName: sourceEnv.TEAM_MANAGER_NAME ?? 'Sales Team Manager',
    teamManagerPassword: teamManagerInit.password,
    teamManagerPasswordGenerated: teamManagerInit.generated,
    opsManagerEmail: (sourceEnv.OPS_MANAGER_EMAIL ?? 'operations@betterwaymortgages.ae').toLowerCase(),
    opsManagerName: sourceEnv.OPS_MANAGER_NAME ?? 'Operations Manager',
    opsManagerPassword: opsManagerInit.password,
    opsManagerPasswordGenerated: opsManagerInit.generated,
    hrEmail: (sourceEnv.HR_EMAIL ?? 'hr@betterwaymortgages.ae').toLowerCase(),
    hrName: sourceEnv.HR_NAME ?? 'HR & Licensing Manager',
    hrPassword: hrInit.password,
    hrPasswordGenerated: hrInit.generated,
    itMarketingEmail: (sourceEnv.IT_MARKETING_EMAIL ?? 'marketing@betterwaymortgages.ae').toLowerCase(),
    itMarketingName: sourceEnv.IT_MARKETING_NAME ?? 'Marketing & IT Lead',
    itMarketingPassword: itMarketingInit.password,
    itMarketingPasswordGenerated: itMarketingInit.generated,
    advisorPassword: advisorInit.password,
    advisorPasswordGenerated: advisorInit.generated,
  }
}

const resolvedAccounts = resolveAccountsConfig(env)

const resolvedPublicUrl = (env.PUBLIC_URL ?? 'https://os.betterwaymortgages.ae').trim() || 'https://os.betterwaymortgages.ae'
const resolvedWebsiteUrl = (env.WEBSITE_URL ?? 'https://betterwaymortgages.ae').trim() || 'https://betterwaymortgages.ae'

export const config = {
  env: env.NODE_ENV ?? 'development',
  isProd: (env.NODE_ENV ?? 'development') === 'production',
  port: Number(env.PORT ?? 8080),
  host: env.HOST ?? '0.0.0.0',
  dataDir: path.resolve(env.DATA_DIR ?? 'data'),
  /** When set, the app runs on PostgreSQL (e.g. Supabase) instead of the local SQLite file. */
  databaseUrl: env.DATABASE_URL ?? '',
  pgSchema: (env.PG_SCHEMA ?? 'betterway').replace(/[^a-z0-9_]/gi, '').toLowerCase() || 'betterway',
  publicUrl: resolvedPublicUrl,
  baseUrl: resolvedPublicUrl,
  websiteUrl: resolvedWebsiteUrl,
  /** Betterway Hub: where clients and partners apply and sign in. */
  hubUrl: (env.BW_HUB_URL ?? 'https://hub.betterwaymortgages.ae').replace(/\/+$/, ''),
  timezone: env.APP_TIMEZONE ?? 'Asia/Dubai',
  schedulerEnabled: bool(env.SCHEDULER_ENABLED, true),
  /** Keep production database clean at first start unless STARTER_DATA=true is explicitly set. */
  starterData: bool(env.STARTER_DATA, false),
  /** Adds the catalogued Dubai APL bank-approved projects once each at start-up. */
  aplProjects: bool(env.APL_PROJECTS, true),
  /** Set to a new token (for example a date) to clear all business data once, after taking a backup, on the next start. */
  resetToken: (env.RESET_BUSINESS_DATA_ON_START ?? '').trim(),
  baseCurrency: env.BASE_CURRENCY ?? 'AED',
  cookieSecure: env.COOKIE_SECURE === undefined ? undefined : bool(env.COOKIE_SECURE, true),
  sessionHours: Number(env.SESSION_HOURS ?? 12),
  trustProxy: bool(env.TRUST_PROXY, false),
  /** Only Cloudflare overwrites CF-Connecting-IP. Elsewhere (AWS CloudFront / ALB) a client can send that header itself. */
  behindCloudflare: bool(env.BEHIND_CLOUDFLARE, false),
  corsAllowedOrigins: (env.CORS_ALLOWED_ORIGINS ?? '')
    .split(',')
    .map(s => s.trim().replace(/\/+$/, '').toLowerCase())
    .filter(Boolean),
  amplifyAppId: (env.AMPLIFY_APP_ID ?? '').trim().toLowerCase().replace(/[^a-z0-9]/g, ''),
  maxUploadMb: Number(env.MAX_UPLOAD_MB ?? 25),
  cloudflareEdgeSecret: (env.BW_CLOUDFLARE_EDGE_SECRET ?? env.CLOUDFLARE_EDGE_SECRET ?? '').trim(),
  intakeHmacSecret: (env.BW_INTAKE_HMAC_SECRET ?? env.INTAKE_HMAC_SECRET ?? '').trim(),
  hikvisionHmacSecret: (env.BW_HIKVISION_HMAC_SECRET ?? env.HIKVISION_HMAC_SECRET ?? '').trim(),
  clientPortalSecret: (env.BW_CLIENT_PORTAL_SECRET ?? env.CLIENT_PORTAL_SECRET ?? '').trim(),
  partnerPortalSecret: (env.BW_PARTNER_PORTAL_SECRET ?? env.PARTNER_PORTAL_SECRET ?? '').trim(),
  bankMailWebhookSecret: (env.BW_BANK_MAIL_WEBHOOK_SECRET ?? env.BANK_MAIL_WEBHOOK_SECRET ?? '').trim(),
  cronSecret: (env.CRON_SECRET ?? '').trim(),
  supabaseUrl: (env.SUPABASE_URL ?? env.NEXT_PUBLIC_SUPABASE_URL ?? '').trim(),
  supabaseServiceRoleKey: (env.SUPABASE_SERVICE_ROLE_KEY ?? '').trim(),
  demo: {
    enabled: bool(env.DEMO_ENABLED, false),
    email: (env.DEMO_EMAIL ?? 'demo@betterwaymortgages.ae').toLowerCase(),
    password: env.DEMO_PASSWORD ?? '',
  },
  accounts: resolvedAccounts,
  smtp: {
    host: env.SMTP_HOST ?? '',
    port: Number(env.SMTP_PORT ?? 587),
    user: env.SMTP_USER ?? '',
    pass: env.SMTP_PASS ?? '',
    from: env.SMTP_FROM ?? '',
    secure: bool(env.SMTP_SECURE, false),
  },
}

export const dirs = {
  demo: path.join(config.dataDir, 'demo'),
  data: config.dataDir,
  uploads: path.join(config.dataDir, 'uploads'),
  backups: path.join(config.dataDir, 'backups'),
  db: path.join(config.dataDir, 'betterway.db'),
}

export function ensureDirs() {
  for (const d of [dirs.data, dirs.uploads, dirs.backups, dirs.demo]) fs.mkdirSync(d, { recursive: true })
}

/** Backup files: a copy of the SQLite file, or a gzip NDJSON snapshot when running on PostgreSQL. */
export const BACKUP_EXT = config.databaseUrl ? '.json.gz' : '.db'
export const isBackupFile = (f: string) => f.endsWith('.db') || f.endsWith('.json.gz')
