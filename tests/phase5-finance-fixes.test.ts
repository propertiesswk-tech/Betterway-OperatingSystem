import { describe, expect, it } from 'vitest';
import { vatQuarterBounds } from '@/lib/executive/service';
import { calculateAssessedMonthlyIncome } from '@/lib/domain/cbuae-math';

describe('phase 5 fixes', () => {
  it('maps a VAT quarter to date bounds', () => {
    expect(vatQuarterBounds('2026-Q4')).toEqual({ from: '2026-10-01', to: '2027-01-01' });
    expect(vatQuarterBounds('2026-Q1')).toEqual({ from: '2026-01-01', to: '2026-04-01' });
    expect(vatQuarterBounds('bad')).toBeNull();
  });
  it('applies 15% haircut to non-residents unless set to 0', () => {
    const base = { borrowerProfile: 'non_resident', residency: 'non_resident', monthlyIncomeAed: 10000 } as never;
    expect(calculateAssessedMonthlyIncome(base).assessedMonthlyIncomeAed).toBe(8500);
    expect(calculateAssessedMonthlyIncome({ ...(base as object), foreignIncomeHaircutPct: 0 } as never).assessedMonthlyIncomeAed).toBe(10000);
  });
});
