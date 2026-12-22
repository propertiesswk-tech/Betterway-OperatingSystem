import React, { useEffect, useState } from 'react';
import { Landmark, Plus } from 'lucide-react';
import { apiGet, apiPost } from '../../lib/api';
import { fmtDate, fmtMoney } from '../../lib/format';
import { useToast } from '../../lib/toast';
import { ActionButton, PageHeader, SectionCard, StatusBadge } from '../../ui/kit';
import { useLiveReload } from '../../lib/live';

export function WithdrawalsPage() {
  const toast = useToast();
  const [rows, setRows] = useState<Array<Record<string, unknown>>>([]);
  const [amount, setAmount] = useState('');
  const [purpose, setPurpose] = useState('');

  async function load() {
    try {
      const res = await apiGet<{ withdrawals?: Array<Record<string, unknown>> }>('/api/owner-suite/withdrawals');
      setRows(res?.withdrawals || []);
    } catch (err) {
      toast.error(err);
    }
  }

  useEffect(() => {
    load();
  }, []);
  useLiveReload(load, ['approvals', 'finance']);

  async function requestWithdrawal(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiPost('/api/owner-suite/withdrawals', { amount_aed: Number(amount) || 0, reason: purpose.trim() });
      setAmount('');
      setPurpose('');
      toast.success('Request saved. Both Co-Owners approve it under Decisions');
      load();
    } catch (err) {
      toast.error(err);
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader eyebrow="Co-Owner Treasury" title="Capital & Partner Withdrawals" subtitle="Every withdrawal needs the approval of both Co-Owners, given under Decisions." />
      <SectionCard title="Request Withdrawal">
        <form onSubmit={requestWithdrawal} className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <input required type="number" min="1" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="Amount (AED)" className="h-10 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]" />
          <input required value={purpose} onChange={(e) => setPurpose(e.target.value)} placeholder="Distribution / Purpose" className="h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]" />
          <ActionButton type="submit" variant="primary" icon={<Plus className="w-3.5 h-3.5" />}>Send request</ActionButton>
        </form>
      </SectionCard>
      <SectionCard title={`Withdrawal Requests (${rows.length})`} actions={<Landmark className="w-4 h-4 text-[#D7B158]" />}>
        <div className="space-y-2 text-xs">
          {rows.map((w, i) => (
            <div key={String(w.id || i)} className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between items-center">
              <div>
                <div className="font-bold font-mono">{fmtMoney(w.amount_aed || 0)}</div>
                <div className="text-[11px] opacity-75">{[w.reason, w.requested_by, w.created_at ? fmtDate(w.created_at) : ''].filter(Boolean).map(String).join(' · ')}</div>
              </div>
              <StatusBadge status={w.status || 'PENDING'} />
            </div>
          ))}
        </div>
      </SectionCard>
    </div>
  );
}
