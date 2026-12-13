import { describe, expect, it } from 'vitest';
import { calcAdvisorTools } from '@/lib/domain/uae-calculators';

describe('commission split cap', () => {
  it('never pays out more than the gross', () => {
    const r = calcAdvisorTools({
      propertyPriceAed: 2_000_000,
      loanAmountAed: 1_000_000,
      ageYears: 35,
      employment: 'Salaried',
      isUaeNational: false,
      bankDsaPct: 1,
      advisorSplitPct: 70,
      thirdPartySplitPct: 60,
    });
    expect(r.advisorPayoutAed + r.thirdPartyPayoutAed).toBeLessThanOrEqual(r.grossBankDsaAed);
    expect(r.houseNetAed).toBeGreaterThanOrEqual(0);
  });
});
