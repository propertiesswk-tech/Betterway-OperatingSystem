import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { GiveTo } from '@/components/give-to';
import { KeyboardScroll } from '@/components/keyboard-scroll';
import { Button, Card, Chip, ErrorBanner, Field, Row, SectionHeader, Skeleton, success, Txt, warn } from '@/components/ui';
import { api } from '@/lib/api';
import { startContact } from '@/lib/contact';
import { dayLabel, eventTime, shiftDate, todayDubai } from '@/lib/format';
import { CALL_OUTCOMES, OUTCOME_LABEL } from '@/lib/shared/calling-lists';
import { space, useTheme } from '@/lib/theme';
import { useApi } from '@/lib/use-api';

interface Detail {
  row: { id: number; full_name: string; phone: string; list_name: string; status: string; attempt_count: number; assigned_to: number | null; assigned_to_name: string | null; converted_lead_id: number | null };
  details: { label: string; value: string }[];
  reports: { id: number; by: string; outcome: string; remarks: string; callbackAt: string | null; at: string }[];
}
const DAYS: [string, number][] = [
  ['Today', 0],
  ['Tomorrow', 1],
  ['In 3 days', 3],
  ['In a week', 7],
];
const TIMES = ['10:00', '12:00', '15:00', '18:00', '20:00'];

/** One number: call it, report the result, and see everything reported before. */
export default function CallReportScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  // A new number starts with an empty form.
  return <CallReport key={id} id={id} />;
}

function CallReport({ id }: { id: string }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { listId } = useLocalSearchParams<{ listId?: string }>();
  const one = useApi<Detail>(`/cold-calling/${encodeURIComponent(id)}/reports`, { areas: ['leads'] });
  const [outcome, setOutcome] = useState('');
  const [remarks, setRemarks] = useState('');
  const [day, setDay] = useState('');
  const [time, setTime] = useState('10:00');
  const [busy, setBusy] = useState(false);
  const d = one.data;
  const again = outcome === 'callback' || outcome === 'follow_up';
  const dayOk = /^\d{4}-\d{2}-\d{2}$/.test(day) && !Number.isNaN(Date.parse(day));
  const timeOk = /^([01]\d|2[0-3]):[0-5]\d$/.test(time);

  /** The person said yes: their number becomes a lead, and the lead opens to take it forward. */
  const makeLead = async () => {
    setBusy(true);
    try {
      const r = await api<{ leadId: number }>(`/cold-calling/${encodeURIComponent(id)}/convert`, { body: remarks.trim() ? { particular_remarks: remarks.trim() } : {} });
      success();
      router.replace({ pathname: '/enquiry/[id]', params: { id: String(r.leadId) } });
    } catch (err) {
      warn();
      Alert.alert('Not made a lead', (err as Error).message);
      setBusy(false);
    }
  };

  const save = async (next: boolean) => {
    if (again && (day || outcome === 'callback') && !(dayOk && timeOk)) {
      warn();
      Alert.alert('When to call again?', 'Choose a day and a time.');
      return;
    }
    setBusy(true);
    try {
      await api(`/cold-calling/${encodeURIComponent(id)}/log-call`, { body: { status: outcome, particular_remarks: remarks.trim(), callback_at: again && day ? `${day}T${time}` : null } });
      success();
      if (!next) {
        router.back();
        return;
      }
      const left = await api<{ rows: { id: number }[] }>(`/cold-calling?status=new${listId ? `&listId=${encodeURIComponent(listId)}` : ''}`);
      const following = left.rows.find((r) => String(r.id) !== id);
      if (following) router.replace({ pathname: '/call-sheet/[id]', params: { id: String(following.id), listId: listId ?? '' } });
      else router.back();
    } catch (err) {
      warn();
      Alert.alert('Not saved', (err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardScroll
      style={{ flex: 1, backgroundColor: t.bg }}
      contentContainerStyle={{ padding: space.xl, paddingBottom: Math.max(insets.bottom, space.xl) + space.xxl, gap: space.lg }}
      keyboardShouldPersistTaps="handled">
      {one.error ? <ErrorBanner message={one.error.message} onRetry={one.reload} /> : null}
      {!d ? (
        one.error ? null : <Skeleton height={260} />
      ) : (
        <>
          <View>
            <Txt variant="title">{d.row.full_name}</Txt>
            <Txt tone="muted">{`${d.row.phone} · ${d.row.list_name}`}</Txt>
            <Txt variant="caption" tone="faint">
              {`${OUTCOME_LABEL[d.row.status] ?? d.row.status} · called ${d.row.attempt_count} ${d.row.attempt_count === 1 ? 'time' : 'times'}`}
            </Txt>
          </View>
          <Row style={{ gap: space.sm }}>
            <Button icon="call" title="Call" onPress={() => void startContact(d.row.id, 'call')} />
            <Button kind="secondary" icon="chat" title="WhatsApp" onPress={() => void startContact(d.row.id, 'message')} />
          </Row>
          <Txt variant="caption" tone="faint">
            Use the company line for marketing calls, say your name and Betterway Mortgages first, and stop if the person says no. Calls are allowed from 9 am to 6 pm.
          </Txt>

          <View style={{ gap: space.md }}>
            <SectionHeader title="How did the call go?" />
            <Row style={{ gap: space.sm, flexWrap: 'wrap' }}>
              {CALL_OUTCOMES.map((o) => (
                <Chip key={o.value} label={o.label} selected={outcome === o.value} onPress={() => setOutcome(o.value)} />
              ))}
            </Row>
            {again ? (
              <View style={{ gap: space.sm }}>
                <Txt variant="field">{dayOk ? `Call again: ${dayLabel(day)}, ${time}` : 'Call again on'}</Txt>
                <Row style={{ gap: space.sm, flexWrap: 'wrap' }}>
                  {DAYS.map(([label, n]) => {
                    const value = shiftDate(todayDubai(), n);
                    return <Chip key={label} label={label} selected={day === value} onPress={() => setDay(value)} />;
                  })}
                </Row>
                <Row style={{ gap: space.sm, flexWrap: 'wrap' }}>
                  {TIMES.map((x) => (
                    <Chip key={x} label={x} selected={time === x} onPress={() => setTime(x)} />
                  ))}
                </Row>
                <Field label="Another day (YYYY-MM-DD)" value={day} onChangeText={setDay} keyboardType="numbers-and-punctuation" error={day && !dayOk ? 'Write the date like 2026-12-31' : undefined} />
                <Field label="Another time (HH:MM)" value={time} onChangeText={setTime} keyboardType="numbers-and-punctuation" error={timeOk ? undefined : 'Write the time like 16:30'} />
              </View>
            ) : null}
            <Field label="What was said" value={remarks} onChangeText={setRemarks} multiline maxLength={2000} />
            <Button title="Save and next number" icon="check" loading={busy} disabled={!outcome} onPress={() => void save(true)} />
            <Button title="Save report" kind="secondary" disabled={!outcome || busy} onPress={() => void save(false)} />
          </View>

          <Card style={{ gap: space.md }}>
            {d.row.converted_lead_id ? (
              <Button title="Open the lead" icon="personAdd" kind="gold" onPress={() => router.push({ pathname: '/enquiry/[id]', params: { id: String(d.row.converted_lead_id) } })} />
            ) : (
              <>
                <Button title="Make it a lead" icon="personAdd" kind="gold" loading={busy} onPress={() => void makeLead()} />
                <Txt variant="caption" tone="faint">
                  For someone who wants a mortgage. They get a BW-REF number, and the lead goes to the person who has this number.
                </Txt>
                <GiveTo kind="numbers" id={d.row.id} client={d.row.full_name} holder={d.row.assigned_to} holderName={d.row.assigned_to_name ?? ''} onGiven={() => void one.reload()} />
              </>
            )}
          </Card>

          <View style={{ gap: space.sm }}>
            <SectionHeader title={`Reports (${d.reports.length})`} />
            {d.reports.length ? null : <Txt tone="muted">Nothing has been reported yet.</Txt>}
            {d.reports.map((r) => (
              <View key={r.id} style={{ paddingLeft: space.sm, borderLeftWidth: 2, borderColor: t.border }}>
                <Txt variant="bodyStrong">{OUTCOME_LABEL[r.outcome] ?? r.outcome}</Txt>
                <Txt variant="caption" tone="faint">{`${r.by} · ${eventTime(r.at)}`}</Txt>
                {r.remarks ? <Txt>{r.remarks}</Txt> : null}
                {r.callbackAt ? <Txt variant="caption" tone="muted">{`Call again ${r.callbackAt.slice(0, 16).replace('T', ' ')}`}</Txt> : null}
              </View>
            ))}
          </View>

          {d.details.length ? (
            <Card style={{ gap: space.sm }}>
              <SectionHeader title="From the uploaded file" />
              {d.details.map((x, i) => (
                <View key={i}>
                  <Txt variant="caption" tone="faint">
                    {x.label}
                  </Txt>
                  <Txt selectable>{x.value}</Txt>
                </View>
              ))}
            </Card>
          ) : null}
        </>
      )}
    </KeyboardScroll>
  );
}
