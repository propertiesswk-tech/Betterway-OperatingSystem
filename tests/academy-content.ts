/** Academy integrity: unique ids, answerable tests, links that exist in the OS and the app, and no outdated rules. */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import * as academy from '../src/shared/academy'
import { SIDEBAR_CATALOG_ITEMS } from '../src/shared/sidebar-catalog'

const unique = (name: string, ids: string[]) => assert.equal(new Set(ids).size, ids.length, `${name} has a repeated id`)
const { ACADEMY_MODULES, ENCYCLOPEDIA_ARTICLES, JARGONS_DICTIONARY, OBJECTION_SIMULATOR_SCENARIOS, INTERACTIVE_DEAL_LABS, CLIENT_SCENARIOS, CALL_SCRIPTS, HOW_TO_GUIDES } = academy

for (const [name, list] of Object.entries({ ACADEMY_MODULES, ENCYCLOPEDIA_ARTICLES, OBJECTION_SIMULATOR_SCENARIOS, INTERACTIVE_DEAL_LABS, CLIENT_SCENARIOS, CALL_SCRIPTS, HOW_TO_GUIDES })) {
  unique(name, list.map(x => x.id))
}
unique('JARGONS_DICTIONARY', JARGONS_DICTIONARY.map(j => j.term))
unique('Quiz questions', ACADEMY_MODULES.flatMap(m => m.quiz.map(q => q.id)))
assert.ok(ACADEMY_MODULES.length >= 20 && CLIENT_SCENARIOS.length >= 20 && HOW_TO_GUIDES.length >= 20, 'The Academy lost content')

ACADEMY_MODULES.forEach((m, i) => {
  assert.equal(Number(m.number), i + 1, `Module ${m.id} is out of order`)
  assert.ok(m.quiz.length >= 3 && m.plainEnglishGuide.length > 0 && m.keyTakeaways.length > 0, `Module ${m.id} is incomplete`)
  for (const q of m.quiz) assert.ok(q.options[q.correctIndex] && new Set(q.options).size === q.options.length, `Quiz ${q.id} has no valid answer`)
})
for (const lab of INTERACTIVE_DEAL_LABS) assert.ok(lab.options[lab.correctIndex], `Lab ${lab.id} has no valid answer`)
for (const o of OBJECTION_SIMULATOR_SCENARIOS) {
  assert.deepEqual(o.choices.map(c => c.quality).sort(), ['average', 'master', 'weak'], `Objection ${o.id} needs one choice of each quality`)
}

// Guides open pages that exist.
const webPaths = new Set(SIDEBAR_CATALOG_ITEMS.map(i => i.path))
const appRoot = path.resolve(import.meta.dirname, '../mobile-native/src/app/(app)')
for (const g of HOW_TO_GUIDES) {
  if (g.webPath) assert.ok(webPaths.has(g.webPath.split('?')[0]!), `${g.id} opens ${g.webPath}, which is not a desk`)
  if (g.appPath) {
    const p = g.appPath.split('?')[0]!
    assert.ok(fs.existsSync(path.join(appRoot, `${p}.tsx`)) || fs.existsSync(path.join(appRoot, p, 'index.tsx')), `${g.id} opens ${g.appPath}, which is not an app screen`)
  }
}

// Rules that changed must not come back: fee financing ended on 1 February 2025.
const text = JSON.stringify(academy)
assert.doesNotMatch(text, /finance (up to|part of)[^.]{0,20}(DLD|80% of DLD)/i, 'Banks no longer finance the DLD fee')

console.log(`academy-content: ${ACADEMY_MODULES.length} modules, ${ENCYCLOPEDIA_ARTICLES.length} articles, ${CLIENT_SCENARIOS.length} scenarios, ${CALL_SCRIPTS.length} scripts, ${HOW_TO_GUIDES.length} guides OK`)
