import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Columns,
  Edit3,
  Eye,
  EyeOff,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Layers,
  MessageSquare,
  Plus,
  Printer,
  RotateCcw,
  Rows,
  Save,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import {
  BW_COMPANY_EMAIL,
  BW_COMPANY_NAME,
  BW_COMPANY_PHONE,
  BW_COMPANY_PRIMARY_WEBSITE,
  BW_DET_LICENCE,
  BW_DUL_NUMBER,
  BW_FEE_POLICY,
} from '@shared/corporate-footer';
import { apiGet, apiPut } from '../../lib/api';
import {
  buildStandaloneLetterheadHtml,
  CorporateLetterheadShell,
  DEFAULT_DISCLAIMER_TEXT,
  LETTERHEAD_PRESETS,
  LETTERHEAD_STYLES,
  type LetterheadPreset,
  type LetterheadVisualStyle,
  type StandaloneHtmlVisibility,
} from './CorporateLetterheadShell';
import { CorporateActionButton } from '../motion/CorporatePrimitives21';
import { captureCalcBase, lookupBoundValue, recalcSections, type StudioCalcRules } from '@shared/studio-recalc';

export interface StudioMetricItem {
  label: string;
  value: string;
  hint?: string;
  /** Live value: taken from a kv row / table cell, so hiding or editing that row updates the card. */
  bind?: { section: string; row: string; col?: number };
  /** Live hint: `hintTemplate` with {value} replaced by the bound row's value. */
  hintBind?: { section: string; row: string; col?: number };
  hintTemplate?: string;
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
  /** Derived rows (fees as % of price/loan, differences, totals) recomputed live on hide/edit. */
  calc?: StudioCalcRules;
}

export interface StudioDocumentPayload {
  title: string;
  subtitle?: string;
  docCategory?: string;
  referenceCode: string;
  issueDate?: string;
  clientName?: string;
  clientPhone?: string;
  clientEmail?: string;
  advisorName?: string;
  advisorTitle?: string;
  advisorPhone?: string;
  advisorEmail?: string;
  executiveSummary?: string;
  advisorNote?: string;
  disclaimerText?: string;
  footerNote?: string;
  showSignatureBlock?: boolean;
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

export interface StudioVisibilityFlags extends Required<StandaloneHtmlVisibility> {}

export interface StudioSavedPreset {
  preset: LetterheadPreset;
  visualStyle: LetterheadVisualStyle;
  visibility: StudioVisibilityFlags;
  disclaimerText?: string;
  footerNote?: string;
}

export const DEFAULT_STUDIO_VISIBILITY: StudioVisibilityFlags = {
  showLogo: true,
  showCompanyName: true,
  showLicenses: true,
  showContactBar: true,
  showRefBadge: true,
  showDate: true,
  showTitle: true,
  showSubtitle: true,
  showClientBlock: true,
  showExecutiveSummary: true,
  showKpiStrip: true,
  showTables: true,
  showNotes: true,
  showDisclaimer: true,
  showSignatureBlock: false,
  showFooter: true,
  showPageNumbers: true,
  showWatermark: true,
};

export const STUDIO_VISIBILITY_META: ReadonlyArray<{
  key: keyof StudioVisibilityFlags;
  label: string;
  group: 'header' | 'body' | 'footer';
}> = [
  { key: 'showLogo', label: 'Company Emblem / Logo', group: 'header' },
  { key: 'showCompanyName', label: 'Company Name', group: 'header' },
  { key: 'showLicenses', label: 'DET 1193921 & DUL CC5804', group: 'header' },
  { key: 'showContactBar', label: 'Header Contact Bar', group: 'header' },
  { key: 'showRefBadge', label: 'Permanent Ref Badge', group: 'header' },
  { key: 'showDate', label: 'Issue Date', group: 'header' },
  { key: 'showTitle', label: 'Document Title', group: 'header' },
  { key: 'showSubtitle', label: 'Document Subtitle', group: 'header' },
  { key: 'showClientBlock', label: 'Client & Advisor Block', group: 'header' },
  { key: 'showKpiStrip', label: 'KPI Metrics Strip', group: 'body' },
  { key: 'showExecutiveSummary', label: 'Executive Summary', group: 'body' },
  { key: 'showTables', label: 'Comparison & Data Tables', group: 'body' },
  { key: 'showNotes', label: 'Advisor Notes Box', group: 'body' },
  { key: 'showWatermark', label: 'Corporate Watermark', group: 'body' },
  { key: 'showSignatureBlock', label: 'Signature & Corporate Seal', group: 'footer' },
  { key: 'showDisclaimer', label: 'CBUAE Regulatory Disclaimer', group: 'footer' },
  { key: 'showFooter', label: 'Statutory UAE Footer', group: 'footer' },
  { key: 'showPageNumbers', label: 'Page Numbers (1 of 1)', group: 'footer' },
];

const STUDIO_PRESET_KEY = 'bwos_doc_studio_preset_v1';

export function loadStudioPresetLocal(): StudioSavedPreset {
  try {
    const raw = localStorage.getItem(STUDIO_PRESET_KEY);
    if (!raw) {
      return {
        preset: 'executive-difc',
        visualStyle: 'emerald-gold',
        visibility: { ...DEFAULT_STUDIO_VISIBILITY },
      };
    }
    const parsed = JSON.parse(raw) as Partial<StudioSavedPreset>;
    return {
      preset: parsed.preset || 'executive-difc',
      visualStyle: parsed.visualStyle || 'emerald-gold',
      visibility: { ...DEFAULT_STUDIO_VISIBILITY, ...(parsed.visibility || {}) },
      disclaimerText: parsed.disclaimerText,
      footerNote: parsed.footerNote,
    };
  } catch {
    return {
      preset: 'executive-difc',
      visualStyle: 'emerald-gold',
      visibility: { ...DEFAULT_STUDIO_VISIBILITY },
    };
  }
}

export function saveStudioPresetLocal(data: StudioSavedPreset): void {
  try {
    localStorage.setItem(STUDIO_PRESET_KEY, JSON.stringify(data));
  } catch {
    // ignore storage errors
  }
}

interface EditableMetric extends StudioMetricItem {
  id: string;
  visible: boolean;
  /** Typed over by the user: stop following the bound row. */
  manualValue?: boolean;
  manualHint?: boolean;
}

interface EditableSection extends StudioSectionItem {
  visible: boolean;
  isCustom?: boolean;
  hiddenCols: number[];
  hiddenRows: number[];
  hiddenKvRows: number[];
  hiddenBullets: number[];
  calcBase?: Record<string, number>;
  manualCells?: string[];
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
    visibility: StudioVisibilityFlags;
  },
  format: 'png' | 'jpeg',
): Promise<Blob> {
  const mime = format === 'png' ? 'image/png' : 'image/jpeg';
  const width = 1120;
  const height = Math.max(1440, 620 + meta.sections.length * 240);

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

  const canvas = document.createElement('canvas');
  canvas.width = 1240;
  canvas.height = Math.max(1754, 720 + meta.sections.length * 220);
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const grad = ctx.createLinearGradient(0, 0, canvas.width, 210);
  grad.addColorStop(0, '#070E1A');
  grad.addColorStop(0.6, '#0A4A3E');
  grad.addColorStop(1, '#0E6954');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, canvas.width, 210);
  ctx.fillStyle = '#D7B158';
  ctx.fillRect(0, 206, canvas.width, 5);

  if (meta.visibility.showCompanyName || meta.visibility.showLicenses) {
    ctx.fillStyle = '#ECD9A2';
    ctx.font = 'bold 16px "Segoe UI", Arial, sans-serif';
    const headerLine = [
      meta.visibility.showCompanyName ? BW_COMPANY_NAME : '',
      meta.visibility.showLicenses ? `DET ${BW_DET_LICENCE} · DUL ${BW_DUL_NUMBER}` : '',
    ]
      .filter(Boolean)
      .join(' · ');
    ctx.fillText(headerLine, 56, 52);
  }

  if (meta.visibility.showTitle) {
    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 34px "Segoe UI", Arial, sans-serif';
    ctx.fillText(meta.title.slice(0, 56), 56, 108);
  }

  if (meta.visibility.showRefBadge || meta.visibility.showDate) {
    ctx.fillStyle = '#D7B158';
    ctx.font = 'bold 20px monospace';
    const refParts = [
      meta.visibility.showRefBadge ? `REF: ${meta.refCode}` : '',
      meta.visibility.showDate ? `DATE: ${meta.issueDate}` : '',
    ].filter(Boolean);
    ctx.fillText(refParts.join('   |   '), 56, 150);
  }

  if (meta.visibility.showClientBlock) {
    ctx.fillStyle = '#E2E8F0';
    ctx.font = '18px "Segoe UI", Arial, sans-serif';
    ctx.fillText(
      `${meta.clientName ? `Client: ${meta.clientName}   ·   ` : ''}Advisor: ${meta.advisorName}`,
      56,
      182,
    );
  }

  let y = 250;
  if (meta.visibility.showKpiStrip && meta.metrics.length > 0) {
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

  if (meta.visibility.showExecutiveSummary && meta.executiveSummary) {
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

  if (meta.visibility.showFooter) {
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
  }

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
  const [railTab, setRailTab] = useState<'visibility' | 'fields' | 'blocks'>('visibility');
  const [inlineEditMode, setInlineEditMode] = useState(true);
  const [preset, setPreset] = useState<LetterheadPreset>('executive-difc');
  const [visualStyle, setVisualStyle] = useState<LetterheadVisualStyle>('emerald-gold');
  const [vis, setVis] = useState<StudioVisibilityFlags>({ ...DEFAULT_STUDIO_VISIBILITY });

  // Editable Document Header / Footer / Metadata Fields
  const [companyName, setCompanyName] = useState(BW_COMPANY_NAME);
  const [docCategory, setDocCategory] = useState('UAE MORTGAGE ADVISORY');
  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [refCode, setRefCode] = useState('');
  const [issueDate, setIssueDate] = useState('');
  const [clientName, setClientName] = useState('');
  const [clientPhone, setClientPhone] = useState('');
  const [clientEmail, setClientEmail] = useState('');
  const [advisorName, setAdvisorName] = useState('Betterway Advisory Desk');
  const [advisorTitle, setAdvisorTitle] = useState('CBUAE Mortgage Specialist');
  const [advisorPhone, setAdvisorPhone] = useState('');
  const [advisorEmail, setAdvisorEmail] = useState(BW_COMPANY_EMAIL);
  const [executiveSummary, setExecutiveSummary] = useState('');
  const [advisorNote, setAdvisorNote] = useState('');
  const [disclaimerText, setDisclaimerText] = useState(DEFAULT_DISCLAIMER_TEXT);
  const [footerNote, setFooterNote] = useState('');
  const [signatoryName, setSignatoryName] = useState('');
  const [watermarkText, setWatermarkText] = useState(BW_COMPANY_NAME);
  const [blindMode, setBlindMode] = useState(false);

  // Editable KPI Metrics & Sections
  const [metricsState, setMetricsState] = useState<EditableMetric[]>([]);
  const [sectionsState, setSectionsRaw] = useState<EditableSection[]>([]);
  // Every change goes through the live recalculation, so totals and % fees follow hidden / edited rows.
  const setSectionsState = (u: EditableSection[] | ((prev: EditableSection[]) => EditableSection[])) =>
    setSectionsRaw((prev) => recalcSections(typeof u === 'function' ? u(prev) : u, prev));
  const [newSectionTitle, setNewSectionTitle] = useState('');
  const [newSectionType, setNewSectionType] = useState<StudioSectionItem['type']>('text');
  const [expandedSectionCtrl, setExpandedSectionCtrl] = useState<string | null>(null);

  const [copiedWa, setCopiedWa] = useState(false);
  const [imgBusy, setImgBusy] = useState<null | 'png' | 'jpeg'>(null);
  const [savingPreset, setSavingPreset] = useState(false);

  // Hydrate preset from localStorage & server on open
  useEffect(() => {
    if (!open || !doc) return;
    const saved = loadStudioPresetLocal();
    setPreset(saved.preset);
    setVisualStyle(saved.visualStyle);
    setVis({
      ...DEFAULT_STUDIO_VISIBILITY,
      ...saved.visibility,
      showSignatureBlock: doc.showSignatureBlock ?? saved.visibility.showSignatureBlock,
    });
    setCompanyName(BW_COMPANY_NAME);
    setDocCategory(doc.docCategory || 'UAE MORTGAGE ADVISORY');
    setTitle(doc.title);
    setSubtitle(doc.subtitle || '');
    setRefCode(doc.referenceCode || `BW-REF-${new Date().getFullYear()}-000001`);
    setIssueDate(
      doc.issueDate ||
        new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }),
    );
    setClientName(doc.clientName || '');
    setClientPhone(doc.clientPhone || '');
    setClientEmail(doc.clientEmail || '');
    setAdvisorName(doc.advisorName || 'Betterway Advisory Desk');
    setAdvisorTitle(doc.advisorTitle || 'CBUAE Mortgage Specialist');
    setAdvisorPhone(doc.advisorPhone || '');
    setAdvisorEmail(doc.advisorEmail || BW_COMPANY_EMAIL);
    setExecutiveSummary(doc.executiveSummary || '');
    setAdvisorNote(doc.advisorNote || '');
    setDisclaimerText(doc.disclaimerText || saved.disclaimerText || DEFAULT_DISCLAIMER_TEXT);
    setFooterNote(
      doc.footerNote ||
        saved.footerNote ||
        `${BW_COMPANY_NAME} · DET ${BW_DET_LICENCE} · DUL ${BW_DUL_NUMBER} · ${BW_FEE_POLICY} · Subject to CBUAE lending guidelines.`,
    );
    setSignatoryName(doc.advisorName || 'Betterway Advisory Desk');
    setWatermarkText(BW_COMPANY_NAME);
    setBlindMode(Boolean(doc.blindMode));

    setMetricsState(
      (doc.metrics ?? []).map((m, idx) => ({
        id: `kpi-${idx}`,
        label: m.label,
        value: m.value,
        hint: m.hint,
        bind: m.bind,
        hintBind: m.hintBind,
        hintTemplate: m.hintTemplate,
        visible: true,
      })),
    );
    setSectionsRaw(
      doc.sections.map((s) => ({
        ...s,
        headers: s.headers ? [...s.headers] : undefined,
        rows: s.rows ? s.rows.map((r) => [...r]) : undefined,
        kv: s.kv ? s.kv.map((item) => ({ ...item })) : undefined,
        bullets: s.bullets ? [...s.bullets] : undefined,
        visible: s.defaultVisible !== false,
        hiddenCols: [],
        hiddenRows: [],
        hiddenKvRows: [],
        hiddenBullets: [],
        calcBase: s.calc ? captureCalcBase({ ...s, hiddenKvRows: [], hiddenRows: [] }) : undefined,
        manualCells: [],
      })),
    );

    // Non-blocking server preset sync
    apiGet<{
      ok?: boolean;
      defaultPreset?: LetterheadPreset;
      visualStyle?: LetterheadVisualStyle;
      studioDefaults?: Partial<StudioSavedPreset> | null;
    }>('/api/office/letterhead')
      .then((res) => {
        if (!res?.ok) return;
        if (res.defaultPreset) setPreset(res.defaultPreset);
        if (res.visualStyle) setVisualStyle(res.visualStyle);
        if (res.studioDefaults?.visibility) {
          setVis((prev) => ({
            ...prev,
            ...res.studioDefaults!.visibility,
            showSignatureBlock: doc.showSignatureBlock ?? res.studioDefaults!.visibility!.showSignatureBlock ?? prev.showSignatureBlock,
          }));
        }
        if (res.studioDefaults?.disclaimerText && !doc.disclaimerText) {
          setDisclaimerText(res.studioDefaults.disclaimerText);
        }
        if (res.studioDefaults?.footerNote && !doc.footerNote) {
          setFooterNote(res.studioDefaults.footerNote);
        }
      })
      .catch(() => undefined);
  }, [open, doc]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const applyMask = (s: string) => (blindMode && doc?.bankAliases ? maskBankText(s, doc.bankAliases) : s);

  const liveMetrics = useMemo<EditableMetric[]>(
    () =>
      metricsState.map((m) => {
        let next = m;
        if (m.bind && !m.manualValue) {
          const v = lookupBoundValue(sectionsState, m.bind);
          if (v != null) next = { ...next, value: v.split(' — ')[0]! };
        }
        if (m.hintBind && m.hintTemplate && !m.manualHint) {
          const v = lookupBoundValue(sectionsState, m.hintBind);
          if (v != null) next = { ...next, hint: m.hintTemplate.replace('{value}', v.split(' — ')[0]!) };
        }
        return next;
      }),
    [metricsState, sectionsState],
  );

  const resolvedMetrics = useMemo<StudioMetricItem[]>(() => {
    if (!vis.showKpiStrip) return [];
    return liveMetrics
      .filter((m) => m.visible)
      .map((m) => ({
        label: applyMask(m.label),
        value: applyMask(m.value),
        hint: m.hint ? applyMask(m.hint) : undefined,
      }));
  }, [liveMetrics, vis.showKpiStrip, blindMode, doc?.bankAliases]);

  const resolvedSections = useMemo<StudioSectionItem[]>(() => {
    return sectionsState
      .filter((s) => s.visible && (vis.showTables || s.type !== 'table'))
      .map((s) => {
        if (s.type === 'table' && s.headers) {
          const visibleColIndexes = s.headers
            .map((_, idx) => idx)
            .filter((idx) => !s.hiddenCols.includes(idx));
          const filteredHeaders = visibleColIndexes.map((ci) => applyMask(s.headers![ci] ?? ''));
          const filteredRows = (s.rows ?? [])
            .filter((_, ri) => !s.hiddenRows.includes(ri))
            .map((r) => visibleColIndexes.map((ci) => applyMask(r[ci] ?? '')));
          return {
            id: s.id,
            title: applyMask(s.title),
            type: 'table' as const,
            headers: filteredHeaders,
            rows: filteredRows,
          };
        }
        if (s.type === 'kv' && s.kv) {
          return {
            id: s.id,
            title: applyMask(s.title),
            type: 'kv' as const,
            kv: s.kv
              .filter((_, i) => !s.hiddenKvRows.includes(i))
              .map((item) => ({ label: applyMask(item.label), value: applyMask(item.value) })),
          };
        }
        if (s.type === 'bullets' && s.bullets) {
          return {
            id: s.id,
            title: applyMask(s.title),
            type: 'bullets' as const,
            bullets: s.bullets.filter((_, i) => !s.hiddenBullets.includes(i)).map(applyMask),
          };
        }
        return {
          id: s.id,
          title: applyMask(s.title),
          type: 'text' as const,
          text: s.text ? applyMask(s.text) : '',
        };
      });
  }, [sectionsState, vis.showTables, blindMode, doc?.bankAliases]);

  const resolvedSummary = useMemo(() => applyMask(executiveSummary), [executiveSummary, blindMode, doc?.bankAliases]);

  if (!open || !doc) return null;

  const toggleVis = (key: keyof StudioVisibilityFlags) =>
    setVis((prev) => ({ ...prev, [key]: !prev[key] }));

  const updateSection = (secId: string, updater: (sec: EditableSection) => EditableSection) => {
    setSectionsState((prev) => prev.map((s) => (s.id === secId ? updater(s) : s)));
  };

  const moveSection = (idx: number, dir: -1 | 1) => {
    setSectionsState((prev) => {
      const target = idx + dir;
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      [next[idx], next[target]] = [next[target], next[idx]];
      return next;
    });
  };

  const addCustomSection = () => {
    const cleanTitle = newSectionTitle.trim() || `Custom ${newSectionType.toUpperCase()} Block`;
    const id = `custom-sec-${Date.now()}`;
    const next: EditableSection = {
      id,
      title: cleanTitle,
      type: newSectionType,
      visible: true,
      isCustom: true,
      hiddenCols: [],
      hiddenRows: [],
      hiddenKvRows: [],
      hiddenBullets: [],
      ...(newSectionType === 'text'
        ? { text: 'Enter custom advisory commentary, conditions, or bank underwriting notes here.' }
        : newSectionType === 'bullets'
          ? { bullets: ['First custom advisory highlight', 'Second client action item'] }
          : newSectionType === 'kv'
            ? {
                kv: [
                  { label: 'Parameter 1', value: 'Value 1' },
                  { label: 'Parameter 2', value: 'Value 2' },
                ],
              }
            : {
                headers: ['Item', 'Detail', 'Amount (AED)'],
                rows: [
                  ['Custom Row 1', 'Click any cell to edit', '0'],
                  ['Custom Row 2', 'Add or hide rows/columns', '0'],
                ],
              }),
    };
    setSectionsState((prev) => [...prev, next]);
    setNewSectionTitle('');
    setExpandedSectionCtrl(id);
    onToast?.(`Added custom "${cleanTitle}" block`);
  };

  const addKpiCard = () => {
    setMetricsState((prev) => [
      ...prev,
      { id: `kpi-${Date.now()}`, label: 'Custom Metric', value: 'AED 0', hint: 'Click to edit', visible: true },
    ]);
  };

  const toggleNumberInList = (list: number[], idx: number) =>
    list.includes(idx) ? list.filter((x) => x !== idx) : [...list, idx];

  const handleSavePreset = async () => {
    setSavingPreset(true);
    const payload: StudioSavedPreset = {
      preset,
      visualStyle,
      visibility: vis,
      disclaimerText,
      footerNote,
    };
    saveStudioPresetLocal(payload);
    try {
      await apiPut('/api/office/letterhead', {
        defaultPreset: preset,
        visualStyle,
        studioDefaults: payload,
      });
      onToast?.('Document Studio layout preset saved to workspace');
    } catch {
      onToast?.('Document Studio layout preset saved locally');
    } finally {
      setSavingPreset(false);
    }
  };

  const handleResetPreset = async () => {
    const resetData: StudioSavedPreset = {
      preset: 'executive-difc',
      visualStyle: 'emerald-gold',
      visibility: { ...DEFAULT_STUDIO_VISIBILITY },
      disclaimerText: DEFAULT_DISCLAIMER_TEXT,
    };
    setPreset(resetData.preset);
    setVisualStyle(resetData.visualStyle);
    setVis({ ...DEFAULT_STUDIO_VISIBILITY });
    setDisclaimerText(DEFAULT_DISCLAIMER_TEXT);
    setMetricsState((prev) => prev.map((m) => ({ ...m, visible: true })));
    setSectionsState((prev) =>
      prev.map((s) => ({
        ...s,
        visible: true,
        hiddenCols: [],
        hiddenRows: [],
        hiddenKvRows: [],
        hiddenBullets: [],
      })),
    );
    saveStudioPresetLocal(resetData);
    await apiPut('/api/office/letterhead', {
      defaultPreset: resetData.preset,
      visualStyle: resetData.visualStyle,
      studioDefaults: null,
    }).catch(() => undefined);
    onToast?.('Reset Document Studio layout & visibility to defaults');
  };

  const baseFileName = `${(title || 'Betterway-Report').replace(/[^a-zA-Z0-9_-]+/g, '-').slice(0, 48)}-${refCode}`;

  const getHtml = (forWord = false) =>
    buildStandaloneLetterheadHtml({
      docTitle: title || doc.title,
      docSubtitle: subtitle || undefined,
      docCategory,
      companyName,
      referenceCode: refCode,
      issueDate,
      advisorName,
      advisorTitle,
      advisorPhone: advisorPhone || undefined,
      advisorEmail,
      clientName: clientName || undefined,
      clientPhone: clientPhone || undefined,
      clientEmail: clientEmail || undefined,
      executiveSummary: resolvedSummary,
      advisorNote,
      disclaimerText,
      signatoryName: signatoryName || advisorName,
      signatoryTitle: advisorTitle,
      watermarkText,
      preset,
      visualStyle,
      visibility: vis,
      metrics: resolvedMetrics,
      sections: resolvedSections,
      footerNote,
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
          visibility: vis,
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
    const firstTable = resolvedSections.find((s) => s.type === 'table' && s.headers?.length);
    if (firstTable?.headers) {
      headers = firstTable.headers;
      rows = firstTable.rows ?? [];
    } else if (doc.csvExport && doc.csvExport.headers.length > 0) {
      headers = doc.csvExport.headers;
      rows = doc.csvExport.rows.map((r) =>
        r.map((cell) => (blindMode ? maskBankText(String(cell), doc.bankAliases) : cell)),
      );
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
    const lines: string[] = [];
    if (vis.showTitle) lines.push(`*${title || doc.title}*`);
    if (vis.showSubtitle && subtitle) lines.push(subtitle);
    if (vis.showRefBadge || vis.showDate) {
      lines.push(
        [vis.showRefBadge ? `Ref: *${refCode}*` : '', vis.showDate ? `Date: ${issueDate}` : '']
          .filter(Boolean)
          .join(' | '),
      );
    }
    if (vis.showClientBlock && clientName) lines.push(`Client: ${clientName}`);
    if (resolvedMetrics.length > 0) {
      lines.push('');
      for (const m of resolvedMetrics) {
        lines.push(`• *${m.label}:* ${m.value}${m.hint ? ` (${m.hint})` : ''}`);
      }
    }
    if (vis.showExecutiveSummary && resolvedSummary) {
      lines.push('');
      lines.push(resolvedSummary);
    }
    if (vis.showNotes && advisorNote) {
      lines.push('');
      lines.push(`Note: ${advisorNote}`);
    }
    lines.push('');
    lines.push(`— ${advisorName}${advisorPhone ? ` · ${advisorPhone}` : ''}`);
    if (vis.showCompanyName || vis.showLicenses) {
      lines.push(`${companyName} | DET ${BW_DET_LICENCE} | DUL ${BW_DUL_NUMBER}`);
    }
    if (vis.showContactBar) {
      lines.push(`${BW_FEE_POLICY} · ${BW_COMPANY_PHONE} · ${BW_COMPANY_PRIMARY_WEBSITE}`);
    }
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

  const visibleSectionsCount = sectionsState.filter((s) => s.visible).length;

  const modalContent = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Betterway Document Preview Studio"
      data-testid="document-preview-studio"
      className="fixed inset-0 z-[110] flex items-center justify-center bg-black/65 backdrop-blur-xs p-2 sm:p-4"
    >
      <div className="w-full max-w-[1440px] h-[94vh] rounded-2xl bg-[var(--bwos-surface,#FFFFFF)] text-[var(--bwos-ink,#070E1A)] border border-[#D7B158]/35 shadow-2xl flex flex-col overflow-hidden">
        {/* Top Studio Bar */}
        <div className="px-4 py-2.5 bg-[#070E1A] text-white border-b border-[#D7B158]/30 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <img src="/brand/betterway-icon.svg" alt="" className="w-7 h-7 object-contain shrink-0" />
            <div className="min-w-0">
              <div className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#D7B158]">
                Granular Document Edit / Hide / Export Studio
              </div>
              <div className="text-sm font-bold truncate">{title || doc.title}</div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setInlineEditMode((v) => !v)}
              data-testid="studio-inline-edit-toggle"
              className={`h-8 px-2.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1.5 border cursor-pointer transition ${
                inlineEditMode
                  ? 'bg-[#D7B158]/20 text-[#ECD9A2] border-[#D7B158]'
                  : 'bg-white/10 text-white/80 border-white/15 hover:bg-white/15'
              }`}
              title="Toggle click-to-edit cells, KPIs, and section controls directly on the A4 preview"
            >
              <Edit3 className="w-3.5 h-3.5" />
              {inlineEditMode ? 'Inline Edit ON' : 'Clean Preview'}
            </button>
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
          {/* Left 3-Tab Granular Control Rail */}
          <aside className="lg:col-span-4 border-b lg:border-b-0 lg:border-r border-[var(--bwos-border,rgba(7,14,26,0.1))] bg-[var(--bwos-surface-2,#F6F4EF)] flex flex-col min-h-0 max-h-[42vh] lg:max-h-none text-xs">
            {/* Rail Tab Bar */}
            <div className="grid grid-cols-3 gap-1 p-2 border-b border-[var(--bwos-border,rgba(7,14,26,0.1))] bg-[var(--bwos-surface,#FFFFFF)]">
              <button
                type="button"
                onClick={() => setRailTab('visibility')}
                className={`py-1.5 px-2 rounded-lg font-bold text-[11px] inline-flex items-center justify-center gap-1 cursor-pointer transition ${
                  railTab === 'visibility'
                    ? 'bg-[#070E1A] text-[#D7B158]'
                    : 'text-[var(--bwos-muted,#5E6B7B)] hover:bg-black/5'
                }`}
              >
                <Eye className="w-3.5 h-3.5" /> Show / Hide
              </button>
              <button
                type="button"
                onClick={() => setRailTab('fields')}
                className={`py-1.5 px-2 rounded-lg font-bold text-[11px] inline-flex items-center justify-center gap-1 cursor-pointer transition ${
                  railTab === 'fields'
                    ? 'bg-[#070E1A] text-[#D7B158]'
                    : 'text-[var(--bwos-muted,#5E6B7B)] hover:bg-black/5'
                }`}
              >
                <Edit3 className="w-3.5 h-3.5" /> Edit Fields
              </button>
              <button
                type="button"
                onClick={() => setRailTab('blocks')}
                className={`py-1.5 px-2 rounded-lg font-bold text-[11px] inline-flex items-center justify-center gap-1 cursor-pointer transition ${
                  railTab === 'blocks'
                    ? 'bg-[#070E1A] text-[#D7B158]'
                    : 'text-[var(--bwos-muted,#5E6B7B)] hover:bg-black/5'
                }`}
              >
                <Layers className="w-3.5 h-3.5" /> Style & Blocks
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-3.5 space-y-4">
              {/* Always-Accessible Blind-Bank Switch */}
              {doc.blindModeSupported && (
                <div className="rounded-xl border border-[#D7B158]/50 bg-[#FAF5E8] p-2.5 flex items-center justify-between gap-2">
                  <div>
                    <div className="font-bold text-[#070E1A] text-[11.5px]">Hide Bank Names (Blind Proposal)</div>
                    <div className="text-[10px] text-[#5B4D2A]">Masks lender names across PDF, Word, PNG, CSV & WhatsApp</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setBlindMode((v) => !v)}
                    className={`px-2.5 py-1 rounded-full text-[10.5px] font-bold cursor-pointer border shrink-0 ${
                      blindMode ? 'bg-[#070E1A] text-[#D7B158] border-[#D7B158]' : 'bg-white text-slate-700 border-slate-300'
                    }`}
                  >
                    {blindMode ? 'BLIND ON' : 'NAMED'}
                  </button>
                </div>
              )}

              {/* TAB 1: SHOW / HIDE EVERY ELEMENT, SECTION, COLUMN & ROW */}
              {railTab === 'visibility' && (
                <>
                  {(['header', 'body', 'footer'] as const).map((grp) => (
                    <div key={grp} className="space-y-1.5">
                      <div className="text-[10px] font-bold uppercase tracking-[0.14em] text-[#0E6954]">
                        {grp === 'header' ? 'Header Elements' : grp === 'body' ? 'Document Body Elements' : 'Footer & Regulatory'}
                      </div>
                      <div className="grid grid-cols-1 gap-1">
                        {STUDIO_VISIBILITY_META.filter((m) => m.group === grp).map((item) => {
                          const on = vis[item.key];
                          return (
                            <button
                              key={item.key}
                              type="button"
                              onClick={() => toggleVis(item.key)}
                              data-testid={`studio-toggle-${item.key}`}
                              className={`w-full px-2.5 py-1.5 rounded-lg border flex items-center justify-between text-left cursor-pointer transition ${
                                on
                                  ? 'bg-[var(--bwos-surface,#FFFFFF)] border-[#0E6954]/30 text-[var(--bwos-ink,#070E1A)] font-medium'
                                  : 'bg-black/5 border-transparent opacity-60 line-through'
                              }`}
                            >
                              <span className="truncate">{item.label}</span>
                              {on ? (
                                <Eye className="w-3.5 h-3.5 text-[#0E6954] shrink-0" />
                              ) : (
                                <EyeOff className="w-3.5 h-3.5 shrink-0" />
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}

                  {/* KPI Card Toggles */}
                  {metricsState.length > 0 && (
                    <div className="space-y-1.5 pt-2 border-t border-[var(--bwos-border,rgba(7,14,26,0.1))]">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-bold uppercase tracking-[0.14em] text-[#0E6954]">
                          KPI Cards ({metricsState.filter((m) => m.visible).length}/{metricsState.length})
                        </span>
                        <button
                          type="button"
                          onClick={addKpiCard}
                          className="text-[10.5px] font-bold text-[#0E6954] inline-flex items-center gap-0.5 hover:underline cursor-pointer"
                        >
                          <Plus className="w-3 h-3" /> Add KPI
                        </button>
                      </div>
                      <div className="space-y-1">
                        {metricsState.map((m) => (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() =>
                              setMetricsState((prev) =>
                                prev.map((x) => (x.id === m.id ? { ...x, visible: !x.visible } : x)),
                              )
                            }
                            className={`w-full px-2.5 py-1.5 rounded-lg border flex items-center justify-between text-left cursor-pointer ${
                              m.visible
                                ? 'bg-[var(--bwos-surface,#FFFFFF)] border-[#0E6954]/25'
                                : 'bg-black/5 border-transparent opacity-55 line-through'
                            }`}
                          >
                            <span className="truncate font-medium">
                              {applyMask(m.label)}: <strong className="font-mono">{applyMask(m.value)}</strong>
                            </span>
                            {m.visible ? <Eye className="w-3.5 h-3.5 text-[#0E6954] shrink-0" /> : <EyeOff className="w-3.5 h-3.5 shrink-0" />}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Per-Section, Per-Column & Per-Row Controls */}
                  <div className="space-y-2 pt-2 border-t border-[var(--bwos-border,rgba(7,14,26,0.1))]">
                    <div className="text-[10px] font-bold uppercase tracking-[0.14em] text-[#0E6954]">
                      Sections, Columns & Rows ({visibleSectionsCount}/{sectionsState.length})
                    </div>
                    {sectionsState.map((sec, sIdx) => {
                      const expanded = expandedSectionCtrl === sec.id;
                      return (
                        <div
                          key={sec.id}
                          className="rounded-xl border border-[var(--bwos-border,rgba(7,14,26,0.12))] bg-[var(--bwos-surface,#FFFFFF)] p-2 space-y-1.5"
                        >
                          <div className="flex items-center justify-between gap-1">
                            <button
                              type="button"
                              onClick={() => updateSection(sec.id, (s) => ({ ...s, visible: !s.visible }))}
                              className={`flex-1 flex items-center gap-1.5 text-left min-w-0 cursor-pointer ${
                                sec.visible ? 'font-bold text-[var(--bwos-ink,#070E1A)]' : 'opacity-50 line-through'
                              }`}
                            >
                              {sec.visible ? (
                                <Eye className="w-3.5 h-3.5 text-[#0E6954] shrink-0" />
                              ) : (
                                <EyeOff className="w-3.5 h-3.5 shrink-0" />
                              )}
                              <span className="truncate">{applyMask(sec.title)}</span>
                            </button>
                            <div className="flex items-center gap-0.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => moveSection(sIdx, -1)}
                                disabled={sIdx === 0}
                                title="Move section up"
                                className="p-1 rounded hover:bg-black/5 disabled:opacity-30 cursor-pointer"
                              >
                                <ArrowUp className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => moveSection(sIdx, 1)}
                                disabled={sIdx === sectionsState.length - 1}
                                title="Move section down"
                                className="p-1 rounded hover:bg-black/5 disabled:opacity-30 cursor-pointer"
                              >
                                <ArrowDown className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setExpandedSectionCtrl(expanded ? null : sec.id)}
                                title="Toggle column & row visibility"
                                className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-[#F6F4EF] border border-black/10 cursor-pointer"
                              >
                                {expanded ? 'Close' : 'Cols/Rows'}
                              </button>
                              {sec.isCustom && (
                                <button
                                  type="button"
                                  onClick={() => setSectionsState((prev) => prev.filter((x) => x.id !== sec.id))}
                                  title="Remove custom section"
                                  className="p-1 rounded text-rose-600 hover:bg-rose-50 cursor-pointer"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              )}
                            </div>
                          </div>

                          {expanded && sec.visible && (
                            <div className="pt-1.5 border-t border-black/8 space-y-2 text-[11px]">
                              {sec.type === 'table' && sec.headers && (
                                <>
                                  <div>
                                    <div className="font-bold text-[10px] uppercase text-[#516075] mb-1">
                                      Columns ({sec.headers.length - sec.hiddenCols.length}/{sec.headers.length})
                                    </div>
                                    <div className="flex flex-wrap gap-1">
                                      {sec.headers.map((h, ci) => {
                                        const hidden = sec.hiddenCols.includes(ci);
                                        return (
                                          <button
                                            key={ci}
                                            type="button"
                                            onClick={() =>
                                              updateSection(sec.id, (s) => ({
                                                ...s,
                                                hiddenCols: toggleNumberInList(s.hiddenCols, ci),
                                              }))
                                            }
                                            className={`px-2 py-0.5 rounded-full text-[10.5px] font-semibold cursor-pointer border ${
                                              hidden
                                                ? 'bg-slate-100 text-slate-400 border-slate-200 line-through'
                                                : 'bg-[#EDF7F4] text-[#0A4A3E] border-[#0E6954]/30'
                                            }`}
                                          >
                                            {applyMask(h) || `Col ${ci + 1}`}
                                          </button>
                                        );
                                      })}
                                    </div>
                                  </div>
                                  <div>
                                    <div className="font-bold text-[10px] uppercase text-[#516075] mb-1">
                                      Rows ({(sec.rows?.length ?? 0) - sec.hiddenRows.length}/{sec.rows?.length ?? 0})
                                    </div>
                                    <div className="max-h-36 overflow-y-auto space-y-0.5 pr-1">
                                      {(sec.rows ?? []).map((r, ri) => {
                                        const hidden = sec.hiddenRows.includes(ri);
                                        return (
                                          <button
                                            key={ri}
                                            type="button"
                                            onClick={() =>
                                              updateSection(sec.id, (s) => ({
                                                ...s,
                                                hiddenRows: toggleNumberInList(s.hiddenRows, ri),
                                              }))
                                            }
                                            className={`w-full px-2 py-1 rounded flex items-center justify-between text-left cursor-pointer ${
                                              hidden ? 'opacity-45 line-through bg-black/5' : 'hover:bg-[#F6F4EF]'
                                            }`}
                                          >
                                            <span className="truncate">{applyMask(r[0] || `Row ${ri + 1}`)}</span>
                                            {hidden ? <EyeOff className="w-3 h-3 shrink-0" /> : <Eye className="w-3 h-3 text-[#0E6954] shrink-0" />}
                                          </button>
                                        );
                                      })}
                                    </div>
                                  </div>
                                </>
                              )}

                              {sec.type === 'kv' && sec.kv && (
                                <div className="space-y-0.5 max-h-40 overflow-y-auto">
                                  {sec.kv.map((item, ki) => {
                                    const hidden = sec.hiddenKvRows.includes(ki);
                                    return (
                                      <button
                                        key={ki}
                                        type="button"
                                        onClick={() =>
                                          updateSection(sec.id, (s) => ({
                                            ...s,
                                            hiddenKvRows: toggleNumberInList(s.hiddenKvRows, ki),
                                          }))
                                        }
                                        className={`w-full px-2 py-1 rounded flex items-center justify-between text-left cursor-pointer ${
                                          hidden ? 'opacity-45 line-through bg-black/5' : 'hover:bg-[#F6F4EF]'
                                        }`}
                                      >
                                        <span className="truncate">{applyMask(item.label)}</span>
                                        {hidden ? <EyeOff className="w-3 h-3 shrink-0" /> : <Eye className="w-3 h-3 text-[#0E6954] shrink-0" />}
                                      </button>
                                    );
                                  })}
                                </div>
                              )}

                              {sec.type === 'bullets' && sec.bullets && (
                                <div className="space-y-0.5 max-h-40 overflow-y-auto">
                                  {sec.bullets.map((b, bi) => {
                                    const hidden = sec.hiddenBullets.includes(bi);
                                    return (
                                      <button
                                        key={bi}
                                        type="button"
                                        onClick={() =>
                                          updateSection(sec.id, (s) => ({
                                            ...s,
                                            hiddenBullets: toggleNumberInList(s.hiddenBullets, bi),
                                          }))
                                        }
                                        className={`w-full px-2 py-1 rounded flex items-center justify-between text-left cursor-pointer ${
                                          hidden ? 'opacity-45 line-through bg-black/5' : 'hover:bg-[#F6F4EF]'
                                        }`}
                                      >
                                        <span className="truncate">{applyMask(b)}</span>
                                        {hidden ? <EyeOff className="w-3 h-3 shrink-0" /> : <Eye className="w-3 h-3 text-[#0E6954] shrink-0" />}
                                      </button>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </>
              )}

              {/* TAB 2: INLINE EDIT EVERY HEADER / CLIENT / ADVISOR / FOOTER / KPI FIELD */}
              {railTab === 'fields' && (
                <div className="space-y-3">
                  <div className="text-[10px] font-bold uppercase tracking-[0.14em] text-[#0E6954]">
                    Header & Title Fields
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">Company Header Name</label>
                    <input
                      value={companyName}
                      onChange={(e) => setCompanyName(e.target.value)}
                      className="w-full h-8 px-2.5 rounded-lg bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block font-semibold mb-1">Category Badge</label>
                      <input
                        value={docCategory}
                        onChange={(e) => setDocCategory(e.target.value)}
                        className="w-full h-8 px-2.5 rounded-lg bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold mb-1">Issue Date</label>
                      <input
                        value={issueDate}
                        onChange={(e) => setIssueDate(e.target.value)}
                        className="w-full h-8 px-2.5 rounded-lg bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">Document Title</label>
                    <input
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      className="w-full h-8 px-2.5 rounded-lg bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">Subtitle / Tagline</label>
                    <input
                      value={subtitle}
                      onChange={(e) => setSubtitle(e.target.value)}
                      placeholder="Optional subtitle beneath document title..."
                      className="w-full h-8 px-2.5 rounded-lg bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">Permanent Ref #</label>
                    <input
                      value={refCode}
                      onChange={(e) => setRefCode(e.target.value.toUpperCase())}
                      className="w-full h-8 px-2.5 rounded-lg font-mono text-[11px] bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                    />
                  </div>

                  <div className="pt-2 border-t border-[var(--bwos-border,rgba(7,14,26,0.1))] space-y-2">
                    <div className="text-[10px] font-bold uppercase tracking-[0.14em] text-[#0E6954]">
                      Client & Advisor Details
                    </div>
                    <div>
                      <label className="block font-semibold mb-1">Client Name</label>
                      <input
                        value={clientName}
                        onChange={(e) => setClientName(e.target.value)}
                        className="w-full h-8 px-2.5 rounded-lg bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block font-semibold mb-1">Client Phone</label>
                        <input
                          value={clientPhone}
                          onChange={(e) => setClientPhone(e.target.value)}
                          placeholder="+971 5X XXX XXXX"
                          className="w-full h-8 px-2.5 rounded-lg bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold mb-1">Client Email</label>
                        <input
                          value={clientEmail}
                          onChange={(e) => setClientEmail(e.target.value)}
                          placeholder="client@domain.ae"
                          className="w-full h-8 px-2.5 rounded-lg bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                        />
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block font-semibold mb-1">Advisor Name</label>
                        <input
                          value={advisorName}
                          onChange={(e) => setAdvisorName(e.target.value)}
                          className="w-full h-8 px-2.5 rounded-lg bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold mb-1">Advisor Phone</label>
                        <input
                          value={advisorPhone}
                          onChange={(e) => setAdvisorPhone(e.target.value)}
                          placeholder="+971 5X XXX XXXX"
                          className="w-full h-8 px-2.5 rounded-lg bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                        />
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block font-semibold mb-1">Advisor Title</label>
                        <input
                          value={advisorTitle}
                          onChange={(e) => setAdvisorTitle(e.target.value)}
                          className="w-full h-8 px-2.5 rounded-lg bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold mb-1">Advisor Email</label>
                        <input
                          value={advisorEmail}
                          onChange={(e) => setAdvisorEmail(e.target.value)}
                          className="w-full h-8 px-2.5 rounded-lg bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="pt-2 border-t border-[var(--bwos-border,rgba(7,14,26,0.1))] space-y-2">
                    <div className="text-[10px] font-bold uppercase tracking-[0.14em] text-[#0E6954]">
                      Narrative, Disclaimer & Footer
                    </div>
                    <div>
                      <label className="block font-semibold mb-1">Executive Summary</label>
                      <textarea
                        rows={3}
                        value={executiveSummary}
                        onChange={(e) => setExecutiveSummary(e.target.value)}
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
                    <div>
                      <label className="block font-semibold mb-1">Regulatory Disclaimer Text</label>
                      <textarea
                        rows={3}
                        value={disclaimerText}
                        onChange={(e) => setDisclaimerText(e.target.value)}
                        className="w-full p-2 rounded-lg bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold mb-1">Footer Bar Note</label>
                      <textarea
                        rows={2}
                        value={footerNote}
                        onChange={(e) => setFooterNote(e.target.value)}
                        className="w-full p-2 rounded-lg bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block font-semibold mb-1">Signatory Name</label>
                        <input
                          value={signatoryName}
                          onChange={(e) => setSignatoryName(e.target.value)}
                          className="w-full h-8 px-2.5 rounded-lg bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold mb-1">Watermark Label</label>
                        <input
                          value={watermarkText}
                          onChange={(e) => setWatermarkText(e.target.value)}
                          className="w-full h-8 px-2.5 rounded-lg bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                        />
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 3: LETTERHEAD STYLE, ADD CUSTOM SECTION BLOCKS & PRESET SAVE */}
              {railTab === 'blocks' && (
                <div className="space-y-4">
                  <div className="space-y-2">
                    <div className="flex items-center gap-1.5 font-bold text-[#0E6954] uppercase tracking-wider text-[10px]">
                      <SlidersHorizontal className="w-3.5 h-3.5" /> Letterhead Preset (4)
                    </div>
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

                  {/* Add Custom Section Block */}
                  <div className="rounded-xl border border-[#0E6954]/25 bg-[var(--bwos-surface,#FFFFFF)] p-3 space-y-2">
                    <div className="font-bold text-[#0E6954] uppercase tracking-wider text-[10px]">
                      Add Custom Section Block
                    </div>
                    <input
                      value={newSectionTitle}
                      onChange={(e) => setNewSectionTitle(e.target.value)}
                      placeholder="Section heading (e.g. Special Bank Conditions)"
                      className="w-full h-8 px-2.5 rounded-lg bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                    />
                    <div className="grid grid-cols-2 gap-1.5">
                      <select
                        value={newSectionType}
                        onChange={(e) => setNewSectionType(e.target.value as StudioSectionItem['type'])}
                        className="h-8 px-2 rounded-lg bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                      >
                        <option value="text">Narrative Text</option>
                        <option value="table">Custom Data Table</option>
                        <option value="kv">Key / Value Grid</option>
                        <option value="bullets">Bullet Checklist</option>
                      </select>
                      <button
                        type="button"
                        onClick={addCustomSection}
                        className="h-8 px-3 rounded-lg bg-[#0E6954] text-white font-bold inline-flex items-center justify-center gap-1 cursor-pointer hover:bg-[#0b5645]"
                      >
                        <Plus className="w-3.5 h-3.5" /> Add Section
                      </button>
                    </div>
                  </div>

                  {/* Save / Reset Layout Preset */}
                  <div className="rounded-xl border border-[#D7B158]/40 bg-[#FAF5E8] p-3 space-y-2">
                    <div className="font-bold text-[#070E1A] text-[11px]">Workspace Layout Preset</div>
                    <p className="text-[10.5px] text-[#5B4D2A]">
                      Save your current letterhead style, visibility toggles, disclaimer, and footer note as the workspace default.
                    </p>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={savingPreset}
                        onClick={handleSavePreset}
                        className="flex-1 h-8 px-3 rounded-lg bg-[#070E1A] text-[#D7B158] font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        <Save className="w-3.5 h-3.5" />
                        {savingPreset ? 'Saving…' : 'Save Preset'}
                      </button>
                      <button
                        type="button"
                        onClick={handleResetPreset}
                        className="h-8 px-3 rounded-lg bg-white border border-black/15 text-[#070E1A] font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" /> Reset
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </aside>

          {/* Right Live A4 Preview Pane with Direct Click-to-Edit */}
          <div className="lg:col-span-8 bg-[#E9E6DE] p-3 sm:p-6 overflow-y-auto">
            {inlineEditMode && (
              <div className="max-w-[820px] mx-auto mb-2.5 px-3 py-1.5 rounded-xl bg-[#070E1A]/90 text-[#ECD9A2] text-[11px] flex flex-wrap items-center justify-between gap-2">
                <span>
                  Click any KPI card, section heading, table header, cell, row, or note below to edit directly in place.
                </span>
                <span className="font-mono text-[10px] opacity-80">Exports sync live</span>
              </div>
            )}

            <div className="max-w-[820px] mx-auto">
              <CorporateLetterheadShell
                docTitle={title || doc.title}
                docSubtitle={subtitle || undefined}
                docCategory={docCategory}
                referenceCode={refCode}
                issueDate={issueDate}
                advisorName={advisorName}
                advisorTitle={advisorTitle}
                advisorPhone={advisorPhone || undefined}
                advisorEmail={advisorEmail}
                clientName={clientName || undefined}
                clientPhone={clientPhone || undefined}
                clientEmail={clientEmail || undefined}
                preset={preset}
                visualStyle={visualStyle}
                config={{
                  companyName,
                  showLogo: vis.showLogo,
                  showCompanyName: vis.showCompanyName,
                  showLicenses: vis.showLicenses,
                  showContactBar: vis.showContactBar,
                  showRefBadge: vis.showRefBadge,
                  showDate: vis.showDate,
                  showTitle: vis.showTitle,
                  showSubtitle: vis.showSubtitle,
                  showClientBlock: vis.showClientBlock,
                  showDisclaimer: vis.showDisclaimer,
                  showSignatureBlock: vis.showSignatureBlock,
                  showPageNumbers: vis.showPageNumbers,
                  showWatermark: vis.showWatermark,
                  showFooter: vis.showFooter,
                  disclaimerText,
                  signatoryName: signatoryName || advisorName,
                  signatoryTitle: advisorTitle,
                  watermarkText,
                }}
                footerNote={footerNote}
              >
                {/* KPI Cards Strip (Inline Editable + Hide/Unhide) */}
                {vis.showKpiStrip && liveMetrics.some((m) => m.visible) && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    {liveMetrics.map((m) => {
                      if (!m.visible) return null;
                      return (
                        <div
                          key={m.id}
                          className={`group relative rounded-xl bg-[#F7F6F2] border border-[#DEDAD0] border-t-2 border-t-[#0E6954] p-3 ${
                            inlineEditMode ? 'hover:border-[#D7B158]' : ''
                          }`}
                        >
                          {inlineEditMode && (
                            <button
                              type="button"
                              onClick={() =>
                                setMetricsState((prev) =>
                                  prev.map((x) => (x.id === m.id ? { ...x, visible: false } : x)),
                                )
                              }
                              title="Hide KPI card"
                              className="opacity-0 group-hover:opacity-100 absolute top-1.5 right-1.5 p-0.5 rounded bg-white/90 text-slate-500 hover:text-rose-600 cursor-pointer"
                            >
                              <EyeOff className="w-3 h-3" />
                            </button>
                          )}
                          {inlineEditMode ? (
                            <>
                              <input
                                value={m.label}
                                onChange={(e) =>
                                  setMetricsState((prev) =>
                                    prev.map((x) => (x.id === m.id ? { ...x, label: e.target.value } : x)),
                                  )
                                }
                                aria-label="KPI Label"
                                className="w-full bg-transparent text-[9.5px] font-bold uppercase tracking-wider text-[#516075] focus:bg-white focus:outline-none focus:ring-1 focus:ring-[#D7B158] rounded px-0.5"
                              />
                              <input
                                value={m.value}
                                onChange={(e) =>
                                  setMetricsState((prev) =>
                                    prev.map((x) => (x.id === m.id ? { ...x, value: e.target.value, manualValue: true } : x)),
                                  )
                                }
                                aria-label="KPI Value"
                                className="w-full bg-transparent text-sm sm:text-base font-extrabold font-mono text-[#070E1A] mt-1 focus:bg-white focus:outline-none focus:ring-1 focus:ring-[#D7B158] rounded px-0.5"
                              />
                              <input
                                value={m.hint || ''}
                                onChange={(e) =>
                                  setMetricsState((prev) =>
                                    prev.map((x) => (x.id === m.id ? { ...x, hint: e.target.value, manualHint: true } : x)),
                                  )
                                }
                                placeholder="Optional subtext"
                                aria-label="KPI Subtext"
                                className="w-full bg-transparent text-[10px] text-[#516075] mt-0.5 focus:bg-white focus:outline-none focus:ring-1 focus:ring-[#D7B158] rounded px-0.5"
                              />
                            </>
                          ) : (
                            <>
                              <div className="text-[9.5px] font-bold uppercase tracking-wider text-[#516075]">
                                {applyMask(m.label)}
                              </div>
                              <div className="text-sm sm:text-base font-extrabold font-mono text-[#070E1A] mt-1">
                                {applyMask(m.value)}
                              </div>
                              {m.hint && <div className="text-[10px] text-[#516075] mt-0.5 truncate">{applyMask(m.hint)}</div>}
                            </>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Executive Summary */}
                {vis.showExecutiveSummary && (resolvedSummary || inlineEditMode) && (
                  <div className="rounded-xl bg-[#EDF7F4] border-l-4 border-l-[#0E6954] p-3.5 text-xs text-[#0B1320]">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-[#0E6954] mb-1">
                      Executive Summary
                    </div>
                    {inlineEditMode ? (
                      <textarea
                        rows={2}
                        value={executiveSummary}
                        onChange={(e) => setExecutiveSummary(e.target.value)}
                        placeholder="Type executive summary..."
                        className="w-full bg-transparent resize-y leading-relaxed focus:bg-white/80 focus:outline-none focus:ring-1 focus:ring-[#0E6954] rounded p-1"
                      />
                    ) : (
                      <p className="whitespace-pre-line leading-relaxed">{resolvedSummary}</p>
                    )}
                  </div>
                )}

                {/* All Sections (Direct Inline Editing + Column/Row Hide/Unhide + Add Row/Column) */}
                {sectionsState.map((sec, sIdx) => {
                  if (!sec.visible) return null;
                  if (sec.type === 'table' && !vis.showTables) return null;

                  const visibleCols =
                    sec.type === 'table' && sec.headers
                      ? sec.headers.map((_, ci) => ci).filter((ci) => !sec.hiddenCols.includes(ci))
                      : [];

                  return (
                    <section key={sec.id} className="space-y-2 group/sec">
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#D7B158] pb-1">
                        {inlineEditMode ? (
                          <input
                            value={sec.title}
                            onChange={(e) =>
                              updateSection(sec.id, (s) => ({ ...s, title: e.target.value }))
                            }
                            aria-label="Section Title"
                            className="flex-1 min-w-[180px] text-xs font-extrabold uppercase tracking-wider text-[#070E1A] bg-transparent focus:bg-[#FAF5E8] focus:outline-none rounded px-1"
                          />
                        ) : (
                          <h2 className="text-xs font-extrabold uppercase tracking-wider text-[#070E1A]">
                            {applyMask(sec.title)}
                          </h2>
                        )}

                        {inlineEditMode && (
                          <div className="flex flex-wrap items-center gap-1 text-[10px]">
                            {sec.type === 'table' && (
                              <>
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateSection(sec.id, (s) => {
                                      const cols = s.headers?.length ?? 2;
                                      const nextRow = Array.from({ length: cols }, (_, i) =>
                                        i === 0 ? 'Custom Line Item' : '—',
                                      );
                                      return { ...s, rows: [...(s.rows ?? []), nextRow] };
                                    })
                                  }
                                  className="px-1.5 py-0.5 rounded bg-[#EDF7F4] text-[#0A4A3E] font-bold inline-flex items-center gap-0.5 cursor-pointer hover:bg-[#0E6954] hover:text-white"
                                >
                                  <Rows className="w-3 h-3" /> +Row
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateSection(sec.id, (s) => ({
                                      ...s,
                                      headers: [...(s.headers ?? []), `Column ${(s.headers?.length ?? 0) + 1}`],
                                      rows: (s.rows ?? []).map((r) => [...r, '—']),
                                    }))
                                  }
                                  className="px-1.5 py-0.5 rounded bg-[#FAF5E8] text-[#8A6518] font-bold inline-flex items-center gap-0.5 cursor-pointer hover:bg-[#D7B158] hover:text-[#070E1A]"
                                >
                                  <Columns className="w-3 h-3" /> +Col
                                </button>
                                {(sec.hiddenCols.length > 0 || sec.hiddenRows.length > 0) && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      updateSection(sec.id, (s) => ({ ...s, hiddenCols: [], hiddenRows: [] }))
                                    }
                                    className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 font-bold cursor-pointer"
                                  >
                                    Unhide ({sec.hiddenCols.length}c/{sec.hiddenRows.length}r)
                                  </button>
                                )}
                              </>
                            )}
                            {sec.type === 'kv' && (
                              <button
                                type="button"
                                onClick={() =>
                                  updateSection(sec.id, (s) => ({
                                    ...s,
                                    kv: [...(s.kv ?? []), { label: 'New Item', value: 'AED 0' }],
                                  }))
                                }
                                className="px-1.5 py-0.5 rounded bg-[#EDF7F4] text-[#0A4A3E] font-bold inline-flex items-center gap-0.5 cursor-pointer"
                              >
                                <Plus className="w-3 h-3" /> Row
                              </button>
                            )}
                            {sec.type === 'bullets' && (
                              <button
                                type="button"
                                onClick={() =>
                                  updateSection(sec.id, (s) => ({
                                    ...s,
                                    bullets: [...(s.bullets ?? []), 'New advisory point'],
                                  }))
                                }
                                className="px-1.5 py-0.5 rounded bg-[#EDF7F4] text-[#0A4A3E] font-bold inline-flex items-center gap-0.5 cursor-pointer"
                              >
                                <Plus className="w-3 h-3" /> Point
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => moveSection(sIdx, -1)}
                              disabled={sIdx === 0}
                              title="Move Up"
                              className="p-0.5 rounded hover:bg-black/5 disabled:opacity-30 cursor-pointer"
                            >
                              <ArrowUp className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => moveSection(sIdx, 1)}
                              disabled={sIdx === sectionsState.length - 1}
                              title="Move Down"
                              className="p-0.5 rounded hover:bg-black/5 disabled:opacity-30 cursor-pointer"
                            >
                              <ArrowDown className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => updateSection(sec.id, (s) => ({ ...s, visible: false }))}
                              title="Hide Section"
                              className="p-0.5 rounded hover:bg-rose-50 text-slate-500 hover:text-rose-600 cursor-pointer"
                            >
                              <EyeOff className="w-3 h-3" />
                            </button>
                          </div>
                        )}
                      </div>

                      {/* Key-Value Grid */}
                      {sec.type === 'kv' && sec.kv && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
                          {sec.kv.map((item, ki) => {
                            if (sec.hiddenKvRows.includes(ki)) return null;
                            return (
                              <div
                                key={ki}
                                className="group/kv flex items-center justify-between gap-2 py-1 border-b border-[#EAE6DC]"
                              >
                                {inlineEditMode ? (
                                  <>
                                    <input
                                      value={item.label}
                                      onChange={(e) =>
                                        updateSection(sec.id, (s) => {
                                          const kv = [...(s.kv ?? [])];
                                          kv[ki] = { ...kv[ki], label: e.target.value };
                                          return { ...s, kv };
                                        })
                                      }
                                      className="flex-1 min-w-0 text-[#516075] bg-transparent focus:bg-[#FAF5E8] focus:outline-none rounded px-1"
                                    />
                                    <input
                                      value={item.value}
                                      onChange={(e) =>
                                        updateSection(sec.id, (s) => {
                                          const kv = [...(s.kv ?? [])];
                                          kv[ki] = { ...kv[ki], value: e.target.value };
                                          return { ...s, kv };
                                        })
                                      }
                                      className="w-36 font-mono font-bold text-[#070E1A] text-right bg-transparent focus:bg-[#FAF5E8] focus:outline-none rounded px-1"
                                    />
                                    <button
                                      type="button"
                                      onClick={() =>
                                        updateSection(sec.id, (s) => ({
                                          ...s,
                                          hiddenKvRows: toggleNumberInList(s.hiddenKvRows, ki),
                                        }))
                                      }
                                      title="Hide line"
                                      className="opacity-0 group-hover/kv:opacity-100 text-slate-400 hover:text-rose-600 cursor-pointer"
                                    >
                                      <EyeOff className="w-3 h-3" />
                                    </button>
                                  </>
                                ) : (
                                  <>
                                    <span className="text-[#516075]">{applyMask(item.label)}</span>
                                    <strong className="font-mono text-[#070E1A] text-right">{applyMask(item.value)}</strong>
                                  </>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}

                      {/* Editable Table with Per-Column & Per-Row Hide/Unhide */}
                      {sec.type === 'table' && sec.headers && (
                        <div className="overflow-x-auto">
                          <table className="w-full text-left text-[11px] border-collapse">
                            <thead>
                              <tr className="bg-[#070E1A] text-white">
                                {visibleCols.map((ci) => (
                                  <th key={ci} className="py-1.5 px-2 font-bold border border-[#070E1A] group/th">
                                    <div className="flex items-center justify-between gap-1">
                                      {inlineEditMode ? (
                                        <input
                                          value={sec.headers![ci]}
                                          onChange={(e) =>
                                            updateSection(sec.id, (s) => {
                                              const headers = [...(s.headers ?? [])];
                                              headers[ci] = e.target.value;
                                              return { ...s, headers };
                                            })
                                          }
                                          aria-label={`Column ${ci + 1} header`}
                                          className="w-full min-w-[64px] bg-transparent text-white font-bold focus:bg-white/15 focus:outline-none rounded px-0.5"
                                        />
                                      ) : (
                                        <span>{applyMask(sec.headers![ci])}</span>
                                      )}
                                      {inlineEditMode && visibleCols.length > 1 && (
                                        <button
                                          type="button"
                                          onClick={() =>
                                            updateSection(sec.id, (s) => ({
                                              ...s,
                                              hiddenCols: toggleNumberInList(s.hiddenCols, ci),
                                            }))
                                          }
                                          title="Hide column"
                                          className="opacity-45 hover:opacity-100 text-[#ECD9A2] cursor-pointer shrink-0"
                                        >
                                          <EyeOff className="w-3 h-3" />
                                        </button>
                                      )}
                                    </div>
                                  </th>
                                ))}
                                {inlineEditMode && <th className="w-7 bg-[#070E1A] border border-[#070E1A]" />}
                              </tr>
                            </thead>
                            <tbody>
                              {(sec.rows ?? []).map((r, ri) => {
                                if (sec.hiddenRows.includes(ri)) return null;
                                return (
                                  <tr key={ri} className={ri % 2 === 0 ? 'bg-white' : 'bg-[#FAF9F6]'}>
                                    {visibleCols.map((ci) => (
                                      <td key={ci} className="py-1 px-2 border border-[#E6E2D8]">
                                        {inlineEditMode ? (
                                          <input
                                            value={r[ci] ?? ''}
                                            onChange={(e) =>
                                              updateSection(sec.id, (s) => {
                                                const rows = (s.rows ?? []).map((row) => [...row]);
                                                rows[ri][ci] = e.target.value;
                                                return { ...s, rows };
                                              })
                                            }
                                            aria-label={`Row ${ri + 1} Col ${ci + 1}`}
                                            className="w-full min-w-[54px] bg-transparent focus:bg-[#FAF5E8] focus:outline-none rounded px-0.5"
                                          />
                                        ) : (
                                          applyMask(r[ci] ?? '')
                                        )}
                                      </td>
                                    ))}
                                    {inlineEditMode && (
                                      <td className="py-1 px-1 border border-[#E6E2D8] text-center">
                                        <button
                                          type="button"
                                          onClick={() =>
                                            updateSection(sec.id, (s) => ({
                                              ...s,
                                              hiddenRows: toggleNumberInList(s.hiddenRows, ri),
                                            }))
                                          }
                                          title="Hide row"
                                          className="text-slate-400 hover:text-rose-600 cursor-pointer"
                                        >
                                          <EyeOff className="w-3 h-3" />
                                        </button>
                                      </td>
                                    )}
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      )}

                      {/* Editable Bullets */}
                      {sec.type === 'bullets' && sec.bullets && (
                        <ul className="list-disc pl-5 space-y-1 text-xs text-[#0B1320]">
                          {sec.bullets.map((b, bi) => {
                            if (sec.hiddenBullets.includes(bi)) return null;
                            return (
                              <li key={bi}>
                                {inlineEditMode ? (
                                  <div className="flex items-center gap-1.5">
                                    <input
                                      value={b}
                                      onChange={(e) =>
                                        updateSection(sec.id, (s) => {
                                          const bullets = [...(s.bullets ?? [])];
                                          bullets[bi] = e.target.value;
                                          return { ...s, bullets };
                                        })
                                      }
                                      className="flex-1 bg-transparent focus:bg-[#FAF5E8] focus:outline-none rounded px-1"
                                    />
                                    <button
                                      type="button"
                                      onClick={() =>
                                        updateSection(sec.id, (s) => ({
                                          ...s,
                                          hiddenBullets: toggleNumberInList(s.hiddenBullets, bi),
                                        }))
                                      }
                                      title="Hide bullet"
                                      className="text-slate-400 hover:text-rose-600 cursor-pointer"
                                    >
                                      <EyeOff className="w-3 h-3" />
                                    </button>
                                  </div>
                                ) : (
                                  applyMask(b)
                                )}
                              </li>
                            );
                          })}
                        </ul>
                      )}

                      {/* Editable Narrative Text */}
                      {sec.type === 'text' && (
                        inlineEditMode ? (
                          <textarea
                            rows={3}
                            value={sec.text || ''}
                            onChange={(e) =>
                              updateSection(sec.id, (s) => ({ ...s, text: e.target.value }))
                            }
                            className="w-full text-xs leading-relaxed text-[#0B1320] bg-transparent focus:bg-[#FAF5E8] focus:outline-none rounded p-1.5 border border-transparent focus:border-[#D7B158]"
                          />
                        ) : (
                          sec.text && (
                            <p className="text-xs leading-relaxed text-[#0B1320] whitespace-pre-line">
                              {applyMask(sec.text)}
                            </p>
                          )
                        )
                      )}
                    </section>
                  );
                })}

                {/* Advisor Note */}
                {vis.showNotes && (advisorNote || inlineEditMode) && (
                  <div className="rounded-xl bg-[#FAF5E8] border border-[#E6D6AA] p-3 text-xs text-[#5B4D2A]">
                    <div className="font-bold mb-0.5">Advisor Note:</div>
                    {inlineEditMode ? (
                      <textarea
                        rows={2}
                        value={advisorNote}
                        onChange={(e) => setAdvisorNote(e.target.value)}
                        placeholder="Add optional advisor note..."
                        className="w-full bg-transparent focus:bg-white/80 focus:outline-none rounded p-1"
                      />
                    ) : (
                      <span>{advisorNote}</span>
                    )}
                  </div>
                )}
              </CorporateLetterheadShell>
            </div>
          </div>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent;
}
