import React, { useCallback, useEffect, useState } from 'react';
import { Award, BookOpen, CheckCircle2, FileDown, GraduationCap, MessageSquareWarning, PlayCircle, Sparkles, Users } from 'lucide-react';
import { apiGet, apiPost } from '../../lib/api';
import { useToast } from '../../lib/toast';
import { ActionButton, PageHeader, SectionCard, StatusBadge, TabsBar } from '../../ui/kit';
import type { AcademyModule, JargonEntry } from '@shared/academy/betterway-academy-data';
import type { DealStructuringLab, ObjectionScenario } from '@shared/academy/sales-academy-course';

const VIDEO_LESSONS = [
  { id: 'lesson-01', title: 'Lesson 01 — CBUAE Mortgage Regulations, LTV & 50% DBR', video: '/academy/videos/lesson-01.mp4', poster: '/academy/posters/lesson-01.jpg' },
  { id: 'lesson-02', title: 'Lesson 02 — UAE Resident vs Non-Resident Documentation', video: '/academy/videos/lesson-02.mp4', poster: '/academy/posters/lesson-02.jpg' },
  { id: 'lesson-03', title: 'Lesson 03 — EIBOR Benchmarks, Fixed Periods & Reversion Margins', video: '/academy/videos/lesson-03.mp4', poster: '/academy/posters/lesson-03.jpg' },
  { id: 'lesson-04', title: 'Lesson 04 — Islamic Home Finance: Murabaha vs Ijara', video: '/academy/videos/lesson-04.mp4', poster: '/academy/posters/lesson-04.jpg' },
  { id: 'lesson-05', title: 'Lesson 05 — Property Valuation, FOL & DLD Trustee Transfer', video: '/academy/videos/lesson-05.mp4', poster: '/academy/posters/lesson-05.jpg' },
  { id: 'lesson-06', title: 'Lesson 06 — Refinance, Buyouts & Client Care Retention', video: '/academy/videos/lesson-06.mp4', poster: '/academy/posters/lesson-06.jpg' },
];

interface LibraryBundle {
  decks?: Array<{ id: string; title: string; subtitle: string; track: string; slides: Array<{ title: string; bullets: string[] }> }>;
  books?: Array<{ id: string; title: string; subtitle: string; chapters: Array<{ title: string; paragraphs: string[] }> }>;
}

export function AcademyPage() {
  const toast = useToast();
  const [tab, setTab] = useState<'courses' | 'videos' | 'objections' | 'labs' | 'jargons' | 'quiz' | 'team' | 'library'>('courses');
  const [courses, setCourses] = useState<AcademyModule[]>([]);
  const [objections, setObjections] = useState<ObjectionScenario[]>([]);
  const [labs, setLabs] = useState<DealStructuringLab[]>([]);
  const [jargons, setJargons] = useState<JargonEntry[]>([]);
  const [library, setLibrary] = useState<LibraryBundle>({});
  const [teamProgress, setTeamProgress] = useState<Array<{ user_id: number; name: string; completed_lessons: number; avg_score: number | null }>>([]);
  const [myCompleted, setMyCompleted] = useState<Set<string>>(new Set());

  const [activeVideo, setActiveVideo] = useState(VIDEO_LESSONS[0]!);
  const [jargonQ, setJargonQ] = useState('');
  const [quizModuleId, setQuizModuleId] = useState('mod-01');
  const [quizAnswers, setQuizAnswers] = useState<Record<string, number>>({});
  const [quizResult, setQuizResult] = useState<{ scorePct: number; passed: boolean; correct: number; total: number } | null>(null);
  const [objectionChoice, setObjectionChoice] = useState<Record<string, number>>({});
  const [labChoice, setLabChoice] = useState<Record<string, number>>({});

  const loadAll = useCallback(async () => {
    const [acad, lib, prog] = await Promise.all([
      apiGet<{
        courses?: AcademyModule[];
        objectionScenarios?: ObjectionScenario[];
        dealLabs?: DealStructuringLab[];
        jargons?: JargonEntry[];
        progress?: Array<{ lesson_id: string }>;
      }>('/api/academy').catch(() => null),
      apiGet<{ library?: LibraryBundle }>('/api/academy/library').catch(() => null),
      apiGet<{ team?: typeof teamProgress }>('/api/academy/progress').catch(() => null),
    ]);
    if (acad) {
      setCourses(Array.isArray(acad.courses) ? acad.courses : []);
      setObjections(Array.isArray(acad.objectionScenarios) ? acad.objectionScenarios : []);
      setLabs(Array.isArray(acad.dealLabs) ? acad.dealLabs : []);
      setJargons(Array.isArray(acad.jargons) ? acad.jargons : []);
      if (acad.courses?.[0]) setQuizModuleId(acad.courses[0].id);
      setMyCompleted(new Set((acad.progress || []).map((p) => p.lesson_id)));
    }
    if (lib?.library) setLibrary(lib.library);
    if (prog?.team) setTeamProgress(prog.team);
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  async function markComplete(courseId: string, lessonId: string) {
    try {
      await apiPost('/api/academy/progress', { course_id: courseId, lesson_id: lessonId });
      toast.success('Lesson progress recorded');
      loadAll();
    } catch (err) {
      toast.error(err);
    }
  }

  async function submitQuiz(e: React.FormEvent) {
    e.preventDefault();
    try {
      const res = await apiPost<{ scorePct: number; passed: boolean; correct: number; total: number }>('/api/academy/quiz', {
        moduleId: quizModuleId,
        answers: quizAnswers,
      });
      setQuizResult(res);
      toast.success(`Quiz scored ${res.scorePct}% (${res.correct}/${res.total})${res.passed ? ' — PASSED' : ''}`);
      loadAll();
    } catch (err) {
      toast.error(err);
    }
  }

  function downloadMarkdownAsset(title: string, body: string) {
    const blob = new Blob([`# ${title}\n\n${body}`], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.md`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 5000);
  }

  const activeQuizMod = courses.find((c) => c.id === quizModuleId);
  const filteredJargons = jargons.filter((j) => {
    const q = jargonQ.trim().toLowerCase();
    if (!q) return true;
    return `${j.term} ${j.fullName} ${j.plainMeaning} ${j.category}`.toLowerCase().includes(q);
  });

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Certification & Training"
        title="Betterway Academy"
        subtitle="UAE mortgage broker certification, 6 HD videos, 12 Objection Sims, 5 Deal Labs, 68 Jargons & downloadable Deck/Book Library."
        badge={<GraduationCap className="w-5 h-5 text-[#0E6954]" />}
      />

      <TabsBar
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'courses', label: 'Courses', count: courses.length },
          { id: 'videos', label: 'Videos', count: 6 },
          { id: 'objections', label: 'Objection Sims', count: objections.length },
          { id: 'labs', label: 'Deal Labs', count: labs.length },
          { id: 'jargons', label: 'Jargons', count: jargons.length },
          { id: 'quiz', label: 'Certification Quiz' },
          { id: 'team', label: 'Team Progress', count: teamProgress.length },
          { id: 'library', label: 'Decks & Books', count: (library.decks?.length || 0) + (library.books?.length || 0) },
        ]}
      />

      {tab === 'courses' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {courses.map((m) => {
            const done = myCompleted.has(m.id);
            return (
              <SectionCard
                key={m.id}
                title={`${m.number}. ${m.title}`}
                subtitle={`${m.level} • ${m.durationMin} min`}
                actions={<StatusBadge status={done ? 'VERIFIED' : 'ACTIVE'} label={done ? 'Completed' : m.level} />}
              >
                <p className="text-xs text-[var(--bwos-muted,#516075)] mb-3">{m.summary}</p>
                <ul className="list-disc pl-4 space-y-1 text-xs mb-3">
                  {m.keyTakeaways.slice(0, 3).map((t) => (
                    <li key={t}>{t}</li>
                  ))}
                </ul>
                <ActionButton variant="primary" size="sm" icon={<CheckCircle2 className="w-3.5 h-3.5" />} onClick={() => markComplete(m.id, m.id)}>
                  {done ? 'Completed' : 'Mark Completed'}
                </ActionButton>
              </SectionCard>
            );
          })}
        </div>
      )}

      {tab === 'videos' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <SectionCard title={activeVideo.title} className="lg:col-span-2">
            <video key={activeVideo.video} controls poster={activeVideo.poster} className="w-full rounded-xl bg-black aspect-video">
              <source src={activeVideo.video} type="video/mp4" />
            </video>
            <div className="mt-3">
              <ActionButton variant="primary" size="sm" icon={<CheckCircle2 className="w-3.5 h-3.5" />} onClick={() => markComplete('video-curriculum', activeVideo.id)}>
                Mark Video Watched
              </ActionButton>
            </div>
          </SectionCard>
          <SectionCard title="Lesson Playlist">
            <div className="space-y-2">
              {VIDEO_LESSONS.map((v) => (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => setActiveVideo(v)}
                  className={`w-full text-left p-2.5 rounded-xl text-xs flex items-center gap-2 cursor-pointer ${
                    activeVideo.id === v.id ? 'bg-[#0E6954] text-white font-semibold' : 'bg-[var(--bwos-surface-2,#F6F4EF)]'
                  }`}
                >
                  <PlayCircle className="w-4 h-4 shrink-0" />
                  <span className="truncate">{v.title}</span>
                </button>
              ))}
            </div>
          </SectionCard>
        </div>
      )}

      {tab === 'objections' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {objections.map((obj) => {
            const picked = objectionChoice[obj.id];
            const choiceObj = typeof picked === 'number' ? obj.choices[picked] : null;
            return (
              <SectionCard key={obj.id} title={obj.objection} subtitle={`${obj.category} • ${obj.persona}`} actions={<MessageSquareWarning className="w-4 h-4 text-[#D7B158]" />}>
                <p className="text-xs opacity-75 mb-2.5">{obj.context}</p>
                <div className="space-y-1.5 text-xs">
                  {obj.choices.map((ch, idx) => (
                    <button
                      key={ch.label}
                      type="button"
                      onClick={() => setObjectionChoice((prev) => ({ ...prev, [obj.id]: idx }))}
                      className={`w-full text-left p-2.5 rounded-xl border cursor-pointer ${
                        picked === idx ? 'border-[#0E6954] bg-[#0E6954]/10 font-semibold' : 'border-transparent bg-[var(--bwos-surface-2,#F6F4EF)]'
                      }`}
                    >
                      {ch.label}
                    </button>
                  ))}
                </div>
                {choiceObj && (
                  <div className="mt-3 p-3 rounded-xl bg-[#070E1A] text-white text-xs space-y-1">
                    <div className="font-bold text-[#D7B158]">Rating: {choiceObj.quality.toUpperCase()}</div>
                    <p>{choiceObj.feedback}</p>
                    <div className="pt-1 text-emerald-300">Winning Script: {obj.winningScript}</div>
                  </div>
                )}
              </SectionCard>
            );
          })}
        </div>
      )}

      {tab === 'labs' && (
        <div className="space-y-4">
          {labs.map((lab) => {
            const picked = labChoice[lab.id];
            const solved = typeof picked === 'number';
            return (
              <SectionCard key={lab.id} title={`${lab.code}: ${lab.title}`} subtitle={`${lab.profileType} — ${lab.clientSummary}`} actions={<Sparkles className="w-4 h-4 text-[#0E6954]" />}>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-3 text-xs">
                  {lab.metrics.map((m) => (
                    <div key={m.label} className="p-2.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)]">
                      <div className="text-[10px] opacity-70">{m.label}</div>
                      <div className="font-bold font-mono">{m.value}</div>
                    </div>
                  ))}
                </div>
                <div className="text-xs font-semibold mb-2">{lab.question}</div>
                <div className="space-y-1.5 text-xs mb-3">
                  {lab.options.map((opt, idx) => (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => setLabChoice((prev) => ({ ...prev, [lab.id]: idx }))}
                      className={`w-full text-left p-2.5 rounded-xl border cursor-pointer ${
                        picked === idx ? 'border-[#0E6954] bg-[#0E6954]/10 font-semibold' : 'border-transparent bg-[var(--bwos-surface-2,#F6F4EF)]'
                      }`}
                    >
                      {opt}
                    </button>
                  ))}
                </div>
                {solved && (
                  <div className="p-3 rounded-xl bg-[#0E6954]/10 border border-[#0E6954]/30 text-xs space-y-1">
                    <div className="font-bold">
                      {picked === lab.correctIndex ? 'Correct CBUAE Structuring!' : `Best Option: ${lab.options[lab.correctIndex]}`}
                    </div>
                    <p>{lab.bankStrategy}</p>
                  </div>
                )}
              </SectionCard>
            );
          })}
        </div>
      )}

      {tab === 'jargons' && (
        <SectionCard title={`UAE Mortgage Jargons Dictionary (${filteredJargons.length})`}>
          <input
            type="search"
            value={jargonQ}
            onChange={(e) => setJargonQ(e.target.value)}
            placeholder="Filter terms (LTV, DBR, EIBOR, Ijara, Murabaha, KFS, NOC…)"
            className="w-full max-w-md h-9 px-3 rounded-xl text-xs bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))] mb-4"
          />
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs max-h-[32rem] overflow-y-auto">
            {filteredJargons.map((j) => (
              <div key={j.term} className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] space-y-1">
                <div className="flex justify-between items-center">
                  <strong className="text-sm text-[#0E6954]">{j.term}</strong>
                  <span className="text-[10px] opacity-65">{j.category}</span>
                </div>
                <div className="font-semibold">{j.fullName}</div>
                <p className="opacity-85">{j.plainMeaning}</p>
              </div>
            ))}
          </div>
        </SectionCard>
      )}

      {tab === 'quiz' && (
        <SectionCard title="CBUAE Underwriting Certification Quiz" actions={<Award className="w-4 h-4 text-[#D7B158]" />}>
          <div className="space-y-4 text-xs max-w-2xl">
            <select
              value={quizModuleId}
              onChange={(e) => {
                setQuizModuleId(e.target.value);
                setQuizAnswers({});
                setQuizResult(null);
              }}
              className="h-9 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
            >
              {courses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.number}. {c.title}
                </option>
              ))}
            </select>

            <form onSubmit={submitQuiz} className="space-y-4">
              {(activeQuizMod?.quiz || []).map((qItem, qIdx) => (
                <div key={qItem.id} className="space-y-2">
                  <div className="font-bold">
                    {qIdx + 1}. {qItem.question}
                  </div>
                  {qItem.options.map((opt, optIdx) => (
                    <label key={opt} className="flex items-center gap-2 p-2.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] cursor-pointer">
                      <input
                        type="radio"
                        name={qItem.id}
                        checked={quizAnswers[qItem.id] === optIdx}
                        onChange={() => setQuizAnswers((prev) => ({ ...prev, [qItem.id]: optIdx }))}
                      />
                      <span>{opt}</span>
                    </label>
                  ))}
                </div>
              ))}
              <ActionButton type="submit" variant="primary" size="sm">
                Submit Certification Answers
              </ActionButton>
            </form>

            {quizResult && (
              <div className="p-3 rounded-xl bg-[#0E6954]/10 border border-[#0E6954]/30 font-semibold">
                Score: {quizResult.scorePct}% ({quizResult.correct}/{quizResult.total}) — {quizResult.passed ? 'CERTIFIED PASS' : 'Review modules and retry (80% required)'}
              </div>
            )}
          </div>
        </SectionCard>
      )}

      {tab === 'team' && (
        <SectionCard title="Team Certification Leaderboard" actions={<Users className="w-4 h-4 text-[#0E6954]" />}>
          {teamProgress.length === 0 ? (
            <div className="text-xs text-[var(--bwos-muted,#516075)] py-6 text-center">
              Team leaderboard visible to Managers, HR & Co-Owners. Completed lessons in your profile: {myCompleted.size}.
            </div>
          ) : (
            <div className="space-y-2 text-xs">
              {teamProgress.map((t) => (
                <div key={t.user_id} className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between items-center">
                  <span className="font-bold">{t.name}</span>
                  <span className="font-mono">
                    {t.completed_lessons} lessons • Avg Score: {t.avg_score !== null ? `${Math.round(t.avg_score)}%` : '—'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </SectionCard>
      )}

      {tab === 'library' && (
        <SectionCard title="Downloadable Training Decks & Playbook Books" actions={<BookOpen className="w-4 h-4 text-[#0E6954]" />}>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            {(library.decks || []).map((deck) => (
              <div key={deck.id} className="p-3.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex items-center justify-between gap-2">
                <div>
                  <div className="font-bold">{deck.title}</div>
                  <div className="text-[11px] opacity-75">{deck.track} • {deck.slides.length} Slides</div>
                </div>
                <ActionButton
                  variant="secondary"
                  size="sm"
                  icon={<FileDown className="w-3.5 h-3.5" />}
                  onClick={() =>
                    downloadMarkdownAsset(
                      deck.title,
                      deck.slides.map((s, i) => `## Slide ${i + 1}: ${s.title}\n${s.bullets.map((b) => `- ${b}`).join('\n')}`).join('\n\n'),
                    )
                  }
                >
                  Download Deck
                </ActionButton>
              </div>
            ))}
            {(library.books || []).map((book) => (
              <div key={book.id} className="p-3.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex items-center justify-between gap-2">
                <div>
                  <div className="font-bold">{book.title}</div>
                  <div className="text-[11px] opacity-75">{book.chapters.length} Chapters</div>
                </div>
                <ActionButton
                  variant="gold"
                  size="sm"
                  icon={<FileDown className="w-3.5 h-3.5" />}
                  onClick={() =>
                    downloadMarkdownAsset(
                      book.title,
                      book.chapters.map((c) => `## ${c.title}\n\n${c.paragraphs.join('\n\n')}`).join('\n\n'),
                    )
                  }
                >
                  Download Book
                </ActionButton>
              </div>
            ))}
          </div>
        </SectionCard>
      )}
    </div>
  );
}
