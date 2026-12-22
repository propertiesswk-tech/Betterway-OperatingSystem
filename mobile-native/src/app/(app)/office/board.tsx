import { router } from 'expo-router';
import { useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';

import { Badge, Button, Card, Chip, Divider, EmptyState, ErrorBanner, Row, Skeleton, Txt } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { aed } from '@/lib/format';
import { dubaiToday, type BoardPayload, type BoardTask } from '@/lib/shared/office';
import { radius, space, useTheme } from '@/lib/theme';
import { useApi } from '@/lib/use-api';

const DEPT_BG = ['#fdf3c4', '#d9f0de', '#dbe7fb'];
type Filter = 'open' | 'to-me' | 'by-me' | 'all';

/** Home board: per-department daily tasks, completed and closings for every staff member, and tasks shown from → to. */
export default function OfficeBoard() {
  const t = useTheme();
  const { user } = useAuth();
  const { data, error, loading, refreshing, refresh, reload } = useApi<BoardPayload>('/office/board', { areas: ['tasks', 'day', 'users'], pollMs: 60_000 });
  const [filter, setFilter] = useState<Filter>('open');
  const showMoney = user?.role === 'OWNER' || user?.role === 'OFFICE_ADMIN';

  const tasks = (data?.tasks ?? []).filter((x) =>
    filter === 'to-me' ? x.toId === user?.id : filter === 'by-me' ? x.fromId === user?.id : filter === 'open' ? x.status !== 'Done' : true,
  );

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: t.bg }}
      contentContainerStyle={{ padding: space.xl, gap: space.lg, paddingBottom: 80 }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={t.primary} />}>
      <Txt tone="muted">{data?.date ?? dubaiToday()} · daily tasks, completed &amp; closings</Txt>
      {error ? <ErrorBanner message={error.message} onRetry={reload} /> : null}
      {loading && !data ? <Skeleton height={220} /> : null}

      {(data?.departments ?? []).map((d, i) => (
        <View key={d.key} style={[styles.sticky, { backgroundColor: DEPT_BG[i % DEPT_BG.length] }]}>
          <Txt variant="h2" style={styles.ink}>
            {d.label}
          </Txt>
          <Row style={{ gap: space.sm, marginTop: space.sm }}>
            {[
              ['Daily', d.totals.dailyTasks],
              ['Done', d.totals.completedToday],
              ['Closings', `${d.totals.closingsToday}/${d.totals.closingsMonth}`],
            ].map(([l, v]) => (
              <View key={String(l)} style={styles.stat}>
                <Txt variant="label" style={[styles.ink, { opacity: 0.7 }]}>
                  {String(l)}
                </Txt>
                <Txt variant="numeral" style={styles.ink}>
                  {String(v)}
                </Txt>
              </View>
            ))}
          </Row>
          {d.staff.map((s) => (
            <View key={s.id} style={styles.staffRow}>
              <View style={{ flex: 1, minWidth: 130 }}>
                <Txt variant="bodyStrong" style={styles.ink} numberOfLines={1}>
                  {s.name}
                </Txt>
                <Txt variant="caption" style={[styles.ink, { opacity: 0.7 }]} numberOfLines={1}>
                  {s.designation}
                </Txt>
              </View>
              <Txt variant="caption" style={[styles.ink, { flexShrink: 1 }]}>
                {s.dailyTasks} daily · {s.completedToday} done{s.openOverdue ? ` · ${s.openOverdue} late` : ''}
                {'\n'}
                {s.closingsToday} today · {s.closingsMonth} month{showMoney && s.closingsMonthAmount ? ` · ${aed(s.closingsMonthAmount)}` : ''}
              </Txt>
            </View>
          ))}
          {d.staff.length === 0 ? <Txt style={[styles.ink, { opacity: 0.7 }]}>No staff in this department.</Txt> : null}
        </View>
      ))}

      <Row style={{ justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: space.sm }}>
        <Txt variant="h2">Tasks · from → to</Txt>
        <Button title="Assign" icon="plus" small kind="secondary" onPress={() => router.push('/new-task')} />
      </Row>
      <Row style={{ gap: space.sm, flexWrap: 'wrap' }}>
        {(
          [
            ['open', 'Open'],
            ['to-me', 'To me'],
            ['by-me', 'By me'],
            ['all', 'All'],
          ] as [Filter, string][]
        ).map(([k, l]) => (
          <Chip key={k} label={l} selected={filter === k} onPress={() => setFilter(k)} />
        ))}
      </Row>
      <Card padded={false}>
        {tasks.length === 0 ? (
          <EmptyState icon="tasks" title="No tasks here" />
        ) : (
          tasks.map((x, i) => (
            <View key={x.id}>
              {i ? <Divider inset={space.lg} /> : null}
              <TaskLine x={x} />
            </View>
          ))
        )}
      </Card>
    </ScrollView>
  );
}

function TaskLine({ x }: { x: BoardTask }) {
  const done = x.status === 'Done';
  const late = !done && x.dueDate < dubaiToday();
  return (
    <View style={{ padding: space.lg, gap: 4 }}>
      <Row style={{ justifyContent: 'space-between', gap: space.sm, alignItems: 'flex-start' }}>
        <Txt variant="bodyStrong" style={[{ flex: 1, minWidth: 0 }, done && { textDecorationLine: 'line-through', opacity: 0.6 }]} numberOfLines={2}>
          {x.title}
        </Txt>
        <Badge label={late ? 'Overdue' : done ? 'Done' : x.priority} tone={late ? 'danger' : done ? 'success' : x.priority === 'Critical' || x.priority === 'High' ? 'warning' : 'neutral'} />
      </Row>
      <Txt variant="caption" tone="muted">
        {x.fromName} → {x.toName} · due {x.dueDate}
      </Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  sticky: { borderRadius: radius.lg, padding: space.lg, gap: 2 },
  ink: { color: '#2b2414' },
  stat: { flex: 1, backgroundColor: 'rgba(255,255,255,0.55)', borderRadius: radius.md, padding: space.sm, alignItems: 'center' },
  staffRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm, paddingVertical: space.sm, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(0,0,0,0.12)', marginTop: space.sm },
});
