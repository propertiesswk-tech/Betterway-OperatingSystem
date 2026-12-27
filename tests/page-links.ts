/**
 * Every link in the web app, in the notices and in the guides opens a page that exists.
 * A notice about a colleague in danger once led to an address without a page.
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { DEMO_SCENARIOS } from '../src/shared/demo-guide'

const app = fs.readFileSync('src/web/App.tsx', 'utf8')
const routes = [...app.matchAll(/<Route\s+path="([^"]+)"/g)].map(m => m[1]!).filter(r => r !== '*')
assert.ok(routes.length > 80, 'the routes were found')
const rules = ['/', ...routes].map(r => new RegExp(`^${r.replace(/\/\*$/, '(/.*)?').replace(/:\w+/g, '[^/]+')}$`))
const opens = (link: string): boolean => {
  const at = link.split(/[?#]/)[0]!.replace(/\/$/, '') || '/'
  return rules.some(r => r.test(at))
}

const files = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap(f => (f.isDirectory() ? files(path.join(dir, f.name)) : /\.tsx?$/.test(f.name) ? [path.join(dir, f.name)] : []))
/** Addresses that are files or doors of the server, not pages. */
const NOT_A_PAGE = /^\/(api|assets|uploads|brand|banks|downloads|icons|fonts|legal|privacy|terms|os|ocr)(\/|$|\?|\.)|\.\w{2,5}$/

const WEB = [/\bto=(?:"|\{`|\{')(\/[^"`']*)/g, /navigate\((?:"|`|')(\/[^"`']*)/g, /\b(?:to|link|href|path): ?['`](\/[^'`]*)/g]
const SERVER = [/\blink: ?['`](\/[^'`]*)/g, /\blink = ['`](\/[^'`]*)/g]
let checked = 0
const broken: string[] = []
const check = (link: string, where: string) => {
  // `/e/leads/${id}` has a part filled in later; `/cold-calling${query}` only a question behind it.
  const plain = link.replace(/\/\$\{[^}]*\}/g, '/1').replace(/\$\{[^}]*\}/g, '')
  if (NOT_A_PAGE.test(plain) || plain.includes('${')) return
  checked += 1
  if (!opens(plain)) broken.push(`${plain} (${where})`)
}
for (const [dir, patterns] of [['src/web', WEB], ['src/server', SERVER]] as const) {
  for (const file of files(dir)) {
    if (file.endsWith('App.tsx')) continue
    const code = fs.readFileSync(file, 'utf8')
    for (const p of patterns) for (const m of code.matchAll(p)) check(m[1]!, `${file}:${code.slice(0, m.index).split('\n').length}`)
  }
}
for (const s of DEMO_SCENARIOS) if (s.web) check(s.web, `demo scenario "${s.title}"`)
assert.deepEqual(broken, [], 'links without a page')
assert.ok(checked > 250, `only ${checked} links were found`)
console.log(`page-links: ${checked} links open a page`)
