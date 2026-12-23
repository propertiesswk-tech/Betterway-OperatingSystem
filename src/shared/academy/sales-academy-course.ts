/**
 * Betterway Mortgages OS — Complete UAE Mortgage Sales Mastery Course,
 * Digital Video Curriculum (6 HD Lessons), 12-Scenario Objection Simulator,
 * 5 Hands-On Deal Structuring Labs, Role Playbooks, Capstone Exam &
 * 18 Verified Free External Certified Courses (Positions-Only, Zero Personal Names).
 */

import { EXTRA_LABS, EXTRA_OBJECTIONS } from './academy-extended';

export interface SalesLessonSection {
  heading: string;
  body: string[];
  bullets?: string[];
}

export interface SalesLessonQuiz {
  id: string;
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
}

export interface SalesVideoLesson {
  id: string;
  number: string;
  slug: string;
  title: string;
  subtitle: string;
  level: 'Foundation' | 'Intermediate' | 'Mastery';
  durationMin: number;
  videoDurationLabel: string;
  videoUrl: string;
  posterUrl: string;
  targetPositions: string[];
  learningObjectives: string[];
  sections: SalesLessonSection[];
  callDialogueTitle: string;
  callDialogue: string;
  dubaiCaseStudy: {
    profile: string;
    challenge: string;
    betterwaySolution: string;
    financialOutcome: string;
  };
  redFlags: string[];
  worksheetTitle: string;
  worksheetItems: string[];
  quiz: SalesLessonQuiz[];
}

export interface ObjectionScenario {
  id: string;
  category: 'Rate & Bank' | 'Timing & EIBOR' | 'B2B Agent / Rival' | 'Compliance & Process' | 'Cash / HNWI';
  persona: string;
  objection: string;
  context: string;
  choices: {
    label: string;
    quality: 'weak' | 'average' | 'master';
    feedback: string;
  }[];
  winningScript: string;
  keyMathOrRule: string;
}

export interface DealStructuringLab {
  id: string;
  code: string;
  title: string;
  profileType: 'Salaried' | 'Self-Employed' | 'Non-Resident' | 'Buyout / Refinance' | 'Off-Plan Handover';
  clientSummary: string;
  metrics: { label: string; value: string }[];
  question: string;
  options: string[];
  correctIndex: number;
  cbuaeBreakdown: string[];
  bankStrategy: string;
  closingLine: string;
}

export interface FreeCertifiedCourse {
  id: string;
  track:
    | 'Consultative & Inbound Sales'
    | 'Finance, Accounting & Credit'
    | 'UAE AML/CFT & Compliance'
    | 'Digital Brand, Social & SEO/AEO'
    | 'Negotiation & Deal Management';
  title: string;
  provider: string;
  url: string;
  duration: string;
  credentialType: '100% Free Official Certificate' | 'Free Course + Verified Badge' | 'Free Regulatory Resource / Assessment';
  targetPositions: string[];
  whyItMattersAtBetterway: string;
  priority: 'Mandatory (First 30 Days)' | 'Recommended (Days 31–60)' | 'Specialist Track (Days 61–90)';
}

export interface RoleCertificationPath {
  position: string;
  day30: string[];
  day60: string[];
  day90: string[];
}

export const SALES_CLASS_LESSONS: readonly SalesVideoLesson[] = [
  {
    id: 'sales-01',
    number: '01',
    slug: 'lesson-01-sovereign-positioning',
    title: 'The Sovereign Consultative Framework & Beating Huspy / Holo',
    subtitle: 'Positioning Betterway as Dubai’s pure-play private-banking mortgage specialist — zero brokerage conflict, zero client fee, institutional clarity.',
    level: 'Foundation',
    durationMin: 20,
    videoDurationLabel: 'HD Video · Part 1–2',
    videoUrl: '/academy/videos/lesson-01-sovereign-positioning.mp4',
    posterUrl: '/academy/posters/lesson-01-sovereign-positioning.jpg',
    targetPositions: ['Mortgage Advisors', 'Team Manager', 'Operations Manager', 'HR Manager', 'IT & Marketing Lead'],
    learningObjectives: [
      'Articulate Betterway’s 3-pillar competitive wedge against Huspy, Holo, and direct bank branches in under 30 seconds.',
      'Apply the Betterway voice standard ("calm senior banker on your side") across every call, WhatsApp, and email.',
      'Shift prospects from "what is your lowest rate?" to total 5-year ownership cost (fixed rate + revert margin + floor + life cover + fees).',
      'Explain clearly why Betterway is 100% pure-play neutral and never competes with referring Dubai RERA real estate agents.',
    ],
    sections: [
      {
        heading: '1. Why Traditional Rate-Quoting Fails in Dubai',
        body: [
          'Average Dubai mortgage brokers answer the first phone call by blurting out a promotional 3-year fixed headline rate. The moment you compete solely on headline rate, you turn yourself into a commodity — and lose the buyer the instant their own bank offers 0.05% less with a worse revert margin or expensive mandatory bank life insurance.',
          'Betterway Advisors operate like private bankers. We never guess or promise unverified rates. Instead, we diagnose the borrower’s full credit, property, and 5-year exit horizon before placing 2–3 written UAE bank offers side-by-side.',
        ],
        bullets: [
          'Headline rate traps: A 3.99% 3-year fixed loan that reverts to 3M EIBOR + 2.25% with 0.50% annual bank life cover can cost AED 45,000–70,000 more over 5 years than a 4.15% loan with EIBOR + 1.40% and assignable external life cover.',
          'Pure-play neutrality: Large VC PropTech rivals now hire their own property agents or run buyer concierges. Betterway holds Dubai DET Licence 1193921 strictly as an independent Mortgage Broker across 24 UAE banks — zero property competition.',
          'Plain-English transparency: Always say "The bank pays us. You don’t." Never use hype phrases like "guaranteed approval" or "#1 cheapest rate."',
        ],
      },
      {
        heading: '2. The 3-Step Sovereign Opening Formula',
        body: [
          'Every high-converting consultation follows three disciplined moves during the first 120 seconds:',
        ],
        bullets: [
          'Step 1 — Establish Neutral Authority: "Betterway is a licensed Dubai mortgage broker comparing 24 conventional and Islamic UAE banks. The bank pays our commission, so our advisory fee to you is AED 0."',
          'Step 2 — Earn Permission to Diagnose: "Before quoting generic rates that may not fit your employer or property, may I ask 7 quick CBUAE eligibility questions so every number I send is real?"',
          'Step 3 — Frame Total 5-Year Economics: "I will show you today’s monthly payment, what happens when the fixed period ends, exact DLD cash-to-close, and which bank approves your specific profile fastest."',
        ],
      },
    ],
    callDialogueTitle: 'Word-for-Word Opening Script (Inbound or Referred Buyer)',
    callDialogue:
      '“Good afternoon [Client Name], calling from Betterway Mortgages in Dubai — thank you for reaching out. Just so you know how we work: we are a DET-licensed independent mortgage broker across 24 UAE banks, and the bank pays us directly so there is zero fee to you. Rather than quoting a generic headline rate that might change in underwriting, I’d like to spend 4 minutes understanding your profile and target property so I can send you an exact side-by-side comparison of the 2 or 3 banks that genuinely fit your case. Does now work?”',
    dubaiCaseStudy: {
      profile: 'Salaried UAE Expat buying an AED 2.5M 2-bedroom apartment in Dubai Hills Estate.',
      challenge: 'Buyer’s salary bank verbally quoted 3.99% fixed for 3 years; buyer almost signed directly without checking revert margin or insurance.',
      betterwaySolution: 'Advisor ran a 5-year total cost comparison across 24 banks showing Bank A’s 3.99% reverted to 3M EIBOR + 2.35% with 0.48% p.a. mandatory group life cover, whereas Bank B at 4.09% reverted to EIBOR + 1.45% and allowed external life cover assignment at 0.14% p.a.',
      financialOutcome: 'Client saved ~AED 54,000 in combined interest & life cover over 5 years and left a 5-star Google review referring two colleagues.',
    },
    redFlags: [
      'Never quote unverified interest rates verbally before checking employer listing status, credit card limits, and AECB history.',
      'Never use banned hype superlatives ("guaranteed", "instant approval", "#1 best rate") in calls, WhatsApp, or social posts.',
      'Never disparage a bank or competitor unprofessionally — use factual CBUAE math and our written Non-Compete neutrality instead.',
    ],
    worksheetTitle: 'Lesson 01 Action Cheat Sheet — Sovereign Positioning Pitch',
    worksheetItems: [
      'Memorize and record yourself delivering the 30-second Betterway Neutrality Pitch twice.',
      'Memorize the 5 hidden variables beyond headline rate: (1) Revert EIBOR margin, (2) Floor rate, (3) Processing & valuation fee, (4) Life insurance rate & external assignment right, (5) Early settlement / partial prepayment allowance.',
      'Review /how-we-get-paid and /why-betterway-vs-direct-bank so your disclosures match our live website word-for-word.',
    ],
    quiz: [
      {
        id: 's01-q1',
        question: 'What should an Advisor do first when a new Dubai buyer asks "What is your lowest interest rate today?"',
        options: [
          'Immediately quote the lowest promotional rate in the UAE to hook them',
          'Establish neutral authority and ask 7 quick diagnostic questions so the comparison reflects real eligibility and 5-year total cost',
          'Tell them to visit their own bank first and come back with an offer',
        ],
        correctIndex: 1,
        explanation: 'Quoting generic teaser rates creates distrust if underwriting changes pricing. Diagnosing first positions you as a senior banker and uncovers 5-year savings.',
      },
      {
        id: 's01-q2',
        question: 'What is Betterway’s sharpest B2B differentiator against large PropTech mortgage rivals that also hire real estate agents?',
        options: [
          '100% pure-play mortgage neutrality with a written Non-Compete Lead Protection Pledge — we never compete for property sales',
          'Promising guaranteed approvals within 2 hours',
          'Running louder Sheikh Zayed Road billboard promotions',
        ],
        correctIndex: 0,
        explanation: 'Independent Dubai RERA agencies fear sending buyers to brokers that also sell real estate. Pure-play neutrality removes that conflict entirely.',
      },
      {
        id: 's01-q3',
        question: 'Which client-facing phrasing aligns with Betterway’s brand voice?',
        options: [
          '"Unlock exclusive zero-fee guaranteed mortgage deals today!"',
          '"The bank pays us. You don’t. Here is what your fixed rate reverts to after year three."',
          '"We are Dubai’s #1 fastest mortgage platform with 100% approval odds."',
        ],
        correctIndex: 1,
        explanation: 'Betterway’s voice is calm, plain, specific, and honest, with no unproven claims.',
      },
    ],
  },
  {
    id: 'sales-02',
    number: '02',
    slug: 'lesson-02-speed-discovery-dbr',
    title: 'The 15-Minute Speed-to-Lead & 7-Question Discovery Call',
    subtitle: 'How rapid first-response choreography and surgical CBUAE DBR discovery convert cold digital leads into committed Enquiries.',
    level: 'Foundation',
    durationMin: 25,
    videoDurationLabel: 'HD Video · Part 1–2',
    videoUrl: '/academy/videos/lesson-02-speed-discovery-dbr.mp4',
    posterUrl: '/academy/posters/lesson-02-speed-discovery-dbr.jpg',
    targetPositions: ['Mortgage Advisors', 'Team Manager', 'IT & Marketing Lead'],
    learningObjectives: [
      'Execute the mandatory ≤15-minute inbound SLA (Phone Call → 60-second WhatsApp Voice Note → OS Lead Log).',
      'Run the complete 7-Question CBUAE Diagnostic Script to catch hidden blockers on Call #1.',
      'Explain the CBUAE 5% Credit Card Limit DBR rule clearly and guide buyers on optimizing limits before AECB pull.',
      'Transition qualified prospects cleanly from Stage 1 (Leads) to Stage 2 (Enquiry) inside Betterway OS within 24 hours.',
    ],
    sections: [
      {
        heading: '1. The Mathematics of the ≤ 15-Minute SLA',
        body: [
          'In Dubai’s fast-moving property market, a buyer who uses our mortgage calculator or submits a Meta/Google form is actively comparing 3–4 brokers at that exact moment. Responding within 5 to 15 minutes converts 4x to 6x higher than responding 2 hours later.',
        ],
        bullets: [
          'Minutes 0–5: Dial the lead immediately while their intent is hot. Reference the exact page, calculator, or PDF they touched (visible in Betterway OS UTM attribution).',
          'Minutes 6–10 (If No Answer): Send a warm, calm 45–60 second WhatsApp Voice Note (never a robotic wall of copy-pasted text). Voice notes build instant human trust and achieve 3x higher reply rates in the UAE.',
          'Follow-Up Cadence (Zero Ghosting): Day 1 (Call + Voice Note) → Day 2 (Tailored DLD/DBR snapshot) → Day 4 (Relevant PDF from our 52 dossiers) → Day 7 (Check-in) → Automated 30/90-day nurture.',
        ],
      },
      {
        heading: '2. The 7-Question Diagnostic Discovery Framework',
        body: [
          'Never end Call #1 without logging all 7 answers directly into Betterway OS:',
        ],
        bullets: [
          'Q1 — Residency & Nationality: UAE National (up to 85% LTV ≤ AED 5M), UAE Expat Resident (up to 80% LTV ≤ AED 5M), or Non-Resident (typically 60% LTV)?',
          'Q2 — Employment Structure: Salaried (confirm fixed vs. variable/bonus & whether employer is bank-listed or non-listed) vs. Self-Employed (Mainland LLC vs. Freezone DMCC/IFZA, shareholding %, years operating)?',
          'Q3 — Monthly Income & Credit Stability: Gross monthly salary / audited net profit / 12M credit turnover; probation status.',
          'Q4 — Total Credit Card LIMITS (Critical!): Ask for TOTAL sanctioned limits across ALL UAE cards — not current balance! CBUAE assesses 5% of total limits inside the 50% DBR cap.',
          'Q5 — Existing Debt & Co-Borrower: Auto loans, personal loans, existing UAE mortgages, and whether a spouse/partner will join as Co-Borrower (requiring 1:1 document parity & official work email).',
          'Q6 — Property Status & Price: Ready resale (Form F), Off-plan handover (BCC date), Refinance/Buyout, or Equity Release; first home vs. second/investment (60–65% LTV).',
          'Q7 — Cash-to-Close & Timeline: Confirm own-funds deposit (20–30%) PLUS ~6.5%–7% closing costs (4% DLD + 0.25% mortgage reg + trustee + valuation + brokerage) — down payment CANNOT come from a UAE personal loan.',
        ],
      },
    ],
    callDialogueTitle: '60-Second WhatsApp Voice Note Script (Unanswered Inbound Lead)',
    callDialogue:
      '“Hi [Client Name], calling from Betterway Mortgages in Dubai — I saw you just checked our [Calculator / Guide Name] a few minutes ago. I didn’t want to spam you with generic rate tables because every UAE bank prices differently depending on your employer and credit profile. Whenever you have 3 minutes, reply here with whether you’re looking to buy in the next 1–3 months or just planning ahead of a lease renewal — and I’ll put together an exact CBUAE borrowing power and cash-to-close breakdown across our 24 partner banks at zero fee. Speak soon!”',
    dubaiCaseStudy: {
      profile: 'Salaried Dubai Media City executive earning AED 32,000/month buying an AED 1.9M apartment (80% LTV = AED 1.52M loan).',
      challenge: 'Client holds 4 UAE credit cards with AED 120,000 combined limits (even though balances are AED 0 each month). Under CBUAE 5% rule, cards add AED 6,000/month phantom debt — pushing stressed DBR to 53.4% (REJECTED!).',
      betterwaySolution: 'Advisor caught the card limits on Call #1, guided client to cancel 2 unused cards and reduce remaining limits to AED 30,000 (AED 1,500/mo DBR hit) BEFORE submitting to AECB/bank credit.',
      financialOutcome: 'Stressed DBR dropped to 39.3%. Pre-approval issued in 4 business days across 2 preferred banks; client avoided an unnecessary AECB rejection.',
    },
    redFlags: [
      'Calling an inbound digital lead 3+ hours late — by then they are already talking to two competing brokers.',
      'Asking for "monthly credit card balance" instead of "total credit card sanctioned limits."',
      'Forgetting to verify own-funds cash-to-close (~27% total cash needed on a first expat home up to AED 5M: 20% deposit + ~7% fees).',
    ],
    worksheetTitle: 'Lesson 02 Action Cheat Sheet — 15-Minute SLA & Discovery',
    worksheetItems: [
      'Keep Betterway OS Lead notifications active Mon–Sat 09:00–19:00 GST; track median response time weekly.',
      'Always calculate Stressed EMI (+2% rate buffer above actual rate) when verifying the 50% CBUAE DBR ceiling.',
      'Convert every qualified Call #1 into a logged Betterway OS Enquiry with a written 2–3 bank comparison within 24 hours.',
    ],
    quiz: [
      {
        id: 's02-q1',
        question: 'A salaried buyer earns AED 30,000/mo and holds AED 100,000 in unused credit card limits with AED 0 balance. How much monthly liability do UAE lenders typically count in DBR?',
        options: ['AED 0 because the balance is paid in full', 'AED 5,000/month (5% of total sanctioned credit card limits)', 'AED 1,000/month (1% of limits)'],
        correctIndex: 1,
        explanation: 'Under CBUAE underwriting standards, lenders assess 5% of total sanctioned credit card limits inside the 50% DBR cap regardless of zero monthly balance.',
      },
      {
        id: 's02-q2',
        question: 'What is the maximum LTV for a UAE Expat Resident purchasing their first ready home priced at AED 4,500,000?',
        options: ['85% LTV', '80% LTV (20% own-funds down payment)', '70% LTV'],
        correctIndex: 1,
        explanation: 'CBUAE caps Expat first homes up to AED 5M at 80% LTV (above AED 5M drops to 70% LTV; UAE Nationals receive 85% up to AED 5M and 75% above AED 5M).',
      },
      {
        id: 's02-q3',
        question: 'If an inbound website lead does not answer your phone call within Minutes 0–5, what is the mandatory next step?',
        options: [
          'Mark lead as Dead in Betterway OS',
          'Send a warm 45–60 second personalized WhatsApp Voice Note referencing their exact enquiry within Minutes 6–10',
          'Wait 3 days and send a generic PDF brochure',
        ],
        correctIndex: 1,
        explanation: 'Personalized WhatsApp voice notes build immediate trust in the UAE and achieve 3x higher response rates than cold text blasts.',
      },
    ],
  },
  {
    id: 'sales-03',
    number: '03',
    slug: 'lesson-03-complex-underwriting-sales',
    title: 'Winning Self-Employed, Non-Resident, Islamic & Buyout Deals',
    subtitle: 'Turning complex 2026 UAE credit policies into Betterway’s highest-margin competitive advantage.',
    level: 'Intermediate',
    durationMin: 30,
    videoDurationLabel: 'HD Video · Part 1–2',
    videoUrl: '/academy/videos/lesson-03-complex-underwriting-sales.mp4',
    posterUrl: '/academy/posters/lesson-03-complex-underwriting-sales.jpg',
    targetPositions: ['Mortgage Advisors', 'Team Manager', 'Operations Manager'],
    learningObjectives: [
      'Structure Self-Employed UAE business owners (Mainland & DMCC/IFZA Freezone) using 12M CTO vs. 2-Year Audited Net Profit (incl. the >20% profit-decline rule).',
      'Package Non-Resident international buyers (60% LTV cap, FX/foreign-tax haircuts, remote POA closing) across Betterway’s 6-language funnel.',
      'Run exact Buyout / Refinance break-even analysis applying the CBUAE 1% / AED 10,000 (+5% VAT) early-settlement cap.',
      'Guide Islamic finance clients clearly across all 8 UAE Islamic banks (Ijara vs. Murabaha vs. Musharaka) and Off-Plan 90-day handovers.',
    ],
    sections: [
      {
        heading: '1. Self-Employed & Freezone Founder Structuring (High-Commission Niche)',
        body: [
          'Mass-market brokers routinely mis-submit business owners and trigger avoidable rejections. Mastering UAE bank credit policy turns founders into loyal, repeat portfolio clients:',
        ],
        bullets: [
          'Path A — 2-Year Audited Net Profit: Qualifying Monthly Income = (2-Year Average Net Profit × Shareholding %) ÷ 12. CRITICAL RULE: If Year 2 net profit declined by >20% vs. Year 1, most banks cap income at the LOWER year or decline — audit both years before selecting the lender!',
          'Path B — 12-Month Credit Turnover (CTO / Low-Doc): Qualifying Monthly Income = (12M Qualifying Business Bank Credits × Industry Profit Margin % × Shareholding %) ÷ 12. Exclude internal transfers, loan inflows, and bounced cheques.',
          'Multi-Shareholder MOA & Board Resolution: Confirm exact shareholding %, active trade licence (typically ≥2 years vintage), and prepare Board Resolution / Partner NOC upfront.',
        ],
      },
      {
        heading: '2. Non-Resident, Buyout & Islamic Structuring Playbooks',
        body: [
          'Betterway’s 433-page multilingual site (EN, AR, RU, ZH, FR, ES) and 25 country guides naturally attract cross-border, Islamic, and refinancing borrowers:',
        ],
        bullets: [
          'Non-Resident Buyers: Standard cap is 60% LTV (subject to lender country tier & developer whitelist). Banks apply FX volatility & home-country income tax haircuts (often 20%–35% net reduction) to foreign income — run this haircut inside Betterway OS calculators BEFORE quoting borrowing power.',
          'Buyout / Refinance Math: CBUAE caps early settlement fees at 1% of outstanding principal OR AED 10,000 (whichever is LOWER) + 5% VAT (max AED 10,500). Add 0.25% DLD re-registration + AED 290 + valuation (~AED 2,500–3,500) + trustee (~AED 4,200). If rate drops ≥0.75% on a AED 2M+ loan, break-even is often under 12–16 months!',
          'Islamic Home Finance (8 UAE Islamic Banks): Ijara (bank buys and leases to client; variable/repriceable after fixed period) vs. Murabaha (cost-plus fixed profit structure; note Ibra rebate rules on early exit). Never use conventional "interest" terminology with Islamic-only buyers — use "profit rate" and "Sharia-compliant financing."',
          'Off-Plan Handover (90-Day Clock): Pre-approvals stay valid 60–90 days. Begin mortgage structuring 90–100 days prior to expected Building Completion Certificate (BCC) so valuation happens after snagging readiness and FOL issues before developer penalty deadlines.',
        ],
      },
    ],
    callDialogueTitle: 'Pitching a Self-Employed DMCC Founder Who Was Rejected Elsewhere',
    callDialogue:
      '“Banks rarely reject profitable Dubai business owners — they reject incomplete or poorly framed files. Before we send your documents anywhere, let’s run both tracks side by side inside our CBUAE calculator: your 2-year audited net profit with allowable add-backs, and your 12-month business bank credit turnover by industry margin. That way we only approach the 2 UAE lenders whose current credit policy explicitly welcomes your Freezone and company structure — zero wasted AECB hits.”',
    dubaiCaseStudy: {
      profile: 'DMCC consulting founder (100% shareholder, 3-year trade licence) buying an AED 3.8M townhouse in Tilal Al Ghaf.',
      challenge: 'Year 2 audited net profit showed a 15% tax-optimized dip due to director drawings & depreciation; client’s corporate bank refused under standard net-profit assessment.',
      betterwaySolution: 'Team Manager & Advisor packaged 12-month verified business bank statements showing AED 6.4M clean B2B credits (excluding inter-account transfers) under a partner bank’s 20% service-industry CTO margin = AED 106,666/mo qualifying income.',
      financialOutcome: 'Approved at 75% LTV (AED 2.85M loan) in 6 business days — generating ~AED 21,375 gross brokerage fee and 2 founder referrals.',
    },
    redFlags: [
      'Submitting a self-employed file without removing internal transfers or personal deposits from 12M CTO bank statements.',
      'Forgetting to check whether Year 2 audited net profit declined >20% compared to Year 1.',
      'Triggering an off-plan handover pre-approval 6 months too early so it expires before the developer issues BCC.',
    ],
    worksheetTitle: 'Lesson 03 Action Cheat Sheet — Complex Case Qualification',
    worksheetItems: [
      'Practice all 3 calculator modes in /os/calculators: Salaried 6-step, Self-Employed (CTO vs Audited), and Non-Resident FX haircut.',
      'Review Betterway’s existing PDFs: Freezone-Owner-DMCC-IFZA-Mortgage-Guide, Comparing-All-8-UAE-Islamic-Banks, and Buyout-Refinance-Breakeven-Workbook.',
      'Escalate any AED 5M+ HNWI portfolio or multi-shareholder complex file immediately to Team Manager or Executive Director.',
    ],
    quiz: [
      {
        id: 's03-q1',
        question: 'Under UAE Central Bank regulations, what is the maximum statutory early-settlement fee a bank can charge when refinancing/buying out a AED 3,000,000 mortgage?',
        options: [
          'AED 30,000 + VAT (1% uncapped)',
          'AED 10,000 + 5% VAT (AED 10,500) — because the cap is 1% OR AED 10,000, whichever is LOWER',
          '3% of the remaining loan amount',
        ],
        correctIndex: 1,
        explanation: 'CBUAE caps mortgage early settlement fees at 1% of the outstanding balance or AED 10,000, whichever is lower (+ 5% VAT). This makes buyout refinancing hugely attractive on AED 1.5M+ loans.',
      },
      {
        id: 's03-q2',
        question: 'When assessing a Self-Employed applicant under 12-Month Credit Turnover (CTO), what is the correct qualifying monthly income formula?',
        options: [
          '(Total 12M Gross Deposits ÷ 12) with no adjustments',
          '(Qualifying 12M Business Credits × Bank Industry Margin % × Shareholding %) ÷ 12',
          'Latest single month bank balance × 50%',
        ],
        correctIndex: 1,
        explanation: 'Banks apply an industry margin percentage and the applicant’s exact shareholding percentage to verified business credits (excluding internal transfers), then divide by 12.',
      },
      {
        id: 's03-q3',
        question: 'When should an Off-Plan buyer ideally begin formal mortgage pre-approval ahead of developer handover?',
        options: [
          '12 months before handover',
          '90–100 days before expected handover / BCC so the 60–90 day pre-approval aligns cleanly with valuation and FOL',
          'The day after receiving the developer’s final 14-day payment notice',
        ],
        correctIndex: 1,
        explanation: 'Starting ~90 days pre-handover prevents both premature pre-approval expiry and stressful late-payment penalties.',
      },
    ],
  },
  {
    id: 'sales-04',
    number: '04',
    slug: 'lesson-04-objection-mastery-closing',
    title: 'Mastering Objections & Consultative Closing (The A.C.E. System)',
    subtitle: 'How to handle Dubai’s 12 toughest rate, EIBOR, cash-buyer, and competitor objections calmly and close official Mortgage Applications.',
    level: 'Intermediate',
    durationMin: 25,
    videoDurationLabel: 'HD Video · Part 1–2',
    videoUrl: '/academy/videos/lesson-04-objection-mastery-closing.mp4',
    posterUrl: '/academy/posters/lesson-04-objection-mastery-closing.jpg',
    targetPositions: ['Mortgage Advisors', 'Team Manager', 'Executive Director'],
    learningObjectives: [
      'Apply the 3-step A.C.E. Framework (Acknowledge → Clarify with Math → Educate & Close) to any buyer or agent pushback.',
      'Defeat the "My own bank is 0.1% lower" objection using 5-year total cost, revert margin, and external life-cover assignment math.',
      'Reframe "I will wait for EIBOR rates to drop" by comparing 6 months of non-recoverable Dubai rent against the AED 10k buyout cap.',
      'Close smoothly into an official Mortgage Application (BW-LGN-YYYY-XXXX) with clear next-step expectations and zero awkward pressure.',
    ],
    sections: [
      {
        heading: '1. The A.C.E. Objection-Handling Blueprint',
        body: [
          'An objection is rarely a "no" — it is almost always an unanswered financial risk in the buyer’s head. Fighting an objection triggers defensiveness; solving it with calm math builds permanent authority:',
        ],
        bullets: [
          'A — Acknowledge (De-escalate): Never interrupt or say "Actually, you’re wrong." Always validate first: "That is a completely fair point — in fact, I always encourage buyers to verify their own bank."',
          'C — Clarify with Math (Expose Hidden Variables): Ask one diagnostic question that surfaces the unseen cost (revert EIBOR margin, mandatory bank life cover %, floor rate, 6 months of rent burn, or valuation risk).',
          'E — Educate & Close (Micro-Commitment): Show the exact 3-line AED comparison in writing and propose a zero-cost, concrete next action: opening their Mortgage Application so written bank offers can be compared objectively.',
        ],
      },
      {
        heading: '2. High-Integrity Closing Lines That Work in Dubai',
        body: [
          'Strong closers never beg for business — they protect the client’s timeline and negotiation power with sellers:',
        ],
        bullets: [
          'The Seller-Leverage Close: "Having a written bank pre-approval in hand lets you negotiate AED 50,000–100,000 sharper on price because sellers treat pre-approved buyers almost like cash buyers. Shall we open your Mortgage Application today?"',
          'The Form F Safety Close: "Before you sign Form F or hand over a 10% cheque, let’s lock your pre-approval and generate your valuation protection clause so your deposit stays 100% protected."',
          'The Buyout Inertia Close: "Every month on a 6.5% revert rate costs you AED 2,800 extra. Opening the buyout Mortgage Application takes 10 minutes today and puts AED 33,000+ back in your pocket next year."',
        ],
      },
    ],
    callDialogueTitle: 'Countering "My Own Bank Offered Me 0.10% Lower Directly"',
    callDialogue:
      '“That’s great that your bank is competing for you — and honestly, if their total 5-year cost truly beats all 24 banks, I will tell you to take it! Before you sign their FOL, send me just three lines from their sheet: (1) the revert margin after the fixed term, (2) whether they have a minimum floor rate, and (3) the annual percentage they charge for bank life insurance. We regularly see a 0.10% lower fixed rate cost AED 40,000+ MORE over 5 years because of mandatory bank life cover or a steep revert margin. Let’s check it in 5 minutes — zero fee.”',
    dubaiCaseStudy: {
      profile: 'Expat family renting a Dubai Hills villa at AED 195,000/year considering an AED 3.4M purchase.',
      challenge: 'Buyer wanted to "wait 9–12 months until EIBOR drops by 0.5%."',
      betterwaySolution: 'Advisor ran a 1-page math check: waiting 12 months burns AED 195,000 in dead rent + risks 5%–8% property appreciation (~AED 170k–270k), whereas buying today and refinancing later costs at most AED 10,500 early settlement cap + ~AED 12k closing fees.',
      financialOutcome: 'Client realized waiting could cost AED 350,000+ to save AED 11,000/year in interest; opened Mortgage Application BW-LGN that afternoon.',
    },
    redFlags: [
      'Arguing defensively when a client mentions another broker or their salary bank.',
      'Discounting your professionalism by promising verbal exceptions you cannot verify with bank credit.',
      'Failing to ask directly for the Mortgage Application commitment after delivering a great written proposal.',
    ],
    worksheetTitle: 'Lesson 04 Action Cheat Sheet — A.C.E. Objection Mastery',
    worksheetItems: [
      'Complete all 12 interactive scenarios inside Tab 02 (Objection & Deal Labs) with a score ≥ 90%.',
      'Save your top 5 WhatsApp rebuttal voice-note frameworks in your phone notes for fast, calm recall.',
      'Always transition from written bank comparison → direct Mortgage Application close within 24 hours.',
    ],
    quiz: [
      {
        id: 's04-q1',
        question: 'In the Betterway A.C.E. Objection Framework, what does the "C" stand for?',
        options: [
          'Cut commission immediately',
          'Clarify with Math — expose hidden variables like revert margin, life insurance, or rent burn',
          'Call the client’s real estate agent to complain',
        ],
        correctIndex: 1,
        explanation: 'Acknowledge → Clarify with Math → Educate & Close transforms emotional pushback into objective financial clarity.',
      },
      {
        id: 's04-q2',
        question: 'Why is "waiting 12 months for EIBOR to drop 0.50%" usually financially costly for a Dubai tenant paying AED 160,000/year rent?',
        options: [
          'Because EIBOR never changes',
          'Because 12 months of non-recoverable rent (AED 160k) far outweighs the capped AED 10,500 early-settlement fee to refinance later if rates fall',
          'Because banks stop offering mortgages next year',
        ],
        correctIndex: 1,
        explanation: 'Smart Dubai buyers secure the property now, stop rent burn, and leverage CBUAE’s capped early-settlement fee if rates decline materially.',
      },
      {
        id: 's04-q3',
        question: 'What is the strongest consultative response when an AED 8M cash villa buyer says "Why would I take a mortgage when I have cash?"',
        options: [
          'Tell them cash buyers get worse properties',
          'Show how structured 50–60% leverage or equity release preserves liquid capital for higher-yielding investments while keeping monthly debt service manageable',
          'Agree and end the call immediately',
        ],
        correctIndex: 1,
        explanation: 'HNWI buyers think in capital efficiency and liquidity preservation — positioning structured leverage opens high-ticket AED 5M+ cases.',
      },
    ],
  },
  {
    id: 'sales-05',
    number: '05',
    slug: 'lesson-05-b2b-betterhub-growth',
    title: 'Building a 20-Agent B2B Pipeline & 20-Minute Social Studio',
    subtitle: 'Mastering BetterHub RERA partnerships, Leasing-to-Buyer agents, HR-to-HR Corporate Clinics, and 52-PDF DM Lead Magnets.',
    level: 'Mastery',
    durationMin: 25,
    videoDurationLabel: 'HD Video · Part 1–2',
    videoUrl: '/academy/videos/lesson-05-b2b-betterhub-growth.mp4',
    posterUrl: '/academy/posters/lesson-05-b2b-betterhub-growth.jpg',
    targetPositions: ['Mortgage Advisors', 'Team Manager', 'HR Manager', 'IT & Marketing Lead'],
    learningObjectives: [
      'Recruit and retain 15–20 active RERA real estate referral agents using BetterHub, our Non-Compete Pledge, and the free Form F Clause Generator.',
      'Tap the overlooked Dubai Leasing Agent channel (converting AED 110k–220k annual rent renewals into homebuyers).',
      'Execute HR-to-HR Corporate Employee Homeownership Workshops generating 20–40 listed-company leads per session.',
      'Film 2 high-converting 35-second educational videos every Wednesday that trigger automated 52-PDF DM lead magnets.',
    ],
    sections: [
      {
        heading: '1. The 3-Tier B2B Partner Hunting System (Higher Commission Tiers!)',
        body: [
          'Self-sourced and personal-agent deals earn Betterway’s highest advisor commission tier (30%–45% vs. 15%–25% company leads). One loyal agent sending 1 buyer/quarter gives you 4 warm, high-converting deals/year at zero ad cost:',
        ],
        bullets: [
          'Channel A — Independent RERA Sales Agents: Lead with VALUE, never "please send me leads." Give them (1) our signed Non-Compete Lead Protection Pledge, (2) instant access to /tools/form-f-clause-generator, (3) their personal BetterHub link (?ref=BWP-XXXXX), and (4) guaranteed 5–7 business day commission payouts after bank settlement.',
          'Channel B — Dubai Leasing Agents (Zero Competition!): 95% of mortgage brokers ignore leasing agents. Yet leasing agents speak every day to expats angry about AED 110k–220k rent renewals! Give leasing agents our /calculators/rent-vs-buy-dubai tool + BetterHub link so they earn mortgage referral income whenever a tenant buys instead of renewing.',
          'Channel C — Corporate HR & Freezone PROs: Peer HR-to-HR outreach books free 45-minute "UAE Homeownership & Financial Clarity" lunch-and-learns at top Dubai employers — capturing high-salary listed-company employees who banks approve fastest!',
        ],
      },
      {
        heading: '2. Personal Brand & 20-Minute Wednesday Studio Machine',
        body: [
          'Top Huspy and Holo advisors win inbound clients because buyers recognize their faces before ever speaking on the phone. Every Wednesday (11:00–13:00 GST), IT & Marketing films each specialist in crisp 20-minute blocks:',
        ],
        bullets: [
          'The 35-Second Viral Educational Formula: Seconds 0–3 (Specific Dubai Trap Hook) → Seconds 3–28 (Plain CBUAE Math on one rule) → Seconds 28–35 (Single Keyword CTA: "Comment DBR / FORMF / BUYOUT / HANDOVER").',
          'Automated PDF Delivery: ManyChat / WhatsApp automatically sends the matching dossier from our 52 existing PDFs and captures the lead into Betterway OS with full UTM attribution.',
          'Personal LinkedIn Habit: 2 concise posts/week (1 anonymized complex win + 1 plain CBUAE insight) builds unstoppable inbound authority with HNWIs, founders, and agency directors.',
        ],
      },
    ],
    callDialogueTitle: 'Cold WhatsApp Pitch to a Top-Listing Bayut / Property Finder Agent',
    callDialogue:
      '“Hi [Agent Name], saw your listing in [Community] for AED [Price]. I’m a Mortgage Advisor at Betterway Mortgages — DET-licensed, 24 UAE banks, and 100% pure-play mortgage brokers (we NEVER run a competing real estate brokerage). If you have mortgage buyers viewing this week, I can pre-check their exact CBUAE DBR & bank eligibility in 30 minutes and generate a custom Form F valuation protection clause for your contract so the deal never falls through. Happy to set up your BetterHub tracking & payout link today?”',
    dubaiCaseStudy: {
      profile: 'Advisory desk targeting 3 mid-size Dubai agencies (25–45 RERA agents each) via free Betterway Academy morning clinics.',
      challenge: 'Agencies had previously been burned by brokers who took 4 days to reply or operated rival property divisions.',
      betterwaySolution: 'Team Manager delivered a 45-minute "Stop Losing Mortgage Deals to DBR & Valuation Traps" briefing; every agent scanned the QR code to register on BetterHub on the spot with the signed Non-Compete Pledge.',
      financialOutcome: '58 agents onboarded in 30 days → 14 active referring agents → 11 warm pre-approvals & 6 closed loans inside 90 days at AED 0 ad spend.',
    },
    redFlags: [
      'Pitching RERA agents with generic "I am a mortgage broker, give me leads" spam instead of leading with Form F & Non-Compete value.',
      'Failing to update the referring agent proactively at Pre-Approval, Valuation, FOL, and Closing (silence kills repeat referrals!).',
      'Skipping your daily 09:00–10:30 outbound Power Hour when inbound leads feel busy.',
    ],
    worksheetTitle: 'Lesson 05 Action Cheat Sheet — B2B & Social Growth',
    worksheetItems: [
      'Protect 09:00–10:30 GST every weekday as your non-negotiable Power Hour: 15 agent, buyout, or corporate touchpoints.',
      'Register your top 15 target RERA Sales & Leasing agents and send each our Form F Clause Generator + Non-Compete Pledge.',
      'Prepare 2 teleprompter hooks every Tuesday afternoon ahead of Wednesday’s 11:00–13:00 Studio Filming block.',
    ],
    quiz: [
      {
        id: 's05-q1',
        question: 'Why are Dubai Leasing Agents a hidden goldmine for Mortgage Advisors?',
        options: [
          'Because leasing agents own banks',
          'Because they speak daily to tenants paying AED 110k–220k/yr rent who want to buy instead of renewing — and 95% of mortgage brokers ignore leasing agents',
          'Because leasing agents don’t require RERA licences',
        ],
        correctIndex: 1,
        explanation: 'Equipping leasing agents with Betterway’s Rent-vs-Buy calculator and BetterHub referral link creates a low-competition, high-intent first-home buyer pipeline.',
      },
      {
        id: 's05-q2',
        question: 'What is the ideal structure of a high-converting 35-second Betterway educational Reel/TikTok?',
        options: [
          'A 3-minute company history monologue with loud music',
          '0–3s Specific Dubai Trap Hook → 3–28s Plain CBUAE Math → 28–35s Comment Keyword CTA triggering one of our 52 PDF dossiers',
          'A static flyer saying "Happy Friday from Betterway"',
        ],
        correctIndex: 1,
        explanation: 'Dismantling one real buyer misconception and offering an instant PDF checklist via DM keyword converts passive viewers into qualified Betterway OS leads.',
      },
      {
        id: 's05-q3',
        question: 'How does Betterway’s commission structure reward Advisors who build their own B2B RERA agent book?',
        options: [
          'Same rate as company-paid leads',
          'Significantly higher commission split (illustrative 30%–45% on self-sourced/agent deals vs. 15%–25% on company leads)',
          'Only a gift card once a year',
        ],
        correctIndex: 1,
        explanation: 'Self-sourced and personal-agent deals carry zero ad acquisition cost, allowing Betterway to share a much larger commission slice directly with the Advisor.',
      },
    ],
  },
  {
    id: 'sales-06',
    number: '06',
    slug: 'lesson-06-case-login-to-commission',
    title: 'Zero-Leakage Mortgage Application (BW-LGN), Reviews & Shared Commission Wealth',
    subtitle: 'Executing spotless Betterway OS handoffs, attaching /services, harvesting 5-star reviews in ≤2 hours, and maximizing your monthly commission earnings.',
    level: 'Mastery',
    durationMin: 20,
    videoDurationLabel: 'HD Video · Part 1–2',
    videoUrl: '/academy/videos/lesson-06-case-login-to-commission.mp4',
    posterUrl: '/academy/posters/lesson-06-case-login-to-commission.jpg',
    targetPositions: ['Mortgage Advisors', 'Team Manager', 'Operations Manager', 'IT & Marketing Lead', 'HR Manager'],
    learningObjectives: [
      'Pass the mandatory Mortgage Application Compliance Gate (BW-LGN-YYYY-XXXX, Co-Borrower 1:1 Parity, Official Work Emails, private Client Portal vault).',
      'Increase revenue per disbursed file by 15%–25% by attaching /services (Valuation, Conveyancing, External Life Cover Assignment Audit).',
      'Execute the ≤2-hour post-DLD 5-Star Google Review & Agent Next-Deal Loop plus Homeowner Radar fixed-rate expiry tracking.',
      'Calculate and plan your exact monthly and annual extra AED earnings under Betterway’s All-Staff Shared Commission Charter.',
    ],
    sections: [
      {
        heading: '1. The Zero-Leakage Mortgage Application & Closing Checklist',
        body: [
          'A sloppy Mortgage Application stalls in bank underwriting for 2 weeks, frustrates the RERA agent, and risks deal collapse. Every Mortgage Application inside Betterway OS must clear four hard gates before Operations handoff:',
        ],
        bullets: [
          'Mandatory Co-Borrower 1:1 Parity: Every joint application requires identical personal details AND the full matching document checklist for BOTH Main Applicant and Co-Borrower.',
          'Mandatory Official Work Email: Both Main Applicant and Co-Borrower must provide valid corporate/official work emails (required for UAE bank employer verification).',
          'Private Client Portal Vault (/portal): Never collect sensitive Emirates IDs or bank statements over insecure public forms — auto-provision the Client Portal upon Mortgage Application so files arrive safely in the Client Vault.',
          'Creator-Only Isolation & Integrity: Staff only view/edit their own created Clients/Mortgage Applications; Ownership maintains global visibility on /os/executive. Commission vests strictly on verified compliant files.',
        ],
      },
      {
        heading: '2. Turning Every Closing Into 3 Future Deals & Shared Staff Wealth',
        body: [
          'Closing Day at the DLD Trustee office is the emotional peak of the borrower’s journey — and the exact moment Betterway compounds brand equity and staff income:',
        ],
        bullets: [
          'Attach /services Before FOL: Offering Conveyancing, Valuation coordination, and External Life Cover Assignment saves clients tens of thousands of AED while adding 15%–25% ancillary revenue shared with Advisors and Operations.',
          '≤ 2 Hours Post-DLD Closing: Operations sends the celebratory closing pack + Google Review link (guiding clients to mention "mortgage broker Dubai" and their advisor) + congratulates the referring RERA agent with payout date & "Who is your next buyer?"',
          'Homeowner Radar Enrollment: Log every client’s fixed-rate expiry date inside /portal/homeowner-radar so Betterway contacts them automatically 6 months before revert — creating effortless repeat buyout commissions!',
          'All-Staff Shared Commission Advantage: Advisors (15%–45% + AED 10M/qtr +5% Accelerator), Team Manager (Personal + 3%–5% Override), Operations (2%–4% Closing Pool + /services + Review Bonus), IT & Marketing (2%–3% Digital Attribution + CPL Bonus), HR Manager (5%–8% Corporate Workshops), PLUS Universal 10%–15% Internal Finder’s Fee for ANY staff referral!',
        ],
      },
    ],
    callDialogueTitle: 'Post-Closing 5-Star Review & Referral Message (Within 2 Hours of Property Transfer (DLD))',
    callDialogue:
      '“Congratulations again on receiving your Dubai Title Deed today! It was a genuine pleasure guiding your financing from Day 1 through DLD Trustee transfer with zero surprises. We have also logged your fixed-rate end date inside your Betterway Homeowner Radar so we can alert you 6 months early if a better rate becomes available. If you have 30 seconds, sharing a quick Google Review mentioning ‘mortgage broker Dubai’ helps other UAE families find transparent advice: [Google Review Link]. And anytime a friend or colleague is renewing their lease or buying, we’ll look after them with the same zero-fee care!”',
    dubaiCaseStudy: {
      profile: 'Consistent Advisor closing 4 mortgages/month (2 company leads + 2 personal/RERA-agent deals at AED 2M average) + 3 Google Reviews + 2 /services attachments.',
      challenge: 'At a standard fixed-salary bank desk, extra effort yields zero compounding monthly wealth.',
      betterwaySolution: 'Under Betterway’s Shared Commission Charter (assuming ~0.75% average bank commission = AED 15k/loan): quarterly volume crosses AED 24M (unlocking the +5% Quarterly Accelerator!) + Review kickers + /services share.',
      financialOutcome: 'Advisor earns ~AED 18,000–21,000+/month EXTRA above base salary (AED 216k–250k+/year extra!) while Operations, IT/Marketing, and HR simultaneously earn shared closing, digital, and corporate pools.',
    },
    redFlags: [
      'Opening a Mortgage Application missing Co-Borrower documents or Official Work Email (blocks bank verification and commission vesting).',
      'Forgetting to send the Google Review link within 2 hours while client excitement is at 100%.',
      'Failing to log fixed-rate expiry in Homeowner Radar (giving away a guaranteed future buyout deal!).',
    ],
    worksheetTitle: 'Lesson 06 Action Cheat Sheet — Closing & Commission Mastery',
    worksheetItems: [
      'Open Tab 03 (Shared Commission Lab) and model your personal Month-3 and Month-6 monthly/annual AED target.',
      'Bookmark the Mortgage Application Gate: BW-LGN ID + Co-Borrower 1:1 Parity + Official Work Emails + Client Portal Vault + CBUAE Consents.',
      'Complete the 12-Question Sales Mastery Capstone Exam below to generate your official Betterway Certification.',
    ],
    quiz: [
      {
        id: 's06-q1',
        question: 'Which two compliance items are mandatory on EVERY joint Mortgage Application (BW-LGN-YYYY-XXXX) inside Betterway OS?',
        options: [
          'Only Main Applicant passport copy',
          'Full Co-Borrower 1:1 Document Parity AND Official Work Email for both Main Applicant and Co-Borrower',
          'Only a personal Gmail address for the Main Applicant',
        ],
        correctIndex: 1,
        explanation: 'Co-Borrower 1:1 parity and official work emails prevent underwriting reverts and are mandatory Betterway OS compliance gates.',
      },
      {
        id: 's06-q2',
        question: 'When does staff shared commission vest and pay out under the Betterway Charter?',
        options: [
          'Immediately upon creating a Lead',
          'Strictly upon bank loan disbursal and cleared brokerage fee receipt (settled within 5–7 business days), subject to OS compliance',
          'Only once a year in December',
        ],
        correctIndex: 1,
        explanation: 'Disbursal-only vesting protects company cash flow while guaranteeing fast, transparent 5–7 day payouts once bank funds settle.',
      },
      {
        id: 's06-q3',
        question: 'How does ANY non-sales staff member (Operations, IT & Marketing, HR, Admin) earn immediate direct commission from their personal network?',
        options: [
          'They cannot earn referral commission',
          'Through the Universal All-Staff Internal Finder’s Fee (illustrative 10%–15% of Net Bank Commission) on any disbursed personal borrower or RERA agent referral',
          'Only by switching job titles',
        ],
        correctIndex: 1,
        explanation: 'Every Betterway staff member holds the Universal Finder’s Fee right, aligning the entire company around bringing business.',
      },
    ],
  },
];

export const OBJECTION_SIMULATOR_SCENARIOS: readonly ObjectionScenario[] = [
  {
    id: 'obj-01',
    category: 'Rate & Bank',
    persona: 'Salaried Dubai Marina Buyer (AED 2.4M)',
    objection: '“My own salary bank already offered me 3.99% fixed for 3 years. Why should I use a broker?”',
    context: 'Buyer assumes headline rate = cheapest mortgage and hasn’t checked revert margin or mandatory bank life insurance.',
    choices: [
      { label: '“Our banks can definitely beat 3.99% — sign with us and I’ll guarantee 3.79%.”', quality: 'weak', feedback: 'Compliance violation! Never promise or guarantee unverified rates.' },
      { label: '“Banks take too long directly; we are much faster than branches.”', quality: 'average', feedback: 'Too generic. Without financial proof, the buyer still thinks their bank is cheaper.' },
      { label: '“That’s a strong start — let’s verify 3 hidden items on their FOL: revert EIBOR margin, floor rate, and bank life cover %. A 0.10% lower fixed rate often costs AED 40k+ more over 5 years. Send me their sheet for a free 5-minute audit across 24 banks.”', quality: 'master', feedback: 'Textbook A.C.E. mastery! Validates the buyer, exposes real 5-year math, and wins an objective comparison.' },
    ],
    winningScript:
      '“Great that your salary bank is competing for you — if their 5-year total cost genuinely wins, I’ll tell you to take it. Before signing, let’s check three hidden figures on their quote: the revert margin after year 3, any floor clause, and their mandatory life-cover rate. A 0.10% lower fixed rate frequently costs AED 40,000+ extra over 5 years. Send me the summary and I’ll benchmark it across 24 UAE banks today at zero fee.”',
    keyMathOrRule: '5-Year Total Cost = Fixed Interest + Year 4–5 Revert (3M EIBOR + Margin) + Bank Life Cover (0.35–0.55% p.a. vs ~0.14% external) + Fees.',
  },
  {
    id: 'obj-02',
    category: 'Timing & EIBOR',
    persona: 'Dubai Hills Tenant Paying AED 180k/yr Rent',
    objection: '“I think EIBOR will drop over the next 6–12 months, so I’m going to renew my rent and wait.”',
    context: 'Buyer fears locking a rate today and missing a 0.50% drop next year.',
    choices: [
      { label: '“Nobody knows where EIBOR is going, so you might as well buy now.”', quality: 'weak', feedback: 'Dismissive — fails to prove why waiting is financially worse.' },
      { label: '“Property prices in Dubai always go up, so don’t wait.”', quality: 'average', feedback: 'Sounds like a sales pitch instead of calm private-banker math.' },
      { label: '“Smart question — let’s run the exact math: renewing rent burns AED 180,000 non-recoverably this year. If you buy now and EIBOR falls later, CBUAE caps your early exit fee at AED 10,500 max to refinance. Waiting burns AED 180k to chase ~AED 10k/yr in interest.”', quality: 'master', feedback: 'Crushes hesitation with indisputable UAE statutory math (AED 10k + VAT CBUAE exit cap).' },
    ],
    winningScript:
      '“Completely understand watching EIBOR closely. Here is the clean Dubai math: renewing your lease for 12 months burns AED 180,000 in non-recoverable rent. Meanwhile, CBUAE caps early mortgage settlement at 1% or AED 10,000 (+VAT) max. So buying now stops rent burn immediately — and if rates drop materially later, our Homeowner Radar alerts you to refinance under that AED 10k cap.”',
    keyMathOrRule: 'CBUAE Early Settlement Cap = min(1% of balance, AED 10,000) + 5% VAT (max AED 10,500).',
  },
  {
    id: 'obj-03',
    category: 'B2B Agent / Rival',
    persona: 'Independent RERA Brokerage Director (40 Agents)',
    objection: '“My agents already send mortgage buyers to Huspy or Holo. Why switch to Betterway?”',
    context: 'Agency principal is comfortable with status quo and hasn’t thought through brokerage channel conflict or complex-case drop-offs.',
    choices: [
      { label: '“We pay higher commissions than everyone else — just try us.”', quality: 'weak', feedback: 'Competing only on payout ignores trust, speed, and client protection.' },
      { label: '“We have 24 banks and nice portals too.”', quality: 'average', feedback: 'Parity claim — doesn’t show a distinct reason to switch.' },
      { label: '“Two reasons independent Dubai principals switch to BetterHub: (1) 100% pure-play neutrality — we NEVER hire rival real estate agents and sign a written Non-Compete Pledge protecting your buyers; (2) we rescue complex self-employed & non-listed cases factory brokers bounce, plus your agents get our free Form F Valuation Clause tool and 5–7 day payouts.”', quality: 'master', feedback: 'Directly hits rivals’ #1 structural vulnerability (channel conflict) + gives immediate agent utility.' },
    ],
    winningScript:
      '“Respect that you have an existing setup. Independent agency owners add BetterHub for two reasons: first, we are 100% pure-play mortgage brokers — we never run a competing real estate brokerage, and we sign a written Lead Protection Pledge. Second, give us the next 2 tricky self-employed or non-listed buyers that mass platforms stall on — plus free access to our Form F Valuation Clause Generator and 5–7 day payouts. Judge us strictly on closing speed.”',
    keyMathOrRule: 'BetterHub Wedge = Written Non-Compete Pledge + Form F Tool + Complex-Case Rescue + 5–7 Business Day Payout SLA.',
  },
  {
    id: 'obj-04',
    category: 'Cash / HNWI',
    persona: 'HNWI Investor Buying AED 9M Palm / Emirates Hills Villa',
    objection: '“I have liquid funds ready — why bother with mortgage paperwork when I can pay 100% cash?”',
    context: 'Affluent investor views mortgages as consumer debt rather than institutional balance-sheet optimization.',
    choices: [
      { label: '“Mortgages are much better than cash for everyone.”', quality: 'weak', feedback: 'Unsophisticated — HNWIs immediately tune out generic statements.' },
      { label: '“We can handle all the paperwork for you so it’s easy.”', quality: 'average', feedback: 'Addresses convenience but misses the wealth-structuring ROI.' },
      { label: '“Paying cash works for speed on transfer day — and many of our AED 5M–20M clients actually buy in cash to win a sharp discount, then use structured 50–60% equity release right after transfer so AED 4.5M+ stays liquid earning higher returns elsewhere. Would a 1-page liquidity comparison be useful?”', quality: 'master', feedback: 'Elite private-banker thinking! Preserves seller cash-discount power AND unlocks a high-ticket equity-release deal.' },
    ],
    winningScript:
      '“Paying cash gives you strong negotiating power at transfer — and you don’t have to give that up. Many of our AED 5M+ private clients close quickly in cash to capture a seller discount, then execute a clean 50–60% post-purchase equity release so AED 4–5M stays deployed in higher-yielding assets or a second property. Let our Executive Advisory desk model the yield spread on one page.”',
    keyMathOrRule: 'HNWI Cash-to-Equity-Release Play: Win cash discount on purchase → release 50%–60% equity post-transfer to preserve yield & liquidity.',
  },
  {
    id: 'obj-05',
    category: 'Rate & Bank',
    persona: 'First-Time Expat Buyer (AED 1.8M JVC Apartment)',
    objection: '“Wait — if your service is free to me, are you secretly inflating my bank rate to get paid?”',
    context: 'Smart, skeptical buyer protecting themselves against hidden markups.',
    choices: [
      { label: '“No, trust me, we never mark up rates.”', quality: 'weak', feedback: 'Asking for blind trust without explaining the bank-broker compensation model leaves doubt.' },
      { label: '“The bank pays us a finder’s fee.”', quality: 'average', feedback: 'Accurate but too brief to turn skepticism into confidence.' },
      { label: '“Great question — UAE banks set identical published credit-approved rates whether you walk into a branch or apply through a DET-licensed broker. Banks pay us from their institutional acquisition budget because we package clean, compliant files — and you receive the bank’s official written FOL directly. Nothing is added to your rate.”', quality: 'master', feedback: 'Turns skepticism into deep institutional trust in 20 seconds.' },
    ],
    winningScript:
      '“I’m glad you asked — transparency is our core rule. UAE banks pay licensed brokers directly from their customer-acquisition budget because we deliver complete, pre-vetted files. Your final pricing comes straight on the bank’s official Final Offer Letter with zero broker markup, and we disclose our full payment structure openly on betterwaymortgages.ae/how-we-get-paid.”',
    keyMathOrRule: 'Full disclosure builds trust: reference /how-we-get-paid and official written bank Final Offer Letter (FOL).',
  },
  {
    id: 'obj-06',
    category: 'Compliance & Process',
    persona: 'Joint Buyers (Husband & Wife) Opening Mortgage Application',
    objection: '“Why do you need my spouse’s official work email and full 6-month bank statements if my salary covers most of the loan?”',
    context: 'Client wants to shortcut Co-Borrower documentation at Mortgage Application stage.',
    choices: [
      { label: '“Okay, send just your documents for now and we’ll figure out your spouse later.”', quality: 'weak', feedback: 'Breaches Betterway OS mandatory Co-Borrower 1:1 Parity rule and guarantees a bank credit revert!' },
      { label: '“It’s just company policy, sorry.”', quality: 'average', feedback: 'Blaming "policy" sounds bureaucratic instead of protecting the client.' },
      { label: '“UAE bank underwriters verify every co-borrower identically — missing a work email or statement pauses credit approval for 5–7 days and risks your Form F deadline. Collecting both cleanly today through your private Client Portal gets your pre-approval issued in 3–5 days with zero back-and-forth.”', quality: 'master', feedback: 'Frames compliance as speed protection for the client while strictly enforcing Co-Borrower 1:1 Parity.' },
    ],
    winningScript:
      '“Great question — when two borrowers are on the Title Deed and mortgage, UAE bank credit teams verify both employment profiles identically, including official corporate work emails. Submitting a complete 1:1 file once inside your encrypted Betterway Client Portal avoids 7-day bank reverts and protects your Form F timeline.”',
    keyMathOrRule: 'Mandatory Betterway OS Gate: 100% Co-Borrower 1:1 Parity + Official Work Emails for both applicants.',
  },
  {
    id: 'obj-07',
    category: 'Rate & Bank',
    persona: 'Self-Employed Freezone Founder (DMCC)',
    objection: '“My business bank already rejected my mortgage — I don’t think any UAE bank lends to Freezone founders.”',
    context: 'Discouraged founder ready to give up on leveraged buying.',
    choices: [
      { label: '“Yeah, Freezone companies are very hard in Dubai.”', quality: 'weak', feedback: 'Kills a high-margin deal instead of diagnosing lender policy fit.' },
      { label: '“Let’s apply to 5 banks at once and see who says yes.”', quality: 'average', feedback: 'Dangerous! Shotgun submissions destroy AECB credit score.' },
      { label: '“Single-bank rejection only means your file missed THAT bank’s narrow policy — not the UAE market. Across 24 banks, several accept DMCC/IFZA via 12-month Credit Turnover or audited net profit with add-backs. Let’s audit your statements privately FIRST before pulling a single AECB inquiry.”', quality: 'master', feedback: 'Protects AECB score and positions Betterway as complex-underwriting experts.' },
    ],
    winningScript:
      '“One bank’s decline only tells us their narrow internal box — not the UAE market. Across our 24 partner banks, several specifically welcome DMCC and IFZA founders using either 12-month credit turnover or 2-year audited financials with depreciation add-backs. Let’s review your numbers internally first so we submit surgically to the exact right lender with zero wasted AECB hits.”',
    keyMathOrRule: 'Never shotgun-submit across banks! Pre-underwrite CTO vs. 2Y Audited Net Profit internally inside Betterway OS first.',
  },
  {
    id: 'obj-08',
    category: 'B2B Agent / Rival',
    persona: 'Dubai Leasing Agent (JVC / Marina)',
    objection: '“I only handle rentals — I don’t know anything about selling or mortgages.”',
    context: 'Leasing broker talks to 30+ renewing tenants/month without monetizing the ones leaving to buy.',
    choices: [
      { label: '“Okay, call me if you ever switch to sales.”', quality: 'weak', feedback: 'Walks away from an untapped zero-competition B2B referral channel!' },
      { label: '“You can still send me leads whenever you want.”', quality: 'average', feedback: 'No clear mechanism or incentive for the leasing agent to remember you.' },
      { label: '“You don’t need to sell a single property! Whenever a tenant complains about an AED 120k+ rent renewal, simply send them your co-branded BetterHub Rent-vs-Buy link. We handle 100% of the mortgage, and when they buy, Betterway pays your referral commission straight to your account in 5–7 days.”', quality: 'master', feedback: 'Turns lost tenant renewals into effortless passive commission for the leasing agent.' },
    ],
    winningScript:
      '“You don’t have to become a sales broker at all! Every month tenants tell you they’re leaving because rent jumped to AED 130k+. Instead of earning AED 0 when they leave, send them your personal BetterHub Rent-vs-Buy calculator link. Betterway does 100% of the mortgage work, and you earn referral commission when their loan disburses — zero extra effort.”',
    keyMathOrRule: 'Leasing-to-Buyer Wedge: Equip leasing agents with /calculators/rent-vs-buy-dubai + ?ref=BWP-XXXXX.',
  },
  {
    id: 'obj-09',
    category: 'Rate & Bank',
    persona: 'Existing Homeowner on Year-4 Revert Rate (AED 2.6M Balance)',
    objection: '“Refinancing sounds like too much hassle and fees just to save 1%.”',
    context: 'Homeowner paying EIBOR + 2.25% (~6.4%) doesn’t realize how fast buyouts break even.',
    choices: [
      { label: '“It’s really easy, trust me, just apply.”', quality: 'weak', feedback: 'Vague — fails to quantify the AED 25k–35k/year they are lighting on fire.' },
      { label: '“Fees are capped at AED 10,000 so it’s worth it.”', quality: 'average', feedback: 'Misses DLD 0.25%, valuation, and exact payback month.' },
      { label: '“Let’s look at the exact dirhams: 1% on AED 2.6M saves ~AED 26,000 in Year 1 alone. Total switching cost (AED 10,500 max exit cap + 0.25% DLD + valuation/trustee) is ~AED 24,000 — meaning you break even in ~11 months and pocket AED 50,000+ net over 3 years while our Operations desk handles all bank paperwork.”', quality: 'master', feedback: 'Concrete dirham payback math + white-glove Operations execution eliminates inertia.' },
    ],
    winningScript:
      '“Totally fair — nobody wants paperwork unless the net savings are huge. On AED 2.6M, dropping 1% saves roughly AED 26,000 per year. Even after CBUAE’s capped AED 10,500 exit fee, 0.25% DLD re-registration, and valuation, you break even in under 12 months and keep AED 50,000+ net over 3 years — and our Operations desk coordinates the entire transfer end to end.”',
    keyMathOrRule: 'Always quote exact Net 3-Year Buyout Savings & Payback Month using /calculators/buyout-refinance-savings.',
  },
  {
    id: 'obj-10',
    category: 'Compliance & Process',
    persona: 'Buyer Signing Form F This Evening',
    objection: '“The agent says another buyer is ready, so I need to sign Form F tonight without pre-approval.”',
    context: 'High-pressure resale scenario where buyer risks losing their 10% security deposit cheque.',
    choices: [
      { label: '“Go ahead and sign tonight — we’ll sort out the mortgage tomorrow.”', quality: 'weak', feedback: 'Irresponsible! If valuation comes in 10% short or DBR fails, the buyer can forfeit 10%!' },
      { label: '“Don’t sign anything for 2 weeks.”', quality: 'average', feedback: 'Unrealistic in hot Dubai communities — buyer may lose the property.' },
      { label: '“Protect your 10% deposit before putting pen to paper: (1) let’s run a 15-minute CBUAE DBR check right now so we know you qualify, and (2) insert Betterway’s 3-line Form F Valuation & FOL Protection Clause into Addendum F before signing tonight.”', quality: 'master', feedback: 'Balances Dubai deal speed with ironclad buyer deposit protection — builds lifelong loyalty.' },
    ],
    winningScript:
      '“Never risk your 10% cheque unprotected, and you don’t have to lose the unit either. Give me 15 minutes right now to verify your exact CBUAE DBR & LTV, and I’ll generate a clean 3-line Form F Valuation & Final Offer Letter protection clause from our tool for your conveyancer/agent to add before you sign tonight.”',
    keyMathOrRule: 'Immediate Utility: Use /tools/form-f-clause-generator live to safeguard buyer deposits.',
  },
  {
    id: 'obj-11',
    category: 'Timing & EIBOR',
    persona: 'International UK Non-Resident Investor',
    objection: '“I live in London — isn’t getting a Dubai mortgage impossible without flying in three times?”',
    context: 'Overseas buyer overwhelmed by cross-border logistics.',
    choices: [
      { label: '“Yes, you have to fly to Dubai for every signature.”', quality: 'weak', feedback: 'Inaccurate for remote POA workflows and kills international deals.' },
      { label: '“It’s all online, don’t worry.”', quality: 'average', feedback: 'Oversimplified — some banks require physical or POA-attested FOL/transfer steps.' },
      { label: '“Pre-approval and valuation are 100% digital through our encrypted Client Portal. For Final Offer Letter signing and DLD Trustee transfer, you can either make a single 2-day Dubai visit OR close remotely via a DLD-compliant Power of Attorney — here is our UK Buyer Dossier & Remote POA Closing Guide.”', quality: 'master', feedback: 'Accurate, reassuring, and leverages Betterway’s existing UK & Remote POA PDF dossiers.' },
    ],
    winningScript:
      '“Not at all — pre-approval, bank underwriting, and valuation happen 100% remotely via our encrypted Betterway Client Portal. For final transfer, clients either take one short Dubai trip or close smoothly via a Dubai Courts/notarized Power of Attorney. I’m sending you our UK Buyer Dossier and Remote POA Closing Guide right now.”',
    keyMathOrRule: 'Cross-border toolkit: 60% LTV non-resident desk + UK/EU/India/US/CIS PDF dossiers + Remote POA guide.',
  },
  {
    id: 'obj-12',
    category: 'B2B Agent / Rival',
    persona: 'Corporate HR Director (Listed Dubai Tech / Aviation Firm)',
    objection: '“We don’t allow sales pitches to our employees during work hours.”',
    context: 'HR Manager pitching an HR-to-HR free employee homeownership wellness session.',
    choices: [
      { label: '“We’ll just give quick 10-minute mortgage rate pitches at lunch.”', quality: 'weak', feedback: 'Immediate rejection from any corporate HR director.' },
      { label: '“We promise we won’t be pushy.”', quality: 'average', feedback: 'Still sounds like a hidden sales pitch.' },
      { label: '“100% agreed — we never pitch products. Our 45-minute Financial Clarity session is purely educational CBUAE literacy (rent vs. buy math, how unused credit cards impact DBR, DLD fees, and avoiding Form F traps). Zero product selling, zero mandatory sign-ups — employees only opt in if they want a free private check later.”', quality: 'master', feedback: 'Positions Betterway as a trusted financial wellness educator — unlocks 20–40 warm listed-company leads per session.' },
    ],
    winningScript:
      '“Completely respect that — we never run sales pitches inside workplaces. Our 45-minute session is strictly educational UAE financial literacy: rent-vs-buy math, how credit card limits affect CBUAE DBR, actual DLD closing budgets, and Form F deposit protection. Zero product selling, zero mandatory forms — employees simply leave better informed and can opt in privately later if they wish.”',
    keyMathOrRule: 'HR-to-HR Education First: Pure CBUAE literacy converts 25%–35% of attendees into warm voluntary Enquiries.',
  },
  ...EXTRA_OBJECTIONS,
];

export const INTERACTIVE_DEAL_LABS: readonly DealStructuringLab[] = [
  {
    id: 'lab-01',
    code: 'LAB-01',
    title: 'The Hidden 5% Credit Card DBR Rescue',
    profileType: 'Salaried',
    clientSummary: 'UAE Expat Resident earning AED 36,000/month buying their first ready apartment in Dubai Creek Harbour at AED 2,400,000 (80% LTV = AED 1,920,000 loan, 25 yrs, 4.19% fixed). Has AED 2,000/mo car loan + 5 credit cards totalling AED 130,000 limits (AED 0 balance).',
    metrics: [
      { label: 'Gross Salary', value: 'AED 36,000 / mo' },
      { label: 'Max 50% DBR Budget', value: 'AED 18,000 / mo' },
      { label: 'Stressed Mortgage EMI (6.19%)', value: '~AED 12,590 / mo' },
      { label: 'Car Loan + 5% Card Limits', value: 'AED 2,000 + AED 6,500' },
    ],
    question: 'Current Stressed DBR is 58.6% (AED 21,090 ÷ AED 36,000) — bank will REJECT! What is the cleanest, fastest rescue BEFORE submitting to bank credit?',
    options: [
      'Submit anyway and hope the bank ignores the AED 0 balance credit cards',
      'Have the client cancel/reduce credit card limits from AED 130,000 down to AED 40,000 (cutting AED 4,500/mo DBR hit → DBR drops to 46.1% PASS!)',
      'Tell the client to take a UAE personal loan to increase their down payment',
    ],
    correctIndex: 1,
    cbuaeBreakdown: [
      'Current Liabilities: AED 12,590 (Stressed EMI) + AED 2,000 (Auto) + AED 6,500 (5% of AED 130k cards) = AED 21,090 (58.6% DBR → FAIL).',
      'After reducing card limits by AED 90,000: Card DBR hit drops from AED 6,500 to AED 2,000/mo.',
      'New Total Debt: AED 12,590 + AED 2,000 + AED 2,000 = AED 16,590 ÷ AED 36,000 = 46.1% DBR → CLEAN PASS!',
      'Reminder: Down payment can NEVER be funded by a UAE personal loan under CBUAE regulations.',
    ],
    bankStrategy: 'Obtain card cancellation/limit-reduction letters + updated AECB reflection before formal credit submission.',
    closingLine: '“By trimming AED 90,000 of unused card limits today, you move from an automatic bank rejection to a spotless 46% DBR pre-approval in 4 days.”',
  },
  {
    id: 'lab-02',
    code: 'LAB-02',
    title: 'DMCC Self-Employed: Audited Profit Dip vs. 12M CTO',
    profileType: 'Self-Employed',
    clientSummary: '100% owner of a 3-year-old DMCC digital agency buying an AED 3,200,000 villa (75% LTV = AED 2.4M loan). Year 1 audited net profit = AED 720,000; Year 2 audited net profit = AED 520,000 (27.8% decline due to office expansion). Clean 12-month business bank credits = AED 5,400,000.',
    metrics: [
      { label: 'Shareholding / Vintage', value: '100% · 3 Years (DMCC)' },
      { label: 'Audited Net Profit YoY', value: 'AED 720k → AED 520k (-27.8%)' },
      { label: 'Clean 12M Bank Credits', value: 'AED 5,400,000' },
      { label: 'Industry CTO Margin (Services)', value: '18% – 20%' },
    ],
    question: 'Why will submitting under a standard 2-Year Audited Net Profit bank likely stall, and which underwriting track wins this deal cleanly?',
    options: [
      'Year 2 net profit dropped >20% (triggering CBUAE/bank decline-trend red flag); switch surgically to a partner bank offering 12M Credit Turnover (AED 5.4M × 18% ÷ 12 = AED 81,000/mo qualifying income)',
      'Hide the Year 2 audited financials and only send Year 1',
      'Tell the founder Freezone owners cannot obtain UAE mortgages',
    ],
    correctIndex: 0,
    cbuaeBreakdown: [
      'Audited Profit Rule: A >20% YoY net profit drop triggers heavy credit scrutiny or automatic decline at conservative audited-financials lenders.',
      '12M CTO Calculation: AED 5,400,000 qualifying credits (after excluding internal transfers) × 18% services margin × 100% shareholding ÷ 12 = AED 81,000/month qualifying income!',
      'At AED 81k/mo income, Stressed EMI on AED 2.4M (~AED 15,700/mo) produces a rock-solid ~19.4% DBR.',
    ],
    bankStrategy: 'Select one of our 24 panel banks with an active Freezone CTO policy; include a crisp 1-paragraph business expansion note explaining healthy top-line growth.',
    closingLine: '“Rather than letting a one-time expansion expense stall your audited-profit file, we structure cleanly under 12-month credit turnover where your AED 5.4M revenue qualifies effortlessly.”',
  },
  {
    id: 'lab-03',
    code: 'LAB-03',
    title: 'UK Non-Resident Buyer: 60% LTV & FX Haircut',
    profileType: 'Non-Resident',
    clientSummary: 'London-based British consultant earning GBP 140,000 gross/year (~AED 650,000/yr) purchasing an AED 2,500,000 holiday/investment apartment in Dubai Marina. Wants maximum legal borrowing power and remote execution.',
    metrics: [
      { label: 'Gross Foreign Income', value: 'GBP 140k (~AED 54,166/mo)' },
      { label: 'Standard Non-Res LTV Cap', value: '60% LTV (AED 1.50M Loan)' },
      { label: 'FX / Tax Haircut (~30%)', value: 'Net ~AED 37,900 / mo' },
      { label: 'Cash Required (40% + ~7%)', value: '~AED 1,175,000' },
    ],
    question: 'What is the #1 mistake junior advisors make when quoting this UK buyer, and how do you structure it accurately?',
    options: [
      'Quoting 80% Expat Resident LTV and using gross pre-tax GBP salary — instead, quote 60% Non-Resident LTV, apply a ~30% FX/tax haircut to net UK income, verify UK mortgage/debt commitments, and offer Remote POA closing',
      'Promising 85% LTV because Dubai welcomes UK investors',
      'Telling them they must establish a UAE company first',
    ],
    correctIndex: 0,
    cbuaeBreakdown: [
      'LTV Cap: Non-residents are capped at 60% LTV (up to 50%–60% depending on lender tier and developer whitelist) → AED 1.50M max loan on AED 2.5M.',
      'Income Haircut: Lenders assess net post-tax foreign income + apply FX haircut (~25%–35% total reduction) and include existing UK mortgage/loan commitments inside DBR.',
      'Cash-to-Close: 40% down payment (AED 1,000,000) + 4% DLD (AED 100,000) + 0.25% mortgage reg + trustee + valuation + brokerage ≈ AED 1.175M total liquid funds.',
    ],
    bankStrategy: 'Pair with a non-resident-friendly UAE lender (e.g., ENBD, FAB, Mashreq, CBD, ADIB) and share Betterway-UK-Buyer-Dubai-Mortgage-Dossier.pdf + Remote-POA-Dubai-Mortgage-Closing.pdf.',
    closingLine: '“We structure your 60% LTV facility completely digitally via our Client Portal — pre-approved in writing before you even board a flight or sign a POA.”',
  },
  {
    id: 'lab-04',
    code: 'LAB-04',
    title: 'Post-Fixed Revert Shock: Buyout Break-Even Audit',
    profileType: 'Buyout / Refinance',
    clientSummary: 'Homeowner with AED 2,800,000 remaining mortgage balance just rolled off a 3-year fixed rate onto 3M EIBOR + 2.30% (~6.45% variable, EMI ~AED 19,860/mo on 21 yrs remaining). Betterway can refinance onto a 3-year fixed 4.19% (~AED 16,650/mo).',
    metrics: [
      { label: 'Outstanding Loan Balance', value: 'AED 2,800,000' },
      { label: 'Current vs. New EMI', value: 'AED 19,860 → AED 16,650' },
      { label: 'Monthly Cash-Flow Saving', value: 'AED 3,210 / month' },
      { label: 'Est. Total Switching Cost', value: '~AED 25,000 all-in' },
    ],
    question: 'What is the exact payback period and 3-year net savings that closes this buyout on Call #1?',
    options: [
      'Switching costs AED 85,000 so don’t refinance',
      'Payback is under 8 months (AED 25,000 ÷ AED 3,210), delivering ~AED 90,500+ net cash-flow savings over the 3-year fixed period!',
      'Wait another 2 years to refinance',
    ],
    correctIndex: 1,
    cbuaeBreakdown: [
      'CBUAE Max Early Exit Fee: min(1% × AED 2.8M, AED 10,000) + 5% VAT = AED 10,500.',
      'DLD Mortgage Re-Registration: 0.25% × AED 2.8M + AED 290 = AED 7,290.',
      'Valuation (~AED 3,000) + Trustee (~AED 4,200) → Total switching cost ≈ AED 25,000 (and some banks offer partial fee waivers/cashback!).',
      '36-Month Gross Payment Reduction = AED 3,210 × 36 = AED 115,560 → Net 3-Year Saving ≈ AED 90,560!',
    ],
    bankStrategy: 'Run live inside /calculators/buyout-refinance-savings, send Betterway-Buyout-Refinance-Breakeven-Workbook.pdf, and check if current lender issues a counter-retention offer.',
    closingLine: '“Every 30 days you stay on your revert rate costs AED 3,210. You recover 100% of switching fees in month 8 and save over AED 90,000 net in 3 years.”',
  },
  {
    id: 'lab-05',
    code: 'LAB-05',
    title: 'Off-Plan 90-Day Handover With Equity Uplift',
    profileType: 'Off-Plan Handover',
    clientSummary: 'Expat bought an Emaar off-plan townhouse at AED 2,200,000 on a 60/40 payment plan (AED 1,320,000 already paid; AED 880,000 due at handover in 80 days). Market value at completion is now AED 2,750,000.',
    metrics: [
      { label: 'Original Purchase Price', value: 'AED 2,200,000' },
      { label: 'Final 40% Handover Balance', value: 'AED 880,000 (Due in 80d)' },
      { label: 'Current Market Valuation', value: 'AED 2,750,000 (+25% uplift)' },
      { label: 'LTV Financing Basis', value: 'Lower of OP or Valuation (most banks) vs. Equity Uplift Banks' },
    ],
    question: 'How do you structure this handover so the client pays AED 0 extra cash at completion and avoids developer late penalties?',
    options: [
      'Apply 10 days before handover using a bank that takes 3 weeks for valuation',
      'Open Mortgage Application immediately (80 days out): 40% final balance (AED 880k) is just 40% of original price — easily covered under standard 80% LTV with zero extra cash! Also brief client on banks allowing post-handover equity release on the AED 550k uplift if they want liquidity for furnishing/investing',
      'Tell the client off-plan handovers require 50% cash at completion',
    ],
    correctIndex: 1,
    cbuaeBreakdown: [
      'Completion LTV Rule: At ready handover (post-BCC), standard ready-property LTV applies (up to 80% for expat first home, not the 50% under-construction off-plan cap!).',
      'Financing Needed: AED 880,000 is only 40% of AED 2.2M OP → effortless LTV approval + Oqood 4% DLD was already paid at launch, so upfront closing costs are mainly 0.25% mortgage reg + valuation + title deed!',
      'Equity Uplift Bonus: Selected UAE banks allow lending against current market valuation OR post-handover equity release once Title Deed issues.',
    ],
    bankStrategy: 'Start pre-approval today (valid 60–90 days), coordinate valuation right as developer opens snagging/access, and share Betterway-OffPlan-90-Day-Handover-Timeline.pdf.',
    closingLine: '“Because you already paid 60% during construction, the bank can fund 100% of your final AED 880,000 handover balance with zero extra deposit needed — let’s lock pre-approval now so you beat the developer’s deadline.”',
  },
  ...EXTRA_LABS,
];

export const FREE_CERTIFIED_COURSES: readonly FreeCertifiedCourse[] = [
  // TRACK 1: CONSULTATIVE & INBOUND SALES
  {
    id: 'cert-hs-inbound-sales',
    track: 'Consultative & Inbound Sales',
    title: 'Inbound Sales Certification Course',
    provider: 'HubSpot Academy',
    url: 'https://academy.hubspot.com/courses/inbound-sales',
    duration: '3.5 hours · 5 lessons + exam',
    credentialType: '100% Free Official Certificate',
    targetPositions: ['Mortgage Advisors', 'Team Manager', 'HR Manager'],
    whyItMattersAtBetterway: 'Directly teaches modern consultative discovery, buyer-context qualification, and non-pushy closing — matching Betterway’s Sovereign senior-banker sales style.',
    priority: 'Mandatory (First 30 Days)',
  },
  {
    id: 'cert-hs-frictionless',
    track: 'Consultative & Inbound Sales',
    title: 'Frictionless Sales Certification Course',
    provider: 'HubSpot Academy',
    url: 'https://academy.hubspot.com/courses/frictionless-sales',
    duration: '2 hours · 4 lessons + exam',
    credentialType: '100% Free Official Certificate',
    targetPositions: ['Team Manager', 'Operations Manager', 'Mortgage Advisors'],
    whyItMattersAtBetterway: 'Teaches the Flywheel growth model and how to strip administrative friction out of CRM/pipeline handoffs so Advisors spend 80% of time selling.',
    priority: 'Mandatory (First 30 Days)',
  },
  {
    id: 'cert-sf-negotiation',
    track: 'Negotiation & Deal Management',
    title: 'Sales Contracts, Negotiation & Deal Management Modules',
    provider: 'Salesforce Trailhead',
    url: 'https://trailhead.salesforce.com/content/learn/modules/sales-contracts-and-negotiation-quick-look',
    duration: '2–3 hours · Interactive modules',
    credentialType: 'Free Course + Verified Badge',
    targetPositions: ['Mortgage Advisors', 'Team Manager', 'Executive Director'],
    whyItMattersAtBetterway: 'Sharpens deal-stage negotiation, contract milestone control (like Form F & FOL conditions), and handling multi-stakeholder buyer/agent deals.',
    priority: 'Recommended (Days 31–60)',
  },
  {
    id: 'cert-sf-rep-trailmix',
    track: 'Negotiation & Deal Management',
    title: 'Agentforce Sales Foundations & Sales Rep Trailmix',
    provider: 'Salesforce Trailhead',
    url: 'https://trailhead.salesforce.com/users/strailhead/trailmixes/prepare-for-your-salesforce-certified-sales-representative-cred',
    duration: '8–12 hours · Guided learning path',
    credentialType: 'Free Course + Verified Badge',
    targetPositions: ['Mortgage Advisors', 'Team Manager'],
    whyItMattersAtBetterway: 'Comprehensive enterprise CRM pipeline discipline, territory planning (B2B RERA agent books), and forecasting accuracy.',
    priority: 'Specialist Track (Days 61–90)',
  },

  // TRACK 2: FINANCE, ACCOUNTING & CREDIT ANALYSIS
  {
    id: 'cert-cfi-accounting',
    track: 'Finance, Accounting & Credit',
    title: 'Accounting Fundamentals for Financial Professionals',
    provider: 'Corporate Finance Institute (CFI)',
    url: 'https://corporatefinanceinstitute.com/course/learn-accounting-fundamentals-corporate-finance/',
    duration: '3 hours · Self-paced',
    credentialType: 'Free Course + Verified Badge',
    targetPositions: ['Mortgage Advisors', 'Team Manager', 'Operations Manager'],
    whyItMattersAtBetterway: 'Essential for packaging Self-Employed UAE business owners (DMCC/IFZA/Mainland): decode income statements, balance sheets, depreciation add-backs & owner drawings.',
    priority: 'Mandatory (First 30 Days)',
  },
  {
    id: 'cert-cfi-statements',
    track: 'Finance, Accounting & Credit',
    title: 'Reading Financial Statements',
    provider: 'Corporate Finance Institute (CFI)',
    url: 'https://corporatefinanceinstitute.com/course/learn-to-read-financial-statements/',
    duration: '2 hours · Self-paced',
    credentialType: 'Free Course + Verified Badge',
    targetPositions: ['Mortgage Advisors', 'Team Manager', 'Executive Director'],
    whyItMattersAtBetterway: 'Directly equips advisors to audit 2-year UAE audited financials, spot the >20% net-profit decline red flag early, and speak like an institutional banker.',
    priority: 'Recommended (Days 31–60)',
  },
  {
    id: 'cert-cfi-excel',
    track: 'Finance, Accounting & Credit',
    title: 'Excel Fundamentals — Formulas for Finance',
    provider: 'Corporate Finance Institute (CFI)',
    url: 'https://corporatefinanceinstitute.com/course/excel-fundamentals-formulas-for-finance/',
    duration: '3.5 hours · Hands-on finance Excel',
    credentialType: 'Free Course + Verified Badge',
    targetPositions: ['Mortgage Advisors', 'Operations Manager', 'Team Manager'],
    whyItMattersAtBetterway: 'Master PMT/amortization math, buyout break-even sensitivity tables, and multi-property HNWI cash-flow models.',
    priority: 'Recommended (Days 31–60)',
  },
  {
    id: 'cert-alison-fin-counselling',
    track: 'Finance, Accounting & Credit',
    title: 'Introduction to Financial Counselling (DTI/DBR & Loan Comparison)',
    provider: 'Alison (CPD-Accredited)',
    url: 'https://alison.com/course/introduction-to-financial-counselling',
    duration: '3 hours · Self-paced + assessment',
    credentialType: 'Free Course + Verified Badge',
    targetPositions: ['Mortgage Advisors', 'Operations Manager'],
    whyItMattersAtBetterway: 'Covers loan application structuring, creditworthiness evaluation, debt-to-income (DBR) risk ratios, debt consolidation, and long-term borrower trust (course 100% free; digital cert optional).',
    priority: 'Recommended (Days 31–60)',
  },
  {
    id: 'cert-openlearn-finance',
    track: 'Finance, Accounting & Credit',
    title: 'Accounting, Finance & Stakeholder Management Courses',
    provider: 'The Open University (OpenLearn)',
    url: 'https://www.open.edu/openlearn/money-business/accounting-finance/stakeholders-marketing-and-finance/content-section-2.1',
    duration: '6–10 hours · University-authored',
    credentialType: '100% Free Official Certificate',
    targetPositions: ['Operations Manager', 'Team Manager', 'HR Manager'],
    whyItMattersAtBetterway: 'Free UK Open University Statement of Participation strengthening institutional finance literacy and stakeholder governance.',
    priority: 'Specialist Track (Days 61–90)',
  },

  // TRACK 3: UAE AML/CFT & REGULATORY COMPLIANCE
  {
    id: 'cert-proaml-uae-framework',
    track: 'UAE AML/CFT & Compliance',
    title: 'Free UAE AML/CFT Compliance Framework Course (CR 134/2025)',
    provider: 'ProAML Training (UAE Specialist)',
    url: 'https://learn.proamltraining.com/course/setting-the-right-compliance-framework-with-robust-aml-cft-policies-and-procedures/',
    duration: '2–3 hours · UAE regulatory focus',
    credentialType: '100% Free Official Certificate',
    targetPositions: ['Operations Manager', 'HR Manager', 'Team Manager', 'Mortgage Advisors'],
    whyItMattersAtBetterway: 'Built specifically for UAE AML/CFT compliance (CDDs, Source of Funds verification, goAML awareness, senior-management governance) — huge credibility with UAE banks & DET.',
    priority: 'Mandatory (First 30 Days)',
  },
  {
    id: 'cert-proaml-dnfbp-quiz',
    track: 'UAE AML/CFT & Compliance',
    title: 'UAE Real Estate / DNFBP Free Compliance 10 Scenario Assessment',
    provider: 'ProAML Training',
    url: 'https://learn.proamltraining.com/assessments',
    duration: '30 minutes · Graded scenarios',
    credentialType: 'Free Regulatory Resource / Assessment',
    targetPositions: ['Mortgage Advisors', 'Operations Manager', 'Team Manager'],
    whyItMattersAtBetterway: 'Tests real UAE real estate AML red flags (cash triggers ≥ AED 55,000, third-party transfers, offshore SOF) with full legal explanations.',
    priority: 'Mandatory (First 30 Days)',
  },
  {
    id: 'cert-cbuae-rulebook',
    track: 'UAE AML/CFT & Compliance',
    title: 'CBUAE Official Rulebook — Real Estate & LFI Guidance',
    provider: 'Central Bank of the UAE (CBUAE)',
    url: 'https://rulebook.centralbank.ae/en/rulebook/guidance-licensed-financial-institutions-providing-services-real-estate-and-precious',
    duration: 'Reference · Primary UAE Law',
    credentialType: 'Free Regulatory Resource / Assessment',
    targetPositions: ['Founder & Managing Director', 'Executive Director', 'Team Manager', 'Operations Manager'],
    whyItMattersAtBetterway: 'Direct primary regulatory source from the UAE Central Bank so every advisor disclosure, LTV/DBR statement, and source-of-funds review stays 100% compliant.',
    priority: 'Mandatory (First 30 Days)',
  },

  // TRACK 4: DIGITAL BRAND, SOCIAL MEDIA & SEO/AEO
  {
    id: 'cert-google-digital-mktg',
    track: 'Digital Brand, Social & SEO/AEO',
    title: 'Fundamentals of Digital Marketing (17 Modules)',
    provider: 'Google Skillshop (IAB / Open Univ. Accredited)',
    url: 'https://skillshop.withgoogle.com/',
    duration: '40 hours · Self-paced + exam',
    credentialType: '100% Free Official Certificate',
    targetPositions: ['IT & Marketing Lead', 'HR Manager', 'Mortgage Advisors'],
    whyItMattersAtBetterway: 'The gold-standard free credential covering search, social, local GBP, content, analytics, and multi-channel budget allocation.',
    priority: 'Recommended (Days 31–60)',
  },
  {
    id: 'cert-google-ads-ga4',
    track: 'Digital Brand, Social & SEO/AEO',
    title: 'Google Ads Search & Google Analytics 4 (GA4) Certifications',
    provider: 'Google Skillshop',
    url: 'https://skillshop.withgoogle.com/googleads/',
    duration: '6 hours total · 2 free official exams',
    credentialType: '100% Free Official Certificate',
    targetPositions: ['IT & Marketing Lead'],
    whyItMattersAtBetterway: 'Directly drives Betterway’s 45% Google Search budget, Smart Bidding, and Offline Conversion (`gclid` → Pre-Approval) optimization.',
    priority: 'Mandatory (First 30 Days)',
  },
  {
    id: 'cert-hs-social-media',
    track: 'Digital Brand, Social & SEO/AEO',
    title: 'Social Media Marketing Certification Course',
    provider: 'HubSpot Academy',
    url: 'https://academy.hubspot.com/courses/social-media',
    duration: '5 hours · LinkedIn-verified cert',
    credentialType: '100% Free Official Certificate',
    targetPositions: ['IT & Marketing Lead', 'Mortgage Advisors', 'HR Manager'],
    whyItMattersAtBetterway: 'Empowers every staff member filming Wednesday Studio Reels/TikToks and posting LinkedIn thought leadership to maximize organic reach & DM conversions.',
    priority: 'Mandatory (First 30 Days)',
  },
  {
    id: 'cert-hs-content-mktg',
    track: 'Digital Brand, Social & SEO/AEO',
    title: 'Content Marketing Certification Course',
    provider: 'HubSpot Academy',
    url: 'https://academy.hubspot.com/courses/content-marketing',
    duration: '7 hours · LinkedIn-verified cert',
    credentialType: '100% Free Official Certificate',
    targetPositions: ['IT & Marketing Lead', 'Team Manager'],
    whyItMattersAtBetterway: 'Directly powers our 2x/week SEO insight articles, 52 PDF lead-magnet funnels, and YouTube 10-Part Mortgage Masterclass.',
    priority: 'Recommended (Days 31–60)',
  },
  {
    id: 'cert-linkedin-labs',
    track: 'Digital Brand, Social & SEO/AEO',
    title: 'LinkedIn Marketing & Advertising Fundamentals Certifications',
    provider: 'LinkedIn Marketing Labs',
    url: 'https://training.marketing.linkedin.com/',
    duration: '4 hours · Free official exams',
    credentialType: '100% Free Official Certificate',
    targetPositions: ['IT & Marketing Lead', 'HR Manager', 'Executive Director', 'Team Manager'],
    whyItMattersAtBetterway: 'Directly accelerates B2B RERA Agency Owner outreach, HR-to-HR Corporate Workshop booking, Employer Branding, and Self-Employed/HNWI LinkedIn campaigns.',
    priority: 'Recommended (Days 31–60)',
  },
  {
    id: 'cert-semrush-ai-seo',
    track: 'Digital Brand, Social & SEO/AEO',
    title: 'Free SEO & AI Search (GEO / AEO) Certifications',
    provider: 'Semrush Academy',
    url: 'https://www.semrush.com/academy/courses/ai-search/',
    duration: '2–4 hours · Self-paced + cert',
    credentialType: '100% Free Official Certificate',
    targetPositions: ['IT & Marketing Lead'],
    whyItMattersAtBetterway: 'Directly trains our growth lead on winning Google Page 1 AND ChatGPT / Perplexity / Gemini AI answer citations across all 433 multilingual pages.',
    priority: 'Mandatory (First 30 Days)',
  },
];

export const ROLE_CERTIFICATION_ROADMAPS: readonly RoleCertificationPath[] = [
  {
    position: 'Mortgage Advisors (Tracks A & B)',
    day30: ['Betterway OS Sales Mastery Exam (All 6 Videos + 12 Objections)', 'HubSpot Inbound Sales Certification (Free)', 'ProAML UAE Free Compliance 10 Assessment'],
    day60: ['CFI Accounting Fundamentals (Self-Employed P&L Mastery)', 'HubSpot Social Media Marketing (Personal Brand Reels)', 'Salesforce Trailhead Negotiation & Deal Management'],
    day90: ['CFI Reading Financial Statements (2Y Audited Mastery)', 'Alison Financial Counselling (DTI/DBR Mastery)'],
  },
  {
    position: 'Team Manager',
    day30: ['Betterway OS Sales Mastery Exam', 'HubSpot Frictionless Sales Certification (Free)', 'ProAML UAE AML/CFT Compliance Framework Certificate'],
    day60: ['CFI Reading Financial Statements + Excel Finance', 'LinkedIn Marketing Fundamentals (B2B Agency Authority)'],
    day90: ['Salesforce Trailhead Sales Foundations Trailmix', 'HubSpot Content Marketing (YouTube Masterclass Lead)'],
  },
  {
    position: 'Operations Manager',
    day30: ['Betterway OS Sales & Closing Mastery Exam', 'ProAML UAE AML/CFT Compliance Framework Certificate', 'CBUAE Official Real Estate & LFI Rulebook'],
    day60: ['HubSpot Frictionless Sales (SLA & Handoff Velocity)', 'CFI Excel Fundamentals (Closing & Amortization Audits)'],
    day90: ['OpenLearn Accounting & Stakeholder Governance Certificate'],
  },
  {
    position: 'IT & Marketing Lead',
    day30: ['Google Skillshop: Google Ads Search + GA4 Certifications', 'Semrush Academy: Free AI Search (GEO/AEO) Certification', 'HubSpot Social Media Marketing Certification'],
    day60: ['LinkedIn Marketing & Advertising Fundamentals', 'HubSpot Content Marketing Certification', 'Meta Blueprint Free Reels & Lead Gen Library'],
    day90: ['Google Skillshop: Fundamentals of Digital Marketing (40h Accredited)'],
  },
  {
    position: 'HR Manager',
    day30: ['Betterway OS Sales Mastery Exam (Corporate Workshop Pitch)', 'ProAML UAE AML/CFT Compliance Framework Certificate', 'HubSpot Inbound Sales (HR-to-HR Consultative Outreach)'],
    day60: ['LinkedIn Marketing Fundamentals (Employer Brand & HR Network)', 'HubSpot Social Media Marketing Certification'],
    day90: ['OpenLearn Stakeholder & Governance Statement of Participation'],
  },
];

export const CAPSTONE_EXAM_QUESTIONS: readonly SalesLessonQuiz[] = [
  {
    id: 'cap-01',
    question: 'What is Betterway’s locked 3-stage borrower lifecycle terminology inside Betterway OS?',
    options: ['Contact → Quote → Signed', 'Leads → Enquiry → Client (Mortgage Application BW-LGN-YYYY-XXXX)', 'Cold → Warm → Closed'],
    correctIndex: 1,
    explanation: 'All staff must strictly use Leads → Enquiry → Client (Mortgage Application BW-LGN-YYYY-XXXX) across Betterway OS.',
  },
  {
    id: 'cap-02',
    question: 'What is the mandatory inbound Speed-to-Lead response SLA for website, WhatsApp & ad leads?',
    options: ['Same business day', 'Within 15 minutes (Mon–Sat 09:00–19:00 GST)', 'Within 3 hours'],
    correctIndex: 1,
    explanation: 'Sub-15-minute phone + WhatsApp voice-note response converts 4x–6x more Dubai mortgage buyers.',
  },
  {
    id: 'cap-03',
    question: 'A buyer has AED 100,000 in unused credit card limits (AED 0 balance). How much monthly liability do UAE banks assess in DBR?',
    options: ['AED 0', 'AED 5,000 / month (5% of total sanctioned limits)', 'AED 1,500 / month'],
    correctIndex: 1,
    explanation: 'CBUAE underwriting counts 5% of total credit card limits regardless of zero monthly statement balance.',
  },
  {
    id: 'cap-04',
    question: 'What is the CBUAE statutory cap on mortgage early-settlement fees for a AED 2.5M buyout refinance?',
    options: ['1% uncapped (AED 25,000)', '1% or AED 10,000, whichever is lower (+ 5% VAT = AED 10,500 max)', '2% of remaining principal'],
    correctIndex: 1,
    explanation: 'The AED 10,000 (+5% VAT) statutory ceiling makes refinancing highly profitable whenever rates drop materially.',
  },
  {
    id: 'cap-05',
    question: 'What is Betterway’s #1 B2B competitive wedge against large PropTech rivals that also operate real estate brokerages?',
    options: ['100% pure-play mortgage neutrality + written Non-Compete Lead Protection Pledge', 'Charging buyers a 1% advisory fee', 'Listing competing properties on Bayut'],
    correctIndex: 0,
    explanation: 'Independent Dubai RERA agencies choose BetterHub because we never compete for their property clients.',
  },
  {
    id: 'cap-06',
    question: 'Under 2-Year Audited Net Profit underwriting for a Self-Employed founder, what triggers a major credit policy red flag?',
    options: ['Having a DMCC trade licence', 'A >20% net profit decline in Year 2 compared to Year 1', 'Holding 100% shareholding'],
    correctIndex: 1,
    explanation: 'A >20% YoY net profit drop triggers strict credit scrutiny or caps income at the lower year — check 12M CTO alternatives first.',
  },
  {
    id: 'cap-07',
    question: 'What LTV cap typically applies to a Non-Resident international buyer purchasing ready Dubai residential property?',
    options: ['85% LTV', '80% LTV', '60% LTV (plus lender FX / foreign-tax income haircuts)'],
    correctIndex: 2,
    explanation: 'Non-resident buyers are capped at ~60% LTV under UAE bank policies, alongside FX and foreign tax haircuts.',
  },
  {
    id: 'cap-08',
    question: 'Which two items are strictly mandatory on every joint Mortgage Application (BW-LGN) before Operations handoff?',
    options: ['Only Main Applicant salary slip', 'Co-Borrower 1:1 Document Parity + Official Work Email for BOTH applicants', 'Only a signed Form F'],
    correctIndex: 1,
    explanation: 'Mandatory Co-Borrower 1:1 Parity and Official Work Emails eliminate bank reverts and protect commission vesting.',
  },
  {
    id: 'cap-09',
    question: 'In the A.C.E. Objection Framework, how should you respond when a buyer says "My own bank offered 0.10% lower"?',
    options: [
      'Guarantee you will beat their rate by 0.25%',
      'Acknowledge → Clarify 5-Year Math (revert EIBOR margin, floor, mandatory bank life cover %) → Offer a free 24-bank written audit',
      'Tell them their bank is lying',
    ],
    correctIndex: 1,
    explanation: 'A 0.10% lower teaser rate often costs AED 40k+ more over 5 years once revert margins and bank life cover are audited.',
  },
  {
    id: 'cap-10',
    question: 'Within how many hours of DLD Trustee transfer must Operations trigger the 5-star Google Review & Agent Praise Loop?',
    options: ['Within 2 hours', 'After 14 days', 'At quarter-end'],
    correctIndex: 0,
    explanation: 'Capturing verified Google Reviews within 2 hours maximizes response rates and powers Google Map Pack & AI Answer visibility.',
  },
  {
    id: 'cap-11',
    question: 'How does Betterway’s All-Staff Shared Commission Charter benefit non-sales staff (Operations, IT & Marketing, HR)?',
    options: [
      'Only Advisors receive commission',
      'Role-specific pools (Closing / Digital Attribution / Corporate Workshops) PLUS the Universal 10%–15% Internal Finder’s Fee on personal referrals',
      'Flat fixed salary only',
    ],
    correctIndex: 1,
    explanation: 'Every single Betterway position shares directly in brokerage growth above fixed base salary.',
  },
  {
    id: 'cap-12',
    question: 'When does staff shared commission vest and settle under Betterway’s cash-flow safeguards?',
    options: [
      'Upon initial calculator submission',
      'Strictly upon bank disbursal & cleared brokerage fee receipt (paid within 5–7 business days), subject to clean Betterway OS compliance',
      'Upon bank valuation booking',
    ],
    correctIndex: 1,
    explanation: 'Disbursal-only vesting protects working capital while ensuring fast, transparent 5–7 business day payouts.',
  },
];
