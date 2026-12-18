import React, { useState } from 'react';
import { Banknote, CheckCircle2, CircleDashed, Clock, Hourglass, Info } from 'lucide-react';
import type { PartnerPayoutTerms } from '../../../shared/partner-features';
import type { PartnerPayoutsData, PartnerSession } from './types';
import { aed, Card, daysUntil, describeTerms, EmptyNote, Field, inputClass, LoadState, PP, shortDate, StatTile, usePortalData } from './ui';

function clockLabel(due: string | null): { text: string; tone: string } {
  const d = daysUntil(due);
  if (d === null) return { text: 'Date to be confirmed', tone: PP.muted };
  if (d > 1) return { text: `Due in ${d} days`, tone: PP.body };
  if (d === 1) return { text: 'Due tomorrow', tone: PP.warn };
  if (d === 0) return { text: 'Due today', tone: PP.warn };
  return { text: `${Math.abs(d)} day${d === -1 ? '' : 's'} past target — we are on it`, tone: '#8A2A17' };
}

export function PayoutsView({ session }: { session: PartnerSession }) {
  const { data, error, loading, reload } = usePortalData<PartnerPayoutsData>('/api/v1/partner-portal/payouts');

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-[26px] font-semibold tracking-tight" style={{ color: PP.ink }}>Payouts</h1>
        <p className="mt-1 text-[14px]" style={{ color: PP.muted }}>
          You earn {describeTerms(session.terms)}. Target: paid within {session.terms.payoutDays} days of disbursal.
        </p>
      </div>

      <LoadState loading={loading && !data} error={error} onRetry={reload} />

      {data && (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <StatTile label="Paid to date" value={aed(data.summary.paidAed)} icon={<Banknote className="h-4 w-4" />} accent />
            <StatTile label="Being processed" value={aed(data.summary.processingAed)} icon={<Hourglass className="h-4 w-4" />} hint="Approved by Betterway, transfer on the way" />
            <StatTile label="Expected" value={aed(data.summary.expectedAed)} icon={<Clock className="h-4 w-4" />} hint={`${data.upcoming.length} disbursed loan${data.upcoming.length === 1 ? '' : 's'} not yet paid`} />
          </div>

          <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
            <Card title="Coming up" subtitle="Disbursed loans waiting for payout" className="xl:col-span-2" padded={false}>
              {data.upcoming.length ? (
                <ul>
                  {data.upcoming.map(u => {
                    const clock = clockLabel(u.payoutDueOn);
                    return (
                      <li key={u.ref} className="flex flex-wrap items-center justify-between gap-3 border-t px-5 py-4 first:border-t-0" style={{ borderColor: PP.line }}>
                        <div>
                          <p className="text-[14px] font-semibold" style={{ color: PP.ink }}>{u.clientFirstName} <span className="font-normal" style={{ color: PP.muted }}>· {u.ref}</span></p>
                          <p className="text-[12.5px]" style={{ color: PP.muted }}>Disbursed {shortDate(u.disbursedAt)} · target {shortDate(u.payoutDueOn)}</p>
                        </div>
                        <div className="text-right">
                          <p className="text-[15px] font-semibold tabular-nums" style={{ color: PP.ink }}>{u.expectedPayoutAed === null ? 'Fee pending' : aed(u.expectedPayoutAed)}</p>
                          <p className="text-[12.5px] font-medium" style={{ color: clock.tone }}>{clock.text}</p>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <div className="p-5">
                  <EmptyNote title="Nothing waiting">When a client's loan is disbursed, the payout and its target date appear here.</EmptyNote>
                </div>
              )}
            </Card>

            <Card title="To get paid" subtitle="Betterway pays partners to a company bank account">
              <ul className="space-y-3">
                {data.readiness.map(r => (
                  <li key={r.key} className="flex items-start gap-2.5 text-[13.5px]">
                    {r.done ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" style={{ color: PP.good }} /> : <CircleDashed className="mt-0.5 h-4 w-4 shrink-0" style={{ color: PP.warn }} />}
                    <span style={{ color: r.done ? PP.body : PP.ink, fontWeight: r.done ? 400 : 600 }}>{r.label}</span>
                  </li>
                ))}
              </ul>
              {data.readiness.some(r => !r.done) && (
                <p className="mt-4 flex gap-2 rounded-xl p-3 text-[12.5px]" style={{ background: PP.warnTint, color: PP.warn }}>
                  <Info className="mt-0.5 h-4 w-4 shrink-0" /> Send the missing items to your Betterway contact so payouts are not held.
                </p>
              )}
            </Card>
          </div>

          <Card title="Payout history" padded={false}>
            {data.payouts.length ? (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] text-[13.5px]">
                  <thead>
                    <tr className="border-b" style={{ borderColor: PP.line, color: PP.muted }}>
                      <th className="px-5 py-3 text-left font-medium">Payout</th>
                      <th className="px-3 py-3 text-left font-medium">Date</th>
                      <th className="px-3 py-3 text-right font-medium">Amount</th>
                      <th className="px-3 py-3 text-right font-medium">VAT</th>
                      <th className="px-3 py-3 text-right font-medium">Total</th>
                      <th className="px-5 py-3 text-left font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.payouts.map(p => (
                      <tr key={p.id} className="border-b last:border-b-0" style={{ borderColor: PP.line }}>
                        <td className="px-5 py-3 font-mono text-[12.5px]" style={{ color: PP.ink }}>{p.payoutNo}</td>
                        <td className="px-3 py-3" style={{ color: PP.body }}>{shortDate(p.payoutDate || p.createdAt)}</td>
                        <td className="px-3 py-3 text-right tabular-nums">{aed(p.amountAed)}</td>
                        <td className="px-3 py-3 text-right tabular-nums" style={{ color: PP.muted }}>{aed(p.vatAmountAed)}</td>
                        <td className="px-3 py-3 text-right font-semibold tabular-nums" style={{ color: PP.ink }}>{aed(p.totalAed)}</td>
                        <td className="px-5 py-3">
                          <span className="rounded-full px-2.5 py-0.5 text-[12px] font-medium" style={p.status === 'Paid' ? { background: PP.goodTint, color: PP.good } : { background: '#E8EEF7', color: '#1D3E6E' }}>
                            {p.status}
                          </span>
                          {p.bankRef && <span className="ml-2 text-[12px]" style={{ color: PP.muted }}>Ref {p.bankRef}</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="p-5">
                <EmptyNote title="No payouts yet">Your first payout shows here with its bank transfer reference.</EmptyNote>
              </div>
            )}
          </Card>
        </>
      )}
    </div>
  );
}

export function CalculatorView({ terms }: { terms: PartnerPayoutTerms }) {
  const [loan, setLoan] = useState('2000000');
  const [feePct, setFeePct] = useState('');
  const [perMonth, setPerMonth] = useState(2);
  const loanAed = Number(String(loan).replace(/[^\d.]/g, '')) || 0;
  const share = terms.payoutModel === 'Share of Betterway fee';
  const fee = share ? (loanAed * (Number(feePct) || 0)) / 100 : 0;
  const perCase =
    terms.payoutModel === 'Flat fee per case'
      ? terms.flatFeeAed
      : terms.payoutModel === 'Percent of loan'
        ? (loanAed * terms.loanPct) / 100
        : (fee * terms.splitPct) / 100;
  const perCaseBoost = share && terms.boostSplitPct ? (fee * (terms.splitPct + terms.boostSplitPct)) / 100 : null;
  const yearly = perCase * perMonth * 12;
  const ready = !share || Number(feePct) > 0;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-[26px] font-semibold tracking-tight" style={{ color: PP.ink }}>Earnings calculator</h1>
        <p className="mt-1 text-[14px]" style={{ color: PP.muted }}>Your plan: {describeTerms(terms)}.</p>
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card title="Your numbers">
          <div className="space-y-4">
            <Field label="Loan amount (AED)">
              <input inputMode="numeric" value={loan} onChange={e => setLoan(e.target.value)} className={inputClass} />
            </Field>
            {share && (
              <Field label="Fee the bank pays Betterway (% of loan)" hint="Bank fees differ by bank and product. Ask your Betterway contact for current figures.">
                <input inputMode="decimal" value={feePct} onChange={e => setFeePct(e.target.value)} placeholder="Enter a percentage" className={inputClass} />
              </Field>
            )}
            <Field label={`Disbursed loans per month: ${perMonth}`}>
              <input type="range" min={1} max={20} value={perMonth} onChange={e => setPerMonth(Number(e.target.value))} className="w-full accent-[#8A6518]" />
            </Field>
          </div>
        </Card>
        <Card title="Estimated earnings">
          {ready ? (
            <div className="space-y-5">
              <div>
                <p className="text-[13px]" style={{ color: PP.muted }}>Per disbursed loan</p>
                <p className="text-[32px] font-semibold tabular-nums" style={{ color: PP.ink }}>{aed(perCase)}</p>
                {perCaseBoost !== null && terms.boostAfterCases > 0 && (
                  <p className="text-[13px]" style={{ color: PP.goldText }}>
                    {aed(perCaseBoost)} after {terms.boostAfterCases} disbursed loans in a year
                  </p>
                )}
              </div>
              <div className="rounded-xl p-4" style={{ background: PP.goldTint }}>
                <p className="text-[13px]" style={{ color: PP.goldText }}>At {perMonth} a month, over a year</p>
                <p className="text-[24px] font-semibold tabular-nums" style={{ color: PP.ink }}>{aed(yearly)}</p>
              </div>
              <p className="text-[12.5px]" style={{ color: PP.muted }}>An estimate, not an offer. Your payout is confirmed when the loan is disbursed.</p>
            </div>
          ) : (
            <EmptyNote title="Add the bank fee">Your plan pays a share of Betterway's fee, so enter the fee to see an estimate.</EmptyNote>
          )}
        </Card>
      </div>
    </div>
  );
}
