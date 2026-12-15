import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, Switch, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, Chip, Field, Row, success, Txt, warn } from '@/components/ui';
import { isSupervisor, useAuth } from '@/lib/auth';
import { saveOffice } from '@/lib/office';
import { NOTE_BG, NOTE_COLORS, dubaiNowLocal, newId, type BoardPayload, type NoteKind, type OfficeNote } from '@/lib/shared/office';
import { space, useTheme } from '@/lib/theme';
import { useApi } from '@/lib/use-api';
import { KeyboardScroll } from '@/components/keyboard-scroll';

const KIND_LABEL: Record<NoteKind, string> = { note: 'Sticky note', alert: 'Pop-up alert', alarm: 'Alarm' };

/** Same composer as the web OS: note / alert / alarm, who sees it, colour, and the alarm time (Dubai). */
export default function NewNote() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const canBroadcast = isSupervisor(user);
  const staff = (useApi<BoardPayload>(canBroadcast ? '/office/board' : null).data?.departments ?? []).flatMap((d) => d.staff);
  const [kind, setKind] = useState<NoteKind>('note');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [color, setColor] = useState<OfficeNote['color']>('yellow');
  const [audience, setAudience] = useState('me');
  const [date, setDate] = useState(dubaiNowLocal().slice(0, 10));
  const [time, setTime] = useState('09:00');
  const [daily, setDaily] = useState(false);
  const [busy, setBusy] = useState(false);

  const audiences = [{ id: 'me', name: 'Only me' }, ...(canBroadcast ? [{ id: 'all', name: 'Whole team' }, ...staff.filter((s) => s.id !== user?.id)] : [])];

  const save = async () => {
    if (!title.trim()) return warn();
    if (kind === 'alarm' && !(/^\d{4}-\d{2}-\d{2}$/.test(date) && /^\d{2}:\d{2}$/.test(time))) {
      warn();
      return Alert.alert('Check the alarm time', 'Use YYYY-MM-DD and HH:MM (24-hour, Dubai time).');
    }
    setBusy(true);
    try {
      const now = new Date().toISOString();
      await saveOffice<OfficeNote>('notes', {
        id: newId('note'),
        kind,
        title: title.trim(),
        body: body.trim(),
        color,
        audience,
        audienceName: audiences.find((a) => a.id === audience)?.name ?? audience,
        alarmAt: kind === 'alarm' ? `${date}T${time}` : '',
        repeatDaily: kind === 'alarm' && daily,
        pinned: false,
        done: false,
        dismissedBy: [],
        extra: {},
        createdBy: '',
        createdByName: '',
        createdAt: now,
        updatedAt: now,
      });
      success();
      router.back();
    } catch (err) {
      warn();
      Alert.alert('Could not save', (err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardScroll
      style={{ flex: 1, backgroundColor: t.bg }}
      contentContainerStyle={{ padding: space.xl, paddingTop: space.xxl, paddingBottom: Math.max(insets.bottom, space.xl) + space.xl, gap: space.lg }}
      keyboardShouldPersistTaps="handled">
      <Txt variant="title">New {KIND_LABEL[kind].toLowerCase()}</Txt>
      <Row style={{ gap: space.sm, flexWrap: 'wrap' }}>
        {(['note', 'alert', 'alarm'] as NoteKind[]).map((k) => (
          <Chip
            key={k}
            label={KIND_LABEL[k]}
            selected={kind === k}
            onPress={() => {
              setKind(k);
              setColor(k === 'alert' ? 'pink' : k === 'alarm' ? 'orange' : color);
            }}
          />
        ))}
      </Row>
      <Field label="Title" value={title} onChangeText={setTitle} maxLength={120} placeholder={kind === 'alarm' ? 'Call ENBD RM about valuation' : 'Submit Form F for Mr. Khan'} />
      <Field label="Details" value={body} onChangeText={setBody} multiline />
      {kind === 'alarm' ? (
        <>
          <Row style={{ gap: space.md, flexWrap: 'wrap' }}>
            <View style={{ flex: 1, minWidth: 135 }}>
              <Field label="Date (YYYY-MM-DD)" value={date} onChangeText={setDate} autoCapitalize="none" />
            </View>
            <View style={{ flex: 1, minWidth: 135 }}>
              <Field label="Time (Dubai, 24h)" value={time} onChangeText={setTime} keyboardType="numbers-and-punctuation" />
            </View>
          </Row>
          <Row style={{ justifyContent: 'space-between', alignItems: 'center' }}>
            <Txt>Repeat every day</Txt>
            <Switch value={daily} onValueChange={setDaily} trackColor={{ false: t.border, true: '#0e6954' }} thumbColor="#ffffff" />
          </Row>
        </>
      ) : null}
      <Txt variant="field">
        Who sees it
      </Txt>
      <Row style={{ gap: space.sm, flexWrap: 'wrap' }}>
        {audiences.map((a) => (
          <Chip key={a.id} label={a.name} selected={audience === a.id} onPress={() => setAudience(a.id)} />
        ))}
      </Row>
      <Txt variant="field">
        Colour
      </Txt>
      <Row style={{ gap: space.sm }}>
        {NOTE_COLORS.map((c) => (
          <Pressable
            key={c}
            accessibilityLabel={c}
            onPress={() => setColor(c)}
            style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: NOTE_BG[c], borderWidth: color === c ? 3 : 1, borderColor: color === c ? t.primary : t.border }}
          />
        ))}
      </Row>
      <Txt variant="caption" tone="muted">
        {kind === 'alert' ? 'Pops up for each person until they dismiss it.' : kind === 'alarm' ? 'Rings as a phone notification at the set time, and pops up in the web OS.' : 'Stays pinned on the home board.'}
      </Txt>
      <Button title={busy ? 'Saving…' : `Add ${KIND_LABEL[kind].toLowerCase()}`} onPress={() => void save()} disabled={busy} />
    </KeyboardScroll>
  );
}
