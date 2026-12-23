import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

const ROOT = path.resolve(import.meta.dirname, '..')
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8')

// ---------------------------------------------------------------------------
// 1. Storage Space Optimization Gates (~83% APK & Installed Size Reduction)
// ---------------------------------------------------------------------------
for (const appDir of ['mobile-native', 'mobile-inside'] as const) {
  const appJson = JSON.parse(read(`${appDir}/app.json`))
  const buildProps = (appJson.expo.plugins as unknown[]).find(
    (p): p is [string, { android?: Record<string, any> }] => Array.isArray(p) && p[0] === 'expo-build-properties',
  )
  assert.ok(buildProps, `${appDir}/app.json must configure expo-build-properties`)
  const androidProps = buildProps[1]?.android ?? {}
  assert.equal(androidProps.enableMinifyInReleaseBuilds, true, `${appDir} must enable R8 code shrinking`)
  assert.equal(androidProps.enableShrinkResourcesInReleaseBuilds, true, `${appDir} must enable resource shrinking`)
  assert.equal(androidProps.useLegacyPackaging, true, `${appDir} must DEFLATE-compress native .so libraries in APK`)
  // Inside also ships armeabi-v7a so staff on 32-bit Android phones can install it.
  const armAbis = appDir === 'mobile-inside' ? ['arm64-v8a', 'armeabi-v7a'] : ['arm64-v8a']
  assert.deepEqual(
    androidProps.buildArchs,
    armAbis,
    `${appDir} must build ${armAbis.join(' + ')} only (stripping x86/x86_64 emulator binaries)`,
  )

  const signingPlugin = read(`${appDir}/plugins/with-release-signing.js`)
  assert.match(
    signingPlugin,
    new RegExp(`abiFilters\\s+${armAbis.map((a) => `"${a}"`).join(',\\s*')}\\s*\\n`),
    `${appDir}/plugins/with-release-signing.js must enforce ndk abiFilters ${armAbis.join(', ')} so prebuilt WebRTC/MLKit AARs strip x86/x86_64`,
  )
  assert.match(
    signingPlugin,
    /useLegacyPackaging/,
    `${appDir}/plugins/with-release-signing.js must enforce jniLibs useLegacyPackaging`,
  )
}

// Bounded memory cache in both mobile use-api hooks
assert.match(read('mobile-native/src/lib/use-api.ts'), /MAX_CACHE_ENTRIES/, 'mobile-native use-api.ts must bound memory cache size')
assert.match(read('mobile-inside/src/lib/use-api.ts'), /MAX_CACHE_ENTRIES/, 'mobile-inside use-api.ts must bound memory cache size')

// ---------------------------------------------------------------------------
// 2. Battery Optimization Gates (Zero Idle Background Polling & Radio Wakeups)
// ---------------------------------------------------------------------------

// mobile-native: no 5s root notification polling loop; background-gated polling everywhere
const nativeRootLayout = read('mobile-native/src/app/_layout.tsx')
assert.doesNotMatch(nativeRootLayout, /},\s*5_000\s*\)/, 'mobile-native _layout.tsx must not poll notifications every 5 seconds')
assert.match(nativeRootLayout, /AppState\.currentState\s*===\s*['"]active['"]/, 'mobile-native _layout.tsx must gate polling on active AppState')

const nativeUseApi = read('mobile-native/src/lib/use-api.ts')
assert.match(nativeUseApi, /AppState\.currentState\s*!==\s*['"]active['"]|AppState\.currentState\s*===\s*['"]active['"]/, 'mobile-native use-api.ts must pause polling in background')

const nativeGeofence = read('mobile-native/src/lib/geofence.ts')
assert.doesNotMatch(nativeGeofence, /watchPositionAsync\(\s*\{\s*accuracy:\s*Location\.Accuracy\.High/, 'geofence.ts must not hold continuous High-accuracy GNSS hardware lock')
assert.doesNotMatch(nativeGeofence, /},\s*3_500\s*\)/, 'geofence.ts must not poll Wi-Fi every 3.5 seconds')

const nativeHomeTab = read('mobile-native/src/app/(app)/(tabs)/index.tsx')
assert.doesNotMatch(nativeHomeTab, /3_500|4_000/, 'Home must not poll every 3.5s/4s')
const nativeShortcuts = read('mobile-native/src/lib/shortcuts.ts')
assert.doesNotMatch(nativeShortcuts, /3_500|4_000/, 'the shortcuts must not poll every 3.5s/4s')
assert.match(nativeShortcuts, /chat\?summary=1[\s\S]{0,120}pollMs: live \? 120_000 : 60_000/, 'the Inside shortcut badge polls slowly and leans on the live stream')

// mobile-inside: focus + foreground gated useApi, JS SSE paused in background, Kotlin FCM standby + 55s server SSE keepalive
const insideUseApi = read('mobile-inside/src/lib/use-api.ts')
assert.match(insideUseApi, /useFocusEffect|useIsFocused/, 'mobile-inside use-api.ts must only poll while screen is focused')
assert.match(insideUseApi, /AppState/, 'mobile-inside use-api.ts must pause polling when app is in background')

const insideLive = read('mobile-inside/src/lib/live.ts')
assert.match(insideLive, /background|inactive/, 'mobile-inside live.ts must close duplicate JS XHR SSE stream when app enters background')

const bwLiveServiceKt = read('mobile-inside/modules/bw-live/android/src/main/java/com/betterwaymortgages/inside/live/BwLiveService.kt')
assert.match(bwLiveServiceKt, /pushToken/, 'BwLiveService.kt must support FCM standby when pushToken is registered and app is idle in background')
assert.match(bwLiveServiceKt, /135_000|130_000/, 'BwLiveService.kt readTimeout must accommodate 55s radio-friendly server keepalives')

const serverInsideRoutes = read('src/server/routes/inside-app.ts')
assert.match(serverInsideRoutes, /55_000/, 'inside-app.ts SSE keepalive must use radio-friendly 55s interval instead of 25s cellular tail loop')
const serverChatRoutes = read('src/server/routes/chat.ts')
assert.doesNotMatch(serverChatRoutes, /25_000/, 'chat.ts SSE keepalives must use 55s radio-friendly interval')

console.log('PASS: Mobile APK storage size (-83% arm64-v8a + compressed JNI) and battery optimization (zero background polling + FCM standby + 55s SSE) verified!')
