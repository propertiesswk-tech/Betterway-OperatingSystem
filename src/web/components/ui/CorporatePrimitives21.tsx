import React from 'react';
import { BwEmblem, BwLogo } from '../BwBrand';
import {
  BW_COMPANY_NAME,
  BW_DET_LICENCE,
  BW_DUL_NUMBER,
  BW_TRADING_NAME,
} from '@shared/corporate-footer';

export function SovereignMonogramSeal() {
  return (
    <div className="inline-flex items-center gap-2.5">
      <BwEmblem detail="nav" className="w-11 h-11" />
      <div className="leading-tight">
        <div className="text-xs font-bold tracking-[0.12em] uppercase text-[var(--bwos-ink,#070E1A)]">
          {BW_TRADING_NAME}
        </div>
        <div className="text-[10px] text-[var(--bwos-muted,#5E6B7B)]">
          DET {BW_DET_LICENCE} • DUL {BW_DUL_NUMBER}
        </div>
      </div>
    </div>
  );
}

export function DifcHairlineRule({ label }: { label?: string }) {
  return (
    <div className="flex items-center gap-3 my-4">
      <div className="h-px flex-1 bg-gradient-to-r from-transparent via-[#D7B158]/60 to-[var(--bwos-border,rgba(7,14,26,0.12))]" />
      {label && (
        <span className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[#0E6954] dark:text-[#D7B158]">
          {label}
        </span>
      )}
      <div className="h-px flex-1 bg-gradient-to-l from-transparent via-[#D7B158]/60 to-[var(--bwos-border,rgba(7,14,26,0.12))]" />
    </div>
  );
}

export function CorporateRibbonHeader({
  eyebrow,
  title,
  rightSlot,
}: {
  eyebrow?: string;
  title: string;
  rightSlot?: React.ReactNode;
}) {
  return (
    <div className="rounded-2xl bg-[#070E1A] text-white p-5 border border-[#D7B158]/35 shadow-md flex flex-col md:flex-row md:items-center justify-between gap-4">
      <div className="flex items-center gap-4 min-w-0">
        <div className="p-2 rounded-xl bg-white/8 border border-white/12 hidden sm:block">
          <BwLogo variant="nav" style={{ height: 28 }} tone="dark" />
        </div>
        <div className="min-w-0">
          {eyebrow && (
            <div className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[#D7B158]">{eyebrow}</div>
          )}
          <div className="text-lg font-bold tracking-tight truncate">{title}</div>
          <div className="text-[11px] text-slate-300 truncate">
            {BW_COMPANY_NAME} — DIFC Gate Avenue & Dubai Mainland
          </div>
        </div>
      </div>
      {rightSlot && <div className="flex flex-wrap items-center gap-2 shrink-0">{rightSlot}</div>}
    </div>
  );
}

export function SovereignMetricPill({
  label,
  value,
  accent = 'emerald',
}: {
  label: string;
  value: React.ReactNode;
  accent?: 'emerald' | 'gold' | 'navy';
}) {
  const accentCls =
    accent === 'gold'
      ? 'border-[#D7B158]/40 bg-[#D7B158]/10 text-[#8F6B17] dark:text-[#D7B158]'
      : accent === 'emerald'
        ? 'border-[#0E6954]/30 bg-[#0E6954]/10 text-[#0E6954] dark:text-emerald-300'
        : 'border-slate-500/25 bg-slate-500/8 text-[var(--bwos-ink,#070E1A)]';
  return (
    <div className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs ${accentCls}`}>
      <span className="opacity-80">{label}</span>
      <span className="font-bold font-mono">{value}</span>
    </div>
  );
}
