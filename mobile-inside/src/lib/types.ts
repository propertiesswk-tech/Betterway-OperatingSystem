export interface Bootstrap {
  user: {
    id: number;
    name: string;
    email: string;
    role: string;
    bw_role?: string;
    designation?: string;
    party_id?: number | null;
  };
  isOwner: boolean;
  isExternal?: boolean;
  /** The photos of the staff by account number. */
  photos?: Record<string, string>;
  /** Signed in to the demo account: invented people and records only. */
  demo?: boolean;
  rbacPermissions?: Record<string, boolean>;
  permissions: {
    can_assign_leads: boolean;
    can_create_leads: boolean;
    advisor_desk: boolean;
    advisor_desk_supervisor: boolean;
  };
  line: {
    pbx_configured: boolean;
    extension: { number: string; caller_id: string; online: boolean } | null;
    sms_enabled: boolean;
  };
  counts: {
    unread_notifications: number;
    open_tasks: number;
    threads_count: number;
  };
  eibor?: {
    threeMonth?: number;
    sixMonth?: number;
    oneMonth?: number;
  };
  lead_statuses: string[];
  mortgage_purposes: string[];
  remark_outcomes: string[];
}

export interface DirectoryContact {
  id: number;
  userId?: number | null;
  partnerAgencyId?: number;
  partyId?: number;
  emp_code?: string;
  name: string;
  email: string;
  phone?: string;
  designation?: string;
  companyName?: string;
  isExternal: boolean;
  online?: boolean;
  is_external?: boolean;
  company_name?: string | null;
  role?: string;
  user_id?: number;
}

export interface ChatThreadLastMessage {
  id: number;
  user_id: number;
  sender_name: string;
  kind: string;
  body: string;
  file_name?: string | null;
  file_mime?: string | null;
  deleted?: boolean;
  edited_at?: string | null;
  forwarded?: boolean;
  created_at: string;
  delivery_status?: 'sent' | 'delivered' | 'read';
}

export interface ChatThread {
  id: number;
  kind: 'dm' | 'group' | 'channel' | 'external';
  title: string;
  display_title?: string;
  description?: string;
  pinned?: number | boolean;
  muted?: number | boolean;
  archived?: number | boolean;
  last_read_id?: number | null;
  unread_count?: number;
  member_count?: number;
  is_external_thread?: boolean;
  peer?: DirectoryContact | null;
  members?: DirectoryContact[];
  last_message_at?: string;
  last_message?: ChatThreadLastMessage | null;
  created_at?: string;
}

export interface ChatReactionAggregate {
  emoji: string;
  count: number;
  userIds: number[];
  reactedByMe?: boolean;
}

export interface ChatReplyQuote {
  id: number;
  user_id: number;
  sender_name: string;
  kind: string;
  body: string;
  file_name?: string | null;
}

export interface ChatAttachmentInfo {
  file_id?: number | null;
  file_name: string;
  file_mime: string;
  file_size: number;
  url?: string | null;
}

export interface ChatMessage {
  id: number;
  thread_id?: number;
  user_id: number;
  sender_name?: string;
  sender_designation?: string;
  sender_is_external?: boolean;
  sender_company_name?: string | null;
  name?: string;
  kind: string;
  body: string;
  deleted?: boolean;
  deleted_at?: string | null;
  edited_at?: string | null;
  forwarded?: boolean;
  reply_to_id?: number | null;
  reply_to?: ChatReplyQuote | null;
  attachment?: ChatAttachmentInfo | null;
  reactions?: ChatReactionAggregate[];
  delivery_status?: 'sent' | 'delivered' | 'read';
  created_at: string;
}

export interface ExternalWaMessage {
  id: string;
  targetKey: string;
  phoneE164: string;
  displayName: string;
  channel: 'WHATSAPP' | 'PBX_CALL' | 'PBX_SMS' | 'INTERNAL_NOTE';
  direction: 'INBOUND' | 'OUTBOUND' | 'INTERNAL';
  body: string;
  senderId: number;
  senderName: string;
  status: 'sent' | 'delivered' | 'read' | string;
  createdAt: string;
}

export interface ExternalWaThread {
  phoneKey: string;
  phoneE164: string;
  displayName: string;
  caseRef?: string;
  vaultId?: string;
  vaultLocked?: boolean;
  status: string;
  unreadCount: number;
  lastMessageAt: string;
  lastMessagePreview: string;
  messages: ExternalWaMessage[];
}

export interface TeamMember {
  id: number;
  emp_code?: string;
  name: string;
  email: string;
  designation?: string | null;
  phone?: string | null;
  active?: number | boolean;
  is_external?: boolean;
  company_name?: string | null;
}

export interface VaultLead {
  id: number;
  vaultRef: string;
  clientName: string;
  phone: string;
  email: string;
  phoneLast4: string;
  communityArea: string;
  mortgagePurpose: string;
  loanBand: string;
  source: string;
  advisorBrief: string;
  shareMode: 'masked' | 'unmasked' | string;
  status: string;
  assignedUserId: number | null;
  assignedAt: string | null;
  agentNotes: string;
  lastContactedAt: string | null;
  createdAt: string;
}

export interface PbxCall {
  id: number;
  pbx_call_id?: string;
  direction: 'in' | 'out' | 'internal' | string;
  event_state?: string;
  caller_id?: string | null;
  destination: string;
  contact_name?: string | null;
  duration?: number | null;
  created_at: string;
  party_id?: number | null;
  lead_id?: number | null;
}

export type DeskKind = 'case' | 'bank_login' | 'valuation' | 'noc' | 'contact';

export interface DeskEntry {
  id: number;
  kind: DeskKind;
  user_id: number;
  title: string;
  purpose: string;
  stage: string;
  status: string;
  contact_name: string;
  contact_phone: string;
  contact_email: string;
  community: string;
  project: string;
  bank_name: string;
  property_value_aed: number | null;
  loan_amount_aed: number | null;
  ltv_pct: number | null;
  scheduled_at: string | null;
  context: string;
  outcome: string;
  next_step: string;
  next_step_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface DeskStage {
  code: string;
  order: number;
  label: string;
  shortLabel: string;
  accentHex?: string;
  color?: string;
}

export interface DeskMeta {
  ok: boolean;
  kinds: { key: DeskKind; label: string }[];
  statuses: string[];
  stages: DeskStage[];
  mortgageTypes: string[];
  todayDubai: string;
}

export interface DeskToday {
  ok: boolean;
  todayDubai: string;
  counts: Record<DeskKind, number> & { total: number };
  totalLoanVolumeAed: number;
  entries: DeskEntry[];
}
