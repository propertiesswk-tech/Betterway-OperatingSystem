import type { HrDocument } from '@shared/hr-documents';

export interface LeaveRequest {
  id: number;
  employeeId: number;
  employeeName: string;
  designation: string;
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
  employeeId: number;
  employeeName: string;
  issueDate: string;
  amountAed: number;
  status: string;
  cancelReason: string;
  issuedByName: string;
}

export interface MyHrDesk {
  employee: { id: number; name: string; designation: string };
  balance: LeaveBalance;
  requests: LeaveRequest[];
  documents: HrDocumentRow[];
  canApproveLeave: boolean;
  canIssueDocuments: boolean;
  waiting: number;
}

export interface StaffPay {
  id: number;
  empNo: string;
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
  loanAed: number;
  amountAed: number;
  status: string;
}

export interface IssuedDocument {
  id: number;
  document: HrDocument;
}
