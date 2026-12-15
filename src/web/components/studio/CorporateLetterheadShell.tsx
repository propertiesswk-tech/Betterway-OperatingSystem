import React from 'react';
import {
  BW_COMPANY_ADDRESS,
  BW_COMPANY_EMAIL,
  BW_COMPANY_NAME,
  BW_COMPANY_PHONE,
  BW_COMPANY_PRIMARY_WEBSITE,
  BW_DET_LICENCE,
  BW_DUL_NUMBER,
  BW_FEE_POLICY,
  BW_TRADING_NAME,
  corporateFooterDetails,
} from '@shared/corporate-footer';

export type LetterheadPreset =
  | 'executive-difc'
  | 'sovereign-minimal'
  | 'banking-formal'
  | 'arabic-bilingual';

export type LetterheadVisualStyle = 'emerald-gold' | 'midnight-navy' | 'clean-alabaster';

export interface LetterheadPresetMeta {
  id: LetterheadPreset;
  label: string;
  tagline: string;
}

export const LETTERHEAD_PRESETS: readonly LetterheadPresetMeta[] = [
  { id: 'executive-difc', label: 'Executive DIFC', tagline: 'Flagship institutional banner & gold crest' },
  { id: 'sovereign-minimal', label: 'Sovereign Minimal', tagline: 'Swiss-precision hairline & alabaster header' },
  { id: 'banking-formal', label: 'Banking Formal', tagline: 'Dual-column credit committee underwriting sheet' },
  { id: 'arabic-bilingual', label: 'Arabic Bilingual', tagline: 'English & Arabic dual corporate letterhead' },
] as const;

export const LETTERHEAD_STYLES: ReadonlyArray<{
  id: LetterheadVisualStyle;
  label: string;
  swatch: string;
}> = [
  { id: 'emerald-gold', label: 'Emerald & Gold', swatch: '#0E6954' },
  { id: 'midnight-navy', label: 'Midnight Navy', swatch: '#070E1A' },
  { id: 'clean-alabaster', label: 'Clean Alabaster', swatch: '#F1EFE9' },
] as const;

export interface CorporateLetterheadConfig {
  preset: LetterheadPreset;
  visualStyle: LetterheadVisualStyle;
  companyName?: string;
  address?: string;
  phone?: string;
  email?: string;
  website?: string;
  detLicence?: string;
  dulNumber?: string;
  showWatermark?: boolean;
  showFooter?: boolean;
}

export interface CorporateLetterheadShellProps {
  docTitle: string;
  docCategory?: string;
  referenceCode: string;
  issueDate?: string;
  advisorName?: string;
  advisorTitle?: string;
  advisorEmail?: string;
  clientName?: string;
  preset?: LetterheadPreset;
  visualStyle?: LetterheadVisualStyle;
  config?: Partial<CorporateLetterheadConfig>;
  footerNote?: string;
  printId?: string;
  children: React.ReactNode;
}

export function getStyleTokens(style: LetterheadVisualStyle) {
  if (style === 'midnight-navy') {
    return {
      bannerBg: '#070E1A',
      bannerGradient: 'linear-gradient(135deg, #070E1A 0%, #0C1B33 62%, #0E6954 100%)',
      bannerText: '#FFFFFF',
      bannerSub: '#D7B158',
      accent: '#070E1A',
      accentSoft: '#EDF2F7',
      gold: '#D7B158',
      border: '#C8D0DC',
      logoSrc: '/brand/betterway-logo-horizontal-dark-transparent.svg',
      darkHeader: true,
    };
  }
  if (style === 'clean-alabaster') {
    return {
      bannerBg: '#F1EFE9',
      bannerGradient: 'linear-gradient(135deg, #FFFFFF 0%, #F1EFE9 100%)',
      bannerText: '#070E1A',
      bannerSub: '#0E6954',
      accent: '#0E6954',
      accentSoft: '#F6F4EF',
      gold: '#D7B158',
      border: '#DEDAD0',
      logoSrc: '/brand/betterway-logo-horizontal-light-transparent.svg',
      darkHeader: false,
    };
  }
  return {
    bannerBg: '#0E6954',
    bannerGradient: 'linear-gradient(135deg, #070E1A 0%, #0A4A3E 52%, #0E6954 100%)',
    bannerText: '#FFFFFF',
    bannerSub: '#ECD9A2',
    accent: '#0E6954',
    accentSoft: '#EDF7F4',
    gold: '#D7B158',
    border: '#C5E4DA',
    logoSrc: '/brand/betterway-logo-horizontal-dark-transparent.svg',
    darkHeader: true,
  };
}

export function CorporateLetterheadShell({
  docTitle,
  docCategory = 'UAE MORTGAGE ADVISORY',
  referenceCode,
  issueDate,
  advisorName = 'Betterway Advisory Desk',
  advisorTitle = 'CBUAE Mortgage Specialist',
  advisorEmail = BW_COMPANY_EMAIL,
  clientName,
  preset = 'executive-difc',
  visualStyle = 'emerald-gold',
  config,
  footerNote,
  printId,
  children,
}: CorporateLetterheadShellProps) {
  const details = corporateFooterDetails({
    company_name: config?.companyName,
    company_address: config?.address,
    company_phone: config?.phone,
    company_email: config?.email,
    company_website: config?.website,
    company_trade_license: config?.detLicence,
    company_dul: config?.dulNumber,
  });

  const tok = getStyleTokens(visualStyle);
  const formattedDate =
    issueDate ||
    new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  const showWatermark = config?.showWatermark !== false;
  const showFooter = config?.showFooter !== false;
  const refLabel = referenceCode?.trim() || `BW-REF-${new Date().getFullYear()}-000001`;

  return (
    <article
      id={printId}
      className="relative bg-white text-[#0B1320] border border-[#DEDAD0] rounded-2xl shadow-sm overflow-hidden print:rounded-none print:border-0 print:shadow-none"
      style={{
        fontFamily: "'IBM Plex Sans', 'Switzer', 'Segoe UI', Arial, sans-serif",
        WebkitPrintColorAdjust: 'exact',
        printColorAdjust: 'exact',
      }}
    >
      {/* Subtle architectural watermark */}
      {showWatermark && (
        <div
          aria-hidden="true"
          className="pointer-events-none select-none absolute inset-0 flex items-center justify-center opacity-[0.035] overflow-hidden"
        >
          <img src="/brand/betterway-icon.svg" alt="" className="w-72 h-72 object-contain" />
        </div>
      )}

      {/* Header per preset */}
      {preset === 'executive-difc' && (
        <header
          className="relative px-6 py-5 border-b-2"
          style={{
            background: tok.bannerGradient,
            color: tok.bannerText,
            borderBottomColor: tok.gold,
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3.5 min-w-0">
              <img
                src="/brand/betterway-icon.svg"
                alt="Betterway Mortgages"
                className="w-11 h-11 object-contain shrink-0 rounded-xl bg-white/10 p-1.5 border border-[#D7B158]/40"
              />
              <div className="min-w-0">
                <div
                  className="text-[10px] font-bold uppercase tracking-[0.22em]"
                  style={{ color: tok.bannerSub }}
                >
                  {docCategory}
                </div>
                <div className="text-base sm:text-lg font-extrabold tracking-tight leading-tight">
                  {details.name}
                </div>
                <div className="text-[11px] opacity-85">
                  DET Licence {details.detLicence} · DUL {details.dulNumber} · {BW_FEE_POLICY}
                </div>
              </div>
            </div>
            <div className="text-right space-y-1">
              <span
                className="inline-flex items-center px-2.5 py-1 rounded-md font-mono text-[11px] font-bold border"
                style={{
                  backgroundColor: tok.darkHeader ? 'rgba(215,177,88,0.16)' : '#070E1A',
                  color: '#D7B158',
                  borderColor: 'rgba(215,177,88,0.5)',
                }}
              >
                {refLabel}
              </span>
              <div className="text-[11px] opacity-85">Issued: {formattedDate}</div>
            </div>
          </div>
          <div className="mt-4 pt-3 border-t border-white/15 flex flex-wrap items-end justify-between gap-2">
            <div>
              <h1 className="text-lg sm:text-xl font-bold tracking-tight">{docTitle}</h1>
              {clientName && (
                <p className="text-xs opacity-90 mt-0.5">
                  Prepared exclusively for <strong>{clientName}</strong>
                </p>
              )}
            </div>
            <div className="text-right text-[11px] opacity-90">
              <div className="font-semibold">{advisorName}</div>
              <div className="opacity-80">
                {advisorTitle} · {advisorEmail}
              </div>
            </div>
          </div>
        </header>
      )}

      {preset === 'sovereign-minimal' && (
        <header className="relative px-6 pt-6 pb-4 border-b border-[#DEDAD0] bg-white">
          <div
            className="h-1.5 w-full rounded-full mb-4"
            style={{
              background: `linear-gradient(90deg, ${tok.accent} 0%, ${tok.accent} 65%, ${tok.gold} 65%, ${tok.gold} 100%)`,
            }}
          />
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-center gap-3">
              <img src="/brand/betterway-icon.svg" alt="Betterway Mortgages" className="w-9 h-9 object-contain" />
              <div>
                <div className="text-sm font-extrabold tracking-tight text-[#070E1A]">{details.name}</div>
                <div className="text-[10.5px] text-[#516075]">
                  {details.primaryWebsite} · DET {details.detLicence} · DUL {details.dulNumber}
                </div>
              </div>
            </div>
            <div className="text-right">
              <div className="font-mono text-[11px] font-bold text-[#0E6954] bg-[#EDF7F4] border border-[#C5E4DA] px-2.5 py-0.5 rounded-full inline-block">
                {refLabel}
              </div>
              <div className="text-[11px] text-[#516075] mt-1">{formattedDate}</div>
            </div>
          </div>
          <div className="mt-4 flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <div className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#8A6518]">
                {docCategory}
              </div>
              <h1 className="text-xl font-bold text-[#070E1A] tracking-tight">{docTitle}</h1>
            </div>
            <div className="text-xs text-[#516075] text-right">
              {clientName && (
                <div>
                  Client: <strong className="text-[#070E1A]">{clientName}</strong>
                </div>
              )}
              <div>
                Advisor: <strong className="text-[#070E1A]">{advisorName}</strong>
              </div>
            </div>
          </div>
        </header>
      )}

      {preset === 'banking-formal' && (
        <header className="relative px-6 py-5 bg-[#F8F7F4] border-b-2 border-[#070E1A]">
          <div className="flex flex-wrap items-center justify-between gap-4 pb-3.5 border-b border-[#DEDAD0]">
            <div className="flex items-center gap-3">
              <img
                src="/brand/betterway-logo-horizontal-light-transparent.svg"
                alt="Betterway Mortgages"
                className="h-8 object-contain"
              />
            </div>
            <div className="text-right text-[11px] text-[#516075]">
              <div className="font-bold text-[#070E1A]">{details.name}</div>
              <div>
                DET Licence: <strong>{details.detLicence}</strong> · DUL: <strong>{details.dulNumber}</strong>
              </div>
              <div>
                {details.phone} · {details.email}
              </div>
            </div>
          </div>
          <div className="mt-3.5 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div className="sm:col-span-2">
              <div className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#0E6954]">
                {docCategory}
              </div>
              <h1 className="text-lg font-extrabold text-[#070E1A] mt-0.5">{docTitle}</h1>
              {clientName && (
                <div className="text-xs text-[#516075] mt-0.5">
                  Applicant / Borrower: <strong className="text-[#070E1A]">{clientName}</strong>
                </div>
              )}
            </div>
            <div className="rounded-xl bg-white border border-[#DEDAD0] p-2.5 text-[11px] space-y-1">
              <div className="flex justify-between gap-2">
                <span className="text-[#516075]">Permanent Ref</span>
                <strong className="font-mono text-[#070E1A]">{refLabel}</strong>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#516075]">Issue Date</span>
                <strong className="text-[#070E1A]">{formattedDate}</strong>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#516075]">Advisor</span>
                <strong className="text-[#070E1A] truncate">{advisorName}</strong>
              </div>
            </div>
          </div>
        </header>
      )}

      {preset === 'arabic-bilingual' && (
        <header
          className="relative px-6 py-5 border-b-2"
          style={{
            background: tok.bannerGradient,
            color: tok.bannerText,
            borderBottomColor: tok.gold,
          }}
        >
          <div className="grid grid-cols-1 sm:grid-cols-3 items-center gap-3">
            <div className="text-left">
              <div className="text-sm font-extrabold tracking-tight">{details.name}</div>
              <div className="text-[10.5px] opacity-85">
                DET {details.detLicence} · DUL {details.dulNumber}
              </div>
              <div className="text-[10.5px] opacity-80">{details.primaryWebsite}</div>
            </div>
            <div className="flex flex-col items-center justify-center">
              <img
                src="/brand/betterway-icon.svg"
                alt="Betterway Mortgages"
                className="w-11 h-11 object-contain rounded-xl bg-white/10 p-1.5 border border-[#D7B158]/45"
              />
              <span className="mt-1.5 font-mono text-[10px] font-bold px-2 py-0.5 rounded bg-black/25 text-[#D7B158] border border-[#D7B158]/40">
                {refLabel}
              </span>
            </div>
            <div className="text-right" dir="rtl">
              <div className="text-sm font-extrabold">بيتروي لوساطة الرهن العقاري ذ.م.م</div>
              <div className="text-[10.5px] opacity-90">
                رخصة اقتصادية {details.detLicence} · الرقم الموحد {details.dulNumber}
              </div>
              <div className="text-[10.5px] opacity-80">دبي، الإمارات العربية المتحدة</div>
            </div>
          </div>
          <div className="mt-4 pt-3 border-t border-white/15 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div>
              <h1 className="text-base sm:text-lg font-bold">{docTitle}</h1>
              {clientName && <div className="opacity-90">Client / العميل: {clientName}</div>}
            </div>
            <div className="text-right text-[11px] opacity-90">
              <div>{advisorName}</div>
              <div>Date / التاريخ: {formattedDate}</div>
            </div>
          </div>
        </header>
      )}

      {/* Body */}
      <div className="relative z-10 px-6 py-5 space-y-5">{children}</div>

      {/* Corporate Footer */}
      {showFooter && (
        <footer className="relative z-10 mt-4 pt-3 border-t border-[#DEDAD0] bg-[#FAF9F6]">
          <div className="px-6 pb-3 grid grid-cols-1 sm:grid-cols-3 gap-3 text-[10.5px] text-[#516075]">
            <div>
              <div className="text-[9.5px] font-bold uppercase tracking-wider text-[#070E1A]">
                Headquarters
              </div>
              <div>{details.addressLine1}</div>
              <div>
                {details.addressLine2} · {BW_FEE_POLICY}
              </div>
            </div>
            <div className="sm:text-center">
              <div className="text-[9.5px] font-bold uppercase tracking-wider text-[#070E1A]">
                Direct Contact
              </div>
              <div>
                {details.phone} · {details.email}
              </div>
              <div className="font-bold text-[#0E6954]">{details.primaryWebsite}</div>
            </div>
            <div className="sm:text-right">
              <div className="text-[9.5px] font-bold uppercase tracking-wider text-[#070E1A]">
                Regulatory
              </div>
              <div>
                {details.name} · DET {details.detLicence}
              </div>
              <div>
                DUL {details.dulNumber} · Ref {refLabel}
              </div>
            </div>
          </div>
          {footerNote && (
            <div className="px-6 pb-2.5 text-[10px] text-[#516075] border-t border-[#EAE6DC] pt-2">
              {footerNote}
            </div>
          )}
          <div
            className="h-2.5 w-full"
            style={{
              background:
                'linear-gradient(135deg, #0E6954 0%, #0E6954 32%, #D7B158 32%, #D7B158 33.6%, #070E1A 33.6%, #070E1A 100%)',
            }}
          />
        </footer>
      )}
    </article>
  );
}

const escHtml = (v: string) =>
  String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

export interface StandaloneHtmlInput {
  docTitle: string;
  docCategory?: string;
  referenceCode: string;
  issueDate: string;
  advisorName: string;
  advisorEmail?: string;
  clientName?: string;
  executiveSummary?: string;
  advisorNote?: string;
  preset: LetterheadPreset;
  visualStyle: LetterheadVisualStyle;
  metrics?: Array<{ label: string; value: string; hint?: string }>;
  sections: Array<{
    title: string;
    type: 'kv' | 'table' | 'bullets' | 'text';
    headers?: string[];
    rows?: Array<string[]>;
    kv?: Array<{ label: string; value: string }>;
    bullets?: string[];
    text?: string;
  }>;
  footerNote?: string;
  forWord?: boolean;
}

/** Builds a self-contained A4 print-safe & MS Word-compatible HTML document with Betterway Sovereign DIFC letterhead. */
export function buildStandaloneLetterheadHtml(input: StandaloneHtmlInput): string {
  const tok = getStyleTokens(input.visualStyle);
  const details = corporateFooterDetails({});
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const iconUrl = `${origin}/brand/betterway-icon.svg`;

  const metricsHtml = input.metrics?.length
    ? `<table style="width:100%;border-collapse:separate;border-spacing:8px 0;margin:14px -8px">
        <tr>
          ${input.metrics
            .map(
              (m) => `<td style="width:${Math.floor(100 / input.metrics!.length)}%;background:#F7F6F2;border:1px solid #DEDAD0;border-top:3px solid ${tok.accent};border-radius:8px;padding:10px 12px;vertical-align:top">
                <div style="font-size:9px;font-weight:700;text-transform:uppercase;letter-spacing:0.08em;color:#516075">${escHtml(m.label)}</div>
                <div style="font-size:16px;font-weight:800;color:#070E1A;margin-top:4px">${escHtml(m.value)}</div>
                ${m.hint ? `<div style="font-size:10px;color:#516075;margin-top:2px">${escHtml(m.hint)}</div>` : ''}
              </td>`,
            )
            .join('')}
        </tr>
      </table>`
    : '';

  const summaryHtml = input.executiveSummary?.trim()
    ? `<div style="background:#EDF7F4;border-left:4px solid #0E6954;padding:10px 14px;border-radius:6px;margin:12px 0;font-size:12px;color:#0B1320">
        <div style="font-size:9.5px;font-weight:700;text-transform:uppercase;letter-spacing:0.12em;color:#0E6954;margin-bottom:4px">Executive Summary</div>
        <div>${escHtml(input.executiveSummary).replace(/\n/g, '<br/>')}</div>
      </div>`
    : '';

  const sectionsHtml = input.sections
    .map((sec) => {
      let body = '';
      if (sec.type === 'kv' && sec.kv?.length) {
        body = `<table style="width:100%;border-collapse:collapse;font-size:11.5px">
          ${sec.kv
            .map(
              (row, i) => `<tr style="background:${i % 2 === 0 ? '#FFFFFF' : '#FAF9F6'}">
                <td style="padding:6px 10px;border:1px solid #E6E2D8;color:#516075;width:42%;font-weight:600">${escHtml(row.label)}</td>
                <td style="padding:6px 10px;border:1px solid #E6E2D8;color:#070E1A;font-weight:700">${escHtml(row.value)}</td>
              </tr>`,
            )
            .join('')}
        </table>`;
      } else if (sec.type === 'table' && sec.headers?.length) {
        body = `<table style="width:100%;border-collapse:collapse;font-size:10.5px">
          <thead>
            <tr style="background:#070E1A;color:#FFFFFF">
              ${sec.headers
                .map(
                  (h) =>
                    `<th style="padding:7px 8px;border:1px solid #070E1A;text-align:left;font-weight:700">${escHtml(h)}</th>`,
                )
                .join('')}
            </tr>
          </thead>
          <tbody>
            ${(sec.rows ?? [])
              .map(
                (r, ri) => `<tr style="background:${ri % 2 === 0 ? '#FFFFFF' : '#FAF9F6'}">
                  ${r
                    .map(
                      (cell) =>
                        `<td style="padding:6px 8px;border:1px solid #E6E2D8;color:#0B1320">${escHtml(cell)}</td>`,
                    )
                    .join('')}
                </tr>`,
              )
              .join('')}
          </tbody>
        </table>`;
      } else if (sec.type === 'bullets' && sec.bullets?.length) {
        body = `<ul style="margin:4px 0 0 18px;padding:0;font-size:11.5px;color:#0B1320">
          ${sec.bullets.map((b) => `<li style="margin:4px 0">${escHtml(b)}</li>`).join('')}
        </ul>`;
      } else if (sec.text) {
        body = `<p style="margin:4px 0;font-size:11.5px;line-height:1.55;color:#0B1320">${escHtml(sec.text).replace(/\n/g, '<br/>')}</p>`;
      }

      return `<div style="margin-top:16px;page-break-inside:avoid">
        <div style="font-size:12px;font-weight:800;color:#070E1A;border-bottom:1.5px solid ${tok.gold};padding-bottom:4px;margin-bottom:8px;text-transform:uppercase;letter-spacing:0.06em">${escHtml(sec.title)}</div>
        ${body}
      </div>`;
    })
    .join('');

  const noteHtml = input.advisorNote?.trim()
    ? `<div style="margin-top:16px;padding:10px 12px;background:#FAF5E8;border:1px solid #E6D6AA;border-radius:6px;font-size:11px;color:#5B4D2A">
        <strong>Advisor Note:</strong> ${escHtml(input.advisorNote).replace(/\n/g, '<br/>')}
      </div>`
    : '';

  const arabicHeaderExtra =
    input.preset === 'arabic-bilingual'
      ? `<div style="font-size:11px;margin-top:2px;direction:rtl">بيتروي لوساطة الرهن العقاري ذ.م.م · رخصة ${escHtml(details.detLicence)}</div>`
      : '';

  const headerBg = input.preset === 'sovereign-minimal' || input.preset === 'banking-formal' ? '#F8F7F4' : tok.bannerBg;
  const headerFg = input.preset === 'sovereign-minimal' || input.preset === 'banking-formal' ? '#070E1A' : tok.bannerText;

  return `<!DOCTYPE html>
<html${input.forWord ? ' xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40"' : ''} lang="en">
<head>
  <meta charset="utf-8" />
  <title>${escHtml(input.docTitle)} — ${escHtml(input.referenceCode)}</title>
  <style>
    @page { size: A4; margin: 14mm; }
    body { margin: 0; padding: 18px; font-family: 'IBM Plex Sans', 'Segoe UI', Arial, sans-serif; color: #0B1320; background: #FFFFFF; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    .sheet { max-width: 820px; margin: 0 auto; border: 1px solid #DEDAD0; border-radius: 10px; overflow: hidden; }
    @media print { body { padding: 0; } .sheet { border: none; border-radius: 0; max-width: none; } }
  </style>
</head>
<body>
  <div class="sheet">
    <div style="background:${headerBg};color:${headerFg};padding:18px 22px;border-bottom:3px solid #D7B158">
      <table style="width:100%;border-collapse:collapse">
        <tr>
          <td style="vertical-align:middle">
            <div style="font-size:9.5px;font-weight:700;letter-spacing:0.18em;text-transform:uppercase;color:${headerFg === '#FFFFFF' ? '#ECD9A2' : '#0E6954'}">${escHtml(input.docCategory || 'UAE MORTGAGE ADVISORY')}</div>
            <div style="font-size:17px;font-weight:800;margin-top:2px">${escHtml(BW_COMPANY_NAME)}</div>
            <div style="font-size:10.5px;opacity:0.88">DET Licence ${escHtml(BW_DET_LICENCE)} · DUL ${escHtml(BW_DUL_NUMBER)} · ${escHtml(BW_FEE_POLICY)}</div>
            ${arabicHeaderExtra}
          </td>
          <td style="text-align:right;vertical-align:top">
            ${!input.forWord ? `<img src="${escHtml(iconUrl)}" alt="${escHtml(BW_TRADING_NAME)}" style="width:36px;height:36px;margin-bottom:4px" /><br/>` : ''}
            <span style="display:inline-block;padding:4px 9px;background:#070E1A;color:#D7B158;border:1px solid #D7B158;border-radius:5px;font-family:monospace;font-size:11px;font-weight:700">${escHtml(input.referenceCode)}</span>
            <div style="font-size:10px;margin-top:4px;opacity:0.85">Issued: ${escHtml(input.issueDate)}</div>
          </td>
        </tr>
      </table>
      <div style="margin-top:12px;padding-top:10px;border-top:1px solid rgba(215,177,88,0.35)">
        <div style="font-size:18px;font-weight:800">${escHtml(input.docTitle)}</div>
        <div style="font-size:11px;margin-top:3px;opacity:0.9">
          ${input.clientName ? `Prepared for: <strong>${escHtml(input.clientName)}</strong> · ` : ''}Advisor: <strong>${escHtml(input.advisorName)}</strong>${input.advisorEmail ? ` (${escHtml(input.advisorEmail)})` : ''}
        </div>
      </div>
    </div>
    <div style="padding:18px 22px">
      ${metricsHtml}
      ${summaryHtml}
      ${sectionsHtml}
      ${noteHtml}
    </div>
    <div style="border-top:1px solid #DEDAD0;background:#FAF9F6;padding:12px 22px;font-size:9.5px;color:#516075">
      <table style="width:100%;border-collapse:collapse">
        <tr>
          <td style="width:38%"><strong>HEADQUARTERS</strong><br/>${escHtml(BW_COMPANY_ADDRESS)}</td>
          <td style="width:32%;text-align:center"><strong>DIRECT CONTACT</strong><br/>${escHtml(BW_COMPANY_PHONE)} · ${escHtml(BW_COMPANY_EMAIL)}<br/><strong style="color:#0E6954">${escHtml(BW_COMPANY_PRIMARY_WEBSITE)}</strong></td>
          <td style="width:30%;text-align:right"><strong>REGULATORY</strong><br/>${escHtml(BW_COMPANY_NAME)}<br/>DET ${escHtml(BW_DET_LICENCE)} · DUL ${escHtml(BW_DUL_NUMBER)}</td>
        </tr>
      </table>
      ${input.footerNote ? `<div style="margin-top:8px;padding-top:6px;border-top:1px solid #EAE6DC">${escHtml(input.footerNote)}</div>` : ''}
    </div>
    <div style="height:8px;background:linear-gradient(135deg,#0E6954 0%,#0E6954 32%,#D7B158 32%,#D7B158 33.6%,#070E1A 33.6%,#070E1A 100%)"></div>
  </div>
</body>
</html>`;
}
