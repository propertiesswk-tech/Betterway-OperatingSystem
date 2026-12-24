import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ContactRound } from 'lucide-react';
import { apiGet } from '../../lib/api';
import { fmtRelativeTime } from '../../lib/format';
import { extractErrorMessage } from '../../lib/http-messages';
import { useMeta } from '../../lib/meta';
import { isLiveReload, useLiveReload } from '../../lib/live';
import { Chips, dayLabel, INPUT, MUTED, Pill, TH, TR } from '../../components/staff/bits';
import { ActionButton, EmptyState, ErrorBox, PageHeader, SectionCard, SkeletonRows, TabsBar } from '../../ui/kit';

interface Row {
  id: number;
  ref: string;
  name: string;
  phone: string;
  person: string;
  status: string;
  source: string;
  detail: string;
  last: string;
  lastAt: string | null;
  next: string | null;
  late: boolean;
  givenAt: string;
}
interface Data {
  rows: Row[];
  people: Array<{ id: number; name: string }>;
  summary: Array<{ id: number; name: string; leads: number; leadsNew: number; overdue: number; numbers: number; numbersNew: number; /** In a team the viewer leads, so their calling numbers are shown. */ callsShown: boolean }>;
  total: number;
  page: number;
  pages: number;
}
type Kind = 'leads' | 'numbers';
type State = 'all' | 'new' | 'contacted' | 'overdue';

/** Every lead and calling number given to the people this person leads. */
export function TeamLeadsPage() {
  const [kind, setKind] = useState<Kind>('leads');
  const [state, setState] = useState<State>('all');
  // Empty for everyone, 'others' for everyone but the viewer, or one person's id.
  const [person, setPerson] = useState('');
  const me = String(useMeta().user?.id ?? '');
  const [find, setFind] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const id = window.setTimeout(() => { setQ(find.trim()); setPage(1); }, 300);
    return () => window.clearTimeout(id);
  }, [find]);
  const load = useCallback(async () => {
    if (!isLiveReload()) setError(null);
    try {
      setData(await apiGet<Data>(`/api/v1/team-leads?${new URLSearchParams({ kind, state, person, q, page: String(page) })}`));
    } catch (e) {
      setError(extractErrorMessage(e, 'Could not load your team’s leads'));
    }
  }, [kind, state, person, q, page]);
  useEffect(() => void load(), [load]);
  useLiveReload(load, ['leads', 'calls', 'team']);
  const choose = <T,>(set: (v: T) => void) => (v: T) => { set(v); setPage(1); };

  return (
    <div className="space-y-5">
      <PageHeader eyebrow="Leads" title="Team Leads" subtitle="The leads of your people, and the calling numbers given to you and the teams you lead: who has each one, what happened last and what comes next." />
      {error ? <ErrorBox message={error} onRetry={() => void load()} /> : null}
      {data?.summary.length ? (
        <SectionCard title="By person" subtitle="Choose a name to see only theirs">
          <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4" data-testid="team-leads-people">
            {data.summary.map((p) => (
              <button key={p.id} type="button" aria-pressed={person === String(p.id)} onClick={() => choose(setPerson)(person === String(p.id) ? '' : String(p.id))} className={`rounded-xl border px-3 py-2.5 text-left cursor-pointer ${person === String(p.id) ? 'border-[#0E6954] bg-[#0E6954]/6' : 'border-[var(--bwos-border,rgba(7,14,26,0.1))] hover:bg-[var(--bwos-surface-2,#F6F4EF)]'}`}>
                <span className="block text-sm font-bold">{p.name}</span>
                <span className={`block text-xs ${MUTED}`}>{p.leads} {p.leads === 1 ? 'lead' : 'leads'}, {p.leadsNew} not contacted</span>
                {p.callsShown ? <span className={`block text-xs ${MUTED}`}>{p.numbers} numbers, {p.numbersNew} still to call</span> : null}
                {p.overdue ? <span className="mt-1 block text-xs font-semibold text-rose-700 dark:text-rose-300">{p.overdue} follow-ups past the date</span> : null}
              </button>
            ))}
          </div>
        </SectionCard>
      ) : null}
      <SectionCard
        title={data ? `${data.total} ${kind === 'leads' ? (data.total === 1 ? 'lead' : 'leads') : data.total === 1 ? 'number' : 'numbers'}` : ' '}
        actions={<TabsBar<Kind> value={kind} onChange={choose(setKind)} tabs={[{ id: 'leads', label: 'Leads' }, { id: 'numbers', label: 'Calling numbers' }]} />}
      >
        <div className="mb-2">
          <Chips label="Whose" value={person} onChange={choose(setPerson)} options={[{ value: '', label: 'Everyone' }, { value: me, label: 'Only mine' }, { value: 'others', label: 'My team’s' }]} />
        </div>
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <Chips<State> label="Show" value={state} onChange={choose(setState)} options={[{ value: 'all', label: 'All' }, { value: 'new', label: kind === 'leads' ? 'Not contacted' : 'Still to call' }, { value: 'contacted', label: 'Contacted' }, { value: 'overdue', label: 'Follow-up past the date' }]} />
          <select value={person === me || person === 'others' ? '' : person} onChange={(e) => choose(setPerson)(e.target.value)} aria-label="Person" className={`${INPUT} sm:w-48`}>
            <option value="">Choose a person</option>
            {data?.people.filter((p) => String(p.id) !== me).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Client or phone" aria-label="Search" className={`${INPUT} sm:w-48`} />
        </div>
        {!data && !error ? <SkeletonRows rows={6} /> : null}
        {data && !data.rows.length ? <EmptyState icon={<ContactRound className="w-5 h-5" />} title="Nothing here" description="Try another filter, or ask HR or the office admin to give your team leads or numbers." /> : null}
        {data?.rows.length ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-xs" data-testid="team-leads">
              <thead><tr>{['Client', 'With', 'Status', 'What happened last', 'Next', 'Given'].map((h) => <th key={h} className={TH}>{h}</th>)}</tr></thead>
              <tbody>
                {data.rows.map((r) => (
                  <tr key={r.id} className={TR}>
                    <td className="py-2 pr-3">
                      {kind === 'leads' ? <Link to={`/e/leads/${r.id}`} className="font-semibold hover:text-[#0E6954] hover:underline">{r.name}</Link> : <span className="font-semibold">{r.name}</span>}
                      <div className={MUTED}>{[r.phone, r.ref].filter(Boolean).join(' · ')}</div>
                      {r.detail ? <div className={MUTED}>{r.detail}</div> : null}
                    </td>
                    <td className="py-2 pr-3 whitespace-nowrap">{r.person}</td>
                    <td className="py-2 pr-3"><Pill tone={/^new/i.test(r.status) ? 'gold' : 'navy'}>{r.status}</Pill><div className={`mt-1 ${MUTED}`}>{r.source}</div></td>
                    <td className="py-2 pr-3 max-w-[280px]">{r.last ? <>{r.last}<div className={MUTED}>{fmtRelativeTime(r.lastAt ?? '')}</div></> : <span className={MUTED}>Nothing yet</span>}</td>
                    <td className={`py-2 pr-3 whitespace-nowrap ${r.late ? 'font-semibold text-rose-700 dark:text-rose-300' : ''}`}>{r.next ? dayLabel(r.next) : <span className={MUTED}>Not set</span>}</td>
                    <td className={`py-2 whitespace-nowrap ${MUTED}`}>{r.givenAt ? dayLabel(r.givenAt.slice(0, 10)) : ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
        {data && data.pages > 1 ? (
          <div className="mt-3 flex items-center justify-between gap-2 text-xs">
            <ActionButton size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Previous</ActionButton>
            <span>Page {data.page} of {data.pages}</span>
            <ActionButton size="sm" disabled={page >= data.pages} onClick={() => setPage((p) => p + 1)}>Next</ActionButton>
          </div>
        ) : null}
      </SectionCard>
    </div>
  );
}
