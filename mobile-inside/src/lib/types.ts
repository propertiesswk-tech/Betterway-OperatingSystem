export interface Bootstrap {
  user: {
    id: number;
    name: string;
    email: string;
    role: string;
    bw_role?: string;
    designation?: string;
  };
  isOwner: boolean;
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

export interface ChatThread {
  id: number;
  kind: 'dm' | 'group' | 'channel';
  title: string;
  description?: string;
  pinned?: number | boolean;
  muted?: number | boolean;
  archived?: number | boolean;
  last_read_id?: number | null;
  created_at?: string;
}

export interface ChatMessage {
  id: number;
  thread_id?: number;
  user_id: number;
  sender_name?: string;
  name?: string;
  kind: string;
  body: string;
  reply_to_id?: number | null;
  created_at: string;
}

export interface TeamMember {
  id: number;
  emp_code?: string;
  name: string;
  email: string;
  designation?: string | null;
  phone?: string | null;
  active?: number | boolean;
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
