import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, ScrollView, View } from 'react-native';

import { Button, Chip, ErrorBanner, Field, Skeleton, Txt } from '@/components/ui';
import { api } from '@/lib/api';
import { UAE_BANKS } from '@/lib/shared/banks';
import { MORTGAGE_TYPES, PIPELINE_STAGES } from '@/lib/shared/workflow';
import { space, useTheme } from '@/lib/theme';
import { useApi } from '@/lib/use-api';

import { KIND_LABEL, type AdvisorDeskEntry, type DeskKind } from '../advisor-desk';

interface DeskMeta {
  ok: boolean;
  kinds: { key: DeskKind; label: string }[];
  statuses: string[];
  stages: typeof PIPELINE_STAGES;
  mortgageTypes: readonly string[];
  todayDubai: string;
}

type FormState = Record<string, string>;

const TEXT_FIELDS = [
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

const TOP_BANKS = UAE_BANKS.slice(0, 10).map((b) => b.short);

const toDubaiInput = (iso: string | null) => {
  const ts = iso ? new Date(iso).getTime() : NaN;
  return Number.isNaN(ts) ? '' : new Date(ts + 4 * 3600_000).toISOString().slice(0, 16).replace('T', ' ');
};

function fromDubaiInput(raw: string): string | null | undefined {
  const v = raw.trim();
  if (!v) return null;
  const m = /^(\d{4}-\d{2}-\d{2})[ T](\d{1,2}):(\d{2})$/.exec(v);
  if (!m) return undefined;
  const d = new Date(`${m[1]}T${m[2]!.padStart(2, '0')}:${m[3]}:00+04:00`);
  return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
}

function Pick({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly string[];
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <View style={{ gap: 6 }}>
      <Txt variant="field">{label}</Txt>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        {options.map((o) => (
          <Chip key={o} label={o} selected={value === o} onPress={() => onChange(o)} />
        ))}
      </View>
    </View>
  );
}

export default function DeskEntryScreen() {
  const t = useTheme();
  const { id, kind: kindParam } = useLocalSearchParams<{ id: string; kind?: DeskKind }>();
  const isNew = id === 'new';
  const meta = useApi<DeskMeta>('/api/advisor-desk/meta');
  const [kind, setKind] = useState<DeskKind>(kindParam ?? 'case');
  const [form, setForm] = useState<FormState>({ status: 'Open', stage: kindParam === 'case' || !kindParam ? '01_ENQUIRY' : '' });
  const [loaded, setLoaded] = useState(isNew);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (isNew) return;
    let active = true;
    api<{ entries: AdvisorDeskEntry[] }>('/api/advisor-desk/entries')
      .then(({ entries }) => {
        if (!active) return;
        const row = entries.find((e) => String(e.id) === String(id));
        if (!row) {
          setLoadError('This Advisor Desk entry could not be found.');
          return;
        }
        setLoadError(null);
        setKind(row.kind);
        const next: FormState = {};
        for (const k of TEXT_FIELDS) next[k] = String(row[k] ?? '');
        next.property_value_aed = row.property_value_aed ? String(row.property_value_aed) : '';
        next.loan_amount_aed = row.loan_amount_aed ? String(row.loan_amount_aed) : '';
        next.scheduled_at = toDubaiInput(row.scheduled_at);
        next.next_step_at = toDubaiInput(row.next_step_at);
        setForm(next);
        setLoaded(true);
      })
      .catch((e) => {
        if (active) setLoadError((e as Error).message || 'Could not load Advisor Desk entry.');
      });
    return () => {
      active = false;
    };
  }, [id, isNew, retryCount]);

  const statuses = meta.data?.statuses ?? ['Open', 'In Progress', 'Pending Bank', 'Completed', 'Cancelled'];
  const stages = meta.data?.stages ?? PIPELINE_STAGES;
  const mortgageTypes = meta.data?.mortgageTypes ?? MORTGAGE_TYPES;

  if (loadError) {
    return (
      <View style={{ flex: 1, padding: space.xl, backgroundColor: t.bg }}>
        <ErrorBanner message={loadError} onRetry={() => { setLoadError(null); setRetryCount((c) => c + 1); }} />
      </View>
    );
  }
  if (!loaded) return <Skeleton height={300} style={{ margin: space.xl }} />;

  const val = (k: string) => form[k] ?? '';
  const set = (k: string) => (v: string) => setForm((prev) => ({ ...prev, [k]: v }));

  const propValNum = Number(val('property_value_aed').replace(/[, ]/g, '')) || 0;
  const loanAmtNum = Number(val('loan_amount_aed').replace(/[, ]/g, '')) || 0;
  const liveLtv = propValNum > 0 && loanAmtNum > 0 ? ((loanAmtNum / propValNum) * 100).toFixed(1) : null;

  const stageLabel = (code: string) => {
    const s = stages.find((x) => x.code === code);
    return s ? `${s.order}. ${s.shortLabel}` : '';
  };

  const save = async () => {
    const body: Record<string, unknown> = {};
    for (const k of TEXT_FIELDS) {
      if (form[k] !== undefined && (form[k] !== '' || !isNew)) body[k] = form[k];
    }
    if (body.status === '') delete body.status;
    if (body.stage === '' && kind === 'case') delete body.stage;

    for (const numKey of ['property_value_aed', 'loan_amount_aed'] as const) {
      if (form[numKey] === undefined) continue;
      const cleaned = String(form[numKey]).replace(/[, ]/g, '');
      const n = Number(cleaned);
      if (cleaned && !Number.isFinite(n)) return Alert.alert('Check the amount', 'Enter a valid AED figure.');
      body[numKey] = cleaned ? n : null;
    }

    for (const dtKey of ['scheduled_at', 'next_step_at'] as const) {
      if (form[dtKey] === undefined) continue;
      const iso = fromDubaiInput(form[dtKey]!);
      if (iso === undefined) {
        return Alert.alert('Check the date', 'Use YYYY-MM-DD HH:MM in Dubai time, e.g. 2026-12-31 14:30.');
      }
      body[dtKey] = iso;
    }

    setBusy(true);
    try {
      if (isNew) await api('/api/advisor-desk/entries', { method: 'POST', body: { kind, ...body } });
      else await api(`/api/advisor-desk/entries/${id}`, { method: 'PATCH', body });
      router.back();
    } catch (e) {
      Alert.alert('Not saved', (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const remove = () =>
    Alert.alert('Delete this entry?', 'This removes the entry from your Advisor Desk.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await api(`/api/advisor-desk/entries/${id}`, { method: 'DELETE' });
            router.back();
          } catch (e) {
            Alert.alert('Could not delete', (e as Error).message);
          }
        },
      },
    ]);

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: t.bg }}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ padding: space.xl, gap: space.lg, paddingBottom: 80 }}>
      <Stack.Screen options={{ title: isNew ? `New ${KIND_LABEL[kind]}` : val('title') || KIND_LABEL[kind] }} />

      <Field label="Title (optional)" value={val('title')} onChangeText={set('title')} placeholder="Auto-filled from client, bank & community" />
      <Pick label="Status" options={statuses} value={val('status') || 'Open'} onChange={set('status')} />

      {kind === 'case' || kind === 'bank_login' ? (
        <Pick
          label="Mortgage pipeline stage"
          options={stages.map((s) => `${s.order}. ${s.shortLabel}`)}
          value={stageLabel(val('stage') || '01_ENQUIRY')}
          onChange={(chosen) => {
            const match = stages.find((s) => `${s.order}. ${s.shortLabel}` === chosen);
            if (match) set('stage')(match.code);
          }}
        />
      ) : null}

      <Pick label="Mortgage purpose" options={mortgageTypes} value={val('purpose')} onChange={set('purpose')} />

      <Field label="Borrower / client name" value={val('contact_name')} onChangeText={set('contact_name')} />
      <Field label="Phone" value={val('contact_phone')} onChangeText={set('contact_phone')} keyboardType="phone-pad" placeholder="+971 5x xxx xxxx" />
      <Field label="Email (optional)" value={val('contact_email')} onChangeText={set('contact_email')} keyboardType="email-address" autoCapitalize="none" />

      <Pick label="Target UAE bank" options={TOP_BANKS} value={val('bank_name')} onChange={set('bank_name')} />
      <Field label="Other bank name (optional)" value={val('bank_name')} onChangeText={set('bank_name')} placeholder="e.g. ENBD, FAB, DIB, ADCB, Mashreq" />

      <Field label="Community" value={val('community')} onChangeText={set('community')} placeholder="e.g. Dubai Hills Estate, Marina, JVC" />
      <Field label="Project / building" value={val('project')} onChangeText={set('project')} />

      <Field label="Property value (AED)" value={val('property_value_aed')} onChangeText={set('property_value_aed')} keyboardType="numeric" />
      <Field label="Requested loan (AED)" value={val('loan_amount_aed')} onChangeText={set('loan_amount_aed')} keyboardType="numeric" />
      {liveLtv ? (
        <Txt variant="caption" tone="accent">
          Computed LTV: {liveLtv}% (CBUAE resident first-home cap: 80% up to AED 5M / 70% above AED 5M)
        </Txt>
      ) : null}

      <Field label="Scheduled date & time (Dubai)" value={val('scheduled_at')} onChangeText={set('scheduled_at')} placeholder="2026-12-31 14:30" />
      <Field label="Case context & underwriting notes" value={val('context')} onChangeText={set('context')} multiline placeholder="Salary, DBR, employer, bank conditions…" />
      <Field label="Outcome / bank feedback" value={val('outcome')} onChangeText={set('outcome')} multiline />
      <Field label="Next step" value={val('next_step')} onChangeText={set('next_step')} />
      <Field label="Next step on (Dubai)" value={val('next_step_at')} onChangeText={set('next_step_at')} placeholder="2026-12-31 11:00" />

      <Button title={isNew ? 'Save to Advisor Desk' : 'Save changes'} icon="check" loading={busy} onPress={() => void save()} />
      {!isNew ? <Button title="Delete entry" kind="danger" onPress={remove} /> : null}
    </ScrollView>
  );
}
