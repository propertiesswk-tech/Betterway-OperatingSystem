import React, { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CalendarPlus } from 'lucide-react';
import { aed } from '@shared/hr-documents';
import { apiGet, apiPost } from '../../lib/api';
import { fmtDate } from '../../lib/format';
import { extractErrorMessage } from '../../lib/http-messages';
import { useToast } from '../../lib/toast';
import { DocumentPreviewStudio, type StudioDocumentPayload } from '../../components/studio/DocumentPreviewStudio';
import { LEAVE_CHANGED_EVENT, LeaveDecision } from '../../components/hr/LeaveDecision';
import { LeaveRequestDialog } from '../../components/hr/LeaveRequestDialog';
import { CommissionSlipForm, SalaryCertificateForm } from '../../components/hr/IssueDocuments';
import type { HrDocumentRow, IssuedDocument, LeaveBalance, LeaveRequest, MyHrDesk, StaffPay } from '../../components/hr/hr-types';
import { ActionButton, EmptyState, ErrorBox, ModalDialog, PageHeader, SectionCard, SkeletonRows, StatTile, StatusBadge, TabsBar } from '../../ui/kit';
import { useLiveReload } from '../../lib/live';
import { usePaged } from '../../components/paging';

type Tab = 'mine' | 'requests' | 'certificate' | 'slip' | 'documents';

interface TeamLeave {
  requests: LeaveRequest[];
  awayToday: string[];
  staff: Array<{ id: number; name: string }>;
}

const range = (l: Pick<LeaveRequest, 'from' | 'to'>) => (l.from === l.to ? fmtDate(l.from) : `${fmtDate(l.from)} to ${fmtDate(l.to)}`);
const days = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`;

function LeaveList({ rows, showName, onOpen }: { rows: LeaveRequest[]; showName?: boolean; onOpen: (id: number) => void }) {
  const paged = usePaged(rows);

  return (
    <>
      <ul className="divide-y divide-[var(--bwos-border,rgba(7,14,26,0.08))]">
        {paged.rows.map((l) => (
          <li key={l.id}>
            <button type="button" onClick={() => onOpen(l.id)} className="flex w-full flex-wrap items-center justify-between gap-2 py-3 text-left cursor-pointer hover:opacity-80">
              <span className="min-w-0">
                <span className="block text-sm font-semibold">
                  {showName ? `${l.employeeName} · ` : ''}
                  {l.type} · {days(l.days)}
                </span>
                <span className="block text-xs text-[var(--bwos-muted,#5E6B7B)]">
                  {range(l)}
                  {l.approverName ? ` · decided by ${l.approverName}` : ''}
                </span>
              </span>
              <StatusBadge status={l.status} />
            </button>
          </li>
        ))}
      </ul>
      {paged.pager}
    </>
  );
}

/** One request in a pop-up: the details, who else is away, and the decision. */
function LeaveDialog({ id, onClose, onChanged }: { id: number; onClose: () => void; onChanged: () => void }) {
  const toast = useToast();
  const [data, setData] = useState<{ request: LeaveRequest; balance: LeaveBalance; alsoAway: Array<{ name: string; from: string; to: string; status: string }> } | null>(null);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    let stale = false;
    setData(null);
    setError(null);
    apiGet<NonNullable<typeof data>>(`/api/hr-desk/leave/${id}`)
      .then((r) => !stale && setData(r))
      .catch((err) => !stale && setError(err));
    return () => {
      stale = true;
    };
  }, [id]);

  async function cancel() {
    try {
      await apiPost(`/api/hr-desk/leave/${id}/cancel`, {});
      toast.success('Request cancelled');
      onChanged();
      onClose();
    } catch (err) {
      toast.error(err);
    }
  }

  const l = data?.request;
  return (
    <ModalDialog open onClose={onClose} title={l ? `${l.employeeName} · ${l.type} leave` : 'Leave request'} maxWidth="max-w-lg">
      {error ? <ErrorBox message={extractErrorMessage(error)} /> : null}
      {!data && !error ? <SkeletonRows rows={3} /> : null}
      {l && data && (
        <div className="space-y-4 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-semibold">
              {range(l)} · {days(l.days)}
            </p>
            <StatusBadge status={l.status} />
          </div>
          {l.reason && <p className="whitespace-pre-line">{l.reason}</p>}
          {l.type === 'Annual' && (
            <p className="text-[var(--bwos-muted,#5E6B7B)]">
              Annual leave in {data.balance.year}: {data.balance.taken} of {data.balance.entitled} days taken, {data.balance.left} left.
            </p>
          )}
          {data.alsoAway.length > 0 && (
            <div>
              <p className="font-semibold">Away on the same days</p>
              <ul className="text-[var(--bwos-muted,#5E6B7B)]">
                {data.alsoAway.map((a) => (
                  <li key={`${a.name}-${a.from}`}>
                    {a.name}: {range(a)} ({a.status.toLowerCase()})
                  </li>
                ))}
              </ul>
            </div>
          )}
          {l.approverName && (
            <p>
              {l.status} by {l.approverName}
              {l.decisionNote ? `: ${l.decisionNote}` : ''}
            </p>
          )}
          {l.canDecide && (
            <LeaveDecision
              leaveId={l.id}
              onDone={() => {
                onChanged();
                onClose();
              }}
            />
          )}
          {l.canCancel && <ActionButton onClick={() => void cancel()}>Cancel my request</ActionButton>}
        </div>
      )}
    </ModalDialog>
  );
}

function DocumentList({ rows, onOpen, onCancel }: { rows: HrDocumentRow[]; onOpen: (d: HrDocumentRow) => void; onCancel?: (d: HrDocumentRow) => void }) {
  const paged = usePaged(rows);

  return (
    <>
      <ul className="divide-y divide-[var(--bwos-border,rgba(7,14,26,0.08))]">
        {paged.rows.map((d) => (
          <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
            <div className="min-w-0">
              <p className="text-sm font-semibold">
                {d.kind} · {d.employeeName}
              </p>
              <p className="text-xs text-[var(--bwos-muted,#5E6B7B)]">
                {d.docNo} · {fmtDate(d.issueDate)} · {aed(d.amountAed)} · issued by {d.issuedByName || 'HR'}
                {d.cancelReason ? ` · cancelled: ${d.cancelReason}` : ''}
              </p>
            </div>
            <div className="flex items-center gap-2">
              {d.status === 'Cancelled' && <StatusBadge status="Cancelled" />}
              <ActionButton size="sm" onClick={() => onOpen(d)}>
                Open
              </ActionButton>
              {onCancel && d.status === 'Issued' && (
                <ActionButton size="sm" variant="ghost" onClick={() => onCancel(d)}>
                  Cancel
                </ActionButton>
              )}
            </div>
          </li>
        ))}
      </ul>
      {paged.pager}
    </>
  );
}

export function HrDeskPage() {
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const [me, setMe] = useState<MyHrDesk | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [team, setTeam] = useState<TeamLeave | null>(null);
  const [staff, setStaff] = useState<StaffPay[] | null>(null);
  const [issued, setIssued] = useState<HrDocumentRow[] | null>(null);
  const [studio, setStudio] = useState<StudioDocumentPayload | null>(null);
  const [cancelling, setCancelling] = useState<HrDocumentRow | null>(null);
  const [cancelReason, setCancelReason] = useState('');

  const load = useCallback(async () => {
    try {
      const mine = await apiGet<MyHrDesk>('/api/hr-desk/me');
      setMe(mine);
      setError(null);
      const [leave, pay, docs] = await Promise.all([
        mine.canApproveLeave ? apiGet<TeamLeave>('/api/hr-desk/leave') : null,
        mine.canIssueDocuments ? apiGet<{ staff: StaffPay[] }>('/api/hr-desk/staff') : null,
        mine.canIssueDocuments ? apiGet<{ documents: HrDocumentRow[] }>('/api/hr-desk/documents') : null,
      ]);
      setTeam(leave);
      setStaff(pay?.staff ?? null);
      setIssued(docs?.documents ?? null);
    } catch (err) {
      setError(err);
    }
  }, []);

  useEffect(() => {
    void load();
    const again = () => void load();
    window.addEventListener(LEAVE_CHANGED_EVENT, again);
    return () => window.removeEventListener(LEAVE_CHANGED_EVENT, again);
  }, [load]);
  useLiveReload(load, ['hr']);

  const patch = (next: Record<string, string | null>) =>
    setParams(
      (prev) => {
        const p = new URLSearchParams(prev);
        for (const [k, v] of Object.entries(next)) v == null ? p.delete(k) : p.set(k, v);
        return p;
      },
      { replace: true },
    );

  const tabs: Array<{ id: Tab; label: string; count?: number }> = [
    { id: 'mine', label: 'My leave' },
    ...(me?.canApproveLeave ? [{ id: 'requests' as const, label: 'Leave requests', count: me.waiting }] : []),
    ...(me?.canIssueDocuments ? [{ id: 'certificate' as const, label: 'Salary certificate' }, { id: 'slip' as const, label: 'Commission slip' }] : []),
    { id: 'documents', label: me?.canIssueDocuments ? 'Issued documents' : 'My documents' },
  ];
  const asked = params.get('tab') as Tab | null;
  const tab: Tab = tabs.some((t) => t.id === asked) ? asked! : me?.canApproveLeave ? 'requests' : 'mine';
  const leaveId = Number(params.get('leave')) || null;
  const openLeave = (id: number) => patch({ leave: String(id) });

  async function openDocument(d: HrDocumentRow, own: boolean) {
    try {
      const r = await apiGet<{ document: StudioDocumentPayload }>(own ? `/api/hr-desk/me/documents/${d.id}` : `/api/hr-desk/documents/${d.id}`);
      setStudio(r.document);
    } catch (err) {
      toast.error(err);
    }
  }

  async function confirmCancel() {
    if (!cancelling) return;
    try {
      await apiPost(`/api/hr-desk/documents/${cancelling.id}/cancel`, { reason: cancelReason });
      toast.success(`${cancelling.docNo} cancelled`);
      setCancelling(null);
      setCancelReason('');
      void load();
    } catch (err) {
      toast.error(err);
    }
  }

  const onIssued = (doc: IssuedDocument) => {
    toast.success(`${doc.document.referenceCode} created`);
    setStudio(doc.document);
    void load();
  };

  const waiting = team?.requests.filter((l) => l.status === 'Pending') ?? [];
  const decided = team?.requests.filter((l) => l.status !== 'Pending') ?? [];

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="HR & Team"
        title="Leave & HR Documents"
        subtitle={me?.canIssueDocuments ? 'Decide leave, and issue salary certificates and commission slips.' : 'Ask for leave, follow your requests and open the documents HR issued to you.'}
        actions={
          <ActionButton variant="primary" data-testid="new-leave" icon={<CalendarPlus className="h-4 w-4" />} onClick={() => patch({ new: 'leave' })}>
            Request leave
          </ActionButton>
        }
      />
      {error ? <ErrorBox message={extractErrorMessage(error)} onRetry={() => void load()} /> : null}
      {!me && !error ? <SkeletonRows rows={6} /> : null}
      {me && (
        <>
          <TabsBar tabs={tabs} value={tab} onChange={(t) => patch({ tab: t })} />

          {tab === 'mine' && (
            <>
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <StatTile label={`Annual days, ${me.balance.year}`} value={me.balance.entitled} />
                <StatTile label="Taken" value={me.balance.taken} tone="gold" />
                <StatTile label="Waiting for approval" value={me.balance.pending} tone="amber" />
                <StatTile label="Left" value={me.balance.left} tone="emerald" />
              </div>
              <SectionCard title="My requests">
                {me.requests.length ? <LeaveList rows={me.requests} onOpen={openLeave} /> : <EmptyState title="No leave requests yet" description="Choose Request leave to send your first one." />}
              </SectionCard>
            </>
          )}

          {tab === 'requests' && (
            <>
              <SectionCard title={`Waiting for a decision (${waiting.length})`} subtitle={team?.awayToday.length ? `Away today: ${team.awayToday.join(', ')}` : 'Nobody is on approved leave today.'}>
                {!team ? <SkeletonRows rows={3} /> : waiting.length ? <LeaveList rows={waiting} showName onOpen={openLeave} /> : <EmptyState title="No leave requests waiting" />}
              </SectionCard>
              {decided.length > 0 && (
                <SectionCard title="Decided and cancelled">
                  <LeaveList rows={decided} showName onOpen={openLeave} />
                </SectionCard>
              )}
            </>
          )}

          {tab === 'certificate' && (staff ? <SalaryCertificateForm staff={staff} onIssued={onIssued} /> : <SkeletonRows />)}
          {tab === 'slip' && (staff ? <CommissionSlipForm staff={staff} onIssued={onIssued} /> : <SkeletonRows />)}

          {tab === 'documents' && issued && (
            <SectionCard title={`Issued documents (${issued.length})`} subtitle="Opened exactly as they were created. A mistake is cancelled here and issued again under a new number.">
              {issued.length ? (
                <DocumentList rows={issued} onOpen={(d) => void openDocument(d, false)} onCancel={setCancelling} />
              ) : (
                <EmptyState title="No documents issued yet" description="Create a salary certificate or commission slip first." />
              )}
            </SectionCard>
          )}
          {tab === 'documents' && !issued && (
            <SectionCard title="My documents">
              {me.documents.length ? (
                <DocumentList rows={me.documents} onOpen={(d) => void openDocument(d, true)} />
              ) : (
                <EmptyState title="No documents yet" description="Salary certificates and commission slips that HR issues to you appear here." />
              )}
            </SectionCard>
          )}
        </>
      )}

      {params.get('new') === 'leave' && me && (
        <LeaveRequestDialog
          balance={me.balance}
          staff={team?.staff.filter((s) => s.id !== me.employee.id)}
          onClose={() => patch({ new: null })}
          onSent={() => {
            patch({ new: null });
            void load();
          }}
        />
      )}
      {leaveId && <LeaveDialog id={leaveId} onClose={() => patch({ leave: null })} onChanged={() => void load()} />}
      {cancelling && (
        <ModalDialog
          open
          onClose={() => setCancelling(null)}
          title={`Cancel ${cancelling.docNo}`}
          subtitle={`${cancelling.employeeName} will no longer see it. The number stays in the register.`}
          maxWidth="max-w-lg"
          footer={
            <>
              <ActionButton variant="ghost" onClick={() => setCancelling(null)}>
                Keep it
              </ActionButton>
              <ActionButton variant="danger" disabled={cancelReason.trim().length < 3} onClick={() => void confirmCancel()}>
                Cancel document
              </ActionButton>
            </>
          }
        >
          <label className="block space-y-1 text-sm">
            <span className="font-semibold">Reason</span>
            <textarea autoFocus rows={2} maxLength={300} value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} className="w-full rounded-xl border border-[var(--bwos-border,rgba(7,14,26,0.14))] bg-[var(--bwos-surface-2,#F6F4EF)] p-2.5" />
          </label>
        </ModalDialog>
      )}
      {studio && <DocumentPreviewStudio open document={studio} onClose={() => setStudio(null)} />}
    </div>
  );
}
