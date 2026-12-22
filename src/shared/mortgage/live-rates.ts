import { EIBOR_SNAPSHOT, UAE_BANKS } from './banks';
import { PROPOSAL_BANKS, type BankProfileTerms, type LoanProfile, type ProposalBank } from './proposal-rates';
import { AED_FX_RATES } from './uae-calculators';

export const CBUAE_LIVE_RULES_2026 = {
  regulator: 'Central Bank of the UAE (CBUAE)',
  maxDbrPct: 50,
  creditCardLimitMonthlyPct: 5,
  stressTestBufferPct: 2,
  maxTenureYears: 25,
  maxAgeSalaried: 65,
  maxAgeSelfEmployed: 70,
  earlySettlementCapPct: 1,
  earlySettlementCapAed: 10000,
  dldTransferFeePct: 4,
  dldAdminFeeAed: 580,
  mortgageRegistrationPct: 0.25,
  mortgageRegistrationAdminAed: 290,
  ltvCaps: {
    uaeNationalFirstHomeUpTo5M: 85,
    uaeNationalFirstHomeAbove5M: 75,
    uaeNationalSecondOrInvestment: 65,
    expatFirstHomeUpTo5M: 80,
    expatFirstHomeAbove5M: 70,
    expatSecondOrInvestment: 60,
    offPlanAllNationalities: 50,
    nonResidentMax: 60,
  },
} as const;

export interface LiveEiborTenors {
  asOfDate: string;
  valueDate?: string;
  baseRatePct: number;
  overnight: number;
  oneWeek?: number;
  oneMonth: number;
  threeMonth: number;
  sixMonth: number;
  oneYear: number;
  source?: string;
  fetchedAtIso?: string;
}

export interface BankRateOverride {
  bankCode: string;
  profile: LoanProfile;
  fixedRatePct?: number;
  fixedMonths?: number;
  followOnMarginPct?: number;
  followOnEiborMonths?: number;
  floorRatePct?: number;
  processingFeePct?: number;
  processingFeeMinAed?: number;
  processingText?: string;
  valuationFeeAed?: number;
  valuationText?: string;
  lifeInsurancePaPct?: number;
  lifeInsuranceText?: string;
  propertyInsurancePaPct?: number;
  propertyInsuranceText?: string;
  propertyInsuranceFreeMonths?: number;
  partialPaymentText?: string;
  earlySettlementText?: string;
  locationsText?: string;
  rateTermsText?: string;
  followOnText?: string;
  minSalaryAed?: number;
  maxLtvPct?: number;
  effectiveDate?: string;
  circularRef?: string;
  note?: string;
}

export interface PendingRateDraft {
  id: string;
  createdAtIso: string;
  submittedBy: string;
  sourceLabel: string;
  rawExcerpt?: string;
  changes: BankRateOverride[];
  eiborPatch?: Partial<LiveEiborTenors>;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  reviewedBy?: string;
  reviewedAtIso?: string;
}

export interface RatesAutoSyncConfig {
  googleSheetCsvUrl?: string;
  eiborProviderLabel?: string;
  lastAutoSyncIso?: string;
  lastAutoSyncStatus?: string;
  lastEiborLiveSyncIso?: string;
  lastSheetSyncIso?: string;
  dailyCronDubaiGst: string;
}

export interface LiveRatesSnapshot {
  snapshotId: string;
  version: number;
  effectiveFromIso: string;
  updatedBy: string;
  source: string;
  eibor: LiveEiborTenors;
  fxPerAed: Record<'USD' | 'EUR' | 'GBP' | 'SAR' | 'INR', number>;
  bankOverrides: BankRateOverride[];
  note?: string;
}

export interface LiveBankProfileTerms extends BankProfileTerms {
  floorRatePct?: number | null;
  liveEiborTenorPct: number;
  liveFollowOnRatePct: number | null;
  minSalaryAed?: number | null;
  maxLtvPct?: number | null;
  effectiveDate?: string | null;
  circularRef?: string | null;
}

export interface ResolvedLiveBank extends Omit<ProposalBank, 'profiles'> {
  profiles: Record<LoanProfile, LiveBankProfileTerms | null>;
  hasLiveOverride: boolean;
  lastCircularRef?: string | null;
  lastEffectiveDate?: string | null;
  /** Top-level STL headline fixed rate & dynamically EIBOR-indexed revert rate for quick consumption. */
  fixedRatePct?: number | null;
  revertMarginPct?: number | null;
  revertEiborMonths?: number;
  liveEiborTenorPct?: number;
  revertRate?: number | null;
  isCoreProposalBank?: boolean;
  maxLtvResident?: number;
}

export interface BankRateDiffItem {
  bankCode: string;
  bankName: string;
  profile: LoanProfile;
  field: string;
  oldValue: string;
  newValue: string;
}

/** Extra international banks from the "RATES ONLY" sheet of Updated_Bank_Rates_(1)_(1).xlsx. */
export const EXTRA_PANEL_BANK_RATES = [
  {
    code: 'SCB',
    name: 'Standard Chartered UAE',
    islamic: false,
    stlRate: '3.90% (2Y) / 4.10% (3Y) / 4.29% (5Y)',
    nstlRate: '3.90% (2Y) / 4.10% (3Y) / 4.29% (5Y)',
    seRate: '3.90% (2Y) / 4.10% (3Y) / 4.29% (5Y)',
    nrRate: 'Case by case',
    valuationText: 'AED 3,150/- inclusive of VAT',
    lifeInsuranceText: 'Bank policy',
    propertyInsuranceText: 'Bank policy',
    followOnMarginPct: 1.49,
    followOnEiborMonths: 3,
    source: 'Updated Bank Rates (RATES ONLY tab)',
  },
  {
    code: 'HSBC',
    name: 'HSBC UAE',
    islamic: false,
    stlRate: '3.90% (2Y) / 4.10% (3Y) / 4.29% (5Y)',
    nstlRate: '3.90% (2Y) / 4.10% (3Y) / 4.29% (5Y)',
    seRate: '3.90% (2Y) / 4.10% (3Y) / 4.29% (5Y)',
    nrRate: 'Premier International',
    valuationText: 'AED 3,150/- inclusive of VAT',
    lifeInsuranceText: 'Bank policy',
    propertyInsuranceText: 'Bank policy',
    followOnMarginPct: 1.09,
    followOnEiborMonths: 3,
    source: 'Updated Bank Rates (RATES ONLY tab)',
  },
] as const;

/** Picks the exact live EIBOR tenor matching a bank's reset frequency (1M, 3M, 6M, 1Y). */
export function pickLiveEiborTenorPct(months: number, eibor?: Partial<LiveEiborTenors>): number {
  const fallback = EIBOR_SNAPSHOT.latest;
  if (months === 1) return (eibor?.oneMonth != null && Number.isFinite(Number(eibor?.oneMonth)) && Number(eibor?.oneMonth) > 0) ? Number(eibor?.oneMonth) : fallback.oneMonth;
  if (months === 6) return (eibor?.sixMonth != null && Number.isFinite(Number(eibor?.sixMonth)) && Number(eibor?.sixMonth) > 0) ? Number(eibor?.sixMonth) : fallback.sixMonth;
  if (months === 12) return (eibor?.oneYear != null && Number.isFinite(Number(eibor?.oneYear)) && Number(eibor?.oneYear) > 0) ? Number(eibor?.oneYear) : fallback.oneYear;
  return (eibor?.threeMonth != null && Number.isFinite(Number(eibor?.threeMonth)) && Number(eibor?.threeMonth) > 0) ? Number(eibor?.threeMonth) : fallback.threeMonth;
}

/** Computes exact live follow-on / reversion interest rate = max(floor, margin + live EIBOR tenor). */
export function computeLiveFollowOnRate(
  marginPct: number | null | undefined,
  eiborMonths: number,
  eibor?: Partial<LiveEiborTenors>,
  floorRatePct?: number | null,
): number | null {
  if (marginPct == null || !Number.isFinite(marginPct)) return null;
  const bench = pickLiveEiborTenorPct(eiborMonths, eibor);
  const raw = marginPct + bench;
  const bounded = floorRatePct != null && Number.isFinite(floorRatePct) ? Math.max(floorRatePct, raw) : raw;
  return Math.round(bounded * 100) / 100;
}

export function getDefaultLiveRatesSnapshot(): LiveRatesSnapshot {
  const fxMap = Object.fromEntries(AED_FX_RATES.map((f) => [f.code, f.perAed])) as Record<
    'USD' | 'EUR' | 'GBP' | 'SAR' | 'INR',
    number
  >;
  return {
    snapshotId: 'SNAP-BASE-2026-12-07',
    version: 1,
    effectiveFromIso: '2026-12-07T08:15:20.000Z',
    updatedBy: 'Betterway Mortgage Broker L.L.C',
    source: 'Official CBUAE EIBOR (07 Dec 2026) + 14-Bank Master Rate Matrix',
    eibor: {
      asOfDate: EIBOR_SNAPSHOT.asOfDate,
      valueDate: EIBOR_SNAPSHOT.valueDate,
      baseRatePct: EIBOR_SNAPSHOT.baseRatePct,
      overnight: EIBOR_SNAPSHOT.latest.overnight,
      oneWeek: EIBOR_SNAPSHOT.latest.oneWeek,
      oneMonth: EIBOR_SNAPSHOT.latest.oneMonth,
      threeMonth: EIBOR_SNAPSHOT.latest.threeMonth,
      sixMonth: EIBOR_SNAPSHOT.latest.sixMonth,
      oneYear: EIBOR_SNAPSHOT.latest.oneYear,
      source: 'Central Bank of the UAE (centralbank.ae)',
    },
    fxPerAed: fxMap,
    bankOverrides: [],
    note: 'Baseline institutional snapshot. Every live sync appends a new immutable version without modifying existing deals or historical proposals.',
  };
}

/**
 * Merges the 12 core Proposal Banks with any newer immutable snapshot overrides across ALL conditions
 * (fixed rates, follow-on margins, EIBOR tenor, fees, insurances, settlement rules) and computes
 * each profile's exact live follow-on rate using today's synced EIBOR benchmark.
 */
export function resolveLiveBankMatrix(
  overrides: BankRateOverride[] = [],
  eibor?: Partial<LiveEiborTenors>,
): ResolvedLiveBank[] {
  const activeEibor = eibor ?? getDefaultLiveRatesSnapshot().eibor;

  return PROPOSAL_BANKS.map((bank) => {
    const bankOvs = overrides.filter((o) => o.bankCode.toUpperCase() === bank.code.toUpperCase());
    let valuationFeeAed = bank.valuationFeeAed;
    let valuationText = bank.valuationText;
    let lifeInsurancePaPct = bank.lifeInsurancePaPct;
    let lifeInsuranceText = bank.lifeInsuranceText;
    let propertyInsurancePaPct = bank.propertyInsurancePaPct;
    let propertyInsuranceText = bank.propertyInsuranceText;
    let propertyInsuranceFreeMonths = bank.propertyInsuranceFreeMonths;
    let partialPaymentText = bank.partialPaymentText;
    let earlySettlementText = bank.earlySettlementText;
    let locationsText = bank.locationsText;
    let lastCircularRef: string | null = null;
    let lastEffectiveDate: string | null = null;

    const rawProfiles: Record<LoanProfile, (BankProfileTerms & {
      floorRatePct?: number | null;
      minSalaryAed?: number | null;
      maxLtvPct?: number | null;
      effectiveDate?: string | null;
      circularRef?: string | null;
    }) | null> = {
      STL: bank.profiles.STL ? { ...bank.profiles.STL } : null,
      NSTL: bank.profiles.NSTL ? { ...bank.profiles.NSTL } : null,
      SE_FULL: bank.profiles.SE_FULL ? { ...bank.profiles.SE_FULL } : null,
      SE_LOW: bank.profiles.SE_LOW ? { ...bank.profiles.SE_LOW } : null,
      NR: bank.profiles.NR ? { ...bank.profiles.NR } : null,
    };

    for (const ov of bankOvs) {
      if (typeof ov.valuationFeeAed === 'number' && Number.isFinite(ov.valuationFeeAed) && ov.valuationFeeAed >= 0) {
        valuationFeeAed = ov.valuationFeeAed;
      }
      if (ov.valuationText?.trim()) valuationText = ov.valuationText.trim();
      if (typeof ov.lifeInsurancePaPct === 'number' && Number.isFinite(ov.lifeInsurancePaPct) && ov.lifeInsurancePaPct >= 0) {
        lifeInsurancePaPct = ov.lifeInsurancePaPct;
      }
      if (ov.lifeInsuranceText?.trim()) lifeInsuranceText = ov.lifeInsuranceText.trim();
      if (typeof ov.propertyInsurancePaPct === 'number' && Number.isFinite(ov.propertyInsurancePaPct) && ov.propertyInsurancePaPct >= 0) {
        propertyInsurancePaPct = ov.propertyInsurancePaPct;
      }
      if (ov.propertyInsuranceText?.trim()) propertyInsuranceText = ov.propertyInsuranceText.trim();
      if (typeof ov.propertyInsuranceFreeMonths === 'number' && Number.isFinite(ov.propertyInsuranceFreeMonths)) {
        propertyInsuranceFreeMonths = Math.max(0, Math.round(ov.propertyInsuranceFreeMonths));
      }
      if (ov.partialPaymentText?.trim()) partialPaymentText = ov.partialPaymentText.trim();
      if (ov.earlySettlementText?.trim()) earlySettlementText = ov.earlySettlementText.trim();
      if (ov.locationsText?.trim()) locationsText = ov.locationsText.trim();
      if (ov.circularRef?.trim()) lastCircularRef = ov.circularRef.trim();
      if (ov.effectiveDate?.trim()) lastEffectiveDate = ov.effectiveDate.trim();

      const existing = rawProfiles[ov.profile];
      if (existing) {
        const nextFixed =
          typeof ov.fixedRatePct === 'number' && Number.isFinite(ov.fixedRatePct) && ov.fixedRatePct > 0
            ? ov.fixedRatePct
            : existing.fixedRatePct;
        const nextMonths =
          typeof ov.fixedMonths === 'number' && Number.isFinite(ov.fixedMonths) && ov.fixedMonths >= 0
            ? ov.fixedMonths
            : existing.fixedMonths;
        const nextMargin =
          typeof ov.followOnMarginPct === 'number' && Number.isFinite(ov.followOnMarginPct)
            ? ov.followOnMarginPct
            : existing.followOnMarginPct;
        const nextEiborMonths =
          typeof ov.followOnEiborMonths === 'number' && [1, 3, 6, 12].includes(ov.followOnEiborMonths)
            ? ov.followOnEiborMonths
            : existing.followOnEiborMonths;
        const nextProcPct =
          typeof ov.processingFeePct === 'number' && Number.isFinite(ov.processingFeePct) && ov.processingFeePct >= 0
            ? ov.processingFeePct
            : existing.processingFeePct;
        const nextProcMin =
          typeof ov.processingFeeMinAed === 'number' && Number.isFinite(ov.processingFeeMinAed) && ov.processingFeeMinAed >= 0
            ? ov.processingFeeMinAed
            : existing.processingFeeMinAed;

        rawProfiles[ov.profile] = {
          ...existing,
          fixedRatePct: nextFixed,
          fixedMonths: nextMonths,
          followOnMarginPct: nextMargin,
          followOnEiborMonths: nextEiborMonths,
          floorRatePct:
            typeof ov.floorRatePct === 'number' && Number.isFinite(ov.floorRatePct)
              ? ov.floorRatePct
              : existing.floorRatePct ?? null,
          processingFeePct: nextProcPct,
          processingFeeMinAed: nextProcMin,
          processingText: ov.processingText?.trim() || existing.processingText,
          followOnText: ov.followOnText?.trim() || existing.followOnText,
          rateTermsText: ov.rateTermsText?.trim()
            ? ov.rateTermsText.trim()
            : ov.note?.trim()
              ? `${nextFixed ?? ''}% (${ov.note.trim()})\n${existing.rateTermsText}`
              : existing.rateTermsText,
          minSalaryAed:
            typeof ov.minSalaryAed === 'number' && Number.isFinite(ov.minSalaryAed)
              ? ov.minSalaryAed
              : existing.minSalaryAed ?? null,
          maxLtvPct:
            typeof ov.maxLtvPct === 'number' && Number.isFinite(ov.maxLtvPct)
              ? ov.maxLtvPct
              : existing.maxLtvPct ?? null,
          effectiveDate: ov.effectiveDate?.trim() || existing.effectiveDate || null,
          circularRef: ov.circularRef?.trim() || existing.circularRef || null,
        };
      }
    }

    const enrichedProfiles = {} as Record<LoanProfile, LiveBankProfileTerms | null>;
    for (const p of ['STL', 'NSTL', 'SE_FULL', 'SE_LOW', 'NR'] as const) {
      const term = rawProfiles[p];
      if (!term) {
        enrichedProfiles[p] = null;
      } else {
        const tenorPct = pickLiveEiborTenorPct(term.followOnEiborMonths, activeEibor);
        enrichedProfiles[p] = {
          ...term,
          liveEiborTenorPct: tenorPct,
          liveFollowOnRatePct: computeLiveFollowOnRate(
            term.followOnMarginPct,
            term.followOnEiborMonths,
            activeEibor,
            term.floorRatePct,
          ),
        };
      }
    }

    const stl = enrichedProfiles.STL ?? enrichedProfiles.NSTL ?? enrichedProfiles.SE_FULL ?? enrichedProfiles.NR;
    return {
      ...bank,
      valuationFeeAed,
      valuationText,
      lifeInsurancePaPct,
      lifeInsuranceText,
      propertyInsurancePaPct,
      propertyInsuranceText,
      propertyInsuranceFreeMonths,
      partialPaymentText,
      earlySettlementText,
      locationsText,
      profiles: enrichedProfiles,
      hasLiveOverride: bankOvs.length > 0,
      lastCircularRef,
      lastEffectiveDate,
      fixedRatePct: stl?.fixedRatePct ?? null,
      revertMarginPct: stl?.followOnMarginPct ?? null,
      revertEiborMonths: stl?.followOnEiborMonths ?? 3,
      liveEiborTenorPct: stl?.liveEiborTenorPct ?? pickLiveEiborTenorPct(3, activeEibor),
      revertRate: stl?.liveFollowOnRatePct ?? null,
      isCoreProposalBank: true,
      maxLtvResident: stl?.maxLtvPct ?? 80,
    };
  });
}

function normalizePanelBankCode(shortName: string): string {
  const up = shortName.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (up === 'RAKBANK') return 'RAK';
  if (up === 'EI') return 'EIB';
  if (up === 'SC') return 'SCB';
  if (up === 'ARABBANK') return 'ARAB';
  return up;
}

/**
 * Returns ALL 24 UAE panel banks (12 core Proposal Banks + 12 additional UAE panel lenders),
 * with EVERY bank's variable/revert rate dynamically repriced off the live CBUAE EIBOR fixing
 * (`revertRate = max(floor, liveEibor[tenor] + bankMargin)`).
 */
export function resolveFull24BankMatrix(
  overrides: BankRateOverride[] = [],
  eibor?: Partial<LiveEiborTenors>,
): ResolvedLiveBank[] {
  const activeEibor = eibor ?? getDefaultLiveRatesSnapshot().eibor;
  const coreBanks = resolveLiveBankMatrix(overrides, activeEibor);
  const coreCodes = new Set(coreBanks.map((b) => b.code.toUpperCase()));

  const extraPanel: ResolvedLiveBank[] = [];
  for (const ub of UAE_BANKS) {
    const code = normalizePanelBankCode(ub.short);
    if (coreCodes.has(code) || coreCodes.has(ub.short.toUpperCase())) continue;

    const bankOvs = overrides.filter(
      (o) => o.bankCode.toUpperCase() === code || o.bankCode.toUpperCase() === ub.short.toUpperCase(),
    );
    const stlOv = bankOvs.find((o) => o.profile === 'STL');
    const nrOv = bankOvs.find((o) => o.profile === 'NR');

    const baseFixed =
      typeof stlOv?.fixedRatePct === 'number' && Number.isFinite(stlOv.fixedRatePct)
        ? stlOv.fixedRatePct
        : ub.indicativeFixed3Y;
    const baseMonths =
      typeof stlOv?.fixedMonths === 'number' && Number.isFinite(stlOv.fixedMonths) ? stlOv.fixedMonths : 36;
    const baseMargin =
      typeof stlOv?.followOnMarginPct === 'number' && Number.isFinite(stlOv.followOnMarginPct)
        ? stlOv.followOnMarginPct
        : ub.revertMarginOver3m;
    const baseEiborMo =
      typeof stlOv?.followOnEiborMonths === 'number' && [1, 3, 6, 12].includes(stlOv.followOnEiborMonths)
        ? stlOv.followOnEiborMonths
        : 3;
    const baseFloor =
      typeof stlOv?.floorRatePct === 'number' && Number.isFinite(stlOv.floorRatePct)
        ? stlOv.floorRatePct
        : ub.floorPct;

    const makeProfile = (
      profileFixed: number | null,
      profileMargin: number,
      eiborMo: number,
      procPct: number,
      maxLtv: number,
      ov?: BankRateOverride,
    ): LiveBankProfileTerms => {
      const fRate = typeof ov?.fixedRatePct === 'number' ? ov.fixedRatePct : profileFixed;
      const fMo = typeof ov?.fixedMonths === 'number' ? ov.fixedMonths : baseMonths;
      const mPct = typeof ov?.followOnMarginPct === 'number' ? ov.followOnMarginPct : profileMargin;
      const eMo = typeof ov?.followOnEiborMonths === 'number' ? ov.followOnEiborMonths : eiborMo;
      const flPct = typeof ov?.floorRatePct === 'number' ? ov.floorRatePct : baseFloor;
      const tenorPct = pickLiveEiborTenorPct(eMo, activeEibor);
      const revRate = computeLiveFollowOnRate(mPct, eMo, activeEibor, flPct);
      return {
        fixedRatePct: fRate,
        fixedMonths: fMo,
        followOnMarginPct: mPct,
        followOnEiborMonths: eMo,
        floorRatePct: flPct,
        liveEiborTenorPct: tenorPct,
        liveFollowOnRatePct: revRate,
        processingFeePct: typeof ov?.processingFeePct === 'number' ? ov.processingFeePct : procPct,
        processingFeeMinAed: typeof ov?.processingFeeMinAed === 'number' ? ov.processingFeeMinAed : 0,
        processingText: ov?.processingText || `${procPct}% + VAT`,
        rateTermsText: ov?.rateTermsText || `${fRate ?? ub.indicativeFixed3Y}% (${Math.round(fMo / 12)}Y Fixed)`,
        followOnText: ov?.followOnText || `${mPct.toFixed(2)}% + ${eMo}M EIBOR`,
        minSalaryAed: ov?.minSalaryAed ?? 15000,
        maxLtvPct: ov?.maxLtvPct ?? maxLtv,
        effectiveDate: ov?.effectiveDate ?? ub.verifiedDate,
        circularRef: ov?.circularRef ?? null,
      };
    };

    const stlProfile = makeProfile(baseFixed, baseMargin, baseEiborMo, ub.processingFeePct, ub.maxLtvResident, stlOv);
    const nstlOv = bankOvs.find((o) => o.profile === 'NSTL');
    const seFullOv = bankOvs.find((o) => o.profile === 'SE_FULL');
    const seLowOv = bankOvs.find((o) => o.profile === 'SE_LOW');

    const nstlProfile = makeProfile(
      Number((baseFixed + 0.15).toFixed(2)),
      Number((baseMargin + 0.1).toFixed(2)),
      baseEiborMo,
      ub.processingFeePct,
      ub.maxLtvResident,
      nstlOv,
    );
    const seFullProfile = makeProfile(
      Number((baseFixed + 0.2).toFixed(2)),
      Number((baseMargin + 0.15).toFixed(2)),
      baseEiborMo,
      ub.processingFeePct,
      ub.maxLtvResident,
      seFullOv,
    );
    const seLowProfile = ub.lowDocSupported
      ? makeProfile(
          Number((baseFixed + 0.45).toFixed(2)),
          Number((baseMargin + 0.35).toFixed(2)),
          baseEiborMo,
          ub.processingFeePct,
          Math.min(ub.maxLtvResident, 75),
          seLowOv,
        )
      : null;
    const nrProfile = ub.nonResidentSupported
      ? makeProfile(
          Number((baseFixed + 0.55).toFixed(2)),
          Number((baseMargin + 0.4).toFixed(2)),
          baseEiborMo,
          Math.max(ub.processingFeePct, 1.0),
          60,
          nrOv,
        )
      : null;

    extraPanel.push({
      code,
      name: ub.name,
      islamic: ub.type === 'Islamic',
      valuationFeeAed: stlOv?.valuationFeeAed ?? 3150,
      valuationText: stlOv?.valuationText ?? 'AED 3,150/- inclusive of VAT',
      lifeInsurancePaPct: stlOv?.lifeInsurancePaPct ?? 0.16,
      lifeInsuranceText: stlOv?.lifeInsuranceText ?? 'Bank policy',
      propertyInsurancePaPct: stlOv?.propertyInsurancePaPct ?? 0.04,
      propertyInsuranceText: stlOv?.propertyInsuranceText ?? 'Bank policy',
      propertyInsuranceFreeMonths: stlOv?.propertyInsuranceFreeMonths ?? 0,
      partialPaymentText: stlOv?.partialPaymentText ?? 'Up to 10%-20% p.a. per bank schedule',
      earlySettlementText: stlOv?.earlySettlementText ?? '1% max AED 10,000 + VAT (CBUAE cap)',
      locationsText: stlOv?.locationsText ?? `${ub.hq} & UAE Freehold`,
      profiles: {
        STL: stlProfile,
        NSTL: nstlProfile,
        SE_FULL: seFullProfile,
        SE_LOW: seLowProfile,
        NR: nrProfile,
      },
      hasLiveOverride: bankOvs.length > 0,
      lastCircularRef: stlOv?.circularRef ?? null,
      lastEffectiveDate: stlOv?.effectiveDate ?? ub.verifiedDate,
      fixedRatePct: stlProfile.fixedRatePct,
      revertMarginPct: stlProfile.followOnMarginPct,
      revertEiborMonths: stlProfile.followOnEiborMonths,
      liveEiborTenorPct: stlProfile.liveEiborTenorPct,
      revertRate: stlProfile.liveFollowOnRatePct,
      isCoreProposalBank: false,
      maxLtvResident: ub.maxLtvResident,
    });
  }

  return [...coreBanks, ...extraPanel];
}

/** Merges new overrides into an existing override list (deduplicating by bankCode + profile while preserving untouched fields). */
export function mergeBankRateOverrides(
  existing: BankRateOverride[],
  incoming: BankRateOverride[],
): BankRateOverride[] {
  const map = new Map<string, BankRateOverride>();
  for (const ov of existing) {
    map.set(`${ov.bankCode.toUpperCase()}::${ov.profile}`, { ...ov, bankCode: ov.bankCode.toUpperCase() });
  }
  for (const ov of incoming) {
    const key = `${ov.bankCode.toUpperCase()}::${ov.profile}`;
    const prev = map.get(key);
    const cleaned: BankRateOverride = { ...(prev ?? { bankCode: ov.bankCode.toUpperCase(), profile: ov.profile }) };
    for (const [k, v] of Object.entries(ov)) {
      if (v !== undefined && v !== null && v !== '') {
        (cleaned as unknown as Record<string, unknown>)[k] = v;
      }
    }
    cleaned.bankCode = ov.bankCode.toUpperCase();
    cleaned.profile = ov.profile;
    map.set(key, cleaned);
  }
  return Array.from(map.values());
}

/** Produces a clean human-readable side-by-side diff list for Owner/Ops verification before publishing. */
export function diffBankRateOverrides(
  currentBanks: ResolvedLiveBank[],
  incoming: BankRateOverride[],
): BankRateDiffItem[] {
  const byCode = new Map(currentBanks.map((b) => [b.code.toUpperCase(), b]));
  const diffs: BankRateDiffItem[] = [];

  for (const ov of incoming) {
    const bank = byCode.get(ov.bankCode.toUpperCase());
    if (!bank) continue;
    const prof = bank.profiles[ov.profile];
    if (!prof) continue;

    const pushIfChanged = (field: string, oldVal: string, newVal: string) => {
      if (oldVal.trim() !== newVal.trim()) {
        diffs.push({
          bankCode: bank.code,
          bankName: bank.name,
          profile: ov.profile,
          field,
          oldValue: oldVal,
          newValue: newVal,
        });
      }
    };

    if (typeof ov.fixedRatePct === 'number' && Number.isFinite(ov.fixedRatePct)) {
      pushIfChanged('Fixed Rate %', prof.fixedRatePct != null ? `${prof.fixedRatePct}%` : '—', `${ov.fixedRatePct}%`);
    }
    if (typeof ov.fixedMonths === 'number' && Number.isFinite(ov.fixedMonths)) {
      pushIfChanged('Fixed Months', prof.fixedMonths != null ? `${prof.fixedMonths}m` : '—', `${ov.fixedMonths}m`);
    }
    if (typeof ov.followOnMarginPct === 'number' && Number.isFinite(ov.followOnMarginPct)) {
      pushIfChanged(
        'Follow-On Margin %',
        prof.followOnMarginPct != null ? `${prof.followOnMarginPct}%` : '—',
        `${ov.followOnMarginPct}%`,
      );
    }
    if (typeof ov.followOnEiborMonths === 'number' && [1, 3, 6, 12].includes(ov.followOnEiborMonths)) {
      pushIfChanged('EIBOR Tenor', `${prof.followOnEiborMonths}M`, `${ov.followOnEiborMonths}M`);
    }
    if (typeof ov.processingFeePct === 'number' && Number.isFinite(ov.processingFeePct)) {
      pushIfChanged('Processing Fee %', `${prof.processingFeePct}%`, `${ov.processingFeePct}%`);
    }
    if (typeof ov.valuationFeeAed === 'number' && Number.isFinite(ov.valuationFeeAed)) {
      pushIfChanged('Valuation Fee', `AED ${bank.valuationFeeAed.toLocaleString()}`, `AED ${ov.valuationFeeAed.toLocaleString()}`);
    }
    if (typeof ov.lifeInsurancePaPct === 'number' && Number.isFinite(ov.lifeInsurancePaPct)) {
      pushIfChanged('Life Insurance % p.a.', `${bank.lifeInsurancePaPct}%`, `${ov.lifeInsurancePaPct}%`);
    }
    if (typeof ov.propertyInsurancePaPct === 'number' && Number.isFinite(ov.propertyInsurancePaPct)) {
      pushIfChanged('Property Insurance % p.a.', `${bank.propertyInsurancePaPct}%`, `${ov.propertyInsurancePaPct}%`);
    }
    if (ov.earlySettlementText?.trim()) {
      pushIfChanged('Early Settlement', bank.earlySettlementText, ov.earlySettlementText.trim());
    }
    if (ov.partialPaymentText?.trim()) {
      pushIfChanged('Partial Payment', bank.partialPaymentText, ov.partialPaymentText.trim());
    }
  }
  return diffs;
}
