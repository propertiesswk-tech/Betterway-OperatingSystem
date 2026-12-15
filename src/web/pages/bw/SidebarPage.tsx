import React, { useState } from 'react';
import { Eye, EyeOff, Pin } from 'lucide-react';
import { BW_NAV, canAccessNavItem } from '../../bw/nav';
import { useMeta } from '../../lib/meta';
import { readNavLayout, toggleHiddenApp, togglePinnedApp } from '../../lib/navLayout';
import { PageHeader, SectionCard } from '../../ui/kit';

export function SidebarPage() {
  const { user } = useMeta();
  const [tick, setTick] = useState(0);
  const layout = readNavLayout();
  const items = BW_NAV.filter((i) => canAccessNavItem(i, user));
  void tick;

  return (
    <div className="space-y-5">
      <PageHeader eyebrow="Navigation Layout" title="Sidebar & Launcher Customiser" subtitle="Pin favourite desks to your sidebar or hide desks you don't use daily." />
      <SectionCard title="All Desks & Tools">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs">
          {items.map((item) => {
            const pinned = layout.pinnedIds.includes(item.id);
            const hidden = layout.hiddenIds.includes(item.id);
            return (
              <div key={item.id} className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex items-center justify-between gap-2">
                <span className="font-semibold truncate">{item.label}</span>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      togglePinnedApp(item.id);
                      setTick((t) => t + 1);
                    }}
                    className={`p-1.5 rounded-lg cursor-pointer ${pinned ? 'bg-[#0E6954] text-white' : 'bg-white border'}`}
                    title="Pin"
                  >
                    <Pin className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      toggleHiddenApp(item.id);
                      setTick((t) => t + 1);
                    }}
                    className="p-1.5 rounded-lg bg-white border cursor-pointer"
                    title="Hide/Show"
                  >
                    {hidden ? <EyeOff className="w-3.5 h-3.5 text-rose-600" /> : <Eye className="w-3.5 h-3.5 text-[#0E6954]" />}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </SectionCard>
    </div>
  );
}
