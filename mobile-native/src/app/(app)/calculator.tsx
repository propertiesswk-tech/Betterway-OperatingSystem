import { router, useLocalSearchParams } from 'expo-router';
import { useDeferredValue, useMemo, useState } from 'react';
import { Alert, Linking, Switch, View } from 'react-native';

import { EligibilityResults, PolicyOverrides, SelfEmployedFields } from '@/components/desk/eligibility-panel';
import { Choice, Fold, NumField, Pair, PickButton, PickerSheet } from '@/components/desk/fields';
import { PreviewStudio } from '@/components/desk/preview-studio';
import { ProposalPanel } from '@/components/desk/proposal-panel';
import { KeyboardScroll } from '@/components/keyboard-scroll';
import { Button, Card, Field, Row, Segmented, success, Txt } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { COMPANY } from '@/lib/config';
import { postAndShare } from '@/lib/files';
import { aed } from '@/lib/format';
import {
  applyLoanProfile,
  buildEligibilityDocument,
  buildProposalDocument,
  buildSlotDefaults,
  calculateDeskProposal,
  defaultDeskState,
  evaluateDesk,
  maskDeskBankNames,
  topBanksToSlots,
  type DeskBankRow,
  type DeskDocument,
  type DeskEibor,
  type DeskLiveBank,
  type DeskState,
  type SlotTuple,
} from '@/lib/shared/desk';
import type { LoanProfile } from '@/lib/shared/proposal-sheet';
import { space, useTheme } from '@/lib/theme';
import { useApi } from '@/lib/use-api';

const num = (s: string) => Number(s.replace(/[^\d.]/g, '')) || 0;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? '';
const RESIDENCIES = ['expat_resident', 'uae_national', 'non_resident'];
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

type Eibor = DeskEibor & { asOfDate?: string; effectiveDate?: string; baseRatePct?: number };
interface LiveRates {
  isLive?: boolean;
  cbuaeBaseRate?: number;
  eibor?: Eibor;
  snapshot?: { eibor: Eibor };
  banks?: DeskLiveBank[];
}

interface Lead {
  id: number;
  lead_no?: string;
  permanent_ref?: string;
  company?: string;
  property_value_aed?: number;
  monthly_income_aed?: number;
}

const NO_BANKS: DeskLiveBank[] = [];
const round = (v: unknown) => (Number(v) > 0 ? String(Math.round(Number(v))) : undefined);

/** The desk as it opens: a case's figures when opened from one, else the same starting figures as the OS. */
function openingState(p: Record<string, string | string[] | undefined>): DeskState {
  const start = defaultDeskState();
  const residency = RESIDENCIES.includes(one(p.residency)) ? (one(p.residency) as DeskState['residency']) : 'expat_resident';
  const selfEmployed = /self_employed/.test(one(p.employment));
  return {
    ...start,
    // Company figures start empty: until they are typed, the monthly income is what counts.
    seTurnover12m: '',
    seNetProfitY1: '',
    seNetProfitY2: '',
    residency,
    employment: selfEmployed ? 'self_employed' : 'salaried',
    loanProfile: selfEmployed ? 'SE_FULL' : 'STL',
    firstProperty: one(p.home) !== 'second',
    clientName: one(p.client),
    permanentRef: one(p.caseCode).toUpperCase(),
    linkedCaseId: /^\d+$/.test(one(p.caseId)) ? Number(one(p.caseId)) : undefined,
    propertyValue: round(num(one(p.price))) ?? start.propertyValue,
    // A case with no income on file shows an empty box, never a sample figure as if it were the client's.
    monthlyIncome: round(num(one(p.income))) ?? (one(p.caseCode) ? '' : start.monthlyIncome),
    tenureYears: num(one(p.years)) > 0 ? String(Math.min(25, num(one(p.years)))) : start.tenureYears,
  };
}

/**
 * Eligibility & Bank Offers on the phone: Eligibility for all banks and the 1 to 3 bank Proposal Studio.
 * One set of client figures feeds both, on the same shared engine as the OS page (src/lib/shared/desk.ts).
 */
export default function MortgageDesk() {
  const t = useTheme();
  const { user, hasPerm } = useAuth();
  const canPropose = hasPerm('mortgage.proposal_generate');
  const canLinkLead = hasPerm(['crm.leads_create_edit', 'crm.leads_view_all']);
  const params = useLocalSearchParams<Record<string, string>>();
  const caseCode = one(params.caseCode);

  const { data: liveRates } = useApi<LiveRates>('/rates/live');
  const eibor = liveRates?.eibor ?? liveRates?.snapshot?.eibor;
  const banks = liveRates?.banks ?? NO_BANKS;
  const rates = useMemo(() => ({ eibor, banks }), [eibor, banks]);

  const [tab, setTab] = useState<'eligibility' | 'proposal'>(one(params.tab) === 'proposal' && canPropose ? 'proposal' : 'eligibility');
  const [d, setD] = useState<DeskState>(() => openingState(params));
  const patch = (p: Partial<DeskState>) => setD((prev) => ({ ...prev, ...p }));

  // Typing stays smooth: results follow a moment behind, and nothing is saved or sent until they have caught up.
  const calc = useDeferredValue(d);
  const settled = calc === d;
  const elig = useMemo(() => evaluateDesk(calc, banks), [calc, banks]);
  const proposal = useMemo(() => (tab === 'proposal' ? calculateDeskProposal(calc, elig.summary, eibor) : null), [tab, calc, elig, eibor]);

  const [clientOpen, setClientOpen] = useState(false);
  const [doc, setDoc] = useState<DeskDocument | null>(null);
  const [saved, setSaved] = useState<{ proposalNo?: string; leadRef?: string | null; signature: string } | null>(null);
  const [busy, setBusy] = useState<'save' | 'excel' | 'ref' | null>(null);
  const [leads, setLeads] = useState<Lead[] | null>(null);
  const advisor = { name: user?.name || COMPANY.name, email: user?.email || '' };
  const savedIsCurrent = Boolean(saved && proposal && saved.signature === proposal.signature);

  const applyLead = (l: Lead) =>
    patch({
      permanentRef: (l.permanent_ref || l.lead_no || '').toUpperCase(),
      linkedLeadId: l.id,
      linkedCaseId: undefined,
      clientName: l.company || d.clientName,
      propertyValue: round(l.property_value_aed) ?? d.propertyValue,
      monthlyIncome: round(l.monthly_income_aed) ?? d.monthlyIncome,
    });

  const openLeads = async () => {
    try {
      const res = await api<{ rows?: Lead[] }>('/api/e/leads?limit=60');
      setLeads(res.rows ?? []);
    } catch (err) {
      Alert.alert('Enquiries did not load', (err as Error).message);
    }
  };

  const loadRef = async (ref: string) => {
    if (ref.trim().length < 4) return;
    setBusy('ref');
    try {
      const res = await api<{ found?: boolean; lead?: Lead; mortgageCase?: { id?: number; client_name?: string; property_value_aed?: number } }>(
        `/permanent-ref/${encodeURIComponent(ref.trim().toUpperCase())}`,
      );
      if (!res.found) {
        Alert.alert('Not found', `Nothing is filed under ${ref.trim().toUpperCase()}.`);
        return;
      }
      patch({
        linkedLeadId: res.lead?.id,
        linkedCaseId: res.mortgageCase?.id,
        clientName: res.lead?.company || res.mortgageCase?.client_name || d.clientName,
        propertyValue: round(res.lead?.property_value_aed) ?? round(res.mortgageCase?.property_value_aed) ?? d.propertyValue,
        monthlyIncome: round(res.lead?.monthly_income_aed) ?? d.monthlyIncome,
      });
      success();
    } catch (err) {
      Alert.alert('Could not open this reference', (err as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const proposeTop = () => {
    const slots = topBanksToSlots(d, elig.rows, rates);
    if (slots) patch({ slots });
    else Alert.alert('No bank can lend yet', 'The proposal opens with the banks already in it. Change the figures, or quote the maximum LTV loan for reference.');
    setTab('proposal');
  };

  // A bank from the list goes to its own column if it has one, else a hidden column, else the third.
  const proposeBank = (row: DeskBankRow) => {
    const own = d.slots.findIndex((s) => s.bankCode === row.proposalCode);
    const hidden = d.slots.findIndex((s) => !s.enabled);
    const at = own >= 0 ? own : hidden >= 0 ? hidden : 2;
    patch({
      slots: d.slots.map((s, i) =>
        i !== at ? s : own >= 0 ? { ...s, enabled: true } : buildSlotDefaults(row.proposalCode, d.loanProfile, s.blindAlias, eibor, banks),
      ) as SlotTuple,
    });
    setTab('proposal');
  };

  const save = async () => {
    if (!proposal) return;
    setBusy('save');
    try {
      const res = await api<{ proposalNo?: string; leadRef?: string | null }>('/api/mortgage-desk/proposal', { body: proposal.payload });
      setSaved({ proposalNo: res.proposalNo, leadRef: res.leadRef, signature: proposal.signature });
      success();
    } catch (err) {
      Alert.alert('The proposal was not saved', (err as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const excel = async () => {
    if (!proposal) return;
    setBusy('excel');
    try {
      await postAndShare('/api/utilities/proposal-excel', proposal.payload, `Betterway-Proposal-${d.permanentRef || 'Client'}.xlsx`, XLSX);
    } catch (err) {
      Alert.alert('The Excel file was not made', (err as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const share = () => {
    const s = elig.summary;
    const text = [
      'Betterway eligibility',
      `${elig.assessment.status === 'not_eligible' ? 'NOT ELIGIBLE' : 'ELIGIBLE'}: ${elig.assessment.headline}`,
      `Property ${aed(s.propertyValueAed, false)}`,
      `Loan ${aed(s.recommendedLoanAed, false)}`,
      `Monthly about ${aed(s.recommendedEmiAed, false)} over ${Number(s.effectiveTenureYears.toFixed(1))} years`,
      `Cash needed at transfer about ${aed(s.handover.totalCashAtHandoverAed, false)}`,
      'Estimate only. Banks confirm in writing.',
    ].join('\n');
    void Linking.openURL(`https://wa.me/?text=${encodeURIComponent(maskDeskBankNames(text, elig.rows, d.blindMode))}`);
  };

  const clientForm = (
    <>
        <Card style={{ gap: space.md }}>
          <Field label={caseCode ? `Client (${caseCode})` : 'Client name'} value={d.clientName} onChangeText={(clientName) => patch({ clientName })} />
          <Row style={{ alignItems: 'flex-end', gap: space.sm }}>
            <View style={{ flex: 1 }}>
              <Field
                label="Reference"
                placeholder="BW-REF-2026-000000"
                autoCapitalize="characters"
                autoCorrect={false}
                value={d.permanentRef}
                onChangeText={(v) => patch({ permanentRef: v.toUpperCase(), linkedLeadId: undefined, linkedCaseId: undefined })}
              />
            </View>
            <Button kind="secondary" title="Fill" loading={busy === 'ref'} disabled={d.permanentRef.trim().length < 4} onPress={() => void loadRef(d.permanentRef)} />
          </Row>
          {canLinkLead ? <PickButton label="Or choose an enquiry" value={d.linkedLeadId ? `${d.permanentRef} · ${d.clientName}` : 'Choose…'} onPress={() => void openLeads()} /> : null}
          <Row>
            <View style={{ flex: 1 }}>
              <Txt variant="bodyStrong">Hide bank names</Txt>
              <Txt variant="caption" tone="muted">
                Shows Bank A, B, C to the client
              </Txt>
            </View>
            <Switch accessibilityLabel="Hide bank names" value={d.blindMode} onValueChange={(blindMode) => patch({ blindMode })} trackColor={{ false: '#C9CFCC', true: '#0E6954' }} thumbColor="#ffffff" />
          </Row>
        </Card>

        <Card style={{ gap: space.md }}>
          <Pair>
            <NumField money label="Property price" testID="desk-price" value={d.propertyValue} onChange={(v) => patch({ propertyValue: v })} />
            <NumField money label="Monthly income" testID="desk-income" value={d.monthlyIncome} onChange={(v) => patch({ monthlyIncome: v })} />
          </Pair>
          <Pair>
            <NumField money label="Existing EMIs" value={d.existingEmis} onChange={(v) => patch({ existingEmis: v })} />
            <NumField money label="Card limits" value={d.creditCardLimits} onChange={(v) => patch({ creditCardLimits: v })} />
          </Pair>
          <Pair>
            <NumField label="Age" value={d.ageYears} onChange={(v) => patch({ ageYears: v })} />
            <NumField label="Years (up to 25)" value={d.tenureYears} onChange={(v) => patch({ tenureYears: v })} />
          </Pair>
          <Choice
            label="Residency"
            value={d.residency}
            onChange={(residency) => patch({ residency })}
            options={[
              { value: 'expat_resident', label: 'Expat resident' },
              { value: 'uae_national', label: 'UAE national' },
              { value: 'non_resident', label: 'Non-resident' },
            ]}
          />
          <Choice<LoanProfile>
            label="Employment and bank profile"
            value={d.loanProfile}
            onChange={(p) => patch(applyLoanProfile(d, p))}
            options={[
              { value: 'STL', label: 'Salary transfer' },
              { value: 'NSTL', label: 'No salary transfer' },
              { value: 'SE_FULL', label: 'Self-employed, full' },
              { value: 'SE_LOW', label: 'Self-employed, low doc' },
              { value: 'NR', label: 'Non-resident' },
            ]}
          />
          {d.employment === 'self_employed' ? <SelfEmployedFields d={d} patch={patch} /> : null}
          <Choice
            label="Property"
            value={d.propertyType}
            onChange={(propertyType) => patch({ propertyType })}
            options={[
              { value: 'READY', label: 'Ready' },
              { value: 'OFF_PLAN', label: 'Off-plan (50% cap)' },
            ]}
          />
          <Choice
            label="Home"
            value={d.firstProperty ? 'first' : 'second'}
            onChange={(v) => patch({ firstProperty: v === 'first' })}
            options={[
              { value: 'first', label: 'First home' },
              { value: 'second', label: 'Second or investment' },
            ]}
          />
          <Choice
            label="Banks"
            value={d.preference}
            onChange={(preference) => patch({ preference })}
            options={[
              { value: 'all', label: 'All' },
              { value: 'islamic', label: 'Islamic only' },
              { value: 'conventional', label: 'Conventional only' },
            ]}
          />
        </Card>
        <PolicyOverrides d={d} patch={patch} active={elig.summary.appliedRules.hasCustomOverrides} />
    </>
  );

  return (
    <>
      <KeyboardScroll style={{ flex: 1, backgroundColor: t.bg }} contentContainerStyle={{ padding: space.xl, gap: space.lg, paddingBottom: 60 }}>
        {canPropose ? (
          <Segmented
            value={tab}
            onChange={setTab}
            options={[
              { value: 'eligibility', label: 'Eligibility' },
              { value: 'proposal', label: 'Proposal studio' },
            ]}
          />
        ) : null}

        <Row style={{ flexWrap: 'wrap', gap: space.sm, justifyContent: 'space-between' }}>
          <Txt variant="caption" tone="muted">
            3M EIBOR {eibor?.threeMonth != null ? `${eibor.threeMonth.toFixed(4)}%` : 'loading'} · 1M {eibor?.oneMonth?.toFixed(3) ?? '—'}% · 6M {eibor?.sixMonth?.toFixed(3) ?? '—'}%
          </Txt>
          <Txt variant="caption" tone="faint">
            {eibor?.effectiveDate || eibor?.asOfDate || ''}
            {liveRates?.isLive ? ' · live' : ''}
          </Txt>
        </Row>

        {tab === 'proposal' ? (
          <Fold
            title={d.clientName || 'Client and property'}
            hint={`Property ${aed(num(d.propertyValue), false)} · income ${aed(num(d.monthlyIncome), false)}/month${d.permanentRef ? ` · ${d.permanentRef}` : ''}${d.blindMode ? ' · bank names hidden' : ''}`}
            open={clientOpen}
            onToggle={() => setClientOpen(!clientOpen)}
          >
            {clientForm}
          </Fold>
        ) : (
          clientForm
        )}

        {tab === 'eligibility' ? (
          <>
            <EligibilityResults d={calc} e={elig} onPropose={canPropose ? proposeBank : undefined} />
            {canPropose ? <Button title="Propose the top 3 banks" icon="arrow" disabled={!settled} onPress={proposeTop} /> : null}
            <Button title="Preview, edit and send" icon="doc" kind="secondary" disabled={!settled} onPress={() => setDoc(buildEligibilityDocument(d, elig, advisor))} />
            <Button title="Share on WhatsApp" icon="chat" kind="secondary" disabled={!settled} onPress={share} />
            <Button
              title="Repayments for this loan"
              icon="calculator"
              kind="secondary"
              disabled={!settled || elig.summary.recommendedLoanAed <= 0}
              onPress={() =>
                router.push({
                  pathname: '/mortgage-calculator',
                  params: {
                    price: String(elig.summary.propertyValueAed),
                    loan: String(elig.summary.recommendedLoanAed),
                    rate: String(elig.summary.recommendedRatePct ?? (one(params.rate) || '3.99')),
                    years: String(elig.summary.effectiveTenureYears),
                    residency: d.residency,
                    home: d.firstProperty ? 'first' : 'second',
                    client: d.clientName,
                    caseCode,
                  },
                })
              }
            />
          </>
        ) : proposal ? (
          <>
            <ProposalPanel d={d} p={proposal} rates={rates} patch={patch} />
            {saved ? (
              <Txt variant="caption" tone={savedIsCurrent ? 'success' : 'warning'} testID="proposal-saved" style={{ fontWeight: '700' }}>
                {savedIsCurrent ? `Saved in the OS as ${saved.proposalNo}` : `Changed since ${saved.proposalNo} was saved. Save again to keep the changes.`}
              </Txt>
            ) : null}
            <Button title="Save proposal" icon="check" loading={busy === 'save'} disabled={!settled || !proposal.offers.length || savedIsCurrent} onPress={() => void save()} />
            <Button
              title="Preview, edit and send"
              icon="doc"
              kind="secondary"
              disabled={!settled || !proposal.offers.length}
              onPress={() => setDoc(buildProposalDocument(d, proposal, advisor, { proposalNo: saved?.proposalNo, leadRef: saved?.leadRef, isCurrent: savedIsCurrent }))}
            />
            <Button title="Excel workbook" icon="download" kind="secondary" loading={busy === 'excel'} disabled={!settled || !proposal.offers.length} onPress={() => void excel()} />
          </>
        ) : null}
        <Txt variant="caption" tone="faint">
          Planning estimate from CBUAE caps, each bank&apos;s rate sheet and DLD fees. Not a bank offer. {COMPANY.name} confirms with the banks in writing.
        </Txt>
      </KeyboardScroll>

      {leads ? (
        <PickerSheet
          title="Choose an enquiry"
          items={leads.map((l) => ({ key: String(l.id), title: l.company || 'Enquiry', subtitle: l.permanent_ref || l.lead_no }))}
          selected={d.linkedLeadId ? String(d.linkedLeadId) : undefined}
          empty="No enquiry matches."
          onClose={() => setLeads(null)}
          onPick={(id) => {
            const l = leads.find((x) => String(x.id) === id);
            if (l) applyLead(l);
            setLeads(null);
          }}
        />
      ) : null}
      {doc ? <PreviewStudio source={doc} onClose={() => setDoc(null)} /> : null}
    </>
  );
}
