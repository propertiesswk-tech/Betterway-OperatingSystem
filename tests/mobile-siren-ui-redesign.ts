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
// 3. Home screens. OS Home is short: what to do next, three numbers, eight shortcuts by role, one line for each area.
//    All other shortcuts are on All pages. Inside keeps its discovery Home.
// ---------------------------------------------------------------------------
const nativeHome = read('mobile-native/src/app/(app)/(tabs)/index.tsx')
const homeOrder = ['<SirenTopBar', '<HomeSearch', '<AppUpdateBanner', '<NextUpCard', '<StatRow', '<ShortcutTiles', '<CompanyToday', '<StaffDayHome', '<OfficeDesk']
const homeAt = homeOrder.map((k) => nativeHome.indexOf(k))
assert.ok(homeAt.every((i, n) => i > 0 && (n === 0 || i > homeAt[n - 1])), `Home keeps its order: ${homeOrder.join(' → ')}`)
assert.match(nativeHome, /items\.slice\(0, HOME_SHORTCUTS\)/, 'Home shows only the everyday shortcuts')

const shortcuts = read('mobile-native/src/lib/shortcuts.ts')
assert.match(shortcuts, /HOME_SHORTCUTS = 8;/, 'Home has eight shortcuts')
assert.match(shortcuts, /inside-icon\.png/, 'the Betterway Inside shortcut must use the Inside app icon')
assert.match(shortcuts, /openInside\(\)/, 'the Betterway Inside shortcut must open the Inside app')
assert.match(shortcuts, /areas: MY_DAY_AREAS/, 'the working day refreshes live when a record it counts is saved')
const shortcutKeys = new Set([...shortcuts.matchAll(/(?:^|[{\s])key: '([\w-]+)'/gm)].map((m) => m[1]))
const byRole = [...shortcuts.slice(shortcuts.indexOf('const FIRST'), shortcuts.indexOf('const FOLLOWS_UP')).matchAll(/^ {2}([A-Z_]+): \[([^\]]+)\]/gm)]
assert.equal(byRole.length, 7, 'every role has its own everyday shortcuts')
for (const [, role, list] of byRole) {
  const keys = [...list.matchAll(/'([\w-]+)'/g)].map((m) => m[1])
  assert.equal(new Set(keys).size, 8, `${role}: eight different shortcuts on Home`)
  for (const key of keys) assert.ok(shortcutKeys.has(key), `${role}: the shortcut "${key}" exists`)
}
// Nothing that used to be on Home is lost: it is one press away under All pages.
for (const path of ['/calculator', '/mortgage-calculator', '/advisor-desk', '/academy', '/hr/leave', '/hr/documents', '/guide', '/field-duty', '/utilities', '/digital-card', '/staff-reports', '/staff-report', '/staff-follow-up', '/attendance-sheet', '/expenses', '/call-sheet', '/assign-work', '/enquiries', '/my-team', '/check-in', '/day-close'])
  assert.ok(shortcuts.includes(`'${path}'`), `${path} is still a shortcut`)
assert.match(read('mobile-native/src/app/(app)/desks.tsx'), /<ShortcutTiles/, 'All pages shows the other shortcuts')
for (const path of ['/office/board', '/office/notes', '/office/invoices', '/office/commissions', '/office/warnings', '/all-tasks', '/desks'])
  assert.ok(nativeHome.includes(`'${path}'`), `Home opens ${path}`)
assert.match(nativeHome, /syncAlarmNotifications/, 'Home keeps the phone alarms in step with the notes')
for (const gone of ['QuickInsideHome', 'SirenReminderHero', 'SirenFilterPills', 'SirenFeaturedCard', 'LatestActivitySection', 'KpiTile']) {
  assert.doesNotMatch(nativeHome, new RegExp(gone), `mobile-native Home must not render ${gone} any more`)
}
assert.ok(!exists('mobile-native/src/components/quick-inside-home.tsx'), 'the Home Inside chat card is removed')
const staffDay = read('mobile-native/src/components/staff-day-home.tsx')
assert.doesNotMatch(staffDay, /AttendanceBody|NumberedHeader/, 'the working day on Home has no attendance block and no numbered headers')
const order = ['title="Tasks"', 'title="Leads and cases"', 'title="Work done today"', 'title="Next-day plan"', 'title="Follow-ups"', 'title="Bank applications"', 'title="Team today"', 'title="Coming up"']
const at = order.map((k) => staffDay.indexOf(k))
assert.ok(at.every((i, n) => i > 0 && (n === 0 || i > at[n - 1])), `the working day keeps its order: ${order.join(' → ')}`)

const insideHome = read('mobile-inside/src/app/(app)/(tabs)/index.tsx')
for (const sym of ['SirenTopBar', 'SirenReminderHero', 'SirenFilterPills', 'SirenFeaturedCard']) {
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
// 5. Version Bumps: Betterway OS v4.15.0 (build 68) & Betterway Inside v1.3.6 (build 15)
// ---------------------------------------------------------------------------
const nativeAppJson = JSON.parse(read('mobile-native/app.json'))
assert.equal(nativeAppJson.expo.version, '4.15.0')
assert.equal(nativeAppJson.expo.android.versionCode, 68)

const insideAppJson = JSON.parse(read('mobile-inside/app.json'))
assert.equal(insideAppJson.expo.version, '1.3.6')
assert.equal(insideAppJson.expo.android.versionCode, 15)

console.log(
  'PASS: Frosted Sovereign Mobile UI Redesign verified across Betterway OS v4.15.0 (build 68) and Betterway Inside v1.3.6 (build 15)!',
)
