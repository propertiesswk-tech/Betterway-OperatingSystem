import React, { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { BookOpen, Check, ChevronDown, ChevronUp, Repeat, RotateCcw } from 'lucide-react';
import { apiPost } from '../../lib/api';
import { becomeDemoPerson, loadDemoGuide, useDemoProgress, type DemoGuideData } from '../../lib/demo';
import { useToast } from '../../lib/toast';
import { ActionButton, ModalDialog } from '../../ui/kit';
import { StaffPhoto } from '../ui/staff-photo';

const BUTTON = 'inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg text-xs font-semibold text-white hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-white cursor-pointer whitespace-nowrap';

/** The strip above every page of the demo account: who you are now, the steps you are on, and the way back. */
export function DemoBar() {
  const toast = useToast();
  const { pathname } = useLocation();
  const [guide, setGuide] = useState<DemoGuideData | null>(null);
  const [people, setPeople] = useState(false);
  const [restart, setRestart] = useState(false);
  const [open, setOpen] = useState(true);
  const [busy, setBusy] = useState('');
  const { now, start, mark } = useDemoProgress();

  useEffect(() => {
    loadDemoGuide().then(setGuide).catch(() => {});
  }, []);

  const me = guide?.people.find((p) => p.seat === guide.me);
  const scenario = guide?.scenarios.find((s) => s.id === now);

  async function become(seat: string) {
    setBusy(seat);
    try {
      start('');
      await becomeDemoPerson(seat);
    } catch (e) {
      setBusy('');
      toast.error(e);
    }
  }
  async function startAgain() {
    setBusy('restart');
    try {
      await apiPost('/api/demo/start-again', {});
      window.location.assign('/');
    } catch (e) {
      setBusy('');
      toast.error(e);
    }
  }

  return (
    <div className="relative z-30 bg-[#0A3D32] text-white print:hidden" data-testid="demo-bar">
      <div className="flex items-center gap-1 px-3 sm:px-4 min-h-10 py-1">
        <p className="flex-1 min-w-0 truncate text-xs">
          <span className="font-bold text-[#ECD9A2]">Demo</span>
          <span className="hidden md:inline"> · Invented data, nothing leaves this system</span>
          {me ? <span> · You are <strong>{me.name}</strong><span className="hidden lg:inline">, {me.title}</span></span> : null}
        </p>
        <button type="button" className={BUTTON} onClick={() => setPeople(true)}>
          <Repeat className="w-3.5 h-3.5" aria-hidden />
          <span className="hidden sm:inline">Be somebody else</span>
          <span className="sm:hidden">Switch</span>
        </button>
        {pathname !== '/demo-guide' ? (
          <Link to="/demo-guide" className={BUTTON}>
            <BookOpen className="w-3.5 h-3.5" aria-hidden />
            Scenarios
          </Link>
        ) : null}
        <button type="button" className={BUTTON} onClick={() => setRestart(true)} aria-label="Start the demo again">
          <RotateCcw className="w-3.5 h-3.5" aria-hidden />
          <span className="hidden sm:inline">Start again</span>
        </button>
      </div>

      {scenario && pathname !== '/demo-guide' ? (
        <section aria-label="What to try" className="border-t border-white/15 bg-[#0E5140] px-3 sm:px-4 py-2 text-sm">
          <div className="flex items-center gap-2">
            <button type="button" className="flex-1 min-w-0 flex items-center gap-2 text-left font-semibold min-h-8 cursor-pointer" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
              {open ? <ChevronUp className="w-4 h-4 shrink-0" aria-hidden /> : <ChevronDown className="w-4 h-4 shrink-0" aria-hidden />}
              <span className="truncate">{scenario.title}</span>
            </button>
            <button type="button" className={BUTTON} onClick={() => mark(scenario.id, true)}>
              <Check className="w-3.5 h-3.5" aria-hidden />
              Done
            </button>
          </div>
          {open ? (
            <div className="pl-6 pb-1 text-[13px] leading-relaxed max-w-4xl">
              <p className="text-white/85">{scenario.story}</p>
              <ol className="mt-1 list-decimal pl-4 space-y-0.5">
                {scenario.steps.map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ol>
            </div>
          ) : null}
        </section>
      ) : null}

      <ModalDialog open={people} onClose={() => setPeople(false)} title="Who do you want to be?" subtitle="Everybody sees other pages and other data. Nine people work in the demo company.">
        <ul className="grid sm:grid-cols-2 gap-2">
          {guide?.people.map((p) => (
            <li key={p.seat}>
              <button
                type="button"
                disabled={p.seat === guide.me || !!busy}
                onClick={() => void become(p.seat)}
                className="w-full h-full text-left flex items-start gap-3 p-3 rounded-xl border border-[var(--bwos-border,rgba(7,14,26,0.12))] hover:border-[#0E6954] disabled:opacity-60 disabled:hover:border-[var(--bwos-border,rgba(7,14,26,0.12))] cursor-pointer disabled:cursor-default"
              >
                <StaffPhoto name={p.name} size={36} exact />
                <span className="min-w-0">
                  <span className="block text-sm font-semibold">{p.name}{p.seat === guide.me ? ' (now)' : ''}</span>
                  <span className="block text-xs text-[var(--bwos-emerald,#0E6954)] font-medium">{p.title}</span>
                  <span className="block text-xs text-[var(--bwos-muted,#516075)] mt-0.5">{busy === p.seat ? 'Opening…' : p.about}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </ModalDialog>
      <ModalDialog
        open={restart}
        onClose={() => setRestart(false)}
        title="Start the demo again?"
        maxWidth="max-w-md"
        footer={
          <>
            <ActionButton variant="secondary" onClick={() => setRestart(false)}>Cancel</ActionButton>
            <ActionButton variant="primary" disabled={busy === 'restart'} onClick={() => void startAgain()}>{busy === 'restart' ? 'Starting…' : 'Start again'}</ActionButton>
          </>
        }
      >
        <p className="text-sm">Everything that was changed in the demo is gone and the company looks as it did at the beginning. Others who are in the demo now see that too.</p>
      </ModalDialog>
    </div>
  );
}
