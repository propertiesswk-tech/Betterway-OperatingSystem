/**
 * Betterway Mortgages OS — Complete Self-Learning Academy, Encyclopedia,
 * Jargons Dictionary, Interactive Formulas, Role Checklists & Corporate Workbook.
 * Written in simple, crystal-clear plain English for zero-confusion self-learning.
 */

import { EXTRA_ARTICLES, EXTRA_JARGONS, EXTRA_MODULES } from './academy-extended';

export interface AcademyQuizQuestion {
  id: string;
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
}

export interface AcademyModule {
  id: string;
  number: string;
  title: string;
  durationMin: number;
  level: 'Foundation' | 'Intermediate' | 'Mastery';
  summary: string;
  keyTakeaways: string[];
  plainEnglishGuide: string[];
  realExample: string;
  quiz: AcademyQuizQuestion[];
}

export interface EncyclopediaArticle {
  id: string;
  category: 'CBUAE Rules' | 'Underwriting' | 'Islamic Finance' | 'DLD & Closing' | 'Refinance & Equity' | 'Compliance';
  title: string;
  tldr: string;
  body: string[];
  advisorTip: string;
}

export interface JargonEntry {
  term: string;
  fullName: string;
  category: 'CBUAE & Credit' | 'Banking & Rates' | 'DLD & Property' | 'Islamic' | 'Betterway OS';
  plainMeaning: string;
  example: string;
}

export interface FormulaSpec {
  id: string;
  name: string;
  category: string;
  plainExplanation: string;
  formulaText: string;
  workedExample: string;
  watchOut: string;
}

export interface RoleChecklistSpec {
  roleKey: string;
  roleTitle: string;
  owner: string;
  cadence: {
    morning: string[];
    perDeal: string[];
    endOfDay: string[];
    weekly: string[];
  };
}

export interface WorkbookSheet {
  id: string;
  number: string;
  title: string;
  purpose: string;
  fields: string[];
  completionRule: string;
}

export const ACADEMY_MODULES: readonly AcademyModule[] = [
  {
    id: 'mod-01',
    number: '01',
    title: 'How UAE Mortgages & Betterway OS Work (Day-1 Foundation)',
    durationMin: 8,
    level: 'Foundation',
    summary: 'Understand the exact 3-stage borrower lifecycle (Lead → Enquiry → Client Mortgage Application) and how Betterway earns commission from UAE banks.',
    keyTakeaways: [
      'Every prospect starts as a Lead, upgrades to an Enquiry when we run DBR & bank proposals, and becomes a Client upon opening a Mortgage Application (BW-LGN-YYYY-XXXX).',
      'One permanent Case Reference Number follows the borrower from Lead → Mortgage Application → Bank Email → Valuation → Property Transfer (DLD).',
      'Betterway represents the borrower across 24 UAE banks (ENBD, ADIB, FAB, ADCB, Mashreq, DIB, CBD, HSBC, RAKBANK, etc.) and earns bank introducer fees upon disbursement.',
    ],
    plainEnglishGuide: [
      'Think of a mortgage broker as a medical specialist for property finance: instead of the buyer walking into 1 bank and hearing "no" (or taking an expensive rate), Betterway compares 24 UAE banks, structures the borrower’s liabilities cleanly, and negotiates the lowest rate and fastest approval.',
      'Inside Betterway OS, our strict vocabulary prevents confusion: (1) Leads = raw incoming contacts; (2) Enquiry = qualified buyer reviewing calculator numbers & bank options; (3) Client = committed buyer who opens an official Mortgage Application and uploads KYC/income documents.',
      'The moment a Team Manager opens a Mortgage Application, the Operations Manager is automatically alerted with the full Information Sheet so there is zero drop between sales and bank processing.',
    ],
    realExample: 'A buyer messages from Property Finder for a AED 3.5M villa → Logged as Lead (BW-REF-2026-1001) → DBR & 3-bank quote sent (Enquiry) → Client signs Information Sheet & uploads docs (Mortgage Application) → Operations emails Emirates NBD → FOL issued → Disbursed at DLD Trustee Office.',
    quiz: [
      {
        id: 'q1-1',
        question: 'In Betterway OS, when does an Enquiry officially become a "Client"?',
        options: [
          'As soon as they click a Facebook ad',
          'When they commit to apply and an official Mortgage Application (BW-LGN-YYYY-XXXX) is opened',
          'Only after the Title Deed is printed',
        ],
        correctIndex: 1,
        explanation: 'A prospect is a Lead on arrival, an Enquiry during DBR/proposal review, and a Client once they open a Mortgage Application.',
      },
      {
        id: 'q1-2',
        question: 'Who submits the formal Bank Login email application after reviewing the Information Sheet?',
        options: [
          'The client directly from Gmail',
          'Operations Manager / Operations Team using the same permanent Case Reference Number',
          'The real estate agent',
        ],
        correctIndex: 1,
        explanation: 'Segregation of Duties keeps Team Managers focused on client care while Operations handles bank underwriting & mail threads.',
      },
      {
        id: 'q1-3',
        question: 'Why must all bank emails carry the permanent Betterway Case Reference Number?',
        options: [
          'So the platform automatically matches bank reverts, flags missing docs, and briefs Co-Owners',
          'Only for decoration',
          'Banks ignore emails without colored logos',
        ],
        correctIndex: 0,
        explanation: 'Keeping the same reference number keeps every bank revert linked inside the platform audit trail.',
      },
    ],
  },
  {
    id: 'mod-02',
    number: '02',
    title: '2026 CBUAE LTV & Down Payment Caps (Plain-English Matrix)',
    durationMin: 10,
    level: 'Foundation',
    summary: 'Never guess how much down payment a buyer needs. Master the exact Central Bank of the UAE (CBUAE) Loan-to-Value caps in 60 seconds.',
    keyTakeaways: [
      'Expat Resident First Home ≤ AED 5M: Max 80% LTV (20% down payment). Above AED 5M: Max 70% LTV (30% down).',
      'UAE National First Home ≤ AED 5M: Max 85% LTV (15% down payment). Above AED 5M: Max 75% LTV (25% down).',
      'Second / Investment Property (any resident): Max 60% LTV (Expat) / 65% LTV (UAE National). Off-Plan under construction: Max 50% LTV. Non-Residents: 50%–60% LTV.',
    ],
    plainEnglishGuide: [
      'LTV stands for Loan-to-Value: the percentage of the property value that the bank will lend. The rest is the buyer’s Down Payment — which MUST come from genuine savings/equity, NEVER from a UAE personal loan.',
      'Important Dubai reality check: Upfront cash is NOT just the 20% down payment! Buyers also need ~6.5%–7% in Dubai closing fees (4% DLD transfer fee + 2% brokerage + 0.25% mortgage registration + trustee & valuation fees). Since 1 February 2025 banks no longer finance the DLD fee or the agent commission, so this money must be in the client’s own account.',
      'Banks always calculate LTV on the LOWER of the Purchase Price (Form F / SPA) or the Independent Bank Valuation.',
    ],
    realExample: 'Expat buying first AED 4,000,000 home → Max Loan = 80% = AED 3,200,000. Down Payment = AED 800,000 + Closing Costs (~AED 275,000) = ~AED 1,075,000 total cash required.',
    quiz: [
      {
        id: 'q2-1',
        question: 'What is the maximum CBUAE LTV for an Expat Resident buying their FIRST home priced at AED 4,500,000?',
        options: ['85% LTV', '80% LTV', '70% LTV'],
        correctIndex: 1,
        explanation: 'Expat residents get up to 80% LTV on their first home priced at or below AED 5,000,000.',
      },
      {
        id: 'q2-2',
        question: 'If the Form F purchase price is AED 5.0M, but bank valuation comes back at AED 4.8M, what value does the bank apply 80% LTV to?',
        options: ['AED 5.0M (SPA price)', 'AED 4.8M (the lower value)', 'The average AED 4.9M'],
        correctIndex: 1,
        explanation: 'UAE banks strictly lend LTV on the LOWER of Purchase Price or Independent Valuation.',
      },
      {
        id: 'q2-3',
        question: 'Can a buyer legally take a UAE personal loan to fund their 20% minimum down payment?',
        options: ['Yes, if their salary is above AED 30,000', 'No — CBUAE strictly prohibits borrowed down payments', 'Yes, only for villas'],
        correctIndex: 1,
        explanation: 'CBUAE prohibits borrowing the statutory down payment; banks inspect 6 months of statements for Source of Down Payment.',
      },
    ],
  },
  {
    id: 'mod-03',
    number: '03',
    title: 'Mastering DBR, +2% Stress Testing & The 5% Credit Card Trap',
    durationMin: 12,
    level: 'Foundation',
    summary: 'Learn the single most important number in UAE underwriting: Debt Burden Ratio (DBR) — and how to rescue clients who look rejected.',
    keyTakeaways: [
      'CBUAE Hard Cap: Total monthly debt repayments CANNOT exceed 50% of verified monthly income.',
      'The +2% Stress Test: Even if a bank offers 3.99% fixed today, underwriters test affordability at 5.99% (offered rate + 2% buffer)!',
      'The 5% Credit Card Trap: Even if a client pays off their credit card in full every month (AED 0 balance), banks count 5% of the TOTAL CREDIT LIMIT as a monthly liability.',
    ],
    plainEnglishGuide: [
      'Formula: Stressed DBR % = (Stressed Mortgage EMI + Existing Car/Personal Loan EMIs + 5% of ALL Credit Card Limits) ÷ Verified Monthly Income × 100.',
      'Why do great clients fail DBR unexpectedly? Unused credit cards! If a client earns AED 30,000/mo and holds AED 120,000 in unused credit card limits, banks deduct AED 6,000/mo (20% of their income!) before adding a single dirham of mortgage.',
      'Betterway Rescue Move: Ask the client to cancel or reduce unused credit cards BEFORE bank login and get official Bank Closure / Limit Reduction Letters. This routinely drops DBR by 8%–12% and turns a decline into an instant Pre-Approval!',
    ],
    realExample: 'Income AED 30,000 → Max 50% DBR = AED 15,000/mo. Client has AED 140k unused credit cards (= AED 7,000/mo DBR hit!). Reducing card limits to AED 20k frees AED 6,000/mo of DBR — adding ~AED 930,000 of extra mortgage eligibility!',
    quiz: [
      {
        id: 'q3-1',
        question: 'A client has AED 100,000 in credit card limits with AED 0 current balance. How much monthly liability do UAE banks add to DBR?',
        options: ['AED 0 because balance is zero', 'AED 5,000/month (5% of total credit limit)', 'AED 1,000/month'],
        correctIndex: 1,
        explanation: 'CBUAE mandates counting 5% of total credit card limits regardless of whether the balance is zero.',
      },
      {
        id: 'q3-2',
        question: 'Why does Betterway calculate DBR at Rate + 2% instead of just the 3.99% headline rate?',
        options: [
          'CBUAE stress-testing requires borrowers to survive a 2% rate rise after the fixed period',
          'Because banks secretly charge 2% more on day 1',
          'Only for self-employed borrowers',
        ],
        correctIndex: 0,
        explanation: 'Every UAE bank stress-tests affordability using a +2% interest/profit rate buffer to ensure DBR stays ≤ 50%.',
      },
      {
        id: 'q3-3',
        question: 'What is the CBUAE maximum DBR cap for UAE residents?',
        options: ['35%', '50%', '65%'],
        correctIndex: 1,
        explanation: 'CBUAE caps individual Debt Burden Ratio strictly at 50% of verified monthly income.',
      },
    ],
  },
  {
    id: 'mod-04',
    number: '04',
    title: 'Self-Employed & Business Owner Mortgages (CTO vs Audited Financials)',
    durationMin: 12,
    level: 'Intermediate',
    summary: 'Dubai has thousands of SME & Free Zone founders. Learn the 3 underwriting pathways so you win complex business-owner cases effortlessly.',
    keyTakeaways: [
      'Pathway 1 — 2-Year Audited Net Profit: Average net profit × Shareholding %. Watch the >20% YoY Decline Rule (if Year 2 dropped >20%, banks use the lower year or decline).',
      'Pathway 2 — 12-Month Company Turnover (CTO): Total 12M verified corporate bank credits × Bank Industry Margin % (typically 10%–25%) × Shareholding % ÷ 12.',
      'Pathway 3 — Low-Doc / Personal Bank Credits: Regular personal drawings/dividends into personal UAE account + MOA & Trade License (≥ 2 years business vintage).',
    ],
    plainEnglishGuide: [
      'Many successful Dubai founders legally reinvest profits into inventory or growth, making their audited net profit look small even when AED 10M flows through their corporate bank account. That is where the CTO (Company Turnover) method shines.',
      'Always collect early: Trade License (min 2 years old), MOA + Share Certificates (confirming exact % ownership), 12 months corporate bank statements (official PDFs, no missing pages), 6 months personal statements, VAT returns, and 2 years audited financials if available.',
      'Note: Inter-account transfers, bounced cheques, and cash deposits without invoices are excluded from qualifying CTO credits.',
    ],
    realExample: 'DMCC Consulting founder owns 100%, 12M clean corporate credits = AED 6,000,000, Bank Service Margin = 20% → Qualifying Annual Income = AED 1,200,000 = AED 100,000/month!',
    quiz: [
      {
        id: 'q4-1',
        question: 'In the Self-Employed CTO formula, how is qualifying monthly income calculated?',
        options: [
          'Total 12M credits ÷ 12 (100% of revenue)',
          '(12M Verified Corporate Credits × Industry Margin % × Shareholding %) ÷ 12',
          'Trade license fee × 10',
        ],
        correctIndex: 1,
        explanation: 'Banks apply an industry profit-margin percentage and the applicant’s exact shareholding % from the MOA.',
      },
      {
        id: 'q4-2',
        question: 'What minimum UAE company operating history do most banks require for self-employed mortgages?',
        options: ['3 months', '2 full years (Trade License vintage)', '10 years'],
        correctIndex: 1,
        explanation: 'Standard UAE bank credit policy requires at least 2 years of active business vintage.',
      },
      {
        id: 'q4-3',
        question: 'What happens if Year 2 audited net profit drops by more than 20% compared to Year 1?',
        options: [
          'Banks automatically use the higher Year 1 profit',
          'Banks flag a >20% decline rule, using the lower year or requiring a strong explanation / switching to CTO',
          'Nothing changes',
        ],
        correctIndex: 1,
        explanation: 'A >20% profit drop triggers credit committee scrutiny; prepare an explanation or check CTO eligibility.',
      },
    ],
  },
  {
    id: 'mod-05',
    number: '05',
    title: 'Islamic vs Conventional Mortgages & Non-Resident Financing',
    durationMin: 10,
    level: 'Intermediate',
    summary: 'Explain Sharia-compliant Ijara & Murabaha clearly to clients, and calculate Non-Resident FX/Tax haircuts accurately.',
    keyTakeaways: [
      'Islamic Home Finance (ADIB, DIB, Emirates Islamic, SIB) uses Profit Rate + Lease-to-Own (Ijara) or Cost-Plus Sale (Murabaha) — zero riba (interest), fully Sharia Board certified.',
      'Pricing & monthly payments of Islamic vs Conventional mortgages in the UAE are highly competitive and often identical.',
      'Non-Residents (UK, Europe, India, GCC, US) qualify for 50%–60% LTV, max 15–20 years tenure, with home-country tax & FX haircuts applied to income.',
    ],
    plainEnglishGuide: [
      'In an Islamic Ijara mortgage, the bank buys the property and leases it to the client with a binding promise to transfer full ownership at the end (or upon early settlement). Early settlement is still capped by CBUAE at 1% or AED 10,000 max.',
      'For Non-Residents buying remotely in Dubai, remember: (1) Income in GBP/EUR/USD/INR is haircut for home taxes + FX volatility; (2) Only ready properties from approved Tier-1 developers usually qualify; (3) If the buyer cannot fly to Dubai for Transfer Day, a Dubai Courts online video e-Power of Attorney (e-PoA) completes the closing smoothly!',
      'Golden Visa: owners of property worth AED 2,000,000 or more can apply for the ten-year visa. A mortgaged home can count, with a letter from the bank. The conditions change, and the authority decides: the client confirms the current rule with DLD or GDRFA first (module 17).',
    ],
    realExample: 'UK resident earning £140,000/yr (~AED 650k) → After 30% UK Tax + 15% FX buffer → ~AED 32,000/mo qualifying income → Easily qualifies for 60% LTV on an AED 3.0M Downtown 2BR.',
    quiz: [
      {
        id: 'q5-1',
        question: 'Which structure is the most common Sharia-compliant UAE home finance product?',
        options: ['Ijara (Lease-to-Own) and Murabaha (Cost-Plus)', 'Payday rollover', 'Unsecured overdraft'],
        correctIndex: 0,
        explanation: 'UAE Islamic banks primarily offer Ijara (for ready properties) and Forward Ijara / Murabaha.',
      },
      {
        id: 'q5-2',
        question: 'What is the typical maximum LTV for a Non-Resident buying a ready apartment in Dubai?',
        options: ['85% LTV', '50% to 60% LTV', '90% LTV'],
        correctIndex: 1,
        explanation: 'UAE banks cap Non-Resident mortgages at 50%–60% LTV depending on developer tier and residency country.',
      },
      {
        id: 'q5-3',
        question: 'Does a mortgaged Dubai property worth AED 2.5M qualify for the 10-Year UAE Golden Visa?',
        options: ['The owner can apply with a bank letter and the title deed. The authority decides', 'No, only cash purchases qualify', 'Only for properties above AED 10M'],
        correctIndex: 0,
        explanation: 'Mortgaged homes worth AED 2M or more can support an application. Confirm the current conditions with DLD or GDRFA before you advise.',
      },
    ],
  },
  {
    id: 'mod-06',
    number: '06',
    title: 'Dubai Land Department (DLD), Valuation, FOL & Transfer Day',
    durationMin: 11,
    level: 'Intermediate',
    summary: 'Walk any client calmly from Pre-Approval → Form F → Valuation → Final Offer Letter (FOL) → Developer NOC → Trustee Office Title Deed.',
    keyTakeaways: [
      'Pre-Approval (valid ~60 days) confirms the borrower; Valuation confirms the property; FOL (Final Offer Letter) legally binds the bank.',
      'DLD Fees: 4% Transfer Fee + AED 580 Title Deed + 0.25% of Loan Amount Mortgage Registration + AED 290 + Trustee Fee (~AED 4,200 + VAT).',
      'If the seller already has a mortgage, add a "Blocking / Liability Settlement" step (~10–14 extra days) — ALWAYS insist on a 45–60 day Form F validity!',
    ],
    plainEnglishGuide: [
      'Step-by-step closing timeline: (1) Pre-Approval issued (3–5 working days); (2) Sign Form F (MOU) with 10% security cheque (make sure Finance Clause & 45-day validity are included); (3) Bank orders RICS Valuation (~AED 2,500–3,150); (4) Bank issues FOL — client signs FOL & opens mortgage account + arranges Life & Property Insurance; (5) Apply for Developer NOC (Emaar/Nakheel/Damac etc.); (6) Transfer Day at Dubai DLD Trustee Office — Manager’s Cheques exchanged, new Title Deed issued in 45 minutes!',
      'Life & Property Insurance: Every UAE bank requires Building Insurance (~0.05%–0.08%/yr) and Life Insurance/Takaful (~0.015%–0.035%/mo on loan balance). Clients can often assign a lower-cost external life policy!',
    ],
    realExample: 'On a AED 3,000,000 resale with AED 2,400,000 mortgage: DLD 4% = AED 120,000 + Mortgage Reg 0.25% = AED 6,000 + Admin/Trustee ~AED 5,280 + Valuation ~AED 2,800 = ~AED 134,080 govt/bank closing costs.',
    quiz: [
      {
        id: 'q6-1',
        question: 'What is the Dubai Land Department (DLD) Mortgage Registration Fee?',
        options: ['4% of loan amount', '0.25% of the loan amount + AED 290 admin fee', '10% flat'],
        correctIndex: 1,
        explanation: 'DLD charges 4% of property price for Transfer and 0.25% of loan amount (+ AED 290) to register the mortgage.',
      },
      {
        id: 'q6-2',
        question: 'What Form F (MOU) validity period should advisors recommend when the seller has an existing mortgage?',
        options: ['10 days', '45 to 60 days', '7 days'],
        correctIndex: 1,
        explanation: 'Mortgaged-seller resales require a Liability Letter, Bank Blocking, and Developer NOC — 45 to 60 days prevents expiry.',
      },
      {
        id: 'q6-3',
        question: 'What document legally confirms the bank’s final binding loan terms after property valuation?',
        options: ['Final Offer Letter (FOL)', 'WhatsApp message', 'Property brochure'],
        correctIndex: 0,
        explanation: 'The Final Offer Letter (FOL) is issued after satisfactory valuation and final credit sign-off.',
      },
    ],
  },
  {
    id: 'mod-07',
    number: '07',
    title: 'Buyouts (Refinancing), Early Settlement Cap & Equity Release',
    durationMin: 9,
    level: 'Mastery',
    summary: 'Turn existing Dubai homeowners into repeat wins using the CBUAE 1% / AED 10,000 Early Settlement Cap and Break-Even math.',
    keyTakeaways: [
      'CBUAE Statutory Early Settlement Cap: Maximum penalty to exit ANY UAE residential mortgage is strictly 1% of remaining balance OR AED 10,000 — whichever is LOWER (+ 5% VAT).',
      'Always compute Break-Even Months = Total Switching Cost ÷ Monthly Payment Savings. If break-even is under 12 months, buyout is a no-brainer!',
      'Equity Release lets debt-free (or low-LTV) owners unlock up to 60%–65% tax-free liquidity at ~4% mortgage rates instead of 10%+ business loans.',
    ],
    plainEnglishGuide: [
      'Thousands of Dubai homeowners signed 3-year fixed loans in 2022–2023 and have now rolled onto expensive variable reversion rates (EIBOR + 1.99% = ~6.0%+). Refinancing to a 3.89%–4.09% fixed buyout often saves AED 3,000–AED 8,000 EVERY SINGLE MONTH!',
      'Clients fear massive exit fees — educate them immediately: on a AED 3,000,000 loan, 1% would be AED 30,000, EXCEPT CBUAE caps it strictly at AED 10,000 (+5% VAT = AED 10,500)!',
      'Many UAE banks also offer Buyout Promotions waiving valuation and processing fees, making switching virtually free.',
    ],
    realExample: 'AED 3.0M balance dropping from 5.99% to 3.99% saves ~AED 3,600/month (AED 43,200/yr). Total switching cost ~AED 18,000 → Breaks even in just 5 months, then saves AED 110,000+ over the next 3 years!',
    quiz: [
      {
        id: 'q7-1',
        question: 'A client has a AED 4,000,000 remaining mortgage balance and wants to buyout to a cheaper bank. What is the maximum CBUAE early settlement penalty (excluding 5% VAT)?',
        options: ['AED 40,000 (1%)', 'AED 10,000 (capped at min of 1% or AED 10,000)', 'AED 80,000 (2%)'],
        correctIndex: 1,
        explanation: 'CBUAE caps residential early settlement fees at 1% of remaining balance OR AED 10,000 — whichever is lower!',
      },
      {
        id: 'q7-2',
        question: 'If total buyout switching cost is AED 18,000 and the client saves AED 3,000/month, what is the Break-Even period?',
        options: ['6 months', '18 months', '3 months'],
        correctIndex: 0,
        explanation: 'Break-Even = AED 18,000 ÷ AED 3,000/mo = 6 months.',
      },
      {
        id: 'q7-3',
        question: 'What is Equity Release?',
        options: [
          'Selling your house at an auction',
          'Borrowing cash against a debt-free or low-LTV UAE property you already own (up to 60–65% LTV)',
          'Cancelling a credit card',
        ],
        correctIndex: 1,
        explanation: 'Equity Release unlocks tax-free cash from existing UAE property equity at low mortgage rates.',
      },
    ],
  },
  {
    id: 'mod-08',
    number: '08',
    title: 'Betterway Corporate Pipeline SOP, Bank Mail & Owner Intelligence',
    durationMin: 8,
    level: 'Mastery',
    summary: 'Follow Betterway’s exact corporate handoff discipline so ZERO emails, ZERO documents, and ZERO alerts ever fall through the cracks.',
    keyTakeaways: [
      'Stage 1 (Team Manager / Advisor): Qualify Lead → Verify dual-applicant docs & mandatory Official Work Emails → Open Mortgage Application → Alert Operations Manager.',
      'Stage 2 (Operations Manager & Ops Team): Review Information Sheet + DBR + Checklist → Submit Bank Login via Platform Mail under the exact same Case Ref #.',
      'Stage 3 (Platform Mail Analyzer & Owners): Every bank revert asking for extra documents is logged inside Case Desk, automatically parsed, and briefed to Co-Owners.',
    ],
    plainEnglishGuide: [
      'Why does Betterway enforce Segregation of Duties? Advisors & Team Managers excel at client relationships, DBR structuring, and collecting documents. Operations excels at bank credit policy, underwriter follow-up, and clean submissions.',
      'Never leave a bank revert sitting in personal email! Paste/log every inbound bank email directly inside Case Desk → Bank Mail Thread. Betterway OS extracts every requested document, notifies the Sales Team Manager/Advisor to collect it, alerts Operations when uploaded, and keeps Co-Owners informed in real time.',
      'Always check in on Betterway_Mortgage Wi-Fi via the Fixed QR Terminal before 09:15 AM GST and submit your 60-second Mandatory Daily Close Report before checking out.',
    ],
    realExample: 'Sales Team Manager logs BW-LGN-2026-4105 → Operations receives instant alert → Operations emails ENBD → ENBD reverts asking for fresh Salary Cert + AECB → Platform extracts both docs, alerts Sales Team Manager & Owners → Docs uploaded → Operations replies to bank → Pre-Approval issued!',
    quiz: [
      {
        id: 'q8-1',
        question: 'What must be verified for BOTH Main Applicant and Co-Borrower on every Mortgage Application?',
        options: [
          'Only the Main Applicant’s phone number',
          'Full 1:1 Co-Borrower details, matching document checklist, and mandatory Official Work Email',
          'Only passport first page',
        ],
        correctIndex: 1,
        explanation: 'Betterway mandates 1:1 Co-Borrower parity and Official Work Emails so bank HR verification succeeds without delay.',
      },
      {
        id: 'q8-2',
        question: 'What should happen immediately when a bank sends an email asking for additional documents?',
        options: [
          'Leave it unread until next week',
          'Log it inside Betterway Case Desk Bank Mail Thread so missing docs are auto-extracted and Team Manager + Owners are alerted',
          'Delete the case and start over',
        ],
        correctIndex: 1,
        explanation: 'Logging bank reverts in Case Desk creates structured document slots and immediate owner visibility.',
      },
      {
        id: 'q8-3',
        question: 'Which office Wi-Fi network is locked for Oud Metha QR Attendance verification?',
        options: ['Any café Wi-Fi', 'The office Wi-Fi', 'Home 4G hotspot'],
        correctIndex: 1,
        explanation: 'Office check-in works only at the office, on the office Wi-Fi and with location switched on.',
      },
    ],
  },
  ...EXTRA_MODULES,
];

export const ENCYCLOPEDIA_ARTICLES: readonly EncyclopediaArticle[] = [
  {
    id: 'enc-01',
    category: 'CBUAE Rules',
    title: 'Central Bank of the UAE (CBUAE) 2026 LTV Caps Explained',
    tldr: 'First-home Expats get 80% ≤ AED 5M (70% above); UAE Nationals get 85% ≤ AED 5M (75% above); Second homes drop to 60%/65%; Off-plan is 50%.',
    body: [
      'The CBUAE sets hard legal ceilings on Loan-to-Value (LTV) across all UAE banks to protect borrowers and the housing market.',
      'For properties above AED 5,000,000, the lower LTV (70% Expat / 75% National) applies to the ENTIRE purchase price, not just the portion above AED 5M.',
      'Since 1 February 2025 banks no longer finance the 4% DLD fee or the 2% agent fee. Buyers pay both in cash on top of the down payment.',
    ],
    advisorTip: 'Always confirm if the client already owns ANY mortgaged property in the UAE — if yes, the new purchase drops to Second Home LTV (60% Expat / 65% National).',
  },
  {
    id: 'enc-02',
    category: 'CBUAE Rules',
    title: 'Debt Burden Ratio (DBR) & Mandatory +2% Stress Testing',
    tldr: 'All monthly debts + 5% of total credit card limits + stressed mortgage EMI (+2% buffer) must stay at or below 50% of verified monthly income.',
    body: [
      'DBR is the #1 reason UAE mortgage applications pass or fail. Underwriters verify salary credits across 6 months of bank statements and cross-check every liability on the AECB credit report.',
      'Credit cards are calculated at 5% of the TOTAL CREDIT LIMIT — not the statement balance. Even unused "free for life" cards drain borrowing power.',
      'Variable bonuses/commissions are typically averaged over 2 years and shaded at 50%–75% depending on the bank.',
    ],
    advisorTip: 'Run the Betterway CBUAE Calculator on the first call and inspect ALL credit card limits before promising a loan amount.',
  },
  {
    id: 'enc-03',
    category: 'Underwriting',
    title: 'AECB (Al Etihad Credit Bureau) Score, Bounced Cheques & Clean History',
    tldr: 'UAE banks check AECB for credit score (aim ≥ 650+), active loans, credit card limits, and any bounced cheques or 30/60+ day late payments.',
    body: [
      'Every UAE resident’s borrowing footprint — credit cards, auto loans, personal loans, telecom bills, and bounced cheques — lives inside AECB.',
      'A single bounced cheque in the last 6–12 months or an active 60+ day delinquency triggers automatic decline at most Tier-1 banks.',
      'Clients can pull their own official AECB report in 2 minutes via the AECB UAE app (~AED 84–105) without triggering a hard bank inquiry.',
    ],
    advisorTip: 'Ask clients with complex liabilities to share their self-pulled AECB PDF BEFORE logging into banks so we never waste hard credit inquiries.',
  },
  {
    id: 'enc-04',
    category: 'Underwriting',
    title: 'Salary Transfer (STL) vs Non-Salary Transfer (Non-STL)',
    tldr: 'Transferring salary to the lending bank unlocks 0.25%–0.50% lower mortgage rates and fee waivers; Non-STL keeps salary at your existing bank for a small rate premium.',
    body: [
      'STL (Salary Transfer Loan) requires the employer to credit the borrower’s monthly salary into the lending bank via WPS/IBAN.',
      'Non-STL is ideal for borrowers who hold existing salary-linked loans elsewhere, have company payroll restrictions, or are self-employed.',
      'If an STL borrower later stops crediting salary, the bank automatically adds the contracted rate step-up (typically +0.50% to +1.00%).',
    ],
    advisorTip: 'Compare total 3-year cost of STL vs Non-STL — sometimes Non-STL saves hassle while costing only AED 350/month extra.',
  },
  {
    id: 'enc-05',
    category: 'Underwriting',
    title: 'Self-Employed Underwriting: CTO Method vs Audited Financials',
    tldr: 'Business owners qualify via 2Y Audited Net Profit OR 12M Corporate Bank Credits (CTO × Industry Margin × Shareholding %).',
    body: [
      'Dubai SME owners must show ≥ 2 years Trade License vintage and appear as an official shareholder on the MOA / Share Certificate.',
      'CTO (Company Turnover) calculates qualifying income directly from 12 months of verified business bank credits multiplied by a bank-assigned industry margin (e.g., 10% trading, 18–25% services/consulting).',
      'Watch out for: frequent returned cheques, negative balances, or >20% year-on-year drop in net audited profit.',
    ],
    advisorTip: 'Submit clean bank-stamped PDF statements (no screenshots) and highlight recurring B2B client inflows clearly in the cover note.',
  },
  {
    id: 'enc-06',
    category: 'Underwriting',
    title: 'Non-Resident Mortgages, FX Haircuts & Remote e-PoA Closing',
    tldr: 'Overseas investors qualify for 50%–60% LTV on ready Dubai homes; closing can happen 100% remotely via Dubai Courts e-Power of Attorney.',
    body: [
      'Non-resident banks (ADCB, Mashreq, ENBD, FAB, DIB) verify overseas payslips/tax returns and apply home-country tax + 10%–15% FX volatility haircuts.',
      'Most banks require a minimum net monthly income equivalent to AED 25,000–AED 40,000 and completed properties from approved developers.',
      'Remote buyers execute a notarized e-PoA through Dubai Courts online video notary so their nominated representative completes Trustee Transfer cleanly.',
    ],
    advisorTip: 'Confirm whether the client’s home country is on the bank’s approved nationality/residency list BEFORE requesting documents.',
  },
  {
    id: 'enc-07',
    category: 'Islamic Finance',
    title: 'Sharia-Compliant Home Finance: Ijara vs Murabaha',
    tldr: 'Ijara is Lease-to-Own (flexible variable/fixed); Murabaha is Cost-Plus fixed sale. Both are 100% Sharia-approved with competitive profit rates.',
    body: [
      'In Ijara, the Islamic bank purchases the property and leases it to the client; monthly rent includes principal + profit, and title transfers upon final payment.',
      'In Murabaha, the bank buys the property and immediately sells it to the client at cost + agreed profit paid in fixed installments.',
      'Both Islamic and conventional borrowers enjoy the exact same CBUAE consumer protections (50% DBR cap, 1%/AED 10k early settlement ceiling).',
    ],
    advisorTip: 'Highlight Islamic banks (ADIB, DIB, Emirates Islamic) even to non-Muslim clients when their fixed profit rate or buyout fee promo beats conventional lenders!',
  },
  {
    id: 'enc-08',
    category: 'Underwriting',
    title: 'EIBOR (1M, 3M, 6M) & Fixed vs Reversion Variable Rates',
    tldr: 'Fixed rates lock certainty for 2–5 years, then revert to 3M/6M EIBOR + Bank Margin (e.g., 3M EIBOR + 1.75%).',
    body: [
      'EIBOR (Emirates Interbank Offered Rate) is published daily by the CBUAE and acts as the benchmark for UAE variable mortgages.',
      'Most Dubai borrowers pick a 3-Year or 5-Year Fixed introductory rate, then review a buyout/re-fix 60 days BEFORE the fixed period ends so they never overpay on reversion.',
      'Watch for "Floor Rates" in bank FOLs (minimum rate even if EIBOR drops to 0%).',
    ],
    advisorTip: 'Log every closed client’s fixed-rate expiry date in Calendar — a proactive call 90 days before expiry generates effortless repeat Buyout business.',
  },
  {
    id: 'enc-09',
    category: 'DLD & Closing',
    title: 'Complete Dubai Land Department (DLD) Upfront Closing Costs',
    tldr: 'Budget ~6.5%–7% on top of the down payment: 4% DLD transfer fee + 2% Agency + 0.25% Mortgage Reg + Trustee (~AED 4,200) + Valuation (~AED 2,800).',
    body: [
      'DLD Transfer Fee: 4% of Purchase Price + AED 580 Title Deed (apartment/villa) or AED 430 (land).',
      'DLD Mortgage Registration Fee: 0.25% of Loan Amount + AED 290 admin fee.',
      'Registration Trustee Office Fee: AED 4,000 + 5% VAT (AED 4,200) for properties ≥ AED 500k; AED 2,000 + VAT below AED 500k.',
      'Bank Processing Fee: 0%–1% of loan (often discounted/waived on promos) + Valuation Fee AED 2,500–3,150 + VAT.',
    ],
    advisorTip: 'Share a clean Betterway Upfront Cash Breakdown sheet on Call #1 so buyers are NEVER shocked by DLD costs at Transfer Day.',
  },
  {
    id: 'enc-10',
    category: 'DLD & Closing',
    title: 'Handling Low Bank Valuation & Shortfall Appeals',
    tldr: 'If valuation comes below SPA price, appeal with 3 recent DLD transaction comps + upgrade invoices, or bridge the gap / switch bank panel.',
    body: [
      'Banks appoint independent RICS-accredited valuers (ValuStrat, Cavendish Maxwell, JLL, CBRE, etc.).',
      'If a property priced at AED 5.0M values at AED 4.7M, 80% LTV drops from AED 4.0M to AED 3.76M — forcing the buyer to bring an extra AED 240,000 cash.',
      'Appeals succeed when backed by DLD Dubai REST recent closed transactions in the same building/cluster plus documented renovation receipts.',
    ],
    advisorTip: 'Always tell the broker to meet the surveyor on-site with clean DLD comparables and upgrade list BEFORE the report is drafted.',
  },
  {
    id: 'enc-11',
    category: 'DLD & Closing',
    title: 'Form F (RERA Contract F), Developer NOC & Seller Blocking',
    tldr: 'Form F locks the deal legally; if the seller has a mortgage, bank blocking settles their bank first before DLD transfer.',
    body: [
      'Form F (MOU) is generated via Dubai REST / DLD system and signed by Buyer, Seller, and RERA broker alongside a 10% security cheque held by the agency.',
      'Always insert a Mortgage Financing Contingency Clause and minimum 45-day validity (60 days if seller has a mortgage).',
      'Developer NOC confirms all service charges are paid and costs AED 500–AED 5,250 depending on the master developer.',
    ],
    advisorTip: 'Never let a buyer sign a 14-day Form F before Pre-Approval is in hand — that risks forfeiting their 10% deposit.',
  },
  {
    id: 'enc-12',
    category: 'DLD & Closing',
    title: 'Off-Plan Handover Mortgages & Developer SOA',
    tldr: 'Start financing 60–90 days before snagging/completion using Oqood, Developer Statement of Account (SOA), and Completion Notice.',
    body: [
      'Most Dubai off-plan buyers pay 50%–60% during construction and finance the final 40%–50% handover installment through a UAE bank.',
      'Once construction hits ≥ 80%–100% and Developer issues Completion / Handover Notice, banks treat it as a ready handover mortgage (up to 80% LTV on current valuation or original price, whichever is lower).',
    ],
    advisorTip: 'Confirm whether the bank lends on Original SPA Price or Current Appraised Market Value — policies vary dramatically between UAE banks!',
  },
  {
    id: 'enc-13',
    category: 'Refinance & Equity',
    title: 'Mortgage Buyouts & CBUAE 1% / AED 10,000 Early Settlement Rule',
    tldr: 'CBUAE caps residential exit fees at the LOWER of 1% of balance or AED 10,000 (+5% VAT), making buyouts enormously profitable.',
    body: [
      'To execute a buyout, the new bank issues Pre-Approval → Valuation → FOL → Request Liability Letter from old bank → New bank pays off old bank via Manager’s Cheque → Old bank releases Title Deed → New bank registers mortgage at DLD.',
      'Typical timeline: 3 to 4 weeks end-to-end.',
    ],
    advisorTip: 'Check if the client’s current bank allows a free "Rate Retention / Re-fix" first — sometimes showing a Betterway buyout offer makes the old bank match, or switching unlocks huge savings.',
  },
  {
    id: 'enc-14',
    category: 'Refinance & Equity',
    title: 'Equity Release & Cash-Out Refinancing in Dubai',
    tldr: 'Unlock up to 60%–65% of a paid-off Dubai property’s appraised value as tax-free cash at ~4% mortgage rates.',
    body: [
      'Available to both UAE residents and select non-residents holding a clean Title Deed.',
      'Proceeds can be used for business expansion, buying another property, portfolio diversification, or consolidating high-interest debts.',
    ],
    advisorTip: 'Combine Buyout + Equity Release ("Buy+EQ") when an owner’s property has appreciated sharply since purchase!',
  },
  {
    id: 'enc-15',
    category: 'Compliance',
    title: 'Source of Down Payment (SODP), AML/KYC & Co-Borrower Parity',
    tldr: 'UAE banks enforce strict AML checks tracing the origin of the 20% down payment and require 1:1 document parity for Co-Borrowers.',
    body: [
      'Acceptable Source of Down Payment: 6 months accumulated savings in bank statements, sale of prior property/shares (with sale contract), end-of-service gratuity, or documented gift from first-degree family.',
      'Unacceptable: Unexplained large cash deposits, crypto without regulated exchange audit trail, or newly taken UAE personal loans.',
      'Betterway Rule: Every Co-Borrower must supply the exact same full KYC, income proof, and Official Work Email as the Main Applicant.',
    ],
    advisorTip: 'Ask "Where is the 20% down payment sitting right now?" on Call #1 so there are zero AML surprises in week 3.',
  },
  {
    id: 'enc-16',
    category: 'Compliance',
    title: '10-Year UAE Golden Visa via Mortgaged Property (AED 2M+)',
    tldr: 'Owners of property worth AED 2,000,000 or more can apply for the ten-year Golden Visa, also with a mortgage. The authority decides.',
    body: [
      'A mortgaged home needs a no-objection letter from the bank. Reports say Dubai dropped the condition of a minimum paid share in February 2026; Abu Dhabi has been reported to look at paid equity. (Checked December 2026.)',
      'The holder can sponsor close family. The list of who and which papers is with GDRFA and ICP.',
    ],
    advisorTip: 'Never push a client to a higher price for a visa. Tell them the level, and send them to DLD or GDRFA for the current rule before they sign.',
  },
  ...EXTRA_ARTICLES,
];

export const JARGONS_DICTIONARY: readonly JargonEntry[] = [
  // CBUAE & Credit
  { term: 'LTV', fullName: 'Loan-to-Value Ratio', category: 'CBUAE & Credit', plainMeaning: 'Percentage of the property value financed by the bank (e.g., 80% LTV = bank lends 80%, you pay 20%).', example: 'AED 3.2M loan on AED 4.0M villa = 80% LTV.' },
  { term: 'DBR', fullName: 'Debt Burden Ratio', category: 'CBUAE & Credit', plainMeaning: 'Percentage of your monthly income eaten by ALL monthly debt repayments + 5% of credit card limits. CBUAE hard cap is 50%.', example: 'AED 14k total debts ÷ AED 30k salary = 46.7% DBR (Pass).' },
  { term: 'CBUAE', fullName: 'Central Bank of the UAE', category: 'CBUAE & Credit', plainMeaning: 'The federal banking regulator that sets LTV caps, the 50% DBR cap, +2% stress tests, and the 1%/AED 10k exit cap.', example: 'All 24 UAE partner banks must obey CBUAE mortgage rules.' },
  { term: 'AECB', fullName: 'Al Etihad Credit Bureau', category: 'CBUAE & Credit', plainMeaning: 'UAE’s official credit bureau holding your 300–900 credit score, cards, loans, and bounced cheque history.', example: 'Aim for AECB score ≥ 680 with zero bounced cheques.' },
  { term: 'Stress Test', fullName: 'CBUAE +2% Stress Rate', category: 'CBUAE & Credit', plainMeaning: 'Banks test whether your DBR still stays ≤ 50% if your mortgage interest rate jumps by +2% in the future.', example: '3.99% offered rate is stress-tested at 5.99%.' },
  { term: '5% Card Rule', fullName: 'Credit Card Limit Deduction', category: 'CBUAE & Credit', plainMeaning: 'Banks count 5% of your TOTAL credit card limits every month in DBR — even if your balance is AED 0!', example: 'AED 100k unused card limits = AED 5,000/mo DBR hit.' },
  { term: 'SODP', fullName: 'Source of Down Payment', category: 'CBUAE & Credit', plainMeaning: 'Bank AML proof showing where your 20% down payment legitimately came from (savings, asset sale, family gift).', example: '6 months savings statements showing steady balance.' },
  { term: 'AML / KYC', fullName: 'Anti-Money Laundering / Know Your Customer', category: 'CBUAE & Credit', plainMeaning: 'Mandatory identity, passport, Emirates ID, visa, and source-of-wealth checks required by law.', example: 'Verified before any bank application is sent.' },
  { term: 'DPD', fullName: 'Days Past Due', category: 'CBUAE & Credit', plainMeaning: 'How many days late a past loan or card payment was on your AECB report (30 DPD, 60 DPD, 90 DPD).', example: 'Active 60+ DPD usually causes immediate bank decline.' },
  { term: 'CTO', fullName: 'Company Turnover Method', category: 'CBUAE & Credit', plainMeaning: 'Self-employed underwriting using 12 months of corporate bank credits × industry margin % × shareholding %.', example: 'AED 6M credits × 20% margin × 100% share = AED 100k/mo.' },
  { term: 'DSCR', fullName: 'Debt Service Coverage Ratio', category: 'CBUAE & Credit', plainMeaning: 'Commercial mortgage metric: Net Operating Income ÷ Annual Debt Payment (banks usually want ≥ 1.25x).', example: 'AED 500k net profit ÷ AED 320k debt = 1.56x DSCR.' },
  { term: 'WPS', fullName: 'Wage Protection System', category: 'CBUAE & Credit', plainMeaning: 'UAE Ministry of Human Resources (MOHRE) electronic salary transfer system proving genuine UAE salary.', example: 'Banks check WPS salary credits matching payslips.' },
  { term: 'Listed Company', fullName: 'Bank-Approved Employer List', category: 'CBUAE & Credit', plainMeaning: 'Major UAE government entities and multinationals pre-approved by banks for faster approvals & lower rates.', example: 'Emirates, Emaar, DEWA, DP World, ADNOC.' },
  { term: 'Probation', fullName: 'New Job Trial Period', category: 'CBUAE & Credit', plainMeaning: 'First 3–6 months of a new UAE job. Most banks require probation completion + HR confirmation letter.', example: 'Wait until 6th salary credit if non-listed.' },
  { term: 'Co-Borrower', fullName: 'Joint Mortgage Applicant', category: 'CBUAE & Credit', plainMeaning: 'Second person (usually spouse) joining the mortgage to combine income & boost borrowing capacity.', example: 'Requires full 1:1 document parity & work email.' },
  { term: 'Guarantor', fullName: 'Loan Surety', category: 'CBUAE & Credit', plainMeaning: 'Someone legally guaranteeing repayment if the primary borrower defaults (rare in retail UAE mortgages).', example: 'Corporate shareholders signing personal guarantee on SME loan.' },

  // Banking & Rates
  { term: 'EIBOR', fullName: 'Emirates Interbank Offered Rate', category: 'Banking & Rates', plainMeaning: 'Daily UAE benchmark interest rate (1M, 3M, 6M) used to price variable mortgages after the fixed period.', example: 'Reversion rate = 3M EIBOR + 1.75% margin.' },
  { term: 'Fixed Rate', fullName: 'Fixed Introductory Period', category: 'Banking & Rates', plainMeaning: 'Your interest/profit rate and monthly payment stay 100% locked for 2, 3, or 5 years.', example: '3.99% fixed for 3 years.' },
  { term: 'Reversion Rate', fullName: 'Follow-On Variable Rate', category: 'Banking & Rates', plainMeaning: 'The variable rate (EIBOR + margin) your loan switches to automatically once your fixed period ends.', example: '3.99% fixed for 3Y, then 3M EIBOR + 1.89%.' },
  { term: 'Floor Rate', fullName: 'Minimum Contract Rate', category: 'Banking & Rates', plainMeaning: 'The lowest interest rate a bank will ever charge on a variable loan even if EIBOR falls sharply.', example: 'Bank margin 1.75% with 3.50% floor.' },
  { term: 'STL', fullName: 'Salary Transfer Loan', category: 'Banking & Rates', plainMeaning: 'Discounted mortgage rate offered when you credit your monthly salary into the lending bank.', example: 'STL 3.99% vs Non-STL 4.24%.' },
  { term: 'Non-STL', fullName: 'Non-Salary Transfer', category: 'Banking & Rates', plainMeaning: 'Mortgage without moving your salary account — slight rate add-on but full banking freedom.', example: 'Popular with self-employed & multiple-bank clients.' },
  { term: 'Pre-Approval', fullName: 'Approval in Principle (AIP)', category: 'Banking & Rates', plainMeaning: 'Written bank confirmation of how much you can borrow (valid ~60 days) BEFORE signing Form F.', example: 'Issued in 3–5 working days after clean bank login.' },
  { term: 'FOL', fullName: 'Final Offer Letter', category: 'Banking & Rates', plainMeaning: 'The bank’s final legally binding mortgage contract issued AFTER property valuation passes.', example: 'Client signs FOL before Trustee Transfer.' },
  { term: 'EMI', fullName: 'Equated Monthly Installment', category: 'Banking & Rates', plainMeaning: 'Your fixed monthly payment covering both principal repayment and interest/profit.', example: 'AED 3.2M at 3.99% over 25Y = AED 16,873/month.' },
  { term: 'Amortization', fullName: 'Loan Paydown Schedule', category: 'Banking & Rates', plainMeaning: 'Month-by-month breakdown showing how much of each EMI pays interest vs reduces principal balance.', example: 'Early years pay more interest; later years pay mostly principal.' },
  { term: 'Tenor / Tenure', fullName: 'Mortgage Duration', category: 'Banking & Rates', plainMeaning: 'Total repayment length — max 25 years in UAE, ending by age 65 (Salaried) or 70 (Self-Employed/National).', example: 'Age 45 salaried buyer → max 20 years tenure.' },
  { term: 'Early Settlement', fullName: 'Full Loan Payoff Fee', category: 'Banking & Rates', plainMeaning: 'CBUAE-capped penalty to pay off or refinance your mortgage early: min(1% of balance, AED 10,000) + VAT.', example: 'Max AED 10,500 incl. VAT even on AED 5M loan.' },
  { term: 'Partial Settlement', fullName: 'Lump-Sum Overpayment', category: 'Banking & Rates', plainMeaning: 'Extra cash paid to reduce your loan balance early; many UAE banks allow 10%–25% free per year!', example: 'Pay AED 200k bonus annually with zero penalty.' },
  { term: 'Buyout', fullName: 'Mortgage Refinance / Switch', category: 'Banking & Rates', plainMeaning: 'Moving an existing mortgage to a new UAE bank offering a significantly lower rate.', example: 'Switching 5.99% variable → 3.89% fixed.' },
  { term: 'Equity Release', fullName: 'Cash-Out Refinance', category: 'Banking & Rates', plainMeaning: 'Unlocking tax-free cash (up to 60–65% LTV) from a property you already own debt-free or with low loan.', example: 'Releasing AED 3M cash from an AED 6M villa.' },
  { term: 'Offset Account', fullName: 'Mortgage-Linked Savings', category: 'Banking & Rates', plainMeaning: 'Savings account linked to your mortgage where your cash balance reduces the principal charged interest.', example: 'AED 3M loan − AED 500k offset cash = interest on AED 2.5M.' },
  { term: 'Processing Fee', fullName: 'Bank Arrangement Fee', category: 'Banking & Rates', plainMeaning: 'One-time bank setup fee (0%–1% of loan + VAT), often reduced or waived during bank promotions.', example: '0.50% arrangement fee or AED 0 promo.' },
  { term: 'Liability Letter', fullName: 'Exact Payoff Statement', category: 'Banking & Rates', plainMeaning: 'Official letter from a seller’s or refinancer’s current bank stating exact AED balance required to close the loan.', example: 'Valid ~14 days; required for buyouts & mortgaged resales.' },
  { term: 'Clearance Letter', fullName: 'Zero-Balance Proof', category: 'Banking & Rates', plainMeaning: 'Bank letter proving a credit card or personal loan has been permanently closed to rescue DBR.', example: 'Submitted to underwriter to drop DBR below 50%.' },
  { term: 'Manager’s Cheque', fullName: 'Bank-Guaranteed Cheque', category: 'Banking & Rates', plainMeaning: 'Certified cashier’s cheque issued directly by a bank for the transfer day — cannot bounce.', example: 'Presented at DLD Trustee Office in exchange for Title Deed.' },
  { term: 'Bank Revert', fullName: 'Underwriter Query / Missing Docs', category: 'Banking & Rates', plainMeaning: 'When a bank replies to a Bank Login email requesting extra clarification or fresher documents before approval.', example: 'ENBD reverted asking for 30-day Salary Certificate.' },
  { term: 'Life Insurance', fullName: 'Mortgage Protection Life Cover', category: 'Banking & Rates', plainMeaning: 'Mandatory policy paying off the remaining mortgage if the borrower passes away (~0.015%–0.035%/mo).', example: 'Can often assign an external lower-cost policy.' },
  { term: 'Property Insurance', fullName: 'Building / Fire Cover', category: 'Banking & Rates', plainMeaning: 'Mandatory building structure insurance required by the lending bank (~0.05%–0.08% of rebuild value/yr).', example: 'Covers fire, flood, structural damage.' },
  { term: 'Bank RM', fullName: 'Bank Relationship Manager', category: 'Banking & Rates', plainMeaning: 'Betterway’s dedicated bank point of contact who shepherds our Operations Manager’s case through Credit.', example: 'ENBD Priority Mortgage RM.' },

  // DLD & Property
  { term: 'DLD', fullName: 'Dubai Land Department', category: 'DLD & Property', plainMeaning: 'Dubai government authority that registers all property ownership, Title Deeds, and mortgages.', example: '4% DLD transfer fee + 0.25% mortgage registration.' },
  { term: 'RERA', fullName: 'Real Estate Regulatory Agency', category: 'DLD & Property', plainMeaning: 'Regulatory arm of DLD governing brokers, escrow accounts, Form F contracts, and service charges.', example: 'Verify broker BRN on Dubai REST app.' },
  { term: 'Title Deed', fullName: 'Official Ownership Certificate', category: 'DLD & Property', plainMeaning: 'Digital DLD ownership document for ready properties. Under mortgage, it notes the bank’s lien.', example: 'Issued on Transfer Day in 45 minutes.' },
  { term: 'Oqood', fullName: 'Off-Plan Registration Certificate', category: 'DLD & Property', plainMeaning: 'Initial DLD contract registration for under-construction (off-plan) properties prior to Title Deed.', example: 'Required for Off-Plan Handover mortgages.' },
  { term: 'Form F / MOU', fullName: 'RERA Contract F (Sales Agreement)', category: 'DLD & Property', plainMeaning: 'Legally binding Dubai resale contract between Buyer & Seller stating price, date, and 10% deposit terms.', example: 'Always request 45–60 days validity + Finance Clause.' },
  { term: 'SPA', fullName: 'Sale & Purchase Agreement', category: 'DLD & Property', plainMeaning: 'Formal developer sales contract (used for off-plan & primary developer purchases).', example: 'Emaar SPA + Payment Plan Schedule.' },
  { term: 'NOC', fullName: 'No Objection Certificate', category: 'DLD & Property', plainMeaning: 'Developer letter confirming zero unpaid service charges and allowing property transfer to the new buyer.', example: 'Emaar / Nakheel / Damac NOC.' },
  { term: 'Trustee Office', fullName: 'DLD Registration Trustee', category: 'DLD & Property', plainMeaning: 'Authorized Dubai center where Buyer, Seller, Bank Rep, and Broker meet to finalize Transfer Day.', example: 'Fee: AED 4,000 + 5% VAT for properties ≥ AED 500k.' },
  { term: 'Valuation', fullName: 'Independent RICS Property Appraisal', category: 'DLD & Property', plainMeaning: 'Third-party inspection ordered by the bank to confirm the property’s fair market value (~AED 2,500–3,150).', example: 'Bank lends LTV on min(SPA Price, Valuation).' },
  { term: 'Valuation Shortfall', fullName: 'Appraisal Gap', category: 'DLD & Property', plainMeaning: 'When bank valuation comes back lower than purchase price, forcing buyer to pay the difference or appeal.', example: 'AED 5.0M SPA vs AED 4.8M valuation = AED 200k gap.' },
  { term: 'Blocking', fullName: 'Seller Mortgage Settlement Step', category: 'DLD & Property', plainMeaning: 'Trustee step where buyer’s bank pays off the seller’s existing mortgage first so Title Deed is released cleanly.', example: 'Adds ~10–14 days to resale timeline.' },
  { term: 'Escrow Account', fullName: 'RERA Protected Project Account', category: 'DLD & Property', plainMeaning: 'Regulated bank account holding off-plan buyer funds strictly for project construction milestones.', example: 'Handover mortgage pays directly to Developer Escrow.' },
  { term: 'SOA', fullName: 'Developer Statement of Account', category: 'DLD & Property', plainMeaning: 'Official ledger from developer showing exact AED already paid vs exact handover balance due.', example: 'Mandatory document for Off-Plan Handover financing.' },
  { term: 'Snagging', fullName: 'Pre-Handover Inspection', category: 'DLD & Property', plainMeaning: 'Detailed technical defect check of a brand-new off-plan unit before final keys & handover settlement.', example: 'Book snagging 30 days before completion.' },
  { term: 'e-PoA', fullName: 'Electronic Power of Attorney', category: 'DLD & Property', plainMeaning: 'Dubai Courts video-notarized legal authority letting a trusted representative sign Transfer Day remotely.', example: 'Saves non-resident investors a flight to Dubai.' },
  { term: 'Golden Visa', fullName: '10-Year UAE Investor Residency', category: 'DLD & Property', plainMeaning: 'Ten-year renewable UAE residency that owners of property worth AED 2,000,000 or more can apply for. The authority decides.', example: 'Available on mortgaged properties with Bank NOC.' },
  { term: 'Freehold', fullName: '100% Foreign Ownership Zone', category: 'DLD & Property', plainMeaning: 'Designated Dubai communities (Downtown, Marina, Hills, Palm, JVC, Creek, etc.) where any nationality owns 100%.', example: 'Banks finance ready freehold homes easily.' },
  { term: 'Service Charge', fullName: 'Annual Community Maintenance Fee', category: 'DLD & Property', plainMeaning: 'Yearly per-sq-ft fee paid to master developer/owners association for building & community upkeep.', example: 'AED 16/sqft × 1,200 sqft = AED 19,200/year.' },

  // Islamic
  { term: 'Ijara', fullName: 'Islamic Lease-to-Own Finance', category: 'Islamic', plainMeaning: 'Sharia structure where the bank buys the property and leases it to you with guaranteed ownership transfer.', example: 'ADIB / DIB / Emirates Islamic flagship home finance.' },
  { term: 'Murabaha', fullName: 'Sharia Cost-Plus Sale', category: 'Islamic', plainMeaning: 'Bank purchases the asset and sells it to the buyer at cost + disclosed profit in fixed installments.', example: 'Zero interest — fixed profit disclosure upfront.' },
  { term: 'Takaful', fullName: 'Islamic Cooperative Insurance', category: 'Islamic', plainMeaning: 'Sharia-compliant life & property protection alternative to conventional insurance.', example: 'Included with Islamic Ijara home finance.' },
  { term: 'Profit Rate', fullName: 'Sharia Financing Rate', category: 'Islamic', plainMeaning: 'Islamic banking equivalent of an interest rate — earned via lease rental (Ijara) or trade markup (Murabaha).', example: '3.89% fixed profit rate for 3 years.' },

  // Betterway OS
  { term: 'Lead', fullName: 'Stage 1 Incoming Prospect', category: 'Betterway OS', plainMeaning: 'Fresh contact from Website, Property Finder, Bayut, Cold Call, or Partner — assigned a permanent BW-REF.', example: 'BW-REF-2026-1001.' },
  { term: 'Enquiry', fullName: 'Stage 2 Active Mortgage Proposal', category: 'Betterway OS', plainMeaning: 'Interested Lead currently reviewing CBUAE DBR calculations, LTV numbers, and 3-bank comparisons.', example: 'Proposal sent via Letters & Templates.' },
  { term: 'Mortgage Application', fullName: 'Stage 3 Official Client Application', category: 'Betterway OS', plainMeaning: 'Committed Client with full Main + Co-Borrower KYC, work emails, Information Sheet, and auto-provisioned Client Portal.', example: 'BW-LGN-2026-4105 handed off to Operations Manager.' },
  { term: 'Information Sheet', fullName: 'Betterway Corporate Case Summary', category: 'Betterway OS', plainMeaning: 'Standardized signed summary of applicant income, liabilities, property, and bank choices attached to Bank Login mail.', example: 'Reviewed by Operations Manager before bank submission.' },
  { term: 'Client Portal', fullName: 'Isolated Borrower Upload Vault', category: 'Betterway OS', plainMeaning: 'Private borrower link (/portal) where a client securely uploads documents & tracks ONLY their own single application.', example: 'Auto-created with one-time Temp Password.' },
  { term: 'Daily Close', fullName: 'Mandatory EOD Report', category: 'Betterway OS', plainMeaning: '60-second end-of-shift log of calls, enquiries & cases progressed required before QR Shift Check-Out.', example: 'Submitted in Employees → Attendance Log.' },
  ...EXTRA_JARGONS,
];

export const MORTGAGE_FORMULAS: readonly FormulaSpec[] = [
  {
    id: 'f-emi',
    name: 'Monthly Mortgage Payment (EMI)',
    category: 'Core Amortization',
    plainExplanation: 'Calculates the exact fixed monthly installment for any loan amount, annual interest/profit rate, and tenure.',
    formulaText: 'EMI = P × [ r(1 + r)^n ] ÷ [ (1 + r)^n − 1 ]   (where r = Annual Rate ÷ 12, n = Years × 12)',
    workedExample: 'Loan P = AED 3,200,000, Rate = 3.99% (r = 0.003325), 25 yrs (n = 300) → EMI = AED 16,873 / month.',
    watchOut: 'Always run EMI a second time at (Rate + 2%) to see the CBUAE Stress-Tested EMI!',
  },
  {
    id: 'f-dbr',
    name: 'CBUAE Stressed Debt Burden Ratio (DBR %)',
    category: 'CBUAE Eligibility',
    plainExplanation: 'Checks whether a borrower passes the mandatory Central Bank 50% ceiling.',
    formulaText: 'Stressed DBR % = [ Stressed Mortgage EMI (+2%) + Existing Loan EMIs + (5% × Total Credit Card Limits) ] ÷ Verified Monthly Income × 100',
    workedExample: '(AED 16,500 stressed EMI + AED 1,500 car loan + AED 1,500 from AED 30k cards) ÷ AED 42,000 income = 46.4% DBR → PASS (≤ 50%).',
    watchOut: 'NEVER ignore unused credit cards — AED 100k limit adds AED 5,000/month even with AED 0 balance.',
  },
  {
    id: 'f-ltv',
    name: 'Maximum Loan & Required Down Payment (LTV)',
    category: 'CBUAE Caps',
    plainExplanation: 'Determines maximum bank lending based on the lower of Purchase Price or Bank Valuation.',
    formulaText: 'Max Loan = min(Purchase Price, Bank Valuation) × Max LTV %   |   Down Payment = Purchase Price − Max Loan',
    workedExample: 'AED 4,200,000 first home (Expat ≤ 5M → 80% LTV) → Max Loan = AED 3,360,000; Down Payment = AED 840,000.',
    watchOut: 'If valuation is lower than Purchase Price, the buyer must cover 100% of the valuation shortfall in cash.',
  },
  {
    id: 'f-cto',
    name: 'Self-Employed CTO Qualifying Monthly Income',
    category: 'Self-Employed',
    plainExplanation: 'Turns 12 months of verified UAE corporate bank credits into bank-qualifying monthly personal income.',
    formulaText: 'Monthly Qualifying Income = (12M Verified Corporate Credits × Industry Margin % × Shareholding %) ÷ 12',
    workedExample: '(AED 8,400,000 × 18% Consulting Margin × 100% Share) ÷ 12 = AED 126,000 / month qualifying income.',
    watchOut: 'Exclude inter-company transfers, cash deposits without invoices, and cheque bounce reversals.',
  },
  {
    id: 'f-nonres',
    name: 'Non-Resident Net Qualifying Income (FX + Tax Haircut)',
    category: 'Non-Resident',
    plainExplanation: 'Applies conservative home-country tax and currency-fluctuation haircuts required by UAE non-resident desks.',
    formulaText: 'Net Qualifying AED = Gross Monthly Income (AED) × (1 − Home Tax %) × (1 − FX Haircut %)',
    workedExample: 'AED 75,000 gross UK income × (1 − 25% tax) × (1 − 10% FX) = AED 50,625/month qualifying income.',
    watchOut: 'Non-Resident maximum LTV is capped at 50%–60% and max tenure is usually 15–20 years.',
  },
  {
    id: 'f-dld',
    name: 'Total Dubai Upfront Closing Cash Needed',
    category: 'DLD & Closing',
    plainExplanation: 'Computes every dirham the buyer needs on Transfer Day so there are zero last-minute surprises.',
    formulaText: 'Total Cash = Down Payment + (4% × Price + 580) + (0.25% × Loan + 290) + Trustee (4,200) + Valuation (~2,800) + Agency (2.1%) + Bank Fee',
    workedExample: 'AED 3.0M home, AED 2.4M loan: DP 600k + DLD 120.6k + Reg 6.3k + Trustee 4.2k + Val 2.8k + Agency 63k ≈ AED 796,900.',
    watchOut: 'Add 5% VAT on brokerage (2% → 2.1%), trustee fee (4,000 → 4,200), valuation, and bank processing fee.',
  },
  {
    id: 'f-early',
    name: 'CBUAE Early Settlement Penalty Cap',
    category: 'Buyouts',
    plainExplanation: 'Exact statutory maximum fee to close or refinance a UAE residential mortgage early.',
    formulaText: 'Early Settlement Fee = min( Outstanding Principal × 1%,  AED 10,000 ) × 1.05 (incl. 5% VAT)',
    workedExample: 'On a AED 3,200,000 loan: 1% = AED 32,000 → CAPPED at AED 10,000 + AED 500 VAT = AED 10,500 total!',
    watchOut: 'Applies to residential mortgages under CBUAE retail consumer protection; commercial loans may differ.',
  },
  {
    id: 'f-breakeven',
    name: 'Buyout / Refinance Break-Even Months',
    category: 'Buyouts',
    plainExplanation: 'Proves to a client in 5 seconds how fast their mortgage switch pays for itself.',
    formulaText: 'Break-Even Months = Total Switching Cost (Exit Fee + DLD 0.25% + Valuation + Processing) ÷ Monthly EMI Savings',
    workedExample: 'AED 19,500 switching cost ÷ AED 4,200/month savings = 4.6 months break-even!',
    watchOut: 'Compare apples-to-apples remaining tenure (don’t fake monthly savings by stretching a 15Y loan back to 25Y without disclosing total interest!).',
  },
  {
    id: 'f-yield',
    name: 'Investor Gross & Net Rental Yield (%)',
    category: 'Investor Advisory',
    plainExplanation: 'Shows property investors their real net cash return after Dubai community service charges.',
    formulaText: 'Net Yield % = ( Annual Rent − Annual Service Charges − Maintenance ) ÷ Total Acquisition Cost × 100',
    workedExample: '(AED 240,000 rent − AED 24,000 service charge) ÷ AED 3,000,000 = 7.20% Net Yield.',
    watchOut: 'Always subtract annual community service charges (AED/sqft × built-up area) to earn institutional investor trust.',
  },
];

export const STAFF_ROLE_CHECKLISTS: readonly RoleChecklistSpec[] = [
  {
    roleKey: 'OWNER',
    roleTitle: 'Owners & Managing Directors',
    owner: 'Co-Owners (Managing Partner & Founder)',
    cadence: {
      morning: [
        'Open Owner Home (/os) & Executive Dashboard — review overnight bank reverts & red-flagged leads.',
        'Approve pending Leave Requests, Expense Claims & Payout Requests in Decisions (/os/approvals).',
        'Check Attendance Feed (#attendance-checkin) confirming full Oud Metha team check-in on Betterway_Mortgage Wi-Fi.',
      ],
      perDeal: [
        'Review automated Owner Briefings generated whenever a bank reverts or issues Pre-Approval / FOL.',
        'Sign off VIP rate exceptions, commission splits, and Trustee Transfer disbursements.',
      ],
      endOfDay: [
        'Scan Day-by-Day Executive Tracker for daily Leads → Enquiries → Mortgage Applications → Bank Submissions.',
        'Verify Petty Cash balance and approve same-day staff expense claims.',
      ],
      weekly: [
        'Run Weekly Pipeline & Bank Turnaround Audit with Sales Team Manager & Operations Manager.',
        'Review MOHRE WPS payroll readiness, visa expiry radar, and monthly volume vs AED target.',
      ],
    },
  },
  {
    roleKey: 'TEAM_MANAGER',
    roleTitle: 'Team Manager (Customer Handling & Mortgage Application)',
    owner: 'Sales Team Manager',
    cadence: {
      morning: [
        'QR Check-In on Betterway_Mortgage Wi-Fi before 09:15 AM GST.',
        'Review all New Leads & Overdue Cold-Calling Follow-Ups; assign inquiries within 15 minutes.',
        'Clear all unread Bank Revert doc requests from the Operations Manager.',
      ],
      perDeal: [
        'Run 2026 CBUAE DBR + LTV Calculator & verify ALL credit card limits before quoting.',
        'Collect complete Main + Co-Borrower 1:1 documents + mandatory Official Work Emails.',
        'Open Mortgage Application (permanent BW-REF), generate Client Portal credentials, and send formal Handoff Alert to Operations Manager.',
      ],
      endOfDay: [
        'Follow up on all pending client document uploads & bank reverts.',
        'Submit Mandatory Daily Close Report before QR Check-Out.',
      ],
      weekly: [
        'Audit Advisor conversion ratios (Leads → Enquiries → Mortgage Applications) & coach on DBR rescues.',
        'Verify every cancelled/lost lead has an honest reason logged for Owner intelligence.',
      ],
    },
  },
  {
    roleKey: 'OPERATIONS_MANAGER',
    roleTitle: 'Operations Manager (Bank Login, Mail & Closing)',
    owner: 'Operations Manager',
    cadence: {
      morning: [
        'QR Check-In on Betterway_Mortgage Wi-Fi; open Case Desk → Operations Review Queue.',
        'Inspect every new Mortgage Application & Information Sheet alerted by Sales Team Manager / Advisors.',
        'Check all open Bank Mail Threads for overnight underwriter replies.',
      ],
      perDeal: [
        'Verify CBUAE DBR ≤ 50%, Source of Down Payment, AECB status & Information Sheet completeness.',
        'Apply for Bank Login via Platform Mail using the EXACT SAME permanent Case Reference Number.',
        'Log every bank revert email into Case Desk so missing docs trigger instant alerts to Sales Team Manager & Owners.',
        'Coordinate RICS Valuation, FOL signing, Developer NOC & DLD Trustee Transfer Day.',
      ],
      endOfDay: [
        'Update pipeline stages on all active bank submissions & send Owner status summary.',
        'Submit Mandatory Daily Close Report before QR Check-Out.',
      ],
      weekly: [
        'Update live 24-bank rate sheet, turnaround SLAs, and valuation fee promotions.',
        'Reconcile Disbursed Deals ledger & bank introducer commission invoices with Finance.',
      ],
    },
  },
  {
    roleKey: 'ADVISOR',
    roleTitle: 'Mortgage Advisors',
    owner: 'Senior Mortgage Advisors',
    cadence: {
      morning: [
        'QR Check-In on Betterway_Mortgage Wi-Fi; review Today’s Cold Callbacks & Hot Follow-Ups.',
        'Complete 15+ structured outbound/follow-up calls with remarks logged immediately.',
      ],
      perDeal: [
        'Qualify Residency, Employment (Salaried/Self-Employed), Property Value, Credit Card Limits & AECB on Call #1.',
        'Send branded 3-Bank Comparison Proposal from Betterway Calculator / Letters & Templates.',
        'Upload verified KYC + 6M/12M statements + Official Work Emails and hand off cleanly via Mortgage Application.',
      ],
      endOfDay: [
        'Update every lead status (Ongoing / Proposal Sent / Follow-Up Date) — zero stale leads.',
        'Submit Mandatory Daily Close Report before QR Check-Out.',
      ],
      weekly: [
        'Complete 1 Betterway Self-Learning Academy module & review 2 Demo Scenarios (1 Win + 1 Loss lesson).',
        'Call 5 past/pipeline clients approaching fixed-rate expiry for Buyout savings checks.',
      ],
    },
  },
  {
    roleKey: 'HR_MANAGER',
    roleTitle: 'HR Manager (People, Attendance & MOHRE Compliance)',
    owner: 'HR & Licensing Manager',
    cadence: {
      morning: [
        'Review Oud Metha Reception QR Attendance Feed & late-flag exceptions after 09:15 AM GST.',
        'Process incoming Leave Requests and update Staff HR Records.',
      ],
      perDeal: [
        'Maintain 100% up-to-date Emirates ID, Residence Visa, Passport, Labour Contract & NOC files in Staff List.',
        'Onboard new joiners with Official Work Email, QR Attendance Badge, NFC Digital Card & Academy checklist.',
      ],
      endOfDay: [
        'Confirm all staff submitted Mandatory Daily Close Reports before checking out.',
        'Audit OS Screen Time & attendance exceptions for daily HR log.',
      ],
      weekly: [
        'Run 60-day Visa / Emirates ID / Passport renewal radar.',
        'Prepare monthly MOHRE WPS `.SIF` payroll file for Owner approval.',
      ],
    },
  },
  {
    roleKey: 'IT_SUPPORT',
    roleTitle: 'IT Support & Systems Administration',
    owner: 'Marketing & IT Lead',
    cadence: {
      morning: [
        'Check that the office Wi-Fi works well.',
        'Confirm Reception Fixed QR Kiosk screen & USB desk scanner are live and syncing.',
      ],
      perDeal: [
        'Keep Staff Digital Cards, card links, email signatures and phone extensions working.',
        'Check that the website, Betterway OS and the nightly backup are working.',
      ],
      endOfDay: [
        'Review security audit logs for any failed logins or unauthorized access attempts.',
        'Submit Mandatory Daily Close Report before QR Check-Out.',
      ],
      weekly: [
        'Run Website ↔ OS Staff Photo & CMS sync check and verify mobile push notification delivery.',
        'Test disaster-recovery export (`Export Master Backup Excel`).',
      ],
    },
  },
  {
    roleKey: 'OFFICE_ADMIN',
    roleTitle: 'Office Admin & Reception Desk',
    owner: 'Office Admin',
    cadence: {
      morning: [
        'Launch Full-Screen Fixed Reception QR Kiosk (/os/qr-scanner) at Office 603 Reception Desk.',
        'Verify Petty Cash Float cash-in-hand count and hospitality supplies for client visits.',
      ],
      perDeal: [
        'Assist walk-in clients & bank couriers; scan signed original Information Sheets & cheques cleanly.',
        'Log office petty cash vouchers with receipt proof in Home Expense & Petty Cash Hub.',
      ],
      endOfDay: [
        'Reconcile daily petty cash disbursements and flag low balance (< AED 1,000) to Owners.',
        'Secure reception visitor log and client physical folders.',
      ],
      weekly: [
        'Submit weekly Company Expense Sheet (DEWA, Etisalat, stationery, couriers) for Owner audit.',
      ],
    },
  },
];

export const CORPORATE_WORKBOOK_SHEETS: readonly WorkbookSheet[] = [
  {
    id: 'wb-01',
    number: 'WS-01',
    title: 'Client Discovery & First-Call Qualification Sheet',
    purpose: 'Capture every underwriting fact in 5 minutes on Call #1 so you never chase a client 10 times.',
    fields: [
      'Full Name + Co-Borrower Name + Official Work Emails',
      'Residency (UAE National / Expat Resident / Non-Resident) & Age (determines max tenure)',
      'Employment (Salaried Listed vs Non-Listed / Self-Employed Trade License Vintage & Shareholding %)',
      'Verified Monthly Income + Existing Car/Personal EMIs + TOTAL Credit Card Limits (even AED 0 balance!)',
      'AECB Health Check (Any bounced cheques or 30/60 DPD in last 12 months?)',
      'Property Community, Price, Ready vs Off-Plan, First Home vs Investment & Source of 20% Down Payment',
    ],
    completionRule: 'Do not send a formal bank rate quote until Credit Card Limits & Source of Down Payment are confirmed.',
  },
  {
    id: 'wb-02',
    number: 'WS-02',
    title: 'CBUAE DBR Rescue & Liability Structuring Worksheet',
    purpose: 'Turn borderline 51%–60% DBR clients into clean ≤ 49% approvals before bank submission.',
    fields: [
      'Current Stressed DBR % (at Offer Rate + 2% buffer)',
      'List ALL Credit Cards & Total Limits → Identify cards to close / reduce (every AED 20k cut frees AED 1,000/mo DBR)',
      'Small Auto / Personal Loans eligible for buyout or payoff before login',
      'Co-Borrower Eligibility Check (Can spouse join to lift household verified income?)',
      'Revised Post-Cleanup Stressed DBR % + Target Bank Shortlist',
    ],
    completionRule: 'Obtain official Bank Card Closure / Liability Clearance Letters before Operations logs into the bank.',
  },
  {
    id: 'wb-03',
    number: 'WS-03',
    title: '3-Bank Comparison & Total Cost Matrix',
    purpose: 'Present 3 transparent bank options side-by-side (Bank A Primary, Bank B Islamic/Backup, Bank C Non-STL/Fast-Track).',
    fields: [
      'Bank Name, Product Type (Conventional vs Islamic Ijara), STL vs Non-STL',
      'Fixed Period & Rate %, Reversion Rate (EIBOR + Margin), Floor Rate',
      'Monthly EMI (Today) vs Stressed EMI (+2%)',
      'Upfront Fees (Processing %, Valuation AED, Life/Property Insurance %, Partial Settlement Free %)',
      'Total 3-Year Cash Outflow & Recommended Winner Rationale',
    ],
    completionRule: 'Always explain BOTH Fixed Rate AND Reversion Rate clearly — institutional transparency wins trust.',
  },
  {
    id: 'wb-04',
    number: 'WS-04',
    title: 'Mortgage Application & Dual-Applicant Document Gate',
    purpose: 'Zero-rejection checklist verified by Sales Team Manager BEFORE alerting Operations Manager.',
    fields: [
      'Passport + Residence Visa + Emirates ID (Front & Back) — Main & Co-Borrower',
      'Official Work Email verified for both applicants',
      'Salaried: 30-day Salary Certificate + 6M Payslips + 6M Bank Statements (full PDFs)',
      'Self-Employed: Trade License (≥2Y) + MOA + 12M Corporate Statements + 6M Personal + 2Y Audited Financials + VAT',
      'Signed Betterway Corporate Information Sheet + AECB Consent + Form F / SPA (if property selected)',
    ],
    completionRule: '100% of mandatory slots uploaded & legibly named before clicking "Alert Operations Manager".',
  },
  {
    id: 'wb-05',
    number: 'WS-05',
    title: 'Bank Login Mail & Revert Tracker Sheet',
    purpose: 'Track every single underwriter email under the permanent Case Reference Number inside Case Desk.',
    fields: [
      'Permanent Case Reference (BW-LGN-YYYY-XXXX) & Bank Portal Reference',
      'Date/Time Bank Login Email Sent by Operations Manager + Attachments Count',
      'Bank Revert #1 Date, Exact Additional Docs Requested & Team Manager Alert Timestamp',
      'Document Re-Submission Date & Underwriter SLA Countdown',
      'Owner Briefing Status (Co-Owners Notified)',
    ],
    completionRule: 'Zero bank emails kept solely in personal inbox — log every revert inside Case Desk within 30 minutes.',
  },
  {
    id: 'wb-06',
    number: 'WS-06',
    title: 'DLD Trustee Transfer Day & Disbursement Checklist',
    purpose: 'Flawless closing day execution with zero delays at the Dubai Land Department Trustee Office.',
    fields: [
      'Signed Final Offer Letter (FOL) + Bank Life & Property Insurance Policies active',
      'Developer NOC (valid, zero service charge arrears) & Seller Liability Letter (if mortgaged)',
      'Buyer Manager’s Cheques verified: Down Payment Balance, 4% DLD, 0.25% Mortgage Reg, Trustee Fee (AED 4,200), Agency Fee',
      'Original Emirates IDs / Passports / Notarized e-PoA (if remote)',
      'New Title Deed issued → Upload copy to OS → Issue Bank Commission Invoice',
    ],
    completionRule: 'Upload final Title Deed & mark Disbursed in Coordinator Ledger on the same day.',
  },
];
