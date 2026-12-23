import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { DayPicker } from '@/components/day-picker';
import { Choice, useJob } from '@/components/page';
import { Badge, Button, Card, ErrorBanner, Field, Row, SectionHeader, Skeleton, Txt } from '@/components/ui';
import { api } from '@/lib/api';
import { dayLabel, timeAgo, todayDubai } from '@/lib/format';
import { ASK_ABOUT, askText, type AskAbout, type PersonPipeline, type StaffQuestion } from '@/lib/shared/staff-follow-up';
import { space, useTheme } from '@/lib/theme';
import { useApi } from '@/lib/use-api';

export const FOLLOW_UP_AREAS = ['team', 'cases', 'leads', 'tasks', 'day', 'attendance'];

const statusBadge = (q: StaffQuestion) =>
  q.late ? (
    <Badge label={`Late, was due ${dayLabel(q.due)}`} tone="danger" />
  ) : (
    <Badge label={q.status === 'Waiting' ? `Answer by ${dayLabel(q.due)}` : q.status} tone={q.status === 'Waiting' ? 'warning' : q.status === 'Answered' ? 'success' : 'neutral'} />
  );

/** Questions to staff: who, what about, the last line written, and whether the answer is late. */
export function QuestionCards({ rows, side }: { rows: StaffQuestion[]; side: 'to' | 'by' }) {
  return (
    <View style={{ gap: space.md }}>
      {rows.map((q) => {
        const last = q.messages.at(-1);
        return (
          <Card key={q.id} style={{ gap: space.sm }} onPress={() => router.push({ pathname: '/staff-question/[id]', params: { id: String(q.id) } })}>
            <Txt variant="bodyStrong">{[side === 'to' ? `${q.askedBy} asks` : q.userName, q.subject || q.about].join(' · ')}</Txt>
            {last ? (
              <Txt variant="caption" tone="muted" numberOfLines={2}>
                {`${last.author}: ${last.body}`}
              </Txt>
            ) : null}
            <Row>{statusBadge(q)}</Row>
          </Card>
        );
      })}
    </View>
  );
}

/** Ask one person for an update. The first sentence is written already, so one tap sends it. */
export function AskForm({ person, about = 'General', subject = '', onClose, onSent }: { person: { id: number; name: string }; about?: AskAbout; subject?: string; onClose: () => void; onSent?: () => void }) {
  const [kind, setKind] = useState<AskAbout>(about);
  const [question, setQuestion] = useState(() => askText(about, person.name, subject));
  const [due, setDue] = useState(todayDubai);
  const [busy, run] = useJob();
  return (
    <Card style={{ gap: space.lg }}>
      <Txt variant="bodyStrong">{subject ? `Ask about ${subject}` : `Ask ${person.name} for an update`}</Txt>
      {subject ? null : (
        <Choice
          label="What is it about?"
          options={ASK_ABOUT.map((a) => ({ value: a, label: a }))}
          value={kind}
          onChange={(k) => {
            setKind(k);
            setQuestion(askText(k, person.name, k === 'General' ? '' : `the open ${k.toLowerCase()}`));
          }}
        />
      )}
      <Field label="Your question" value={question} onChangeText={setQuestion} multiline maxLength={2000} />
      <DayPicker label="Answer needed by" value={due} min={todayDubai()} onChange={setDue} />
      <Txt variant="caption" tone="faint">
        If there is no answer by then, the person is reminded every morning and you are told.
      </Txt>
      <Row style={{ gap: space.md }}>
        <Button title="Cancel" kind="secondary" style={{ flex: 1 }} onPress={onClose} />
        <Button
          title="Send question"
          icon="send"
          style={{ flex: 1 }}
          loading={busy}
          disabled={question.trim().length < 5}
          onPress={() =>
            void run(async () => {
              await api('/staff-questions', { body: { userId: person.id, about: kind, subject, question: question.trim(), due } });
              onSent?.();
              onClose();
            }, 'Not sent')
          }
        />
      </Row>
    </Card>
  );
}

type View_ = 'cases' | 'leads' | 'tasks' | 'questions';
const days = (n: number) => (n ? `${n} ${n === 1 ? 'day' : 'days'}` : 'since today');

/** What this person has open now, late ones first, with a question on any line. */
export function PersonPipelineSection({ person }: { person: { id: number; name: string } }) {
  const t = useTheme();
  const res = useApi<PersonPipeline>(`/team/person/${person.id}/pipeline`, { pollMs: 120_000, areas: FOLLOW_UP_AREAS });
  const [view, setView] = useState<View_>('cases');
  const [ask, setAsk] = useState<{ key: string; about: AskAbout; subject: string } | null>(null);
  const [shown, setShown] = useState(10);
  const d = res.data;
  if (res.error) return <ErrorBanner message={res.error.message} onRetry={() => void res.reload()} />;
  if (!d) return <Skeleton height={160} />;

  const name = (ref: string, client: string) => [client, ref].filter(Boolean).join(' · ');
  type Line = { key: string; title: string; badge: string; tone: 'danger' | 'success' | 'warning' | 'neutral'; details: string[]; about: AskAbout; open?: () => void };
  const lines: Line[] =
    view === 'cases'
      ? d.cases.map((c) => ({
          key: `c${c.id}`,
          title: name(c.ref, c.client),
          badge: `${c.stageLabel} · ${days(c.days)}`,
          tone: c.state === 'late' ? 'danger' : 'success',
          details: [[c.part, c.loanAed > 0 ? `loan AED ${c.loanAed.toLocaleString('en-US')}` : ''].filter(Boolean).join(' · '), c.banks.join(' · '), c.next ? `Next: ${c.next}` : ''],
          about: 'Mortgage case',
          open: c.canOpen ? () => router.push({ pathname: '/case-file/[id]', params: { id: String(c.id) } }) : undefined,
        }))
      : view === 'leads'
        ? d.leads.map((l) => ({
            key: `l${l.id}`,
            title: name(l.ref, l.client),
            badge: l.next ? `${l.state === 'late' ? 'Was due' : 'Next call'} ${dayLabel(l.next)}` : 'No follow-up date',
            tone: l.state === 'late' ? 'danger' : l.next ? 'success' : 'warning',
            details: [l.status, l.last ? `Last: ${l.last}${l.lastAt ? ` (${timeAgo(l.lastAt)})` : ''}` : 'Nothing written on this lead yet'],
            about: 'Lead',
            open: l.canOpen ? () => router.push({ pathname: '/lead/[id]', params: { id: String(l.id) } }) : undefined,
          }))
        : view === 'tasks'
          ? d.tasks.map((x) => ({
              key: `t${x.id}`,
              title: x.title,
              badge: x.due ? `${x.state === 'late' ? 'Was due' : 'Due'} ${dayLabel(x.due)}` : 'No date',
              tone: x.state === 'late' ? 'danger' : 'neutral',
              details: [x.from ? `Given by ${x.from}` : ''],
              about: 'Task',
            }))
          : [];
  const total = view === 'questions' ? d.questions.length : d.totals[view];

  return (
    <View>
      <SectionHeader title="Open now" />
      <Choice
        scroll
        options={[
          { value: 'cases' as View_, label: 'Cases', count: d.totals.cases },
          { value: 'leads' as View_, label: 'Leads', count: d.totals.leads },
          { value: 'tasks' as View_, label: 'Tasks', count: d.totals.tasks },
          ...(d.canAsk ? [{ value: 'questions' as View_, label: 'Questions', count: d.questions.length }] : []),
        ]}
        value={view}
        onChange={(v) => {
          setView(v);
          setAsk(null);
          setShown(10);
        }}
      />
      <View style={{ height: space.md }} />
      {!total ? (
        <Card>
          <Txt variant="caption" tone="faint">
            {view === 'cases' ? 'No open mortgage cases.' : view === 'leads' ? 'No open leads.' : view === 'tasks' ? 'No open tasks.' : 'No questions yet.'}
          </Txt>
        </Card>
      ) : view === 'questions' ? (
        <QuestionCards rows={d.questions} side="by" />
      ) : (
        <Card padded={false}>
          {lines.slice(0, shown).map((l, i) => (
            <View key={l.key} style={{ padding: space.md, gap: 6, borderTopWidth: i ? 1 : 0, borderColor: t.border }}>
              <Txt variant="bodyStrong">{l.title}</Txt>
              <Row>
                <Badge label={l.badge} tone={l.tone} />
              </Row>
              {l.details.filter(Boolean).map((x) => (
                <Txt key={x} variant="caption" tone="muted">
                  {x}
                </Txt>
              ))}
              {d.canAsk || l.open ? (
                <Row style={{ gap: space.sm }}>
                  {d.canAsk ? <Button small kind="secondary" title="Ask about this" onPress={() => setAsk(ask?.key === l.key ? null : { key: l.key, about: l.about, subject: l.title })} /> : null}
                  {l.open ? <Button small kind="secondary" title="Open" onPress={l.open} /> : null}
                </Row>
              ) : null}
              {ask?.key === l.key ? <AskForm person={person} about={ask.about} subject={ask.subject} onClose={() => setAsk(null)} onSent={() => void res.reload()} /> : null}
            </View>
          ))}
        </Card>
      )}
      {lines.length > shown ? <Button title={`Show more (${lines.length - shown} left)`} kind="secondary" style={{ marginTop: space.md }} onPress={() => setShown((x) => x + 30)} /> : null}
    </View>
  );
}
