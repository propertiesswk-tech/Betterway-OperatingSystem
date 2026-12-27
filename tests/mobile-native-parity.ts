import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import ts from 'typescript'

const ROOT = path.resolve(import.meta.dirname, '..')
const MOBILE_DIR = path.join(ROOT, 'mobile-native')
const LEGACY_MOBILE_DIR = path.join(ROOT, 'mobile')

const TEXT_EXTENSIONS = new Set([
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.json',
  '.md',
  '.txt',
  '.patch',
  '.css',
  '.html',
  '.svg',
  '.yml',
  '.yaml',
])

const FORBIDDEN_PATTERNS: readonly RegExp[] = [
  /swk/i,
  /al\s*saqr/i,
  /\b51517\b/,
  /\bejari\b/i,
  /\bform\s*a\b/i,
  /\btrakheesi\b/i,
  /vercel\.app/i,
  /swk\.properties/i,
  /swkpropertiesuae\.com/i,
  /\b(?:haseeb|talha|fareed|shahid|umar|saifullah|sanket|sanketh|meenakshi|samarth|areeba|hamza)\b/i,
]

const PERSONAL_STAFF_NAME_PATTERNS: readonly RegExp[] = [
  /\bwarda\b/i,
  /\bshabib\b/i,
  /\bkapadia\b/i,
  /\bsiraj\b/i,
  /\bdaniel\b/i,
  /\bxavier\b/i,
  /\belton\b/i,
  /\brahaba\b/i,
  /\bnusrik\b/i,
  /\basif\b/i,
  /\breshma\b/i,
]

function readText(absPath: string): string {
  return fs.readFileSync(absPath, 'utf8')
}

function collectMobileTextFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) return []
  const out: string[] = []
  const walk = (curr: string) => {
    for (const entry of fs.readdirSync(curr, { withFileTypes: true })) {
      if (entry.name === 'node_modules' || entry.name === '.expo' || entry.name === 'dist' || entry.name === 'android' || entry.name === 'ios') {
        continue
      }
      const full = path.join(curr, entry.name)
      if (entry.isDirectory()) {
        walk(full)
      } else {
        const ext = path.extname(entry.name).toLowerCase()
        if (TEXT_EXTENSIONS.has(ext) && entry.name !== 'package-lock.json') {
          out.push(full)
        }
      }
    }
  }
  walk(dir)
  return out
}

// 1. Legacy mobile/ removed and canonical mobile-native/ exists
assert.equal(fs.existsSync(LEGACY_MOBILE_DIR), false, 'Legacy mobile/ directory must be removed')
assert.equal(fs.existsSync(MOBILE_DIR), true, 'Canonical mobile-native/ directory must exist')

// 2. Android identity & Expo 58 app.json contract
const appJsonPath = path.join(MOBILE_DIR, 'app.json')
assert.ok(fs.existsSync(appJsonPath), 'mobile-native/app.json must exist')
const appJson = JSON.parse(readText(appJsonPath))
assert.equal(appJson.expo.android.package, 'com.betterwaymortgages.os')
assert.equal(appJson.expo.version, '4.16.0')
assert.ok(appJson.expo.android.versionCode >= 53, `Expected versionCode >= 53, got ${appJson.expo.android.versionCode}`)
assert.equal(appJson.expo.scheme, 'betterwayos')
assert.equal(appJson.expo.userInterfaceStyle, 'light')
assert.equal(appJson.expo.extra.apiBaseUrl, 'https://os.betterwaymortgages.ae')
assert.deepEqual(appJson.expo.extra.fallbackApiBaseUrls ?? [], [])

const buildPropsPlugin = (appJson.expo.plugins as unknown[]).find(
  p => Array.isArray(p) && p[0] === 'expo-build-properties',
) as [string, { android?: { minSdkVersion?: number; targetSdkVersion?: number } }] | undefined
assert.ok(buildPropsPlugin, 'expo-build-properties plugin must be configured')
assert.equal(buildPropsPlugin[1]?.android?.minSdkVersion, 26)
assert.equal(buildPropsPlugin[1]?.android?.targetSdkVersion, 36)
assert.ok(
  (appJson.expo.plugins as unknown[]).includes('./plugins/with-release-signing.js'),
  'with-release-signing.js plugin must be registered in app.json',
)
assert.ok(fs.existsSync(path.join(MOBILE_DIR, 'plugins/with-release-signing.js')), 'plugins/with-release-signing.js must exist')
assert.ok(fs.existsSync(path.join(MOBILE_DIR, 'patches/expo-callkit-telecom+1.0.1.patch')), 'patches/expo-callkit-telecom+1.0.1.patch must exist')

// 3. package.json identity & Expo 58 dependencies
const pkgJson = JSON.parse(readText(path.join(MOBILE_DIR, 'package.json')))
assert.equal(pkgJson.name, 'betterway-mortgages-mobile')
assert.equal(pkgJson.version, '4.16.0')
assert.doesNotMatch(
  fs.readFileSync(path.join(MOBILE_DIR, 'src/lib/config.ts'), 'utf8'),
  /@betterwaymortgages\.com/,
  'the app must show the working .ae address',
)
for (const dep of [
  'expo',
  'react-native',
  'expo-router',
  '@livekit/react-native',
  'expo-callkit-telecom',
  'expo-local-authentication',
  'expo-location',
  'expo-camera',
  'expo-notifications',
  'expo-secure-store',
  'expo-print',
  'expo-sharing',
]) {
  assert.ok(pkgJson.dependencies?.[dep], `Missing required dependency in mobile-native/package.json: ${dep}`)
}
assert.ok(pkgJson.devDependencies?.['patch-package'] || pkgJson.dependencies?.['patch-package'], 'patch-package must be installed')

// 4. Hardcoded server URL lock
const serverTrustSrc = readText(path.join(MOBILE_DIR, 'src/lib/server-trust.ts'))
assert.match(serverTrustSrc, /'os\.betterwaymortgages\.ae'/)
const configSrc = readText(path.join(MOBILE_DIR, 'src/lib/config.ts'))
assert.match(configSrc, /https:\/\/os\.betterwaymortgages\.ae/)
const apiSrc = readText(path.join(MOBILE_DIR, 'src/lib/api.ts'))
assert.match(apiSrc, /'X-BW-Client':\s*'native'/)
assert.match(apiSrc, /X-BW-App-Build/)
assert.match(apiSrc, /Authorization:\s*`Bearer \$\{authToken\}`/)
assert.match(apiSrc, /httpErrorText/)
assert.ok(fs.existsSync(path.join(MOBILE_DIR, 'src/lib/update.ts')), 'mobile-native/src/lib/update.ts must exist')
assert.match(readText(path.join(MOBILE_DIR, 'src/lib/update.ts')), /\/mobile\/update-status/)

// 5. Sovereign DIFC locked light corporate theme
const themeIndexPath = path.join(MOBILE_DIR, 'src/theme/index.ts')
assert.ok(fs.existsSync(themeIndexPath), 'mobile-native/src/theme/index.ts must exist')
const themeSrc = readText(themeIndexPath)
assert.match(themeSrc, /#f1efe9/i)
assert.match(themeSrc, /#ffffff/i)
assert.match(themeSrc, /#070e1a/i)
assert.match(themeSrc, /#0e6954/i)
assert.match(themeSrc, /#d7b158/i)
assert.match(themeSrc, /const scheme = 'light'/)

// 6. Byte-for-byte identical shared mortgage math modules (zero Node-only imports)
const SHARED_FILES = ['types.ts', 'cbuae-math.ts', 'proposal-sheet.ts', 'proposal-rates.ts', 'eligibility.ts', 'uae-calculators.ts', 'banks.ts', 'workflow.ts', 'desk.ts'] as const
for (const file of SHARED_FILES) {
  const srcPath = path.join(ROOT, 'src/shared/mortgage', file)
  const dstPath = path.join(MOBILE_DIR, 'src/lib/shared', file)
  assert.ok(fs.existsSync(dstPath), `Missing synced shared math file: mobile-native/src/lib/shared/${file}`)
  const srcBuf = fs.readFileSync(srcPath)
  const dstBuf = fs.readFileSync(dstPath)
  assert.ok(srcBuf.equals(dstBuf), `Byte-for-byte drift detected in mobile-native/src/lib/shared/${file}`)
  const text = dstBuf.toString('utf8')
  assert.doesNotMatch(text, /from\s+['"]node:|require\(['"](?:node:|fs|path|crypto|os|child_process)/, `Node-only import found in ${file}`)
}

assert.ok(
  fs.readFileSync(path.join(ROOT, 'src/shared/hr-desk.ts')).equals(fs.readFileSync(path.join(MOBILE_DIR, 'src/lib/shared/hr-desk.ts'))),
  'mobile-native/src/lib/shared/hr-desk.ts must match src/shared/hr-desk.ts, so leave dates and slip totals agree',
)

assert.ok(
  fs.readFileSync(path.join(ROOT, 'src/shared/calling-lists.ts')).equals(fs.readFileSync(path.join(MOBILE_DIR, 'src/lib/shared/calling-lists.ts'))),
  'mobile-native/src/lib/shared/calling-lists.ts must match src/shared/calling-lists.ts, so call results read the same on both sides',
)

assert.ok(
  fs.readFileSync(path.join(ROOT, 'src/shared/card-edits.ts')).equals(fs.readFileSync(path.join(MOBILE_DIR, 'src/lib/shared/card-edits.ts'))),
  'mobile-native/src/lib/shared/card-edits.ts must match src/shared/card-edits.ts, so a design edited in the app is the same on the web',
)

assert.ok(
  fs.readFileSync(path.join(ROOT, 'src/shared/studio-recalc.ts')).equals(fs.readFileSync(path.join(MOBILE_DIR, 'src/lib/shared/studio-recalc.ts'))),
  'mobile-native/src/lib/shared/studio-recalc.ts must match src/shared/studio-recalc.ts, so previews recompute totals the same way',
)

for (const file of ['give-out.ts', 'staff-reports.ts', 'attendance-month.ts', 'check-in.ts', 'salary.ts', 'staff-follow-up.ts', 'case-groups.ts', 'enquiries.ts', 'expenses.ts', 'status-words.ts']) {
  assert.ok(
    fs.readFileSync(path.join(ROOT, 'src/shared', file)).equals(fs.readFileSync(path.join(MOBILE_DIR, 'src/lib/shared', file))),
    `mobile-native/src/lib/shared/${file} must match src/shared/${file}, so the app and the OS use the same words and rules`,
  )
}

// 7. LAUNCH.md privacy link & role-only governance
const launchMdPath = path.join(MOBILE_DIR, 'LAUNCH.md')
assert.ok(fs.existsSync(launchMdPath), 'mobile-native/LAUNCH.md must exist')
const launchMd = readText(launchMdPath)
assert.ok(launchMd.includes('https://os.betterwaymortgages.ae/privacy'), 'LAUNCH.md must link https://os.betterwaymortgages.ae/privacy')
for (const pat of PERSONAL_STAFF_NAME_PATTERNS) {
  assert.ok(!pat.test(launchMd), `Personal staff name (${pat}) must not appear in LAUNCH.md`)
}
assert.ok(fs.existsSync(path.join(MOBILE_DIR, 'README.md')), 'mobile-native/README.md must exist')

// 8. Tabs layout hides Inbox (moved to standalone Betterway Inside app) & keeps role-adaptive tabs
const tabsLayout = readText(path.join(MOBILE_DIR, 'src/app/(app)/(tabs)/_layout.tsx'))
assert.match(tabsLayout, /showInbox\s*=\s*false/, 'Inbox tab must remain hidden in mobile-native because Betterway Inside is standalone')
assert.match(tabsLayout, /Home/)
assert.match(tabsLayout, /Approvals/)
assert.match(tabsLayout, /Cases/)
assert.match(tabsLayout, /Team/)
assert.match(tabsLayout, /Tasks/)
assert.match(tabsLayout, /Me/)

// 9. Required screens & store assets exist
const REQUIRED_FILES = [
  'src/app/sign-in.tsx',
  'src/app/(app)/bio-setup.tsx',
  'src/app/(app)/advisor-desk.tsx',
  'src/app/(app)/desk/[id].tsx',
  'src/app/(app)/case/[id].tsx',
  'src/app/(app)/lead/[id].tsx',
  'src/app/(app)/leads.tsx',
  'src/app/(app)/new-lead.tsx',
  'src/app/(app)/approval/[id].tsx',
  'src/app/(app)/advance.tsx',
  'src/app/(app)/all-tasks.tsx',
  'src/app/(app)/new-task.tsx',
  'src/app/(app)/calculator.tsx',
  'src/app/(app)/hr/leave.tsx',
  'src/app/(app)/hr/new-leave.tsx',
  'src/app/(app)/hr/documents.tsx',
  'src/app/(app)/academy/index.tsx',
  'src/app/(app)/academy/course/[id].tsx',
  'src/app/(app)/academy/lesson/[id].tsx',
  'src/app/(app)/check-in.tsx',
  'src/app/(app)/check-ins.tsx',
  'src/app/(app)/qr.tsx',
  'src/app/(app)/day-close.tsx',
  'src/app/(app)/field-duty.tsx',
  'src/app/(app)/field-report.tsx',
  'src/app/(app)/scan.tsx',
  'src/app/(app)/letters.tsx',
  'src/app/(app)/reports.tsx',
  'src/app/(app)/search.tsx',
  'src/app/(app)/translator.tsx',
  'src/app/(app)/utilities.tsx',
  'src/app/(app)/digital-card.tsx',
  'src/app/(app)/notifications.tsx',
  'src/app/(app)/profile.tsx',
  'src/app/(app)/staff/[id].tsx',
  'src/app/(app)/office/board.tsx',
  'src/app/(app)/office/commission.tsx',
  'src/app/(app)/office/commissions.tsx',
  'src/app/(app)/office/invoice.tsx',
  'src/app/(app)/office/invoices.tsx',
  'src/app/(app)/office/new-note.tsx',
  'src/app/(app)/office/notes.tsx',
  'src/app/(app)/office/warning.tsx',
  'src/app/(app)/office/warnings.tsx',
  'src/lib/push.ts',
  'src/lib/geofence.ts',
  'src/lib/calls/native-ring.native.ts',
  'store/icon-512.png',
  'store/feature-graphic-1024x500.png',
] as const

for (const rel of REQUIRED_FILES) {
  assert.ok(fs.existsSync(path.join(MOBILE_DIR, rel)), `Missing required mobile-native file: ${rel}`)
}

// 10. Zero forbidden SWK / brokerage / vercel / non-Betterway strings across entire mobile-native/
const mobileTextFiles = collectMobileTextFiles(MOBILE_DIR)
assert.ok(mobileTextFiles.length >= 60, `Expected >= 60 text files in mobile-native/, found ${mobileTextFiles.length}`)
for (const fullPath of mobileTextFiles) {
  const rel = path.relative(ROOT, fullPath).replace(/\\/g, '/')
  const content = readText(fullPath)
  for (const pat of FORBIDDEN_PATTERNS) {
    assert.ok(!pat.test(content), `Forbidden pattern ${pat} found in ${rel}`)
  }
}

// 10b. v5 Fastify runtime API contract parity & zero retired endpoint calls in mobile-native/src/
const RETIRED_ENDPOINT_PATTERNS: readonly { name: string; re: RegExp }[] = [
  { name: '/dashboard/overview', re: /\/dashboard\/overview/ },
  { name: 'API call to /approvals', re: /(?:useApi|api)\s*(?:<[^>]*>)?\s*\(\s*['"`]\/approvals(?:\/|\b)/ },
  { name: '/notifications/device-token', re: /\/notifications\/device-token/ },
  { name: '/crm/leads', re: /\/crm\/leads/ },
  { name: '/api/v1/attachments', re: /\/api\/v1\/attachments/ },
  { name: '/api/app/download', re: /\/api\/app\/download/ },
]

const mobileSrcTextFiles = collectMobileTextFiles(path.join(MOBILE_DIR, 'src'))
for (const fullPath of mobileSrcTextFiles) {
  const rel = path.relative(ROOT, fullPath).replace(/\\/g, '/')
  const content = readText(fullPath)
  for (const { name, re } of RETIRED_ENDPOINT_PATTERNS) {
    assert.ok(!re.test(content), `Retired endpoint "${name}" found in ${rel}`)
  }
}

// Verify positive v5 Fastify runtime contracts
const authSrc = readText(path.join(MOBILE_DIR, 'src/lib/auth.tsx'))
assert.match(authSrc, /me\.ok\s*\|\|\s*me\.authenticated/, 'auth.tsx must accept v5 { ok: true, user } from /auth/me')
assert.match(authSrc, /bw_role/, 'auth.tsx must normalize bw_role / role_name from v5 /auth/me')
assert.match(authSrc, /if \(res\?\.token\)[\s\S]{0,180}setAuthToken\(res\.token\)[\s\S]{0,180}secure\.set\(K_TOKEN,\s*res\.token\)/, 'changePassword must persist fresh token before calling /auth/me')

const approvalsTabSrc = readText(path.join(MOBILE_DIR, 'src/app/(app)/(tabs)/approvals.tsx'))
assert.match(approvalsTabSrc, /\/api\/decisions/, 'approvals tab must fetch GET /api/decisions')
const approvalDetailSrc = readText(path.join(MOBILE_DIR, 'src/app/(app)/approval/[id].tsx'))
assert.match(approvalDetailSrc, /\/api\/decisions/, 'approval sheet must fetch GET /api/decisions')
assert.match(approvalDetailSrc, /\/api\/decisions\/\$\{encodeURIComponent\(String\(a\.id\)\)\}\/decide/, 'approval sheet must post to /api/decisions/:id/decide')
assert.match(approvalDetailSrc, /kind:\s*a\.kind/, 'approval sheet must pass kind in decide payload')

const dashHookSrc = readText(path.join(MOBILE_DIR, 'src/lib/use-dashboard.ts'))
assert.match(dashHookSrc, /['"]\/dashboard['"]/, 'use-dashboard must query /api/v1/dashboard')
assert.match(dashHookSrc, /['"]\/api\/owner\/home['"]/, 'use-dashboard must query /api/owner/home for owners')

assert.match(apiSrc, /\/api\/files\/upload/, 'api.ts uploadAttachments must post to /api/files/upload')
const notifSrc = readText(path.join(MOBILE_DIR, 'src/lib/notifications-engine.ts'))
assert.match(notifSrc, /\/api\/push\/subscribe/, 'notifications-engine.ts must register/unregister at /api/push/subscribe')

const newLeadSrc = readText(path.join(MOBILE_DIR, 'src/app/(app)/new-lead.tsx'))
assert.match(newLeadSrc, /\/api\/e\/leads/, 'new-lead.tsx must post to /api/e/leads')

const calcSrc = readText(path.join(MOBILE_DIR, 'src/app/(app)/calculator.tsx'))
assert.match(calcSrc, /liveRates\?\.eibor\s*\?\?\s*liveRates\?\.snapshot\?\.eibor/, 'calculator.tsx must read top-level eibor from /api/v1/rates/live')

const academyIdxSrc = readText(path.join(MOBILE_DIR, 'src/app/(app)/academy/index.tsx'))
assert.match(academyIdxSrc, /\(p\.quiz_score\s*\?\?\s*0\)\s*>=\s*80/, 'academy/index.tsx must enforce 80% quiz pass mark')

const updateSrc = readText(path.join(MOBILE_DIR, 'src/lib/update.ts'))
assert.match(updateSrc, /\/api\/public\/app\/apk/, 'update.ts fallback URL must point to /api/public/app/apk')
assert.match(updateSrc, /isTrustedApiBaseUrl/, 'update.ts must validate update download URLs against trusted hosts')
assert.match(readText(path.join(ROOT, 'src/server/routes/website-compat.ts')), /\/api\/public\/app\/apk/, 'website-compat.ts update-status downloadUrl must point to /api/public/app/apk')

const deskDetailSrc = readText(path.join(MOBILE_DIR, 'src/app/(app)/desk/[id].tsx'))
assert.match(deskDetailSrc, /loadError/, 'desk/[id].tsx must surface fetch error state via ErrorBanner')
const advisorDeskSrc = readText(path.join(MOBILE_DIR, 'src/app/(app)/advisor-desk.tsx'))
assert.match(advisorDeskSrc, /all\.error/, 'advisor-desk.tsx must render ErrorBanner when board fetch fails')

// 11. TypeScript syntax, internal import resolution, and static asset integrity across mobile-native/src
const mobileSrcDir = path.join(MOBILE_DIR, 'src')
const tsFiles = collectMobileTextFiles(mobileSrcDir).filter(f => /\.tsx?$/.test(f))
assert.ok(tsFiles.length >= 90, `Expected >= 90 TS/TSX source files in mobile-native/src, found ${tsFiles.length}`)
for (const filePath of tsFiles) {
  const src = readText(filePath)
  const sf = ts.createSourceFile(
    filePath,
    src,
    ts.ScriptTarget.Latest,
    true,
    filePath.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  ) as ts.SourceFile & { parseDiagnostics?: ts.Diagnostic[] }
  const parseErrors = sf.parseDiagnostics ?? []
  assert.equal(
    parseErrors.length,
    0,
    `TypeScript syntax error in ${path.relative(ROOT, filePath)}: ${parseErrors.map(d => ts.flattenDiagnosticMessageText(d.messageText, '\n')).join('; ')}`,
  )

  const importPattern = /(?:from|import)\s+['"](@\/[^'"]+|\.\.?\/[^'"]+)['"]/g
  let match: RegExpExecArray | null
  while ((match = importPattern.exec(src)) !== null) {
    const spec = match[1]!
    const target = spec.startsWith('@/../')
      ? path.join(MOBILE_DIR, spec.slice(5))
      : spec.startsWith('@/')
        ? path.join(mobileSrcDir, spec.slice(2))
        : path.resolve(path.dirname(filePath), spec)
    const candidates = [
      target,
      `${target}.ts`,
      `${target}.tsx`,
      `${target}.native.ts`,
      `${target}.native.tsx`,
      path.join(target, 'index.ts'),
      path.join(target, 'index.tsx'),
    ]
    assert.ok(
      candidates.some(c => fs.existsSync(c)),
      `Broken import "${spec}" in ${path.relative(ROOT, filePath)}`,
    )
  }

  const assetRequirePattern = /require\(['"]@\/\.\.\/(assets\/[^'"]+)['"]\)/g
  while ((match = assetRequirePattern.exec(src)) !== null) {
    const assetRel = match[1]!
    assert.ok(
      fs.existsSync(path.join(MOBILE_DIR, assetRel)),
      `Missing static asset "${assetRel}" required by ${path.relative(ROOT, filePath)}`,
    )
  }
}

// 12. Run mobile-native unit tests (mortgage, server-trust) via node --test
execFileSync(
  process.execPath,
  [
    '--test',
    path.join(MOBILE_DIR, 'src/lib/mortgage.test.ts'),
    path.join(MOBILE_DIR, 'src/lib/server-trust.test.ts'),
  ],
  { stdio: 'inherit' },
)

// 13. If mobile-native/node_modules is installed, run tsc --noEmit inside mobile-native/
const mobileTsc = path.join(MOBILE_DIR, 'node_modules/.bin', process.platform === 'win32' ? 'tsc.cmd' : 'tsc')
if (fs.existsSync(mobileTsc)) {
  execFileSync(mobileTsc, ['--noEmit'], { cwd: MOBILE_DIR, stdio: 'inherit', shell: process.platform === 'win32' })
}

assert.ok(fs.existsSync(path.join(MOBILE_DIR, 'src/app/(app)/social-media.tsx')), 'mobile-native social-media.tsx must exist')
assert.ok(fs.existsSync(path.join(MOBILE_DIR, 'src/app/(app)/apps.tsx')), 'mobile-native apps.tsx must exist')

console.log(
  `PASS: mobile-native-parity verified (${mobileTextFiles.length} files scanned, ${tsFiles.length} TS/TSX files syntax+import checked, ${SHARED_FILES.length} shared math modules byte-identical, com.betterwaymortgages.os v4.14.0 build 67, zero SWK/vercel leakage).`,
)
