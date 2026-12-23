/** Opens and closes the button guide (components/GuidePanel.tsx). The words live in src/shared/guide. */
import { plainName } from '../../shared/guide';

const listeners = new Set<(open: boolean) => void>();

export const openGuide = (): void => listeners.forEach((fn) => fn(true));
export const closeGuide = (): void => listeners.forEach((fn) => fn(false));
export function subscribeGuide(fn: (open: boolean) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

const PRESSABLE = 'button, a[href], summary, [role="button"], [role="tab"], [role="switch"]';

export const isGuidePart = (el: Element): boolean => el.closest('[data-guide-panel]') !== null;

export const pressableAt = (el: Element | null): HTMLElement | null => {
  const hit = el?.closest<HTMLElement>(PRESSABLE) ?? null;
  return hit && !isGuidePart(hit) ? hit : null;
};

/** The name a person reads on the button. */
export function buttonName(el: HTMLElement): string {
  const own = el.getAttribute('data-guide') || el.getAttribute('aria-label') || el.innerText || el.title || '';
  return own.split('\n').map((x) => x.trim()).filter(Boolean).slice(0, 2).join(' ').replace(/\s+/g, ' ').trim();
}

const visible = (el: HTMLElement): boolean => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';

/** Every different button on the screen now, in reading order: the page first, then the top bar. */
export function buttonsOnScreen(): { page: string[]; bar: string[] } {
  const seen = new Set<string>();
  const read = (root: ParentNode): string[] => {
    const names: string[] = [];
    for (const el of root.querySelectorAll<HTMLElement>(PRESSABLE)) {
      if (isGuidePart(el) || !visible(el)) continue;
      const name = buttonName(el);
      const key = plainName(name);
      // Long names are lines of a list with a client's details, not buttons to explain one by one.
      if (key.length < 2 || name.length > 48 || seen.has(key)) continue;
      seen.add(key);
      names.push(name);
    }
    return names;
  };
  const dialogs = [...document.querySelectorAll<HTMLElement>('[role="dialog"]')].filter((d) => !isGuidePart(d));
  const mains = [...document.querySelectorAll<HTMLElement>('main')];
  return { page: [...dialogs, ...mains].flatMap(read), bar: [...document.querySelectorAll<HTMLElement>('header.bwos-top')].flatMap(read) };
}

/** The names of all boxes to fill in on the screen now. */
export function fieldsOnScreen(): { label: string; type: string; required: boolean }[] {
  const seen = new Set<string>();
  const out: { label: string; type: string; required: boolean }[] = [];
  for (const el of document.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>('main input, main select, main textarea, [role="dialog"] input, [role="dialog"] select, [role="dialog"] textarea')) {
    if (isGuidePart(el) || !visible(el) || el.type === 'hidden') continue;
    const label = (el.labels?.[0]?.innerText || el.getAttribute('aria-label') || el.getAttribute('placeholder') || '').split('\n')[0].replace(/[*:]+\s*$/, '').trim();
    const key = label.toLowerCase();
    if (!label || label.length > 60 || seen.has(key)) continue;
    seen.add(key);
    const type = el instanceof HTMLSelectElement ? 'select' : el instanceof HTMLTextAreaElement ? 'textarea' : { checkbox: 'bool', radio: 'bool', date: 'date', time: 'time', 'datetime-local': 'datetime', number: 'number', email: 'email', tel: 'phone', url: 'url', file: 'file' }[el.type] || 'text';
    out.push({ label, type, required: el.required });
  }
  return out;
}
