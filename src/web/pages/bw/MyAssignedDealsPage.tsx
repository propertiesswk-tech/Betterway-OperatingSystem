import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Briefcase } from 'lucide-react';
import { apiGet } from '../../lib/api';
import { fmtMoney } from '../../lib/format';
import { useMeta } from '../../lib/meta';
import { EmptyState, ErrorBox, PageHeader, SectionCard, SkeletonRows, StatusBadge } from '../../ui/kit';
import { extractErrorMessage } from '../../lib/http-messages';
import { useLiveReload } from '../../lib/live';
import { usePaged } from '../../components/paging';

export function MyAssignedDealsPage() {
  const { user } = useMeta();
  const [deals, setDeals] = useState<Array<Record<string, unknown>> | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    apiGet<{ rows?: Array<Record<string, unknown>> }>('/api/e/mortgage_cases?limit=2000')
      .then((res) => {
        // The advisor of a case and the coordinator who takes it to the bank.
        setDeals((res?.rows || []).filter((d) => [d.advisor_id, d.ops_manager_id].some((id) => id != null && Number(id) === Number(user?.id))));
        setError(null);
      })
      .catch((e) => setError(extractErrorMessage(e, 'Your cases could not be loaded')));
  }, [user?.id]);
  useEffect(() => load(), [load]);
  useLiveReload(load, ['cases']);
  const dealsPage = usePaged(deals ?? []);

  return (
    <div className="space-y-5">
      <PageHeader eyebrow="My Day" title="My Cases" subtitle="The cases where you are the advisor or the coordinator." />
      <SectionCard title={deals ? `My cases (${deals.length})` : 'My cases'} actions={<Briefcase className="w-4 h-4 text-[#0E6954]" />}>
        {error ? <ErrorBox message={error} onRetry={load} /> : null}
        {!deals && !error ? <SkeletonRows rows={4} /> : null}
        {deals?.length === 0 ? (
          <EmptyState title="No case is with you" description="A case appears here when you open one, or when you are chosen as its advisor or coordinator." action={<Link to="/pipeline" className="text-sm font-semibold text-[#0E6954] dark:text-[#D7B158] underline">See all mortgage cases</Link>} />
        ) : null}
        <div className="space-y-2 text-xs">
          {dealsPage.rows.map((d, i) => (
            <Link
              key={String(d.id || i)}
              to={`/e/mortgage_cases/${d.id}`}
              className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] hover:border-[#0E6954] border border-transparent flex items-center justify-between"
            >
              <div>
                <div className="font-bold">{String(d.client_name || d.title || 'Mortgage Application')}</div>
                <div className="text-[11px] font-mono opacity-75">{fmtMoney(d.loan_amount_aed || 0)}</div>
              </div>
              <StatusBadge status={d.stage || d.status || 'ENQUIRY'} />
            </Link>
          ))}
        </div>
        {dealsPage.pager}
      </SectionCard>
    </div>
  );
}
