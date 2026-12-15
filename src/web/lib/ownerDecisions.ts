import { apiGet, apiPost } from './api';

export interface OwnerDecisionItem {
  kind: 'owner_approval' | 'seal' | 'withdrawal' | 'delete' | 'master_log' | 'payout';
  id: number;
  approval_id: number | null;
  kind_label: string;
  approval_mode: '1_OF_2' | '2_OF_2';
  status: string;
  title: string;
  detail: string;
  requested_by: string | null;
  requested_at: string | null;
  amount_aed: number | null;
  open_link: string;
}

export interface DecisionsListResponse {
  ok: boolean;
  count: number;
  decisions: OwnerDecisionItem[];
}

export const PENDING_DECISIONS_EVENT = 'bwos:pending-decisions-changed';

export function emitDecisionsChanged(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(PENDING_DECISIONS_EVENT));
  }
}

export async function fetchPendingDecisions(): Promise<DecisionsListResponse> {
  return apiGet<DecisionsListResponse>('/api/decisions');
}

export async function submitOwnerDecision(
  id: number | string,
  kind: string,
  decision: 'APPROVED' | 'REJECTED',
  note?: string,
): Promise<{ ok: boolean; status?: string; approval?: Record<string, unknown> }> {
  const res = await apiPost<{ ok: boolean; status?: string; approval?: Record<string, unknown> }>(
    `/api/decisions/${encodeURIComponent(String(id))}/decide`,
    { kind, decision, note: note || '' },
  );
  emitDecisionsChanged();
  return res;
}
