import React, { useCallback, useEffect, useState } from 'react';
import { Headset, PhoneCall, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { apiDelete, apiGet, apiPost } from '../../lib/api';
import { fmtDateTime, fmtMoney } from '../../lib/format';
import { useToast } from '../../lib/toast';
import { ActionButton, EmptyState, PageHeader, SectionCard, StatTile, StatusBadge } from '../../ui/kit';
import { useLiveReload } from '../../lib/live';

interface DeskTodayResponse {
  todayDubai?: string;
  counts?: {
    case: number;
    bank_login: number;
    valuation: number;
    noc: number;
    contact: number;
    total: number;
  };
  totalLoanVolumeAed?: number;
  entries?: Array<Record<string, unknown>>;
}

export function AdvisorDeskPage() {
  const toast = useToast();
  const [todayStats, setTodayStats] = useState<DeskTodayResponse>({});
  const [entries, setEntries] = useState<Array<Record<string, unknown>>>([]);
  const [kind, setKind] = useState<'case' | 'bank_login' | 'valuation' | 'noc' | 'contact'>('contact');
  const [contactName, setContactName] = useState('');
  const [title, setTitle] = useState('');
  const [bankName, setBankName] = useState('Emirates NBD');
  const [loanAed, setLoanAed] = useState('1800000');
  const [context, setContext] = useState('');

  const load = useCallback(async () => {
    const [t, e] = await Promise.all([
      apiGet<DeskTodayResponse>('/api/advisor-desk/today').catch(() => null),
      apiGet<{ entries?: Array<Record<string, unknown>> }>('/api/advisor-desk/entries').catch(() => null),
    ]);
    if (t) setTodayStats(t);
    setEntries(Array.isArray(e?.entries) ? e.entries : []);
  }, []);

  useEffect(() => {
    load();
  }, [load]);
  useLiveReload(load, ['tasks', 'leads', 'cases', 'day']);

  async function logTouch(e: React.FormEvent) {
    e.preventDefault();
    if (!contactName.trim() && !title.trim()) return;
    try {
      await apiPost('/api/advisor-desk/entries', {
        kind,
        title: title.trim() || `${contactName.trim()} — ${kind.replace(/_/g, ' ')}`,
        contact_name: contactName.trim(),
        bank_name: bankName,
        loan_amount_aed: Number(loanAed) || 0,
        context: context.trim(),
        status: 'Open',
      });
      setContactName('');
      setTitle('');
      setContext('');
      toast.success('Advisor Desk activity logged');
      load();
    } catch (err) {
      toast.error(err);
    }
  }

  async function removeEntry(id: string) {
    try {
      await apiDelete(`/api/advisor-desk/entries/${encodeURIComponent(id)}`);
      load();
    } catch (err) {
      toast.error(err);
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Origination Activity"
        title="Advisor Desk"
        subtitle="Daily borrower calls, case logins, valuations, NOC checkpoints & follow-up log."
        actions={
          <ActionButton variant="secondary" size="sm" icon={<RefreshCw className="w-3.5 h-3.5" />} onClick={load}>
            Refresh
          </ActionButton>
        }
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatTile label="Today's Desk Entries" value={todayStats.counts?.total ?? 0} tone="emerald" icon={<Headset className="w-4 h-4" />} />
        <StatTile label="Contacts & Calls" value={todayStats.counts?.contact ?? 0} tone="navy" icon={<PhoneCall className="w-4 h-4" />} />
        <StatTile label="Cases & Bank Logins" value={(todayStats.counts?.case ?? 0) + (todayStats.counts?.bank_login ?? 0)} tone="amber" />
        <StatTile label="Today Loan Volume" value={fmtMoney(todayStats.totalLoanVolumeAed ?? 0)} tone="gold" />
      </div>

      <SectionCard title="Log New Advisor Desk Entry">
        <form onSubmit={logTouch} className="grid grid-cols-1 sm:grid-cols-12 gap-3 text-xs">
          <select
            value={kind}
            onChange={(e) => setKind(e.target.value as typeof kind)}
            className="sm:col-span-2 h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
          >
            <option value="contact">Client Contact</option>
            <option value="case">New Case</option>
            <option value="bank_login">Bank Login</option>
            <option value="valuation">Valuation</option>
            <option value="noc">NOC / Trustee</option>
          </select>
          <input
            required
            value={contactName}
            onChange={(e) => setContactName(e.target.value)}
            placeholder="Borrower Full Name"
            className="sm:col-span-3 h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
          />
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Summary Title (optional)"
            className="sm:col-span-2 h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
          />
          <input
            type="number"
            value={loanAed}
            onChange={(e) => setLoanAed(e.target.value)}
            placeholder="Est. Loan AED"
            className="sm:col-span-2 h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
          />
          <input
            value={context}
            onChange={(e) => setContext(e.target.value)}
            placeholder="Discussion notes & next step…"
            className="sm:col-span-2 h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
          />
          <div className="sm:col-span-1">
            <ActionButton type="submit" variant="primary" size="md" className="w-full" icon={<Plus className="w-4 h-4" />}>
              Log
            </ActionButton>
          </div>
        </form>
      </SectionCard>

      <SectionCard title={`Recent Desk Entries (${entries.length})`}>
        {entries.length === 0 ? (
          <EmptyState title="No advisor desk entries yet" description="Log your first client touchpoint above." />
        ) : (
          <div className="space-y-2 text-xs">
            {entries.map((entry, idx) => (
              <div
                key={String(entry.id || idx)}
                className="p-3.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex flex-wrap items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="font-bold">
                    {String(entry.contact_name || entry.title || 'Borrower')}{' '}
                    <span className="font-normal text-[11px] opacity-70">• {String(entry.kind || 'contact').toUpperCase()}</span>
                  </div>
                  {Boolean(entry.context) && <div className="text-[11px] opacity-80 mt-0.5">{String(entry.context)}</div>}
                  <div className="text-[10px] opacity-60 mt-0.5">{fmtDateTime(entry.created_at)}</div>
                </div>
                <div className="flex items-center gap-2">
                  {Number(entry.loan_amount_aed) > 0 && (
                    <span className="font-mono font-semibold text-[#0E6954]">{fmtMoney(entry.loan_amount_aed)}</span>
                  )}
                  <StatusBadge status={entry.status || 'Open'} />
                  {Boolean(entry.id) && (
                    <button
                      type="button"
                      onClick={() => removeEntry(String(entry.id))}
                      className="p-1 text-rose-600 cursor-pointer"
                      aria-label="Delete entry"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </SectionCard>
    </div>
  );
}
