import { useLocalSearchParams, router } from 'expo-router';
import { useState } from 'react';

import { Page, useJob } from '@/components/page';
import { Badge, Button, Card, Field, Row, Txt } from '@/components/ui';
import { api } from '@/lib/api';
import { dayLabel, timeAgo } from '@/lib/format';
import type { StaffQuestion } from '@/lib/shared/staff-follow-up';
import { space, useTheme } from '@/lib/theme';
import { useApi } from '@/lib/use-api';

/** One question with everything written on it. The person answers here; the one who asked can ask again or close it. */
export default function StaffQuestionScreen() {
  const t = useTheme();
  const { id = '' } = useLocalSearchParams<{ id: string }>();
  const res = useApi<{ question: StaffQuestion }>(id ? `/staff-questions/${encodeURIComponent(id)}` : null, { pollMs: 60_000, areas: ['team'] });
  const [body, setBody] = useState('');
  const [busy, run] = useJob();
  const q = res.data?.question;
  const mine = !!q && q.canAnswer && !q.canClose;
  const close = () =>
    void run(async () => {
      await api(`/staff-questions/${id}/close`, { body: {} });
      if (router.canGoBack()) router.back();
      else router.replace('/staff-follow-up');
    }, 'Not closed');

  return (
    <Page title={q ? q.subject || q.about : 'Question'} subtitle={q ? `${q.askedBy} asked ${q.userName}` : undefined} feed={res}>
      {q ? (
        <>
          <Row style={{ gap: space.sm, flexWrap: 'wrap' }}>
            <Badge
              label={q.late ? `Late, was due ${dayLabel(q.due)}` : q.status === 'Waiting' ? `Answer by ${dayLabel(q.due)}` : q.status}
              tone={q.late ? 'danger' : q.status === 'Waiting' ? 'warning' : q.status === 'Answered' ? 'success' : 'neutral'}
            />
            {q.subject ? <Badge label={q.about} tone="neutral" /> : null}
          </Row>
          {q.messages.map((m) => {
            const answer = m.authorId === q.userId;
            return (
              <Card key={m.id} style={{ gap: 4, marginLeft: answer ? space.xl : 0, marginRight: answer ? 0 : space.xl, borderColor: answer ? t.primary : t.border }}>
                <Txt variant="caption" tone="muted">{`${m.author} · ${timeAgo(m.at)}`}</Txt>
                <Txt>{m.body}</Txt>
              </Card>
            );
          })}
          {q.canAnswer ? (
            <Card style={{ gap: space.md }}>
              <Field label={mine ? 'Your answer' : 'Ask something more'} value={body} onChangeText={setBody} multiline maxLength={4000} />
              <Button
                title={mine ? 'Send answer' : 'Ask again'}
                icon="send"
                loading={busy}
                disabled={body.trim().length < 2}
                onPress={() =>
                  void run(async () => {
                    await api(`/staff-questions/${id}/messages`, { body: { body: body.trim() } });
                    setBody('');
                    await res.reload();
                  }, 'Not sent')
                }
              />
            </Card>
          ) : null}
          {q.canClose ? <Button title="Close question" icon="check" kind="secondary" loading={busy} onPress={close} /> : null}
        </>
      ) : null}
    </Page>
  );
}
