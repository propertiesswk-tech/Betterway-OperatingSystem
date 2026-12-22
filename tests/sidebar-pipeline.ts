// The sidebar follows the working order (my day, the mortgage pipeline step by step, then company
// operations, HR, accounts, tools and settings), lists every desk once, links only to pages that
// exist, and never shows a desk whose page would answer "Access restricted" for that role.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { SIDEBAR_CATALOG, SIDEBAR_CATALOG_ITEMS, SIDEBAR_FOLDER_ORDER } from '../src/shared/sidebar-catalog'
import { assertV1BaseModelIntegrity } from '../src/shared/v1-base-lock'
import {
  NAV_ITEM_PERMISSIONS,
  RBAC_PERMISSIONS,
  canAccessPermission,
  canAccessRoutePath,
  resolveEffectiveRbac,
  resolvePermittedSidebarFolders,
} from '../src/shared/rbac-matrix'
import { BW_ALL_ROLES, type BwRole } from '../src/shared/bw-staff-access'
import { resolveOpenEntities } from '../src/shared/entity-access'
import { ENTITY_LIST } from '../src/shared/entities'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

// 1. Folder order: the day's start, the pipeline, then the company.
assert.deepEqual(
  SIDEBAR_CATALOG.map(f => f.id),
  ['my_day', 'pipeline', 'operations', 'hr', 'accounts', 'tools', 'settings'],
  'Sidebar folders must run: My Day, Mortgage Pipeline, Company Operations, HR, Accounts, Tools, Settings',
)
assert.deepEqual([...SIDEBAR_FOLDER_ORDER], SIDEBAR_CATALOG.map(f => f.id), 'Folder order constant must match the catalog')
assert.deepEqual([...assertV1BaseModelIntegrity().invariants.sidebarFolderOrder], [...SIDEBAR_FOLDER_ORDER])

// 2. Every desk once: no repeated id, path or label anywhere in the sidebar.
const ids = SIDEBAR_CATALOG_ITEMS.map(i => i.id)
const paths = SIDEBAR_CATALOG_ITEMS.map(i => i.path)
const labels = SIDEBAR_CATALOG_ITEMS.map(i => i.label.toLowerCase())
const dupes = (list: string[]) => list.filter((v, i) => list.indexOf(v) !== i)
assert.deepEqual(dupes(ids), [], 'A desk id appears twice in the sidebar')
assert.deepEqual(dupes(paths), [], 'A page is linked twice in the sidebar')
assert.deepEqual(dupes(labels), [], 'A desk name appears twice in the sidebar')

// 3. Pipeline runs in 12-stage order; only pipeline desks carry a step.
const pipeline = SIDEBAR_CATALOG.find(f => f.id === 'pipeline')!
assert.equal(pipeline.items[0]!.path, '/pipeline', 'The Deals Board opens the pipeline folder')
const stepped = pipeline.items.slice(1).filter(i => i.step)
const firstStage = (step: string) => Number(step.split('–')[0])
for (let i = 1; i < stepped.length; i++) {
  assert.ok(
    firstStage(stepped[i]!.step!) >= firstStage(stepped[i - 1]!.step!),
    `Pipeline out of order: ${stepped[i - 1]!.label} (${stepped[i - 1]!.step}) comes before ${stepped[i]!.label} (${stepped[i]!.step})`,
  )
}
const coveredStages = new Set<number>()
for (const item of stepped) {
  const [from, to = from] = item.step!.split('–').map(Number)
  for (let n = from!; n <= to!; n++) coveredStages.add(n)
}
assert.deepEqual([...coveredStages].sort((a, b) => a - b), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], 'Every one of the 12 stages has a desk')
for (const folder of SIDEBAR_CATALOG.filter(f => f.id !== 'pipeline')) {
  for (const item of folder.items) assert.equal(item.step, undefined, `${item.label} is not a pipeline step`)
}

// 4. Every link opens a real page: a route in App.tsx, or /e/<entity> for a known entity.
const appSource = fs.readFileSync(path.join(ROOT, 'src/web/App.tsx'), 'utf8')
const routes = [...appSource.matchAll(/<Route\s+path="([^"]+)"/g)].map(m => m[1]!)
const hasRoute = (p: string) => routes.some(r => r === p || (r.endsWith('/*') && (p === r.slice(0, -2) || p.startsWith(r.slice(0, -1)))))
const entityKeys = new Set(ENTITY_LIST.map(e => e.key))
for (const item of SIDEBAR_CATALOG_ITEMS) {
  if (item.path.startsWith('/e/')) {
    assert.ok(entityKeys.has(item.path.slice(3)), `${item.label} links to unknown entity ${item.path}`)
  } else {
    assert.ok(hasRoute(item.path), `${item.label} links to ${item.path}, which has no route`)
  }
}

// 5. Every permission named exists, and every desk is either permissioned or deliberately open.
const permKeys = new Set(RBAC_PERMISSIONS.map(p => p.key))
const OPEN_TO_ALL = new Set(['sb-pin-home', 'sb-pin-my-team'])
for (const item of SIDEBAR_CATALOG_ITEMS) {
  if (item.ownerOnly || OPEN_TO_ALL.has(item.id)) continue
  assert.ok(item.id in NAV_ITEM_PERMISSIONS, `${item.label} (${item.id}) has no permission entry`)
}
for (const [id, req] of Object.entries(NAV_ITEM_PERMISSIONS)) {
  for (const key of Array.isArray(req) ? req : [req]) {
    assert.ok(permKeys.has(key), `${id} needs unknown permission "${key}"`)
  }
}
const sidebarIds = new Set(ids)
for (const id of Object.keys(NAV_ITEM_PERMISSIONS)) {
  assert.ok(sidebarIds.has(id) || id.startsWith('qc-'), `Permission entry ${id} names no sidebar desk`)
}

// 6. A desk a role sees in the sidebar opens for that role (no link onto "Access restricted").
for (const role of BW_ALL_ROLES.filter(r => r !== 'OWNER')) {
  const effective = resolveEffectiveRbac(role)
  for (const item of SIDEBAR_CATALOG_ITEMS) {
    if (item.ownerOnly) continue
    if (!canAccessPermission(effective, NAV_ITEM_PERMISSIONS[item.id], false)) continue
    const verdict = canAccessRoutePath(item.path, effective, false)
    assert.ok(verdict.allowed, `${role} sees "${item.label}" in the sidebar but ${item.path} needs "${verdict.requiredLabel}"`)
  }
}

// 6b. Record pages the server refuses to load are hidden, and Owner grants bring them back.
const deskIds = (role: BwRole, userOv: Record<string, boolean> = {}) =>
  resolvePermittedSidebarFolders(resolveEffectiveRbac(role, null, userOv), role === 'OWNER', resolveOpenEntities(role, null, userOv))
    .flatMap(f => f.desks)
    .map(d => d.id)
const CLOSING_DESKS = ['sb-mw-fol', 'sb-mw-noc', 'sb-mw-manager-cheques', 'sb-mw-dld-transfer', 'sb-mw-refunds']
for (const id of CLOSING_DESKS) {
  assert.ok(!deskIds('TEAM_MANAGER').includes(id), `TEAM_MANAGER cannot load ${id}, so it must be hidden`)
  assert.ok(!deskIds('ADVISOR').includes(id), `ADVISOR cannot load ${id}, so it must be hidden`)
  assert.ok(deskIds('OPERATIONS_MANAGER').includes(id), `OPERATIONS_MANAGER must keep ${id}`)
  assert.ok(deskIds('OFFICE_ADMIN').includes(id), `OFFICE_ADMIN must keep ${id}`)
  assert.ok(deskIds('OWNER').includes(id), `OWNER must keep ${id}`)
}
assert.ok(deskIds('TEAM_MANAGER', { 'pipeline.withdrawals_request': true }).includes('sb-mw-refunds'), 'An Owner grant shows the desk again')
for (const role of BW_ALL_ROLES) {
  const allowed = role !== 'ADVISOR'
  assert.equal(deskIds(role).includes('sb-ts-customise'), allowed, `Customise UI for ${role}`)
  assert.equal(canAccessRoutePath('/customise-ui', resolveEffectiveRbac(role), role === 'OWNER').allowed, allowed, `/customise-ui for ${role}`)
}
assert.ok(deskIds('ADVISOR', { 'tools.ui_customise': true }).includes('sb-ts-customise'), 'An Owner can give one advisor Customise UI')
const managerRbac = resolveEffectiveRbac('TEAM_MANAGER')
const managerOpen = resolveOpenEntities('TEAM_MANAGER')
assert.equal(canAccessRoutePath('/e/deal_withdrawals/5', managerRbac, false, managerOpen).allowed, false)
assert.equal(canAccessRoutePath('/e/mortgage_cases/5', managerRbac, false, managerOpen).allowed, true)

// 7. Owners see every folder; owner-only desks stay with owners.
const ownerView = resolvePermittedSidebarFolders(resolveEffectiveRbac('OWNER'), true)
assert.deepEqual(ownerView.map(f => f.id), [...SIDEBAR_FOLDER_ORDER])
assert.ok(!ownerView.flatMap(f => f.desks).some(d => d.id === 'sb-pin-home'), 'Owners land on Owner Home, not Home')
const advisorView = resolvePermittedSidebarFolders(resolveEffectiveRbac('ADVISOR'), false).flatMap(f => f.desks)
for (const item of SIDEBAR_CATALOG_ITEMS.filter(i => i.ownerOnly)) {
  assert.ok(!advisorView.some(d => d.id === item.id), `${item.label} must stay owner-only`)
}

console.log(
  `sidebar-pipeline: ${SIDEBAR_CATALOG.length} folders, ${SIDEBAR_CATALOG_ITEMS.length} desks, each once; pipeline covers stages 1–12 in order`,
)
