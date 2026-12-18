import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Award, ExternalLink, FolderOpen, Megaphone, Pencil, Plus } from 'lucide-react';
import { apiGet } from '../../lib/api';
import { extractErrorMessage } from '../../lib/http-messages';
import { SectionCard } from '../../ui/kit';
import { StatusPill } from '../../components/os/UiKit';
import { PARTNER_FEATURES } from '../../../shared/partner-features';
import type { PartnerPlanSummary } from './PartnerCustomiseDialog';

function describe(t: PartnerPlanSummary['terms']): string {
  if (t.payoutModel === 'Flat fee per case') return `AED ${t.flatFeeAed.toLocaleString('en-AE')} per disbursed loan`;
  if (t.payoutModel === 'Percent of loan') return `${t.loanPct}% of the loan`;
  return `${t.splitPct}% of Betterway's bank fee`;
}

const linkBtn =
  'inline-flex items-center gap-1.5 rounded-xl border border-[var(--bwos-border,rgba(7,14,26,0.14))] bg-[var(--bwos-surface,#fff)] px-3 py-1.5 text-xs font-semibold hover:border-[#D7B158]';

/** Plans (payout terms + features) and the content partners see in the portal. */
export function PartnerPlansPanel() {
  const [plans, setPlans] = useState<PartnerPlanSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiGet<{ plans: PartnerPlanSummary[] }>('/api/v1/partners/plans')
      .then(r => setPlans(r.plans))
      .catch(e => setError(extractErrorMessage(e)));
  }, []);

  return (
    <div className="space-y-5">
      <SectionCard
        title="Partner plans"
        subtitle="A plan sets how partners are paid and which portal features they see. New partners get the plan marked for their type when approved; change it with Plan & features. Owners and Office Admin edit plans."
        actions={
          <Link to="/e/partner_plans/new" className={linkBtn}>
            <Plus className="h-3.5 w-3.5" /> New plan
          </Link>
        }
      >
        {error && <p className="text-xs text-rose-700">{error}</p>}
        {!plans && !error && <p className="py-4 text-xs opacity-70">Loading…</p>}
        {plans && !plans.length && (
          <div className="rounded-2xl border border-dashed border-[var(--bwos-border,rgba(7,14,26,0.18))] p-6 text-center text-xs">
            <p className="text-sm font-semibold">No plans yet</p>
            <p className="mx-auto mt-1 max-w-md opacity-75">
              Partners without a plan keep the split they joined on, with every standard portal feature. Create plans such as Standard Agent, Gold
              Agent and Affiliate, then assign them.
            </p>
          </div>
        )}
        {plans && plans.length > 0 && (
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {plans.map(p => {
              const on = PARTNER_FEATURES.filter(f => (p.features[f.key] ?? f.default) === true);
              return (
                <div key={p.id} className="flex flex-col rounded-2xl border border-[var(--bwos-border,rgba(7,14,26,0.1))] bg-[var(--bwos-surface-2,#F6F4EF)] p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="flex items-center gap-1.5 text-sm font-bold">
                        <Award className="h-4 w-4 text-[#8A6518]" /> {p.name}
                      </p>
                      <p className="text-[11px] opacity-70">{p.audience} · {p.partners} partner{p.partners === 1 ? '' : 's'}</p>
                      {p.defaultForNew && p.status === 'Active' && (
                        <p className="mt-1 text-[11px] font-semibold text-[#8A6518]">Given to new partners on approval</p>
                      )}
                    </div>
                    <StatusPill label={p.status} tone={p.status === 'Active' ? 'emerald' : 'slate'} />
                  </div>
                  <p className="mt-3 text-[13px] font-semibold">{describe(p.terms)}</p>
                  <p className="text-[11px] opacity-75">
                    Paid within {p.terms.payoutDays} days
                    {p.terms.boostAfterCases > 0 ? ` · +${p.terms.boostSplitPct}% after ${p.terms.boostAfterCases} loans a year` : ''}
                    {p.terms.inviteBonusAed > 0 ? ` · AED ${p.terms.inviteBonusAed.toLocaleString('en-AE')} invite bonus` : ''}
                  </p>
                  <p className="mt-3 text-[11px] opacity-70">{on.length} of {PARTNER_FEATURES.length} features: {on.map(f => f.label).join(', ')}</p>
                  <div className="mt-auto pt-3">
                    <Link to={`/e/partner_plans/${p.id}/edit`} className={linkBtn}>
                      <Pencil className="h-3.5 w-3.5" /> Edit plan
                    </Link>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </SectionCard>

      <SectionCard title="Portal content" subtitle="What partners read under Bank updates, Documents centre and Tutorials.">
        <div className="grid gap-3 md:grid-cols-2">
          <div className="rounded-2xl border border-[var(--bwos-border,rgba(7,14,26,0.1))] p-4">
            <p className="flex items-center gap-1.5 text-sm font-bold">
              <Megaphone className="h-4 w-4 text-[#8A6518]" /> Bank updates
            </p>
            <p className="mt-1 text-xs opacity-75">Rate changes, policy news and bank offers. Choose who sees each one: agents, affiliates or both. Pin the important ones.</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Link to="/e/partner_announcements/new" className={linkBtn}><Plus className="h-3.5 w-3.5" /> Post an update</Link>
              <Link to="/e/partner_announcements" className={linkBtn}><ExternalLink className="h-3.5 w-3.5" /> All updates</Link>
            </div>
          </div>
          <div className="rounded-2xl border border-[var(--bwos-border,rgba(7,14,26,0.1))] p-4">
            <p className="flex items-center gap-1.5 text-sm font-bold">
              <FolderOpen className="h-4 w-4 text-[#8A6518]" /> Documents and tutorials
            </p>
            <p className="mt-1 text-xs opacity-75">Client checklists, the partner agreement, marketing kit and how-to videos. Add a link to the file or video.</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Link to="/e/partner_resources/new" className={linkBtn}><Plus className="h-3.5 w-3.5" /> Add a resource</Link>
              <Link to="/e/partner_resources" className={linkBtn}><ExternalLink className="h-3.5 w-3.5" /> All resources</Link>
            </div>
          </div>
        </div>
      </SectionCard>
    </div>
  );
}
