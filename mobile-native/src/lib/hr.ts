import type { HrDocument } from './shared/hr-desk';

/** Live refresh areas that change what the HR screens show. */
export const HR_AREAS = ['hr'];

export interface LeaveRequest {
  id: number;
  employeeName: string;
  type: string;
  from: string;
  to: string;
  days: number;
  status: string;
  reason: string;
  decisionNote: string;
  approverName: string;
  own: boolean;
  canDecide: boolean;
  canCancel: boolean;
}

export interface LeaveBalance {
  year: number;
  entitled: number;
  taken: number;
  pending: number;
  left: number;
}

export interface HrDocumentRow {
  id: number;
  docNo: string;
  kind: string;
  employeeName: string;
  issueDate: string;
  amountAed: number;
  status: string;
}

export interface MyHrDesk {
  employee: { id: number; name: string };
  balance: LeaveBalance;
  requests: LeaveRequest[];
  documents: HrDocumentRow[];
  canApproveLeave: boolean;
  canIssueDocuments: boolean;
  waiting: number;
}

export interface StaffPay {
  id: number;
  name: string;
  designation: string;
  joinDate: string;
  nationality: string;
  passportNo: string;
  emiratesId: string;
  basicAed: number;
  housingAed: number;
  transportAed: number;
  otherAed: number;
  bankName: string;
  iban: string;
}

export interface SlipLine {
  key: string;
  reference: string;
  description: string;
  date: string;
  amountAed: number;
  status: string;
}

export interface IssuedDocument {
  id: number;
  document: HrDocument;
}

export const dubaiToday = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dubai' });

export function addDays(iso: string, n: number): string {
  return new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
}

/** First and last day of the month `back` months before today's month. */
export function monthRange(today: string, back: number): { from: string; to: string } {
  const [y, m] = today.split('-').map(Number) as [number, number];
  const first = new Date(Date.UTC(y, m - 1 - back, 1));
  const last = new Date(Date.UTC(y, m - back, 0));
  return { from: first.toISOString().slice(0, 10), to: last.toISOString().slice(0, 10) };
}
