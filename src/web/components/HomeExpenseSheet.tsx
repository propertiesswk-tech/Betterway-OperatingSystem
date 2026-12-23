import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Wallet } from 'lucide-react';
import { apiGet, apiPost } from '../lib/api';
import { fmtMoney } from '../lib/format';
import { useToast } from '../lib/toast';
import { ActionButton, SectionCard, StatusBadge } from '../ui/kit';
import { useLiveReload } from '../lib/live';

interface QuickExpenseItem {
  id: number | string;
  description: string;
  amount_aed: number;
  total_aed?: number;
  category?: string;
  payment_mode?: string;
  status?: string;
}

export function HomeExpenseSheet() {
  const toast = useToast();
  const [items, setItems] = useState<QuickExpenseItem[]>([]);
  const [desc, setDesc] = useState('');
  const [amount, setAmount] = useState('');
  const [category, setCategory] = useState('Office supplies');
  const [paymentMode, setPaymentMode] = useState('Petty Cash');
  const [vatRecoverable, setVatRecoverable] = useState(true);
  const [busy, setBusy] = useState(false);

  async function load() {
    try {
      const res = await apiGet<{ ok?: boolean; expenses?: QuickExpenseItem[] }>('/api/finance/expenses');
      setItems(Array.isArray(res?.expenses) ? res.expenses.slice(0, 5) : []);
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    load();
  }, []);
  useLiveReload(load, ['finance']);

  async function submitExpense(e: React.FormEvent) {
    e.preventDefault();
    const num = Number(amount);
    if (!desc.trim() || !Number.isFinite(num) || num <= 0) return;
    setBusy(true);
    try {
      await apiPost('/api/finance/expenses', {
        description: desc.trim(),
        amount_aed: num,
        category,
        payment_mode: paymentMode,
        vat_recoverable: vatRecoverable,
      });
      setDesc('');
      setAmount('');
      toast.success('Expense logged to finance cashbook');
      load();
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <SectionCard
      title="Quick Expense & Petty Cash Entry"
      subtitle="Valuation transport, courier, client hospitality & petty cash — synced live with /expenses"
      actions={
        <Link to="/expenses" className="text-xs font-semibold text-[#0E6954] dark:text-[#D7B158] hover:underline">
          Open Expenses & Petty Cash →
        </Link>
      }
    >
      <form onSubmit={submitExpense} className="space-y-2 mb-3 text-xs">
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
          <input
            type="text"
            value={desc}
            onChange={(e) => setDesc(e.target.value)}
            placeholder="Description (e.g., Valuation Taxi / Courier)…"
            className="sm:col-span-6 h-9 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.12))]"
          />
          <input
            type="number"
            min="1"
            step="any"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder="Net AED"
            className="sm:col-span-3 h-9 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.12))]"
          />
          <div className="sm:col-span-3">
            <ActionButton
              type="submit"
              variant="secondary"
              size="sm"
              loading={busy}
              className="w-full"
              icon={<Wallet className="w-3.5 h-3.5" />}
            >
              Add expense
            </ActionButton>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="h-8 px-2.5 rounded-lg bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.12))]"
          >
            <option value="Office supplies">Office supplies</option>
            <option value="Travel">Travel</option>
            <option value="Client Meeting">Client Meeting</option>
            <option value="Fuel">Fuel</option>
            <option value="Marketing">Marketing</option>
          </select>
          <select
            value={paymentMode}
            onChange={(e) => setPaymentMode(e.target.value)}
            className="h-8 px-2.5 rounded-lg bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.12))]"
          >
            <option value="Petty Cash">Petty Cash</option>
            <option value="Corporate Card">Corporate Card</option>
            <option value="Staff Reimbursement">Staff Reimbursement</option>
          </select>
          <label className="inline-flex items-center gap-1.5 font-semibold cursor-pointer">
            <input
              type="checkbox"
              checked={vatRecoverable}
              onChange={(e) => setVatRecoverable(e.target.checked)}
              className="accent-[#0E6954]"
            />
            <span>5% VAT</span>
          </label>
        </div>
      </form>
      <div className="space-y-1.5">
        {items.map((x) => (
          <div
            key={x.id}
            className="flex items-center justify-between gap-2 text-xs px-2.5 py-1.5 rounded-lg bg-[var(--bwos-surface-2,#F6F4EF)]"
          >
            <div className="min-w-0">
              <div className="truncate font-semibold">{x.description}</div>
              <div className="text-[10.5px] opacity-70 truncate">
                {x.category || 'Expense'} · {x.payment_mode || 'Corporate Card'}
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span className="font-mono font-semibold text-[#0E6954]">
                {fmtMoney(x.total_aed ?? x.amount_aed)}
              </span>
              {x.status && <StatusBadge status={x.status === 'Paid' || x.status === 'Approved' ? 'ACTIVE' : 'WARN'} label={x.status} />}
            </div>
          </div>
        ))}
      </div>
    </SectionCard>
  );
}
