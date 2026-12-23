import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, FileCheck2, FileUp, FolderOpen, Home, Landmark, MessagesSquare, RotateCcw } from 'lucide-react';
import { apiGet, apiPost, uploadFile } from '../../lib/api';
import { ApiHttpError, extractErrorMessage } from '../../lib/http-messages';
import { fmtDateTime, fmtMoney } from '../../lib/format';
import { documentOwnerLabel } from '../../lib/applicants';
import { ActionButton, EmptyState, PageHeader, SectionCard, StatTile, StatusBadge } from '../../ui/kit';
import { Conversation } from '../../components/portal/Conversation';
import { PortalFrame, type PortalNavGroup } from '../../components/portal/PortalFrame';
import { readSeen, usePolling, usePortalPopups, writeSeen, type PortalPopup } from '../../components/portal/live';
import { CASE_STEPS, caseStepFor } from '../../../shared/case-steps';
import { STAGE_ORDER_MAP, normalizePipelineStageCode } from '../../../shared/mortgage/workflow';
import type { ClientApplication, ClientDocument } from './types';

type View = 'home' | 'documents' | 'messages';
type Seen = { message: number; step: string; banks: Record<string, string>; docs: Record<string, string> };

const DOC_STATE: Record<string, { label: string; className: string }> = {
  pending: { label: 'Needed', className: 'bg-amber-100 text-amber-900' },
  rejected: { label: 'Please send again', className: 'bg-rose-100 text-rose-800' },
  uploaded: { label: 'Received', className: 'bg-[#E8EEF7] text-[#24406B]' },
  verified: { label: 'Checked', className: 'bg-[#EDF7F4] text-[#0E6954]' },
};
const docState = (d: ClientDocument) => DOC_STATE[String(d.status).toLowerCase()] ?? DOC_STATE.pending;
const toSend = (d: ClientDocument) => ['pending', 'rejected'].includes(String(d.status).toLowerCase());
const stepOf = (stage: string) => caseStepFor(STAGE_ORDER_MAP[normalizePipelineStageCode(stage)]);

const seenOf = (a: ClientApplication): Seen => ({
  message: Math.max(0, ...(a.notes ?? []).filter((n) => n.authorType === 'staff').map((n) => Number(n.id))),
  step: stepOf(a.pipelineStage).key,
  banks: Object.fromEntries((a.bankApplications ?? []).map((b) => [b.bankName, b.status])),
  docs: Object.fromEntries((a.documents ?? []).map((d) => [d.id, d.status])),
});

function newsSince(seen: Seen, a: ClientApplication, go: (v: View) => void, reading: View): PortalPopup[] {
  const out: PortalPopup[] = [];
  const answer = (a.notes ?? []).filter((n) => n.authorType === 'staff' && Number(n.id) > seen.message).at(-1);
  if (answer && reading !== 'messages') {
    out.push({ key: `message:${answer.id}`, tone: 'emerald', icon: MessagesSquare, label: 'New message', title: `${answer.authorName} wrote to you`, body: answer.message, openLabel: 'Open messages', onOpen: () => go('messages') });
  }
  const step = stepOf(a.pipelineStage);
  if (step.key !== seen.step) out.push({ key: `step:${step.key}`, tone: 'gold', icon: Check, label: 'Your mortgage moved forward', title: step.short, body: step.client, openLabel: 'See my application', onOpen: () => go('home') });
  for (const b of a.bankApplications ?? []) {
    if (b.bankName && seen.banks[b.bankName] !== b.status) out.push({ key: `bank:${b.bankName}:${b.status}`, tone: 'navy', icon: Landmark, label: 'Bank update', title: `${b.bankName}: ${b.status}`, openLabel: 'See my application', onOpen: () => go('home') });
  }
  const again = (a.documents ?? []).filter((d) => d.status === 'rejected' && seen.docs[d.id] !== 'rejected');
  const asked = (a.documents ?? []).filter((d) => d.status === 'pending' && !(d.id in seen.docs));
  if (again.length) out.push({ key: `docs:again:${again.map((d) => d.id)}`, tone: 'red', icon: RotateCcw, label: 'Please send again', title: again.map((d) => d.name).join(', '), body: 'The document could not be used. Please upload a clear, complete copy.', openLabel: 'Open documents', onOpen: () => go('documents') });
  if (asked.length) out.push({ key: `docs:new:${asked.map((d) => d.id)}`, tone: 'amber', icon: FileUp, label: 'Document needed', title: asked.map((d) => d.name).join(', '), openLabel: 'Open documents', onOpen: () => go('documents') });
  return out;
}

export function ClientPortal({ first, justApplied, onSignOut }: { first: ClientApplication; justApplied: boolean; onSignOut: () => void }) {
  const [app, setApp] = useState(first);
  const [view, setView] = useState<View>('home');
  const popups = usePortalPopups();
  const reading = useRef(view);
  reading.current = view;
  const seenKey = `bw_client_seen_${first.refId}`;

  const go = useCallback((v: View) => {
    setView(v);
    document.querySelector('.bwos-main')?.scrollTo({ top: 0 });
  }, []);

  const last = useRef('');
  const take = useCallback(
    (a: ClientApplication) => {
      const state = JSON.stringify(a);
      if (state === last.current) return;
      last.current = state;
      setApp(a);
      const seen = readSeen<Seen>(seenKey);
      if (seen) popups.push(newsSince(seen, a, go, reading.current));
      writeSeen(seenKey, seenOf(a));
    },
    [go, popups.push, seenKey],
  );

  usePolling(() => {
    apiGet<{ application?: ClientApplication }>('/api/v1/portal/me', { skipAuth: true })
      .then((r) => r.application && take(r.application))
      .catch((e) => {
        if (e instanceof ApiHttpError && (e.status === 401 || e.status === 403)) onSignOut();
      });
  });

  useEffect(() => {
    document.title = 'My mortgage · Betterway';
    if (justApplied) {
      popups.push([{ key: 'applied', tone: 'emerald', icon: FileCheck2, label: 'Application received', title: `Your reference is ${first.permanentRef}`, body: 'Please keep it: you sign in with it and your password. An adviser calls you within one working day. To go faster, upload your documents now.', openLabel: 'Upload documents', onOpen: () => go('documents') }]);
    }
    // Shown once, when the page opens.
  }, []);

  const docs = app.documents ?? [];
  const needed = docs.filter(toSend);
  const nav: PortalNavGroup[] = [
    {
      title: 'My mortgage',
      items: [
        { id: 'home', label: 'My application', icon: Home },
        { id: 'documents', label: 'Documents', icon: FolderOpen, count: needed.length },
        { id: 'messages', label: 'Messages', icon: MessagesSquare },
      ],
    },
  ];

  return (
    <>
      <PortalFrame
        guide="/hub/client"
        badge="Client portal"
        who={app.mainApplicant?.fullName || 'My mortgage'}
        note={app.permanentRef}
        nav={nav}
        current={view}
        onGo={(id) => go(id as View)}
        onSignOut={onSignOut}
        topAction={<ActionButton onClick={() => go('messages')} icon={<MessagesSquare className="h-3.5 w-3.5" />}>Messages</ActionButton>}
      >
        {view === 'home' && <HomeView app={app} needed={needed.length} go={go} />}
        {view === 'documents' && <DocumentsView app={app} onChange={take} />}
        {view === 'messages' && (
          <div className="space-y-6">
            <PageHeader eyebrow="My mortgage" title="Messages" subtitle="Everything you write here goes to the people working on your case." />
            <SectionCard title={app.advisorName ? `${app.advisorName} and the case team` : 'Your case team'}>
              <Conversation
                messages={(app.notes ?? []).map((n) => ({ id: n.id, mine: n.authorType === 'client', author: n.authorName, body: n.message, at: n.createdAt }))}
                placeholder="Write your message or question."
                emptyTitle="No messages yet"
                emptyText="Ask about a document, a date or a bank. Your adviser answers here."
                onSend={async (message) => {
                  const r = await apiPost<{ application: ClientApplication }>('/api/v1/portal/notes', { message, refId: app.refId }, { skipAuth: true });
                  take(r.application);
                }}
              />
            </SectionCard>
          </div>
        )}
      </PortalFrame>
      {popups.element}
    </>
  );
}

function HomeView({ app, needed, go }: { app: ClientApplication; needed: number; go: (v: View) => void }) {
  const now = stepOf(app.pipelineStage);
  const idx = CASE_STEPS.indexOf(now);
  // The first day each step was reached.
  const dates = useMemo(() => {
    const m = new Map<string, string>();
    for (const h of app.stageHistory ?? []) {
      const k = stepOf(h.stage).key;
      if (!m.has(k)) m.set(k, h.updatedAt);
    }
    return m;
  }, [app.stageHistory]);
  const p = app.propertyDetails ?? {};
  const first = (app.mainApplicant?.fullName || '').split(/\s+/)[0];
  return (
    <div className="space-y-6">
      <PageHeader eyebrow={`Reference ${app.permanentRef}`} title={first ? `Hello ${first}` : 'My application'} subtitle={now.client} />
      {needed > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4">
          <p className="text-sm font-semibold text-amber-950">{needed === 1 ? 'We still need one document from you.' : `We still need ${needed} documents from you.`}</p>
          <ActionButton variant="primary" onClick={() => go('documents')} icon={<FileUp className="h-3.5 w-3.5" />}>Upload documents</ActionButton>
        </div>
      )}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <StatTile label="Loan you asked for" value={fmtMoney(p.requestedLoanAed || 0)} tone="emerald" />
        <StatTile label="Property price" value={fmtMoney(p.propertyValueAed || 0)} tone="gold" />
        <StatTile label="Property" value={<span className="font-sans text-base">{p.projectOrBuilding || p.community || p.emirate || 'Not chosen yet'}</span>} tone="navy" hint={app.advisorName ? `Your adviser: ${app.advisorName}` : undefined} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <SectionCard title="Where your mortgage is">
          <ol>
            {CASE_STEPS.map((s, i) => {
              const done = i < idx || (i === idx && s.key === 'disbursed');
              const active = i === idx && !done;
              return (
                <li key={s.key} aria-current={active ? 'step' : undefined} className="relative flex gap-3 pb-5 last:pb-0">
                  {i < CASE_STEPS.length - 1 && <span aria-hidden="true" className={`absolute left-[11px] top-7 bottom-1 w-px ${i < idx ? 'bg-[#0E6954]' : 'bg-[var(--bwos-border,rgba(7,14,26,0.14))]'}`} />}
                  <span aria-hidden="true" className={`mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full border-2 ${done ? 'border-[#0E6954] bg-[#0E6954] text-white' : active ? 'border-[#0E6954] bg-white' : 'border-[var(--bwos-border,rgba(7,14,26,0.2))] bg-white'}`}>
                    {done ? <Check className="h-3.5 w-3.5" /> : active ? <span className="h-2.5 w-2.5 rounded-full bg-[#0E6954]" /> : null}
                  </span>
                  <div className="min-w-0">
                    <p className={`text-sm ${done || active ? 'font-semibold' : 'text-[var(--bwos-muted,#5E6B7B)]'}`}>
                      {s.short}
                      {dates.get(s.key) && (done || active) && <span className="ml-2 text-xs font-normal text-[var(--bwos-muted,#5E6B7B)]">{fmtDateTime(dates.get(s.key)!)}</span>}
                    </p>
                    {active && <p className="mt-0.5 text-xs leading-relaxed text-[var(--bwos-muted,#5E6B7B)]">{s.client}</p>}
                  </div>
                </li>
              );
            })}
          </ol>
        </SectionCard>
        <SectionCard title="Banks" subtitle="Where we applied for you">
          {(app.bankApplications ?? []).length === 0 ? (
            <EmptyState icon={<Landmark className="h-5 w-5" />} title="No bank yet" description="As soon as we send your application to a bank, you see it here with its answer." />
          ) : (
            <ul className="divide-y divide-[var(--bwos-border,rgba(7,14,26,0.08))]">
              {app.bankApplications!.map((b) => (
                <li key={b.bankName} className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                  <div>
                    <p className="text-sm font-semibold">{b.bankName}</p>
                    {b.appliedAt && <p className="text-xs text-[var(--bwos-muted,#5E6B7B)]">Sent {fmtDateTime(b.appliedAt)}</p>}
                  </div>
                  <StatusBadge status={b.status} />
                </li>
              ))}
            </ul>
          )}
        </SectionCard>
      </div>
    </div>
  );
}

function DocumentsView({ app, onChange }: { app: ClientApplication; onChange: (a: ClientApplication) => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const groups = useMemo(() => {
    const m = new Map<string, ClientDocument[]>();
    for (const d of app.documents ?? []) {
      const k = d.owner ? documentOwnerLabel(d.owner, app) : 'Documents';
      m.set(k, [...(m.get(k) ?? []), d]);
    }
    return [...m.entries()].map(([k, list]) => [k, [...list].sort((a, b) => Number(toSend(b)) - Number(toSend(a)))] as const);
  }, [app]);

  async function send(d: ClientDocument, file?: File) {
    if (!file) return;
    setBusy(d.id);
    setErr(null);
    try {
      const r = await uploadFile<{ application?: ClientApplication }>('/api/v1/portal/documents/file', file, { docId: d.id, refId: app.refId });
      if (r.application) onChange(r.application);
    } catch (e) {
      setErr(`${d.name}: ${extractErrorMessage(e, 'the file was not sent. Use a PDF, JPG or PNG up to 10 MB.')}`);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader eyebrow="My mortgage" title="Documents" subtitle="Upload a clear photo or a PDF next to each line. PDF, JPG or PNG, up to 10 MB each." />
      {err && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{err}</p>}
      {groups.length === 0 && <SectionCard><EmptyState icon={<FolderOpen className="h-5 w-5" />} title="Nothing needed yet" description="Your adviser adds the list of documents here." /></SectionCard>}
      {groups.map(([title, list]) => (
        <SectionCard key={title} title={title} subtitle={`${list.filter((d) => !toSend(d)).length} of ${list.length} received`} noPad>
          <ul className="divide-y divide-[var(--bwos-border,rgba(7,14,26,0.08))]">
            {list.map((d) => {
              const s = docState(d);
              return (
                <li key={d.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 md:px-5">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold">{d.name}{!d.mandatory && <span className="ml-1.5 text-xs font-normal text-[var(--bwos-muted,#5E6B7B)]">if you have it</span>}</p>
                    {d.fileName && <p className="truncate text-xs text-[var(--bwos-muted,#5E6B7B)]">{d.fileName}</p>}
                  </div>
                  <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${s.className}`}>{s.label}</span>
                  {String(d.status).toLowerCase() !== 'verified' && (
                    <label className={`inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold focus-within:ring-2 focus-within:ring-[#0E6954]/40 ${toSend(d) ? 'border-transparent bg-[#0E6954] text-white hover:bg-[#0b5645]' : 'border-[var(--bwos-border,rgba(7,14,26,0.14))] hover:bg-black/[0.04]'} ${busy ? 'pointer-events-none opacity-60' : ''}`}>
                      <FileUp className="h-3.5 w-3.5" aria-hidden="true" />
                      {busy === d.id ? 'Sending…' : toSend(d) ? 'Upload' : 'Replace'}
                      <input
                        type="file"
                        accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
                        className="sr-only"
                        aria-label={`Upload ${d.name}`}
                        disabled={busy !== null}
                        onChange={(e) => {
                          void send(d, e.target.files?.[0]);
                          e.target.value = '';
                        }}
                      />
                    </label>
                  )}
                </li>
              );
            })}
          </ul>
        </SectionCard>
      ))}
    </div>
  );
}
