import type { Approval } from './types';

export const APPROVAL_KIND: Record<string, { label: string; icon: 'money' | 'doc' | 'team' | 'globe' | 'warning' | 'note' }> = {
  PAYOUT_RELEASE: { label: 'Payout release', icon: 'money' },
  CORPORATE_SEAL: { label: 'Corporate seal', icon: 'doc' },
  HR_LEAVE: { label: 'Leave request', icon: 'team' },
  WEBSITE_PUBLISH: { label: 'Website publish', icon: 'globe' },
  DELETE_PURGE: { label: 'Permanent delete', icon: 'warning' },
  MASTER_CHANGE: { label: 'Master data change', icon: 'note' },
};

export const isOpen = (a: Pick<Approval, 'status'>) => a.status === 'PENDING' || a.status === 'OWNER_1_APPROVED';

/** True when this owner already gave the first of a 2-of-2 approval and must wait for the co-owner. */
export const waitingOnCoOwner = (a: Approval, meId: string | undefined) => a.status === 'OWNER_1_APPROVED' && a.approver_1_id === meId;
