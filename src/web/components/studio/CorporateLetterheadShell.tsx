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
  showLogo?: boolean;
  showCompanyName?: boolean;
  showLicenses?: boolean;
  showContactBar?: boolean;
  showRefBadge?: boolean;
  showDate?: boolean;
  showTitle?: boolean;
  showSubtitle?: boolean;
  showClientBlock?: boolean;
  showDisclaimer?: boolean;
  showSignatureBlock?: boolean;
  showPageNumbers?: boolean;
  showWatermark?: boolean;
  showFooter?: boolean;
  watermarkText?: string;
  disclaimerText?: string;
  signatoryName?: string;
  signatoryTitle?: string;
}

export interface CorporateLetterheadShellProps {
  /** 'staff' documents (HR) leave out the client fee line. */
  audience?: 'client' | 'staff';
  docTitle: string;
  docSubtitle?: string;
  docCategory?: string;
  referenceCode: string;
  issueDate?: string;
  advisorName?: string;
  advisorTitle?: string;
  advisorEmail?: string;
  advisorPhone?: string;
  clientName?: string;
  clientPhone?: string;
  clientEmail?: string;
  preset?: LetterheadPreset;
  visualStyle?: LetterheadVisualStyle;
  config?: Partial<CorporateLetterheadConfig>;
  footerNote?: string;
  printId?: string;
  children: React.ReactNode;
}

export const DEFAULT_DISCLAIMER_TEXT = `${BW_COMPANY_NAME} (DET Licence ${BW_DET_LICENCE} · DUL ${BW_DUL_NUMBER}) operates in alignment with UAE Central Bank mortgage regulations. ${BW_FEE_POLICY}. All rates, LTV ratios, and DBR calculations are indicative and subject to final lender credit approval, property valuation, and official Facility Offer Letter (FOL).`;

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
  audience,
  docTitle,
  docSubtitle,
  docCategory = 'UAE MORTGAGE ADVISORY',
  referenceCode,
  issueDate,
  advisorName = 'Betterway Advisory Desk',
  advisorTitle = 'CBUAE Mortgage Specialist',
  advisorEmail = BW_COMPANY_EMAIL,
  advisorPhone = '',
  clientName,
  clientPhone,
  clientEmail,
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
  const feeLine = audience === 'staff' ? '' : ` · ${BW_FEE_POLICY}`;
  const showLogo = config?.showLogo !== false;
  const showCompanyName = config?.showCompanyName !== false;
  const showLicenses = config?.showLicenses !== false;
  const showContactBar = config?.showContactBar !== false;
  const showRefBadge = config?.showRefBadge !== false;
  const showDate = config?.showDate !== false;
  const showTitle = config?.showTitle !== false;
  const showSubtitle = config?.showSubtitle !== false;
  const showClientBlock = config?.showClientBlock !== false;
  const showDisclaimer = config?.showDisclaimer !== false;
  const showSignatureBlock = Boolean(config?.showSignatureBlock);
  const showPageNumbers = config?.showPageNumbers !== false;
  const showWatermark = config?.showWatermark !== false;
  const showFooter = config?.showFooter !== false;
  const refLabel = referenceCode?.trim() || `BW-REF-${new Date().getFullYear()}-000001`;
  const disclaimer = (config?.disclaimerText ?? DEFAULT_DISCLAIMER_TEXT).trim();
  const signatoryName = (config?.signatoryName || advisorName || 'Authorised Signatory').trim();
  const signatoryTitle = (config?.signatoryTitle || advisorTitle || details.name).trim();

  const clientContactLine = [clientPhone, clientEmail].filter(Boolean).join(' · ');
  const advisorContactLine = [advisorTitle, advisorPhone, advisorEmail].filter(Boolean).join(' · ');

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
          className="pointer-events-none select-none absolute inset-0 flex flex-col items-center justify-center opacity-[0.04] overflow-hidden gap-2"
        >
          <img src="/brand/betterway-icon.svg" alt="" className="w-72 h-72 object-contain" />
          {config?.watermarkText && (
            <div className="text-xl font-black uppercase tracking-[0.28em] text-[#070E1A] -rotate-12">
              {config.watermarkText}
            </div>
          )}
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
              {showLogo && (
                <img
                  src="/brand/betterway-icon.svg"
                  alt="Betterway Mortgages"
                  className="w-11 h-11 object-contain shrink-0 rounded-xl bg-white/10 p-1.5 border border-[#D7B158]/40"
                />
              )}
              <div className="min-w-0">
                <div
                  className="text-[10px] font-bold uppercase tracking-[0.22em]"
                  style={{ color: tok.bannerSub }}
                >
                  {docCategory}
                </div>
                {showCompanyName && (
                  <div className="text-base sm:text-lg font-extrabold tracking-tight leading-tight">
                    {details.name}
                  </div>
                )}
                {showLicenses && (
                  <div className="text-[11px] opacity-85">
                    DET Licence {details.detLicence} · DUL {details.dulNumber}{feeLine}
                  </div>
                )}
                {showContactBar && (
                  <div className="text-[10.5px] opacity-80">
                    {details.phone} · {details.email} · {details.primaryWebsite}
                  </div>
                )}
              </div>
            </div>
            {(showRefBadge || showDate) && (
              <div className="text-right space-y-1">
                {showRefBadge && (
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
                )}
                {showDate && <div className="text-[11px] opacity-85">Issued: {formattedDate}</div>}
              </div>
            )}
          </div>
          {(showTitle || showSubtitle || showClientBlock) && (
            <div className="mt-4 pt-3 border-t border-white/15 flex flex-wrap items-end justify-between gap-2">
              <div>
                {showTitle && <h1 className="text-lg sm:text-xl font-bold tracking-tight">{docTitle}</h1>}
                {showSubtitle && docSubtitle && (
                  <p className="text-xs opacity-90 mt-0.5">{docSubtitle}</p>
                )}
                {showClientBlock && clientName && (
                  <p className="text-xs opacity-90 mt-0.5">
                    Prepared exclusively for <strong>{clientName}</strong>
                    {clientContactLine ? <span className="opacity-80"> ({clientContactLine})</span> : null}
                  </p>
                )}
              </div>
              {showClientBlock && (
                <div className="text-right text-[11px] opacity-90">
                  <div className="font-semibold">{advisorName}</div>
                  {advisorContactLine && <div className="opacity-80">{advisorContactLine}</div>}
                </div>
              )}
            </div>
          )}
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
              {showLogo && (
                <img src="/brand/betterway-icon.svg" alt="Betterway Mortgages" className="w-9 h-9 object-contain" />
              )}
              <div>
                {showCompanyName && (
                  <div className="text-sm font-extrabold tracking-tight text-[#070E1A]">{details.name}</div>
                )}
                {showLicenses && (
                  <div className="text-[10.5px] text-[#516075]">
                    DET {details.detLicence} · DUL {details.dulNumber}{feeLine}
                  </div>
                )}
                {showContactBar && (
                  <div className="text-[10.5px] text-[#0E6954]">
                    {details.phone} · {details.email} · {details.primaryWebsite}
                  </div>
                )}
              </div>
            </div>
            {(showRefBadge || showDate) && (
              <div className="text-right">
                {showRefBadge && (
                  <div className="font-mono text-[11px] font-bold text-[#0E6954] bg-[#EDF7F4] border border-[#C5E4DA] px-2.5 py-0.5 rounded-full inline-block">
                    {refLabel}
                  </div>
                )}
                {showDate && <div className="text-[11px] text-[#516075] mt-1">{formattedDate}</div>}
              </div>
            )}
          </div>
          {(showTitle || showSubtitle || showClientBlock) && (
            <div className="mt-4 flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <div className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#8A6518]">
                  {docCategory}
                </div>
                {showTitle && <h1 className="text-xl font-bold text-[#070E1A] tracking-tight">{docTitle}</h1>}
                {showSubtitle && docSubtitle && (
                  <p className="text-xs text-[#516075] mt-0.5">{docSubtitle}</p>
                )}
              </div>
              {showClientBlock && (
                <div className="text-xs text-[#516075] text-right">
                  {clientName && (
                    <div>
                      Client: <strong className="text-[#070E1A]">{clientName}</strong>
                      {clientContactLine ? <span className="text-[10.5px]"> ({clientContactLine})</span> : null}
                    </div>
                  )}
                  <div>
                    Advisor: <strong className="text-[#070E1A]">{advisorName}</strong>
                    {advisorPhone ? <span className="text-[10.5px]"> · {advisorPhone}</span> : null}
                  </div>
                </div>
              )}
            </div>
          )}
        </header>
      )}

      {preset === 'banking-formal' && (
        <header className="relative px-6 py-5 bg-[#F8F7F4] border-b-2 border-[#070E1A]">
          <div className="flex flex-wrap items-center justify-between gap-4 pb-3.5 border-b border-[#DEDAD0]">
            <div className="flex items-center gap-3">
              {showLogo && (
                <img
                  src="/brand/betterway-logo-horizontal-light-transparent.svg"
                  alt="Betterway Mortgages"
                  className="h-8 object-contain"
                />
              )}
            </div>
            <div className="text-right text-[11px] text-[#516075]">
              {showCompanyName && <div className="font-bold text-[#070E1A]">{details.name}</div>}
              {showLicenses && (
                <div>
                  DET Licence: <strong>{details.detLicence}</strong> · DUL: <strong>{details.dulNumber}</strong>
                </div>
              )}
              {showContactBar && (
                <div>
                  {details.phone} · {details.email} · {details.primaryWebsite}
                </div>
              )}
            </div>
          </div>
          {(showTitle || showSubtitle || showClientBlock || showRefBadge || showDate) && (
            <div className="mt-3.5 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div className="sm:col-span-2">
                <div className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#0E6954]">
                  {docCategory}
                </div>
                {showTitle && <h1 className="text-lg font-extrabold text-[#070E1A] mt-0.5">{docTitle}</h1>}
                {showSubtitle && docSubtitle && (
                  <p className="text-xs text-[#516075] mt-0.5">{docSubtitle}</p>
                )}
                {showClientBlock && clientName && (
                  <div className="text-xs text-[#516075] mt-0.5">
                    Applicant / Borrower: <strong className="text-[#070E1A]">{clientName}</strong>
                    {clientContactLine ? <span> · {clientContactLine}</span> : null}
                  </div>
                )}
              </div>
              {(showRefBadge || showDate || showClientBlock) && (
                <div className="rounded-xl bg-white border border-[#DEDAD0] p-2.5 text-[11px] space-y-1">
                  {showRefBadge && (
                    <div className="flex justify-between gap-2">
                      <span className="text-[#516075]">Permanent Ref</span>
                      <strong className="font-mono text-[#070E1A]">{refLabel}</strong>
                    </div>
                  )}
                  {showDate && (
                    <div className="flex justify-between gap-2">
                      <span className="text-[#516075]">Issue Date</span>
                      <strong className="text-[#070E1A]">{formattedDate}</strong>
                    </div>
                  )}
                  {showClientBlock && (
                    <div className="flex justify-between gap-2">
                      <span className="text-[#516075]">Advisor</span>
                      <strong className="text-[#070E1A] truncate">{advisorName}</strong>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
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
              {showCompanyName && <div className="text-sm font-extrabold tracking-tight">{details.name}</div>}
              {showLicenses && (
                <div className="text-[10.5px] opacity-85">
                  DET {details.detLicence} · DUL {details.dulNumber}
                </div>
              )}
              {showContactBar && <div className="text-[10.5px] opacity-80">{details.phone} · {details.primaryWebsite}</div>}
            </div>
            <div className="flex flex-col items-center justify-center">
              {showLogo && (
                <img
                  src="/brand/betterway-icon.svg"
                  alt="Betterway Mortgages"
                  className="w-11 h-11 object-contain rounded-xl bg-white/10 p-1.5 border border-[#D7B158]/45"
                />
              )}
              {showRefBadge && (
                <span className="mt-1.5 font-mono text-[10px] font-bold px-2 py-0.5 rounded bg-black/25 text-[#D7B158] border border-[#D7B158]/40">
                  {refLabel}
                </span>
              )}
            </div>
            <div className="text-right" dir="rtl">
              {showCompanyName && <div className="text-sm font-extrabold">بيتروي لوساطة الرهن العقاري ذ.م.م</div>}
              {showLicenses && (
                <div className="text-[10.5px] opacity-90">
                  رخصة اقتصادية {details.detLicence} · الرقم الموحد {details.dulNumber}
                </div>
              )}
              {showContactBar && <div className="text-[10.5px] opacity-80">دبي، الإمارات العربية المتحدة</div>}
            </div>
          </div>
          {(showTitle || showSubtitle || showClientBlock || showDate) && (
            <div className="mt-4 pt-3 border-t border-white/15 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div>
                {showTitle && <h1 className="text-base sm:text-lg font-bold">{docTitle}</h1>}
                {showSubtitle && docSubtitle && <div className="opacity-85 text-[11px]">{docSubtitle}</div>}
                {showClientBlock && clientName && (
                  <div className="opacity-90">
                    Client / العميل: {clientName}
                    {clientContactLine ? ` (${clientContactLine})` : ''}
                  </div>
                )}
              </div>
              <div className="text-right text-[11px] opacity-90">
                {showClientBlock && <div>{advisorName}</div>}
                {showDate && <div>Date / التاريخ: {formattedDate}</div>}
              </div>
            </div>
          )}
        </header>
      )}

      {/* Body */}
      <div className="relative z-10 px-6 py-5 space-y-5">
        {children}

        {/* Optional Authorised Signature & Corporate Seal Block */}
        {showSignatureBlock && (
          <div className="mt-6 pt-4 border-t border-[#DEDAD0] flex flex-wrap items-end justify-between gap-4">
            <div>
              <div className="text-[10px] font-bold uppercase tracking-wider text-[#516075]">
                Authorised Signatory
              </div>
              <div className="mt-8 border-t border-[#070E1A] pt-1.5 min-w-[200px]">
                <div className="text-xs font-bold text-[#070E1A]">{signatoryName}</div>
                <div className="text-[10.5px] text-[#516075]">{signatoryTitle}</div>
              </div>
            </div>
            <div className="rounded-xl border-2 border-[#0E6954] px-4 py-2 text-center bg-[#EDF7F4]/60">
              <div className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-[#0E6954]">
                Corporate Seal
              </div>
              <div className="text-[10px] font-bold text-[#070E1A] mt-0.5">{details.name}</div>
              <div className="text-[9.5px] font-mono text-[#516075]">
                DET {details.detLicence} · DUL {details.dulNumber}
              </div>
            </div>
          </div>
        )}

        {/* Optional Regulatory Disclaimer */}
        {showDisclaimer && disclaimer && (
          <div className="rounded-xl bg-[#F8F7F4] border border-[#E6E2D8] px-3.5 py-2.5 text-[10px] leading-relaxed text-[#516075]">
            <strong className="text-[#070E1A] uppercase tracking-wider mr-1.5">Disclaimer:</strong>
            {disclaimer}
          </div>
        )}
      </div>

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
                {details.addressLine2}{feeLine}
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
                DUL {details.dulNumber}
                {showRefBadge ? ` · Ref ${refLabel}` : ''}
              </div>
            </div>
          </div>
          {(footerNote || showPageNumbers) && (
            <div className="px-6 pb-2.5 text-[10px] text-[#516075] border-t border-[#EAE6DC] pt-2 flex flex-wrap items-center justify-between gap-2">
              <span>{footerNote || ''}</span>
              {showPageNumbers && <span className="font-mono text-[9.5px] opacity-80">Page 1 of 1</span>}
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

export interface StandaloneHtmlVisibility {
  showLogo?: boolean;
  showCompanyName?: boolean;
  showLicenses?: boolean;
  showContactBar?: boolean;
  showRefBadge?: boolean;
  showDate?: boolean;
  showTitle?: boolean;
  showSubtitle?: boolean;
  showClientBlock?: boolean;
  showExecutiveSummary?: boolean;
  showKpiStrip?: boolean;
  showTables?: boolean;
  showNotes?: boolean;
  showDisclaimer?: boolean;
  showSignatureBlock?: boolean;
  showFooter?: boolean;
  showPageNumbers?: boolean;
  showWatermark?: boolean;
}

export interface StandaloneHtmlInput {
  audience?: 'client' | 'staff';
  docTitle: string;
  docSubtitle?: string;
  docCategory?: string;
  companyName?: string;
  detLicence?: string;
  dulNumber?: string;
  companyPhone?: string;
  companyEmail?: string;
  companyWebsite?: string;
  companyAddress?: string;
  referenceCode: string;
  issueDate: string;
  advisorName: string;
  advisorTitle?: string;
  advisorPhone?: string;
  advisorEmail?: string;
  clientName?: string;
  clientPhone?: string;
  clientEmail?: string;
  executiveSummary?: string;
  advisorNote?: string;
  disclaimerText?: string;
  signatoryName?: string;
  signatoryTitle?: string;
  watermarkText?: string;
  preset: LetterheadPreset;
  visualStyle: LetterheadVisualStyle;
  visibility?: StandaloneHtmlVisibility;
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
  const vis = input.visibility ?? {};
  const details = corporateFooterDetails({
    company_name: input.companyName,
    company_address: input.companyAddress,
    company_phone: input.companyPhone,
    company_email: input.companyEmail,
    company_website: input.companyWebsite,
    company_trade_license: input.detLicence,
    company_dul: input.dulNumber,
  });
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const iconUrl = `${origin}/brand/betterway-icon.svg`;

  const showLogo = vis.showLogo !== false;
  const showCompanyName = vis.showCompanyName !== false;
  const showLicenses = vis.showLicenses !== false;
  const showContactBar = vis.showContactBar !== false;
  const showRefBadge = vis.showRefBadge !== false;
  const showDate = vis.showDate !== false;
  const showTitle = vis.showTitle !== false;
  const showSubtitle = vis.showSubtitle !== false;
  const showClientBlock = vis.showClientBlock !== false;
  const showKpiStrip = vis.showKpiStrip !== false;
  const showExecutiveSummary = vis.showExecutiveSummary !== false;
  const showTables = vis.showTables !== false;
  const showNotes = vis.showNotes !== false;
  const showDisclaimer = vis.showDisclaimer !== false;
  const showSignatureBlock = Boolean(vis.showSignatureBlock);
  const showFooter = vis.showFooter !== false;
  const showPageNumbers = vis.showPageNumbers !== false;
  const showWatermark = vis.showWatermark !== false;

  const metricsHtml =
    showKpiStrip && input.metrics?.length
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

  const summaryHtml =
    showExecutiveSummary && input.executiveSummary?.trim()
      ? `<div style="background:#EDF7F4;border-left:4px solid #0E6954;padding:10px 14px;border-radius:6px;margin:12px 0;font-size:12px;color:#0B1320">
        <div style="font-size:9.5px;font-weight:700;text-transform:uppercase;letter-spacing:0.12em;color:#0E6954;margin-bottom:4px">${input.audience === 'staff' ? 'Statement' : 'Executive Summary'}</div>
        <div>${escHtml(input.executiveSummary).replace(/\n/g, '<br/>')}</div>
      </div>`
      : '';

  const sectionsHtml = input.sections
    .filter((sec) => showTables || sec.type !== 'table')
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

  const noteHtml =
    showNotes && input.advisorNote?.trim()
      ? `<div style="margin-top:16px;padding:10px 12px;background:#FAF5E8;border:1px solid #E6D6AA;border-radius:6px;font-size:11px;color:#5B4D2A">
        <strong>${input.audience === 'staff' ? 'Note' : 'Advisor Note'}:</strong> ${escHtml(input.advisorNote).replace(/\n/g, '<br/>')}
      </div>`
      : '';

  const signatureHtml = showSignatureBlock
    ? `<table style="width:100%;border-collapse:collapse;margin-top:24px;border-top:1px solid #DEDAD0;padding-top:14px">
        <tr>
          <td style="vertical-align:bottom;padding-top:14px">
            <div style="font-size:9.5px;font-weight:700;text-transform:uppercase;letter-spacing:0.1em;color:#516075">Authorised Signatory</div>
            <div style="margin-top:28px;border-top:1px solid #070E1A;width:210px;padding-top:4px;font-size:11.5px;font-weight:700;color:#070E1A">${escHtml(input.signatoryName || input.advisorName)}</div>
            <div style="font-size:10px;color:#516075">${escHtml(input.signatoryTitle || input.advisorTitle || details.name)}</div>
          </td>
          <td style="text-align:right;vertical-align:bottom;padding-top:14px">
            <div style="display:inline-block;border:2px solid #0E6954;border-radius:8px;padding:8px 14px;text-align:center;background:#EDF7F4">
              <div style="font-size:9.5px;font-weight:800;letter-spacing:0.12em;color:#0E6954">CORPORATE SEAL</div>
              <div style="font-size:10px;font-weight:700;color:#070E1A;margin-top:2px">${escHtml(details.name)}</div>
              <div style="font-size:9px;color:#516075;font-family:monospace">DET ${escHtml(details.detLicence)} · DUL ${escHtml(details.dulNumber)}</div>
            </div>
          </td>
        </tr>
      </table>`
    : '';

  const disclaimerBody = (input.disclaimerText ?? DEFAULT_DISCLAIMER_TEXT).trim();
  const disclaimerHtml =
    showDisclaimer && disclaimerBody
      ? `<div style="margin-top:14px;padding:8px 12px;background:#F8F7F4;border:1px solid #E6E2D8;border-radius:6px;font-size:9.5px;line-height:1.45;color:#516075">
        <strong style="color:#070E1A">DISCLAIMER:</strong> ${escHtml(disclaimerBody)}
      </div>`
      : '';

  const arabicHeaderExtra =
    input.preset === 'arabic-bilingual' && showCompanyName
      ? `<div style="font-size:11px;margin-top:2px;direction:rtl">بيتروي لوساطة الرهن العقاري ذ.م.م · رخصة ${escHtml(details.detLicence)}</div>`
      : '';

  const headerBg = input.preset === 'sovereign-minimal' || input.preset === 'banking-formal' ? '#F8F7F4' : tok.bannerBg;
  const headerFg = input.preset === 'sovereign-minimal' || input.preset === 'banking-formal' ? '#070E1A' : tok.bannerText;

  const clientDetailsText = [input.clientName, input.clientPhone, input.clientEmail].filter(Boolean).join(' · ');
  const advisorDetailsText = [input.advisorName, input.advisorPhone, input.advisorEmail].filter(Boolean).join(' · ');

  const watermarkHtml =
    showWatermark && !input.forWord
      ? `<div style="position:fixed;top:44%;left:15%;right:15%;text-align:center;transform:rotate(-24deg);font-size:32px;font-weight:800;letter-spacing:0.18em;color:rgba(14,105,84,0.05);pointer-events:none;z-index:0">${escHtml(input.watermarkText || details.name)}</div>`
      : '';

  const footerHtml = showFooter
    ? `<div style="border-top:1px solid #DEDAD0;background:#FAF9F6;padding:12px 22px;font-size:9.5px;color:#516075">
      <table style="width:100%;border-collapse:collapse">
        <tr>
          <td style="width:38%"><strong>HEADQUARTERS</strong><br/>${escHtml(details.addressLine1)}<br/>${escHtml(details.addressLine2)}</td>
          <td style="width:32%;text-align:center"><strong>DIRECT CONTACT</strong><br/>${escHtml(details.phone)} · ${escHtml(details.email)}<br/><strong style="color:#0E6954">${escHtml(details.primaryWebsite)}</strong></td>
          <td style="width:30%;text-align:right"><strong>REGULATORY</strong><br/>${escHtml(details.name)}<br/>DET ${escHtml(details.detLicence)} · DUL ${escHtml(details.dulNumber)}</td>
        </tr>
      </table>
      ${
        input.footerNote || showPageNumbers
          ? `<div style="margin-top:8px;padding-top:6px;border-top:1px solid #EAE6DC;display:flex;justify-content:space-between">
              <span>${escHtml(input.footerNote || '')}</span>
              ${showPageNumbers ? `<span style="font-family:monospace">Page 1 of 1</span>` : ''}
            </div>`
          : ''
      }
    </div>
    <div style="height:8px;background:linear-gradient(135deg,#0E6954 0%,#0E6954 32%,#D7B158 32%,#D7B158 33.6%,#070E1A 33.6%,#070E1A 100%)"></div>`
    : '';

  return `<!DOCTYPE html>
<html${input.forWord ? ' xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40"' : ''} lang="en">
<head>
  <meta charset="utf-8" />
  <title>${escHtml(input.docTitle)} — ${escHtml(input.referenceCode)}</title>
  <style>
    @page { size: A4; margin: 14mm; ${showPageNumbers ? '@bottom-right { content: "Page " counter(page) " of " counter(pages); font-size: 9px; color: #516075; }' : ''} }
    body { margin: 0; padding: 18px; font-family: 'IBM Plex Sans', 'Segoe UI', Arial, sans-serif; color: #0B1320; background: #FFFFFF; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    .sheet { position: relative; max-width: 820px; margin: 0 auto; border: 1px solid #DEDAD0; border-radius: 10px; overflow: hidden; }
    @media print { body { padding: 0; } .sheet { border: none; border-radius: 0; max-width: none; } }
  </style>
</head>
<body>
  ${watermarkHtml}
  <div class="sheet">
    <div style="background:${headerBg};color:${headerFg};padding:18px 22px;border-bottom:3px solid #D7B158">
      <table style="width:100%;border-collapse:collapse">
        <tr>
          <td style="vertical-align:middle">
            <div style="font-size:9.5px;font-weight:700;letter-spacing:0.18em;text-transform:uppercase;color:${headerFg === '#FFFFFF' ? '#ECD9A2' : '#0E6954'}">${escHtml(input.docCategory || 'UAE MORTGAGE ADVISORY')}</div>
            ${showCompanyName ? `<div style="font-size:17px;font-weight:800;margin-top:2px">${escHtml(details.name || BW_COMPANY_NAME)}</div>` : ''}
            ${showLicenses ? `<div style="font-size:10.5px;opacity:0.88">DET Licence ${escHtml(details.detLicence || BW_DET_LICENCE)} · DUL ${escHtml(details.dulNumber || BW_DUL_NUMBER)}${input.audience === 'staff' ? '' : ` · ${escHtml(BW_FEE_POLICY)}`}</div>` : ''}
            ${showContactBar ? `<div style="font-size:10px;opacity:0.82;margin-top:2px">${escHtml(details.phone || BW_COMPANY_PHONE)} · ${escHtml(details.email || BW_COMPANY_EMAIL)} · ${escHtml(details.primaryWebsite || BW_COMPANY_PRIMARY_WEBSITE)}</div>` : ''}
            ${arabicHeaderExtra}
          </td>
          <td style="text-align:right;vertical-align:top">
            ${showLogo && !input.forWord ? `<img src="${escHtml(iconUrl)}" alt="${escHtml(BW_TRADING_NAME)}" style="width:36px;height:36px;margin-bottom:4px" /><br/>` : ''}
            ${showRefBadge ? `<span style="display:inline-block;padding:4px 9px;background:#070E1A;color:#D7B158;border:1px solid #D7B158;border-radius:5px;font-family:monospace;font-size:11px;font-weight:700">${escHtml(input.referenceCode)}</span>` : ''}
            ${showDate ? `<div style="font-size:10px;margin-top:4px;opacity:0.85">Issued: ${escHtml(input.issueDate)}</div>` : ''}
          </td>
        </tr>
      </table>
      ${
        showTitle || showSubtitle || showClientBlock
          ? `<div style="margin-top:12px;padding-top:10px;border-top:1px solid rgba(215,177,88,0.35)">
              ${showTitle ? `<div style="font-size:18px;font-weight:800">${escHtml(input.docTitle)}</div>` : ''}
              ${showSubtitle && input.docSubtitle ? `<div style="font-size:11.5px;margin-top:2px;opacity:0.88">${escHtml(input.docSubtitle)}</div>` : ''}
              ${
                showClientBlock
                  ? `<div style="font-size:11px;margin-top:3px;opacity:0.9">
                      ${clientDetailsText ? `Prepared for: <strong>${escHtml(clientDetailsText)}</strong> · ` : ''}Advisor: <strong>${escHtml(advisorDetailsText)}</strong>
                    </div>`
                  : ''
              }
            </div>`
          : ''
      }
    </div>
    <div style="padding:18px 22px;position:relative;z-index:1">
      ${metricsHtml}
      ${summaryHtml}
      ${sectionsHtml}
      ${noteHtml}
      ${signatureHtml}
      ${disclaimerHtml}
    </div>
    ${footerHtml}
  </div>
</body>
</html>`;
}
