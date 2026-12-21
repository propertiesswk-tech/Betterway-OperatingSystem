import { router } from 'expo-router';
import { useEffect } from 'react';
import { Alert, Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';

import { Icon } from '@/components/icon';
import { Button, EmptyState, ErrorBanner, Row, Skeleton, success, Txt, warn } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { actOffice, deleteOffice, syncAlarmNotifications } from '@/lib/office';
import { NOTE_BG, dubaiNowLocal, type NoteKind, type OfficeNote } from '@/lib/shared/office';
import { radius, space, useTheme } from '@/lib/theme';
import { useApi } from '@/lib/use-api';

const GROUPS: { kind: NoteKind; title: string }[] = [
  { kind: 'alarm', title: 'Alarms' },
  { kind: 'alert', title: 'Pop-up alerts' },
  { kind: 'note', title: 'Sticky notes' },
];

/** Sticky notes, alerts and alarms — the same records as the web OS. Alarms also ring as phone notifications. */
export default function OfficeNotes() {
  const t = useTheme();
  const { user } = useAuth();
  const { data, error, loading, refreshing, refresh, reload, mutate } = useApi<{ rows: OfficeNote[] }>('/office/notes', { pollMs: 60_000, areas: ['office'] });
  const rows = data?.rows ?? [];

  useEffect(() => {
    if (data && user) void syncAlarmNotifications(data.rows, user.id).catch(() => {});
  }, [data, user]);

  const replace = (next: OfficeNote) => mutate((p) => p && { rows: p.rows.map((r) => (r.id === next.id ? next : r)) });

  const run = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
      success();
    } catch (err) {
      warn();
      Alert.alert('Could not update', (err as Error).message);
    }
  };

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: t.bg }}
      contentContainerStyle={{ padding: space.xl, gap: space.lg, paddingBottom: 80 }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={t.primary} />}>
      <Button title="New note, alert or alarm" icon="plus" onPress={() => router.push('/office/new-note')} />
      {error ? <ErrorBanner message={error.message} onRetry={reload} /> : null}
      {loading && !data ? <Skeleton height={160} /> : null}

      {GROUPS.map((g) => {
        const list = rows.filter((n) => n.kind === g.kind && !n.done);
        return (
          <View key={g.kind} style={{ gap: space.sm }}>
            <Txt variant="h2">
              {g.title} ({list.length})
            </Txt>
            {list.length === 0 ? <Txt tone="muted">Nothing here.</Txt> : null}
            {list.map((n) => {
              const mine = n.createdBy === user?.id || user?.role === 'OWNER';
              const unseenAlert = n.kind === 'alert' && n.createdBy !== user?.id && !(n.dismissedBy ?? []).includes(user?.id ?? '');
              return (
                <View
                  key={n.id}
                  style={[
                    styles.note,
                    { backgroundColor: NOTE_BG[n.color] ?? NOTE_BG.yellow },
                    unseenAlert && { borderLeftWidth: 5, borderLeftColor: '#dc2626', borderWidth: 1, borderColor: '#f87171' },
                  ]}>
                  {unseenAlert ? (
                    <View style={{ alignSelf: 'flex-start', backgroundColor: '#dc2626', paddingHorizontal: 8, paddingVertical: 2, borderRadius: radius.pill, marginBottom: 2 }}>
                      <Txt style={{ color: '#ffffff', fontSize: 10, fontWeight: '800', letterSpacing: 0.6 }}>NEW ALERT</Txt>
                    </View>
                  ) : null}
                  {n.kind === 'alarm' ? (
                    <Txt variant="label" style={styles.ink}>
                      ⏰ {n.alarmAt.replace('T', ' ')}
                      {n.repeatDaily ? ' · daily' : ''}
                      {!n.repeatDaily && n.alarmAt < dubaiNowLocal() ? ' · passed' : ''}
                    </Txt>
                  ) : null}
                  <Txt variant="bodyStrong" style={styles.ink}>
                    {n.title}
                  </Txt>
                  {n.body ? <Txt style={[styles.ink, { opacity: 0.85 }]}>{n.body}</Txt> : null}
                  <Txt variant="caption" style={[styles.ink, { opacity: 0.65 }]}>
                    {n.createdByName} → {n.audienceName || n.audience}
                  </Txt>
                  <Row style={{ gap: space.sm, marginTop: space.xs, flexWrap: 'wrap' }}>
                    {unseenAlert ? (
                      <Pressable style={[styles.btn, { backgroundColor: '#dc2626' }]} onPress={() => run(async () => replace(await actOffice<OfficeNote>('notes', n.id, 'dismiss')))}>
                        <Txt variant="caption" style={{ color: '#ffffff', fontWeight: '700' }}>
                          Dismiss alert
                        </Txt>
                      </Pressable>
                    ) : null}
                    {mine || n.audience === user?.id ? (
                      <Pressable style={styles.btn} onPress={() => run(async () => replace(await actOffice<OfficeNote>('notes', n.id, 'done')))} accessibilityLabel="Mark done">
                        <Icon name="check" size={14} color="#2b2414" />
                      </Pressable>
                    ) : null}
                    {mine ? (
                      <Pressable
                        style={styles.btn}
                        accessibilityLabel="Delete"
                        onPress={() =>
                          Alert.alert('Delete this note?', n.title, [
                            { text: 'Cancel', style: 'cancel' },
                            {
                              text: 'Delete',
                              style: 'destructive',
                              onPress: () => run(async () => {
                                await deleteOffice('notes', n.id);
                                mutate((p) => p && { rows: p.rows.filter((r) => r.id !== n.id) });
                              }),
                            },
                          ])
                        }>
                        <Icon name="close" size={14} color="#2b2414" />
                      </Pressable>
                    ) : null}
                  </Row>
                </View>
              );
            })}
          </View>
        );
      })}
      {!loading && rows.length === 0 ? <EmptyState icon="note" title="No notes yet" body="Add a sticky note, a pop-up alert for the team, or an alarm." /> : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  note: { borderRadius: radius.lg, padding: space.lg, gap: 4 },
  ink: { color: '#2b2414' },
  btn: { backgroundColor: 'rgba(255,255,255,0.6)', borderRadius: radius.pill, paddingHorizontal: space.md, paddingVertical: 6, alignItems: 'center', justifyContent: 'center' },
});
