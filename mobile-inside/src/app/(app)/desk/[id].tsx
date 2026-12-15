import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, Linking, ScrollView, View } from 'react-native';

import { Button, Card, Chips, ErrorNote, Field, Header, Loading, Txt } from '@/components/ui';
import { api, apiDelete, apiPatch, apiPost, errorText } from '@/lib/api';
import { telHref } from '@/lib/format';
import { space, useTheme } from '@/lib/theme';
import type { DeskEntry, DeskKind, DeskMeta } from '@/lib/types';
import { useApi } from '@/lib/use-api';

type Form = Record<string, string>;

const TEXT_KEYS = [
  'title',
  'purpose',
  'stage',
  'status',
  'contact_name',
  'contact_phone',
  'contact_email',
  'community',
  'project',
  'bank_name',
  'context',
  'outcome',
  'next_step',
] as const;

const UAE_BANKS = ['ENBD', 'FAB', 'DIB', 'ADCB', 'ADIB', 'Mashreq', 'RAKBANK', 'CBD', 'HSBC', 'SCB'] as const;

const KIND_LABELS: Record<DeskKind, string> = {
  case: 'Mortgage Case',
  bank_login: 'Bank Login',
  valuation: 'Valuation',
  noc: 'NOC / Trustee',
  contact: 'Client / Agent Contact',
};

function toDubaiInput(iso: string | null): string {
  if (!iso) return '';
  const ts = new Date(iso).getTime();
  if (Number.isNaN(ts)) return '';
  return new Date(ts + 4 * 3600_000).toISOString().slice(0, 16).replace('T', ' ');
}

function fromDubaiInput(s: string): string | null | undefined {
  const v = s.trim();
  if (!v) return null;
  const m = /^(\d{4}-\d{2}-\d{2})[ T](\d{1,2}):(\d{2})$/.exec(v);
  if (!m) return undefined;
  const d = new Date(`${m[1]}T${m[2]!.padStart(2, '0')}:${m[3]}:00+04:00`);
  return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
}

export default function DeskEntryScreen() {
  const t = useTheme();
  const { id, kind: kindParam } = useLocalSearchParams<{ id: string; kind?: DeskKind }>();
  const isNew = id === 'new';
  const meta = useApi<DeskMeta>('/api/advisor-desk/meta');
  const [kind, setKind] = useState<DeskKind>(kindParam ?? 'case');
  const [f, setF] = useState<Form>({ status: 'Open', stage: kindParam === 'case' || !kindParam ? '01_ENQUIRY' : '' });
  const [loaded, setLoaded] = useState(isNew);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (isNew) return;
    let active = true;
    api<{ ok: boolean; entries: DeskEntry[] }>('/api/advisor-desk/entries')
      .then(({ entries }) => {
        if (!active) return;
        const row = (entries ?? []).find((e) => String(e.id) === String(id));
        if (!row) {
          setLoadError('This Advisor Desk entry was not found.');
          return;
        }
        setKind(row.kind);
        const next: Form = {};
        for (const k of TEXT_KEYS) next[k] = String(row[k] ?? '');
        next.property_value_aed = row.property_value_aed ? String(row.property_value_aed) : '';
        next.loan_amount_aed = row.loan_amount_aed ? String(row.loan_amount_aed) : '';
        next.scheduled_at = toDubaiInput(row.scheduled_at);
        next.next_step_at = toDubaiInput(row.next_step_at);
        setF(next);
        setLoaded(true);
      })
      .catch((e) => {
        if (active) setLoadError(errorText(e));
      });
    return () => {
      active = false;
    };
  }, [id, isNew]);

  if (loadError) {
    return (
      <View style={{ flex: 1, backgroundColor: t.bg }}>
        <Header title="Advisor Desk" onBack={() => router.back()} />
        <ErrorNote text={loadError} />
      </View>
    );
  }
  if (meta.loading || !loaded) return <Loading />;

  const set = (k: string) => (v: string) => setF((p) => ({ ...p, [k]: v }));
  const val = (k: string) => f[k] ?? '';
  const statuses = meta.data?.statuses ?? ['Open', 'In Progress', 'Pending Bank', 'Completed', 'Cancelled'];
  const stages = meta.data?.stages ?? [];
  const mortgageTypes = meta.data?.mortgageTypes ?? ['Residential Purchase', 'Buyout / Refinance', 'Equity Release', 'Off-Plan Handover'];

  const propValNum = Number(val('property_value_aed').replace(/[, ]/g, '')) || 0;
  const loanAmtNum = Number(val('loan_amount_aed').replace(/[, ]/g, '')) || 0;
  const liveLtv = propValNum > 0 && loanAmtNum > 0 ? ((loanAmtNum / propValNum) * 100).toFixed(1) : null;

  const save = async () => {
    const body: Record<string, unknown> = {};
    for (const k of TEXT_KEYS) if (f[k] !== undefined && (f[k] !== '' || !isNew)) body[k] = f[k];
    if (body.status === '') delete body.status;
    if (body.stage === '' && kind === 'case') delete body.stage;

    for (const numKey of ['property_value_aed', 'loan_amount_aed'] as const) {
      if (f[numKey] === undefined) continue;
      const cleaned = String(f[numKey]).replace(/[, ]/g, '');
      const n = Number(cleaned);
      if (cleaned && !Number.isFinite(n)) return Alert.alert('Check the AED figure', 'Enter a valid number.');
      body[numKey] = cleaned ? n : null;
    }

    for (const dtKey of ['scheduled_at', 'next_step_at'] as const) {
      if (f[dtKey] === undefined) continue;
      const iso = fromDubaiInput(f[dtKey]!);
      if (iso === undefined) return Alert.alert('Check the date', 'Use YYYY-MM-DD HH:MM in Dubai time, e.g. 2026-12-31 14:30.');
      body[dtKey] = iso;
    }

    setBusy(true);
    try {
      if (isNew) await apiPost('/api/advisor-desk/entries', { kind, ...body });
      else await apiPatch(`/api/advisor-desk/entries/${id}`, body);
      router.back();
    } catch (e) {
      Alert.alert('Not saved', errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const remove = () =>
    Alert.alert('Delete this entry?', undefined, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await apiDelete(`/api/advisor-desk/entries/${id}`);
            router.back();
          } catch (e) {
            Alert.alert('Could not delete', errorText(e));
          }
        },
      },
    ]);

  const phoneHref = telHref(val('contact_phone'));

  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <Header
        title={isNew ? `New ${KIND_LABELS[kind]}` : val('title') || KIND_LABELS[kind]}
        subtitle="Betterway Advisor Desk"
        onBack={() => router.back()}
      />
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: space.lg, gap: space.lg, paddingBottom: 60 }}>
        <Card style={{ gap: space.lg }}>
          <Field label="Title (optional)" value={val('title')} onChangeText={set('title')} placeholder="Auto-filled from client, bank & community" />
          <Chips label="Status" options={statuses} value={val('status') || 'Open'} onChange={set('status')} />
          {(kind === 'case' || kind === 'bank_login') && stages.length ? (
            <Chips
              label="Mortgage pipeline stage"
              options={stages.map((s) => `${s.order}. ${s.shortLabel}`)}
              value={(() => {
                const st = stages.find((s) => s.code === (val('stage') || '01_ENQUIRY'));
                return st ? `${st.order}. ${st.shortLabel}` : '';
              })()}
              onChange={(v) => set('stage')(stages.find((s) => `${s.order}. ${s.shortLabel}` === v)?.code ?? '')}
            />
          ) : null}
          <Chips label="Mortgage purpose" options={mortgageTypes} value={val('purpose')} onChange={set('purpose')} />
        </Card>

        <Card style={{ gap: space.lg }}>
          <Field label="Borrower / client name" value={val('contact_name')} onChangeText={set('contact_name')} />
          <Field label="Phone" value={val('contact_phone')} onChangeText={set('contact_phone')} keyboardType="phone-pad" placeholder="+971 5x xxx xxxx" />
          <Field label="Email (optional)" value={val('contact_email')} onChangeText={set('contact_email')} keyboardType="email-address" autoCapitalize="none" />
          <Chips label="Target UAE bank" options={UAE_BANKS} value={val('bank_name')} onChange={set('bank_name')} />
          <Field label="Other bank name (optional)" value={val('bank_name')} onChangeText={set('bank_name')} placeholder="ENBD, FAB, DIB, ADCB…" />
          <Field label="Community" value={val('community')} onChangeText={set('community')} placeholder="Dubai Hills Estate, Marina, JVC…" />
          <Field label="Project / building" value={val('project')} onChangeText={set('project')} />
          <Field label="Property value (AED)" value={val('property_value_aed')} onChangeText={set('property_value_aed')} keyboardType="numeric" />
          <Field label="Loan amount (AED)" value={val('loan_amount_aed')} onChangeText={set('loan_amount_aed')} keyboardType="numeric" />
          {liveLtv ? (
            <Txt variant="small" color={t.brand}>
              Computed LTV: {liveLtv}% (CBUAE resident first-home cap: 80% up to AED 5M / 70% above AED 5M)
            </Txt>
          ) : null}
        </Card>

        <Card style={{ gap: space.lg }}>
          <Field label="Scheduled date & time (Dubai)" value={val('scheduled_at')} onChangeText={set('scheduled_at')} placeholder="2026-12-31 14:30" />
          <Field label="Underwriting context" value={val('context')} onChangeText={set('context')} multiline placeholder="Salary, DBR, employer, bank conditions…" />
          <Field label="Outcome / bank feedback" value={val('outcome')} onChangeText={set('outcome')} multiline />
          <Field label="Next step" value={val('next_step')} onChangeText={set('next_step')} placeholder="Submit FOL, schedule valuation, trustee NOC…" />
          <Field label="Next step on (Dubai)" value={val('next_step_at')} onChangeText={set('next_step_at')} placeholder="2026-12-31 11:00" />
        </Card>

        <Button label={isNew ? 'Save to Advisor Desk' : 'Save changes'} icon="check" loading={busy} onPress={() => void save()} />
        {phoneHref && !isNew ? <Button label="Call client" icon="call" tone="success" onPress={() => void Linking.openURL(phoneHref)} /> : null}
        {!isNew ? <Button label="Delete entry" tone="secondary" onPress={remove} /> : null}
      </ScrollView>
    </View>
  );
}
