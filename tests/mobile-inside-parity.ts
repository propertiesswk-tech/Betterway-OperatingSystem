import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import ts from 'typescript'

const ROOT = path.resolve(import.meta.dirname, '..')
const INSIDE_DIR = path.join(ROOT, 'mobile-inside')
const LEGACY_INSIDE_DIR = path.join(ROOT, 'inside-android')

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
  '.kt',
  '.xml',
  '.gradle',
  '.css',
  '.html',
  '.svg',
  '.yml',
  '.yaml',
])

const FORBIDDEN_PATTERNS: readonly RegExp[] = [
  /swk/i,
  /swk-live/i,
  /SwkLive/,
  /ae\.swkproperties/i,
  /vercel\.app/i,
  /al\s*saqr/i,
  /\b51517\b/,
  /\bejari\b/i,
  /\bform\s*a\b/i,
  /\btrakheesi\b/i,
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

function collectTextFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) return []
  const out: string[] = []
  const walk = (curr: string) => {
    for (const entry of fs.readdirSync(curr, { withFileTypes: true })) {
      if (entry.name === 'node_modules' || entry.name === '.expo' || entry.name === 'dist' || entry.name === '.gradle' || entry.name === 'build') {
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

// 1. Legacy inside-android/ removed and canonical mobile-inside/ exists
assert.equal(fs.existsSync(LEGACY_INSIDE_DIR), false, 'Legacy inside-android/ directory must be removed')
assert.equal(fs.existsSync(INSIDE_DIR), true, 'Canonical mobile-inside/ directory must exist')

// 2. Android identity & Expo 58 app.json contract
const appJsonPath = path.join(INSIDE_DIR, 'app.json')
assert.ok(fs.existsSync(appJsonPath), 'mobile-inside/app.json must exist')
const appJson = JSON.parse(readText(appJsonPath))
assert.equal(appJson.expo.name, 'Betterway Inside')
assert.equal(appJson.expo.slug, 'betterway-inside')
assert.equal(appJson.expo.android.package, 'com.betterwaymortgages.inside')
assert.equal(appJson.expo.version, '1.2.4')
assert.ok(appJson.expo.android.versionCode >= 8, `Expected versionCode >= 8, got ${appJson.expo.android.versionCode}`)
assert.equal(appJson.expo.scheme, 'betterwayinside')
assert.equal(appJson.expo.userInterfaceStyle, 'light')
assert.equal(appJson.expo.extra.apiBaseUrl, 'https://os.betterwaymortgages.ae')
assert.deepEqual(appJson.expo.extra.fallbackApiBaseUrls ?? [], [])

const buildPropsPlugin = (appJson.expo.plugins as unknown[]).find(
  p => Array.isArray(p) && p[0] === 'expo-build-properties',
) as [string, { android?: { minSdkVersion?: number; targetSdkVersion?: number } }] | undefined
assert.ok(buildPropsPlugin, 'expo-build-properties plugin must be configured')
assert.equal(buildPropsPlugin[1]?.android?.minSdkVersion, 26)
assert.equal(buildPropsPlugin[1]?.android?.targetSdkVersion, 36)
assert.ok(fs.existsSync(path.join(INSIDE_DIR, 'plugins/with-release-signing.js')), 'plugins/with-release-signing.js must exist')

// 3. package.json Expo 58 & LiveKit dependencies
const pkgJson = JSON.parse(readText(path.join(INSIDE_DIR, 'package.json')))
assert.equal(pkgJson.name, 'betterway-inside-mobile')
assert.equal(pkgJson.version, '1.2.4')
for (const dep of [
  'expo',
  'react-native',
  'expo-router',
  '@livekit/react-native',
  '@livekit/react-native-webrtc',
  'livekit-client',
  'expo-local-authentication',
  'expo-notifications',
  'expo-secure-store',
]) {
  assert.ok(pkgJson.dependencies?.[dep], `Missing required dependency in mobile-inside/package.json: ${dep}`)
}

// 4. Custom Always-On Kotlin Foreground SSE Module under modules/bw-live/
const bwLiveBase = path.join(INSIDE_DIR, 'modules/bw-live')
const kotlinDir = path.join(bwLiveBase, 'android/src/main/java/com/betterwaymortgages/inside/live')
assert.ok(fs.existsSync(path.join(bwLiveBase, 'expo-module.config.json')), 'modules/bw-live/expo-module.config.json must exist')
const expoModCfg = JSON.parse(readText(path.join(bwLiveBase, 'expo-module.config.json')))
assert.deepEqual(expoModCfg.android.modules, ['com.betterwaymortgages.inside.live.BwLiveModule'])
assert.ok(fs.existsSync(path.join(bwLiveBase, 'index.ts')), 'modules/bw-live/index.ts must exist')
assert.ok(fs.existsSync(path.join(bwLiveBase, 'package.json')), 'modules/bw-live/package.json must exist')
assert.ok(fs.existsSync(path.join(bwLiveBase, 'android/build.gradle')), 'modules/bw-live/android/build.gradle must exist')
assert.ok(fs.existsSync(path.join(bwLiveBase, 'android/src/main/AndroidManifest.xml')), 'modules/bw-live/android/src/main/AndroidManifest.xml must exist')

const KOTLIN_FILES = [
  'BwLiveService.kt',
  'BwLiveModule.kt',
  'BwLiveHttp.kt',
  'BwLiveNotifier.kt',
  'BwLiveReceiver.kt',
  'BwLiveStore.kt',
  'IncomingCallActivity.kt',
] as const

for (const kt of KOTLIN_FILES) {
  const full = path.join(kotlinDir, kt)
  assert.ok(fs.existsSync(full), `Missing Kotlin file: ${kt}`)
  const src = readText(full)
  assert.match(src, /^package com\.betterwaymortgages\.inside\.live\b/m, `${kt} must declare package com.betterwaymortgages.inside.live`)
}

const serviceKt = readText(path.join(kotlinDir, 'BwLiveService.kt'))
assert.match(serviceKt, /\/api\/inside\/stream/, 'BwLiveService.kt must connect to /api/inside/stream')
assert.match(serviceKt, /\/api\/inside\/live-ack/, 'BwLiveService.kt must post to /api/inside/live-ack')
assert.match(serviceKt, /"eventId"/, 'BwLiveService.kt must send eventId in /api/inside/live-ack payload')

const moduleKt = readText(path.join(kotlinDir, 'BwLiveModule.kt'))
assert.match(moduleKt, /Name\("BwLive"\)/, 'BwLiveModule.kt must register native module name BwLive')
assert.match(moduleKt, /Function\("setScreenSecure"\)/, 'BwLiveModule.kt must expose setScreenSecure(enabled: Boolean)')
assert.match(moduleKt, /Function\("acquireScreenSecure"\)/, 'BwLiveModule.kt must expose ref-counted acquireScreenSecure()')
assert.match(moduleKt, /Function\("releaseScreenSecure"\)/, 'BwLiveModule.kt must expose ref-counted releaseScreenSecure()')
assert.match(moduleKt, /Function\("resetScreenSecure"\)/, 'BwLiveModule.kt must expose resetScreenSecure()')
assert.match(moduleKt, /FLAG_SECURE/, 'BwLiveModule.kt must toggle WindowManager.LayoutParams.FLAG_SECURE')

const incomingKt = readText(path.join(kotlinDir, 'IncomingCallActivity.kt'))
assert.match(incomingKt, /appendQueryParameter\("video"/, 'IncomingCallActivity.kt must forward video query param on Answer')
assert.match(incomingKt, /appendQueryParameter\("group"/, 'IncomingCallActivity.kt must forward group query param on Answer')
assert.match(incomingKt, /appendQueryParameter\("title"/, 'IncomingCallActivity.kt must forward title query param on Answer')
assert.match(incomingKt, /appendQueryParameter\("roomName"/, 'IncomingCallActivity.kt must forward roomName query param on Answer')

const bwLiveIndexTs = readText(path.join(bwLiveBase, 'index.ts'))
assert.match(bwLiveIndexTs, /setScreenSecure/, 'modules/bw-live/index.ts must bridge setScreenSecure')
assert.match(bwLiveIndexTs, /acquireScreenSecure/, 'modules/bw-live/index.ts must expose ref-counted acquireScreenSecure')
assert.match(bwLiveIndexTs, /releaseScreenSecure/, 'modules/bw-live/index.ts must expose ref-counted releaseScreenSecure')
assert.match(bwLiveIndexTs, /resetScreenSecure/, 'modules/bw-live/index.ts must expose resetScreenSecure')

const manifestXml = readText(path.join(bwLiveBase, 'android/src/main/AndroidManifest.xml'))
assert.match(manifestXml, /com\.betterwaymortgages\.inside\.live\.BwLiveService/)
assert.match(manifestXml, /com\.betterwaymortgages\.inside\.live\.BwLiveReceiver/)
assert.match(manifestXml, /com\.betterwaymortgages\.inside\.live\.BwBootReceiver/)
assert.match(manifestXml, /com\.betterwaymortgages\.inside\.live\.IncomingCallActivity/)

// 5. Locked Sovereign DIFC palette in theme.ts
const themeSrc = readText(path.join(INSIDE_DIR, 'src/lib/theme.ts'))
assert.match(themeSrc, /#f1efe9/i, 'theme.ts must use Sovereign DIFC alabaster canvas #F1EFE9')
assert.match(themeSrc, /#ffffff/i, 'theme.ts must use pure white surface #FFFFFF')
assert.match(themeSrc, /#070e1a/i, 'theme.ts must use Sovereign Midnight #070E1A')
assert.match(themeSrc, /#0e6954/i, 'theme.ts must use Sovereign Emerald #0E6954')
assert.match(themeSrc, /#d7b158/i, 'theme.ts must use Champagne Gold #D7B158')

// 6. Hardcoded server URL lock & client headers
const serverTrustSrc = readText(path.join(INSIDE_DIR, 'src/lib/server-trust.ts'))
assert.match(serverTrustSrc, /'os\.betterwaymortgages\.ae'/)
const configSrc = readText(path.join(INSIDE_DIR, 'src/lib/config.ts'))
assert.match(configSrc, /https:\/\/os\.betterwaymortgages\.ae/)
const apiSrc = readText(path.join(INSIDE_DIR, 'src/lib/api.ts'))
assert.match(apiSrc, /'X-BW-Client':\s*'native'/)
assert.match(apiSrc, /'X-BW-App':\s*'inside'/)
assert.match(apiSrc, /Authorization:\s*`Bearer \$\{authToken\}`/)

// 7. Required screens, components, assets & Play Store kit
const REQUIRED_FILES = [
  'src/app/_layout.tsx',
  'src/app/sign-in.tsx',
  'src/app/(app)/_layout.tsx',
  'src/app/(app)/(tabs)/_layout.tsx',
  'src/app/(app)/(tabs)/index.tsx',
  'src/app/(app)/(tabs)/calls.tsx',
  'src/app/(app)/(tabs)/leads.tsx',
  'src/app/(app)/(tabs)/desk.tsx',
  'src/app/(app)/(tabs)/me.tsx',
  'src/app/(app)/chat/[id].tsx',
  'src/app/(app)/new-chat.tsx',
  'src/app/(app)/wa/[waId].tsx',
  'src/app/(app)/call/[id].tsx',
  'src/app/(app)/call-people.tsx',
  'src/app/(app)/lead/[id].tsx',
  'src/app/(app)/assign/[id].tsx',
  'src/app/(app)/desk/[id].tsx',
  'src/app/(app)/academy/index.tsx',
  'src/app/(app)/academy/course/[id].tsx',
  'src/app/(app)/academy/lesson/[id].tsx',
  'src/components/icon.tsx',
  'src/components/rtc-view.tsx',
  'src/components/rtc-view.native.tsx',
  'src/components/ui.tsx',
  'src/components/update-notice.tsx',
  'PLAY-STORE.md',
  'README.md',
  'assets/icon.png',
  'assets/adaptive-foreground.png',
  'assets/adaptive-monochrome.png',
  'assets/splash-icon.png',
  'assets/favicon.png',
  'assets/notification-icon.png',
  'store/icon-512.png',
  'store/feature-graphic-1024x500.png',
] as const

for (const rel of REQUIRED_FILES) {
  assert.ok(fs.existsSync(path.join(INSIDE_DIR, rel)), `Missing required mobile-inside file: ${rel}`)
}

// 8. Leads Vault ref-counted FLAG_SECURE enforcement, Update Notice & Play Store governance
const leadsTabSrc = readText(path.join(INSIDE_DIR, 'src/app/(app)/(tabs)/leads.tsx'))
assert.match(leadsTabSrc, /acquireScreenSecure\(\)/, 'leads.tsx must acquire ref-counted FLAG_SECURE via BwLive.acquireScreenSecure()')
assert.match(leadsTabSrc, /releaseScreenSecure\(\)/, 'leads.tsx must release ref-counted FLAG_SECURE on blur/unmount')
const leadDetailSrc = readText(path.join(INSIDE_DIR, 'src/app/(app)/lead/[id].tsx'))
assert.match(leadDetailSrc, /acquireScreenSecure\(\)/, 'lead/[id].tsx must acquire ref-counted FLAG_SECURE on focus')
assert.match(leadDetailSrc, /releaseScreenSecure\(\)/, 'lead/[id].tsx must release ref-counted FLAG_SECURE on blur/unmount')
const assignLeadSrc = readText(path.join(INSIDE_DIR, 'src/app/(app)/assign/[id].tsx'))
assert.match(assignLeadSrc, /acquireScreenSecure\(\)/, 'assign/[id].tsx must acquire ref-counted FLAG_SECURE on focus')
const waThreadSrc = readText(path.join(INSIDE_DIR, 'src/app/(app)/wa/[waId].tsx'))
assert.match(waThreadSrc, /acquireScreenSecure\(\)/, 'wa/[waId].tsx must acquire ref-counted FLAG_SECURE for vault threads')

const updateNoticeSrc = readText(path.join(INSIDE_DIR, 'src/components/update-notice.tsx'))
assert.match(updateNoticeSrc, /\/api\/inside\/update-status/, 'update-notice.tsx must check /api/inside/update-status')
assert.match(updateNoticeSrc, /isTrustedApiBaseUrl/, 'update-notice.tsx must validate download URLs against trusted hosts')

const meTabSrc = readText(path.join(INSIDE_DIR, 'src/app/(app)/(tabs)/me.tsx'))
assert.match(meTabSrc, /appVersionText/, 'me.tsx must display app version')
assert.match(meTabSrc, /UpdateBanner/, 'me.tsx must display UpdateBanner')

const playStoreMd = readText(path.join(INSIDE_DIR, 'PLAY-STORE.md'))
assert.ok(playStoreMd.includes('https://os.betterwaymortgages.ae/privacy'), 'PLAY-STORE.md must link https://os.betterwaymortgages.ae/privacy')
assert.ok(playStoreMd.includes('com.betterwaymortgages.inside'), 'PLAY-STORE.md must reference com.betterwaymortgages.inside')
for (const pat of PERSONAL_STAFF_NAME_PATTERNS) {
  assert.ok(!pat.test(playStoreMd), `Personal staff name (${pat}) must not appear in PLAY-STORE.md`)
}

// 9. Zero forbidden SWK / brokerage / vercel / non-Betterway strings across ALL files in mobile-inside/
const allTextFiles = collectTextFiles(INSIDE_DIR)
assert.ok(allTextFiles.length >= 45, `Expected >= 45 text files in mobile-inside/, found ${allTextFiles.length}`)
for (const fullPath of allTextFiles) {
  const rel = path.relative(ROOT, fullPath).replace(/\\/g, '/')
  const content = readText(fullPath)
  for (const pat of FORBIDDEN_PATTERNS) {
    assert.ok(!pat.test(content), `Forbidden pattern ${pat} found in ${rel}`)
  }
}

// 10. Zero retired/nonexistent v3/SWKOS API endpoints across mobile-inside/src & Kotlin
const RETIRED_ENDPOINTS: readonly { name: string; re: RegExp }[] = [
  { name: '/api/sales-desk', re: /\/api\/sales-desk/ },
  { name: '/api/chat/people', re: /\/api\/chat\/people/ },
  { name: '/api/pbx/calls', re: /\/api\/pbx\/calls\b/ },
  { name: '/api/pbx/callback', re: /\/api\/pbx\/callback/ },
  { name: '/api/inside/leads', re: /\/api\/inside\/leads/ },
  { name: '/api/inside/assign', re: /\/api\/inside\/assign/ },
  { name: '/api/inside/whatsapp', re: /\/api\/inside\/whatsapp/ },
  { name: '/api/inside/vault/my', re: /\/api\/inside\/vault\/my/ },
  { name: '/api/push/unsubscribe', re: /\/api\/push\/unsubscribe/ },
  { name: '/api/v1/notifications/device-token', re: /\/api\/v1\/notifications\/device-token/ },
  { name: '/api/v1/calls/status', re: /\/api\/v1\/calls\/status/ },
  { name: '/api/chat/active-thread', re: /\/api\/chat\/active-thread/ },
  { name: '/api/chat/threads/:id/read', re: /\/api\/chat\/threads\/[^'"]+\/read/ },
  { name: '/api/chat/threads/:id/typing', re: /\/api\/chat\/threads\/[^'"]+\/typing/ },
]

const codeFiles = [
  ...collectTextFiles(path.join(INSIDE_DIR, 'src')),
  ...collectTextFiles(bwLiveBase),
]
for (const fullPath of codeFiles) {
  const rel = path.relative(ROOT, fullPath).replace(/\\/g, '/')
  const content = readText(fullPath)
  for (const { name, re } of RETIRED_ENDPOINTS) {
    assert.ok(!re.test(content), `Retired/nonexistent endpoint "${name}" found in ${rel}`)
  }
}

// Verify positive v5 Fastify API usage
const authSrc = readText(path.join(INSIDE_DIR, 'src/lib/auth.tsx'))
assert.match(authSrc, /\/api\/inside\/bootstrap/, 'auth.tsx must call /api/inside/bootstrap')
assert.match(authSrc, /OFFICE_ADMIN/, 'auth.tsx must include OFFICE_ADMIN in advisorDesk permission check')
assert.match(authSrc, /resetScreenSecure\(\)/, 'auth.tsx clear() must reset ref-counted FLAG_SECURE on sign-out')
assert.match(authSrc, /currentPassword/, 'auth.tsx changePassword must send currentPassword/newPassword')
assert.match(authSrc, /newPassword/, 'auth.tsx changePassword must send newPassword')
assert.match(authSrc, /if \(res\?\.token\)/, 'auth.tsx changePassword must persist refreshed session token')

const pushSrc = readText(path.join(INSIDE_DIR, 'src/lib/push.ts'))
assert.match(pushSrc, /\/api\/push\/subscribe/, 'push.ts must subscribe/unsubscribe at /api/push/subscribe')

const callsTabSrc = readText(path.join(INSIDE_DIR, 'src/app/(app)/(tabs)/calls.tsx'))
assert.match(callsTabSrc, /\/api\/team/, 'calls.tsx must fetch team colleagues from /api/team')
assert.match(callsTabSrc, /\/api\/pbx\/cdrs/, 'calls.tsx must fetch PBX call history from /api/pbx/cdrs')
assert.match(callsTabSrc, /\/api\/pbx\/call/, 'calls.tsx must initiate outbound PBX calls via /api/pbx/call')

const deskTabSrc = readText(path.join(INSIDE_DIR, 'src/app/(app)/(tabs)/desk.tsx'))
assert.match(deskTabSrc, /\/api\/advisor-desk\/today/, 'desk.tsx must fetch /api/advisor-desk/today')
assert.match(deskTabSrc, /accentHex/, 'desk.tsx must read stage accentHex from PIPELINE_STAGES')
assert.doesNotMatch(deskTabSrc, /\$\{st\.order\}\.\s*\$\{st\.shortLabel/, 'desk.tsx must not duplicate stage order prefix on shortLabel')
const deskEntrySrc = readText(path.join(INSIDE_DIR, 'src/app/(app)/desk/[id].tsx'))
assert.doesNotMatch(deskEntrySrc, /\$\{s\.order\}\.\s*\$\{s\.shortLabel/, 'desk/[id].tsx must not duplicate stage order prefix on shortLabel')

assert.match(leadsTabSrc, /\/api\/crm-vault\/leads/, 'leads.tsx must fetch /api/crm-vault/leads')

// 11. TypeScript syntax, internal import resolution, and static asset integrity
const insideSrcDir = path.join(INSIDE_DIR, 'src')
const tsFiles = [
  ...collectTextFiles(insideSrcDir),
  ...collectTextFiles(bwLiveBase),
].filter(f => /\.tsx?$/.test(f))
assert.ok(tsFiles.length >= 35, `Expected >= 35 TS/TSX source files in mobile-inside, found ${tsFiles.length}`)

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
      ? path.join(INSIDE_DIR, spec.slice(5))
      : spec.startsWith('@/')
        ? path.join(insideSrcDir, spec.slice(2))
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
      fs.existsSync(path.join(INSIDE_DIR, assetRel)),
      `Missing static asset "${assetRel}" required by ${path.relative(ROOT, filePath)}`,
    )
  }
}

// 12. Run mobile-inside unit tests (format, server-trust, sse, screen-secure) via node --test
execFileSync(
  process.execPath,
  [
    '--test',
    path.join(INSIDE_DIR, 'src/lib/format.test.ts'),
    path.join(INSIDE_DIR, 'src/lib/server-trust.test.ts'),
    path.join(INSIDE_DIR, 'src/lib/sse.test.ts'),
    path.join(INSIDE_DIR, 'src/lib/screen-secure.test.ts'),
  ],
  { stdio: 'inherit' },
)

// 13. If mobile-inside/node_modules is installed, run tsc --noEmit inside mobile-inside/
const insideTsc = path.join(INSIDE_DIR, 'node_modules/.bin', process.platform === 'win32' ? 'tsc.cmd' : 'tsc')
if (fs.existsSync(insideTsc)) {
  execFileSync(insideTsc, ['--noEmit'], { cwd: INSIDE_DIR, stdio: 'inherit', shell: process.platform === 'win32' })
}

assert.ok(fs.existsSync(path.join(INSIDE_DIR, 'src/app/(app)/social-media.tsx')), 'mobile-inside social-media.tsx must exist')
assert.ok(fs.existsSync(path.join(INSIDE_DIR, 'src/app/(app)/apps.tsx')), 'mobile-inside apps.tsx must exist')

console.log(
  `PASS: mobile-inside-parity verified (${allTextFiles.length} files scanned, ${tsFiles.length} TS/TSX files syntax+import checked, 7 Kotlin BwLive files with FLAG_SECURE + SSE + live-ack, com.betterwaymortgages.inside v1.2.4 build 8, zero SWK/vercel/retired-endpoint leakage).`,
)
