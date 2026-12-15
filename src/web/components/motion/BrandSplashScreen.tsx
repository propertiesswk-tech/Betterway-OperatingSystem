import React from 'react';
import { motion } from 'motion/react';
import { BwLogo } from '../BwBrand';
import { BW_COMPANY_NAME } from '@shared/corporate-footer';
import { DIFC_EASE } from './CorporatePrimitives21';

export function BrandSplashScreen({ message = 'Loading Sovereign Mortgage Workspace…' }: { message?: string }) {
  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-[var(--bwos-bg,#F1EFE9)] text-[var(--bwos-ink,#070E1A)] p-6">
      <motion.div
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.28, ease: DIFC_EASE }}
        className="relative w-full max-w-sm rounded-3xl bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.1))] p-8 shadow-lg text-center flex flex-col items-center gap-4 overflow-hidden"
      >
        <span
          aria-hidden="true"
          className="absolute inset-x-0 top-0 h-[3px] bg-gradient-to-r from-[#070E1A] via-[#0E6954] to-[#D7B158]"
        />
        <BwLogo variant="master" style={{ height: 38 }} />
        <div className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#0E6954] dark:text-[#D7B158]">
          {BW_COMPANY_NAME}
        </div>
        <div className="relative w-44 h-1.5 rounded-full bg-[#0E6954]/15 overflow-hidden">
          <div className="bwos-splash-bar h-full w-1/2 rounded-full bg-gradient-to-r from-[#0E6954] via-[#179373] to-[#D7B158]" />
        </div>
        <p className="text-xs text-[var(--bwos-muted,#5E6B7B)]">{message}</p>
      </motion.div>
    </div>
  );
}
