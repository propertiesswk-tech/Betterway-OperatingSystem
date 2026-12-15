import React, { useEffect, useState } from 'react';
import { FileUp, KeyRound, MessageSquarePlus, ShieldCheck } from 'lucide-react';
import { BwLogo } from '../components/BwBrand';
import { apiGet, apiPost, uploadFile } from '../lib/api';
import { fmtMoney } from '../lib/format';
import { ActionButton, CorporateFooterBar, SectionCard, StatusBadge } from '../ui/kit';
import { NoticePanel } from '../components/NoticePanel';

export function PortalPage() {
  const [reference, setReference] = useState('');
  const [phone, setPhone] = useState('');
  const [portalData, setPortalData] = useState<Record<string, unknown> | null>(null);
  const [note, setNote] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    apiGet<Record<string, unknown>>('/api/v1/portal/me')
      .then((res) => {
        if (res?.ok) setPortalData(res);
      })
      .catch(() => undefined);
  }, []);

  async function authenticate(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    try {
      const res = await apiPost<Record<string, unknown>>(
        '/api/v1/portal/auth',
        { case_ref: reference.trim(), phone: phone.trim() },
        { skipAuth: true },
      );
      setPortalData(res);
    } catch {
      setErr('Could not match reference and mobile number. Contact your Betterway Mortgage Advisor.');
    }
  }

  async function sendNote(e: React.FormEvent) {
    e.preventDefault();
    if (!note.trim()) return;
    try {
      await apiPost('/api/v1/portal/notes', { body: note.trim() });
      setNote('');
      setMsg('Message delivered to your Betterway Case Coordinator.');
    } catch {
      setErr('Unable to submit note.');
    }
  }

  async function uploadDoc(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      await uploadFile('/api/v1/portal/documents/file', file);
      setMsg(`Document "${file.name}" encrypted and attached to your case.`);
    } catch {
      setErr('Upload failed. Ensure file size is under 15 MB.');
    }
  }

  return (
    <div className="min-h-screen bg-[var(--bwos-bg,#F1EFE9)] text-[var(--bwos-ink,#070E1A)] p-4 sm:p-8">
      <div className="max-w-3xl mx-auto space-y-6">
        <div className="flex items-center justify-between">
          <BwLogo variant="master" style={{ height: 30 }} />
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0E6954]">
            <ShieldCheck className="w-4 h-4" />
            Borrower Client Portal
          </span>
        </div>

        {err && <NoticePanel tone="error" title="Portal Notice" message={err} />}
        {msg && <NoticePanel tone="success" title="Confirmed" message={msg} />}

        {!portalData ? (
          <SectionCard title="Track Your UAE Mortgage Application" subtitle="Sign in using your Betterway Case Reference and registered UAE mobile number">
            <form onSubmit={authenticate} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold mb-1">Case Reference</label>
                  <input
                    type="text"
                    required
                    value={reference}
                    onChange={(e) => setReference(e.target.value)}
                    placeholder="BW-2026-001"
                    className="w-full h-10 px-3 rounded-xl text-sm bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Registered Mobile</label>
                  <input
                    type="tel"
                    required
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+971 50 000 0000"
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
              title={`Application ${String(portalData.reference_no || portalData.case_ref || 'Active File')}`}
              actions={<StatusBadge status={portalData.stage || portalData.status || 'PRE_APPROVAL'} />}
            >
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)]">
                  <div className="opacity-70">Borrower</div>
                  <div className="font-bold mt-0.5">{String(portalData.client_name || 'Verified Client')}</div>
                </div>
                <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)]">
                  <div className="opacity-70">Requested Financing</div>
                  <div className="font-bold font-mono mt-0.5">{fmtMoney(portalData.loan_amount_aed || 0)}</div>
                </div>
                <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)]">
                  <div className="opacity-70">Selected Lender</div>
                  <div className="font-bold mt-0.5">{String(portalData.bank_name || 'In Review')}</div>
                </div>
              </div>
            </SectionCard>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <SectionCard title="Upload KYC / Income Documents">
                <label className="flex flex-col items-center justify-center p-6 rounded-2xl border-2 border-dashed border-[#0E6954]/35 cursor-pointer hover:bg-[#0E6954]/5 text-center">
                  <FileUp className="w-6 h-6 text-[#0E6954] mb-2" />
                  <span className="text-xs font-semibold">Select Emirates ID, Passport, Bank Statement or Salary Certificate</span>
                  <input type="file" onChange={uploadDoc} className="sr-only" />
                </label>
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
