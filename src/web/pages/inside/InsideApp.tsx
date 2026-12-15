import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  ArrowLeft,
  Calculator,
  CheckCircle2,
  FolderLock,
  Landmark,
  PhoneCall,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { BwLogo } from '../../components/BwBrand';
import { StaffPhoto } from '../../components/ui/staff-photo';
import { apiGet, apiPost } from '../../lib/api';
import { fmtMoney, fmtPhone, fmtRelativeTime } from '../../lib/format';
import { useMeta } from '../../lib/meta';
import { startOutboundCall } from '../../lib/pbxLive';
import { useToast } from '../../lib/toast';
import { ActionButton, CorporateFooterBar, SectionCard, StatTile, StatusBadge } from '../../ui/kit';

export function InsideApp() {
  const { user, bwRole } = useMeta();
  const toast = useToast();

  const [bootstrap, setBootstrap] = useState<Record<string, unknown> | null>(null);
  const [vaultRows, setVaultRows] = useState<Array<Record<string, unknown>>>([]);
  const [calls, setCalls] = useState<Array<Record<string, unknown>>>([]);
  const [dialPhone, setDialPhone] = useState('');
  const [dialName, setDialName] = useState('');
  const [quickPrice, setQuickPrice] = useState('2500000');
  const [quickLtv, setQuickLtv] = useState('80');
  const [quickRate, setQuickRate] = useState('4.24');

  const loadAll = useCallback(async () => {
    const [boot, vault, callRes] = await Promise.all([
      apiGet<Record<string, unknown>>('/api/inside/bootstrap').catch(() => null),
      apiGet<{ items?: Array<Record<string, unknown>>; rows?: Array<Record<string, unknown>> }>('/api/inside/vault').catch(() => null),
      apiGet<{ calls?: Array<Record<string, unknown>>; rows?: Array<Record<string, unknown>> }>('/api/inside/calls').catch(() => null),
    ]);
    if (boot) setBootstrap(boot);
    if (vault) setVaultRows(vault.items || vault.rows || []);
    if (callRes) setCalls(callRes.calls || callRes.rows || []);
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  async function quickDial(e: React.FormEvent) {
    e.preventDefault();
    if (!dialPhone.trim()) return;
    const res = await startOutboundCall({ phone: dialPhone.trim(), contactName: dialName.trim() || dialPhone.trim() });
    if (res.ok) {
      toast.success(`Inside call started (${res.mode.toUpperCase()})`);
      loadAll();
    } else {
      toast.warn(res.message || 'Could not initiate call');
    }
  }

  async function ackQueue() {
    await apiPost('/api/inside/live-ack', { timestamp: new Date().toISOString() }).catch(() => undefined);
    toast.success('Live queue status acknowledged');
  }

  const priceNum = Number(quickPrice) || 0;
  const loanNum = Math.round(priceNum * ((Number(quickLtv) || 80) / 100));
  const monthlyRate = (Number(quickRate) || 4.24) / 100 / 12;
  const nMonths = 25 * 12;
  const monthlyEmiAed =
    loanNum > 0
      ? monthlyRate > 0
        ? (loanNum * monthlyRate * Math.pow(1 + monthlyRate, nMonths)) / (Math.pow(1 + monthlyRate, nMonths) - 1)
        : loanNum / nMonths
      : 0;

  const stats = (bootstrap?.summary as Record<string, unknown> | undefined) || {};

  return (
    <div className="min-h-screen w-full overflow-x-hidden bg-[#070E1A] text-white flex flex-col">
      {/* Standalone Betterway Inside Top Bar */}
      <header className="h-16 px-4 sm:px-6 border-b border-white/10 bg-[#070E1A]/95 backdrop-blur-md flex items-center justify-between gap-3 sticky top-0 z-30">
        <div className="flex items-center gap-3 min-w-0">
          <BwLogo variant="nav" style={{ height: 26 }} tone="dark" />
          <div className="hidden sm:block h-5 w-px bg-white/15" />
          <div className="min-w-0">
            <div className="text-sm font-bold text-[#D7B158] truncate">Betterway Inside</div>
            <div className="text-[10px] text-slate-300 truncate">Standalone Live Calling & Borrower Vault</div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <ActionButton variant="gold" size="sm" icon={<CheckCircle2 className="w-3.5 h-3.5" />} onClick={ackQueue}>
            Ack Live
          </ActionButton>
          <ActionButton variant="secondary" size="sm" icon={<RefreshCw className="w-3.5 h-3.5" />} onClick={loadAll}>
            Refresh
          </ActionButton>
          <Link to="/home">
            <ActionButton variant="ghost" size="sm" className="text-white hover:bg-white/10" icon={<ArrowLeft className="w-3.5 h-3.5" />}>
              OS Desktop
            </ActionButton>
          </Link>
          <StaffPhoto name={user?.name} email={user?.email} size={32} />
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto p-4 sm:p-6 space-y-6">
        {/* Live Telemetry Row */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <StatTile
            label="Active Calls Logged"
            value={calls.length}
            hint={`${bwRole || 'Advisor'} desk`}
            tone="emerald"
            icon={<PhoneCall className="w-4 h-4" />}
          />
          <StatTile
            label="Live Vault Records"
            value={vaultRows.length}
            hint="Protected borrower queue"
            tone="gold"
            icon={<FolderLock className="w-4 h-4" />}
          />
          <StatTile
            label="Open Mortgage Files"
            value={Number(stats.openCases ?? bootstrap?.openCases ?? 0)}
            hint="Live pipeline"
            tone="navy"
            icon={<Landmark className="w-4 h-4" />}
          />
          <StatTile
            label="Unread Alerts"
            value={Number(bootstrap?.unreadNotifications ?? 0)}
            hint="Realtime SSE stream"
            tone="emerald"
            icon={<Activity className="w-4 h-4" />}
          />
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          {/* Dialer & Quick Quote */}
          <div className="space-y-5">
            <SectionCard title="Instant WebRTC Dialer" subtitle="Launch outbound calls & log disposition automatically">
              <form onSubmit={quickDial} className="space-y-3 text-[#070E1A] dark:text-white">
                <input
                  type="text"
                  value={dialName}
                  onChange={(e) => setDialName(e.target.value)}
                  placeholder="Borrower Name (optional)"
                  className="w-full h-10 px-3 rounded-xl text-xs bg-[var(--bwos-surface-2,#F6F4EF)] text-[#070E1A] border border-slate-300"
                />
                <input
                  type="tel"
                  required
                  value={dialPhone}
                  onChange={(e) => setDialPhone(e.target.value)}
                  placeholder="+971 50 000 0000"
                  className="w-full h-10 px-3 rounded-xl text-sm font-mono bg-[var(--bwos-surface-2,#F6F4EF)] text-[#070E1A] border border-slate-300"
                />
                <ActionButton type="submit" variant="primary" size="md" className="w-full" icon={<PhoneCall className="w-4 h-4" />}>
                  Call Borrower Now
                </ActionButton>
              </form>
            </SectionCard>

            <SectionCard title="On-Call EMI Estimator" subtitle="Give immediate indicative repayments while speaking">
              <div className="space-y-3 text-xs text-[#070E1A] dark:text-slate-200">
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="text-[10px] font-semibold opacity-75">Property (AED)</label>
                    <input
                      type="number"
                      value={quickPrice}
                      onChange={(e) => setQuickPrice(e.target.value)}
                      className="w-full h-9 px-2 rounded-lg bg-[var(--bwos-surface-2,#F6F4EF)] text-[#070E1A] border border-slate-300 font-mono"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-semibold opacity-75">LTV %</label>
                    <input
                      type="number"
                      value={quickLtv}
                      onChange={(e) => setQuickLtv(e.target.value)}
                      className="w-full h-9 px-2 rounded-lg bg-[var(--bwos-surface-2,#F6F4EF)] text-[#070E1A] border border-slate-300 font-mono"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-semibold opacity-75">Rate %</label>
                    <input
                      type="number"
                      step="0.01"
                      value={quickRate}
                      onChange={(e) => setQuickRate(e.target.value)}
                      className="w-full h-9 px-2 rounded-lg bg-[var(--bwos-surface-2,#F6F4EF)] text-[#070E1A] border border-slate-300 font-mono"
                    />
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-[#0E6954] text-white flex items-center justify-between">
                  <div>
                    <div className="text-[10px] uppercase tracking-wider opacity-80">Indicative Monthly EMI (25y)</div>
                    <div className="text-lg font-bold font-mono">{fmtMoney(monthlyEmiAed)}</div>
                  </div>
                  <Calculator className="w-6 h-6 text-[#D7B158]" />
                </div>
              </div>
            </SectionCard>
          </div>

          {/* Live Vault & Recent Calls */}
          <div className="lg:col-span-2 space-y-5">
            <SectionCard
              title="Live Protected Client Vault Queue"
              subtitle="One-tap call initiation with audited CRM vault access"
              actions={
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0E6954]">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  Audited
                </span>
              }
            >
              <div className="space-y-2 max-h-80 overflow-y-auto text-[#070E1A]">
                {vaultRows.length === 0 ? (
                  <div className="text-xs text-slate-500 py-6 text-center">No vault leads currently queued for your desk.</div>
                ) : (
                  vaultRows.slice(0, 12).map((row, idx) => (
                    <div
                      key={String(row.id || idx)}
                      className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex flex-wrap items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-bold truncate">{String(row.client_name || row.name || 'Borrower')}</div>
                        <div className="text-[11px] text-slate-600">
                          {String(row.property_area || row.source || 'Dubai Mortgage Enquiry')} •{' '}
                          {row.loan_amount_aed ? fmtMoney(row.loan_amount_aed) : 'Pre-Qual'}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <StatusBadge status={row.status || 'NEW'} />
                        {Boolean(row.phone) && (
                          <ActionButton
                            variant="primary"
                            size="sm"
                            icon={<PhoneCall className="w-3 h-3" />}
                            onClick={() => {
                              setDialPhone(String(row.phone));
                              setDialName(String(row.client_name || row.name || ''));
                            }}
                          >
                            Load Dialer
                          </ActionButton>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </SectionCard>

            <SectionCard title="Recent Inside Call Log" subtitle="Outbound & inbound brokerage voice log">
              <div className="space-y-2 max-h-64 overflow-y-auto text-[#070E1A]">
                {calls.length === 0 ? (
                  <div className="text-xs text-slate-500 py-5 text-center">No calls recorded yet in this session.</div>
                ) : (
                  calls.slice(0, 10).map((c, idx) => (
                    <div
                      key={String(c.id || idx)}
                      className="p-2.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex items-center justify-between text-xs"
                    >
                      <div>
                        <div className="font-semibold">{String(c.contact_name || fmtPhone(c.phone))}</div>
                        <div className="text-[11px] text-slate-500">{fmtPhone(c.phone)}</div>
                      </div>
                      <div className="text-right">
                        <StatusBadge status={c.outcome || c.status || 'LOGGED'} />
                        {Boolean(c.created_at) && (
                          <div className="text-[10px] text-slate-500 mt-0.5">{fmtRelativeTime(c.created_at)}</div>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </SectionCard>
          </div>
        </div>

        <CorporateFooterBar />
      </main>
    </div>
  );
}
