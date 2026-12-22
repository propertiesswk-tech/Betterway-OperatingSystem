import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Award,
  BadgeCheck,
  BookOpen,
  Calculator,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  ExternalLink,
  FileBadge2,
  FileText,
  GraduationCap,
  HandCoins,
  Languages,
  MessageSquareWarning,
  PlayCircle,
  Printer,
  Search,
  Sparkles,
  Target,
  Trophy,
  Video,
} from 'lucide-react';
import {
  ACADEMY_MODULES,
  CALL_SCRIPTS,
  CLIENT_SCENARIOS,
  CAPSTONE_EXAM_QUESTIONS,
  ENCYCLOPEDIA_ARTICLES,
  FREE_CERTIFIED_COURSES,
  HOW_TO_GUIDES,
  INTERACTIVE_DEAL_LABS,
  JARGONS_DICTIONARY,
  MORTGAGE_ACADEMY_LIBRARY,
  MORTGAGE_FORMULAS,
  OBJECTION_SIMULATOR_SCENARIOS,
  ROLE_CERTIFICATION_ROADMAPS,
  SALES_CLASS_LESSONS,
} from '@shared/academy';
import { apiGet, apiPost } from '../../lib/api';
import { useMeta } from '../../lib/meta';
import { useToast } from '../../lib/toast';
import { PageHeader, SectionCard } from '../../ui/kit';
import { MetricTile, StatusPill, fmtAed } from '../../components/os/UiKit';
import { HowToTab, ModulesTab, ScenariosTab, ScriptsTab } from '../../components/academy/AcademyStudy';
import { AnimatedTabRail, CorporateActionButton, SpotlightSurface } from '../../components/motion/CorporatePrimitives21';

type AcademyTab = 'modules' | 'scenarios' | 'scripts' | 'howto' | 'videos' | 'library' | 'courses' | 'capstone' | 'commission' | 'phrasebook';

const VIDEO_DONE_STORAGE_KEY = 'bw_academy_videos_done_v2';
const EXT_COURSES_STORAGE_KEY = 'bw_academy_ext_courses_v2';
const CAPSTONE_STORAGE_KEY = 'bw_academy_capstone_cert_v2';

interface LibraryAsset {
  id: string;
  title: string;
  subtitle: string;
  category: 'PPTX Slide Decks' | 'PDF Playbooks';
  fileType: 'PPTX' | 'PDF';
  href: string;
  meta: string;
}

const LIBRARY_ASSETS: readonly LibraryAsset[] = [
  ...MORTGAGE_ACADEMY_LIBRARY.decks.map((d) => ({
    id: d.id,
    title: d.title,
    subtitle: d.subtitle,
    category: 'PPTX Slide Decks' as const,
    fileType: 'PPTX' as const,
    href: `/academy/library/${d.id}.pptx`,
    meta: `${d.track} · ${d.level} · ${d.slides.length + 1} slides`,
  })),
  ...MORTGAGE_ACADEMY_LIBRARY.books.map((b) => ({
    id: b.id,
    title: b.title,
    subtitle: b.subtitle,
    category: 'PDF Playbooks' as const,
    fileType: 'PDF' as const,
    href: `/academy/library/${b.id}.pdf`,
    meta: `PDF Playbook · ${b.chapters.length} chapters`,
  })),
  {
    id: 'client-phrasebook',
    title: 'Multilingual Client Phrasebook',
    subtitle: '25 UAE mortgage advisory phrases in English, Arabic, Hindi, Urdu & Russian.',
    category: 'PDF Playbooks',
    fileType: 'PDF',
    href: '/academy/library/client-phrasebook.pdf',
    meta: 'PDF Pocket Guide · 25 Phrases',
  },
];

const EXTRA_LANGUAGE_SCRIPTS: ReadonlyArray<{
  en: string;
  tagalog: string;
  chinese: string;
  chinesePinyin: string;
}> = [
  {
    en: 'Welcome to Betterway Mortgages DIFC. We compare 24 UAE banks with 0% broker fee.',
    tagalog: 'Maligayang pagdating sa Betterway Mortgages DIFC. Ikinukumpara namin ang 24 bangko sa UAE nang walang broker fee.',
    chinese: '欢迎来到 Betterway 迪拜国际金融中心房贷顾问。我们为您对比24家阿联酋银行，零中介费。',
    chinesePinyin: 'Huānyíng lái dào Betterway DIFC fángdài gùwèn. Wǒmen wèi nín duìbǐ 24 jiā Āliánqiú yínháng, líng zhōngjiè fèi.',
  },
  {
    en: 'Pre-approval takes 3 to 5 working days once your salary certificate and 6-month statements are ready.',
    tagalog: 'Ang pre-approval ay tumatagal ng 3 hanggang 5 araw ng trabaho kapag handa na ang iyong salary certificate at 6-month bank statements.',
    chinese: '准备好薪资证明和6个月银行流水后，银行预批通常需要3至5个工作日。',
    chinesePinyin: 'Zhǔnbèi hǎo xīnzī zhèngmíng hé 6 gè yuè yínháng liúshuǐ hòu, yùpī tōngcháng xūyào 3 zhì 5 gè gōngzuòrì.',
  },
  {
    en: 'Under UAE Central Bank rules, your total monthly debt repayments cannot exceed 50% of monthly income.',
    tagalog: 'Sa ilalim ng patakaran ng UAE Central Bank, ang kabuuang buwanang bayarin sa utang ay hindi maaaring lumampas sa 50% ng buwanang kita.',
    chinese: '根据阿联酋央行规定，您的每月总负债还款额不得超过月收入的50%。',
    chinesePinyin: 'Gēnjù Āliánqiú yāngháng guīdìng, nín de měiyuè zǒng fùzhài bùdé chāoguò yuè shōurù de 50%.',
  },
  {
    en: 'For a first ready home up to AED 5 million, UAE expat residents can finance up to 80% LTV.',
    tagalog: 'Para sa unang ready home hanggang AED 5 milyon, ang mga expat resident sa UAE ay maaaring makautang ng hanggang 80% LTV.',
    chinese: '首次购买500万迪拉姆以内的现房，阿联酋外籍居民最高可申请80%贷款成数。',
    chinesePinyin: 'Shǒucì gòumǎi 500 wàn dílāmǔ yǐnèi de xiànfáng, Āliánqiú wàijí jūmín zuìgāo kě shēnqǐng 80% dàikuǎn.',
  },
  {
    en: 'Here is your permanent Betterway reference number and secure client portal link to upload documents.',
    tagalog: 'Narito ang iyong permanenteng Betterway reference number at ligtas na client portal link para mag-upload ng mga dokumento.',
    chinese: '这是您的专属 Betterway 永久档案编号及安全客户门户链接，方便您上传资料。',
    chinesePinyin: 'Zhè shì nín de Betterway yǒngjiǔ dàngàn biānhào jí ānquán kèhù ménhù liànjiē.',
  },
];

interface CapstoneCertState {
  score: number;
  total: number;
  scorePct: number;
  passed: boolean;
  certId: string;
  awardedAt: string;
  staffName: string;
  roleTitle: string;
}

function calcMonthlyEmi(principal: number, annualRatePct: number, years: number): number {
  if (principal <= 0) return 0;
  const r = annualRatePct / 100 / 12;
  const n = Math.max(1, Math.round(years * 12));
  if (r <= 0) return principal / n;
  const f = Math.pow(1 + r, n);
  return (principal * r * f) / (f - 1);
}

export function AcademyPage() {
  const { user } = useMeta();
  const toast = useToast();

  const [tab, setTab] = useState<AcademyTab>('modules');

  // 1. Video Masterclasses state
  const [activeLessonId, setActiveLessonId] = useState(SALES_CLASS_LESSONS[0]!.id);
  const [completedVideos, setCompletedVideos] = useState<string[]>([]);
  const [lessonQuizPicks, setLessonQuizPicks] = useState<Record<string, number>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // 2. Library filter
  const [libFilter, setLibFilter] = useState<'ALL' | 'PPTX Slide Decks' | 'PDF Playbooks'>('ALL');

  // 3. Courses & 30-60-90 Roadmaps
  const [courseTrackFilter, setCourseTrackFilter] = useState<string>('ALL');
  const [completedExtCourses, setCompletedExtCourses] = useState<string[]>([]);
  const [activeRoadmapIdx, setActiveRoadmapIdx] = useState(0);

  // 4. Capstone Exam & Certificate
  const [capAnswers, setCapAnswers] = useState<Record<string, number>>({});
  const [capCert, setCapCert] = useState<CapstoneCertState | null>(null);
  const [examStartedAt, setExamStartedAt] = useState<number | null>(null);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [certRoleTitle, setCertRoleTitle] = useState(
    String(user?.designation || user?.bw_role || 'Mortgage Advisor — UAE Private Client Desk'),
  );

  // 5. Shared Commission Earnings Lab
  const [splitPreset, setSplitPreset] = useState<'50/50' | '55/45' | '60/40' | 'custom'>('50/50');
  const [advisorSplitPct, setAdvisorSplitPct] = useState(50);
  const [dealsPerMonth, setDealsPerMonth] = useState(3);
  const [avgLoanAed, setAvgLoanAed] = useState(2_500_000);
  const [bankCommissionBps, setBankCommissionBps] = useState(85);
  const [referralSharePct, setReferralSharePct] = useState(0);

  // 6. Phrasebook / Encyclopedia / Formulas Sandbox / Labs
  const [refSubTab, setRefSubTab] = useState<'phrasebook' | 'formulas' | 'encyclopedia' | 'labs'>('phrasebook');
  const [phraseQ, setPhraseQ] = useState('');
  const [jargonQ, setJargonQ] = useState('');
  const [objectionChoice, setObjectionChoice] = useState<Record<string, number>>({});
  const [labChoice, setLabChoice] = useState<Record<string, number>>({});

  // Live CBUAE Formula Sandbox inputs
  const [sbSalary, setSbSalary] = useState(45_000);
  const [sbPropertyVal, setSbPropertyVal] = useState(3_000_000);
  const [sbLoan, setSbLoan] = useState(2_400_000);
  const [sbRate, setSbRate] = useState(3.99);
  const [sbYears, setSbYears] = useState(25);
  const [sbCards, setSbCards] = useState(60_000);
  const [sbOtherEmi, setSbOtherEmi] = useState(2_000);
  const [sbCtoCredits, setSbCtoCredits] = useState(6_000_000);
  const [sbCtoMargin, setSbCtoMargin] = useState(18);

  // Load persisted progress (localStorage + server sync)
  useEffect(() => {
    try {
      const savedVids = JSON.parse(localStorage.getItem(VIDEO_DONE_STORAGE_KEY) || '[]');
      if (Array.isArray(savedVids)) setCompletedVideos(savedVids);
      const savedExt = JSON.parse(localStorage.getItem(EXT_COURSES_STORAGE_KEY) || '[]');
      if (Array.isArray(savedExt)) setCompletedExtCourses(savedExt);
      const savedCap = JSON.parse(localStorage.getItem(CAPSTONE_STORAGE_KEY) || 'null');
      if (savedCap && typeof savedCap === 'object' && typeof savedCap.score === 'number') setCapCert(savedCap);
    } catch {
      /* ignore storage errors */
    }

    apiGet<{ progress?: Array<{ lesson_id: string }> }>('/api/academy')
      .then((res) => {
        if (!Array.isArray(res?.progress)) return;
        const serverIds = res.progress.map((p) => p.lesson_id);
        setCompletedVideos((prev) => Array.from(new Set([...prev, ...serverIds.filter((id) => id.startsWith('sales-'))])));
      })
      .catch(() => {});
  }, []);

  // Exam timer tick
  useEffect(() => {
    if (!examStartedAt || capCert?.passed) return;
    const id = window.setInterval(() => {
      setElapsedSec(Math.floor((Date.now() - examStartedAt) / 1000));
    }, 1000);
    return () => window.clearInterval(id);
  }, [examStartedAt, capCert?.passed]);

  const activeLesson = useMemo(
    () => SALES_CLASS_LESSONS.find((l) => l.id === activeLessonId) ?? SALES_CLASS_LESSONS[0]!,
    [activeLessonId],
  );

  const toggleVideoDone = useCallback(
    async (lessonId: string) => {
      const next = completedVideos.includes(lessonId)
        ? completedVideos.filter((x) => x !== lessonId)
        : [...completedVideos, lessonId];
      setCompletedVideos(next);
      try {
        localStorage.setItem(VIDEO_DONE_STORAGE_KEY, JSON.stringify(next));
      } catch {
        /* ignore */
      }
      if (next.includes(lessonId)) {
        try {
          await apiPost('/api/academy/progress', { course_id: 'sales-video-masterclass', lesson_id: lessonId });
          toast.success('Masterclass lesson marked complete');
        } catch {
          /* localStorage already updated */
        }
      }
    },
    [completedVideos, toast],
  );

  function toggleExtCourse(courseId: string) {
    setCompletedExtCourses((prev) => {
      const next = prev.includes(courseId) ? prev.filter((x) => x !== courseId) : [...prev, courseId];
      try {
        localStorage.setItem(EXT_COURSES_STORAGE_KEY, JSON.stringify(next));
      } catch {
        /* ignore */
      }
      return next;
    });
  }

  function copySnippet(id: string, text: string) {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedId(id);
    window.setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 1500);
  }

  async function submitCapstoneExam(e: React.FormEvent) {
    e.preventDefault();
    let correct = 0;
    for (const qItem of CAPSTONE_EXAM_QUESTIONS) {
      if (capAnswers[qItem.id] === qItem.correctIndex) correct++;
    }
    const total = CAPSTONE_EXAM_QUESTIONS.length;
    const scorePct = Math.round((correct / total) * 100);
    const passed = scorePct >= 80;
    const year = new Date().getFullYear();
    const certId = `BW-CERT-${year}-${String(user?.id || 1).padStart(2, '0')}${String(Date.now()).slice(-4)}`;

    const cert: CapstoneCertState = {
      score: correct,
      total,
      scorePct,
      passed,
      certId,
      awardedAt: new Date().toISOString().slice(0, 10),
      staffName: String(user?.name || 'Betterway Mortgage Advisor'),
      roleTitle: certRoleTitle,
    };
    setCapCert(cert);
    try {
      localStorage.setItem(CAPSTONE_STORAGE_KEY, JSON.stringify(cert));
    } catch {
      /* ignore */
    }
    try {
      await apiPost('/api/academy/quiz', { moduleId: 'capstone', answers: capAnswers });
    } catch {
      /* non-fatal */
    }
    if (passed) {
      toast.success(`CERTIFIED PASS (${scorePct}%) — Sovereign Certificate ${certId} issued!`);
    } else {
      toast.warn(`Score ${scorePct}% (${correct}/${total}) — 80% minimum required. Review coaching notes and retry.`);
    }
  }

  // Commission Simulator Math
  const commissionCalc = useMemo(() => {
    const grossPerDeal = avgLoanAed * (bankCommissionBps / 10_000);
    const partnerDeduction = grossPerDeal * (referralSharePct / 100);
    const houseNetPoolPerDeal = Math.max(0, grossPerDeal - partnerDeduction);
    const advisorPerDeal = houseNetPoolPerDeal * (advisorSplitPct / 100);
    const companyPerDeal = houseNetPoolPerDeal - advisorPerDeal;

    const monthlyAdvisor = advisorPerDeal * dealsPerMonth;
    const quarterlyAdvisor = monthlyAdvisor * 3;
    const annualAdvisor = monthlyAdvisor * 12;
    const annualVolume = avgLoanAed * dealsPerMonth * 12;
    const annualCompany = companyPerDeal * dealsPerMonth * 12;

    return {
      grossPerDeal,
      partnerDeduction,
      houseNetPoolPerDeal,
      advisorPerDeal,
      companyPerDeal,
      monthlyAdvisor,
      quarterlyAdvisor,
      annualAdvisor,
      annualVolume,
      annualCompany,
    };
  }, [avgLoanAed, bankCommissionBps, referralSharePct, advisorSplitPct, dealsPerMonth]);

  // Live Formula Sandbox Math
  const sandboxCalc = useMemo(() => {
    const emiToday = calcMonthlyEmi(sbLoan, sbRate, sbYears);
    const emiStressed = calcMonthlyEmi(sbLoan, sbRate + 2, sbYears);
    const cardLiability = sbCards * 0.05;
    const totalDebt = emiStressed + sbOtherEmi + cardLiability;
    const dbrPct = sbSalary > 0 ? (totalDebt / sbSalary) * 100 : 0;
    const ltvPct = sbPropertyVal > 0 ? (sbLoan / sbPropertyVal) * 100 : 0;
    const dldTransferFee = sbPropertyVal * 0.04 + 580;
    const dldMortgageReg = sbLoan * 0.0025 + 290;
    const earlyExitCap = Math.min(sbLoan * 0.01, 10_000) * 1.05;
    const ctoMonthly = (sbCtoCredits * (sbCtoMargin / 100)) / 12;
    return { emiToday, emiStressed, cardLiability, totalDebt, dbrPct, ltvPct, dldTransferFee, dldMortgageReg, earlyExitCap, ctoMonthly };
  }, [sbLoan, sbRate, sbYears, sbCards, sbOtherEmi, sbSalary, sbPropertyVal, sbCtoCredits, sbCtoMargin]);

  const filteredLibrary = useMemo(
    () => LIBRARY_ASSETS.filter((a) => libFilter === 'ALL' || a.category === libFilter),
    [libFilter],
  );

  const courseTracks = useMemo(
    () => Array.from(new Set(FREE_CERTIFIED_COURSES.map((c) => c.track))),
    [],
  );

  const filteredCourses = useMemo(
    () => FREE_CERTIFIED_COURSES.filter((c) => courseTrackFilter === 'ALL' || c.track === courseTrackFilter),
    [courseTrackFilter],
  );

  const filteredPhrases = useMemo(() => {
    const q = phraseQ.trim().toLowerCase();
    return MORTGAGE_ACADEMY_LIBRARY.phrasebook.filter(
      (p) => !q || `${p.en} ${p.ar} ${p.arRoman} ${p.hiRoman} ${p.urRoman} ${p.ru}`.toLowerCase().includes(q),
    );
  }, [phraseQ]);

  const filteredJargons = useMemo(() => {
    const q = jargonQ.trim().toLowerCase();
    return JARGONS_DICTIONARY.filter(
      (j) => !q || `${j.term} ${j.fullName} ${j.plainMeaning} ${j.category}`.toLowerCase().includes(q),
    );
  }, [jargonQ]);

  const videoProgressPct = Math.round((completedVideos.length / SALES_CLASS_LESSONS.length) * 100);
  const activeRoadmap = ROLE_CERTIFICATION_ROADMAPS[activeRoadmapIdx] ?? ROLE_CERTIFICATION_ROADMAPS[0]!;

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Certification · Video Masterclasses · Institutional Library"
        title="Betterway Mortgage Academy"
        subtitle="Course modules with tests, client scenarios, call scripts and how-to guides, plus videos, slide decks, certified courses and the final exam."
        badge={<GraduationCap className="w-5 h-5 text-[#0E6954]" />}
        actions={
          <div className="flex flex-wrap items-center gap-2 no-print">
            <StatusPill label={`Videos: ${completedVideos.length}/${SALES_CLASS_LESSONS.length} (${videoProgressPct}%)`} tone="emerald" />
            {capCert?.passed && <StatusPill label={`Certified · ${capCert.certId}`} tone="gold" />}
          </div>
        }
      />

      {/* Sovereign Academy Tab Rail */}
      <div className="no-print">
        <AnimatedTabRail
          layoutIdPrefix="academy-main-tabs"
          value={tab}
          onChange={setTab}
          tabs={[
            { id: 'modules', label: 'Course Modules', icon: <BookOpen className="w-3.5 h-3.5" />, count: ACADEMY_MODULES.length },
            { id: 'scenarios', label: 'Client Scenarios', icon: <Target className="w-3.5 h-3.5" />, count: CLIENT_SCENARIOS.length },
            { id: 'scripts', label: 'Call Scripts', icon: <MessageSquareWarning className="w-3.5 h-3.5" />, count: CALL_SCRIPTS.length },
            { id: 'howto', label: 'How to Use OS & App', icon: <CheckCircle2 className="w-3.5 h-3.5" />, count: HOW_TO_GUIDES.length },
            { id: 'videos', label: 'Video Masterclasses', icon: <Video className="w-3.5 h-3.5" />, count: SALES_CLASS_LESSONS.length },
            { id: 'library', label: 'Slide Decks & Playbooks', icon: <Download className="w-3.5 h-3.5" />, count: LIBRARY_ASSETS.length },
            { id: 'courses', label: '18 Courses & 30-60-90', icon: <FileBadge2 className="w-3.5 h-3.5" />, count: FREE_CERTIFIED_COURSES.length },
            { id: 'capstone', label: '12-Q Capstone & Certificate', icon: <Trophy className="w-3.5 h-3.5" />, count: CAPSTONE_EXAM_QUESTIONS.length },
            { id: 'commission', label: 'Commission Earnings Lab', icon: <HandCoins className="w-3.5 h-3.5" /> },
            { id: 'phrasebook', label: 'Languages & Formulas', icon: <Languages className="w-3.5 h-3.5" /> },
          ]}
        />
      </div>

      {/* ================================================================
          TAB 1: VIDEO MASTERCLASSES (6 REAL HD MP4 + REAL POSTERS)
         ================================================================ */}
      {tab === 'modules' && <ModulesTab />}
      {tab === 'scenarios' && <ScenariosTab />}
      {tab === 'scripts' && <ScriptsTab />}
      {tab === 'howto' && <HowToTab />}
      {tab === 'videos' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <div className="lg:col-span-2 space-y-4">
            <SectionCard
              title={`Lesson ${activeLesson.number} — ${activeLesson.title}`}
              subtitle={`${activeLesson.level} · ${activeLesson.durationMin} min · ${activeLesson.videoDurationLabel}`}
              actions={
                <CorporateActionButton
                  variant={completedVideos.includes(activeLesson.id) ? 'gold' : 'primary'}
                  size="sm"
                  icon={<CheckCircle2 className="w-3.5 h-3.5" />}
                  onClick={() => void toggleVideoDone(activeLesson.id)}
                >
                  {completedVideos.includes(activeLesson.id) ? 'Completed ✓' : 'Mark Watched'}
                </CorporateActionButton>
              }
            >
              <div className="space-y-4">
                <div className="rounded-2xl overflow-hidden bg-[#070E1A] border border-[#D7B158]/35">
                  <video
                    key={activeLesson.videoUrl}
                    controls
                    playsInline
                    preload="metadata"
                    poster={activeLesson.posterUrl}
                    className="w-full aspect-video bg-black"
                  >
                    <source src={activeLesson.videoUrl} type="video/mp4" />
                  </video>
                </div>

                {/* Key Takeaways & Objectives */}
                <div className="rounded-xl bg-[#0E6954]/8 border border-[#0E6954]/20 p-4 space-y-2 text-xs">
                  <div className="font-extrabold uppercase tracking-wider text-[11px] text-[#0E6954] dark:text-[#8ADBC4]">
                    Key Takeaways & Learning Objectives
                  </div>
                  <ul className="space-y-1.5">
                    {activeLesson.learningObjectives.map((obj) => (
                      <li key={obj} className="flex items-start gap-2">
                        <Target className="w-3.5 h-3.5 text-[#0E6954] shrink-0 mt-0.5" />
                        <span>{obj}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                {/* Transcript / Structured Lesson Sections */}
                <div className="space-y-3 text-xs">
                  {activeLesson.sections.map((sec) => (
                    <div key={sec.heading} className="p-3.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] space-y-1.5">
                      <h4 className="font-bold text-sm">{sec.heading}</h4>
                      {sec.body.map((para, idx) => (
                        <p key={idx} className="leading-relaxed opacity-90">
                          {para}
                        </p>
                      ))}
                      {sec.bullets && (
                        <ul className="list-disc pl-4 space-y-1 pt-1 opacity-85">
                          {sec.bullets.map((b, idx) => (
                            <li key={idx}>{b}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                  ))}
                </div>

                {/* Word-for-word Call Script */}
                <div className="bw-glossy-black p-4 rounded-2xl space-y-2 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold uppercase tracking-wider text-[#ECD9A2] text-[11px]">
                      {activeLesson.callDialogueTitle}
                    </span>
                    <button
                      type="button"
                      onClick={() => copySnippet(activeLesson.id, activeLesson.callDialogue)}
                      className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Copy className="w-3 h-3" /> {copiedId === activeLesson.id ? 'Copied ✓' : 'Copy Script'}
                    </button>
                  </div>
                  <p className="italic text-slate-100 leading-relaxed">{activeLesson.callDialogue}</p>
                </div>

                {/* Lesson Mastery Check */}
                <div className="space-y-2.5 text-xs">
                  <div className="font-extrabold text-sm">Lesson {activeLesson.number} Quick Check</div>
                  {activeLesson.quiz.map((qItem, qi) => {
                    const picked = lessonQuizPicks[qItem.id];
                    const answered = picked !== undefined;
                    const right = picked === qItem.correctIndex;
                    return (
                      <div key={qItem.id} className="p-3.5 rounded-xl border border-[var(--bwos-border,rgba(7,14,26,0.12))] space-y-2">
                        <div className="font-bold">
                          {qi + 1}. {qItem.question}
                        </div>
                        <div className="space-y-1.5">
                          {qItem.options.map((opt, oi) => (
                            <button
                              key={opt}
                              type="button"
                              onClick={() => setLessonQuizPicks((prev) => ({ ...prev, [qItem.id]: oi }))}
                              className={`w-full text-left px-3 py-2 rounded-lg border cursor-pointer ${
                                answered && oi === qItem.correctIndex
                                  ? 'border-[#0E6954] bg-[#0E6954]/12 font-bold'
                                  : answered && picked === oi && !right
                                    ? 'border-rose-500 bg-rose-500/10'
                                    : 'border-transparent bg-[var(--bwos-surface-2,#F6F4EF)] hover:border-[#D7B158]'
                              }`}
                            >
                              {opt}
                            </button>
                          ))}
                        </div>
                        {answered && (
                          <div className={`text-[11px] font-semibold ${right ? 'text-[#0E6954]' : 'text-rose-600'}`}>
                            {right ? 'Correct — ' : 'Review — '}
                            {qItem.explanation}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </SectionCard>
          </div>

          <div className="space-y-4">
            <SectionCard title="Masterclass Curriculum (6 HD)" subtitle={`${completedVideos.length}/${SALES_CLASS_LESSONS.length} completed`}>
              <div className="space-y-2">
                {SALES_CLASS_LESSONS.map((lesson) => {
                  const isActive = lesson.id === activeLesson.id;
                  const isDone = completedVideos.includes(lesson.id);
                  return (
                    <button
                      key={lesson.id}
                      type="button"
                      onClick={() => setActiveLessonId(lesson.id)}
                      className={`w-full text-left p-3 rounded-xl border transition cursor-pointer flex items-start gap-2.5 ${
                        isActive
                          ? 'bg-[#0E6954] text-white border-[#D7B158]/60 shadow-sm'
                          : 'bg-[var(--bwos-surface-2,#F6F4EF)] border-transparent hover:border-[#0E6954]/40'
                      }`}
                    >
                      <PlayCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-bold leading-snug">
                          {lesson.number}. {lesson.title}
                        </div>
                        <div className={`text-[10.5px] mt-0.5 flex items-center gap-2 ${isActive ? 'text-emerald-100' : 'opacity-70'}`}>
                          <span>{lesson.level}</span>
                          <span>• {lesson.durationMin}m</span>
                          {isDone && <span className="font-bold">• ✓ Done</span>}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </SectionCard>

            <SectionCard title="Dubai Deal Case Study">
              <div className="space-y-2 text-xs">
                <p><strong>Profile:</strong> {activeLesson.dubaiCaseStudy.profile}</p>
                <p><strong>Challenge:</strong> {activeLesson.dubaiCaseStudy.challenge}</p>
                <p><strong>Betterway Solution:</strong> {activeLesson.dubaiCaseStudy.betterwaySolution}</p>
                <p className="font-semibold text-[#0E6954] dark:text-[#8ADBC4]">
                  <strong>Outcome:</strong> {activeLesson.dubaiCaseStudy.financialOutcome}
                </p>
              </div>
            </SectionCard>
          </div>
        </div>
      )}

      {/* ================================================================
          TAB 2: SLIDE DECKS & PLAYBOOK LIBRARY (11 REAL PPTX & PDF FILES)
         ================================================================ */}
      {tab === 'library' && (
        <SectionCard
          title={`Corporate Training Decks & Playbook Library (${filteredLibrary.length} Official Assets)`}
          subtitle="Direct downloads to verified PowerPoint (.pptx) decks and PDF playbooks stored in Betterway Academy."
          actions={
            <AnimatedTabRail
              layoutIdPrefix="academy-lib-filter"
              value={libFilter}
              onChange={setLibFilter}
              tabs={[
                { id: 'ALL', label: 'All Assets', count: LIBRARY_ASSETS.length },
                { id: 'PPTX Slide Decks', label: 'PPTX Decks', count: 7 },
                { id: 'PDF Playbooks', label: 'PDF Playbooks', count: 4 },
              ]}
            />
          }
        >
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {filteredLibrary.map((asset) => (
              <SpotlightSurface key={asset.id} className="rounded-2xl">
                <div className="h-full p-4 rounded-2xl border border-[var(--bwos-border,rgba(7,14,26,0.1))] bg-[var(--bwos-surface-2,#F6F4EF)] flex flex-col justify-between gap-3">
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <StatusPill label={asset.fileType} tone={asset.fileType === 'PPTX' ? 'gold' : 'emerald'} />
                      <span className="text-[10.5px] font-semibold opacity-70">{asset.category}</span>
                    </div>
                    <div className="text-sm font-extrabold leading-snug">{asset.title}</div>
                    <p className="text-xs opacity-80 leading-relaxed">{asset.subtitle}</p>
                  </div>

                  <div className="pt-2 border-t border-[var(--bwos-border,rgba(7,14,26,0.08))] flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-[#8A6518] dark:text-[#ECD9A2]">{asset.meta}</span>
                    <a
                      href={asset.href}
                      download
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#0E6954] text-white text-xs font-bold hover:brightness-110 transition"
                    >
                      <Download className="w-3.5 h-3.5" /> Download {asset.fileType}
                    </a>
                  </div>
                </div>
              </SpotlightSurface>
            ))}
          </div>
        </SectionCard>
      )}

      {/* ================================================================
          TAB 3: 18 FREE CERTIFIED COURSES & 30-60-90 ROADMAPS
         ================================================================ */}
      {tab === 'courses' && (
        <div className="space-y-5">
          {/* 30-60-90 Day Role Certification Roadmaps */}
          <SectionCard
            title="30-60-90 Day Advisor & Leadership Certification Roadmaps"
            subtitle="Structured onboarding milestones across Days 1–30, Days 31–60, and Days 61–90."
            actions={
              <select
                value={activeRoadmapIdx}
                onChange={(e) => setActiveRoadmapIdx(Number(e.target.value))}
                aria-label="Select role roadmap"
                className="h-9 px-3 rounded-xl text-xs bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
              >
                {ROLE_CERTIFICATION_ROADMAPS.map((r, idx) => (
                  <option key={r.position} value={idx}>
                    {r.position}
                  </option>
                ))}
              </select>
            }
          >
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
              <div className="p-4 rounded-2xl bg-[#0E6954]/8 border border-[#0E6954]/25 space-y-2">
                <StatusPill label="Days 1 – 30 · Foundation" tone="emerald" />
                <ul className="space-y-1.5 pt-1">
                  {activeRoadmap.day30.map((item) => (
                    <li key={item} className="flex items-start gap-2">
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#0E6954] shrink-0 mt-0.5" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <div className="p-4 rounded-2xl bg-[#D7B158]/10 border border-[#D7B158]/30 space-y-2">
                <StatusPill label="Days 31 – 60 · Execution" tone="gold" />
                <ul className="space-y-1.5 pt-1">
                  {activeRoadmap.day60.map((item) => (
                    <li key={item} className="flex items-start gap-2">
                      <Target className="w-3.5 h-3.5 text-[#8A6518] dark:text-[#D7B158] shrink-0 mt-0.5" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <div className="p-4 rounded-2xl bg-[#070E1A] text-white border border-[#D7B158]/40 space-y-2">
                <StatusPill label="Days 61 – 90 · Sovereign Mastery" tone="navy" />
                <ul className="space-y-1.5 pt-1">
                  {activeRoadmap.day90.map((item) => (
                    <li key={item} className="flex items-start gap-2">
                      <Sparkles className="w-3.5 h-3.5 text-[#D7B158] shrink-0 mt-0.5" />
                      <span className="text-slate-100">{item}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </SectionCard>

          {/* 18 Verified Free External Certified Courses */}
          <SectionCard
            title={`18 Free Certified Courses (${completedExtCourses.length}/${FREE_CERTIFIED_COURSES.length} Completed)`}
            subtitle="Curated zero-cost credentials across Consultative Sales, Credit Finance, UAE AML/CFT, Digital Brand & Negotiation."
            actions={
              <select
                value={courseTrackFilter}
                onChange={(e) => setCourseTrackFilter(e.target.value)}
                aria-label="Filter courses by track"
                className="h-9 px-3 rounded-xl text-xs bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
              >
                <option value="ALL">All 5 Tracks ({FREE_CERTIFIED_COURSES.length})</option>
                {courseTracks.map((tr) => (
                  <option key={tr} value={tr}>
                    {tr}
                  </option>
                ))}
              </select>
            }
          >
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 text-xs">
              {filteredCourses.map((course) => {
                const done = completedExtCourses.includes(course.id);
                return (
                  <div
                    key={course.id}
                    className={`p-4 rounded-2xl border flex flex-col justify-between gap-3 ${
                      done
                        ? 'bg-[#0E6954]/8 border-[#0E6954]/40'
                        : 'bg-[var(--bwos-surface-2,#F6F4EF)] border-[var(--bwos-border,rgba(7,14,26,0.1))]'
                    }`}
                  >
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <StatusPill
                          label={course.priority}
                          tone={course.priority.startsWith('Mandatory') ? 'red' : course.priority.startsWith('Recommended') ? 'gold' : 'slate'}
                        />
                        <span className="text-[10.5px] font-mono opacity-70">{course.duration}</span>
                      </div>
                      <div className="font-extrabold text-sm leading-snug">{course.title}</div>
                      <div className="text-[11px] font-semibold text-[#0E6954] dark:text-[#8ADBC4]">
                        {course.provider} · {course.credentialType}
                      </div>
                      <p className="opacity-80 leading-relaxed">{course.whyItMattersAtBetterway}</p>
                    </div>
                    <div className="pt-2 border-t border-[var(--bwos-border,rgba(7,14,26,0.08))] flex items-center justify-between gap-2">
                      <a
                        href={course.url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 font-bold text-[#0E6954] dark:text-[#D7B158] hover:underline"
                      >
                        Open Free Course <ExternalLink className="w-3 h-3" />
                      </a>
                      <button
                        type="button"
                        onClick={() => toggleExtCourse(course.id)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                          done ? 'bg-[#0E6954] text-white' : 'bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.15))]'
                        }`}
                      >
                        {done ? 'Completed ✓' : 'Mark Done'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </SectionCard>
        </div>
      )}

      {/* ================================================================
          TAB 4: 12-QUESTION CAPSTONE EXAM & PRINTABLE SOVEREIGN CERTIFICATE
         ================================================================ */}
      {tab === 'capstone' && (
        <div className="space-y-5">
          {/* Printable Sovereign Certificate */}
          {capCert?.passed && (
            <div
              data-testid="academy-sovereign-certificate"
              className="bw-glossy-black p-6 sm:p-10 rounded-3xl border-2 border-[#D7B158] text-center space-y-4 shadow-2xl"
            >
              <div className="inline-flex items-center gap-2 px-4 py-1 rounded-full bg-[#0E6954]/35 border border-[#D7B158]/60 text-[11px] font-bold tracking-widest uppercase text-[#ECD9A2]">
                <BadgeCheck className="w-4 h-4 text-[#D7B158]" /> Betterway Mortgage Broker Est. · DIFC Dubai
              </div>
              <div className="space-y-1">
                <div className="text-xs uppercase tracking-[0.25em] text-[#D7B158] font-bold">
                  Sovereign Certificate of Completion
                </div>
                <h2 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
                  Certified UAE Mortgage Advisory Specialist
                </h2>
              </div>
              <div className="py-3 border-y border-[#D7B158]/30 max-w-xl mx-auto space-y-1">
                <div className="text-xs text-slate-300 uppercase tracking-wider">Awarded To</div>
                <div className="text-xl sm:text-2xl font-extrabold text-[#ECD9A2]">{capCert.staffName}</div>
                <div className="text-xs text-slate-200">{capCert.roleTitle}</div>
              </div>
              <p className="text-xs text-slate-200 max-w-2xl mx-auto leading-relaxed">
                Successfully passed the 12-Question Betterway CBUAE, DLD, Islamic Finance, Co-Borrower 1:1 Parity &amp;
                Zero-Conflict Underwriting Capstone Examination with a verified score of{' '}
                <strong className="text-[#6EE7B7]">
                  {capCert.score}/{capCert.total} ({capCert.scorePct}%)
                </strong>
                .
              </p>
              <div className="flex flex-wrap items-center justify-center gap-6 text-[11px] font-mono text-slate-300 pt-2">
                <span>Certificate ID: <strong className="text-[#D7B158]">{capCert.certId}</strong></span>
                <span>Issued: <strong className="text-white">{capCert.awardedAt}</strong></span>
                <span>Status: <strong className="text-[#6EE7B7]">VERIFIED PASS (≥80%)</strong></span>
              </div>
              <div className="pt-3 flex justify-center gap-3 no-print">
                <CorporateActionButton
                  variant="gold"
                  size="md"
                  icon={<Printer className="w-4 h-4" />}
                  onClick={() => window.print()}
                >
                  Print / Save PDF Certificate
                </CorporateActionButton>
              </div>
            </div>
          )}

          <SectionCard
            title="12-Question CBUAE & DLD Mortgage Capstone Examination"
            subtitle="Pass threshold: ≥80% (10/12 correct). Instant grading & Sovereign Certificate issuance."
            actions={
              <div className="flex flex-wrap items-center gap-2 text-xs no-print">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[var(--bwos-surface-2,#F6F4EF)] font-mono">
                  <Clock className="w-3.5 h-3.5 text-[#0E6954]" />
                  {String(Math.floor(elapsedSec / 60)).padStart(2, '0')}:{String(elapsedSec % 60).padStart(2, '0')}
                </span>
                <input
                  value={certRoleTitle}
                  onChange={(e) => setCertRoleTitle(e.target.value)}
                  placeholder="Title on Certificate"
                  aria-label="Title on Certificate"
                  className="h-8 px-2.5 rounded-lg bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                />
              </div>
            }
          >
            <form onSubmit={submitCapstoneExam} className="space-y-4 no-print">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                {CAPSTONE_EXAM_QUESTIONS.map((qItem, idx) => {
                  const picked = capAnswers[qItem.id];
                  const graded = Boolean(capCert);
                  const isCorrect = picked === qItem.correctIndex;
                  return (
                    <div
                      key={qItem.id}
                      className="p-4 rounded-2xl border border-[var(--bwos-border,rgba(7,14,26,0.1))] bg-[var(--bwos-surface-2,#F6F4EF)] space-y-2.5"
                    >
                      <div className="font-bold text-[13px]">
                        {idx + 1}. {qItem.question}
                      </div>
                      <div className="space-y-1.5">
                        {qItem.options.map((opt, oi) => {
                          const selected = picked === oi;
                          return (
                            <button
                              key={opt}
                              type="button"
                              onClick={() => {
                                if (!examStartedAt) setExamStartedAt(Date.now());
                                setCapAnswers((prev) => ({ ...prev, [qItem.id]: oi }));
                              }}
                              className={`w-full text-left px-3 py-2 rounded-xl border transition cursor-pointer ${
                                graded && oi === qItem.correctIndex
                                  ? 'border-[#0E6954] bg-[#0E6954]/14 font-bold'
                                  : graded && selected && !isCorrect
                                    ? 'border-rose-500 bg-rose-500/10'
                                    : selected
                                      ? 'border-[#0E6954] bg-[#0E6954]/10 font-semibold'
                                      : 'border-transparent bg-[var(--bwos-surface,#FFFFFF)] hover:border-[#D7B158]'
                              }`}
                            >
                              {opt}
                            </button>
                          );
                        })}
                      </div>
                      {graded && (
                        <div className={`text-[11px] font-semibold ${isCorrect ? 'text-[#0E6954]' : 'text-rose-600'}`}>
                          {qItem.explanation}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                <div className="text-xs opacity-75">
                  Answered: <strong className="font-mono">{Object.keys(capAnswers).length}/{CAPSTONE_EXAM_QUESTIONS.length}</strong>
                  {capCert && (
                    <span className="ml-3 font-bold">
                      Last Score: {capCert.score}/{capCert.total} ({capCert.scorePct}%) — {capCert.passed ? 'CERTIFIED PASS' : 'RETRY'}
                    </span>
                  )}
                </div>
                <CorporateActionButton type="submit" variant="obsidian" size="md" icon={<Award className="w-4 h-4" />}>
                  Grade 12-Question Capstone Exam
                </CorporateActionButton>
              </div>
            </form>
          </SectionCard>
        </div>
      )}

      {/* ================================================================
          TAB 5: SHARED COMMISSION EARNINGS LAB
         ================================================================ */}
      {tab === 'commission' && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <MetricTile label="Monthly Advisor Take-Home" value={fmtAed(commissionCalc.monthlyAdvisor)} hint={`${dealsPerMonth} deals/mo @ ${advisorSplitPct}%`} tone="emerald" />
            <MetricTile label="Quarterly Take-Home" value={fmtAed(commissionCalc.quarterlyAdvisor)} hint="3-month cumulative payout" tone="gold" />
            <MetricTile label="Annual Advisor Earnings" value={fmtAed(commissionCalc.annualAdvisor)} hint={`${fmtAed(commissionCalc.annualVolume, true)} funded volume`} tone="navy" />
            <MetricTile label="Per-Deal Net Advisor Share" value={fmtAed(commissionCalc.advisorPerDeal)} hint={`Gross DSA: ${fmtAed(commissionCalc.grossPerDeal)}`} tone="default" />
          </div>

          <SectionCard
            title="Interactive Shared Commission Earnings Simulator"
            subtitle="Model 50/50 standard & tiered performance splits across UAE bank DSA basis points (bps)."
          >
            <div className="space-y-5 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                {(
                  [
                    { id: '50/50', label: '50 / 50 Standard Split', pct: 50 },
                    { id: '55/45', label: '55 / 45 Senior Tier', pct: 55 },
                    { id: '60/40', label: '60 / 40 Sovereign Top Producer', pct: 60 },
                  ] as const
                ).map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => {
                      setSplitPreset(preset.id);
                      setAdvisorSplitPct(preset.pct);
                    }}
                    className={`px-3 py-1.5 rounded-xl border font-bold cursor-pointer transition ${
                      splitPreset === preset.id
                        ? 'bg-[#0E6954] text-white border-[#D7B158]/50'
                        : 'bg-[var(--bwos-surface-2,#F6F4EF)] border-[var(--bwos-border,rgba(7,14,26,0.12))]'
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
                <label className="space-y-1">
                  <span className="font-semibold block">Monthly Disbursed Deals</span>
                  <input
                    type="number"
                    min={1}
                    max={30}
                    value={dealsPerMonth}
                    onChange={(e) => setDealsPerMonth(Math.max(1, Number(e.target.value) || 1))}
                    className="w-full h-10 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-semibold block">Average Loan Size (AED)</span>
                  <input
                    type="number"
                    step={100000}
                    min={200000}
                    value={avgLoanAed}
                    onChange={(e) => setAvgLoanAed(Math.max(0, Number(e.target.value) || 0))}
                    className="w-full h-10 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-semibold block">Bank DSA Commission (bps)</span>
                  <input
                    type="number"
                    min={25}
                    max={150}
                    value={bankCommissionBps}
                    onChange={(e) => setBankCommissionBps(Math.max(0, Number(e.target.value) || 0))}
                    className="w-full h-10 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                  />
                  <span className="text-[10.5px] opacity-70">{(bankCommissionBps / 100).toFixed(2)}% of loan</span>
                </label>
                <label className="space-y-1">
                  <span className="font-semibold block">Advisor Split (%)</span>
                  <input
                    type="number"
                    min={10}
                    max={80}
                    value={advisorSplitPct}
                    onChange={(e) => {
                      setSplitPreset('custom');
                      setAdvisorSplitPct(Math.min(80, Math.max(10, Number(e.target.value) || 50)));
                    }}
                    className="w-full h-10 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-semibold block">Partner Referral Share (%)</span>
                  <input
                    type="number"
                    min={0}
                    max={50}
                    value={referralSharePct}
                    onChange={(e) => setReferralSharePct(Math.min(50, Math.max(0, Number(e.target.value) || 0)))}
                    className="w-full h-10 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                  />
                </label>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 p-4 rounded-2xl bg-[#070E1A] text-white border border-[#D7B158]/35">
                <div>
                  <div className="text-[10.5px] uppercase tracking-wider text-slate-400">Gross Bank DSA / Deal</div>
                  <div className="text-lg font-mono font-bold text-[#ECD9A2]">{fmtAed(commissionCalc.grossPerDeal)}</div>
                  <div className="text-[11px] text-slate-300">
                    Partner Deduction: {fmtAed(commissionCalc.partnerDeduction)}
                  </div>
                </div>
                <div>
                  <div className="text-[10.5px] uppercase tracking-wider text-slate-400">Betterway Net Pool / Deal</div>
                  <div className="text-lg font-mono font-bold text-white">{fmtAed(commissionCalc.houseNetPoolPerDeal)}</div>
                  <div className="text-[11px] text-[#6EE7B7]">
                    Advisor ({advisorSplitPct}%): {fmtAed(commissionCalc.advisorPerDeal)}
                  </div>
                </div>
                <div>
                  <div className="text-[10.5px] uppercase tracking-wider text-slate-400">Annual Betterway House Contribution</div>
                  <div className="text-lg font-mono font-bold text-[#D7B158]">{fmtAed(commissionCalc.annualCompany)}</div>
                  <div className="text-[11px] text-slate-300">
                    Total Annual Volume: {fmtAed(commissionCalc.annualVolume, true)}
                  </div>
                </div>
              </div>
            </div>
          </SectionCard>
        </div>
      )}

      {/* ================================================================
          TAB 6: CLIENT LANGUAGES PHRASEBOOK, FORMULAS SANDBOX, ENCYCLOPEDIA & LABS
         ================================================================ */}
      {tab === 'phrasebook' && (
        <div className="space-y-5">
          <AnimatedTabRail
            layoutIdPrefix="academy-ref-sub"
            value={refSubTab}
            onChange={setRefSubTab}
            tabs={[
              { id: 'phrasebook', label: '6-Language Client Phrasebook', icon: <Languages className="w-3.5 h-3.5" />, count: MORTGAGE_ACADEMY_LIBRARY.phrasebook.length + EXTRA_LANGUAGE_SCRIPTS.length },
              { id: 'formulas', label: 'CBUAE Formulas Sandbox', icon: <Calculator className="w-3.5 h-3.5" />, count: MORTGAGE_FORMULAS.length },
              { id: 'encyclopedia', label: 'Encyclopedia & 68 Jargons', icon: <BookOpen className="w-3.5 h-3.5" />, count: JARGONS_DICTIONARY.length },
              { id: 'labs', label: 'Objection Sims & Deal Labs', icon: <MessageSquareWarning className="w-3.5 h-3.5" />, count: OBJECTION_SIMULATOR_SCENARIOS.length + INTERACTIVE_DEAL_LABS.length },
            ]}
          />

          {refSubTab === 'phrasebook' && (
            <div className="space-y-4">
              <SectionCard
                title="Client Languages Phrasebook (English · Arabic · Hindi · Urdu · Russian · Tagalog · Chinese)"
                subtitle="Greet clients respectfully in their native language before transitioning to advisory English or Arabic."
                actions={
                  <div className="flex items-center gap-2">
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 opacity-55" />
                      <input
                        type="search"
                        value={phraseQ}
                        onChange={(e) => setPhraseQ(e.target.value)}
                        placeholder="Search phrases…"
                        className="h-8 pl-8 pr-3 rounded-lg text-xs bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                      />
                    </div>
                    <a
                      href="/academy/library/client-phrasebook.pdf"
                      download
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#0E6954] text-white text-xs font-bold"
                    >
                      <Download className="w-3.5 h-3.5" /> PDF Guide
                    </a>
                  </div>
                }
              >
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                  {filteredPhrases.map((p) => (
                    <div key={p.en} className="p-3.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="font-bold text-sm">{p.en}</div>
                        <button
                          type="button"
                          onClick={() => copySnippet(p.en, `${p.en}\n${p.ar}`)}
                          className="text-[10.5px] font-bold text-[#0E6954] cursor-pointer shrink-0"
                        >
                          {copiedId === p.en ? 'Copied ✓' : 'Copy'}
                        </button>
                      </div>
                      <div dir="rtl" lang="ar" className="text-base font-semibold text-right text-[#0A4A3E] dark:text-[#8ADBC4]">
                        {p.ar}
                      </div>
                      <div className="space-y-0.5 text-[11px] opacity-85">
                        <div><strong>Arabic:</strong> {p.arRoman}</div>
                        <div><strong>Hindi:</strong> {p.hiRoman}</div>
                        <div><strong>Urdu:</strong> {p.urRoman}</div>
                        <div><strong>Russian:</strong> {p.ru}</div>
                      </div>
                    </div>
                  ))}
                </div>
              </SectionCard>

              <SectionCard title="Tagalog & Mandarin Chinese UAE Mortgage Advisory Scripts">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                  {EXTRA_LANGUAGE_SCRIPTS.map((s) => (
                    <div key={s.en} className="p-3.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] space-y-2">
                      <div className="font-bold text-sm">{s.en}</div>
                      <div><strong>Tagalog:</strong> {s.tagalog}</div>
                      <div><strong>Chinese (中文):</strong> {s.chinese}</div>
                      <div className="text-[11px] opacity-75"><strong>Pinyin:</strong> {s.chinesePinyin}</div>
                    </div>
                  ))}
                </div>
              </SectionCard>
            </div>
          )}

          {refSubTab === 'formulas' && (
            <div className="space-y-4">
              <SectionCard
                title="Live CBUAE DBR / LTV / EIBOR / DLD Quick-Formula Verifier"
                subtitle="Verify borrower numbers live during discovery calls before building formal 3-bank proposals."
              >
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 text-xs mb-4">
                  <label className="space-y-1">
                    <span className="font-semibold block">Monthly Salary (AED)</span>
                    <input type="number" value={sbSalary} onChange={(e) => setSbSalary(Number(e.target.value) || 0)} className="w-full h-9 px-2.5 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]" />
                  </label>
                  <label className="space-y-1">
                    <span className="font-semibold block">Property Value (AED)</span>
                    <input type="number" value={sbPropertyVal} onChange={(e) => setSbPropertyVal(Number(e.target.value) || 0)} className="w-full h-9 px-2.5 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]" />
                  </label>
                  <label className="space-y-1">
                    <span className="font-semibold block">Loan Amount (AED)</span>
                    <input type="number" value={sbLoan} onChange={(e) => setSbLoan(Number(e.target.value) || 0)} className="w-full h-9 px-2.5 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]" />
                  </label>
                  <label className="space-y-1">
                    <span className="font-semibold block">Offered Rate (%)</span>
                    <input type="number" step="0.05" value={sbRate} onChange={(e) => setSbRate(Number(e.target.value) || 0)} className="w-full h-9 px-2.5 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]" />
                  </label>
                  <label className="space-y-1">
                    <span className="font-semibold block">Tenure (Years)</span>
                    <input type="number" min={1} max={25} value={sbYears} onChange={(e) => setSbYears(Math.min(25, Math.max(1, Number(e.target.value) || 25)))} className="w-full h-9 px-2.5 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]" />
                  </label>
                  <label className="space-y-1">
                    <span className="font-semibold block">Credit Card Limits (AED)</span>
                    <input type="number" value={sbCards} onChange={(e) => setSbCards(Number(e.target.value) || 0)} className="w-full h-9 px-2.5 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]" />
                  </label>
                  <label className="space-y-1">
                    <span className="font-semibold block">Other Monthly EMIs (AED)</span>
                    <input type="number" value={sbOtherEmi} onChange={(e) => setSbOtherEmi(Number(e.target.value) || 0)} className="w-full h-9 px-2.5 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]" />
                  </label>
                  <label className="space-y-1">
                    <span className="font-semibold block">12M CTO Credits (SE)</span>
                    <input type="number" value={sbCtoCredits} onChange={(e) => setSbCtoCredits(Number(e.target.value) || 0)} className="w-full h-9 px-2.5 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]" />
                  </label>
                  <label className="space-y-1">
                    <span className="font-semibold block">Industry Profit Margin (%)</span>
                    <input type="number" value={sbCtoMargin} onChange={(e) => setSbCtoMargin(Number(e.target.value) || 0)} className="w-full h-9 px-2.5 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]" />
                  </label>
                </div>

                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                  <MetricTile label="Monthly EMI (Contract)" value={fmtAed(sandboxCalc.emiToday)} hint={`Stressed (+2%): ${fmtAed(sandboxCalc.emiStressed)}`} tone="navy" />
                  <MetricTile
                    label="CBUAE Stressed DBR"
                    value={`${sandboxCalc.dbrPct.toFixed(1)}%`}
                    hint={sandboxCalc.dbrPct <= 50 ? 'PASS (≤ 50% CBUAE Cap)' : 'OVER 50% — Reduce cards/loan'}
                    tone={sandboxCalc.dbrPct <= 50 ? 'emerald' : 'red'}
                  />
                  <MetricTile
                    label="LTV Ratio"
                    value={`${sandboxCalc.ltvPct.toFixed(1)}%`}
                    hint={`Card 5% DBR: ${fmtAed(sandboxCalc.cardLiability)}/mo`}
                    tone={sandboxCalc.ltvPct <= 80 ? 'gold' : 'red'}
                  />
                  <MetricTile
                    label="DLD Transfer + Mortgage Reg"
                    value={fmtAed(sandboxCalc.dldTransferFee + sandboxCalc.dldMortgageReg)}
                    hint={`Exit Cap: ${fmtAed(sandboxCalc.earlyExitCap)} · CTO: ${fmtAed(sandboxCalc.ctoMonthly)}/mo`}
                    tone="default"
                  />
                </div>
              </SectionCard>

              <SectionCard title={`Official UAE Mortgage Formula Reference (${MORTGAGE_FORMULAS.length})`}>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                  {MORTGAGE_FORMULAS.map((f) => (
                    <div key={f.id} className="p-3.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] space-y-1">
                      <div className="font-bold text-sm text-[#0E6954] dark:text-[#8ADBC4]">{f.name}</div>
                      <div className="font-mono text-[11px] bg-[#070E1A] text-[#ECD9A2] px-2.5 py-1.5 rounded-lg">{f.formulaText}</div>
                      <p className="opacity-85">{f.plainExplanation}</p>
                      <p className="text-[11px] opacity-75"><strong>Example:</strong> {f.workedExample}</p>
                    </div>
                  ))}
                </div>
              </SectionCard>
            </div>
          )}

          {refSubTab === 'encyclopedia' && (
            <div className="space-y-4">
              <SectionCard title={`UAE Mortgage Encyclopedia (${ENCYCLOPEDIA_ARTICLES.length} Guides)`}>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                  {ENCYCLOPEDIA_ARTICLES.map((art) => (
                    <div key={art.id} className="p-4 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-sm">{art.title}</span>
                        <StatusPill label={art.category} tone="slate" />
                      </div>
                      <p className="font-semibold text-[#0E6954] dark:text-[#8ADBC4]">{art.tldr}</p>
                      {art.body.map((p) => (
                        <p key={p} className="opacity-80 leading-relaxed">{p}</p>
                      ))}
                      <p className="leading-relaxed"><strong>Tip:</strong> {art.advisorTip}</p>
                    </div>
                  ))}
                </div>
              </SectionCard>

              <SectionCard
                title={`UAE Mortgage Jargons Dictionary (${filteredJargons.length})`}
                actions={
                  <input
                    type="search"
                    value={jargonQ}
                    onChange={(e) => setJargonQ(e.target.value)}
                    placeholder="Filter LTV, DBR, EIBOR, Ijara, Murabaha…"
                    className="h-8 px-3 rounded-lg text-xs bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                  />
                }
              >
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs max-h-[28rem] overflow-y-auto">
                  {filteredJargons.map((j) => (
                    <div key={j.term} className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] space-y-1">
                      <div className="flex justify-between items-center">
                        <strong className="text-sm text-[#0E6954] dark:text-[#8ADBC4]">{j.term}</strong>
                        <span className="text-[10px] opacity-65">{j.category}</span>
                      </div>
                      <div className="font-semibold">{j.fullName}</div>
                      <p className="opacity-85">{j.plainMeaning}</p>
                    </div>
                  ))}
                </div>
              </SectionCard>
            </div>
          )}

          {refSubTab === 'labs' && (
            <div className="space-y-4">
              <SectionCard title={`Objection Simulator (${OBJECTION_SIMULATOR_SCENARIOS.length})`}>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                  {OBJECTION_SIMULATOR_SCENARIOS.map((obj) => {
                    const picked = objectionChoice[obj.id];
                    const choiceObj = typeof picked === 'number' ? obj.choices[picked] : null;
                    return (
                      <div key={obj.id} className="p-4 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] space-y-2">
                        <div className="font-bold text-sm">{obj.objection}</div>
                        <div className="text-[11px] opacity-70">{obj.category} · {obj.persona}</div>
                        <div className="space-y-1.5">
                          {obj.choices.map((ch, idx) => (
                            <button
                              key={ch.label}
                              type="button"
                              onClick={() => setObjectionChoice((prev) => ({ ...prev, [obj.id]: idx }))}
                              className={`w-full text-left p-2.5 rounded-lg border cursor-pointer ${
                                picked === idx ? 'border-[#0E6954] bg-[#0E6954]/10 font-semibold' : 'border-transparent bg-[var(--bwos-surface,#FFFFFF)]'
                              }`}
                            >
                              {ch.label}
                            </button>
                          ))}
                        </div>
                        {choiceObj && (
                          <div className="p-3 rounded-xl bg-[#070E1A] text-white space-y-1">
                            <div className="font-bold text-[#D7B158]">Rating: {choiceObj.quality.toUpperCase()}</div>
                            <p>{choiceObj.feedback}</p>
                            <div className="text-[#6EE7B7]">Winning Script: {obj.winningScript}</div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </SectionCard>

              <SectionCard title={`Deal Structuring Labs (${INTERACTIVE_DEAL_LABS.length})`}>
                <div className="space-y-4 text-xs">
                  {INTERACTIVE_DEAL_LABS.map((lab) => {
                    const picked = labChoice[lab.id];
                    const solved = typeof picked === 'number';
                    return (
                      <div key={lab.id} className="p-4 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="font-bold text-sm">{lab.code}: {lab.title}</div>
                          <StatusPill label={lab.profileType} tone="gold" />
                        </div>
                        <p className="opacity-80">{lab.clientSummary}</p>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                          {lab.metrics.map((m) => (
                            <div key={m.label} className="p-2 rounded-lg bg-[var(--bwos-surface,#FFFFFF)]">
                              <div className="text-[10px] opacity-70">{m.label}</div>
                              <div className="font-bold font-mono">{m.value}</div>
                            </div>
                          ))}
                        </div>
                        <div className="font-semibold">{lab.question}</div>
                        <div className="space-y-1.5">
                          {lab.options.map((opt, idx) => (
                            <button
                              key={opt}
                              type="button"
                              onClick={() => setLabChoice((prev) => ({ ...prev, [lab.id]: idx }))}
                              className={`w-full text-left p-2.5 rounded-lg border cursor-pointer ${
                                picked === idx ? 'border-[#0E6954] bg-[#0E6954]/10 font-semibold' : 'border-transparent bg-[var(--bwos-surface,#FFFFFF)]'
                              }`}
                            >
                              {opt}
                            </button>
                          ))}
                        </div>
                        {solved && (
                          <div className="p-3 rounded-xl bg-[#0E6954]/10 border border-[#0E6954]/30 space-y-1">
                            <div className="font-bold">
                              {picked === lab.correctIndex ? 'Correct CBUAE Structuring!' : `Best Option: ${lab.options[lab.correctIndex]}`}
                            </div>
                            <p>{lab.bankStrategy}</p>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </SectionCard>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
