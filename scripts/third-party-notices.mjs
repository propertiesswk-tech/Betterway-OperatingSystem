#!/usr/bin/env node
/**
 * Writes public/legal/notices.txt: the copyright and licence notices that the open-source parts inside the web app and
 * the two phone apps require us to pass on. The parts are listed in third-party-packages.json; the web build warns when
 * one is missing. Versions are left out on purpose. Run: node scripts/third-party-notices.mjs (after npm ci in all three).
 */
import fs from 'node:fs'
import path from 'node:path'

const root = path.resolve(import.meta.dirname, '..')
const lists = JSON.parse(fs.readFileSync(path.join(root, 'scripts/third-party-packages.json'), 'utf8'))
const homes = { web: ['.'], phone: ['mobile-native', 'mobile-inside'] }
/** Where a part offers a choice of licences, this is the one we use. */
const CHOSEN = { dompurify: 'Apache-2.0', jszip: 'MIT' }

const holder = pkg => {
  const a = typeof pkg.author === 'string' ? pkg.author : pkg.author?.name
  return (a || `the ${pkg.name} authors`).replace(/\s*[<(].*$/, '')
}
const PERMISSION = `Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.`

const byText = new Map()
const missing = []
const add = (name, licence, text) => {
  const key = `${licence}\n${text.replace(/\s+/g, ' ').trim()}`
  const entry = byText.get(key) ?? { licence, text: text.replace(/\r/g, '').trim(), names: new Set() }
  entry.names.add(name)
  byText.set(key, entry)
}
const read = (dir, re) => {
  const file = fs.readdirSync(dir).filter(f => re.test(f) && fs.statSync(path.join(dir, f)).isFile()).sort((a, b) => a.length - b.length)[0]
  return file ? fs.readFileSync(path.join(dir, file), 'utf8') : ''
}
let apache = ''
const apacheParts = []

for (const [kind, names] of Object.entries(lists)) {
  for (const name of names) {
    const dir = homes[kind].map(h => path.join(root, h, 'node_modules', name)).find(d => fs.existsSync(path.join(d, 'package.json')))
    if (!dir) { missing.push(`${kind}: ${name}`); continue }
    const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'))
    const licence = CHOSEN[name] ?? (typeof pkg.license === 'string' ? pkg.license : pkg.license?.type ?? pkg.licenses?.[0]?.type ?? 'MIT')
    const text = read(dir, /^(licen[cs]e|copying)/i)
    const notice = read(dir, /^notice/i)
    if (licence === 'Apache-2.0') {
      if (/TERMS AND CONDITIONS FOR USE/.test(text) && (!apache || text.length < apache.length) && !/MPL|Mozilla/.test(text)) apache = text
      apacheParts.push(`${name}${notice ? `\n${notice.trim()}` : ` (${holder(pkg)})`}`)
    } else if (text) add(name, licence, notice ? `${text}\n\n${notice}` : text)
    else add(name, licence, licence === 'MIT' ? `MIT License\n\nCopyright (c) ${holder(pkg)}\n\n${PERMISSION}` : `Copyright (c) ${holder(pkg)}. Used under the ${licence} licence.`)
  }
}
if (missing.length) { console.error(`Not installed, so their notices cannot be read:\n${missing.join('\n')}`); process.exit(1) }

const ofl = fs.readFileSync(path.join(root, 'mobile-native/assets/fonts/OFL.txt'), 'utf8')
add('IBM Plex Sans, IBM Plex Sans Arabic, IBM Plex Mono', 'OFL-1.1', ofl.replace(/^Copyright.*$/m, 'Copyright © 2017 IBM Corp. with Reserved Font Name "Plex"'))
add('Plus Jakarta Sans', 'OFL-1.1', ofl)
add('Switzer', 'ITF Free Font License', 'Copyright (c) Indian Type Foundry. The Switzer typeface is used under the ITF Free Font License.')
add('WebRTC', 'BSD-3-Clause', `Copyright (c) 2011, The WebRTC project authors. All rights reserved.

Redistribution and use in source and binary forms, with or without modification, are permitted provided that the following conditions are met:

  * Redistributions of source code must retain the above copyright notice, this list of conditions and the following disclaimer.
  * Redistributions in binary form must reproduce the above copyright notice, this list of conditions and the following disclaimer in the documentation and/or other materials provided with the distribution.
  * Neither the name of Google nor the names of its contributors may be used to endorse or promote products derived from this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.`)
apacheParts.push('AndroidX, Kotlin, OkHttp, Okio and Google messaging client libraries in the phone apps (their respective authors)')

const line = '-'.repeat(78)
const sections = [...byText.values()].sort((a, b) => [...a.names][0].localeCompare([...b.names][0]))
const out = `THIRD-PARTY NOTICES

Betterway software is the property of Betterway Mortgage Broker L.L.C.
It includes the parts listed below, made by others and used under their own licences.
Those licences apply to those parts only. The authors do not endorse Betterway.

${sections.map(s => `${line}\n${[...s.names].sort().join(', ')}\n${line}\n\n${s.text}\n`).join('\n')}
${line}\nUsed under the Apache License, Version 2.0\n${line}\n\n${apacheParts.sort().join('\n')}\n\n${apache.trim()}\n`
fs.writeFileSync(path.join(root, 'public/legal/notices.txt'), out)
console.log(`public/legal/notices.txt: ${sections.length} notices, ${apacheParts.length} Apache parts, ${Math.round(out.length / 1024)} KB`)
