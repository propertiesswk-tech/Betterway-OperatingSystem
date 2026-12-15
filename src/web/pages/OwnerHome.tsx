import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Briefcase,
  ClipboardCheck,
  Crown,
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
import { OwnerDecisionList } from '../components/OwnerDecisionList';
import { SovereignWelcomeBanner } from '../components/os/SovereignWelcomeBanner';
import { HomeBoard } from '../components/HomeBoard';
import { NoticePanel } from '../components/NoticePanel';
import { ActionButton, SectionCard, SkeletonRows, StatTile } from '../ui/kit';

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
  };
}

export function OwnerHome() {
  const [data, setData] = useState<OwnerHomeData | null>(null);
  const [loading, setLoading] = useState(true);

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

  const today = data?.today;
  const decisions = data?.decisions || [];

  return (
    <div className="space-y-6" data-testid="owner-home">
      <SovereignWelcomeBanner />

      {data?.eInvoicingAlert && (
        <NoticePanel
          tone="warn"
          title={data.eInvoicingAlert.title || 'UAE PINT-AE E-Invoicing Readiness'}
          message={data.eInvoicingAlert.message || 'Review VAT-201 and Peppol XML readiness in Finance & Compliance.'}
          action={
            <Link to="/compliance">
              <ActionButton variant="secondary" size="sm">Open Compliance</ActionButton>
            </Link>
          }
        />
      )}

      {/* Calm Owner Today Strip */}
      <SectionCard
        title={
          <span className="inline-flex items-center gap-2">
            <Crown className="w-4 h-4 text-[#D7B158]" />
            Today at Betterway Mortgages
          </span>
        }
        subtitle={today?.date ? `Live DIFC snapshot for ${today.date}` : 'Executive operational pulse'}
        actions={
          <div className="flex items-center gap-2">
            <ActionButton variant="secondary" size="sm" icon={<RefreshCw className="w-3.5 h-3.5" />} onClick={load}>
              Refresh
            </ActionButton>
            <Link to="/owner-suite">
              <ActionButton variant="gold" size="sm" icon={<ShieldCheck className="w-3.5 h-3.5" />}>
                Owner Suite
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
            <StatTile
              label="Staff Checked In"
              value={`${today?.staffCheckedIn ?? 0} / ${today?.staffTotal ?? 9}`}
              hint="DIFC & Field Team"
              tone="emerald"
              icon={<Users className="w-4 h-4" />}
              to="/team"
            />
            <StatTile
              label="Open Mortgage Cases"
              value={today?.openMortgageCases ?? 0}
              hint={`${today?.newLeadsToday ?? 0} new enquiries today`}
              tone="navy"
              icon={<Briefcase className="w-4 h-4" />}
              to="/pipeline"
            />
            <StatTile
              label="Active Case Logins"
              value={today?.activeCaseLogins ?? 0}
              hint="With 24 UAE lenders"
              tone="gold"
              icon={<ClipboardCheck className="w-4 h-4" />}
              to="/coordinator"
            />
            <StatTile
              label="Disbursed Volume"
              value={fmtCompactMoney(today?.disbursedVolumeAed ?? 0)}
              hint="Closed mortgage volume"
              tone="emerald"
              icon={<Landmark className="w-4 h-4" />}
              to="/sales"
            />
            <StatTile
              label="Collected Month"
              value={fmtCompactMoney(today?.collectedMonthAed ?? 0)}
              hint="Bank brokerage fees"
              tone="gold"
              icon={<Wallet className="w-4 h-4" />}
              to="/commissions"
            />
            <StatTile
              label="Pending Decisions"
              value={data?.pendingDecisions ?? 0}
              hint="2-of-2 Quorum Queue"
              tone={(data?.pendingDecisions ?? 0) > 0 ? 'amber' : 'emerald'}
              icon={<Scale className="w-4 h-4" />}
              to="/decisions"
            />
          </div>
        )}
      </SectionCard>

      {/* Decisions Section */}
      <SectionCard
        title="Decisions Requiring Co-Owner Sign-Off"
        subtitle="Seals, Recycle Bin restores, Master Log overrides, Withdrawals & Privacy Fast-Track"
        actions={
          <Link to="/decisions">
            <ActionButton variant="secondary" size="sm">
              Full Queue ({data?.pendingDecisions ?? decisions.length}) →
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

      <HomeBoard />
    </div>
  );
}
