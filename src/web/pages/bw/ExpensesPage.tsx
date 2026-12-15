import React, { useEffect, useState } from 'react';
import { Plus, Wallet } from 'lucide-react';
import { apiGet, apiPost } from '../../lib/api';
import { fmtDate, fmtMoney } from '../../lib/format';
import { useToast } from '../../lib/toast';
import { ActionButton, PageHeader, SectionCard } from '../../ui/kit';

export function ExpensesPage() {
  const toast = useToast();
  const [expenses, setExpenses] = useState<Array<Record<string, unknown>>>([]);
  const [desc, setDesc] = useState('');
  const [amount, setAmount] = useState('');
  const [category, setCategory] = useState('OFFICE_DESK');

  async function load() {
    try {
      const res = await apiGet<{ expenses?: Array<Record<string, unknown>> }>('/api/finance/expenses');
      setExpenses(res?.expenses || []);
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiPost('/api/finance/expenses', {
        description: desc.trim(),
        amount_aed: Number(amount) || 0,
        category,
      });
      setDesc('');
      setAmount('');
      toast.success('Expense recorded');
      load();
    } catch (err) {
      toast.error(err);
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader eyebrow="Finance Administration" title="Expenses & Petty Cash" subtitle="DIFC office operations, courier, valuation logistics & brokerage costs." />
      <SectionCard title="Log New Expense">
        <form onSubmit={submit} className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
          <input required value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="Expense Description" className="h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]" />
          <input required type="number" step="any" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="Amount (AED)" className="h-10 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]" />
          <select value={category} onChange={(e) => setCategory(e.target.value)} className="h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]">
            <option value="OFFICE_DESK">Office & DIFC</option>
            <option value="VALUATION_TRAVEL">Valuation Travel</option>
            <option value="MARKETING">Marketing & Portal</option>
            <option value="GOVERNMENT_FEES">Government & Licensing</option>
          </select>
          <ActionButton type="submit" variant="primary" icon={<Plus className="w-3.5 h-3.5" />}>Record Expense</ActionButton>
        </form>
      </SectionCard>
      <SectionCard title={`Expense Ledger (${expenses.length})`} actions={<Wallet className="w-4 h-4 text-[#0E6954]" />}>
        <div className="space-y-2 text-xs">
          {expenses.map((x, i) => (
            <div key={String(x.id || i)} className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex items-center justify-between">
              <div>
                <div className="font-bold">{String(x.description || 'Expense')}</div>
                <div className="text-[11px] opacity-70">{String(x.category || '')} • {fmtDate(x.created_at)}</div>
              </div>
              <div className="font-mono font-bold text-[#0E6954]">{fmtMoney(x.amount_aed || 0)}</div>
            </div>
          ))}
        </div>
      </SectionCard>
    </div>
  );
}
