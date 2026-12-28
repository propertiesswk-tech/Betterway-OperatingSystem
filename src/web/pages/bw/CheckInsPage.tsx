import React, { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ShieldCheck, Trash2, Wifi } from 'lucide-react';
import { kmText, mapLink, type CheckInRow, type LeftRow, type VisitRow } from '@shared/check-in';
import { apiGet, apiPost } from '../../lib/api';
import { extractErrorMessage } from '../../lib/http-messages';
import { useLiveReload } from '../../lib/live';
import { currentPlace } from '../../lib/place';
import { useToast } from '../../lib/toast';
import { usePaged } from '../../components/paging';
import { ProofPhoto, REVIEW_LABEL, Reasons, VISIT_TONE, VisitDetails } from '../../components/staff/VisitDetails';
import { AREA, dayLabel, dubaiTime, Field, INPUT, MUTED, Pill } from '../../components/staff/bits';
import { ActionButton, EmptyState, ErrorBox, ModalDialog, PageHeader, SectionCard, SkeletonRows, TabsBar } from '../../ui/kit';

interface Board {
  date: string;
  today: string;
  checkIns: { waiting: CheckInRow[]; day: CheckInRow[]; left: LeftRow[] };
  visits: { waiting: VisitRow[]; day: VisitRow[] };
  network: { known: string[]; here: string | null; here_is_office: boolean; likely: Array<{ address: string; people: number }> } | null;
}
type Tab = 'waiting' | 'day' | 'visits' | 'network';

function PlaceLine({ c }: { c: CheckInRow }) {
  const where = [c.proof, c.distanceM !== null && `${kmText(c.distanceM)} from the office`, c.accuracyM !== null && `exact to ${kmText(c.accuracyM)}`, c.phone].filter(Boolean).join(' · ');
  return (
    <p className={`text-xs ${MUTED}`}>
      {where}
      {c.lat !== null && c.lng !== null && (
        <>
          {' · '}
          <a href={mapLink(c.lat, c.lng)} target="_blank" rel="noreferrer" className="font-semibold text-[#0E6954] underline dark:text-emerald-300">
            Open the map
          </a>
        </>
      )}
    </p>
  );
}

function CheckInCard({ c, onDone }: { c: CheckInRow; onDone: () => void }) {
  const toast = useToast();
  const [refuse, setRefuse] = useState(false);
  const [note, setNote] = useState('');
  const [timeAgreed, setTimeAgreed] = useState(false);
  const [acceptPhone, setAcceptPhone] = useState(false);
  const [busy, setBusy] = useState(false);
  const waiting = c.status === 'Waiting for approval';

  async function answer(approve: boolean) {
    setBusy(true);
    try {
      await apiPost(`/api/v1/attendance/approvals/${c.id}`, { approve, note, timeAgreed, acceptPhone });
      toast.success(approve ? `The check-in of ${c.name} counts` : `The check-in of ${c.name} was not accepted`);
      setRefuse(false);
      onDone();
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <article className="flex flex-col gap-4 rounded-2xl border border-[var(--bwos-border,rgba(7,14,26,0.1))] bg-[var(--bwos-surface,#FFFFFF)] p-4 sm:flex-row" data-testid="check-in-card">
      <ProofPhoto url={c.photoUrl} sign={c.sign} name={c.name} />
      <div className="min-w-0 flex-1 space-y-2 text-sm">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="font-bold">{c.name}</h3>
          <span className="tabular-nums">
            {dayLabel(c.date)}, {c.time}
          </span>
          {c.lateMinutes > 0 && <Pill tone="amber">{`${c.lateMinutes} min late`}</Pill>}
          {!waiting && <Pill tone={c.status === 'Not accepted' ? 'crimson' : 'emerald'}>{c.status}</Pill>}
        </div>
        {c.sign && <p className={`text-xs ${MUTED}`}>The photo must show {c.sign}.</p>}
        {c.notes && <p>{c.notes}</p>}
        <Reasons reasons={c.reasons} />
        <PlaceLine c={c} />
        {c.decidedBy && (
          <p className={`text-xs ${MUTED}`}>
            {c.decidedBy}
            {c.answer ? `: ${c.answer}` : ''}
          </p>
        )}
        {waiting && c.canDecide && (
          <div className="space-y-2 text-xs">
            {c.lateMinutes > 0 && (
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={timeAgreed} onChange={(e) => setTimeAgreed(e.target.checked)} />
                The time was agreed: do not count it as late
              </label>
            )}
            {c.newPhone && (
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={acceptPhone} onChange={(e) => setAcceptPhone(e.target.checked)} />
                This is their own new phone from now on
              </label>
            )}
          </div>
        )}
        {c.canDecide && (
          <div className="flex flex-wrap gap-2 pt-1">
            {c.status !== 'Counted' && c.status !== 'Approved' && (
              <ActionButton variant="primary" size="sm" loading={busy && !refuse} disabled={busy} onClick={() => void answer(true)}>
                Approve
              </ActionButton>
            )}
            {c.status !== 'Not accepted' && (
              <ActionButton size="sm" disabled={busy} onClick={() => setRefuse(true)}>
                Do not accept
              </ActionButton>
            )}
          </div>
        )}
      </div>
      <ModalDialog
        open={refuse}
        onClose={() => setRefuse(false)}
        title={`Do not accept the check-in of ${c.name}?`}
        subtitle="It does not count for the day or for the salary. The person reads your reason and can check in again."
        maxWidth="max-w-md"
        footer={
          <ActionButton variant="danger" loading={busy} disabled={note.trim().length < 3} onClick={() => void answer(false)}>
            Send the answer
          </ActionButton>
        }
      >
        <Field label="Reason">
          <textarea rows={3} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} className={AREA} />
        </Field>
      </ModalDialog>
    </article>
  );
}

function VisitLine({ v, onOpen }: { v: VisitRow; onOpen: () => void }) {
  const r = REVIEW_LABEL[v.review];
  return (
    <div className="flex flex-wrap items-start justify-between gap-3 rounded-2xl border border-[var(--bwos-border,rgba(7,14,26,0.1))] p-4 text-sm">
      <div className="min-w-0 space-y-1">
        <div className="font-bold">
          {v.name}: {v.place}
        </div>
        <p className={`text-xs ${MUTED}`}>{[v.purpose || v.outcome, `started ${dubaiTime(v.startedAt)}`, v.arrivedAt && `arrived ${dubaiTime(v.arrivedAt)}`, v.endedAt && `finished ${dubaiTime(v.endedAt)}`].filter(Boolean).join(' · ')}</p>
        <Reasons reasons={v.reasons} />
      </div>
      <div className="flex items-center gap-2">
        <Pill tone={r?.tone ?? VISIT_TONE[v.state]}>{r?.label ?? v.state}</Pill>
        <ActionButton size="sm" onClick={onOpen}>
          Open the visit
        </ActionButton>
      </div>
    </div>
  );
}

function OfficeNetwork({ net, onDone }: { net: NonNullable<Board['network']>; onDone: () => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState('');
  async function change(what: string, payload: () => Promise<object>) {
    setBusy(what);
    try {
      await apiPost('/api/v1/attendance/office-network', await payload());
      toast.success('Saved. The Owners are told.');
      onDone();
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy('');
    }
  }
  return (
    <SectionCard title="Office internet" subtitle="A check-in from the office internet counts at once. The server sees the address itself, so a phone at home cannot pretend.">
      <div className="space-y-4 text-sm">
        {net.known.length ? (
          <ul className="space-y-2">
            {net.known.map((a) => (
              <li key={a} className="flex items-center justify-between gap-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] px-3 py-2">
                <span className="min-w-0 break-all font-mono text-xs">{a}</span>
                <ActionButton size="sm" icon={<Trash2 className="h-3.5 w-3.5" />} loading={busy === a} onClick={() => void change(a, async () => ({ remove: a }))}>
                  Remove address
                </ActionButton>
              </li>
            ))}
          </ul>
        ) : (
          <p>No office internet is saved yet. Until then staff scan the reception code, or their check-in waits for approval.</p>
        )}
        {!net.here_is_office && (
          <div className="space-y-2">
            <ActionButton variant="primary" icon={<Wifi className="h-4 w-4" />} loading={busy === 'here'} onClick={() => void change('here', currentPlace)}>
              This is the office internet
            </ActionButton>
            <p className={`text-xs ${MUTED}`}>Press it when you are in the office and on its Wi-Fi. Your connection now: {net.here ?? 'not known'}. Your location is checked.</p>
          </div>
        )}
        {net.likely.map((l) => (
          <div key={l.address} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#D7B158]/50 px-3 py-2 text-xs">
            <span>
              {l.people} people scanned the reception code from <b className="font-mono">{l.address}</b>. This is most likely the office.
            </span>
            <ActionButton size="sm" loading={busy === l.address} onClick={() => void change(l.address, async () => ({ address: l.address }))}>
              Add this address
            </ActionButton>
          </div>
        ))}
      </div>
    </SectionCard>
  );
}

export function CheckInsPage() {
  const [params, setParams] = useSearchParams();
  const tab = (['waiting', 'day', 'visits', 'network'] as const).find((t) => t === params.get('tab')) ?? 'waiting';
  const [date, setDate] = useState('');
  const [data, setData] = useState<Board | null>(null);
  const [err, setErr] = useState('');
  const [visit, setVisit] = useState<number | null>(null);
  const load = useCallback(() => apiGet<Board>(`/api/v1/attendance/approvals${date ? `?date=${date}` : ''}`).then((r) => (setData(r), setErr('')), (e) => setErr(extractErrorMessage(e, 'The check-ins could not be loaded'))), [date]);
  useEffect(() => {
    void load();
  }, [load]);
  useLiveReload(load, ['attendance', 'field']);
  const waiting = usePaged(data?.checkIns.waiting, { size: 12 });
  const day = usePaged(data?.checkIns.day, { size: 12, key: date });

  if (err && !data) return <ErrorBox message={err} onRetry={load} />;
  if (!data) return <SkeletonRows rows={8} />;
  const pickDay = (
    <label className="flex items-center gap-2 text-xs font-semibold">
      Day
      <input type="date" max={data.today} value={data.date} onChange={(e) => setDate(e.target.value)} className={`${INPUT} w-auto`} />
    </label>
  );
  return (
    <div className="space-y-5">
      <PageHeader eyebrow="HR & Team" title="Check-ins to Approve" subtitle="Compare the face, the hand sign and the place. A check-in that waits does not count yet." />
      <TabsBar<Tab>
        value={tab}
        onChange={(t) => setParams(t === 'waiting' ? {} : { tab: t }, { replace: true })}
        tabs={[
          { id: 'waiting', label: 'Waiting', count: data.checkIns.waiting.length },
          { id: 'visits', label: 'Visits', count: data.visits.waiting.length },
          { id: 'day', label: 'All check-ins' },
          ...(data.network ? [{ id: 'network' as const, label: 'Office internet' }] : []),
        ]}
      />
      {/* Without it nearly everybody waits, so it is not hidden behind its tab. */}
      {tab === 'waiting' && data.network && !data.network.known.length && <OfficeNetwork net={data.network} onDone={load} />}
      {tab === 'waiting' &&
        (data.checkIns.waiting.length ? (
          <div className="space-y-3">
            {waiting.rows.map((c) => (
              <CheckInCard key={c.id} c={c} onDone={load} />
            ))}
            {waiting.pager}
          </div>
        ) : (
          <EmptyState icon={<ShieldCheck className="h-6 w-6" />} title="Nothing waits for you" description="Check-ins from outside the office, from a new phone or with something odd appear here." />
        ))}
      {tab === 'day' && (
        <SectionCard title={dayLabel(data.date)} actions={pickDay}>
          <div className="space-y-3">
            {day.rows.map((c) => (
              <CheckInCard key={c.id} c={c} onDone={load} />
            ))}
            {!data.checkIns.day.length && <p className={`text-sm ${MUTED}`}>Nobody of your people checked in on this day.</p>}
            {day.pager}
            {data.checkIns.left.length > 0 && (
              <div className="space-y-1.5 pt-2">
                <h3 className="text-sm font-bold">Checked out</h3>
                {data.checkIns.left.map((l) => (
                  <div key={l.id} className="text-sm">
                    <b>{l.name}</b> <span className="tabular-nums">{l.time}</span>
                    <Reasons reasons={l.reasons} />
                  </div>
                ))}
              </div>
            )}
          </div>
        </SectionCard>
      )}
      {tab === 'visits' && (
        <>
          <SectionCard title="To check" subtitle="Visits where something does not fit together.">
            <div className="space-y-3">
              {data.visits.waiting.map((v) => (
                <VisitLine key={v.id} v={v} onOpen={() => setVisit(v.id)} />
              ))}
              {!data.visits.waiting.length && <p className={`text-sm ${MUTED}`}>No visit waits for you.</p>}
            </div>
          </SectionCard>
          <SectionCard title={`Visits on ${dayLabel(data.date)}`} actions={pickDay}>
            <div className="space-y-3">
              {data.visits.day.map((v) => (
                <VisitLine key={v.id} v={v} onOpen={() => setVisit(v.id)} />
              ))}
              {!data.visits.day.length && <p className={`text-sm ${MUTED}`}>No other visits on this day.</p>}
            </div>
          </SectionCard>
        </>
      )}
      {tab === 'network' && data.network && <OfficeNetwork net={data.network} onDone={load} />}
      {visit !== null && <VisitDetails id={visit} onClose={() => setVisit(null)} onDone={load} />}
    </div>
  );
}
