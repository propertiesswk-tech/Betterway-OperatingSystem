import { router } from 'expo-router';
import { useMemo, useState, type ReactNode } from 'react';
import { Alert, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useGivesWork, WhoTakes } from '@/components/give-to';
import { KeyboardScroll } from '@/components/keyboard-scroll';
import { Button, Card, Chip, Field, ProgressBar, Row, success, Txt, warn } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { aed, dayLabel, shiftDate, todayDubai } from '@/lib/format';
import { CARD_LIMIT_FACTOR } from '@/lib/shared/eligibility';
import type { GivePerson } from '@/lib/shared/give-out';
import { space, useTheme } from '@/lib/theme';

// Option lists match the leads record in src/shared/entities/crm.ts.
const SOURCES = [
  'WhatsApp',
  'Inbound Call',
  'Referral',
  'Walk-in',
  'Existing Client',
  'Partner Agency Referral',
  'Developer Referral',
  'Bank RM Referral',
  'betterwaymortgages.ae',
  'Website Calculator',
  'Google Ads',
  'Meta Ads',
  'Instagram',
  'LinkedIn',
  'Cold Call',
  'Other',
];
const REFERRAL_SOURCES = new Set(['Referral', 'Partner Agency Referral', 'Developer Referral', 'Bank RM Referral', 'Existing Client']);
const RESIDENCY = [
  ['expat_resident', 'UAE resident (expat)'],
  ['uae_national', 'UAE national'],
  ['non_resident', 'Non-resident'],
] as const;
const PROFILES = [
  ['salaried', 'Salaried'],
  ['self_employed_full', 'Self-employed'],
  ['self_employed_low_doc', 'Self-employed (low-doc)'],
  ['non_resident_salaried', 'Non-resident salaried'],
  ['non_resident_self_employed', 'Non-resident self-employed'],
] as const;
const MARITAL = ['Single', 'Married', 'Divorced', 'Widowed'];
const AECB = ['Not checked', 'Clean', 'Late payments', 'Bounced cheque', 'Default / write-off'];
const PURPOSES = [
  'Residential Purchase (Ready)',
  'Off-Plan Mortgage',
  'Buyout / Refinance',
  'Equity Release',
  'Handover Finance (SOA)',
  'Commercial Mortgage',
  'Non-Resident Purchase',
  'Islamic Home Finance',
  'Building / Plot Finance',
];
const PROPERTY_STATUS = ['Not yet identified', 'Ready', 'Off-plan', 'Under construction'];
const EMIRATES = ['Dubai', 'Abu Dhabi', 'Sharjah', 'Ajman', 'Ras Al Khaimah', 'Umm Al Quwain', 'Fujairah'];
const PROPERTY_TYPES = ['Apartment', 'Villa', 'Townhouse', 'Plot', 'Commercial'];
const CONSENT = [
  ['Opted in', 'Agreed'],
  ['Opted out', 'Refused'],
  ['Unknown', 'Not asked'],
] as const;

type Form = Record<
  | 'name'
  | 'phone'
  | 'whatsapp'
  | 'email'
  | 'nationality'
  | 'dob'
  | 'marital'
  | 'dependents'
  | 'residency'
  | 'source'
  | 'referredBy'
  | 'referrerPhone'
  | 'partnerRef'
  | 'consent'
  | 'profile'
  | 'employer'
  | 'jobTitle'
  | 'yearsInJob'
  | 'income'
  | 'otherIncome'
  | 'salaryBank'
  | 'personalLoan'
  | 'carLoan'
  | 'mortgageEmi'
  | 'otherEmi'
  | 'cardLimits'
  | 'aecb'
  | 'liabilitiesNotes'
  | 'purpose'
  | 'propertyStatus'
  | 'emirate'
  | 'propertyType'
  | 'community'
  | 'project'
  | 'price'
  | 'loan'
  | 'downPayment'
  | 'tenure'
  | 'firstProperty'
  | 'preferredBanks'
  | 'coName'
  | 'coRelation'
  | 'coIncome'
  | 'coEmi'
  | 'followUp'
  | 'followUpNote'
  | 'notes',
  string
>;

const EMPTY: Form = {
  name: '',
  phone: '',
  whatsapp: '',
  email: '',
  nationality: '',
  dob: '',
  marital: '',
  dependents: '',
  residency: 'expat_resident',
  source: '',
  referredBy: '',
  referrerPhone: '',
  partnerRef: '',
  consent: 'Unknown',
  profile: '',
  employer: '',
  jobTitle: '',
  yearsInJob: '',
  income: '',
  otherIncome: '',
  salaryBank: '',
  personalLoan: '',
  carLoan: '',
  mortgageEmi: '',
  otherEmi: '',
  cardLimits: '',
  aecb: '',
  liabilitiesNotes: '',
  purpose: '',
  propertyStatus: '',
  emirate: 'Dubai',
  propertyType: '',
  community: '',
  project: '',
  price: '',
  loan: '',
  downPayment: '',
  tenure: '25',
  firstProperty: '',
  preferredBanks: '',
  coName: '',
  coRelation: '',
  coIncome: '',
  coEmi: '',
  followUp: '',
  followUpNote: '',
  notes: '',
};

const num = (s: string) => {
  const n = Number(String(s).replace(/[^\d.]/g, ''));
  return Number.isFinite(n) && String(s).trim() !== '' ? n : undefined;
};
const text = (s: string) => (s.trim() ? s.trim() : undefined);
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** The full enquiry file: everything a case needs, so the case login starts complete. */
export default function NewLead() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const [f, setF] = useState<Form>(() => ({ ...EMPTY, followUp: shiftDate(todayDubai(), 1) }));
  const [noLiabilities, setNoLiabilities] = useState(false);
  const [busy, setBusy] = useState(false);
  const [who, setWho] = useState<GivePerson | null>(null);
  const gives = useGivesWork();
  const set = (k: keyof Form) => (v: string) => setF((p) => ({ ...p, [k]: v }));
  const pick = (k: keyof Form, v: string) => setF((p) => ({ ...p, [k]: p[k] === v ? '' : v }));

  const anyLiability = ['personalLoan', 'carLoan', 'mortgageEmi', 'otherEmi', 'cardLimits'].some((k) => num(f[k as keyof Form]) !== undefined);

  // Required to file the enquiry. Each entry: label shown when missing, and whether it is filled.
  const required: [string, boolean][] = [
    ['Client name', f.name.trim().length > 1],
    ['Phone', f.phone.replace(/\D/g, '').length >= 7],
    ['Nationality', !!f.nationality.trim()],
    ['Residency', !!f.residency],
    ['Source', !!f.source],
    ...(REFERRAL_SOURCES.has(f.source) ? ([['Referred by', !!f.referredBy.trim()]] as [string, boolean][]) : []),
    ['Employment', !!f.profile],
    ['Employer / company', !!f.employer.trim()],
    ['Monthly income', (num(f.income) ?? 0) > 0],
    ['Liabilities (or tick "No loans or cards")', noLiabilities || anyLiability],
    ['Credit history (AECB)', !!f.aecb],
    ['Mortgage purpose', !!f.purpose],
    ['Property status', !!f.propertyStatus],
    ['Emirate', !!f.emirate],
    ['Property value or loan amount', (num(f.price) ?? 0) > 0 || (num(f.loan) ?? 0) > 0],
    ['Next follow-up date', DATE_RE.test(f.followUp)],
  ];
  const missing = required.filter(([, ok]) => !ok).map(([label]) => label);
  const filled = required.length - missing.length;

  const dbr = useMemo(() => {
    const income = (num(f.income) ?? 0) + (num(f.otherIncome) ?? 0) + (num(f.coIncome) ?? 0);
    const emis = noLiabilities
      ? num(f.coEmi) ?? 0
      : (num(f.personalLoan) ?? 0) + (num(f.carLoan) ?? 0) + (num(f.mortgageEmi) ?? 0) + (num(f.otherEmi) ?? 0) + (num(f.coEmi) ?? 0);
    const cards = noLiabilities ? 0 : (num(f.cardLimits) ?? 0) * CARD_LIMIT_FACTOR;
    const commitments = emis + cards;
    return {
      income,
      commitments,
      cards,
      pct: income > 0 ? (commitments / income) * 100 : 0,
      room: Math.max(0, income * 0.5 - commitments),
    };
  }, [f, noLiabilities]);

  const save = async () => {
    if (missing.length) {
      warn();
      return Alert.alert('Fill in the form', `Still needed:\n• ${missing.join('\n• ')}`);
    }
    if (f.dob && !DATE_RE.test(f.dob)) {
      warn();
      return Alert.alert('Date of birth', 'Write it as YYYY-MM-DD, for example 1988-04-23.');
    }
    setBusy(true);
    const zero = (s: string) => (noLiabilities ? 0 : num(s));
    try {
      await api('/api/e/leads', {
        method: 'POST',
        body: {
          company: f.name.trim(),
          contact_name: text(f.coName) ?? f.name.trim(),
          phone: f.phone.trim(),
          whatsapp: text(f.whatsapp),
          email: text(f.email),
          nationality: text(f.nationality),
          date_of_birth: text(f.dob),
          marital_status: text(f.marital),
          dependents: num(f.dependents),
          residency: f.residency,
          source: f.source,
          referred_by: text(f.referredBy),
          referrer_phone: text(f.referrerPhone),
          partner_ref: text(f.partnerRef),
          marketing_consent: f.consent,
          owner_id: who?.id ?? (user?.id ? Number(user.id) : undefined),
          employment_type: f.profile,
          employer_name: text(f.employer),
          job_title: text(f.jobTitle),
          years_in_job: num(f.yearsInJob),
          monthly_income_aed: num(f.income),
          other_income_aed: num(f.otherIncome),
          salary_bank: text(f.salaryBank),
          personal_loan_emi_aed: zero(f.personalLoan),
          car_loan_emi_aed: zero(f.carLoan),
          existing_mortgage_emi_aed: zero(f.mortgageEmi),
          other_emi_aed: zero(f.otherEmi),
          credit_card_limits_aed: zero(f.cardLimits),
          aecb_status: f.aecb,
          liabilities_notes: text(f.liabilitiesNotes) ?? (noLiabilities ? 'No loans or credit cards' : undefined),
          interest: f.purpose,
          property_status: f.propertyStatus,
          emirate: f.emirate,
          property_type: text(f.propertyType),
          target_community: text(f.community),
          project_building: text(f.project),
          property_value_aed: num(f.price),
          est_value: num(f.loan),
          down_payment_aed: num(f.downPayment),
          tenure_years: num(f.tenure),
          first_property: text(f.firstProperty),
          preferred_banks: text(f.preferredBanks),
          co_borrower_relation: text(f.coRelation),
          co_borrower_income_aed: num(f.coIncome),
          co_borrower_emi_aed: num(f.coEmi),
          next_follow_up: f.followUp,
          next_follow_up_note: text(f.followUpNote),
          notes: text(f.notes),
        },
      });
      success();
      router.back();
    } catch (err) {
      warn();
      Alert.alert('Could not save the lead', (err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const half = { flex: 1, minWidth: 140 } as const;
  const chips = (k: keyof Form, options: readonly (string | readonly [string, string])[], allowClear = true) => (
    <Row style={{ gap: space.sm, flexWrap: 'wrap' }}>
      {options.map((o) => {
        const [value, label] = typeof o === 'string' ? [o, o] : o;
        return (
          <Chip
            key={value}
            label={label}
            selected={f[k] === value}
            onPress={() => (allowClear ? pick(k, value) : set(k)(value))}
          />
        );
      })}
    </Row>
  );
  const group = (label: string, body: ReactNode) => (
    <View style={{ gap: space.sm }}>
      <Txt variant="field">{label}</Txt>
      {body}
    </View>
  );
  const today = todayDubai();
  const followOptions: [string, string][] = [
    ['Today', today],
    ['Tomorrow', shiftDate(today, 1)],
    ['In 2 days', shiftDate(today, 2)],
    ['In 3 days', shiftDate(today, 3)],
    ['Next week', shiftDate(today, 7)],
  ];

  return (
    <KeyboardScroll
      style={{ flex: 1, backgroundColor: t.bg }}
      contentContainerStyle={{ padding: space.xl, paddingTop: space.xxl, paddingBottom: Math.max(insets.bottom, space.xl) + space.xl, gap: space.lg }}
      keyboardShouldPersistTaps="handled">
      <View style={{ gap: space.xs }}>
        <Txt variant="title">Add a lead</Txt>
        <Txt variant="caption" tone="muted">
          Fill in everything the case needs. Only the person who takes it forward, HR and the managers see it.
        </Txt>
      </View>
      <Card>
        <Row style={{ justifyContent: 'space-between' }}>
          <Txt variant="bodyStrong">
            {filled} of {required.length} required
          </Txt>
          <Txt variant="caption" tone={missing.length ? 'warning' : 'success'}>
            {missing.length ? `${missing.length} to go` : 'Ready to file'}
          </Txt>
        </Row>
        <View style={{ marginTop: space.sm }}>
          <ProgressBar value={filled / required.length} color={missing.length ? t.warning : t.success} />
        </View>
      </Card>

      <Section title="1. Client details" />
      <Field label="Client name *" value={f.name} onChangeText={set('name')} textContentType="name" maxLength={160} />
      <Field
        label="Phone *"
        value={f.phone}
        onChangeText={set('phone')}
        keyboardType="phone-pad"
        placeholder="+971 5x xxx xxxx"
        textContentType="telephoneNumber"
        maxLength={40}
      />
      <Row style={{ gap: space.md, flexWrap: 'wrap' }}>
        <View style={half}>
          <Field label="WhatsApp (if different)" value={f.whatsapp} onChangeText={set('whatsapp')} keyboardType="phone-pad" maxLength={40} />
        </View>
        <View style={half}>
          <Field label="Email" value={f.email} onChangeText={set('email')} keyboardType="email-address" autoCapitalize="none" maxLength={160} />
        </View>
      </Row>
      <Row style={{ gap: space.md, flexWrap: 'wrap' }}>
        <View style={half}>
          <Field label="Nationality *" value={f.nationality} onChangeText={set('nationality')} maxLength={60} />
        </View>
        <View style={half}>
          <Field label="Date of birth" value={f.dob} onChangeText={set('dob')} placeholder="YYYY-MM-DD" keyboardType="numbers-and-punctuation" maxLength={10} />
        </View>
      </Row>
      {group('Residency *', chips('residency', RESIDENCY, false))}
      {group('Marital status', chips('marital', MARITAL))}
      <Field label="Dependents" value={f.dependents} onChangeText={set('dependents')} keyboardType="number-pad" maxLength={2} />

      <Section title="2. Source" />
      {group('Where did the client come from? *', chips('source', SOURCES))}
      {REFERRAL_SOURCES.has(f.source) ? (
        <Row style={{ gap: space.md, flexWrap: 'wrap' }}>
          <View style={half}>
            <Field label="Referred by *" value={f.referredBy} onChangeText={set('referredBy')} placeholder="Agent, bank RM or person" maxLength={140} />
          </View>
          <View style={half}>
            <Field label="Referrer phone" value={f.referrerPhone} onChangeText={set('referrerPhone')} keyboardType="phone-pad" maxLength={40} />
          </View>
        </Row>
      ) : null}
      <Field label="Partner referral code" value={f.partnerRef} onChangeText={set('partnerRef')} autoCapitalize="characters" maxLength={40} />
      {group('Marketing messages (PDPL consent)', chips('consent', CONSENT, false))}

      <Section title="3. Employment & income" />
      {group('Employment *', chips('profile', PROFILES))}
      <Row style={{ gap: space.md, flexWrap: 'wrap' }}>
        <View style={half}>
          <Field label="Employer / company *" value={f.employer} onChangeText={set('employer')} maxLength={140} />
        </View>
        <View style={half}>
          <Field label="Job title" value={f.jobTitle} onChangeText={set('jobTitle')} maxLength={100} />
        </View>
      </Row>
      <Row style={{ gap: space.md, flexWrap: 'wrap' }}>
        <View style={half}>
          <Field label="Monthly income (AED) *" value={f.income} onChangeText={set('income')} keyboardType="number-pad" />
        </View>
        <View style={half}>
          <Field label="Other monthly income (AED)" value={f.otherIncome} onChangeText={set('otherIncome')} keyboardType="number-pad" />
        </View>
      </Row>
      <Row style={{ gap: space.md, flexWrap: 'wrap' }}>
        <View style={half}>
          <Field label="Years in job / business" value={f.yearsInJob} onChangeText={set('yearsInJob')} keyboardType="decimal-pad" maxLength={4} />
        </View>
        <View style={half}>
          <Field label="Salary account bank" value={f.salaryBank} onChangeText={set('salaryBank')} maxLength={80} />
        </View>
      </Row>

      <Section title="4. Liabilities" />
      <Row style={{ gap: space.sm, flexWrap: 'wrap' }}>
        <Chip label="No loans or credit cards" selected={noLiabilities} onPress={() => setNoLiabilities((v) => !v)} />
      </Row>
      {!noLiabilities ? (
        <>
          <Row style={{ gap: space.md, flexWrap: 'wrap' }}>
            <View style={half}>
              <Field label="Personal loan EMI / month" value={f.personalLoan} onChangeText={set('personalLoan')} keyboardType="number-pad" />
            </View>
            <View style={half}>
              <Field label="Car loan EMI / month" value={f.carLoan} onChangeText={set('carLoan')} keyboardType="number-pad" />
            </View>
          </Row>
          <Row style={{ gap: space.md, flexWrap: 'wrap' }}>
            <View style={half}>
              <Field label="Existing mortgage EMI / month" value={f.mortgageEmi} onChangeText={set('mortgageEmi')} keyboardType="number-pad" />
            </View>
            <View style={half}>
              <Field label="Other EMIs / month" value={f.otherEmi} onChangeText={set('otherEmi')} keyboardType="number-pad" />
            </View>
          </Row>
          <Field label="Total credit card limits (AED)" value={f.cardLimits} onChangeText={set('cardLimits')} keyboardType="number-pad" />
        </>
      ) : null}
      {group('Credit history (AECB) *', chips('aecb', AECB))}
      <Field label="Liabilities notes" value={f.liabilitiesNotes} onChangeText={set('liabilitiesNotes')} multiline maxLength={2000} />
      {dbr.income > 0 ? (
        <Card>
          <Txt variant="bodyStrong">
            Commitments {aed(dbr.commitments, false)} / month · {dbr.pct.toFixed(0)}% of income
          </Txt>
          <Txt variant="caption" tone="muted">
            {dbr.cards > 0 ? `Includes cards at ${(CARD_LIMIT_FACTOR * 100).toFixed(0)}% of limits (${aed(dbr.cards, false)}). ` : ''}
            Room for a new mortgage payment under the 50% CBUAE cap: {aed(dbr.room, false)} / month.
          </Txt>
        </Card>
      ) : null}

      <Section title="5. Property & requirement" />
      {group('Mortgage purpose *', chips('purpose', PURPOSES))}
      {group('Property status *', chips('propertyStatus', PROPERTY_STATUS))}
      {group('Emirate *', chips('emirate', EMIRATES, false))}
      {group('Property type', chips('propertyType', PROPERTY_TYPES))}
      <Row style={{ gap: space.md, flexWrap: 'wrap' }}>
        <View style={half}>
          <Field label="Community / area" value={f.community} onChangeText={set('community')} maxLength={120} />
        </View>
        <View style={half}>
          <Field label="Project / building" value={f.project} onChangeText={set('project')} maxLength={120} />
        </View>
      </Row>
      <Row style={{ gap: space.md, flexWrap: 'wrap' }}>
        <View style={half}>
          <Field label="Property value (AED)" value={f.price} onChangeText={set('price')} keyboardType="number-pad" />
        </View>
        <View style={half}>
          <Field label="Loan amount wanted (AED)" value={f.loan} onChangeText={set('loan')} keyboardType="number-pad" />
        </View>
      </Row>
      <Row style={{ gap: space.md, flexWrap: 'wrap' }}>
        <View style={half}>
          <Field label="Down payment available (AED)" value={f.downPayment} onChangeText={set('downPayment')} keyboardType="number-pad" />
        </View>
        <View style={half}>
          <Field label="Tenure (years, max 25)" value={f.tenure} onChangeText={set('tenure')} keyboardType="number-pad" maxLength={2} />
        </View>
      </Row>
      {group('First property in the UAE', chips('firstProperty', ['Yes', 'No']))}
      <Field label="Preferred banks" value={f.preferredBanks} onChangeText={set('preferredBanks')} maxLength={160} />

      <Section title="6. Co-borrower (if any)" />
      <Row style={{ gap: space.md, flexWrap: 'wrap' }}>
        <View style={half}>
          <Field label="Co-borrower name" value={f.coName} onChangeText={set('coName')} maxLength={140} />
        </View>
        <View style={half}>
          <Field label="Relation" value={f.coRelation} onChangeText={set('coRelation')} placeholder="Spouse, sibling…" maxLength={60} />
        </View>
      </Row>
      <Row style={{ gap: space.md, flexWrap: 'wrap' }}>
        <View style={half}>
          <Field label="Co-borrower income / month" value={f.coIncome} onChangeText={set('coIncome')} keyboardType="number-pad" />
        </View>
        <View style={half}>
          <Field label="Co-borrower EMIs / month" value={f.coEmi} onChangeText={set('coEmi')} keyboardType="number-pad" />
        </View>
      </Row>

      <Section title="7. Follow-up" />
      {gives ? <WhoTakes label="Who takes it forward" name={who?.name ?? `${user?.name ?? 'Me'} (me)`} value={who?.id ?? (Number(user?.id) || null)} onChange={setWho} /> : null}
      {group(
        `Next follow-up *${f.followUp ? ` · ${dayLabel(f.followUp)}` : ''}`,
        <Row style={{ gap: space.sm, flexWrap: 'wrap' }}>
          {followOptions.map(([label, value]) => (
            <Chip key={label} label={label} selected={f.followUp === value} onPress={() => set('followUp')(value)} />
          ))}
        </Row>,
      )}
      <Field label="Follow-up purpose" value={f.followUpNote} onChangeText={set('followUpNote')} placeholder="e.g. Collect salary certificate" maxLength={200} />
      <Field label="Notes" value={f.notes} onChangeText={set('notes')} multiline maxLength={4000} />

      <Button title={missing.length ? `Save the lead (${missing.length} still needed)` : 'Save the lead'} loading={busy} onPress={save} />
      <Txt variant="caption" tone="faint" style={{ textAlign: 'center' }}>
        Saved to the CRM with consent tracking. Phone numbers stay masked for non-owners.
      </Txt>
    </KeyboardScroll>
  );
}

function Section({ title }: { title: string }) {
  return (
    <Txt variant="h2" style={{ marginTop: space.sm }}>
      {title}
    </Txt>
  );
}
