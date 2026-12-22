import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Icon, type IconName } from '@/components/icon';
import { Badge, Button, Card, Divider, Row, Txt } from '@/components/ui';
import { aed } from '@/lib/format';
import {
  applySeMethod,
  canLend,
  maskDeskBankNames,
  STANDARD_POLICY,
  type DeskBankRow,
  type DeskEligibility,
  type DeskState,
} from '@/lib/shared/desk';
import { cbuaeLtvCapBasis, type EligibilityCheckStatus, type EligibilityRecommendation } from '@/lib/shared/eligibility';
import { radius, space, useTheme, type Theme } from '@/lib/theme';
import { Choice, Fold, NumField, Pair } from './fields';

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

type Patch = (p: Partial<DeskState>) => void;

/** The self-employed income boxes, as the OS desk has them. */
export function SelfEmployedFields({ d, patch }: { d: DeskState; patch: Patch }) {
  return (
    <>
      <Choice
        label="How the company income is worked out"
        value={d.seMethod}
        onChange={(m) => patch(applySeMethod(d, m))}
        options={[
          { value: 'turnover_12m', label: 'Turnover %' },
          { value: 'audited_net_profit', label: '2Y audited profit' },
          { value: 'bank_credits_low_doc', label: '6M low-doc credits' },
        ]}
      />
      {d.seMethod === 'audited_net_profit' ? (
        <Pair>
          <NumField money label="Net profit, year 1" value={d.seNetProfitY1} onChange={(v) => patch({ seNetProfitY1: v })} />
          <NumField money label="Net profit, year 2" value={d.seNetProfitY2} onChange={(v) => patch({ seNetProfitY2: v })} />
        </Pair>
      ) : (
        <>
          <Pair>
            <NumField money label="12-month turnover" value={d.seTurnover12m} onChange={(v) => patch({ seTurnover12m: v })} />
            {d.seMethod === 'turnover_12m' ? (
              <NumField label="Turnover margin %" value={d.seCtoCreditPct} onChange={(v) => patch({ seCtoCreditPct: v })} />
            ) : (
              <NumField label="Low-doc credit %" value={d.seLowDocCreditPct} onChange={(v) => patch({ seLowDocCreditPct: v })} />
            )}
          </Pair>
          <Txt variant="caption" tone="muted">
            Leave the turnover empty to use the monthly income above.
          </Txt>
        </>
      )}
      <NumField label="Client's share of the company %" value={d.seSharePct} onChange={(v) => patch({ seSharePct: v })} />
    </>
  );
}

/** Policy values an advisor can change for one client. */
export function PolicyOverrides({ d, patch, active }: { d: DeskState; patch: Patch; active: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <Fold title="Bonus, rent and policy overrides" hint="Stress rate, DBR and LTV caps, income multiple, age" badge={active ? 'Changed' : undefined} open={open} onToggle={() => setOpen(!open)}>
      <Pair>
        <NumField money label="Annual bonus" value={d.annualBonus} onChange={(v) => patch({ annualBonus: v })} />
        <NumField label="Bonus counted %" value={d.bonusCreditPct} onChange={(v) => patch({ bonusCreditPct: v })} />
      </Pair>
      <Pair>
        <NumField money label="Annual rent received" value={d.annualRental} onChange={(v) => patch({ annualRental: v })} />
        <NumField label="Rent counted %" value={d.rentalCreditPct} onChange={(v) => patch({ rentalCreditPct: v })} />
      </Pair>
      <Choice
        label="Stress test"
        value={d.stressMode}
        onChange={(v) => patch({ stressMode: v })}
        options={[
          { value: 'buffer', label: 'Rate + buffer' },
          { value: 'fixed', label: 'Fixed stress rate' },
        ]}
      />
      <Pair>
        {d.stressMode === 'fixed' ? (
          <NumField label="Stress rate %" value={d.customStressRatePct} onChange={(v) => patch({ customStressRatePct: v })} />
        ) : (
          <NumField label="Stress buffer %" value={d.stressAddPct} onChange={(v) => patch({ stressAddPct: v })} />
        )}
        <NumField label="DBR cap %" value={d.customDbrCapPct} onChange={(v) => patch({ customDbrCapPct: v })} />
      </Pair>
      <Pair>
        <NumField label="LTV cap %" placeholder="Auto" value={d.customLtvCapPct} onChange={(v) => patch({ customLtvCapPct: v })} />
        <NumField label="Income multiple ×" placeholder="7 or 8" value={d.customIncomeMultiple} onChange={(v) => patch({ customIncomeMultiple: v })} />
      </Pair>
      <NumField label="Maximum age at the end" placeholder="65 or 70" value={d.customMaxAgeYears} onChange={(v) => patch({ customMaxAgeYears: v })} />
      <Button small kind="secondary" title="Reset to CBUAE standard" onPress={() => patch(STANDARD_POLICY)} />
    </Fold>
  );
}

const Line = ({ k, v, danger }: { k: string; v: string; danger?: boolean }) => (
  <Row style={{ justifyContent: 'space-between', paddingVertical: space.sm, flexWrap: 'wrap', gap: 6 }}>
    <Txt tone="muted" style={{ flexShrink: 1 }}>
      {k}
    </Txt>
    <Txt variant="bodyStrong" tone={danger ? 'danger' : 'text'} style={{ flexShrink: 1 }}>
      {v}
    </Txt>
  </Row>
);

/** Verdict, figures, cash, checks, advice and the 24-bank list. `onPropose` opens one bank in the proposal. */
export function EligibilityResults({ d, e, onPropose }: { d: DeskState; e: DeskEligibility; onPropose?: (row: DeskBankRow) => void }) {
  const t = useTheme();
  const { summary: s, assessment: a, rows } = e;
  const eligible = a.status !== 'not_eligible';
  const color = eligible ? t.success : t.danger;
  const cap = s.appliedRules.dbrCapPct;
  const loanLtv = s.propertyValueAed > 0 ? Math.floor((s.recommendedLoanAed / s.propertyValueAed) * 100) : 0;
  const stress = a.checks.find((c) => c.key === 'stressed_dbr');
  const mask = (text: string) => maskDeskBankNames(text, rows, d.blindMode);

  return (
    <>
      <View
        testID="eligibility-verdict"
        accessibilityRole="summary"
        accessibilityLabel={`${eligible ? 'Eligible' : 'Not eligible'}. ${a.headline}`}
        style={[styles.verdict, { borderColor: color, backgroundColor: `${color}14`, borderRadius: t.cardRadius }]}
      >
        <Row style={{ gap: space.md }}>
          <View style={[styles.verdictIcon, { backgroundColor: color }]}>
            <Icon name={eligible ? 'check' : 'close'} size={22} color="#ffffff" />
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Txt variant="label" style={{ color }}>
              {eligible ? 'Eligible' : 'Not eligible'}
            </Txt>
            <Txt variant="bodyStrong">{mask(a.headline)}</Txt>
          </View>
        </Row>
        <Row style={{ gap: space.sm, flexWrap: 'wrap', marginTop: space.md }}>
          <Badge label={`${a.passCount} passed`} tone="success" />
          {a.warnCount > 0 ? <Badge label={`${a.warnCount} to watch`} tone="warning" /> : null}
          {a.failCount > 0 ? <Badge label={`${a.failCount} failed`} tone="danger" /> : null}
        </Row>
        {s.advisorRemark ? (
          <Txt variant="caption" tone="muted" style={{ marginTop: space.sm }}>
            {mask(s.advisorRemark)}
          </Txt>
        ) : null}
      </View>

      <Card>
        <Txt variant="label" tone="faint">
          Maximum loan
        </Txt>
        <Txt variant="display" tone={eligible ? 'primary' : 'danger'} numberOfLines={1} adjustsFontSizeToFit testID="elig-max-loan">
          {aed(s.recommendedLoanAed, false)}
        </Txt>
        <Divider />
        <Line k="Monthly instalment" v={aed(s.recommendedEmiAed, false)} />
        <Line k="LTV cap for this client" v={`${s.ltvCapPct.toFixed(0)}% · ${aed(s.maxLoanByLtvAed, false)}`} danger={!eligible} />
        <Line k="Loan as % of the price" v={`${loanLtv}%`} />
        <Line k="Existing DBR" v={`${s.existingDbrPct.toFixed(2)}% of ${cap}% cap`} danger={s.existingDbrPct > cap} />
        <Line k="Stressed DBR" v={stress?.value ?? '—'} danger={stress?.status === 'fail'} />
        <Line k="Room for a new instalment" v={`${aed(s.emiRoomAed, false)}/month`} />
        <Line k="Income the banks count" v={`${aed(s.monthlyIncomeAed, false)}/month`} />
        <Line k="Tenure" v={`${Number(s.effectiveTenureYears.toFixed(1))} years`} />
        <Txt variant="caption" tone="faint">
          {cbuaeLtvCapBasis(e.input)}
        </Txt>
      </Card>

      <Card>
        <Txt variant="label" tone="faint" accessibilityRole="header">
          Cash needed at transfer ({d.txType})
        </Txt>
        {[{ label: d.txType === 'Handover' ? 'Client equity' : 'Down payment', basis: '', amountAed: s.handover.downPaymentAed }, ...s.handover.feeLines].map((l, i) => (
          <Row key={`${l.label}-${i}`} style={{ justifyContent: 'space-between', paddingVertical: 6, gap: 6, alignItems: 'flex-start' }}>
            <View style={{ flex: 1 }}>
              <Txt tone="muted">{l.label}</Txt>
              {l.basis ? (
                <Txt variant="caption" tone="faint">
                  {l.basis}
                </Txt>
              ) : null}
            </View>
            <Txt variant="bodyStrong">{aed(l.amountAed, false)}</Txt>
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
          const tint = toneColor(t, look.tone);
          return (
            <View key={c.key} testID={`elig-check-${c.key}`} style={[styles.tinted, { borderLeftColor: tint, backgroundColor: `${tint}0F`, gap: 2 }]}>
              <Row style={{ gap: space.sm }}>
                <Icon name={look.icon} size={16} color={tint} />
                <Txt variant="bodyStrong" style={{ flex: 1 }}>
                  {c.label}
                </Txt>
                <Badge label={look.label} tone={look.tone} />
              </Row>
              <Txt variant="caption" style={{ color: tint, fontWeight: '700', marginTop: 4 }}>
                {c.value}
              </Txt>
              <Txt variant="caption" tone="muted">
                {mask(c.detail)}
              </Txt>
            </View>
          );
        })}
      </Card>

      {a.recommendations.length > 0 ? (
        <Card style={{ gap: space.sm }}>
          <Txt variant="label" tone="faint" accessibilityRole="header">
            Recommendations
          </Txt>
          {a.recommendations.map((rec, idx) => {
            const tint = toneColor(t, recTone(rec));
            return (
              <View key={rec.key} testID={`elig-rec-${rec.key}`} style={styles.recRow}>
                <View style={[styles.recNum, { backgroundColor: `${tint}1F` }]}>
                  <Txt variant="caption" style={{ color: tint, fontWeight: '800' }}>
                    {idx + 1}
                  </Txt>
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Txt variant="bodyStrong">{mask(rec.title)}</Txt>
                  <Txt variant="caption" tone="muted">
                    {mask(rec.detail)}
                  </Txt>
                </View>
              </View>
            );
          })}
        </Card>
      ) : null}

      <Card style={{ gap: space.sm }}>
        <Txt variant="label" tone="faint" accessibilityRole="header">
          {`Banks (${rows.filter(canLend).length} of ${rows.length} can lend)`}
        </Txt>
        {rows.map((row, idx) => {
          const neutral = row.verdict === 'Rate not in sheet';
          const tint = neutral ? t.textMuted : canLend(row) ? t.success : t.danger;
          return (
            <View key={`${row.code}-${idx}`} testID="elig-bank-row" style={[styles.tinted, { borderLeftColor: tint, backgroundColor: neutral ? t.surface : `${tint}12`, gap: 4 }]}>
              <Row style={{ gap: space.sm }}>
                <View style={{ flex: 1 }}>
                  <Txt variant="bodyStrong">{d.blindMode ? `UAE Bank Option ${idx + 1}` : row.name}</Txt>
                  <Txt variant="caption" tone="muted">
                    {row.islamic ? 'Islamic' : 'Conventional'} · {row.ratePct != null ? `${row.ratePct.toFixed(2)}%` : 'Ask for rate'}
                  </Txt>
                </View>
                <Badge label={row.verdict} tone={neutral ? 'neutral' : row.verdict === 'Limited by DBR' ? 'warning' : canLend(row) ? 'success' : 'danger'} />
              </Row>
              {canLend(row) ? (
                <Txt variant="caption" style={{ color: tint, fontWeight: '700' }}>
                  Up to {aed(row.maxLoanAed, false)} · EMI {aed(row.emiAed, false)} · stressed DBR {row.stressedDbrPct.toFixed(1)}%
                </Txt>
              ) : null}
              {row.note ? (
                <Txt variant="caption" tone="muted">
                  {mask(row.note)}
                </Txt>
              ) : null}
              {onPropose && canLend(row) ? (
                <Button small kind="secondary" title="Add to proposal" style={{ alignSelf: 'flex-start', marginTop: 4 }} onPress={() => onPropose(row)} />
              ) : null}
            </View>
          );
        })}
      </Card>
    </>
  );
}

const styles = StyleSheet.create({
  verdict: { borderWidth: 1.5, padding: space.lg },
  verdictIcon: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  tinted: { borderLeftWidth: 4, padding: space.md, borderRadius: radius.md },
  recRow: { flexDirection: 'row', gap: space.md, alignItems: 'flex-start', paddingVertical: 4 },
  recNum: { width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
});
