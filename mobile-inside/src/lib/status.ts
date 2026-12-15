import type { Theme } from './theme';

/** Colour for a mortgage vault lead or Advisor Desk status. */
export function statusTone(status: string, t: Theme): string {
  if (/won|closed|disburs|approved|issued|done|completed|assigned/i.test(status)) return t.success;
  if (/lost|dead|invalid|not interested|rejected|cancel|declin/i.test(status)) return t.danger;
  if (/follow|callback|valuation|pending|bank|in progress|scheduled/i.test(status)) return t.warning;
  return t.brand;
}
