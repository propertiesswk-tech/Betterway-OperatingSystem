import type { ReportStatus } from '@/lib/shared/staff-reports';

/** Reports from managers to the Owners, as `/api/v1/staff-reports` sends them. */
export interface StaffReport {
  id: number;
  userId: number;
  name: string;
  from: string;
  to: string;
  concern: string;
  details: string;
  snapshot: { totals?: Record<string, number>; points?: string[] };
  status: ReportStatus;
  reportedBy: string;
  at: string;
  decision: string;
  decisionNote: string;
  decidedBy: string;
  decidedAt: string | null;
  notes: { id: number; author: string; body: string; at: string }[];
  canDecide: boolean;
  canReply: boolean;
}
export interface StaffReports {
  owner: boolean;
  warningLevels: string[];
  reports: StaffReport[];
}

export const REPORT_TONE: Record<ReportStatus, 'warning' | 'gold' | 'success' | 'neutral'> = {
  'Sent to Owners': 'warning',
  'More information asked': 'gold',
  'Action taken': 'success',
  Closed: 'neutral',
};
