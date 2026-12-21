import React, { useState } from 'react';
import { FileUp, Loader2, Paperclip } from 'lucide-react';
import { uploadFile } from '../lib/api';
import { useToast } from '../lib/toast';

export function FormAttachmentField({
  label,
  value,
  onChange,
  entity = 'attachments',
}: {
  label?: string;
  value?: string;
  onChange: (fileUrlOrId: string) => void;
  entity?: string;
}) {
  const toast = useToast();
  const [uploading, setUploading] = useState(false);

  async function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      // Stored as a library file; the field keeps the path that opens it with the signed-in session.
      const res = await uploadFile<{ ok?: boolean; id?: number | string }>('/api/files/upload', file, { entity });
      if (!res?.id) throw new Error('The server did not return the uploaded file');
      onChange(`/api/files/${res.id}`);
      toast.success(`Uploaded ${file.name}`);
    } catch (err) {
      toast.error(err, 'File upload failed');
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className="space-y-1.5">
      {label && <div className="text-xs font-semibold text-[var(--bwos-ink,#070E1A)]">{label}</div>}
      <div className="flex flex-wrap items-center gap-2">
        <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))] text-xs font-medium cursor-pointer hover:border-[#0E6954]">
          {uploading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileUp className="w-3.5 h-3.5 text-[#0E6954]" />}
          <span>{uploading ? 'Uploading…' : 'Attach File'}</span>
          <input type="file" onChange={handleFile} className="sr-only" />
        </label>
        {value && (
          <a
            href={value.startsWith('/api/files/') ? value : undefined}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 text-xs text-[#0E6954] dark:text-[#D7B158] truncate max-w-xs"
          >
            <Paperclip className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{value.startsWith('/api/files/') ? 'Open attached file' : value}</span>
          </a>
        )}
      </div>
    </div>
  );
}
