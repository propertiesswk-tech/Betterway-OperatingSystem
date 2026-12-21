export interface FooterCompany {
  company_name?: string
  company_address?: string
  company_phone?: string
  company_email?: string
  company_info_email?: string
  company_website?: string
  company_trade_license?: string
  company_dul?: string
}

export const BW_COMPANY_NAME = 'Betterway Mortgage Broker L.L.C'
export const BW_TRADING_NAME = 'Betterway Mortgages'
export const BW_DET_LICENCE = '1193921'
export const BW_DUL_NUMBER = 'CC5804'
export const BW_COMPANY_ADDRESS_LINE1 = 'Office 603, B1, Abdulla Ali Hamad Saeed Bu Haleeba Building'
export const BW_COMPANY_ADDRESS_LINE2 = 'Umm Hurair 2, Dubai, UAE'
export const BW_COMPANY_ADDRESS_LINE2_FULL = 'Umm Hurair 2, Dubai, United Arab Emirates'
export const BW_COMPANY_ADDRESS = `${BW_COMPANY_ADDRESS_LINE1}, ${BW_COMPANY_ADDRESS_LINE2}`
export const BW_COMPANY_PHONE = '+971 55 155 4680'
export const BW_COMPANY_EMAIL = 'info@betterwaymortgages.ae'
export const BW_COMPANY_PRIMARY_WEBSITE = 'betterwaymortgages.ae'
export const BW_COMPANY_HOURS = 'Mon–Fri 9:30 AM – 6:30 PM · Sat 10:00 AM – 4:00 PM GST · Sun closed'
export const BW_FEE_POLICY = 'AED 0 Client Broker Fee'

/** Locked Sovereign DIFC Corporate Letterhead & Brand Identity Palette. */
export const BW_BRAND_COLORS = {
  midnight: '#070E1A',
  navy: '#0C1524',
  emerald: '#0E6954',
  emeraldMid: '#179373',
  gold: '#D7B158',
  goldInk: '#8A6518',
  alabaster: '#F1EFE9',
  white: '#FFFFFF',
  ink: '#0B1320',
  slate: '#516075',
  rule: '#DEDAD0',
  sigRule: '#C9C4B8',
  softBg: '#F7F8FA',
} as const

export const BW_OFFICIAL_WEBSITES = [
  'betterwaymortgages.ae',
  'os.betterwaymortgages.ae',
] as const

export const BW_OFFICIAL_WEBSITES_TEXT = BW_OFFICIAL_WEBSITES.join(' · ')

export const BW_SOCIALS = {
  linkedin: 'https://ae.linkedin.com/company/betterway-mortgages',
  instagram: 'https://www.instagram.com/betterwaymortgage_/',
  facebook: 'https://www.facebook.com/betterwaymortgage/',
  tiktok: 'https://www.tiktok.com/@betterway_mortgage',
} as const

export function normalizeBwCompanyName(raw?: string | null): string {
  const trimmed = (raw || '').trim()
  if (!trimmed || trimmed.toUpperCase() === 'BETTERWAY OS' || trimmed.toUpperCase() === 'BETTERWAY MORTGAGES') {
    return BW_COMPANY_NAME
  }
  return trimmed
}

export function normalizeBwWebsitesText(raw?: string | null): string {
  const cleaned = (raw || '').replace(/^https?:\/\//, '').replace(/\/$/, '').trim()
  if (!cleaned) return BW_OFFICIAL_WEBSITES_TEXT
  const lower = cleaned.toLowerCase()
  if (BW_OFFICIAL_WEBSITES.every(domain => lower.includes(domain))) return cleaned
  return BW_OFFICIAL_WEBSITES_TEXT
}

/** Splits a comma-separated address into 2 clean letterhead lines. */
export function splitAddressLines(address: string): [string, string] {
  const clean = (address || '').trim()
  if (!clean) return [BW_COMPANY_ADDRESS_LINE1, BW_COMPANY_ADDRESS_LINE2]
  if (clean === BW_COMPANY_ADDRESS) return [BW_COMPANY_ADDRESS_LINE1, BW_COMPANY_ADDRESS_LINE2]
  const parts = clean.split(',').map(p => p.trim()).filter(Boolean)
  if (parts.length >= 4) {
    return [parts.slice(0, 3).join(', '), parts.slice(3).join(', ')]
  }
  if (parts.length >= 2) {
    return [parts.slice(0, -1).join(', '), parts[parts.length - 1]!]
  }
  return [clean, '']
}

export function corporateFooterDetails(s: FooterCompany = {}) {
  const address = (s.company_address || '').trim() || BW_COMPANY_ADDRESS
  const [addressLine1, addressLine2] = splitAddressLines(address)
  const rawWebsite = (s.company_website || '').replace(/^https?:\/\//, '').replace(/\/$/, '').trim()
  const primaryWebsite = rawWebsite && !rawWebsite.includes('·') ? rawWebsite : BW_COMPANY_PRIMARY_WEBSITE
  return {
    name: normalizeBwCompanyName(s.company_name),
    tradingName: BW_TRADING_NAME,
    address,
    addressLine1,
    addressLine2,
    phone: (s.company_phone || '').trim() || BW_COMPANY_PHONE,
    email: (s.company_info_email || s.company_email || '').trim() || BW_COMPANY_EMAIL,
    website: normalizeBwWebsitesText(s.company_website),
    primaryWebsite,
    websites: [...BW_OFFICIAL_WEBSITES],
    detLicence: (s.company_trade_license || '').trim() || BW_DET_LICENCE,
    dulNumber: (s.company_dul || '').trim() || BW_DUL_NUMBER,
    feePolicy: BW_FEE_POLICY,
  }
}

const esc = (v: string) =>
  v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

export interface CorporatePdfFooterOptions {
  pageNumbers?: boolean
  footerText?: string
  showFooter?: boolean
  showFooterDivider?: boolean
  showFooterHq?: boolean
  showFooterContact?: boolean
  showFooterRegulatory?: boolean
  showBottomBar?: boolean
  overrides?: {
    companyName?: string
    addressLine1?: string
    addressLine2?: string
    phone?: string
    email?: string
    website?: string
    detLicence?: string
    dulNumber?: string
    footerNote?: string
  }
}

/**
 * Chromium PDF repeated footer template styled in Betterway's Sovereign DIFC palette:
 *  - Horizontal #DEDAD0 divider with centered hollow #D7B158 diamond over #0E6954 dot
 *  - 3-column structured footer: HEADQUARTERS | DIRECT CONTACT | REGULATORY
 *  - Optional note + Page X of Y
 *  - Full-bleed Sovereign DIFC architectural bottom bar (#0E6954 / #D7B158 gold trim / #070E1A Midnight Navy)
 */
export function corporatePdfFooter(s: FooterCompany, opts: CorporatePdfFooterOptions = {}) {
  if (opts.showFooter === false && opts.showBottomBar === false && opts.pageNumbers === false) {
    return '<span></span>'
  }
  const base = corporateFooterDetails(s)
  const ov = opts.overrides ?? {}
  const name = (ov.companyName ?? '').trim() || base.name
  const addr1 = (ov.addressLine1 ?? '').trim() || base.addressLine1
  const addr2 = ov.addressLine2 !== undefined ? ov.addressLine2.trim() : base.addressLine2
  const phone = (ov.phone ?? '').trim() || base.phone
  const email = (ov.email ?? '').trim() || base.email
  const website = (ov.website ?? '').trim() || base.primaryWebsite
  const detLicence = (ov.detLicence ?? '').trim() || base.detLicence
  const dulNumber = (ov.dulNumber ?? '').trim() || base.dulNumber
  const note = (ov.footerNote !== undefined ? ov.footerNote : opts.footerText || '').trim()

  const showFooter = opts.showFooter !== false
  const showDivider = showFooter && opts.showFooterDivider !== false
  const showHq = showFooter && opts.showFooterHq !== false
  const showContact = showFooter && opts.showFooterContact !== false
  const showReg = showFooter && opts.showFooterRegulatory !== false
  const showBottomBar = opts.showBottomBar !== false
  const showPageNumbers = opts.pageNumbers !== false

  const dividerHtml = showDivider
    ? `<div style="display:flex;align-items:center;margin-bottom:6px"><div style="flex:1;height:1px;background:#DEDAD0"></div><div style="width:7px;height:7px;border:1.5px solid #D7B158;transform:rotate(45deg);margin:0 8px;background:#0E6954;box-sizing:border-box"></div><div style="flex:1;height:1px;background:#DEDAD0"></div></div>`
    : ''

  const colsHtml = showFooter
    ? `<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px">
        ${showHq ? `<div style="flex:1.5;text-align:left">
          <div style="font-size:6.2px;font-weight:700;letter-spacing:0.9px;color:#070E1A;text-transform:uppercase;margin-bottom:1.5px">HEADQUARTERS</div>
          <div style="font-size:6.5px;color:#516075;white-space:nowrap">${esc(addr1)}${addr2 ? `, ${esc(addr2)}` : ''}</div>
          <div style="font-size:6.3px;color:#516075">${esc(BW_FEE_POLICY)} · United Arab Emirates</div>
        </div>` : '<div style="flex:1.5"></div>'}
        ${showContact ? `<div style="flex:1.15;text-align:center">
          <div style="font-size:6.2px;font-weight:700;letter-spacing:0.9px;color:#070E1A;text-transform:uppercase;margin-bottom:1.5px">DIRECT CONTACT</div>
          <div style="font-size:6.5px;color:#516075;white-space:nowrap">${esc([phone, email].filter(Boolean).join('  |  '))}</div>
          <div style="font-size:6.5px;font-weight:700;color:#0E6954">${esc(website)}</div>
        </div>` : '<div style="flex:1.15"></div>'}
        ${showReg ? `<div style="flex:1.15;text-align:right">
          <div style="font-size:6.2px;font-weight:700;letter-spacing:0.9px;color:#070E1A;text-transform:uppercase;margin-bottom:1.5px">REGULATORY</div>
          <div style="font-size:6.5px;color:#516075;white-space:nowrap">${esc(name)} · DET Licence: ${esc(detLicence)}</div>
          <div style="font-size:6.5px;color:#516075">DUL: ${esc(dulNumber)}  |  Dubai, UAE</div>
        </div>` : '<div style="flex:1.15"></div>'}
      </div>`
    : ''

  const metaLineHtml = (note || showPageNumbers)
    ? `<div style="display:flex;justify-content:space-between;gap:12px;padding-top:3px;font-size:6.5px;color:#516075"><span>${esc(note)}</span><span>${showPageNumbers ? 'Page <span class="pageNumber"></span> of <span class="totalPages"></span>' : ''}</span></div>`
    : ''

  const bottomBarHtml = showBottomBar
    ? `<div style="width:100%;height:11px;margin-top:5px;background:linear-gradient(135deg,#0E6954 0%,#0E6954 32.0%,#D7B158 32.0%,#D7B158 33.4%,#070E1A 33.4%,#070E1A 100%);-webkit-print-color-adjust:exact;print-color-adjust:exact"></div>`
    : ''

  return `<div style="width:100%;box-sizing:border-box;font-family:'IBM Plex Sans','Switzer','Helvetica Neue',Arial,sans-serif;line-height:1.38;-webkit-print-color-adjust:exact;print-color-adjust:exact"><div style="padding:0 14mm">${dividerHtml}${colsHtml}${metaLineHtml}</div>${bottomBarHtml}</div>`
}
