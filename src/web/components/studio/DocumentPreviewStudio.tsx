import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Eye,
  EyeOff,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  MessageSquare,
  Printer,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import {
  BW_COMPANY_NAME,
  BW_COMPANY_PHONE,
  BW_COMPANY_PRIMARY_WEBSITE,
  BW_DET_LICENCE,
  BW_DUL_NUMBER,
  BW_FEE_POLICY,
} from '@shared/corporate-footer';
import {
  buildStandaloneLetterheadHtml,
  CorporateLetterheadShell,
  LETTERHEAD_PRESETS,
  LETTERHEAD_STYLES,
  type LetterheadPreset,
  type LetterheadVisualStyle,
} from './CorporateLetterheadShell';
import { CorporateActionButton } from '../motion/CorporatePrimitives21';

export interface StudioMetricItem {
  label: string;
  value: string;
  hint?: string;
}

export interface StudioSectionItem {
  id: string;
  title: string;
  type: 'kv' | 'table' | 'bullets' | 'text';
  kv?: Array<{ label: string; value: string }>;
  headers?: string[];
  rows?: Array<string[]>;
  bullets?: string[];
  text?: string;
  defaultVisible?: boolean;
}

export interface StudioDocumentPayload {
  title: string;
  docCategory?: string;
  referenceCode: string;
  issueDate?: string;
  clientName?: string;
  advisorName?: string;
  advisorTitle?: string;
  advisorEmail?: string;
  executiveSummary?: string;
  advisorNote?: string;
  footerNote?: string;
  blindModeSupported?: boolean;
  blindMode?: boolean;
  bankAliases?: Record<string, string>;
  metrics?: StudioMetricItem[];
  sections: StudioSectionItem[];
  csvExport?: {
    filename: string;
    headers: string[];
    rows: Array<Array<string | number>>;
  };
  whatsappSummary?: string;
}

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

function csvSafeCell(raw: string | number): string {
  const s = String(raw ?? '');
  const guarded = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${guarded.replace(/"/g, '""')}"`;
}

function maskBankText(text: string, aliases?: Record<string, string>): string {
  if (!aliases || !text) return text;
  let out = text;
  const entries = Object.entries(aliases).sort((a, b) => b[0].length - a[0].length);
  for (const [bankName, alias] of entries) {
    if (!bankName || bankName.length < 2) continue;
    const escaped = bankName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    out = out.replace(new RegExp(escaped, 'gi'), alias);
  }
  return out;
}

/**
 * Offline client-side high-DPI PNG / JPEG rasterizer:
 * 1) Tries SVG <foreignObject> -> Canvas for crisp HTML fidelity.
 * 2) Gracefully falls back to deterministic Canvas 2D executive renderer so offline PNG/JPEG download NEVER fails.
 */
async function rasterizeDocumentToImage(
  htmlDoc: string,
  meta: {
    title: string;
    refCode: string;
    clientName?: string;
    advisorName: string;
    issueDate: string;
    executiveSummary: string;
    metrics: StudioMetricItem[];
    sections: StudioSectionItem[];
  },
  format: 'png' | 'jpeg',
): Promise<Blob> {
  const mime = format === 'png' ? 'image/png' : 'image/jpeg';
  const width = 1120;
  const height = Math.max(1440, 620 + meta.sections.length * 240);

  // Attempt 1: SVG foreignObject -> Canvas (strip external <img> tags so canvas stays untainted)
  try {
    const cleanBodyMatch = htmlDoc.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
    const bodyInner = (cleanBodyMatch?.[1] ?? htmlDoc).replace(/<img[^>]*>/gi, '');
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
      <rect width="100%" height="100%" fill="#FFFFFF"/>
      <foreignObject x="20" y="20" width="${width - 40}" height="${height - 40}">
        <div xmlns="http://www.w3.org/1999/xhtml" style="font-family:Segoe UI,Arial,sans-serif;background:#FFFFFF;color:#0B1320;">
          ${bodyInner}
        </div>
      </foreignObject>
    </svg>`;
    const svgBlob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(svgBlob);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = reject;
        el.src = url;
      });
      const canvas = document.createElement('canvas');
      canvas.width = width * 2;
      canvas.height = height * 2;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.scale(2, 2);
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, mime, 0.94));
        if (blob && blob.size > 1500) return blob;
      }
    } finally {
      URL.revokeObjectURL(url);
    }
  } catch {
    /* fall through to deterministic Canvas 2D renderer */
  }

  // Attempt 2: Deterministic Canvas 2D Corporate Executive Card Renderer (guaranteed zero-taint offline)
  const canvas = document.createElement('canvas');
  canvas.width = 1240;
  canvas.height = Math.max(1754, 720 + meta.sections.length * 220);
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Header Banner
  const grad = ctx.createLinearGradient(0, 0, canvas.width, 210);
  grad.addColorStop(0, '#070E1A');
  grad.addColorStop(0.6, '#0A4A3E');
  grad.addColorStop(1, '#0E6954');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, canvas.width, 210);
  ctx.fillStyle = '#D7B158';
  ctx.fillRect(0, 206, canvas.width, 5);

  ctx.fillStyle = '#ECD9A2';
  ctx.font = 'bold 16px "Segoe UI", Arial, sans-serif';
  ctx.fillText('BETTERWAY MORTGAGE BROKER L.L.C · DET 1193921 · DUL CC5804', 56, 52);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 34px "Segoe UI", Arial, sans-serif';
  ctx.fillText(meta.title.slice(0, 56), 56, 108);

  ctx.fillStyle = '#D7B158';
  ctx.font = 'bold 20px monospace';
  ctx.fillText(`REF: ${meta.refCode}   |   DATE: ${meta.issueDate}`, 56, 150);

  ctx.fillStyle = '#E2E8F0';
  ctx.font = '18px "Segoe UI", Arial, sans-serif';
  ctx.fillText(
    `${meta.clientName ? `Client: ${meta.clientName}   ·   ` : ''}Advisor: ${meta.advisorName}`,
    56,
    182,
  );

  let y = 250;
  if (meta.metrics.length > 0) {
    const cols = Math.min(4, meta.metrics.length);
    const cardW = (canvas.width - 112 - (cols - 1) * 18) / cols;
    meta.metrics.slice(0, cols).forEach((m, idx) => {
      const x = 56 + idx * (cardW + 18);
      ctx.fillStyle = '#F7F6F2';
      ctx.fillRect(x, y, cardW, 96);
      ctx.fillStyle = '#0E6954';
      ctx.fillRect(x, y, cardW, 4);
      ctx.fillStyle = '#516075';
      ctx.font = 'bold 13px "Segoe UI", Arial, sans-serif';
      ctx.fillText(m.label.toUpperCase().slice(0, 26), x + 14, y + 30);
      ctx.fillStyle = '#070E1A';
      ctx.font = 'bold 24px "Segoe UI", Arial, sans-serif';
      ctx.fillText(m.value.slice(0, 22), x + 14, y + 66);
    });
    y += 126;
  }

  if (meta.executiveSummary) {
    ctx.fillStyle = '#EDF7F4';
    ctx.fillRect(56, y, canvas.width - 112, 86);
    ctx.fillStyle = '#0E6954';
    ctx.fillRect(56, y, 6, 86);
    ctx.fillStyle = '#0B1320';
    ctx.font = '16px "Segoe UI", Arial, sans-serif';
    ctx.fillText(meta.executiveSummary.slice(0, 108), 76, y + 36);
    if (meta.executiveSummary.length > 108) {
      ctx.fillText(meta.executiveSummary.slice(108, 216), 76, y + 62);
    }
    y += 110;
  }

  for (const sec of meta.sections) {
    if (y > canvas.height - 160) break;
    ctx.fillStyle = '#070E1A';
    ctx.font = 'bold 20px "Segoe UI", Arial, sans-serif';
    ctx.fillText(sec.title.toUpperCase(), 56, y);
    ctx.fillStyle = '#D7B158';
    ctx.fillRect(56, y + 8, canvas.width - 112, 2);
    y += 34;

    ctx.fillStyle = '#1E293B';
    ctx.font = '16px "Segoe UI", Arial, sans-serif';
    if (sec.type === 'kv' && sec.kv) {
      for (const item of sec.kv.slice(0, 8)) {
        ctx.fillStyle = '#516075';
        ctx.fillText(item.label.slice(0, 42), 56, y);
        ctx.fillStyle = '#070E1A';
        ctx.font = 'bold 16px "Segoe UI", Arial, sans-serif';
        ctx.fillText(item.value.slice(0, 48), 520, y);
        ctx.font = '16px "Segoe UI", Arial, sans-serif';
        y += 28;
      }
    } else if (sec.type === 'table' && sec.rows) {
      const hdr = (sec.headers ?? []).join('  |  ');
      ctx.fillStyle = '#0E6954';
      ctx.font = 'bold 14px "Segoe UI", Arial, sans-serif';
      ctx.fillText(hdr.slice(0, 118), 56, y);
      y += 24;
      ctx.fillStyle = '#0B1320';
      ctx.font = '14px "Segoe UI", Arial, sans-serif';
      for (const r of sec.rows.slice(0, 8)) {
        ctx.fillText(r.join('  |  ').slice(0, 118), 56, y);
        y += 22;
      }
    } else if (sec.type === 'bullets' && sec.bullets) {
      for (const b of sec.bullets.slice(0, 6)) {
        ctx.fillText(`• ${b.slice(0, 112)}`, 56, y);
        y += 24;
      }
    } else if (sec.text) {
      ctx.fillText(sec.text.slice(0, 115), 56, y);
      y += 26;
    }
    y += 18;
  }

  // Footer
  ctx.fillStyle = '#070E1A';
  ctx.fillRect(0, canvas.height - 68, canvas.width, 68);
  ctx.fillStyle = '#D7B158';
  ctx.fillRect(0, canvas.height - 72, canvas.width, 4);
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '15px "Segoe UI", Arial, sans-serif';
  ctx.fillText(
    `${BW_COMPANY_NAME} · DET ${BW_DET_LICENCE} · DUL ${BW_DUL_NUMBER} · ${BW_COMPANY_PHONE} · ${BW_COMPANY_PRIMARY_WEBSITE}`,
    56,
    canvas.height - 28,
  );

  const fallbackBlob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, mime, 0.94));
  if (!fallbackBlob) throw new Error('Unable to rasterize document image');
  return fallbackBlob;
}

export function DocumentPreviewStudio({
  open,
  onClose,
  document: doc,
  onToast,
}: {
  open: boolean;
  onClose: () => void;
  document: StudioDocumentPayload | null;
  onToast?: (msg: string) => void;
}) {
  const [preset, setPreset] = useState<LetterheadPreset>('executive-difc');
  const [visualStyle, setVisualStyle] = useState<LetterheadVisualStyle>('emerald-gold');
  const [title, setTitle] = useState('');
  const [clientName, setClientName] = useState('');
  const [refCode, setRefCode] = useState('');
  const [executiveSummary, setExecutiveSummary] = useState('');
  const [advisorNote, setAdvisorNote] = useState('');
  const [blindMode, setBlindMode] = useState(false);
  const [showWatermark, setShowWatermark] = useState(true);
  const [showFooter, setShowFooter] = useState(true);
  const [visibleMap, setVisibleMap] = useState<Record<string, boolean>>({});
  const [copiedWa, setCopiedWa] = useState(false);
  const [imgBusy, setImgBusy] = useState<null | 'png' | 'jpeg'>(null);

  useEffect(() => {
    if (!doc) return;
    setTitle(doc.title);
    setClientName(doc.clientName || '');
    setRefCode(doc.referenceCode || `BW-REF-${new Date().getFullYear()}-000001`);
    setExecutiveSummary(doc.executiveSummary || '');
    setAdvisorNote(doc.advisorNote || '');
    setBlindMode(Boolean(doc.blindMode));
    setVisibleMap(
      Object.fromEntries(doc.sections.map((s) => [s.id, s.defaultVisible !== false])),
    );
  }, [doc]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const issueDate =
    doc?.issueDate ||
    new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  const advisorName = doc?.advisorName || 'Betterway Advisory Desk';
  const advisorEmail = doc?.advisorEmail || 'info@betterwaymortgages.com';

  const resolvedSections = useMemo(() => {
    if (!doc) return [];
    const applyMask = (s: string) => (blindMode ? maskBankText(s, doc.bankAliases) : s);
    return doc.sections
      .filter((s) => visibleMap[s.id] !== false)
      .map((s) => ({
        ...s,
        title: applyMask(s.title),
        text: s.text ? applyMask(s.text) : undefined,
        bullets: s.bullets ? s.bullets.map(applyMask) : undefined,
        headers: s.headers ? s.headers.map(applyMask) : undefined,
        rows: s.rows ? s.rows.map((r) => r.map(applyMask)) : undefined,
        kv: s.kv ? s.kv.map((item) => ({ label: applyMask(item.label), value: applyMask(item.value) })) : undefined,
      }));
  }, [doc, visibleMap, blindMode]);

  const resolvedMetrics = useMemo(() => {
    if (!doc?.metrics) return [];
    const applyMask = (s: string) => (blindMode ? maskBankText(s, doc.bankAliases) : s);
    return doc.metrics.map((m) => ({
      label: applyMask(m.label),
      value: applyMask(m.value),
      hint: m.hint ? applyMask(m.hint) : undefined,
    }));
  }, [doc, blindMode]);

  const resolvedSummary = useMemo(() => {
    if (!doc) return executiveSummary;
    return blindMode ? maskBankText(executiveSummary, doc.bankAliases) : executiveSummary;
  }, [doc, executiveSummary, blindMode]);

  if (!open || !doc) return null;

  const baseFileName = `${(title || 'Betterway-Report').replace(/[^a-zA-Z0-9_-]+/g, '-').slice(0, 48)}-${refCode}`;

  const getHtml = (forWord = false) =>
    buildStandaloneLetterheadHtml({
      docTitle: title || doc.title,
      docCategory: doc.docCategory || 'UAE MORTGAGE ADVISORY',
      referenceCode: refCode,
      issueDate,
      advisorName,
      advisorEmail,
      clientName: clientName || undefined,
      executiveSummary: resolvedSummary,
      advisorNote,
      preset,
      visualStyle,
      metrics: resolvedMetrics,
      sections: resolvedSections,
      footerNote:
        doc.footerNote ||
        `${BW_COMPANY_NAME} · DET ${BW_DET_LICENCE} · DUL ${BW_DUL_NUMBER} · ${BW_FEE_POLICY} · Subject to CBUAE lending guidelines.`,
      forWord,
    });

  const handlePrintPdf = () => {
    const html = getHtml(false);
    const win = window.open('', '_blank', 'width=980,height=900');
    if (win) {
      win.document.open();
      win.document.write(html);
      win.document.close();
      win.focus();
      window.setTimeout(() => {
        try {
          win.print();
        } catch {
          /* ignore */
        }
      }, 350);
    } else {
      triggerDownload(new Blob([html], { type: 'text/html;charset=utf-8' }), `${baseFileName}.html`);
    }
    onToast?.('A4 Print / Save PDF window opened');
  };

  const handleDownloadWord = () => {
    const html = getHtml(true);
    const blob = new Blob(['\ufeff', html], { type: 'application/msword;charset=utf-8' });
    triggerDownload(blob, `${baseFileName}.doc`);
    onToast?.('Word (.doc) document downloaded');
  };

  const handleDownloadImage = async (format: 'png' | 'jpeg') => {
    setImgBusy(format);
    try {
      const blob = await rasterizeDocumentToImage(
        getHtml(false),
        {
          title: title || doc.title,
          refCode,
          clientName,
          advisorName,
          issueDate,
          executiveSummary: resolvedSummary,
          metrics: resolvedMetrics,
          sections: resolvedSections,
        },
        format,
      );
      triggerDownload(blob, `${baseFileName}.${format}`);
      onToast?.(`High-DPI ${format.toUpperCase()} downloaded`);
    } catch {
      onToast?.(`Could not generate ${format.toUpperCase()}`);
    } finally {
      setImgBusy(null);
    }
  };

  const handleDownloadCsv = () => {
    let headers: string[] = [];
    let rows: Array<Array<string | number>> = [];
    if (doc.csvExport && doc.csvExport.headers.length > 0) {
      headers = doc.csvExport.headers;
      rows = doc.csvExport.rows.map((r) =>
        r.map((cell) => (blindMode ? maskBankText(String(cell), doc.bankAliases) : cell)),
      );
    } else {
      const firstTable = resolvedSections.find((s) => s.type === 'table' && s.headers?.length);
      if (firstTable?.headers) {
        headers = firstTable.headers;
        rows = firstTable.rows ?? [];
      } else {
        headers = ['Section', 'Item', 'Value'];
        for (const s of resolvedSections) {
          if (s.kv) {
            for (const item of s.kv) rows.push([s.title, item.label, item.value]);
          } else if (s.bullets) {
            for (const b of s.bullets) rows.push([s.title, 'Point', b]);
          } else if (s.text) {
            rows.push([s.title, 'Summary', s.text]);
          }
        }
      }
    }
    const csvLines = [
      [csvSafeCell('Reference'), csvSafeCell(refCode), csvSafeCell('Document'), csvSafeCell(title)].join(','),
      headers.map(csvSafeCell).join(','),
      ...rows.map((r) => r.map(csvSafeCell).join(',')),
    ];
    const blob = new Blob(['\ufeff', csvLines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    triggerDownload(blob, doc.csvExport?.filename || `${baseFileName}.csv`);
    onToast?.('Structured Excel / CSV schedule downloaded');
  };

  const buildWhatsappText = () => {
    if (doc.whatsappSummary) {
      const base = blindMode ? maskBankText(doc.whatsappSummary, doc.bankAliases) : doc.whatsappSummary;
      return base.includes(refCode) ? base : `${base}\nRef: ${refCode}`;
    }
    const lines: string[] = [];
    lines.push(`*${title || doc.title}*`);
    lines.push(`Ref: *${refCode}* | Date: ${issueDate}`);
    if (clientName) lines.push(`Client: ${clientName}`);
    lines.push('');
    for (const m of resolvedMetrics) {
      lines.push(`• *${m.label}:* ${m.value}${m.hint ? ` (${m.hint})` : ''}`);
    }
    if (resolvedSummary) {
      lines.push('');
      lines.push(resolvedSummary);
    }
    if (advisorNote) {
      lines.push('');
      lines.push(`Note: ${advisorNote}`);
    }
    lines.push('');
    lines.push(`— ${advisorName}`);
    lines.push(`${BW_COMPANY_NAME} | DET ${BW_DET_LICENCE} | DUL ${BW_DUL_NUMBER}`);
    lines.push(`${BW_FEE_POLICY} · ${BW_COMPANY_PHONE} · ${BW_COMPANY_PRIMARY_WEBSITE}`);
    return lines.join('\n');
  };

  const handleCopyWhatsapp = async () => {
    const text = buildWhatsappText();
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    setCopiedWa(true);
    onToast?.('WhatsApp executive summary copied');
    window.setTimeout(() => setCopiedWa(false), 2200);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Betterway Document Preview Studio"
      data-testid="document-preview-studio"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-xs p-2 sm:p-4"
    >
      <div className="w-full max-w-7xl h-[92vh] rounded-2xl bg-[var(--bwos-surface,#FFFFFF)] text-[var(--bwos-ink,#070E1A)] border border-[#D7B158]/35 shadow-2xl flex flex-col overflow-hidden">
        {/* Top Studio Bar */}
        <div className="px-4 py-3 bg-[#070E1A] text-white border-b border-[#D7B158]/30 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <img src="/brand/betterway-icon.svg" alt="" className="w-7 h-7 object-contain" />
            <div className="min-w-0">
              <div className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#D7B158]">
                Document Preview & Export Studio
              </div>
              <div className="text-sm font-bold truncate">{title || doc.title}</div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <CorporateActionButton
              variant="gold"
              size="sm"
              icon={<Printer className="w-3.5 h-3.5" />}
              onClick={handlePrintPdf}
              data-testid="studio-export-pdf"
            >
              A4 PDF
            </CorporateActionButton>
            <CorporateActionButton
              variant="secondary"
              size="sm"
              icon={<FileText className="w-3.5 h-3.5" />}
              onClick={handleDownloadWord}
              data-testid="studio-export-word"
            >
              Word .doc
            </CorporateActionButton>
            <CorporateActionButton
              variant="secondary"
              size="sm"
              loading={imgBusy === 'png'}
              icon={<ImageIcon className="w-3.5 h-3.5" />}
              onClick={() => handleDownloadImage('png')}
              data-testid="studio-export-png"
            >
              PNG
            </CorporateActionButton>
            <CorporateActionButton
              variant="secondary"
              size="sm"
              loading={imgBusy === 'jpeg'}
              icon={<ImageIcon className="w-3.5 h-3.5" />}
              onClick={() => handleDownloadImage('jpeg')}
              data-testid="studio-export-jpeg"
            >
              JPEG
            </CorporateActionButton>
            <CorporateActionButton
              variant="secondary"
              size="sm"
              icon={<FileSpreadsheet className="w-3.5 h-3.5" />}
              onClick={handleDownloadCsv}
              data-testid="studio-export-csv"
            >
              Excel / CSV
            </CorporateActionButton>
            <CorporateActionButton
              variant="primary"
              size="sm"
              icon={copiedWa ? <Check className="w-3.5 h-3.5" /> : <MessageSquare className="w-3.5 h-3.5" />}
              onClick={handleCopyWhatsapp}
              data-testid="studio-export-whatsapp"
            >
              {copiedWa ? 'Copied' : 'WhatsApp'}
            </CorporateActionButton>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Studio"
              className="ml-1 p-1.5 rounded-lg text-white/80 hover:text-white hover:bg-white/10 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Main Split Workspace */}
        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 overflow-hidden">
          {/* Left Control Rail */}
          <aside className="lg:col-span-4 border-b lg:border-b-0 lg:border-r border-[var(--bwos-border,rgba(7,14,26,0.1))] bg-[var(--bwos-surface-2,#F6F4EF)] p-4 overflow-y-auto space-y-4 text-xs">
            <div className="flex items-center gap-1.5 font-bold text-[#0E6954] uppercase tracking-wider text-[10.5px]">
              <SlidersHorizontal className="w-3.5 h-3.5" /> Letterhead & Style Controls
            </div>

            <div className="space-y-2">
              <label className="block font-semibold">Letterhead Preset (4)</label>
              <div className="grid grid-cols-2 gap-1.5">
                {LETTERHEAD_PRESETS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setPreset(p.id)}
                    className={`p-2 rounded-xl border text-left transition cursor-pointer ${
                      preset === p.id
                        ? 'bg-[#070E1A] text-white border-[#D7B158]'
                        : 'bg-[var(--bwos-surface,#FFFFFF)] border-[var(--bwos-border,rgba(7,14,26,0.12))] hover:border-[#0E6954]'
                    }`}
                  >
                    <div className="font-bold text-[11px]">{p.label}</div>
                    <div className="text-[10px] opacity-75 leading-tight mt-0.5">{p.tagline}</div>
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="block font-semibold">Visual Style (3)</label>
              <div className="grid grid-cols-3 gap-1.5">
                {LETTERHEAD_STYLES.map((st) => (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => setVisualStyle(st.id)}
                    className={`px-2 py-1.5 rounded-xl border text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer ${
                      visualStyle === st.id
                        ? 'border-[#0E6954] bg-[#EDF7F4] text-[#0A4A3E]'
                        : 'bg-[var(--bwos-surface,#FFFFFF)] border-[var(--bwos-border,rgba(7,14,26,0.12))]'
                    }`}
                  >
                    <span
                      className="w-3 h-3 rounded-full border border-black/15 shrink-0"
                      style={{ backgroundColor: st.swatch }}
                    />
                    <span className="truncate">{st.label}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setShowWatermark((v) => !v)}
                className={`px-2.5 py-1 rounded-full border text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer ${
                  showWatermark ? 'bg-[#0E6954]/12 text-[#0E6954] border-[#0E6954]/30' : 'bg-white text-slate-500'
                }`}
              >
                {showWatermark ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />} Watermark
              </button>
              <button
                type="button"
                onClick={() => setShowFooter((v) => !v)}
                className={`px-2.5 py-1 rounded-full border text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer ${
                  showFooter ? 'bg-[#0E6954]/12 text-[#0E6954] border-[#0E6954]/30' : 'bg-white text-slate-500'
                }`}
              >
                {showFooter ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />} Regulatory Footer
              </button>
              {doc.blindModeSupported && (
                <button
                  type="button"
                  onClick={() => setBlindMode((v) => !v)}
                  className={`px-2.5 py-1 rounded-full border text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer ${
                    blindMode ? 'bg-[#070E1A] text-[#D7B158] border-[#D7B158]' : 'bg-white text-slate-700'
                  }`}
                >
                  {blindMode ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                  {blindMode ? 'Blind-Bank ON' : 'Blind-Bank OFF'}
                </button>
              )}
            </div>

            {/* Inline Edits */}
            <div className="space-y-2.5 pt-2 border-t border-[var(--bwos-border,rgba(7,14,26,0.1))]">
              <div>
                <label className="block font-semibold mb-1">Document Title</label>
                <input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full h-8 px-2.5 rounded-lg bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-semibold mb-1">Permanent Ref #</label>
                  <input
                    value={refCode}
                    onChange={(e) => setRefCode(e.target.value.toUpperCase())}
                    className="w-full h-8 px-2.5 rounded-lg font-mono text-[11px] bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Client Name</label>
                  <input
                    value={clientName}
                    onChange={(e) => setClientName(e.target.value)}
                    className="w-full h-8 px-2.5 rounded-lg bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                  />
                </div>
              </div>
              <div>
                <label className="block font-semibold mb-1">Executive Summary (Inline Edit)</label>
                <textarea
                  rows={3}
                  value={executiveSummary}
                  onChange={(e) => setExecutiveSummary(e.target.value)}
                  placeholder="Edit executive summary shown at top of document..."
                  className="w-full p-2 rounded-lg bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Advisor / Client Note</label>
                <textarea
                  rows={2}
                  value={advisorNote}
                  onChange={(e) => setAdvisorNote(e.target.value)}
                  placeholder="Optional note printed at bottom of document..."
                  className="w-full p-2 rounded-lg bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                />
              </div>
            </div>

            {/* Section Visibility Toggles */}
            <div className="space-y-1.5 pt-2 border-t border-[var(--bwos-border,rgba(7,14,26,0.1))]">
              <div className="font-semibold">Toggle Sections ({resolvedSections.length}/{doc.sections.length})</div>
              <div className="space-y-1">
                {doc.sections.map((s) => {
                  const on = visibleMap[s.id] !== false;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => setVisibleMap((prev) => ({ ...prev, [s.id]: !on }))}
                      className={`w-full px-2.5 py-1.5 rounded-lg border flex items-center justify-between text-left cursor-pointer ${
                        on
                          ? 'bg-[var(--bwos-surface,#FFFFFF)] border-[#0E6954]/30 text-[var(--bwos-ink,#070E1A)]'
                          : 'bg-black/5 border-transparent opacity-60 line-through'
                      }`}
                    >
                      <span className="truncate font-medium">{s.title}</span>
                      {on ? <Eye className="w-3.5 h-3.5 text-[#0E6954] shrink-0" /> : <EyeOff className="w-3.5 h-3.5 shrink-0" />}
                    </button>
                  );
                })}
              </div>
            </div>
          </aside>

          {/* Right Live A4 Preview Pane */}
          <div className="lg:col-span-8 bg-[#E9E6DE] p-4 sm:p-6 overflow-y-auto">
            <div className="max-w-[820px] mx-auto">
              <CorporateLetterheadShell
                docTitle={title || doc.title}
                docCategory={doc.docCategory || 'UAE MORTGAGE ADVISORY'}
                referenceCode={refCode}
                issueDate={issueDate}
                advisorName={advisorName}
                advisorTitle={doc.advisorTitle}
                advisorEmail={advisorEmail}
                clientName={clientName || undefined}
                preset={preset}
                visualStyle={visualStyle}
                config={{ showWatermark, showFooter }}
                footerNote={doc.footerNote}
              >
                {resolvedMetrics.length > 0 && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    {resolvedMetrics.map((m, idx) => (
                      <div
                        key={idx}
                        className="rounded-xl bg-[#F7F6F2] border border-[#DEDAD0] border-t-2 border-t-[#0E6954] p-3"
                      >
                        <div className="text-[9.5px] font-bold uppercase tracking-wider text-[#516075]">
                          {m.label}
                        </div>
                        <div className="text-sm sm:text-base font-extrabold font-mono text-[#070E1A] mt-1">
                          {m.value}
                        </div>
                        {m.hint && <div className="text-[10px] text-[#516075] mt-0.5 truncate">{m.hint}</div>}
                      </div>
                    ))}
                  </div>
                )}

                {resolvedSummary && (
                  <div className="rounded-xl bg-[#EDF7F4] border-l-4 border-l-[#0E6954] p-3.5 text-xs text-[#0B1320]">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-[#0E6954] mb-1">
                      Executive Summary
                    </div>
                    <p className="whitespace-pre-line leading-relaxed">{resolvedSummary}</p>
                  </div>
                )}

                {resolvedSections.map((sec) => (
                  <section key={sec.id} className="space-y-2">
                    <h2 className="text-xs font-extrabold uppercase tracking-wider text-[#070E1A] border-b border-[#D7B158] pb-1">
                      {sec.title}
                    </h2>

                    {sec.type === 'kv' && sec.kv && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
                        {sec.kv.map((item, i) => (
                          <div
                            key={i}
                            className="flex items-center justify-between gap-2 py-1 border-b border-[#EAE6DC]"
                          >
                            <span className="text-[#516075]">{item.label}</span>
                            <strong className="font-mono text-[#070E1A] text-right">{item.value}</strong>
                          </div>
                        ))}
                      </div>
                    )}

                    {sec.type === 'table' && sec.headers && (
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-[11px] border-collapse">
                          <thead>
                            <tr className="bg-[#070E1A] text-white">
                              {sec.headers.map((h, hi) => (
                                <th key={hi} className="py-1.5 px-2 font-bold border border-[#070E1A]">
                                  {h}
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody>
                            {(sec.rows ?? []).map((r, ri) => (
                              <tr key={ri} className={ri % 2 === 0 ? 'bg-white' : 'bg-[#FAF9F6]'}>
                                {r.map((cell, ci) => (
                                  <td key={ci} className="py-1.5 px-2 border border-[#E6E2D8]">
                                    {cell}
                                  </td>
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}

                    {sec.type === 'bullets' && sec.bullets && (
                      <ul className="list-disc pl-5 space-y-1 text-xs text-[#0B1320]">
                        {sec.bullets.map((b, bi) => (
                          <li key={bi}>{b}</li>
                        ))}
                      </ul>
                    )}

                    {sec.type === 'text' && sec.text && (
                      <p className="text-xs leading-relaxed text-[#0B1320] whitespace-pre-line">{sec.text}</p>
                    )}
                  </section>
                ))}

                {advisorNote && (
                  <div className="rounded-xl bg-[#FAF5E8] border border-[#E6D6AA] p-3 text-xs text-[#5B4D2A]">
                    <strong>Advisor Note:</strong> {advisorNote}
                  </div>
                )}
              </CorporateLetterheadShell>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
