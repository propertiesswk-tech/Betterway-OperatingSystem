import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, ScrollView, View } from 'react-native';

import { Icon } from '@/components/icon';
import { Button, Card, ErrorNote, Header, Loading, Screen, SectionTitle, Txt } from '@/components/ui';
import { apiPost, errorText } from '@/lib/api';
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
      <Screen>
        <Header title="Module" onBack={() => router.back()} />
        <ErrorNote text={academy.error} onRetry={() => void academy.reload()} />
      </Screen>
    );
  }
  if (!academy.data) return <Loading />;

  const mod = academy.data.courses.find((c) => c.id === id) ?? academy.data.courses[0];
  if (!mod) {
    return (
      <Screen>
        <Header title="Module" onBack={() => router.back()} />
        <ErrorNote text="Module not found." />
      </Screen>
    );
  }

  const submitQuiz = async () => {
    if (mod.quiz.some((q) => answers[q.id] === undefined)) {
      Alert.alert('Answer every question', 'Select one answer for each question before submitting.');
      return;
    }
    setBusy(true);
    try {
      const res = await apiPost<QuizResult>('/api/academy/quiz', { moduleId: mod.id, answers });
      setResult(res);
    } catch (e) {
      Alert.alert('Could not grade quiz', errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <Header title={`Module ${mod.number}`} subtitle={`${mod.level} · ${mod.durationMin} min`} onBack={() => router.back()} />
      <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.lg, paddingBottom: 60 }}>
        <Txt variant="title">{mod.title}</Txt>
        <Txt variant="muted">{mod.summary}</Txt>

        <Card style={{ gap: space.sm }}>
          <Txt variant="label">Plain-English UAE Guide</Txt>
          {mod.plainEnglishGuide.map((para, i) => (
            <Txt key={i}>{para}</Txt>
          ))}
        </Card>

        <Card style={{ gap: 6, borderLeftWidth: 4, borderLeftColor: Brand.gold }}>
          <Txt variant="label">Dubai Case Example</Txt>
          <Txt>{mod.realExample}</Txt>
        </Card>

        <Card style={{ gap: 6 }}>
          <Txt variant="label">Key Takeaways</Txt>
          {mod.keyTakeaways.map((k, i) => (
            <Txt key={i}>✓ {k}</Txt>
          ))}
        </Card>

        <SectionTitle>Certification Check · 80% pass mark</SectionTitle>
        {mod.quiz.map((q, qi) => (
          <Card key={q.id} style={{ gap: space.sm }}>
            <Txt variant="label">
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
                  }}
                >
                  <Icon name={picked ? 'checkCircle' : 'circle'} size={18} color={border} />
                  <Txt style={{ flex: 1 }}>{opt}</Txt>
                </Pressable>
              );
            })}
            {result ? <Txt variant="small">{q.explanation}</Txt> : null}
          </Card>
        ))}

        {result ? (
          <Card style={{ gap: space.sm }}>
            <Txt variant="heading" color={result.passed ? t.success : t.warning}>
              {result.passed
                ? `Passed · ${result.scorePct}% (${result.correct}/${result.total})`
                : `${result.scorePct}% · Review & retry`}
            </Txt>
            {!result.passed ? (
              <Button
                label="Retake quiz"
                tone="secondary"
                onPress={() => {
                  setResult(null);
                  setAnswers({});
                }}
              />
            ) : null}
          </Card>
        ) : (
          <Button label="Submit answers" icon="check" loading={busy} onPress={() => void submitQuiz()} />
        )}
      </ScrollView>
    </Screen>
  );
}
