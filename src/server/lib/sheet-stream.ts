// Reads the rows of a bulk file one at a time, from disk, so the number of rows and columns is not limited by memory:
// CSV and other text files, and Excel (.xlsx / .xlsm). Older Excel and OpenDocument files are read whole.
import fs from 'node:fs'
import zlib from 'node:zlib'
import type { Readable } from 'node:stream'
import { parseDelimited } from '../../shared/mortgage/statement-reader'
import { fileKind } from '../integrations/statement-extract'

export interface SheetRow {
  sheet: string
  /** The row's number in the file, from 1. */
  row: number
  cells: string[]
}

export class UnreadableSheetError extends Error {}

const WHOLE_FILE_LIMIT = 80 * 1024 * 1024

/** A number as people write it: 9.71501234567E11 is the phone number 971501234567. */
const plainNumber = (v: string) => {
  if (!/^-?\d+(\.\d+)?e[+-]?\d+$/i.test(v)) return v
  const n = Number(v)
  return Number.isSafeInteger(n) ? String(n) : v
}

// ---------------------------------------------------------------- text files

function encodingOf(head: Buffer): string {
  if (head[0] === 0xff && head[1] === 0xfe) return 'utf-16le'
  if (head[0] === 0xfe && head[1] === 0xff) return 'utf-16be'
  if (head.subarray(0, 400).filter((b, i) => b === 0 && i % 2 === 1).length > 60) return 'utf-16le'
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(head, { stream: true })
    return 'utf-8'
  } catch {
    // An older encoding: Arabic Windows when its letters stand together, else Western.
    const ar = new TextDecoder('windows-1256').decode(head)
    return (ar.match(/[\u0600-\u06FF]{3,}/g)?.length ?? 0) > 3 ? 'windows-1256' : 'windows-1252'
  }
}

/** The separator most rows agree on: the one that gives the same number of columns, more than one, most often. */
function separatorOf(sample: string): string {
  const lines = sample.split(/\r\n|\n|\r/).filter((l) => l.trim()).slice(0, 300)
  let best = { sep: '\t', score: 0 }
  for (const sep of ['\t', ';', '|', ',']) {
    const rows = parseDelimited(lines.join('\n'), sep)
    const counts = new Map<number, number>()
    for (const r of rows) if (r.length > 1) counts.set(r.length, (counts.get(r.length) ?? 0) + 1)
    const score = Math.max(0, ...counts.values()) / Math.max(1, rows.length)
    if (score > best.score + 0.05) best = { sep, score }
  }
  return best.sep
}

async function* textRows(file: string): AsyncGenerator<SheetRow> {
  const fd = fs.openSync(file, 'r')
  const head = Buffer.alloc(256 * 1024)
  const got = fs.readSync(fd, head, 0, head.length, 0)
  fs.closeSync(fd)
  const encoding = encodingOf(head.subarray(0, got))
  const sample = new TextDecoder(encoding).decode(head.subarray(0, got))
  const named = sample.match(/^\uFEFF?sep=(.)\r?\n/i)
  const sep = named?.[1] ?? separatorOf(got === head.length ? sample.slice(0, sample.lastIndexOf('\n')) : sample)
  const decoder = new TextDecoder(encoding)
  let cells: string[] = []
  let cell = ''
  let quoted = false
  let wasQuote = false
  let rowNo = 0
  let skipLf = false
  const finishRow = (): SheetRow => {
    cells.push(cell)
    cell = ''
    const out = { sheet: '', row: ++rowNo, cells }
    cells = []
    return out
  }
  const feed = function* (text: string): Generator<SheetRow> {
    let from = 0
    for (let i = 0; i < text.length; i++) {
      const ch = text[i]!
      if (skipLf) {
        skipLf = false
        if (ch === '\n') {
          from = i + 1
          continue
        }
      }
      if (quoted) {
        if (ch !== '"') continue
        cell += text.slice(from, i)
        from = i + 1
        quoted = false
        wasQuote = true
        continue
      }
      if (ch === '"') {
        if (wasQuote) {
          // "" inside quotes is one quote.
          cell += '"'
          quoted = true
          from = i + 1
        } else if (!cell && !text.slice(from, i).trim()) {
          quoted = true
          from = i + 1
        }
        wasQuote = false
        continue
      }
      wasQuote = false
      if (ch === sep || ch === '\n' || ch === '\r') {
        cell += text.slice(from, i)
        from = i + 1
        if (ch === sep) {
          cells.push(cell)
          cell = ''
        } else {
          if (ch === '\r') skipLf = true
          yield finishRow()
        }
      }
    }
    cell += text.slice(from)
  }
  let first = true
  for await (const chunk of fs.createReadStream(file, { highWaterMark: 1 << 18 })) {
    let text = decoder.decode(chunk as Buffer, { stream: true })
    if (first) {
      first = false
      text = text.replace(/^\uFEFF/, '')
      if (named) {
        text = text.replace(/^sep=.\r?\n/i, '')
        rowNo = 1
      }
    }
    // A quote left open by mistake would swallow the rest of the file: past this length it is taken as a plain quote.
    if (quoted && cell.length > 1_000_000) quoted = false
    yield* feed(text)
  }
  yield* feed(decoder.decode())
  if (cell || cells.length) yield finishRow()
}

// ---------------------------------------------------------------- Excel (zip of XML)

interface ZipEntry { name: string; method: number; size: number; offset: number }

function zipEntries(file: string): ZipEntry[] {
  const fd = fs.openSync(file, 'r')
  try {
    const size = fs.fstatSync(fd).size
    const tail = Buffer.alloc(Math.min(size, 66_000))
    fs.readSync(fd, tail, 0, tail.length, size - tail.length)
    const end = tail.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6]))
    if (end < 0) throw new UnreadableSheetError('The Excel file is damaged or not complete. Save it again and upload it.')
    let count = tail.readUInt16LE(end + 10)
    let dirSize = tail.readUInt32LE(end + 12)
    let dirAt = tail.readUInt32LE(end + 16)
    const loc = tail.lastIndexOf(Buffer.from([0x50, 0x4b, 6, 7]), end)
    if (loc >= 0) {
      const rec = Buffer.alloc(56)
      fs.readSync(fd, rec, 0, 56, Number(tail.readBigUInt64LE(loc + 8)))
      count = Number(rec.readBigUInt64LE(32))
      dirSize = Number(rec.readBigUInt64LE(40))
      dirAt = Number(rec.readBigUInt64LE(48))
    }
    if (dirSize > 50 * 1024 * 1024) throw new UnreadableSheetError('The Excel file is damaged.')
    const dir = Buffer.alloc(dirSize)
    fs.readSync(fd, dir, 0, dirSize, dirAt)
    const out: ZipEntry[] = []
    let p = 0
    for (let i = 0; i < count && p + 46 <= dir.length && dir.readUInt32LE(p) === 0x02014b50; i++) {
      const nameLen = dir.readUInt16LE(p + 28)
      const extraLen = dir.readUInt16LE(p + 30)
      const e = { name: dir.toString('utf8', p + 46, p + 46 + nameLen), method: dir.readUInt16LE(p + 10), size: dir.readUInt32LE(p + 20), offset: dir.readUInt32LE(p + 42) }
      const plain = dir.readUInt32LE(p + 24)
      // Sizes over 4 GB are in the extra field.
      for (let x = p + 46 + nameLen; x + 4 <= p + 46 + nameLen + extraLen; x += 4 + dir.readUInt16LE(x + 2)) {
        if (dir.readUInt16LE(x) !== 1) continue
        let at = x + 4
        if (plain === 0xffffffff) at += 8
        if (e.size === 0xffffffff) { e.size = Number(dir.readBigUInt64LE(at)); at += 8 }
        if (e.offset === 0xffffffff) e.offset = Number(dir.readBigUInt64LE(at))
      }
      out.push(e)
      p += 46 + nameLen + extraLen + dir.readUInt16LE(p + 32)
    }
    return out
  } finally {
    fs.closeSync(fd)
  }
}

function openEntry(file: string, e: ZipEntry): Readable {
  const fd = fs.openSync(file, 'r')
  const local = Buffer.alloc(30)
  fs.readSync(fd, local, 0, 30, e.offset)
  fs.closeSync(fd)
  const start = e.offset + 30 + local.readUInt16LE(26) + local.readUInt16LE(28)
  const raw = fs.createReadStream(file, { start, end: start + Math.max(0, e.size - 1), highWaterMark: 1 << 18 })
  if (e.method === 0) return raw
  const inflate = zlib.createInflateRaw()
  raw.on('error', (err) => inflate.destroy(err))
  return raw.pipe(inflate)
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
const unescapeXml = (s: string) =>
  s.includes('&') || s.includes('_x')
    ? s
        .replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (m, c: string) => (c[0] === '#' ? String.fromCodePoint(c[1] === 'x' || c[1] === 'X' ? parseInt(c.slice(2), 16) : Number(c.slice(1))) : ENTITIES[c] ?? m))
        .replace(/_x([\da-f]{4})_/gi, (_, h: string) => String.fromCharCode(parseInt(h, 16)))
    : s

/** The text of each complete <tag>…</tag> in the stream, one after another. */
async function* elements(src: Readable, tag: string): AsyncGenerator<string> {
  const decoder = new TextDecoder('utf-8')
  const close = `</${tag}>`
  let buf = ''
  let at = 0
  for await (const chunk of src) {
    buf = buf.slice(at) + decoder.decode(chunk as Buffer, { stream: true })
    at = 0
    for (;;) {
      let open = buf.indexOf(`<${tag}`, at)
      while (open >= 0 && open + tag.length + 1 < buf.length && !/[\s>/]/.test(buf[open + tag.length + 1]!)) open = buf.indexOf(`<${tag}`, open + 1)
      if (open < 0) {
        at = Math.max(at, buf.length - tag.length - 2)
        break
      }
      const gt = buf.indexOf('>', open)
      if (gt < 0) { at = open; break }
      if (buf[gt - 1] === '/') {
        yield buf.slice(open, gt + 1)
        at = gt + 1
        continue
      }
      const end = buf.indexOf(close, gt)
      if (end < 0) { at = open; break }
      yield buf.slice(open, end + close.length)
      at = end + close.length
    }
  }
}

const readAll = async (src: Readable, limit = 20 * 1024 * 1024) => {
  const parts: Buffer[] = []
  let size = 0
  for await (const c of src) {
    size += (c as Buffer).length
    if (size > limit) throw new UnreadableSheetError('The Excel file is damaged.')
    parts.push(c as Buffer)
  }
  return Buffer.concat(parts).toString('utf8')
}

const texts = (xml: string) => {
  let out = ''
  // Furigana (rPh) is not part of the text.
  for (const m of xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '').matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)) out += m[1]
  return unescapeXml(out)
}
const attr = (tag: string, name: string) => tag.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1]

const colOf = (ref: string) => {
  let n = 0
  for (const ch of ref) {
    const c = ch.charCodeAt(0)
    if (c < 65 || c > 90) break
    n = n * 26 + c - 64
  }
  return n - 1
}

const DATE_FORMATS = new Set([14, 15, 16, 17, 22, 27, 28, 29, 30, 31, 36, 45, 46, 47, 50, 57])
function excelDate(serial: number, from1904: boolean): string {
  const d = new Date(Math.round((serial + (from1904 ? 1462 : 0) - 25569) * 86_400_000))
  if (Number.isNaN(d.getTime())) return String(serial)
  const iso = d.toISOString()
  return iso.slice(11, 16) === '00:00' ? iso.slice(0, 10) : `${iso.slice(0, 10)} ${iso.slice(11, 16)}`
}

async function* excelRows(file: string): AsyncGenerator<SheetRow> {
  const entries = zipEntries(file)
  const byName = new Map(entries.map((e) => [e.name.replace(/^\//, '').toLowerCase(), e]))
  const text = async (name: string) => (byName.has(name) ? readAll(openEntry(file, byName.get(name)!)) : '')
  // Some programs put a prefix on every tag: <x:row>.
  const bare = (xml: string) => xml.replace(/<(\/?)\w+:(?=\w)/g, '<$1')
  const workbook = bare(await text('xl/workbook.xml'))
  const rels = new Map([...bare(await text('xl/_rels/workbook.xml.rels')).matchAll(/<Relationship\b[^>]*>/g)].map((m) => [attr(m[0], 'Id'), attr(m[0], 'Target') ?? '']))
  const from1904 = /date1904="(1|true)"/.test(workbook)
  const styles = bare(await text('xl/styles.xml'))
  const custom = new Map([...styles.matchAll(/<numFmt\b[^>]*>/g)].map((m) => [Number(attr(m[0], 'numFmtId')), attr(m[0], 'formatCode') ?? '']))
  const isDate = [...(styles.match(/<cellXfs[\s\S]*?<\/cellXfs>/)?.[0] ?? '').matchAll(/<xf\b[^>]*>/g)].map((m) => {
    const id = Number(attr(m[0], 'numFmtId') ?? 0)
    return DATE_FORMATS.has(id) || /[ymdh]/i.test((custom.get(id) ?? '').replace(/"[^"]*"|\\.|\[[^\]]*\]|&quot;.*?&quot;|general/gi, ''))
  })
  const shared: string[] = []
  const sst = byName.get('xl/sharedstrings.xml')
  if (sst) for await (const si of elements(openEntry(file, sst), 'si')) shared.push(texts(si))

  let sheets = [...workbook.matchAll(/<sheet\b[^>]*>/g)].map((m) => {
    const target = rels.get(m[0].match(/\s\w*:?id="([^"]*)"/i)?.[1]) ?? ''
    return { name: unescapeXml(attr(m[0], 'name') ?? ''), path: (target.startsWith('/') ? target.slice(1) : `xl/${target}`).toLowerCase() }
  })
  sheets = sheets.filter((s) => byName.has(s.path) && s.path.includes('sheet') && !s.path.includes('chartsheet'))
  if (!sheets.length) sheets = [...byName.keys()].filter((k) => /worksheets\/[^/]+\.xml$/.test(k)).map((path) => ({ name: '', path }))
  if (!sheets.length) throw new UnreadableSheetError('There is no sheet in this Excel file.')

  for (const s of sheets) {
    let n = 0
    for await (const xml of elements(openEntry(file, byName.get(s.path)!), 'row')) {
      const r = Number(attr(xml.slice(0, xml.indexOf('>')), 'r'))
      n = Number.isInteger(r) && r > 0 ? r : n + 1
      const cells: string[] = []
      for (const m of xml.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const ref = m[1]!.match(/\sr="([A-Z]+)/)?.[1]
        const col = ref ? colOf(ref) : cells.length
        const inner = m[2]
        let v = ''
        if (inner) {
          const type = m[1]!.match(/\st="(\w+)"/)?.[1]
          const raw = inner.match(/<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/)?.[1] ?? ''
          if (type === 's') v = shared[Number(raw)] ?? ''
          else if (type === 'inlineStr') v = texts(inner)
          else if (type === 'str') v = unescapeXml(raw)
          else if (type === 'b') v = raw === '1' ? 'Yes' : raw === '0' ? 'No' : ''
          else if (type === 'e') v = ''
          else {
            const style = Number(m[1]!.match(/\ss="(\d+)"/)?.[1] ?? -1)
            v = raw !== '' && isDate[style] && Number(raw) > 0 && Number(raw) < 2_958_466 ? excelDate(Number(raw), from1904) : plainNumber(raw)
          }
        }
        while (cells.length < col) cells.push('')
        cells[col] = v
      }
      yield { sheet: s.name, row: n, cells }
    }
  }
}

/** Files with a namespace on every tag, older Excel, OpenDocument, web pages saved as .xls. */
async function* wholeFileRows(file: string): AsyncGenerator<SheetRow> {
  if (fs.statSync(file).size > WHOLE_FILE_LIMIT) throw new UnreadableSheetError('This older kind of spreadsheet is too large to read. Save it as .xlsx or CSV and upload it: those have no size limit.')
  const XLSX = await import('@e965/xlsx')
  let book
  try {
    book = XLSX.read(fs.readFileSync(file), { dense: true, cellDates: false })
  } catch (err) {
    throw new UnreadableSheetError(/password|encrypt/i.test(String(err)) ? 'This file is password protected. Remove the password and upload it again.' : 'This file could not be read. Save it as .xlsx or CSV and upload it again.')
  }
  for (const name of book.SheetNames) {
    const rows = XLSX.utils.sheet_to_json<unknown[]>(book.Sheets[name]!, { header: 1, raw: false, defval: '', blankrows: true, rawNumbers: true })
    for (let i = 0; i < rows.length; i++) yield { sheet: name, row: i + 1, cells: rows[i]!.map((c) => plainNumber(String(c ?? ''))) }
  }
}

export async function* sheetRows(file: string, mime: string, name: string): AsyncGenerator<SheetRow> {
  const fd = fs.openSync(file, 'r')
  const head = Buffer.alloc(4096)
  const got = fs.readSync(fd, head, 0, 4096, 0)
  fs.closeSync(fd)
  const kind = fileKind(head.subarray(0, got), mime, name)
  if (kind === 'text') return yield* textRows(file)
  if (kind === 'zip') {
    const names = zipEntries(file).map((e) => e.name.toLowerCase())
    if (names.some((n) => /xl\/worksheets\/.+\.xml$/.test(n))) {
      let any = false
      for await (const row of excelRows(file)) {
        any = true
        yield row
      }
      if (any) return
    } else if (names.some((n) => n.startsWith('word/'))) throw new UnreadableSheetError('This is a Word document. Copy the table into Excel, or save it as CSV, and upload that.')
    return yield* wholeFileRows(file)
  }
  if (kind === 'ole' || kind === 'html') return yield* wholeFileRows(file)
  throw new UnreadableSheetError('Upload the list as Excel (.xlsx, .xls), CSV or a text file.')
}
