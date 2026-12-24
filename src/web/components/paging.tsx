import React, { useEffect, useRef, useState } from 'react';
import { ArrowUp, ChevronLeft, ChevronRight } from 'lucide-react';

/** Lines on one page of a list, unless the page has a reason for another number. */
export const PAGE_SIZE = 25;

const n = (v: number) => v.toLocaleString('en-US');
const BUTTON = 'inline-flex h-9 min-w-9 items-center justify-center gap-1 rounded-lg border px-2.5 font-semibold tabular-nums cursor-pointer disabled:cursor-default disabled:opacity-40';
const PLAIN = 'border-[var(--bwos-border,rgba(7,14,26,0.12))] bg-[var(--bwos-surface,#FFFFFF)] text-[var(--bwos-ink,#070E1A)] hover:bg-[var(--bwos-surface-2,#F6F4EF)]';

/** The numbers to show: first, last and those around the open page. 0 stands for a gap. */
export function pageNumbers(page: number, pages: number): number[] {
  const near = new Set([1, pages, page - 1, page, page + 1]);
  if (page <= 3) [2, 3, 4].forEach((p) => near.add(p));
  if (page >= pages - 2) [pages - 1, pages - 2, pages - 3].forEach((p) => near.add(p));
  const list = [...near].filter((p) => p >= 1 && p <= pages).sort((a, b) => a - b);
  // A gap of a single page is that page.
  return list.flatMap((p, i) => (i && p - list[i - 1]! === 2 ? [p - 1, p] : i && p - list[i - 1]! > 2 ? [0, p] : [p]));
}

/** Under a list: which lines are shown, and the numbered pages. Nothing when everything fits on one page. */
export function Pager({ page, size, total, onPage, className = '' }: { page: number; size: number; total: number; onPage: (page: number) => void; className?: string }) {
  const nav = useRef<HTMLElement>(null);
  const pages = Math.max(1, Math.ceil(total / size));
  // The last line of the last page was given away or deleted.
  useEffect(() => { if (page > pages) onPage(pages); }, [page, pages, onPage]);
  if (pages < 2) return null;
  const at = Math.min(page, pages);
  const go = (p: number) => {
    onPage(p);
    // The next page is read from its first line.
    const list = nav.current?.previousElementSibling as HTMLElement | null;
    if (!list) return;
    list.scrollTop = 0;
    if (list.getBoundingClientRect().top < 70) {
      list.style.scrollMarginTop = '72px';
      list.scrollIntoView({ block: 'start' });
    }
  };
  return (
    <nav ref={nav} aria-label="Pages" data-testid="pager" className={`mt-3 flex flex-wrap items-center justify-between gap-2 text-xs ${className}`}>
      <span className="text-[var(--bwos-muted,#516075)] tabular-nums">{n((at - 1) * size + 1)} to {n(Math.min(at * size, total))} of {n(total)}</span>
      <span className="flex flex-wrap items-center gap-1.5">
        <button type="button" aria-label="Previous page" disabled={at <= 1} onClick={() => go(at - 1)} className={`${BUTTON} ${PLAIN}`}><ChevronLeft className="w-4 h-4" aria-hidden /></button>
        {pageNumbers(at, pages).map((p, i) =>
          p ? (
            <button key={p} type="button" aria-label={`Page ${p}`} aria-current={p === at ? 'page' : undefined} onClick={() => go(p)} className={`${BUTTON} ${p === at ? 'border-[#D7B158] bg-[#070E1A] text-[#D7B158]' : PLAIN}`}>{n(p)}</button>
          ) : (
            <span key={`gap-${i}`} aria-hidden className="px-0.5">…</span>
          ),
        )}
        <button type="button" aria-label="Next page" disabled={at >= pages} onClick={() => go(at + 1)} className={`${BUTTON} ${PLAIN}`}><ChevronRight className="w-4 h-4" aria-hidden /></button>
      </span>
    </nav>
  );
}

/**
 * Splits a list that is already loaded into numbered pages. Filters, search and counts work on the whole list; only
 * what is drawn is cut. `key` is what the person filtered by: another filter starts at page 1. With `open`, the page
 * holding that record is shown when it is opened.
 */
export function usePaged<T>(items: readonly T[] | null | undefined, { size = PAGE_SIZE, key = '', open }: { size?: number; key?: string; open?: string | number | null } = {}) {
  const [at, setAt] = useState({ key, page: 1 });
  const list = items ?? [];
  const pages = Math.max(1, Math.ceil(list.length / size));
  const page = at.key === key ? Math.min(at.page, pages) : 1;
  const loaded = list.length > 0;
  useEffect(() => {
    if (!open || !loaded) return;
    const i = list.findIndex((x) => String((x as { id?: unknown }).id) === String(open));
    if (i >= 0) setAt({ key, page: Math.floor(i / size) + 1 });
    // Only when another record is opened: a reload must not turn the page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, loaded]);
  return {
    rows: list.slice((page - 1) * size, page * size),
    pager: <Pager page={page} size={size} total={list.length} onPage={(p) => setAt({ key, page: p })} />,
  };
}

/** The arrow that brings a long page back to its top. It shows once the person has scrolled down. */
export function BackToTop() {
  const [far, setFar] = useState(false);
  const box = useRef<Element | null>(null);
  useEffect(() => {
    // The page scrolls in its own box on a computer and as a whole in some phone browsers; lists inside it do not count.
    const onScroll = (e: Event) => {
      const el = e.target === document ? document.scrollingElement : (e.target as Element);
      if (!el || (el !== document.scrollingElement && !el.classList.contains('bwos-main'))) return;
      box.current = el;
      setFar(el.scrollTop > 500);
    };
    document.addEventListener('scroll', onScroll, { capture: true, passive: true });
    return () => document.removeEventListener('scroll', onScroll, { capture: true });
  }, []);
  if (!far) return null;
  return (
    <button
      type="button"
      aria-label="Back to top"
      title="Back to top"
      data-testid="back-to-top"
      onClick={() => box.current?.scrollTo({ top: 0, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })}
      className="bwos-to-top print:hidden"
    >
      <ArrowUp className="w-5 h-5" aria-hidden />
    </button>
  );
}
