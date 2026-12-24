import React, { useCallback, useEffect, useState } from 'react';
import { Flag } from 'lucide-react';
import { REPORT_DECISIONS, type ReportDecision, type ReportStatus } from '@shared/staff-reports';
import { apiGet, apiPost } from '../../../lib/api';
import { fmtDate, fmtDateTime } from '../../../lib/format';
import { extractErrorMessage } from '../../../lib/http-messages';
import { useLiveReload } from '../../../lib/live';
import { useToast } from '../../../lib/toast';
import { AREA, Field, INPUT, MUTED, Pill, type Tone } from '../../../components/staff/bits';
import { ActionButton, EmptyState, ErrorBox, ModalDialog, SectionCard, SkeletonRows } from '../../../ui/kit';
import { usePaged } from '../../../components/paging';

interface Report {
  id: number;
  userId: number;
  name: string;
  from: string;
  to: string;
  concern: string;
  details: string;
  snapshot: { totals?: Record<string, number>; points?: string[] };
  status: ReportStatus;
  reportedBy: string;
  at: string;
  decision: string;
  decisionNote: string;
  decidedBy: string;
  decidedAt: string | null;
  notes: Array<{ id: number; author: string; body: string; at: string }>;
  canDecide: boolean;
  canReply: boolean;
}

const STATUS_TONE: Record<ReportStatus, Tone> = { 'Sent to Owners': 'amber', 'More information asked': 'gold', 'Action taken': 'emerald', Closed: 'slate' };

export function ReportsPanel({ openId, onOpen, onOpenPerson }: { openId: number | null; onOpen: (id: number | null) => void; onOpenPerson: (id: number) => void }) {
  const [data, setData] = useState<{ owner: boolean; warningLevels: string[]; reports: Report[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      setData(await apiGet('/api/v1/staff-reports'));
      setError(null);
    } catch (e) {
      setError(extractErrorMessage(e, 'Could not load the reports'));
    }
  }, []);
  useEffect(() => void load(), [load]);
  useLiveReload(load, ['team']);
  const open = data?.reports.find((r) => r.id === openId) ?? null;

  const reportsPage = usePaged(data?.reports);

  if (error) return <ErrorBox message={error} onRetry={() => void load()} />;
  if (!data) return <SkeletonRows rows={5} />;
  return (
    <SectionCard title={data.owner ? 'Reports from managers' : 'Reports you sent'}>
      {data.reports.length ? (
        <>
          <ul className="divide-y divide-[var(--bwos-border,rgba(7,14,26,0.08))]" data-testid="staff-reports">
            {reportsPage.rows.map((r) => (
              <li key={r.id}>
                <button type="button" onClick={() => onOpen(r.id)} className="flex w-full flex-wrap items-center justify-between gap-2 py-3 text-left cursor-pointer hover:opacity-80">
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold">{r.name} · {r.concern}</span>
                    <span className={`block text-xs ${MUTED}`}>{fmtDate(r.from)} to {fmtDate(r.to)} · from {r.reportedBy} on {fmtDateTime(r.at)}</span>
                  </span>
                  <span className="flex flex-wrap gap-1.5">
                    {r.decision ? <Pill tone="navy">{r.decision}</Pill> : null}
                    <Pill tone={STATUS_TONE[r.status] ?? 'slate'}>{data.owner && r.status === 'Sent to Owners' ? 'Waiting for you' : r.status}</Pill>
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {reportsPage.pager}
        </>
      ) : (
        <EmptyState icon={<Flag className="w-5 h-5" />} title="No reports yet" description="Open a person in Team today and choose “Report to the Owners”. The report and its answer then show here." />
      )}
      {open ? <ReportView key={`${open.id}-${open.status}-${open.notes.length}`} r={open} levels={data.warningLevels} onClose={() => onOpen(null)} onChanged={load} onOpenPerson={onOpenPerson} /> : null}
    </SectionCard>
  );
}

function ReportView({ r, levels, onClose, onChanged, onOpenPerson }: { r: Report; levels: string[]; onClose: () => void; onChanged: () => void; onOpenPerson: (id: number) => void }) {
  const toast = useToast();
  const [decision, setDecision] = useState<ReportDecision | ''>('');
  const [note, setNote] = useState('');
  const [reply, setReply] = useState('');
  const [level, setLevel] = useState(levels.find((l) => /first/i.test(l)) ?? levels[0] ?? '');
  const [improvement, setImprovement] = useState('');
  const [reviewDate, setReviewDate] = useState('');
  const [busy, setBusy] = useState(false);
  const t = r.snapshot.totals;

  async function run(job: () => Promise<unknown>, done: string) {
    setBusy(true);
    try {
      await job();
      toast.success(done);
      onChanged();
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  }
  const decide = (e: React.FormEvent) => {
    e.preventDefault();
    void run(() => apiPost(`/api/v1/staff-reports/${r.id}/decide`, { decision, note, ...(decision === 'Written warning' ? { level, improvement, reviewDate: reviewDate || null } : {}) }), 'Decision saved');
  };

  return (
    <ModalDialog open onClose={onClose} title={`${r.name}: ${r.concern}`} subtitle={`${fmtDate(r.from)} to ${fmtDate(r.to)} · reported by ${r.reportedBy} on ${fmtDateTime(r.at)}`}>
      <div className="space-y-4 text-sm" data-testid="staff-report-view">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Pill tone={STATUS_TONE[r.status] ?? 'slate'}>{r.status}</Pill>
          <ActionButton size="sm" onClick={() => onOpenPerson(r.userId)}>Open full activity</ActionButton>
        </div>
        <p className="whitespace-pre-wrap">{r.details}</p>
        {t ? (
          <dl className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
            {([['Days in', `${t.daysIn} of ${t.workingDays}`], ['Days late', t.daysLate], ['Calls', t.calls], ['Follow-ups', t.followUps], ['Work recorded', t.workLogged], ['Plan done', `${t.planDone} of ${t.planned}`], ['New leads', t.enquiries], ['Tasks finished', t.tasksDone]] as const).map(([k, v]) => (
              <div key={k} className="rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] px-3 py-2"><dt className={MUTED}>{k}</dt><dd className="font-semibold">{v}</dd></div>
            ))}
          </dl>
        ) : null}
        {r.notes.map((n) => (
          <div key={n.id} className="rounded-xl border border-[var(--bwos-border,rgba(7,14,26,0.1))] px-3 py-2 text-xs">
            <div className="font-semibold">{n.author} <span className={`font-normal ${MUTED}`}>{fmtDateTime(n.at)}</span></div>
            <p className="mt-1 whitespace-pre-wrap">{n.body}</p>
          </div>
        ))}
        {r.decision ? (
          <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/8 px-3 py-2 text-xs">
            <div className="font-semibold">{r.decision} · {r.decidedBy} on {fmtDateTime(r.decidedAt)}</div>
            {r.decisionNote ? <p className="mt-1 whitespace-pre-wrap">{r.decisionNote}</p> : null}
          </div>
        ) : null}

        {r.canReply ? (
          <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); void run(() => apiPost(`/api/v1/staff-reports/${r.id}/notes`, { body: reply }), 'Sent to the Owners'); }}>
            <Field label={r.status === 'More information asked' ? 'Your answer to the Owners' : 'Add something to the report'}>
              <textarea required minLength={2} rows={3} value={reply} onChange={(e) => setReply(e.target.value)} className={AREA} />
            </Field>
            <div className="text-right"><ActionButton type="submit" variant="primary" size="sm" loading={busy}>Send</ActionButton></div>
          </form>
        ) : null}

        {r.canDecide ? (
          <form className="space-y-3 border-t border-[var(--bwos-border,rgba(7,14,26,0.1))] pt-4" onSubmit={decide} data-testid="report-decision">
            <fieldset className="space-y-2">
              <legend className="mb-1 text-xs font-semibold">What do you want to do?</legend>
              {(Object.keys(REPORT_DECISIONS) as ReportDecision[]).map((d) => (
                <label key={d} className={`flex items-start gap-2.5 rounded-xl border px-3 py-2 cursor-pointer ${decision === d ? 'border-[#0E6954] bg-[#0E6954]/6' : 'border-[var(--bwos-border,rgba(7,14,26,0.1))]'}`}>
                  <input type="radio" name="decision" required checked={decision === d} onChange={() => setDecision(d)} className="mt-0.5" />
                  <span><span className="block text-xs font-semibold">{d}</span><span className={`block text-xs ${MUTED}`}>{REPORT_DECISIONS[d]}</span></span>
                </label>
              ))}
            </fieldset>
            {decision === 'Written warning' ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Level"><select value={level} onChange={(e) => setLevel(e.target.value)} className={INPUT}>{levels.map((l) => <option key={l}>{l}</option>)}</select></Field>
                <Field label="Check again on"><input type="date" value={reviewDate} onChange={(e) => setReviewDate(e.target.value)} className={INPUT} /></Field>
                <Field label="What must change" className="sm:col-span-2"><textarea rows={2} value={improvement} onChange={(e) => setImprovement(e.target.value)} className={AREA} /></Field>
              </div>
            ) : null}
            {decision ? (
              <Field label={decision === 'Ask for more information' ? 'Your question' : decision === 'Written warning' ? 'What happened (printed in the warning)' : decision === 'Say well done' ? 'Your message to them' : 'Note'}>
                <textarea required={decision !== 'No action'} minLength={decision === 'No action' ? 0 : 3} rows={3} value={note} onChange={(e) => setNote(e.target.value)} className={AREA} />
              </Field>
            ) : null}
            <div className="flex justify-end"><ActionButton type="submit" variant="primary" loading={busy} disabled={!decision}>Save decision</ActionButton></div>
          </form>
        ) : null}
      </div>
    </ModalDialog>
  );
}
