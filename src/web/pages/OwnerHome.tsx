import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Briefcase,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  Crown,
  KeyRound,
  Landmark,
  LayoutGrid,
  RefreshCw,
  Scale,
  ShieldCheck,
  Users,
  Wallet,
} from 'lucide-react';
import { apiGet } from '../lib/api';
import { fmtCompactMoney } from '../lib/format';
import { PENDING_DECISIONS_EVENT, type OwnerDecisionItem } from '../lib/ownerDecisions';
import { EditableUiBlock, useUiCustomiser } from '../context/UiCustomiserContext';
import { CustomSectionBlocks } from '../components/office/CustomSectionBlocks';
import { OwnerDecisionList } from '../components/OwnerDecisionList';
import { OwnerStaffManager } from '../components/admin/OwnerStaffManager';
import { SovereignWelcomeBanner } from '../components/os/SovereignWelcomeBanner';
import { HomeBoard } from '../components/HomeBoard';
import { HomeTeamCard } from '../components/HomeTeamCard';
import { NoticePanel } from '../components/NoticePanel';
import { ActionButton, SectionCard, SkeletonRows, StatTile } from '../ui/kit';
import { useLiveReload } from '../lib/live';

interface OwnerHomeData {
  ok: boolean;
  pendingDecisions: number;
  counts?: {
    total: number;
    ownerApprovals: number;
    seals: number;
    deletes: number;
    masterLog: number;
    withdrawals: number;
  };
  decisions: OwnerDecisionItem[];
  eInvoicingAlert?: {
    title?: string;
    message?: string;
    severity?: string;
  } | null;
  today?: {
    date: string;
    staffTotal: number;
    staffCheckedIn: number;
    newLeadsToday: number;
    openMortgageCases: number;
    activeCaseLogins: number;
    disbursedVolumeAed: number;
    collectedMonthAed: number;
    overdueTasks: number;
    checkInsWaiting?: number;
  };
}

export function OwnerHome() {
  const { config } = useUiCustomiser();
  const [data, setData] = useState<OwnerHomeData | null>(null);
  const [loading, setLoading] = useState(true);
  const [showStaffPanel, setShowStaffPanel] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await apiGet<OwnerHomeData>('/api/owner/home');
      setData(res);
    } catch {
      // handled gracefully
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    window.addEventListener(PENDING_DECISIONS_EVENT, load);
    return () => window.removeEventListener(PENDING_DECISIONS_EVENT, load);
  }, [load]);
  useLiveReload(load, ['approvals', 'tasks', 'leads', 'cases', 'attendance', 'day', 'finance', 'hr']);

  const today = data?.today;
  const decisions = data?.decisions || [];

  return (
    <div className="space-y-6" data-testid="owner-home">
      <SovereignWelcomeBanner />

      {config.showPintAeBanner && data?.eInvoicingAlert && (
        <EditableUiBlock
          id="owner-pint-ae-banner"
          defaultTitle={data.eInvoicingAlert.title || 'UAE e-invoicing'}
          defaultSubtitle={data.eInvoicingAlert.message || 'See the dates under Finance.'}
        >
          {({ title, subtitle }) => (
            <NoticePanel
              tone="warn"
              title={title}
              message={subtitle}
              action={
                <Link to="/compliance">
                  <ActionButton variant="secondary" size="sm">Open Compliance</ActionButton>
                </Link>
              }
            />
          )}
        </EditableUiBlock>
      )}

      <HomeTeamCard />

      {/* Calm Owner Today Strip */}
      <EditableUiBlock
        id="owner-today-strip"
        defaultTitle="Today at Betterway Mortgages"
        defaultSubtitle={today?.date ? `Today, ${today.date}` : 'Executive operational pulse'}
      >
        {({ title, subtitle }) => (
          <SectionCard
            title={
              <span className="inline-flex items-center gap-2">
                <Crown className="w-4 h-4 text-[#D7B158]" />
                {title}
              </span>
            }
            subtitle={subtitle}
            actions={
              <div className="flex items-center gap-2">
                <ActionButton variant="secondary" size="sm" icon={<RefreshCw className="w-3.5 h-3.5" />} onClick={load}>
                  Refresh
                </ActionButton>
                <Link to="/owner-suite">
                  <ActionButton variant="gold" size="sm" icon={<ShieldCheck className="w-3.5 h-3.5" />}>
                    Company Overview
                  </ActionButton>
                </Link>
                <Link to="/home">
                  <ActionButton variant="primary" size="sm" icon={<LayoutGrid className="w-3.5 h-3.5" />}>
                    All Apps
                  </ActionButton>
                </Link>
              </div>
            }
          >
            {loading ? (
              <SkeletonRows rows={2} />
            ) : (
              <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
                <EditableUiBlock id="owner-kpi-staff" defaultTitle="Staff Checked In" defaultSubtitle="Office and field">
                  {({ title: t, subtitle: s }) => (
                    <StatTile
                      label={t}
                      value={`${today?.staffCheckedIn ?? 0} / ${today?.staffTotal ?? 9}`}
                      hint={today?.checkInsWaiting ? `${today.checkInsWaiting} to approve` : s}
                      tone="emerald"
                      icon={<Users className="w-4 h-4" />}
                      to={today?.checkInsWaiting ? '/check-ins' : '/team'}
                    />
                  )}
                </EditableUiBlock>
                <EditableUiBlock
                  id="owner-kpi-cases"
                  defaultTitle="Open Mortgage Cases"
                  defaultSubtitle={`${today?.newLeadsToday ?? 0} new enquiries today`}
                >
                  {({ title: t, subtitle: s }) => (
                    <StatTile
                      label={t}
                      value={today?.openMortgageCases ?? 0}
                      hint={s}
                      tone="navy"
                      icon={<Briefcase className="w-4 h-4" />}
                      to="/pipeline"
                    />
                  )}
                </EditableUiBlock>
                <EditableUiBlock id="owner-kpi-logins" defaultTitle="Active Mortgage Applications" defaultSubtitle="With 24 UAE lenders">
                  {({ title: t, subtitle: s }) => (
                    <StatTile
                      label={t}
                      value={today?.activeCaseLogins ?? 0}
                      hint={s}
                      tone="gold"
                      icon={<ClipboardCheck className="w-4 h-4" />}
                      to="/coordinator"
                    />
                  )}
                </EditableUiBlock>
                <EditableUiBlock id="owner-kpi-disbursed" defaultTitle="Loans paid out" defaultSubtitle="Total of closed cases">
                  {({ title: t, subtitle: s }) => (
                    <StatTile
                      label={t}
                      value={fmtCompactMoney(today?.disbursedVolumeAed ?? 0)}
                      hint={s}
                      tone="emerald"
                      icon={<Landmark className="w-4 h-4" />}
                      to="/sales"
                    />
                  )}
                </EditableUiBlock>
                <EditableUiBlock id="owner-kpi-collected" defaultTitle="Received this month" defaultSubtitle="Commission from the banks">
                  {({ title: t, subtitle: s }) => (
                    <StatTile
                      label={t}
                      value={fmtCompactMoney(today?.collectedMonthAed ?? 0)}
                      hint={s}
                      tone="gold"
                      icon={<Wallet className="w-4 h-4" />}
                      to="/commissions"
                    />
                  )}
                </EditableUiBlock>
                <EditableUiBlock id="owner-kpi-decisions" defaultTitle="Pending Decisions" defaultSubtitle="Waiting for both Owners">
                  {({ title: t, subtitle: s }) => (
                    <StatTile
                      label={t}
                      value={data?.pendingDecisions ?? 0}
                      hint={s}
                      tone={(data?.pendingDecisions ?? 0) > 0 ? 'amber' : 'emerald'}
                      icon={<Scale className="w-4 h-4" />}
                      to="/decisions"
                    />
                  )}
                </EditableUiBlock>
              </div>
            )}
          </SectionCard>
        )}
      </EditableUiBlock>

      {/* Decisions Section */}
      <EditableUiBlock
        id="owner-decisions-section"
        defaultTitle="Decisions that need both Owners"
        defaultSubtitle="Company seals, deleted records, changes to records, withdrawals and private clients"
      >
        {({ title, subtitle }) => (
          <SectionCard
            title={title}
            subtitle={subtitle}
            actions={
              <Link to="/decisions">
                <ActionButton variant="secondary" size="sm">
                  All decisions ({data?.pendingDecisions ?? decisions.length}) →
                </ActionButton>
              </Link>
            }
          >
            {loading ? (
              <SkeletonRows rows={3} />
            ) : (
              <OwnerDecisionList decisions={decisions.slice(0, 6)} onDecided={load} />
            )}
          </SectionCard>
        )}
      </EditableUiBlock>

      {/* Collapsible Team Accounts & Passwords Manager */}
      <EditableUiBlock
        id="owner-team-accounts"
        defaultTitle="Team Accounts & Passwords"
        defaultSubtitle="Edit any Owner or Staff name, @betterwaymortgages.ae email, role, title, phone, or reset passwords"
      >
        {({ title, subtitle }) => (
          <SectionCard
            title={
              <span className="inline-flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-[#0E6954]" />
                {title}
              </span>
            }
            subtitle={subtitle}
            actions={
              <ActionButton
                variant={showStaffPanel ? 'secondary' : 'primary'}
                size="sm"
                icon={showStaffPanel ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                onClick={() => setShowStaffPanel((v) => !v)}
                data-testid="toggle-owner-staff-panel"
              >
                {showStaffPanel ? 'Hide Accounts' : 'Manage Accounts & Passwords'}
              </ActionButton>
            }
          >
            {showStaffPanel ? (
              <OwnerStaffManager compact onChanged={load} />
            ) : (
              <div className="text-xs text-[var(--bwos-muted,#516075)] flex flex-wrap items-center justify-between gap-2">
                <span>
                  {today?.staffTotal ?? 9} staff accounts on <span className="font-mono font-semibold">@betterwaymortgages.ae</span>.
                  Click <strong>Manage Accounts &amp; Passwords</strong> to edit names, emails, roles, or passwords.
                </span>
                <Link to="/admin/users" className="text-[#0E6954] font-semibold hover:underline">
                  All staff accounts →
                </Link>
              </div>
            )}
          </SectionCard>
        )}
      </EditableUiBlock>

      <EditableUiBlock id="owner-home-board" defaultTitle="Department Sticky Board & Notices">
        <HomeBoard />
      </EditableUiBlock>

      {/* Owner Custom Section Blocks */}
      <CustomSectionBlocks scope="owner-home" compact />
    </div>
  );
}
