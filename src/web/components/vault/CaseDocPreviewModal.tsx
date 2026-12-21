import React, { useEffect, useState } from 'react';
import { Download, FileText, Loader2, X } from 'lucide-react';
import { downloadAuthFile, getDeviceId, getToken } from '../../lib/api';
import { CorporateActionButton } from '../motion/CorporatePrimitives21';

export interface PreviewDocTarget {
  caseId: string | number;
  docId: string | number;
  docName: string;
  fileName?: string;
  mimeType?: string;
  /** Any other signed-in file path (record files, library files); the case document path is used when not set. */
  url?: string;
}

function previewPath(target: PreviewDocTarget): string {
  return (
    target.url ||
    `/api/v1/case-logins/${encodeURIComponent(String(target.caseId))}/documents/${encodeURIComponent(String(target.docId))}/file`
  );
}

/** Authenticated inline PDF / Image preview modal for Case Login Vault files. */
export function CaseDocPreviewModal({
  target,
  onClose,
}: {
  target: PreviewDocTarget | null;
  onClose: () => void;
}) {
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [mime, setMime] = useState<string>('application/pdf');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!target) return;
    let active = true;
    let createdUrl: string | null = null;
    setLoading(true);
    setError(null);
    setBlobUrl(null);

    const headers = new Headers({
      'X-BW-Client': 'web',
      'X-BW-Device': getDeviceId(),
    });
    const token = getToken();
    if (token) headers.set('Authorization', `Bearer ${token}`);

    const url = previewPath(target);
    fetch(url, { method: 'GET', headers, credentials: 'include' })
      .then(async (res) => {
        if (!res.ok) throw new Error(`File preview failed (HTTP ${res.status})`);
        const ct = res.headers.get('content-type') || target.mimeType || 'application/octet-stream';
        const blob = await res.blob();
        if (!active) return;
        createdUrl = URL.createObjectURL(blob);
        setMime(ct);
        setBlobUrl(createdUrl);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Unable to load file');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [target]);

  if (!target) return null;

  const isImage = mime.startsWith('image/');
  const isPdf = mime.includes('pdf');
  const fileEndpoint = previewPath(target);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Document Preview"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-xs p-3"
    >
      <div className="w-full max-w-4xl h-[85vh] rounded-2xl bg-[var(--bwos-surface,#FFFFFF)] border border-[#D7B158]/40 shadow-2xl flex flex-col overflow-hidden">
        <div className="px-4 py-3 bg-[#070E1A] text-white flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <FileText className="w-4 h-4 text-[#D7B158] shrink-0" />
            <div className="min-w-0">
              <div className="text-xs font-bold truncate">{target.docName}</div>
              <div className="text-[10.5px] text-slate-300 truncate">{target.fileName || 'Uploaded Document'}</div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <CorporateActionButton
              variant="gold"
              size="sm"
              icon={<Download className="w-3.5 h-3.5" />}
              onClick={() => downloadAuthFile(fileEndpoint, target.fileName || 'document.pdf')}
            >
              Download
            </CorporateActionButton>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Preview"
              className="p-1.5 rounded-lg text-white/80 hover:text-white hover:bg-white/10 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 bg-[#EAE6DC] flex items-center justify-center overflow-auto p-4">
          {loading && (
            <div className="flex items-center gap-2 text-xs font-semibold text-[#070E1A]">
              <Loader2 className="w-4 h-4 animate-spin text-[#0E6954]" /> Loading secure document…
            </div>
          )}
          {!loading && error && (
            <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs">{error}</div>
          )}
          {!loading && !error && blobUrl && isImage && (
            <img src={blobUrl} alt={target.docName} className="max-h-full max-w-full rounded-xl shadow-md object-contain" />
          )}
          {!loading && !error && blobUrl && isPdf && (
            <iframe title={target.docName} src={blobUrl} className="w-full h-full rounded-xl bg-white border" />
          )}
          {!loading && !error && blobUrl && !isImage && !isPdf && (
            <div className="p-6 rounded-2xl bg-white border text-center space-y-3 text-xs">
              <div className="font-bold">Inline preview is available for PDF and images.</div>
              <p className="opacity-75">File type: {mime}</p>
              <CorporateActionButton
                variant="primary"
                size="sm"
                icon={<Download className="w-3.5 h-3.5" />}
                onClick={() => downloadAuthFile(fileEndpoint, target.fileName || 'document')}
              >
                Download File
              </CorporateActionButton>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
