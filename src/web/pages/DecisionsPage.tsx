import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshCw, Scale } from 'lucide-react';
import { fetchPendingDecisions, PENDING_DECISIONS_EVENT, type OwnerDecisionItem } from '../lib/ownerDecisions';
import { OwnerDecisionList } from '../components/OwnerDecisionList';
import { ActionButton, PageHeader, SectionCard, SkeletonRows, TabsBar } from '../ui/kit';
import { isLiveReload, useLiveReload } from '../lib/live';

type DecisionFilter = 'ALL' | 'owner_approval' | 'seal' | 'delete' | 'master_log' | 'withdrawal';

export function DecisionsPage() {
  const [decisions, setDecisions] = useState<OwnerDecisionItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<DecisionFilter>('ALL');

  const load = useCallback(async () => {
    if (!isLiveReload()) setLoading(true);
    try {
      const res = await fetchPendingDecisions();
      setDecisions(Array.isArray(res?.decisions) ? res.decisions : []);
    } catch {
      setDecisions([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    window.addEventListener(PENDING_DECISIONS_EVENT, load);
    return () => window.removeEventListener(PENDING_DECISIONS_EVENT, load);
  }, [load]);
  useLiveReload(load, ['approvals']);

  const filtered = useMemo(() => {
    if (filter === 'ALL') return decisions;
    return decisions.filter((d) => d.kind === filter);
  }, [decisions, filter]);

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="2-of-2 Co-Owner Quorum"
        title="Sovereign Decisions Queue"
        subtitle="Joint Co-Owner approval ledger (strict 2-of-2 quorum governance)."
        actions={
          <ActionButton variant="secondary" size="sm" icon={<RefreshCw className="w-3.5 h-3.5" />} onClick={load}>
            Refresh Queue
          </ActionButton>
        }
      />

      <TabsBar
        value={filter}
        onChange={setFilter}
        tabs={[
          { id: 'ALL', label: 'All Pending', count: decisions.length },
          { id: 'owner_approval', label: 'Approvals', count: decisions.filter((d) => d.kind === 'owner_approval').length },
          { id: 'seal', label: 'Company Seals', count: decisions.filter((d) => d.kind === 'seal').length },
          { id: 'delete', label: 'Recycle Bin', count: decisions.filter((d) => d.kind === 'delete').length },
          { id: 'master_log', label: 'Master Log', count: decisions.filter((d) => d.kind === 'master_log').length },
          { id: 'withdrawal', label: 'Withdrawals', count: decisions.filter((d) => d.kind === 'withdrawal').length },
        ]}
      />

      <SectionCard
        title={
          <span className="inline-flex items-center gap-2">
            <Scale className="w-4 h-4 text-[#0E6954]" />
            Pending Governance Items ({filtered.length})
          </span>
        }
      >
        {loading ? <SkeletonRows rows={4} /> : <OwnerDecisionList decisions={filtered} onDecided={load} />}
      </SectionCard>
    </div>
  );
}
