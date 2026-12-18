import React from 'react';
import { BadgeCheck, ExternalLink, FileText, Gift, Mail, MessageCircle, Phone, Pin, PlayCircle, Users } from 'lucide-react';
import { PARTNER_FEATURES } from '../../../shared/partner-features';
import { BW_COMPANY_EMAIL } from '../../../shared/corporate-footer';
import type { PartnerReferEarn, PartnerResource, PartnerSession, PartnerUpdate } from './types';
import { aed, Card, CopyField, describeTerms, EmptyNote, LoadState, PP, shortDate, usePortalData } from './ui';

function PageHead({ title, note }: { title: string; note: string }) {
  return (
    <div>
      <h1 className="text-[26px] font-semibold tracking-tight" style={{ color: PP.ink }}>{title}</h1>
      <p className="mt-1 text-[14px]" style={{ color: PP.muted }}>{note}</p>
    </div>
  );
}

function safeHref(url: string | null | undefined): string | undefined {
  if (!url) return undefined;
  return /^https?:\/\//i.test(url) ? url : undefined;
}

export function UpdatesView() {
  const { data, error, loading, reload } = usePortalData<{ updates: PartnerUpdate[] }>('/api/v1/partner-portal/updates');
  return (
    <div className="space-y-6">
      <PageHead title="Bank updates" note="Rate changes, policy news and bank offers, posted by the Betterway team." />
      <LoadState loading={loading && !data} error={error} onRetry={reload} />
      {data && !data.updates.length && <EmptyNote title="No updates yet">New bank and rate news will appear here.</EmptyNote>}
      <div className="space-y-3">
        {data?.updates.map(u => (
          <article key={u.id} className="rounded-2xl border bg-white p-5" style={{ borderColor: u.pinned ? '#E9D9AE' : PP.line }}>
            <div className="flex flex-wrap items-center gap-2 text-[12px]">
              <span className="rounded-full px-2.5 py-0.5 font-medium" style={{ background: '#E8EEF7', color: '#1D3E6E' }}>{u.category}</span>
              {u.bankName && <span className="font-medium" style={{ color: PP.body }}>{u.bankName}</span>}
              <span style={{ color: PP.muted }}>{shortDate(u.date)}</span>
              {u.pinned && (
                <span className="inline-flex items-center gap-1 font-medium" style={{ color: PP.goldText }}>
                  <Pin className="h-3.5 w-3.5" /> Pinned
                </span>
              )}
            </div>
            <h2 className="mt-2 text-[16px] font-semibold" style={{ color: PP.ink }}>{u.title}</h2>
            <p className="mt-1 whitespace-pre-line text-[14px] leading-relaxed" style={{ color: PP.body }}>{u.body}</p>
            {safeHref(u.linkUrl) && (
              <a href={safeHref(u.linkUrl)} target="_blank" rel="noopener noreferrer" className="mt-3 inline-flex items-center gap-1 text-[13.5px] font-semibold" style={{ color: PP.goldText }}>
                Read more <ExternalLink className="h-3.5 w-3.5" />
              </a>
            )}
          </article>
        ))}
      </div>
    </div>
  );
}

export function ResourcesView({ kind }: { kind: 'documents' | 'tutorials' }) {
  const tutorials = kind === 'tutorials';
  const { data, error, loading, reload } = usePortalData<{ resources: PartnerResource[] }>(`/api/v1/partner-portal/resources?kind=${kind}`);
  const groups = new Map<string, PartnerResource[]>();
  for (const r of data?.resources ?? []) groups.set(r.category, [...(groups.get(r.category) ?? []), r]);
  return (
    <div className="space-y-6">
      <PageHead
        title={tutorials ? 'Tutorials' : 'Documents centre'}
        note={tutorials ? 'Short guides on referring clients and using this portal.' : 'Client checklists, your agreement and marketing material.'}
      />
      <LoadState loading={loading && !data} error={error} onRetry={reload} />
      {data && !data.resources.length && <EmptyNote title="Nothing here yet">The Betterway team will add {tutorials ? 'tutorials' : 'documents'} soon.</EmptyNote>}
      {[...groups.entries()].map(([category, items]) => (
        <section key={category} className="space-y-3">
          <h2 className="text-[13px] font-semibold uppercase tracking-[0.08em]" style={{ color: PP.muted }}>{category}</h2>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {items.map(r => (
              <a
                key={r.id}
                href={safeHref(r.url)}
                target="_blank"
                rel="noopener noreferrer"
                className="group flex gap-3 rounded-2xl border bg-white p-4 transition-colors hover:border-[#D7B158]"
                style={{ borderColor: PP.line }}
              >
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl" style={{ background: PP.goldTint, color: PP.goldText }}>
                  {tutorials ? <PlayCircle className="h-5 w-5" /> : <FileText className="h-5 w-5" />}
                </span>
                <span className="min-w-0">
                  <span className="block text-[14px] font-semibold group-hover:underline" style={{ color: PP.ink }}>{r.title}</span>
                  {r.description && <span className="mt-0.5 block text-[12.5px]" style={{ color: PP.muted }}>{r.description}</span>}
                  {r.durationMin ? <span className="mt-1 block text-[12px]" style={{ color: PP.goldText }}>{r.durationMin} min</span> : null}
                </span>
              </a>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

export function ReferEarnView() {
  const { data, error, loading, reload } = usePortalData<PartnerReferEarn>('/api/v1/partner-portal/refer-earn');
  const share = (link: string) =>
    `https://wa.me/?text=${encodeURIComponent(`I work with Betterway Mortgages and think you would too. Apply to their partner programme here: ${link}`)}`;
  return (
    <div className="space-y-6">
      <PageHead title="Refer and earn" note="Invite agents and affiliates you trust to partner with Betterway." />
      <LoadState loading={loading && !data} error={error} onRetry={reload} />
      {data && (
        <>
          <div className="overflow-hidden rounded-2xl" style={{ background: PP.navy }}>
            <div className="flex flex-col gap-4 p-6 sm:flex-row sm:items-center sm:p-8">
              <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl" style={{ background: PP.navyRaised, color: PP.gold }}>
                <Gift className="h-6 w-6" />
              </span>
              <div className="flex-1">
                <p className="text-[19px] font-semibold text-white">
                  {data.bonusAed > 0 ? `Earn ${aed(data.bonusAed)} for every partner you bring in` : 'Grow the network you trust'}
                </p>
                <p className="mt-1 text-[13.5px]" style={{ color: '#C2CCD9' }}>
                  {data.bonusAed > 0
                    ? 'Paid once their first client’s loan is disbursed.'
                    : 'Partners who join through your link are recorded as invited by you.'}
                </p>
              </div>
              <div className="text-left sm:text-right">
                <p className="text-[12.5px]" style={{ color: '#C2CCD9' }}>Earned so far</p>
                <p className="text-[24px] font-semibold tabular-nums" style={{ color: PP.gold }}>{aed(data.earnedAed)}</p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {[
              { label: 'Invite a RERA agent', link: data.agentInviteLink },
              { label: 'Invite an affiliate (no RERA card)', link: data.affiliateInviteLink },
            ].map(item => (
              <Card key={item.label}>
                <CopyField label={item.label} value={item.link} />
                <a href={share(item.link)} target="_blank" rel="noopener noreferrer" className="mt-3 inline-flex items-center gap-1.5 text-[13px] font-semibold" style={{ color: PP.goldText }}>
                  <MessageCircle className="h-4 w-4" /> Share on WhatsApp
                </a>
              </Card>
            ))}
          </div>

          <Card title="People you invited" subtitle={`Your invite code: ${data.inviteCode}`} padded={false}>
            {data.invited.length ? (
              <ul>
                {data.invited.map((p, i) => (
                  <li key={`${p.name}-${i}`} className="flex flex-wrap items-center justify-between gap-3 border-t px-5 py-3.5 first:border-t-0" style={{ borderColor: PP.line }}>
                    <div>
                      <p className="text-[14px] font-semibold" style={{ color: PP.ink }}>{p.name}</p>
                      <p className="text-[12.5px]" style={{ color: PP.muted }}>{p.partnerType} · joined {shortDate(p.joinedAt)}</p>
                    </div>
                    <div className="flex items-center gap-2 text-[12.5px]">
                      <span className="rounded-full px-2.5 py-0.5 font-medium" style={{ background: '#F1EFE9', color: PP.body }}>{p.status}</span>
                      {p.firstCaseDisbursed && (
                        <span className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-medium" style={{ background: PP.goodTint, color: PP.good }}>
                          <BadgeCheck className="h-3.5 w-3.5" /> First loan disbursed
                        </span>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="p-5">
                <EmptyNote title="No invites yet">Share one of the links above. People who apply through it appear here.</EmptyNote>
              </div>
            )}
          </Card>
        </>
      )}
    </div>
  );
}

export function MyPlanView({ session }: { session: PartnerSession }) {
  const t = session.terms;
  return (
    <div className="space-y-6">
      <PageHead title="My plan" note="Your payout terms and what your portal includes." />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card title={session.plan?.name ?? 'Standard partner terms'} subtitle={session.plan?.description || undefined} className="lg:col-span-2">
          <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <dt className="text-[12.5px]" style={{ color: PP.muted }}>How you are paid</dt>
              <dd className="text-[15px] font-semibold" style={{ color: PP.ink }}>{describeTerms(t)}</dd>
            </div>
            <div>
              <dt className="text-[12.5px]" style={{ color: PP.muted }}>Payout target</dt>
              <dd className="text-[15px] font-semibold" style={{ color: PP.ink }}>Within {t.payoutDays} days of disbursal</dd>
            </div>
            {t.boostAfterCases > 0 && (
              <div>
                <dt className="text-[12.5px]" style={{ color: PP.muted }}>Bonus tier</dt>
                <dd className="text-[15px] font-semibold" style={{ color: PP.ink }}>+{t.boostSplitPct}% after {t.boostAfterCases} disbursed loans a year</dd>
              </div>
            )}
            {t.inviteBonusAed > 0 && (
              <div>
                <dt className="text-[12.5px]" style={{ color: PP.muted }}>Refer-and-earn bonus</dt>
                <dd className="text-[15px] font-semibold" style={{ color: PP.ink }}>{aed(t.inviteBonusAed)} per partner</dd>
              </div>
            )}
            <div>
              <dt className="text-[12.5px]" style={{ color: PP.muted }}>Partner code</dt>
              <dd className="font-mono text-[15px] font-semibold" style={{ color: PP.ink }}>{session.partner.partnerCode}</dd>
            </div>
            <div>
              <dt className="text-[12.5px]" style={{ color: PP.muted }}>Account type</dt>
              <dd className="text-[15px] font-semibold" style={{ color: PP.ink }}>{session.partner.partnerType}</dd>
            </div>
          </dl>
          <div className="mt-6 border-t pt-4" style={{ borderColor: PP.line }}>
            <p className="mb-2 text-[13px] font-semibold" style={{ color: PP.ink }}>Included in your portal</p>
            <ul className="flex flex-wrap gap-2">
              {PARTNER_FEATURES.filter(f => session.features[f.key]).map(f => (
                <li key={f.key} className="rounded-full px-3 py-1 text-[12.5px]" style={{ background: '#F1EFE9', color: PP.body }}>{f.label}</li>
              ))}
            </ul>
          </div>
        </Card>
        <ContactCard session={session} />
      </div>
    </div>
  );
}

export function ContactCard({ session }: { session: PartnerSession }) {
  const c = session.contact;
  const wa = c?.phone ? `https://wa.me/${c.phone.replace(/[^\d]/g, '')}` : null;
  return (
    <Card title="Your Betterway contact">
      {c ? (
        <div className="space-y-3">
          <div className="flex items-center gap-3">
            <span className="grid h-11 w-11 place-items-center rounded-full text-[15px] font-semibold" style={{ background: PP.navy, color: PP.gold }}>
              {c.name.split(/\s+/).map(s => s[0]).slice(0, 2).join('')}
            </span>
            <div>
              <p className="text-[14.5px] font-semibold" style={{ color: PP.ink }}>{c.name}</p>
              <p className="text-[12.5px]" style={{ color: PP.muted }}>{c.title}</p>
            </div>
          </div>
          {wa && (
            <a href={wa} target="_blank" rel="noopener noreferrer" className="flex items-center gap-2 text-[13.5px] font-medium" style={{ color: PP.goldText }}>
              <MessageCircle className="h-4 w-4" /> WhatsApp
            </a>
          )}
          {c.phone && (
            <a href={`tel:${c.phone}`} className="flex items-center gap-2 text-[13.5px]" style={{ color: PP.body }}>
              <Phone className="h-4 w-4" /> {c.phone}
            </a>
          )}
          {c.email && (
            <a href={`mailto:${c.email}`} className="flex items-center gap-2 text-[13.5px]" style={{ color: PP.body }}>
              <Mail className="h-4 w-4" /> {c.email}
            </a>
          )}
        </div>
      ) : (
        <div className="flex items-start gap-2 text-[13.5px]" style={{ color: PP.body }}>
          <Users className="mt-0.5 h-4 w-4 shrink-0" style={{ color: PP.muted }} />
          <span>
            The Betterway partner desk looks after your account. Email{' '}
            <a href={`mailto:${BW_COMPANY_EMAIL}`} className="font-medium underline">{BW_COMPANY_EMAIL}</a>.
          </span>
        </div>
      )}
    </Card>
  );
}
