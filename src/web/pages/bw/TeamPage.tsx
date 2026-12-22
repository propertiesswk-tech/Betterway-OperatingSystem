import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Award,
  BadgeCheck,
  BookOpen,
  Briefcase,
  Calculator,
  CalendarClock,
  CheckCircle2,
  CreditCard,
  Download,
  ExternalLink,
  FolderLock,
  KeyRound,
  Laptop,
  Printer,
  Search,
  ShieldCheck,
  UserCheck,
  Users,
} from 'lucide-react';
import { BW_DET_LICENCE, BW_DUL_NUMBER } from '@shared/corporate-footer';
import { apiGet, apiPost, downloadAuthFile } from '../../lib/api';
import { fmtMoney } from '../../lib/format';
import { useMeta } from '../../lib/meta';
import { StaffPhoto } from '../../components/ui/staff-photo';
import { OwnerStaffManager } from '../../components/admin/OwnerStaffManager';
import {
  AnimatedTabRail,
  CorporateActionButton,
  CorporatePageTransition,
  SpotlightSurface,
} from '../../components/motion/CorporatePrimitives21';
import { MetricTile, StatusPill } from '../../components/os/UiKit';
import { DocumentPreviewStudio, type StudioDocumentPayload } from '../../components/studio/DocumentPreviewStudio';
import { PageHeader, SectionCard, StatusBadge } from '../../ui/kit';
import { useLiveReload } from '../../lib/live';

interface StaffCaseSummary {
  id: number;
  ref: string;
  clientName: string;
  bankName: string;
  loanAmountAed: number;
  stage: string;
}

interface StaffDossier {
  id: number;
  empCode: string;
  name: string;
  nameAr: string;
  email: string;
  phone: string;
  role: string;
  tier: string;
  designation: string;
  department: string;
  joinDate: string;
  seatLabel: string;
  digitalCardSlug: string;
  emiratesIdNo: string;
  emiratesIdExpiry: string;
  visaNumber: string;
  visaExpiry: string;
  reraDetLicenceNo: string;
  reraDetExpiry: string;
  molPersonId: string;
  basicSalaryAed: number;
  housingAllowanceAed: number;
  transportAllowanceAed: number;
  commissionSplitPct: number;
  monthlyTargetAed: number;
  iban: string;
  activeCasesCount: number;
  disbursedVolumeAed: number;
  totalPipelineAed: number;
  activeCases: StaffCaseSummary[];
  attendanceDays: number;
  fieldVisitsCount: number;
  annualLeaveQuotaDays: number;
  annualLeaveTakenDays: number;
  sickLeaveTakenDays: number;
  warningsCount: number;
  devices: Array<{ item: string; tag: string; status: string }>;
  complianceItems: Array<{ label: string; done: boolean }>;
}

type DossierTab = 'identity' | 'immigration' | 'comp' | 'performance' | 'attendance' | 'assets' | 'compliance';

function daysUntil(dateStr: string): number {
  const ms = Date.parse(dateStr);
  if (!Number.isFinite(ms)) return 999;
  return Math.ceil((ms - Date.now()) / 86_400_000);
}

function expiryTone(days: number): 'red' | 'gold' | 'emerald' {
  if (days <= 30) return 'red';
  if (days <= 90) return 'gold';
  return 'emerald';
}

export function TeamPage() {
  const { isOwner } = useMeta();
  const [dossiers, setDossiers] = useState<StaffDossier[]>([]);
  const [wpsEmployees, setWpsEmployees] = useState<Array<Record<string, unknown>>>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [dossierTab, setDossierTab] = useState<DossierTab>('identity');
  const [showAccountsManager, setShowAccountsManager] = useState(false);
  const [searchQ, setSearchQ] = useState('');
  const [studioDoc, setStudioDoc] = useState<StudioDocumentPayload | null>(null);

  const [basicSalary, setBasicSalary] = useState('15000');
  const [yearsService, setYearsService] = useState('4');
  const [eosbResult, setEosbResult] = useState<number | null>(null);

  const loadDossiers = () => {
    Promise.all([
      apiGet<{ dossiers?: StaffDossier[] }>('/api/team/dossiers').catch(() => null),
      apiGet<{ employees?: Array<Record<string, unknown>> }>('/api/hr/wps').catch(() => null),
    ]).then(([d, w]) => {
      if (d?.dossiers) {
        setDossiers(d.dossiers);
        if (d.dossiers[0] && !selectedId) setSelectedId(d.dossiers[0].id);
      }
      if (w?.employees) setWpsEmployees(w.employees);
    });
  };

  useEffect(() => {
    loadDossiers();
  }, []);
  useLiveReload(loadDossiers, ['hr', 'users', 'attendance']);

  const filtered = useMemo(() => {
    const q = searchQ.trim().toLowerCase();
    if (!q) return dossiers;
    return dossiers.filter((d) =>
      [d.name, d.empCode, d.email, d.designation, d.department, d.role].join(' ').toLowerCase().includes(q),
    );
  }, [dossiers, searchQ]);

  const active = useMemo(() => {
    return dossiers.find((d) => d.id === selectedId) || dossiers[0] || null;
  }, [dossiers, selectedId]);

  async function calcEosb(e: React.FormEvent) {
    e.preventDefault();
    try {
      const res = await apiPost<{ gratuityAed?: number }>('/api/hr/eosb', {
        basicSalaryAed: Number(basicSalary) || 0,
        yearsOfService: Number(yearsService) || 0,
      });
      setEosbResult(res?.gratuityAed ?? 0);
    } catch {
      const yrs = Number(yearsService) || 0;
      const sal = Number(basicSalary) || 0;
      const days = yrs <= 5 ? yrs * 21 : 5 * 21 + (yrs - 5) * 30;
      setEosbResult(Math.round((sal / 30) * days));
    }
  }

  function printStaffDossier(staff: StaffDossier) {
    const grossSalary = staff.basicSalaryAed + staff.housingAllowanceAed + staff.transportAllowanceAed;
    const leaveRemaining = Math.max(0, staff.annualLeaveQuotaDays - staff.annualLeaveTakenDays);
    setStudioDoc({
      title: `360° Staff HR Dossier — ${staff.name}`,
      docCategory: 'DIFC & MOHRE People Operations',
      referenceCode: `BW-HR-${staff.empCode}`,
      issueDate: new Date().toISOString().slice(0, 10),
      clientName: `${staff.name} (${staff.designation})`,
      advisorName: 'Betterway HR & People Operations',
      advisorTitle: `Betterway Mortgage Broker L.L.C · DET ${BW_DET_LICENCE} · DUL ${BW_DUL_NUMBER}`,
      executiveSummary: `Confidential 360° UAE HR, MOHRE Immigration, Compensation, Active BW-REF Pipeline, Attendance & Compliance Dossier for ${staff.name} (${staff.empCode}).`,
      metrics: [
        { label: 'Gross Monthly Package', value: grossSalary > 0 ? fmtMoney(grossSalary) : 'Partner Draw' },
        { label: 'Commission Split', value: `${staff.commissionSplitPct}% / ${100 - staff.commissionSplitPct}%` },
        { label: 'Active BW-REF Cases', value: String(staff.activeCasesCount) },
        { label: 'Annual Leave Balance', value: `${leaveRemaining} / ${staff.annualLeaveQuotaDays} Days` },
      ],
      sections: [
        {
          id: 'hr_identity',
          title: '1. Profile & Corporate Identity',
          type: 'kv',
          kv: [
            { label: 'Employee Code', value: staff.empCode },
            { label: 'Full Name (EN / AR)', value: `${staff.name}${staff.nameAr ? ` · ${staff.nameAr}` : ''}` },
            { label: 'Role & Designation', value: `${staff.designation} (${staff.role})` },
            { label: 'Department & Seat', value: `${staff.department} · ${staff.seatLabel}` },
            { label: 'Corporate Email & Phone', value: `${staff.email} · ${staff.phone}` },
            { label: 'Joining Date', value: staff.joinDate },
          ],
        },
        {
          id: 'hr_immigration',
          title: '2. UAE Emirates ID, Residence Visa & RERA/DET Validity',
          type: 'table',
          headers: ['Document', 'Reference No.', 'Expiry Date', 'Days Remaining'],
          rows: [
            ['Emirates ID', staff.emiratesIdNo, staff.emiratesIdExpiry, `${daysUntil(staff.emiratesIdExpiry)} days`],
            ['UAE Residence Visa', staff.visaNumber, staff.visaExpiry, `${daysUntil(staff.visaExpiry)} days`],
            ['DET / RERA Brokerage Licence', staff.reraDetLicenceNo, staff.reraDetExpiry, `${daysUntil(staff.reraDetExpiry)} days`],
            ['MOHRE Labour / MOL Person ID', staff.molPersonId, 'Active WPS', 'Compliant'],
          ],
        },
        {
          id: 'hr_comp',
          title: '3. Compensation, Base Salary & Commission Split Terms',
          type: 'kv',
          kv: [
            { label: 'Basic Salary', value: fmtMoney(staff.basicSalaryAed) },
            { label: 'Housing Allowance', value: fmtMoney(staff.housingAllowanceAed) },
            { label: 'Transport Allowance', value: fmtMoney(staff.transportAllowanceAed) },
            { label: 'Commission Split Terms', value: `${staff.commissionSplitPct}% Advisor / ${100 - staff.commissionSplitPct}% Brokerage (Net of Bank Clawback)` },
            { label: 'Monthly Volume Target', value: fmtMoney(staff.monthlyTargetAed) },
          ],
        },
        {
          id: 'hr_pipeline',
          title: '4. Assigned BW-REF Deals Pipeline & Disbursed Volume',
          type: 'kv',
          kv: [
            { label: 'Active Assigned BW-REF Cases', value: String(staff.activeCasesCount) },
            { label: 'Total Assigned Pipeline Volume', value: fmtMoney(staff.totalPipelineAed) },
            { label: 'Disbursed Volume', value: fmtMoney(staff.disbursedVolumeAed) },
            { label: 'Hikvision Punches & Field Visits', value: `${staff.attendanceDays} Office Punches · ${staff.fieldVisitsCount} GPS Field Visits` },
          ],
        },
        {
          id: 'hr_assets_compliance',
          title: '5. Corporate Assets & Compliance Checklist',
          type: 'bullets',
          bullets: [
            ...staff.devices.map((dv) => `Asset: ${dv.item} (${dv.tag}) — ${dv.status}`),
            ...staff.complianceItems.map((ci) => `[${ci.done ? 'VERIFIED' : 'PENDING'}] ${ci.label}`),
          ],
        },
      ],
    });
  }

  const totalActiveCases = dossiers.reduce((s, d) => s + d.activeCasesCount, 0);
  const totalDisbursed = dossiers.reduce((s, d) => s + d.disbursedVolumeAed, 0);

  return (
    <CorporatePageTransition className="space-y-5">
      <PageHeader
        eyebrow="DIFC & MOHRE People Operations"
        title="Betterway Team Directory & 7-Tab 360° Staff HR Dossiers"
        subtitle="Full 360° employee dossiers (Identity, Emirates ID/Visa/DET expiry, 50/50 Commission Split, Active BW-REF Pipeline, Hikvision Attendance, Assets & NDA), MOHRE WPS (.SIF) & EOSB."
        actions={
          <div className="flex flex-wrap gap-2">
            {isOwner && (
              <CorporateActionButton
                variant={showAccountsManager ? 'secondary' : 'primary'}
                size="sm"
                icon={<KeyRound className="w-3.5 h-3.5" />}
                onClick={() => setShowAccountsManager((v) => !v)}
              >
                {showAccountsManager ? 'Hide Accounts Manager' : 'Manage Accounts & Passwords'}
              </CorporateActionButton>
            )}
            {active && (
              <CorporateActionButton
                variant="gold"
                size="sm"
                icon={<Printer className="w-3.5 h-3.5" />}
                onClick={() => printStaffDossier(active)}
              >
                Print 360° HR Dossier
              </CorporateActionButton>
            )}
            <Link to={active ? `/onboarding-kits?userId=${active.id}` : '/onboarding-kits'}>
              <CorporateActionButton
                variant="primary"
                size="sm"
                icon={<BookOpen className="w-3.5 h-3.5" />}
              >
                Open Onboarding &amp; Digital Kit →
              </CorporateActionButton>
            </Link>
            <Link to={active ? `/company-vault?tab=staff&staffId=${active.id}` : '/company-vault?tab=staff'}>
              <CorporateActionButton
                variant="obsidian"
                size="sm"
                icon={<FolderLock className="w-3.5 h-3.5" />}
              >
                Open Staff Document Vault →
              </CorporateActionButton>
            </Link>
            <CorporateActionButton
              variant="secondary"
              size="sm"
              icon={<Download className="w-3.5 h-3.5" />}
              onClick={() => downloadAuthFile('/api/hr/wps/sif', 'betterway-wps.sif')}
            >
              Download MOHRE WPS (.SIF)
            </CorporateActionButton>
          </div>
        }
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <MetricTile label="Active Betterway Staff" value={dossiers.length} hint="7 Corporate RBAC Tiers" tone="navy" />
        <MetricTile label="WPS Registered Payroll" value={wpsEmployees.length} hint="MOHRE .SIF compliant" tone="emerald" />
        <MetricTile label="Assigned BW-REF Cases" value={totalActiveCases} hint="Across active advisors" tone="gold" />
        <MetricTile label="Disbursed Loan Volume" value={fmtMoney(totalDisbursed)} hint="Verified closed deals" tone="default" />
      </div>

      {isOwner && showAccountsManager && <OwnerStaffManager onChanged={loadDossiers} />}

      {/* Staff Selector Grid + 7-Tab 360° HR Dossier View */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-4 space-y-3">
          <SectionCard
            title={`Staff Roster (${filtered.length})`}
            actions={<Users className="w-4 h-4 text-[#0E6954]" />}
          >
            <div className="relative mb-3">
              <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 opacity-50" />
              <input
                type="search"
                value={searchQ}
                onChange={(e) => setSearchQ(e.target.value)}
                placeholder="Search name, BW code, role…"
                className="w-full h-9 pl-8 pr-3 rounded-xl text-xs bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
              />
            </div>
            <div className="space-y-2 max-h-[540px] overflow-y-auto pr-1">
              {filtered.map((m) => {
                const isSelected = active?.id === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setSelectedId(m.id)}
                    className={`w-full text-left p-3 rounded-2xl border flex items-center gap-3 cursor-pointer transition-all ${
                      isSelected
                        ? 'border-[#0E6954] bg-[#0E6954]/10 shadow-sm'
                        : 'border-[var(--bwos-border,rgba(7,14,26,0.08))] bg-[var(--bwos-surface-2,#F6F4EF)] hover:border-[#0E6954]/40'
                    }`}
                  >
                    <StaffPhoto name={m.name} email={m.email} size={42} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-bold text-xs truncate">{m.name}</span>
                        <span className="font-mono text-[10px] font-bold text-[#0E6954]">{m.empCode}</span>
                      </div>
                      <div className="text-[11px] opacity-75 truncate">{m.designation}</div>
                      <div className="mt-1 flex items-center gap-1.5">
                        <StatusPill label={m.role} tone={m.role === 'OWNER' ? 'gold' : 'emerald'} />
                        <span className="text-[10px] font-mono opacity-70">{m.activeCasesCount} cases</span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </SectionCard>
        </div>

        <div className="lg:col-span-8">
          {active ? (
            <SpotlightSurface className="rounded-2xl border border-[var(--bwos-border,rgba(7,14,26,0.1))] bg-[var(--bwos-surface,#FFFFFF)] p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[var(--bwos-border,rgba(7,14,26,0.08))]">
                <div className="flex items-center gap-3 min-w-0">
                  <StaffPhoto name={active.name} email={active.email} size={56} />
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-base font-bold truncate">{active.name}</h2>
                      <StatusPill label={active.empCode} tone="navy" />
                      <StatusPill label={active.tier} tone="gold" />
                    </div>
                    <div className="text-xs text-[var(--bwos-muted,#516075)] truncate">
                      {active.designation} · {active.department} · {active.email}
                    </div>
                  </div>
                </div>
                <CorporateActionButton
                  variant="gold"
                  size="sm"
                  icon={<Printer className="w-3.5 h-3.5" />}
                  onClick={() => printStaffDossier(active)}
                >
                  Printable 360° Dossier
                </CorporateActionButton>
              </div>

              <AnimatedTabRail
                layoutIdPrefix="hr-360-tabs"
                value={dossierTab}
                onChange={setDossierTab}
                tabs={[
                  { id: 'identity', label: '1. Identity', icon: <UserCheck className="w-3.5 h-3.5" /> },
                  { id: 'immigration', label: '2. EID / Visa / DET', icon: <BadgeCheck className="w-3.5 h-3.5" /> },
                  { id: 'comp', label: '3. Comp & 50/50', icon: <CreditCard className="w-3.5 h-3.5" /> },
                  { id: 'performance', label: '4. BW-REF Pipeline', icon: <Briefcase className="w-3.5 h-3.5" />, count: active.activeCasesCount },
                  { id: 'attendance', label: '5. Attendance & Leave', icon: <CalendarClock className="w-3.5 h-3.5" /> },
                  { id: 'assets', label: '6. Assets & Card', icon: <Laptop className="w-3.5 h-3.5" /> },
                  { id: 'compliance', label: '7. NDA & Onboarding', icon: <ShieldCheck className="w-3.5 h-3.5" /> },
                ]}
              />

              {/* Tab 1: Profile & Corporate Identity */}
              {dossierTab === 'identity' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)]">
                    <div className="text-[10.5px] opacity-65">Corporate Role & Access Tier</div>
                    <div className="font-bold mt-0.5">{active.role} · {active.tier}</div>
                  </div>
                  <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)]">
                    <div className="text-[10.5px] opacity-65">HQ Desk / Seat Assignment</div>
                    <div className="font-bold mt-0.5">{active.seatLabel}</div>
                  </div>
                  <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)]">
                    <div className="text-[10.5px] opacity-65">Corporate Email</div>
                    <div className="font-mono font-bold mt-0.5 break-all">{active.email}</div>
                  </div>
                  <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)]">
                    <div className="text-[10.5px] opacity-65">Direct UAE Mobile / WhatsApp</div>
                    <div className="font-mono font-bold mt-0.5">{active.phone}</div>
                  </div>
                  <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)]">
                    <div className="text-[10.5px] opacity-65">Joining Date</div>
                    <div className="font-mono font-bold mt-0.5">{active.joinDate}</div>
                  </div>
                  <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)]">
                    <div className="text-[10.5px] opacity-65">Arabic Legal Display Name</div>
                    <div className="font-bold mt-0.5">{active.nameAr || '—'}</div>
                  </div>
                </div>
              )}

              {/* Tab 2: Employment, Emirates ID, Visa & RERA/DET Licence Validity */}
              {dossierTab === 'immigration' && (
                <div className="space-y-2.5 text-xs">
                  {[
                    { title: 'UAE Emirates ID', refNo: active.emiratesIdNo, exp: active.emiratesIdExpiry },
                    { title: 'UAE Residence Visa', refNo: active.visaNumber, exp: active.visaExpiry },
                    { title: 'RERA / DET Brokerage Licence', refNo: active.reraDetLicenceNo, exp: active.reraDetExpiry },
                  ].map((doc) => {
                    const rem = daysUntil(doc.exp);
                    return (
                      <div key={doc.title} className="p-3.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="font-bold">{doc.title}</div>
                          <div className="font-mono text-[11px] opacity-75">Ref: {doc.refNo} • Valid Until: {doc.exp}</div>
                        </div>
                        <StatusPill label={rem > 0 ? `${rem} days remaining` : 'Expired'} tone={expiryTone(rem)} />
                      </div>
                    );
                  })}
                  <div className="p-3.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="font-bold">MOHRE Labour Person ID</div>
                      <div className="font-mono text-[11px] opacity-75">{active.molPersonId}</div>
                    </div>
                    <StatusPill label="MOHRE WPS Active" tone="emerald" />
                  </div>
                </div>
              )}

              {/* Tab 3: Compensation, Base Salary & 50/50 Commission Split Terms */}
              {dossierTab === 'comp' && (
                <div className="space-y-3 text-xs">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)]">
                      <div className="text-[10.5px] opacity-65">Basic Salary</div>
                      <div className="font-mono font-bold text-sm mt-0.5">{fmtMoney(active.basicSalaryAed)}</div>
                    </div>
                    <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)]">
                      <div className="text-[10.5px] opacity-65">Housing Allowance</div>
                      <div className="font-mono font-bold text-sm mt-0.5">{fmtMoney(active.housingAllowanceAed)}</div>
                    </div>
                    <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)]">
                      <div className="text-[10.5px] opacity-65">Transport Allowance</div>
                      <div className="font-mono font-bold text-sm mt-0.5">{fmtMoney(active.transportAllowanceAed)}</div>
                    </div>
                    <div className="p-3 rounded-xl bg-[#0E6954]/10 border border-[#0E6954]/25">
                      <div className="text-[10.5px] text-[#0E6954] font-semibold">Gross Monthly</div>
                      <div className="font-mono font-bold text-sm text-[#0E6954] mt-0.5">
                        {fmtMoney(active.basicSalaryAed + active.housingAllowanceAed + active.transportAllowanceAed)}
                      </div>
                    </div>
                  </div>
                  <div className="p-3.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="font-bold">Commission Split Schedule</div>
                      <div className="text-[11px] opacity-75">
                        {active.commissionSplitPct}% Advisor / {100 - active.commissionSplitPct}% Betterway Brokerage · Monthly Target: {fmtMoney(active.monthlyTargetAed)}
                      </div>
                    </div>
                    <StatusPill label={`${active.commissionSplitPct}/${100 - active.commissionSplitPct} Split`} tone="gold" />
                  </div>
                </div>
              )}

              {/* Tab 4: Performance & Assigned Deals Pipeline */}
              {dossierTab === 'performance' && (
                <div className="space-y-3 text-xs">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)]">
                      <div className="text-[10.5px] opacity-65">Active BW-REF Cases</div>
                      <div className="font-mono font-bold text-lg text-[#0E6954]">{active.activeCasesCount}</div>
                    </div>
                    <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)]">
                      <div className="text-[10.5px] opacity-65">Assigned Pipeline Volume</div>
                      <div className="font-mono font-bold text-lg">{fmtMoney(active.totalPipelineAed)}</div>
                    </div>
                    <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)]">
                      <div className="text-[10.5px] opacity-65">Disbursed Volume</div>
                      <div className="font-mono font-bold text-lg text-[#8F6B17] dark:text-[#D7B158]">{fmtMoney(active.disbursedVolumeAed)}</div>
                    </div>
                  </div>
                  {active.activeCases.length === 0 ? (
                    <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] text-[var(--bwos-muted,#516075)]">
                      No active BW-REF mortgage cases assigned to this staff member yet.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {active.activeCases.map((c) => (
                        <div key={c.id} className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <div className="font-bold">
                              <span className="font-mono text-[#0E6954] mr-2">{c.ref}</span>
                              {c.clientName}
                            </div>
                            <div className="text-[11px] opacity-75">
                              {c.bankName} · {fmtMoney(c.loanAmountAed)}
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            <StatusBadge status={c.stage} />
                            <Link to={`/coordinator?ref=${encodeURIComponent(c.ref)}`} className="text-[#0E6954] font-bold hover:underline">
                              Open →
                            </Link>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Tab 5: Attendance, Hikvision Punch Summary & Leave Balance Ledger */}
              {dossierTab === 'attendance' && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                  <div className="p-3.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)]">
                    <div className="text-[10.5px] opacity-65">Hikvision Punches</div>
                    <div className="font-mono font-bold text-lg text-[#0E6954]">{active.attendanceDays}</div>
                    <div className="text-[10px] opacity-70">Oud Metha Biometric</div>
                  </div>
                  <div className="p-3.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)]">
                    <div className="text-[10.5px] opacity-65">GPS Field Visits</div>
                    <div className="font-mono font-bold text-lg">{active.fieldVisitsCount}</div>
                    <div className="text-[10px] opacity-70">Geo-verified logs</div>
                  </div>
                  <div className="p-3.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)]">
                    <div className="text-[10.5px] opacity-65">Annual Leave Remaining</div>
                    <div className="font-mono font-bold text-lg text-[#0E6954]">
                      {Math.max(0, active.annualLeaveQuotaDays - active.annualLeaveTakenDays)} / {active.annualLeaveQuotaDays}d
                    </div>
                    <div className="text-[10px] opacity-70">{active.annualLeaveTakenDays} days taken</div>
                  </div>
                  <div className="p-3.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)]">
                    <div className="text-[10.5px] opacity-65">Sick Leave / Warnings</div>
                    <div className="font-mono font-bold text-lg">
                      {active.sickLeaveTakenDays}d / {active.warningsCount}
                    </div>
                    <div className="text-[10px] opacity-70">HR Ledger</div>
                  </div>
                </div>
              )}

              {/* Tab 6: Corporate Assets, Device Inventory & Digital Card Link */}
              {dossierTab === 'assets' && (
                <div className="space-y-3 text-xs">
                  <div className="p-3.5 rounded-xl bg-[#0E6954]/10 border border-[#0E6954]/25 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="font-bold text-[#0E6954]">Public Digital Business Card & vCard</div>
                      <div className="font-mono text-[11px] opacity-80">/card/{active.digitalCardSlug}</div>
                    </div>
                    <Link
                      to={`/card/${encodeURIComponent(active.digitalCardSlug)}`}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#0E6954] text-white font-bold"
                    >
                      Open Digital Card <ExternalLink className="w-3.5 h-3.5" />
                    </Link>
                  </div>
                  <div className="space-y-2">
                    {active.devices.map((dev) => (
                      <div key={dev.tag} className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex items-center justify-between gap-2">
                        <div>
                          <div className="font-bold">{dev.item}</div>
                          <div className="font-mono text-[11px] opacity-70">Asset Tag: {dev.tag}</div>
                        </div>
                        <StatusPill label={dev.status} tone="emerald" />
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Tab 7: Compliance, NDA & Onboarding Checklist */}
              {dossierTab === 'compliance' && (
                <div className="space-y-2 text-xs">
                  {active.complianceItems.map((item) => (
                    <div key={item.label} className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex items-center justify-between gap-2">
                      <span className="flex items-center gap-2 font-medium">
                        <CheckCircle2 className="w-4 h-4 text-[#0E6954] shrink-0" />
                        {item.label}
                      </span>
                      <StatusPill label={item.done ? 'Verified' : 'Pending'} tone={item.done ? 'emerald' : 'gold'} />
                    </div>
                  ))}
                </div>
              )}
            </SpotlightSurface>
          ) : (
            <SectionCard title="360° Staff HR Dossier">
              <div className="text-xs text-[var(--bwos-muted,#516075)] py-6">Loading staff HR dossiers…</div>
            </SectionCard>
          )}
        </div>
      </div>

      {/* WPS Payroll Table */}
      <SectionCard title={`MOHRE Wage Protection System (WPS) Roster (${wpsEmployees.length})`} actions={<Award className="w-4 h-4 text-[#D7B158]" />}>
        {wpsEmployees.length === 0 ? (
          <div className="text-xs text-[var(--bwos-muted,#516075)] py-4">No active WPS employee records loaded or visible to current role.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--bwos-border,rgba(7,14,26,0.1))] text-[var(--bwos-muted,#516075)]">
                  <th className="py-2 pr-3">Emp No</th>
                  <th className="py-2 pr-3">Name</th>
                  <th className="py-2 pr-3">Designation</th>
                  <th className="py-2 pr-3">MOL ID</th>
                  <th className="py-2 pr-3">Basic (AED)</th>
                  <th className="py-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--bwos-border,rgba(7,14,26,0.06))]">
                {wpsEmployees.map((emp) => (
                  <tr key={String(emp.id)}>
                    <td className="py-2 pr-3 font-mono">{String(emp.emp_no || emp.id)}</td>
                    <td className="py-2 pr-3 font-bold">{String(emp.name)}</td>
                    <td className="py-2 pr-3">{String(emp.designation || 'Staff')}</td>
                    <td className="py-2 pr-3 font-mono">{String(emp.mol_person_id || '—')}</td>
                    <td className="py-2 pr-3 font-mono">{fmtMoney(Number(emp.basic_salary || 0) / 100)}</td>
                    <td className="py-2">
                      <StatusBadge status={emp.status || 'Active'} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </SectionCard>

      {/* UAE EOSB Gratuity Calculator */}
      <SectionCard title="UAE End-of-Service Gratuity (EOSB) Calculator">
        <form onSubmit={calcEosb} className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs items-end">
          <div>
            <label className="block font-semibold mb-1">Basic Monthly Salary (AED)</label>
            <input
              type="number"
              value={basicSalary}
              onChange={(e) => setBasicSalary(e.target.value)}
              className="w-full h-9 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
            />
          </div>
          <div>
            <label className="block font-semibold mb-1">Years of Service</label>
            <input
              type="number"
              step="0.5"
              value={yearsService}
              onChange={(e) => setYearsService(e.target.value)}
              className="w-full h-9 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
            />
          </div>
          <CorporateActionButton type="submit" variant="primary" icon={<Calculator className="w-3.5 h-3.5" />}>
            Calculate EOSB
          </CorporateActionButton>
          {eosbResult !== null && (
            <div className="p-2.5 rounded-xl bg-[#0E6954]/10 text-[#0E6954] font-mono font-bold text-sm">
              {fmtMoney(eosbResult)}
            </div>
          )}
        </form>
      </SectionCard>

      {studioDoc && <DocumentPreviewStudio open={Boolean(studioDoc)} document={studioDoc} onClose={() => setStudioDoc(null)} />}
    </CorporatePageTransition>
  );
}
