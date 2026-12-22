import { router, Stack, type Href } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { RefreshControl, ScrollView, TextInput, View } from 'react-native';

import { Badge, Button, Card, Chip, ErrorBanner, KpiTile, ProgressBar, Skeleton, Txt } from '@/components/ui';
import { Brand, space, useTheme } from '@/lib/theme';
import { useApi } from '@/lib/use-api';

interface AcademyModuleSummary {
  id: string;
  number: string;
  title: string;
  durationMin: number;
  level: string;
  summary: string;
  quiz: { id: string }[];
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
  body: string[];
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

interface ClientScenario {
  id: string;
  group: string;
  title: string;
  client: string;
  ask: string[];
  numbers: string[];
  plan: string[];
  avoid: string;
}

interface CallScript {
  id: string;
  title: string;
  when: string;
  lines: { who: string; text: string }[];
  tip: string;
}

interface HowToGuide {
  id: string;
  place: string;
  title: string;
  why: string;
  steps: string[];
  appPath?: string;
}

interface Objection {
  id: string;
  persona: string;
  objection: string;
  winningScript: string;
  keyMathOrRule: string;
}

interface AcademyPayload {
  ok: boolean;
  courses: AcademyModuleSummary[];
  salesLessons: SalesLessonSummary[];
  encyclopedia: EncyclopediaArticle[];
  jargons: JargonEntry[];
  progress: ProgressRow[];
  objectionScenarios?: Objection[];
  clientScenarios?: ClientScenario[];
  callScripts?: CallScript[];
  howToGuides?: HowToGuide[];
}

type Tab = 'courses' | 'scenarios' | 'scripts' | 'objections' | 'howto' | 'sales' | 'encyclopedia';
const TABS: { value: Tab; label: string }[] = [
  { value: 'courses', label: 'Modules' },
  { value: 'scenarios', label: 'Client scenarios' },
  { value: 'scripts', label: 'Call scripts' },
  { value: 'objections', label: 'Objections' },
  { value: 'howto', label: 'How to use' },
  { value: 'sales', label: 'Sales lessons' },
  { value: 'encyclopedia', label: 'Encyclopedia' },
];

function Lines({ title, items }: { title: string; items: string[] }) {
  return (
    <View style={{ gap: 4 }}>
      <Txt variant="bodyStrong">{title}</Txt>
      {items.map((i) => (
        <Txt key={i}>• {i}</Txt>
      ))}
    </View>
  );
}

/** A card that shows the question first and the answer after a tap. */
function Reveal({ caption, title, intro, children }: { caption?: string; title: string; intro?: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <Card style={{ gap: space.md }}>
      {caption ? (
        <Txt variant="caption" tone="muted">
          {caption}
        </Txt>
      ) : null}
      <Txt variant="bodyStrong">{title}</Txt>
      {intro ? <Txt>{intro}</Txt> : null}
      {open ? children : null}
      <Button small kind="secondary" title={open ? 'Hide' : 'Show'} onPress={() => setOpen(!open)} />
    </Card>
  );
}

export default function MortgageAcademyScreen() {
  const t = useTheme();
  const [tab, setTab] = useState<Tab>('courses');
  const [query, setQuery] = useState('');
  const academy = useApi<AcademyPayload>('/api/academy');
  const d = academy.data;

  // Only count quiz/module records that meet the 80% CBUAE certification pass mark.
  const passedProgress = (d?.progress ?? []).filter((p) => (p.quiz_score ?? 0) >= 80);
  const doneSet = new Set(passedProgress.map((p) => p.course_id));
  const doneLessonSet = new Set(passedProgress.map((p) => p.lesson_id));
  const totalCourses = d?.courses.length ?? 0;
  const completedCourses = (d?.courses ?? []).filter((c) => doneSet.has(c.id) || doneLessonSet.has(`quiz:${c.id}`)).length;
  const pct = totalCourses > 0 ? Math.round((completedCourses / totalCourses) * 100) : 0;

  const searchTerm = query.trim().toLowerCase();

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: t.bg }}
      contentContainerStyle={{ padding: space.xl, gap: space.lg, paddingBottom: 80 }}
      refreshControl={<RefreshControl refreshing={academy.refreshing} onRefresh={academy.refresh} tintColor={t.brand} />}>
      <Stack.Screen options={{ title: 'Mortgage Academy' }} />

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        {TABS.map((x) => (
          <Chip key={x.value} label={x.label} selected={x.value === tab} onPress={() => setTab(x.value)} />
        ))}
      </View>

      {academy.error && !d ? <ErrorBanner message={academy.error.message} onRetry={academy.reload} /> : null}

      {!d ? (
        <Skeleton height={240} />
      ) : tab === 'courses' ? (
        <>
          <View style={{ flexDirection: 'row', gap: space.md }}>
            <KpiTile label="Completion" value={`${pct}%`} icon="trend" tone={t.success} />
            <KpiTile label="Modules passed" value={`${completedCourses}/${totalCourses}`} icon="checkCircle" />
          </View>
          {d.courses.map((mod) => {
            const passed = doneSet.has(mod.id) || doneLessonSet.has(`quiz:${mod.id}`);
            return (
              <Card
                key={mod.id}
                onPress={() => router.push({ pathname: '/academy/course/[id]', params: { id: mod.id } })}
                style={{ gap: 6, borderLeftWidth: 5, borderLeftColor: passed ? Brand.teal : Brand.gold }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: space.sm }}>
                  <Txt variant="caption" tone="muted">
                    Module {mod.number} · {mod.level} · {mod.durationMin} min
                  </Txt>
                  {passed ? <Badge label="Completed" tone="success" /> : null}
                </View>
                <Txt variant="h2">{mod.title}</Txt>
                <Txt tone="muted">{mod.summary}</Txt>
                <ProgressBar value={passed ? 1 : 0.12} color={passed ? Brand.teal : Brand.gold} />
              </Card>
            );
          })}
        </>
      ) : tab === 'scenarios' ? (
        <>
          <Txt tone="muted">Read the client and decide what you would do. Then show the answer.</Txt>
          {(d.clientScenarios ?? []).map((c) => (
            <Reveal key={c.id} caption={c.group} title={c.title} intro={c.client}>
              <Lines title="Ask" items={c.ask} />
              <Lines title="Numbers" items={c.numbers} />
              <Lines title="Plan" items={c.plan} />
              <Txt>Avoid: {c.avoid}</Txt>
            </Reveal>
          ))}
        </>
      ) : tab === 'scripts' ? (
        <>
          <Txt tone="muted">Read them aloud, then say them in your own words.</Txt>
          {(d.callScripts ?? []).map((c) => (
            <Reveal key={c.id} title={c.title} intro={c.when}>
              {c.lines.map((l, i) => (
                <View key={i} style={{ flexDirection: 'row', gap: space.sm }}>
                  <Txt variant="caption" tone={l.who === 'You' ? 'accent' : 'muted'} style={{ width: 44, paddingTop: 2 }}>
                    {l.who}
                  </Txt>
                  <Txt style={{ flex: 1 }}>{l.text}</Txt>
                </View>
              ))}
              <Txt tone="muted">Tip: {c.tip}</Txt>
            </Reveal>
          ))}
        </>
      ) : tab === 'objections' ? (
        <>
          <Txt tone="muted">What would you answer? Say it aloud, then show a good reply.</Txt>
          {(d.objectionScenarios ?? []).map((o) => (
            <Reveal key={o.id} caption={o.persona} title={o.objection}>
              <Txt>{o.winningScript}</Txt>
              <Txt tone="muted">{o.keyMathOrRule}</Txt>
            </Reveal>
          ))}
        </>
      ) : tab === 'howto' ? (
        (d.howToGuides ?? []).map((g) => (
          <Reveal key={g.id} caption={g.place} title={g.title} intro={g.why}>
            {g.steps.map((x, i) => (
              <Txt key={x}>
                {i + 1}. {x}
              </Txt>
            ))}
            {g.appPath ? <Button small title="Open it" icon="arrow" onPress={() => router.push(g.appPath as Href)} /> : null}
          </Reveal>
        ))
      ) : tab === 'sales' ? (
        <>
          <Txt tone="muted">UAE mortgage advisory scripts, Dubai buyer case studies and underwriting masterclasses.</Txt>
          {d.salesLessons.map((lesson) => {
            const done = doneLessonSet.has(lesson.id);
            return (
              <Card
                key={lesson.id}
                onPress={() => router.push({ pathname: '/academy/lesson/[id]', params: { id: lesson.id } })}
                style={{ gap: 6, borderLeftWidth: 5, borderLeftColor: Brand.navy }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: space.sm }}>
                  <Txt variant="caption" tone="muted">
                    Lesson {lesson.number} · {lesson.level} · {lesson.durationMin} min
                  </Txt>
                  {done ? <Badge label="Done" tone="success" /> : null}
                </View>
                <Txt variant="h2">{lesson.title}</Txt>
                <Txt tone="muted">{lesson.subtitle}</Txt>
              </Card>
            );
          })}
        </>
      ) : (
        <>
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search CBUAE DBR, EIBOR, LTV, FOL, Murabaha, DLD…"
            placeholderTextColor={t.textFaint}
            style={{
              backgroundColor: t.surface,
              borderWidth: 1,
              borderColor: t.border,
              borderRadius: 14,
              paddingHorizontal: 16,
              height: 48,
              color: t.text,
            }}
          />
          {d.encyclopedia
            .filter(
              (a) =>
                !searchTerm ||
                `${a.title} ${a.category} ${a.tldr} ${a.body.join(' ')} ${a.advisorTip}`.toLowerCase().includes(searchTerm),
            )
            .map((a) => (
              <Card key={a.id} style={{ gap: 6 }}>
                <Txt variant="caption" tone="accent">
                  {a.category}
                </Txt>
                <Txt variant="bodyStrong">{a.title}</Txt>
                <Txt>{a.tldr}</Txt>
                {a.body.map((p) => (
                  <Txt key={p} tone="muted">
                    {p}
                  </Txt>
                ))}
                <Txt variant="caption" tone="muted">
                  Advisor tip: {a.advisorTip}
                </Txt>
              </Card>
            ))}
          {d.jargons
            .filter(
              (j) =>
                !searchTerm ||
                `${j.term} ${j.fullName} ${j.category} ${j.plainMeaning}`.toLowerCase().includes(searchTerm),
            )
            .slice(0, 60)
            .map((j) => (
              <Card key={j.term} style={{ gap: 4 }}>
                <Txt variant="bodyStrong">
                  {j.term} <Txt variant="caption" tone="muted">· {j.fullName}</Txt>
                </Txt>
                <Txt>{j.plainMeaning}</Txt>
                <Txt variant="caption" tone="muted">
                  Example: {j.example}
                </Txt>
              </Card>
            ))}
        </>
      )}
    </ScrollView>
  );
}
