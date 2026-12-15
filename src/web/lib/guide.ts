export interface GuideStep {
  title: string;
  body: string;
  tip?: string;
}

export interface RouteGuide {
  heading: string;
  subtitle: string;
  steps: GuideStep[];
}

const GUIDE_KEY = 'bwos_guide_open';
const guideListeners = new Set<(open: boolean) => void>();

export function openGuideOverlay(): void {
  try {
    sessionStorage.setItem(GUIDE_KEY, '1');
  } catch {
    // ignore
  }
  guideListeners.forEach((fn) => fn(true));
}

export function closeGuideOverlay(): void {
  try {
    sessionStorage.removeItem(GUIDE_KEY);
  } catch {
    // ignore
  }
  guideListeners.forEach((fn) => fn(false));
}

export function subscribeGuideOverlay(fn: (open: boolean) => void): () => void {
  guideListeners.add(fn);
  return () => guideListeners.delete(fn);
}

const GUIDES: Array<{ match: (path: string) => boolean; guide: RouteGuide }> = [
  {
    match: (p) => p === '/owner' || p === '/decisions',
    guide: {
      heading: 'Sovereign Owners Desk Guide',
      subtitle: 'Approve sensitive requests with 2-of-2 Co-Owner Quorum governance.',
      steps: [
        {
          title: '2-of-2 Owner Quorum',
          body: 'Sensitive operations—Master Log overrides, Company Seal issuance, Recycle Bin restorations, Withdrawal approvals, and Privacy Fast-Track clearances—require sign-off from both Co-Owners (Warda Kapadia & Shabib Siraj).',
        },
        {
          title: 'Fast Action Queue',
          body: 'Use Approve or Reject directly from the Decision List with an optional audit note. Partial 1/2 approvals remain visibly tagged until the second Co-Owner signs.',
        },
      ],
    },
  },
  {
    match: (p) => p.startsWith('/mortgage-desk'),
    guide: {
      heading: 'UAE Mortgage Desk Guide',
      subtitle: 'CBUAE Eligibility, 3-Bank Comparison Proposals & Credit Card DBR Reducer.',
      steps: [
        {
          title: '1. CBUAE Eligibility Engine',
          body: 'Enter monthly salary, rental credit, existing liabilities, resident status, and property value. CBUAE LTV slabs (80% <=5M, 70% >5M first home, 60% second/investment, 50% off-plan & non-resident) and 50% DBR cap are computed deterministically.',
        },
        {
          title: '2. 3-Bank Proposal & Blind Mode',
          body: 'Generate an Official 3-Bank Comparison Proposal with EIBOR + Bank Margin breakdown. Enable Blind Mode when preparing client-ready previews before formal bank login.',
        },
        {
          title: '3. Credit Card DBR Reducer',
          body: 'CBUAE counts 5% of total credit card limits as monthly obligations. Model exact card limit reductions to unlock higher borrowing power.',
        },
      ],
    },
  },
  {
    match: (p) => p.startsWith('/coordinator'),
    guide: {
      heading: 'Case Logins Coordinator Guide',
      subtitle: 'Track live bank portal submissions, Valuation/FOL/DLD dates & SLA timers.',
      steps: [
        {
          title: 'Role-Scoped Visibility',
          body: 'Advisors see their assigned files, while Coordinator (Elton Frank) and Owners oversee all active bank logins across all 24 UAE lenders.',
        },
        {
          title: 'Bank Mail Webhook & Stage Sync',
          body: 'Update Reference Numbers, FOL Expiry dates, and Bank RM details in real time to keep Executive KPIs and the 12-stage Mortgage Pipeline synchronized.',
        },
      ],
    },
  },
  {
    match: (p) => p.startsWith('/advisor-desk'),
    guide: {
      heading: 'Advisor Desk Guide',
      subtitle: 'Log daily borrower touches, follow-ups, call dispositions & live pipeline pushes.',
      steps: [
        {
          title: 'Daily Activity Rhythm',
          body: 'Record structured client outreach across phone, WhatsApp, and DIFC/field meetings. Overdue follow-ups trigger automatic morning reminders.',
        },
      ],
    },
  },
  {
    match: (p) => p.startsWith('/studio'),
    guide: {
      heading: 'Document Studio Guide',
      subtitle: '40 Sovereign UAE Mortgage & Corporate templates with live Chromium PDF & DOCX output.',
      steps: [
        {
          title: 'View, Hide & Edit',
          body: 'Toggle internal sections or customize clauses before rendering signed corporate PDFs or editable DOCX packets.',
        },
      ],
    },
  },
];

export function getGuideForPath(pathname: string): RouteGuide {
  const hit = GUIDES.find((g) => g.match(pathname));
  if (hit) return hit.guide;
  return {
    heading: 'Betterway OS Quick Guide',
    subtitle: 'DIFC-regulated UAE mortgage brokerage operating system.',
    steps: [
      {
        title: 'Quick Navigation (Ctrl+K)',
        body: 'Press Ctrl+K (or tap Search in the top bar) to jump straight to any Mortgage Desk tool, borrower file, calculator, or Academy lesson.',
      },
      {
        title: 'Customise Your Workspace',
        body: 'Use the Palette button in the top bar to switch between Alabaster Light and Midnight Navy Dark mode, toggle Arabic RTL, or pin favourite apps.',
      },
    ],
  };
}
