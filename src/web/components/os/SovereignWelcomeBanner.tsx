import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Calculator, ClipboardCheck, FileText, Landmark, Sparkles, Workflow } from 'lucide-react';
import { useMeta } from '../../lib/meta';
import { fmtDubaiClock } from '../../lib/format';
import { StaffPhoto } from '../ui/staff-photo';
import { getOwnerSuiteTitle } from '@shared/bw-staff-access';
import { apiGet } from '../../lib/api';
import { EditableUiBlock, useUiCustomiser } from '../../context/UiCustomiserContext';
import { useLiveMarketRates } from '../../hooks/useLiveMarketRates';
import { AnimatedNumber, BorderBeam } from '../motion/CorporatePrimitives21';
import { LiveBankMarquee } from './UiKit';

interface OpsPulse {
  totalCases: number;
  activeCaseLogins: number;
  lenderCount: number;
  templateCount: number;
}

export function SovereignWelcomeBanner({
  onQuickSearch,
}: {
  onQuickSearch?: () => void;
}) {
  const { user, isOwner, bwRole, hasPerm } = useMeta();
  const { config } = useUiCustomiser();
  const { banks: liveBanks } = useLiveMarketRates();
  const [clock, setClock] = useState(() => fmtDubaiClock());
  const [pulse, setPulse] = useState<OpsPulse>({
    totalCases: 0,
    activeCaseLogins: 0,
    lenderCount: 24,
    templateCount: 40,
  });
  const canViewCases = hasPerm(['pipeline.stage_advance', 'cases.login_create', 'cases.login_view_all']);

  useEffect(() => {
    const id = window.setInterval(() => setClock(fmtDubaiClock()), 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (!canViewCases) return;
    let active = true;
    apiGet<{ ok?: boolean; totalCases?: number; activeCaseLogins?: number }>('/api/bw-ops/dashboard')
      .then((res) => {
        if (!active || !res) return;
        setPulse((prev) => ({
          ...prev,
          totalCases: Number(res.totalCases ?? prev.totalCases),
          activeCaseLogins: Number(res.activeCaseLogins ?? prev.activeCaseLogins),
        }));
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [canViewCases]);

  const hourDubai = Number(clock.time.slice(0, 2));
  const greeting = hourDubai < 12 ? 'Good morning' : hourDubai < 17 ? 'Good afternoon' : 'Good evening';
  const firstName = user?.name?.split(' ')[0] || 'Advisor';
  const suiteTitle = getOwnerSuiteTitle(user);

  const kpis = [
    {
      id: 'welcome-kpi-cases',
      label: 'Active Mortgage Cases',
      value: pulse.totalCases,
      hint: '12-stage live book',
      to: '/pipeline',
      icon: Workflow,
      accent: 'text-[#ECD9A2]',
      allowed: hasPerm(['pipeline.stage_advance', 'cases.login_view_all']),
    },
    {
      id: 'welcome-kpi-logins',
      label: 'Bank Applications',
      value: pulse.activeCaseLogins,
      hint: 'Coordinator tracker',
      to: '/coordinator',
      icon: ClipboardCheck,
      accent: 'text-emerald-300',
      allowed: hasPerm(['cases.login_create', 'cases.login_view_all']),
    },
    {
      id: 'welcome-kpi-lenders',
      label: 'UAE Panel Lenders',
      value: liveBanks.length || pulse.lenderCount,
      hint: 'Live EIBOR-indexed',
      to: '/mortgage-desk',
      icon: Landmark,
      accent: 'text-[#D7B158]',
      allowed: hasPerm(['mortgage.eligibility_run', 'mortgage.proposal_generate']),
    },
    {
      id: 'welcome-kpi-studio',
      label: 'Letters & Templates',
      value: pulse.templateCount,
      hint: 'Sovereign PDF/DOCX',
      to: '/studio',
      icon: FileText,
      accent: 'text-emerald-300',
      allowed: hasPerm('tools.document_studio_templates'),
    },
  ].filter((k) => k.allowed);

  const defaultHeading = `${greeting}, ${firstName}`;
  const defaultSub = `${clock.weekday}, ${clock.date} • Dubai GST ${clock.time} • Betterway Mortgage Broker L.L.C`;

  return (
    <EditableUiBlock
      id="welcome-banner"
      defaultTitle={defaultHeading}
      defaultSubtitle={defaultSub}
    >
      {({ title: customHeading, subtitle: customSubtitle }) => (
        <section className="bw-welcome-hero relative overflow-hidden p-5 md:p-6 space-y-4">
          <BorderBeam radius="rounded-[calc(var(--bw-card-radius,18px)+4px)]" />

          <div
            aria-hidden="true"
            className="absolute -right-12 -top-12 w-56 h-56 rounded-full bg-[#D7B158]/10 blur-2xl pointer-events-none"
          />

          <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="flex items-start sm:items-center gap-4 min-w-0">
              <StaffPhoto name={user?.name} email={user?.email} photo={user?.avatar_url ?? undefined} size={56} />
              <div className="min-w-0">
                <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#D7B158]/15 border border-[#D7B158]/35 text-[#D7B158] text-[10px] font-semibold uppercase tracking-[0.14em] mb-1.5">
                  <Sparkles className="w-3 h-3 shrink-0" />
                  <span className="truncate">{isOwner ? suiteTitle : `Betterway Sovereign Desk • ${bwRole || 'Advisor'}`}</span>
                </div>
                <h1 className="text-xl md:text-2xl font-bold tracking-tight leading-tight">
                  {customHeading}
                </h1>
                <p className="text-xs md:text-sm text-slate-300 mt-1 font-mono-num">
                  {customSubtitle}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {hasPerm(['mortgage.eligibility_run', 'mortgage.proposal_generate']) && (
                <Link
                  to="/mortgage-desk"
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0E6954] hover:bg-[#0b5645] text-white text-xs font-semibold border border-emerald-400/25 transition-colors"
                >
                  <Landmark className="w-4 h-4" />
                  Eligibility & Bank Offers
                </Link>
              )}
              {hasPerm(['cases.login_create', 'cases.login_view_all']) && (
                <Link
                  to="/coordinator"
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/16 text-white text-xs font-semibold border border-white/15 transition-colors"
                >
                  <ClipboardCheck className="w-4 h-4 text-[#D7B158]" />
                  Mortgage Applications
                </Link>
              )}
              {hasPerm('mortgage.calculators_access') && (
                <Link
                  to="/calculators"
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/16 text-white text-xs font-semibold border border-white/15 transition-colors"
                >
                  <Calculator className="w-4 h-4 text-[#D7B158]" />
                  Calculators
                </Link>
              )}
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

          {/* Live Sovereign KPI Tiles (RBAC-filtered & Individually Hideable/Renameable) */}
          {kpis.length > 0 && (
            <div className={`relative z-10 grid grid-cols-2 ${kpis.length >= 4 ? 'lg:grid-cols-4' : kpis.length === 3 ? 'lg:grid-cols-3' : 'lg:grid-cols-2'} gap-2.5 sm:gap-3`}>
              {kpis.map((kpi) => {
                const Icon = kpi.icon;
                return (
                  <EditableUiBlock
                    key={kpi.id}
                    id={kpi.id}
                    defaultTitle={kpi.label}
                    defaultSubtitle={kpi.hint}
                    className="min-w-0"
                  >
                    {({ title: kpiTitle, subtitle: kpiHint }) => (
                      <Link to={kpi.to} className="block min-w-0 h-full">
                        <div className="bw-welcome-kpi p-3 sm:p-3.5 h-full flex flex-col justify-between gap-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[10px] font-bold uppercase tracking-[0.11em] text-slate-300 truncate">
                              {kpiTitle}
                            </span>
                            <Icon className={`w-3.5 h-3.5 shrink-0 ${kpi.accent}`} />
                          </div>
                          <div className="text-xl sm:text-2xl font-bold tracking-tight text-white">
                            <AnimatedNumber value={kpi.value} />
                          </div>
                          <div className="text-[10.5px] text-slate-300/90 truncate">{kpiHint}</div>
                        </div>
                      </Link>
                    )}
                  </EditableUiBlock>
                );
              })}
            </div>
          )}

          {/* Live UAE Bank Rates & CBUAE EIBOR Marquee (Toggleable) */}
          {config.showEiborTicker && (
            <EditableUiBlock
              id="welcome-eibor-marquee"
              defaultTitle="Live CBUAE EIBOR & Bank Rates Marquee"
              className="relative z-10"
            >
              <LiveBankMarquee />
            </EditableUiBlock>
          )}
        </section>
      )}
    </EditableUiBlock>
  );
}
