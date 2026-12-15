import React, { useCallback, useEffect, useState } from 'react';
import { Headset, PhoneCall, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { apiDelete, apiGet, apiPost } from '../../lib/api';
import { fmtDateTime, fmtMoney } from '../../lib/format';
import { useToast } from '../../lib/toast';
import { ActionButton, EmptyState, PageHeader, SectionCard, StatTile, StatusBadge } from '../../ui/kit';

export function AdvisorDeskPage() {
  const toast = useToast();
  const [todayStats, setTodayStats] = useState<Record<string, unknown>>({});
  const [entries, setEntries] = useState<Array<Record<string, unknown>>>([]);
  const [clientName, setClientName] = useState('');
  const [channel, setChannel] = useState('CALL');
  const [loanAed, setLoanAed] = useState('1800000');
  const [notes, setNotes] = useState('');

  const load = useCallback(async () => {
    const [t, e] = await Promise.all([
      apiGet<Record<string, unknown>>('/api/advisor-desk/today').catch(() => null),
      apiGet<{ entries?: Array<Record<string, unknown>>; rows?: Array<Record<string, unknown>> }>('/api/advisor-desk/entries').catch(() => null),
    ]);
    setTodayStats(t || {});
    setEntries(e?.entries || e?.rows || []);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function logTouch(e: React.FormEvent) {
    e.preventDefault();
    if (!clientName.trim()) return;
    try {
      await apiPost('/api/advisor-desk/entries', {
        client_name: clientName.trim(),
        channel,
        loan_amount_aed: Number(loanAed) || 0,
        notes: notes.trim(),
        status: 'FOLLOW_UP',
      });
      setClientName('');
      setNotes('');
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
        subtitle="Daily borrower calls, pre-qualification touchpoints, developer walk-ins & follow-up log."
        actions={
          <ActionButton variant="secondary" size="sm" icon={<RefreshCw className="w-3.5 h-3.5" />} onClick={load}>
            Refresh
          </ActionButton>
        }
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatTile label="Today's Touches" value={Number(todayStats.touchesToday ?? entries.length)} tone="emerald" icon={<Headset className="w-4 h-4" />} />
        <StatTile label="Calls Completed" value={Number(todayStats.callsToday ?? 0)} tone="navy" icon={<PhoneCall className="w-4 h-4" />} />
        <StatTile label="Follow-Ups Open" value={Number(todayStats.followUpsDue ?? 0)} tone="amber" />
        <StatTile label="Qualified Today" value={Number(todayStats.qualifiedToday ?? 0)} tone="gold" />
      </div>

      <SectionCard title="Log New Advisor Touchpoint">
        <form onSubmit={logTouch} className="grid grid-cols-1 sm:grid-cols-12 gap-3 text-xs">
          <input
            required
            value={clientName}
            onChange={(e) => setClientName(e.target.value)}
            placeholder="Borrower Full Name"
            className="sm:col-span-3 h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
          />
          <select
            value={channel}
            onChange={(e) => setChannel(e.target.value)}
            className="sm:col-span-2 h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
          >
            <option value="CALL">Phone Call</option>
            <option value="WHATSAPP">WhatsApp</option>
            <option value="MEETING">DIFC / Site Meeting</option>
            <option value="EMAIL">Email Proposal</option>
          </select>
          <input
            type="number"
            value={loanAed}
            onChange={(e) => setLoanAed(e.target.value)}
            placeholder="Est. Loan AED"
            className="sm:col-span-2 h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
          />
          <input
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Discussion notes & next step…"
            className="sm:col-span-3 h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
          />
          <div className="sm:col-span-2">
            <ActionButton type="submit" variant="primary" size="md" className="w-full" icon={<Plus className="w-4 h-4" />}>
              Log Touch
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
                    {String(entry.client_name || 'Borrower')}{' '}
                    <span className="font-normal text-[11px] opacity-70">• {String(entry.channel || 'CALL')}</span>
                  </div>
                  {Boolean(entry.notes) && <div className="text-[11px] opacity-80 mt-0.5">{String(entry.notes)}</div>}
                  <div className="text-[10px] opacity-60 mt-0.5">{fmtDateTime(entry.created_at)}</div>
                </div>
                <div className="flex items-center gap-2">
                  {Number(entry.loan_amount_aed) > 0 && (
                    <span className="font-mono font-semibold text-[#0E6954]">{fmtMoney(entry.loan_amount_aed)}</span>
                  )}
                  <StatusBadge status={entry.status || 'FOLLOW_UP'} />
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
