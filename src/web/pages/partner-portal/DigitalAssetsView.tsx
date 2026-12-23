import React, { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import { Download, FileText, Printer, RotateCcw } from 'lucide-react';
import { apiGet } from '../../lib/api';
import { BW_COMPANY_PHONE } from '../../../shared/corporate-footer';
import { Card, Field, QuietButton, MainButton, inputClass, PP } from './ui';
import { PageHeader } from '../../ui/kit';
import type { PartnerSession } from './types';

/** Everything a template needs; the partner can edit the text before downloading. */
export interface AssetData {
  headline: string;
  subline: string;
  name: string;
  company: string;
  phone: string;
  email: string;
  code: string;
  link: string;
  rate: string;
  eibor: string;
  asOf: string;
  logo: string; // data URL (light logo for dark backgrounds)
  qr: string; // data URL, empty when the partner has no client link
}

interface Template {
  id: string;
  name: string;
  use: string;
  w: number;
  h: number;
  headline: string;
  subline: string;
  render: (d: AssetData, t: Template) => string;
}

const NAVY = '#070E1A';
const GOLD = '#D7B158';
const EMERALD = '#0E6954';
const FONT = "Helvetica Neue, Helvetica, Arial, sans-serif";

export function esc(s: string): string {
  return s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c] as string);
}

/** Greedy word wrap by an average glyph width (0.52em), good enough for headline-sized text. */
export function wrap(text: string, fontSize: number, maxWidth: number, maxLines = 4): string[] {
  const perLine = Math.max(6, Math.floor(maxWidth / (fontSize * 0.52)));
  const lines: string[] = [];
  let line = '';
  for (const word of text.trim().split(/\s+/)) {
    const next = line ? `${line} ${word}` : word;
    if (next.length > perLine && line) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  if (line) lines.push(line);
  if (lines.length > maxLines) {
    lines.length = maxLines;
    lines[maxLines - 1] = `${lines[maxLines - 1].replace(/[.,;:]?$/, '')}…`;
  }
  return lines;
}

function textBlock(text: string, x: number, y: number, size: number, maxW: number, opts: { color?: string; weight?: number; lh?: number; max?: number; anchor?: string } = {}): string {
  const lines = wrap(text, size, maxW, opts.max ?? 4);
  const lh = size * (opts.lh ?? 1.12);
  return `<text x="${x}" y="${y}" font-family="${FONT}" font-size="${size}" font-weight="${opts.weight ?? 700}" fill="${opts.color ?? '#fff'}" text-anchor="${opts.anchor ?? 'start'}">${lines
    .map((l, i) => `<tspan x="${x}" dy="${i === 0 ? 0 : lh}">${esc(l)}</tspan>`)
    .join('')}</text>`;
}

function backdrop(w: number, h: number): string {
  return `<defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0B1A2C"/><stop offset="0.6" stop-color="${NAVY}"/><stop offset="1" stop-color="#0A2B25"/></linearGradient>
    <radialGradient id="glow" cx="0.85" cy="0.1" r="0.7"><stop offset="0" stop-color="${EMERALD}" stop-opacity="0.55"/><stop offset="1" stop-color="${EMERALD}" stop-opacity="0"/></radialGradient>
    <linearGradient id="gold" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#F3DFA2"/><stop offset="1" stop-color="#B8913A"/></linearGradient>
  </defs>
  <rect width="${w}" height="${h}" fill="url(#bg)"/><rect width="${w}" height="${h}" fill="url(#glow)"/>`;
}

function logo(d: AssetData, x: number, y: number, h: number): string {
  return d.logo ? `<image href="${d.logo}" x="${x}" y="${y}" height="${h}" width="${h * 3.75}" preserveAspectRatio="xMinYMid meet"/>` : '';
}

function contactBlock(d: AssetData, x: number, y: number, size: number, color = '#fff'): string {
  const rows = [d.name, d.company, d.phone, d.email].filter(Boolean);
  return rows
    .map((r, i) => `<text x="${x}" y="${y + i * size * 1.45}" font-family="${FONT}" font-size="${i === 0 ? size * 1.15 : size}" font-weight="${i === 0 ? 700 : 400}" fill="${i === 0 ? color : '#C2CCD9'}">${esc(r)}</text>`)
    .join('');
}

function qrBlock(d: AssetData, x: number, y: number, size: number, caption: string): string {
  if (!d.qr) return '';
  return `<rect x="${x - 14}" y="${y - 14}" width="${size + 28}" height="${size + 28}" rx="18" fill="#fff"/>
    <image href="${d.qr}" x="${x}" y="${y}" width="${size}" height="${size}"/>
    <text x="${x + size / 2}" y="${y + size + 52}" font-family="${FONT}" font-size="${Math.round(size / 9)}" fill="#C2CCD9" text-anchor="middle">${esc(caption)}</text>`;
}

function footer(w: number, h: number, size: number): string {
  return `<text x="${w / 2}" y="${h - size * 1.6}" font-family="${FONT}" font-size="${size}" fill="#8592A6" text-anchor="middle">In partnership with Betterway Mortgage Broker L.L.C · DET 1193921 · ${esc(BW_COMPANY_PHONE)}</text>`;
}

const TEMPLATES: Template[] = [
  {
    id: 'post',
    name: 'Instagram post',
    use: '1080 × 1080 · feed, WhatsApp, Facebook',
    w: 1080,
    h: 1080,
    headline: 'Know your budget before you view.',
    subline: 'Mortgage pre-approval with 24 UAE banks compared. No fee to apply.',
    render: (d, t) => `${backdrop(t.w, t.h)}
      ${logo(d, 80, 70, 64)}
      <rect x="80" y="210" width="120" height="8" rx="4" fill="url(#gold)"/>
      ${textBlock(d.headline, 80, 320, 88, 900, { max: 3 })}
      ${textBlock(d.subline, 80, 640, 38, 880, { weight: 400, color: '#C2CCD9', lh: 1.3, max: 3 })}
      <rect x="80" y="${d.qr ? 790 : 820}" width="${d.qr ? 640 : 920}" height="1.5" fill="#ffffff" opacity="0.18"/>
      ${contactBlock(d, 80, 860, 30)}
      ${qrBlock(d, 840, 790, 160, 'Scan to apply')}
      ${footer(t.w, t.h, 20)}`,
  },
  {
    id: 'rates',
    name: 'Rate update',
    use: '1080 × 1080 · this week’s rates',
    w: 1080,
    h: 1080,
    headline: 'Dubai home loan rates this week',
    subline: 'Fixed and variable offers from 24 UAE banks. Ask me for your exact rate.',
    render: (d, t) => `${backdrop(t.w, t.h)}
      ${logo(d, 80, 70, 64)}
      ${textBlock(d.headline, 80, 250, 66, 920, { max: 2 })}
      <rect x="80" y="400" width="440" height="250" rx="32" fill="#ffffff" fill-opacity="0.06" stroke="${GOLD}" stroke-opacity="0.5"/>
      <text x="120" y="470" font-family="${FONT}" font-size="30" fill="#C2CCD9">Fixed rates from</text>
      <text x="120" y="590" font-family="${FONT}" font-size="104" font-weight="700" fill="url(#gold)">${esc(d.rate)}</text>
      <rect x="560" y="400" width="440" height="250" rx="32" fill="#ffffff" fill-opacity="0.06" stroke="#ffffff" stroke-opacity="0.15"/>
      <text x="600" y="470" font-family="${FONT}" font-size="30" fill="#C2CCD9">3-month EIBOR</text>
      <text x="600" y="590" font-family="${FONT}" font-size="104" font-weight="700" fill="#fff">${esc(d.eibor)}</text>
      ${textBlock(d.subline, 80, 730, 34, 880, { weight: 400, color: '#C2CCD9', lh: 1.3, max: 2 })}
      ${contactBlock(d, 80, 830, 26)}
      ${qrBlock(d, 880, 810, 120, 'Scan to apply')}
      <text x="80" y="${t.h - 40}" font-family="${FONT}" font-size="19" fill="#8592A6">Rates as of ${esc(d.asOf)}. Subject to bank approval. Betterway Mortgage Broker L.L.C, DET 1193921.</text>`,
  },
  {
    id: 'story',
    name: 'Story / Status',
    use: '1080 × 1920 · Instagram story, WhatsApp status',
    w: 1080,
    h: 1920,
    headline: 'Buying in Dubai? Get mortgage-ready first.',
    subline: 'One call. 24 UAE banks compared. No fee to apply.',
    render: (d, t) => `${backdrop(t.w, t.h)}
      ${logo(d, 90, 140, 80)}
      <rect x="90" y="420" width="140" height="10" rx="5" fill="url(#gold)"/>
      ${textBlock(d.headline, 90, 560, 104, 900, { max: 4 })}
      ${textBlock(d.subline, 90, 1060, 44, 900, { weight: 400, color: '#C2CCD9', lh: 1.35, max: 4 })}
      ${qrBlock(d, 390, 1310, 300, 'Scan to start your application')}
      ${d.qr ? '' : contactBlock(d, 90, 1400, 44)}
      ${d.qr ? `<text x="540" y="1760" font-family="${FONT}" font-size="40" font-weight="700" fill="#fff" text-anchor="middle">${esc(d.name)}${d.phone ? ` · ${esc(d.phone)}` : ''}</text>` : ''}
      ${footer(t.w, t.h, 22)}`,
  },
  {
    id: 'flyer',
    name: 'A4 brochure',
    use: 'A4 · print or PDF for viewings',
    w: 1240,
    h: 1754,
    headline: 'Your mortgage, handled from offer to keys.',
    subline: 'Betterway compares 24 UAE banks, handles the paperwork and keeps you updated at every step. I stay with you through the purchase.',
    render: (d, t) => {
      const points = [
        ['Pre-approval first', 'Know your budget before you make an offer.'],
        ['24 banks compared', 'Fixed and variable rates, with the fees spelled out.'],
        ['One team, start to finish', 'Valuation, final offer, DLD transfer and keys.'],
        ['No fee to apply', 'The lender pays Betterway; the bank’s own fees still apply.'],
      ];
      return `${backdrop(t.w, t.h)}
      ${logo(d, 100, 90, 80)}
      <rect x="100" y="280" width="150" height="10" rx="5" fill="url(#gold)"/>
      ${textBlock(d.headline, 100, 400, 92, 1040, { max: 3 })}
      ${textBlock(d.subline, 100, 720, 36, 1040, { weight: 400, color: '#C2CCD9', lh: 1.4, max: 4 })}
      ${points
        .map(([h, b], i) => {
          const x = 100 + (i % 2) * 530;
          const y = 940 + Math.floor(i / 2) * 210;
          return `<rect x="${x}" y="${y}" width="500" height="180" rx="26" fill="#ffffff" fill-opacity="0.06" stroke="#ffffff" stroke-opacity="0.12"/>
            <circle cx="${x + 48}" cy="${y + 58}" r="18" fill="url(#gold)"/>
            <text x="${x + 84}" y="${y + 68}" font-family="${FONT}" font-size="32" font-weight="700" fill="#fff">${esc(h)}</text>
            ${textBlock(b, x + 34, y + 122, 26, 440, { weight: 400, color: '#C2CCD9', lh: 1.35, max: 2 })}`;
        })
        .join('')}
      <rect x="100" y="1390" width="1040" height="250" rx="30" fill="#ffffff" fill-opacity="0.08"/>
      <text x="140" y="1450" font-family="${FONT}" font-size="24" fill="${GOLD}" letter-spacing="3">YOUR CONTACT</text>
      ${contactBlock(d, 140, 1495, 29)}
      ${qrBlock(d, 920, 1420, 170, '')}
      ${footer(t.w, t.h, 22)}`;
    },
  },
  {
    id: 'banner',
    name: 'LinkedIn / email banner',
    use: '1200 × 628 · LinkedIn, email, website',
    w: 1200,
    h: 628,
    headline: 'Mortgage-ready buyers close faster.',
    subline: 'I work with Betterway Mortgages to get my clients pre-approved across 24 UAE banks.',
    render: (d, t) => `${backdrop(t.w, t.h)}
      ${logo(d, 70, 56, 52)}
      ${textBlock(d.headline, 70, 220, 64, 760, { max: 2 })}
      ${textBlock(d.subline, 70, 390, 28, 740, { weight: 400, color: '#C2CCD9', lh: 1.35, max: 3 })}
      <text x="70" y="540" font-family="${FONT}" font-size="30" font-weight="700" fill="#fff">${esc(d.name)}</text>
      <text x="70" y="580" font-family="${FONT}" font-size="24" fill="${GOLD}">${esc([d.phone, d.email].filter(Boolean).join('  ·  '))}</text>
      ${qrBlock(d, 940, 190, 200, 'Scan to apply')}`,
  },
  {
    id: 'card',
    name: 'Business card',
    use: '1050 × 600 · digital card or print (3.5 × 2 in)',
    w: 1050,
    h: 600,
    headline: 'Mortgage partner',
    subline: 'Home loans across 24 UAE banks',
    render: (d, t) => `${backdrop(t.w, t.h)}
      ${logo(d, 64, 56, 54)}
      <text x="64" y="270" font-family="${FONT}" font-size="54" font-weight="700" fill="#fff">${esc(d.name)}</text>
      <text x="64" y="320" font-family="${FONT}" font-size="28" fill="${GOLD}">${esc(d.headline)}${d.company ? ` · ${esc(d.company)}` : ''}</text>
      <text x="64" y="420" font-family="${FONT}" font-size="28" fill="#fff">${esc(d.phone)}</text>
      <text x="64" y="464" font-family="${FONT}" font-size="26" fill="#C2CCD9">${esc(d.email)}</text>
      <text x="64" y="540" font-family="${FONT}" font-size="20" fill="#8592A6">${esc(d.subline)} · Partner ${esc(d.code)}</text>
      ${qrBlock(d, 800, 190, 180, '')}`,
  },
];

function svgDoc(t: Template, d: AssetData): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${t.w}" height="${t.h}" viewBox="0 0 ${t.w} ${t.h}">${t.render(d, t)}</svg>`;
}

function svgUrl(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

async function toDataUrl(path: string): Promise<string> {
  try {
    const blob = await (await fetch(path)).blob();
    return await new Promise<string>((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result));
      r.onerror = reject;
      r.readAsDataURL(blob);
    });
  } catch {
    return '';
  }
}

async function downloadPng(t: Template, svg: string, filename: string) {
  const img = new Image();
  img.src = svgUrl(svg);
  await img.decode();
  const canvas = document.createElement('canvas');
  canvas.width = t.w;
  canvas.height = t.h;
  canvas.getContext('2d')!.drawImage(img, 0, 0, t.w, t.h);
  const blob = await new Promise<Blob | null>(res => canvas.toBlob(res, 'image/png'));
  if (!blob) return;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

function printPdf(t: Template, svg: string) {
  const win = window.open('', '_blank');
  if (!win) return;
  const page = t.id === 'flyer' ? 'A4' : `${t.w}px ${t.h}px`;
  win.document.write(
    `<!doctype html><title>${esc(t.name)}</title><style>@page{size:${page};margin:0}html,body{margin:0}img{width:100%;height:auto;display:block}</style><img src="${svgUrl(svg)}" onload="setTimeout(()=>print(),200)">`,
  );
  win.document.close();
}

/**
 * Cards & social posts: Betterway's templates rebranded with the partner's own name and
 * contact details and their tracked client link as a QR code. Everything renders in the browser.
 */
export function DigitalAssetsView({ session }: { session: PartnerSession }) {
  const p = session.partner;
  const [tplId, setTplId] = useState(TEMPLATES[0].id);
  const tpl = TEMPLATES.find(t => t.id === tplId) ?? TEMPLATES[0];
  const [edits, setEdits] = useState<Record<string, { headline: string; subline: string }>>({});
  const [contact, setContact] = useState({
    name: p.contactName || '',
    company: p.companyName && p.companyName !== p.contactName ? p.companyName : '',
    phone: p.phone || '',
    email: p.email || '',
  });
  const [assets, setAssets] = useState({ logo: '', qr: '', rate: '—', eibor: '—', asOf: '' });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    void (async () => {
      const [logoUrl, qr, rates] = await Promise.all([
        toDataUrl('/brand/logo-horizontal-dark.png'),
        session.clientLink ? QRCode.toDataURL(session.clientLink, { margin: 0, width: 600, color: { dark: NAVY, light: '#FFFFFF' } }).catch(() => '') : Promise.resolve(''),
        apiGet<{ bestFixedPct?: number; eibor?: { '3m'?: number; effectiveDate?: string } }>('/api/v1/public/rates', { skipAuth: true }).catch(() => null),
      ]);
      if (!alive) return;
      const asOf = rates?.eibor?.effectiveDate || new Date().toISOString().slice(0, 10);
      setAssets({
        logo: logoUrl,
        qr,
        rate: typeof rates?.bestFixedPct === 'number' ? `${rates.bestFixedPct.toFixed(2)}%` : '—',
        eibor: typeof rates?.eibor?.['3m'] === 'number' ? `${rates.eibor['3m'].toFixed(2)}%` : '—',
        asOf: new Date(`${asOf.slice(0, 10)}T00:00:00+04:00`).toLocaleDateString('en-AE', { day: 'numeric', month: 'short', year: 'numeric' }),
      });
    })();
    return () => {
      alive = false;
    };
  }, [session.clientLink]);

  const copy = edits[tpl.id] ?? { headline: tpl.headline, subline: tpl.subline };
  const data: AssetData = { ...contact, ...copy, ...assets, code: p.partnerCode, link: session.clientLink ?? '' };
  const svg = useMemo(() => svgDoc(tpl, data), [tpl, data.headline, data.subline, data.name, data.company, data.phone, data.email, assets]); // eslint-disable-line react-hooks/exhaustive-deps
  const setCopy = (k: 'headline' | 'subline', v: string) => setEdits(e => ({ ...e, [tpl.id]: { ...copy, [k]: v } }));
  const fileBase = `betterway-${tpl.id}-${(contact.name || p.partnerCode).toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;

  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Tools" title="Cards & social posts" subtitle="Betterway designs with your name, number and QR code. Change the words, look at the result, then download it." />

      <div className="flex gap-3 overflow-x-auto pb-1" role="tablist" aria-label="Templates">
        {TEMPLATES.map(t => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={t.id === tpl.id}
            onClick={() => setTplId(t.id)}
            className="min-w-[180px] shrink-0 rounded-2xl border bg-white p-3 text-left transition-colors"
            style={{ borderColor: t.id === tpl.id ? PP.gold : PP.line, boxShadow: t.id === tpl.id ? '0 0 0 3px rgba(215,177,88,0.25)' : undefined }}
          >
            <p className="text-[13.5px] font-semibold" style={{ color: PP.ink }}>{t.name}</p>
            <p className="mt-0.5 text-[12px]" style={{ color: PP.muted }}>{t.use}</p>
          </button>
        ))}
      </div>

      <div className="grid gap-6 lg:grid-cols-[360px_1fr]">
        <Card title="Your details" subtitle="Shown on every design. Changes here are not saved to your profile.">
          <div className="space-y-3.5">
            <Field label="Headline">
              <textarea rows={2} maxLength={90} value={copy.headline} onChange={e => setCopy('headline', e.target.value)} className={inputClass} />
            </Field>
            <Field label="Supporting line">
              <textarea rows={3} maxLength={180} value={copy.subline} onChange={e => setCopy('subline', e.target.value)} className={inputClass} />
            </Field>
            {(['name', 'company', 'phone', 'email'] as const).map(k => (
              <Field key={k} label={k === 'name' ? 'Name' : k === 'company' ? 'Company' : k === 'phone' ? 'Phone' : 'Email'}>
                <input value={contact[k]} maxLength={80} onChange={e => setContact(c => ({ ...c, [k]: e.target.value }))} className={inputClass} />
              </Field>
            ))}
            {!session.clientLink && (
              <p className="rounded-xl px-3 py-2 text-[12.5px]" style={{ background: PP.warnTint, color: PP.warn }}>
                Your plan has no personal client link, so designs show your contact details instead of a QR code.
              </p>
            )}
            <QuietButton
              onClick={() => {
                setEdits(e => {
                  const next = { ...e };
                  delete next[tpl.id];
                  return next;
                });
              }}
              className="w-full"
            >
              <RotateCcw className="h-4 w-4" /> Reset this design’s text
            </QuietButton>
          </div>
        </Card>

        <Card
          title={tpl.name}
          subtitle={tpl.use}
          action={
            <div className="flex flex-wrap gap-2">
              <QuietButton onClick={() => printPdf(tpl, svg)}>
                {tpl.id === 'flyer' ? <FileText className="h-4 w-4" /> : <Printer className="h-4 w-4" />} {tpl.id === 'flyer' ? 'Save as PDF' : 'Print'}
              </QuietButton>
              <MainButton
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    await downloadPng(tpl, svg, `${fileBase}.png`);
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                <Download className="h-4 w-4" /> {busy ? 'Preparing…' : 'Download PNG'}
              </MainButton>
            </div>
          }
        >
          <div className="grid place-items-center rounded-xl p-4" style={{ background: '#E9E5DA' }}>
            <img
              src={svgUrl(svg)}
              alt={`${tpl.name} preview`}
              className="h-auto max-h-[70vh] w-auto max-w-full rounded-lg shadow-xl"
              style={{ aspectRatio: `${tpl.w} / ${tpl.h}` }}
            />
          </div>
          <p className="mt-3 text-[12px]" style={{ color: PP.muted }}>
            Keep the Betterway name and licence line on every design. Rates must show their date and “subject to bank approval”.
          </p>
        </Card>
      </div>
    </div>
  );
}
