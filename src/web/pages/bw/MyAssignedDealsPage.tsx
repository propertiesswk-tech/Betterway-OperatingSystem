import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Briefcase } from 'lucide-react';
import { apiGet } from '../../lib/api';
import { fmtMoney } from '../../lib/format';
import { useMeta } from '../../lib/meta';
import { PageHeader, SectionCard, StatusBadge } from '../../ui/kit';

export function MyAssignedDealsPage() {
  const { user } = useMeta();
  const [deals, setDeals] = useState<Array<Record<string, unknown>>>([]);

  useEffect(() => {
    apiGet<{ rows?: Array<Record<string, unknown>> }>('/api/e/mortgage_cases?limit=100')
      .then((res) => {
        const list = res?.rows || [];
        const mine = list.filter(
          (d) => !d.assigned_to || d.assigned_to === user?.id || d.advisor_email === user?.email,
        );
        setDeals(mine.length > 0 ? mine : list);
      })
      .catch(() => undefined);
  }, [user]);

  return (
    <div className="space-y-5">
      <PageHeader eyebrow="Advisor Portfolio" title="My Assigned Deals" subtitle={`Active borrower files managed by ${user?.name || 'your desk'}.`} />
      <SectionCard title={`My Portfolio (${deals.length})`} actions={<Briefcase className="w-4 h-4 text-[#0E6954]" />}>
        <div className="space-y-2 text-xs">
          {deals.map((d, i) => (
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
      </SectionCard>
    </div>
  );
}
