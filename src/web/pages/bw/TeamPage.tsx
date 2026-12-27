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
  Banknote,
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
import { apiGet } from '../../lib/api';
import { calculateUaeEosbGratuity } from '@shared/mortgage/statutory';
import { fmtMoney } from '../../lib/format';
import { useMeta } from '../../lib/meta';
import { EditablePhoto } from '../../components/PhotoEditor';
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
import { roleWord } from '../../../shared/status-words';
import { useLiveReload } from '../../lib/live';
import { usePaged } from '../../components/paging';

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
  contractType: string;
  employeeId: number | null;
  digitalCardSlug: string;
  emiratesIdNo: string;
  emiratesIdExpiry: string;
  visaNumber: string;
  visaExpiry: string;
  workPermitNo: string;
  workPermitExpiry: string;
  passportExpiry: string;
  healthCardExpiry: string;
  iloeStatus: string;
  molPersonId: string;
  basicSalaryAed: number | null;
  housingAllowanceAed: number | null;
  transportAllowanceAed: number | null;
  otherAllowanceAed: number | null;
  commissionSplitPct: number | null;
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
  assets: Array<{ item: string; tag: string; status: string }>;
  documents: Array<{ title: string; expiry: string; state: string }>;
  checks: Array<{ label: string; done: boolean }>;
}

type DossierTab = 'identity' | 'immigration' | 'comp' | 'performance' | 'attendance' | 'assets' | 'compliance';

const NOT_ON_FILE = 'Not on file';
const orMissing = (v: string) => v || NOT_ON_FILE;
const money = (v: number | null) => (v === null ? NOT_ON_FILE : fmtMoney(v));
const gross = (d: StaffDossier) =>
  d.basicSalaryAed === null
    ? null
    : d.basicSalaryAed + (d.housingAllowanceAed ?? 0) + (d.transportAllowanceAed ?? 0) + (d.otherAllowanceAed ?? 0);

/** Days until a document expires, or null when no date is on file. */
function daysUntil(dateStr: string): number | null {
  const ms = Date.parse(dateStr);
  return Number.isFinite(ms) ? Math.ceil((ms - Date.now()) / 86_400_000) : null;
}

const expiryLabel = (days: number | null) => (days === null ? 'No expiry date' : days > 0 ? `${days} days left` : 'Expired');

function expiryTone(days: number | null): 'red' | 'gold' | 'emerald' | 'slate' {
  if (days === null) return 'slate';
  if (days <= 30) return 'red';
  if (days <= 90) return 'gold';
  return 'emerald';
}

const idDocuments = (d: StaffDossier) => [
  { title: 'Emirates ID', refNo: d.emiratesIdNo, exp: d.emiratesIdExpiry },
  { title: 'Residence visa', refNo: d.visaNumber, exp: d.visaExpiry },
  { title: 'Work permit', refNo: d.workPermitNo, exp: d.workPermitExpiry },
  { title: 'Passport', refNo: '', exp: d.passportExpiry },
  { title: 'Health insurance', refNo: '', exp: d.healthCardExpiry },
];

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

  function calcEosb(e: React.FormEvent) {
    e.preventDefault();
    setEosbResult(calculateUaeEosbGratuity(Number(basicSalary) || 0, Number(yearsService) || 0));
  }

  function printStaffDossier(staff: StaffDossier) {
    const pay = gross(staff);
    const leaveLeft = Math.max(0, staff.annualLeaveQuotaDays - staff.annualLeaveTakenDays);
    setStudioDoc({
      title: `Staff file: ${staff.name}`,
      docCategory: 'Human Resources',
      referenceCode: `BW-HR-${staff.empCode || staff.id}`,
      issueDate: new Date().toISOString().slice(0, 10),
      clientName: `${staff.name}${staff.designation ? ` (${staff.designation})` : ''}`,
      advisorName: 'Betterway Human Resources',
      advisorTitle: `Betterway Mortgage Broker L.L.C · DET ${BW_DET_LICENCE} · DUL ${BW_DUL_NUMBER}`,
      executiveSummary: `Confidential staff file for ${staff.name}. It shows only what is recorded in Betterway on the issue date.`,
      metrics: [
        { label: 'Monthly pay', value: money(pay) },
        { label: 'Open cases', value: String(staff.activeCasesCount) },
        { label: 'Annual leave left', value: `${leaveLeft} of ${staff.annualLeaveQuotaDays} days` },
        { label: 'Warnings', value: String(staff.warningsCount) },
      ],
      sections: [
        {
          id: 'hr_identity',
          title: '1. Profile',
          type: 'kv',
          kv: [
            { label: 'Employee code', value: orMissing(staff.empCode) },
            { label: 'Full name', value: `${staff.name}${staff.nameAr ? ` · ${staff.nameAr}` : ''}` },
            { label: 'Position', value: orMissing(staff.designation) },
            { label: 'Department', value: orMissing(staff.department) },
            { label: 'Email and phone', value: [staff.email, staff.phone].filter(Boolean).join(' · ') || NOT_ON_FILE },
            { label: 'Joining date', value: orMissing(staff.joinDate) },
            { label: 'Contract', value: orMissing(staff.contractType) },
          ],
        },
        {
          id: 'hr_immigration',
          title: '2. Identity and residence documents',
          type: 'table',
          headers: ['Document', 'Number', 'Expiry date', 'Status'],
          rows: idDocuments(staff).map((d) => [d.title, orMissing(d.refNo), orMissing(d.exp), expiryLabel(daysUntil(d.exp))]),
        },
        {
          id: 'hr_comp',
          title: '3. Pay',
          type: 'kv',
          kv: [
            { label: 'Basic salary', value: money(staff.basicSalaryAed) },
            { label: 'Housing', value: money(staff.housingAllowanceAed) },
            { label: 'Transport', value: money(staff.transportAllowanceAed) },
            { label: 'Other', value: money(staff.otherAllowanceAed) },
            { label: 'Commission share', value: staff.commissionSplitPct === null ? NOT_ON_FILE : `${staff.commissionSplitPct}%` },
          ],
        },
        {
          id: 'hr_pipeline',
          title: '4. Work',
          type: 'kv',
          kv: [
            { label: 'Open cases', value: String(staff.activeCasesCount) },
            { label: 'Value of open cases', value: fmtMoney(staff.totalPipelineAed) },
            { label: 'Paid out', value: fmtMoney(staff.disbursedVolumeAed) },
            { label: 'Attendance', value: `${staff.attendanceDays} days recorded · ${staff.fieldVisitsCount} field visits` },
          ],
        },
        {
          id: 'hr_assets_compliance',
          title: '5. Company items, documents and checks',
          type: 'bullets',
          bullets: [
            ...(staff.assets.length ? staff.assets.map((a) => `Item: ${a.item} (${a.tag}), ${a.status}`) : ['No company items recorded']),
            ...staff.documents.map((d) => `Document: ${d.title}, ${d.state}${d.expiry ? `, valid until ${d.expiry}` : ''}`),
            ...staff.checks.map((c) => `${c.done ? 'Done' : 'Not done'}: ${c.label}`),
          ],
        },
      ],
    });
  }

  const totalActiveCases = dossiers.reduce((s, d) => s + d.activeCasesCount, 0);
  const totalDisbursed = dossiers.reduce((s, d) => s + d.disbursedVolumeAed, 0);
  const filteredPage = usePaged(filtered, { key: searchQ });

  return (
    <CorporatePageTransition className="space-y-5">
      <PageHeader
        eyebrow="HR & Team"
        title="Staff & Salaries"
        subtitle="Documents, pay, work, attendance and checks for each person, the monthly salary file and end-of-service pay."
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
                Print staff file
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
                Open staff documents →
              </CorporateActionButton>
            </Link>
            <Link to="/pay-salaries">
              <CorporateActionButton variant="secondary" size="sm" icon={<Banknote className="w-3.5 h-3.5" />}>
                Pay salaries
              </CorporateActionButton>
            </Link>
          </div>
        }
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <MetricTile label="Staff" value={dossiers.length} hint="Active accounts" tone="navy" />
        <MetricTile label="On payroll" value={wpsEmployees.length} hint="Active employees" tone="emerald" />
        <MetricTile label="Open cases" value={totalActiveCases} hint="Across active advisors" tone="gold" />
        <MetricTile label="Loans paid out" value={fmtMoney(totalDisbursed)} hint="Paid out by the banks" tone="default" />
      </div>

      {isOwner && showAccountsManager && <OwnerStaffManager onChanged={loadDossiers} />}

      {/* Staff Selector Grid + 7-Tab 360° HR Dossier View */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-4 space-y-3">
          <SectionCard
            title={`Staff list (${filtered.length})`}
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
              {filteredPage.rows.map((m) => {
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
                        <StatusPill label={roleWord(m.role)} tone={m.role === 'OWNER' ? 'gold' : 'emerald'} />
                        <span className="text-[10px] font-mono opacity-70">{m.activeCasesCount} cases</span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
            {filteredPage.pager}
          </SectionCard>
        </div>

        <div className="lg:col-span-8">
          {active ? (
            <SpotlightSurface className="rounded-2xl border border-[var(--bwos-border,rgba(7,14,26,0.1))] bg-[var(--bwos-surface,#FFFFFF)] p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[var(--bwos-border,rgba(7,14,26,0.08))]">
                <div className="flex items-center gap-3 min-w-0">
                  <EditablePhoto key={active.id} user={active.id} name={active.name} email={active.email} size={56} />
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
                  Print
                </CorporateActionButton>
              </div>

              <AnimatedTabRail
                layoutIdPrefix="hr-360-tabs"
                value={dossierTab}
                onChange={setDossierTab}
                tabs={[
                  { id: 'identity', label: '1. Identity', icon: <UserCheck className="w-3.5 h-3.5" /> },
                  { id: 'immigration', label: '2. ID and visa', icon: <BadgeCheck className="w-3.5 h-3.5" /> },
                  { id: 'comp', label: '3. Pay', icon: <CreditCard className="w-3.5 h-3.5" /> },
                  { id: 'performance', label: '4. Cases', icon: <Briefcase className="w-3.5 h-3.5" />, count: active.activeCasesCount },
                  { id: 'attendance', label: '5. Attendance & Leave', icon: <CalendarClock className="w-3.5 h-3.5" /> },
                  { id: 'assets', label: '6. Items and card', icon: <Laptop className="w-3.5 h-3.5" /> },
                  { id: 'compliance', label: '7. Documents and checks', icon: <ShieldCheck className="w-3.5 h-3.5" /> },
                ]}
              />

              {dossierTab === 'identity' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)]">
                    <div className="text-[10.5px] opacity-65">Role</div>
                    <div className="font-bold mt-0.5 break-words">{roleWord(active.role)}</div>
                  </div>
                  <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)]">
                    <div className="text-[10.5px] opacity-65">Department</div>
                    <div className="font-bold mt-0.5 break-words">{orMissing(active.department)}</div>
                  </div>
                  <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)]">
                    <div className="text-[10.5px] opacity-65">Email</div>
                    <div className="font-bold mt-0.5 break-words">{orMissing(active.email)}</div>
                  </div>
                  <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)]">
                    <div className="text-[10.5px] opacity-65">Phone</div>
                    <div className="font-bold mt-0.5 break-words">{orMissing(active.phone)}</div>
                  </div>
                  <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)]">
                    <div className="text-[10.5px] opacity-65">Joining date</div>
                    <div className="font-bold mt-0.5 break-words">{orMissing(active.joinDate)}</div>
                  </div>
                  <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)]">
                    <div className="text-[10.5px] opacity-65">Contract</div>
                    <div className="font-bold mt-0.5 break-words">{orMissing(active.contractType)}</div>
                  </div>
                  <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)]">
                    <div className="text-[10.5px] opacity-65">Name in Arabic</div>
                    <div className="font-bold mt-0.5 break-words">{orMissing(active.nameAr)}</div>
                  </div>
                  {active.employeeId && (
                    <Link to={`/e/employees/${active.employeeId}`} className="p-3 rounded-xl bg-[#0E6954]/10 font-bold text-[#0E6954] flex items-center">
                      Edit this staff file →
                    </Link>
                  )}
                </div>
              )}

              {dossierTab === 'immigration' && (
                <div className="space-y-2.5 text-xs">
                  {idDocuments(active).map((doc) => {
                    const left = daysUntil(doc.exp);
                    return (
                      <div key={doc.title} className="p-3.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="font-bold">{doc.title}</div>
                          <div className="font-mono text-[11px] opacity-75">
                            {[doc.refNo, doc.exp && `valid until ${doc.exp}`].filter(Boolean).join(' · ') || NOT_ON_FILE}
                          </div>
                        </div>
                        <StatusPill label={expiryLabel(left)} tone={expiryTone(left)} />
                      </div>
                    );
                  })}
                  <div className="p-3.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="font-bold">MOHRE person number</div>
                      <div className="font-mono text-[11px] opacity-75">{orMissing(active.molPersonId)}</div>
                    </div>
                    <StatusPill label={`Unemployment insurance: ${active.iloeStatus || NOT_ON_FILE}`} tone={active.iloeStatus === 'Subscribed' ? 'emerald' : 'gold'} />
                  </div>
                </div>
              )}

              {/* Tab 3: Compensation, Base Salary & 50/50 Commission Split Terms */}
              {dossierTab === 'comp' && (
                <div className="space-y-3 text-xs">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)]">
                      <div className="text-[10.5px] opacity-65">Basic Salary</div>
                      <div className="font-mono font-bold text-sm mt-0.5">{money(active.basicSalaryAed)}</div>
                    </div>
                    <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)]">
                      <div className="text-[10.5px] opacity-65">Housing Allowance</div>
                      <div className="font-mono font-bold text-sm mt-0.5">{money(active.housingAllowanceAed)}</div>
                    </div>
                    <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)]">
                      <div className="text-[10.5px] opacity-65">Transport Allowance</div>
                      <div className="font-mono font-bold text-sm mt-0.5">{money(active.transportAllowanceAed)}</div>
                    </div>
                    <div className="p-3 rounded-xl bg-[#0E6954]/10 border border-[#0E6954]/25">
                      <div className="text-[10.5px] text-[#0E6954] font-semibold">Gross Monthly</div>
                      <div className="font-mono font-bold text-sm text-[#0E6954] mt-0.5">
                        {money(gross(active))}
                      </div>
                    </div>
                  </div>
                  <div className="p-3.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="font-bold">Commission share</div>
                      <div className="text-[11px] opacity-75">
                        {active.commissionSplitPct === null
                          ? NOT_ON_FILE
                          : `${active.commissionSplitPct}% to the advisor, ${100 - active.commissionSplitPct}% to the company`}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Tab 4: Performance & Assigned Deals Pipeline */}
              {dossierTab === 'performance' && (
                <div className="space-y-3 text-xs">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)]">
                      <div className="text-[10.5px] opacity-65">Open cases</div>
                      <div className="font-mono font-bold text-lg text-[#0E6954]">{active.activeCasesCount}</div>
                    </div>
                    <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)]">
                      <div className="text-[10.5px] opacity-65">Value of open cases</div>
                      <div className="font-mono font-bold text-lg">{fmtMoney(active.totalPipelineAed)}</div>
                    </div>
                    <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)]">
                      <div className="text-[10.5px] opacity-65">Loans paid out</div>
                      <div className="font-mono font-bold text-lg text-[#8F6B17] dark:text-[#D7B158]">{fmtMoney(active.disbursedVolumeAed)}</div>
                    </div>
                  </div>
                  {active.activeCases.length === 0 ? (
                    <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] text-[var(--bwos-muted,#516075)]">
                      No open cases.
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
                    <div className="text-[10.5px] opacity-65">Attendance days</div>
                    <div className="font-mono font-bold text-lg text-[#0E6954]">{active.attendanceDays}</div>
                    <div className="text-[10px] opacity-70">Recorded</div>
                  </div>
                  <div className="p-3.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)]">
                    <div className="text-[10.5px] opacity-65">Field visits</div>
                    <div className="font-mono font-bold text-lg">{active.fieldVisitsCount}</div>
                    <div className="text-[10px] opacity-70">Recorded</div>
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
                    <div className="text-[10px] opacity-70">This year / all time</div>
                  </div>
                </div>
              )}

              {dossierTab === 'assets' && (
                <div className="space-y-3 text-xs">
                  {active.digitalCardSlug && (
                    <div className="p-3.5 rounded-xl bg-[#0E6954]/10 border border-[#0E6954]/25 flex flex-wrap items-center justify-between gap-2">
                      <div className="font-bold text-[#0E6954]">Digital business card</div>
                      <Link
                        to={`/card/${encodeURIComponent(active.digitalCardSlug)}`}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#0E6954] text-white font-bold"
                      >
                        Open card <ExternalLink className="w-3.5 h-3.5" />
                      </Link>
                    </div>
                  )}
                  {active.assets.length === 0 ? (
                    <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] text-[var(--bwos-muted,#516075)]">
                      No company items are recorded for this person. Add them in <Link to="/e/fixed_assets" className="font-bold text-[#0E6954]">Fixed assets</Link>, under “Given to”.
                    </div>
                  ) : (
                    active.assets.map((a) => (
                      <div key={a.tag} className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex items-center justify-between gap-2">
                        <div>
                          <div className="font-bold">{a.item}</div>
                          <div className="font-mono text-[11px] opacity-70">{a.tag}</div>
                        </div>
                        <StatusPill label={a.status} tone={a.status === 'In use' ? 'emerald' : 'slate'} />
                      </div>
                    ))
                  )}
                </div>
              )}

              {dossierTab === 'compliance' && (
                <div className="space-y-2 text-xs">
                  {active.documents.map((d) => (
                    <div key={d.title} className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex items-center justify-between gap-2">
                      <span className="font-medium">{d.title}{d.expiry ? ` · valid until ${d.expiry}` : ''}</span>
                      <StatusPill label={d.state} tone={d.state === 'Expired' ? 'red' : d.state === 'Checked' ? 'emerald' : 'gold'} />
                    </div>
                  ))}
                  {active.documents.length === 0 && (
                    <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] text-[var(--bwos-muted,#516075)]">No documents uploaded for this person yet.</div>
                  )}
                  {active.checks.map((item) => (
                    <div key={item.label} className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex items-center justify-between gap-2">
                      <span className="flex items-center gap-2 font-medium">
                        <CheckCircle2 className={`w-4 h-4 shrink-0 ${item.done ? 'text-[#0E6954]' : 'opacity-30'}`} />
                        {item.label}
                      </span>
                      <StatusPill label={item.done ? 'Done' : 'Not recorded'} tone={item.done ? 'emerald' : 'gold'} />
                    </div>
                  ))}
                </div>
              )}
            </SpotlightSurface>
          ) : (
            <SectionCard title="Staff file">
              <div className="text-xs text-[var(--bwos-muted,#516075)] py-6">Loading…</div>
            </SectionCard>
          )}
        </div>
      </div>

      {/* WPS Payroll Table */}
      <SectionCard title={`Payroll (${wpsEmployees.length})`} actions={<Award className="w-4 h-4 text-[#D7B158]" />}>
        {wpsEmployees.length === 0 ? (
          <div className="text-xs text-[var(--bwos-muted,#516075)] py-4">No employees to show.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--bwos-border,rgba(7,14,26,0.1))] text-[var(--bwos-muted,#516075)]">
                  <th className="py-2 pr-3">Emp No</th>
                  <th className="py-2 pr-3">Name</th>
                  <th className="py-2 pr-3">Designation</th>
                  <th className="py-2 pr-3">Labour card no.</th>
                  <th className="py-2 pr-3">Monthly salary (AED)</th>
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
                    <td className="py-2 pr-3 font-mono">{fmtMoney((Number(emp.basic_salary || 0) + Number(emp.housing_allowance || 0) + Number(emp.transport_allowance || 0) + Number(emp.other_allowance || 0)) / 100)}</td>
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
      <SectionCard title="End-of-service pay calculator">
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
            Calculate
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
