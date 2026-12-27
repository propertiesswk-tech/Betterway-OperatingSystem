import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, Field, Row, success, Txt, warn } from '@/components/ui';
import { api } from '@/lib/api';
import { livePlace, sendWithPhone } from '@/lib/check-in';
import { space, useTheme } from '@/lib/theme';
import { KeyboardScroll } from '@/components/keyboard-scroll';

type Report = { report: { calls: number; enquiries: number; casesProgressed: number; summary: string; plan: string } };

export default function DayClose() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const [calls, setCalls] = useState('');
  const [enquiries, setEnquiries] = useState('');
  const [progressed, setProgressed] = useState('');
  const [summary, setSummary] = useState('');
  const [plan, setPlan] = useState('');
  const [busy, setBusy] = useState<'save' | 'out' | null>(null);

  // What was recorded today is filled in. Anything already typed stays; without a connection the form is empty as before.
  useEffect(() => {
    const keep = (v: string) => (old: string) => old || v;
    api<Report>('/daily-report')
      .then(({ report: r }) => {
        setCalls(keep(r.calls ? String(r.calls) : ''));
        setEnquiries(keep(r.enquiries ? String(r.enquiries) : ''));
        setProgressed(keep(r.casesProgressed ? String(r.casesProgressed) : ''));
        setSummary(keep(r.summary));
        setPlan(keep(r.plan));
      })
      .catch(() => {});
  }, []);

  const submit = async (checkout: boolean) => {
    if (!summary.trim()) {
      warn();
      return Alert.alert('Add a summary', 'A short note on what moved today is required.');
    }
    setBusy(checkout ? 'out' : 'save');
    try {
      await api('/attendance/checkin', {
        body: {
          action: 'daily_close',
          callsMade: Number(calls) || 0,
          enquiriesLogged: Number(enquiries) || 0,
          casesProgressed: Number(progressed) || 0,
          summaryToday: summary.trim(),
          planTomorrow: plan.trim(),
        },
      });
      if (checkout) await sendWithPhone('/attendance/checkin', { action: 'checkout', ...(await livePlace().catch(() => ({}))) });
      success();
      router.back();
    } catch (err) {
      warn();
      Alert.alert('Could not submit', (err as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const n = (v: string, set: (s: string) => void, label: string) => (
    <View style={{ flex: 1, minWidth: 92 }}>
      <Field label={label} value={v} onChangeText={(s) => set(s.replace(/\D/g, ''))} keyboardType="number-pad" />
    </View>
  );

  return (
    <KeyboardScroll
      style={{ flex: 1, backgroundColor: t.bg }}
      contentContainerStyle={{ padding: space.xl, paddingTop: space.xxl, paddingBottom: Math.max(insets.bottom, space.xl) + space.xl, gap: space.lg }}
      keyboardShouldPersistTaps="handled">
      <View>
        <Txt variant="title">Daily close</Txt>
        <Txt tone="muted">Filled in from what you did today. Check it and add what is missing.</Txt>
      </View>
      <Row style={{ gap: space.md, flexWrap: 'wrap' }}>
        {n(calls, setCalls, 'Calls')}
        {n(enquiries, setEnquiries, 'New leads')}
        {n(progressed, setProgressed, 'Cases moved')}
      </Row>
      <Field label="What moved today" value={summary} onChangeText={setSummary} multiline maxLength={2000} />
      <Field label="Plan for tomorrow" value={plan} onChangeText={setPlan} multiline maxLength={2000} />
      <Button title="Submit & check out" icon="logout" loading={busy === 'out'} disabled={!!busy} onPress={() => submit(true)} />
      <Button title="Submit only" kind="secondary" loading={busy === 'save'} disabled={!!busy} onPress={() => submit(false)} />
    </KeyboardScroll>
  );
}
