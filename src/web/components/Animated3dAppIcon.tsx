import React from 'react';
import type { LucideIcon } from 'lucide-react';

const ACCENT_CLASSES: Record<string, string> = {
  emerald: 'from-[#0E6954] to-[#084436] text-white shadow-emerald-950/20',
  gold: 'from-[#D7B158] to-[#B78F35] text-[#070E1A] shadow-amber-900/20',
  navy: 'from-[#0C182D] to-[#070E1A] text-[#D7B158] shadow-slate-950/25',
  amber: 'from-amber-500 to-amber-700 text-white shadow-amber-950/20',
  crimson: 'from-rose-600 to-rose-800 text-white shadow-rose-950/20',
  slate: 'from-slate-600 to-slate-800 text-white shadow-slate-950/20',
};

export function Animated3dAppIcon({
  icon: Icon,
  accent = 'emerald',
  size = 'md',
}: {
  icon: LucideIcon;
  accent?: string;
  size?: 'sm' | 'md' | 'lg';
}) {
  const dims = size === 'sm' ? 'w-8 h-8 rounded-xl' : size === 'lg' ? 'w-12 h-12 rounded-2xl' : 'w-10 h-10 rounded-xl';
  const iconSize = size === 'sm' ? 'w-4 h-4' : size === 'lg' ? 'w-6 h-6' : 'w-5 h-5';
  return (
    <div
      className={`bwos-3d-icon relative shrink-0 flex items-center justify-center bg-gradient-to-br ${ACCENT_CLASSES[accent] || ACCENT_CLASSES.emerald} ${dims} shadow-md border border-white/15 transition-transform duration-200 group-hover:scale-105`}
    >
      <div className="absolute inset-0 rounded-inherit bg-gradient-to-t from-transparent to-white/20 pointer-events-none" />
      <Icon className={`${iconSize} relative z-10`} strokeWidth={2} />
    </div>
  );
}
