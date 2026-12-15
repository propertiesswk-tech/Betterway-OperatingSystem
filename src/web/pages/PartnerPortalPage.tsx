import React, { useEffect, useState } from 'react';
import { Award, Send, UserPlus } from 'lucide-react';
import { BwLogo } from '../components/BwBrand';
import { apiGet, apiPost } from '../lib/api';
import { extractErrorMessage } from '../lib/http-messages';
import { fmtMoney } from '../lib/format';
import { ActionButton, CorporateFooterBar, SectionCard, StatusBadge, TabsBar } from '../ui/kit';
import { NoticePanel } from '../components/NoticePanel';

interface PartnerSession {
  partner?: Record<string, unknown>;
  referrals?: Array<Record<string, unknown>>;
  payouts?: Array<Record<string, unknown>>;
}

export function PartnerPortalPage() {
  const [tab, setTab] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [agencyName, setAgencyName] = useState('');
  const [contactName, setContactName] = useState('');
  const [phone, setPhone] = useState('');
  const [reraOrn, setReraOrn] = useState('');
  const [session, setSession] = useState<PartnerSession | null>(null);
  const [clientName, setClientName] = useState('');
  const [clientPhone, setClientPhone] = useState('');
  const [propertyPriceAed, setPropertyPriceAed] = useState('2000000');
  const [propertyCommunity, setPropertyCommunity] = useState('Dubai Creek Harbour');
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    apiGet<{ ok?: boolean; authenticated?: boolean } & PartnerSession>('/api/v1/partner-portal/me')
      .then((res) => {
        if (res?.authenticated && res?.partner) setSession(res);
      })
      .catch(() => undefined);
  }, []);

  async function submitAuth(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    try {
      if (tab === 'register') {
        const res = await apiPost<{ ok?: boolean; partnerCode?: string }>(
          '/api/v1/partner-portal/register',
          {
            contactName,
            agencyName,
            email,
            phone,
            reraOrn,
            password,
            agreement: true,
          },
          { skipAuth: true },
        );
        setMsg(`Partner registration submitted. Reference: ${res?.partnerCode || 'Pending Betterway Management review'}`);
        setTab('login');
      } else {
        const res = await apiPost<{ ok?: boolean; authenticated?: boolean } & PartnerSession>(
          '/api/v1/partner-portal/auth',
          { email: email.trim(), password },
          { skipAuth: true },
        );
        setSession(res);
      }
    } catch (error) {
      setErr(extractErrorMessage(error));
    }
  }

  async function submitReferral(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    try {
      await apiPost('/api/v1/partner-portal/referrals', {
        clientName: clientName.trim(),
        clientPhone: clientPhone.trim(),
        propertyPriceAed: Number(propertyPriceAed) || 0,
        propertyCommunity: propertyCommunity.trim(),
        clientConsent: true,
      });
      setClientName('');
      setClientPhone('');
      setMsg('Buyer referral registered with Betterway Mortgages & timestamped for commission protection.');
      const fresh = await apiGet<PartnerSession>('/api/v1/partner-portal/me');
      setSession(fresh);
    } catch (error) {
      setErr(extractErrorMessage(error));
    }
  }

  return (
    <div className="min-h-screen bg-[var(--bwos-bg,#F1EFE9)] text-[var(--bwos-ink,#070E1A)] p-4 sm:p-8">
      <div className="max-w-4xl mx-auto space-y-6">
        <div className="flex items-center justify-between">
          <BwLogo variant="master" style={{ height: 30 }} />
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#8F6B17] dark:text-[#D7B158]">
            <Award className="w-4 h-4" />
            Real Estate Partner Portal
          </span>
        </div>

        {err && <NoticePanel tone="error" title="Partner Portal Notice" message={err} />}
        {msg && <NoticePanel tone="success" title="Saved" message={msg} />}

        {!session ? (
          <SectionCard title="Partner Agent Referral Hub" subtitle="Refer cash-short buyers for CBUAE mortgage pre-approval & earn transparent referral payouts">
            <div className="mb-4">
              <TabsBar
                value={tab}
                onChange={setTab}
                tabs={[
                  { id: 'login', label: 'Partner Sign In' },
                  { id: 'register', label: 'Register Brokerage Partner' },
                ]}
              />
            </div>
            <form onSubmit={submitAuth} className="space-y-4">
              {tab === 'register' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <input
                    required
                    placeholder="Contact Full Name"
                    value={contactName}
                    onChange={(e) => setContactName(e.target.value)}
                    className="h-10 px-3 rounded-xl text-sm bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                  />
                  <input
                    required
                    placeholder="Real Estate Agency Name"
                    value={agencyName}
                    onChange={(e) => setAgencyName(e.target.value)}
                    className="h-10 px-3 rounded-xl text-sm bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                  />
                  <input
                    required
                    placeholder="RERA ORN"
                    value={reraOrn}
                    onChange={(e) => setReraOrn(e.target.value)}
                    className="h-10 px-3 rounded-xl text-sm bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                  />
                  <input
                    required
                    placeholder="UAE Mobile (+971…)"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="h-10 px-3 rounded-xl text-sm bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                  />
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="email"
                  required
                  placeholder="Work Email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="h-10 px-3 rounded-xl text-sm bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                />
                <input
                  type="password"
                  required
                  placeholder="Partner Password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="h-10 px-3 rounded-xl text-sm bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                />
              </div>
              <ActionButton type="submit" variant="primary" icon={tab === 'register' ? <UserPlus className="w-4 h-4" /> : undefined}>
                {tab === 'register' ? 'Submit Partner Registration' : 'Access Referral Ledger'}
              </ActionButton>
            </form>
          </SectionCard>
        ) : (
          <div className="space-y-4">
            <SectionCard title={`Welcome, ${String(session.partner?.contactName || session.partner?.agencyName || 'Partner')}`} subtitle="Submit protected mortgage referrals with borrower PDPL consent">
              <form onSubmit={submitReferral} className="grid grid-cols-1 sm:grid-cols-5 gap-3">
                <input
                  required
                  placeholder="Buyer Name"
                  value={clientName}
                  onChange={(e) => setClientName(e.target.value)}
                  className="h-10 px-3 rounded-xl text-xs bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                />
                <input
                  required
                  placeholder="Buyer Phone"
                  value={clientPhone}
                  onChange={(e) => setClientPhone(e.target.value)}
                  className="h-10 px-3 rounded-xl text-xs bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                />
                <input
                  type="number"
                  placeholder="Property Price (AED)"
                  value={propertyPriceAed}
                  onChange={(e) => setPropertyPriceAed(e.target.value)}
                  className="h-10 px-3 rounded-xl text-xs bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                />
                <input
                  placeholder="Community"
                  value={propertyCommunity}
                  onChange={(e) => setPropertyCommunity(e.target.value)}
                  className="h-10 px-3 rounded-xl text-xs bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                />
                <ActionButton type="submit" variant="primary" icon={<Send className="w-3.5 h-3.5" />}>
                  Refer Buyer
                </ActionButton>
              </form>
            </SectionCard>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <SectionCard title={`Registered Referrals (${session.referrals?.length || 0})`}>
                <div className="space-y-2">
                  {(session.referrals || []).map((r, i) => (
                    <div key={String(r.id || i)} className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex items-center justify-between text-xs">
                      <div>
                        <div className="font-bold">{String(r.clientName || r.client_name || 'Buyer')}</div>
                        <div className="text-[11px] opacity-70">{fmtMoney(r.propertyPriceAed || r.property_price_aed || 0)}</div>
                      </div>
                      <StatusBadge status={r.status || 'NEW'} />
                    </div>
                  ))}
                </div>
              </SectionCard>

              <SectionCard title={`Commission Payouts (${session.payouts?.length || 0})`}>
                <div className="space-y-2">
                  {(session.payouts || []).map((p, i) => (
                    <div key={String(p.id || i)} className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex items-center justify-between text-xs">
                      <div>
                        <div className="font-bold">{fmtMoney(p.amountAed || p.amount_aed || 0)}</div>
                        <div className="text-[11px] opacity-70">{String(p.caseRefId || p.case_ref_id || 'Referral Payout')}</div>
                      </div>
                      <StatusBadge status={p.status || 'PENDING'} />
                    </div>
                  ))}
                </div>
              </SectionCard>
            </div>
          </div>
        )}

        <CorporateFooterBar />
      </div>
    </div>
  );
}
