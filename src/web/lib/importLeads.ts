import { apiPost } from './api';
import { extractErrorMessage } from './http-messages';

export interface PastedLead {
  contactName: string;
  normalizedPhone?: string | null;
  contactEmail?: string | null;
  community?: string | null;
  propertyPriceAed?: number | null;
  loanAmountAed?: number | null;
  monthlySalaryAed?: number | null;
  remarks?: string | null;
}

/** Adds pasted leads one by one. What could not be added is named, with the reason; nothing is filled in for a missing phone. */
export async function importLeads(items: readonly PastedLead[]): Promise<{ refs: string[]; failed: string | null }> {
  const refs: string[] = [];
  const names: string[] = [];
  let why: unknown;
  for (const item of items) {
    try {
      const res = await apiPost<{ lead_no?: string; permanent_ref?: string }>('/api/e/leads', {
        company: item.contactName,
        contact_name: item.contactName,
        phone: item.normalizedPhone || undefined,
        email: item.contactEmail || undefined,
        target_community: item.community || undefined,
        property_value_aed: item.propertyPriceAed,
        est_value: item.loanAmountAed,
        monthly_income_aed: item.monthlySalaryAed,
        remarks: item.remarks,
        source: 'WhatsApp',
        status: 'New',
      });
      refs.push(String(res?.permanent_ref || res?.lead_no || item.contactName));
    } catch (err) {
      names.push(item.contactName);
      why = err;
    }
  }
  const more = names.length > 5 ? ` and ${names.length - 5} more` : '';
  return { refs, failed: names.length ? `Not added: ${names.slice(0, 5).join(', ')}${more}. ${extractErrorMessage(why, 'Please try again')}` : null };
}
