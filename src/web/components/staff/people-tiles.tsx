import React, { useState } from 'react';
import { Check } from 'lucide-react';
import { INPUT, MUTED, Pill } from './bits';

const LINE = 'border-[var(--bwos-border,rgba(7,14,26,0.12))]';

/** Everyone as a tile to tap; the ones `top` picks out stand first. */
export function PeopleTiles<P extends { id: number; name: string; designation: string }>({ people, chosen, leader, where, top, busy, onTap }: {
  people: P[];
  chosen: number[];
  leader?: number | null;
  where: (p: P) => string;
  top?: (p: P) => boolean;
  busy?: boolean;
  onTap: (id: number) => void;
}) {
  const [find, setFind] = useState('');
  const wanted = find.trim().toLowerCase();
  const list = people
    .filter((p) => `${p.name} ${p.designation}`.toLowerCase().includes(wanted))
    .sort((a, b) => top ? Number(top(b)) - Number(top(a)) : 0);
  return (
    <div className="space-y-2">
      {people.length > 8 ? <input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find a name" aria-label="Find a name" className={INPUT} /> : null}
      <div className="grid max-h-80 gap-2 overflow-y-auto p-0.5 [grid-template-columns:repeat(auto-fill,minmax(168px,1fr))]">
        {list.map((p) => {
          const on = chosen.includes(p.id);
          return (
            <button
              key={p.id}
              type="button"
              aria-pressed={on}
              disabled={busy}
              onClick={() => onTap(p.id)}
              className={`flex min-h-12 items-center gap-2 rounded-xl border px-3 py-2 text-left cursor-pointer disabled:cursor-not-allowed disabled:opacity-55 ${on ? 'border-[#0E6954] bg-[#0E6954]/10 dark:border-[#4FC3A1]' : `${LINE} enabled:hover:bg-[var(--bwos-surface-2,#F6F4EF)]`}`}
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold">{p.name}</span>
                <span className={`block truncate text-xs ${MUTED}`}>{where(p)}</span>
              </span>
              {on ? (p.id === leader ? <Pill tone="gold">Leader</Pill> : <Check className="w-4 h-4 shrink-0 text-[#0E6954] dark:text-[#4FC3A1]" aria-hidden />) : null}
            </button>
          );
        })}
      </div>
      {list.length ? null : <p className={`text-xs ${MUTED}`}>Nobody by that name.</p>}
    </div>
  );
}
