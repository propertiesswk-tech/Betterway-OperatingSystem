import { router } from 'expo-router';
import { useState } from 'react';
import { RefreshControl, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/components/icon';
import { Badge, Card, Chip, EmptyState, ErrorBanner, KpiTile, Row, Skeleton, Txt } from '@/components/ui';
import { dayLabel, shiftDate, todayDubai } from '@/lib/format';
import { itemLine, kindCount, kindMeta, PLAN_STATE_META, reached, WORK_KINDS, type Attendance, type PlanItem } from '@/lib/staff-day';
import { space, useTheme } from '@/lib/theme';
import { useApi } from '@/lib/use-api';

type StaffDay = {
  userId: string;
  name: string;
  designation: string;
  attendance: Attendance;
  work: { total: number; byKind: Record<string, number>; enquiries: number; caseLogins: number; tasksDone: number };
  plan: { total: number; done: number; notDone: number; items: PlanItem[] };
};
type TeamDay = {
  today: string;
  date: string;
  working: boolean;
  staff: StaffDay[];
  totals: { staff: number; checkedIn: number; late: number; planned: number; planDone: number; planMissed: number; planPending: number; workLogged: number };
};

/** For Owners and managers: each person's attendance, work logged and which planned items were not done, for a date. */
export default function TeamDayScreen() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const [date, setDate] = useState('');
  const [onlyGaps, setOnlyGaps] = useState(false);
  const day = useApi<TeamDay>(`/team-day${date ? `?date=${date}` : ''}`, { pollMs: 120_000, areas: ['day', 'attendance'] });
  const d = day.data;
  const today = d?.today ?? todayDubai();
  const dates = Array.from({ length: 14 }, (_, i) => shiftDate(today, -i));
  const past = !!d && d.date < today;
  const working = d?.working ?? true;
  const staff = (d?.staff ?? []).filter((s) => !onlyGaps || s.plan.notDone > 0 || (working && (!s.attendance.checkIn || s.work.total === 0)));

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: t.bg }}
      contentContainerStyle={{ padding: space.xl, paddingBottom: Math.max(insets.bottom, space.xl) + space.xxl, gap: space.lg }}
      refreshControl={<RefreshControl refreshing={day.refreshing} onRefresh={day.refresh} tintColor={t.primary} />}>
      <View>
        <Txt variant="title">Team day</Txt>
        <Txt variant="caption" tone="muted">
          Attendance, daily work and plan against work done
        </Txt>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm }}>
        {dates.map((x, i) => (
          <Chip key={x} label={i === 0 ? 'Today' : i === 1 ? 'Yesterday' : dayLabel(x)} selected={(d?.date ?? today) === x} onPress={() => setDate(i === 0 ? '' : x)} />
        ))}
      </ScrollView>
      {day.error ? <ErrorBanner message={day.error.message} onRetry={day.reload} /> : null}

      {!d ? (
        <View style={{ gap: space.md }}>
          <Skeleton height={120} />
          <Skeleton height={200} />
        </View>
      ) : (
        <>
          <Row style={{ flexWrap: 'wrap', gap: space.md, alignItems: 'stretch' }}>
            <KpiTile icon="clock" label="Checked in" value={`${d.totals.checkedIn}/${d.totals.staff}`} hint={!d.working ? 'Day off' : d.totals.late ? `${d.totals.late} late` : undefined} />
            <KpiTile icon="tasks" label="Work recorded" value={String(d.totals.workLogged)} />
            <KpiTile icon="checkCircle" label="Plan done" value={`${d.totals.planDone}/${d.totals.planned}`} tone={t.success} />
            <KpiTile
              icon="warning"
              label={past ? 'Plan not done' : 'Plan still open'}
              value={String(past ? d.totals.planMissed : d.totals.planPending)}
              tone={past ? t.danger : t.warning}
            />
          </Row>
          <Row style={{ gap: space.sm }}>
            <Chip label="Everyone" selected={!onlyGaps} onPress={() => setOnlyGaps(false)} />
            <Chip label="Only gaps" selected={onlyGaps} onPress={() => setOnlyGaps(true)} />
          </Row>

          {staff.length === 0 ? (
            <EmptyState icon="team" title={onlyGaps ? 'No gaps' : 'No staff'} body={onlyGaps ? 'Everyone checked in, recorded work and finished their plan.' : undefined} />
          ) : (
            staff.map((s) => (
              <Card key={s.userId} onPress={() => router.push({ pathname: '/person/[id]', params: { id: s.userId } })}>
                <Row style={{ justifyContent: 'space-between', gap: space.sm }}>
                  <View style={{ flex: 1 }}>
                    <Txt variant="bodyStrong">{s.name}</Txt>
                    <Txt variant="caption" tone="faint">
                      {s.designation}
                    </Txt>
                  </View>
                  <Icon name="chevron" size={14} color={t.textFaint} />
                </Row>

                <Row style={{ gap: space.sm, flexWrap: 'wrap', marginTop: space.sm }}>
                  {s.attendance.checkIn ? (
                    <Badge label={`In ${s.attendance.checkIn}${s.attendance.checkOut ? ` · Out ${s.attendance.checkOut}` : ''}`} tone="success" />
                  ) : !working && s.attendance.status !== 'Waiting for approval' ? (
                    <Badge label="Day off" tone="neutral" />
                  ) : (
                    <Badge label={s.attendance.status || 'Not checked in'} tone={s.attendance.status === 'Waiting for approval' ? 'warning' : 'danger'} />
                  )}
                  {s.attendance.lateMinutes > 0 ? <Badge label={`Late ${s.attendance.lateMinutes} min`} tone="warning" /> : null}
                  {working || s.attendance.checkIn ? (
                    <Badge label={s.attendance.dailyClose ? 'Daily report sent' : 'No daily report'} tone={s.attendance.dailyClose ? 'info' : 'neutral'} />
                  ) : null}
                </Row>

                <Txt variant="caption" tone="muted" style={{ marginTop: space.sm }}>
                  {s.work.total
                    ? WORK_KINDS.filter((k) => s.work.byKind[k])
                        .map((k) => kindCount(k, s.work.byKind[k]))
                        .join(' · ')
                    : 'No work recorded'}
                  {s.work.enquiries || s.work.caseLogins || s.work.tasksDone
                    ? ` · ${s.work.enquiries} new leads, ${s.work.caseLogins} cases opened, ${s.work.tasksDone} tasks done`
                    : ''}
                </Txt>

                <Row style={{ justifyContent: 'space-between', marginTop: space.sm }}>
                  <Txt variant="caption" tone={s.plan.notDone ? (past ? 'danger' : 'warning') : s.plan.total ? 'success' : 'faint'}>
                    {s.plan.total ? `Plan: ${s.plan.done} of ${s.plan.total} done` : 'No plan made for this day'}
                  </Txt>
                  {s.plan.notDone ? (
                    <Txt variant="caption" tone={past ? 'danger' : 'warning'}>
                      {s.plan.notDone} {past ? 'not done' : 'open'}
                    </Txt>
                  ) : null}
                </Row>
                {s.plan.items.map((p) => (
                  <View key={p.id} style={{ marginTop: 6, paddingLeft: space.sm, borderLeftWidth: 2, borderColor: past ? t.danger : t.warning, gap: 2 }}>
                    <Row style={{ justifyContent: 'space-between', gap: space.sm }}>
                      <Txt variant="caption" style={{ flex: 1 }} numberOfLines={2}>
                        {p.qty ? '' : `${kindMeta(p.kind).one}: `}{[itemLine(p), reached(p)].filter(Boolean).join(' · ')}
                      </Txt>
                      <Badge label={PLAN_STATE_META[p.state].label} tone={PLAN_STATE_META[p.state].tone} />
                    </Row>
                    {p.missReason ? (
                      <Txt variant="caption" tone="muted">
                        Reason given: {p.missReason}
                      </Txt>
                    ) : past ? (
                      <Txt variant="caption" tone="faint">
                        No reason given yet
                      </Txt>
                    ) : null}
                  </View>
                ))}
              </Card>
            ))
          )}
        </>
      )}
    </ScrollView>
  );
}
