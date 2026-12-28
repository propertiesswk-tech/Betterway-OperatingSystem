// DTOs mirrored from the Betterway OS /api/v1 responses (src/app/api/v1/** in the web repo).

export type UserRole =
  | 'OWNER'
  | 'TEAM_MANAGER'
  | 'OPERATIONS_MANAGER'
  | 'OFFICE_ADMIN'
  | 'ADVISOR'
  | 'COORDINATOR'
  | 'MARKETING'
  | 'HR_MANAGER'
  | string;

export interface SessionUser {
  id: string;
  empCode: string;
  name: string;
  email: string;
  phone: string;
  role: UserRole;
  designation: string;
  department: string;
  avatarUrl: string | null;
  portraitUrl: string | null;
  initials: string;
  isOwner: boolean;
  mustChangePassword?: boolean;
  /** Signed in to the demo account: invented people and records only. */
  demo?: boolean;
}

export interface Capabilities {
  pipelineScope: 'ALL' | 'TEAM' | 'OWN' | 'NONE';
  canViewFieldGpsAll?: boolean;
  rbacPermissions?: Record<string, boolean>;
  [k: string]: unknown;
}

export type TaskStatus = 'Todo' | 'In Progress' | 'Done';
export type TaskPriority = 'Critical' | 'High' | 'Normal' | 'Low';

export interface Task {
  id: string;
  title: string;
  description: string;
  priority: TaskPriority;
  status: TaskStatus;
  due_date: string;
  dueDate?: string;
  assigned_to: string;
  created_by: string;
  fromId?: string;
  fromName?: string;
  toId?: string;
  toName?: string;
  case_id: string | null;
  /** Set when the task is a follow-up of a case group. */
  group_id?: string | null;
  group_title?: string;
  completed_at: string | null;
  /** The client the task is about, the case or lead number and the last note; for the two people of the task. */
  contactName?: string;
  caseRef?: string;
  lastNote?: string;
  bankName?: string;
  followUpStage?: string;
  nextFollowUpDate?: string | null;
  followUpCount?: number;
  attachmentCount?: number;
}

export interface StageCount {
  code: string;
  order: number;
  label: string;
  shortLabel: string;
  count: number;
  loanVolumeAed: number;
  accentHex: string;
}

export interface TeamMemberSummary {
  userId: string;
  name: string;
  designation: string;
  avatarUrl: string | null;
  initials: string;
  openCount: number;
  criticalCount: number;
  doneCount: number;
  checkedInToday: boolean;
}

export interface NotificationItem {
  id: string;
  severity: 'info' | 'warning' | 'critical';
  /** Server kind: owner, task, approval, sos, call, info… Decides the pop-up style. */
  kind?: string;
  title: string;
  body: string;
  href: string;
  is_read: boolean;
  created_at: string;
}

export interface CalendarEvent {
  id: string;
  title: string;
  starts_at: string;
  event_kind?: string;
  location?: string;
}

export interface ApprovalLite {
  id: string;
  approval_kind: string;
  approval_mode: '1_OF_2' | '2_OF_2';
  title: string;
  status: ApprovalStatus;
}

export type ApprovalStatus = 'PENDING' | 'OWNER_1_APPROVED' | 'APPROVED' | 'REJECTED';

export interface Approval extends ApprovalLite {
  summary: string;
  amount_aed: number;
  requested_by: string;
  reference_table: string;
  approver_1_id: string | null;
  approver_1_note: string | null;
  rejection_note: string | null;
  created_at: string;
  updated_at: string;
}

export interface DashboardOverview {
  user: SessionUser;
  todayDubai: string;
  kpis: {
    loanBookAed: number;
    expectedDsaAed: number;
    activeCasesCount: number;
    totalLeadsCount: number;
    todayEnquiriesCount: number;
    checkedInCount: number;
    totalStaffCount: number;
    activeFieldVisitsCount: number;
    pendingApprovalsCount: number;
    eibor3m: number;
  };
  stageCounts: StageCount[];
  myTasks: Task[];
  teamTasks: Task[];
  teamTaskSummary: TeamMemberSummary[];
  assignedClients: {
    id: string;
    referenceCode: string;
    contactName: string;
    phoneDisplay: string;
    sourceChannel: string;
    propertyPriceAed: number;
    status: string;
    receivedDateDubai: string;
  }[];
  upcomingDeadlines: CalendarEvent[];
  criticalAlerts: NotificationItem[];
  pendingApprovals: ApprovalLite[];
}

export interface StageDef {
  order: number;
  code: string;
  label: string;
  shortLabel: string;
  ownerDesk: string;
  slaHours: number;
  requiredEvidence: string;
  accentHex: string;
}

export interface MortgageCase {
  id: string;
  case_code: string;
  borrower_name: string;
  borrower_phone: string;
  borrower_email: string;
  nationality: string;
  residency_status: string;
  borrower_profile: string;
  mortgage_type: string;
  stage_code: string;
  emirate: string;
  community: string;
  project_name: string;
  developer: string;
  property_price_aed: number;
  requested_loan_aed: number;
  monthly_income_aed: number;
  ltv_pct: number;
  dbr_pct: number;
  /** From the case record, when set. */
  tenor_years?: number | null;
  rate_pct?: number | null;
  employment_profile?: string | null;
  advisor_id: string;
  next_action?: string;
  updated_at: string;
  created_at: string;
  stage_evidence_log?: { from: string; to: string; evidence: string; actorName: string; at: string }[];
  bank_submissions?: { id: string; bank_name?: string; status?: string }[];
  case_documents?: { id: string; doc_name: string; status: string; mandatory: boolean }[];
}

export interface Lead {
  id: string;
  reference_code: string;
  contact_name: string;
  contact_phone: string;
  contact_phone_masked: string;
  source_channel: string;
  status: string;
  property_price_aed: number;
  received_date_dubai: string;
  assigned_to: string | null;
  assigned_to_name?: string | null;
  created_at: string;
}

export interface ChatMessage {
  id: string;
  channel: string;
  sender_id: string;
  sender_name: string;
  sender_role: string;
  message_kind: 'TEXT' | 'CHECKIN_CARD' | 'ALERT' | 'SOS';
  body: string;
  created_at: string;
  metadata?: ChatMetadata | null;
}

export interface ChatAttachment {
  id: string;
  name: string;
  scope?: string;
  entityId?: string;
  mimeType?: string;
  sizeBytes?: number;
  downloadUrl?: string | null;
}

export interface ChatMetadata {
  replyTo?: { id: string; senderName: string; excerpt: string };
  attachments?: ChatAttachment[];
  reactions?: Record<string, string[]>;
}

export interface ChannelSummary {
  id: string;
  sender_name: string;
  body: string;
  message_kind: string;
  created_at: string;
  count: number;
  sender_id?: string;
  /** Messages from others since this user last read the chat. */
  unread?: number;
  muted?: boolean;
}

// --- Client WhatsApp lines, office phone line and Lead Vault (moved in from the retired Inside app) ---
export interface ExternalThread {
  phoneKey: string;
  phoneE164: string;
  displayName: string;
  lastMessageAt: string;
  lastMessagePreview: string;
  unreadCount: number;
  caseRef?: string;
  vaultId?: string;
  vaultLocked?: boolean;
  status: 'OPEN' | 'FOLLOW_UP' | 'CLOSED';
}
export interface ExternalMessage {
  id: string;
  channel: 'WHATSAPP' | 'PBX_CALL' | 'PBX_SMS' | 'INTERNAL_NOTE';
  direction: 'INBOUND' | 'OUTBOUND' | 'INTERNAL';
  body: string;
  senderName: string;
  createdAt: string;
  status?: string;
}
export interface PbxCdr {
  id: string;
  direction: string;
  callerNumber?: string;
  destinationNumber?: string;
  matchedContactName?: string;
  startedAt?: string;
  durationSec?: number;
  disposition?: string;
  vaultLocked?: boolean;
}
export const LEAD_STAGES = ['New', 'Contacted', 'Qualified', 'Docs Requested', 'Pre-Approval', 'Closed', 'Archived'] as const;
export interface VaultLead {
  id: string;
  vaultCode: string;
  masked: boolean;
  unmasked: boolean;
  revealed?: boolean;
  revealedPhone?: string;
  displayName: string;
  phoneDisplay: string;
  community: string;
  propertyType: string;
  borrowerProfile: string;
  loanRangeLabel: string;
  stage: (typeof LEAD_STAGES)[number];
  advisorBrief: string;
  activityLog: { id: string; at: string; actorName: string; action: string; note: string }[];
}
