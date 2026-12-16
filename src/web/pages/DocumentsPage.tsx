import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { FileUp, FolderArchive, FolderLock } from 'lucide-react';
import { apiGet, uploadFile } from '../lib/api';
import { fmtDateTime } from '../lib/format';
import { useToast } from '../lib/toast';
import { PageHeader, SectionCard, StatusBadge } from '../ui/kit';

export function DocumentsPage() {
  const toast = useToast();
  const [docs, setDocs] = useState<Array<Record<string, unknown>>>([]);

  async function load() {
    try {
      const res = await apiGet<{ rows?: Array<Record<string, unknown>>; files?: Array<Record<string, unknown>> }>('/api/e/attachments');
      setDocs(res?.rows || res?.files || []);
    } catch {
      // fallback empty
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function onUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      await uploadFile('/api/files', file, { entity: 'documents' });
      toast.success(`Uploaded ${file.name}`);
      load();
    } catch (err) {
      toast.error(err);
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Encrypted Vault"
        title="Documents & KYC Repository"
        subtitle="Emirates ID, Passports, Salary Certificates, Title Deeds & Bank Offer Letters."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link
              to="/company-vault"
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl bg-[#070E1A] text-[#D7B158] border border-[#D7B158]/40 text-xs font-semibold"
            >
              <FolderLock className="w-4 h-4" />
              Open Company &amp; Staff Vault →
            </Link>
            <label className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl bg-[#0E6954] text-white text-xs font-semibold cursor-pointer">
              <FileUp className="w-4 h-4" />
              Upload Document
              <input type="file" onChange={onUpload} className="sr-only" />
            </label>
          </div>
        }
      />

      <SectionCard title={`Stored Files (${docs.length})`}>
        <div className="space-y-2 text-xs">
          {docs.length === 0 ? (
            <div className="py-8 text-center text-[var(--bwos-muted,#5E6B7B)]">No documents uploaded yet.</div>
          ) : (
            docs.map((d, i) => (
              <div
                key={String(d.id || i)}
                className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex items-center justify-between gap-2"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <FolderArchive className="w-4 h-4 text-[#0E6954] shrink-0" />
                  <div className="min-w-0">
                    <div className="font-bold truncate">{String(d.title || d.name || d.filename || 'Document')}</div>
                    <div className="text-[11px] opacity-70">{fmtDateTime(d.created_at)}</div>
                  </div>
                </div>
                <StatusBadge status={d.status || 'VERIFIED'} />
              </div>
            ))
          )}
        </div>
      </SectionCard>
    </div>
  );
}
