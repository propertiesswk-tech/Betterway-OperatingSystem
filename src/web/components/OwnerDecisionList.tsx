import React, { useState } from 'react';
import { CheckCircle2, ShieldCheck, XCircle } from 'lucide-react';
import { fmtMoney, fmtRelativeTime } from '../lib/format';
import { type OwnerDecisionItem, submitOwnerDecision } from '../lib/ownerDecisions';
import { useToast } from '../lib/toast';
import { ActionButton, EmptyState, StatusBadge } from '../ui/kit';

export function OwnerDecisionList({
  decisions,
  onDecided,
  compact = false,
}: {
  decisions: OwnerDecisionItem[];
  onDecided?: () => void;
  compact?: boolean;
}) {
  const toast = useToast();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});

  async function handleDecide(item: OwnerDecisionItem, decision: 'APPROVED' | 'REJECTED') {
    setBusyId(`${item.id}:${decision}`);
    try {
      const res = await submitOwnerDecision(item.id, item.kind, decision, notes[item.id]);
      const isPartial = res?.status === 'AWAITING_SECOND_OWNER';
      toast.success(
        isPartial
          ? 'Co-Owner vote recorded (1/2). Waiting for second Co-Owner sign-off.'
          : `${item.title} marked ${decision.toLowerCase()}.`,
      );
      onDecided?.();
    } catch (err) {
      toast.error(err, 'Could not record owner decision');
    } finally {
      setBusyId(null);
    }
  }

  if (!decisions || decisions.length === 0) {
    return (
      <EmptyState
        icon={<CheckCircle2 className="w-5 h-5" />}
        title="You're all caught up"
        description="No pending seals, deletions, master-log overrides, or capital withdrawal requests need owner action right now."
      />
    );
  }

  return (
    <div className="space-y-3" data-testid="owner-decision-list">
      {decisions.map((d) => {
        const wardaState = d.wardaDecision || (d.meta?.warda_decision as string | undefined) || 'PENDING';
        const shabibState = d.shabibDecision || (d.meta?.shabib_decision as string | undefined) || 'PENDING';
        return (
          <div
            key={`${d.kind}-${d.id}`}
            className="rounded-2xl border border-[var(--bwos-border,rgba(7,14,26,0.1))] bg-[var(--bwos-surface,#FFFFFF)] p-4 flex flex-col gap-3 shadow-xs"
          >
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2 mb-1">
                  <span className="px-2 py-0.5 rounded-md bg-[#070E1A] text-[#D7B158] text-[10px] font-bold uppercase tracking-wider">
                    {d.kind.replace(/_/g, ' ')}
                  </span>
                  <StatusBadge status={d.status} />
                  {d.requiresDualQuorum !== false && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[#D7B158]/15 text-[#8F6B17] dark:text-[#D7B158] border border-[#D7B158]/35">
                      <ShieldCheck className="w-3 h-3" />
                      2-of-2 Quorum
                    </span>
                  )}
                </div>
                <div className="text-sm font-bold text-[var(--bwos-ink,#070E1A)]">{d.title}</div>
                {(d.subtitle || d.description) && (
                  <p className="text-xs text-[var(--bwos-muted,#5E6B7B)] mt-0.5">{d.subtitle || d.description}</p>
                )}
              </div>

              <div className="text-left sm:text-right shrink-0">
                {typeof d.amountAed === 'number' && (
                  <div className="text-sm font-bold font-mono text-[#0E6954] dark:text-emerald-300">
                    {fmtMoney(d.amountAed)}
                  </div>
                )}
                <div className="text-[11px] text-[var(--bwos-muted,#5E6B7B)]">
                  {d.requestedBy ? `By ${d.requestedBy}` : 'Staff Request'}{' '}
                  {d.requestedAt ? `• ${fmtRelativeTime(d.requestedAt)}` : ''}
                </div>
              </div>
            </div>

            {!compact && (
              <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--bwos-muted,#5E6B7B)]">
                <span className="px-2 py-0.5 rounded-md bg-[var(--bwos-surface-2,#F6F4EF)]">
                  Warda Kapadia: <strong className="text-[var(--bwos-ink,#070E1A)]">{wardaState}</strong>
                </span>
                <span className="px-2 py-0.5 rounded-md bg-[var(--bwos-surface-2,#F6F4EF)]">
                  Shabib Siraj: <strong className="text-[var(--bwos-ink,#070E1A)]">{shabibState}</strong>
                </span>
              </div>
            )}

            <div className="flex flex-col sm:flex-row sm:items-center gap-2 pt-1">
              {!compact && (
                <input
                  type="text"
                  value={notes[d.id] || ''}
                  onChange={(e) => setNotes((prev) => ({ ...prev, [d.id]: e.target.value }))}
                  placeholder="Optional owner governance note…"
                  className="flex-1 h-9 px-3 rounded-xl text-xs bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.12))] text-[var(--bwos-ink,#070E1A)]"
                />
              )}
              <div className="flex items-center gap-2 justify-end shrink-0">
                <ActionButton
                  variant="danger"
                  size="sm"
                  loading={busyId === `${d.id}:REJECTED`}
                  icon={<XCircle className="w-3.5 h-3.5" />}
                  onClick={() => handleDecide(d, 'REJECTED')}
                >
                  Reject
                </ActionButton>
                <ActionButton
                  variant="primary"
                  size="sm"
                  loading={busyId === `${d.id}:APPROVED`}
                  icon={<CheckCircle2 className="w-3.5 h-3.5" />}
                  onClick={() => handleDecide(d, 'APPROVED')}
                >
                  Approve
                </ActionButton>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
