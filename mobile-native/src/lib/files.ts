import { Directory, File, Paths } from 'expo-file-system';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';

import { api, getAuthToken, httpErrorText, nativeClientHeaders } from './api';
import { getActiveApiBaseUrl } from './config';

function safeDownloadName(raw: string): string {
  const cleaned = String(raw || 'document')
    .replace(/[/\\:*?"<>|\r\n]+/g, '_')
    .replace(/^\.+/, '')
    .trim()
    .slice(0, 120);
  return cleaned || 'document';
}

async function safeShareFile(uri: string, opts: { mimeType: string; UTI?: string; dialogTitle: string }) {
  if (!(await Sharing.isAvailableAsync())) {
    throw new Error('Sharing is not available on this device.');
  }
  await Sharing.shareAsync(uri, opts);
}

/** Download an authenticated /api/v1 file (Excel etc.) and open the share sheet. */
export async function downloadAndShare(path: string, filename: string, mimeType: string) {
  const dir = new Directory(Paths.cache, 'downloads');
  if (!dir.exists) dir.create();
  const safeName = safeDownloadName(filename);
  const target = new File(dir, safeName);
  if (target.exists) target.delete();
  const token = getAuthToken();
  const baseUrl = getActiveApiBaseUrl();
  const file = await File.downloadFileAsync(`${baseUrl}/api/v1${path}`, target, {
    headers: { ...nativeClientHeaders(), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
  });
  await safeShareFile(file.uri, { mimeType, dialogTitle: safeName });
}

/** Post the figures on screen, get the finished file back (the proposal workbook), and open the share sheet. */
export async function postAndShare(path: string, body: unknown, filename: string, mimeType: string) {
  const token = getAuthToken();
  const res = await fetch(`${getActiveApiBaseUrl()}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...nativeClientHeaders(), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(httpErrorText(res.status, data.error));
  }
  const bytes = new Uint8Array(await res.arrayBuffer());
  const safeName = safeDownloadName(filename);
  if (Platform.OS === 'web') {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([bytes], { type: mimeType }));
    a.download = safeName;
    a.click();
    return;
  }
  const dir = new Directory(Paths.cache, 'downloads');
  if (!dir.exists) dir.create();
  const target = new File(dir, safeName);
  await target.write(bytes);
  await safeShareFile(target.uri, { mimeType, dialogTitle: safeName });
}

/** Share a small text file, such as the bank's salary file, under exactly this name. */
export async function shareText(filename: string, content: string, mimeType = 'text/plain') {
  const safeName = safeDownloadName(filename);
  if (Platform.OS === 'web') {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([content], { type: mimeType }));
    a.download = safeName;
    a.click();
    return;
  }
  const dir = new Directory(Paths.cache, 'downloads');
  if (!dir.exists) dir.create();
  const target = new File(dir, safeName);
  await target.write(content);
  await safeShareFile(target.uri, { mimeType, dialogTitle: safeName });
}

export const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

interface Letterhead {
  company: string;
  tagline: string;
  address: string;
  phone: string;
  email: string;
  web: string;
  licence: string;
}

// Same defaults as the web OS (src/lib/workspace/exporters.ts); the Owner's saved company letterhead wins.
const DEFAULT_LETTERHEAD: Letterhead = {
  company: 'Betterway Mortgage Broker L.L.C',
  tagline: 'Mortgage Advisory · Dubai, United Arab Emirates',
  address: 'Office 603, B1, Abdulla Ali Hamad Saeed Bu Haleeba Building, Umm Hurair 2, Dubai, UAE',
  phone: '+971 55 155 4680',
  email: '',
  web: 'betterwaymortgages.ae',
  licence: 'DET licence 1193921',
};

async function companyLetterhead(): Promise<Letterhead> {
  try {
    const d = await api<{ letterhead?: Partial<Letterhead> }>('/office/letterhead');
    const saved = Object.fromEntries(Object.entries(d.letterhead ?? {}).filter(([, v]) => v));
    return { ...DEFAULT_LETTERHEAD, ...saved };
  } catch {
    return DEFAULT_LETTERHEAD;
  }
}

/** Wraps body HTML in the Betterway letterhead (logo, company details, watermark, footer), as on the web OS, and shares it as a PDF. */
export async function shareLetterheadPdf(title: string, bodyHtml: string, opts: { rtl?: boolean; extraCss?: string } = {}) {
  const lh = await companyLetterhead();
  const baseUrl = getActiveApiBaseUrl();
  const contact = [lh.phone && `Tel ${lh.phone}`, lh.email, lh.web].filter(Boolean).join(' · ');
  const date = new Date().toLocaleDateString('en-GB', { timeZone: 'Asia/Dubai', day: '2-digit', month: 'long', year: 'numeric' });
  const html = `<html><head><meta charset="utf-8"/><style>
    @page{size:A4;margin:16mm 16mm 18mm}
    body{font-family:-apple-system,Roboto,'Noto Naskh Arabic',sans-serif;color:#131a15;margin:0;${opts.rtl ? 'direction:rtl;' : ''}}
    .wm{position:fixed;top:50%;left:50%;width:380px;height:380px;margin:-190px 0 0 -190px;opacity:.06}
    .head{display:flex;justify-content:space-between;align-items:center;gap:16px}
    .head img{height:48px}
    .co{text-align:right;font-size:9pt;line-height:1.5;color:#4a544e}
    .co b{color:#0d3520;font-size:10.5pt}
    .g{height:3px;background:#0d3520;margin-top:12px}.y{height:1px;background:#b0842c;margin-top:2px}
    h1{font-size:18pt;margin:22px 0 2px;color:#0d3520} .meta{color:#646d67;font-size:9.5pt;margin-bottom:18px}
    p{white-space:pre-wrap;line-height:1.65;font-size:11.5pt;margin:0}
    .foot{margin-top:36px;border-top:1px solid #b0842c;padding-top:8px;font-size:8.5pt;color:#646d67;line-height:1.5}
    ${opts.extraCss ?? ''}
  </style></head><body>
  <img class="wm" src="${baseUrl}/brand/icon-mark.png"/>
  <div class="head"><img src="${baseUrl}/brand/logo-horizontal-light.png" alt="${esc(lh.company)}"/>
    <div class="co"><b>${esc(lh.company)}</b><br/>${esc(lh.tagline)}<br/>${esc(lh.address)}${contact ? `<br/>${esc(contact)}` : ''}${lh.licence ? `<br/>${esc(lh.licence)}` : ''}</div></div>
  <div class="g"></div><div class="y"></div>
  <h1>${esc(title)}</h1><div class="meta">Date: ${esc(date)}</div>
  ${bodyHtml}
  <div class="foot">${esc(lh.company)} · ${esc(lh.address)}${lh.web ? ` · ${esc(lh.web)}` : ''}<br/>Confidential. Prepared for the named recipient only.</div>
  </body></html>`;
  const { uri } = await Print.printToFileAsync({ html });
  await safeShareFile(uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: title });
}

/** Corporate A4 PDF from plain text (letters, translations). */
export async function shareTextAsPdf(title: string, body: string, rtl = false) {
  await shareLetterheadPdf(title, `<p>${esc(body)}</p>`, { rtl });
}

/** Multi-page camera scan → one PDF (each image is a full page). */
export async function sharePhotosAsPdf(title: string, base64Jpegs: string[]) {
  const pages = base64Jpegs
    .map((b) => `<div style="page-break-after:always;text-align:center"><img src="data:image/jpeg;base64,${b}" style="max-width:100%;max-height:100vh"/></div>`)
    .join('');
  const { uri } = await Print.printToFileAsync({ html: `<html><body style="margin:0">${pages}</body></html>` });
  await safeShareFile(uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: title });
}
