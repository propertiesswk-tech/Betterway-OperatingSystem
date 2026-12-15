import React from 'react';
import { Link } from 'react-router-dom';
import { PhoneCall, QrCode, Smartphone } from 'lucide-react';
import { SectionCard } from '../ui/kit';

export function MobileAppHomeCard() {
  return (
    <SectionCard
      title="Mobile & Companion Apps"
      subtitle="Betterway ONE APK, PWA & Standalone Betterway Inside Dialer"
      actions={
        <Link to="/mobile-apps" className="text-xs font-semibold text-[#0E6954] dark:text-[#D7B158] hover:underline">
          Install Center →
        </Link>
      }
    >
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
        <Link
          to="/get-app"
          className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F7F5F0)] hover:border-[#0E6954]/40 border border-[var(--bwos-border,rgba(7,14,26,0.08))] flex items-center gap-2.5 transition-colors"
        >
          <Smartphone className="w-5 h-5 text-[#0E6954] shrink-0" />
          <div className="min-w-0">
            <div className="text-xs font-bold truncate">Betterway ONE</div>
            <div className="text-[10px] text-[var(--bwos-muted,#5E6B7B)] truncate">Android APK & PWA</div>
          </div>
        </Link>
        <Link
          to="/inside"
          className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F7F5F0)] hover:border-[#0E6954]/40 border border-[var(--bwos-border,rgba(7,14,26,0.08))] flex items-center gap-2.5 transition-colors"
        >
          <PhoneCall className="w-5 h-5 text-[#D7B158] shrink-0" />
          <div className="min-w-0">
            <div className="text-xs font-bold truncate">Betterway Inside</div>
            <div className="text-[10px] text-[var(--bwos-muted,#5E6B7B)] truncate">Standalone /inside</div>
          </div>
        </Link>
        <Link
          to="/reception-qr"
          className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F7F5F0)] hover:border-[#0E6954]/40 border border-[var(--bwos-border,rgba(7,14,26,0.08))] flex items-center gap-2.5 transition-colors"
        >
          <QrCode className="w-5 h-5 text-[#0E6954] shrink-0" />
          <div className="min-w-0">
            <div className="text-xs font-bold truncate">Reception QR</div>
            <div className="text-[10px] text-[var(--bwos-muted,#5E6B7B)] truncate">DIFC Desk Check-In</div>
          </div>
        </Link>
      </div>
    </SectionCard>
  );
}
