import React, { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  BookOpen,
  Download,
  FileSpreadsheet,
  HardDriveDownload,
  RefreshCw,
  Search,
  ShieldCheck,
} from 'lucide-react';
import { MASTER_WORKBOOK_17_SHEETS } from '@shared/excel-specs';
import { apiGet, apiPost, downloadAuthFile } from '../../lib/api';
import { useToast } from '../../lib/toast';
import { CatalogBrochureStudioTab } from '../../components/studio/CatalogBrochureStudioTab';
import { ActionButton, PageHeader, SectionCard, StatusBadge } from '../../ui/kit';

interface BackupStatusResponse {
  ok?: boolean;
  filename?: string;
  generatedAtDubai?: string;
  sheetCount?: number;
  totalRows?: number;
  counts?: Record<string, number>;
  sha256?: string;
  lastBackup?: {
    triggeredBy?: string;
    triggeredAt?: string;
    generatedAtDubai?: string;
    filename?: string;
    totalRows?: number;
    sha256?: string;
  } | null;
}

export function UtilitiesHubPage() {
  const toast = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const initialTab = searchParams.get('tab') === 'brochure' ? 'brochure' : 'excel';
  const [activeTab, setActiveTab] = useState<'excel' | 'brochure'>(initialTab);

  const [status, setStatus] = useState<BackupStatusResponse | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(false);
  const [triggeringBackup, setTriggeringBackup] = useState(false);
  const [sheetSearch, setSheetSearch] = useState('');

  useEffect(() => {
    const param = searchParams.get('tab');
    if (param === 'brochure') setActiveTab('brochure');
    else if (param === 'excel') setActiveTab('excel');
  }, [searchParams]);

  async function loadBackupStatus() {
    setLoadingStatus(true);
    try {
      const res = await apiGet<BackupStatusResponse>('/api/utilities/backup-status');
      setStatus(res);
    } catch {
      // ignore for restricted roles
    } finally {
      setLoadingStatus(false);
    }
  }

  useEffect(() => {
    loadBackupStatus();
  }, []);

  async function triggerDailyBackup() {
    setTriggeringBackup(true);
    try {
      const res = await apiPost<{ backup?: BackupStatusResponse['lastBackup']; counts?: Record<string, number> }>(
        '/api/utilities/daily-backup',
        {},
      );
      toast.success('Daily 17-sheet Master Workbook snapshot generated & checksummed');
      setStatus((prev) => ({
        ...prev,
        counts: res?.counts || prev?.counts,
        lastBackup: res?.backup || prev?.lastBackup,
        sha256: res?.backup?.sha256 || prev?.sha256,
        totalRows: res?.backup?.totalRows ?? prev?.totalRows,
      }));
    } catch (err) {
      toast.error(err);
    } finally {
      setTriggeringBackup(false);
    }
  }

  function switchTab(next: 'excel' | 'brochure') {
    setActiveTab(next);
    setSearchParams({ tab: next }, { replace: true });
  }

  const filteredSheets = useMemo(() => {
    const term = sheetSearch.trim().toLowerCase();
    if (!term) return MASTER_WORKBOOK_17_SHEETS;
    return MASTER_WORKBOOK_17_SHEETS.filter(
      (s) =>
        s.sheetName.toLowerCase().includes(term) ||
        s.title.toLowerCase().includes(term) ||
        s.purpose.toLowerCase().includes(term) ||
        s.columns.some((c) => c.toLowerCase().includes(term)),
    );
  }, [sheetSearch]);

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Brokerage Utilities & Print Kits"
        title="Utilities Hub — 17-Sheet Master Workbook & APL Brochure Kit"
        subtitle="Inspect all 17 vault-masked sheets of Betterway's live Excel backup, trigger daily checksummed snapshots, or build 24-Bank APL client brochures."
        actions={
          <div className="flex flex-wrap gap-2">
            <ActionButton
              variant="primary"
              size="sm"
              icon={<Download className="w-3.5 h-3.5" />}
              onClick={() => downloadAuthFile('/api/utilities/master-backup-excel', status?.filename || 'Betterway-Master-Backup.xlsx')}
            >
              Download Live 17-Sheet Excel
            </ActionButton>
            <ActionButton
              variant="secondary"
              size="sm"
              loading={triggeringBackup}
              icon={<HardDriveDownload className="w-3.5 h-3.5" />}
              onClick={triggerDailyBackup}
            >
              Trigger Daily Backup
            </ActionButton>
          </div>
        }
      />

      {/* Mode Switcher */}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => switchTab('excel')}
          className={`px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 border cursor-pointer ${
            activeTab === 'excel'
              ? 'bg-[#070E1A] text-[#D7B158] border-[#D7B158]'
              : 'bg-[var(--bwos-surface,#FFFFFF)] border-[var(--bwos-border,rgba(7,14,26,0.12))]'
          }`}
        >
          <FileSpreadsheet className="w-4 h-4" />
          17-Sheet Master Workbook Spec Browser
        </button>
        <button
          type="button"
          onClick={() => switchTab('brochure')}
          className={`px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 border cursor-pointer ${
            activeTab === 'brochure'
              ? 'bg-[#070E1A] text-[#D7B158] border-[#D7B158]'
              : 'bg-[var(--bwos-surface,#FFFFFF)] border-[var(--bwos-border,rgba(7,14,26,0.12))]'
          }`}
        >
          <BookOpen className="w-4 h-4" />
          24-Bank APL Catalog &amp; Brochure Print Kit
        </button>
      </div>

      {activeTab === 'excel' && (
        <div className="space-y-5">
          {/* Live Daily Backup Telemetry */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div className="p-4 rounded-2xl bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.1))]">
              <div className="text-[10.5px] font-bold uppercase text-[var(--bwos-muted,#516075)]">Workbook Architecture</div>
              <div className="text-xl font-extrabold text-[#0E6954] mt-1">{status?.sheetCount || 17} Sheets</div>
              <div className="text-[11px] opacity-75">Formula-Injection Sanitized</div>
            </div>
            <div className="p-4 rounded-2xl bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.1))]">
              <div className="text-[10.5px] font-bold uppercase text-[var(--bwos-muted,#516075)]">Live Role-Scoped Rows</div>
              <div className="text-xl font-extrabold mt-1 font-mono">{(status?.totalRows ?? 0).toLocaleString()}</div>
              <div className="text-[11px] opacity-75">Generated {status?.generatedAtDubai || 'Live GST'}</div>
            </div>
            <div className="p-4 rounded-2xl bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.1))]">
              <div className="text-[10.5px] font-bold uppercase text-[var(--bwos-muted,#516075)]">Last Daily Backup</div>
              <div className="text-sm font-extrabold mt-1 truncate">
                {status?.lastBackup?.generatedAtDubai || 'Ready to Trigger'}
              </div>
              <div className="text-[11px] opacity-75 truncate">
                {status?.lastBackup?.triggeredBy ? `By ${status.lastBackup.triggeredBy}` : 'Click Trigger Daily Backup'}
              </div>
            </div>
            <div className="p-4 rounded-2xl bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.1))]">
              <div className="text-[10.5px] font-bold uppercase text-[var(--bwos-muted,#516075)]">SHA-256 Integrity</div>
              <div className="text-xs font-mono font-bold mt-1.5 truncate text-[#0E6954]" title={status?.sha256 || ''}>
                {status?.sha256 ? `${status.sha256.slice(0, 18)}…` : 'Verified on Export'}
              </div>
              <button
                type="button"
                onClick={loadBackupStatus}
                disabled={loadingStatus}
                className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-[#0E6954] hover:underline cursor-pointer"
              >
                <RefreshCw className="w-3 h-3" /> Refresh Status
              </button>
            </div>
          </div>

          {/* 17-Sheet Interactive Spec Browser */}
          <SectionCard
            title={`17-Sheet Master Workbook Specification (${filteredSheets.length}/17)`}
            subtitle="Every worksheet, column schema, and non-Owner vault-masking policy enforced by buildMasterBackupWorkbook()"
            actions={
              <div className="relative w-56">
                <Search className="w-3.5 h-3.5 text-[var(--bwos-muted,#516075)] absolute left-2.5 top-2.5" />
                <input
                  type="search"
                  value={sheetSearch}
                  onChange={(e) => setSheetSearch(e.target.value)}
                  placeholder="Filter sheets or columns…"
                  className="w-full h-8 pl-8 pr-2.5 rounded-lg text-xs bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                />
              </div>
            }
          >
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              {filteredSheets.map((s) => {
                const liveCount = s.countKey && status?.counts ? status.counts[s.countKey] : undefined;
                return (
                  <div
                    key={s.sheetName}
                    className="p-4 rounded-2xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.1))] space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-mono text-[11px] font-bold text-[#0E6954]">{s.sheetName}</div>
                        <div className="font-bold text-sm">{s.title}</div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {liveCount !== undefined && (
                          <span className="px-2 py-0.5 rounded-full bg-[#070E1A] text-[#D7B158] font-mono text-[10.5px] font-bold">
                            {liveCount} rows
                          </span>
                        )}
                      </div>
                    </div>
                    <p className="text-[11.5px] text-[var(--bwos-muted,#516075)] leading-relaxed">{s.purpose}</p>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <ShieldCheck className="w-3.5 h-3.5 text-[#0E6954] shrink-0" />
                      <StatusBadge
                        status={s.vaultMaskingPolicy.includes('Owner') || s.vaultMaskingPolicy.includes('Masked') ? 'WARN' : 'ACTIVE'}
                        label={s.vaultMaskingPolicy}
                      />
                    </div>
                    <div className="text-[10.5px] text-[var(--bwos-muted,#516075)]">{s.roleScope}</div>
                    <div className="flex flex-wrap gap-1 pt-1">
                      {s.columns.map((col) => (
                        <span
                          key={col}
                          className="px-2 py-0.5 rounded-md bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.12))] font-mono text-[10px]"
                        >
                          {col}
                        </span>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </SectionCard>
        </div>
      )}

      {activeTab === 'brochure' && <CatalogBrochureStudioTab />}
    </div>
  );
}
