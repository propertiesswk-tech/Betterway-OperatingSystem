import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, CheckCircle2, Search } from 'lucide-react';
import { ACADEMY_MODULES, CALL_SCRIPTS, CLIENT_SCENARIOS, HOW_TO_GUIDES, type AcademyModule } from '@shared/academy';
import { apiGet, apiPost } from '../../lib/api';
import { useToast } from '../../lib/toast';
import { ActionButton, EmptyState, ModalDialog, SectionCard } from '../../ui/kit';
import { StatusPill } from '../os/UiKit';

const CARD = 'rounded-2xl border border-[var(--bwos-border,rgba(7,14,26,0.1))] bg-[var(--bwos-surface-2,#F6F4EF)] p-4';
const MUTED = 'text-[var(--bwos-muted,#5E6B7B)]';

function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <label className="relative block w-full sm:w-72">
      <span className="sr-only">{placeholder}</span>
      <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 opacity-60" />
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="h-9 w-full rounded-xl border border-[var(--bwos-border,rgba(7,14,26,0.14))] bg-[var(--bwos-surface-2,#F6F4EF)] pl-9 pr-3 text-sm"
      />
    </label>
  );
}

const matches = (item: unknown, q: string) => !q.trim() || JSON.stringify(item).toLowerCase().includes(q.trim().toLowerCase());

/** One module in full: the guide, the example and the test. */
function ModuleReader({ mod, onClose, onPassed }: { mod: AcademyModule; onClose: () => void; onPassed: () => void }) {
  const toast = useToast();
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [result, setResult] = useState<{ scorePct: number; correct: number; total: number; passed: boolean } | null>(null);
  const [busy, setBusy] = useState(false);

  async function grade() {
    setBusy(true);
    try {
      const r = await apiPost<NonNullable<typeof result>>('/api/academy/quiz', { moduleId: mod.id, answers });
      setResult(r);
      onPassed();
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <ModalDialog open onClose={onClose} title={`${mod.number}. ${mod.title}`} subtitle={`${mod.level} · about ${mod.durationMin} minutes`} maxWidth="max-w-3xl">
      <div className="space-y-6 text-sm leading-relaxed" data-testid="academy-module">
        <div className="max-w-[70ch] space-y-3">
          {mod.plainEnglishGuide.map((p, i) => (
            <p key={i}>{p}</p>
          ))}
        </div>
        <div className={CARD}>
          <h3 className="font-bold">Example</h3>
          <p className="mt-1 max-w-[70ch]">{mod.realExample}</p>
        </div>
        <div>
          <h3 className="font-bold">Remember</h3>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            {mod.keyTakeaways.map((k) => (
              <li key={k}>{k}</li>
            ))}
          </ul>
        </div>
        <div className="space-y-4">
          <h3 className="font-bold">Test yourself (pass mark 80%)</h3>
          {mod.quiz.map((q, qi) => (
            <fieldset key={q.id} className="space-y-1.5">
              <legend className="mb-1 font-semibold">
                {qi + 1}. {q.question}
              </legend>
              {q.options.map((o, oi) => {
                const right = result && q.correctIndex === oi;
                const wrong = result && answers[q.id] === oi && !right;
                return (
                  <label
                    key={o}
                    className={`flex cursor-pointer items-start gap-2 rounded-xl border px-3 py-2 ${
                      right ? 'border-emerald-600 bg-emerald-500/10' : wrong ? 'border-rose-600 bg-rose-500/10' : 'border-[var(--bwos-border,rgba(7,14,26,0.12))]'
                    }`}
                  >
                    <input type="radio" name={q.id} className="mt-1" disabled={!!result} checked={answers[q.id] === oi} onChange={() => setAnswers((a) => ({ ...a, [q.id]: oi }))} />
                    <span>{o}</span>
                  </label>
                );
              })}
              {result && <p className={`text-xs ${MUTED}`}>{q.explanation}</p>}
            </fieldset>
          ))}
          {result ? (
            <div className="flex flex-wrap items-center gap-3" role="status">
              <p className="font-bold">
                {result.passed ? 'Passed' : 'Not yet'}: {result.correct} of {result.total} ({result.scorePct}%)
              </p>
              {!result.passed && (
                <ActionButton
                  onClick={() => {
                    setResult(null);
                    setAnswers({});
                  }}
                >
                  Try again
                </ActionButton>
              )}
            </div>
          ) : (
            <ActionButton variant="primary" loading={busy} disabled={mod.quiz.some((q) => answers[q.id] === undefined)} onClick={() => void grade()}>
              Check my answers
            </ActionButton>
          )}
        </div>
      </div>
    </ModalDialog>
  );
}

export function ModulesTab() {
  const [q, setQ] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [scores, setScores] = useState<Record<string, number>>({});
  const load = useCallback(() => {
    apiGet<{ progress: Array<{ lesson_id: string; quiz_score: number | null }> }>('/api/academy/progress')
      .then((r) => setScores(Object.fromEntries(r.progress.map((p) => [p.lesson_id, p.quiz_score ?? 0]))))
      .catch(() => undefined); // Scores are extra: the modules can be read without them.
  }, []);
  useEffect(load, [load]);

  const shown = useMemo(() => ACADEMY_MODULES.filter((m) => matches(m, q)), [q]);
  const passed = ACADEMY_MODULES.filter((m) => (scores[`quiz:${m.id}`] ?? 0) >= 80).length;
  const open = ACADEMY_MODULES.find((m) => m.id === openId);
  return (
    <SectionCard title={`Course modules (${passed} of ${ACADEMY_MODULES.length} passed)`} subtitle="Read a module, then take its short test." actions={<SearchBox value={q} onChange={setQ} placeholder="Search the modules" />}>
      {shown.length === 0 && <EmptyState title="Nothing found" description="Try another word, such as card, visa or valuation." />}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {shown.map((m) => {
          const score = scores[`quiz:${m.id}`];
          return (
            <button key={m.id} type="button" onClick={() => setOpenId(m.id)} className={`${CARD} cursor-pointer space-y-1.5 text-left transition-colors hover:border-[#0E6954]`}>
              <span className={`flex items-center justify-between gap-2 text-xs ${MUTED}`}>
                Module {m.number} · {m.level} · {m.durationMin} min
                {score != null && <StatusPill label={score >= 80 ? 'Passed' : `${score}%`} tone={score >= 80 ? 'emerald' : 'slate'} />}
              </span>
              <span className="block text-sm font-bold">{m.title}</span>
              <span className="block text-sm">{m.summary}</span>
            </button>
          );
        })}
      </div>
      {open && <ModuleReader key={open.id} mod={open} onClose={() => setOpenId(null)} onPassed={load} />}
    </SectionCard>
  );
}

const Lines = ({ title, items }: { title: string; items: string[] }) => (
  <div>
    <h4 className="font-semibold">{title}</h4>
    <ul className="mt-1 list-disc space-y-1 pl-5">
      {items.map((i) => (
        <li key={i}>{i}</li>
      ))}
    </ul>
  </div>
);

export function ScenariosTab() {
  const [q, setQ] = useState('');
  const [group, setGroup] = useState('All');
  const groups = ['All', ...new Set(CLIENT_SCENARIOS.map((s) => s.group))];
  const shown = CLIENT_SCENARIOS.filter((s) => (group === 'All' || s.group === group) && matches(s, q));
  return (
    <SectionCard title={`Client scenarios (${shown.length})`} subtitle="Read the client first and decide what you would do. Then open the answer." actions={<SearchBox value={q} onChange={setQ} placeholder="Search the scenarios" />}>
      <div className="mb-4 flex flex-wrap gap-2">
        {groups.map((g) => (
          <ActionButton key={g} size="sm" variant={g === group ? 'primary' : 'secondary'} aria-pressed={g === group} onClick={() => setGroup(g)}>
            {g}
          </ActionButton>
        ))}
      </div>
      {shown.length === 0 && <EmptyState title="Nothing found" />}
      <div className="space-y-3">
        {shown.map((s) => (
          <details key={s.id} className={`${CARD} text-sm`}>
            <summary className="cursor-pointer">
              <span className="font-bold">{s.title}</span>
              <span className="mt-1 block">{s.client}</span>
            </summary>
            <div className="mt-4 grid grid-cols-1 gap-4 leading-relaxed md:grid-cols-3">
              <Lines title="Ask" items={s.ask} />
              <Lines title="Numbers" items={s.numbers} />
              <Lines title="Plan" items={s.plan} />
            </div>
            <p className="mt-4">
              <strong>Avoid:</strong> {s.avoid}
            </p>
          </details>
        ))}
      </div>
    </SectionCard>
  );
}

export function ScriptsTab() {
  return (
    <SectionCard title={`Call scripts (${CALL_SCRIPTS.length})`} subtitle="Read them aloud, then say them in your own words. The order matters more than the exact sentence.">
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        {CALL_SCRIPTS.map((s) => (
          <article key={s.id} className={`${CARD} space-y-3 text-sm`}>
            <div>
              <h3 className="font-bold">{s.title}</h3>
              <p className={`text-xs ${MUTED}`}>{s.when}</p>
            </div>
            <dl className="space-y-2">
              {s.lines.map((l, i) => (
                <div key={i} className="grid grid-cols-[3.5rem_1fr] gap-2">
                  <dt className={`text-xs font-semibold leading-5 ${l.who === 'You' ? 'text-[#0E6954] dark:text-[#8ADBC4]' : MUTED}`}>{l.who}</dt>
                  <dd className={l.who === 'Do' ? 'italic' : ''}>{l.text}</dd>
                </div>
              ))}
            </dl>
            <p>
              <strong>Tip:</strong> {s.tip}
            </p>
          </article>
        ))}
      </div>
    </SectionCard>
  );
}

export function HowToTab() {
  const [q, setQ] = useState('');
  const shown = HOW_TO_GUIDES.filter((g) => matches(g, q));
  return (
    <SectionCard title={`How to use the OS and the phone app (${shown.length})`} actions={<SearchBox value={q} onChange={setQ} placeholder="What do you want to do?" />}>
      {shown.length === 0 && <EmptyState title="Nothing found" description="Try another word, such as leave, document or call." />}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {shown.map((g) => (
          <article key={g.id} className={`${CARD} flex flex-col gap-2 text-sm`}>
            <h3 className="flex items-start gap-2 font-bold">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#0E6954] dark:text-[#8ADBC4]" />
              {g.title}
            </h3>
            <p className={MUTED}>
              {g.why} ({g.place})
            </p>
            <ol className="list-decimal space-y-1 pl-5">
              {g.steps.map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ol>
            {g.webPath && (
              <Link to={g.webPath} className="mt-auto inline-flex items-center gap-1 pt-1 font-semibold text-[#0E6954] hover:underline dark:text-[#8ADBC4]">
                Open it <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            )}
          </article>
        ))}
      </div>
    </SectionCard>
  );
}
