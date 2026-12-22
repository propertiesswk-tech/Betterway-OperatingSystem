import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { KeyboardScroll } from '@/components/keyboard-scroll';
import { Button, Chip, Field, Row, success, Txt, warn } from '@/components/ui';
import { api } from '@/lib/api';
import { addDays, dubaiToday, type MyHrDesk } from '@/lib/hr';
import { isIsoDate, LEAVE_TYPES, leaveDays, longDate } from '@/lib/shared/hr-desk';
import { space, useTheme } from '@/lib/theme';
import { useApi } from '@/lib/use-api';

/** A date with one-day and one-week steps, so nobody has to type it. */
function DayPicker({ label, value, min, onChange }: { label: string; value: string; min?: string; onChange: (v: string) => void }) {
  const ok = isIsoDate(value);
  const move = (n: number) => {
    const next = addDays(ok ? value : dubaiToday(), n);
    onChange(min && next < min ? min : next);
  };
  return (
    <View style={{ gap: space.sm }}>
      <Field label={`${label} (YYYY-MM-DD)`} value={value} onChangeText={onChange} autoCapitalize="none" keyboardType="numbers-and-punctuation" error={ok ? undefined : 'Write the date like 2026-12-31'} />
      {ok ? <Txt variant="caption">{`${new Date(`${value}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', timeZone: 'UTC' })}, ${longDate(value)}`}</Txt> : null}
      <Row style={{ gap: space.sm, flexWrap: 'wrap' }}>
        <Chip label="− week" onPress={() => move(-7)} />
        <Chip label="− day" onPress={() => move(-1)} />
        <Chip label="+ day" onPress={() => move(1)} />
        <Chip label="+ week" onPress={() => move(7)} />
      </Row>
    </View>
  );
}

export default function NewLeave() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const me = useApi<MyHrDesk>('/api/hr-desk/me', { areas: ['hr'] }).data;
  const [type, setType] = useState<string>(LEAVE_TYPES[0]);
  const [from, setFrom] = useState(() => addDays(dubaiToday(), 7));
  const [to, setTo] = useState(() => addDays(dubaiToday(), 7));
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const days = isIsoDate(from) && isIsoDate(to) && to >= from ? leaveDays(from, to) : 0;
  const over = type === 'Annual' && me && from.slice(0, 4) === String(me.balance.year) && days > me.balance.left;

  const send = async () => {
    setBusy(true);
    try {
      await api('/api/hr-desk/leave', { body: { type, from, to, reason } });
      success();
      router.back();
    } catch (err) {
      warn();
      Alert.alert('Not sent', (err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardScroll
      style={{ flex: 1, backgroundColor: t.bg }}
      contentContainerStyle={{ padding: space.xl, paddingTop: space.xxl, paddingBottom: Math.max(insets.bottom, space.xl) + space.xl, gap: space.lg }}
      keyboardShouldPersistTaps="handled">
      <Txt variant="title">Leave request</Txt>
      <Txt tone="muted">HR, Office Admin and the owners get a pop-up and can approve it at once.</Txt>
      <Row style={{ gap: space.sm, flexWrap: 'wrap' }}>
        {LEAVE_TYPES.map((x) => (
          <Chip key={x} label={x} selected={x === type} onPress={() => setType(x)} />
        ))}
      </Row>
      <DayPicker
        label="First day"
        value={from}
        onChange={(v) => {
          setFrom(v);
          if (isIsoDate(v) && to < v) setTo(v);
        }}
      />
      <DayPicker label="Last day" value={to} min={from} onChange={setTo} />
      <Txt variant="bodyStrong">{days ? `${days} calendar ${days === 1 ? 'day' : 'days'}` : 'The last day must be on or after the first day'}</Txt>
      {over ? <Txt tone="warning">You have {me.balance.left} annual days left this year. The approver will see that this goes over it.</Txt> : null}
      <Field label="Reason" value={reason} onChangeText={setReason} multiline maxLength={1000} />
      {type === 'Sick' ? <Txt variant="caption" tone="muted">Give the medical certificate to HR within three working days.</Txt> : null}
      <Button title="Send request" icon="send" loading={busy} disabled={!days} onPress={() => void send()} />
      <Button title="Close" kind="ghost" onPress={() => router.back()} />
    </KeyboardScroll>
  );
}
