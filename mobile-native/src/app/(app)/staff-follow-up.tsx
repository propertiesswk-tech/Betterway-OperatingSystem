import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { AskForm, FOLLOW_UP_AREAS, QuestionCards } from '@/components/follow-up';
import { Choice, Facts, Page } from '@/components/page';
import { Badge, Button, Card, EmptyState, ErrorBanner, Row, SectionHeader, Txt } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { timeAgo } from '@/lib/format';
import type { FollowUpPerson, StaffQuestion } from '@/lib/shared/staff-follow-up';
import { space } from '@/lib/theme';
import { useApi } from '@/lib/use-api';

type Only = 'all' | 'late' | 'out';

/**
 * Follow up staff: each person's open cases, leads and tasks with what is late, and the answers you wait for.
 * Someone who leads nobody sees the questions asked to them.
 */
export default function StaffFollowUpScreen() {
  const { user } = useAuth();
  const [only, setOnly] = useState<Only>('all');
  const [asking, setAsking] = useState<number | null>(null);
  const lists = useApi<{ toMe: StaffQuestion[]; byMe: StaffQuestion[] }>('/staff-questions', { pollMs: 120_000, areas: ['team'] });
  const board = useApi<{ today: string; people: FollowUpPerson[] }>('/team/follow-up', { pollMs: 120_000, areas: FOLLOW_UP_AREAS });
  // Someone who leads nobody may not open the list of people; their questions are still here.
  const leads = !!board.data;
  const people = board.data?.people ?? [];
  const late = people.filter((p) => p.late > 0);
  const out = people.filter((p) => !p.checkIn);
  const rows = only === 'late' ? late : only === 'out' ? out : people;
  const toMe = lists.data?.toMe ?? [];
  const byMe = lists.data?.byMe ?? [];
  const n = (all: number, bad: number, word = 'late') => (bad ? `${all} (${bad} ${word})` : all);

  return (
    <Page title={leads ? 'Follow up staff' : 'Questions to me'} subtitle={leads ? 'Who has the most late work stands first' : 'Write your answer. The person who asked gets it at once.'} feed={lists}>
      {toMe.length ? (
        <View>
          {leads ? <SectionHeader title="Questions to you" /> : null}
          <QuestionCards rows={toMe} side="to" />
        </View>
      ) : null}
      {lists.data && !toMe.length && !leads && board.error ? <EmptyState icon="checkCircle" title="No questions for you" body="When someone asks you for an update, it stands here until you answer." /> : null}
      {board.error && user?.isOwner ? <ErrorBanner message={board.error.message} onRetry={() => void board.reload()} /> : null}

      {leads ? (
        <>
          <Choice
            scroll
            options={[
              { value: 'all', label: 'Everyone', count: people.length },
              { value: 'late', label: 'With late work', count: late.length },
              { value: 'out', label: 'Not in today', count: out.length },
            ]}
            value={only}
            onChange={setOnly}
          />
          {rows.map((p) => (
            <Card key={p.id} style={{ gap: space.sm }} onPress={() => router.push({ pathname: '/person/[id]', params: { id: String(p.id) } })}>
              <Row style={{ justifyContent: 'space-between', gap: space.sm, alignItems: 'flex-start' }}>
                <View style={{ flex: 1 }}>
                  <Txt variant="bodyStrong">{p.name}</Txt>
                  <Txt variant="caption" tone="faint">
                    {p.designation}
                  </Txt>
                </View>
                <Badge label={p.checkIn ? `In ${p.checkIn}` : p.dayStatus || 'Not in yet'} tone={p.checkIn ? 'success' : /leave|off|remote|field/i.test(p.dayStatus) ? 'neutral' : 'warning'} />
              </Row>
              <Facts
                items={[
                  ['Mortgage cases', n(p.cases, p.casesLate)],
                  ['Leads', n(p.leads, p.followUpsOverdue, 'to follow up')],
                  ['Tasks', n(p.tasks, p.tasksOverdue)],
                  ['Numbers still to call', p.numbersToCall ?? 'Not shown'],
                  ['Plan today', p.planToday ? `${p.planDone} of ${p.planToday} done` : 'No plan'],
                  ['Last work', p.lastWorkAt ? timeAgo(p.lastWorkAt) : 'Nothing yet'],
                ]}
              />
              {asking === p.id ? (
                <AskForm person={p} onClose={() => setAsking(null)} onSent={() => void lists.reload()} />
              ) : (
                <Row style={{ gap: space.sm, justifyContent: 'space-between' }}>
                  <Button small kind="secondary" title="Ask for an update" onPress={() => setAsking(p.id)} />
                  {p.waitingAnswers ? <Badge label={p.waitingAnswers === 1 ? '1 open question' : `${p.waitingAnswers} open questions`} tone="gold" /> : null}
                </Row>
              )}
            </Card>
          ))}
          {!rows.length ? <EmptyState icon="team" title={only === 'late' ? 'Nobody has late work' : only === 'out' ? 'Everyone is in' : 'Nobody to follow up yet'} body="People show here once they are in your team." /> : null}
          {byMe.length ? (
            <View>
              <SectionHeader title="Questions you asked" />
              <QuestionCards rows={byMe} side="by" />
            </View>
          ) : null}
        </>
      ) : null}
    </Page>
  );
}
