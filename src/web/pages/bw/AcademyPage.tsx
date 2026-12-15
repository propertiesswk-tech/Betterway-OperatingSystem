import React, { useEffect, useState } from 'react';
import { Award, BookOpen, CheckCircle2, FileDown, GraduationCap, PlayCircle } from 'lucide-react';
import { apiGet, apiPost } from '../../lib/api';
import { useToast } from '../../lib/toast';
import { ActionButton, PageHeader, SectionCard, StatusBadge, TabsBar } from '../../ui/kit';

const VIDEO_LESSONS = [
  { id: 'lesson-01', title: 'Lesson 01 — CBUAE Mortgage Regulations, LTV & 50% DBR', video: '/academy/videos/lesson-01.mp4', poster: '/academy/posters/lesson-01.jpg' },
  { id: 'lesson-02', title: 'Lesson 02 — UAE Resident vs Non-Resident Documentation', video: '/academy/videos/lesson-02.mp4', poster: '/academy/posters/lesson-02.jpg' },
  { id: 'lesson-03', title: 'Lesson 03 — EIBOR Benchmarks, Fixed Periods & Reversion Margins', video: '/academy/videos/lesson-03.mp4', poster: '/academy/posters/lesson-03.jpg' },
  { id: 'lesson-04', title: 'Lesson 04 — Islamic Home Finance: Murabaha vs Ijara', video: '/academy/videos/lesson-04.mp4', poster: '/academy/posters/lesson-04.jpg' },
  { id: 'lesson-05', title: 'Lesson 05 — Property Valuation, FOL & DLD Trustee Transfer', video: '/academy/videos/lesson-05.mp4', poster: '/academy/posters/lesson-05.jpg' },
  { id: 'lesson-06', title: 'Lesson 06 — Refinance, Buyouts & Client Care Retention', video: '/academy/videos/lesson-06.mp4', poster: '/academy/posters/lesson-06.jpg' },
];

export function AcademyPage() {
  const toast = useToast();
  const [tab, setTab] = useState<'courses' | 'videos' | 'quiz' | 'library'>('courses');
  const [curriculum, setCurriculum] = useState<Record<string, unknown> | null>(null);
  const [library, setLibrary] = useState<Array<Record<string, unknown>>>([]);
  const [activeVideo, setActiveVideo] = useState(VIDEO_LESSONS[0]);
  const [quizAnswer, setQuizAnswer] = useState('80');

  useEffect(() => {
    Promise.all([
      apiGet<Record<string, unknown>>('/api/academy').catch(() => null),
      apiGet<{ items?: Array<Record<string, unknown>>; library?: Array<Record<string, unknown>> }>('/api/academy/library').catch(() => null),
    ]).then(([acad, lib]) => {
      if (acad) setCurriculum(acad);
      if (lib) setLibrary(lib.items || lib.library || []);
    });
  }, []);

  const modules = Array.isArray(curriculum?.modules) ? (curriculum?.modules as Array<Record<string, unknown>>) : [];

  async function markComplete(moduleId: string) {
    try {
      await apiPost('/api/academy/progress', { moduleId, completed: true });
      toast.success('Module progress saved');
    } catch (err) {
      toast.error(err);
    }
  }

  async function submitQuiz(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiPost('/api/academy/quiz', { moduleId: 'cbuae-ltv-basics', answers: { q1: quizAnswer } });
      toast.success(quizAnswer === '80' ? 'Correct! Expat first home <= AED 5M allows 80% LTV.' : 'Quiz attempt logged.');
    } catch (err) {
      toast.error(err);
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Certification & Training"
        title="Betterway Academy"
        subtitle="UAE mortgage broker certification, 6 HD training videos, CBUAE mastery quizzes & downloadable deck library."
        badge={<GraduationCap className="w-5 h-5 text-[#0E6954]" />}
      />

      <TabsBar
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'courses', label: 'Curriculum Modules', count: modules.length || 6 },
          { id: 'videos', label: 'Video Lessons (6)' },
          { id: 'quiz', label: 'Certification Quiz' },
          { id: 'library', label: 'PDF & PPTX Library', count: library.length },
        ]}
      />

      {tab === 'courses' && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {(modules.length > 0 ? modules : VIDEO_LESSONS).map((m, idx) => {
            const id = String((m as Record<string, unknown>).id || idx);
            const title = String((m as Record<string, unknown>).title || `Module ${idx + 1}`);
            return (
              <SectionCard key={id} title={title} actions={<StatusBadge status="ACTIVE" label={`Mod ${idx + 1}`} />}>
                <p className="text-xs text-[var(--bwos-muted,#5E6B7B)] mb-3">
                  {String((m as Record<string, unknown>).summary || (m as Record<string, unknown>).description || 'DIFC & CBUAE UAE mortgage structuring standard.')}
                </p>
                <ActionButton
                  variant="primary"
                  size="sm"
                  icon={<CheckCircle2 className="w-3.5 h-3.5" />}
                  onClick={() => markComplete(id)}
                >
                  Mark Completed
                </ActionButton>
              </SectionCard>
            );
          })}
        </div>
      )}

      {tab === 'videos' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <SectionCard title={activeVideo.title} className="lg:col-span-2">
            <video
              key={activeVideo.video}
              controls
              poster={activeVideo.poster}
              className="w-full rounded-xl bg-black aspect-video"
            >
              <source src={activeVideo.video} type="video/mp4" />
            </video>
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

      {tab === 'quiz' && (
        <SectionCard title="CBUAE Underwriting Checkpoint Quiz" actions={<Award className="w-4 h-4 text-[#D7B158]" />}>
          <form onSubmit={submitQuiz} className="space-y-3 text-xs max-w-xl">
            <div className="font-bold">
              What is the maximum CBUAE Loan-to-Value (LTV) for an Expat Resident purchasing a ready first home priced at AED 4,200,000?
            </div>
            <div className="space-y-2">
              {[
                ['85', '85% LTV'],
                ['80', '80% LTV'],
                ['70', '70% LTV'],
                ['60', '60% LTV'],
              ].map(([val, label]) => (
                <label key={val} className="flex items-center gap-2 p-2.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] cursor-pointer">
                  <input type="radio" name="q1" value={val} checked={quizAnswer === val} onChange={() => setQuizAnswer(val)} />
                  <span>{label}</span>
                </label>
              ))}
            </div>
            <ActionButton type="submit" variant="primary" size="sm">
              Submit Answer
            </ActionButton>
          </form>
        </SectionCard>
      )}

      {tab === 'library' && (
        <SectionCard title="Academy PDFs & Slide Decks" actions={<BookOpen className="w-4 h-4 text-[#0E6954]" />}>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            {library.map((doc, idx) => (
              <a
                key={String(doc.id || idx)}
                href={String(doc.url || doc.href || '#')}
                target="_blank"
                rel="noreferrer"
                className="p-3.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] hover:border-[#0E6954] border border-transparent flex items-center justify-between"
              >
                <span className="font-semibold truncate">{String(doc.title || doc.name || 'Training Pack')}</span>
                <FileDown className="w-4 h-4 text-[#0E6954] shrink-0" />
              </a>
            ))}
          </div>
        </SectionCard>
      )}
    </div>
  );
}
