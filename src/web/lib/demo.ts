import { useCallback, useEffect, useState } from 'react';
import type { DemoArea, DemoScenario } from '@shared/demo-guide';
import { apiGet, apiPost } from './api';

export interface DemoPersonInfo {
  id: number;
  seat: string;
  name: string;
  role: string;
  title: string;
  about: string;
}
export interface DemoGuideData {
  me: string | null;
  people: DemoPersonInfo[];
  areas: DemoArea[];
  scenarios: DemoScenario[];
}

const NOW = 'bwos_demo_now';
const DONE = 'bwos_demo_done';
const CHANGED = 'bwos:demo-now';

let cached: Promise<DemoGuideData> | null = null;
export function loadDemoGuide(fresh = false): Promise<DemoGuideData> {
  if (fresh || !cached) {
    cached = apiGet<DemoGuideData>('/api/demo/guide');
    cached.catch(() => (cached = null));
  }
  return cached;
}

/** The whole page loads again: nothing of the person before may stay on the screen. */
export async function becomeDemoPerson(seat: string, then = '/'): Promise<void> {
  await apiPost('/api/demo/become', { seat });
  window.location.assign(then);
}

const read = (key: string): string => {
  try {
    return (key === NOW ? sessionStorage : localStorage).getItem(key) ?? '';
  } catch {
    return '';
  }
};
const write = (key: string, value: string) => {
  try {
    const store = key === NOW ? sessionStorage : localStorage;
    if (value) store.setItem(key, value);
    else store.removeItem(key);
  } catch {
    // private browsing: the guide works without remembering
  }
  window.dispatchEvent(new Event(CHANGED));
};

/** True while somebody follows the steps of a scenario: nothing should jump in front of them. */
export const demoScenarioOpen = (): boolean => read(NOW) !== '';

/** The scenario somebody is in the middle of, and the ones that are done, on this device. */
export function useDemoProgress() {
  const [now, setNow] = useState(() => read(NOW));
  const [done, setDone] = useState<ReadonlySet<string>>(() => new Set(read(DONE).split(',').filter(Boolean)));
  useEffect(() => {
    const sync = () => {
      setNow(read(NOW));
      setDone(new Set(read(DONE).split(',').filter(Boolean)));
    };
    window.addEventListener(CHANGED, sync);
    return () => window.removeEventListener(CHANGED, sync);
  }, []);
  const start = useCallback((id: string) => write(NOW, id), []);
  const mark = useCallback((id: string, finished: boolean) => {
    const next = new Set(read(DONE).split(',').filter(Boolean));
    if (finished) next.add(id);
    else next.delete(id);
    write(DONE, [...next].join(','));
    if (finished && read(NOW) === id) write(NOW, '');
  }, []);
  const forget = useCallback(() => {
    write(DONE, '');
    write(NOW, '');
  }, []);
  return { now, done, start, mark, forget };
}
