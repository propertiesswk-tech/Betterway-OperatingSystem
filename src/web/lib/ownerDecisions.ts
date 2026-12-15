import { apiGet, apiPost } from './api';

export interface OwnerDecisionItem {
  id: string;
  kind: 'OWNER_APPROVAL' | 'SEAL' | 'DELETE' | 'MASTER_LOG' | 'WITHDRAWAL' | 'PRIVACY' | string;
  title: string;
  subtitle?: string;
  description?: string;
  requestedBy?: string;
  requestedAt?: string;
  status: string;
  urgency?: 'HIGH' | 'MEDIUM' | 'LOW' | string;
  entityType?: string;
  entityId?: string;
  amountAed?: number | null;
  wardaDecision?: string | null;
  shabibDecision?: string | null;
  requiresDualQuorum?: boolean;
  meta?: Record<string, unknown>;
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
  id: string,
  kind: string,
  decision: 'APPROVED' | 'REJECTED',
  note?: string,
): Promise<{ ok: boolean; status?: string; approval?: Record<string, unknown> }> {
  const res = await apiPost<{ ok: boolean; status?: string; approval?: Record<string, unknown> }>(
    `/api/decisions/${encodeURIComponent(id)}/decide`,
    { kind, decision, note: note || '' },
  );
  emitDecisionsChanged();
  return res;
}
