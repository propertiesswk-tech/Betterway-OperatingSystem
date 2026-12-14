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

import { contrastRatio, readableOr } from '@/lib/color-contrast';
import { UI_PRESETS } from '@/lib/ui-customizer';

describe('light-only customiser', () => {
  it('offers no dark preset and every preset text is readable', () => {
    for (const p of UI_PRESETS) {
      expect(p.category).not.toBe('Executive Dark');
      const bg = String(p.patch.cardBgColor ?? '#ffffff');
      const fg = String(p.patch.textColor ?? '#0b1320');
      expect(contrastRatio(fg, bg), p.id).toBeGreaterThanOrEqual(4.5);
    }
  });
  it('falls back when text is unreadable', () => {
    expect(readableOr('#ffffff', '#ffffff', '#000000')).toBe('#000000');
    expect(readableOr('#000000', '#ffffff', '#123456')).toBe('#000000');
  });
});
