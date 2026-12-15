import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshCw, Scale } from 'lucide-react';
import { fetchPendingDecisions, PENDING_DECISIONS_EVENT, type OwnerDecisionItem } from '../lib/ownerDecisions';
import { OwnerDecisionList } from '../components/OwnerDecisionList';
import { ActionButton, PageHeader, SectionCard, SkeletonRows, TabsBar } from '../ui/kit';

export function DecisionsPage() {
  const [decisions, setDecisions] = useState<OwnerDecisionItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<'ALL' | 'OWNER_APPROVAL' | 'SEAL' | 'DELETE' | 'MASTER_LOG' | 'WITHDRAWAL'>('ALL');

  const load = useCallback(async () => {
    setLoading(true);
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

  const filtered = useMemo(() => {
    if (filter === 'ALL') return decisions;
    return decisions.filter((d) => d.kind === filter);
  }, [decisions, filter]);

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="2-of-2 Co-Owner Quorum"
        title="Sovereign Decisions Queue"
        subtitle="Joint Co-Owner approval ledger for Warda Kapadia & Shabib Siraj."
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
          { id: 'OWNER_APPROVAL', label: 'Approvals', count: decisions.filter((d) => d.kind === 'OWNER_APPROVAL').length },
          { id: 'SEAL', label: 'Company Seals', count: decisions.filter((d) => d.kind === 'SEAL').length },
          { id: 'DELETE', label: 'Recycle Bin', count: decisions.filter((d) => d.kind === 'DELETE').length },
          { id: 'MASTER_LOG', label: 'Master Log', count: decisions.filter((d) => d.kind === 'MASTER_LOG').length },
          { id: 'WITHDRAWAL', label: 'Withdrawals', count: decisions.filter((d) => d.kind === 'WITHDRAWAL').length },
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
