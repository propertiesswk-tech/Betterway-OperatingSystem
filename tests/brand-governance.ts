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
  ['shabib@betterwaymortgages.com', 'warda@betterwaymortgages.com'],
)

const warda = BW_STAFF_ACCOUNTS.find(a => a.email === 'warda@betterwaymortgages.com')!
const shabib = BW_STAFF_ACCOUNTS.find(a => a.email === 'shabib@betterwaymortgages.com')!
const admin = BW_STAFF_ACCOUNTS.find(a => a.email === 'admin@betterwaymortgages.com')!
const daniel = BW_STAFF_ACCOUNTS.find(a => a.email === 'daniel@betterwaymortgages.com')!
const elton = BW_STAFF_ACCOUNTS.find(a => a.email === 'elton@betterwaymortgages.com')!
const rahaba = BW_STAFF_ACCOUNTS.find(a => a.email === 'rahaba@betterwaymortgages.com')!
const nusrik = BW_STAFF_ACCOUNTS.find(a => a.email === 'nusrik@betterwaymortgages.com')!
const asif = BW_STAFF_ACCOUNTS.find(a => a.email === 'asif@betterwaymortgages.com')!
const reshma = BW_STAFF_ACCOUNTS.find(a => a.email === 'reshma@betterwaymortgages.com')!

assert.equal(warda.empCode, 'BW-001')
assert.equal(shabib.empCode, 'BW-002')
assert.equal(admin.empCode, 'BW-000')
assert.equal(daniel.empCode, 'BW-003')
assert.equal(elton.empCode, 'BW-004')
assert.equal(rahaba.empCode, 'BW-005')
assert.equal(nusrik.empCode, 'BW-006')
assert.equal(asif.empCode, 'BW-007')
assert.equal(reshma.empCode, 'BW-008')

// Role & scope guards
assert.equal(isOwnerBwUser(warda), true)
assert.equal(isOwnerBwUser(shabib), true)
assert.equal(isOwnerBwUser(admin), false)
assert.equal(isOwnerBwUser({ email: asif.email, role: 'OWNER' }), false, 'Non-owner email cannot spoof OWNER')
assert.equal(isOwnerBwUser({ ...warda, party_id: 42 }), false, 'Portal users can never be OWNER')

// Regression: non-owner email claiming OWNER role must fail closed across BOTH isOwnerBwUser and resolveBwRole
const rogueOwnerClaim = { email: 'rogue@betterwaymortgages.com', role: 'OWNER' }
assert.equal(isOwnerBwUser(rogueOwnerClaim), false, 'Rogue email claiming OWNER must be denied by isOwnerBwUser')
assert.equal(resolveBwRole(rogueOwnerClaim), null, 'Rogue email claiming OWNER must fail closed in resolveBwRole')
assert.equal(getCaseLoginScope(rogueOwnerClaim), 'CREATOR_ONLY', 'Rogue email claiming OWNER must never receive OWNER_ALL_COMPANY')
assert.equal(canAccessClientVault(rogueOwnerClaim), false, 'Rogue email claiming OWNER must be denied Client Vault')
assert.equal(canAccessAdminLogic(rogueOwnerClaim), false, 'Rogue email claiming OWNER must be denied Admin Logic')
assert.equal(canAccessMasterLog(rogueOwnerClaim), false, 'Rogue email claiming OWNER must be denied Master Log')

for (const missingEmailOwner of [{ role: 'OWNER' }, { email: '', role: 'OWNER' }, { email: null, role: 'OWNER' }] as const) {
  assert.equal(isOwnerBwUser(missingEmailOwner), false, 'Missing/empty email claiming OWNER must be denied by isOwnerBwUser')
  assert.equal(resolveBwRole(missingEmailOwner), null, 'Missing/empty email claiming OWNER must fail closed in resolveBwRole')
  assert.equal(getCaseLoginScope(missingEmailOwner), 'CREATOR_ONLY', 'Missing/empty email claiming OWNER must never receive OWNER_ALL_COMPANY')
}

assert.equal(getCaseLoginScope(warda), 'OWNER_ALL_COMPANY')
assert.equal(getCaseLoginScope(shabib), 'OWNER_ALL_COMPANY')
assert.equal(getCaseLoginScope(elton), 'OPERATIONS_TEAM_DESK')
assert.equal(getCaseLoginScope(daniel), 'TEAM_MANAGER_DESK')
assert.equal(getCaseLoginScope(asif), 'CREATOR_ONLY')
assert.equal(getCaseLoginScope(reshma), 'CREATOR_ONLY')

assert.equal(getOwnerSuiteTitle(warda), "Warda's Place")
assert.equal(getOwnerSuiteTitle(shabib), "Shabib's Corner")
assert.equal(getOwnerSuiteTitle(asif), '')

assert.equal(canAccessAdminLogic(warda), true)
assert.equal(canAccessAdminLogic(admin), true)
assert.equal(canAccessAdminLogic(asif), false)

assert.equal(canUseAdvisorDesk(asif), true)
assert.equal(canUseAdvisorDesk(daniel), true)
assert.equal(canUseAdvisorDesk(elton), true)
assert.equal(canUseAdvisorDesk(rahaba), false)

assert.equal(canAccessClientVault(warda), true)
assert.equal(canAccessClientVault(admin), true)
assert.equal(canAccessClientVault(asif), false)

assert.equal(canPrintReceptionQr(warda), true)
assert.equal(canPrintReceptionQr(admin), true)
assert.equal(canPrintReceptionQr(rahaba), true)
assert.equal(canPrintReceptionQr(asif), false)

assert.equal(canAccessFieldLiveMap(warda), true)
assert.equal(canAccessFieldLiveMap(daniel), true)
assert.equal(canAccessFieldLiveMap(elton), true)
assert.equal(canAccessFieldLiveMap(asif), false)

assert.equal(canAccessMasterLog(warda), true)
assert.equal(canAccessMasterLog(admin), true)
assert.equal(canAccessMasterLog(asif), false)

assert.equal(canAccessDocumentTemplates(warda), true)
assert.equal(canAccessDocumentTemplates(admin), true)
assert.equal(canAccessDocumentTemplates(rahaba), true)
assert.equal(canAccessDocumentTemplates(asif), false)

// 2. Corporate Identity & Footer
assert.equal(BW_COMPANY_NAME, 'Betterway Mortgage Broker L.L.C')
assert.equal(BW_TRADING_NAME, 'Betterway Mortgages')
assert.equal(BW_DET_LICENCE, '1193921')
assert.equal(BW_DUL_NUMBER, 'CC5804')
assert.equal(BW_COMPANY_PHONE, '+971 55 155 4680')
assert.equal(BW_COMPANY_EMAIL, 'info@betterwaymortgages.com')
assert.equal(BW_COMPANY_PRIMARY_WEBSITE, 'betterwaymortgages.ae')
assert.ok(BW_COMPANY_ADDRESS.includes('Office 603, B1'))
assert.ok(BW_COMPANY_HOURS.includes('09:25'))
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
assert.ok(config.accounts.ownerEmail === 'warda@betterwaymortgages.com')
assert.ok(config.accounts.owner2Email === 'shabib@betterwaymortgages.com')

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
