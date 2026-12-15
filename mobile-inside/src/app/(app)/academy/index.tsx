import { router } from 'expo-router';
import { useState } from 'react';
import { RefreshControl, ScrollView, View } from 'react-native';

import { Card, ErrorNote, Header, Loading, Pill, Screen, SearchBar, Segmented, Stat, Txt } from '@/components/ui';
import { Brand, space, useTheme } from '@/lib/theme';
import { useApi } from '@/lib/use-api';

interface AcademyModuleSummary {
  id: string;
  number: string;
  title: string;
  durationMin: number;
  level: string;
  summary: string;
}

interface SalesLessonSummary {
  id: string;
  number: string;
  title: string;
  subtitle: string;
  level: string;
  durationMin: number;
}

interface EncyclopediaArticle {
  id: string;
  category: string;
  title: string;
  tldr: string;
  advisorTip: string;
}

interface JargonEntry {
  term: string;
  fullName: string;
  category: string;
  plainMeaning: string;
  example: string;
}

interface ProgressRow {
  course_id: string;
  lesson_id: string;
  quiz_score: number | null;
  completed_at: string;
}

interface AcademyPayload {
  ok: boolean;
  courses: AcademyModuleSummary[];
  salesLessons: SalesLessonSummary[];
  encyclopedia: EncyclopediaArticle[];
  jargons: JargonEntry[];
  progress: ProgressRow[];
}

export default function MortgageAcademyScreen() {
  const t = useTheme();
  const [tab, setTab] = useState<'courses' | 'sales' | 'encyclopedia'>('courses');
  const [query, setQuery] = useState('');
  const academy = useApi<AcademyPayload>('/api/academy');
  const d = academy.data;

  // Enforce 80% CBUAE certification pass mark.
  const passedProgress = (d?.progress ?? []).filter((p) => (p.quiz_score ?? 0) >= 80);
  const doneSet = new Set(passedProgress.map((p) => p.course_id));
  const doneLessonSet = new Set(passedProgress.map((p) => p.lesson_id));
  const totalCourses = d?.courses.length ?? 0;
  const completedCourses = (d?.courses ?? []).filter((c) => doneSet.has(c.id) || doneLessonSet.has(`quiz:${c.id}`)).length;
  const pct = totalCourses > 0 ? Math.round((completedCourses / totalCourses) * 100) : 0;
  const searchTerm = query.trim().toLowerCase();

  return (
    <Screen>
      <Header title="Mortgage Academy" subtitle="CBUAE rules, underwriting & scripts" onBack={() => router.back()} />
      <View style={{ padding: space.lg, gap: space.md }}>
        <Segmented
          value={tab}
          onChange={setTab}
          options={[
            { value: 'courses', label: 'Modules' },
            { value: 'sales', label: 'Sales Mastery' },
            { value: 'encyclopedia', label: 'Reference' },
          ]}
        />
        {tab === 'encyclopedia' ? (
          <SearchBar value={query} onChangeText={setQuery} placeholder="Search DBR, EIBOR, LTV, FOL, Murabaha…" />
        ) : null}
      </View>

      {academy.loading ? (
        <Loading />
      ) : academy.error && !d ? (
        <ErrorNote text={academy.error} onRetry={() => void academy.reload()} />
      ) : !d ? null : (
        <ScrollView
          refreshControl={<RefreshControl refreshing={academy.refreshing} onRefresh={academy.refresh} />}
          contentContainerStyle={{ paddingHorizontal: space.lg, gap: space.md, paddingBottom: 48 }}
        >
          {tab === 'courses' ? (
            <>
              <View style={{ flexDirection: 'row', gap: space.md }}>
                <Stat label="Completion" value={`${pct}%`} tone={t.brand} />
                <Stat label="Modules passed" value={`${completedCourses}/${totalCourses}`} />
              </View>
              {d.courses.map((mod) => {
                const passed = doneSet.has(mod.id) || doneLessonSet.has(`quiz:${mod.id}`);
                return (
                  <Card
                    key={mod.id}
                    onPress={() => router.push({ pathname: '/academy/course/[id]', params: { id: mod.id } })}
                    style={{ gap: 6, borderLeftWidth: 4, borderLeftColor: passed ? t.brand : Brand.gold }}
                  >
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: space.sm }}>
                      <Txt variant="small">
                        Module {mod.number} · {mod.level} · {mod.durationMin} min
                      </Txt>
                      {passed ? <Pill label="Passed" tone={t.success} /> : null}
                    </View>
                    <Txt variant="heading">{mod.title}</Txt>
                    <Txt variant="muted">{mod.summary}</Txt>
                  </Card>
                );
              })}
            </>
          ) : tab === 'sales' ? (
            d.salesLessons.map((lesson) => {
              const done = doneLessonSet.has(lesson.id);
              return (
                <Card
                  key={lesson.id}
                  onPress={() => router.push({ pathname: '/academy/lesson/[id]', params: { id: lesson.id } })}
                  style={{ gap: 6, borderLeftWidth: 4, borderLeftColor: Brand.midnight }}
                >
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: space.sm }}>
                    <Txt variant="small">
                      Lesson {lesson.number} · {lesson.level} · {lesson.durationMin} min
                    </Txt>
                    {done ? <Pill label="Done" tone={t.success} /> : null}
                  </View>
                  <Txt variant="heading">{lesson.title}</Txt>
                  <Txt variant="muted">{lesson.subtitle}</Txt>
                </Card>
              );
            })
          ) : (
            <>
              {d.encyclopedia
                .filter((a) => !searchTerm || `${a.title} ${a.category} ${a.tldr} ${a.advisorTip}`.toLowerCase().includes(searchTerm))
                .map((a) => (
                  <Card key={a.id} style={{ gap: 6 }}>
                    <Txt variant="caption" color={t.brand}>
                      {a.category}
                    </Txt>
                    <Txt variant="label">{a.title}</Txt>
                    <Txt>{a.tldr}</Txt>
                    <Txt variant="small">Advisor tip: {a.advisorTip}</Txt>
                  </Card>
                ))}
              {d.jargons
                .filter((j) => !searchTerm || `${j.term} ${j.fullName} ${j.category} ${j.plainMeaning}`.toLowerCase().includes(searchTerm))
                .slice(0, 30)
                .map((j) => (
                  <Card key={j.term} style={{ gap: 4 }}>
                    <Txt variant="label">
                      {j.term} · {j.fullName}
                    </Txt>
                    <Txt>{j.plainMeaning}</Txt>
                    <Txt variant="small">Example: {j.example}</Txt>
                  </Card>
                ))}
            </>
          )}
        </ScrollView>
      )}
    </Screen>
  );
}
