import { useState } from 'react';
import { ScrollView, Switch, View } from 'react-native';

import { Badge, Button, Card, Divider, Field, Row, Segmented, Txt } from '@/components/ui';
import { aed } from '@/lib/format';
import {
  ALL_24_BANK_CHOICES,
  bankLetter,
  selectBankForSlot,
  setActiveBankCount,
  type BankSlotConfig,
  type DeskOffer,
  type DeskProposal,
  type DeskRates,
  type DeskState,
  type SlotTuple,
} from '@/lib/shared/desk';
import {
  earlySettlementCapAed,
  isBuyout,
  isCustomBankCode,
  TRANSACTION_TYPES,
  trusteeFeeForValue,
  type CustomProposalFeeLine,
  type ProcessingFeeMode,
  type ProcessingFeeVatMode,
} from '@/lib/shared/proposal-sheet';
import { space, useTheme } from '@/lib/theme';
import { Choice, Fold, NumField, Pair, PickButton, PickerSheet } from './fields';

type Patch = (p: Partial<DeskState>) => void;

const BANK_ITEMS = ALL_24_BANK_CHOICES.map((b) => ({
  key: b.code,
  title: b.code === 'CUSTOM_USER' ? 'Another bank (type its terms)' : b.label.replace(' (Panel)', ''),
  subtitle: b.code === 'CUSTOM_USER' ? 'Any bank and any rate' : `${b.islamic ? 'Islamic' : 'Conventional'} · from ${b.indicativeRate.toFixed(2)}%`,
  badge: b.isCore ? 'Core' : undefined,
}));
const bankTitle = (code: string) => BANK_ITEMS.find((b) => b.key === code)?.title ?? code;

const TX_LABEL: Record<string, string> = { Resale: 'Resale', Handover: 'Handover', Buyout: 'Buyout', 'Equity Release': 'Equity release', 'Buyout + Equity': 'Buyout + equity' };

function BankColumn({
  idx,
  d,
  offer,
  errors,
  rates,
  patch,
  canHide,
}: {
  idx: number;
  d: DeskState;
  offer?: DeskOffer;
  errors?: string[];
  rates: DeskRates;
  patch: Patch;
  canHide: boolean;
}) {
  const [picking, setPicking] = useState(false);
  const [open, setOpen] = useState(false);
  const s = d.slots[idx]!;
  const set = (p: Partial<BankSlotConfig>) => patch({ slots: d.slots.map((x, i) => (i === idx ? { ...x, ...p } : x)) as SlotTuple });
  const letter = bankLetter(idx);

  return (
    <Card style={{ gap: space.md, opacity: s.enabled ? 1 : 0.65 }}>
      <Row>
        <Txt variant="label" tone="primary" style={{ flex: 1 }}>
          Option {letter}
          {s.enabled ? '' : ' (hidden)'}
        </Txt>
        <Txt variant="caption" tone="muted">
          Include
        </Txt>
        <Switch
          accessibilityLabel={`Include option ${letter}`}
          value={s.enabled}
          disabled={s.enabled && !canHide}
          onValueChange={(enabled) => set({ enabled })}
          trackColor={{ false: '#C9CFCC', true: '#0E6954' }}
          thumbColor="#ffffff"
        />
      </Row>
      <PickButton testID={`slot-bank-${idx}`} label="Bank" value={bankTitle(s.bankCode)} onPress={() => setPicking(true)} />
      {isCustomBankCode(s.bankCode) ? <Field label="Bank name on the proposal" value={s.customBankName} onChangeText={(v) => set({ customBankName: v })} /> : null}
      <Row style={{ gap: space.sm, alignItems: 'flex-end' }}>
        {(
          [
            ['Fixed %', 'fixedRatePct'],
            ['Fixed years', 'fixedYears'],
            ['Margin %', 'revertMarginPct'],
          ] as const
        ).map(([label, key]) => (
          <View key={key} style={{ flex: 1 }}>
            <Field
              label={label}
              testID={`slot-${key}-${idx}`}
              accessibilityLabel={`Option ${letter} ${label}`}
              value={s[key]}
              keyboardType="decimal-pad"
              onChangeText={(v) => set({ [key]: v.replace(/[^\d.]/g, '') })}
              style={{ paddingHorizontal: space.md }}
            />
          </View>
        ))}
      </Row>
      {offer ? (
        <Txt variant="caption" tone="muted">
          EMI {aed(offer.result.first.emi, false)} · processing {aed(offer.result.processingFeeAed, false)} · after the fixed years {offer.result.input.followOnRatePct}%
        </Txt>
      ) : null}
      {errors?.length ? (
        <Txt variant="caption" tone="danger">
          {errors.join(' ')}
        </Txt>
      ) : null}

      <Fold title="All terms for this bank" hint="Fees, insurance, EIBOR, cashback, alias" open={open} onToggle={() => setOpen(!open)}>
        <Choice
          label="EIBOR after the fixed years"
          value={s.eiborTenorMonths}
          onChange={(v) => set({ eiborTenorMonths: v })}
          options={[
            { value: '1', label: '1 month' },
            { value: '3', label: '3 months' },
            { value: '6', label: '6 months' },
          ]}
        />
        <Choice<ProcessingFeeMode>
          label="Processing fee"
          value={s.processingFeeMode}
          onChange={(v) => set({ processingFeeMode: v })}
          options={[
            { value: 'percent', label: '% of loan' },
            { value: 'custom_flat', label: 'Flat AED' },
            { value: 'waived', label: 'Waived' },
          ]}
        />
        {s.processingFeeMode === 'percent' ? (
          <Pair>
            <NumField label="Processing fee %" testID={`slot-processing-${idx}`} value={s.arrangementFeePct} onChange={(v) => set({ arrangementFeePct: v })} />
            <NumField money label="Minimum AED" value={s.processingFeeMinAed} onChange={(v) => set({ processingFeeMinAed: v })} />
          </Pair>
        ) : null}
        {s.processingFeeMode === 'custom_flat' ? (
          <NumField money label="Processing fee AED" value={s.processingFeeCustomAed} onChange={(v) => set({ processingFeeCustomAed: v })} />
        ) : null}
        {s.processingFeeMode !== 'waived' ? (
          <Choice<ProcessingFeeVatMode>
            label="VAT on the processing fee"
            value={s.processingFeeVatMode}
            onChange={(v) => set({ processingFeeVatMode: v })}
            options={[
              { value: 'add_vat', label: '+5% on top' },
              { value: 'vat_inclusive', label: 'Included' },
              { value: 'no_vat', label: 'No VAT' },
            ]}
          />
        ) : null}
        <Pair>
          <NumField money label="Valuation fee AED" value={s.valuationFeeAed} onChange={(v) => set({ valuationFeeAed: v })} />
          <NumField label="Early settlement %" value={s.earlySettlementPct} onChange={(v) => set({ earlySettlementPct: v })} />
        </Pair>
        <Pair>
          <NumField label="Life insurance % a month" value={s.lifeInsMonthlyPct} onChange={(v) => set({ lifeInsMonthlyPct: v })} />
          <NumField label="Property insurance % a year" value={s.propInsAnnualPct} onChange={(v) => set({ propInsAnnualPct: v })} />
        </Pair>
        <Pair>
          <NumField money label="Cashback AED" testID={`slot-cashback-${idx}`} value={s.cashbackAed} onChange={(v) => set({ cashbackAed: v })} />
          <View style={{ flex: 1, minWidth: 130 }}>
            <Field label="Name when banks are hidden" value={s.blindAlias} onChangeText={(v) => set({ blindAlias: v })} />
          </View>
        </Pair>
        <Button small kind="secondary" title="Put the bank's own terms back" onPress={() => patch({ slots: selectBankForSlot(d, idx, s.bankCode, rates) })} />
      </Fold>

      {picking ? (
        <PickerSheet
          title={`Bank for option ${letter}`}
          items={BANK_ITEMS}
          selected={s.bankCode}
          onClose={() => setPicking(false)}
          onPick={(code) => {
            setPicking(false);
            patch({ slots: selectBankForSlot(d, idx, code, rates) });
          }}
        />
      ) : null}
    </Card>
  );
}

function CustomFeeRow({ fee, onChange, onRemove }: { fee: CustomProposalFeeLine; onChange: (p: Partial<CustomProposalFeeLine>) => void; onRemove: () => void }) {
  const [text, setText] = useState(String(fee.value));
  return (
    <View style={{ gap: space.sm }}>
      <Divider />
      <Pair>
        <View style={{ flex: 1, minWidth: 150 }}>
          <Field label="Fee name" value={fee.label} onChangeText={(label) => onChange({ label })} />
        </View>
        <NumField
          label={fee.mode === 'fixed' ? 'Amount AED' : 'Percent'}
          value={text}
          onChange={(v) => {
            setText(v);
            onChange({ value: Number(v) || 0 });
          }}
        />
      </Pair>
      <Choice<CustomProposalFeeLine['mode']>
        label="Charged as"
        value={fee.mode}
        onChange={(mode) => onChange({ mode })}
        options={[
          { value: 'fixed', label: 'Fixed AED' },
          { value: 'pct_property', label: '% of price' },
          { value: 'pct_loan', label: '% of loan' },
        ]}
      />
      <Row>
        <Txt style={{ flex: 1 }}>Add 5% VAT</Txt>
        <Switch accessibilityLabel={`Add VAT to ${fee.label}`} value={fee.addVat} onValueChange={(addVat) => onChange({ addVat })} trackColor={{ false: '#C9CFCC', true: '#0E6954' }} thumbColor="#ffffff" />
        <Button small kind="ghost" title="Remove" onPress={onRemove} />
      </Row>
    </View>
  );
}

/** DLD, trustee, registration, agency and any extra fee. Eligibility uses the same numbers for its cash figure. */
function ClosingFees({ d, patch }: { d: DeskState; patch: Patch }) {
  const [open, setOpen] = useState(false);
  const setFee = (id: string, p: Partial<CustomProposalFeeLine>) => patch({ customFees: d.customFees.map((f) => (f.id === id ? { ...f, ...p } : f)) });
  const hint =
    d.txType === 'Resale'
      ? 'Resale: DLD transfer and agency fees apply.'
      : d.txType === 'Handover'
        ? 'Handover: the 4% DLD fee was paid at Oqood, so DLD transfer and agency fees are not charged again.'
        : "Refinance: no DLD transfer or agency fee; the current bank's settlement fee is added instead.";
  return (
    <Fold title="DLD and closing fees" hint={hint} open={open} onToggle={() => setOpen(!open)}>
      <Pair>
        <NumField label="DLD transfer %" value={d.dldPct} onChange={(v) => patch({ dldPct: v })} />
        <NumField money label="DLD admin AED" value={d.dldAdminAed} onChange={(v) => patch({ dldAdminAed: v })} />
      </Pair>
      <Pair>
        <NumField label="Mortgage registration %" value={d.mortgageRegPct} onChange={(v) => patch({ mortgageRegPct: v })} />
        <NumField money label="Registration admin AED" value={d.mortgageRegAdminAed} onChange={(v) => patch({ mortgageRegAdminAed: v })} />
      </Pair>
      <Pair>
        <NumField label="Agency fee %" value={d.agencyPct} onChange={(v) => patch({ agencyPct: v })} />
        <NumField money label="Our arrangement fee AED" value={d.mandateFeeAed} onChange={(v) => patch({ mandateFeeAed: v })} />
      </Pair>
      <Row>
        <Txt style={{ flex: 1 }}>Charge the trustee fee</Txt>
        <Switch
          accessibilityLabel="Charge the trustee fee"
          value={d.trusteeFeeOverride.trim() !== '0'}
          onValueChange={(on) => patch({ trusteeFeeOverride: on ? '' : '0' })}
          trackColor={{ false: '#C9CFCC', true: '#0E6954' }}
          thumbColor="#ffffff"
        />
      </Row>
      {d.trusteeFeeOverride.trim() !== '0' ? (
        <NumField
          money
          label="Trustee fee AED"
          placeholder={`${trusteeFeeForValue(Number(d.propertyValue) || 0)} (DLD scale)`}
          value={d.trusteeFeeOverride}
          onChange={(v) => patch({ trusteeFeeOverride: v })}
        />
      ) : null}
      {d.customFees.map((f) => (
        <CustomFeeRow key={f.id} fee={f} onChange={(p) => setFee(f.id, p)} onRemove={() => patch({ customFees: d.customFees.filter((x) => x.id !== f.id) })} />
      ))}
      <Button
        small
        kind="secondary"
        icon="plus"
        title="Add another fee"
        onPress={() => patch({ customFees: [...d.customFees, { id: String(Date.now()), label: 'Developer NOC Fee', mode: 'fixed', value: 1500, addVat: true }] })}
      />
    </Fold>
  );
}

const LABEL_W = 128;
const CELL_W = 138;

/** Every figure side by side. Scrolls sideways when three banks do not fit the phone. */
function Comparison({ p }: { p: DeskProposal }) {
  const t = useTheme();
  const { offers, bestIdx } = p;
  const keys: { key: string; label: string }[] = [];
  offers.forEach((o) =>
    o.result.costLines.forEach((l) => {
      if (!keys.some((k) => k.key === l.key)) keys.push({ key: l.key, label: l.label });
    }),
  );
  const rows: [string, (o: DeskOffer) => string, boolean?][] = [
    ['Loan', (o) => `${aed(o.result.loanAmountAed, false)} (${o.result.input.financePct}%)`],
    ['Fixed rate', (o) => `${o.result.input.fixedRatePct}% for ${Math.round(o.result.input.fixedMonths / 12)} years`],
    ['EMI, fixed years', (o) => aed(o.result.first.emi, false), true],
    ['EMI with insurance', (o) => aed(o.result.first.total, false)],
    ['EMI afterwards', (o) => (o.result.afterFixed ? `${aed(o.result.afterFixed.emi, false)} at ${o.result.input.followOnRatePct}%` : 'Same')],
    ...keys.map(
      (k): [string, (o: DeskOffer) => string] => [
        k.label,
        (o) => {
          const l = o.result.costLines.find((x) => x.key === k.key);
          return l ? aed(l.amountAed, false) : '—';
        },
      ],
    ),
    ['Total upfront cash', (o) => aed(o.result.customerPaysAed, false), true],
    ['Cashback', (o) => aed(o.cashbackAed, false)],
    ['5-year total cost', (o) => aed(o.tco5yAed, false), true],
    ['Interest over the loan', (o) => aed(o.result.totals.interest, false)],
  ];
  return (
    <Card padded={false} style={{ overflow: 'hidden' }}>
      <ScrollView horizontal showsHorizontalScrollIndicator contentContainerStyle={{ flexGrow: 1 }}>
        <View style={{ flex: 1, minWidth: LABEL_W + CELL_W * offers.length }} testID="proposal-table">
          <Row style={{ backgroundColor: t.hero, gap: 0 }}>
            <Txt variant="caption" tone="heroMuted" style={{ width: LABEL_W, padding: space.md }}>
              Compare
            </Txt>
            {offers.map((o) => (
              <Txt key={o.idx} variant="caption" tone="heroText" style={{ flex: 1, minWidth: CELL_W, padding: space.md, fontWeight: '700' }}>
                {o.name}
                {o.idx === bestIdx ? ' ★' : ''}
              </Txt>
            ))}
          </Row>
          {rows.map(([label, cell, strong], i) => (
            <Row key={`${label}-${i}`} style={{ gap: 0, alignItems: 'flex-start', backgroundColor: i % 2 ? t.surfaceAlt : t.surface }}>
              <Txt variant="caption" tone="muted" style={{ width: LABEL_W, paddingHorizontal: space.md, paddingVertical: space.sm }}>
                {label}
              </Txt>
              {offers.map((o) => (
                <Txt
                  key={o.idx}
                  variant="caption"
                  tone={strong ? 'primary' : 'text'}
                  style={{ flex: 1, minWidth: CELL_W, paddingHorizontal: space.md, paddingVertical: space.sm, fontWeight: strong ? '700' : '500' }}
                >
                  {cell(o)}
                </Txt>
              ))}
            </Row>
          ))}
        </View>
      </ScrollView>
    </Card>
  );
}

export function ProposalPanel({ d, p, rates, patch }: { d: DeskState; p: DeskProposal; rates: DeskRates; patch: Patch }) {
  const { plan } = p;
  const count = p.activeSlots.length as 1 | 2 | 3;
  const best = p.offers.find((o) => o.idx === p.bestIdx);
  return (
    <>
      <Card style={{ gap: space.md }}>
        <Choice label="Transaction" value={d.txType} onChange={(txType) => patch({ txType })} options={TRANSACTION_TYPES.map((v) => ({ value: v, label: TX_LABEL[v] ?? v }))} />
        <Choice
          label="Loan quoted to every bank"
          value={d.loanBasis}
          onChange={(loanBasis) => patch({ loanBasis })}
          options={[
            { value: 'eligible', label: 'Eligible loan' },
            { value: 'max_ltv', label: `Max LTV (${plan.capPct}%)` },
            { value: 'custom', label: 'Type an amount' },
          ]}
        />
        {d.loanBasis === 'custom' ? (
          <NumField money label="Loan amount AED" testID="custom-loan" placeholder={String(plan.capLoanAed)} value={d.customLoanAed} onChange={(v) => patch({ customLoanAed: v })} />
        ) : null}
        {isBuyout(d.txType) ? (
          <NumField
            money
            label="Current bank settlement fee AED"
            placeholder={`${Math.round(earlySettlementCapAed(plan.loanAmountAed))} (estimate)`}
            value={d.existingSettlementAed}
            onChange={(v) => patch({ existingSettlementAed: v })}
          />
        ) : null}
        <View>
          <Txt variant="numeral" tone="primary" testID="proposal-loan">
            {aed(plan.loanAmountAed, false)}
          </Txt>
          <Txt variant="caption" tone="muted">
            {plan.financePct}% of {aed(plan.propValue, false)} · {Number(plan.years.toFixed(1))} years{plan.tenureAgeCapped ? ' (limited by age)' : ''} · eligible {aed(plan.eligibleLoanAed, false)}
          </Txt>
          {plan.note ? (
            <Txt variant="caption" tone="warning" style={{ marginTop: 4, fontWeight: '600' }}>
              {plan.note}
            </Txt>
          ) : null}
        </View>
      </Card>

      <Segmented
        value={String(count) as '1' | '2' | '3'}
        onChange={(v) => patch({ slots: setActiveBankCount(d.slots, Number(v) as 1 | 2 | 3) })}
        options={[
          { value: '1', label: '1 bank' },
          { value: '2', label: '2 banks' },
          { value: '3', label: '3 banks' },
        ]}
      />
      {d.slots.map((s, i) => {
        const live = s.enabled ? d.slots.slice(0, i).filter((x) => x.enabled).length : -1;
        const out = p.outcomes[live];
        return (
          <BankColumn
            key={i}
            idx={i}
            d={d}
            rates={rates}
            patch={patch}
            canHide={count > 1}
            offer={p.offers.find((o) => o.idx === live)}
            errors={out && !out.ok ? out.errors : undefined}
          />
        );
      })}

      <ClosingFees d={d} patch={patch} />

      {best && p.offers.length > 1 ? (
        <Card style={{ gap: 4 }}>
          <Badge label="Lowest 5-year cost" tone="success" />
          <Txt variant="h2">{best.name}</Txt>
          <Txt variant="caption" tone="muted">
            {aed(best.tco5yAed, false)} over 5 years · EMI {aed(best.result.first.emi, false)} · upfront cash {aed(best.result.customerPaysAed, false)}
          </Txt>
        </Card>
      ) : null}
      {p.offers.length ? <Comparison p={p} /> : null}
    </>
  );
}
