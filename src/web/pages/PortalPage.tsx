import React, { useEffect, useState } from 'react';
import { FileUp, KeyRound, MessageSquarePlus, ShieldCheck } from 'lucide-react';
import { BwLogo } from '../components/BwBrand';
import { apiGet, apiPost, uploadFile } from '../lib/api';
import { extractErrorMessage } from '../lib/http-messages';
import { fmtMoney } from '../lib/format';
import { ActionButton, CorporateFooterBar, SectionCard, StatusBadge } from '../ui/kit';
import { NoticePanel } from '../components/NoticePanel';
import { documentOwnerLabel, type CoApplicantInfo } from '../lib/applicants';

interface PortalDocument {
  id: number;
  docKey?: string;
  name: string;
  owner?: string;
  mandatory?: boolean;
  status: string;
  fileName?: string;
}

interface PortalApplication {
  refId: string;
  pipelineStage: string;
  propertyDetails?: {
    community?: string;
    projectOrBuilding?: string;
    propertyValueAed?: number;
    requestedLoanAed?: number;
  };
  mainApplicant?: { fullName?: string };
  coApplicants?: CoApplicantInfo[];
  coBorrower?: CoApplicantInfo | null;
  bankLogins?: Array<{ bankName?: string; status?: string }>;
  documents?: PortalDocument[];
  notes?: Array<{ id?: number; authorName?: string; message?: string; createdAt?: string }>;
}

export function PortalPage() {
  const [refId, setRefId] = useState('');
  const [password, setPassword] = useState('');
  const [application, setApplication] = useState<PortalApplication | null>(null);
  const [selectedDocId, setSelectedDocId] = useState('');
  const [note, setNote] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    apiGet<{ ok?: boolean; authenticated?: boolean; application?: PortalApplication }>('/api/v1/portal/me')
      .then((res) => {
        if (res?.authenticated && res?.application) {
          setApplication(res.application);
          const firstPending = res.application.documents?.find((d) => d.status !== 'Verified') || res.application.documents?.[0];
          if (firstPending) setSelectedDocId(String(firstPending.id));
        }
      })
      .catch(() => undefined);
  }, []);

  async function authenticate(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    try {
      const res = await apiPost<{ ok?: boolean; authenticated?: boolean; application?: PortalApplication }>(
        '/api/v1/portal/auth',
        { refId: refId.trim(), password: password.trim() },
        { skipAuth: true },
      );
      if (res?.application) {
        setApplication(res.application);
        const firstPending = res.application.documents?.find((d) => d.status !== 'Verified') || res.application.documents?.[0];
        if (firstPending) setSelectedDocId(String(firstPending.id));
      }
    } catch (error) {
      setErr(extractErrorMessage(error, 'Invalid Case Reference or portal password.'));
    }
  }

  async function sendNote(e: React.FormEvent) {
    e.preventDefault();
    if (!note.trim()) return;
    setErr(null);
    try {
      const res = await apiPost<{ ok?: boolean; application?: PortalApplication }>('/api/v1/portal/notes', {
        message: note.trim(),
        refId: application?.refId,
      });
      if (res?.application) setApplication(res.application);
      setNote('');
      setMsg('Message delivered to your Betterway Case Coordinator.');
    } catch (error) {
      setErr(extractErrorMessage(error, 'Unable to submit note.'));
    }
  }

  async function uploadDoc(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const docId = selectedDocId || String(application?.documents?.[0]?.id || '');
    if (!docId) {
      setErr('Select a document checklist slot first.');
      return;
    }
    setErr(null);
    try {
      const res = await uploadFile<{ ok?: boolean; application?: PortalApplication }>('/api/v1/portal/documents/file', file, {
        docId,
        refId: application?.refId || '',
      });
      if (res?.application) setApplication(res.application);
      setMsg(`Document "${file.name}" encrypted and attached to your case.`);
    } catch (error) {
      setErr(extractErrorMessage(error, 'Upload failed. Ensure file is PDF/JPG/PNG under 10 MB.'));
    }
  }

  return (
    <div className="min-h-screen bg-[var(--bwos-bg,#F1EFE9)] text-[var(--bwos-ink,#070E1A)] p-4 sm:p-8">
      <div className="max-w-4xl mx-auto space-y-6">
        <div className="flex items-center justify-between">
          <BwLogo variant="master" style={{ height: 30 }} />
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0E6954]">
            <ShieldCheck className="w-4 h-4" />
            Borrower Client Portal
          </span>
        </div>

        {err && <NoticePanel tone="error" title="Portal Notice" message={err} />}
        {msg && <NoticePanel tone="success" title="Confirmed" message={msg} />}

        {!application ? (
          <SectionCard title="Track Your UAE Mortgage Application" subtitle="Sign in using your Betterway Permanent Reference ID (BW-REF-2026-* or BW-LGN-2026-*) and portal password">
            <form onSubmit={authenticate} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold mb-1">Portal Reference ID</label>
                  <input
                    type="text"
                    required
                    value={refId}
                    onChange={(e) => setRefId(e.target.value)}
                    placeholder="BW-REF-2026-XXXXXX"
                    className="w-full h-10 px-3 rounded-xl text-sm font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Portal Password</label>
                  <input
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter temporary or chosen password"
                    className="w-full h-10 px-3 rounded-xl text-sm bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                  />
                </div>
              </div>
              <ActionButton type="submit" variant="primary" icon={<KeyRound className="w-4 h-4" />}>
                Open My Mortgage File
              </ActionButton>
            </form>
          </SectionCard>
        ) : (
          <div className="space-y-4">
            <SectionCard
              title={`Application ${application.refId}`}
              actions={<StatusBadge status={application.pipelineStage} />}
            >
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)]">
                  <div className="opacity-70">Borrower</div>
                  <div className="font-bold mt-0.5">{application.mainApplicant?.fullName || 'Verified Client'}</div>
                </div>
                <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)]">
                  <div className="opacity-70">Requested Financing</div>
                  <div className="font-bold font-mono mt-0.5">{fmtMoney(application.propertyDetails?.requestedLoanAed || 0)}</div>
                </div>
                <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)]">
                  <div className="opacity-70">Property</div>
                  <div className="font-bold mt-0.5">
                    {application.propertyDetails?.community || application.propertyDetails?.projectOrBuilding || 'UAE Property'}
                  </div>
                </div>
              </div>
            </SectionCard>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <SectionCard title="Upload KYC / Income Documents">
                <div className="space-y-3">
                  <select
                    value={selectedDocId}
                    onChange={(e) => setSelectedDocId(e.target.value)}
                    className="w-full h-9 px-3 rounded-xl text-xs bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                  >
                    {(application.documents || []).map((doc) => (
                      <option key={doc.id} value={String(doc.id)}>
                        {doc.owner ? `${documentOwnerLabel(doc.owner, application)} — ` : ''}
                        {doc.name} ({doc.status})
                      </option>
                    ))}
                  </select>
                  <label className="flex flex-col items-center justify-center p-5 rounded-2xl border-2 border-dashed border-[#0E6954]/35 cursor-pointer hover:bg-[#0E6954]/5 text-center">
                    <FileUp className="w-6 h-6 text-[#0E6954] mb-2" />
                    <span className="text-xs font-semibold">Select PDF / JPG / PNG (Max 10 MB)</span>
                    <input type="file" onChange={uploadDoc} className="sr-only" />
                  </label>
                </div>
              </SectionCard>

              <SectionCard title="Message Your Case Desk">
                <form onSubmit={sendNote} className="space-y-2.5">
                  <textarea
                    rows={3}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="Ask a question about valuation, FOL or DLD dates…"
                    className="w-full p-2.5 rounded-xl text-xs bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                  />
                  <ActionButton type="submit" variant="primary" size="sm" icon={<MessageSquarePlus className="w-3.5 h-3.5" />}>
                    Send to Coordinator
                  </ActionButton>
                </form>
              </SectionCard>
            </div>
          </div>
        )}

        <CorporateFooterBar />
      </div>
    </div>
  );
}
