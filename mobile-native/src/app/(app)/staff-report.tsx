import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { Choice, Facts, Page, useJob } from '@/components/page';
import { Button, Card, EmptyState, Row, Txt } from '@/components/ui';
import { downloadAndShare } from '@/lib/files';
import { dayLabel, shiftDate, todayDubai } from '@/lib/format';
import { space } from '@/lib/theme';
import { useApi } from '@/lib/use-api';

type Line = {
  userId: number;
  name: string;
  designation: string;
  daysIn: number;
  daysLate: number;
  lateMinutes: number;
  daysMissing: number;
  calls: number;
  followUps: number;
  enquiries: number;
  cases: number;
  tasksDone: number;
  work: number;
  planned: number;
  planDone: number;
  followUpsOverdue: number;
  numbersToCall: number | null;
  nextPlan: number;
};
const SPANS = [
  { value: 'today', label: 'Today' },
  { value: 'yesterday', label: 'Yesterday' },
  { value: 'week', label: 'This week' },
  { value: 'month', label: 'This month' },
] as const;
type Span = (typeof SPANS)[number]['value'];

function spanDates(span: Span): { from: string; to: string } {
  const today = todayDubai();
  if (span === 'today') return { from: today, to: today };
  if (span === 'yesterday') return { from: shiftDate(today, -1), to: shiftDate(today, -1) };
  if (span === 'month') return { from: `${today.slice(0, 8)}01`, to: today };
  // The week starts on Monday.
  return { from: shiftDate(today, -((new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7)), to: today };
}

/** One card per person for the chosen days: attendance, calls, follow-ups, work and plan. */
export default function StaffReportScreen() {
  const [span, setSpan] = useState<Span>('week');
  const { from, to } = spanDates(span);
  const res = useApi<{ from: string; to: string; rows: Line[]; team: boolean }>(`/staff-report?from=${from}&to=${to}`, {
    pollMs: 120_000,
    areas: ['day', 'attendance', 'tasks', 'leads', 'calls'],
  });
  const [busy, run] = useJob();
  const d = res.data;
  return (
    <Page title={d && !d.team ? 'My report' : 'Staff report'} subtitle={from === to ? dayLabel(from) : `${dayLabel(from)} to ${dayLabel(to)}`} feed={res}>
      <Choice scroll options={SPANS} value={span} onChange={setSpan} />
      {d?.rows.map((r) => (
        <Card key={r.userId} style={{ gap: space.sm }} onPress={() => router.push({ pathname: '/person/[id]', params: { id: String(r.userId) } })}>
          <View>
            <Txt variant="bodyStrong">{r.name}</Txt>
            <Txt variant="caption" tone="faint">
              {r.designation}
            </Txt>
          </View>
          <Row style={{ gap: space.lg, alignItems: 'flex-start' }}>
            <View style={{ flex: 1 }}>
              <Facts items={[['Days in', r.daysIn], ['Late', r.daysLate ? `${r.daysLate} (${r.lateMinutes} min)` : 0], ['Not in', r.daysMissing], ['Calls', r.calls], ['Follow-ups', r.followUps], ['New leads', r.enquiries]]} />
            </View>
            <View style={{ flex: 1 }}>
              <Facts items={[['Cases', r.cases], ['Tasks', r.tasksDone], ['Work', r.work], ['Plan', r.planned ? `${r.planDone} of ${r.planned}` : 'None'], ['Still to call', r.numbersToCall ?? 'Not shown'], ['Next plan', r.nextPlan || 'None']]} />
            </View>
          </Row>
          {r.followUpsOverdue ? (
            <Txt variant="caption" tone="danger">{`${r.followUpsOverdue} ${r.followUpsOverdue === 1 ? 'follow-up is' : 'follow-ups are'} past the date`}</Txt>
          ) : null}
        </Card>
      ))}
      {d && !d.rows.length ? <EmptyState icon="team" title="Nobody to show" body="People appear here once they are in your team." /> : null}
      {d?.rows.length ? (
        <Button title="Send as Excel file" icon="download" kind="secondary" loading={busy} onPress={() => void run(() => downloadAndShare(`/staff-report?from=${from}&to=${to}&format=csv`, `staff-report-${from}-to-${to}.csv`, 'text/csv'), 'Could not make the file')} />
      ) : null}
    </Page>
  );
}
