import { useSyncExternalStore } from 'react';

/** The demo account: an invented company with a story for every page (`src/shared/demo-guide.ts`, `/api/demo/guide`). */
export interface DemoPerson {
  id: number;
  seat: string;
  name: string;
  role: string;
  title: string;
  about: string;
}
export interface DemoScenario {
  id: string;
  desk: string;
  seat: string;
  title: string;
  story: string;
  steps: string[];
  web?: string;
  os?: string;
  inside?: string;
}
export interface DemoGuide {
  me: string | null;
  people: DemoPerson[];
  areas: { id: string; title: string; desks: { id: string; label: string; about: string }[] }[];
  scenarios: DemoScenario[];
}
export const DEMO_GUIDE_PATH = '/api/demo/guide';

let now: DemoScenario | null = null;
let next: string | null = null;
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

/** The scenario somebody is in the middle of: its steps stay within reach on every page. */
export const useDemoNow = (): DemoScenario | null => useSyncExternalStore(subscribe, () => now, () => now);
export function setDemoNow(s: DemoScenario | null): void {
  now = s;
  listeners.forEach((l) => l());
}

/** Where to go once the app has started again as another person. */
export const setDemoNext = (path: string | null): void => {
  next = path;
};
export function takeDemoNext(): string | null {
  const path = next;
  next = null;
  return path;
}
