import React, { useEffect, useState } from 'react';
import { Award, CheckCircle2, Wallet } from 'lucide-react';
import { apiGet, apiPost } from '../../lib/api';
import { fmtMoney } from '../../lib/format';
import { useMeta } from '../../lib/meta';
import { AgentPayouts } from '../../components/finance/AgentPayouts';
import { useToast } from '../../lib/toast';
import { ActionButton, PageHeader, SectionCard, StatusBadge } from '../../ui/kit';
import { useLiveReload } from '../../lib/live';

interface CommissionRow {
  id: number;
  commission_no?: string;
  permanent_ref?: string;
  advisor_name?: string;
  status?: string;
  grossCommissionAed: number;
  advisorShareAed: number;
}

export function CommissionsPage() {
  const toast = useToast();
  const { isOwner } = useMeta();
  const [rows, setRows] = useState<CommissionRow[]>([]);
  const [loanAed, setLoanAed] = useState('2500000');
  const [bankPct, setBankPct] = useState('0.85');
  const [advisorSharePct, setAdvisorSharePct] = useState('35');

  async function load() {
    try {
      const res = await apiGet<{ commissions?: CommissionRow[] }>('/api/commissions');
      setRows(res?.commissions || []);
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    load();
  }, []);
  useLiveReload(load, ['finance', 'office']);

  const gross = Math.round((Number(loanAed) || 0) * ((Number(bankPct) || 0) / 100));
  const advisorNet = Math.round(gross * ((Number(advisorSharePct) || 0) / 100));

  async function approve(id: string) {
    try {
      await apiPost(`/api/commissions/${encodeURIComponent(id)}/approve`, {});
      toast.success('Commission approved for payout');
      load();
    } catch (err) {
      toast.error(err);
    }
  }

  async function pay(id: string) {
    try {
      await apiPost(`/api/commissions/${encodeURIComponent(id)}/pay`, {});
      toast.success('Commission marked paid');
      load();
    } catch (err) {
      toast.error(err);
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader eyebrow="Brokerage Payouts" title="Bank Commissions & Advisor Splits" subtitle="Bank fee receivables, real-estate partner payouts & advisor share schedules." />
      <SectionCard title="Commission Split Preview">
        <div className="grid grid-cols-1 sm:grid-cols-5 gap-3 text-xs items-end">
          <div>
            <label className="block font-semibold mb-1">Disbursed Loan (AED)</label>
            <input type="number" value={loanAed} onChange={(e) => setLoanAed(e.target.value)} className="w-full h-9 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]" />
          </div>
          <div>
            <label className="block font-semibold mb-1">Bank Fee %</label>
            <input type="number" step="0.05" value={bankPct} onChange={(e) => setBankPct(e.target.value)} className="w-full h-9 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]" />
          </div>
          <div>
            <label className="block font-semibold mb-1">Advisor Split %</label>
            <input type="number" value={advisorSharePct} onChange={(e) => setAdvisorSharePct(e.target.value)} className="w-full h-9 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]" />
          </div>
          <div className="p-2.5 rounded-xl bg-[#0E6954]/10 text-[#0E6954]">
            <div className="text-[10px]">Gross Bank Fee</div>
            <div className="font-mono font-bold text-sm">{fmtMoney(gross)}</div>
          </div>
          <div className="p-2.5 rounded-xl bg-[#D7B158]/20 text-[#8F6B17]">
            <div className="text-[10px]">Advisor Share</div>
            <div className="font-mono font-bold text-sm">{fmtMoney(advisorNet)}</div>
          </div>
        </div>
      </SectionCard>
      <SectionCard title={`Commissions from cases (${rows.length})`} actions={<Award className="w-4 h-4 text-[#D7B158]" />}>
        <div className="space-y-2 text-xs">
          {rows.length === 0 && <p className="py-4 text-center text-[var(--bwos-muted,#516075)]">No commissions recorded yet.</p>}
          {rows.map((r) => (
            <div key={r.id} className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="font-bold">{r.advisor_name || 'Advisor'} · {r.permanent_ref || r.commission_no}</div>
                <div className="text-[11px] text-[var(--bwos-muted,#516075)]">
                  Advisor share {fmtMoney(r.advisorShareAed)} of {fmtMoney(r.grossCommissionAed)} from the bank
                </div>
              </div>
              <div className="flex items-center gap-2">
                <StatusBadge status={r.status || 'Pending'} />
                {isOwner && r.status === 'Pending' && (
                  <ActionButton variant="secondary" size="sm" icon={<CheckCircle2 className="w-3 h-3" />} onClick={() => approve(String(r.id))}>Approve</ActionButton>
                )}
                {isOwner && r.status === 'Approved' && (
                  <ActionButton variant="primary" size="sm" icon={<Wallet className="w-3 h-3" />} onClick={() => pay(String(r.id))}>Mark paid</ActionButton>
                )}
              </div>
            </div>
          ))}
        </div>
      </SectionCard>
      <AgentPayouts />
    </div>
  );
}
