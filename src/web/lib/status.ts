export type StatusTone = 'emerald' | 'gold' | 'navy' | 'amber' | 'crimson' | 'slate';

export interface StatusMeta {
  label: string;
  tone: StatusTone;
  badgeClass: string;
}

const STATUS_MAP: Record<string, { label: string; tone: StatusTone }> = {
  CASE_LOGGED_IN: { label: 'Case opened', tone: 'emerald' },
  ENQUIRY: { label: 'Enquiry', tone: 'slate' },
  QUALIFICATION: { label: 'Qualification', tone: 'navy' },
  PRE_APPROVAL: { label: 'Pre-Approval', tone: 'navy' },
  PROPERTY_VALUATION: { label: 'Property Valuation', tone: 'amber' },
  FOL_PROCESSING: { label: 'FOL Processing', tone: 'gold' },
  BANK_SIGNING: { label: 'Bank Signing', tone: 'gold' },
  DLD_TRANSFER: { label: 'Property Transfer (DLD)', tone: 'emerald' },
  DISBURSED: { label: 'Loan paid out', tone: 'emerald' },
  CLIENT_CARE: { label: 'Client Care', tone: 'emerald' },
  ON_HOLD: { label: 'On Hold', tone: 'amber' },
  DECLINED: { label: 'Declined', tone: 'crimson' },
  LOST: { label: 'Lost', tone: 'crimson' },

  NEW: { label: 'New', tone: 'navy' },
  ACTIVE: { label: 'Active', tone: 'emerald' },
  ONGOING: { label: 'Ongoing', tone: 'emerald' },
  IN_PROGRESS: { label: 'In Progress', tone: 'navy' },
  PENDING: { label: 'Pending', tone: 'amber' },
  PENDING_OWNER: { label: 'Waiting for both Owners', tone: 'gold' },
  PENDING_CO_OWNER: { label: 'Waiting for the other Owner', tone: 'gold' },
  AWAITING_SECOND_OWNER: { label: 'One Owner approved', tone: 'gold' },
  APPROVED: { label: 'Approved', tone: 'emerald' },
  REJECTED: { label: 'Rejected', tone: 'crimson' },
  CANCELLED: { label: 'Cancelled', tone: 'slate' },
  COMPLETED: { label: 'Completed', tone: 'emerald' },
  VERIFIED: { label: 'Verified', tone: 'emerald' },
  PAID: { label: 'Paid', tone: 'emerald' },
  UNPAID: { label: 'Unpaid', tone: 'amber' },
  OVERDUE: { label: 'Overdue', tone: 'crimson' },
  DRAFT: { label: 'Draft', tone: 'slate' },
  SENT: { label: 'Sent', tone: 'navy' },
  OPEN: { label: 'Open', tone: 'navy' },
  CLOSED: { label: 'Closed', tone: 'slate' },
  RESIDENT: { label: 'UAE Resident', tone: 'emerald' },
  NON_RESIDENT: { label: 'Non-Resident', tone: 'gold' },
  CONVENTIONAL: { label: 'Conventional', tone: 'navy' },
  ISLAMIC: { label: 'Islamic', tone: 'emerald' },
};

const TONE_CLASSES: Record<StatusTone, string> = {
  emerald: 'bwos-badge bwos-badge-emerald',
  gold: 'bwos-badge bwos-badge-gold',
  navy: 'bwos-badge bwos-badge-navy',
  amber: 'bwos-badge bwos-badge-amber',
  crimson: 'bwos-badge bwos-badge-crimson',
  slate: 'bwos-badge bwos-badge-slate',
};

export function getStatusMeta(status: unknown): StatusMeta {
  const raw = String(status ?? '').trim();
  if (!raw) return { label: 'Unknown', tone: 'slate', badgeClass: TONE_CLASSES.slate };
  const key = raw.toUpperCase().replace(/[\s-]+/g, '_');
  const match = STATUS_MAP[key];
  if (match) {
    return {
      label: match.label,
      tone: match.tone,
      badgeClass: TONE_CLASSES[match.tone],
    };
  }
  const readable = raw
    .replace(/[_-]+/g, ' ')
    .toLowerCase()
    .replace(/\b\w/g, (c) => c.toUpperCase());
  return {
    label: readable,
    tone: 'slate',
    badgeClass: TONE_CLASSES.slate,
  };
}
