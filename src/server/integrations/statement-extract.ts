// Text out of an uploaded bank statement: the PDF's own text layer first, OCR (English + Arabic) for scans and photos.
// Lines are rebuilt from text positions so each transaction row stays on one line, whatever the language.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)

export interface ExtractedText {
  text: string
  pages: number
  method: 'pdf-text' | 'ocr' | 'pdf-ocr'
}

/** Lines of one PDF page, items grouped by their baseline and read left to right (right to left for Arabic rows). */
function itemsToLines(items: Array<{ str: string; transform: number[] }>): string[] {
  const rows: Array<{ y: number; parts: Array<{ x: number; s: string }> }> = []
  for (const it of items) {
    const s = String(it.str ?? '')
    if (!s.trim()) continue
    const x = it.transform[4] ?? 0
    const y = it.transform[5] ?? 0
    let row = rows.find(r => Math.abs(r.y - y) < 3)
    if (!row) {
      row = { y, parts: [] }
      rows.push(row)
    }
    row.parts.push({ x, s })
  }
  rows.sort((a, b) => b.y - a.y)
  return rows.map(r => r.parts.sort((a, b) => a.x - b.x).map(p => p.s).join(' ').replace(/\s+/g, ' ').trim())
}

let langDir: string | null = null
/** tesseract.js reads every language from one folder: put the bundled English and Arabic data side by side. */
function ocrLangDir(): string {
  if (langDir && fs.existsSync(langDir)) return langDir
  const dir = path.join(os.tmpdir(), 'bw-tessdata')
  fs.mkdirSync(dir, { recursive: true })
  for (const code of ['eng', 'ara']) {
    const src = path.join(require(`@tesseract.js-data/${code}`).langPath as string, `${code}.traineddata.gz`)
    const dst = path.join(dir, `${code}.traineddata.gz`)
    if (!fs.existsSync(dst)) fs.copyFileSync(src, dst)
  }
  langDir = dir
  return dir
}

async function ocrImages(images: Buffer[]): Promise<string> {
  const { createWorker } = await import('tesseract.js')
  const worker = await createWorker(['eng', 'ara'], 1, { langPath: ocrLangDir(), gzip: true, cachePath: path.join(os.tmpdir(), 'bw-tess-cache') })
  try {
    const out: string[] = []
    for (const img of images) {
      const res = await worker.recognize(img)
      out.push(res.data.text || '')
    }
    return out.join('\n')
  } finally {
    await worker.terminate()
  }
}

const MAX_OCR_PAGES = 15

export async function extractStatementText(buf: Buffer, mime: string, fileName = ''): Promise<ExtractedText> {
  const isPdf = mime === 'application/pdf' || /\.pdf$/i.test(fileName) || buf.subarray(0, 5).toString() === '%PDF-'
  if (!isPdf) {
    if (!/^image\//.test(mime) && !/\.(png|jpe?g|webp|bmp|tiff?)$/i.test(fileName)) {
      throw new Error('Upload the statement as a PDF or a photo (JPG / PNG).')
    }
    return { text: await ocrImages([buf]), pages: 1, method: 'ocr' }
  }

  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const doc = await pdfjs.getDocument({ data: new Uint8Array(buf), useSystemFonts: false }).promise
  try {
    const lines: string[] = []
    for (let p = 1; p <= doc.numPages; p++) {
      const page = await doc.getPage(p)
      const content = await page.getTextContent()
      lines.push(...itemsToLines(content.items as Array<{ str: string; transform: number[] }>))
    }
    const text = lines.join('\n')
    // A real text layer has plenty of digits; a scan has none (or only a stamp).
    if ((text.match(/\d/g) ?? []).length >= 40) return { text, pages: doc.numPages, method: 'pdf-text' }

    const { createCanvas } = await import('@napi-rs/canvas')
    const images: Buffer[] = []
    for (let p = 1; p <= Math.min(doc.numPages, MAX_OCR_PAGES); p++) {
      const page = await doc.getPage(p)
      const viewport = page.getViewport({ scale: 2 })
      const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height))
      const ctx = canvas.getContext('2d')
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      await page.render({ canvasContext: ctx as unknown as CanvasRenderingContext2D, viewport, canvas: canvas as unknown as HTMLCanvasElement }).promise
      images.push(canvas.toBuffer('image/png'))
    }
    return { text: await ocrImages(images), pages: doc.numPages, method: 'pdf-ocr' }
  } finally {
    await doc.destroy()
  }
}
