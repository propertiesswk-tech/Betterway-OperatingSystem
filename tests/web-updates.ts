/**
 * The web app updates itself: the page carries its version, each answer names the version served now, a page file of
 * an earlier version is "not found" and never a web page, and only the files with their content in the name are kept.
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bw-web-updates-'))
process.env.DATA_DIR = path.join(root, 'data')
process.env.NODE_ENV = 'test'
fs.mkdirSync(path.join(root, 'dist/web/assets'), { recursive: true })
fs.writeFileSync(path.join(root, 'dist/web/index.html'), '<!doctype html><html><head><title>Betterway</title><script src="/assets/index-abc.js"></script></head><body></body></html>')
fs.writeFileSync(path.join(root, 'dist/web/assets/index-abc.js'), 'export {}')
fs.writeFileSync(path.join(root, 'dist/web/sw.js'), '// worker')
process.chdir(root)

const { buildApp } = await import('../src/server/app')
const app = await buildApp()
const get = (url: string) => app.inject({ method: 'GET', url })

const page = await get('/pipeline')
const build = /<meta name="bwos-build" content="([0-9a-f]{12})"/.exec(page.body)?.[1]
assert.ok(build, 'the page knows its version')
assert.equal(page.headers['cache-control'], 'no-cache', 'the page itself is always asked for again')
const inside = await get('/inside')
assert.ok(inside.body.includes(`content="${build}"`) && inside.body.includes('<title>Betterway Inside</title>'), 'Betterway Inside carries it too')

assert.equal((await get('/api/health')).headers['x-bw-build'], build, 'each answer names the version')
assert.equal((await get('/api/home/tasks')).headers['x-bw-build'], build, 'also a refusal')

const old = await get('/assets/PipelinePage-old123.js')
assert.equal(old.statusCode, 404, 'a file of an earlier version is not found')
assert.ok(!String(old.headers['content-type']).includes('text/html'), 'and is no web page')
assert.match(String((await get('/assets/index-abc.js')).headers['cache-control']), /immutable/, 'a file named after its content is kept')
assert.equal((await get('/sw.js')).headers['cache-control'], 'no-cache', 'the background worker is always asked for again')

await app.close()
process.chdir(os.tmpdir())
fs.rmSync(root, { recursive: true, force: true })
console.log('web-updates: ok')
process.exit(0)
