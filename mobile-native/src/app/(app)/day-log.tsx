import { useState } from 'react';
import { Alert, RefreshControl, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Badge, Button, Card, Chip, EmptyState, Field, Row, success, Txt, warn } from '@/components/ui';
import { KeyboardScroll } from '@/components/keyboard-scroll';
import { api } from '@/lib/api';
import { timeAgo } from '@/lib/format';
import { space, useTheme } from '@/lib/theme';
import { useApi } from '@/lib/use-api';

// Mirrors DAY_LOG_KINDS in the web OS (src/lib/day-log/types.ts).
const KINDS = [
  ['BRIEFING', 'Briefing'],
  ['PRESENTATION', 'Presentation'],
  ['B2B_TIEUP', 'B2B tie-up'],
  ['DOCS_COLLECTED', 'Documents'],
  ['LOGIN', 'Case login'],
  ['VISIT', 'Visit'],
  ['CALL', 'Call'],
  ['NEW_CONTACT', 'New contact'],
] as const;
type Kind = (typeof KINDS)[number][0];

const NEEDS: Record<Kind, Array<'title' | 'contactName' | 'contactPhone' | 'company' | 'caseRef'>> = {
  BRIEFING: ['title'],
  PRESENTATION: ['title', 'company'],
  B2B_TIEUP: ['company', 'contactName', 'contactPhone'],
  DOCS_COLLECTED: ['contactName', 'caseRef'],
  LOGIN: ['contactName', 'caseRef'],
  VISIT: ['title', 'company', 'contactName'],
  CALL: ['contactName', 'contactPhone'],
  NEW_CONTACT: ['contactName', 'contactPhone', 'company'],
};
const LABEL = { title: 'Title', contactName: 'Name', contactPhone: 'Phone number', company: 'Company', caseRef: 'Case or lead reference' } as const;

interface Entry {
  id: string;
  userName: string;
  date: string;
  kind: Kind;
  title: string;
  contactName: string;
  contactPhone: string;
  company: string;
  context: string;
  createdAt: string;
}

export default function DayLog() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const log = useApi<{ entries: Entry[]; team: boolean; today: string }>('/day-log', { areas: ['daylog'], pollMs: 120_000 });
  const [kind, setKind] = useState<Kind>('CALL');
  const [f, setF] = useState({ title: '', contactName: '', contactPhone: '', company: '', caseRef: '', context: '' });
  const [busy, setBusy] = useState(false);

  const save = async () => {
    setBusy(true);
    try {
      await api('/day-log', { body: { kind, ...f } });
      success();
      setF({ title: '', contactName: '', contactPhone: '', company: '', caseRef: '', context: '' });
      await log.reload();
    } catch (err) {
      warn();
      Alert.alert('Could not save', (err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const today = log.data?.today;
  const entries = log.data?.entries ?? [];
  return (
    <KeyboardScroll
      style={{ flex: 1, backgroundColor: t.bg }}
      contentContainerStyle={{ padding: space.xl, paddingBottom: Math.max(insets.bottom, space.xl) + space.xxl, gap: space.xl }}
      keyboardShouldPersistTaps="handled"
      refreshControl={<RefreshControl refreshing={log.refreshing} onRefresh={log.refresh} tintColor={t.primary} />}>
      <Txt variant="title">My day</Txt>
      <Row style={{ gap: space.sm, flexWrap: 'wrap' }}>
        {KINDS.map(([k, l]) => (
          <Chip key={k} label={l} selected={kind === k} onPress={() => setKind(k)} count={entries.filter((e) => e.date === today && e.kind === k).length} />
        ))}
      </Row>
      <View style={{ gap: space.lg }}>
        {NEEDS[kind].map((n) => (
          <Field key={n} label={LABEL[n]} value={f[n]} onChangeText={(v) => setF({ ...f, [n]: v })} keyboardType={n === 'contactPhone' ? 'phone-pad' : 'default'} maxLength={140} />
        ))}
        <Field label="What happened and what is next" value={f.context} onChangeText={(v) => setF({ ...f, context: v })} multiline maxLength={2000} />
        <Button title="Add to today" loading={busy} onPress={save} />
      </View>
      <View style={{ gap: space.md }}>
        <Txt variant="bodyStrong">{log.data?.team ? 'Team log' : 'Logged'}</Txt>
        {entries.length === 0 ? (
          <EmptyState icon="tasks" title="Nothing logged yet" body="Add your first entry above." />
        ) : (
          entries.slice(0, 60).map((e) => (
            <Card key={e.id}>
              <View style={{ gap: 4 }}>
                <Row style={{ justifyContent: 'space-between', gap: 8 }}>
                  <Badge label={KINDS.find((k) => k[0] === e.kind)?.[1] ?? e.kind} tone="info" />
                  <Txt variant="caption" tone="faint">
                    {e.date === today ? timeAgo(e.createdAt) : e.date}
                  </Txt>
                </Row>
                <Txt variant="bodyStrong">{e.title}</Txt>
                {[e.contactName, e.contactPhone, e.company].filter(Boolean).length ? (
                  <Txt variant="caption" tone="muted">
                    {[e.contactName, e.contactPhone, e.company].filter(Boolean).join(' · ')}
                  </Txt>
                ) : null}
                {e.context ? <Txt variant="body">{e.context}</Txt> : null}
                {log.data?.team ? (
                  <Txt variant="caption" tone="faint">
                    {e.userName}
                  </Txt>
                ) : null}
              </View>
            </Card>
          ))
        )}
      </View>
    </KeyboardScroll>
  );
}
