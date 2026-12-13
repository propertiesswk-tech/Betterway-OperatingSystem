'use client';

import { useUrlTab } from '@/lib/use-url-tab';
import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Calculator,
  CheckCircle2,
  Clock,
  Copy,
  DatabaseBackup,
  Download,
  FileCode2,
  FileSpreadsheet,
  FileText,
  Languages,
  Palette,
  QrCode,
  RefreshCw,
  ScanText,
  Search,
  Smartphone,
  Wrench,
} from '@/components/ui/icons';
import { EXCEL_SPECS } from '@/lib/domain/excel-specs';
import { useOs } from '@/components/os/OsProvider';
import { GlossyBlackCard, MetricTile, PageHeader, StatusPill } from '@/components/os/UiKit';
import { SubFeatureTabs, type SubFeatureItem } from '@/components/os/SubFeatureTabs';
import { LegalFormsStudioTab } from '@/components/workspace/LegalFormsStudioTab';
import { PdfAndImageWorkbench, UaeFinancialAndOpsTools } from '@/components/workspace/MaxUtilityToolsPanel';
import { UI_PRESETS } from '@/lib/ui-customizer';

type UtilitySubTab =
  | 'hub'
  | 'word'
  | 'letters'
  | 'ocr'
  | 'translate'
  | 'calc_qr'
  | 'search'
  | 'mobile'
  | 'customise';

const UTILITY_SUB_TABS: ReadonlyArray<SubFeatureItem<UtilitySubTab>> = [
  { id: 'hub', num: '01', label: 'Utility Suite Hub', icon: Wrench },
  { id: 'word', num: '02', label: 'Word Studio (.docx)', icon: FileText },
  { id: 'letters', num: '03', label: 'Letter Studio Templates', icon: FileCode2 },
  { id: 'ocr', num: '04', label: 'Document Tools & OCR', icon: ScanText },
  { id: 'translate', num: '05', label: 'Translator (9 Langs)', icon: Languages },
  { id: 'calc_qr', num: '06', label: 'Calculators & QR', icon: Calculator },
  { id: 'search', num: '07', label: 'Unified Search', icon: Search },
  { id: 'mobile', num: '08', label: 'Mobile Apps (Android & iPhone)', icon: Smartphone },
  { id: 'customise', num: '09', label: 'Customise UI Studio', icon: Palette },
];

const LETTER_TEMPLATES = [
  {
    code: 'BW-LTR-01',
    title: 'Bank Credit Rate Exception & Pricing Request',
    body: 'Dear Mortgage Pricing Desk,\n\nWe represent our client applying for a UAE residential mortgage facility of AED [Loan_Amount] ([LTV]% LTV). Given the borrower profile and clean AECB record, we kindly request a pricing exception to match your 2026 preferred fixed tier with reduced processing fee.\n\nWarm regards,\nBetterway Mortgages LLC — Oud Metha / Umm Hurair 2, Dubai',
  },
  {
    code: 'BW-LTR-02',
    title: 'Employer Salary Certificate Request (CBUAE Format)',
    body: 'Dear HR Department,\n\nTo process our client\'s UAE mortgage pre-approval, kindly issue an official Salary Certificate addressed to [Bank_Name] detailing Joining Date, Designation, Basic Salary, Housing, Transport, and Total Monthly Package.\n\nThank you,\nBetterway Mortgages LLC',
  },
  {
    code: 'BW-LTR-03',
    title: 'Developer SOA & Mortgage NOC Request',
    body: 'Dear Developer Collections & NOC Team,\n\nKindly issue the updated Statement of Account (SOA) and Mortgage No-Objection Certificate (NOC) for Unit [Unit_No] in [Project_Name] financed through [Bank_Name] ahead of the DLD Trustee transfer.\n\nBest regards,\nBetterway Operations Desk',
  },
  {
    code: 'BW-LTR-04',
    title: '90-Day Fixed-Rate Expiry & Buyout Advisory Notice',
    body: 'Dear Valued Client,\n\nYour current fixed mortgage period expires in 90 days before reverting to EIBOR + Bank Margin. Betterway Mortgages LLC has prepared a complimentary 3-bank retention & buyout comparison to protect your monthly EMI at Zero Client Broker Fee.\n\nWarm regards,\nBetterway Client Care Desk',
  },
];

export default function UtilitiesPage() {
  const { user, toast, setCustomizerOpen, uiConfig, setUiConfig, canCustomise } = useOs();
  const canMasterBackup = user?.role === 'OWNER' || user?.role === 'OFFICE_ADMIN';
  const [tab, setTab] = useUrlTab<UtilitySubTab>(UTILITY_SUB_TABS.map((t) => t.id), 'hub');

  // Daily Backup state
  const [backupInfo, setBackupInfo] = useState<any>(null);
  const [runningBackup, setRunningBackup] = useState(false);
  const [lastRun, setLastRun] = useState<any>(null);

  // Translator
  const [targetLang, setTargetLang] = useState('ar');
  const [sourceText, setSourceText] = useState(
    'Your Pre-Approval is valid for 60 days. Prepare your Down Payment, Valuation fee, and Title Deed for DLD Trustee transfer with Zero Broker Fee.',
  );
  const [translated, setTranslated] = useState('');

  // OCR
  const [rawOcr, setRawOcr] = useState('Emirates ID: 784-1988-4455667-1 | Monthly Salary: AED 38,500 | Visa Expiry: 2028-06-15');
  const [ocrResult, setOcrResult] = useState<Record<string, unknown> | null>(null);

  // Global Search & Excel filter
  const [searchQ, setSearchQ] = useState('');
  const [searchResults, setSearchResults] = useState<Array<Record<string, unknown>>>([]);
  const [excelFilter, setExcelFilter] = useState('');
  const [showAllExcel, setShowAllExcel] = useState(false);
  const [selectedLetter, setSelectedLetter] = useState(LETTER_TEMPLATES[0]);

  // Live Mobile App Release (Android APK/AAB)
  const [mobileRelease, setMobileRelease] = useState<{
    version: string;
    tag: string;
    title: string;
    notes: string;
    publishedAt: string;
    releaseUrl: string;
    commitSha?: string;
    source: string;
    assets: {
      androidApk: { name: string; url: string; sizeBytes?: number } | null;
      androidAab: { name: string; url: string; sizeBytes?: number } | null;
    };
  } | null>(null);
  const [checkingMobile, setCheckingMobile] = useState(false);
  const [notifyingMobile, setNotifyingMobile] = useState(false);

  const loadMobileRelease = useCallback(
    async (forceRefresh = false) => {
      setCheckingMobile(true);
      try {
        const r = await fetch(`/api/v1/public/mobile-release${forceRefresh ? '?refresh=1' : ''}`, { cache: 'no-store' });
        if (r.ok) {
          const j = await r.json();
          if (j?.release) setMobileRelease(j.release);
          if (forceRefresh) toast(`Checked latest mobile build: v${j?.release?.version || '4.0.0'}`);
        } else if (forceRefresh) {
          toast('Could not check latest mobile build', 'err');
        }
      } catch {
        if (forceRefresh) toast('Network error checking mobile build', 'err');
      } finally {
        setCheckingMobile(false);
      }
    },
    [toast],
  );

  const broadcastMobileUpdate = async () => {
    if (!mobileRelease) return;
    setNotifyingMobile(true);
    try {
      const r = await fetch('/api/v1/public/mobile-release', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(mobileRelease),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) {
        toast(j.error || 'Could not notify staff', 'err');
        return;
      }
      toast(`Mobile update notice sent to ${j.notifiedUsers ?? 'all'} active staff accounts!`);
    } catch {
      toast('Network error while notifying staff', 'err');
    } finally {
      setNotifyingMobile(false);
    }
  };

  const loadBackupStatus = useCallback(async () => {
    try {
      const r = await fetch('/api/v1/utilities/daily-backup', { cache: 'no-store' });
      if (r.ok) setBackupInfo(await r.json());
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    void loadBackupStatus();
    void loadMobileRelease(false);
  }, [loadBackupStatus, loadMobileRelease]);

  const triggerBackupNow = async () => {
    setRunningBackup(true);
    try {
      const r = await fetch('/api/v1/utilities/daily-backup', { method: 'POST' });
      const out = await r.json().catch(() => ({}));
      if (!r.ok) {
        toast(out.error || 'Backup failed', 'err');
        return;
      }
      setLastRun(out);
      toast(`Full 15-Sheet Daily Backup saved (${out.totalRows} live rows)!`);
      await loadBackupStatus();
    } catch {
      toast('Network error running daily backup', 'err');
    } finally {
      setRunningBackup(false);
    }
  };

  async function runTranslate() {
    try {
      const r = await fetch('/api/v1/utilities/word-studio', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind: 'translate', targetLang, text: sourceText }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) {
        toast(j.error || 'Translation failed', 'err');
        return;
      }
      setTranslated(j.translated);
    } catch {
      toast('Network error while translating text', 'err');
    }
  }

  async function runOcr() {
    try {
      const r = await fetch('/api/v1/utilities/word-studio', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind: 'ocr', rawOcrText: rawOcr }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) {
        toast(j.error || 'OCR parse failed', 'err');
        return;
      }
      setOcrResult(j.extracted);
    } catch {
      toast('Network error while running OCR parse', 'err');
    }
  }

  async function runSearch(e: React.FormEvent) {
    e.preventDefault();
    try {
      const r = await fetch(`/api/v1/utilities/search?q=${encodeURIComponent(searchQ)}`, { cache: 'no-store' });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) {
        toast(j.error || 'Search failed', 'err');
        return;
      }
      setSearchResults(j.results ?? []);
    } catch {
      toast('Network error while searching OS', 'err');
    }
  }

  const filteredExcel = EXCEL_SPECS.filter(
    (s) =>
      !excelFilter.trim() ||
      s.filename.toLowerCase().includes(excelFilter.toLowerCase()) ||
      s.owner.toLowerCase().includes(excelFilter.toLowerCase()) ||
      s.fileType.toLowerCase().includes(excelFilter.toLowerCase()),
  );

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="15-Sheet Master Excel · Automated Daily Backup · Word/Letter Studio · 9-Lang Translator · Mobile Apps"
        title="Utilities &"
        accent="Document Studio"
        subtitle="Full 9-module Betterway utility hub: Master Excel & Daily Backups, Word & Letter Studios, PII-Safe OCR, 9-Language Translator, Calculators & QR, Unified Search, Android/iOS Mobile Apps & Customise UI."
      />

      <SubFeatureTabs sectionTitle="Utilities & Documents" items={UTILITY_SUB_TABS} activeId={tab} onSelect={setTab} />

      {/* 01 UTILITY SUITE HUB */}
      {tab === 'hub' && (
        <div className="space-y-5">
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <Link
              href="/os/documents"
              className="bw-card p-4 border-t-[3px] border-t-[#074637] no-underline space-y-1"
            >
              <div className="text-[10px] font-bold uppercase tracking-[0.14em] text-[var(--bw-primary)]">Flagship Studio</div>
              <div className="font-display text-sm font-bold text-[var(--bw-ink)]">Corporate Document Studio →</div>
              <div className="text-[11px] text-[var(--bw-muted)]">40+ Mortgage, Ops, HR &amp; Compliance docs + editable letterhead &amp; address</div>
            </Link>
            <button
              type="button"
              onClick={() => setTab('ocr')}
              className="bw-card p-4 border-t-[3px] border-t-[var(--bw-gold)] text-left cursor-pointer space-y-1"
            >
              <div className="text-[10px] font-bold uppercase tracking-[0.14em] text-[var(--bw-gold-deep)]">Offline Private PDF</div>
              <div className="font-display text-sm font-bold text-[var(--bw-ink)]">PDF Merge, Split &amp; Watermark →</div>
              <div className="text-[11px] text-[var(--bw-muted)]">Combine bank packs, photos-to-PDF &amp; under-2MB image compressor</div>
            </button>
            <button
              type="button"
              onClick={() => setTab('calc_qr')}
              className="bw-card p-4 border-t-[3px] border-t-[var(--bw-primary)] text-left cursor-pointer space-y-1"
            >
              <div className="text-[10px] font-bold uppercase tracking-[0.14em] text-[var(--bw-primary)]">UAE Micro-Tools</div>
              <div className="font-display text-sm font-bold text-[var(--bw-ink)]">IBAN, EID, AED Words &amp; QR →</div>
              <div className="text-[11px] text-[var(--bw-muted)]">ISO-7064 IBAN, Luhn EID, cheque words EN/AR, FX, SLA dates &amp; WhatsApp</div>
            </button>
            <Link
              href="/os/ai"
              className="bw-card p-4 border-t-[3px] border-t-[#074637] no-underline space-y-1"
            >
              <div className="text-[10px] font-bold uppercase tracking-[0.14em] text-[var(--bw-primary)]">$0 Free Sovereign AI</div>
              <div className="font-display text-sm font-bold text-[var(--bw-ink)]">Betterway In-House AI →</div>
              <div className="text-[11px] text-[var(--bw-muted)]">Local WebGPU LLM in browser + Ollama + Free Cloud Failover + Playbook</div>
            </Link>
          </div>

          <GlossyBlackCard className="p-6 sm:p-7 space-y-5" accent="dual">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="space-y-1.5 max-w-2xl">
                <div className="inline-flex items-center gap-2 text-[11px] font-extrabold uppercase tracking-[0.14em] text-[var(--bw-primary-bright)]">
                  <DatabaseBackup size={14} className="text-[var(--bw-gold-soft)]" /> Complete Master Excel + Automated 00:00 GST Daily Backup
                </div>
                <h2 className="font-display text-2xl font-extrabold text-white">100% of Betterway OS Data in One Excel Workbook</h2>
                <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                  Exports all 20 live sheets in 1 click: Staff, Leads CRM, 12-Step Cases, Bank Submissions, Valuations, GPS Field Meetings, 5-Track Disbursals, Manager Cheques, Advisor DSA &amp; Expenses, Daily Tasks, Invoices &amp; VAT, RERA Partners, Bank APL Catalog, Compliance Audit, Case Desk Logins, Unified CRM &amp; Cold Calls, Expenses &amp; Petty Cash, Office Invoices/Commissions, and HR Staff Master.
                </p>
              </div>
              <div className="flex flex-wrap gap-2.5">
                {canMasterBackup && (
                  <a href="/api/v1/utilities/master-backup-excel" className="bw-btn bw-btn-primary text-xs">
                    <Download size={14} /> Download 20-Sheet Master Excel (.xlsx)
                  </a>
                )}
                {canMasterBackup && (
                  <button type="button" disabled={runningBackup} onClick={() => void triggerBackupNow()} className="bw-btn bw-btn-gold text-xs">
                    <RefreshCw size={14} /> {runningBackup ? 'Saving Backup…' : 'Run Daily Backup Now'}
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 pt-2">
              <div className="p-4 rounded-2xl bg-white/[0.06] border border-white/10">
                <div className="text-[10.5px] font-bold uppercase text-slate-400">Workbook Coverage</div>
                <div className="font-display text-2xl font-extrabold text-white mt-0.5">20 Sheets</div>
                <div className="text-[11px] text-[var(--bw-primary-bright)]">All Supabase &amp; OS stores</div>
              </div>
              <div className="p-4 rounded-2xl bg-white/[0.06] border border-white/10">
                <div className="text-[10.5px] font-bold uppercase text-slate-400">Automatic Schedule</div>
                <div className="font-display text-2xl font-extrabold text-[var(--bw-gold-soft)] mt-0.5">00:00 GST</div>
                <div className="text-[11px] text-slate-300">GitHub Actions 90d</div>
              </div>
              <div className="p-4 rounded-2xl bg-white/[0.06] border border-white/10">
                <div className="text-[10.5px] font-bold uppercase text-slate-400">Saved Snapshots</div>
                <div className="font-display text-2xl font-extrabold text-[var(--bw-primary-bright)] mt-0.5">
                  {(backupInfo?.localFiles?.length ?? 0) + (backupInfo?.history?.length ?? 0)}
                </div>
                <div className="text-[11px] text-slate-300">Local + Supabase Storage</div>
              </div>
              <div className="p-4 rounded-2xl bg-white/[0.06] border border-white/10">
                <div className="text-[10.5px] font-bold uppercase text-slate-400">Mobile App Sync</div>
                <div className="font-display text-2xl font-extrabold text-white mt-0.5 flex items-center gap-1.5">
                  <Smartphone size={18} className="text-[var(--bw-primary-bright)]" /> Android &amp; iPhone
                </div>
                <div className="text-[11px] text-slate-300">Android app + iPhone home-screen app</div>
              </div>
            </div>

            {lastRun && (
              <div className="p-4 rounded-2xl bg-[var(--bw-primary-mid)]/12 border border-[var(--bw-primary-mid)]/40 text-xs flex flex-wrap items-center justify-between gap-2 text-[var(--bw-primary-ink)]">
                <span className="inline-flex items-center gap-2 font-bold">
                  <CheckCircle2 size={15} className="text-[var(--bw-primary-bright)]" />
                  Saved {lastRun.filename} · {lastRun.totalRows} rows · SHA-256 {String(lastRun.sha256).slice(0, 14)}…
                </span>
                {lastRun.localSavedPath && <span className="font-mono-num text-[var(--bw-gold-soft)]">{lastRun.localSavedPath}</span>}
              </div>
            )}
          </GlossyBlackCard>

          <div className="grid lg:grid-cols-2 gap-5">
            <div className="bw-card p-5 space-y-3 text-xs">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-sm font-extrabold">Local Daily Backup Files (`backups/daily/`)</h3>
                <StatusPill label="Auto-Saved" tone="emerald" />
              </div>
              {(backupInfo?.localFiles ?? []).length === 0 ? (
                <div className="py-6 text-center text-[var(--bw-muted)]">Click <strong>Run Daily Backup Now</strong> above to save today&apos;s snapshot locally.</div>
              ) : (
                <div className="divide-y divide-[var(--bw-line)]">
                  {backupInfo.localFiles.map((f: any) => (
                    <div key={f.name} className="py-2.5 flex items-center justify-between gap-2">
                      <div>
                        <div className="font-mono-num font-bold text-[var(--bw-ink)]">{f.name}</div>
                        <div className="text-[11px] text-[var(--bw-muted)]">{new Date(f.modifiedAt).toLocaleString()}</div>
                      </div>
                      <StatusPill label={`${f.sizeKb} KB`} tone="navy" />
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="bw-card p-5 space-y-3 text-xs">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-sm font-extrabold flex items-center gap-1.5">
                  <Clock size={14} className="text-[var(--bw-primary)]" /> Automated Daily Backup Audit History
                </h3>
                <StatusPill label="00:00 Dubai GST" tone="gold" />
              </div>
              {(backupInfo?.history ?? []).length === 0 ? (
                <div className="py-6 text-center text-[var(--bw-muted)]">Runs automatically every midnight Dubai GST or on-demand above.</div>
              ) : (
                <div className="divide-y divide-[var(--bw-line)] max-h-60 overflow-y-auto">
                  {backupInfo.history.map((h: any) => (
                    <div key={h.id} className="py-2.5 flex items-center justify-between gap-2">
                      <div>
                        <div className="font-bold text-[var(--bw-ink)]">{h.entity_id || 'Master Excel Backup'}</div>
                        <div className="text-[11px] text-[var(--bw-muted)]">{h.metadata?.totalRows ?? 0} rows · {h.metadata?.sheetCount ?? 20} sheets</div>
                      </div>
                      <span className="font-mono-num text-[10.5px] text-[var(--bw-muted)]">{new Date(h.created_at).toLocaleDateString()}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="grid sm:grid-cols-3 gap-3">
            <MetricTile label="All-Data Sheets" value="15 Tabs" hint="All live OS data" tone="navy" />
            <MetricTile label="50-Spec Operational Hub" value={`${EXCEL_SPECS.length} Files`} hint="Role-scoped individual Excel exports" tone="emerald" />
            <MetricTile label="Daily Archive Retention" value="90 Days" hint="GitHub Actions + Local + Supabase" tone="gold" />
          </div>
        </div>
      )}

      {/* 02 WORD STUDIO (.docx) */}
      {tab === 'word' && <LegalFormsStudioTab />}

      {/* 03 LETTER STUDIO TEMPLATES */}
      {tab === 'letters' && (
        <div className="grid lg:grid-cols-12 gap-5 text-xs">
          <div className="lg:col-span-4 bw-card p-4 space-y-2">
            <h3 className="font-display text-sm font-extrabold px-1">UAE Mortgage Letter Templates</h3>
            {LETTER_TEMPLATES.map((ltr) => (
              <button
                key={ltr.code}
                type="button"
                onClick={() => setSelectedLetter(ltr)}
                className={`w-full p-3 rounded-xl text-start cursor-pointer transition ${
                  selectedLetter.code === ltr.code
                    ? 'bg-[var(--bw-panel)] text-white border border-[var(--bw-gold)]/50'
                    : 'bg-[var(--bw-soft)]/50 hover:bg-[var(--bw-soft)] border border-[var(--bw-line)]'
                }`}
              >
                <div className="font-mono-num text-[10px] text-[var(--bw-primary-bright)] font-bold">{ltr.code}</div>
                <div className="font-extrabold mt-0.5">{ltr.title}</div>
              </button>
            ))}
          </div>
          <div className="lg:col-span-8 bw-card p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-display text-sm font-extrabold">{selectedLetter.title}</h3>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(selectedLetter.body);
                  toast(`Copied ${selectedLetter.code} letter template!`);
                }}
                className="bw-btn bw-btn-obsidian text-xs py-1.5 min-h-[34px]"
              >
                <Copy size={12} className="text-[var(--bw-primary-bright)]" /> Copy Official Letter
              </button>
            </div>
            <textarea
              rows={9}
              value={selectedLetter.body}
              onChange={(e) => setSelectedLetter({ ...selectedLetter, body: e.target.value })}
              className="w-full rounded-2xl border border-[var(--bw-line-strong)] bg-[var(--bw-soft)] p-4 text-xs leading-relaxed"
            />
          </div>
        </div>
      )}

      {/* 04 DOCUMENT TOOLS, PDF WORKBENCH & OCR + 50-SPEC EXCEL */}
      {tab === 'ocr' && (
        <div className="space-y-5">
          <PdfAndImageWorkbench onToast={toast} />

          <div className="grid md:grid-cols-2 gap-5">
            <div className="bw-card p-5 space-y-3">
              <h2 className="text-sm font-extrabold">PII-Shielded Document OCR Extractor</h2>
              <p className="text-xs text-[var(--bw-muted)]">
                Extracts Emirates ID presence, IBAN, salary figures, and expiry dates while masking sensitive personal fields for UAE PDPL compliance.
              </p>
              <textarea rows={5} value={rawOcr} onChange={(e) => setRawOcr(e.target.value)} className="w-full rounded-xl border border-[var(--bw-line-strong)] bg-[var(--bw-soft)] p-3 text-xs font-mono-num" />
              <button type="button" onClick={runOcr} className="bw-btn bw-btn-obsidian text-xs">Run PII-Safe OCR Parse</button>
            </div>
            <div className="bw-card p-5 space-y-2">
              <h3 className="text-sm font-extrabold">Extracted Structured JSON</h3>
              <pre className="whitespace-pre-wrap text-xs font-mono-num bg-[var(--bw-soft)] rounded-xl p-4 min-h-40">
                {ocrResult ? JSON.stringify(ocrResult, null, 2) : 'Run OCR to inspect extracted fields.'}
              </pre>
            </div>
          </div>

          <div className="bw-card p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-sm font-extrabold">50-Spec Operational Excel Data Hub ({filteredExcel.length})</h2>
              <div className="flex flex-wrap items-center gap-2">
                <input value={excelFilter} onChange={(e) => setExcelFilter(e.target.value)} placeholder="Filter 50 Excel specs..." className="rounded-full border border-[var(--bw-line-strong)] bg-[var(--bw-soft)] px-4 py-2 text-xs w-64" />
                {filteredExcel.length > 12 && (
                  <button
                    type="button"
                    onClick={() => setShowAllExcel((prev) => !prev)}
                    className="rounded-full border border-[var(--bw-line-strong)] bg-[var(--bw-card)] px-3.5 py-2 text-xs font-bold text-[var(--bw-ink)] cursor-pointer hover:border-[var(--bw-primary)]"
                  >
                    {showAllExcel ? 'Show Top 12' : `Show All (${filteredExcel.length})`}
                  </button>
                )}
              </div>
            </div>
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {(showAllExcel ? filteredExcel : filteredExcel.slice(0, 12)).map((sp) => (
                <div key={sp.num} className="rounded-2xl border border-[var(--bw-line)] p-4 flex flex-col justify-between gap-2.5">
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <span className="font-mono-num text-[11px] font-extrabold text-[var(--bw-primary)]">#{sp.num}</span>
                      <StatusPill label={sp.owner} tone="slate" />
                    </div>
                    <div className="text-xs font-bold break-all">{sp.filename}</div>
                  </div>
                  <a href={`/api/v1/utilities/excel-export?num=${sp.num}`} className="bw-btn bw-btn-obsidian w-full text-[11px] py-1.5 min-h-[34px]">
                    <Download size={12} className="text-[var(--bw-primary-bright)]" /> Download .xlsx
                  </a>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* 05 TRANSLATOR (9 LANGS) */}
      {tab === 'translate' && (
        <div className="grid md:grid-cols-2 gap-5">
          <div className="bw-card p-5 space-y-3">
            <h2 className="text-sm font-extrabold">9-Language UAE Mortgage Glossary Translator</h2>
            <select value={targetLang} onChange={(e) => setTargetLang(e.target.value)} className="w-full rounded-xl border border-[var(--bw-line-strong)] bg-[var(--bw-soft)] px-3 py-2 text-xs">
              <option value="ar">Arabic (العربية)</option>
              <option value="hi">Hindi (हिन्दी)</option>
              <option value="ur">Urdu (اردو)</option>
              <option value="ru">Russian (Русский)</option>
              <option value="fr">French (Français)</option>
              <option value="zh">Chinese (中文)</option>
              <option value="tl">Tagalog / Filipino</option>
              <option value="ml">Malayalam (മലയാളം)</option>
            </select>
            <textarea rows={5} value={sourceText} onChange={(e) => setSourceText(e.target.value)} className="w-full rounded-xl border border-[var(--bw-line-strong)] bg-[var(--bw-soft)] p-3 text-xs" />
            <button type="button" onClick={runTranslate} className="bw-btn bw-btn-obsidian text-xs">Translate Mortgage Text</button>
          </div>
          <div className="bw-card p-5 space-y-2">
            <h3 className="text-sm font-extrabold">Glossary-Locked Output</h3>
            <pre className="whitespace-pre-wrap text-xs leading-relaxed text-[var(--bw-ink)] bg-[var(--bw-soft)] rounded-xl p-4 min-h-40">
              {translated || 'Click Translate to preview multilingual UAE mortgage text.'}
            </pre>
          </div>
        </div>
      )}

      {/* 06 UAE FINANCIAL TOOLS, CALCULATORS & QR */}
      {tab === 'calc_qr' && (
        <div className="space-y-5 text-xs">
          <UaeFinancialAndOpsTools onToast={toast} />
          <div className="grid lg:grid-cols-2 gap-5">
            <GlossyBlackCard className="p-6 space-y-4" accent="emerald">
              <div className="inline-flex items-center gap-1.5 text-[10.5px] font-extrabold uppercase tracking-[0.14em] text-[#ecd9a2]">
                <Calculator size={13} /> 12 Institutional UAE Calculators
              </div>
              <h3 className="font-display text-xl font-extrabold text-white">Complete CBUAE 2026 Calculation Suite</h3>
              <p className="text-emerald-50/85 leading-relaxed">
                EMI &amp; Fixed-to-Variable Amortization, 50% DBR, Self-Employed 12M CTO &amp; Shareholding, Non-Resident FX Haircut, 4-Emirate DLD/ADM Cash-to-Close, Buyout &amp; Equity Release, Prepayment Saver, Rent vs Buy, Yield &amp; DSCR, EIBOR Shock &amp; Golden Visa.
              </p>
              <div className="flex flex-wrap gap-2">
                <Link href="/os/calculators" className="bw-btn bw-btn-gold text-xs no-underline">Open All 12 UAE Calculators →</Link>
                <Link href="/os/documents" className="bw-btn bw-btn-primary text-xs no-underline">Open Corporate Document Studio →</Link>
              </div>
            </GlossyBlackCard>
            <div className="bw-card p-6 space-y-4">
              <div className="inline-flex items-center gap-1.5 text-[10.5px] font-extrabold uppercase tracking-[0.14em] text-[var(--bw-primary)]">
                <QrCode size={13} /> Betterway Office &amp; Borrower QR Terminals
              </div>
              <h3 className="font-display text-lg font-extrabold">Oud Metha 20s Rotating Reception QR</h3>
              <p className="text-[var(--bw-muted)] leading-relaxed">
                Office 603 reception QR rotates every 20 seconds with GPS geofence verification and posts instant check-in cards to Betterway Inside.
              </p>
              <Link href="/os/employees?tab=qr_desk" className="bw-btn bw-btn-obsidian text-xs no-underline">Open Live Oud Metha QR Desk →</Link>
            </div>
          </div>
        </div>
      )}

      {/* 07 UNIFIED SEARCH */}
      {tab === 'search' && (
        <div className="bw-card p-5 space-y-4">
          <form onSubmit={runSearch} className="flex gap-2">
            <input value={searchQ} onChange={(e) => setSearchQ(e.target.value)} placeholder="Search Leads, Cases, Banks, Communities, Case Precedents..." className="flex-1 rounded-full border border-[var(--bw-line-strong)] bg-[var(--bw-soft)] px-4 py-2.5 text-xs" required />
            <button className="bw-btn bw-btn-obsidian text-xs">Search OS</button>
          </form>
          <div className="space-y-2">
            {searchResults.map((r, idx) => (
              <div key={idx} className="rounded-xl border border-[var(--bw-line)] p-3 flex items-center justify-between gap-3 text-xs">
                <div>
                  <div className="font-bold">{String(r.title)}</div>
                  <div className="text-[11px] text-[var(--bw-muted)]">{String(r.subtitle)}</div>
                </div>
                <StatusPill label={String(r.type || 'Record')} tone={String(r.type) === 'Privacy Fast Track' ? 'navy' : 'emerald'} />
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 08 MOBILE APPS (ANDROID APP & IPHONE HOME-SCREEN APP) */}
      {tab === 'mobile' && (
        <div className="grid md:grid-cols-2 gap-5 text-xs">
          <GlossyBlackCard className="p-6 space-y-4" accent="dual">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-[10.5px] font-extrabold uppercase tracking-[0.14em] text-[var(--bw-primary-bright)]">
                Betterway Mortgages Mobile · v{mobileRelease?.version || '4.0.0'} · Auto-Updated on Green CI Merge
              </div>
              <button
                type="button"
                disabled={checkingMobile}
                onClick={() => void loadMobileRelease(true)}
                className="inline-flex items-center gap-1.5 rounded-full bg-white/10 hover:bg-white/20 text-white px-3 py-1 text-[11px] font-bold transition cursor-pointer"
              >
                <RefreshCw size={11} /> {checkingMobile ? 'Checking…' : 'Check for Update'}
              </button>
            </div>
            <h3 className="font-display text-xl font-extrabold text-white">Betterway Mobile Apps (Android &amp; iPhone)</h3>
            <ul className="space-y-2 text-slate-300 leading-relaxed">
              <li>• <strong className="text-white">Android (APK + Play AAB):</strong> Direct-install APK &amp; Google Play AAB automatically rebuilt and published to <code className="text-[var(--bw-gold-soft)]">mobile-latest</code> after every green-tick merge to <code className="text-white">main</code>.</li>
              <li>• <strong className="text-white">iPhone (Safari home-screen app):</strong> Same screens as Android, always current, no download. Open <code className="text-[var(--bw-primary-bright)]">os.betterwaymortgages.ae/app</code> in Safari, tap Share, then Add to Home Screen.</li>
              <li>• <strong className="text-white">Live In-OS Update Alerts:</strong> Every new published build automatically pushes an in-OS notification banner &amp; bell alert so Android staff always stay on the latest APK.</li>
            </ul>

            <div className="rounded-2xl bg-white/[0.06] border border-white/10 p-3.5 space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold text-white">{mobileRelease?.title || 'Betterway Mortgages app v4.0.0 (Android APK/AAB)'}</span>
                {mobileRelease?.commitSha && (
                  <span className="font-mono-num text-[10.5px] px-2 py-0.5 rounded-full bg-[var(--bw-primary)]/25 text-[var(--bw-primary-bright)]">
                    #{mobileRelease.commitSha}
                  </span>
                )}
              </div>
              <div className="text-[11px] text-slate-400">
                {mobileRelease?.publishedAt && mobileRelease.source !== 'fallback'
                  ? `Published ${new Date(mobileRelease.publishedAt).toLocaleString()} · Source: ${mobileRelease.source}`
                  : 'Connected to GitHub Releases (mobile-latest) — builds automatically on every green-tick merge to main.'}
              </div>
            </div>

            <div className="flex flex-wrap gap-2 pt-1">
              <a
                href={mobileRelease?.assets?.androidApk?.url || mobileRelease?.releaseUrl || 'https://github.com/swkpropertiesuae/BETTERWAYOS/releases/tag/mobile-latest'}
                target="_blank"
                rel="noopener noreferrer"
                className="px-3.5 py-2 rounded-full bg-[var(--bw-primary)] hover:bg-[var(--bw-primary-mid)] text-white text-xs font-bold inline-flex items-center gap-1.5 transition"
              >
                <Download size={13} />
                {mobileRelease?.assets?.androidApk
                  ? `Download Android APK (${(mobileRelease.assets.androidApk.sizeBytes ? `${(mobileRelease.assets.androidApk.sizeBytes / (1024 * 1024)).toFixed(1)} MB` : `v${mobileRelease.version}`)})`
                  : `Android APK (v${mobileRelease?.version || '4.0.0'})`}
              </a>
              {mobileRelease?.assets?.androidAab && (
                <a
                  href={mobileRelease.assets.androidAab.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3.5 py-2 rounded-full bg-white/15 hover:bg-white/25 text-white text-xs font-bold inline-flex items-center gap-1.5 transition"
                >
                  <Download size={13} /> Play Store AAB
                </a>
              )}
              <Link
                href="/app"
                className="px-3.5 py-2 rounded-full bg-[var(--bw-gold)] text-[var(--bw-panel)] text-xs font-bold inline-flex items-center gap-1.5 hover:opacity-95 transition"
              >
                <Smartphone size={13} /> iPhone: Add to Home Screen
              </Link>
              {canCustomise && (
                <button
                  type="button"
                  disabled={notifyingMobile || !mobileRelease}
                  onClick={() => void broadcastMobileUpdate()}
                  className="px-3.5 py-2 rounded-full border border-[var(--bw-gold)]/50 text-[var(--bw-gold-soft)] hover:bg-[var(--bw-gold)]/15 text-xs font-bold inline-flex items-center gap-1.5 transition cursor-pointer"
                >
                  {notifyingMobile ? 'Notifying…' : 'Notify All Staff in OS'}
                </button>
              )}
            </div>
            <p className="text-[11px] text-slate-400">
              Instant PWA option: Open on iPhone Safari (Share → <em>Add to Home Screen</em>) or Android Chrome (<em>Install App</em>) for immediate full-screen access.
            </p>
          </GlossyBlackCard>
          <div className="bw-card p-6 space-y-3">
            <h3 className="font-display text-base font-extrabold">Mobile Field &amp; Executive Capabilities</h3>
            <div className="grid grid-cols-2 gap-2.5">
              {[
                'Oud Metha QR & Geofence',
                '1-Tap Field GPS SOS',
                'Betterway Inside Chat',
                'Unified Home & Team Tasks',
                'All-Format File Attachments',
                '12 UAE Calculators',
                'Owner Theme & Menu Sync',
                'Auto-Build APK on Merge',
              ].map((f) => (
                <div key={f} className="p-3 rounded-2xl bg-[var(--bw-soft)] border border-[var(--bw-line)] font-semibold flex items-center gap-2">
                  <CheckCircle2 size={13} className="text-[var(--bw-primary)] shrink-0" /> {f}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* 09 CUSTOMISE UI STUDIO */}
      {tab === 'customise' && (
        <div className="bw-card p-6 space-y-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-extrabold">Customise UI Studio — Colors, Fonts, Sizes, Highlights &amp; Pin/Drag</h2>
              <p className="text-[11px] text-[var(--bw-muted)]">Owner changes publish globally to every staff account across Web, Tablet, and Native Mobile App.</p>
            </div>
            {canCustomise ? (
              <button type="button" onClick={() => setCustomizerOpen(true)} className="bw-btn bw-btn-obsidian text-xs">
                <Palette size={14} className="text-[var(--bw-primary-bright)]" /> Open Full Customise UI Drawer
              </button>
            ) : (
              <span className="px-3 py-1 rounded-full bg-[var(--bw-soft)] border border-[var(--bw-line)] text-[11px] font-semibold text-[var(--bw-muted)]">
                Locked to Owner (Warda Kapadia &amp; Shabib Siraj)
              </span>
            )}
          </div>
          <div className="grid sm:grid-cols-3 gap-3">
            {UI_PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                disabled={!canCustomise}
                onClick={() => {
                  if (!canCustomise) {
                    toast('Only the Owner can change the company theme.', 'err');
                    return;
                  }
                  setUiConfig({ ...uiConfig, presetId: p.id, ...p.patch });
                  toast(`Published "${p.name}" theme globally for all staff!`);
                }}
                className={`p-4 rounded-2xl border text-start transition ${canCustomise ? 'cursor-pointer' : 'cursor-not-allowed opacity-70'} ${
                  uiConfig.presetId === p.id ? 'border-[var(--bw-primary)] bg-[var(--bw-primary-tint)]/50 ring-1 ring-[var(--bw-primary-mid)]' : 'border-[var(--bw-line)] bg-[var(--bw-soft)]/50 hover:border-[var(--bw-primary)]'
                }`}
              >
                <div className="flex items-center gap-1.5 mb-2">
                  {p.swatch.map((hex, i) => (
                    <span key={i} className="size-4 rounded-full border border-black/15" style={{ backgroundColor: hex }} />
                  ))}
                </div>
                <div className="font-extrabold">{p.name}</div>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
