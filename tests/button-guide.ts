/**
 * The button guide explains every button of the OS, says the right thing about who may open a page, and
 * is the same in the OS and in the phone app.
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import ts from 'typescript'
import { explainButton, explainField, guideFor, PAGE_GUIDES, plainName } from '../src/shared/guide'
import { COMMON_BUTTONS } from '../src/shared/guide/buttons'
import * as entityModules from '../src/shared/entities'
import { canAccessRoutePath, RBAC_PERMISSIONS } from '../src/shared/rbac-matrix'
import { SIDEBAR_CATALOG_ITEMS } from '../src/shared/sidebar-catalog'

const ROOT = path.resolve(import.meta.dirname, '..')
const WEB = path.join(ROOT, 'src/web')

// ---- 1. Every page of the menu has a guide, with steps and "what if" answers ----
for (const item of SIDEBAR_CATALOG_ITEMS) {
  const g = guideFor(item.path)
  assert.ok(g, `No guide for ${item.path} (${item.label}). Add it to src/shared/guide/pages.ts`)
  assert.ok(g.steps.length > 0 && g.cases.length > 0, `${item.path}: the guide needs steps and at least one "what if"`)
  if (!item.path.startsWith('/e/') && g.paths[0].replace(/\*$/, '') === item.path)
    assert.equal(g.title, item.label.replace(/’/g, '’'), `${item.path}: the guide and the menu must use the same name`)
}

// ---- 2. Every button in the code has an explanation ----
const files = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap(f => (f.isDirectory() ? files(path.join(dir, f.name)) : f.name.endsWith('.tsx') ? [path.join(dir, f.name)] : []))
const isButton = /(Button|Btn|Chip)$|^(button|Link|NavLink|a|summary)$/
// Lines of a list that carry a person, a bank or a date are not buttons with one meaning.
const isLine = (s: string) => /·|•|\{\}|^[^A-Za-z\u0600-\u06FF]*$/.test(s) || plainName(s).length < 2

function words(e: ts.Node): string[] {
  if (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e)) return [e.text]
  if (ts.isTemplateExpression(e)) return [e.head.text + e.templateSpans.map(s => `{}${s.literal.text}`).join('')]
  if (ts.isConditionalExpression(e)) return [...words(e.whenTrue), ...words(e.whenFalse)]
  if (ts.isParenthesizedExpression(e)) return words(e.expression)
  if (ts.isBinaryExpression(e)) return e.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken ? words(e.right) : [...words(e.left), ...words(e.right)]
  return []
}
function visibleText(el: ts.JsxElement): string[] {
  let out = ['']
  const put = (options: string[]) => (out = out.flatMap(o => options.map(x => `${o} ${x}`)))
  const walk = (n: ts.Node): void => {
    if (ts.isJsxText(n)) put([n.text])
    else if (ts.isJsxExpression(n) && n.expression) {
      const w = words(n.expression)
      if (w.length) put(w.slice(0, 4))
      else if (!ts.isJsxElement(n.expression) && !ts.isJsxSelfClosingElement(n.expression)) put(['{}'])
    } else if (ts.isJsxElement(n)) n.children.forEach(walk)
  }
  el.children.forEach(walk)
  return out
}
const missing: string[] = []
let checked = 0
for (const file of files(WEB)) {
  const sf = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const visit = (n: ts.Node): void => {
    if (ts.isJsxElement(n) || ts.isJsxSelfClosingElement(n)) {
      const open = ts.isJsxElement(n) ? n.openingElement : n
      if (isButton.test(open.tagName.getText())) {
        const attr = (k: string) => {
          const a = open.attributes.properties.find(p => ts.isJsxAttribute(p) && p.name.getText() === k) as ts.JsxAttribute | undefined
          const v = a?.initializer
          return v ? (ts.isStringLiteral(v) ? [v.text] : ts.isJsxExpression(v) && v.expression ? words(v.expression) : []) : []
        }
        const names = attr('data-guide').length ? attr('data-guide') : attr('aria-label').length ? attr('aria-label') : ts.isJsxElement(n) ? visibleText(n) : attr('title')
        for (const raw of names) {
          const name = raw.replace(/&amp;/g, '&').replace(/&rsquo;/g, '’').replace(/\s+/g, ' ').trim()
          if (!name || name.length > 60 || isLine(name)) continue
          checked++
          if (explainButton(name).from === 'none') missing.push(`${path.relative(WEB, file)}: "${name}"`)
        }
      }
    }
    ts.forEachChild(n, visit)
  }
  visit(sf)
}
assert.ok(checked > 600, `Only ${checked} buttons were found: the search for buttons is broken`)
assert.deepEqual([...new Set(missing)], [], 'These buttons have no explanation. Add them to src/shared/guide/pages.ts or buttons.ts')

// ---- 3. A button does the same thing for a person whatever is written around it ----
assert.equal(explainButton('Docs 3/18', '/coordinator').from, 'page')
assert.equal(explainButton('ACTIVE MORTGAGE CASES 4', '/home').from, 'page')
assert.match(explainButton('Verify', '/client-vault').does, /checked and correct/)
assert.match(explainButton('Bulk Sheets', '/home').does, /^Opens this page/)
assert.equal(explainButton('Export VAT list').does, 'Saves this on your device: VAT list.')
assert.equal(guideFor('/finance/year-end?x=1')?.title, 'Profit & Loss and VAT')
assert.equal(guideFor('/finance/bank-import')?.title, 'Bank Statement Matching')
assert.equal(guideFor('/nowhere'), null)
for (const [name, text] of [...Object.entries(COMMON_BUTTONS), ...PAGE_GUIDES.flatMap(g => Object.entries(g.buttons ?? {}))]) {
  assert.ok(text.split('|')[0].trim().length >= 10, `"${name}" needs a real explanation`)
  assert.ok(text.split('|').length <= 3, `"${name}" has too many parts`)
}

// ---- 4. "Who uses it" agrees with the real access rules ----
const ROLES: [string, string][] = [['OFFICE_ADMIN', 'the Office Admin'], ['HR_MANAGER', 'HR'], ['TEAM_MANAGER', 'team managers'], ['OPERATIONS_MANAGER', 'operations'], ['IT_MARKETING', 'IT & Marketing'], ['ADVISOR', 'advisors']]
for (const g of PAGE_GUIDES) {
  const p = g.paths[0].replace(/\*$/, '')
  if (p.startsWith('/e/') || p.startsWith('/hub/')) continue
  const may = ROLES.filter(([role]) => canAccessRoutePath(p, Object.fromEntries(RBAC_PERMISSIONS.map(x => [x.key, (x.defaultRoles as readonly string[]).includes(role)])), false, new Set()).allowed).map(([, name]) => name)
  const list = ['Owners', ...may]
  const expected = may.length === ROLES.length ? 'Everyone' : may.length === 0 ? 'The two Co-Owners only.' : `${list.slice(0, -1).join(', ')} and ${list.at(-1)}`
  assert.ok(g.who.startsWith(expected), `${p}: "Who uses it" must start with "${expected}", but it says "${g.who}"`)
}

// ---- 5. Every box to fill in has an explanation ----
const defs = new Map<string, { key: string; fields: { label: string; type: string }[] }>()
for (const v of Object.values(entityModules) as unknown[])
  for (const d of (Array.isArray(v) ? v : v instanceof Map ? [...v.values()] : v && typeof v === 'object' ? Object.values(v) : []) as any[])
    if (d?.key && Array.isArray(d.fields)) defs.set(d.key, d)
assert.ok(defs.size > 100)
for (const d of defs.values()) for (const f of d.fields) assert.ok(explainField(f as any).length > 12, `${d.key}.${f.label} has no explanation`)
assert.match(explainField({ label: 'DBR %', type: 'percent' }), /at most 50%/)

// ---- 6. The phone app shows the same words ----
for (const f of fs.readdirSync(path.join(ROOT, 'src/shared/guide')))
  assert.ok(
    fs.readFileSync(path.join(ROOT, 'src/shared/guide', f)).equals(fs.readFileSync(path.join(ROOT, 'mobile-native/src/lib/shared/guide', f))),
    `mobile-native/src/lib/shared/guide/${f} must be an exact copy of src/shared/guide/${f}`,
  )

console.log(`button-guide: ${checked} buttons, ${PAGE_GUIDES.length} pages and ${defs.size} kinds of records explained`)
