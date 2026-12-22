// Bank application forms: downloaded from each bank's website and checked every day for a newer copy,
// or uploaded by staff. Any form (or a PDF from the computer) opens in the PDF editor to fill for a client.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Download, FilePlus2, Globe, PenLine, RefreshCw, Trash2, Upload } from 'lucide-react';
import { UAE_BANKS } from '@shared/mortgage/banks';
import { apiDelete, apiGet, apiPost, api, fetchAuthBytes, downloadAuthFile, UPLOAD_TIMEOUT_MS } from '../../lib/api';
import { fmtRelativeTime } from '../../lib/format';
import { useToast } from '../../lib/toast';
import { ActionButton, PageHeader, SectionCard } from '../../ui/kit';
import { PdfFormEditor } from '../../components/pdf/PdfFormEditor';

interface BankForm {
  id: number;
  bankCode: string;
  bankName: string;
  title: string;
  sourceUrl: string;
  fileName: string;
  version: number;
  checkStatus: string;
  checkNote: string;
  lastCheckedAt: string | null;
  lastChangedAt: string | null;
  fileUrl: string;
  createdBy?: number | null;
}

const STATUS_STYLE: Record<string, string> = {
  current: 'bg-emerald-50 text-emerald-800',
  downloaded: 'bg-emerald-50 text-emerald-800',
  updated: 'bg-amber-100 text-amber-900',
  error: 'bg-red-50 text-red-700',
  pending: 'bg-slate-100 text-slate-700',
};
const STATUS_LABEL: Record<string, string> = { current: 'Up to date', downloaded: 'Downloaded', updated: 'Bank updated it', error: 'Check failed', pending: 'Not checked yet' };

export function BankFormsPage() {
  const toast = useToast();
  const [forms, setForms] = useState<BankForm[]>([]);
  const [busy, setBusy] = useState(false);
  const [access, setAccess] = useState({ manage: false, me: 0 });
  const [history, setHistory] = useState<{ id: number; rows: Array<{ version: number; file_name: string; source: string; created_at: string }> } | null>(null);
  const [bankCode, setBankCode] = useState(UAE_BANKS[0]?.key ?? '');
  const [url, setUrl] = useState('');
  const [title, setTitle] = useState('');
  const [editing, setEditing] = useState<{ bytes: ArrayBuffer; name: string } | null>(null);
  const uploadRef = useRef<HTMLInputElement>(null);
  const openRef = useRef<HTMLInputElement>(null);
  const newCopyFor = useRef<BankForm | null>(null);

  const bankName = (code: string) => UAE_BANKS.find((b) => b.key === code)?.name || code;
  const load = () => apiGet<{ forms: BankForm[]; canManage?: boolean; userId?: number }>('/api/bank-forms').then((r) => { setForms(r.forms || []); setAccess({ manage: Boolean(r.canManage), me: Number(r.userId || 0) }); }).catch((e) => toast.error(e));
  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const grouped = useMemo(() => {
    const m = new Map<string, BankForm[]>();
    for (const f of forms) m.set(f.bankName || f.bankCode, [...(m.get(f.bankName || f.bankCode) || []), f]);
    return [...m.entries()];
  }, [forms]);

  async function run(fn: () => Promise<unknown>, ok?: string) {
    setBusy(true);
    try {
      await fn();
      if (ok) toast.success(ok);
      await load();
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  }

  function upload(file: File | undefined) {
    if (!file) return;
    const target = newCopyFor.current;
    newCopyFor.current = null;
    const fd = new FormData();
    if (target) fd.append('formId', String(target.id));
    else {
      fd.append('bankCode', bankCode);
      fd.append('bankName', bankName(bankCode));
      fd.append('title', title || file.name.replace(/\.pdf$/i, ''));
    }
    fd.append('file', file);
    void run(() => api('/api/bank-forms/upload', { method: 'POST', body: fd, timeoutMs: UPLOAD_TIMEOUT_MS }), 'Form uploaded');
  }

  async function openInEditor(f: BankForm) {
    try {
      setEditing({ bytes: await fetchAuthBytes(f.fileUrl), name: f.fileName || `${f.title}.pdf` });
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (e) {
      toast.error(e);
    }
  }

  async function saveToCase(pdf: Uint8Array, name: string) {
    const id = window.prompt('Save the filled form to which case? Enter the case number (ID):');
    if (!id) return;
    const fd = new FormData();
    fd.append('type', 'case');
    fd.append('id', id.trim());
    fd.append('category', 'Bank Application Form');
    fd.append('file', new File([pdf as BlobPart], name, { type: 'application/pdf' }));
    await api('/api/v1/files', { method: 'POST', body: fd, timeoutMs: UPLOAD_TIMEOUT_MS });
    toast.success('Saved to the case files');
  }

  const inputCls = 'h-8 px-2 rounded-lg border border-black/10 bg-white text-xs';

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Bank Application Forms"
        title="Bank Forms & PDF Editor"
        subtitle="Forms are downloaded from each bank's website and checked every day; when a bank changes a form the new copy is stored as the next version. Fill any form in the editor with text, photos, signatures and stamps."
        actions={
          <div className="flex flex-wrap gap-2">
            {access.manage && (
              <ActionButton size="sm" variant="secondary" icon={<RefreshCw className="w-3.5 h-3.5" />} onClick={() => void run(() => apiPost('/api/bank-forms/check-all'), 'All forms checked')} disabled={busy}>
                Check all banks now
              </ActionButton>
            )}
            <ActionButton size="sm" variant="gold" icon={<PenLine className="w-3.5 h-3.5" />} onClick={() => openRef.current?.click()}>
              Edit a PDF from my computer
            </ActionButton>
            <input ref={openRef} type="file" accept="application/pdf" hidden onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) setEditing({ bytes: await f.arrayBuffer(), name: f.name }); }} />
          </div>
        }
      />

      {editing && (
        <SectionCard
          title={`Editing: ${editing.name}`}
          subtitle="Pick a tool, then click on the page. Drag to move, use the corner square to resize."
          actions={<ActionButton size="sm" variant="secondary" onClick={() => setEditing(null)}>Close editor</ActionButton>}
        >
          <PdfFormEditor bytes={editing.bytes} fileName={editing.name} onSaveToCase={saveToCase} />
        </SectionCard>
      )}

      <SectionCard title="Add a bank form" subtitle="Track a bank web address (the PDF, or the bank's forms page), or upload the form you received from the bank.">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <select value={bankCode} onChange={(e) => setBankCode(e.target.value)} className={inputCls} aria-label="Bank">
            {UAE_BANKS.map((b) => (
              <option key={b.key} value={b.key}>{b.name}</option>
            ))}
          </select>
          <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Form name (optional)" className={`${inputCls} w-48`} />
          <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://bank.ae/…/mortgage-application.pdf" className={`${inputCls} flex-1 min-w-[260px]`} />
          <ActionButton size="sm" variant="primary" icon={<Globe className="w-3.5 h-3.5" />} disabled={busy || !url.trim()} onClick={() => void run(async () => { await apiPost('/api/bank-forms/track', { bankCode, bankName: bankName(bankCode), url, title }); setUrl(''); setTitle(''); }, 'Form downloaded and tracked daily')}>
            Track from website
          </ActionButton>
          <ActionButton size="sm" variant="secondary" icon={<Upload className="w-3.5 h-3.5" />} disabled={busy} onClick={() => { newCopyFor.current = null; uploadRef.current?.click(); }}>
            Upload form
          </ActionButton>
          <input ref={uploadRef} type="file" accept="application/pdf" hidden onChange={(e) => { upload(e.target.files?.[0]); e.target.value = ''; }} />
        </div>
      </SectionCard>

      {grouped.length === 0 && <div className="text-center text-xs opacity-70 py-6">No forms yet. {access.manage ? 'Click “Check all banks now” to download the known forms.' : 'They are downloaded every day.'}</div>}
      {grouped.map(([bank, list]) => (
        <SectionCard key={bank} title={bank} subtitle={`${list.length} form${list.length === 1 ? '' : 's'}`}>
          <div className="space-y-2 text-xs">
            {list.map((f) => (
              <div key={f.id} className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex flex-wrap items-center gap-3">
                <div className="min-w-0 flex-1">
                  <div className="font-bold truncate">{f.title}</div>
                  <div className="opacity-70 truncate">
                    {f.version ? `Version ${f.version}` : 'No copy yet'}
                    {f.lastCheckedAt ? ` · checked ${fmtRelativeTime(f.lastCheckedAt)}` : ''}
                    {f.lastChangedAt ? ` · changed ${fmtRelativeTime(f.lastChangedAt)}` : ''}
                    {f.sourceUrl ? ' · ' : ''}
                    {f.sourceUrl && <a href={f.sourceUrl} target="_blank" rel="noreferrer" className="underline">bank website</a>}
                  </div>
                  {f.checkStatus === 'error' && <div className="text-red-700">{f.checkNote}</div>}
                </div>
                <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${STATUS_STYLE[f.checkStatus] || STATUS_STYLE.pending}`}>{STATUS_LABEL[f.checkStatus] || f.checkStatus}</span>
                <div className="flex flex-wrap gap-1.5">
                  {f.fileUrl && (
                    <>
                      <ActionButton size="sm" variant="primary" icon={<PenLine className="w-3.5 h-3.5" />} onClick={() => void openInEditor(f)}>Fill / edit</ActionButton>
                      <ActionButton size="sm" variant="secondary" icon={<Download className="w-3.5 h-3.5" />} onClick={() => void downloadAuthFile(f.fileUrl, f.fileName || 'form.pdf').catch((e) => toast.error(e))}>Download</ActionButton>
                    </>
                  )}
                  {f.sourceUrl && (
                    <ActionButton size="sm" variant="secondary" icon={<RefreshCw className="w-3.5 h-3.5" />} disabled={busy} onClick={() => void run(() => apiPost(`/api/bank-forms/${f.id}/check`), 'Checked')}>Check</ActionButton>
                  )}
                  <ActionButton size="sm" variant="secondary" icon={<FilePlus2 className="w-3.5 h-3.5" />} disabled={busy} onClick={() => { newCopyFor.current = f; uploadRef.current?.click(); }}>New copy</ActionButton>
                  {f.version > 1 && (
                    <ActionButton
                      size="sm"
                      variant="secondary"
                      onClick={() =>
                        history?.id === f.id
                          ? setHistory(null)
                          : void apiGet<{ versions: NonNullable<typeof history>['rows'] }>(`/api/bank-forms/${f.id}/versions`)
                              .then((r) => setHistory({ id: f.id, rows: r.versions || [] }))
                              .catch((e) => toast.error(e))
                      }
                    >
                      Older copies
                    </ActionButton>
                  )}
                  {(access.manage || f.createdBy === access.me) && (
                    <ActionButton size="sm" variant="secondary" icon={<Trash2 className="w-3.5 h-3.5" />} disabled={busy} onClick={() => window.confirm(`Remove ${f.title}?`) && void run(() => apiDelete(`/api/bank-forms/${f.id}`))}>Remove</ActionButton>
                  )}
                </div>
                {history?.id === f.id && (
                  <div className="w-full flex flex-wrap gap-1.5">
                    {history.rows.map((v) => (
                      <ActionButton key={v.version} size="sm" variant="secondary" icon={<Download className="w-3.5 h-3.5" />} onClick={() => void downloadAuthFile(`/api/bank-forms/${f.id}/file?version=${v.version}`, v.file_name || 'form.pdf').catch((e) => toast.error(e))}>
                        Version {v.version} · {fmtRelativeTime(v.created_at)}
                      </ActionButton>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </SectionCard>
      ))}
    </div>
  );
}
