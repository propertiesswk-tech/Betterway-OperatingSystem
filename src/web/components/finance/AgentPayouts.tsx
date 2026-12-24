import React, { useCallback, useEffect, useState } from 'react';
import { Plus, Wallet } from 'lucide-react';
import { apiDelete, apiGet, apiPost } from '../../lib/api';
import { fmtDate, fmtMoney } from '../../lib/format';
import { useLiveReload } from '../../lib/live';
import { useMeta } from '../../lib/meta';
import { useToast } from '../../lib/toast';
import { ActionButton, SectionCard, StatusBadge } from '../../ui/kit';
import { usePaged } from '../paging';

interface Payment {
  id: string;
  date: string;
  amount: number;
  method: string;
  reference: string;
  note: string;
}

interface Payout {
  id?: string;
  source?: 'case' | 'payout';
  agentName: string;
  agentType: string;
  clientName: string;
  caseRef: string;
  bank: string;
  loanAmount: number;
  commissionPct: number;
  commissionAmount: number;
  vatPct: number;
  status: string;
  dealDate: string;
  payments: Payment[];
  [key: string]: unknown;
}

const TYPES = ['External agent', 'Referral partner', 'Agency'];
const FIELD = 'w-full h-9 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]';
const BLANK = { agentName: '', agentType: TYPES[0]!, clientName: '', caseRef: '', bank: '', loanAmount: '', commissionPct: '0.25', commissionAmount: '' };
const r2 = (n: number) => Math.round(n * 100) / 100;
const dubaiToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai' }).format(new Date());

/** Same sums as the phone app: a fixed amount wins over the percentage, VAT on top, less what was paid. */
function figures(p: Payout) {
  const base = r2(Number(p.commissionAmount) > 0 ? Number(p.commissionAmount) : (Number(p.loanAmount) * Number(p.commissionPct)) / 100);
  const gross = r2(base + (base * Number(p.vatPct || 0)) / 100);
  const paid = r2((p.payments || []).reduce((s, x) => s + (Number(x.amount) || 0), 0));
  return { gross, paid, balance: r2(gross - paid) };
}

/** Payouts to outside agents, partners and agencies: the same list the phone app shows under Agent commissions. */
export function AgentPayouts() {
  const toast = useToast();
  const { user, isOwner, bwRole } = useMeta();
  const canEdit = isOwner || bwRole === 'OFFICE_ADMIN';
  const [rows, setRows] = useState<Payout[]>([]);
  const [form, setForm] = useState<typeof BLANK | null>(null);
  const [payFor, setPayFor] = useState<{ id: string; amount: string; reference: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await apiGet<{ rows?: Payout[] }>('/api/v1/office/commissions');
      setRows((res?.rows || []).filter((r) => r.source !== 'case'));
    } catch {
      /* the section stays empty for people without this list */
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  useLiveReload(load, ['office']);

  const save = async (record: Payout, done: string) => {
    setBusy(true);
    try {
      await apiPost('/api/v1/office/commissions', { record });
      toast.success(done);
      setForm(null);
      setPayFor(null);
      await load();
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  };

  const add = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form) return;
    const bank = { accountName: '', bankName: '', branch: '', accountNumber: '', iban: '', swift: '', ifsc: '', country: 'United Arab Emirates', currency: 'AED' };
    void save(
      {
        ...form,
        loanAmount: Number(form.loanAmount) || 0,
        commissionPct: Number(form.commissionPct) || 0,
        commissionAmount: Number(form.commissionAmount) || 0,
        agentUserId: '',
        agentCompany: '',
        agentPhone: '',
        agentEmail: '',
        agentBank: bank,
        vatPct: 5,
        currency: 'AED',
        dealDate: dubaiToday(),
        status: 'Pending',
        payments: [],
        notes: '',
        extra: {},
        createdBy: String(user?.id ?? ''),
      },
      'Payout added',
    );
  };

  const recordPayment = (row: Payout) => {
    const amount = Number(payFor?.amount) || 0;
    if (!(amount > 0)) return toast.error('Enter the amount paid');
    const payments = [...row.payments, { id: `pay-${Date.now()}`, date: dubaiToday(), amount, method: 'Bank transfer', reference: payFor?.reference || '', note: '' }];
    const left = figures({ ...row, payments }).balance;
    void save({ ...row, payments, status: left <= 0.009 ? 'Paid' : 'Partly paid' }, 'Payment recorded');
  };

  const remove = async (row: Payout) => {
    if (!window.confirm(`Delete the payout for ${row.agentName}?`)) return;
    try {
      await apiDelete(`/api/v1/office/commissions?id=${encodeURIComponent(String(row.id))}`);
      await load();
    } catch (err) {
      toast.error(err);
    }
  };

  const paged = usePaged(rows);

  if (!canEdit && !rows.length) return null;
  const input = (k: keyof typeof BLANK, label: string, type = 'text', required = false) => (
    <label className="space-y-1">
      <span className="font-semibold">{label}</span>
      <input
        type={type}
        step="any"
        min={type === 'number' ? 0 : undefined}
        required={required}
        value={form?.[k] ?? ''}
        onChange={(e) => setForm((f) => f && { ...f, [k]: e.target.value })}
        className={FIELD}
      />
    </label>
  );

  return (
    <SectionCard
      title={`Outside agents & partners (${rows.length})`}
      actions={
        canEdit && !form ? (
          <ActionButton variant="secondary" size="sm" icon={<Plus className="w-3 h-3" />} onClick={() => setForm(BLANK)}>
            Add payout
          </ActionButton>
        ) : undefined
      }
    >
      <div className="space-y-2 text-xs" data-testid="agent-payouts">
        {form && (
          <form onSubmit={add} className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end p-3 rounded-xl border border-[var(--bwos-border,rgba(7,14,26,0.14))]">
            {input('agentName', 'Agent name', 'text', true)}
            <label className="space-y-1">
              <span className="font-semibold">Type</span>
              <select value={form.agentType} onChange={(e) => setForm({ ...form, agentType: e.target.value })} className={FIELD}>
                {TYPES.map((t) => <option key={t}>{t}</option>)}
              </select>
            </label>
            {input('clientName', 'Client')}
            {input('caseRef', 'Case reference')}
            {input('bank', 'Bank')}
            {input('loanAmount', 'Loan (AED)', 'number')}
            {input('commissionPct', 'Commission % of loan', 'number')}
            {input('commissionAmount', 'Or a fixed amount (AED)', 'number')}
            <div className="flex gap-2 sm:col-span-4">
              <ActionButton type="submit" variant="primary" size="sm" loading={busy}>Save payout</ActionButton>
              <ActionButton variant="ghost" size="sm" onClick={() => setForm(null)}>Cancel</ActionButton>
            </div>
          </form>
        )}
        {rows.length === 0 && !form && <p className="py-4 text-center text-[var(--bwos-muted,#516075)]">No payouts to outside agents yet.</p>}
        {paged.rows.map((r) => {
          const f = figures(r);
          const last = r.payments[r.payments.length - 1];
          return (
            <div key={r.id} className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="font-bold">{[r.agentName, r.clientName || r.caseRef].filter(Boolean).join(' · ')}</div>
                <div className="text-[11px] text-[var(--bwos-muted,#516075)]">
                  Due {fmtMoney(f.gross)} incl. VAT · paid {fmtMoney(f.paid)} · balance {fmtMoney(f.balance)}
                  {last ? ` · last paid ${fmtDate(last.date)}` : ''}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge status={r.status} />
                {canEdit && payFor?.id === r.id ? (
                  <>
                    <input aria-label="Amount paid" type="number" step="any" min={0} value={payFor!.amount} onChange={(e) => setPayFor({ ...payFor!, amount: e.target.value })} className={`${FIELD} !w-28`} />
                    <input aria-label="Reference" placeholder="Reference" value={payFor!.reference} onChange={(e) => setPayFor({ ...payFor!, reference: e.target.value })} className={`${FIELD} !w-32`} />
                    <ActionButton variant="primary" size="sm" loading={busy} onClick={() => recordPayment(r)}>Save payment</ActionButton>
                    <ActionButton variant="ghost" size="sm" onClick={() => setPayFor(null)}>Cancel</ActionButton>
                  </>
                ) : canEdit ? (
                  <>
                    {f.balance > 0.009 && r.status !== 'Cancelled' && (
                      <ActionButton variant="secondary" size="sm" icon={<Wallet className="w-3 h-3" />} onClick={() => setPayFor({ id: String(r.id), amount: String(f.balance), reference: '' })}>
                        Record payment
                      </ActionButton>
                    )}
                    <ActionButton variant="ghost" size="sm" onClick={() => void remove(r)}>Delete</ActionButton>
                  </>
                ) : null}
              </div>
            </div>
          );
        })}
      </div>
      {paged.pager}
    </SectionCard>
  );
}
