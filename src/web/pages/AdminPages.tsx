import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Building2,
  CalendarDays,
  Clock,
  Database,
  Download,
  Landmark,
  RefreshCw,
  RotateCcw,
  Save,
  Scale,
  ShieldCheck,
  Users,
} from 'lucide-react';
import {
  BW_COMPANY_ADDRESS,
  BW_COMPANY_EMAIL,
  BW_COMPANY_NAME,
  BW_COMPANY_PHONE,
  BW_DET_LICENCE,
  BW_DUL_NUMBER,
} from '@shared/corporate-footer';
import {
  getDubaiTimeParts,
  getDutyScheduleForDate,
  isWithinDubaiDutyHours,
  UAE_OFFICE_HOURS_DISPLAY,
  UAE_PUBLIC_HOLIDAYS_REF,
  UAE_STANDARD_SETTINGS,
} from '@shared/uae-company-standards';
import { apiGet, apiPut, downloadAuthFile, downloadAuthPostFile } from '../lib/api';
import { fmtDateTime } from '../lib/format';
import { useToast } from '../lib/toast';
import { AnimatedTabRail, CorporateActionButton, SpotlightSurface } from '../components/motion/CorporatePrimitives21';
import { StatusPill } from '../components/os/UiKit';
import { ActionButton, PageHeader, SectionCard, SkeletonRows } from '../ui/kit';
import { NoticePanel } from '../components/NoticePanel';
import { RbacMatrixPanel } from '../components/admin/RbacMatrixPanel';
import { DemoAccountCard } from '../components/admin/DemoAccountCard';
import { OwnerStaffManager } from '../components/admin/OwnerStaffManager';
import { usePaged } from '../components/paging';
import { useMeta } from '../lib/meta';

export function AdminUsersPage() {
  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Settings"
        title="Staff Accounts"
        subtitle="Add a person, change a name, e-mail, role or password. A new password signs the person out everywhere."
      />
      {/* First, so that it is not lost under a long list of people. Only Owners see it. */}
      <DemoAccountCard />
      <OwnerStaffManager />
    </div>
  );
}

export function AdminRolesPage() {
  const toast = useToast();
  const [roles, setRoles] = useState<Array<{ id: number; name: string; description?: string; permissions_json?: string; active?: number }>>([]);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [descDraft, setDescDraft] = useState('');

  const load = useCallback(async () => {
    try {
      const res = await apiGet<{ roles?: typeof roles }>('/api/admin/roles');
      setRoles(Array.isArray(res?.roles) ? res.roles : []);
    } catch (err) {
      toast.error(err);
    }
  }, [toast]);

  useEffect(() => {
    load();
  }, [load]);

  async function saveRole(id: number) {
    try {
      await apiPut(`/api/admin/roles/${id}`, { description: descDraft });
      setEditingId(null);
      toast.success('Role updated');
      load();
    } catch (err) {
      toast.error(err);
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Settings"
        title="Roles & Access"
        subtitle="What each department can open. This is fixed in the system and the same in the OS and the phone app. To change someone's access, change their role in Staff Accounts."
      />
      <RbacMatrixPanel />
      <SectionCard title={`System Role Descriptions (${roles.length})`}>
        <div className="space-y-3 text-xs">
          {roles.map((r) => (
            <div key={r.id} className="p-3.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="min-w-0 flex-1">
                <div className="font-bold text-sm">{r.name}</div>
                {editingId === r.id ? (
                  <div className="flex gap-2 mt-1">
                    <input
                      value={descDraft}
                      onChange={(e) => setDescDraft(e.target.value)}
                      className="flex-1 h-8 px-2.5 rounded-lg bg-white border text-xs"
                    />
                    <ActionButton size="sm" variant="primary" onClick={() => saveRole(r.id)}>
                      Save
                    </ActionButton>
                  </div>
                ) : (
                  <div className="text-[11px] text-[var(--bwos-muted,#516075)]">{r.description || 'Standard permissions'}</div>
                )}
              </div>
              {r.name.toLowerCase() !== 'owner' && editingId !== r.id && (
                <ActionButton
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setEditingId(r.id);
                    setDescDraft(r.description || '');
                  }}
                >
                  Edit Description
                </ActionButton>
              )}
            </div>
          ))}
        </div>
      </SectionCard>
    </div>
  );
}

type UaeSettingsTab = 'identity' | 'duty' | 'hr' | 'tax_cbuae';

export function AdminSettingsPage() {
  const toast = useToast();
  const [tab, setTab] = useState<UaeSettingsTab>('identity');
  const [settings, setSettings] = useState<Record<string, unknown>>({ ...UAE_STANDARD_SETTINGS });
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);

  const loadSettings = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiGet<{ settings?: Record<string, unknown> }>('/api/settings');
      setSettings({ ...UAE_STANDARD_SETTINGS, ...(res?.settings || {}) });
    } catch {
      try {
        const res = await apiGet<{ settings?: Record<string, unknown> }>('/api/admin/settings');
        setSettings({ ...UAE_STANDARD_SETTINGS, ...(res?.settings || {}) });
      } catch (err) {
        toast.error(err);
      }
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    loadSettings();
  }, [loadSettings]);

  const strVal = (key: string, fallback = ''): string => {
    const v = settings[key];
    if (v === undefined || v === null || v === '') return fallback;
    return typeof v === 'object' ? JSON.stringify(v) : String(v);
  };

  const boolVal = (key: string, fallback = false): boolean => {
    const v = settings[key];
    if (typeof v === 'boolean') return v;
    if (typeof v === 'string') {
      const c = v.trim().toLowerCase();
      if (c === 'true' || c === '1') return true;
      if (c === 'false' || c === '0') return false;
    }
    return fallback;
  };

  const setField = (key: string, value: string | boolean) => {
    setSettings((prev) => ({ ...prev, [key]: value }));
  };

  async function saveAll() {
    setSaving(true);
    try {
      const res = await apiPut<{ settings?: Record<string, unknown> }>('/api/settings', settings);
      if (res?.settings) {
        setSettings({ ...UAE_STANDARD_SETTINGS, ...res.settings });
      }
      toast.success('All UAE corporate & duty settings saved');
    } catch (err) {
      toast.error(err);
    } finally {
      setSaving(false);
    }
  }

  async function restoreDefaults() {
    setSaving(true);
    try {
      const defaultsPatch: Record<string, unknown> = {
        ...UAE_STANDARD_SETTINGS,
        company_name: BW_COMPANY_NAME,
        company_trade_license: BW_DET_LICENCE,
        company_dul: BW_DUL_NUMBER,
        company_address: BW_COMPANY_ADDRESS,
        company_phone: BW_COMPANY_PHONE,
        company_email: BW_COMPANY_EMAIL,
        company_website: 'betterwaymortgages.ae · os.betterwaymortgages.ae',
        base_currency: 'AED',
      };
      const res = await apiPut<{ settings?: Record<string, unknown> }>('/api/settings', defaultsPatch);
      setSettings((prev) => ({ ...prev, ...defaultsPatch, ...(res?.settings || {}) }));
      toast.success('Standard UAE corporate defaults restored');
    } catch (err) {
      toast.error(err);
    } finally {
      setSaving(false);
    }
  }

  const dubaiNow = useMemo(() => getDubaiTimeParts(new Date()), []);
  const liveSchedule = useMemo(() => getDutyScheduleForDate(new Date(), settings), [settings]);
  const withinDuty = useMemo(() => isWithinDubaiDutyHours(new Date(), settings), [settings]);

  return (
    <div data-testid="uae-company-settings" className="space-y-5">
      <PageHeader
        eyebrow="Settings"
        title="Company Settings"
        subtitle="Labour law, VAT and e-invoicing, wage payments, Central Bank mortgage rules, data protection and working hours."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <CorporateActionButton
              variant="secondary"
              size="sm"
              loading={saving}
              icon={<RotateCcw className="w-3.5 h-3.5" />}
              onClick={restoreDefaults}
            >
              Restore Standard UAE Defaults
            </CorporateActionButton>
            <CorporateActionButton
              variant="primary"
              size="sm"
              loading={saving}
              icon={<Save className="w-3.5 h-3.5" />}
              onClick={saveAll}
            >
              Save All UAE Settings
            </CorporateActionButton>
          </div>
        }
      />

      <AnimatedTabRail<UaeSettingsTab>
        value={tab}
        onChange={setTab}
        layoutIdPrefix="uae-settings-tabs"
        tabs={[
          {
            id: 'identity',
            label: 'Company details',
            icon: <Building2 className="w-3.5 h-3.5" />,
            testId: 'settings-tab-identity',
          },
          {
            id: 'duty',
            label: 'Working hours',
            icon: <Clock className="w-3.5 h-3.5" />,
            testId: 'settings-tab-duty',
          },
          {
            id: 'hr',
            label: 'Leave and pay',
            icon: <Users className="w-3.5 h-3.5" />,
            testId: 'settings-tab-hr',
          },
          {
            id: 'tax_cbuae',
            label: 'Tax and Central Bank rules',
            icon: <Landmark className="w-3.5 h-3.5" />,
            testId: 'settings-tab-tax',
          },
        ]}
      />

      {loading ? (
        <SectionCard title="Loading UAE Corporate Settings">
          <SkeletonRows rows={6} />
        </SectionCard>
      ) : (
        <>
          {/* TAB 1: UAE CORPORATE IDENTITY & LICENSING */}
          {tab === 'identity' && (
            <SectionCard
              title="Company name, licences and contact details"
              subtitle="Shown on PDFs, tax invoices, e-invoices and the client portal."
              actions={<StatusPill label="DET 1193921 · DUL CC5804" tone="gold" />}
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
                <div className="sm:col-span-2 lg:col-span-2">
                  <label className="block font-semibold mb-1">Registered Company Name (EN)</label>
                  <input
                    type="text"
                    value={strVal('company_name', BW_COMPANY_NAME)}
                    onChange={(e) => setField('company_name', e.target.value)}
                    className="w-full h-9 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Jurisdiction Country</label>
                  <input
                    type="text"
                    value={strVal('company_country', UAE_STANDARD_SETTINGS.company_country)}
                    onChange={(e) => setField('company_country', e.target.value)}
                    className="w-full h-9 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Emirate</label>
                  <select
                    value={strVal('company_emirate', UAE_STANDARD_SETTINGS.company_emirate)}
                    onChange={(e) => setField('company_emirate', e.target.value)}
                    className="w-full h-9 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                  >
                    {['Dubai', 'Abu Dhabi', 'Sharjah', 'Ajman', 'Ras Al Khaimah', 'Fujairah', 'Umm Al Quwain'].map((em) => (
                      <option key={em} value={em}>
                        {em}, UAE
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold mb-1">DET Trade Licence #</label>
                  <input
                    type="text"
                    value={strVal('company_trade_license', BW_DET_LICENCE)}
                    onChange={(e) => setField('company_trade_license', e.target.value)}
                    className="w-full h-9 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Dubai Unified Licence (DUL)</label>
                  <input
                    type="text"
                    value={strVal('company_dul', BW_DUL_NUMBER)}
                    onChange={(e) => setField('company_dul', e.target.value)}
                    className="w-full h-9 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">FTA 15-Digit VAT TRN</label>
                  <input
                    type="text"
                    value={strVal('company_trn')}
                    onChange={(e) => setField('company_trn', e.target.value)}
                    placeholder="100XXXXXXXXXXXX"
                    className="w-full h-9 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">MOHRE Establishment ID</label>
                  <input
                    type="text"
                    value={strVal('establishment_card_no')}
                    onChange={(e) => setField('establishment_card_no', e.target.value)}
                    placeholder="MOHRE Establishment Card No."
                    className="w-full h-9 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Corporate Domain</label>
                  <input
                    type="text"
                    value={strVal('gws_domain', 'betterwaymortgages.ae')}
                    onChange={(e) => setField('gws_domain', e.target.value)}
                    className="w-full h-9 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Base Currency</label>
                  <select
                    value={strVal('company_currency', UAE_STANDARD_SETTINGS.company_currency)}
                    onChange={(e) => {
                      setField('company_currency', e.target.value);
                      setField('base_currency', e.target.value);
                    }}
                    className="w-full h-9 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                  >
                    <option value="AED">AED — UAE Dirham</option>
                    <option value="USD">USD — US Dollar</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold mb-1">Official Timezone</label>
                  <select
                    value={strVal('company_timezone', UAE_STANDARD_SETTINGS.company_timezone)}
                    onChange={(e) => setField('company_timezone', e.target.value)}
                    className="w-full h-9 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                  >
                    <option value="Asia/Dubai">Asia/Dubai (UTC+4 GST)</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold mb-1">Standard Date Format</label>
                  <select
                    value={strVal('company_date_format', UAE_STANDARD_SETTINGS.company_date_format)}
                    onChange={(e) => setField('company_date_format', e.target.value)}
                    className="w-full h-9 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                  >
                    <option value="DD/MM/YYYY">DD/MM/YYYY (UAE Standard)</option>
                    <option value="YYYY-MM-DD">YYYY-MM-DD (ISO-8601)</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold mb-1">Fiscal Year</label>
                  <input
                    type="text"
                    value={strVal('company_fiscal_year', UAE_STANDARD_SETTINGS.company_fiscal_year)}
                    onChange={(e) => setField('company_fiscal_year', e.target.value)}
                    className="w-full h-9 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">HQ Telephone</label>
                  <input
                    type="text"
                    value={strVal('company_phone', BW_COMPANY_PHONE)}
                    onChange={(e) => setField('company_phone', e.target.value)}
                    className="w-full h-9 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Official Email</label>
                  <input
                    type="email"
                    value={strVal('company_email', BW_COMPANY_EMAIL)}
                    onChange={(e) => setField('company_email', e.target.value)}
                    className="w-full h-9 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                  />
                </div>
                <div className="sm:col-span-2 lg:col-span-3">
                  <label className="block font-semibold mb-1">Headquarters Street Address</label>
                  <input
                    type="text"
                    value={strVal('company_address', BW_COMPANY_ADDRESS)}
                    onChange={(e) => setField('company_address', e.target.value)}
                    className="w-full h-9 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                  />
                </div>
              </div>
            </SectionCard>
          )}

          {/* TAB 2: UAE DUTY TIMINGS & WORK WEEK */}
          {tab === 'duty' && (
            <div className="space-y-4">
              {/* Live Dubai Duty-Status Banner */}
              <SpotlightSurface className="rounded-2xl bg-[#070E1A] text-white border border-[#D7B158]/45 p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-1">
                    <div className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#D7B158]">
                      Live Dubai GST Duty Status ({dubaiNow.weekday}, {dubaiNow.dateStr} · {dubaiNow.hhmm} GST)
                    </div>
                    <div className="text-base font-extrabold">
                      {liveSchedule.label} — {liveSchedule.display}
                    </div>
                    <div className="text-xs text-white/75">
                      Standard Office Schedule: {UAE_OFFICE_HOURS_DISPLAY}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusPill
                      label={withinDuty ? 'HQ On Duty Now' : 'Off Duty Hours'}
                      tone={withinDuty ? 'emerald' : 'gold'}
                    />
                    <StatusPill label={`Expected ${liveSchedule.expectedHours}h`} tone="navy" />
                  </div>
                </div>
              </SpotlightSurface>

              <SectionCard
                title="Corporate Work Week & Shift Timings (Asia/Dubai)"
                subtitle="Applied to door check-ins, reception check-ins and field visits."
              >
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                  {/* Weekday Shift Card */}
                  <div className="p-4 rounded-2xl bg-[var(--bwos-surface-2,#F6F4EF)] dark:bg-white/[0.04] border border-[var(--bwos-border,rgba(7,14,26,0.12))] space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="font-bold text-sm">Monday – Friday Weekday Shift</div>
                      <StatusPill label="9 Hours" tone="emerald" />
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block font-semibold mb-1">Start Time (GST)</label>
                        <input
                          type="time"
                          value={strVal('duty_mon_fri_start', UAE_STANDARD_SETTINGS.duty_mon_fri_start)}
                          onChange={(e) => setField('duty_mon_fri_start', e.target.value)}
                          className="w-full h-9 px-3 rounded-xl font-mono bg-white dark:bg-[#0C1524] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold mb-1">End Time (GST)</label>
                        <input
                          type="time"
                          value={strVal('duty_mon_fri_end', UAE_STANDARD_SETTINGS.duty_mon_fri_end)}
                          onChange={(e) => setField('duty_mon_fri_end', e.target.value)}
                          className="w-full h-9 px-3 rounded-xl font-mono bg-white dark:bg-[#0C1524] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Highlighted Saturday Duty Card (10:00 AM – 4:00 PM) */}
                  <div
                    data-testid="saturday-duty-card"
                    className="p-4 rounded-2xl bg-[#EDF7F4] dark:bg-[#0E6954]/20 border-2 border-[#0E6954]/45 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="font-extrabold text-sm text-[#070E1A] dark:text-white">
                        Saturday Duty Timing (10:00 AM – 4:00 PM)
                      </div>
                      <StatusPill label="10:00–16:00 · 6h" tone="gold" />
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block font-semibold mb-1">Saturday Start (GST)</label>
                        <input
                          type="time"
                          value={strVal('duty_sat_start', UAE_STANDARD_SETTINGS.duty_sat_start)}
                          onChange={(e) => setField('duty_sat_start', e.target.value)}
                          className="w-full h-9 px-3 rounded-xl font-mono bg-white dark:bg-[#0C1524] border border-[#0E6954]/40"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold mb-1">Saturday End (GST)</label>
                        <input
                          type="time"
                          value={strVal('duty_sat_end', UAE_STANDARD_SETTINGS.duty_sat_end)}
                          onChange={(e) => setField('duty_sat_end', e.target.value)}
                          className="w-full h-9 px-3 rounded-xl font-mono bg-white dark:bg-[#0C1524] border border-[#0E6954]/40"
                        />
                      </div>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mt-4 text-xs">
                  <div>
                    <label className="block font-semibold mb-1">Corporate Work Week</label>
                    <input
                      type="text"
                      value={strVal('company_work_week', UAE_STANDARD_SETTINGS.company_work_week)}
                      onChange={(e) => setField('company_work_week', e.target.value)}
                      className="w-full h-9 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">Late Grace Period (Minutes)</label>
                    <input
                      type="number"
                      min={0}
                      max={120}
                      value={strVal('duty_grace_minutes', UAE_STANDARD_SETTINGS.duty_grace_minutes)}
                      onChange={(e) => setField('duty_grace_minutes', e.target.value)}
                      className="w-full h-9 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                    />
                  </div>
                  <div className="flex items-center justify-between p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.12))]">
                    <div>
                      <div className="font-bold">Sunday Weekly Off</div>
                      <div className="text-[11px] opacity-70">Closed every Sunday</div>
                    </div>
                    <input
                      type="checkbox"
                      checked={boolVal('duty_sun_off', true)}
                      onChange={(e) => setField('duty_sun_off', e.target.checked ? 'true' : 'false')}
                      className="w-4 h-4 accent-[#0E6954] cursor-pointer"
                    />
                  </div>
                  <div className="flex items-center justify-between p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.12))]">
                    <div>
                      <div className="font-bold">Ramadan Reduced Hours (-2h)</div>
                      <div className="text-[11px] opacity-70">UAE Labour Law Art. 17</div>
                    </div>
                    <input
                      type="checkbox"
                      checked={boolVal('duty_ramadan_active', false)}
                      onChange={(e) => setField('duty_ramadan_active', e.target.checked ? 'true' : 'false')}
                      className="w-4 h-4 accent-[#0E6954] cursor-pointer"
                    />
                  </div>
                </div>
              </SectionCard>
            </div>
          )}

          {/* TAB 3: UAE LABOUR LAW HR & PAYROLL */}
          {tab === 'hr' && (
            <div className="space-y-4">
              <SectionCard
                title="UAE Federal Decree-Law No. 33 of 2021 — HR & MOHRE WPS Policies"
                subtitle="Statutory leave entitlements, probation, end-of-service gratuity (EOSB), and Wages Protection System (.SIF) routing."
                actions={<StatusPill label="MOHRE Compliant" tone="emerald" />}
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
                  <div>
                    <label className="block font-semibold mb-1">Annual Leave Entitlement (Calendar Days)</label>
                    <input
                      type="number"
                      min={24}
                      max={60}
                      value={strVal('hr_annual_leave_days', UAE_STANDARD_SETTINGS.hr_annual_leave_days)}
                      onChange={(e) => setField('hr_annual_leave_days', e.target.value)}
                      className="w-full h-9 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">Probation Period Cap (Months)</label>
                    <input
                      type="number"
                      min={1}
                      max={6}
                      value={strVal('hr_probation_months', UAE_STANDARD_SETTINGS.hr_probation_months)}
                      onChange={(e) => setField('hr_probation_months', e.target.value)}
                      className="w-full h-9 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">Standard Notice Period (Days)</label>
                    <input
                      type="number"
                      min={30}
                      max={90}
                      value={strVal('hr_notice_period_days', UAE_STANDARD_SETTINGS.hr_notice_period_days)}
                      onChange={(e) => setField('hr_notice_period_days', e.target.value)}
                      className="w-full h-9 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                    />
                  </div>
                  <div className="sm:col-span-2 lg:col-span-3">
                    <label className="block font-semibold mb-1">UAE Sick Leave Policy (Art. 31)</label>
                    <input
                      type="text"
                      value={strVal('hr_sick_leave_policy', UAE_STANDARD_SETTINGS.hr_sick_leave_policy)}
                      onChange={(e) => setField('hr_sick_leave_policy', e.target.value)}
                      className="w-full h-9 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                    />
                  </div>
                  <div className="sm:col-span-2 lg:col-span-3">
                    <label className="block font-semibold mb-1">End-of-Service Gratuity / EOSB Formula (Art. 51)</label>
                    <input
                      type="text"
                      value={strVal('hr_eosb_formula', UAE_STANDARD_SETTINGS.hr_eosb_formula)}
                      onChange={(e) => setField('hr_eosb_formula', e.target.value)}
                      className="w-full h-9 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">MOHRE WPS Employer ID (13-Digit)</label>
                    <input
                      type="text"
                      value={strVal('wps_employer_id')}
                      onChange={(e) => setField('wps_employer_id', e.target.value)}
                      placeholder="e.g. 0000011939210"
                      className="w-full h-9 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block font-semibold mb-1">WPS Corporate Bank Routing Code (9-Digit)</label>
                    <input
                      type="text"
                      value={strVal('hr_wps_bank_routing', strVal('wps_bank_routing'))}
                      onChange={(e) => {
                        setField('hr_wps_bank_routing', e.target.value);
                        setField('wps_bank_routing', e.target.value);
                      }}
                      placeholder="e.g. 026100101 (UAE Central Bank WPS Agent Routing)"
                      className="w-full h-9 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                    />
                  </div>
                </div>
              </SectionCard>

              <SectionCard
                title={`UAE Official Public Holidays Reference (${UAE_PUBLIC_HOLIDAYS_REF.length})`}
                subtitle="Cabinet Resolution No. 27 of 2024 — Private & Public Sector Unified Holidays."
                actions={<CalendarDays className="w-4 h-4 text-[#0E6954]" />}
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                  {UAE_PUBLIC_HOLIDAYS_REF.map((h) => (
                    <div
                      key={h.id}
                      className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] dark:bg-white/[0.04] border border-[var(--bwos-border,rgba(7,14,26,0.1))] space-y-1"
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-bold">{h.name}</span>
                        <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[#0E6954]/12 text-[#0E6954]">
                          {h.durationDays}
                        </span>
                      </div>
                      <div className="font-mono text-[11px] font-semibold text-[#8A6518] dark:text-[#ecd9a2]">
                        {h.timing}
                      </div>
                      <div className="text-[10px] opacity-70">{h.calendarType} · {h.authorityNote}</div>
                    </div>
                  ))}
                </div>
              </SectionCard>
            </div>
          )}

          {/* TAB 4: UAE TAX (VAT 5% / PINT-AE) & CBUAE GOVERNANCE */}
          {tab === 'tax_cbuae' && (
            <div className="space-y-4">
              <SectionCard
                title="VAT, e-invoicing and corporate tax"
                subtitle="The company's VAT rate, how often it files, its corporate tax number and which e-invoicing dates apply."
                actions={<StatusPill label="FTA VAT 5%" tone="gold" />}
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
                  <div>
                    <label className="block font-semibold mb-1">Standard UAE VAT Rate (%)</label>
                    <input
                      type="text"
                      value={strVal('company_vat_rate', UAE_STANDARD_SETTINGS.company_vat_rate)}
                      onChange={(e) => setField('company_vat_rate', e.target.value)}
                      className="w-full h-9 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">FTA VAT Filing Schedule</label>
                    <input
                      type="text"
                      value={strVal('company_vat_filing', UAE_STANDARD_SETTINGS.company_vat_filing)}
                      onChange={(e) => setField('company_vat_filing', e.target.value)}
                      className="w-full h-9 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">UAE Corporate Tax TRN (9% Regime)</label>
                    <input
                      type="text"
                      value={strVal('ct_trn')}
                      onChange={(e) => setField('ct_trn', e.target.value)}
                      placeholder="Corporate Tax Registration Number"
                      className="w-full h-9 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                    />
                  </div>
                  <div className="sm:col-span-2 lg:col-span-3 flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.12))]">
                    <div>
                      <div className="font-bold">Yearly revenue is AED 50 million or more</div>
                      <div className="text-[11px] opacity-75">
                        Tick this only if it is true. It sets which e-invoicing dates the company must meet.
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      aria-label="Yearly revenue is AED 50 million or more"
                      checked={boolVal('einv_revenue_over_50m', false)}
                      onChange={(e) => setField('einv_revenue_over_50m', e.target.checked)}
                      className="w-4 h-4 accent-[#0E6954] cursor-pointer"
                    />
                  </div>
                </div>
              </SectionCard>

              <SectionCard
                title="Central Bank limits, privacy and Owner approvals"
                subtitle="Rules the system applies everywhere by itself."
                actions={<Scale className="w-4 h-4 text-[#0E6954]" />}
              >
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                  <div className="p-4 rounded-2xl bg-[#070E1A] text-white border border-[#D7B158]/40 space-y-1">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-[#D7B158]">Central Bank lending rules</div>
                    <div className="text-lg font-extrabold">50% Max DBR · 5% CC Rule</div>
                    <div className="text-[11px] opacity-80">
                      80%/85% LTV bands (&lt;=AED 5M), 5% credit card limit liability stress &amp; +2% stress test enforced.
                    </div>
                  </div>
                  <div className="p-4 rounded-2xl bg-[#EDF7F4] border border-[#C5E4DA] space-y-1">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-[#0E6954]">UAE data protection law</div>
                    <div className="text-lg font-extrabold text-[#070E1A]">Decree-Law No. 45 / 2021</div>
                    <div className="text-[11px] text-[#516075]">
                      Client details are stored encrypted, every look at a hidden number is recorded, and the AI helper never receives personal numbers.
                    </div>
                  </div>
                  <div className="p-4 rounded-2xl bg-[#FAF9F6] border border-[#DEDAD0] space-y-1">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-[#8A6518]">Both Co-Owners approve</div>
                    <div className="text-lg font-extrabold text-[#070E1A]">Two approvals</div>
                    <div className="text-[11px] text-[#516075]">
                      Permanent deletions, company seal approvals, Changes to records &amp; capital withdrawals require Co-Owner clearance.
                    </div>
                  </div>
                </div>
              </SectionCard>
            </div>
          )}
        </>
      )}
    </div>
  );
}

export const SettingsPage = AdminSettingsPage;

export function AdminAuditPage() {
  const { entities } = useMeta();
  const [rows, setRows] = useState<Array<Record<string, unknown>>>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiGet<{ events?: Array<Record<string, unknown>> }>('/api/admin/audit?limit=1000');
      setRows(Array.isArray(res?.events) ? res.events : []);
    } catch {
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);
  const paged = usePaged(rows);

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Settings"
        title="Change History"
        actions={
          <ActionButton variant="secondary" size="sm" icon={<RefreshCw className="w-3.5 h-3.5" />} onClick={load}>
            Refresh
          </ActionButton>
        }
      />
      <SectionCard title={`Latest changes (${rows.length})`} subtitle="Who changed what, and when. Nobody can edit or delete this list.">
        {loading ? (
          <SkeletonRows rows={6} />
        ) : (
          <>
            <div className="space-y-2 max-h-[65vh] overflow-y-auto text-xs">
              {paged.rows.map((r, i) => (
                <div key={String(r.id || i)} className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex flex-wrap justify-between gap-2">
                  <div>
                    <span className="font-bold text-[#0E6954] mr-2">{String(r.action || 'EVENT')}</span>
                    <span className="font-mono text-[11px] opacity-75 mr-2">{entities[String(r.entity)]?.label || String(r.entity || '').replace(/_/g, ' ')}</span>
                    <span>{String(r.user_name || r.actor_email || 'System')}</span>
                    {r.record_label ? <span className="opacity-75 ml-2">— {String(r.record_label)}</span> : null}
                  </div>
                  <span className="font-mono text-[11px] opacity-70">{fmtDateTime(r.at)}</span>
                </div>
              ))}
            </div>
            {paged.pager}
          </>
        )}
      </SectionCard>
    </div>
  );
}

export function AdminBackupPage() {
  const toast = useToast();
  const [meta, setMeta] = useState<Record<string, unknown> | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await apiGet<Record<string, unknown>>('/api/admin/backup');
      setMeta(res);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function triggerBackup() {
    setBusy(true);
    try {
      const fname = String(meta?.filename || `Betterway-Snapshot-${new Date().toISOString().slice(0, 10)}.xlsx`);
      await downloadAuthPostFile('/api/admin/backup', {}, fname);
      toast.success('Excel backup downloaded');
      load();
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Settings"
        title="Backups & Excel Export"
        actions={
          <div className="flex items-center gap-2">
            <ActionButton
              variant="secondary"
              size="sm"
              icon={<Download className="w-3.5 h-3.5" />}
              onClick={() => downloadAuthFile('/api/utilities/master-backup-excel', 'Betterway-Master-Backup.xlsx')}
            >
              Download everything in Excel
            </ActionButton>
            <ActionButton variant="primary" size="sm" loading={busy} icon={<Database className="w-3.5 h-3.5" />} onClick={triggerBackup}>
              Make a backup and download
            </ActionButton>
          </div>
        }
      />

      <NoticePanel
        tone="info"
        title="About backups"
        message="Each backup is checked when it is made and comes with an Excel copy. Keep a copy outside the office too."
      />

      {meta && (
        <NoticePanel
          tone={meta.lastNightlyBackupAt ? 'success' : 'warn'}
          title="Nightly backup"
          message={
            meta.lastNightlyBackupAt
              ? `Last saved ${fmtDateTime(String(meta.lastNightlyBackupAt))}. The system saves a new copy every night after midnight.`
              : meta.nightlyBackupReady
                ? 'No nightly copy has been saved yet. The system tries every hour until the first one is saved.'
                : 'No nightly copy can be saved, because no private file storage is connected. Please ask IT.'
          }
        />
      )}

      <SectionCard title="Live Snapshot Summary" actions={<ShieldCheck className="w-4 h-4 text-[#0E6954]" />}>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)]">
            <div className="opacity-70">Latest Workbook</div>
            <div className="font-mono font-bold mt-0.5 truncate">{String(meta?.filename || 'Ready')}</div>
          </div>
          {meta &&
            Object.entries(meta)
              .filter(([k, v]) => typeof v === 'number' && !['ok'].includes(k))
              .slice(0, 7)
              .map(([k, v]) => (
                <div key={k} className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)]">
                  <div className="opacity-70 capitalize">{k.replace(/_/g, ' ')}</div>
                  <div className="font-mono font-bold mt-0.5">{String(v)}</div>
                </div>
              ))}
        </div>
      </SectionCard>
    </div>
  );
}
