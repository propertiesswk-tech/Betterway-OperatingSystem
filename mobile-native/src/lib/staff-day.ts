// The staff day in the phone app: what was done (daily work), what is planned for the next working day,
// and how the two match. Same kinds as the server (src/server/routes/staff-day.ts).
import type { IconName } from '@/components/icon';

export const WORK_KINDS = ['CALL', 'VISIT', 'MEETING', 'BANK', 'DOCS', 'LOGIN', 'FOLLOW_UP', 'ENQUIRY', 'B2B', 'OTHER'] as const;
export type WorkKind = (typeof WORK_KINDS)[number];

export const WORK_KIND_META: Record<WorkKind, { label: string; one: string; icon: IconName; hint: string }> = {
  CALL: { label: 'Calls', one: 'Call', icon: 'call', hint: 'Client, bank or developer calls' },
  VISIT: { label: 'Visits', one: 'Visit', icon: 'pin', hint: 'Site, client or office visits' },
  MEETING: { label: 'Meetings', one: 'Meeting', icon: 'team', hint: 'Meetings and presentations' },
  BANK: { label: 'Bank work', one: 'Bank work', icon: 'bank', hint: 'Valuations, offer letters, calls with the bank’s RM' },
  DOCS: { label: 'Documents', one: 'Documents', icon: 'doc', hint: 'Documents collected or sent' },
  LOGIN: { label: 'Bank submissions', one: 'Bank submission', icon: 'desk', hint: 'Applications sent to a bank' },
  FOLLOW_UP: { label: 'Follow-ups', one: 'Follow-up', icon: 'clock', hint: 'Follow-ups on enquiries' },
  ENQUIRY: { label: 'Enquiries', one: 'Enquiry', icon: 'personAdd', hint: 'New contacts and enquiries' },
  B2B: { label: 'Partner work', one: 'Partner work', icon: 'building', hint: 'Agencies, developers and tie-ups' },
  OTHER: { label: 'Other work', one: 'Other', icon: 'note', hint: 'Anything else done today' },
};

export const kindMeta = (k: string) => WORK_KIND_META[(WORK_KINDS as readonly string[]).includes(k) ? (k as WorkKind) : 'OTHER'];

/** "1 meeting", "3 meetings": a count of one kind of work. */
export const kindCount = (k: string, n: number) => {
  const words = (n === 1 ? kindMeta(k).one : kindMeta(k).label).toLowerCase();
  return n > 1 && / work$/.test(words) ? `${n} × ${words}` : `${n} ${words}`;
};

/** "Call", or with a number "40 calls". */
export const kindHead = (i: { kind: string; qty?: number; source?: string }) => ((i.qty ?? 0) > 1 || i.source === 'count' ? kindCount(i.kind, i.qty ?? 1) : kindMeta(i.kind).one);

/** New leads, opened cases and finished tasks have a number of their own next to the kinds of work. */
export const WORK_GROUPS: { key: string; label: string; icon: IconName }[] = [
  ...WORK_KINDS.map((k) => ({ key: k as string, label: WORK_KIND_META[k].label, icon: WORK_KIND_META[k].icon })),
  { key: 'TASKS', label: 'Finished tasks', icon: 'checkCircle' },
  { key: 'LEADS', label: 'New leads', icon: 'personAdd' },
  { key: 'CASES', label: 'Opened cases', icon: 'desk' },
];
export const workGroup = (e: { kind: string; source: string }): string => ({ task: 'TASKS', lead: 'LEADS', case: 'CASES' })[e.source] ?? e.kind;

export type WorkEntry = {
  id: string;
  date: string;
  kind: WorkKind;
  title: string;
  contactName: string;
  contactPhone: string;
  company: string;
  caseRef: string;
  outcome: string;
  notes: string;
  planItemId: string | null;
  source: string;
  /** More than one when the line stands for several of the same, such as 40 calls. */
  qty: number;
  createdAt: string;
};

export type PlanState = 'done' | 'missed' | 'due' | 'planned';

export type PlanItem = {
  id: string;
  date: string;
  kind: WorkKind;
  title: string;
  contactName: string;
  contactPhone: string;
  company: string;
  caseRef: string;
  notes: string;
  /** The number to reach, such as 40 calls, and how many are done. 0 (or an older server) is one single thing. */
  qty?: number;
  doneQty?: number;
  status: string;
  state: PlanState;
  doneEntryId: string | null;
  doneAt: string | null;
  missReason: string;
  createdAt: string;
};

export const PLAN_STATE_META: Record<PlanState, { label: string; tone: 'success' | 'danger' | 'warning' | 'info' }> = {
  done: { label: 'Done', tone: 'success' },
  missed: { label: 'Not done', tone: 'danger' },
  due: { label: 'Due today', tone: 'warning' },
  planned: { label: 'Planned', tone: 'info' },
};

/** The words of a line; empty for a number without words, where the title only repeats the kind of work. */
export const titleOf = (i: { kind: string; title: string; source?: string }) => (i.source === 'count' || i.title === kindMeta(i.kind).label ? '' : i.title);

/** "31 of 40 done" for a number in a plan. */
export const reached = (p: { qty?: number; doneQty?: number }) => (p.qty ? `${Math.min(p.doneQty ?? 0, p.qty)} of ${p.qty} done` : '');

/** One line for a work entry or plan item: what, who, which case (without repeating what the headline already says). */
export function itemLine(i: { kind: string; title: string; contactName: string; company: string; caseRef: string; qty?: number; source?: string }): string {
  const number = (i.qty ?? 0) > 1 || i.source === 'count' ? kindHead(i) : '';
  const head = [number, titleOf(i) || (number ? '' : i.contactName || i.company || kindMeta(i.kind).one)].filter(Boolean).join(': ');
  const lower = head.toLowerCase();
  const rest = [i.contactName, i.company, i.caseRef].filter((x) => x && !lower.includes(x.trim().toLowerCase()));
  return rest.length ? `${head} — ${rest.join(' · ')}` : head;
}

export type Attendance = {
  checkIn: string | null;
  checkOut: string | null;
  status: string;
  lateMinutes: number;
  dailyClose: boolean;
};

/** Every area a my-day number depends on: a save in any of them refreshes the home screen straight away. */
export const MY_DAY_AREAS = ['tasks', 'leads', 'cases', 'day', 'attendance'];

export type MyDay = {
  today: string;
  working: boolean;
  leader: boolean;
  attendance: { today: Attendance & { date: string; working: boolean }; week: (Attendance & { date: string; working: boolean })[] };
  tasks: { open: number; overdue: number; dueToday: number; assignedByMe: number };
  enquiries: { open: number; filedToday: number } | null;
  cases: { visible: number; byStage: Record<string, number> } | null;
  work: { total: number; byKind: Record<string, number>; enquiries: number; caseLogins: number; tasksDone: number };
  plan: {
    today: { total: number; done: number; open: number };
    next: { date: string; count: number };
    missedWithoutReason: number;
  };
  followUps: { overdue: number; dueToday: number; upcoming: number; unscheduled: number } | null;
  bankLogins: { total: number; active: number; byStatus: Record<string, number>; withoutBank: number } | null;
  /** The team this person's position belongs to (Positions); null until positions are set, absent on older servers. */
  myTeam?: { id: string; name: string; viewerLeads: boolean; leaderTitle: string; leaderName: string; size: number } | null;
  team: {
    staff: number;
    checkedIn: number;
    late: number;
    planned: number;
    planDone: number;
    planMissed: number;
    planPending: number;
    workLogged: number;
  } | null;
};

export type WorkField = 'title' | 'contactName' | 'contactPhone' | 'company' | 'caseRef';
export type WorkValues = Record<WorkField | 'outcome' | 'notes' | 'qty', string>;
/** What the server takes: the number only when one was written. */
export const workBody = ({ qty, ...v }: WorkValues) => ({ ...v, ...(Number(qty) ? { qty: Number(qty) } : {}) });
export const EMPTY_WORK: WorkValues = { qty: '', title: '', contactName: '', contactPhone: '', company: '', caseRef: '', outcome: '', notes: '' };

/** The details asked for each kind of work, in order. */
export const KIND_FIELDS: Record<WorkKind, WorkField[]> = {
  CALL: ['contactName', 'contactPhone', 'caseRef'],
  VISIT: ['title', 'company', 'contactName'],
  MEETING: ['title', 'company', 'contactName'],
  BANK: ['company', 'caseRef', 'title'],
  DOCS: ['contactName', 'caseRef', 'title'],
  LOGIN: ['contactName', 'caseRef', 'company'],
  FOLLOW_UP: ['contactName', 'contactPhone', 'caseRef'],
  ENQUIRY: ['contactName', 'contactPhone', 'company'],
  B2B: ['company', 'contactName', 'contactPhone'],
  OTHER: ['title'],
};

export function fieldLabel(kind: WorkKind, field: WorkField): string {
  if (field === 'company') return kind === 'BANK' || kind === 'LOGIN' ? 'Bank' : kind === 'VISIT' ? 'Place / company' : 'Company';
  if (field === 'title') return kind === 'VISIT' ? 'Purpose of visit' : kind === 'MEETING' ? 'Meeting about' : kind === 'OTHER' ? 'What was it' : 'What for';
  return { contactName: 'Client / contact name', contactPhone: 'Phone', caseRef: 'Case or enquiry reference' }[field];
}

// Same statuses as the web OS bank-login tracker (BANK_LOGIN_STATUSES in src/shared/entities/mortgage.ts).
export const BANK_STATUSES = [
  'Prepared',
  'Emailed to Bank',
  'Bank Revert — Docs Requested',
  'Underwriting',
  'Pre-Approved',
  'Valuation',
  'FOL Issued',
  'Disbursed',
  'Declined',
  'Withdrawn',
  'Client Moved to Another Bank',
];
export const CLOSED_BANK_STATUSES = new Set(['Disbursed', 'Declined', 'Withdrawn', 'Client Moved to Another Bank']);
export const bankStatusTone = (s: string): 'success' | 'danger' | 'warning' | 'info' =>
  s === 'Disbursed' || s === 'FOL Issued' || s === 'Pre-Approved'
    ? 'success'
    : s === 'Declined' || s === 'Withdrawn' || s === 'Client Moved to Another Bank'
      ? 'danger'
      : s.startsWith('Bank Revert')
        ? 'warning'
        : 'info';

/** A case file (case login) as /case-logins returns it. */
export type CaseFile = {
  id: string;
  refId: string;
  permanentRef: string;
  createdByName: string;
  coordinatorName: string | null;
  createdDateDubai: string;
  pipelineStage: string;
  propertyDetails: Record<string, any>;
  mainApplicant: Record<string, any>;
  coBorrower: Record<string, any> | null;
  bankLogins: { bankName: string; status: string }[];
  documents: {
    id: string;
    name: string;
    status: string;
    mandatory: boolean;
    category: string;
    hasFile?: boolean;
    fileName?: string;
    mimeType?: string;
    fileSizeBytes?: number;
    uploadedAt?: string;
    uploadedBy?: string;
  }[];
  notes: { id: string; authorName: string; message: string; createdAt: string }[];
  stageHistory: { stage: string; updatedAt: string; updatedBy?: string; note?: string }[];
  updatedAt: string;
};
