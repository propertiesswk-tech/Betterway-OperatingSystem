import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Wallet } from 'lucide-react';
import { apiGet, apiPost } from '../lib/api';
import { fmtMoney } from '../lib/format';
import { useToast } from '../lib/toast';
import { ActionButton, SectionCard } from '../ui/kit';

export function HomeExpenseSheet() {
  const toast = useToast();
  const [items, setItems] = useState<Array<{ id: string; description: string; amount_aed: number; category?: string }>>([]);
  const [desc, setDesc] = useState('');
  const [amount, setAmount] = useState('');

  async function load() {
    try {
      const res = await apiGet<{ ok?: boolean; expenses?: Array<{ id: string; description: string; amount_aed: number; category?: string }> }>(
        '/api/finance/expenses',
      );
      setItems(Array.isArray(res?.expenses) ? res.expenses.slice(0, 4) : []);
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function submitExpense(e: React.FormEvent) {
    e.preventDefault();
    const num = Number(amount);
    if (!desc.trim() || !Number.isFinite(num) || num <= 0) return;
    try {
      await apiPost('/api/finance/expenses', {
        description: desc.trim(),
        amount_aed: num,
        category: 'OFFICE_DESK',
      });
      setDesc('');
      setAmount('');
      toast.success('Expense logged to finance ledger');
      load();
    } catch (err) {
      toast.error(err);
    }
  }

  return (
    <SectionCard
      title="Quick Expense Entry"
      subtitle="DIFC valuation transport, courier & client hospitality"
      actions={
        <Link to="/expenses" className="text-xs font-semibold text-[#0E6954] dark:text-[#D7B158] hover:underline">
          Full Ledger →
        </Link>
      }
    >
      <form onSubmit={submitExpense} className="grid grid-cols-1 sm:grid-cols-12 gap-2 mb-3">
        <input
          type="text"
          value={desc}
          onChange={(e) => setDesc(e.target.value)}
          placeholder="Description…"
          className="sm:col-span-6 h-9 px-3 rounded-xl text-xs bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.12))]"
        />
        <input
          type="number"
          min="1"
          step="any"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          placeholder="AED"
          className="sm:col-span-3 h-9 px-3 rounded-xl text-xs bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.12))]"
        />
        <div className="sm:col-span-3">
          <ActionButton type="submit" variant="secondary" size="sm" className="w-full" icon={<Wallet className="w-3.5 h-3.5" />}>
            Log
          </ActionButton>
        </div>
      </form>
      <div className="space-y-1.5">
        {items.map((x) => (
          <div
            key={x.id}
            className="flex items-center justify-between text-xs px-2.5 py-1.5 rounded-lg bg-[var(--bwos-surface-2,#F6F4EF)]"
          >
            <span className="truncate">{x.description}</span>
            <span className="font-mono font-semibold shrink-0 ml-2">{fmtMoney(x.amount_aed)}</span>
          </div>
        ))}
      </div>
    </SectionCard>
  );
}
