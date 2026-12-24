import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, ExternalLink, ShieldCheck, XCircle } from 'lucide-react';
import { fmtMoney, fmtRelativeTime } from '../lib/format';
import { type OwnerDecisionItem, submitOwnerDecision } from '../lib/ownerDecisions';
import { useToast } from '../lib/toast';
import { ActionButton, EmptyState, StatusBadge } from '../ui/kit';
import { usePaged } from './paging';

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
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});

  async function handleDecide(item: OwnerDecisionItem, decision: 'APPROVED' | 'REJECTED') {
    const key = `${item.kind}-${item.id}`;
    setBusyKey(`${key}:${decision}`);
    try {
      const res = await submitOwnerDecision(item.id, item.kind, decision, notes[key]);
      const isPartial =
        res?.approval?.status === 'OWNER_1_APPROVED' || res?.status === 'Owner 1 Approved';
      toast.success(
        isPartial
          ? 'Co-Owner vote recorded (1/2). Waiting for second Co-Owner sign-off.'
          : `${item.title} marked ${decision.toLowerCase()}.`,
      );
      onDecided?.();
    } catch (err) {
      toast.error(err, 'Could not record owner decision');
    } finally {
      setBusyKey(null);
    }
  }

  const decisionsPage = usePaged(decisions);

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
    <>
      <div className="space-y-3" data-testid="owner-decision-list">
        {decisionsPage.rows.map((d) => {
          const key = `${d.kind}-${d.id}`;
          return (
            <div
              key={key}
              className="rounded-2xl border border-[var(--bwos-border,rgba(7,14,26,0.1))] bg-[var(--bwos-surface,#FFFFFF)] p-4 flex flex-col gap-3 shadow-xs"
            >
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2 mb-1">
                    <span className="px-2 py-0.5 rounded-md bg-[#070E1A] text-[#D7B158] text-[10px] font-bold uppercase tracking-wider">
                      {d.kind_label || d.kind.replace(/_/g, ' ')}
                    </span>
                    <StatusBadge status={d.status} />
                    {d.approval_mode === '2_OF_2' && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[#D7B158]/15 text-[#8F6B17] dark:text-[#D7B158] border border-[#D7B158]/35">
                        <ShieldCheck className="w-3 h-3" />
                        Both Owners
                      </span>
                    )}
                  </div>
                  <div className="text-sm font-bold text-[var(--bwos-ink,#070E1A)]">{d.title}</div>
                  {d.detail && (
                    <p className="text-xs text-[var(--bwos-muted,#516075)] mt-0.5">{d.detail}</p>
                  )}
                </div>

                <div className="text-left sm:text-right shrink-0">
                  {typeof d.amount_aed === 'number' && (
                    <div className="text-sm font-bold font-mono text-[#0E6954] dark:text-emerald-300">
                      {fmtMoney(d.amount_aed)}
                    </div>
                  )}
                  <div className="text-[11px] text-[var(--bwos-muted,#516075)]">
                    {d.requested_by ? `By ${d.requested_by}` : 'Staff Request'}{' '}
                    {d.requested_at ? `• ${fmtRelativeTime(d.requested_at)}` : ''}
                  </div>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center gap-2 pt-1">
                {!compact && (
                  <input
                    type="text"
                    value={notes[key] || ''}
                    onChange={(e) => setNotes((prev) => ({ ...prev, [key]: e.target.value }))}
                    placeholder="Optional owner governance note…"
                    className="flex-1 h-9 px-3 rounded-xl text-xs bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.12))] text-[var(--bwos-ink,#070E1A)]"
                  />
                )}
                <div className="flex items-center gap-2 justify-end shrink-0">
                  {d.open_link && (
                    <Link
                      to={d.open_link}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-[#0E6954] dark:text-[#D7B158] hover:underline"
                    >
                      See details <ExternalLink className="w-3 h-3" />
                    </Link>
                  )}
                  <ActionButton
                    variant="danger"
                    size="sm"
                    loading={busyKey === `${key}:REJECTED`}
                    icon={<XCircle className="w-3.5 h-3.5" />}
                    onClick={() => handleDecide(d, 'REJECTED')}
                  >
                    Reject
                  </ActionButton>
                  <ActionButton
                    variant="primary"
                    size="sm"
                    loading={busyKey === `${key}:APPROVED`}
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
      {decisionsPage.pager}
    </>
  );
}
