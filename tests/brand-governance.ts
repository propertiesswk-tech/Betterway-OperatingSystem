import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

import {
  BW_OWNERS,
  BW_STAFF_ACCOUNTS,
  canAccessAdminLogic,
  canAccessClientVault,
  canAccessDocumentTemplates,
  canAccessFieldLiveMap,
  canAccessMasterLog,
  canPrintReceptionQr,
  canUseAdvisorDesk,
  getCaseLoginScope,
  getOwnerSuiteTitle,
  isOwnerBwUser,
  normalizeBwEmail,
  resolveBwRole,
} from '../src/shared/bw-staff-access'
import {
  BW_BRAND_COLORS,
  BW_COMPANY_ADDRESS,
  BW_COMPANY_EMAIL,
  BW_COMPANY_HOURS,
  BW_COMPANY_NAME,
  BW_COMPANY_PHONE,
  BW_COMPANY_PRIMARY_WEBSITE,
  BW_DET_LICENCE,
  BW_DUL_NUMBER,
  BW_TRADING_NAME,
  corporateFooterDetails,
  corporatePdfFooter,
} from '../src/shared/corporate-footer'
import { config } from '../src/server/config'
import { pgConnectionOptions } from '../src/server/pgbridge'
import { fromCents, parseCsv, r2, toCents, toCsv } from '../src/server/util'
import { isBlockedHostname, isPrivateIp } from '../src/server/lib/net-guard'
import { withShareCard } from '../src/server/lib/share-card'
import { friendlyValidation } from '../src/server/lib/friendly-errors'
import { BwEmblem, BwLogo } from '../src/web/components/BwBrand'
import { BRAND, BRAND_VERSION } from '../src/web/lib/brand'

const ROOT = path.resolve(import.meta.dirname, '..')

const FORBIDDEN_PATTERNS: readonly RegExp[] = [
  /swk/i,
  /al\s*saqr/i,
  /\b51517\b/,
  /\bejari\b/i,
  /\bform\s*a\b/i,
  /\btrakheesi\b/i,
  /public\/brand\/(?:sovereign|kit)\b/i,
  /\b(?:haseeb|talha|fareed|shahid|umar|saifullah|sanket|sanketh|meenakshi|samarth|areeba|hamza)\b/i,
]

function readText(rel: string): string {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8')
}

function collectFiles(relDir: string): string[] {
  const abs = path.join(ROOT, relDir)
  if (!fs.existsSync(abs)) return []
  const out: string[] = []
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) walk(full)
      else out.push(path.relative(ROOT, full).replace(/\\/g, '/'))
    }
  }
  walk(abs)
  return out
}

// 1. Staff governance: exact 9 accounts across 7 distinct roles, 2 OWNERS
assert.equal(BW_STAFF_ACCOUNTS.length, 9, 'BW_STAFF_ACCOUNTS must contain exactly 9 accounts')
const distinctRoles = new Set(BW_STAFF_ACCOUNTS.map(a => a.role))
assert.equal(distinctRoles.size, 7, 'BW_STAFF_ACCOUNTS must span exactly 7 distinct roles')
for (const role of ['OWNER', 'OFFICE_ADMIN', 'TEAM_MANAGER', 'OPERATIONS_MANAGER', 'HR_MANAGER', 'IT_MARKETING', 'ADVISOR'] as const) {
  assert.ok(distinctRoles.has(role), `Missing seeded role: ${role}`)
}

const owners = BW_STAFF_ACCOUNTS.filter(a => a.role === 'OWNER')
assert.equal(owners.length, 2, 'Exactly 2 OWNER accounts required')
assert.equal(BW_OWNERS.length, 2, 'BW_OWNERS must export exactly 2 owners')
assert.deepEqual(
  owners.map(o => o.email).sort(),
  ['shabib@betterwaymortgages.ae', 'warda@betterwaymortgages.ae'],
)

// Zero hardcoded personal staff names in seeded display names & every email uses @betterwaymortgages.ae
for (const acc of BW_STAFF_ACCOUNTS) {
  assert.ok(acc.email.endsWith('@betterwaymortgages.ae'), `Seeded seat must use @betterwaymortgages.ae: ${acc.email}`)
  assert.doesNotMatch(
    acc.name,
    /\b(?:warda|shabib|daniel|elton|rahaba|nusrik|asif|reshma|kapadia|siraj|xavier|azeez|rajan)\b/i,
    `Seeded display name must be role-based (zero hardcoded personal names): ${acc.name}`,
  )
}

assert.equal(normalizeBwEmail('warda@betterwaymortgages.com'), 'warda@betterwaymortgages.ae')
assert.equal(normalizeBwEmail('shabib@betterwaymortgages.com'), 'shabib@betterwaymortgages.ae')
assert.equal(normalizeBwEmail('admin@betterwaymortgages.com'), 'admin@betterwaymortgages.ae')

const owner1 = BW_STAFF_ACCOUNTS.find(a => a.email === 'warda@betterwaymortgages.ae')!
const owner2 = BW_STAFF_ACCOUNTS.find(a => a.email === 'shabib@betterwaymortgages.ae')!
const admin = BW_STAFF_ACCOUNTS.find(a => a.email === 'admin@betterwaymortgages.ae')!
const teamMgr = BW_STAFF_ACCOUNTS.find(a => a.email === 'manager@betterwaymortgages.ae')!
const opsMgr = BW_STAFF_ACCOUNTS.find(a => a.email === 'operations@betterwaymortgages.ae')!
const hrMgr = BW_STAFF_ACCOUNTS.find(a => a.email === 'hr@betterwaymortgages.ae')!
const mktLead = BW_STAFF_ACCOUNTS.find(a => a.email === 'marketing@betterwaymortgages.ae')!
const advisor1 = BW_STAFF_ACCOUNTS.find(a => a.email === 'advisor1@betterwaymortgages.ae')!
const advisor2 = BW_STAFF_ACCOUNTS.find(a => a.email === 'advisor2@betterwaymortgages.ae')!

assert.equal(owner1.empCode, 'BW-001')
assert.equal(owner2.empCode, 'BW-002')
assert.equal(admin.empCode, 'BW-000')
assert.equal(teamMgr.empCode, 'BW-003')
assert.equal(opsMgr.empCode, 'BW-004')
assert.equal(hrMgr.empCode, 'BW-005')
assert.equal(mktLead.empCode, 'BW-006')
assert.equal(advisor1.empCode, 'BW-007')
assert.equal(advisor2.empCode, 'BW-008')

// Role & scope guards
assert.equal(isOwnerBwUser(owner1), true)
assert.equal(isOwnerBwUser(owner2), true)
assert.equal(isOwnerBwUser(admin), false)
assert.equal(isOwnerBwUser({ email: advisor1.email, role: 'OWNER' }), false, 'Non-owner email cannot spoof OWNER')
assert.equal(isOwnerBwUser({ ...owner1, party_id: 42 }), false, 'Portal users can never be OWNER')

// Regression: non-owner email claiming OWNER role must fail closed across BOTH isOwnerBwUser and resolveBwRole
const rogueOwnerClaim = { email: 'rogue@betterwaymortgages.ae', role: 'OWNER' }
assert.equal(isOwnerBwUser(rogueOwnerClaim), false, 'Rogue email claiming OWNER must be denied by isOwnerBwUser')
assert.equal(resolveBwRole(rogueOwnerClaim), null, 'Rogue email claiming OWNER must fail closed in resolveBwRole')
assert.equal(getCaseLoginScope(rogueOwnerClaim), 'CREATOR_ONLY', 'Rogue email claiming OWNER must never receive OWNER_ALL_COMPANY')
assert.equal(canAccessClientVault(rogueOwnerClaim), false, 'Rogue email claiming OWNER must be denied Client Vault')
assert.equal(canAccessAdminLogic(rogueOwnerClaim), false, 'Rogue email claiming OWNER must be denied Admin Logic')
assert.equal(canAccessMasterLog(rogueOwnerClaim), false, 'Rogue email claiming OWNER must be denied Master Log')

for (const missingEmailOwner of [
  { role: 'OWNER' },
  { email: '', role: 'OWNER' },
  { email: null, role: 'OWNER' },
  { email: '', role: 'OWNER', dbVerified: true },
] as const) {
  assert.equal(isOwnerBwUser(missingEmailOwner), false, 'Missing/empty email claiming OWNER must be denied by isOwnerBwUser')
  assert.equal(resolveBwRole(missingEmailOwner), null, 'Missing/empty email claiming OWNER must fail closed in resolveBwRole')
  assert.equal(getCaseLoginScope(missingEmailOwner), 'CREATOR_ONLY', 'Missing/empty email claiming OWNER must never receive OWNER_ALL_COMPANY')
}

assert.equal(getCaseLoginScope(owner1), 'OWNER_ALL_COMPANY')
assert.equal(getCaseLoginScope(owner2), 'OWNER_ALL_COMPANY')
assert.equal(getCaseLoginScope(opsMgr), 'OPERATIONS_TEAM_DESK')
assert.equal(getCaseLoginScope(teamMgr), 'TEAM_MANAGER_DESK')
assert.equal(getCaseLoginScope(advisor1), 'CREATOR_ONLY')
assert.equal(getCaseLoginScope(advisor2), 'CREATOR_ONLY')

assert.equal(getOwnerSuiteTitle(owner1), 'Company Overview')
assert.equal(getOwnerSuiteTitle(owner2), 'Company Overview')
assert.equal(getOwnerSuiteTitle({ ...owner1, name: 'Managing Partner Custom' }), 'Company Overview')
assert.equal(getOwnerSuiteTitle(advisor1), '')

assert.equal(canAccessAdminLogic(owner1), true)
assert.equal(canAccessAdminLogic(admin), true)
assert.equal(canAccessAdminLogic(advisor1), false)

assert.equal(canUseAdvisorDesk(advisor1), true)
assert.equal(canUseAdvisorDesk(teamMgr), true)
assert.equal(canUseAdvisorDesk(opsMgr), true)
assert.equal(canUseAdvisorDesk(hrMgr), true, 'every department calls and takes leads forward')

assert.equal(canAccessClientVault(owner1), true)
assert.equal(canAccessClientVault(admin), true)
assert.equal(canAccessClientVault(advisor1), false)

assert.equal(canPrintReceptionQr(owner1), true)
assert.equal(canPrintReceptionQr(admin), true)
assert.equal(canPrintReceptionQr(hrMgr), true)
assert.equal(canPrintReceptionQr(advisor1), false)

assert.equal(canAccessFieldLiveMap(owner1), true)
assert.equal(canAccessFieldLiveMap(teamMgr), true)
assert.equal(canAccessFieldLiveMap(opsMgr), true)
assert.equal(canAccessFieldLiveMap(advisor1), false)

assert.equal(canAccessMasterLog(owner1), true)
assert.equal(canAccessMasterLog(admin), true)
assert.equal(canAccessMasterLog(advisor1), false)

assert.equal(canAccessDocumentTemplates(owner1), true)
assert.equal(canAccessDocumentTemplates(admin), true)
assert.equal(canAccessDocumentTemplates(hrMgr), true)
assert.equal(canAccessDocumentTemplates(advisor1), false)

// 2. Corporate Identity & Footer
assert.equal(BW_COMPANY_NAME, 'Betterway Mortgage Broker L.L.C')
assert.equal(BW_TRADING_NAME, 'Betterway Mortgages')
assert.equal(BW_DET_LICENCE, '1193921')
assert.equal(BW_DUL_NUMBER, 'CC5804')
assert.equal(BW_COMPANY_PHONE, '+971 55 155 4680')
assert.equal(BW_COMPANY_EMAIL, 'info@betterwaymortgages.ae')
assert.equal(BW_COMPANY_PRIMARY_WEBSITE, 'betterwaymortgages.ae')
assert.ok(BW_COMPANY_ADDRESS.includes('Office 603, B1'))
assert.ok(BW_COMPANY_HOURS.includes('Mon–Fri 9:30 AM – 6:30 PM'))
assert.equal(BW_BRAND_COLORS.midnight.toUpperCase(), '#070E1A')
assert.equal(BW_BRAND_COLORS.emerald.toUpperCase(), '#0E6954')
assert.equal(BW_BRAND_COLORS.gold.toUpperCase(), '#D7B158')

const details = corporateFooterDetails({})
assert.equal(details.name, 'Betterway Mortgage Broker L.L.C')
assert.equal(details.detLicence, '1193921')
assert.equal(details.dulNumber, 'CC5804')

const pdfFooter = corporatePdfFooter({})
assert.ok(pdfFooter.includes('Betterway Mortgage Broker L.L.C'))
assert.ok(pdfFooter.includes('1193921'))
assert.ok(pdfFooter.includes('CC5804'))
assert.ok(pdfFooter.includes('#070E1A'))
assert.ok(pdfFooter.includes('#0E6954'))
assert.ok(pdfFooter.includes('#D7B158'))
assert.ok(!/swk|51517|al\s*saqr/i.test(pdfFooter), 'corporatePdfFooter must contain zero SWK/51517/Al Saqr strings')

// 3. Brand Asset Map
assert.equal(BRAND_VERSION, 'v4.1.0-sovereign-difc')
assert.ok(BRAND.logoLight.startsWith('/brand/betterway-logo-horizontal-light-transparent.svg'))
assert.ok(BRAND.logoDark.startsWith('/brand/betterway-logo-horizontal-dark-transparent.svg'))
assert.ok(BRAND.icon.startsWith('/brand/betterway-icon.svg'))
assert.ok(BRAND.favicon.startsWith('/brand/betterway-favicon.svg'))

// 4. Locked Sovereign DIFC CSS Tokens
const tokensCss = readText('src/web/styles/tokens.css')
assert.match(tokensCss, /--bw-bg:\s*#f1efe9/i)
assert.match(tokensCss, /--bw-card:\s*#ffffff/i)
assert.match(tokensCss, /--bw-panel:\s*#070e1a/i)
assert.match(tokensCss, /--bw-primary:\s*#0e6954/i)
assert.match(tokensCss, /--bw-gold:\s*#d7b158/i)
assert.match(tokensCss, /--bw-bg:\s*#070e1a/i)
assert.match(tokensCss, /--bw-card:\s*#0c1524/i)
assert.match(tokensCss, /--bw-primary:\s*#179373/i)
assert.match(tokensCss, /^\[data-theme='dark'\],/m, 'tokens.css dark block must support nested [data-theme="dark"] containers')
assert.match(readText('src/web/styles/print.css'), /Champagne Gold Accent:\s*#D7B158/)
assert.ok(!readText('src/server/settings.ts').includes("'meta_webhook_secret'"))

// 5. Required Public Brand, Privacy, Manifest & SW Assets
const requiredPublicFiles = [
  'public/brand/betterway-logo-horizontal-light-transparent.svg',
  'public/brand/betterway-logo-horizontal-dark-transparent.svg',
  'public/brand/betterway-icon.svg',
  'public/brand/betterway-favicon.svg',
  'public/privacy.html',
  'public/manifest.webmanifest',
  'public/inside-manifest.webmanifest',
  'public/sw.js',
]
for (const rel of requiredPublicFiles) {
  assert.ok(fs.existsSync(path.join(ROOT, rel)), `Missing required public file: ${rel}`)
}

const privacyHtml = readText('public/privacy.html')
assert.ok(privacyHtml.includes('Betterway Mortgage Broker'), 'privacy.html must mention Betterway Mortgage Broker')
assert.ok(!/swk|51517|al\s*saqr/i.test(privacyHtml), 'privacy.html must contain zero SWK references')

const osManifest = JSON.parse(readText('public/manifest.webmanifest'))
assert.equal(osManifest.short_name, 'Betterway OS')
assert.ok(Array.isArray(osManifest.icons) && osManifest.icons.length >= 2)

const insideManifest = JSON.parse(readText('public/inside-manifest.webmanifest'))
assert.equal(insideManifest.name, 'Betterway Inside')
assert.ok(Array.isArray(insideManifest.icons) && insideManifest.icons.length >= 2)

// 6. Server Config & Core Foundation Utilities
assert.equal(config.pgSchema, 'betterway')
assert.equal(config.publicUrl, 'https://os.betterwaymortgages.ae')
assert.equal(config.websiteUrl, 'https://betterwaymortgages.ae')
assert.ok(config.accounts.ownerEmail === 'warda@betterwaymortgages.ae')
assert.ok(config.accounts.owner2Email === 'shabib@betterwaymortgages.ae')

assert.equal(toCents(1234.56), 123456)
assert.equal(fromCents(123456), 1234.56)
assert.equal(r2(1.005), 1.01)
const csv = toCsv(['Ref', 'Amount'], [['BW-LGN-2026-0001', '=CMD()']])
const parsedCsv = parseCsv(csv)
assert.equal(parsedCsv[1]?.[1], "'=CMD()", 'CSV export must neutralize spreadsheet formula injection')

assert.equal(isPrivateIp('127.0.0.1'), true)
assert.equal(isPrivateIp('10.255.254.1'), true)
assert.equal(isPrivateIp('8.8.8.8'), false)
assert.equal(isBlockedHostname('metadata.google.internal'), true)
assert.equal(isBlockedHostname('betterwaymortgages.ae'), false)

const pgOpts = pgConnectionOptions('postgresql://postgres:pass@db.example.supabase.co:5432/postgres')
assert.deepEqual(pgOpts.ssl, { rejectUnauthorized: true })

const fv = friendlyValidation([{ code: 'invalid_format', format: 'email', path: ['work_email'], message: 'Invalid' }])
assert.equal(fv.error, 'Work email must be a valid email address')

const logoEl = BwLogo({ tone: 'light' })
assert.equal(logoEl.props.alt, 'Betterway Mortgages')
assert.ok(String(logoEl.props.src).startsWith('/brand/betterway-logo-horizontal-light-transparent.svg'))
const emblemEl = BwEmblem({ tone: 'dark' })
assert.ok(String(emblemEl.props.src).startsWith('/brand/betterway-icon.svg'))

// Links shared on WhatsApp and social media: every page names a complete picture address, and the picture exists.
{
  const HUB = 'hub.betterwaymortgages.ae'
  const cases: [string, string, string][] = [
    ['/', HUB, 'share-hub'],
    ['/?for=client&do=apply&ref=BW-1', HUB, 'share-client'],
    ['/?for=partner&do=apply&invite=X', HUB, 'share-partner'],
    ['/?invite=X', HUB, 'share-partner'],
    ['/portal', 'os.betterwaymortgages.ae', 'share-client'],
    ['/partner-portal', 'os.betterwaymortgages.ae', 'share-partner'],
    ['/card/someone?for=client', 'os.betterwaymortgages.ae', 'share-os'],
  ]
  for (const [url, host, card] of cases) {
    const html = withShareCard(readText('index.html'), url, host)
    const image = html.match(/<meta property="og:image" content="([^"]+)"/)?.[1] ?? ''
    assert.match(image, new RegExp(`^https://(hub|os)\\.betterwaymortgages\\.ae/brand/${card}\\.jpg$`), `${host}${url}`)
    assert.ok(fs.statSync(path.join(ROOT, 'public', new URL(image).pathname)).size < 300_000, `${card} is too big for WhatsApp`)
  }
  for (const page of ['public/legal.html', 'public/privacy.html']) assert.match(readText(page), /og:image" content="https:\/\//, page)
}

// 7. Zero Forbidden Leakage Across All New/Transplanted Files
const filesToScan = [
  ...collectFiles('src'),
  'index.html',
  'package.json',
  'start.sh',
  'public/privacy.html',
  'public/manifest.webmanifest',
  'public/inside-manifest.webmanifest',
  'public/sw.js',
]
for (const rel of filesToScan) {
  const txt = readText(rel)
  for (const pat of FORBIDDEN_PATTERNS) {
    assert.ok(!pat.test(txt), `Forbidden pattern ${pat} found in ${rel}`)
  }
}

console.log('PASS: Task 1 brand-governance verified (9 staff / 7 roles, DIFC palette, corporate footer, zero SWK leakage).')

// Office Admin: every non-owner-locked permission except paying salaries (Owners and HR), company-wide case view, never Owner.
{
  const { RBAC_PERMISSIONS } = await import('../src/shared/rbac-matrix')
  const officeAdmin = BW_STAFF_ACCOUNTS.find(a => a.role === 'OFFICE_ADMIN')!
  assert.equal(getCaseLoginScope(officeAdmin), 'OPERATIONS_TEAM_DESK', 'Office Admin sees every case')
  assert.equal(isOwnerBwUser(officeAdmin), false, 'Office Admin is never Owner')
  for (const p of RBAC_PERMISSIONS) {
    assert.equal(p.defaultRoles.includes('OFFICE_ADMIN'), !p.ownerLocked && p.key !== 'governance.salaries_pay', `OFFICE_ADMIN default for ${p.key}`)
  }
}
