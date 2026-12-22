import React, { useState } from 'react';
import { LEAVE_TYPES, isIsoDate, leaveDays } from '@shared/hr-documents';
import { apiPost } from '../../lib/api';
import { useToast } from '../../lib/toast';
import { ActionButton, ModalDialog } from '../../ui/kit';
import type { LeaveBalance } from './hr-types';

export const HR_INPUT =
  'h-10 w-full rounded-xl border border-[var(--bwos-border,rgba(7,14,26,0.14))] bg-[var(--bwos-surface-2,#F6F4EF)] px-3 text-sm text-[var(--bwos-ink,#070E1A)]';

export function HrField({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="block space-y-1">
      <span className="block text-xs font-semibold">{label}</span>
      {children}
      {hint && <span className="block text-[11px] text-[var(--bwos-muted,#5E6B7B)]">{hint}</span>}
    </label>
  );
}

/** The leave form. HR, Office Admin and Owners can also enter leave for someone else. */
export function LeaveRequestDialog({
  balance,
  staff,
  onClose,
  onSent,
}: {
  balance: LeaveBalance | null;
  staff?: Array<{ id: number; name: string }>;
  onClose: () => void;
  onSent: () => void;
}) {
  const toast = useToast();
  const [employeeId, setEmployeeId] = useState('');
  const [type, setType] = useState<string>(LEAVE_TYPES[0]);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  const days = isIsoDate(from) && isIsoDate(to) && to >= from ? leaveDays(from, to) : 0;
  const over = !employeeId && type === 'Annual' && balance != null && from.slice(0, 4) === String(balance.year) && days > balance.left;

  async function send(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await apiPost('/api/hr-desk/leave', { type, from, to, reason, ...(employeeId ? { employeeId: Number(employeeId) } : {}) });
      toast.success('Leave request sent. HR, Office Admin and the owners have been alerted.');
      onSent();
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <ModalDialog open onClose={onClose} title="Leave request" subtitle="HR, Office Admin and the owners get a pop-up and can approve it at once." maxWidth="max-w-lg">
      <form onSubmit={send} className="space-y-4" data-testid="leave-form">
        {staff && staff.length > 0 && (
          <HrField label="For">
            <select value={employeeId} onChange={(e) => setEmployeeId(e.target.value)} className={HR_INPUT}>
              <option value="">Myself</option>
              {staff.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </HrField>
        )}
        <HrField label="Type of leave">
          <select value={type} onChange={(e) => setType(e.target.value)} className={HR_INPUT} name="type">
            {LEAVE_TYPES.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        </HrField>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <HrField label="First day">
            <input required type="date" name="from" value={from} onChange={(e) => setFrom(e.target.value)} className={HR_INPUT} />
          </HrField>
          <HrField label="Last day">
            <input required type="date" name="to" min={from || undefined} value={to} onChange={(e) => setTo(e.target.value)} className={HR_INPUT} />
          </HrField>
        </div>
        <p className="text-sm font-semibold" aria-live="polite">
          {days ? `${days} calendar ${days === 1 ? 'day' : 'days'}` : 'Choose the first and last day'}
          {over && balance ? <span className="block text-xs font-normal text-amber-700 dark:text-amber-300">You have {balance.left} annual days left this year. The approver will see that this goes over it.</span> : null}
        </p>
        <HrField label="Reason" hint={type === 'Sick' ? 'Give the medical certificate to HR within three working days.' : undefined}>
          <textarea name="reason" rows={3} maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} className={`${HR_INPUT} h-auto py-2`} />
        </HrField>
        <div className="flex justify-end gap-2">
          <ActionButton variant="ghost" onClick={onClose}>
            Close
          </ActionButton>
          <ActionButton type="submit" variant="primary" loading={busy} disabled={!days}>
            Send request
          </ActionButton>
        </div>
      </form>
    </ModalDialog>
  );
}
