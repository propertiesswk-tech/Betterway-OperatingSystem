import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, ScrollView, View } from 'react-native';

import { Icon } from '@/components/icon';
import { Button, Card, ErrorBanner, SectionHeader, Skeleton, Txt } from '@/components/ui';
import { api } from '@/lib/api';
import { Brand, space, useTheme } from '@/lib/theme';
import { useApi } from '@/lib/use-api';

interface SalesLesson {
  id: string;
  number: string;
  title: string;
  subtitle: string;
  level: string;
  durationMin: number;
  learningObjectives: string[];
  sections: { heading: string; body: string[]; bullets?: string[] }[];
  callDialogueTitle: string;
  callDialogue: string;
  dubaiCaseStudy: {
    profile: string;
    challenge: string;
    betterwaySolution: string;
    financialOutcome: string;
  };
  redFlags: string[];
  quiz: { id: string; question: string; options: string[]; correctIndex: number; explanation: string }[];
}

export default function AcademyLessonScreen() {
  const t = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const academy = useApi<{ salesLessons: SalesLesson[] }>('/api/academy');
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [graded, setGraded] = useState<{ scorePct: number; passed: boolean; right: number; total: number } | null>(null);
  const [busy, setBusy] = useState(false);

  if (academy.error && !academy.data) {
    return (
      <View style={{ flex: 1, padding: space.xl, backgroundColor: t.bg }}>
        <ErrorBanner message={academy.error.message} onRetry={academy.reload} />
      </View>
    );
  }
  if (!academy.data) return <Skeleton height={300} style={{ margin: space.xl }} />;

  const lessons = academy.data.salesLessons ?? [];
  const idx = Math.max(0, lessons.findIndex((l) => l.id === id));
  const lesson = lessons[idx];
  const nextLesson = lessons[idx + 1] ?? null;

  if (!lesson) return <Txt style={{ margin: space.xl }}>Lesson not found.</Txt>;

  const submit = async () => {
    if (lesson.quiz.some((q) => answers[q.id] === undefined)) {
      return Alert.alert('Answer every question first');
    }
    const right = lesson.quiz.filter((q) => answers[q.id] === q.correctIndex).length;
    const total = lesson.quiz.length;
    const scorePct = total > 0 ? Math.round((right / total) * 100) : 100;
    const passed = scorePct >= 80;
    setBusy(true);
    try {
      await api('/api/academy/progress', {
        method: 'POST',
        body: { course_id: 'sales-mastery', lesson_id: lesson.id, quiz_score: scorePct },
      });
      setGraded({ scorePct, passed, right, total });
    } catch (e) {
      Alert.alert('Could not save progress', (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: t.bg }}
      contentContainerStyle={{ padding: space.xl, gap: space.lg, paddingBottom: 80 }}>
      <Stack.Screen options={{ title: `Lesson ${lesson.number}` }} />
      <Txt variant="caption" tone="accent">
        Sales Mastery · {lesson.level} · {lesson.durationMin} min
      </Txt>
      <Txt variant="title">{lesson.title}</Txt>
      <Txt tone="muted">{lesson.subtitle}</Txt>

      {lesson.sections.map((sec) => (
        <View key={sec.heading} style={{ gap: space.sm }}>
          <Txt variant="h2">{sec.heading}</Txt>
          {sec.body.map((p, i) => (
            <Txt key={i} style={{ lineHeight: 22 }}>
              {p}
            </Txt>
          ))}
          {sec.bullets?.map((b, i) => (
            <Txt key={`b${i}`}>•  {b}</Txt>
          ))}
        </View>
      ))}

      <Card style={{ gap: 6, borderLeftWidth: 4, borderLeftColor: Brand.teal }}>
        <Txt variant="bodyStrong">{lesson.callDialogueTitle}</Txt>
        <Txt style={{ lineHeight: 22 }}>{lesson.callDialogue}</Txt>
      </Card>

      <Card style={{ gap: 6, borderLeftWidth: 4, borderLeftColor: Brand.gold }}>
        <Txt variant="bodyStrong">Dubai Case Study</Txt>
        <Txt variant="caption" tone="muted">
          Profile: {lesson.dubaiCaseStudy.profile}
        </Txt>
        <Txt>Challenge: {lesson.dubaiCaseStudy.challenge}</Txt>
        <Txt>Betterway Solution: {lesson.dubaiCaseStudy.betterwaySolution}</Txt>
        <Txt variant="bodyStrong" tone="accent">
          Outcome: {lesson.dubaiCaseStudy.financialOutcome}
        </Txt>
      </Card>

      {lesson.redFlags.length ? (
        <Card style={{ gap: 4 }}>
          <Txt variant="bodyStrong">Underwriting Red Flags</Txt>
          {lesson.redFlags.map((flag, i) => (
            <Txt key={i}>•  {flag}</Txt>
          ))}
        </Card>
      ) : null}

      <SectionHeader title="Lesson Quiz · 80% pass mark" />
      {lesson.quiz.map((q, qi) => (
        <Card key={q.id} style={{ gap: space.sm }}>
          <Txt variant="bodyStrong">
            {qi + 1}. {q.question}
          </Txt>
          {q.options.map((opt, oi) => {
            const picked = answers[q.id] === oi;
            const border = graded
              ? q.correctIndex === oi
                ? t.success
                : picked
                  ? t.danger
                  : t.border
              : picked
                ? t.brand
                : t.border;
            return (
              <Pressable
                key={oi}
                disabled={Boolean(graded)}
                onPress={() => setAnswers((prev) => ({ ...prev, [q.id]: oi }))}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: space.sm,
                  padding: space.md,
                  borderRadius: 12,
                  borderWidth: 1,
                  borderColor: border,
                }}>
                <Icon name={picked ? 'checkCircle' : 'circle'} size={18} color={border} />
                <Txt style={{ flex: 1 }}>{opt}</Txt>
              </Pressable>
            );
          })}
          {graded ? (
            <Txt variant="caption" tone="muted">
              {q.explanation}
            </Txt>
          ) : null}
        </Card>
      ))}

      {graded ? (
        <Card style={{ gap: space.sm }}>
          <Txt variant="h2" tone={graded.passed ? 'success' : 'warning'}>
            {graded.passed
              ? `Passed · ${graded.scorePct}% (${graded.right}/${graded.total})`
              : `${graded.scorePct}% · Try again`}
          </Txt>
          {graded.passed && nextLesson ? (
            <Button
              title="Next lesson"
              icon="arrow"
              onPress={() => router.replace({ pathname: '/academy/lesson/[id]', params: { id: nextLesson.id } })}
            />
          ) : null}
          {!graded.passed ? (
            <Button
              title="Retake quiz"
              kind="secondary"
              onPress={() => {
                setGraded(null);
                setAnswers({});
              }}
            />
          ) : null}
        </Card>
      ) : (
        <Button title="Submit & record progress" icon="check" loading={busy} onPress={() => void submit()} />
      )}
    </ScrollView>
  );
}
