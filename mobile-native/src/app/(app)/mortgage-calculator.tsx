import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { Linking, StyleSheet, View } from 'react-native';

import { KeyboardScroll } from '@/components/keyboard-scroll';
import { Badge, Button, Card, Divider, Field, Row, Segmented, Txt } from '@/components/ui';
import { COMPANY } from '@/lib/config';
import { aedFils, buildSchedule } from '@/lib/mortgage-schedule';
import { calculateDldClosingCosts } from '@/lib/shared/cbuae-math';
import { cbuaeMaxLtvPct, type Residency } from '@/lib/shared/eligibility';
import { radius, space, useTheme } from '@/lib/theme';

/** Reads a typed amount: "1,000,000" and "1000000" are the same. */
const num = (s: string) => Number(String(s).replace(/[^\d.]/g, '')) || 0;
/** Two decimals at most, without trailing zeros: 20, 12.5, 33.33. */
const short = (n: number) => String(Math.round(n * 100) / 100);
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? '';
const RESIDENCIES: Residency[] = ['expat_resident', 'uae_national', 'non_resident'];
/** CBUAE: the longest mortgage term. */
const MAX_YEARS = 25;

/**
 * Mortgage calculator: the monthly instalment, the cost of the loan, the cash needed to buy and a
 * year-by-year repayment table, exact to the fils. Opens blank (1,000,000 property) or from a case.
 */
export default function MortgageCalculator() {
  const t = useTheme();
  const p = useLocalSearchParams<{
    price?: string;
    loan?: string;
    rate?: string;
    years?: string;
    residency?: string;
    home?: string;
    client?: string;
    caseCode?: string;
  }>();
  const startPrice = num(one(p.price)) || 1_000_000;
  const startResidency = (RESIDENCIES as string[]).includes(one(p.residency)) ? (one(p.residency) as Residency) : 'expat_resident';
  const startHome = one(p.home) === 'second' ? 'second' : 'first';
  const startCap = cbuaeMaxLtvPct({ residency: startResidency, propertyValueAed: startPrice, firstProperty: startHome === 'first' });
  const startLoan = num(one(p.loan)) > 0 ? Math.min(num(one(p.loan)), startPrice) : Math.round((startPrice * startCap) / 100);

  const [residency, setResidency] = useState<Residency>(startResidency);
  const [home, setHome] = useState<'first' | 'second'>(startHome);
  const [price, setPrice] = useState(String(startPrice));
  const [loan, setLoan] = useState(String(startLoan));
  const [down, setDown] = useState(short(startPrice > 0 ? ((startPrice - startLoan) / startPrice) * 100 : 0));
  const [rate, setRate] = useState(one(p.rate) || '3.99');
  const [years, setYears] = useState(one(p.years) || String(MAX_YEARS));
  const [fixedYears, setFixedYears] = useState('3');
  const [followOn, setFollowOn] = useState('');
  const [showAll, setShowAll] = useState(false);
  const client = one(p.client);
  const caseCode = one(p.caseCode);

  // Down payment % and loan move together: change one and the other follows.
  const onPrice = (v: string) => {
    setPrice(v);
    const pr = num(v);
    setLoan(String(Math.round(pr * (1 - Math.min(100, num(down)) / 100))));
  };
  const onDown = (v: string) => {
    setDown(v);
    const pr = num(price);
    setLoan(String(Math.round(pr * (1 - Math.min(100, num(v)) / 100))));
  };
  const onLoan = (v: string) => {
    setLoan(v);
    const pr = num(price);
    setDown(pr > 0 ? short(Math.max(0, ((pr - num(v)) / pr) * 100)) : '0');
  };

  const r = useMemo(() => {
    const priceAed = num(price);
    const loanAed = Math.min(num(loan), priceAed);
    const termYears = Math.min(MAX_YEARS, Math.max(1, Math.round(num(years) || MAX_YEARS)));
    const followOnPct = followOn.trim() ? num(followOn) : null;
    const schedule = buildSchedule({
      loanAed,
      ratePct: num(rate),
      years: termYears,
      fixedYears: num(fixedYears),
      followOnRatePct: followOnPct,
    });
    const cap = cbuaeMaxLtvPct({ residency, propertyValueAed: priceAed, firstProperty: home === 'first' });
    const ltvPct = priceAed > 0 ? (loanAed / priceAed) * 100 : 0;
    const maxLoan = Math.round((priceAed * cap) / 100);
    const closing = calculateDldClosingCosts(priceAed, loanAed);
    const downAed = Math.max(0, priceAed - loanAed);
    return {
      priceAed,
      loanAed,
      termYears,
      schedule,
      cap,
      ltvPct,
      maxLoan,
      overCap: loanAed > maxLoan,
      closing,
      downAed,
      cashAed: downAed + closing.total,
    };
  }, [price, loan, rate, years, fixedYears, followOn, residency, home]);

  const s = r.schedule;
  const rows = showAll ? s.years : s.years.slice(0, 5);

  const share = () => {
    const msg = [
      `${COMPANY.name} mortgage calculation${client ? ` for ${client}` : ''}`,
      `Property ${aedFils(r.priceAed)}`,
      `Loan ${aedFils(r.loanAed)} (${short(r.ltvPct)}% LTV) over ${r.termYears} years at ${rate}%`,
      `Monthly instalment ${aedFils(s.instalmentAed)}`,
      s.followOnInstalmentAed != null ? `From month ${s.followOnFromMonth} at ${followOn}%: ${aedFils(s.followOnInstalmentAed)}` : '',
      `Total interest ${aedFils(s.totalInterestAed)}`,
      `Cash needed to buy ≈ ${aedFils(r.cashAed)} (down payment + fees)`,
      'Estimate only; the bank confirms in writing.',
    ]
      .filter(Boolean)
      .join('\n');
    void Linking.openURL(`https://wa.me/?text=${encodeURIComponent(msg)}`);
  };

  const field = (label: string, v: string, set: (s: string) => void, placeholder?: string) => (
    <View style={{ flex: 1 }}>
      <Field label={label} value={v} onChangeText={set} keyboardType="decimal-pad" placeholder={placeholder} />
    </View>
  );

  return (
    <KeyboardScroll
      style={{ flex: 1, backgroundColor: t.bg }}
      contentContainerStyle={{ padding: space.xl, gap: space.lg, paddingBottom: 60 }}
      keyboardShouldPersistTaps="handled">
      {client ? (
        <Card>
          <Txt variant="label" tone="faint">
            For {caseCode ? `${caseCode} · ` : ''}
            {client}
          </Txt>
          <Txt variant="caption" tone="muted">
            Figures from the case. Change any of them below.
          </Txt>
        </Card>
      ) : null}

      <Segmented<Residency>
        value={residency}
        onChange={setResidency}
        options={[
          { value: 'expat_resident', label: 'Expat' },
          { value: 'uae_national', label: 'UAE National' },
          { value: 'non_resident', label: 'Non-resident' },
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
      {field('Property price (AED)', price, onPrice)}
      <Row style={{ gap: space.md }}>
        {field('Down payment %', down, onDown)}
        {field('Loan (AED)', loan, onLoan)}
      </Row>
      <Row style={{ gap: space.md }}>
        {field('Interest rate %', rate, setRate)}
        {field(`Years (max ${MAX_YEARS})`, years, setYears)}
      </Row>
      <Row style={{ gap: space.md }}>
        {field('Fixed for (years)', fixedYears, setFixedYears)}
        {field('Rate after that %', followOn, setFollowOn, 'Same rate')}
      </Row>

      <Card>
        <Txt variant="label" tone="faint">
          Monthly instalment at {rate}%
        </Txt>
        <Txt variant="display" tone="primary" numberOfLines={1} adjustsFontSizeToFit>
          {r.loanAed > 0 ? aedFils(s.instalmentAed) : '—'}
        </Txt>
        {s.followOnInstalmentAed != null ? (
          <Txt variant="bodyStrong" tone={s.followOnInstalmentAed > s.instalmentAed ? 'danger' : 'success'}>
            From month {s.followOnFromMonth} at {followOn}%: {aedFils(s.followOnInstalmentAed)}
          </Txt>
        ) : null}
        {r.overCap ? (
          <View style={[styles.warn, { borderColor: t.danger, backgroundColor: `${t.danger}12`, borderRadius: radius.md }]}>
            <Badge label={`Above the ${r.cap}% limit`} tone="danger" />
            <Txt variant="caption" tone="muted" style={{ marginTop: 4 }}>
              CBUAE lets this buyer borrow up to {r.cap}% of the price: {aedFils(r.maxLoan)}. The rest must be paid as down payment.
            </Txt>
          </View>
        ) : null}
        <Divider />
        {(
          [
            ['Loan', `${aedFils(r.loanAed)} · ${short(r.ltvPct)}% LTV`],
            ['Down payment', aedFils(r.downAed)],
            ['Term', `${s.months} months`],
            ['Total interest', aedFils(s.totalInterestAed)],
            ['Total paid to the bank', aedFils(s.totalPaidAed)],
            ['Last instalment', aedFils(s.lastInstalmentAed)],
          ] as const
        ).map(([k, v]) => (
          <Row key={k} style={styles.line}>
            <Txt tone="muted">{k}</Txt>
            <Txt variant="bodyStrong" style={{ flexShrink: 1, textAlign: 'right' }}>
              {v}
            </Txt>
          </Row>
        ))}
      </Card>

      <Card>
        <Txt variant="label" tone="faint" accessibilityRole="header">
          Cash needed to buy
        </Txt>
        {[{ key: 'down', label: 'Down payment', amountAed: r.downAed }, ...r.closing.lines].map((l) => (
          <Row key={l.key} style={styles.line}>
            <Txt tone="muted" style={{ flexShrink: 1 }}>
              {l.label}
            </Txt>
            <Txt variant="bodyStrong">{aedFils(l.amountAed)}</Txt>
          </Row>
        ))}
        <Divider />
        <Row style={[styles.line, { paddingTop: space.sm }]}>
          <Txt variant="bodyStrong">Total</Txt>
          <Txt variant="bodyStrong" tone="primary">
            {aedFils(r.cashAed)}
          </Txt>
        </Row>
      </Card>

      <Card style={{ gap: space.xs }}>
        <Txt variant="label" tone="faint" accessibilityRole="header">
          Year by year
        </Txt>
        <Row style={styles.tableRow}>
          <Txt variant="caption" tone="faint" style={styles.colYear}>
            Year
          </Txt>
          <Txt variant="caption" tone="faint" style={styles.col}>
            Interest
          </Txt>
          <Txt variant="caption" tone="faint" style={styles.col}>
            Principal
          </Txt>
          <Txt variant="caption" tone="faint" style={styles.col}>
            Still owed
          </Txt>
        </Row>
        {rows.map((y) => (
          <Row key={y.year} style={styles.tableRow}>
            <Txt variant="caption" style={styles.colYear}>
              {y.year}
            </Txt>
            <Txt variant="caption" style={styles.col}>
              {aedFils(y.interestAed).replace('AED ', '')}
            </Txt>
            <Txt variant="caption" style={styles.col}>
              {aedFils(y.principalAed).replace('AED ', '')}
            </Txt>
            <Txt variant="caption" style={styles.col}>
              {aedFils(y.balanceAed).replace('AED ', '')}
            </Txt>
          </Row>
        ))}
        {s.years.length > 5 ? (
          <Button small kind="ghost" title={showAll ? 'Show the first 5 years' : `Show all ${s.years.length} years`} onPress={() => setShowAll((v) => !v)} />
        ) : null}
      </Card>

      <Button
        title="Check eligibility for this property"
        icon="approvals"
        onPress={() =>
          router.push({
            pathname: '/calculator',
            params: { price: String(r.priceAed), rate, years: String(r.termYears), residency, home, client, caseCode },
          })
        }
      />
      <Button title="Share on WhatsApp" icon="chat" kind="secondary" onPress={share} />
      <Txt variant="caption" tone="faint">
        Exact to the fils: interest is charged on the balance each month and the last instalment clears the loan. Fees are the
        standard Dubai fees with bank processing at 0.5% + VAT and a typical valuation; the bank confirms its own in writing.
      </Txt>
    </KeyboardScroll>
  );
}

const styles = StyleSheet.create({
  line: { justifyContent: 'space-between', paddingVertical: 6, gap: 6 },
  warn: { borderWidth: 1, padding: space.md, marginTop: space.md },
  tableRow: { gap: 6, paddingVertical: 3 },
  colYear: { width: 34 },
  col: { flex: 1, textAlign: 'right', fontVariant: ['tabular-nums'] },
});
