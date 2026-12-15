import React from 'react';
import { BwLogo } from './BwBrand';
import { BW_COMPANY_NAME } from '@shared/corporate-footer';

export function BrandSplashScreen({ message = 'Loading Sovereign Mortgage Workspace…' }: { message?: string }) {
  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-[var(--bwos-bg,#F1EFE9)] text-[var(--bwos-ink,#070E1A)] p-6">
      <div className="w-full max-w-sm rounded-3xl bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.1))] p-8 shadow-lg text-center flex flex-col items-center gap-4">
        <BwLogo variant="master" style={{ height: 38 }} />
        <div className="text-xs font-semibold uppercase tracking-[0.16em] text-[#0E6954] dark:text-[#D7B158]">
          {BW_COMPANY_NAME}
        </div>
        <div className="w-40 h-1.5 rounded-full bg-[#0E6954]/15 overflow-hidden">
          <div className="h-full w-1/2 rounded-full bg-gradient-to-r from-[#0E6954] to-[#D7B158] animate-pulse" />
        </div>
        <p className="text-xs text-[var(--bwos-muted,#5E6B7B)]">{message}</p>
      </div>
    </div>
  );
}
