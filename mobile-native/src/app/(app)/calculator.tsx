import { useMemo, useState } from 'react';
import { Linking, Pressable, ScrollView, View } from 'react-native';

import { Button, Card, Divider, Field, Row, Segmented, Txt } from '@/components/ui';
import { COMPANY } from '@/lib/config';
import { aed } from '@/lib/format';
import { dbrPct, dubaiCashToClose, maxLtvPct, monthlyPayment, type Residency } from '@/lib/mortgage';
import { radius, space, useTheme } from '@/lib/theme';
import { useApi } from '@/lib/use-api';
import { KeyboardScroll } from '@/components/keyboard-scroll';

const num = (s: string) => Number(s.replace(/[^\d.]/g, '')) || 0;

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

export default function Calculator() {
  const t = useTheme();
  const { data: liveRates } = useApi<LiveRatesMobileResponse>('/rates/live');
  const [residency, setResidency] = useState<Residency>('expat');
  const [price, setPrice] = useState('2500000');
  const [rate, setRate] = useState('3.99');
  const [years, setYears] = useState('25');
  const [income, setIncome] = useState('40000');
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

  const r = useMemo(() => {
    const p = num(price);
    const ltv = maxLtvPct(residency, p);
    const loan = (p * ltv) / 100;
    const emi = monthlyPayment(loan, num(rate), num(years));
    const dbr = dbrPct({ income: num(income), loan, years: num(years), existingEmis: num(emis), cardLimits: num(cards) });
    return { ltv, loan, emi, dbr, cash: dubaiCashToClose(p, loan) };
  }, [price, rate, years, income, emis, cards, residency]);

  const eibor = liveRates?.eibor ?? liveRates?.snapshot?.eibor;

  const share = () => {
    const eiborLine = eibor ? `\nCBUAE 3M EIBOR: ${eibor.threeMonth.toFixed(4)}% (${eibor.asOfDate})` : '';
    const msg = `Betterway quick quote\nProperty ${aed(num(price), false)}\nLoan ${aed(r.loan, false)} (${r.ltv}% LTV)\nMonthly ≈ ${aed(r.emi, false)} at ${rate}% over ${years} yrs\nCash to close ≈ ${aed(r.cash, false)}${eiborLine}\nEstimate only — lenders confirm in writing.`;
    void Linking.openURL(`https://wa.me/?text=${encodeURIComponent(msg)}`);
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
          { value: 'expat', label: 'Expat' },
          { value: 'national', label: 'UAE National' },
          { value: 'non_resident', label: 'Non-resident' },
        ]}
      />
      <Row style={{ gap: space.md }}>
        {field('Property price', price, setPrice)}
        {field('Rate %', rate, setRate)}
      </Row>
      <Row style={{ gap: space.md }}>
        {field('Years', years, setYears)}
        {field('Monthly income', income, setIncome)}
      </Row>
      <Row style={{ gap: space.md }}>
        {field('Existing EMIs', emis, setEmis)}
        {field('Card limits', cards, setCards)}
      </Row>

      <Card>
        <Txt variant="label" tone="faint">
          Monthly instalment
        </Txt>
        <Txt variant="display" tone="primary" numberOfLines={1} adjustsFontSizeToFit>
          {aed(r.emi, false)}
        </Txt>
        <Divider />
        {[
          ['Max loan', `${aed(r.loan, false)} · ${r.ltv}% LTV`],
          ['DBR at 6.5% stress', `${r.dbr.toFixed(1)}% ${r.dbr > 50 ? '· over 50% cap' : '· within cap'}`],
          ['Cash to close (Dubai)', aed(r.cash, false)],
        ].map(([k, v]) => (
          <Row key={k} style={{ justifyContent: 'space-between', paddingVertical: space.sm, flexWrap: 'wrap', gap: 6 }}>
            <Txt tone="muted">{k}</Txt>
            <Txt variant="bodyStrong" tone={k.startsWith('DBR') && r.dbr > 50 ? 'danger' : 'text'} style={{ flexShrink: 1 }}>
              {v}
            </Txt>
          </Row>
        ))}
      </Card>
      <Button title="Share on WhatsApp" icon="chat" kind="secondary" onPress={share} />
      <Txt variant="caption" tone="faint">
        Planning estimate using CBUAE caps (LTV, 50% DBR) and DLD fees. Not a bank offer. {COMPANY.name} confirms eligibility with lenders in writing.
      </Txt>
    </KeyboardScroll>
  );
}
