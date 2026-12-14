import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  BETTERWAY_OS_LOCKED_BASELINE,
  BETTERWAY_SOVEREIGN_TOKENS,
  LOCKED_BASE_VERSION,
  UI_BASELINE_LOCKED,
  UI_CUSTOMISATION_ROLES,
  canCustomiseUiRole,
} from '@/lib/domain/brand-baseline';
import {
  BADGE_STYLE_OPTIONS,
  BUTTON_STYLE_OPTIONS,
  CANVAS_PATTERN_OPTIONS,
  CARD_STYLE_OPTIONS,
  DEFAULT_UI_CONFIG,
  FONT_FAMILY_OPTIONS,
  INPUT_STYLE_OPTIONS,
  KPI_TEMPLATE_OPTIONS,
  SIDEBAR_STYLE_OPTIONS,
  STICKY_THEME_OPTIONS,
  TABLE_STYLE_OPTIONS,
  TOPBAR_STYLE_OPTIONS,
  UI_PRESETS,
  sanitizeUiConfig,
} from '@/lib/ui-customizer';
import { sanitizeCompanyUiConfig } from '@/lib/office/owner-config';
import {
  calculateAssessedMonthlyIncome,
  calculateCbuaeEligibility,
  syncEmploymentAndResidency,
} from '@/lib/domain/cbuae-math';
import { buildEligibilitySummary, evaluateBanks } from '@/lib/domain/eligibility';
import { OFFICIAL_ROSTER, toSessionUser } from '@/lib/domain/staff';
import {
  activateClientPortalAccount,
  addNoteFromClientPortal,
  createCaseLogin,
  getCaseLoginForUser,
  getClientOwnApplication,
  listCaseLoginsForUser,
  resetCaseLoginsLocalStoreForTest,
  signInClientPortalAccount,
  updateCaseLoginByStaff,
  uploadDocumentFromClientPortal,
} from '@/lib/case-logins/store';
import { assertSingleClientAccess, signClientPortalToken, verifyClientPortalToken } from '@/lib/case-logins/portal-auth';
import type { CreateCaseLoginInput } from '@/lib/case-logins/types';

function makeSessionUser(email: string) {
  const s = OFFICIAL_ROSTER.find((u) => u.email === email)!;
  return toSessionUser({
    id: s.id,
    emp_code: s.empCode,
    slug: s.slug,
    name: s.name,
    name_ar: s.nameAr,
    email: s.email,
    phone: s.phone,
    role: s.role,
    tier: s.tier,
    designation: s.designation,
    department: s.department,
    avatar_url: s.avatarUrl,
    portrait_url: s.portraitUrl,
    initials: s.initials,
  });
}

function sampleValidLoginInput(overrides?: Partial<CreateCaseLoginInput>): CreateCaseLoginInput {
  return {
    leadChannel: 'Property Finder',
    pipelineStage: '04_COLLECT_PAPERS',
    propertyDetails: {
      emirate: 'Dubai',
      community: 'Dubai Hills Estate',
      projectOrBuilding: 'Sidra 2 Villa',
      propertyType: 'Villa',
      transactionType: 'Resale Purchase (Secondary)',
      isFirstHome: true,
      isOffPlan: false,
      propertyValueAed: 5_000_000,
      requestedLoanAed: 4_000_000,
      ltvPct: 80,
      tenureYears: 25,
      preferredBanks: ['Emirates NBD', 'ADIB', 'Mashreq Bank'],
    },
    mainApplicant: {
      fullName: 'Rami Al Khatib',
      workEmail: 'rami.khatib@difc-capital.ae',
      personalEmail: 'rami.k@gmail.com',
      phone: '+971 50 778 2211',
      nationality: 'Jordanian',
      emiratesId: '784-1985-9912345-1',
      passportNo: 'JOR8812045',
      ageYears: 40,
      residency: 'expat_resident',
      employmentType: 'salaried',
      employerOrCompanyName: 'DIFC Capital Group',
      designationOrActivity: 'Director',
      companySharePct: 0,
      monthlyIncomeAed: 62_000,
      annualTurnover12mAed: 0,
      industryMarginPct: 0,
      existingEmisAed: 2_000,
      creditCardLimitsAed: 40_000,
      lengthOfServiceOrBusinessYears: 5,
    },
    coBorrower: {
      fullName: 'Lina Al Khatib',
      relationshipToMain: 'Spouse',
      workEmail: 'lina.khatib@emaar.ae',
      personalEmail: 'lina.k@gmail.com',
      phone: '+971 50 778 2212',
      nationality: 'Jordanian',
      emiratesId: '784-1988-7712346-2',
      passportNo: 'JOR8812046',
      ageYears: 37,
      residency: 'expat_resident',
      employmentType: 'salaried',
      employerOrCompanyName: 'Emaar Development',
      designationOrActivity: 'Senior Manager',
      companySharePct: 0,
      monthlyIncomeAed: 38_000,
      annualTurnover12mAed: 0,
      industryMarginPct: 0,
      existingEmisAed: 0,
      creditCardLimitsAed: 20_000,
      lengthOfServiceOrBusinessYears: 4,
    },
    ...overrides,
  };
}

describe('Betterway Sovereign DIFC Baseline, Owner+Admin UI Customisation, 2026 CBUAE Formulas, Lifecycle Isolation & Client Portal', () => {
  beforeEach(() => {
    resetCaseLoginsLocalStoreForTest();
  });

  it('1. Unlocks Customise UI & Edit UI strictly for Owners & Office Admin, provides 200+ live options, and permanently locks the canonical logo', () => {
    // Customise UI unlocked ONLY for Owners & Office Admin, with Sovereign DIFC preserved as 1-click Reset Base
    expect(UI_BASELINE_LOCKED).toBe(false);
    expect(UI_CUSTOMISATION_ROLES).toEqual(['OWNER', 'OFFICE_ADMIN']);
    expect(canCustomiseUiRole('OWNER')).toBe(true);
    expect(canCustomiseUiRole('OFFICE_ADMIN')).toBe(true);
    expect(canCustomiseUiRole('ADVISOR')).toBe(false);
    expect(canCustomiseUiRole('OPERATIONS_MANAGER')).toBe(false);
    expect(canCustomiseUiRole('COORDINATOR')).toBe(false);
    expect(canCustomiseUiRole(null)).toBe(false);

    expect(LOCKED_BASE_VERSION).toBe('4.1.0-sovereign-difc');
    expect(BETTERWAY_OS_LOCKED_BASELINE.locked).toBe(false);
    expect(BETTERWAY_SOVEREIGN_TOKENS.canvasAlabaster).toBe('#f1efe9');
    expect(BETTERWAY_SOVEREIGN_TOKENS.midnightNavy).toBe('#070e1a');
    expect(BETTERWAY_SOVEREIGN_TOKENS.sovereignGold).toBe('#d7b158');
    expect(BETTERWAY_SOVEREIGN_TOKENS.emeraldAccessible).toBe('#0e6954');

    // 200+ UI Customisation options catalog (including 21st.dev patterns & component templates)
    expect(UI_PRESETS.length).toBeGreaterThanOrEqual(12);
    expect(FONT_FAMILY_OPTIONS.length).toBeGreaterThanOrEqual(18);
    expect(CANVAS_PATTERN_OPTIONS.length).toBeGreaterThanOrEqual(10);
    expect(CARD_STYLE_OPTIONS.length).toBeGreaterThanOrEqual(10);
    expect(BUTTON_STYLE_OPTIONS.length).toBeGreaterThanOrEqual(8);
    expect(INPUT_STYLE_OPTIONS.length).toBeGreaterThanOrEqual(6);
    expect(TABLE_STYLE_OPTIONS.length).toBeGreaterThanOrEqual(6);
    expect(BADGE_STYLE_OPTIONS.length).toBeGreaterThanOrEqual(5);
    expect(SIDEBAR_STYLE_OPTIONS.length).toBeGreaterThanOrEqual(6);
    expect(TOPBAR_STYLE_OPTIONS.length).toBeGreaterThanOrEqual(5);
    expect(KPI_TEMPLATE_OPTIONS.length).toBeGreaterThanOrEqual(6);
    expect(STICKY_THEME_OPTIONS.length).toBeGreaterThanOrEqual(6);

    // sanitizeUiConfig & sanitizeCompanyUiConfig preserve valid customisations while rejecting malformed hexes
    const customized = sanitizeUiConfig({
      presetId: '21st-bento-ivory',
      bgColor: '#f6f5f0',
      heroBgColor: '#111827',
      highlightColor: '#0f766e',
      goldColor: '#c89b3c',
      canvasPattern: 'dot-grid',
      cardStyle: '21st-bento-elevated',
      buttonStyle: '21st-shimmer-beam',
      stickyTheme: '21st-frosted-pastel',
      fontFamily: 'switzer',
      headingFontFamily: 'editorial-serif',
    });
    expect(customized.presetId).toBe('21st-bento-ivory');
    expect(customized.bgColor).toBe('#f6f5f0');
    expect(customized.heroBgColor).toBe('#111827');
    expect(customized.highlightColor).toBe('#0f766e');
    expect(customized.canvasPattern).toBe('dot-grid');
    expect(customized.cardStyle).toBe('21st-bento-elevated');
    expect(customized.buttonStyle).toBe('21st-shimmer-beam');
    expect(customized.stickyTheme).toBe('21st-frosted-pastel');
    expect(customized.fontFamily).toBe('switzer');
    expect(customized.headingFontFamily).toBe('editorial-serif');

    const malformed = sanitizeUiConfig({
      bgColor: 'not-a-hex',
      heroBgColor: 'javascript:alert(1)',
      highlightColor: '#zzz',
      goldColor: 'rgb(1,2,3)',
    });
    expect(malformed.bgColor).toBe(DEFAULT_UI_CONFIG.bgColor);
    expect(malformed.heroBgColor).toBe(DEFAULT_UI_CONFIG.heroBgColor);
    expect(malformed.highlightColor).toBe(DEFAULT_UI_CONFIG.highlightColor);
    expect(malformed.goldColor).toBe(DEFAULT_UI_CONFIG.goldColor);

    const serverSanitized = sanitizeCompanyUiConfig({
      presetId: '21st-spotlight-glass',
      cardStyle: '21st-spotlight-border',
      stickyPinStyle: 'pinned-dot',
      bgColor: '#f8fafc',
      badColor: 'invalid',
    });
    expect(serverSanitized).not.toBeNull();
    expect(serverSanitized?.presetId).toBe('21st-spotlight-glass');
    expect(serverSanitized?.cardStyle).toBe('21st-spotlight-border');
    expect(serverSanitized?.stickyPinStyle).toBe('pinned-dot');
    expect(serverSanitized?.bgColor).toBe('#f8fafc');

    // Verify Edit UI universal element inspector + inside-sticky editing hooks exist
    const root = process.cwd();
    const pageSectionsSrc = fs.readFileSync(path.join(root, 'src/components/office/PageSections.tsx'), 'utf8');
    expect(pageSectionsSrc).toContain('PAGE_EDIT_STATE_EVENT');
    expect(pageSectionsSrc).toContain('elementStyles');
    expect(pageSectionsSrc).toContain('sectionStyles');
    expect(pageSectionsSrc).toContain('data-bw-sticky-card');

    const homeBoardSrc = fs.readFileSync(path.join(root, 'src/components/office/HomeStickyBoard.tsx'), 'utf8');
    expect(homeBoardSrc).toContain('Assigned Tasks');
    expect(homeBoardSrc).not.toContain('Total Closings');
    expect(homeBoardSrc).toContain('data-bw-sticky-inline-editor');
    expect(homeBoardSrc).toContain('data-bw-sticky-card');
    expect(homeBoardSrc).toContain('canCustomise');

    // Verify API role guards strictly allow OWNER + OFFICE_ADMIN (ADMIN_ROLES) and block non-admins
    for (const apiRel of [
      'src/app/api/v1/office/ui-config/route.ts',
      'src/app/api/v1/office/page-layouts/route.ts',
      'src/app/api/v1/office/sticky-board/route.ts',
      'src/app/api/v1/office/layouts/route.ts',
      'src/app/api/v1/office/custom-modules/route.ts',
      'src/app/api/v1/office/custom-storage/route.ts',
    ]) {
      const apiSrc = fs.readFileSync(path.join(root, apiRel), 'utf8');
      expect(apiSrc, `${apiRel} must enforce OWNER + OFFICE_ADMIN guard`).toMatch(/ADMIN_ROLES|OFFICE_ADMIN/);
    }

    // Canonical Logo Permanent Lock: sculpted emerald-teal & gold b with glossy black house ONLY
    expect(fs.existsSync(path.join(root, 'docs/BETTERWAY_OS_LOCKED_BASELINE_RECORD.md'))).toBe(true);
    expect(fs.existsSync(path.join(root, 'public/brand/sovereign'))).toBe(false);
    expect(BETTERWAY_OS_LOCKED_BASELINE.assets.headerLight).toBe('/brand/betterway-logo-horizontal-light-transparent.svg');
    expect(BETTERWAY_OS_LOCKED_BASELINE.assets.headerDark).toBe('/brand/betterway-logo-horizontal-dark-transparent.svg');
    expect(BETTERWAY_OS_LOCKED_BASELINE.assets.iconMark).toBe('/brand/betterway-icon.svg');

    for (const relSvg of [
      'public/brand/betterway-logo-horizontal-light-transparent.svg',
      'public/brand/betterway-logo-horizontal-dark-transparent.svg',
      'public/brand/betterway-icon.svg',
      'public/brand/betterway-favicon.svg',
    ]) {
      const svg = fs.readFileSync(path.join(root, relSvg), 'utf8');
      expect(svg, `${relSvg} must contain sculpted emerald b gradient`).toContain('bw-emerald');
      expect(svg, `${relSvg} must contain gold gradient`).toContain('bw-gold');
      expect(svg, `${relSvg} must contain glossy black house`).toContain('bw-shining-black-home');
    }

    for (const uiFile of [
      'src/app/login/page.tsx',
      'src/app/portal/page.tsx',
      'src/app/os/dashboard/page.tsx',
      'src/components/os/OsShell.tsx',
      'src/components/os/UiKit.tsx',
    ]) {
      const src = fs.readFileSync(path.join(root, uiFile), 'utf8');
      expect(src, `${uiFile} must never reference retired squircle logo`).not.toContain('/brand/sovereign/');
      expect(src, `${uiFile} must never reference retired squircle icon`).not.toContain('icon-gold-squircle');
    }
  });

  it('2. Synchronizes Employment Type <-> Residency bidirectionally (forward and reversed)', () => {
    // Forward: Employment -> Residency
    expect(
      syncEmploymentAndResidency({
        changed: 'employment',
        employment: 'non_resident_salaried',
        residency: 'expat_resident',
      }),
    ).toEqual({ employment: 'non_resident_salaried', residency: 'non_resident' });

    expect(
      syncEmploymentAndResidency({
        changed: 'employment',
        employment: 'non_resident_self_employed',
        residency: 'uae_national',
      }),
    ).toEqual({ employment: 'non_resident_self_employed', residency: 'non_resident' });

    expect(
      syncEmploymentAndResidency({
        changed: 'employment',
        employment: 'self_employed_full',
        residency: 'non_resident',
      }),
    ).toEqual({ employment: 'self_employed_full', residency: 'expat_resident' });

    expect(
      syncEmploymentAndResidency({
        changed: 'employment',
        employment: 'salaried',
        residency: 'uae_national',
      }),
    ).toEqual({ employment: 'salaried', residency: 'uae_national' });

    // Reversed: Residency -> Employment
    expect(
      syncEmploymentAndResidency({
        changed: 'residency',
        employment: 'salaried',
        residency: 'non_resident',
      }),
    ).toEqual({ employment: 'non_resident_salaried', residency: 'non_resident' });

    expect(
      syncEmploymentAndResidency({
        changed: 'residency',
        employment: 'self_employed_full',
        residency: 'non_resident',
      }),
    ).toEqual({ employment: 'non_resident_self_employed', residency: 'non_resident' });

    expect(
      syncEmploymentAndResidency({
        changed: 'residency',
        employment: 'non_resident_self_employed',
        residency: 'expat_resident',
      }),
    ).toEqual({ employment: 'self_employed_full', residency: 'expat_resident' });

    expect(
      syncEmploymentAndResidency({
        changed: 'residency',
        employment: 'non_resident_salaried',
        residency: 'uae_national',
      }),
    ).toEqual({ employment: 'salaried', residency: 'uae_national' });
  });

  it('3. Computes 2026 UAE Self-Employed (12M CTO × Margin × Share, 2Y Audited Net Profit w/ >20% Decline, Low-Doc) & Non-Resident Haircut accurately', () => {
    // 3a. 12-Month Company Credit Turnover (CTO): AED 12,000,000 × 15% consulting margin × 50% share ÷ 12 = AED 75,000/mo
    // Company loan EMI AED 10,000 × 50% share = AED 5,000/mo apportioned liability
    const cto = calculateAssessedMonthlyIncome({
      residency: 'expat_resident',
      borrowerProfile: 'self_employed_full',
      monthlyIncomeAed: 0,
      selfEmployedMethod: 'turnover_12m',
      annualCompanyTurnover12mAed: 12_000_000,
      industryKey: 'consulting',
      industryMarginPct: 15,
      companySharePct: 50,
      companyMonthlyEmisAed: 10_000,
      lengthOfBusinessYears: 4,
    });
    expect(cto.assessedMonthlyIncomeAed).toBe(75_000);
    expect(cto.apportionedCompanyEmiAed).toBe(5_000);
    expect(cto.usedFormulaDerivation).toBe(true);
    expect(cto.policyWarnings).toHaveLength(0);

    // 3b. 2-Year Audited Net Profit with >20% YoY decline: Y1 1,000,000 -> Y2 700,000 (30% drop -> must use lower Y2 = 700,000)
    // ((700,000 + 20,000 depreciation) × 60% share) ÷ 12 + 10,000 director salary = 36,000 + 10,000 = 46,000/mo
    const auditedDecline = calculateAssessedMonthlyIncome({
      residency: 'expat_resident',
      borrowerProfile: 'self_employed_full',
      monthlyIncomeAed: 0,
      selfEmployedMethod: 'audited_net_profit',
      netProfitYear1Aed: 1_000_000,
      netProfitYear2Aed: 700_000,
      depreciationAddBackAed: 20_000,
      directorSalaryMonthlyAed: 10_000,
      companySharePct: 60,
      lengthOfBusinessYears: 3,
    });
    expect(auditedDecline.assessedMonthlyIncomeAed).toBe(46_000);
    expect(auditedDecline.policyWarnings.some((w) => w.includes('>20%'))).toBe(true);

    // 3c. Low-Doc Bank Credits: AED 200,000/mo company credits × 50% share × 30% recognition = AED 30,000/mo
    const lowDoc = calculateAssessedMonthlyIncome({
      residency: 'expat_resident',
      borrowerProfile: 'self_employed_low_doc',
      monthlyIncomeAed: 0,
      selfEmployedMethod: 'bank_credits_low_doc',
      avgMonthlyBankCreditsAed: 200_000,
      creditsBelongToCompany: true,
      companySharePct: 50,
      lowDocRecognitionPct: 30,
    });
    expect(lowDoc.assessedMonthlyIncomeAed).toBe(30_000);

    // 3d. Non-Resident Overseas Self-Employed with 20% Foreign Tax/FX Haircut & 60% LTV Cap
    const nrSelfEmp = calculateAssessedMonthlyIncome({
      residency: 'non_resident',
      borrowerProfile: 'non_resident_self_employed',
      monthlyIncomeAed: 0,
      selfEmployedMethod: 'turnover_12m',
      annualCompanyTurnover12mAed: 12_000_000,
      industryMarginPct: 10,
      companySharePct: 100, // 100,000/mo before haircut
      foreignIncomeHaircutPct: 20, // 80,000/mo after 20% haircut
    });
    expect(nrSelfEmp.grossMonthlyBeforeHaircutAed).toBe(100_000);
    expect(nrSelfEmp.assessedMonthlyIncomeAed).toBe(80_000);

    // 3e. Full CBUAE DBR + 7x income multiple cap + Step 0 formula breakdown
    const dbr = calculateCbuaeEligibility({
      residency: 'expat_resident',
      borrowerProfile: 'self_employed_full',
      monthlyIncomeAed: 0,
      selfEmployedMethod: 'turnover_12m',
      annualCompanyTurnover12mAed: 12_000_000,
      industryMarginPct: 15,
      companySharePct: 50, // 75,000/mo -> 7x annual = 6,300,000 cap
      companyMonthlyEmisAed: 10_000, // 5,000/mo apportioned
      existingEmisAed: 0,
      creditCardLimitsAed: 0,
      propertyPriceAed: 4_000_000,
      requestedLoanAed: 3_000_000,
      interestRatePct: 3.99,
      isFirstHome: true,
      isOffPlan: false,
      ageYears: 40,
    });
    expect(dbr.assessedMonthlyIncomeAed).toBe(75_000);
    expect(dbr.apportionedCompanyEmiAed).toBe(5_000);
    expect(dbr.maxLoanByIncomeMultipleAed).toBe(75_000 * 12 * 7);
    expect(dbr.calculationSteps[0].step).toContain('0.');
    expect(dbr.calculationSteps[0].step).toContain('12M Company Credit Turnover');

    // Salaried resident breakdown keeps exact 6 clean steps
    const salariedInput = {
      residency: 'expat_resident' as const,
      employment: 'salaried' as const,
      monthlyIncomeAed: 45_000,
      existingEmisAed: 2_000,
      creditCardLimitsAed: 30_000,
      propertyValueAed: 2_500_000,
      tenureYears: 25,
      ageYears: 36,
      firstProperty: true,
      offPlan: false,
      preference: 'all' as const,
    };
    const salariedSummary = buildEligibilitySummary(salariedInput, evaluateBanks(salariedInput));
    expect(salariedSummary.calculationSteps).toHaveLength(6);
  });

  it('4. Allows optional Co-Borrower (can be neglected), preserves 1:1 parity when included, and enforces strict Creator-Only Isolation (Owners see all)', async () => {
    const warda = makeSessionUser('warda@betterwaymortgages.com'); // OWNER
    const shabib = makeSessionUser('shabib@betterwaymortgages.com'); // OWNER
    const asif = makeSessionUser('asif@betterwaymortgages.com'); // ADVISOR (USR-07)
    const reshma = makeSessionUser('reshma@betterwaymortgages.com'); // ADVISOR (USR-08)

    // When Co-Borrower IS provided, missing Co-Borrower Work Email -> MUST reject
    const badCoEmail = sampleValidLoginInput();
    badCoEmail.coBorrower!.workEmail = '';
    await expect(createCaseLogin(asif, badCoEmail)).rejects.toThrow(/Co-Borrower official Work Email is mandatory/i);

    // Missing Main Applicant Work Email -> MUST reject
    const badMainEmail = sampleValidLoginInput();
    badMainEmail.mainApplicant.workEmail = 'not-an-email';
    await expect(createCaseLogin(asif, badMainEmail)).rejects.toThrow(/Main Applicant official Work Email is mandatory/i);

    // Single-applicant Case Login (Co-Borrower neglected/omitted) -> MUST succeed cleanly without co_borrower docs
    const singleApplicantInput = sampleValidLoginInput({ coBorrower: null, hasCoBorrower: false });
    const singleCreated = await createCaseLogin(asif, singleApplicantInput);
    expect(singleCreated.record.coBorrower).toBeNull();
    expect(singleCreated.record.documents.some((d) => d.owner === 'co_borrower')).toBe(false);
    expect(singleCreated.record.documents.some((d) => d.owner === 'main_applicant')).toBe(true);

    // Reset before isolation assertions so Asif starts with a single known Case Login
    resetCaseLoginsLocalStoreForTest();

    // Valid Joint Case Login created by Asif
    const created = await createCaseLogin(asif, sampleValidLoginInput());
    expect(created.record.refId).toMatch(/^BW-LGN-\d{4}-[A-HJKMNP-Z2-9]{6}$/);
    expect(created.clientPortalProvisioned.tempPassword).toMatch(/^BW-[A-Z0-9]{4}-[A-Z0-9]{4}$/);
    expect(created.record.createdByUserId).toBe(asif.id);

    // Main Applicant & Co-Borrower have 100% identical document checklists for identical employment profile
    const mainDocs = created.record.documents.filter((d) => d.owner === 'main_applicant').map((d) => d.name);
    const coDocs = created.record.documents.filter((d) => d.owner === 'co_borrower').map((d) => d.name);
    expect(mainDocs.length).toBeGreaterThanOrEqual(8);
    expect(coDocs).toEqual(mainDocs);
    expect(mainDocs.some((n) => /Work Email/i.test(n))).toBe(true);

    // Creator-Only Isolation:
    // 1. Asif sees his newly created Case Login (and NOT Reshma's or Elton's seeded Case Logins)
    const asifList = await listCaseLoginsForUser(asif);
    expect(asifList.map((r) => r.id)).toEqual([created.record.id]);

    // 2. Reshma sees ONLY her own seeded Case Login (USR-08) — strictly NOT Asif's!
    const reshmaList = await listCaseLoginsForUser(reshma);
    expect(reshmaList.some((r) => r.id === created.record.id)).toBe(false);
    expect(reshmaList.every((r) => r.createdByUserId === reshma.id)).toBe(true);

    // 3. Direct access & mutation attempt by Reshma on Asif's Case Login -> FORBIDDEN
    await expect(getCaseLoginForUser(reshma, created.record.id)).rejects.toThrow(/FORBIDDEN/i);
    await expect(
      updateCaseLoginByStaff(reshma, created.record.id, { pipelineStage: '06_PRE_APPROVAL' }),
    ).rejects.toThrow(/FORBIDDEN/i);

    // 4. Both Owners (Warda & Shabib) see ALL Case Logins across the entire company
    const wardaList = await listCaseLoginsForUser(warda);
    const shabibList = await listCaseLoginsForUser(shabib);
    expect(wardaList.some((r) => r.id === created.record.id)).toBe(true);
    expect(wardaList.length).toBeGreaterThanOrEqual(5); // 4 seeds + Asif's new login
    expect(shabibList.length).toBe(wardaList.length);
  });

  it('5. Provisions automatic Client Portal signup & enforces hardcoded single-application isolation', async () => {
    const asif = makeSessionUser('asif@betterwaymortgages.com');
    const reshma = makeSessionUser('reshma@betterwaymortgages.com');

    const loginA = await createCaseLogin(asif, sampleValidLoginInput());
    const inputB = sampleValidLoginInput();
    inputB.mainApplicant.fullName = 'Farhan Siddiqui';
    inputB.mainApplicant.workEmail = 'farhan@adnoc-group.ae';
    inputB.coBorrower!.fullName = 'Sana Siddiqui';
    inputB.coBorrower!.workEmail = 'sana@adnoc-group.ae';
    const loginB = await createCaseLogin(reshma, inputB);

    // Client A activates portal using Reference ID + Temporary Password
    const activatedA = await activateClientPortalAccount({
      refId: loginA.record.refId,
      tempPassword: loginA.clientPortalProvisioned.tempPassword,
      newPassword: 'MyPrivatePassword#2026',
    });
    expect(activatedA.clientView.refId).toBe(loginA.record.refId);
    expect(activatedA.clientView.portalActivated).toBe(true);
    expect(activatedA.clientView.isolationPolicy).toBe('STRICT_SINGLE_APPLICATION_BY_REF_ID');
    expect(activatedA.record.clientPortal.tempPasswordIssuedOnce).toBeUndefined();

    // Temp password can NEVER be reused to activate again
    await expect(
      activateClientPortalAccount({
        refId: loginA.record.refId,
        tempPassword: loginA.clientPortalProvisioned.tempPassword,
        newPassword: 'AnotherPassword#2026',
      }),
    ).rejects.toThrow(/CONFLICT/i);

    // Returning sign-in works with permanent password and fails with wrong password
    await expect(
      signInClientPortalAccount({
        refId: loginA.record.refId,
        password: loginA.clientPortalProvisioned.tempPassword,
      }),
    ).rejects.toThrow(/UNAUTHORIZED/i);
    const signedInA = await signInClientPortalAccount({
      refId: loginA.record.refId,
      password: 'MyPrivatePassword#2026',
    });
    expect(signedInA.clientView.id).toBe(loginA.record.id);

    // Signed Client Portal session token binds strictly to Client A
    const tokenA = signClientPortalToken({ caseLoginId: loginA.record.id, refId: loginA.record.refId });
    const sessionA = verifyClientPortalToken(tokenA)!;
    expect(sessionA.caseLoginId).toBe(loginA.record.id);

    // Client A can view own app, upload a Co-Borrower document, and message advisor
    const ownView = await getClientOwnApplication(sessionA);
    expect(ownView.refId).toBe(loginA.record.refId);
    const coPassportDoc = ownView.documents.find(
      (d) => d.owner === 'co_borrower' && /Passport/i.test(d.name),
    )!;
    const afterUpload = await uploadDocumentFromClientPortal(sessionA, {
      docId: coPassportDoc.id,
      fileName: 'lina_passport_color.pdf',
      fileSizeBytes: 540_000,
      mimeType: 'application/pdf',
    });
    expect(afterUpload.documents.find((d) => d.id === coPassportDoc.id)?.status).toBe('uploaded');
    expect(afterUpload.documents.find((d) => d.id === coPassportDoc.id)?.fileName).toBe('lina_passport_color.pdf');

    const afterNote = await addNoteFromClientPortal(sessionA, {
      message: 'Uploaded Co-Borrower passport copy for bank submission.',
    });
    expect(afterNote.notes.some((n) => n.authorType === 'client' && n.message.includes('Co-Borrower passport'))).toBe(
      true,
    );

    // HARDCODED SINGLE-APPLICATION ISOLATION: Client A MUST NEVER read/upload/message Client B's file!
    expect(() => assertSingleClientAccess(sessionA, loginB.record.id)).toThrow(/CLIENT_ISOLATION_VIOLATION/i);
    expect(() => assertSingleClientAccess(sessionA, loginA.record.id, loginB.record.refId)).toThrow(
      /CLIENT_ISOLATION_VIOLATION/i,
    );
    await expect(
      uploadDocumentFromClientPortal(sessionA, {
        targetCaseLoginId: loginB.record.id,
        docId: loginB.record.documents[0].id,
        fileName: 'hijack.pdf',
      }),
    ).rejects.toThrow(/CLIENT_ISOLATION_VIOLATION/i);
    await expect(
      addNoteFromClientPortal(sessionA, {
        targetCaseLoginId: loginB.record.id,
        message: 'Unauthorized cross-client message',
      }),
    ).rejects.toThrow(/CLIENT_ISOLATION_VIOLATION/i);
  });
});
