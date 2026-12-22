// Words and their positions out of an uploaded bank statement, whatever the file: a PDF's own text, optical reading
// for scans and photos (each page on its own, so a file that mixes both is read in full), spreadsheets in any format,
// CSV, Word, web pages saved by online banking, and plain text. The words keep their place on the page, so the reader
// (src/shared/mortgage/statement-reader.ts) can tell the columns apart whatever the bank's layout or language.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import type { Canvas, Image } from '@napi-rs/canvas'
import { pageLines, readLayout, splitItem, type DocPage, type Word } from '../../shared/mortgage/statement-layout'
import { gridPage, guessSeparator, parseDelimited, type GridCell } from '../../shared/mortgage/statement-reader'
import { detectLanguage, headingRole, type StatementLanguage } from '../../shared/mortgage/statement-lexicon'

const require = createRequire(import.meta.url)

export type ReadMethod = 'pdf-text' | 'pdf-ocr' | 'pdf-mixed' | 'ocr' | 'spreadsheet' | 'csv' | 'word' | 'web-page' | 'text'

export interface ExtractedStatement {
  pages: DocPage[]
  /** The text as laid out, page by page (pages separated by a form feed). Empty layout means the text is all there is. */
  text: string
  method: ReadMethod
  pageCount: number
  /** Pages read optically, and how sure the reader was (0–100). */
  ocrPages: number
  confidence: number | null
  warnings: string[]
}

export interface ExtractOptions {
  password?: string
  /** The language the analyst chose; found from the document when not given. */
  language?: StatementLanguage
  onProgress?: (done: number, total: number, stage: string) => void
}

/** The file needs a password (or the one given is wrong). */
export class StatementPasswordError extends Error {
  constructor(public wrong: boolean) {
    super(wrong ? 'The password does not open this file.' : 'This file is password protected.')
  }
}
/** The file cannot be read at all; it is still kept. */
export class StatementUnreadableError extends Error {}

const breathe = () => new Promise<void>((r) => setImmediate(r))

// ---------------------------------------------------------------- optical reading

/** The trained data for each language. Figures are always read with the English one, which reads digits best. */
const TESS: Record<StatementLanguage, string> = {
  en: 'eng', ar: 'ara', fa: 'fas', ur: 'urd', fr: 'fra', es: 'spa', pt: 'por', de: 'deu', it: 'ita', tr: 'tur', ru: 'rus', hi: 'hin', bn: 'ben', ta: 'tam', ml: 'mal', zh: 'chi_sim',
}
/** Scripts tried when the English reading is unsure of the words, each with the letters it should produce. */
const OTHER_SCRIPTS: Array<[string, RegExp]> = [
  ['ara', /[\u0600-\u06FF]/g], ['rus', /[\u0400-\u04FF]/g], ['hin', /[\u0900-\u097F]/g], ['chi_sim', /[\u4E00-\u9FFF]/g], ['ben', /[\u0980-\u09FF]/g], ['tam', /[\u0B80-\u0BFF]/g], ['mal', /[\u0D00-\u0D7F]/g],
]
const ALL_CODES = Object.values(TESS)

let langDir: string | null = null
/** tesseract.js reads every language from one folder: the bundled data is put side by side. */
function ocrLangDir(): string {
  if (langDir && ALL_CODES.every((c) => fs.existsSync(path.join(langDir!, `${c}.traineddata.gz`)))) return langDir
  const dir = path.join(os.tmpdir(), 'bw-tessdata')
  fs.mkdirSync(dir, { recursive: true })
  for (const code of ALL_CODES) {
    const src = path.join(require(`@tesseract.js-data/${code}`).langPath as string, `${code}.traineddata.gz`)
    const dst = path.join(dir, `${code}.traineddata.gz`)
    if (fs.existsSync(dst) && fs.statSync(dst).size === fs.statSync(src).size) continue
    // Written beside and renamed: another process may be reading it.
    const tmp = `${dst}.${process.pid}`
    fs.copyFileSync(src, tmp)
    fs.renameSync(tmp, dst)
  }
  langDir = dir
  return dir
}

type Tess = Awaited<ReturnType<(typeof import('tesseract.js'))['createWorker']>>
interface OcrWord extends Word {
  conf: number
}
interface OcrPage {
  words: OcrWord[]
  confidence: number
  /** How sure it was of the words made of letters, those it was too unsure of to keep included. */
  letters: number
}
const PAGE_TIMEOUT_MS = 240_000

/** One optical reader, kept for the pages of one file. */
class Ocr {
  private worker: Tess | null = null
  private code = ''
  private psm = ''

  private async ready(code: string): Promise<Tess> {
    if (!this.worker) {
      const { createWorker } = await import('tesseract.js')
      this.worker = await createWorker(code, 1, { langPath: ocrLangDir(), gzip: true, cachePath: path.join(os.tmpdir(), 'bw-tess-cache'), cacheMethod: 'none', errorHandler: () => {} })
      this.psm = ''
    } else if (code !== this.code) {
      await this.worker.reinitialize(code, 1)
      this.psm = ''
    }
    this.code = code
    return this.worker
  }

  async read(img: Buffer, code: string, psm: '3' | '4' | '6' | '11'): Promise<OcrPage> {
    const worker = await this.ready(code)
    if (psm !== this.psm) {
      await worker.setParameters({ tessedit_pageseg_mode: psm as never, preserve_interword_spaces: '1', user_defined_dpi: '300' })
      this.psm = psm
    }
    let timer: NodeJS.Timeout | undefined
    const res = await Promise.race([
      worker.recognize(img, {}, { blocks: true, text: false }),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('This page took too long to read')), PAGE_TIMEOUT_MS)
      }),
    ])
      .catch(async (err) => {
        // The reader is stuck or gone: the next page gets a new one.
        const old = this.worker
        this.worker = null
        await old?.terminate().catch(() => {})
        throw err
      })
      .finally(() => clearTimeout(timer))
    const words: OcrWord[] = []
    let sum = 0
    let n = 0
    let ls = 0
    let ln = 0
    for (const b of res.data.blocks ?? [])
      for (const p of b.paragraphs)
        for (const l of p.lines)
          for (const w of l.words) {
            // Table lines come back as bars and dashes around the words.
            const text = w.text.replace(/^[|_[\]{}¦~]+|[|_[\]{}¦~]+$/g, '').trim()
            if (/^\P{N}{2,}$/u.test(text)) {
              ls += w.confidence * text.length
              ln += text.length
            }
            if (!text || (w.confidence < 25 && !/\d/.test(text)) || /^[-—–=.·•:;,'"`]+$/.test(text)) continue
            words.push({ text, x0: w.bbox.x0, x1: w.bbox.x1, y0: w.bbox.y0, y1: w.bbox.y1, conf: w.confidence })
            sum += w.confidence * text.length
            n += text.length
          }
    return { words, confidence: n ? sum / n : 0, letters: ln ? ls / ln : 100 }
  }

  async close() {
    await this.worker?.terminate().catch(() => {})
    this.worker = null
  }
}

/** Only one file is read optically at a time: it is heavy on memory and processor. */
let ocrQueue: Promise<unknown> = Promise.resolve()
function inOcrQueue<T>(fn: () => Promise<T>): Promise<T> {
  const run = ocrQueue.then(fn, fn)
  ocrQueue = run.catch(() => {})
  return run
}

type MakeCanvas = (w: number, h: number) => Canvas

/** Which spots are ink: each against the average around it, so a shadow across a photo does not swallow the text. */
function inkOf(canvas: Canvas): Uint8Array {
  const { width: w, height: h } = canvas
  const src = canvas.getContext('2d').getImageData(0, 0, w, h).data
  const gray = new Uint8Array(w * h)
  for (let i = 0, j = 0; i < gray.length; i++, j += 4) gray[i] = (src[j]! * 77 + src[j + 1]! * 150 + src[j + 2]! * 29) >> 8
  const step = 32
  const gw = Math.ceil(w / step)
  const gh = Math.ceil(h / step)
  const mean = new Float32Array(gw * gh)
  for (let gy = 0; gy < gh; gy++)
    for (let gx = 0; gx < gw; gx++) {
      let s = 0
      let n = 0
      for (let y = Math.max(0, gy * step - step); y < Math.min(h, gy * step + 2 * step); y += 3)
        for (let x = Math.max(0, gx * step - step); x < Math.min(w, gx * step + 2 * step); x += 3) {
          s += gray[y * w + x]!
          n++
        }
      mean[gy * gw + gx] = s / n
    }
  const ink = new Uint8Array(w * h)
  for (let y = 0; y < h; y++) {
    const gy = (y / step) | 0
    for (let x = 0; x < w; x++) ink[y * w + x] = gray[y * w + x]! < mean[gy * gw + ((x / step) | 0)]! * 0.85 ? 1 : 0
  }
  return ink
}

/** How far the page is tilted, in degrees: the angle at which its lines of text stand out most. */
function tiltOf(ink: Uint8Array, w: number, h: number): number {
  const xs: number[] = []
  const ys: number[] = []
  const every = Math.max(1, Math.floor(Math.sqrt((w * h) / 700_000)))
  for (let y = 0; y < h; y += every) for (let x = 0; x < w; x += every) if (ink[y * w + x]) {
    xs.push(x)
    // Spread within the sampling step, or the sampling itself would favour no tilt.
    ys.push(y + ((x * 7 + y * 13) % 11) * (every / 11))
  }
  if (xs.length < 500) return 0
  const bin = Math.max(2, h / 900)
  const score = (deg: number) => {
    const t = Math.tan((deg * Math.PI) / 180)
    const rows = new Float64Array(Math.ceil((h + 2 * w * 0.2) / bin) + 2)
    const off = w * 0.2
    for (let i = 0; i < xs.length; i++) rows[Math.max(0, Math.min(rows.length - 1, ((ys[i]! - xs[i]! * t + off) / bin) | 0))]! += 1
    let s = 0
    for (let i = 1; i < rows.length; i++) s += (rows[i]! - rows[i - 1]!) ** 2
    return s
  }
  let best = 0
  let top = score(0) * 1.05
  const tryAt = (d: number) => {
    const v = score(d)
    if (v > top) {
      top = v
      best = d
    }
  }
  for (let d = -8; d <= 8; d += 0.5) if (d) tryAt(d)
  const around = best
  for (let d = around - 0.4; d <= around + 0.41; d += 0.1) tryAt(d)
  return Math.abs(best) < 0.15 ? 0 : best
}

function turned(canvas: Canvas, deg: number, createCanvas: MakeCanvas): Canvas {
  const quarter = Math.abs(deg) === 90 || deg === 270
  const out = createCanvas(quarter ? canvas.height : canvas.width, quarter ? canvas.width : canvas.height)
  const ctx = out.getContext('2d')
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, out.width, out.height)
  ctx.translate(out.width / 2, out.height / 2)
  ctx.rotate((deg * Math.PI) / 180)
  ctx.drawImage(canvas, -canvas.width / 2, -canvas.height / 2)
  return out
}

/** Black text on white, without the ruled lines of a table (they join the figures next to them). */
function cleaned(ink: Uint8Array, w: number, h: number, createCanvas: MakeCanvas): Canvas {
  const wipe = (len: number, limit: number, at: (i: number) => number) => {
    for (let i = 0; i < len; ) {
      if (!ink[at(i)]) {
        i++
        continue
      }
      let j = i
      while (j < len && ink[at(j)]) j++
      if (j - i > limit) for (let k = i; k < j; k++) ink[at(k)] = 2
      i = j
    }
  }
  for (let y = 0; y < h; y++) wipe(w, Math.max(90, w * 0.05), (x) => y * w + x)
  for (let x = 0; x < w; x++) wipe(h, Math.max(90, h * 0.03), (y) => y * w + x)
  // What is left of broken lines, specks, and the dark edges of a photo: anything not shaped like a letter.
  const stack = new Int32Array(w * h)
  const members: number[] = []
  const unit = Math.max(1, w / 1800)
  for (let start = 0; start < ink.length; start++) {
    if (ink[start] !== 1) continue
    let top = 0
    let [x0, x1, y0, y1] = [w, 0, h, 0]
    members.length = 0
    stack[top++] = start
    ink[start] = 3
    while (top) {
      const i = stack[--top]!
      members.push(i)
      const x = i % w
      const y = (i / w) | 0
      if (x < x0) x0 = x
      if (x > x1) x1 = x
      if (y < y0) y0 = y
      if (y > y1) y1 = y
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const [nx, ny] = [x + dx, y + dy]
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue
          const k = ny * w + nx
          if (ink[k] === 1) {
            ink[k] = 3
            stack[top++] = k
          }
        }
    }
    const [cw, ch] = [x1 - x0 + 1, y1 - y0 + 1]
    const dash = ch <= 4 * unit && cw >= 16 * unit
    const bar = cw <= 3 * unit && ch >= 8 * unit
    const speck = members.length < 5 * unit * unit
    const block = ch > 160 * unit || cw > 700 * unit || (members.length > cw * ch * 0.85 && cw > 14 * unit && ch > 14 * unit)
    if (dash || bar || speck || block) for (const i of members) ink[i] = 2
  }
  const out = createCanvas(w, h)
  const ctx = out.getContext('2d')
  const img = ctx.createImageData(w, h)
  for (let i = 0, j = 0; i < ink.length; i++, j += 4) {
    img.data[j] = img.data[j + 1] = img.data[j + 2] = ink[i] === 3 ? 0 : 255
    img.data[j + 3] = 255
  }
  ctx.putImageData(img, 0, 0)
  return out
}

const png = (c: Canvas) => c.toBuffer('image/png')
const digitsIn = (words: Word[]) => words.reduce((s, w) => s + (w.text.match(/\d/g)?.length ?? 0), 0)

/** How well a page reads as a statement: lines its own running balance confirms count most. */
function quality(words: Word[], confidence: number, n: number, w: number, h: number) {
  const res = readLayout([{ n, width: w, height: h, words, ocr: true }])
  return { lines: res.lines.length, verified: res.verified, checkable: res.checkable, unread: res.unread.length, score: res.verified * 3 + res.lines.length + confidence / 100 }
}

interface OcrState {
  ocr: Ocr
  /** The words' language, found on the first page with text and used for the rest. Null until known. */
  code: string | null
  chosen?: StatementLanguage
}

const isFigure = (t: string) => {
  const digits = t.match(/\d/g)?.length ?? 0
  return digits > 0 && digits * 2 >= t.length - 2
}
const overlaps = (a: Word, b: Word) => {
  const x = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)
  const y = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0)
  return x > 0.4 * Math.min(a.x1 - a.x0, b.x1 - b.x0) && y > 0.4 * Math.min(a.y1 - a.y0, b.y1 - b.y0)
}

/** Figures from the English reading, words from the language's own; where both saw a word, the surer one. */
function combine(eng: OcrPage, own: OcrPage): OcrPage {
  const bands = new Map<number, OcrWord[]>()
  for (const w of eng.words) for (let b = Math.floor(w.y0 / 64); b <= Math.floor(w.y1 / 64); b++) bands.set(b, [...(bands.get(b) ?? []), w])
  const near = (w: Word) => [...new Set([Math.floor(w.y0 / 64), Math.floor(w.y1 / 64)].flatMap((b) => bands.get(b) ?? []))].filter((e) => overlaps(e, w))
  const drop = new Set<OcrWord>()
  const words: OcrWord[] = []
  for (const w of own.words) {
    const hit = near(w)
    const figure = hit.some((e) => isFigure(e.text) && e.conf > 40 && (isFigure(w.text) || e.conf > w.conf))
    if (figure || (hit.length && hit.every((e) => e.conf >= 88 && e.conf > w.conf + 3))) continue
    hit.forEach((e) => drop.add(e))
    words.push(w)
  }
  // English words the other reading did not see are kept when they are sure.
  words.push(...eng.words.filter((e) => !drop.has(e) && (isFigure(e.text) || e.conf >= 75)))
  return { words, confidence: words.length ? words.reduce((t, w) => t + w.conf, 0) / words.length : 0, letters: own.letters }
}

async function readImage(st: OcrState, canvas: Canvas, n: number, createCanvas: MakeCanvas): Promise<{ page: DocPage; confidence: number }> {
  /** The page straightened, as it is and cleaned. */
  const straight = (c: Canvas) => {
    let ink = inkOf(c)
    const tilt = tiltOf(ink, c.width, c.height)
    let plain = c
    if (tilt) {
      plain = turned(c, -tilt, createCanvas)
      ink = inkOf(plain)
    }
    return { plain, clean: cleaned(ink, plain.width, plain.height, createCanvas) }
  }
  let img = straight(canvas)
  let eng = await st.ocr.read(png(img.clean), 'eng', '4')

  // Upside down or sideways: turned until it reads.
  if (eng.confidence < 60) {
    for (const deg of [90, 270, 180]) {
      const other = straight(turned(canvas, deg, createCanvas))
      const got = await st.ocr.read(png(other.clean), 'eng', '4').catch(() => null)
      if (got && got.words.length > 8 && got.confidence > eng.confidence + 15) {
        eng = got
        img = other
        if (got.confidence > 75) break
      }
    }
  }

  let own: OcrPage | null = null
  let code = st.chosen ? TESS[st.chosen] : st.code
  if (!st.chosen && (code == null || code === 'eng') && eng.words.length > 8) {
    if (eng.letters < 80) {
      // The words are not in English letters: the script that reads them best. Known once, except on later pages of
      // an English statement, where only Arabic is looked for.
      let top = eng.letters + 5
      for (const [c, script] of code === 'eng' ? OTHER_SCRIPTS.slice(0, 1) : OTHER_SCRIPTS) {
        const got = await st.ocr.read(png(img.clean), c, '4').catch(() => null)
        if (!got) continue
        const all = got.words.filter((w) => !isFigure(w.text)).map((w) => w.text).join('')
        const mine = (all.match(script) ?? []).length
        if (mine < 12 || mine < (all.match(/\p{L}/gu) ?? []).length * 0.3 || got.letters <= top) continue
        top = got.letters
        code = c
        own = got
        if (top > 88) break
      }
      if (code === 'ara' && own) {
        const lang = detectLanguage(own.words.map((w) => w.text).join(' '))
        if (lang === 'fa' || lang === 'ur') {
          code = TESS[lang]
          own = null
        }
      }
    } else {
      const lang = detectLanguage(eng.words.map((w) => w.text).join(' '))
      if (lang !== 'en') code = TESS[lang]
    }
    code ??= 'eng'
    st.code ??= code
  }
  if (code && code !== 'eng') own ??= await st.ocr.read(png(img.clean), code, '4').catch(() => null)

  const [w, h] = [img.plain.width, img.plain.height]
  let best = eng
  let q = quality(eng.words, eng.confidence, n, w, h)
  const consider = (got: OcrPage) => {
    const gq = quality(got.words, got.confidence, n, w, h)
    if (gq.score > q.score) {
      best = got
      q = gq
    }
  }
  if (own) {
    // The combined reading is taken unless another one adds up better.
    best = combine(eng, own)
    q = quality(best.words, best.confidence, n, w, h)
    q.score += 1
    consider(own)
  }
  // The bank's own arithmetic says whether the page was read right: when it does not add up, it is read again as it
  // is and with the page split differently, and the reading that adds up best is kept.
  const good = () => q.lines > 0 && q.verified >= Math.max(1, q.checkable * 0.97) && q.checkable >= q.lines - 2 && !q.unread
  if (!good() && digitsIn(best.words) >= 12) {
    for (const [src, psm] of [['plain', '4'], ['clean', '6'], ['clean', '11']] as const) {
      const got = await st.ocr.read(png(img[src]), 'eng', psm).catch(() => null)
      if (got) consider(own ? combine(got, own) : got)
      if (good()) break
      await breathe()
    }
  }
  return { page: { n, width: w, height: h, words: best.words.map(({ conf: _conf, ...word }) => word), ocr: true }, confidence: best.confidence }
}

const MAX_PIXELS = 14_000_000

/** Draws a photo at a size the reader works well with: large ones reduced, small ones enlarged. */
function sized(img: Image | Canvas, createCanvas: MakeCanvas): Canvas {
  const long = Math.max(img.width, img.height)
  let k = long < 2200 ? Math.min(3, 2600 / long) : 1
  if (img.width * img.height * k * k > MAX_PIXELS) k = Math.sqrt(MAX_PIXELS / (img.width * img.height))
  const c = createCanvas(Math.max(1, Math.round(img.width * k)), Math.max(1, Math.round(img.height * k)))
  const ctx = c.getContext('2d')
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, c.width, c.height)
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(img, 0, 0, c.width, c.height)
  return c
}

// ---------------------------------------------------------------- PDF

const GARBLED = /[\uE000-\uF8FF\uFFFD\u0000-\u0008\u000E-\u001F]/g

/** Some PDFs hold Arabic letters in printed (reversed) order: turned back so the words read. */
function fixVisualArabic(words: Word[]): Word[] {
  let reversed = 0
  let normal = 0
  for (const w of words) {
    if (!/^[\u0600-\u06FF]{3,}$/.test(w.text)) continue
    if (/^ال/.test(w.text) || /[ةى]$/.test(w.text)) normal++
    if (/لا$/.test(w.text) || /^[ةى]/.test(w.text)) reversed++
  }
  if (reversed < 3 || reversed <= normal * 2) return words
  return words.map((w) => (/[\u0600-\u06FF]/.test(w.text) && !/\d/.test(w.text) ? { ...w, text: [...w.text].reverse().join('') } : w))
}

async function extractPdf(file: string, size: number, opts: ExtractOptions): Promise<ExtractedStatement> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const root = path.dirname(require.resolve('pdfjs-dist/package.json'))
  const assets = { cMapUrl: `${root}/cmaps/`, cMapPacked: true, standardFontDataUrl: `${root}/standard_fonts/`, wasmUrl: `${root}/wasm/`, iccUrl: `${root}/iccs/` }
  const fd = fs.openSync(file, 'r')
  // Read from disk in pieces: a scan of hundreds of megabytes is never held in memory whole.
  const readAt = (begin: number, end: number) => {
    const b = new Uint8Array(end - begin)
    fs.readSync(fd, b, 0, b.length, begin)
    return b
  }
  const range = new pdfjs.PDFDataRangeTransport(size, readAt(0, Math.min(size, 65_536)))
  range.requestDataRange = (begin: number, end: number) => {
    setImmediate(() => range.onDataRange(begin, readAt(begin, end)))
  }
  const task = pdfjs.getDocument({ range, ...assets, password: opts.password, disableAutoFetch: true, disableStream: true, rangeChunkSize: 262_144, useSystemFonts: false, isEvalSupported: false, verbosity: 0 })
  let ocr: Ocr | null = null
  try {
    let doc
    try {
      doc = await task.promise
    } catch (err) {
      const e = err as { name?: string; code?: number; message?: string }
      if (e.name === 'PasswordException') throw new StatementPasswordError(e.code === 2)
      throw new StatementUnreadableError(`This PDF is damaged and cannot be opened (${e.message ?? 'unknown error'}).`)
    }
    const { createCanvas } = await import('@napi-rs/canvas')
    const pages: DocPage[] = []
    const warnings: string[] = []
    const needOcr: number[] = []
    for (let p = 1; p <= doc.numPages; p++) {
      const page = await doc.getPage(p)
      const viewport = page.getViewport({ scale: 1 })
      const content = await page.getTextContent()
      let words: Word[] = []
      for (const it of content.items) {
        if (!('str' in it) || !it.str.trim()) continue
        const [, , c, d, x, y] = pdfjs.Util.transform(viewport.transform, it.transform) as number[]
        const h = Math.hypot(c!, d!) || it.height || 8
        words.push(...splitItem(it.str, x!, x! + it.width, y! - h, y!))
      }
      words = fixVisualArabic(joinPieces(words))
      const text = words.map((w) => w.text).join('')
      const garbled = (text.match(GARBLED) ?? []).length > text.length * 0.05 || /\(cid:\d+\)/.test(text)
      pages.push({ n: p, width: viewport.width, height: viewport.height, words })
      // A page of figures has plenty of digits; a page of conditions has words but few figures and is left as it is.
      if (garbled || (digitsIn(words) < 12 && text.length < 200)) needOcr.push(p)
      page.cleanup()
      if (p % 10 === 0) {
        opts.onProgress?.(p, doc.numPages, 'Reading pages')
        await breathe()
      }
    }

    let confidence: number | null = null
    if (needOcr.length) {
      const ocrPages = needOcr
      confidence = await inOcrQueue(async () => {
        ocr = new Ocr()
        const st: OcrState = { ocr, code: null, chosen: opts.language }
        let sum = 0
        let n = 0
        for (const [i, p] of ocrPages.entries()) {
          opts.onProgress?.(i, ocrPages.length, 'Reading scanned pages')
          const page = await doc.getPage(p)
          const base = page.getViewport({ scale: 1 })
          const scale = Math.min(300 / 72, Math.sqrt(MAX_PIXELS / (base.width * base.height)))
          const viewport = page.getViewport({ scale })
          const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height))
          const ctx = canvas.getContext('2d')
          ctx.fillStyle = '#ffffff'
          ctx.fillRect(0, 0, canvas.width, canvas.height)
          try {
            await page.render({ canvasContext: ctx as unknown as CanvasRenderingContext2D, viewport, canvas: canvas as unknown as HTMLCanvasElement }).promise
            if (isBlank(canvas)) continue
            const got = await readImage(st, canvas, p, createCanvas)
            pages[p - 1] = got.page
            sum += got.confidence
            n += 1
          } catch (err) {
            warnings.push(`Page ${p} could not be read (${err instanceof Error ? err.message : String(err)}): check it against the original.`)
          } finally {
            page.cleanup()
          }
          await breathe()
        }
        opts.onProgress?.(ocrPages.length, ocrPages.length, 'Reading scanned pages')
        return n ? sum / n : 0
      })
    }
    const read = pages.filter((p) => p.ocr).length
    return finish(pages, read === 0 ? 'pdf-text' : read >= pages.filter((p) => p.words.length).length ? 'pdf-ocr' : 'pdf-mixed', confidence, warnings)
  } finally {
    await (ocr as Ocr | null)?.close()
    await task.destroy().catch(() => {})
    fs.closeSync(fd)
  }
}

/** Letters or digits a PDF places one by one are joined back into words. */
function joinPieces(words: Word[]): Word[] {
  if (words.length < 40) return words
  const single = words.filter((w) => w.text.length === 1).length
  if (single < words.length * 0.5) return words
  const sorted = [...words].sort((a, b) => Math.round(a.y1) - Math.round(b.y1) || a.x0 - b.x0)
  const out: Word[] = []
  for (const w of sorted) {
    const p = out[out.length - 1]
    const h = w.y1 - w.y0
    if (p && Math.abs(p.y1 - w.y1) < h * 0.3 && w.x0 - p.x1 < h * 0.16 && w.x0 >= p.x0) {
      p.text += w.text
      p.x1 = Math.max(p.x1, w.x1)
    } else out.push({ ...w })
  }
  return out
}

function isBlank(canvas: Canvas): boolean {
  const { width: w, height: h } = canvas
  const d = canvas.getContext('2d').getImageData(0, 0, w, h).data
  let dark = 0
  for (let i = 0; i < d.length; i += 4 * 7) if (d[i]! < 190 || d[i + 1]! < 190 || d[i + 2]! < 190) dark++
  return dark < (w * h) / 7 / 5000
}

function finish(pages: DocPage[], method: ReadMethod, confidence: number | null, warnings: string[]): ExtractedStatement {
  return {
    pages,
    text: pages.map((p) => pageLines(p).join('\n')).join('\f'),
    method,
    pageCount: pages.length,
    ocrPages: pages.filter((p) => p.ocr).length,
    confidence: confidence == null ? null : Math.round(confidence),
    warnings,
  }
}

// ---------------------------------------------------------------- photos

async function extractImages(buf: Buffer, kind: string, opts: ExtractOptions): Promise<ExtractedStatement> {
  const { createCanvas, loadImage } = await import('@napi-rs/canvas')
  const images: Array<() => Promise<Image | Canvas>> = []
  try {
    if (kind === 'tiff') {
      const mod = (await import('utif2')) as unknown as { default?: typeof import('utif2') } & typeof import('utif2')
      const utif = mod.default ?? mod
      const ifds = utif.decode(buf)
      for (const ifd of ifds) {
        images.push(async () => {
          utif.decodeImage(buf, ifd)
          const rgba = utif.toRGBA8(ifd)
          const c = createCanvas(ifd.width, ifd.height)
          const ctx = c.getContext('2d')
          const d = ctx.createImageData(ifd.width, ifd.height)
          d.data.set(rgba)
          ctx.putImageData(d, 0, 0)
          return c
        })
      }
    } else if (kind === 'heic') {
      // @ts-expect-error the package has no type declarations
      const convert = (await import('heic-convert')).default as (o: { buffer: Uint8Array; format: 'JPEG'; quality: number }) => Promise<ArrayBuffer>
      images.push(async () => loadImage(Buffer.from(await convert({ buffer: new Uint8Array(buf), format: 'JPEG', quality: 0.95 }))))
    } else images.push(() => loadImage(buf))
    if (!images.length) throw new Error('no picture in the file')
  } catch (err) {
    throw new StatementUnreadableError(`This picture is damaged and cannot be opened (${err instanceof Error ? err.message : String(err)}).`)
  }
  return inOcrQueue(async () => {
    const ocr = new Ocr()
    const st: OcrState = { ocr, code: null, chosen: opts.language }
    const pages: DocPage[] = []
    const warnings: string[] = []
    let sum = 0
    let failed = ''
    try {
      for (const [i, open] of images.entries()) {
        opts.onProgress?.(i, images.length, 'Reading the picture')
        try {
          const got = await readImage(st, sized(await open(), createCanvas), i + 1, createCanvas)
          pages.push(got.page)
          sum += got.confidence
        } catch (err) {
          failed = err instanceof Error ? err.message : String(err)
          warnings.push(`Picture ${i + 1} could not be read (${failed}).`)
        }
      }
      if (!pages.length) throw new StatementUnreadableError(`This picture is damaged and cannot be opened (${failed}).`)
      return finish(pages, 'ocr', sum / pages.length, warnings)
    } finally {
      await ocr.close()
    }
  })
}

// ---------------------------------------------------------------- spreadsheets, text, Word, web pages

async function extractSheet(buf: Buffer, opts: ExtractOptions): Promise<ExtractedStatement> {
  const XLSX = await import('@e965/xlsx')
  let book
  try {
    book = XLSX.read(buf, { type: 'buffer', cellNF: true, cellText: true, password: opts.password, dense: true })
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    if (/password|encrypt/i.test(msg)) throw new StatementPasswordError(!!opts.password)
    throw new StatementUnreadableError(`This spreadsheet cannot be opened (${msg}).`)
  }
  const pages: DocPage[] = []
  for (const name of book.SheetNames) {
    const data = (book.Sheets[name] as unknown as { '!data'?: Array<Array<{ t: string; v?: unknown; w?: string; z?: string } | undefined> | undefined> })['!data'] ?? []
    const rows: Array<Array<GridCell | null>> = []
    for (const line of data) {
      const row: Array<GridCell | null> = []
      for (let i = 0; i < (line?.length ?? 0); i++) {
        const c = line![i]
        if (!c || c.v == null || c.t === 'z' || c.t === 'e') {
          row.push(null)
          continue
        }
        const text = String(c.w ?? c.v)
        if (c.t === 'n' && c.z && XLSX.SSF.is_date(String(c.z)) && Number(c.v) > 20_000) {
          const d = XLSX.SSF.parse_date_code(Number(c.v)) as { y: number; m: number; d: number }
          row.push({ text, iso: `${d.y}-${String(d.m).padStart(2, '0')}-${String(d.d).padStart(2, '0')}` })
        } else if (c.t === 'n' && Number.isFinite(Number(c.v))) {
          // Account and reference numbers stored as numbers are not amounts.
          const v = Number(c.v)
          row.push(Number.isInteger(v) && Math.abs(v) >= 1e11 ? { text } : { text, num: v })
        } else row.push({ text })
      }
      rows.push(row)
    }
    if (rows.some((r) => r.some(Boolean))) pages.push(gridPage(rows, pages.length + 1))
  }
  if (!pages.length) throw new StatementUnreadableError('This spreadsheet is empty.')
  return finish(pages, 'spreadsheet', null, [])
}

/** Text in whatever encoding the bank's system wrote it: the one whose words we know best. */
export function decodeText(buf: Buffer): string {
  if (buf[0] === 0xff && buf[1] === 0xfe) return new TextDecoder('utf-16le').decode(buf)
  if (buf[0] === 0xfe && buf[1] === 0xff) return new TextDecoder('utf-16be').decode(buf)
  const zeros = buf.subarray(0, 400).filter((b, i) => b === 0 && i % 2 === 1).length
  if (zeros > 60) return new TextDecoder('utf-16le').decode(buf)
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf)
  } catch {
    /* an older encoding */
  }
  let best = { text: '', score: -1 }
  for (const enc of ['windows-1252', 'windows-1256', 'windows-1251', 'windows-1254', 'gb18030']) {
    const text = new TextDecoder(enc).decode(buf)
    const cells = text.slice(0, 20_000).split(/[\t;,|\n\r]+|\s{2,}/)
    const heads = new Set(cells.map((c) => headingRole(c)).filter(Boolean)).size
    const odd = (text.slice(0, 20_000).match(/[\u0080-\u009f\uFFFD¤¦§¨©ª«¬®¯±²³µ¶·¸¹»¼½¾×÷]/g) ?? []).length
    const lang = detectLanguage(text)
    const score = heads * 10 + (lang !== 'en' ? 3 : 0) - odd / 20 + (enc === 'windows-1252' ? 1 : 0)
    if (score > best.score || !best.text) best = { text, score }
  }
  return best.text
}

function extractText(raw: string, method: ReadMethod = 'text'): ExtractedStatement {
  const sep = guessSeparator(raw)
  if (sep) {
    const page = gridPage(parseDelimited(raw, sep))
    return { ...finish([page], method === 'text' ? 'csv' : method, null, []), text: raw }
  }
  // The reader tries the text by position and by amount order, so no page is built here.
  return { pages: [], text: raw, method, pageCount: 1, ocrPages: 0, confidence: null, warnings: [] }
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', euro: '€', pound: '£' }
const unescape = (s: string) =>
  s.replace(/&(#x?[\da-f]+|\w+);/gi, (m, e: string) => (e[0] === '#' ? String.fromCodePoint(Math.min(0x10ffff, parseInt(e.slice(e[1]?.toLowerCase() === 'x' ? 2 : 1), e[1]?.toLowerCase() === 'x' ? 16 : 10) || 32)) : (ENTITIES[e.toLowerCase()] ?? m)))

/** Tables of a saved web page (many banks' "Excel" downloads are one), and the text around them. */
function extractHtml(html: string): ExtractedStatement {
  const clean = html.replace(/<(script|style|head)\b[\s\S]*?<\/\1>/gi, ' ').replace(/<!--[\s\S]*?-->/g, ' ')
  const rows: string[][] = []
  const text = (s: string) => unescape(s.replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim()
  let at = 0
  const loose = (s: string) => {
    for (const line of s.split(/<\/(?:p|div|h\d|li)>|<br\s*\/?>/i)) {
      const t = text(line)
      if (t) rows.push([t])
    }
  }
  const re = /<tr\b[^>]*>([\s\S]*?)(?=<\/tr>|<tr\b|<\/table>|$)/gi
  let m: RegExpExecArray | null
  while ((m = re.exec(clean))) {
    loose(clean.slice(at, m.index))
    at = m.index + m[0].length
    const row: string[] = []
    for (const c of m[1]!.matchAll(/<t[dh]\b([^>]*)>([\s\S]*?)(?=<\/t[dh]>|<t[dh]\b|$)/gi)) {
      row.push(text(c[2]!))
      for (let k = Math.min(20, Number(/colspan\s*=\s*["']?(\d+)/i.exec(c[1]!)?.[1] ?? 1)); k > 1; k--) row.push('')
    }
    if (row.some(Boolean)) rows.push(row)
  }
  loose(clean.slice(at))
  return finish([gridPage(rows)], 'web-page', null, [])
}

async function extractDocx(buf: Buffer, opts: ExtractOptions): Promise<ExtractedStatement> {
  const JSZip = (await import('jszip')).default
  const zip = await JSZip.loadAsync(buf)
  const xml = await zip.file('word/document.xml')?.async('string')
  if (!xml) throw new StatementUnreadableError('This Word file has no text.')
  const text = (s: string) => unescape([...s.matchAll(/<w:t\b[^>]*>([\s\S]*?)<\/w:t>|<w:tab\/>|<w:br\/>/g)].map((m) => (m[1] != null ? m[1] : ' ')).join('')).trim()
  const rows: string[][] = []
  const re = /<w:tr\b[\s\S]*?<\/w:tr>|<w:p\b[\s\S]*?<\/w:p>/g
  let m: RegExpExecArray | null
  while ((m = re.exec(xml))) {
    if (m[0].startsWith('<w:tr')) rows.push([...m[0].matchAll(/<w:tc\b[\s\S]*?<\/w:tc>/g)].map((c) => text(c[0].replace(/<\/w:p>/g, '<w:tab/>'))))
    else {
      const parts = m[0].split('<w:tab/>').map(text)
      if (parts.some(Boolean)) rows.push(parts)
    }
  }
  const page = gridPage(rows)
  const digits = digitsIn(page.words)
  // Scans pasted into a Word file.
  const pics = Object.keys(zip.files).filter((f) => /^word\/media\/.+\.(png|jpe?g|bmp|gif|webp)$/i.test(f)).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
  if (digits < 40 && pics.length) {
    const parts: ExtractedStatement[] = []
    for (const f of pics) parts.push(await extractImages(await zip.file(f)!.async('nodebuffer'), 'image', opts).catch(() => null as never))
    const pages = parts.filter(Boolean).flatMap((p) => p.pages).map((p, i) => ({ ...p, n: i + 1 }))
    if (pages.length) return finish(pages, 'ocr', parts.filter(Boolean).reduce((s, p) => s + (p.confidence ?? 0), 0) / pages.length, [])
  }
  return finish([page], 'word', null, [])
}

const rtfText = (s: string) =>
  s
    .replace(/\\u(-?\d+)\??/g, (_, n: string) => String.fromCharCode((+n + 65_536) % 65_536))
    .replace(/\\'([\da-f]{2})/gi, (_, h: string) => new TextDecoder('windows-1252').decode(Uint8Array.of(parseInt(h, 16))))
    .replace(/\\(cell|tab)\b ?/g, '\t')
    .replace(/\\(row|par|line)\b ?/g, '\n')
    .replace(/\{\\\*?\\?(fonttbl|colortbl|stylesheet|info)[\s\S]*?\}\}?/g, '')
    .replace(/\\[a-z]+-?\d* ?/gi, '')
    .replace(/[{}]/g, '')

// ---------------------------------------------------------------- which kind of file

/** The kind of file, from its content first (names and types sent by phones and browsers are often wrong). */
export function fileKind(head: Buffer, mime: string, name: string): 'pdf' | 'image' | 'tiff' | 'heic' | 'zip' | 'ole' | 'html' | 'rtf' | 'text' | 'unknown' {
  const ascii = head.subarray(0, 1024).toString('latin1')
  if (ascii.includes('%PDF-')) return 'pdf'
  if (head[0] === 0x89 && ascii.slice(1, 4) === 'PNG') return 'image'
  if (head[0] === 0xff && head[1] === 0xd8) return 'image'
  if (ascii.startsWith('GIF8') || ascii.startsWith('BM') || (ascii.startsWith('RIFF') && ascii.slice(8, 12) === 'WEBP')) return 'image'
  if (ascii.startsWith('II*\0') || ascii.startsWith('MM\0*')) return 'tiff'
  if (ascii.slice(4, 8) === 'ftyp') return /avif/.test(ascii.slice(8, 32)) ? 'image' : 'heic'
  if (ascii.startsWith('PK\x03\x04')) return 'zip'
  if (head[0] === 0xd0 && head[1] === 0xcf && head[2] === 0x11 && head[3] === 0xe0) return 'ole'
  if (ascii.startsWith('{\\rtf')) return 'rtf'
  if (/<(!doctype html|html|table|body|div|meta)\b/i.test(ascii.replace(/\0/g, ''))) return 'html'
  const control = head.subarray(0, 1024).filter((b) => b < 9 || (b > 13 && b < 32)).length
  const wide = (head[0] === 0xff && head[1] === 0xfe) || (head[0] === 0xfe && head[1] === 0xff) || head.subarray(0, 400).filter((b, i) => b === 0 && i % 2 === 1).length > 60
  if (head.length && (control === 0 || wide)) return 'text'
  if (/^image\//.test(mime) || /\.(png|jpe?g|webp|bmp|gif)$/i.test(name)) return 'image'
  return 'unknown'
}

/** Reads a statement file from disk. */
export async function extractStatementFile(file: string, mime: string, name: string, opts: ExtractOptions = {}): Promise<ExtractedStatement> {
  const size = fs.statSync(file).size
  if (!size) throw new StatementUnreadableError('The file is empty.')
  const fd = fs.openSync(file, 'r')
  const head = Buffer.alloc(Math.min(size, 4096))
  fs.readSync(fd, head, 0, head.length, 0)
  fs.closeSync(fd)
  const kind = fileKind(head, mime, name)
  if (kind === 'pdf') return extractPdf(file, size, opts)
  if (size > 400 * 1024 * 1024) throw new StatementUnreadableError('The file is kept, but a spreadsheet or picture over 400 MB cannot be read. Export it as a PDF or in parts.')
  const buf = fs.readFileSync(file)
  if (kind === 'image' || kind === 'tiff' || kind === 'heic') return extractImages(buf, kind, opts)
  if (kind === 'html') return extractHtml(decodeText(buf))
  if (kind === 'rtf') return extractText(rtfText(buf.toString('latin1')), 'word')
  if (kind === 'text') return extractText(decodeText(buf))
  if (kind === 'zip') {
    const JSZip = (await import('jszip')).default
    const zip = await JSZip.loadAsync(buf).catch(() => null)
    if (!zip) throw new StatementUnreadableError('This file is damaged and cannot be opened.')
    if (zip.file('word/document.xml')) return extractDocx(buf, opts)
    if (zip.file('[Content_Types].xml') || zip.file('content.xml') || zip.file('xl/workbook.xml') || zip.file('xl/workbook.bin') || /\.(numbers|xlsx|xlsm|xlsb|ods)$/i.test(name)) return extractSheet(buf, opts)
    throw new StatementUnreadableError('This is a compressed (zip) file. Upload the statements inside it one by one.')
  }
  if (kind === 'ole') {
    if (buf.includes(Buffer.from('EncryptedPackage', 'utf16le'))) throw new StatementUnreadableError('This Excel file is locked with a password. Open it in Excel, remove the password (File > Info > Protect Workbook) and upload it again, or upload it as a PDF.')
    if (/\.doc$/i.test(name) || buf.includes(Buffer.from('WordDocument', 'utf16le'))) throw new StatementUnreadableError('This is an old Word file (.doc). Save it as PDF or .docx and upload it again.')
    return extractSheet(buf, opts)
  }
  throw new StatementUnreadableError('This kind of file cannot be read as a statement. It is kept with the case; upload the statement as a PDF, photo, Excel, CSV or Word file.')
}
