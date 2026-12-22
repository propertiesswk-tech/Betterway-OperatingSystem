import React, { useState } from 'react';
import { Check, X } from 'lucide-react';
import { apiPost } from '../../lib/api';
import { useToast } from '../../lib/toast';
import { ActionButton } from '../../ui/kit';

/** Tells an open HR desk to load again after a decision made in a pop-up. */
export const LEAVE_CHANGED_EVENT = 'bwos:leave-changed';

/** Approve or refuse a leave request, in the alert pop-up and on the HR desk. A refusal needs a reason. */
export function LeaveDecision({ leaveId, onDone }: { leaveId: number; onDone: () => void }) {
  const toast = useToast();
  const [refusing, setRefusing] = useState(false);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState<'Approved' | 'Rejected' | null>(null);

  async function decide(decision: 'Approved' | 'Rejected') {
    setBusy(decision);
    try {
      await apiPost(`/api/hr-desk/leave/${leaveId}/decide`, { decision, note: note.trim() });
      toast.success(decision === 'Approved' ? 'Leave approved. The person has been told.' : 'Leave refused. The person has been told why.');
      window.dispatchEvent(new Event(LEAVE_CHANGED_EVENT));
      onDone();
    } catch (err) {
      toast.error(err);
      // Decided by someone else in the meantime: nothing is left to do here.
      if ((err as { status?: number }).status === 409) {
        window.dispatchEvent(new Event(LEAVE_CHANGED_EVENT));
        onDone();
      }
    } finally {
      setBusy(null);
    }
  }

  if (refusing) {
    return (
      <div className="space-y-2">
        <label className="block text-xs font-semibold" htmlFor={`leave-note-${leaveId}`}>
          Reason (the person sees this)
        </label>
        <textarea
          id={`leave-note-${leaveId}`}
          autoFocus
          rows={2}
          value={note}
          maxLength={500}
          onChange={(e) => setNote(e.target.value)}
          className="w-full rounded-xl border border-[var(--bwos-border,rgba(7,14,26,0.14))] bg-[var(--bwos-surface-2,#F6F4EF)] p-2.5 text-sm"
        />
        <div className="flex flex-wrap gap-2">
          <ActionButton variant="danger" loading={busy === 'Rejected'} disabled={!note.trim()} onClick={() => void decide('Rejected')}>
            Refuse leave
          </ActionButton>
          <ActionButton variant="ghost" onClick={() => setRefusing(false)}>
            Back
          </ActionButton>
        </div>
      </div>
    );
  }
  return (
    <div className="flex flex-wrap gap-2">
      <ActionButton variant="primary" data-testid="leave-approve" loading={busy === 'Approved'} icon={<Check className="h-4 w-4" />} onClick={() => void decide('Approved')}>
        Approve
      </ActionButton>
      <ActionButton data-testid="leave-refuse" icon={<X className="h-4 w-4" />} onClick={() => setRefusing(true)}>
        Refuse
      </ActionButton>
    </div>
  );
}
