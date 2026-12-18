import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { RotateCcw, Save } from 'lucide-react';
import { apiGet, apiPut } from '../../lib/api';
import { extractErrorMessage } from '../../lib/http-messages';
import { useToast } from '../../lib/toast';
import { ModalDialog } from '../../ui/kit';
import { CorporateActionButton } from '../../components/motion/CorporatePrimitives21';
import {
  PARTNER_FEATURES,
  PARTNER_PAYOUT_MODELS,
  type PartnerFeatureKey,
  type PartnerFeatures,
  type PartnerPayoutModel,
  type PartnerPayoutTerms,
} from '../../../shared/partner-features';

export interface PartnerPlanSummary {
  id: number;
  name: string;
  audience: string;
  status: string;
  defaultForNew: boolean;
  description: string;
  partners: number;
  terms: PartnerPayoutTerms;
  features: Record<PartnerFeatureKey, boolean | null>;
}

interface TermsResponse {
  planId: number | null;
  accountManagerId: number | null;
  custom: {
    payoutModel: PartnerPayoutModel | null;
    splitPct: number | null;
    loanPct: number | null;
    flatFeeAed: number | null;
    payoutDays: number | null;
  };
  featureOverrides: Partial<Record<PartnerFeatureKey, boolean>>;
  effective: {
    plan: { id: number; name: string } | null;
    terms: PartnerPayoutTerms;
    features: PartnerFeatures;
    customised: string[];
  };
}

type Tri = 'plan' | 'on' | 'off';

const inputCls =
  'w-full rounded-xl border border-[var(--bwos-border,rgba(7,14,26,0.14))] bg-[var(--bwos-surface,#fff)] px-3 py-2 text-sm';

function numOrNull(v: string): number | null {
  if (v.trim() === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function describe(t: PartnerPayoutTerms): string {
  if (t.payoutModel === 'Flat fee per case') return `AED ${t.flatFeeAed.toLocaleString('en-AE')} per disbursed loan`;
  if (t.payoutModel === 'Percent of loan') return `${t.loanPct}% of the loan`;
  return `${t.splitPct}% of Betterway's bank fee`;
}

export function PartnerCustomiseDialog({
  partner,
  onClose,
  onSaved,
}: {
  partner: { id: number; partnerCode: string; companyName: string; partnerType?: string } | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const [loaded, setLoaded] = useState<TermsResponse | null>(null);
  const [plans, setPlans] = useState<PartnerPlanSummary[]>([]);
  const [contacts, setContacts] = useState<Array<{ id: number; name: string; title: string }>>([]);
  const [planId, setPlanId] = useState('');
  const [contactId, setContactId] = useState('');
  const [model, setModel] = useState('');
  const [splitPct, setSplitPct] = useState('');
  const [loanPct, setLoanPct] = useState('');
  const [flatFee, setFlatFee] = useState('');
  const [payoutDays, setPayoutDays] = useState('');
  const [features, setFeatures] = useState<Record<string, Tri>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!partner) return;
    setError(null);
    setLoaded(null);
    Promise.all([
      apiGet<TermsResponse>(`/api/v1/partners/${partner.id}/terms`),
      apiGet<{ plans: PartnerPlanSummary[] }>('/api/v1/partners/plans'),
      apiGet<{ contacts: Array<{ id: number; name: string; title: string }> }>('/api/v1/partners/staff-contacts'),
    ])
      .then(([t, p, c]) => {
        setLoaded(t);
        setPlans(p.plans);
        setContacts(c.contacts);
        setPlanId(t.planId ? String(t.planId) : '');
        setContactId(t.accountManagerId ? String(t.accountManagerId) : '');
        setModel(t.custom.payoutModel ?? '');
        setSplitPct(t.custom.splitPct === null ? '' : String(t.custom.splitPct));
        setLoanPct(t.custom.loanPct === null ? '' : String(t.custom.loanPct));
        setFlatFee(t.custom.flatFeeAed === null ? '' : String(t.custom.flatFeeAed));
        setPayoutDays(t.custom.payoutDays === null ? '' : String(t.custom.payoutDays));
        setFeatures(
          Object.fromEntries(
            PARTNER_FEATURES.map(f => {
              const o = t.featureOverrides[f.key];
              return [f.key, o === true ? 'on' : o === false ? 'off' : 'plan'];
            }),
          ),
        );
      })
      .catch(e => setError(extractErrorMessage(e)));
  }, [partner]);

  const selectedPlan = useMemo(() => plans.find(p => String(p.id) === planId) ?? null, [plans, planId]);
  const eligiblePlans = plans.filter(
    p =>
      (p.status !== 'Archived' || String(p.id) === planId) &&
      (p.audience === 'Agents and affiliates' ||
        (p.audience === 'Affiliates only' ? partner?.partnerType === 'Affiliate' : partner?.partnerType !== 'Affiliate')),
  );

  const planFeature = (key: PartnerFeatureKey): boolean => {
    const v = selectedPlan?.features[key];
    if (v === null || v === undefined) return PARTNER_FEATURES.find(f => f.key === key)?.default ?? false;
    return v;
  };

  async function save() {
    if (!partner || !loaded) return;
    setSaving(true);
    setError(null);
    try {
      const body: Record<string, unknown> = {
        features: Object.fromEntries(Object.entries(features).map(([k, v]) => [k, v === 'plan' ? null : v === 'on'])),
      };
      const nextPlan = planId ? Number(planId) : null;
      if (nextPlan !== loaded.planId) body.planId = nextPlan;
      const nextContact = contactId ? Number(contactId) : null;
      if (nextContact !== loaded.accountManagerId) body.accountManagerId = nextContact;
      const custom = {
        payoutModel: model || null,
        splitPct: numOrNull(splitPct),
        loanPct: numOrNull(loanPct),
        flatFeeAed: numOrNull(flatFee),
        payoutDays: numOrNull(payoutDays),
      };
      const changedCustom = Object.fromEntries(
        Object.entries(custom).filter(([k, v]) => v !== (loaded.custom as Record<string, unknown>)[k]),
      );
      if (Object.keys(changedCustom).length) body.custom = changedCustom;
      await apiPut(`/api/v1/partners/${partner.id}/terms`, body);
      toast.success(`${partner.companyName}: portal settings saved`);
      onSaved();
      onClose();
    } catch (e) {
      setError(extractErrorMessage(e));
    } finally {
      setSaving(false);
    }
  }

  if (!partner) return null;
  // Portal to <body>: the page's animated wrapper creates a stacking context the shell footer would sit above.
  return createPortal(
    <ModalDialog
      open={Boolean(partner)}
      onClose={onClose}
      title={partner ? `Plan & features · ${partner.companyName}` : 'Plan & features'}
      subtitle={partner ? `${partner.partnerCode} · ${partner.partnerType || 'RERA Agent'}` : undefined}
      maxWidth="max-w-3xl"
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <p className="text-[11px] opacity-70">Plans and payout terms: Owners and Office Admin only. Features: any partner administrator.</p>
          <div className="flex gap-2">
            <CorporateActionButton variant="secondary" size="sm" onClick={onClose}>
              Cancel
            </CorporateActionButton>
            <CorporateActionButton variant="primary" size="sm" loading={saving} disabled={!loaded} icon={<Save className="h-3.5 w-3.5" />} onClick={save}>
              Save
            </CorporateActionButton>
          </div>
        </div>
      }
    >
      {error && <p className="mb-3 rounded-xl bg-rose-50 px-3 py-2 text-xs text-rose-800" role="alert">{error}</p>}
      {!loaded && !error && <p className="py-6 text-xs opacity-70">Loading…</p>}
      {loaded && (
        <div className="space-y-6 text-sm">
          <section className="rounded-2xl bg-[var(--bwos-surface-2,#F6F4EF)] p-4">
            <p className="text-[11px] font-semibold uppercase tracking-wide opacity-60">What the partner gets now</p>
            <p className="mt-1 font-semibold">{loaded.effective.plan?.name ?? 'No plan (joining terms)'} · {describe(loaded.effective.terms)}</p>
            <p className="text-xs opacity-75">
              Paid within {loaded.effective.terms.payoutDays} days of disbursal ·{' '}
              {PARTNER_FEATURES.filter(f => loaded.effective.features[f.key]).length} of {PARTNER_FEATURES.length} portal features on
              {loaded.effective.customised.length ? ` · ${loaded.effective.customised.length} custom setting${loaded.effective.customised.length > 1 ? 's' : ''}` : ''}
            </p>
          </section>

          <section className="grid gap-4 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1 block text-xs font-semibold">Plan</span>
              <select value={planId} onChange={e => setPlanId(e.target.value)} className={inputCls}>
                <option value="">No plan: keep joining terms</option>
                {eligiblePlans.map(p => (
                  <option key={p.id} value={p.id}>
                    {p.name} · {describe(p.terms)}
                    {p.status === 'Archived' ? ' (archived)' : ''}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-semibold">Betterway contact shown to the partner</span>
              <select value={contactId} onChange={e => setContactId(e.target.value)} className={inputCls}>
                <option value="">Partner desk (no named contact)</option>
                {contacts.map(c => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                    {c.title ? ` · ${c.title}` : ''}
                  </option>
                ))}
              </select>
            </label>
          </section>

          <section>
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-xs font-semibold">Custom payout terms for this partner only</h3>
              <button
                type="button"
                className="inline-flex items-center gap-1 text-[11px] font-semibold opacity-70 hover:opacity-100"
                onClick={() => {
                  setModel('');
                  setSplitPct('');
                  setLoanPct('');
                  setFlatFee('');
                  setPayoutDays('');
                }}
              >
                <RotateCcw className="h-3 w-3" /> Use plan terms
              </button>
            </div>
            <p className="mb-3 text-[11px] opacity-70">Leave a box empty to use the plan. Filled boxes override the plan for this partner.</p>
            <div className="grid gap-3 sm:grid-cols-5">
              <label className="block sm:col-span-2">
                <span className="mb-1 block text-[11px] font-semibold">How paid</span>
                <select value={model} onChange={e => setModel(e.target.value)} className={inputCls}>
                  <option value="">Plan: {selectedPlan?.terms.payoutModel ?? 'Share of Betterway fee'}</option>
                  {PARTNER_PAYOUT_MODELS.map(m => (
                    <option key={m} value={m}>{m}</option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="mb-1 block text-[11px] font-semibold">Fee share %</span>
                <input inputMode="decimal" value={splitPct} onChange={e => setSplitPct(e.target.value)} placeholder={String(selectedPlan?.terms.splitPct ?? loaded.effective.terms.splitPct)} className={inputCls} />
              </label>
              <label className="block">
                <span className="mb-1 block text-[11px] font-semibold">% of loan</span>
                <input inputMode="decimal" value={loanPct} onChange={e => setLoanPct(e.target.value)} placeholder={String(selectedPlan?.terms.loanPct ?? 0)} className={inputCls} />
              </label>
              <label className="block">
                <span className="mb-1 block text-[11px] font-semibold">Flat fee AED</span>
                <input inputMode="numeric" value={flatFee} onChange={e => setFlatFee(e.target.value)} placeholder={String(selectedPlan?.terms.flatFeeAed ?? 0)} className={inputCls} />
              </label>
              <label className="block sm:col-span-2">
                <span className="mb-1 block text-[11px] font-semibold">Payout target (days after disbursal)</span>
                <input inputMode="numeric" value={payoutDays} onChange={e => setPayoutDays(e.target.value)} placeholder={String(selectedPlan?.terms.payoutDays ?? 30)} className={inputCls} />
              </label>
            </div>
          </section>

          <section>
            <h3 className="mb-2 text-xs font-semibold">Portal features</h3>
            <ul className="divide-y divide-[var(--bwos-border,rgba(7,14,26,0.08))] rounded-2xl border border-[var(--bwos-border,rgba(7,14,26,0.1))]">
              {PARTNER_FEATURES.map(f => {
                const value = features[f.key] ?? 'plan';
                const inherited = planFeature(f.key);
                return (
                  <li key={f.key} className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5">
                    <div className="min-w-0">
                      <p className="text-[13px] font-semibold">{f.label}</p>
                      <p className="text-[11px] opacity-70">{f.hint}</p>
                    </div>
                    <div className="inline-flex rounded-lg border border-[var(--bwos-border,rgba(7,14,26,0.14))] p-0.5 text-[11px]" role="radiogroup" aria-label={f.label}>
                      {(['plan', 'on', 'off'] as Tri[]).map(opt => (
                        <button
                          key={opt}
                          type="button"
                          role="radio"
                          aria-checked={value === opt}
                          onClick={() => setFeatures(prev => ({ ...prev, [f.key]: opt }))}
                          className={`rounded-md px-2.5 py-1 font-semibold ${value === opt ? 'bg-[#070E1A] text-white' : 'opacity-70'}`}
                        >
                          {opt === 'plan' ? `Plan (${inherited ? 'on' : 'off'})` : opt === 'on' ? 'On' : 'Off'}
                        </button>
                      ))}
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        </div>
      )}
    </ModalDialog>,
    document.body,
  );
}
