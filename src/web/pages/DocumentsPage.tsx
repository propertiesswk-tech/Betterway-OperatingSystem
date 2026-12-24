import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Download, Eye, FileUp, FolderArchive, FolderLock, Loader2 } from 'lucide-react';
import { apiGet, downloadAuthFile, ONE_REQUEST_BYTES, uploadFile } from '../lib/api';
import { uploadAnySize } from '../lib/upload';
import { fmtDateTime } from '../lib/format';
import { useToast } from '../lib/toast';
import { sizeLabel } from '../components/RecordFiles';
import { CaseDocPreviewModal, type PreviewDocTarget } from '../components/vault/CaseDocPreviewModal';
import { PageHeader, SectionCard } from '../ui/kit';
import { useLiveReload } from '../lib/live';
import { usePaged } from '../components/paging';

// The library's categories (the attachments record in src/shared/entities/platform.ts).
const CATEGORIES = [
  'General',
  'Emirates ID / Passport',
  'Salary Certificate',
  'Bank Statements',
  'AECB Credit Report',
  'MOU / Form F',
  'Title Deed / Oqood',
  'Valuation Report',
  'Pre-Approval (AIP)',
  'Final Offer Letter (FOL)',
  'Developer NOC',
  'Liability Letter',
  'KYC / AML',
  'Invoice / Bill',
  'Receipt',
  'Other',
];

/** Where a stored file belongs, in words. */
const LINK_LABELS: Record<string, string> = {
  attachments: 'Library',
  leads: 'Enquiry',
  mortgage_cases: 'Deal',
  tasks: 'Task',
  case_logins: 'Case file',
  expenses: 'Expense',
};

interface LibraryFile {
  id: number;
  file_name?: string;
  category?: string;
  link_entity?: string | null;
  link_id?: number | null;
  link_label?: string | null;
  size?: number;
  mime?: string;
  created_at?: string;
}

/** Every stored file the person may open, and uploads to the library. */
export function DocumentsPage() {
  const toast = useToast();
  const [docs, setDocs] = useState<LibraryFile[]>([]);
  const [category, setCategory] = useState('General');
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [preview, setPreview] = useState<PreviewDocTarget | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try {
      const res = await apiGet<{ rows?: LibraryFile[] }>('/api/e/attachments?limit=1000');
      setDocs(res?.rows || []);
    } catch (err) {
      toast.error(err, 'Could not load the files');
    }
  }, [toast]);

  useEffect(() => {
    void load();
  }, [load]);
  useLiveReload(load, ['files']);

  async function onUpload(list: File[]) {
    if (!list.length || progress) return;
    const failed: string[] = [];
    setProgress({ done: 0, total: list.length });
    for (let i = 0; i < list.length; i += 1) {
      const file = list[i]!;
      try {
        if (!file.size) throw new Error('the file is empty');
        if (file.size > ONE_REQUEST_BYTES) await uploadAnySize('document', { entity: 'attachments', category }, file);
        else await uploadFile('/api/files/upload', file, { entity: 'attachments', category });
      } catch (err) {
        failed.push(`${file.name}: ${err instanceof Error ? err.message : String(err)}`);
      }
      setProgress({ done: i + 1, total: list.length });
    }
    setProgress(null);
    const ok = list.length - failed.length;
    if (ok) toast.success(ok === 1 && list.length === 1 ? `Uploaded ${list[0]!.name}` : `Uploaded ${ok} files`);
    if (failed.length) toast.error(failed.join('\n'), failed.length === 1 ? 'A file was not uploaded' : `${failed.length} files were not uploaded`);
    await load();
  }
  const docsPage = usePaged(docs);

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Tools"
        title="All Files & E-Signatures"
        subtitle="Every file you may open, and the documents sent for signature."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link
              to="/company-vault"
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl bg-[#070E1A] text-[#D7B158] border border-[#D7B158]/40 text-xs font-semibold"
            >
              <FolderLock className="w-4 h-4" />
              Company &amp; Staff Documents →
            </Link>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              aria-label="Category for the upload"
              className="h-9 px-2.5 rounded-xl text-xs border bg-[var(--bwos-surface-2,#F6F4EF)]"
            >
              {CATEGORIES.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
            <button
              type="button"
              disabled={Boolean(progress)}
              onClick={() => inputRef.current?.click()}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl bg-[#0E6954] text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
            >
              {progress ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileUp className="w-4 h-4" />}
              {progress ? `Uploading ${Math.min(progress.done + 1, progress.total)} of ${progress.total}…` : 'Upload files'}
            </button>
            <input
              ref={inputRef}
              type="file"
              multiple
              aria-label="Upload files"
              className="sr-only"
              onChange={(e) => {
                const list = e.target.files ? Array.from(e.target.files) : [];
                e.target.value = '';
                void onUpload(list);
              }}
            />
          </div>
        }
      />

      <SectionCard title={`Stored Files (${docs.length})`} subtitle="Any size. Files for a case go on the case itself (Mortgage Applications → Documents).">
        <div className="space-y-2 text-xs" data-testid="documents-library">
          {docs.length === 0 ? (
            <div className="py-8 text-center text-[var(--bwos-muted,#5E6B7B)]">No files yet.</div>
          ) : (
            docsPage.rows.map((d) => {
              const url = `/api/files/${d.id}`;
              const where = LINK_LABELS[String(d.link_entity || 'attachments')] || String(d.link_entity || '').replace(/_/g, ' ');
              return (
                <div key={d.id} className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <FolderArchive className="w-4 h-4 text-[#0E6954] shrink-0" />
                    <div className="min-w-0">
                      <div className="font-bold truncate">{d.file_name || 'File'}</div>
                      <div className="text-[11px] opacity-70">
                        {[d.category, `${where}${d.link_label ? `: ${d.link_label}` : d.link_id ? ` #${d.link_id}` : ''}`, sizeLabel(Number(d.size || 0)), fmtDateTime(d.created_at)]
                          .filter(Boolean)
                          .join(' · ')}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        setPreview({ caseId: '', docId: d.id, docName: d.category || 'File', fileName: d.file_name, mimeType: d.mime, url })
                      }
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white border border-black/15 font-semibold cursor-pointer"
                    >
                      <Eye className="w-3 h-3" /> Open
                    </button>
                    <button
                      type="button"
                      aria-label={`Download ${d.file_name || 'file'}`}
                      onClick={() => downloadAuthFile(url, d.file_name || 'file').catch((err) => toast.error(err))}
                      className="inline-flex items-center px-2 py-1 rounded-lg bg-white border border-black/15 cursor-pointer"
                    >
                      <Download className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
        {docsPage.pager}
      </SectionCard>
      <CaseDocPreviewModal target={preview} onClose={() => setPreview(null)} />
    </div>
  );
}
