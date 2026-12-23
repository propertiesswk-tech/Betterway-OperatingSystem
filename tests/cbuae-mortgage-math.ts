import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

import {
  SELF_EMPLOYED_INDUSTRY_MARGINS,
  calculateAssessedMonthlyIncome,
  calculateCbuaeEligibility,
  calculateMonthlyEmi,
  cbuaeMaxLtvPct,
  computeCreditCardDbrImpact,
  calcAdvisorTools,
  UAE_BANKS,
  createBankNameMasker,
  PROPOSAL_BANKS,
  DEFAULT_FEES,
  bankOptionDefaults,
  calculateProposal,
  PIPELINE_STAGES,
  buildApplicantChecklist,
  MAX_CO_APPLICANTS,
  validateCorporateAccountChannel,
  isValidUaeIban,
  generatePintAeXml,
  generateGoAmlXml,
  generateMohreWpsSif,
  calculateUaeEosbGratuity,
  DOCUMENT_STUDIO_TEMPLATES,
  BUILTIN_KYC_TEMPLATES,
  UAE_COMMUNITIES,
  EXCEL_SPECS,
  DEMO_MORTGAGE_SCENARIOS,
  resolveBankCodeAlias,
  normalizeLoanProfile,
  mergeEiborTenors,
  getDefaultLiveRatesSnapshot,
  resolveLiveBankMatrix,
  evaluateBanks,
  buildEligibilitySummary,
  loadLiveRatesHistory,
  saveLiveRatesHistory,
  registerLiveRatesPersistenceAdapter,
} from '../src/shared/mortgage'
import {
  buildMasterBankRatesTemplateWorkbook,
  parseBankRatesExcelBuffer,
} from '../src/shared/mortgage/bank-rate-sheet-excel'
import {
  ACADEMY_MODULES,
  ENCYCLOPEDIA_ARTICLES,
  JARGONS_DICTIONARY,
  MORTGAGE_FORMULAS,
  SALES_CLASS_LESSONS,
  OBJECTION_SIMULATOR_SCENARIOS,
  INTERACTIVE_DEAL_LABS,
  CAPSTONE_EXAM_QUESTIONS,
  MORTGAGE_ACADEMY_LIBRARY,
} from '../src/shared/academy'

const ROOT = path.resolve(import.meta.dirname, '..')

function collectFiles(relDir: string): string[] {
  const abs = path.join(ROOT, relDir)
  if (!fs.existsSync(abs)) return []
  const out: string[] = []
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) walk(full)
      else out.push(path.relative(ROOT, full).replace(/\\/g, '/'))
    }
  }
  walk(abs)
  return out
}

// ---------------------------------------------------------------------------
// 1. Self-Employed 2Y Audited Net Profit (>20% YoY decline)
// ---------------------------------------------------------------------------
{
  const declined = calculateAssessedMonthlyIncome({
    residency: 'expat_resident',
    borrowerProfile: 'self_employed_full',
    monthlyIncomeAed: 0,
    selfEmployedMethod: 'audited_net_profit',
    netProfitYear1Aed: 1_200_000,
    netProfitYear2Aed: 800_000, // 33.3% YoY decline (>20% threshold)
    companySharePct: 100,
  })
  // Must use lower recent year (800,000 / 12 = 66,667), NOT 2Y average (1,000,000 / 12 = 83,333)
  assert.equal(
    declined.assessedMonthlyIncomeAed,
    Math.round(800_000 / 12),
    'Audited Net Profit with >20% YoY decline must use lower recent year (not 2Y average)',
  )
  assert.ok(
    declined.policyWarnings.some((w) => /declined|20%/i.test(w)),
    'Audited Net Profit >20% decline must emit a policy warning',
  )

  // Contrast: <=20% YoY decline uses 2Y average
  const stable = calculateAssessedMonthlyIncome({
    residency: 'expat_resident',
    borrowerProfile: 'self_employed_full',
    monthlyIncomeAed: 0,
    selfEmployedMethod: 'audited_net_profit',
    netProfitYear1Aed: 1_000_000,
    netProfitYear2Aed: 900_000, // 10% YoY decline (<=20%)
    companySharePct: 100,
  })
  assert.equal(
    stable.assessedMonthlyIncomeAed,
    Math.round(950_000 / 12),
    'Audited Net Profit with <=20% decline must use 2Y average',
  )
}

// ---------------------------------------------------------------------------
// 2. Self-Employed 12M CTO & 9 UAE Industry Margin Benchmarks
// ---------------------------------------------------------------------------
{
  assert.equal(SELF_EMPLOYED_INDUSTRY_MARGINS.length, 9, 'Must define all 9 UAE industry margin benchmarks')
  const byKey = new Map(SELF_EMPLOYED_INDUSTRY_MARGINS.map((b) => [b.key, b.defaultMarginPct]))
  assert.equal(byKey.get('trading'), 10, 'Trading margin must be 10%')
  assert.equal(byKey.get('contracting'), 10, 'Contracting margin must be 10%')
  assert.equal(byKey.get('retail_fb'), 12, 'Retail/F&B margin must be 12%')
  assert.equal(byKey.get('manufacturing'), 12, 'Manufacturing margin must be 12%')
  assert.equal(byKey.get('real_estate'), 12, 'Real estate margin must be 12%')
  assert.equal(byKey.get('consulting'), 15, 'Consulting margin must be 15%')
  assert.equal(byKey.get('tech_saas'), 18, 'Tech/SaaS margin must be 18%')
  assert.equal(byKey.get('healthcare'), 20, 'Healthcare margin must be 20%')
  assert.ok(byKey.has('custom'), 'Custom margin override key must exist')

  // Director salary MUST NOT be double-counted on 12M CTO method
  const ctoWithoutDirSalary = calculateAssessedMonthlyIncome({
    residency: 'expat_resident',
    borrowerProfile: 'self_employed_full',
    monthlyIncomeAed: 0,
    selfEmployedMethod: 'turnover_12m',
    annualCompanyTurnover12mAed: 6_000_000,
    industryKey: 'trading', // 10% margin -> 600,000/yr -> 50,000/mo at 100% share
    companySharePct: 100,
    directorSalaryMonthlyAed: 0,
  })
  const ctoWithDirSalary = calculateAssessedMonthlyIncome({
    residency: 'expat_resident',
    borrowerProfile: 'self_employed_full',
    monthlyIncomeAed: 0,
    selfEmployedMethod: 'turnover_12m',
    annualCompanyTurnover12mAed: 6_000_000,
    industryKey: 'trading',
    companySharePct: 100,
    directorSalaryMonthlyAed: 25_000,
  })
  assert.equal(ctoWithoutDirSalary.assessedMonthlyIncomeAed, 50_000)
  assert.equal(
    ctoWithDirSalary.assessedMonthlyIncomeAed,
    ctoWithoutDirSalary.assessedMonthlyIncomeAed,
    'Director salary must NOT be double-counted under 12M CTO method',
  )
}

// ---------------------------------------------------------------------------
// 3. Non-Resident: 15% Foreign Tax/FX Haircut & 60% Ready / 50% Off-Plan LTV
// ---------------------------------------------------------------------------
{
  const nrIncome = calculateAssessedMonthlyIncome({
    residency: 'non_resident',
    borrowerProfile: 'non_resident_salaried',
    monthlyIncomeAed: 50_000,
  })
  assert.equal(nrIncome.assessedMonthlyIncomeAed, 42_500, 'Non-resident must default to 15% foreign tax/FX haircut')

  const nrReady = calculateCbuaeEligibility({
    propertyPriceAed: 3_000_000,
    monthlyIncomeAed: 80_000,
    existingEmisAed: 0,
    creditCardLimitsAed: 0,
    residency: 'non_resident',
    borrowerProfile: 'non_resident_salaried',
    ageYears: 38,
    isFirstHome: true,
    isOffPlan: false,
  })
  assert.equal(nrReady.maxLtvPct, 60, 'Non-resident ready property LTV must be capped at 60%')

  const nrOffPlan = calculateCbuaeEligibility({
    propertyPriceAed: 3_000_000,
    monthlyIncomeAed: 80_000,
    existingEmisAed: 0,
    creditCardLimitsAed: 0,
    residency: 'non_resident',
    borrowerProfile: 'non_resident_salaried',
    ageYears: 38,
    isFirstHome: true,
    isOffPlan: true,
  })
  assert.equal(nrOffPlan.maxLtvPct, 50, 'Non-resident off-plan LTV must be capped at 50%')
}

// ---------------------------------------------------------------------------
// 4. LTV Cliff at AED 5M (Expat 80% -> 70%, UAE National 85% -> 75%)
// ---------------------------------------------------------------------------
{
  const expatAt5M = calculateCbuaeEligibility({
    propertyPriceAed: 5_000_000,
    monthlyIncomeAed: 120_000,
    existingEmisAed: 0,
    creditCardLimitsAed: 0,
    residency: 'expat_resident',
    borrowerProfile: 'salaried',
    ageYears: 35,
    isFirstHome: true,
  })
  const expatOver5M = calculateCbuaeEligibility({
    propertyPriceAed: 5_000_001,
    monthlyIncomeAed: 120_000,
    existingEmisAed: 0,
    creditCardLimitsAed: 0,
    residency: 'expat_resident',
    borrowerProfile: 'salaried',
    ageYears: 35,
    isFirstHome: true,
  })
  assert.equal(expatAt5M.maxLtvPct, 80, 'Expat ready first home <= AED 5M must get 80% LTV')
  assert.equal(expatOver5M.maxLtvPct, 70, 'Expat ready first home > AED 5M must drop to 70% LTV')

  const uaeAt5M = calculateCbuaeEligibility({
    propertyPriceAed: 5_000_000,
    monthlyIncomeAed: 120_000,
    existingEmisAed: 0,
    creditCardLimitsAed: 0,
    residency: 'uae_national',
    borrowerProfile: 'salaried',
    ageYears: 35,
    isFirstHome: true,
  })
  const uaeOver5M = calculateCbuaeEligibility({
    propertyPriceAed: 5_000_001,
    monthlyIncomeAed: 120_000,
    existingEmisAed: 0,
    creditCardLimitsAed: 0,
    residency: 'uae_national',
    borrowerProfile: 'salaried',
    ageYears: 35,
    isFirstHome: true,
  })
  assert.equal(uaeAt5M.maxLtvPct, 85, 'UAE National ready first home <= AED 5M must get 85% LTV')
  assert.equal(uaeOver5M.maxLtvPct, 75, 'UAE National ready first home > AED 5M must drop to 75% LTV')

  // Cross-check eligibility.ts cbuaeMaxLtvPct matches
  assert.equal(cbuaeMaxLtvPct({ residency: 'expat_resident', propertyValueAed: 5_000_000, firstProperty: true, offPlan: false }), 80)
  assert.equal(cbuaeMaxLtvPct({ residency: 'expat_resident', propertyValueAed: 5_000_001, firstProperty: true, offPlan: false }), 70)
  assert.equal(cbuaeMaxLtvPct({ residency: 'uae_national', propertyValueAed: 5_000_000, firstProperty: true, offPlan: false }), 85)
  assert.equal(cbuaeMaxLtvPct({ residency: 'uae_national', propertyValueAed: 5_000_001, firstProperty: true, offPlan: false }), 75)
}

// ---------------------------------------------------------------------------
// 5. DBR 50%, 5% Credit Card Factor, +2.00% Stress Rate, Card Optimizer
// ---------------------------------------------------------------------------
{
  const elig = calculateCbuaeEligibility({
    propertyPriceAed: 2_000_000,
    monthlyIncomeAed: 40_000, // 50% DBR cap = 20,000/mo
    existingEmisAed: 2_000,
    creditCardLimitsAed: 100_000, // 5% = 5,000/mo
    residency: 'expat_resident',
    borrowerProfile: 'salaried',
    ageYears: 35,
    isFirstHome: true,
    interestRatePct: 4.25,
  })
  assert.equal(elig.stressRatePct, 6.25, 'Stress rate must be offeredRate + 2.00%')
  assert.equal(elig.cardMonthlyLiabilityAed, 5_000, 'Credit card DBR liability must be 5% of total limits')
  assert.equal(elig.maxAllowedTotalDebtAed, 20_000, 'Max monthly DBR must be 50% of assessed monthly income')
  assert.equal(elig.availableMortgageEmiAed, 13_000, 'Available EMI = 20,000 - 2,000 - 5,000 = 13,000')
  assert.equal(
    elig.monthlyEmiAtStressAed,
    calculateMonthlyEmi(elig.eligibleLoanAed, 6.25, elig.maxTenureYears),
    'Stressed EMI must use offeredRate + 2.00%',
  )

  const ccImpact = computeCreditCardDbrImpact([{ bank: 'ENBD', oldLimitAed: 100_000, newLimitAed: 0 }])
  assert.equal(ccImpact.limitReduced, 100_000)
  assert.equal(ccImpact.monthlyDbrFreedAed, 5_000, 'Reducing AED 100,000 card limit must free AED 5,000/mo DBR')
  assert.ok(ccImpact.extraMortgageCapacityAed > 700_000, 'Freed AED 5,000/mo DBR must unlock > AED 700k extra principal')
}

// ---------------------------------------------------------------------------
// 6. 3-Bank Proposal Sheet (fixed -> revert, custom fees, blind-bank toggle)
// ---------------------------------------------------------------------------
{
  const propValue = 3_000_000
  const opt1 = bankOptionDefaults('ENBD', 'STL', 80, 300)
  const opt2 = bankOptionDefaults('FAB', 'STL', 80, 300)
  const opt3 = bankOptionDefaults('ADIB', 'STL', 80, 300)
  const proposal = calculateProposal({
    propertyValueAed: propValue,
    residency: 'UAE Resident (Expat)',
    employment: 'Salaried',
    transactionType: 'Resale',
    firstProperty: true,
    fees: {
      ...DEFAULT_FEES,
      customFees: [
        { id: 'noc-fee', label: 'Developer NOC Fee', mode: 'fixed', value: 5_000, addVat: true },
      ],
    },
    partPaymentAed: 0,
    partPaymentMonth: 0,
    otherLoanEmiAed: 0,
    options: [opt1, opt2, opt3],
  })

  assert.equal(proposal.ready, true, `3-bank proposal should be ready, got problems: ${proposal.problems.join('; ')}`)
  assert.equal(proposal.ltvCapPct, 80)
  assert.equal(proposal.outcomes.length, 3)
  assert.ok(proposal.lowestIndex >= 0 && proposal.lowestIndex < 3)

  for (const outcome of proposal.outcomes) {
    assert.ok(outcome && outcome.ok, 'All 3 bank options must compute cleanly')
    assert.ok(outcome.result.afterFixed !== null, 'Fixed-rate option must transition to revert rate')
    assert.equal(
      outcome.result.afterFixed!.month,
      outcome.result.input.fixedMonths + 1,
      'Revert transition must start immediately after fixed period',
    )
    const customLine = outcome.result.costLines.find((c) => c.label.includes('Developer NOC Fee'))
    assert.ok(customLine, 'Custom fee line must be included in proposal costLines')
    assert.equal(customLine!.amountAed, 5_250, 'AED 5,000 custom fee + 5% VAT must equal AED 5,250')
  }

  // Blind-bank masker
  const mask = createBankNameMasker()
  const masked = mask('Compare Emirates NBD vs First Abu Dhabi Bank vs Abu Dhabi Islamic Bank')
  assert.ok(masked.includes('Bank A') && masked.includes('Bank B') && masked.includes('Bank C'))
  assert.ok(!/Emirates NBD|First Abu Dhabi|Abu Dhabi Islamic/i.test(masked), 'Blind-bank masker must redact real bank names')
}

// ---------------------------------------------------------------------------
// 7. Pre-VAT Bank DSA Commission Split (calcAdvisorTools)
// ---------------------------------------------------------------------------
{
  const split = calcAdvisorTools({
    propertyPriceAed: 3_000_000,
    loanAmountAed: 2_400_000,
    ageYears: 35,
    employment: 'Salaried',
    isUaeNational: false,
    bankDsaPct: 0.85,
    advisorSplitPct: 40,
    thirdPartySplitPct: 20,
  })
  assert.equal(split.grossBankDsaAed, Math.round((2_400_000 * 0.85) / 100))
  assert.equal(split.ftaVat5PctAed, Math.round(split.grossBankDsaAed * 0.05))
  assert.equal(split.totalBankInvoiceAed, split.grossBankDsaAed + split.ftaVat5PctAed)
  assert.ok(split.advisorPayoutAed + split.thirdPartyPayoutAed <= split.grossBankDsaAed)
  assert.ok(split.houseNetAed >= 0)
  assert.equal(split.goldenVisaEligible, true)

  // Over-allocated splits (70% + 50% = 120%) must clamp so payouts never exceed 100% gross and houseNetAed >= 0
  const clamped = calcAdvisorTools({
    propertyPriceAed: 2_000_000,
    loanAmountAed: 1_500_000,
    ageYears: 40,
    employment: 'Self-Employed',
    isUaeNational: false,
    bankDsaPct: 1.0,
    advisorSplitPct: 70,
    thirdPartySplitPct: 50,
  })
  assert.equal(clamped.grossBankDsaAed, 15_000)
  assert.equal(clamped.advisorPayoutAed, 10_500)
  assert.equal(clamped.thirdPartyPayoutAed, 4_500)
  assert.equal(clamped.houseNetAed, 0)
}

// ---------------------------------------------------------------------------
// 8. Statutory Compliance (IBAN MOD-97, Corporate Channel, PINT AE, goAML, WPS, EOSB)
// ---------------------------------------------------------------------------
{
  const validUaeIban = 'AE070331234567890123456'
  const invalidChecksumIban = 'AE080331234567890123456'
  assert.equal(isValidUaeIban(validUaeIban), true, 'Valid 23-char UAE IBAN must pass MOD-97')
  assert.equal(isValidUaeIban(invalidChecksumIban), false, 'Invalid MOD-97 UAE IBAN must fail')

  assert.equal(
    validateCorporateAccountChannel({
      payeeAccountType: 'CORPORATE',
      destinationIban: validUaeIban,
      ornVerified: true,
      bankLetterVerified: true,
      strictIbanChecksum: true,
    }),
    true,
  )

  assert.throws(
    () =>
      validateCorporateAccountChannel({
        payeeAccountType: 'PERSONAL',
        destinationIban: validUaeIban,
        ornVerified: true,
        bankLetterVerified: true,
      }),
    /CORPORATE_ACCOUNT_REQUIRED/,
    'Personal bank accounts must be rejected',
  )

  assert.throws(
    () =>
      validateCorporateAccountChannel({
        payeeAccountType: 'CORPORATE',
        destinationIban: validUaeIban,
        channelNote: 'Paid via cash in hand',
        ornVerified: true,
        bankLetterVerified: true,
      }),
    /CORPORATE_ACCOUNT_REQUIRED/,
    'Forbidden payment channels must be rejected',
  )

  assert.throws(
    () =>
      validateCorporateAccountChannel({
        payeeAccountType: 'CORPORATE',
        destinationIban: invalidChecksumIban,
        ornVerified: true,
        bankLetterVerified: true,
        strictIbanChecksum: true,
      }),
    /CORPORATE_ACCOUNT_REQUIRED/,
    'Invalid IBAN MOD-97 checksum must be rejected when strictIbanChecksum is true',
  )

  const pintXml = generatePintAeXml({
    invoiceNo: 'BW-INV-2026-001',
    issueDate: '2026-12-15',
    sellerName: 'Betterway Mortgage Broker L.L.C',
    sellerTrn: '100456789000003',
    buyerName: 'Emirates NBD Bank PJSC',
    subtotalAed: 20_000,
    vatAmountAed: 1_000,
    totalAed: 21_000,
  })
  assert.ok(pintXml.includes('urn:peppol:pint:billing-1@ae-1'), 'PINT AE XML must include UAE customization ID')
  assert.ok(pintXml.includes('<cbc:InvoiceTypeCode>380</cbc:InvoiceTypeCode>'))

  const goAmlXml = generateGoAmlXml({
    reportId: 'BW-STR-2026-01',
    subjectName: 'Test Subject',
    reason: 'Unexplained third-party cash deposit',
  })
  assert.ok(goAmlXml.includes('<report_code>STR</report_code>') && goAmlXml.includes('BW-STR-2026-01'))

  const wpsSif = generateMohreWpsSif('MOL123456', '2026-12', [
    { molId: '10000000000001', routingCode: '302620122', iban: validUaeIban, fixedAed: 15_000, variableAed: 2_500 },
  ], '302620122')
  const sifLines = wpsSif.split('\n')
  assert.equal(sifLines.length, 2)
  assert.ok(sifLines[0].startsWith('EDR,10000000000001,'), 'WPS SIF must contain EDR employee line')
  assert.ok(sifLines[1].startsWith('SCR,MOL123456,302620122,') && sifLines[1].includes(',17500.00,AED,'), 'WPS SIF must contain SCR summary line')

  // UAE EOSB Gratuity: 0 (<1 yr), 21 days/yr first 5 yrs, 30 days/yr thereafter, capped at 24 months
  assert.equal(calculateUaeEosbGratuity(15_000, 0.5), 0, 'EOSB under 1 year must be 0')
  assert.equal(calculateUaeEosbGratuity(15_000, 5), Math.round(5 * 21 * (15_000 / 30)), '5 years = 21 days/yr')
  assert.equal(
    calculateUaeEosbGratuity(15_000, 8),
    Math.round((5 * 21 + 3 * 30) * (15_000 / 30)),
    '8 years = 5*21 + 3*30 days',
  )
  assert.equal(calculateUaeEosbGratuity(15_000, 30), 15_000 * 24, 'EOSB must cap at 24 months basic salary')
}

// ---------------------------------------------------------------------------
// 9. Domain Counts, Dual-Applicant Checklist, Live Rates, Sheet Parser & Academy
// ---------------------------------------------------------------------------
{
  assert.equal(UAE_BANKS.length, 24, 'Must contain exactly 24 UAE partner banks')
  assert.equal(PROPOSAL_BANKS.length, 12, 'Must contain exactly 12 proposal banks')
  assert.equal(UAE_COMMUNITIES.length, 60, 'Must contain exactly 60 UAE communities')
  assert.equal(PIPELINE_STAGES.length, 12, 'Must contain exactly 12 pipeline stages')
  assert.equal(PIPELINE_STAGES[0].code, '01_ENQUIRY')
  assert.equal(PIPELINE_STAGES[11].code, '12_CLIENT_CARE')
  assert.equal(BUILTIN_KYC_TEMPLATES.length, 2, 'Must contain 2 built-in KYC templates')
  assert.equal(DOCUMENT_STUDIO_TEMPLATES.length, 40, 'Must contain 40 total Letters & Templates + KYC templates')
  assert.equal(DEMO_MORTGAGE_SCENARIOS.length, 16, 'Must contain exactly 16 niche demo scenarios')
  assert.ok(EXCEL_SPECS.length >= 1, 'EXCEL_SPECS must be populated')

  // Co-applicants: each one needs the same documents as the main applicant; property documents once
  const single = buildApplicantChecklist('salaried')
  assert.ok(single.every((d) => d.owner === 'main_applicant' || d.owner === 'property'))
  const three = buildApplicantChecklist('self_employed_full', 3)
  const docsOf = (owner: string) => three.filter((d) => d.owner === owner).map((d) => d.name)
  const mainDocs = docsOf('main_applicant')
  assert.ok(mainDocs.includes('Trade License (Min 2 Years), MOA & Share Certificate'))
  for (const owner of ['co_borrower', 'co_borrower_2', 'co_borrower_3']) assert.deepEqual(docsOf(owner), mainDocs, `${owner} must match the main applicant`)
  assert.equal(docsOf('co_borrower_4').length, 0)
  assert.equal(three.filter((d) => d.owner === 'property').length, single.filter((d) => d.owner === 'property').length)
  const capped = buildApplicantChecklist('salaried', 99)
  const cappedMain = capped.filter((d) => d.owner === 'main_applicant').length
  assert.equal(capped.filter((d) => d.owner.startsWith('co_borrower')).length, MAX_CO_APPLICANTS * cappedMain, 'Co-applicants are capped')

  // Live rates & bank rate sheet pure helpers + decoupled persistence adapter
  const snap = getDefaultLiveRatesSnapshot()
  const merged = mergeEiborTenors(snap.eibor, { threeMonth: 3.75 })
  assert.equal(merged.threeMonth, 3.75)
  assert.equal(merged.overnight, snap.eibor.overnight, 'Partial EIBOR merge must retain untouched tenors')
  assert.equal(resolveLiveBankMatrix(snap.bankOverrides, snap.eibor).length, 12)
  assert.equal(resolveBankCodeAlias('Emirates NBD'), 'ENBD')
  assert.equal(normalizeLoanProfile('Salary Transfer'), 'STL')

  // Verify pluggable persistence adapter works with zero Supabase/Next.js coupling
  const savedHistory: typeof snap[] = []
  registerLiveRatesPersistenceAdapter({
    loadHistory: async () => (savedHistory.length ? savedHistory : null),
    saveHistory: async (h) => {
      savedHistory.splice(0, savedHistory.length, ...h)
      return true
    },
  })
  const customSnap = { ...snap, version: snap.version + 1, snapshotId: 'SNAP-TEST-2' }
  assert.equal(await saveLiveRatesHistory([customSnap]), true)
  const loadedHistory = await loadLiveRatesHistory()
  assert.equal(loadedHistory[0].snapshotId, 'SNAP-TEST-2')
  registerLiveRatesPersistenceAdapter(null)

  // Verify 12-bank eligibility matrix evaluation
  const eligInput = {
    propertyValueAed: 2_500_000,
    residency: 'expat_resident' as const,
    employment: 'salaried' as const,
    monthlyIncomeAed: 45_000,
    existingEmisAed: 1_500,
    creditCardLimitsAed: 40_000,
    ageYears: 36,
    firstProperty: true,
    offPlan: false,
    preference: 'all' as const,
    tenureYears: 25,
    loanProfile: 'STL' as const,
  }
  const bankRows = evaluateBanks(eligInput)
  assert.equal(bankRows.length, 12, 'evaluateBanks must evaluate all 12 proposal banks')
  const eligSummary = buildEligibilitySummary(eligInput, bankRows)
  assert.ok(eligSummary.benchmarkBank !== null, 'Eligible salaried expat must match a benchmark bank')
  assert.equal(eligSummary.overallStatus, 'Eligible')

  // Server-only ExcelJS workbook round-trip test (imported directly, NOT from isomorphic barrel)
  const resolvedMatrix = resolveLiveBankMatrix(snap.bankOverrides, snap.eibor)
  const xlsxBuf = await buildMasterBankRatesTemplateWorkbook(resolvedMatrix, snap.eibor)
  assert.ok(Buffer.isBuffer(xlsxBuf) && xlsxBuf.byteLength > 2_000, 'Generated .xlsx workbook must be a non-empty Buffer')
  const roundTripped = await parseBankRatesExcelBuffer(xlsxBuf)
  assert.equal(roundTripped.warnings.length, 0, `Round-trip Excel parse should have 0 warnings, got: ${roundTripped.warnings.join('; ')}`)
  assert.ok(roundTripped.rowsProcessed >= 30, `Expected >=30 bank×profile rows in round-trip workbook, got ${roundTripped.rowsProcessed}`)
  const roundTripBankCodes = new Set(roundTripped.overrides.map((o) => o.bankCode))
  for (const bank of resolvedMatrix) {
    assert.ok(roundTripBankCodes.has(bank.code), `Round-trip Excel parse missing bank ${bank.code}`)
  }
  const enbdStlExpected = resolvedMatrix.find((b) => b.code === 'ENBD')?.profiles.STL?.fixedRatePct
  const enbdStlParsed = roundTripped.overrides.find((o) => o.bankCode === 'ENBD' && o.profile === 'STL')?.fixedRatePct
  assert.equal(enbdStlParsed, enbdStlExpected, 'ENBD STL fixed rate must round-trip cleanly through Excel')
  assert.equal(roundTripped.eiborPatch?.asOfDate, snap.eibor.asOfDate, 'EIBOR asOfDate must round-trip through Excel')
  assert.equal(roundTripped.eiborPatch?.threeMonth, snap.eibor.threeMonth, '3M EIBOR must round-trip through Excel')

  // Academy library integrity
  assert.ok(ACADEMY_MODULES.length >= 6, 'ACADEMY_MODULES must be ported')
  assert.ok(ENCYCLOPEDIA_ARTICLES.length >= 5, 'ENCYCLOPEDIA_ARTICLES must be ported')
  assert.ok(JARGONS_DICTIONARY.length >= 20, 'JARGONS_DICTIONARY must be ported')
  assert.ok(MORTGAGE_FORMULAS.length >= 8, 'MORTGAGE_FORMULAS must be ported')
  assert.ok(SALES_CLASS_LESSONS.length >= 5, 'SALES_CLASS_LESSONS must be ported')
  assert.ok(OBJECTION_SIMULATOR_SCENARIOS.length >= 4, 'OBJECTION_SIMULATOR_SCENARIOS must be ported')
  assert.ok(INTERACTIVE_DEAL_LABS.length >= 3, 'INTERACTIVE_DEAL_LABS must be ported')
  assert.ok(CAPSTONE_EXAM_QUESTIONS.length >= 5, 'CAPSTONE_EXAM_QUESTIONS must be ported')
  assert.ok(MORTGAGE_ACADEMY_LIBRARY && typeof MORTGAGE_ACADEMY_LIBRARY === 'object')
}

// ---------------------------------------------------------------------------
// 10. Zero Next.js / Supabase Coupling & Isomorphic Barrel Node-Only Import Guard
// ---------------------------------------------------------------------------
{
  const sharedFiles = [
    ...collectFiles('src/shared/mortgage'),
    ...collectFiles('src/shared/academy'),
  ].filter((f) => f.endsWith('.ts') || f.endsWith('.tsx'))

  assert.ok(sharedFiles.length >= 21, `Expected >=21 shared TS files, found ${sharedFiles.length}`)

  for (const rel of sharedFiles) {
    const content = fs.readFileSync(path.join(ROOT, rel), 'utf8')
    assert.ok(!/from\s+['"]next\//.test(content), `Forbidden Next.js import found in ${rel}`)
    assert.ok(!/from\s+['"]@supabase\//.test(content), `Forbidden Supabase import found in ${rel}`)
    assert.ok(!/from\s+['"]@\/lib\//.test(content), `Legacy Next.js @/lib/* import found in ${rel}`)
  }

  // Walk every file reachable from the isomorphic barrels (`src/shared/mortgage/index.ts` & `src/shared/academy/index.ts`)
  const collectReachable = (entryRel: string): string[] => {
    const visited = new Set<string>()
    const queue = [entryRel]
    while (queue.length > 0) {
      const cur = queue.shift()!
      if (visited.has(cur)) continue
      visited.add(cur)
      if (!cur.endsWith('.ts') && !cur.endsWith('.tsx')) continue
      const text = fs.readFileSync(path.join(ROOT, cur), 'utf8')
      const dir = path.dirname(cur)
      for (const m of text.matchAll(/(?:import|export)\s+(?:[\s\S]*?\s+from\s+)?['"](\.[^'"]+)['"]/g)) {
        const spec = m[1]
        const base = path.posix.normalize(path.posix.join(dir.replace(/\\/g, '/'), spec))
        const candidates = [base, `${base}.ts`, `${base}.tsx`, `${base}.json`, `${base}/index.ts`]
        const found = candidates.find((c) => fs.existsSync(path.join(ROOT, c)) && fs.statSync(path.join(ROOT, c)).isFile())
        if (found) queue.push(found)
      }
    }
    return [...visited]
  }

  const mortgageBarrelFiles = collectReachable('src/shared/mortgage/index.ts')
  const academyBarrelFiles = collectReachable('src/shared/academy/index.ts')
  const isomorphicFiles = [...new Set([...mortgageBarrelFiles, ...academyBarrelFiles])].filter(
    (f) => f.endsWith('.ts') || f.endsWith('.tsx'),
  )

  assert.ok(
    !mortgageBarrelFiles.includes('src/shared/mortgage/bank-rate-sheet-excel.ts'),
    'Server-only bank-rate-sheet-excel.ts MUST NOT be re-exported by src/shared/mortgage/index.ts',
  )
  assert.ok(mortgageBarrelFiles.length >= 18, `Expected >=18 files reachable from mortgage barrel, found ${mortgageBarrelFiles.length}`)

  const NODE_ONLY_IMPORT_RE =
    /(?:from\s+|import\s*\(\s*|require\s*\(\s*)['"](?:exceljs|node:[^'"]+|fs|path|stream|zlib|crypto|http|https|os|child_process)['"]/
  for (const rel of isomorphicFiles) {
    const content = fs.readFileSync(path.join(ROOT, rel), 'utf8')
    assert.ok(!NODE_ONLY_IMPORT_RE.test(content), `Forbidden Node-only import found in isomorphic barrel file ${rel}`)
    assert.ok(!/\bBuffer\b/.test(content), `Forbidden unguarded Buffer reference found in isomorphic barrel file ${rel}`)
  }
}

console.log('PASS: Task 2 cbuae-mortgage-math verified (2026 CBUAE rules, 24 banks, 12 proposal banks, 60 communities, 40 templates, 16 scenarios, statutory XML/WPS/EOSB, Academy, zero Next.js imports).')
