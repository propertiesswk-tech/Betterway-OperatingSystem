// One number: what the uploaded file says about it, every report made on it, and the form to report the call.
// Used by the person calling (Cold Calling) and, without the form, by whoever assigned the number (Calling Lists).
import React, { useEffect, useState } from 'react';
import { MessageCircle, Phone } from 'lucide-react';
import { CALL_OUTCOMES, OUTCOME_LABEL } from '@shared/calling-lists';
import { apiGet, apiPost } from '../lib/api';
import { fmtDateTime } from '../lib/format';
import { useToast } from '../lib/toast';
import { ActionButton, ModalDialog } from '../ui/kit';

interface Detail {
  row: { id: number; full_name: string; phone: string; list_name: string; status: string; attempt_count: number };
  details: Array<{ label: string; value: string }>;
  reports: Array<{ id: number; by: string; outcome: string; remarks: string; callbackAt: string | null; at: string }>;
}

const NEEDS_TIME = new Set(['callback', 'follow_up']);
const field = 'h-9 w-full rounded-xl border border-[var(--bwos-border,rgba(7,14,26,0.14))] bg-[var(--bwos-surface-2,#F6F4EF)] px-3 text-xs';

export function CallReportDialog({
  id,
  source,
  readOnly = false,
  hasNext = false,
  onClose,
  onSaved,
}: {
  id: number;
  /** Where the number's details come from: the caller's desk or the manager's list. */
  source: string;
  readOnly?: boolean;
  hasNext?: boolean;
  onClose: () => void;
  onSaved?: (next: boolean) => void;
}) {
  const toast = useToast();
  const [data, setData] = useState<Detail | null>(null);
  const [outcome, setOutcome] = useState('');
  const [remarks, setRemarks] = useState('');
  const [when, setWhen] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    setData(null);
    setOutcome('');
    setRemarks('');
    setWhen('');
    apiGet<Detail>(source)
      .then((d) => live && setData(d))
      .catch((e) => {
        if (!live) return;
        toast.error(e);
        onClose();
      });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, source]);

  async function save(next: boolean) {
    if (!outcome) return toast.warn('Choose how the call went');
    if (outcome === 'callback' && !when) return toast.warn('Choose when to call back');
    setBusy(true);
    try {
      await apiPost(`/api/v1/cold-calling/${id}/log-call`, {
        status: outcome,
        particular_remarks: remarks.trim(),
        // A finished number has no callback left over from before.
        callback_at: NEEDS_TIME.has(outcome) && when ? when : null,
      });
      toast.success('Report saved');
      onSaved?.(next);
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  }

  const digits = data?.row.phone.replace(/\D/g, '') ?? '';
  return (
    <ModalDialog
      open
      onClose={onClose}
      title={data ? data.row.full_name : 'Loading…'}
      subtitle={data ? `${data.row.list_name} · ${OUTCOME_LABEL[data.row.status] ?? data.row.status} · called ${data.row.attempt_count} time${data.row.attempt_count === 1 ? '' : 's'}` : undefined}
      footer={
        <>
          <ActionButton size="sm" onClick={onClose}>
            Close
          </ActionButton>
          {!readOnly && (
            <ActionButton size="sm" variant={hasNext ? 'secondary' : 'primary'} onClick={() => void save(false)} disabled={!data || busy} data-testid="call-report-save">
              Save report
            </ActionButton>
          )}
          {!readOnly && hasNext && (
            <ActionButton size="sm" variant="primary" onClick={() => void save(true)} disabled={!data || busy}>
              Save and next number
            </ActionButton>
          )}
        </>
      }
    >
      {data && (
        <div className="space-y-4 text-xs" data-testid="call-report">
          <div className="flex flex-wrap items-center gap-2">
            <a href={`tel:+${digits}`} className="inline-flex items-center gap-1.5 h-10 px-4 rounded-xl bg-[#0E6954] text-white font-bold text-sm">
              <Phone className="w-4 h-4" /> {data.row.phone}
            </a>
            <a href={`https://wa.me/${digits}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 h-10 px-4 rounded-xl border border-emerald-600/40 text-emerald-700 font-bold">
              <MessageCircle className="w-4 h-4" /> WhatsApp
            </a>
          </div>

          {!readOnly && (
            <div className="space-y-3">
              <div className="font-bold text-sm">How did the call go?</div>
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="Result of the call">
                {CALL_OUTCOMES.map((o) => (
                  <button
                    key={o.value}
                    type="button"
                    aria-pressed={outcome === o.value}
                    onClick={() => setOutcome(o.value)}
                    className={`h-9 px-3 rounded-xl border font-semibold cursor-pointer ${outcome === o.value ? 'bg-[#0E6954] text-white border-[#0E6954]' : 'border-[var(--bwos-border,rgba(7,14,26,0.16))]'}`}
                  >
                    {o.label}
                  </button>
                ))}
              </div>
              {NEEDS_TIME.has(outcome) && (
                <label className="block max-w-xs">
                  <span className="block font-semibold mb-1">Call again on (Dubai time)</span>
                  <input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} className={field} />
                </label>
              )}
              <label className="block">
                <span className="block font-semibold mb-1">What was said</span>
                <textarea rows={3} maxLength={2000} value={remarks} onChange={(e) => setRemarks(e.target.value)} className={`${field} h-auto py-2`} placeholder="Needs, budget, the best time to call…" />
              </label>
            </div>
          )}

          <div>
            <div className="font-bold text-sm mb-1">Reports on this number ({data.reports.length})</div>
            {!data.reports.length && <div className="opacity-70">Nothing has been reported yet.</div>}
            <ul className="divide-y divide-black/5">
              {data.reports.map((r) => (
                <li key={r.id} className="py-2">
                  <div className="flex flex-wrap justify-between gap-x-3">
                    <b>{OUTCOME_LABEL[r.outcome] ?? r.outcome}</b>
                    <span className="opacity-70">
                      {r.by}, {fmtDateTime(r.at)}
                    </span>
                  </div>
                  {r.remarks && <div className="mt-0.5 whitespace-pre-wrap break-words">{r.remarks}</div>}
                  {r.callbackAt && <div className="mt-0.5 opacity-70">Call again: {r.callbackAt.replace('T', ' ').slice(0, 16)}</div>}
                </li>
              ))}
            </ul>
          </div>

          {data.details.length > 0 && (
            <div>
              <div className="font-bold text-sm mb-1">From the uploaded file</div>
              <dl className="grid sm:grid-cols-2 gap-x-4 gap-y-1.5">
                {data.details.map((d, i) => (
                  <div key={i} className="min-w-0">
                    <dt className="opacity-65">{d.label}</dt>
                    <dd dir="auto" className="font-medium break-words">
                      {d.value}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
          )}
        </div>
      )}
    </ModalDialog>
  );
}
