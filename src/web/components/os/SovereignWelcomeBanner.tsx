import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Calculator, ClipboardCheck, Landmark, Sparkles } from 'lucide-react';
import { useMeta } from '../../lib/meta';
import { fmtDubaiClock } from '../../lib/format';
import { StaffPhoto } from '../ui/staff-photo';
import { getOwnerSuiteTitle } from '@shared/bw-staff-access';

export function SovereignWelcomeBanner({
  onQuickSearch,
}: {
  onQuickSearch?: () => void;
}) {
  const { user, isOwner, bwRole } = useMeta();
  const [clock, setClock] = useState(() => fmtDubaiClock());

  useEffect(() => {
    const id = window.setInterval(() => setClock(fmtDubaiClock()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const hourDubai = Number(clock.time.slice(0, 2));
  const greeting = hourDubai < 12 ? 'Good morning' : hourDubai < 17 ? 'Good afternoon' : 'Good evening';
  const firstName = user?.name?.split(' ')[0] || 'Advisor';
  const suiteTitle = getOwnerSuiteTitle(user);

  return (
    <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#070E1A] via-[#0C182D] to-[#083B30] text-white p-5 md:p-7 border border-[#D7B158]/30 shadow-lg">
      <div
        aria-hidden="true"
        className="absolute -right-12 -top-12 w-56 h-56 rounded-full bg-[#D7B158]/10 blur-2xl pointer-events-none"
      />
      <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
        <div className="flex items-start sm:items-center gap-4">
          <StaffPhoto name={user?.name} email={user?.email} photo={user?.avatar_url ?? undefined} size={56} />
          <div className="min-w-0">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#D7B158]/15 border border-[#D7B158]/35 text-[#D7B158] text-[10px] font-semibold uppercase tracking-[0.14em] mb-1.5">
              <Sparkles className="w-3 h-3" />
              {isOwner ? suiteTitle : `Betterway Sovereign Desk • ${bwRole || 'Advisor'}`}
            </div>
            <h1 className="text-xl md:text-2xl font-bold tracking-tight leading-tight">
              {greeting}, {firstName}
            </h1>
            <p className="text-xs md:text-sm text-slate-300 mt-1">
              {clock.weekday}, {clock.date} • Dubai GST {clock.time} • Betterway Mortgage Broker Est.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            to="/mortgage-desk"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0E6954] hover:bg-[#0b5645] text-white text-xs font-semibold border border-emerald-400/20 transition-colors"
          >
            <Landmark className="w-4 h-4" />
            Mortgage Desk
          </Link>
          <Link
            to="/coordinator"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/16 text-white text-xs font-semibold border border-white/15 transition-colors"
          >
            <ClipboardCheck className="w-4 h-4 text-[#D7B158]" />
            Case Logins
          </Link>
          <Link
            to="/calculators"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/16 text-white text-xs font-semibold border border-white/15 transition-colors"
          >
            <Calculator className="w-4 h-4 text-[#D7B158]" />
            Calculators
          </Link>
          {onQuickSearch && (
            <button
              type="button"
              onClick={onQuickSearch}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#D7B158] hover:bg-[#c8a044] text-[#070E1A] text-xs font-bold transition-colors cursor-pointer"
            >
              Jump (Ctrl+K)
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
