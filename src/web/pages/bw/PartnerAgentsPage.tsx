import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Award,
  Banknote,
  Building2,
  CheckCircle2,
  PauseCircle,
  PlayCircle,
  Plus,
  ShieldCheck,
  SlidersHorizontal,
  Users,
  XCircle,
} from 'lucide-react';
import { apiGet, apiPatch, apiPost } from '../../lib/api';
import { fmtDateTime, fmtMoney } from '../../lib/format';
import { useToast } from '../../lib/toast';
import {
  AnimatedTabRail,
  CorporateActionButton,
  CorporatePageTransition,
  SpotlightSurface,
} from '../../components/motion/CorporatePrimitives21';
import { MetricTile, StatusPill } from '../../components/os/UiKit';
import { PageHeader, SectionCard } from '../../ui/kit';
import { PartnerCustomiseDialog } from './PartnerCustomiseDialog';
import { PartnerPlansPanel } from './PartnerPlansPanel';
import { useLiveReload } from '../../lib/live';
import { usePaged } from '../../components/paging';

interface PartnerAgency {
  id: number;
  partnerCode: string;
  partnerType?: string;
  planId?: number | null;
  planName?: string | null;
  approvalPlanName?: string | null;
  companyName: string;
  reraOrn: string;
  tradeLicense: string;
  contactName: string;
  email: string;
  phone: string;
  corporateBankName: string;
  corporateIban: string;
  vatRegistered: boolean;
  trn: string;
  defaultSplitPct: number;
  portalEnabled: boolean;
  status: 'Pending Approval' | 'Approved' | 'Suspended' | 'Rejected' | string;
  createdAt?: string;
}

interface PartnerPayout {
  id: number;
  payoutNo: string;
  partnerAgencyId: number;
  partnerCode: string;
  partnerCompanyName: string;
  payeeAccountType: string;
  destinationIban: string;
  amountAed: number;
  vatAmountAed: number;
  totalAed: number;
  status: string;
  payoutDate: string | null;
  bankRef: string;
  notes: string;
  createdAt: string;
}

type PartnerTab = 'pending' | 'approved' | 'suspended' | 'rejected' | 'payouts' | 'plans';

export function PartnerAgentsPage() {
  const toast = useToast();
  const [tab, setTab] = useState<PartnerTab>('pending');
  const [partners, setPartners] = useState<PartnerAgency[]>([]);
  const [payouts, setPayouts] = useState<PartnerPayout[]>([]);
  const [busyId, setBusyId] = useState<number | null>(null);

  // Reject with reason modal state
  const [rejectTarget, setRejectTarget] = useState<PartnerAgency | null>(null);
  const [customiseTarget, setCustomiseTarget] = useState<PartnerAgency | null>(null);
  const [rejectReason, setRejectReason] = useState('Missing valid RERA ORN / DED Trade Licence or Corporate IBAN verification');

  // New partner form
  const [companyName, setCompanyName] = useState('');
  const [contactName, setContactName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('+971 50 ');
  const [tradeLicense, setTradeLicense] = useState('');
  const [reraOrn, setReraOrn] = useState('');
  const [splitPct, setSplitPct] = useState('20');
  const [corporateIban, setCorporateIban] = useState('');

  // Payout form
  const [payoutPartnerId, setPayoutPartnerId] = useState('');
  const [payoutAmount, setPayoutAmount] = useState('12000');
  const [payoutChecked, setPayoutChecked] = useState(false);
  const [payoutNote, setPayoutNote] = useState('Disbursed Mortgage Introducer Settlement');

  const load = useCallback(async () => {
    const [pRes, payRes] = await Promise.all([
      apiGet<{ partners?: PartnerAgency[] }>('/api/v1/partners').catch(() => null),
      apiGet<{ payouts?: PartnerPayout[] }>('/api/v1/partners/payouts').catch(() => null),
    ]);
    if (pRes?.partners) {
      setPartners(pRes.partners);
      const firstApproved = pRes.partners.find((p) => p.status === 'Approved') || pRes.partners[0];
      if (firstApproved && !payoutPartnerId) setPayoutPartnerId(String(firstApproved.id));
    }
    if (payRes?.payouts) setPayouts(payRes.payouts);
  }, [payoutPartnerId]);

  useEffect(() => {
    load();
  }, [load]);
  useLiveReload(load, ['partners']);

  const counts = useMemo(() => {
    return {
      pending: partners.filter((p) => p.status === 'Pending Approval').length,
      approved: partners.filter((p) => p.status === 'Approved').length,
      suspended: partners.filter((p) => p.status === 'Suspended').length,
      rejected: partners.filter((p) => p.status === 'Rejected').length,
      payouts: payouts.length,
    };
  }, [partners, payouts]);

  const visiblePartners = useMemo(() => {
    if (tab === 'pending') return partners.filter((p) => p.status === 'Pending Approval');
    if (tab === 'approved') return partners.filter((p) => p.status === 'Approved');
    if (tab === 'suspended') return partners.filter((p) => p.status === 'Suspended');
    if (tab === 'rejected') return partners.filter((p) => p.status === 'Rejected');
    return partners;
  }, [partners, tab]);

  async function addPartner(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiPost('/api/e/partner_agencies', {
        company_name: companyName.trim(),
        contact_name: contactName.trim(),
        email: email.trim().toLowerCase(),
        phone: phone.trim(),
        trade_license: tradeLicense.trim() || 'DED-PENDING',
        rera_orn: reraOrn.trim(),
        default_split_pct: Number(splitPct) || 20,
        corporate_iban: corporateIban.trim().toUpperCase(),
        status: 'Pending Approval',
      });
      setCompanyName('');
      setContactName('');
      setEmail('');
      setTradeLicense('');
      setReraOrn('');
      setCorporateIban('');
      setTab('pending');
      toast.success('Partner brokerage submitted for approval');
      load();
    } catch (err) {
      toast.error(err);
    }
  }

  async function decidePartner(partner: PartnerAgency, action: 'approve' | 'suspend' | 'reject' | 'reactivate', note?: string) {
    setBusyId(partner.id);
    try {
      await apiPatch(`/api/v1/partners/${partner.id}`, { action, note });
      toast.success(`${partner.companyName}: ${action.toUpperCase()} completed`);
      setRejectTarget(null);
      load();
    } catch (err) {
      toast.error(err);
    } finally {
      setBusyId(null);
    }
  }

  async function createPayout(e: React.FormEvent) {
    e.preventDefault();
    if (!payoutPartnerId) return;
    const target = partners.find((p) => String(p.id) === payoutPartnerId);
    const amount = Number(payoutAmount) || 0;
    if (amount <= 0) return;
    if (!target?.corporateIban) {
      toast.error('This partner has no company bank account (IBAN) on file. Add it on the partner record first.');
      return;
    }
    if (!payoutChecked) {
      toast.error('Confirm that you have seen the trade licence and the bank letter');
      return;
    }
    try {
      await apiPost(`/api/v1/partners/${payoutPartnerId}/payouts`, {
        amountAed: amount,
        vatAmountAed: target?.vatRegistered ? Math.round(amount * 0.05) : 0,
        payeeAccountType: 'CORPORATE',
        destinationIban: target.corporateIban,
        ornVerified: payoutChecked,
        bankLetterVerified: payoutChecked,
        note: payoutNote.trim(),
      });
      setPayoutChecked(false);
      toast.success('Sent to both Owners for approval');
      load();
    } catch (err) {
      toast.error(err);
    }
  }

  const totalPayoutsAed = payouts.reduce((s, p) => s + Number(p.totalAed || 0), 0);

  const visiblePartnersPage = usePaged(visiblePartners, { key: tab });
  const payoutsPage = usePaged(payouts);

  return (
    <CorporatePageTransition className="space-y-5">
      <PageHeader
        eyebrow="Company Operations"
        title="Partner Agents"
        subtitle="Approve or stop a partner, choose what they are paid, and answer their portal. Payouts go to a company bank account only."
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <MetricTile label="Approved Partners" value={counts.approved} hint="Can use the Hub" tone="emerald" />
        <MetricTile label="Pending Review" value={counts.pending} hint="Waiting for the licence check" tone="gold" />
        <MetricTile label="Suspended / Rejected" value={`${counts.suspended} / ${counts.rejected}`} hint="On hold" tone="navy" />
        <MetricTile label="Partner payouts" value={fmtMoney(totalPayoutsAed)} hint={`${counts.payouts} settlement entries`} tone="default" />
      </div>

      <SectionCard title="Add a partner agency">
        <form onSubmit={addPartner} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <input
            required
            value={companyName}
            onChange={(e) => setCompanyName(e.target.value)}
            placeholder="Agency name *"
            className="h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
          />
          <input
            required
            value={contactName}
            onChange={(e) => setContactName(e.target.value)}
            placeholder="Contact person *"
            className="h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
          />
          <input
            required
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="Company e-mail *"
            className="h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
          />
          <input
            required
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="Phone / WhatsApp *"
            className="h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
          />
          <input
            required
            value={tradeLicense}
            onChange={(e) => setTradeLicense(e.target.value)}
            placeholder="DED Trade Licence No. *"
            className="h-10 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
          />
          <input
            value={reraOrn}
            onChange={(e) => setReraOrn(e.target.value)}
            placeholder="RERA ORN (optional)"
            className="h-10 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
          />
          <input
            type="number"
            min="0"
            max="50"
            value={splitPct}
            onChange={(e) => setSplitPct(e.target.value)}
            placeholder="Partner’s share %"
            className="h-10 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
          />
          <CorporateActionButton type="submit" variant="primary" icon={<Plus className="w-3.5 h-3.5" />}>
            Register Partner
          </CorporateActionButton>
        </form>
      </SectionCard>

      <AnimatedTabRail
        layoutIdPrefix="partner-tabs"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'pending', label: 'Pending', count: counts.pending },
          { id: 'approved', label: 'Approved', count: counts.approved },
          { id: 'suspended', label: 'Suspended', count: counts.suspended },
          { id: 'rejected', label: 'Rejected', count: counts.rejected },
          { id: 'payouts', label: 'Payouts', icon: <Banknote className="w-3.5 h-3.5" />, count: counts.payouts },
          { id: 'plans', label: 'Plans & what partners read', icon: <Award className="w-3.5 h-3.5" /> },
        ]}
      />

      {tab === 'plans' ? (
        <PartnerPlansPanel />
      ) : tab !== 'payouts' ? (
        <SectionCard
          title={`${tab.charAt(0).toUpperCase() + tab.slice(1)} agencies (${visiblePartners.length})`}
          actions={<Users className="w-4 h-4 text-[#0E6954]" />}
        >
          {visiblePartners.length === 0 ? (
            <div className="py-6 text-xs text-[var(--bwos-muted,#516075)]">
              No {tab} agencies.
            </div>
          ) : (
            <>
              <div className="space-y-3 text-xs">
                {visiblePartnersPage.rows.map((p) => (
                  <SpotlightSurface
                    key={p.id}
                    className="p-4 rounded-2xl border border-[var(--bwos-border,rgba(7,14,26,0.1))] bg-[var(--bwos-surface-2,#F6F4EF)] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <Building2 className="w-4 h-4 text-[#0E6954]" />
                        <span className="font-mono font-bold text-[#0E6954]">{p.partnerCode}</span>
                        <span className="font-bold text-sm">{p.companyName}</span>
                        <StatusPill label={p.partnerType === 'Affiliate' ? 'Affiliate' : 'RERA Agent'} tone="navy" />
                        <StatusPill
                          label={
                            p.planName
                              ? `Plan: ${p.planName}`
                              : p.approvalPlanName
                                ? `Gets ${p.approvalPlanName} on approval`
                                : `${p.defaultSplitPct}% split · no plan`
                          }
                          tone="gold"
                        />
                        <StatusPill
                          label={p.status}
                          tone={
                            p.status === 'Approved'
                              ? 'emerald'
                              : p.status === 'Rejected'
                                ? 'red'
                                : p.status === 'Suspended'
                                  ? 'slate'
                                  : 'gold'
                          }
                        />
                      </div>
                      <div className="text-[11px] opacity-80">
                        Contact: <strong>{p.contactName}</strong> · {p.email} · {p.phone}
                      </div>
                      <div className="text-[11px] font-mono opacity-70">
                        DED Licence: {p.tradeLicense || '—'} · ORN: {p.reraOrn || '—'} · IBAN: {p.corporateIban || 'Pending Verification'}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <CorporateActionButton
                        variant="secondary"
                        size="sm"
                        icon={<SlidersHorizontal className="w-3.5 h-3.5" />}
                        onClick={() => setCustomiseTarget(p)}
                      >
                        Plan &amp; features
                      </CorporateActionButton>
                      {(p.status === 'Pending Approval' || p.status === 'Rejected') && (
                        <CorporateActionButton
                          variant="primary"
                          size="sm"
                          loading={busyId === p.id}
                          icon={<CheckCircle2 className="w-3.5 h-3.5" />}
                          onClick={() => decidePartner(p, 'approve', 'Verified ORN/DED & approved')}
                        >
                          Approve
                        </CorporateActionButton>
                      )}
                      {p.status === 'Pending Approval' && (
                        <CorporateActionButton
                          variant="secondary"
                          size="sm"
                          className="border-rose-500/40 text-rose-700 dark:text-rose-300"
                          loading={busyId === p.id}
                          icon={<XCircle className="w-3.5 h-3.5" />}
                          onClick={() => setRejectTarget(p)}
                        >
                          Reject
                        </CorporateActionButton>
                      )}
                      {p.status === 'Approved' && (
                        <CorporateActionButton
                          variant="secondary"
                          size="sm"
                          loading={busyId === p.id}
                          icon={<PauseCircle className="w-3.5 h-3.5" />}
                          onClick={() => decidePartner(p, 'suspend', 'Portal temporarily suspended by governance')}
                        >
                          Suspend
                        </CorporateActionButton>
                      )}
                      {p.status === 'Suspended' && (
                        <CorporateActionButton
                          variant="primary"
                          size="sm"
                          loading={busyId === p.id}
                          icon={<PlayCircle className="w-3.5 h-3.5" />}
                          onClick={() => decidePartner(p, 'reactivate', 'Partner agency reactivated')}
                        >
                          Reactivate
                        </CorporateActionButton>
                      )}
                    </div>
                  </SpotlightSurface>
                ))}
              </div>
              {visiblePartnersPage.pager}
            </>
          )}
        </SectionCard>
      ) : (
        <div className="space-y-4">
          <SectionCard title="Initiate Corporate Partner Commission Payout" subtitle="UAE company bank account only · both Co-Owners approve">
            <form onSubmit={createPayout} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              <select
                required
                value={payoutPartnerId}
                onChange={(e) => setPayoutPartnerId(e.target.value)}
                className="h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
              >
                <option value="">Select Approved Partner…</option>
                {partners.map((p) => (
                  <option key={p.id} value={String(p.id)}>
                    {p.partnerCode} — {p.companyName} ({p.defaultSplitPct}%)
                  </option>
                ))}
              </select>
              <input
                required
                type="number"
                min="100"
                value={payoutAmount}
                onChange={(e) => setPayoutAmount(e.target.value)}
                placeholder="Net Payout AED"
                className="h-10 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
              />
              <input
                value={payoutNote}
                onChange={(e) => setPayoutNote(e.target.value)}
                placeholder="BW-REF / Settlement Reference"
                className="h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
              />
              <label className="sm:col-span-2 lg:col-span-4 flex items-start gap-2 leading-snug">
                <input type="checkbox" checked={payoutChecked} onChange={(e) => setPayoutChecked(e.target.checked)} className="mt-0.5" />
                <span>I have seen this partner&apos;s valid trade licence and the bank letter for the company account.</span>
              </label>
              <CorporateActionButton type="submit" variant="gold" icon={<ShieldCheck className="w-3.5 h-3.5" />}>
                Send to both Owners
              </CorporateActionButton>
            </form>
          </SectionCard>

          <SectionCard title={`Partner payouts (${payouts.length})`} actions={<Award className="w-4 h-4 text-[#D7B158]" />}>
            {payouts.length === 0 ? (
              <div className="py-5 text-xs text-[var(--bwos-muted,#516075)]">No partner payouts recorded yet.</div>
            ) : (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-[var(--bwos-border,rgba(7,14,26,0.1))] text-[var(--bwos-muted,#516075)]">
                        <th className="py-2 pr-3">Payout No.</th>
                        <th className="py-2 pr-3">Partner Brokerage</th>
                        <th className="py-2 pr-3">Corporate IBAN</th>
                        <th className="py-2 pr-3 text-right">Net (AED)</th>
                        <th className="py-2 pr-3 text-right">Total (AED)</th>
                        <th className="py-2 pr-3">Status</th>
                        <th className="py-2">Created</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--bwos-border,rgba(7,14,26,0.06))]">
                      {payoutsPage.rows.map((pay) => (
                        <tr key={pay.id}>
                          <td className="py-2 pr-3 font-mono font-bold text-[#0E6954]">{pay.payoutNo}</td>
                          <td className="py-2 pr-3 font-bold">{pay.partnerCompanyName}</td>
                          <td className="py-2 pr-3 font-mono text-[11px]">{pay.destinationIban || '—'}</td>
                          <td className="py-2 pr-3 text-right font-mono">{fmtMoney(pay.amountAed)}</td>
                          <td className="py-2 pr-3 text-right font-mono font-bold">{fmtMoney(pay.totalAed)}</td>
                          <td className="py-2 pr-3">
                            <StatusPill label={pay.status} tone={pay.status === 'Paid' || pay.status === 'Approved' ? 'emerald' : 'gold'} />
                          </td>
                          <td className="py-2 text-[11px] opacity-70">{fmtDateTime(pay.createdAt)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {payoutsPage.pager}
              </>
            )}
          </SectionCard>
        </div>
      )}

      <PartnerCustomiseDialog partner={customiseTarget} onClose={() => setCustomiseTarget(null)} onSaved={() => void load()} />

      {/* Reject Reason Modal */}
      {rejectTarget && createPortal(
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <div className="max-w-md w-full rounded-2xl bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))] p-5 space-y-3 shadow-2xl">
            <h3 className="text-sm font-bold">Reject Partner Brokerage: {rejectTarget.companyName}</h3>
            <p className="text-xs opacity-75">Provide a governance reason logged in the audit trail:</p>
            <textarea
              rows={3}
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              className="w-full p-3 rounded-xl text-xs bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
            />
            <div className="flex justify-end gap-2">
              <CorporateActionButton variant="secondary" size="sm" onClick={() => setRejectTarget(null)}>
                Cancel
              </CorporateActionButton>
              <CorporateActionButton
                variant="obsidian"
                size="sm"
                className="bg-rose-700 hover:bg-rose-800 text-white"
                loading={busyId === rejectTarget.id}
                onClick={() => decidePartner(rejectTarget, 'reject', rejectReason)}
              >
                Confirm Rejection
              </CorporateActionButton>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </CorporatePageTransition>
  );
}
