import { Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, ScrollView, View } from 'react-native';

import { Icon } from '@/components/icon';
import { Button, Card, ErrorBanner, SectionHeader, Skeleton, Txt } from '@/components/ui';
import { api } from '@/lib/api';
import { Brand, space, useTheme } from '@/lib/theme';
import { useApi } from '@/lib/use-api';

interface QuizQuestion {
  id: string;
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
}

interface AcademyModule {
  id: string;
  number: string;
  title: string;
  durationMin: number;
  level: string;
  summary: string;
  keyTakeaways: string[];
  plainEnglishGuide: string[];
  realExample: string;
  quiz: QuizQuestion[];
}

interface QuizResult {
  ok: boolean;
  correct: number;
  total: number;
  scorePct: number;
  passed: boolean;
}

export default function AcademyCourseScreen() {
  const t = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const academy = useApi<{ courses: AcademyModule[] }>('/api/academy');
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [result, setResult] = useState<QuizResult | null>(null);
  const [busy, setBusy] = useState(false);

  if (academy.error && !academy.data) {
    return (
      <View style={{ flex: 1, padding: space.xl, backgroundColor: t.bg }}>
        <ErrorBanner message={academy.error.message} onRetry={academy.reload} />
      </View>
    );
  }
  if (!academy.data) return <Skeleton height={300} style={{ margin: space.xl }} />;

  const mod = academy.data.courses.find((c) => c.id === id) ?? academy.data.courses[0];
  if (!mod) return <Txt style={{ margin: space.xl }}>Module not found.</Txt>;

  const submitQuiz = async () => {
    if (mod.quiz.some((q) => answers[q.id] === undefined)) {
      return Alert.alert('Answer every question', 'Select one answer for each question before submitting.');
    }
    setBusy(true);
    try {
      const res = await api<QuizResult>('/api/academy/quiz', {
        method: 'POST',
        body: { moduleId: mod.id, answers },
      });
      setResult(res);
    } catch (e) {
      Alert.alert('Could not grade quiz', (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: t.bg }}
      contentContainerStyle={{ padding: space.xl, gap: space.lg, paddingBottom: 80 }}>
      <Stack.Screen options={{ title: `Module ${mod.number}` }} />
      <Txt variant="caption" tone="accent">
        Module {mod.number} · {mod.level} · {mod.durationMin} min
      </Txt>
      <Txt variant="title">{mod.title}</Txt>
      <Txt tone="muted">{mod.summary}</Txt>

      <Card style={{ gap: space.sm }}>
        <Txt variant="bodyStrong">Plain-English UAE Guide</Txt>
        {mod.plainEnglishGuide.map((para, i) => (
          <Txt key={i} style={{ lineHeight: 22 }}>
            {para}
          </Txt>
        ))}
      </Card>

      <Card style={{ gap: 6, borderLeftWidth: 4, borderLeftColor: Brand.gold }}>
        <Txt variant="bodyStrong">Dubai Case Example</Txt>
        <Txt style={{ lineHeight: 22 }}>{mod.realExample}</Txt>
      </Card>

      <Card style={{ gap: 6 }}>
        <Txt variant="bodyStrong">Key Takeaways</Txt>
        {mod.keyTakeaways.map((k, i) => (
          <Txt key={i}>✓  {k}</Txt>
        ))}
      </Card>

      <SectionHeader title="Certification Check · 80% pass mark" />
      {mod.quiz.map((q, qi) => (
        <Card key={q.id} style={{ gap: space.sm }}>
          <Txt variant="bodyStrong">
            {qi + 1}. {q.question}
          </Txt>
          {q.options.map((opt, oi) => {
            const picked = answers[q.id] === oi;
            const border = result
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
                disabled={Boolean(result)}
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
          {result ? (
            <Txt variant="caption" tone="muted">
              {q.explanation}
            </Txt>
          ) : null}
        </Card>
      ))}

      {result ? (
        <Card style={{ gap: space.sm }}>
          <Txt variant="h2" tone={result.passed ? 'success' : 'warning'}>
            {result.passed
              ? `Passed · ${result.scorePct}% (${result.correct}/${result.total})`
              : `${result.scorePct}% · Review & retry`}
          </Txt>
          {!result.passed ? (
            <Button
              title="Retake quiz"
              kind="secondary"
              onPress={() => {
                setResult(null);
                setAnswers({});
              }}
            />
          ) : null}
        </Card>
      ) : (
        <Button title="Submit answers" icon="check" loading={busy} onPress={() => void submitQuiz()} />
      )}
    </ScrollView>
  );
}
