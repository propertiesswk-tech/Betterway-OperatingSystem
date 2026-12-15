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

/** In production the well-known default passwords are never used: without an explicit env value a random one is generated once at first start. */
const production = (env.NODE_ENV ?? 'development') === 'production'
const initialPassword = (value: string | undefined, fallback: string) => {
  const clean = value?.trim()
  return clean
    ? { password: clean, generated: false }
    : production
      ? { password: crypto.randomBytes(12).toString('base64url') + 'aA1', generated: true }
      : { password: fallback, generated: false }
}

const ownerInit = initialPassword(env.OWNER_PASSWORD, 'Warda@betterway2026')
const owner2Init = initialPassword(env.OWNER2_PASSWORD, 'Shabib@betterway2026')
const adminInit = initialPassword(env.ADMIN_PASSWORD, 'Admin@betterway2026')
const teamManagerInit = initialPassword(env.TEAM_MANAGER_PASSWORD, 'Daniel@betterway2026')
const opsManagerInit = initialPassword(env.OPS_MANAGER_PASSWORD, 'Elton@betterway2026')
const hrInit = initialPassword(env.HR_PASSWORD, 'Rahaba@betterway2026')
const itMarketingInit = initialPassword(env.IT_MARKETING_PASSWORD, 'Nusrik@betterway2026')
const advisorInit = initialPassword(env.ADVISOR_PASSWORD, 'Advisor@betterway2026')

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
    email: (env.DEMO_EMAIL ?? 'demo@betterwaymortgages.com').toLowerCase(),
    password: env.DEMO_PASSWORD ?? 'Demo@BW2026',
  },
  accounts: {
    ownerEmail: (env.OWNER_EMAIL ?? 'warda@betterwaymortgages.com').toLowerCase(),
    ownerName: env.OWNER_NAME ?? 'Warda Kapadia',
    ownerPassword: ownerInit.password,
    ownerPasswordGenerated: ownerInit.generated,
    owner2Email: (env.OWNER2_EMAIL ?? 'shabib@betterwaymortgages.com').toLowerCase(),
    owner2Name: env.OWNER2_NAME ?? 'Shabib Siraj',
    owner2Password: owner2Init.password,
    owner2PasswordGenerated: owner2Init.generated,
    adminEmail: (env.ADMIN_EMAIL ?? 'admin@betterwaymortgages.com').toLowerCase(),
    adminName: env.ADMIN_NAME ?? 'Office Admin',
    adminPassword: adminInit.password,
    adminPasswordGenerated: adminInit.generated,
    teamManagerEmail: (env.TEAM_MANAGER_EMAIL ?? 'daniel@betterwaymortgages.com').toLowerCase(),
    teamManagerName: env.TEAM_MANAGER_NAME ?? 'Daniel Xavier',
    teamManagerPassword: teamManagerInit.password,
    teamManagerPasswordGenerated: teamManagerInit.generated,
    opsManagerEmail: (env.OPS_MANAGER_EMAIL ?? 'elton@betterwaymortgages.com').toLowerCase(),
    opsManagerName: env.OPS_MANAGER_NAME ?? 'Elton Frank',
    opsManagerPassword: opsManagerInit.password,
    opsManagerPasswordGenerated: opsManagerInit.generated,
    hrEmail: (env.HR_EMAIL ?? 'rahaba@betterwaymortgages.com').toLowerCase(),
    hrName: env.HR_NAME ?? 'Rahaba Azeez',
    hrPassword: hrInit.password,
    hrPasswordGenerated: hrInit.generated,
    itMarketingEmail: (env.IT_MARKETING_EMAIL ?? 'nusrik@betterwaymortgages.com').toLowerCase(),
    itMarketingName: env.IT_MARKETING_NAME ?? 'Muhammad Nusrik',
    itMarketingPassword: itMarketingInit.password,
    itMarketingPasswordGenerated: itMarketingInit.generated,
    advisorPassword: advisorInit.password,
  },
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
