import React, { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { BookOpen, HelpCircle, MousePointerClick, Search, X } from 'lucide-react';
import { type Explained, explainButton, explainField, guideFor } from '../../shared/guide';
import { SIDEBAR_CATALOG_ITEMS } from '../../shared/sidebar-catalog';
import type { WebEntityField } from '../lib/meta';
import { buttonName, buttonsOnScreen, closeGuide, fieldsOnScreen, isGuidePart, openGuide, pressableAt, subscribeGuide } from '../lib/guide';
import { ActionButton, TabsBar } from '../ui/kit';

type Tab = 'page' | 'buttons' | 'fields';
/** Every page of the menu with what it is for. */
const MENU = Object.fromEntries(SIDEBAR_CATALOG_ITEMS.map((i) => [i.label, i.description || '']));
const MUTED = 'text-[var(--bwos-muted,#5E6B7B)]';
const INK = 'text-[var(--bwos-ink,#070E1A)]';
const LINE = 'border-[var(--bwos-border,rgba(7,14,26,0.1))]';

/** What a button does, when to use it and what is good to know. */
function Explanation({ e }: { e: Explained }) {
  return (
    <>
      <p className={`text-[13px] font-bold ${INK}`}>{e.name.replace(/\s*[→←↗]\s*/g, ' ').trim()}</p>
      <p className={`mt-1 text-[13px] leading-relaxed ${INK}`}>{e.does}</p>
      {e.when && (
        <p className={`mt-1.5 text-xs leading-relaxed ${MUTED}`}>
          <b className="text-[#0E6954] dark:text-emerald-300">When to use it: </b>
          {e.when}
        </p>
      )}
      {e.note && (
        <p className={`mt-1.5 text-xs leading-relaxed ${MUTED}`}>
          <b className="text-[#6D5211] dark:text-[#ECD9A2]">Good to know: </b>
          {e.note}
        </p>
      )}
    </>
  );
}

const Heading = ({ children }: { children: React.ReactNode }) => <h3 className={`pb-1.5 pt-4 text-[13px] font-bold first:pt-0 ${INK}`}>{children}</h3>;

/** The button in the top bar. */
export function GuideButton() {
  return (
    <button type="button" onClick={openGuide} data-testid="guide-button" aria-label="Open Guide" className="inline-flex min-h-9 items-center gap-1.5 rounded-xl px-2 text-xs font-semibold hover:bg-[var(--bwos-surface-2,#EAE6DC)] cursor-pointer">
      <HelpCircle className="h-4 w-4 text-[#0E6954] dark:text-[#D7B158]" />
      <span className="hidden lg:inline">Guide</span>
    </button>
  );
}

/**
 * The guide of the page you are on: what it is for, every button, every box to fill in, and a mode in
 * which pressing a button explains it instead of doing it.
 */
export function GuidePanel({ path, fieldsOf }: { path?: string; fieldsOf?: WebEntityField[] }) {
  const { pathname } = useLocation();
  const where = path || pathname;
  const [open, setOpen] = useState(false);
  const [pointing, setPointing] = useState(false);
  const [tab, setTab] = useState<Tab>('page');
  const [find, setFind] = useState('');
  const [buttons, setButtons] = useState<{ page: string[]; bar: string[] }>({ page: [], bar: [] });
  const [fields, setFields] = useState<ReturnType<typeof fieldsOnScreen>>([]);
  const [asked, setAsked] = useState<{ e: Explained; x: number; y: number } | null>(null);
  const [ring, setRing] = useState<DOMRect | null>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const guide = guideFor(where);

  useEffect(() => subscribeGuide(setOpen), []);

  // Read the page again each time it changes while the guide is open.
  useEffect(() => {
    if (!open) return;
    const read = () => {
      setButtons(buttonsOnScreen());
      setFields(fieldsOnScreen());
    };
    read();
    const id = window.setInterval(read, 1500);
    return () => window.clearInterval(id);
  }, [open, where]);

  useEffect(() => {
    if (open && !pointing) closeRef.current?.focus();
  }, [open, pointing]);

  useEffect(() => {
    setAsked(null);
    setFind('');
  }, [where]);

  useEffect(() => {
    if (!open && !pointing) return;
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key !== 'Escape') return;
      if (pointing) stop();
      else closeGuide();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, pointing]);

  // While pointing, a press is caught before the button hears it, so nothing is sent, saved or deleted.
  useEffect(() => {
    if (!pointing) return;
    const ours = (t: EventTarget | null) => t instanceof Element && isGuidePart(t);
    const swallow = (ev: Event) => {
      if (ours(ev.target)) return;
      ev.preventDefault();
      ev.stopPropagation();
    };
    const press = (ev: MouseEvent) => {
      if (ours(ev.target)) return;
      swallow(ev);
      const el = pressableAt(ev.target as Element);
      const box = (ev.target as Element).closest?.('label, input, select, textarea') as HTMLInputElement | null;
      if (el) setAsked({ e: explainButton(buttonName(el), where, MENU), x: ev.clientX, y: ev.clientY });
      else if (box) {
        const label = ((box.labels?.[0] as HTMLElement | undefined)?.innerText || box.getAttribute('aria-label') || box.getAttribute('placeholder') || box.innerText || 'This box').split('\n')[0].replace(/[*:]+\s*$/, '');
        setAsked({ e: { name: label, does: explainField({ label, required: box.required }), when: '', note: '', from: 'page' }, x: ev.clientX, y: ev.clientY });
      } else setAsked(null);
    };
    const over = (ev: MouseEvent) => {
      const el = ev.target instanceof Element ? pressableAt(ev.target) : null;
      setRing(el ? el.getBoundingClientRect() : null);
    };
    const quiet = ['pointerdown', 'mousedown', 'mouseup', 'pointerup', 'touchend', 'submit'] as const;
    window.addEventListener('click', press, true);
    window.addEventListener('mouseover', over, true);
    quiet.forEach((n) => window.addEventListener(n, swallow, true));
    document.documentElement.style.cursor = 'help';
    return () => {
      window.removeEventListener('click', press, true);
      window.removeEventListener('mouseover', over, true);
      quiet.forEach((n) => window.removeEventListener(n, swallow, true));
      document.documentElement.style.cursor = '';
    };
  }, [pointing, where]);

  const start = () => {
    setOpen(false);
    setAsked(null);
    setPointing(true);
  };
  function stop() {
    setPointing(false);
    setAsked(null);
    setRing(null);
    setOpen(true);
  }

  if (pointing) {
    const left = asked ? Math.max(12, Math.min(asked.x - 150, window.innerWidth - 332)) : 0;
    const below = asked ? asked.y < window.innerHeight * 0.6 : true;
    return (
      <div data-guide-panel>
        {ring && <div aria-hidden="true" className="pointer-events-none fixed z-[400] rounded-xl border-2 border-[#D7B158]" style={{ left: ring.left - 3, top: ring.top - 3, width: ring.width + 6, height: ring.height + 6 }} />}
        <div role="status" className="fixed inset-x-3 bottom-3 z-[401] mx-auto flex max-w-xl items-center gap-3 rounded-2xl bg-[#070E1A] px-4 py-3 text-white shadow-2xl">
          <MousePointerClick className="h-5 w-5 shrink-0 text-[#D7B158]" />
          <p className="flex-1 text-[13px] leading-snug">Press any button to read what it does. Nothing is sent, saved or deleted.</p>
          <ActionButton size="sm" variant="gold" onClick={stop}>
            Finish
          </ActionButton>
        </div>
        {asked && (
          <div role="dialog" aria-label={`About ${asked.e.name}`} data-testid="guide-answer" className={`fixed z-[402] w-80 max-w-[calc(100vw-24px)] rounded-2xl border bg-[var(--bwos-surface,#FFFFFF)] p-4 shadow-2xl ${LINE}`} style={below ? { left, top: asked.y + 18 } : { left, bottom: window.innerHeight - asked.y + 18 }}>
            <Explanation e={asked.e} />
          </div>
        )}
      </div>
    );
  }
  if (!open) return null;

  const wanted = find.trim().toLowerCase();
  const list = (names: string[]) =>
    names.map((n) => explainButton(n, where, MENU)).filter((e) => !wanted || `${e.name} ${e.does}`.toLowerCase().includes(wanted));
  const page = list(buttons.page);
  const bar = list(buttons.bar);
  const boxes = (fieldsOf?.length ? fieldsOf : fields).filter((f) => !wanted || f.label.toLowerCase().includes(wanted));
  const rows = (items: Explained[]) => items.map((e) => <li key={e.name} className={`border-b py-3 last:border-b-0 ${LINE}`}><Explanation e={e} /></li>);

  return (
    <aside data-guide-panel data-testid="guide-panel" role="dialog" aria-label="Guide" className={`fixed inset-y-0 right-0 z-[57] flex w-full flex-col border-l bg-[var(--bwos-surface,#FFFFFF)] shadow-2xl sm:w-[400px] ${LINE}`}>
      <div className={`flex items-start gap-3 border-b p-4 ${LINE}`}>
        <BookOpen className="mt-0.5 h-5 w-5 shrink-0 text-[#0E6954] dark:text-[#D7B158]" />
        <div className="min-w-0 flex-1">
          <h2 className={`text-base font-bold ${INK}`}>{guide?.title || 'Guide'}</h2>
          <p className={`text-xs ${MUTED}`}>{guide ? 'How this page works' : 'What the buttons on this page do'}</p>
        </div>
        <button ref={closeRef} type="button" onClick={closeGuide} aria-label="Close guide" className="grid h-9 w-9 shrink-0 place-items-center rounded-xl hover:bg-[var(--bwos-surface-2,#EAE6DC)] cursor-pointer">
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className={`space-y-3 border-b p-4 ${LINE}`}>
        <ActionButton variant="primary" size="sm" icon={<MousePointerClick className="h-4 w-4" />} onClick={start} data-testid="guide-point">
          Point at a button and ask
        </ActionButton>
        <TabsBar<Tab>
          value={tab}
          onChange={setTab}
          tabs={[
            { id: 'page', label: 'This page' },
            { id: 'buttons', label: 'Buttons', count: buttons.page.length + buttons.bar.length },
            { id: 'fields', label: 'Boxes to fill in' },
          ]}
        />
        {tab !== 'page' && (
          <label className={`flex h-10 items-center gap-2 rounded-xl border px-3 ${LINE}`}>
            <Search className={`h-4 w-4 shrink-0 ${MUTED}`} />
            <input value={find} onChange={(ev) => setFind(ev.target.value)} aria-label="Find in this guide" placeholder="Find…" className="min-w-0 flex-1 bg-transparent text-sm outline-none" />
          </label>
        )}
      </div>
      <div className="flex-1 overflow-y-auto overscroll-contain p-4">
        {tab === 'page' &&
          (guide ? (
            <div className={`text-[13px] leading-relaxed ${INK}`}>
              <p>{guide.what}</p>
              <Heading>Who uses it</Heading>
              <p>{guide.who}</p>
              <Heading>Step by step</Heading>
              <ol className="list-decimal space-y-1.5 pl-5 marker:font-bold marker:text-[#0E6954]">
                {guide.steps.map((x) => <li key={x}>{x}</li>)}
              </ol>
              <Heading>What if…</Heading>
              <dl className="space-y-3">
                {guide.cases.map(([q, a]) => (
                  <div key={q}>
                    <dt className="font-semibold">{q}</dt>
                    <dd className={MUTED}>{a}</dd>
                  </div>
                ))}
              </dl>
            </div>
          ) : (
            <p className={`text-[13px] ${MUTED}`}>Open “Buttons” to read what each button on this page does, or point at one and ask.</p>
          ))}
        {tab === 'buttons' && (
          <>
            {page.length > 0 && <Heading>On this page</Heading>}
            <ul>{rows(page)}</ul>
            {bar.length > 0 && <Heading>In the top bar</Heading>}
            <ul>{rows(bar)}</ul>
            {!page.length && !bar.length && <p className={`text-[13px] ${MUTED}`}>No button with that name on this page.</p>}
          </>
        )}
        {tab === 'fields' && (
          <ul>
            {boxes.map((f) => (
              <li key={f.label} className={`border-b py-3 last:border-b-0 ${LINE}`}>
                <p className={`text-[13px] font-bold ${INK}`}>{f.label}</p>
                <p className={`mt-1 text-[13px] leading-relaxed ${MUTED}`}>{explainField(f)}</p>
              </li>
            ))}
            {!boxes.length && <li className={`text-[13px] ${MUTED}`}>There is nothing to fill in on this page now. Open a form first, and its boxes are explained here.</li>}
          </ul>
        )}
      </div>
    </aside>
  );
}
