import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { Icon, type IconName } from '@/components/icon';
import { KeyboardScroll } from '@/components/keyboard-scroll';
import { Badge, Button, Card, Divider, Field, Row, Segmented, Txt } from '@/components/ui';
import { COMPANY } from '@/lib/config';
import { aed } from '@/lib/format';
import {
  annuityPayment,
  buildEligibilityAssessment,
  buildEligibilitySummary,
  evaluateBanks,
  type EligibilityCheckStatus,
  type EligibilityInput,
  type EligibilityRecommendation,
  type EligibilityRow,
  type Employment,
  type Residency,
} from '@/lib/shared/eligibility';
import { radius, space, useTheme, type Theme } from '@/lib/theme';
import { useApi } from '@/lib/use-api';

const num = (s: string) => Number(s.replace(/[^\d.]/g, '')) || 0;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? '';
const RESIDENCIES: Residency[] = ['expat_resident', 'uae_national', 'non_resident'];

interface EiborSnapshot {
  asOfDate: string;
  effectiveDate?: string;
  baseRatePct: number;
  oneMonth: number;
  threeMonth: number;
  sixMonth: number;
}

interface LiveRatesMobileResponse {
  isLive?: boolean;
  source?: string;
  cbuaeBaseRate?: number;
  eibor?: EiborSnapshot;
  snapshot?: {
    version: number;
    eibor: EiborSnapshot;
  };
  banks?: {
    code: string;
    name: string;
    revertRate?: number | null;
    profiles: {
      STL?: { fixedRatePct: number | null; liveFollowOnRatePct?: number | null } | null;
      NR?: { fixedRatePct: number | null; liveFollowOnRatePct?: number | null } | null;
    };
  }[];
}

/** A bank that will lend (in full or a reduced amount). */
const lends = (r: EligibilityRow) => r.verdict === 'Eligible' || r.verdict === 'Limited by DBR';

const CHECK_LOOK: Record<EligibilityCheckStatus, { icon: IconName; label: string; tone: 'success' | 'warning' | 'danger' }> = {
  pass: { icon: 'check', label: 'Pass', tone: 'success' },
  warn: { icon: 'warning', label: 'Watch', tone: 'warning' },
  fail: { icon: 'close', label: 'Fail', tone: 'danger' },
};

function toneColor(t: Theme, tone: 'success' | 'warning' | 'danger' | 'neutral'): string {
  return tone === 'success' ? t.success : tone === 'warning' ? t.warning : tone === 'danger' ? t.danger : t.textMuted;
}

function recTone(r: EligibilityRecommendation): 'success' | 'warning' | 'neutral' {
  return r.tone === 'go' ? 'success' : r.tone === 'fix' ? 'warning' : 'neutral';
}

/**
 * Eligibility: what the client can borrow, bank by bank, with the checks and the cash needed.
 * Opens at a 1,000,000 property and 10,000 income, or with a case's figures when opened from the case.
 */
export default function Calculator() {
  const t = useTheme();
  const p = useLocalSearchParams<{
    price?: string;
    income?: string;
    rate?: string;
    years?: string;
    residency?: string;
    employment?: string;
    home?: string;
    client?: string;
    caseCode?: string;
  }>();
  const client = one(p.client);
  const caseCode = one(p.caseCode);
  const { data: liveRates } = useApi<LiveRatesMobileResponse>('/rates/live');
  const [residency, setResidency] = useState<Residency>(
    (RESIDENCIES as string[]).includes(one(p.residency)) ? (one(p.residency) as Residency) : 'expat_resident',
  );
  const [employment, setEmployment] = useState<Employment>(/self_employed/.test(one(p.employment)) ? 'self_employed' : 'salaried');
  const [home, setHome] = useState<'first' | 'second'>(one(p.home) === 'second' ? 'second' : 'first');
  const [price, setPrice] = useState(num(one(p.price)) > 0 ? String(num(one(p.price))) : '1000000');
  const [rate, setRate] = useState(num(one(p.rate)) > 0 ? String(num(one(p.rate))) : '3.99');
  const [years, setYears] = useState(num(one(p.years)) > 0 ? String(Math.min(25, num(one(p.years)))) : '25');
  const [age, setAge] = useState('35');
  const [income, setIncome] = useState(num(one(p.income)) > 0 ? String(num(one(p.income))) : '10000');
  const [emis, setEmis] = useState('0');
  const [cards, setCards] = useState('0');

  const topBankChips = useMemo(() => {
    const list = liveRates?.banks ?? [];
    const profileKey = residency === 'non_resident' ? 'NR' : 'STL';
    return list
      .map((b) => {
        const p = b.profiles?.[profileKey];
        if (!p || p.fixedRatePct == null) return null;
        return {
          code: b.code,
          name: b.name,
          rate: p.fixedRatePct,
          followOn: p.liveFollowOnRatePct ?? null,
        };
      })
      .filter((x): x is { code: string; name: string; rate: number; followOn: number | null } => x !== null)
      .sort((a, b) => a.rate - b.rate)
      .slice(0, 6);
  }, [liveRates?.banks, residency]);

  // Same engine, fee lines and rules as the web Mortgage Desk, so both show the same numbers.
  const r = useMemo(() => {
    const input: EligibilityInput = {
      monthlyIncomeAed: num(income),
      propertyValueAed: num(price),
      existingEmisAed: num(emis),
      creditCardLimitsAed: num(cards),
      residency,
      employment,
      firstProperty: home === 'first',
      preference: 'all',
      tenureYears: Math.min(25, Math.max(1, Math.round(num(years) || 25))),
      loanProfile: residency === 'non_resident' ? 'NR' : employment === 'self_employed' ? 'SE_FULL' : 'STL',
      ageYears: age.trim() ? Math.min(75, Math.max(18, num(age))) : undefined,
    };
    const rows = evaluateBanks(input);
    const summary = buildEligibilitySummary(input, rows);
    const assessment = buildEligibilityAssessment(input, rows, summary);
    const loan = summary.recommendedLoanAed;
    const emi = loan > 0 ? annuityPayment(loan, num(rate), summary.effectiveTenureYears * 12) : 0;
    const ltvPct = summary.propertyValueAed > 0 ? Math.round((loan / summary.propertyValueAed) * 100) : 0;
    return { rows, summary, assessment, loan, emi, ltvPct };
  }, [price, rate, years, age, income, emis, cards, residency, employment, home]);

  const { summary: s, assessment: a } = r;
  const eligible = a.status !== 'not_eligible';
  const verdictColor = eligible ? t.success : t.danger;
  const bench = s.benchmarkBank;
  const cap = s.appliedRules.dbrCapPct;
  const eibor = liveRates?.eibor ?? liveRates?.snapshot?.eibor;

  const share = () => {
    const eiborLine = eibor ? `\nCBUAE 3M EIBOR: ${eibor.threeMonth.toFixed(4)}% (${eibor.asOfDate})` : '';
    const msg = [
      'Betterway quick quote',
      `${eligible ? 'ELIGIBLE' : 'NOT ELIGIBLE'}: ${a.headline}`,
      `Property ${aed(s.propertyValueAed, false)}`,
      r.loan > 0 ? `Loan ${aed(r.loan, false)} (${r.ltvPct}% LTV)` : '',
      r.emi > 0 ? `Monthly ≈ ${aed(r.emi, false)} at ${rate}% over ${s.effectiveTenureYears} yrs` : '',
      `Cash needed at transfer ≈ ${aed(s.handover.totalCashAtHandoverAed, false)}`,
    ]
      .filter(Boolean)
      .join('\n');
    void Linking.openURL(`https://wa.me/?text=${encodeURIComponent(`${msg}${eiborLine}\nEstimate only — lenders confirm in writing.`)}`);
  };

  const field = (label: string, v: string, set: (s: string) => void) => (
    <View style={{ flex: 1 }}>
      <Field label={label} value={v} onChangeText={set} keyboardType="decimal-pad" />
    </View>
  );

  return (
    <KeyboardScroll
      style={{ flex: 1, backgroundColor: t.bg }}
      contentContainerStyle={{ padding: space.xl, gap: space.lg, paddingBottom: 60 }}
      keyboardShouldPersistTaps="handled"
    >
      {client ? (
        <Card>
          <Txt variant="label" tone="faint">
            For {caseCode ? `${caseCode} · ` : ''}
            {client}
          </Txt>
          <Txt variant="caption" tone="muted">
            Figures from the case. Add the client&apos;s age, EMIs and card limits, and change anything below.
          </Txt>
        </Card>
      ) : null}

      {/* Live CBUAE EIBOR Benchmark Strip */}
      <Card>
        <Row style={{ justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: space.sm }}>
          <View>
            <Txt variant="label" tone="faint">
              {liveRates?.isLive ? 'LIVE CBUAE 3M EIBOR' : 'CBUAE 3M EIBOR'}
            </Txt>
            <Txt variant="h2" tone="primary">
              {eibor ? `${eibor.threeMonth.toFixed(4)}%` : 'Syncing…'}
            </Txt>
          </View>
          <View style={{ alignItems: 'flex-start' }}>
            <Txt variant="caption" tone="muted">
              1M: {eibor ? `${eibor.oneMonth.toFixed(3)}%` : '—'} · 6M: {eibor ? `${eibor.sixMonth.toFixed(3)}%` : '—'}
            </Txt>
            <Txt variant="caption" tone="faint">
              Base {liveRates?.cbuaeBaseRate != null ? `${liveRates.cbuaeBaseRate.toFixed(2)}%` : eibor ? `${eibor.baseRatePct.toFixed(2)}%` : '—'} · {eibor?.effectiveDate || eibor?.asOfDate || 'Live CBUAE'}
            </Txt>
          </View>
        </Row>
        {topBankChips.length > 0 && (
          <View style={{ marginTop: space.md, gap: space.xs }}>
            <Txt variant="caption" tone="muted">
              Tap a live UAE bank rate to apply:
            </Txt>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingVertical: 2 }}>
              {topBankChips.map((b) => (
                <Pressable
                  key={b.code}
                  onPress={() => setRate(String(b.rate))}
                  style={{
                    paddingHorizontal: 10,
                    paddingVertical: 6,
                    borderRadius: radius.pill,
                    borderWidth: 1,
                    borderColor: rate === String(b.rate) ? t.primary : t.border,
                    backgroundColor: rate === String(b.rate) ? t.surfaceAlt : t.surface,
                  }}
                >
                  <Txt variant="caption" tone={rate === String(b.rate) ? 'primary' : 'text'}>
                    {b.code} {b.rate.toFixed(2)}%{b.followOn ? ` → ${b.followOn.toFixed(2)}%` : ''}
                  </Txt>
                </Pressable>
              ))}
            </ScrollView>
          </View>
        )}
      </Card>

      <Segmented<Residency>
        value={residency}
        onChange={setResidency}
        options={[
          { value: 'expat_resident', label: 'Expat' },
          { value: 'uae_national', label: 'UAE National' },
          { value: 'non_resident', label: 'Non-resident' },
        ]}
      />
      <Segmented<Employment>
        value={employment}
        onChange={setEmployment}
        options={[
          { value: 'salaried', label: 'Salaried' },
          { value: 'self_employed', label: 'Self-employed' },
        ]}
      />
      <Segmented<'first' | 'second'>
        value={home}
        onChange={setHome}
        options={[
          { value: 'first', label: 'First home' },
          { value: 'second', label: 'Second home' },
        ]}
      />
      <Row style={{ gap: space.md }}>
        {field('Property price', price, setPrice)}
        {field('Monthly income', income, setIncome)}
      </Row>
      <Row style={{ gap: space.md }}>
        {field('Age', age, setAge)}
        {field('Years', years, setYears)}
      </Row>
      <Row style={{ gap: space.md }}>
        {field('Existing EMIs', emis, setEmis)}
        {field('Card limits', cards, setCards)}
      </Row>
      {field('Your rate %', rate, setRate)}

      {/* Verdict: green when a bank can lend, red when none can */}
      <View
        testID="eligibility-verdict"
        accessibilityRole="summary"
        accessibilityLabel={`${eligible ? 'Eligible' : 'Not eligible'}. ${a.headline}`}
        style={[styles.verdict, { borderColor: verdictColor, backgroundColor: `${verdictColor}14`, borderRadius: t.cardRadius }]}
      >
        <Row style={{ gap: space.md, alignItems: 'center' }}>
          <View style={[styles.verdictIcon, { backgroundColor: verdictColor }]}>
            <Icon name={eligible ? 'check' : 'close'} size={22} color="#ffffff" />
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Txt variant="label" style={{ color: verdictColor }}>
              {eligible ? 'Eligible' : 'Not eligible'}
            </Txt>
            <Txt variant="bodyStrong">{a.headline}</Txt>
          </View>
        </Row>
        <Row style={{ gap: space.sm, flexWrap: 'wrap', marginTop: space.md }}>
          <Badge label={`${a.passCount} passed`} tone="success" />
          {a.warnCount > 0 ? <Badge label={`${a.warnCount} to watch`} tone="warning" /> : null}
          {a.failCount > 0 ? <Badge label={`${a.failCount} failed`} tone="danger" /> : null}
        </Row>
      </View>

      <Card>
        <Txt variant="label" tone="faint">
          Monthly instalment {r.emi > 0 ? `at ${rate}%` : ''}
        </Txt>
        <Txt variant="display" tone={eligible ? 'primary' : 'danger'} numberOfLines={1} adjustsFontSizeToFit>
          {r.emi > 0 ? aed(r.emi, false) : '—'}
        </Txt>
        <Divider />
        {(
          [
            ['Eligible loan', r.loan > 0 ? `${aed(r.loan, false)} · ${r.ltvPct}% LTV` : 'None', r.loan > 0 ? 'text' : 'danger'],
            [
              'Best rate on the sheet',
              bench && s.recommendedRatePct != null ? `${s.recommendedRatePct.toFixed(2)}% · ${bench.bank.name}` : '—',
              'text',
            ],
            [
              'Stress-tested DBR',
              bench && r.loan > 0 ? `${bench.stressedDbrPct.toFixed(1)}% of ${cap}% cap` : '—',
              bench && r.loan > 0 && bench.stressedDbrPct > cap + 0.05 ? 'danger' : 'text',
            ],
            ['Tenure', `${s.effectiveTenureYears} years`, 'text'],
          ] as const
        ).map(([k, v, tone]) => (
          <Row key={k} style={{ justifyContent: 'space-between', paddingVertical: space.sm, flexWrap: 'wrap', gap: 6 }}>
            <Txt tone="muted">{k}</Txt>
            <Txt variant="bodyStrong" tone={tone} style={{ flexShrink: 1 }}>
              {v}
            </Txt>
          </Row>
        ))}
      </Card>

      {/* Fee lines exactly as the proposal lists them */}
      <Card>
        <Txt variant="label" tone="faint" accessibilityRole="header">
          Cash needed at transfer
        </Txt>
        {[
          { label: 'Down payment', amount: s.handover.downPaymentAed },
          ...s.handover.feeLines.map((l) => ({ label: l.label, amount: l.amountAed })),
        ].map((l) => (
          <Row key={l.label} style={{ justifyContent: 'space-between', paddingVertical: 6, gap: 6 }}>
            <Txt tone="muted" style={{ flexShrink: 1 }}>
              {l.label}
            </Txt>
            <Txt variant="bodyStrong">{aed(l.amount, false)}</Txt>
          </Row>
        ))}
        <Divider />
        <Row style={{ justifyContent: 'space-between', paddingTop: space.sm }}>
          <Txt variant="bodyStrong">Total</Txt>
          <Txt variant="bodyStrong" tone="primary">
            {aed(s.handover.totalCashAtHandoverAed, false)}
          </Txt>
        </Row>
      </Card>

      <Card style={{ gap: space.sm }}>
        <Txt variant="label" tone="faint" accessibilityRole="header">
          Eligibility checks
        </Txt>
        {a.checks.map((c) => {
          const look = CHECK_LOOK[c.status];
          const color = toneColor(t, look.tone);
          return (
            <View
              key={c.key}
              testID={`elig-check-${c.key}`}
              style={[styles.checkRow, { borderLeftColor: color, backgroundColor: `${color}0F`, borderRadius: radius.md }]}
            >
              <Row style={{ gap: space.sm, alignItems: 'center' }}>
                <Icon name={look.icon} size={16} color={color} />
                <Txt variant="bodyStrong" style={{ flex: 1 }}>
                  {c.label}
                </Txt>
                <Badge label={look.label} tone={look.tone} />
              </Row>
              <Txt variant="caption" style={{ color, fontWeight: '700', marginTop: 4 }}>
                {c.value}
              </Txt>
              <Txt variant="caption" tone="muted">
                {c.detail}
              </Txt>
            </View>
          );
        })}
      </Card>

      {a.recommendations.length > 0 && (
        <Card style={{ gap: space.sm }}>
          <Txt variant="label" tone="faint" accessibilityRole="header">
            Recommendations
          </Txt>
          {a.recommendations.map((rec, idx) => {
            const color = toneColor(t, recTone(rec));
            return (
              <View key={rec.key} testID={`elig-rec-${rec.key}`} style={styles.recRow}>
                <View style={[styles.recNum, { backgroundColor: `${color}1F` }]}>
                  <Txt variant="caption" style={{ color, fontWeight: '800' }}>
                    {idx + 1}
                  </Txt>
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Txt variant="bodyStrong">{rec.title}</Txt>
                  <Txt variant="caption" tone="muted">
                    {rec.detail}
                  </Txt>
                </View>
              </View>
            );
          })}
        </Card>
      )}

      <Card style={{ gap: space.sm }}>
        <Txt variant="label" tone="faint" accessibilityRole="header">
          {`Banks (${r.rows.filter(lends).length} of ${r.rows.length} can lend)`}
        </Txt>
        {r.rows.map((row) => {
          const neutral = row.verdict === 'Rate not in sheet';
          const color = neutral ? t.textMuted : lends(row) ? t.success : t.danger;
          return (
            <View
              key={row.bank.code}
              testID="elig-bank-row"
              style={[styles.bankRow, { borderLeftColor: color, backgroundColor: neutral ? t.surface : `${color}12`, borderRadius: radius.md }]}
            >
              <Row style={{ justifyContent: 'space-between', alignItems: 'center', gap: space.sm }}>
                <Txt variant="bodyStrong" style={{ flex: 1 }} numberOfLines={1}>
                  {row.bank.name}
                </Txt>
                <Badge label={row.verdict} tone={neutral ? 'neutral' : lends(row) ? 'success' : 'danger'} />
              </Row>
              {lends(row) ? (
                <Txt variant="caption" style={{ color, fontWeight: '700' }}>
                  Up to {aed(row.maxLoanAed, false)}
                  {row.ratePct != null ? ` · ${row.ratePct.toFixed(2)}%` : ''} · EMI {aed(row.emiAed, false)}
                </Txt>
              ) : null}
              {row.note ? (
                <Txt variant="caption" tone="muted">
                  {row.note}
                </Txt>
              ) : null}
            </View>
          );
        })}
      </Card>

      <Button
        title="Repayments for this loan"
        icon="calculator"
        disabled={r.loan <= 0}
        onPress={() =>
          router.push({
            pathname: '/mortgage-calculator',
            params: {
              price: String(s.propertyValueAed),
              loan: String(r.loan),
              rate,
              years: String(s.effectiveTenureYears),
              residency,
              home,
              client,
              caseCode,
            },
          })
        }
      />
      <Button title="Share on WhatsApp" icon="chat" kind="secondary" onPress={share} />
      <Txt variant="caption" tone="faint">
        Planning estimate using CBUAE caps (LTV, {cap}% DBR), the rate sheet of each bank and DLD fees. Not a bank offer. {COMPANY.name} confirms
        eligibility with lenders in writing.
      </Txt>
    </KeyboardScroll>
  );
}

const styles = StyleSheet.create({
  verdict: { borderWidth: 1.5, padding: space.lg },
  verdictIcon: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  checkRow: { borderLeftWidth: 4, padding: space.md, gap: 2 },
  recRow: { flexDirection: 'row', gap: space.md, alignItems: 'flex-start', paddingVertical: 4 },
  recNum: { width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  bankRow: { borderLeftWidth: 4, padding: space.md, gap: 4 },
});
