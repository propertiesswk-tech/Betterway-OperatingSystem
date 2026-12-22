import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Download,
  ExternalLink,
  FileSpreadsheet,
  Globe,
  Mail,
  RefreshCw,
  Save,
  ShieldCheck,
  Upload,
  XCircle,
} from 'lucide-react';
import { UAE_BANKS } from '@shared/mortgage/banks';
import type { BankRateDiffItem } from '@shared/mortgage/live-rates';
import type { LoanProfile } from '@shared/mortgage/proposal-rates';
import type { LiveMarketRatesPayload } from '../../hooks/useLiveMarketRates';
import { apiPost, downloadAuthFile, uploadFile } from '../../lib/api';
import { useMeta } from '../../lib/meta';
import { useToast } from '../../lib/toast';
import { AnimatedTabRail, CorporateActionButton } from '../motion/CorporatePrimitives21';
import { MetricTile, StatusPill } from '../os/UiKit';

export type LiveRatesApiPayload = LiveMarketRatesPayload;

export function LiveRatesAdminDesk({
  liveRates,
  onReloadRates,
}: {
  liveRates: LiveRatesApiPayload | null;
  onReloadRates: () => Promise<void>;
}) {
  const { user } = useMeta();
  const toast = useToast();
  const isOwner = Boolean((user as any)?.isOwner || (user as any)?.role_name === 'OWNER' || (user as any)?.bw_role === 'OWNER');

  const [subTab, setSubTab] = useState<'eibor' | 'bank-cards' | 'sheet-sync' | 'circulars'>('eibor');
  const [busy, setBusy] = useState(false);

  // Tab 1: 6-Tenor EIBOR Manual Override + Live Refresh
  const e = liveRates?.eibor;
  const [eiborForm, setEiborForm] = useState({
    overnight: e?.overnight != null ? String(e.overnight) : '',
    oneWeek: e?.oneWeek != null ? String(e.oneWeek) : '',
    oneMonth: e?.oneMonth != null ? String(e.oneMonth) : '',
    threeMonth: e?.threeMonth != null ? String(e.threeMonth) : '',
    sixMonth: e?.sixMonth != null ? String(e.sixMonth) : '',
    oneYear: e?.oneYear != null ? String(e.oneYear) : '',
    baseRatePct: liveRates?.cbuaeBaseRate != null ? String(liveRates.cbuaeBaseRate) : e?.baseRatePct != null ? String(e.baseRatePct) : '',
  });
  const [syncFeedback, setSyncFeedback] = useState<{
    tone: 'ok' | 'warn';
    message: string;
    detail?: string;
  } | null>(null);

  useEffect(() => {
    if (!e) return;
    setEiborForm({
      overnight: e.overnight != null ? String(e.overnight) : '',
      oneWeek: e.oneWeek != null ? String(e.oneWeek) : '',
      oneMonth: e.oneMonth != null ? String(e.oneMonth) : '',
      threeMonth: e.threeMonth != null ? String(e.threeMonth) : '',
      sixMonth: e.sixMonth != null ? String(e.sixMonth) : '',
      oneYear: e.oneYear != null ? String(e.oneYear) : '',
      baseRatePct:
        liveRates?.cbuaeBaseRate != null
          ? String(liveRates.cbuaeBaseRate)
          : e.baseRatePct != null
            ? String(e.baseRatePct)
            : '',
    });
  }, [
    e?.overnight,
    e?.oneWeek,
    e?.oneMonth,
    e?.threeMonth,
    e?.sixMonth,
    e?.oneYear,
    e?.baseRatePct,
    liveRates?.cbuaeBaseRate,
  ]);

  // Tab 2: 24-Bank Rate Card Conditions Editor
  const bankList = useMemo(() => {
    const resolved = liveRates?.banks ?? [];
    const byCode = new Map(resolved.map((b) => [b.code.toUpperCase(), b]));
    return UAE_BANKS.map((ub) => {
      const shortKey = ub.short.toUpperCase().replace('RAKBANK', 'RAK').replace('EI', 'EIB').replace('SC', 'SCB');
      const live = byCode.get(shortKey) || byCode.get(ub.short.toUpperCase());
      return {
        code: live?.code || shortKey,
        name: live?.name || ub.name,
        islamic: live?.islamic ?? ub.type === 'Islamic',
        liveBank: live ?? null,
        catalogBank: ub,
      };
    });
  }, [liveRates]);

  const [selectedBankCode, setSelectedBankCode] = useState(bankList[0]?.code || 'ENBD');
  const [selectedProfile, setSelectedProfile] = useState<LoanProfile>('STL');
  const activeBankEntry = bankList.find((b) => b.code === selectedBankCode) || bankList[0];
  const activeTerms = activeBankEntry?.liveBank?.profiles?.[selectedProfile];

  const [cardFixedRate, setCardFixedRate] = useState('3.99');
  const [cardFixedMonths, setCardFixedMonths] = useState('36');
  const [cardRevertMargin, setCardRevertMargin] = useState('1.75');
  const [cardEiborMonths, setCardEiborMonths] = useState('3');
  const [cardMinSalary, setCardMinSalary] = useState('15000');
  const [cardMaxLtv, setCardMaxLtv] = useState('80');
  const [cardValFee, setCardValFee] = useState('3150');
  const [cardProcPct, setCardProcPct] = useState('0.5');
  const [cardNote, setCardNote] = useState('');

  function loadBankIntoEditor(code: string, prof: LoanProfile) {
    setSelectedBankCode(code);
    setSelectedProfile(prof);
    const entry = bankList.find((b) => b.code === code);
    const t = entry?.liveBank?.profiles?.[prof];
    setCardFixedRate(String(t?.fixedRatePct ?? entry?.catalogBank.indicativeFixed3Y ?? 3.99));
    setCardFixedMonths(String(t?.fixedMonths ?? 36));
    setCardRevertMargin(String(t?.followOnMarginPct ?? entry?.catalogBank.revertMarginOver3m ?? 1.75));
    setCardEiborMonths(String(t?.followOnEiborMonths ?? 3));
    setCardMinSalary(String(t?.minSalaryAed ?? 15000));
    setCardMaxLtv(String(t?.maxLtvPct ?? entry?.catalogBank.maxLtvResident ?? 80));
    setCardValFee(String(entry?.liveBank?.valuationFeeAed ?? 3150));
    setCardProcPct(String(t?.processingFeePct ?? entry?.catalogBank.processingFeePct ?? 0.5));
    setCardNote(entry?.catalogBank.note || '');
  }

  // Tab 3: RM Excel / CSV Upload & Google Sheet Sync
  const [googleSheetUrl, setGoogleSheetUrl] = useState(liveRates?.autoSyncConfig?.googleSheetCsvUrl || '');
  const [csvPaste, setCsvPaste] = useState('');
  const [sheetPreviewDiffs, setSheetPreviewDiffs] = useState<BankRateDiffItem[]>([]);
  const [sheetWarnings, setSheetWarnings] = useState<string[]>([]);

  // Tab 4: RM Circular Parser & Owner Pending Drafts Queue
  const [circularText, setCircularText] = useState(
    'ENBD Rate Circular Update: Salaried STL 3-year fixed reduced to 3.85% + 1.85% over 3M EIBOR. DIB STL 3Y fixed at 3.99% with 1.40% + 3M EIBOR.',
  );
  const [circularPreview, setCircularPreview] = useState<{
    overrides: Array<Record<string, any>>;
    diffs: BankRateDiffItem[];
    warnings: string[];
  } | null>(null);

  const drafts = Array.isArray(liveRates?.drafts) ? liveRates.drafts : [];
  const pendingDraftsCount = drafts.filter((d) => String(d.status || '').toLowerCase().includes('pending')).length;

  async function triggerCbuaeRefresh() {
    setBusy(true);
    try {
      const res = await apiPost<LiveRatesApiPayload>('/api/v1/rates/sync', {});
      await onReloadRates();
      const fixingDate = res?.eibor?.effectiveDate || res?.eibor?.asOfDate || 'Latest';
      const rate3m = res?.eibor?.threeMonth != null ? `${Number(res.eibor.threeMonth).toFixed(4)}%` : 'Updated';
      const provider = res?.liveResult?.provider || res?.sourceLabel || 'CBUAE Live Feed';
      setSyncFeedback({
        tone: res?.synced ? 'ok' : 'warn',
        message: res?.synced
          ? `Live CBUAE EIBOR synced (${fixingDate} · 3M ${rate3m})`
          : `Retained latest verified CBUAE snapshot (${fixingDate} · 3M ${rate3m})`,
        detail: `Source: ${provider} · 24-bank revert rates recalculated automatically`,
      });
      toast.success(`Live CBUAE EIBOR synced (${fixingDate} · 3M ${rate3m})`);
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  }

  async function submitEiborOverride(mode: 'draft' | 'publish') {
    setBusy(true);
    try {
      await apiPost('/api/v1/rates/sync-sheet', {
        mode,
        sourceLabel: 'Manual 6-Tenor EIBOR Override',
        eiborPatch: {
          overnight: Number(eiborForm.overnight),
          oneWeek: Number(eiborForm.oneWeek),
          oneMonth: Number(eiborForm.oneMonth),
          threeMonth: Number(eiborForm.threeMonth),
          sixMonth: Number(eiborForm.sixMonth),
          oneYear: Number(eiborForm.oneYear),
          baseRatePct: Number(eiborForm.baseRatePct),
        },
      });
      await onReloadRates();
      toast.success(mode === 'publish' ? '6-Tenor EIBOR published live' : 'EIBOR override staged for Owner approval');
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  }

  async function submitBankCardOverride(mode: 'draft' | 'publish') {
    setBusy(true);
    try {
      await apiPost('/api/v1/rates/sync-sheet', {
        mode,
        sourceLabel: `Rate Card Edit (${selectedBankCode} ${selectedProfile})`,
        overrides: [
          {
            bankCode: selectedBankCode,
            profile: selectedProfile,
            fixedRatePct: Number(cardFixedRate),
            fixedMonths: Number(cardFixedMonths),
            followOnMarginPct: Number(cardRevertMargin),
            followOnEiborMonths: Number(cardEiborMonths),
            minSalaryAed: Number(cardMinSalary),
            maxLtvPct: Number(cardMaxLtv),
            valuationFeeAed: Number(cardValFee),
            processingFeePct: Number(cardProcPct),
            note: cardNote.trim() || undefined,
          },
        ],
      });
      await onReloadRates();
      toast.success(
        mode === 'publish'
          ? `${selectedBankCode} (${selectedProfile}) published live`
          : `${selectedBankCode} (${selectedProfile}) staged in Owner drafts queue`,
      );
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  }

  async function handleFileUpload(file: File, mode: 'preview' | 'draft') {
    setBusy(true);
    try {
      const res = await uploadFile<{ diffs?: BankRateDiffItem[]; warnings?: string[]; draftsCreated?: number }>(
        '/api/v1/rates/sync-sheet',
        file,
        { mode },
      );
      setSheetPreviewDiffs(res?.diffs || []);
      setSheetWarnings(res?.warnings || []);
      if (mode === 'draft') {
        await onReloadRates();
        toast.success(`Staged ${res?.draftsCreated ?? 0} rate update(s) from ${file.name}`);
      } else {
        toast.success(`Previewed ${(res?.diffs || []).length} rate changes from ${file.name}`);
      }
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  }

  async function runGoogleSheetSync(mode: 'preview' | 'draft') {
    if (!googleSheetUrl.trim()) {
      toast.warn('Enter a published Google Sheet CSV URL first');
      return;
    }
    setBusy(true);
    try {
      await apiPost('/api/v1/rates/live', { action: 'update_config', googleSheetCsvUrl: googleSheetUrl.trim() });
      const res = await apiPost<{ diffs?: BankRateDiffItem[]; warnings?: string[]; draftsCreated?: number }>(
        '/api/v1/rates/sync-sheet',
        { mode, googleSheetUrl: googleSheetUrl.trim() },
      );
      setSheetPreviewDiffs(res?.diffs || []);
      setSheetWarnings(res?.warnings || []);
      if (mode === 'draft') await onReloadRates();
      toast.success(mode === 'draft' ? `Google Sheet synced (${res?.draftsCreated ?? 0} drafts)` : 'Google Sheet preview loaded');
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  }

  async function runCsvPaste(mode: 'preview' | 'draft') {
    if (!csvPaste.trim()) {
      toast.warn('Paste CSV rows first');
      return;
    }
    setBusy(true);
    try {
      const res = await apiPost<{ diffs?: BankRateDiffItem[]; warnings?: string[]; draftsCreated?: number }>(
        '/api/v1/rates/sync-sheet',
        { mode, csvText: csvPaste },
      );
      setSheetPreviewDiffs(res?.diffs || []);
      setSheetWarnings(res?.warnings || []);
      if (mode === 'draft') await onReloadRates();
      toast.success(mode === 'draft' ? `Staged ${res?.draftsCreated ?? 0} updates from CSV` : 'CSV preview ready');
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  }

  async function parseCircular(mode: 'preview' | 'draft') {
    if (!circularText.trim()) return;
    setBusy(true);
    try {
      const res = await apiPost<{
        overrides?: Array<Record<string, any>>;
        diffs?: BankRateDiffItem[];
        warnings?: string[];
        draftsCreated?: number;
      }>('/api/v1/rates/sync-sheet', {
        mode,
        circularText,
        sourceLabel: 'RM Rate Circular Parser',
      });
      setCircularPreview({
        overrides: res?.overrides || [],
        diffs: res?.diffs || [],
        warnings: res?.warnings || [],
      });
      if (mode === 'draft') {
        await onReloadRates();
        toast.success(`Staged ${res?.draftsCreated ?? 0} circular rate draft(s) for Owner approval`);
      } else {
        toast.success(`Parsed ${(res?.overrides || []).length} candidate bank rate change(s)`);
      }
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  }

  async function decideDraft(id: number, decision: 'APPROVED' | 'REJECTED') {
    setBusy(true);
    try {
      await apiPost(`/api/v1/rates/drafts/${id}/decide`, { decision });
      await onReloadRates();
      toast.success(decision === 'APPROVED' ? 'Draft approved & published live' : 'Draft rejected');
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <AnimatedTabRail
          layoutIdPrefix="rates-admin-subtabs"
          value={subTab}
          onChange={setSubTab}
          tabs={[
            { id: 'eibor', label: '1. 6-Tenor EIBOR & Sync' },
            { id: 'bank-cards', label: '2. 24-Bank Rate Cards', count: bankList.length },
            { id: 'sheet-sync', label: '3. RM Excel / Google Sync' },
            { id: 'circulars', label: '4. RM Circulars & Drafts', count: pendingDraftsCount },
          ]}
        />
        <CorporateActionButton
          variant="primary"
          size="sm"
          loading={busy}
          icon={<RefreshCw className="w-3.5 h-3.5" />}
          onClick={triggerCbuaeRefresh}
        >
          Sync Live CBUAE EIBOR
        </CorporateActionButton>
      </div>

      {/* Official CBUAE Live Status Banner */}
      <div className="rounded-2xl border border-[var(--bwos-border,rgba(7,14,26,0.1))] bg-[#070E1A] text-white px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-2.5 min-w-0">
          <StatusPill
            label={
              liveRates?.sourceKind === 'ADMIN_OVERRIDE' || liveRates?.source === 'ADMIN_OVERRIDE'
                ? 'ADMIN OVERRIDE'
                : liveRates?.isLive || liveRates?.sourceKind === 'CBUAE_LIVE'
                  ? 'LIVE CBUAE'
                  : 'LAST SAVED RATES'
            }
            tone={
              liveRates?.sourceKind === 'ADMIN_OVERRIDE' || liveRates?.source === 'ADMIN_OVERRIDE'
                ? 'gold'
                : liveRates?.isLive || liveRates?.sourceKind === 'CBUAE_LIVE'
                  ? 'ongoing'
                  : 'slate'
            }
          />
          <span className="font-semibold">
            Fixing Date: <span className="font-mono text-[#ECD9A2]">{e?.effectiveDate || e?.asOfDate || 'Loading…'}</span>
          </span>
          {liveRates?.fetchedAt && (
            <span className="text-[11px] text-slate-300 font-mono">
              Last Sync: {liveRates.fetchedAt.slice(0, 19).replace('T', ' ')} UTC
            </span>
          )}
        </div>
        <a
          href={liveRates?.sourceUrl || 'https://www.centralbank.ae/en/forex-eibor/eibor-rates/'}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#D7B158] hover:text-[#ECD9A2] underline underline-offset-2"
        >
          Official CBUAE EIBOR Source
          <ExternalLink className="w-3 h-3" />
        </a>
      </div>

      {syncFeedback && (
        <div
          className={`rounded-xl border px-3.5 py-2.5 text-xs flex flex-wrap items-center justify-between gap-2 ${
            syncFeedback.tone === 'ok'
              ? 'bg-[#EDF7F4] border-[#c5e4da] text-[#0A4A3E]'
              : 'bg-amber-50 border-amber-200 text-amber-900'
          }`}
        >
          <div>
            <strong>{syncFeedback.message}</strong>
            {syncFeedback.detail && <span className="ml-2 opacity-80">{syncFeedback.detail}</span>}
          </div>
          <button type="button" onClick={() => setSyncFeedback(null)} className="text-[11px] font-semibold underline cursor-pointer">
            Dismiss
          </button>
        </div>
      )}

      {/* Live 6-Tenor Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
        <MetricTile label="O/N EIBOR" value={e?.overnight != null ? `${Number(e.overnight).toFixed(4)}%` : '—'} tone="default" />
        <MetricTile label="1W EIBOR" value={e?.oneWeek != null ? `${Number(e.oneWeek).toFixed(4)}%` : '—'} tone="default" />
        <MetricTile label="1M EIBOR" value={e?.oneMonth != null ? `${Number(e.oneMonth).toFixed(4)}%` : '—'} tone="emerald" />
        <MetricTile
          label="3M EIBOR"
          value={e?.threeMonth != null ? `${Number(e.threeMonth).toFixed(4)}%` : '—'}
          hint={e?.effectiveDate || e?.asOfDate || 'Live CBUAE'}
          tone="navy"
        />
        <MetricTile label="6M EIBOR" value={e?.sixMonth != null ? `${Number(e.sixMonth).toFixed(4)}%` : '—'} tone="gold" />
        <MetricTile
          label="1Y EIBOR"
          value={e?.oneYear != null ? `${Number(e.oneYear).toFixed(4)}%` : '—'}
          hint={
            liveRates?.cbuaeBaseRate != null
              ? `CBUAE Base ${Number(liveRates.cbuaeBaseRate).toFixed(2)}%`
              : e?.baseRatePct != null
                ? `CBUAE Base ${Number(e.baseRatePct).toFixed(2)}%`
                : 'CBUAE Base'
          }
          tone="default"
        />
      </div>

      {subTab === 'eibor' && (
        <div className="rounded-2xl border border-[var(--bwos-border,rgba(7,14,26,0.1))] bg-[var(--bwos-surface,#FFFFFF)] p-4 space-y-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-bold text-sm">Manual 6-Tenor EIBOR & CBUAE Base Rate Override</h3>
              <p className="text-[11px] opacity-75">
                Snapshot: <strong className="font-mono">{liveRates?.snapshotId || 'BASE'}</strong> · v{liveRates?.version ?? 1} · {liveRates?.sourceLabel || liveRates?.source || 'CBUAE'}
              </p>
            </div>
            <StatusPill label={isOwner ? 'Owner Direct Publish Enabled' : 'Stages to Owner Queue'} tone={isOwner ? 'emerald' : 'gold'} />
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
            {(
              [
                ['overnight', 'Overnight (O/N) %'],
                ['oneWeek', '1-Week (1W) %'],
                ['oneMonth', '1-Month (1M) %'],
                ['threeMonth', '3-Month (3M) %'],
                ['sixMonth', '6-Month (6M) %'],
                ['oneYear', '1-Year (1Y) %'],
                ['baseRatePct', 'CBUAE Base %'],
              ] as const
            ).map(([k, lbl]) => (
              <div key={k}>
                <label className="block font-semibold mb-1 text-[11px]">{lbl}</label>
                <input
                  type="number"
                  step="0.001"
                  value={eiborForm[k]}
                  onChange={(ev) => setEiborForm((prev) => ({ ...prev, [k]: ev.target.value }))}
                  className="w-full h-9 px-2.5 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                />
              </div>
            ))}
          </div>
          <div className="flex flex-wrap justify-end gap-2">
            <CorporateActionButton variant="secondary" size="sm" loading={busy} onClick={() => submitEiborOverride('draft')}>
              Stage as Pending Draft
            </CorporateActionButton>
            {isOwner && (
              <CorporateActionButton variant="primary" size="sm" loading={busy} icon={<Save className="w-3.5 h-3.5" />} onClick={() => submitEiborOverride('publish')}>
                Publish Live Now
              </CorporateActionButton>
            )}
          </div>
        </div>
      )}

      {subTab === 'bank-cards' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 text-xs">
          <div className="lg:col-span-5 rounded-2xl border border-[var(--bwos-border,rgba(7,14,26,0.1))] bg-[var(--bwos-surface,#FFFFFF)] p-3 space-y-2 max-h-[30rem] overflow-y-auto">
            <div className="font-bold text-sm px-1">All 24 UAE Panel Banks</div>
            {bankList.map((b) => {
              const active = b.code === selectedBankCode;
              const stlRate = b.liveBank?.profiles?.STL?.fixedRatePct ?? b.catalogBank.indicativeFixed3Y;
              const revertRate = b.liveBank?.profiles?.STL?.liveFollowOnRatePct ?? b.liveBank?.revertRate ?? null;
              return (
                <button
                  key={b.code}
                  type="button"
                  onClick={() => loadBankIntoEditor(b.code, selectedProfile)}
                  className={`w-full px-3 py-2 rounded-xl border flex items-center justify-between text-left cursor-pointer transition ${
                    active
                      ? 'bg-[#070E1A] text-white border-[#D7B158]'
                      : 'bg-[var(--bwos-surface-2,#F6F4EF)] border-transparent hover:border-[#0E6954]/40'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="font-bold truncate">{b.name}</div>
                    <div className="text-[10px] opacity-75">
                      {b.code} · {b.islamic ? 'Islamic' : 'Conventional'} · Max LTV {b.catalogBank.maxLtvResident}%
                      {revertRate != null ? ` · Revert ${Number(revertRate).toFixed(2)}%` : ''}
                    </div>
                  </div>
                  <span className="font-mono font-bold text-[#D7B158] shrink-0">{Number(stlRate).toFixed(2)}%</span>
                </button>
              );
            })}
          </div>

          <div className="lg:col-span-7 rounded-2xl border border-[var(--bwos-border,rgba(7,14,26,0.1))] bg-[var(--bwos-surface,#FFFFFF)] p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-bold text-base">{activeBankEntry?.name} — Rate Card Editor</h3>
                <p className="text-[11px] opacity-75">
                  {activeTerms?.rateTermsText || activeBankEntry?.catalogBank.note}
                </p>
              </div>
              <select
                value={selectedProfile}
                onChange={(ev) => loadBankIntoEditor(selectedBankCode, ev.target.value as LoanProfile)}
                className="h-9 px-3 rounded-xl border bg-[var(--bwos-surface-2,#F6F4EF)] font-semibold"
              >
                <option value="STL">Salaried — STL</option>
                <option value="NSTL">Salaried — NSTL</option>
                <option value="SE_FULL">Self-Employed Full Doc</option>
                <option value="SE_LOW">Self-Employed Low Doc</option>
                <option value="NR">Non-Resident</option>
              </select>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <label className="block font-semibold mb-1">Fixed Rate %</label>
                <input type="number" step="0.01" value={cardFixedRate} onChange={(e) => setCardFixedRate(e.target.value)} className="w-full h-9 px-2.5 rounded-xl font-mono border bg-[var(--bwos-surface-2,#F6F4EF)]" />
              </div>
              <div>
                <label className="block font-semibold mb-1">Fixed Months</label>
                <input type="number" value={cardFixedMonths} onChange={(e) => setCardFixedMonths(e.target.value)} className="w-full h-9 px-2.5 rounded-xl font-mono border bg-[var(--bwos-surface-2,#F6F4EF)]" />
              </div>
              <div>
                <label className="block font-semibold mb-1">Revert Margin %</label>
                <input type="number" step="0.01" value={cardRevertMargin} onChange={(e) => setCardRevertMargin(e.target.value)} className="w-full h-9 px-2.5 rounded-xl font-mono border bg-[var(--bwos-surface-2,#F6F4EF)]" />
              </div>
              <div>
                <label className="block font-semibold mb-1">EIBOR Tenor (Mo)</label>
                <select value={cardEiborMonths} onChange={(e) => setCardEiborMonths(e.target.value)} className="w-full h-9 px-2.5 rounded-xl font-mono border bg-[var(--bwos-surface-2,#F6F4EF)]">
                  <option value="1">1M EIBOR</option>
                  <option value="3">3M EIBOR</option>
                  <option value="6">6M EIBOR</option>
                  <option value="12">1Y EIBOR</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold mb-1">Min Salary (AED)</label>
                <input type="number" value={cardMinSalary} onChange={(e) => setCardMinSalary(e.target.value)} className="w-full h-9 px-2.5 rounded-xl font-mono border bg-[var(--bwos-surface-2,#F6F4EF)]" />
              </div>
              <div>
                <label className="block font-semibold mb-1">Max LTV %</label>
                <input type="number" value={cardMaxLtv} onChange={(e) => setCardMaxLtv(e.target.value)} className="w-full h-9 px-2.5 rounded-xl font-mono border bg-[var(--bwos-surface-2,#F6F4EF)]" />
              </div>
              <div>
                <label className="block font-semibold mb-1">Valuation Fee AED</label>
                <input type="number" value={cardValFee} onChange={(e) => setCardValFee(e.target.value)} className="w-full h-9 px-2.5 rounded-xl font-mono border bg-[var(--bwos-surface-2,#F6F4EF)]" />
              </div>
              <div>
                <label className="block font-semibold mb-1">Processing Fee %</label>
                <input type="number" step="0.05" value={cardProcPct} onChange={(e) => setCardProcPct(e.target.value)} className="w-full h-9 px-2.5 rounded-xl font-mono border bg-[var(--bwos-surface-2,#F6F4EF)]" />
              </div>
            </div>

            <div>
              <label className="block font-semibold mb-1">Underwriting Conditions & RM Notes</label>
              <textarea
                rows={3}
                value={cardNote}
                onChange={(e) => setCardNote(e.target.value)}
                className="w-full p-2.5 rounded-xl border bg-[var(--bwos-surface-2,#F6F4EF)]"
              />
            </div>

            <div className="flex flex-wrap justify-end gap-2">
              <CorporateActionButton variant="secondary" size="sm" loading={busy} onClick={() => submitBankCardOverride('draft')}>
                Stage Draft Override
              </CorporateActionButton>
              {isOwner && (
                <CorporateActionButton variant="primary" size="sm" loading={busy} icon={<Save className="w-3.5 h-3.5" />} onClick={() => submitBankCardOverride('publish')}>
                  Publish Override Live
                </CorporateActionButton>
              )}
            </div>
          </div>
        </div>
      )}

      {subTab === 'sheet-sync' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
          <div className="rounded-2xl border border-[var(--bwos-border,rgba(7,14,26,0.1))] bg-[var(--bwos-surface,#FFFFFF)] p-4 space-y-3">
            <h3 className="font-bold text-sm flex items-center gap-1.5">
              <FileSpreadsheet className="w-4 h-4 text-[#0E6954]" /> RM Excel (.xlsx) / CSV Rate Sheet Upload
            </h3>
            <p className="text-[11px] opacity-75">
              Download the official Betterway 24-bank rate template, update any rates or fees, and upload to preview diffs or stage drafts.
            </p>
            <div className="flex flex-wrap gap-2">
              <CorporateActionButton
                variant="secondary"
                size="sm"
                icon={<Download className="w-3.5 h-3.5" />}
                onClick={() =>
                  downloadAuthFile('/api/v1/rates/template', 'betterway-bank-rates-template.xlsx').catch((err) =>
                    toast.error(err),
                  )
                }
              >
                Download .xlsx Template
              </CorporateActionButton>
              <label className="inline-flex items-center gap-1.5 h-8 px-3 rounded-xl border border-[#0E6954] bg-[#EDF7F4] text-[#0A4A3E] font-semibold cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                Upload .xlsx / .csv
                <input
                  type="file"
                  accept=".xlsx,.csv"
                  className="hidden"
                  onChange={(ev) => {
                    const f = ev.target.files?.[0];
                    if (f) handleFileUpload(f, 'draft');
                    ev.target.value = '';
                  }}
                />
              </label>
            </div>

            <div className="pt-2 border-t space-y-2">
              <label className="block font-semibold">Or Paste CSV Rate Rows</label>
              <textarea
                rows={4}
                value={csvPaste}
                onChange={(e) => setCsvPaste(e.target.value)}
                placeholder="bankCode,profile,fixedRatePct,fixedMonths,followOnMarginPct&#10;ENBD,STL,3.85,36,1.85"
                className="w-full p-2.5 rounded-xl font-mono text-[11px] border bg-[var(--bwos-surface-2,#F6F4EF)]"
              />
              <div className="flex gap-2">
                <CorporateActionButton variant="secondary" size="sm" loading={busy} onClick={() => runCsvPaste('preview')}>
                  Preview CSV Diff
                </CorporateActionButton>
                <CorporateActionButton variant="primary" size="sm" loading={busy} onClick={() => runCsvPaste('draft')}>
                  Stage CSV Drafts
                </CorporateActionButton>
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-[var(--bwos-border,rgba(7,14,26,0.1))] bg-[var(--bwos-surface,#FFFFFF)] p-4 space-y-3">
            <h3 className="font-bold text-sm flex items-center gap-1.5">
              <Globe className="w-4 h-4 text-[#D7B158]" /> Google Sheet Live CSV Sync
            </h3>
            <p className="text-[11px] opacity-75">
              Link a published Google Sheet CSV URL to sync daily bank rate updates automatically into the pending approval queue.
            </p>
            <input
              type="url"
              value={googleSheetUrl}
              onChange={(e) => setGoogleSheetUrl(e.target.value)}
              placeholder="https://docs.google.com/spreadsheets/d/.../export?format=csv"
              className="w-full h-9 px-3 rounded-xl border bg-[var(--bwos-surface-2,#F6F4EF)]"
            />
            <div className="flex gap-2">
              <CorporateActionButton variant="secondary" size="sm" loading={busy} onClick={() => runGoogleSheetSync('preview')}>
                Preview Sheet
              </CorporateActionButton>
              <CorporateActionButton variant="primary" size="sm" loading={busy} onClick={() => runGoogleSheetSync('draft')}>
                Sync & Stage Drafts
              </CorporateActionButton>
            </div>

            {sheetWarnings.length > 0 && (
              <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-[11px]">
                {sheetWarnings.join(' · ')}
              </div>
            )}
            {sheetPreviewDiffs.length > 0 && (
              <div className="max-h-44 overflow-y-auto space-y-1 pt-2 border-t">
                {sheetPreviewDiffs.map((d, idx) => (
                  <div key={idx} className="flex justify-between p-1.5 rounded bg-[var(--bwos-surface-2,#F6F4EF)]">
                    <span className="font-semibold">
                      {d.bankName} ({d.profile}) · {d.field}
                    </span>
                    <span className="font-mono">
                      {d.oldValue} → <strong className="text-[#0E6954]">{d.newValue}</strong>
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {subTab === 'circulars' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 text-xs">
          <div className="lg:col-span-5 rounded-2xl border border-[var(--bwos-border,rgba(7,14,26,0.1))] bg-[var(--bwos-surface,#FFFFFF)] p-4 space-y-3">
            <h3 className="font-bold text-sm flex items-center gap-1.5">
              <Mail className="w-4 h-4 text-[#0E6954]" /> RM Rate Circular Parser
            </h3>
            <p className="text-[11px] opacity-75">
              Paste a Bank RM WhatsApp or email rate circular to extract candidate bank rate updates and stage them for Owner sign-off.
            </p>
            <textarea
              rows={6}
              value={circularText}
              onChange={(e) => setCircularText(e.target.value)}
              className="w-full p-2.5 rounded-xl border bg-[var(--bwos-surface-2,#F6F4EF)]"
            />
            <div className="flex flex-wrap gap-2">
              <CorporateActionButton variant="secondary" size="sm" loading={busy} onClick={() => parseCircular('preview')}>
                Parse & Preview
              </CorporateActionButton>
              <CorporateActionButton variant="primary" size="sm" loading={busy} onClick={() => parseCircular('draft')}>
                Submit to Owner Drafts Queue
              </CorporateActionButton>
            </div>
            {circularPreview && (
              <div className="p-2.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] space-y-1">
                <div className="font-bold">Parsed Candidates: {circularPreview.overrides.length}</div>
                {circularPreview.overrides.map((ov, i) => (
                  <div key={i} className="font-mono text-[11px]">
                    {ov.bankCode} ({ov.profile}) — Fixed {ov.fixedRatePct ?? 'N/A'}% · Margin {ov.followOnMarginPct ?? 'N/A'}%
                  </div>
                ))}
                {circularPreview.warnings.length > 0 && (
                  <div className="text-amber-700 text-[11px]">{circularPreview.warnings.join(' · ')}</div>
                )}
              </div>
            )}
          </div>

          <div className="lg:col-span-7 rounded-2xl border border-[var(--bwos-border,rgba(7,14,26,0.1))] bg-[var(--bwos-surface,#FFFFFF)] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-sm flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-[#D7B158]" /> Owner Pending Rate Drafts Queue ({drafts.length})
              </h3>
              <StatusPill label={`${pendingDraftsCount} Pending`} tone={pendingDraftsCount > 0 ? 'gold' : 'emerald'} />
            </div>

            {drafts.length === 0 ? (
              <div className="p-6 text-center opacity-70 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)]">
                No rate drafts in queue. Stage changes from EIBOR Override, Rate Cards, Excel Upload, or Circular Parser.
              </div>
            ) : (
              <div className="space-y-2 max-h-96 overflow-y-auto">
                {drafts.map((d) => {
                  const isPending = String(d.status || '').toLowerCase().includes('pending');
                  return (
                    <div
                      key={d.id}
                      className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.08))] flex flex-wrap items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-[10.5px] px-1.5 py-0.5 rounded bg-[#070E1A] text-[#D7B158]">
                            {d.draft_code}
                          </span>
                          <strong>
                            {d.bank_code} · {d.loan_profile}
                          </strong>
                          <span className="font-mono text-[#0E6954] font-bold">
                            {Number(d.proposed_rate_pct || 0).toFixed(2)}%
                          </span>
                        </div>
                        <div className="text-[11px] opacity-75 mt-0.5">
                          {d.source} · {String(d.created_at || '').slice(0, 16)}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <StatusPill
                          label={d.status}
                          tone={isPending ? 'gold' : d.status === 'Approved' ? 'emerald' : 'red'}
                        />
                        {isPending && isOwner && (
                          <>
                            <CorporateActionButton
                              variant="primary"
                              size="sm"
                              loading={busy}
                              icon={<CheckCircle2 className="w-3.5 h-3.5" />}
                              onClick={() => decideDraft(d.id, 'APPROVED')}
                            >
                              Approve
                            </CorporateActionButton>
                            <CorporateActionButton
                              variant="secondary"
                              size="sm"
                              loading={busy}
                              icon={<XCircle className="w-3.5 h-3.5 text-rose-600" />}
                              onClick={() => decideDraft(d.id, 'REJECTED')}
                            >
                              Reject
                            </CorporateActionButton>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
