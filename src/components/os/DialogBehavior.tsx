'use client';

import { useEffect } from 'react';

const FOCUSABLE = 'a[href],button:not([disabled]),textarea:not([disabled]),input:not([disabled]),select:not([disabled]),[tabindex]:not([tabindex="-1"])';

/** A full-screen fixed layer that sits above the page chrome and holds a card: the app's hand-made popups. */
function findPopups(): HTMLElement[] {
  const out: HTMLElement[] = [];
  document.querySelectorAll<HTMLElement>('body div.fixed.inset-0').forEach((el) => {
    if (el.getAttribute('aria-hidden') === 'true' || el.classList.contains('pointer-events-none')) return;
    const z = parseInt(getComputedStyle(el).zIndex, 10);
    if (!Number.isFinite(z) || z < 50) return;
    if (!el.firstElementChild) return;
    out.push(el);
  });
  return out;
}

/**
 * Gives every hand-made popup the same manners without rewriting each one: dialog role for screen readers,
 * Escape closes it (by pressing its own Close / Cancel button or its backdrop), Tab stays inside, and the page behind
 * stops scrolling. New popups should use components/ui/Dialog instead.
 */
export function DialogBehavior() {
  useEffect(() => {
    let locked = false;
    let lastTop: HTMLElement | null = null;
    const sync = () => {
      const popups = findPopups();
      for (const p of popups) {
        if (!p.getAttribute('role')) p.setAttribute('role', 'dialog');
        if (!p.getAttribute('aria-modal')) p.setAttribute('aria-modal', 'true');
      }
      const top = popups.length ? popups[popups.length - 1] : null;
      if (top && top !== lastTop && !top.contains(document.activeElement)) {
        const target = top.querySelector<HTMLElement>('[data-autofocus]') ?? top.querySelector<HTMLElement>(FOCUSABLE);
        target?.focus({ preventScroll: true });
      }
      lastTop = top;
      if (top && !locked) {
        document.documentElement.style.overflow = 'hidden';
        locked = true;
      } else if (!top && locked) {
        document.documentElement.style.overflow = '';
        locked = false;
      }
    };
    const obs = new MutationObserver(sync);
    obs.observe(document.body, { childList: true, subtree: true });
    sync();

    const onKey = (e: KeyboardEvent) => {
      const popups = findPopups();
      const top = popups.length ? popups[popups.length - 1] : null;
      if (!top) return;
      if (e.key === 'Escape') {
        const closer = Array.from(top.querySelectorAll<HTMLElement>('button')).find((b) =>
          /^(close|cancel|dismiss|not now|later|done)$/i.test((b.getAttribute('aria-label') || b.textContent || '').trim()),
        );
        if (closer) {
          e.preventDefault();
          closer.click();
        } else {
          top.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
        }
        return;
      }
      if (e.key !== 'Tab') return;
      const items = Array.from(top.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((x) => x.offsetParent !== null);
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (!top.contains(document.activeElement)) {
        e.preventDefault();
        first.focus();
      } else if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      obs.disconnect();
      document.removeEventListener('keydown', onKey);
      if (locked) document.documentElement.style.overflow = '';
    };
  }, []);
  return null;
}
