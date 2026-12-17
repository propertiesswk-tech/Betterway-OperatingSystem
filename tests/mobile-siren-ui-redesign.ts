import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

const ROOT = path.resolve(import.meta.dirname, '..')
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8')
const exists = (rel: string) => fs.existsSync(path.join(ROOT, rel))

// ---------------------------------------------------------------------------
// 1. Shared Frosted Sovereign ("Siren") UI Design System in BOTH Mobile Apps
// ---------------------------------------------------------------------------
for (const appDir of ['mobile-native', 'mobile-inside'] as const) {
  const sirenPath = `${appDir}/src/components/siren-ui.tsx`
  assert.ok(exists(sirenPath), `${sirenPath} must exist`)
  const src = read(sirenPath)

  for (const symbol of [
    'SirenTopBar',
    'SirenReminderHero',
    'SirenFilterPills',
    'SirenFeaturedCard',
    'SirenActivityCard',
    'SirenFloatingDock',
    'SirenDetailHeader',
    'SirenMedallionSheet',
    'SirenAttributeStrip',
    'SirenBentoPair',
    'SirenActionCapsule',
  ]) {
    assert.match(
      src,
      new RegExp(`export\\s+(?:function|const)\\s+${symbol}\\b`),
      `${sirenPath} must export ${symbol}`,
    )
  }

  // Must use Betterway Sovereign Emerald & Champagne Gold gradients — zero new native deps
  assert.match(src, /LinearGradient/, `${sirenPath} must render Sovereign Emerald gradients via expo-linear-gradient`)
  assert.match(src, /#0E6954/i, `${sirenPath} must include Sovereign Emerald #0E6954`)
  assert.match(src, /#D7B158/i, `${sirenPath} must include Champagne Gold #D7B158`)
}

// ---------------------------------------------------------------------------
// 2. Custom 5-Slot Floating Dock with Raised Glowing Center Action Orb
// ---------------------------------------------------------------------------
const nativeTabsLayout = read('mobile-native/src/app/(app)/(tabs)/_layout.tsx')
assert.doesNotMatch(
  nativeTabsLayout,
  /expo-router\/native-tabs/,
  'mobile-native (tabs)/_layout.tsx must replace stock Material NativeTabs with custom Tabs + SirenFloatingDock',
)
assert.match(nativeTabsLayout, /SirenFloatingDock/, 'mobile-native (tabs)/_layout.tsx must render SirenFloatingDock')

const insideTabsLayout = read('mobile-inside/src/app/(app)/(tabs)/_layout.tsx')
assert.match(insideTabsLayout, /SirenFloatingDock/, 'mobile-inside (tabs)/_layout.tsx must render SirenFloatingDock')

// ---------------------------------------------------------------------------
// 3. Home / Discovery Screens: Top Bar + 3-Tile Countdown Hero + Featured Carousel + Activity Cards
// ---------------------------------------------------------------------------
const nativeHome = read('mobile-native/src/app/(app)/(tabs)/index.tsx')
for (const sym of ['SirenTopBar', 'SirenReminderHero', 'SirenFilterPills', 'SirenFeaturedCard', 'SirenActivityCard']) {
  assert.match(nativeHome, new RegExp(sym), `mobile-native Home (index.tsx) must render ${sym}`)
}

const insideHome = read('mobile-inside/src/app/(app)/(tabs)/index.tsx')
for (const sym of ['SirenTopBar', 'SirenReminderHero', 'SirenFilterPills', 'SirenFeaturedCard', 'SirenActivityCard']) {
  assert.match(insideHome, new RegExp(sym), `mobile-inside Chats Home (index.tsx) must render ${sym}`)
}

// ---------------------------------------------------------------------------
// 4. Right-Mockup Detail Sheet Architecture (Overlapped Medallion + 3-Col Strip + Bento + Capsule CTA)
// ---------------------------------------------------------------------------
for (const detailRel of [
  'mobile-native/src/app/(app)/case/[id].tsx',
  'mobile-native/src/app/(app)/approval/[id].tsx',
  'mobile-native/src/app/(app)/staff/[id].tsx',
  'mobile-inside/src/app/(app)/lead/[id].tsx',
]) {
  const dSrc = read(detailRel)
  assert.match(dSrc, /SirenDetailHeader/, `${detailRel} must render frosted SirenDetailHeader`)
  assert.match(dSrc, /SirenMedallionSheet/, `${detailRel} must render overlapped-medallion SirenMedallionSheet`)
  assert.match(dSrc, /SirenActionCapsule/, `${detailRel} must render bottom chevron SirenActionCapsule`)
}

// ---------------------------------------------------------------------------
// 5. Version Bumps: Betterway OS v4.3.0 (build 53) & Betterway Inside v1.3.0 (build 9)
// ---------------------------------------------------------------------------
const nativeAppJson = JSON.parse(read('mobile-native/app.json'))
assert.equal(nativeAppJson.expo.version, '4.3.0')
assert.equal(nativeAppJson.expo.android.versionCode, 53)

const insideAppJson = JSON.parse(read('mobile-inside/app.json'))
assert.equal(insideAppJson.expo.version, '1.3.0')
assert.equal(insideAppJson.expo.android.versionCode, 9)

console.log(
  'PASS: Frosted Sovereign Mobile UI Redesign verified across Betterway OS v4.3.0 (build 53) and Betterway Inside v1.3.0 (build 9)!',
)
