import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, Check, Search, Smartphone } from 'lucide-react';
import type { DemoScenario } from '@shared/demo-guide';
import { becomeDemoPerson, loadDemoGuide, useDemoProgress, type DemoGuideData, type DemoPersonInfo } from '../../lib/demo';
import { extractErrorMessage } from '../../lib/http-messages';
import { useToast } from '../../lib/toast';
import { StaffPhoto } from '../../components/ui/staff-photo';
import { INPUT, MUTED } from '../../components/staff/bits';
import { ActionButton, EmptyState, ErrorBox, PageHeader, SkeletonRows } from '../../ui/kit';

/** Everything one can try in the demo account, page by page, with the person and the steps. */
export function DemoGuidePage() {
  const toast = useToast();
  const navigate = useNavigate();
  const [guide, setGuide] = useState<DemoGuideData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [area, setArea] = useState('my_day');
  const [seat, setSeat] = useState('');
  const [find, setFind] = useState('');
  const [busy, setBusy] = useState('');
  const { done, start, mark, forget } = useDemoProgress();

  const load = () =>
    loadDemoGuide(true)
      .then((g) => {
        setGuide(g);
        setError(null);
      })
      .catch((e) => setError(extractErrorMessage(e, 'The guide could not be loaded')));
  useEffect(() => void load(), []);

  const people = useMemo(() => new Map(guide?.people.map((p) => [p.seat, p])), [guide]);
  const words = find.trim().toLowerCase();
  const groups = useMemo(() => {
    if (!guide) return [];
    const hit = (s: DemoScenario, label: string) =>
      (!seat || s.seat === seat) && (!words || `${label} ${s.title} ${s.story} ${s.steps.join(' ')} ${people.get(s.seat)?.name ?? ''}`.toLowerCase().includes(words));
    return guide.areas
      .filter((a) => words || seat || a.id === area)
      .map((a) => ({ ...a, desks: a.desks.map((d) => ({ ...d, list: guide.scenarios.filter((s) => s.desk === d.id && hit(s, d.label)) })).filter((d) => d.list.length) }))
      .filter((a) => a.desks.length);
  }, [guide, area, seat, words, people]);

  async function open(s: DemoScenario) {
    if (!s.web) return;
    start(s.id);
    if (s.seat === guide?.me) return navigate(s.web);
    setBusy(s.id);
    try {
      await becomeDemoPerson(s.seat, s.web);
    } catch (e) {
      setBusy('');
      toast.error(e);
    }
  }

  const total = guide?.scenarios.length ?? 0;
  const finished = guide?.scenarios.filter((s) => done.has(s.id)).length ?? 0;
  const tab = (on: boolean) =>
    `shrink-0 min-h-9 px-3 rounded-lg text-sm font-semibold text-left cursor-pointer focus-visible:outline-2 focus-visible:outline-[#0E6954] ${on ? 'bg-[#0E6954] text-white' : 'hover:bg-[var(--bwos-surface-2,#EAE6DC)]'}`;

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Demo account"
        title="Try everything"
        subtitle="One company, nine people and a story for every page. Choose one, and the page opens as the right person with the steps on top. You can change, send and approve anything: it is all invented, and nothing leaves the demo."
      />
      {error ? <ErrorBox message={error} onRetry={() => void load()} /> : null}
      {!guide && !error ? <SkeletonRows rows={8} /> : null}
      {guide ? (
        <>
          <div className="flex flex-wrap items-end gap-3">
            <label className="flex-1 min-w-52 text-xs font-semibold">
              Find
              <span className="relative block mt-1">
                <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 opacity-60" aria-hidden />
                <input type="search" className={`${INPUT} pl-9`} value={find} onChange={(e) => setFind(e.target.value)} placeholder="Leave, valuation, invoice, WhatsApp…" />
              </span>
            </label>
            <label className="min-w-52 text-xs font-semibold">
              Person
              <select className={`${INPUT} mt-1`} value={seat} onChange={(e) => setSeat(e.target.value)}>
                <option value="">Everybody</option>
                {guide.people.map((p) => (
                  <option key={p.seat} value={p.seat}>{p.name}, {p.title}</option>
                ))}
              </select>
            </label>
            <div className="min-w-40 text-xs font-semibold" role="status">
              {finished} of {total} tried
              <div className="mt-1 h-2 rounded-full bg-[var(--bwos-surface-2,#E4DFD3)] overflow-hidden">
                <div className="h-full bg-[#0E6954]" style={{ width: `${total ? (finished / total) * 100 : 0}%` }} />
              </div>
              {finished ? <button type="button" className="mt-1.5 underline font-medium cursor-pointer" onClick={forget}>Forget what I tried</button> : null}
            </div>
          </div>

          <div className="lg:grid lg:grid-cols-[13rem_minmax(0,1fr)] lg:gap-6">
            <nav aria-label="Parts of the system" className="flex lg:flex-col gap-1 overflow-x-auto pb-2 mb-3 lg:mb-0 lg:sticky lg:top-4 lg:self-start">
              {guide.areas.map((a) => (
                <button key={a.id} type="button" aria-pressed={!words && !seat && area === a.id} className={tab(!words && !seat && area === a.id)} onClick={() => { setArea(a.id); setFind(''); setSeat(''); }}>
                  {a.title}
                </button>
              ))}
            </nav>
            <div className="space-y-8 min-w-0">
              {groups.length ? null : <EmptyState title="Nothing with these words" description="Try one word, or choose “Everybody”." />}
              {groups.map((a) => (
                <section key={a.id} aria-label={a.title} className="space-y-6">
                  {words || seat ? <h2 className="text-lg font-bold">{a.title}</h2> : null}
                  {a.desks.map((d) => (
                    <div key={d.id}>
                      <h3 className="text-base font-bold">{d.label}</h3>
                      <p className={`text-sm mb-2 ${MUTED}`}>{d.about}</p>
                      <ul className="divide-y divide-[var(--bwos-border,rgba(7,14,26,0.1))] border-y border-[var(--bwos-border,rgba(7,14,26,0.1))]">
                        {d.list.map((s) => (
                          <Scenario key={s.id} s={s} person={people.get(s.seat)} mine={s.seat === guide.me} busy={busy === s.id} tried={done.has(s.id)} onOpen={() => void open(s)} onTried={(v) => mark(s.id, v)} />
                        ))}
                      </ul>
                    </div>
                  ))}
                </section>
              ))}
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}

function Scenario({ s, person, mine, busy, tried, onOpen, onTried }: { s: DemoScenario; person?: DemoPersonInfo; mine: boolean; busy: boolean; tried: boolean; onOpen: () => void; onTried: (v: boolean) => void }) {
  const apps = [s.os ? 'Betterway OS' : '', s.inside ? 'Betterway Inside' : ''].filter(Boolean);
  const first = person?.name.split(' ')[0];
  return (
    <li className="py-4 grid gap-3 md:grid-cols-[minmax(0,1fr)_12rem]" data-testid={`demo-${s.id}`}>
      <div className="min-w-0">
        <div className="flex items-center gap-2 text-xs">
          <StaffPhoto name={person?.name} size={22} exact />
          <span className="font-semibold">{person?.name}</span>
          <span className={`truncate ${MUTED}`}>{person?.title}</span>
        </div>
        <h4 className="mt-1.5 text-sm font-bold">{s.title}</h4>
        <p className="text-sm mt-0.5">{s.story}</p>
        <ol className={`mt-2 list-decimal pl-5 space-y-1 text-sm ${MUTED}`}>
          {s.steps.map((x) => (
            <li key={x}>{x}</li>
          ))}
        </ol>
      </div>
      <div className="flex flex-wrap md:flex-col md:items-stretch gap-2 content-start">
        {s.web ? (
          <ActionButton variant="primary" size="sm" disabled={busy} onClick={onOpen} icon={<ArrowRight className="w-4 h-4" />}>
            {busy ? 'Opening…' : mine ? 'Open the page' : `Open as ${first}`}
          </ActionButton>
        ) : null}
        <button type="button" aria-pressed={tried} onClick={() => onTried(!tried)} className={`inline-flex items-center justify-center gap-1.5 min-h-8 px-3 rounded-lg text-xs font-semibold border cursor-pointer ${tried ? 'border-[#0E6954] text-[#0E6954] dark:text-[#7FD1B9]' : 'border-[var(--bwos-border,rgba(7,14,26,0.18))]'}`}>
          <Check className={`w-3.5 h-3.5 ${tried ? '' : 'opacity-40'}`} aria-hidden />
          {tried ? 'Tried' : 'Mark as tried'}
        </button>
        {apps.length ? (
          <p className={`flex items-start gap-1.5 text-xs ${MUTED}`}>
            <Smartphone className="w-3.5 h-3.5 mt-0.5 shrink-0" aria-hidden />
            {s.web ? 'Also in the app: ' : 'In the app: '}
            {apps.join(', ')}
          </p>
        ) : null}
      </div>
    </li>
  );
}
