import fs from 'node:fs'
import path from 'node:path'
import { chromium, type Browser } from 'playwright-core'
import { markCompanyPdf } from '../../shared/pdf-company'
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib'
import {
  BW_COMPANY_NAME,
  corporateFooterDetails,
  corporatePdfFooter,
  type CorporatePdfFooterOptions,
} from '../../shared/corporate-footer'
import { publicSettings } from '../settings'
import { config } from '../config'
import { bad } from '../util'

export interface DocumentCustomization {
  show?: {
    header?: boolean
    headerLogo?: boolean
    headerAddress?: boolean
    headerContact?: boolean
    watermark?: boolean
    seal?: boolean
    signature?: boolean
    footer?: boolean
    footerDivider?: boolean
    footerHq?: boolean
    footerContact?: boolean
    footerRegulatory?: boolean
    bottomBar?: boolean
    pageNumbers?: boolean
    footerNote?: boolean
  }
  letterhead?: CorporatePdfFooterOptions['overrides']
  hiddenSections?: string[]
  sectionOverrides?: Record<string, string>
}

function findChrome(): string | undefined {
  const candidates = [
    process.env.CHROME_PATH,
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  ].filter(Boolean) as string[]

  const pw = process.env.PLAYWRIGHT_BROWSERS_PATH
  if (pw && fs.existsSync(pw)) {
    for (const d of fs.readdirSync(pw).filter(x => /^chromium-\d+/.test(x))) {
      candidates.push(
        path.join(pw, d, 'chrome-linux', 'chrome'),
        path.join(pw, d, 'chrome-linux64', 'chrome'),
        path.join(pw, d, 'chrome-win', 'chrome.exe'),
      )
    }
  }
  return candidates.find(p => {
    try {
      return fs.existsSync(p)
    } catch {
      return false
    }
  })
}

export const pdfAvailable = (): boolean => !!findChrome()

const MAX_CONCURRENT_RENDERS = 3
let activeRenders = 0
const renderWaiters: Array<() => void> = []

async function acquireRenderSlot(): Promise<void> {
  if (activeRenders < MAX_CONCURRENT_RENDERS) {
    activeRenders++
    return
  }
  await new Promise<void>(resolve => renderWaiters.push(resolve))
  activeRenders++
}

function releaseRenderSlot(): void {
  activeRenders = Math.max(0, activeRenders - 1)
  const next = renderWaiters.shift()
  if (next) next()
  else scheduleIdleClose()
}

let browser: Browser | null = null
let launching: Promise<Browser> | null = null
let idleTimer: NodeJS.Timeout | null = null

function scheduleIdleClose() {
  if (idleTimer) clearTimeout(idleTimer)
  if (activeRenders > 0) return
  idleTimer = setTimeout(() => {
    if (activeRenders > 0) return
    const b = browser
    browser = null
    void b?.close().catch(() => {})
  }, 60_000)
  idleTimer.unref()
}

async function getBrowser(): Promise<Browser> {
  if (idleTimer) {
    clearTimeout(idleTimer)
    idleTimer = null
  }
  if (browser && browser.isConnected()) return browser
  if (!launching) {
    const exe = findChrome()
    if (!exe) {
      throw bad('PDF engine (Chromium) is not installed on this server. Set CHROME_PATH or use the container image.')
    }
    launching = chromium
      .launch({
        executablePath: exe,
        args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu', '--font-render-hinting=none'],
      })
      .then(b => {
        browser = b
        return b
      })
      .finally(() => {
        launching = null
      })
  }
  return launching
}

function buildFooterTemplate(opts: {
  pageNumbers?: boolean
  footerText?: string
  customization?: DocumentCustomization
}): { footerTemplate: string; hasFooter: boolean } {
  const cust = opts.customization
  const show = cust?.show
  const effectivePageNumbers = show?.pageNumbers !== undefined ? show.pageNumbers : opts.pageNumbers
  const effectiveFooterText =
    show?.footerNote === false
      ? ''
      : cust?.letterhead?.footerNote !== undefined
        ? cust.letterhead.footerNote
        : opts.footerText

  const footerTemplate = corporatePdfFooter(publicSettings(), {
    pageNumbers: effectivePageNumbers,
    footerText: effectiveFooterText,
    showFooter: show?.footer,
    showFooterDivider: show?.footerDivider,
    showFooterHq: show?.footerHq,
    showFooterContact: show?.footerContact,
    showFooterRegulatory: show?.footerRegulatory,
    showBottomBar: show?.bottomBar,
    overrides: cust?.letterhead,
  })

  const hasFooter = show?.footer !== false || show?.bottomBar !== false || effectivePageNumbers !== false
  return { footerTemplate, hasFooter }
}

/** Puts the company's name in the file details; the file itself is unchanged. */
async function withCompanyDetails(bytes: Uint8Array): Promise<Buffer> {
  try {
    const doc = await PDFDocument.load(bytes, { updateMetadata: false })
    markCompanyPdf(doc)
    return Buffer.from(await doc.save())
  } catch {
    return Buffer.from(bytes)
  }
}

/**
 * Pure-JS A4 PDF fallback using pdf-lib when Chromium is unavailable in local dev/CI test containers.
 * Respects View / Hide / Edit customization flags and Sovereign DIFC letterhead details.
 */
async function renderFallbackPdfLib(opts: {
  title: string
  referenceCode?: string
  bodyText: string
  landscape?: boolean
  customization?: DocumentCustomization
  footerText?: string
}): Promise<Buffer> {
  const doc = await PDFDocument.create()
  const page = doc.addPage(opts.landscape ? [841.89, 595.28] : [595.28, 841.89])
  const { width, height } = page.getSize()
  const fontBold = await doc.embedFont(StandardFonts.HelveticaBold)
  const fontRegular = await doc.embedFont(StandardFonts.Helvetica)

  const cust = opts.customization
  const show = cust?.show ?? {}
  const details = corporateFooterDetails(publicSettings())
  const companyName = (cust?.letterhead?.companyName ?? '').trim() || details.name || BW_COMPANY_NAME

  let y = height - 48
  if (show.watermark !== false) {
    page.drawText('BETTERWAY MORTGAGE BROKER L.L.C', {
      x: 90,
      y: height / 2,
      size: 20,
      font: fontBold,
      color: rgb(0.92, 0.94, 0.93),
    })
  }
  if (show.header !== false) {
    page.drawRectangle({ x: 0, y: height - 12, width, height: 12, color: rgb(0.055, 0.412, 0.329) })
    page.drawRectangle({ x: 0, y: height - 15, width, height: 3, color: rgb(0.843, 0.694, 0.345) })
    if (show.headerLogo !== false) {
      page.drawText('BW', { x: 40, y: y + 14, size: 9, font: fontBold, color: rgb(0.843, 0.694, 0.345) })
    }
    page.drawText(companyName, { x: 40, y, size: 13, font: fontBold, color: rgb(0.027, 0.055, 0.102) })
    y -= 16
    if (show.headerAddress !== false) {
      page.drawText(`${details.addressLine1}, ${details.addressLine2}`, {
        x: 40,
        y,
        size: 8.5,
        font: fontRegular,
        color: rgb(0.318, 0.376, 0.459),
      })
      y -= 12
    }
    if (show.headerContact !== false) {
      page.drawText(`${details.phone} | ${details.email} | ${details.primaryWebsite}`, {
        x: 40,
        y,
        size: 8.5,
        font: fontRegular,
        color: rgb(0.055, 0.412, 0.329),
      })
      y -= 14
    }
  }

  page.drawText(opts.title.slice(0, 110), { x: 40, y, size: 15, font: fontBold, color: rgb(0.027, 0.055, 0.102) })
  y -= 16
  if (opts.referenceCode) {
    page.drawText(`Reference: ${opts.referenceCode}`, { x: 40, y, size: 9, font: fontBold, color: rgb(0.541, 0.396, 0.094) })
    y -= 16
  }

  const lines = String(opts.bodyText || '')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<[^>]+>/g, '\n')
    .split(/\r?\n/)
    .map(l => l.replace(/\s+/g, ' ').trim())
    .filter(Boolean)

  for (const line of lines.slice(0, 42)) {
    if (y < 92) break
    page.drawText(line.slice(0, 105), { x: 40, y, size: 9.5, font: fontRegular, color: rgb(0.043, 0.075, 0.125) })
    y -= 13
  }

  if (show.signature) {
    page.drawText(`Authorised Signatory — ${companyName}`, { x: 40, y: 60, size: 8.5, font: fontBold, color: rgb(0.027, 0.055, 0.102) })
  }
  if (show.seal) {
    page.drawText(`[CORPORATE SEAL: DET ${details.detLicence} | DUL ${details.dulNumber}]`, {
      x: width - 250,
      y: 60,
      size: 8,
      font: fontBold,
      color: rgb(0.055, 0.412, 0.329),
    })
  }

  if (show.footer !== false) {
    const fNote = show.footerNote === false ? '' : (cust?.letterhead?.footerNote ?? opts.footerText ?? details.feePolicy)
    if (show.footerRegulatory !== false) {
      page.drawText(`${companyName} | DET ${details.detLicence} | DUL ${details.dulNumber}`, {
        x: 40,
        y: 36,
        size: 7.5,
        font: fontRegular,
        color: rgb(0.318, 0.376, 0.459),
      })
    }
    if (fNote) {
      page.drawText(fNote.slice(0, 100), {
        x: 40,
        y: 25,
        size: 7.5,
        font: fontRegular,
        color: rgb(0.318, 0.376, 0.459),
      })
    }
  }
  if (show.bottomBar !== false) {
    page.drawRectangle({ x: 0, y: 0, width, height: 10, color: rgb(0.027, 0.055, 0.102) })
    page.drawRectangle({ x: 0, y: 10, width, height: 2, color: rgb(0.843, 0.694, 0.345) })
  }

  markCompanyPdf(doc)
  return Buffer.from(await doc.save())
}

/** Render one of the app's own print pages to PDF using Chromium with Sovereign DIFC footer & customization. */
export async function renderPrintPdf(
  printPath: string,
  cookie: { name: string; value: string },
  opts: {
    landscape?: boolean
    pageNumbers?: boolean
    footerText?: string
    customization?: DocumentCustomization
    fallbackTitle?: string
    fallbackBodyText?: string
    allowFallback?: boolean
  } = {},
): Promise<Buffer> {
  if (!/^\/print\/[\w-]+\/[\w,-]+(\?[\w=&,%-]*)?$/.test(printPath)) throw bad('Invalid print path')
  if (!pdfAvailable()) {
    if (opts.allowFallback !== false) {
      return renderFallbackPdfLib({
        title: opts.fallbackTitle || 'Betterway Mortgages Document',
        bodyText: opts.fallbackBodyText || `Generated for ${printPath}`,
        landscape: opts.landscape,
        customization: opts.customization,
        footerText: opts.footerText,
      })
    }
    throw bad('PDF engine (Chromium) is not installed on this server.')
  }

  await acquireRenderSlot()
  let ctx: Awaited<ReturnType<Browser['newContext']>> | null = null
  try {
    const b = await getBrowser()
    const allowedOrigin = `http://127.0.0.1:${config.port}`
    ctx = await b.newContext({ viewport: { width: 1000, height: 1400 } })
    await ctx.route('**/*', route => {
      const req = route.request()
      const urlStr = req.url()
      if (urlStr.startsWith('data:') || urlStr.startsWith('blob:')) return route.continue()
      try {
        const parsed = new URL(urlStr)
        if (parsed.origin === allowedOrigin && req.method().toUpperCase() === 'GET') return route.continue()
      } catch {
        /* abort invalid URL */
      }
      return route.abort('blockedbyclient')
    })
    await ctx.addCookies([
      { name: cookie.name, value: cookie.value, domain: '127.0.0.1', path: '/', httpOnly: true, secure: false },
    ])
    const page = await ctx.newPage()
    if (opts.customization) {
      await page.addInitScript(custom => {
        ;(window as any).__BW_DOC_CUSTOMIZATION__ = custom
      }, opts.customization)
    }
    await page.goto(`${allowedOrigin}${printPath}`, { waitUntil: 'load', timeout: 30000 })
    await page.waitForSelector('.print-sheet[data-print-ready="true"]', { timeout: 25000 }).catch(async () => {
      const message = await page.locator('.print-sheet [role=alert]').first().textContent().catch(() => '')
      throw bad(message || 'The document could not finish loading. Check the record and try again.')
    })
    await page.evaluate(async () => {
      await Promise.allSettled(Array.from(document.querySelectorAll<HTMLImageElement>('.print-sheet img')).map(img => img.decode()))
    })
    await page.evaluate(() => (document as any).fonts?.ready)
    await page.waitForTimeout(200)
    await page.evaluate(() => document.documentElement.classList.add('pdf-export'))
    await page.addStyleTag({
      content:
        '@page { margin-top: 0 !important; margin-left: 0 !important; margin-right: 0 !important; margin-bottom: 28mm !important; } .print-sheet { min-height: 0 !important; padding-bottom: 0 !important; box-shadow: none !important; } .print-document { min-height: 0 !important; }',
    })

    const { footerTemplate, hasFooter } = buildFooterTemplate(opts)
    return await withCompanyDetails(
      await page.pdf({
        format: 'A4',
        printBackground: true,
        preferCSSPageSize: true,
        landscape: opts.landscape,
        displayHeaderFooter: hasFooter,
        headerTemplate: '<span></span>',
        footerTemplate,
        margin: { top: '0mm', bottom: hasFooter ? '28mm' : '10mm', left: '0mm', right: '0mm' },
      }),
    )
  } finally {
    await ctx?.close().catch(() => {})
    releaseRenderSlot()
  }
}

/**
 * Renders a self-contained Letters & Templates HTML document via Chromium (or pdf-lib fallback when Chromium is not installed)
 * using Sovereign DIFC corporatePdfFooter and View/Hide/Edit DocumentCustomization controls.
 */
export async function renderHtmlPdf(
  html: string,
  opts: {
    title?: string
    referenceCode?: string
    landscape?: boolean
    pageNumbers?: boolean
    footerText?: string
    customization?: DocumentCustomization
  } = {},
): Promise<Buffer> {
  if (!pdfAvailable()) {
    return renderFallbackPdfLib({
      title: opts.title || 'Betterway Letters & Templates',
      referenceCode: opts.referenceCode,
      bodyText: html,
      landscape: opts.landscape,
      customization: opts.customization,
      footerText: opts.footerText,
    })
  }

  await acquireRenderSlot()
  let ctx: Awaited<ReturnType<Browser['newContext']>> | null = null
  try {
    const b = await getBrowser()
    ctx = await b.newContext({ viewport: { width: 1000, height: 1400 } })
    await ctx.route('**/*', route => {
      const urlStr = route.request().url()
      if (urlStr === 'about:blank' || urlStr.startsWith('data:') || urlStr.startsWith('blob:')) {
        return route.continue()
      }
      return route.abort('blockedbyclient')
    })
    const page = await ctx.newPage()
    await page.setContent(html, { waitUntil: 'load', timeout: 20000 })
    const { footerTemplate, hasFooter } = buildFooterTemplate(opts)
    return await withCompanyDetails(
      await page.pdf({
        format: 'A4',
        printBackground: true,
        preferCSSPageSize: true,
        landscape: opts.landscape,
        displayHeaderFooter: hasFooter,
        headerTemplate: '<span></span>',
        footerTemplate,
        margin: { top: '12mm', bottom: hasFooter ? '28mm' : '12mm', left: '12mm', right: '12mm' },
      }),
    )
  } finally {
    await ctx?.close().catch(() => {})
    releaseRenderSlot()
  }
}
