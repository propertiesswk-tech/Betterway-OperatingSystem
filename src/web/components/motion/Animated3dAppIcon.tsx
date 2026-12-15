import React from 'react';
import type { LucideIcon } from 'lucide-react';

const ACCENT_CLASSES: Record<string, string> = {
  emerald: 'from-[#0E6954] to-[#084436] text-white shadow-emerald-950/25 border-[#D7B158]/25',
  gold: 'from-[#D7B158] to-[#B78F35] text-[#070E1A] shadow-amber-900/20 border-white/30',
  navy: 'from-[#0C182D] to-[#070E1A] text-[#D7B158] shadow-slate-950/30 border-[#D7B158]/30',
  amber: 'from-amber-500 to-amber-700 text-white shadow-amber-950/20 border-white/20',
  crimson: 'from-rose-600 to-rose-800 text-white shadow-rose-950/20 border-white/20',
  slate: 'from-slate-600 to-slate-800 text-white shadow-slate-950/20 border-white/20',
};

export function Animated3dAppIcon({
  icon: Icon,
  accent = 'emerald',
  size = 'md',
  animated = false,
}: {
  icon: LucideIcon;
  accent?: string;
  size?: 'sm' | 'md' | 'lg';
  animated?: boolean;
}) {
  const dims = size === 'sm' ? 'w-8 h-8 rounded-xl' : size === 'lg' ? 'w-12 h-12 rounded-2xl' : 'w-10 h-10 rounded-xl';
  const iconSize = size === 'sm' ? 'w-4 h-4' : size === 'lg' ? 'w-6 h-6' : 'w-5 h-5';

  return (
    <div
      className={`bwos-3d-icon-stage ${animated ? 'bwos-3d-icon-animated' : ''} relative shrink-0`}
    >
      <div
        className={`bwos-3d-icon-body bwos-3d-icon-sheen relative flex items-center justify-center bg-gradient-to-br ${
          ACCENT_CLASSES[accent] || ACCENT_CLASSES.emerald
        } ${dims} shadow-md border transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:-translate-y-0.5 group-hover:scale-[1.03]`}
      >
        <div className="absolute inset-0 rounded-[inherit] bg-gradient-to-t from-transparent to-white/20 pointer-events-none" />
        <Icon className={`${iconSize} relative z-10`} strokeWidth={2} />
      </div>
    </div>
  );
}
