import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { DayPicker } from '@/components/day-picker';
import { Choice, Facts, Page, useJob } from '@/components/page';
import { Badge, Button, Card, EmptyState, Field, Row, SectionHeader, Txt } from '@/components/ui';
import { api } from '@/lib/api';
import { dayLabel, shiftDate, timeAgo, todayDubai } from '@/lib/format';
import { REPORT_DECISIONS, type ReportDecision } from '@/lib/shared/staff-reports';
import { REPORT_TONE, type StaffReport, type StaffReports } from '@/lib/staff-reports';
import { space } from '@/lib/theme';
import { useApi } from '@/lib/use-api';

export default function StaffReportScreen() {
  const { id = '' } = useLocalSearchParams<{ id: string }>();
  const res = useApi<StaffReports>('/staff-reports', { pollMs: 120_000, areas: ['team'] });
  const r = res.data?.reports.find((x) => String(x.id) === id);
  return (
    <Page title={r ? r.name : 'Report'} subtitle={r ? `${r.concern} · ${r.from === r.to ? dayLabel(r.from) : `${dayLabel(r.from)} to ${dayLabel(r.to)}`} · from ${r.reportedBy}, ${timeAgo(r.at)}` : undefined} feed={res}>
      {r ? <ReportView key={`${r.id}-${r.status}-${r.notes.length}`} r={r} levels={res.data?.warningLevels ?? []} reload={res.reload} /> : null}
      {res.data && !r ? <EmptyState icon="flag" title="Report not found" body="Only the Owners and the manager who sent a report can open it." /> : null}
    </Page>
  );
}

function ReportView({ r, levels, reload }: { r: StaffReport; levels: string[]; reload: () => Promise<void> }) {
  const [busy, run] = useJob();
  const [reply, setReply] = useState('');
  const [decision, setDecision] = useState<ReportDecision | ''>('');
  const [note, setNote] = useState('');
  const [level, setLevel] = useState(levels.find((l) => /first/i.test(l)) ?? levels[0] ?? '');
  const [improvement, setImprovement] = useState('');
  const [review, setReview] = useState(() => shiftDate(todayDubai(), 30));
  const s = r.snapshot.totals;
  const noteLabel =
    decision === 'Ask for more information'
      ? 'Your question'
      : decision === 'Written warning'
        ? 'What happened (printed in the warning)'
        : decision === 'Say well done'
          ? 'Your message to them'
          : 'Note';

  return (
    <>
      <Row style={{ flexWrap: 'wrap', gap: space.sm }}>
        <Badge label={r.status} tone={REPORT_TONE[r.status] ?? 'neutral'} />
        <Button small kind="secondary" title="Open full activity" onPress={() => router.push({ pathname: '/person/[id]', params: { id: String(r.userId) } })} style={{ marginLeft: 'auto' }} />
      </Row>
      <Card>
        <Txt>{r.details}</Txt>
      </Card>
      {s ? (
        <Card>
          <Facts
            items={[
              ['Days in', `${s.daysIn} of ${s.workingDays}`],
              ['Days late', s.daysLate],
              ['Calls', s.calls],
              ['Follow-ups', s.followUps],
              ['Work recorded', s.workLogged],
              ['Plan done', `${s.planDone} of ${s.planned}`],
              ['New leads', s.enquiries],
              ['Tasks finished', s.tasksDone],
            ]}
          />
        </Card>
      ) : null}
      {r.notes.map((x) => (
        <Card key={x.id} style={{ gap: 4 }}>
          <Txt variant="caption" tone="muted">{`${x.author} · ${timeAgo(x.at)}`}</Txt>
          <Txt>{x.body}</Txt>
        </Card>
      ))}
      {r.decision ? (
        <Card style={{ gap: 4 }}>
          <Txt variant="bodyStrong" tone="success">
            {r.decision}
          </Txt>
          <Txt variant="caption" tone="muted">{`${r.decidedBy} · ${timeAgo(r.decidedAt)}`}</Txt>
          {r.decisionNote ? <Txt>{r.decisionNote}</Txt> : null}
        </Card>
      ) : null}

      {r.canReply ? (
        <Card style={{ gap: space.md }}>
          <Field label={r.status === 'More information asked' ? 'Your answer to the Owners' : 'Add something to the report'} value={reply} onChangeText={setReply} multiline maxLength={4000} />
          <Button
            title="Send"
            icon="send"
            loading={busy}
            disabled={reply.trim().length < 2}
            onPress={() => void run(async () => {
              await api(`/staff-reports/${r.id}/notes`, { body: { body: reply } });
              await reload();
            }, 'Not sent')}
          />
        </Card>
      ) : null}

      {r.canDecide ? (
        <View style={{ gap: space.md }}>
          <SectionHeader title="What do you want to do?" />
          <Choice options={(Object.keys(REPORT_DECISIONS) as ReportDecision[]).map((x) => ({ value: x, label: x }))} value={decision as ReportDecision} onChange={setDecision} />
          {decision ? (
            <Card style={{ gap: space.lg }}>
              <Txt variant="caption" tone="muted">
                {REPORT_DECISIONS[decision]}
              </Txt>
              {decision === 'Written warning' ? (
                <>
                  <Choice label="Level" options={levels.map((l) => ({ value: l, label: l }))} value={level} onChange={setLevel} />
                  <Field label="What must change" value={improvement} onChangeText={setImprovement} multiline maxLength={2000} />
                  <DayPicker label="Check again on" value={review} min={todayDubai()} onChange={setReview} />
                </>
              ) : null}
              <Field label={noteLabel} value={note} onChangeText={setNote} multiline maxLength={4000} />
              <Button
                title="Save decision"
                icon="check"
                loading={busy}
                disabled={decision !== 'No action' && note.trim().length < 3}
                onPress={() => void run(async () => {
                  await api(`/staff-reports/${r.id}/decide`, { body: { decision, note, ...(decision === 'Written warning' ? { level, improvement, reviewDate: review } : {}) } });
                  await reload();
                })}
              />
            </Card>
          ) : null}
        </View>
      ) : null}
    </>
  );
}
