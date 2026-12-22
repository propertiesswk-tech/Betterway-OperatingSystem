import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Download, Eye, FileUp, Loader2, Paperclip, Trash2 } from 'lucide-react';
import { apiDelete, apiGet, downloadAuthFile, ONE_REQUEST_BYTES, uploadFile } from '../lib/api';
import { uploadAnySize } from '../lib/upload';
import { fmtDateTime } from '../lib/format';
import { useToast } from '../lib/toast';
import { CaseDocPreviewModal, type PreviewDocTarget } from './vault/CaseDocPreviewModal';
import { useLiveReload } from '../lib/live';

/** Records that carry files: the same names as the server's `/api/v1/files?type=` and the phone app. */
export type RecordFileType = 'task' | 'enquiry' | 'case' | 'case_file' | 'approval';

export interface RecordFileItem {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  category: string;
  uploadedAt: string;
  uploadedBy: string;
  url: string;
  checklist?: boolean;
  canDelete: boolean;
}

/** Same limit as the server (record files and case documents). */


export function sizeLabel(bytes: number): string {
  if (!bytes) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Every file on a record, as in the phone app: add several at once (or drop them here), open each in
 * its own format, download, and remove the ones you added. Used on enquiries, deals, tasks and case files.
 */
export function RecordFiles({
  type,
  id,
  title = 'Files',
  category,
  excludeChecklist,
  hint,
}: {
  type: RecordFileType;
  id: string | number | null | undefined;
  title?: string;
  category?: string;
  /** A case file lists its checklist documents in the Document Vault; this keeps only the other files. */
  excludeChecklist?: boolean;
  hint?: string;
}) {
  const toast = useToast();
  const recordId = id === null || id === undefined ? '' : String(id);
  const [files, setFiles] = useState<RecordFileItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const [preview, setPreview] = useState<PreviewDocTarget | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    if (!recordId) return;
    try {
      const res = await apiGet<{ files?: RecordFileItem[] }>(`/api/v1/files?type=${type}&id=${encodeURIComponent(recordId)}`);
      setFiles(res?.files ?? []);
    } catch (err) {
      toast.error(err, 'Could not load the files');
    } finally {
      setLoading(false);
    }
  }, [recordId, type, toast]);

  useEffect(() => {
    setLoading(true);
    setFiles([]);
    void load();
  }, [load]);
  useLiveReload(load, ['files']);

  async function addFiles(list: FileList | File[] | null) {
    const picked = Array.from(list ?? []);
    if (!picked.length || !recordId || progress) return;
    const failed: string[] = [];
    setProgress({ done: 0, total: picked.length });
    for (let i = 0; i < picked.length; i += 1) {
      const file = picked[i]!;
      try {
        if (!file.size) throw new Error('the file is empty');
        const target = { type, id: recordId, ...(category ? { category } : {}) };
        if (file.size > ONE_REQUEST_BYTES) await uploadAnySize('record-file', target, file);
        else await uploadFile('/api/v1/files', file, target);
      } catch (err) {
        failed.push(`${file.name}: ${err instanceof Error ? err.message : String(err)}`);
      }
      setProgress({ done: i + 1, total: picked.length });
    }
    setProgress(null);
    const ok = picked.length - failed.length;
    if (ok) toast.success(ok === 1 ? `Added ${picked.length === 1 ? picked[0]!.name : '1 file'}` : `Added ${ok} files`);
    if (failed.length) toast.error(failed.join('\n'), failed.length === 1 ? 'A file was not added' : `${failed.length} files were not added`);
    await load();
  }

  async function remove(f: RecordFileItem) {
    if (!window.confirm(`Remove ${f.name}?`)) return;
    try {
      await apiDelete(f.url);
      toast.success(`Removed ${f.name}`);
      await load();
    } catch (err) {
      toast.error(err);
    }
  }

  const shown = files.filter((f) => !(excludeChecklist && f.checklist));

  return (
    <div
      data-testid={`record-files-${type}`}
      className={`rounded-xl border p-3 space-y-2 text-xs transition-colors ${
        dragging ? 'border-[#0E6954] bg-[#0E6954]/5' : 'border-[var(--bwos-border,rgba(7,14,26,0.1))]'
      }`}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes('Files')) return;
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        void addFiles(e.dataTransfer.files);
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="inline-flex items-center gap-1.5 font-bold text-[13px]">
            <Paperclip className="w-3.5 h-3.5 text-[#0E6954]" /> {title} ({shown.length})
          </div>
          <div className="text-[11px] opacity-70">{hint || 'PDF, photos, Word, Excel and other documents of any size. Drop files here or add them.'}</div>
        </div>
        <button
          type="button"
          disabled={!recordId || Boolean(progress)}
          onClick={() => inputRef.current?.click()}
          className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-[#0E6954] text-white font-semibold cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
        >
          {progress ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileUp className="w-3.5 h-3.5" />}
          {progress ? `Uploading ${progress.done + 1 > progress.total ? progress.total : progress.done + 1} of ${progress.total}…` : 'Add files'}
        </button>
        <input
          ref={inputRef}
          type="file"
          multiple
          className="sr-only"
          aria-label={`Add files to ${title}`}
          onChange={(e) => {
            const list = e.target.files ? Array.from(e.target.files) : [];
            e.target.value = '';
            void addFiles(list);
          }}
        />
      </div>

      {loading ? (
        <div className="py-3 text-center opacity-60">Loading files…</div>
      ) : shown.length === 0 ? (
        <div className="py-3 text-center opacity-60">No files yet.</div>
      ) : (
        <ul className="space-y-1.5">
          {shown.map((f) => (
            <li key={f.id} className="p-2.5 rounded-lg bg-[var(--bwos-surface-2,#F6F4EF)] flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="font-semibold truncate max-w-[26rem]">{f.name}</div>
                <div className="text-[10.5px] opacity-70">
                  {[f.category, sizeLabel(f.sizeBytes), f.uploadedBy, fmtDateTime(f.uploadedAt)].filter(Boolean).join(' · ')}
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setPreview({ caseId: '', docId: f.id, docName: f.category || title, fileName: f.name, mimeType: f.mimeType, url: f.url })}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white border border-black/15 font-semibold cursor-pointer"
                >
                  <Eye className="w-3 h-3" /> Open
                </button>
                <button
                  type="button"
                  onClick={() => downloadAuthFile(f.url, f.name).catch((err) => toast.error(err))}
                  aria-label={`Download ${f.name}`}
                  className="inline-flex items-center px-2 py-1 rounded-lg bg-white border border-black/15 cursor-pointer"
                >
                  <Download className="w-3 h-3" />
                </button>
                {f.canDelete && !f.checklist && (
                  <button
                    type="button"
                    onClick={() => void remove(f)}
                    aria-label={`Remove ${f.name}`}
                    className="inline-flex items-center px-2 py-1 rounded-lg bg-white border border-black/15 hover:border-rose-500 hover:text-rose-600 cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      <CaseDocPreviewModal target={preview} onClose={() => setPreview(null)} />
    </div>
  );
}
