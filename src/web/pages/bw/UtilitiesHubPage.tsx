import React, { useState } from 'react';
import { Download, FileSpreadsheet, ScanText } from 'lucide-react';
import { apiPost, downloadAuthFile } from '../../lib/api';
import { useToast } from '../../lib/toast';
import { ActionButton, PageHeader, SectionCard } from '../../ui/kit';

export function UtilitiesHubPage() {
  const toast = useToast();
  const [textHint, setTextHint] = useState('');
  const [extractedText, setExtractedText] = useState<string>('');
  const [note, setNote] = useState<string>('');

  async function runOcr(e: React.FormEvent) {
    e.preventDefault();
    try {
      const res = await apiPost<{ extractedText?: string; note?: string }>('/api/utilities/ocr', { textHint });
      setExtractedText(res?.extractedText || '');
      setNote(res?.note || 'Extracted');
      toast.success('Document data normalized');
    } catch (err) {
      toast.error(err);
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader eyebrow="Brokerage Utilities" title="Excel, Master Backup & Document OCR Hub" />
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <SectionCard title="Master Brokerage Workbook Export" actions={<FileSpreadsheet className="w-4 h-4 text-[#0E6954]" />}>
          <p className="text-xs text-[var(--bwos-muted,#516075)] mb-4">
            Export an encrypted-ledger multi-sheet Excel backup covering active deals, borrower leads, 24 lender rates, and bank case logins.
          </p>
          <ActionButton
            variant="primary"
            icon={<Download className="w-4 h-4" />}
            onClick={() => downloadAuthFile('/api/utilities/master-backup-excel', 'Betterway-Master-Backup.xlsx')}
          >
            Download Master Excel (.xlsx)
          </ActionButton>
        </SectionCard>

        <SectionCard title="Emirates ID / Salary Text Extractor (OCR)" actions={<ScanText className="w-4 h-4 text-[#0E6954]" />}>
          <form onSubmit={runOcr} className="space-y-3 text-xs">
            <textarea
              rows={3}
              value={textHint}
              onChange={(e) => setTextHint(e.target.value)}
              placeholder="Paste raw Emirates ID / Salary Certificate text to normalize…"
              className="w-full p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
            />
            <ActionButton type="submit" variant="secondary" size="sm">
              Extract Fields
            </ActionButton>
          </form>
          {extractedText && (
            <div className="mt-3 p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] text-xs space-y-1">
              <div className="font-bold text-[#0E6954]">{note}</div>
              <div className="font-mono whitespace-pre-wrap">{extractedText}</div>
            </div>
          )}
        </SectionCard>
      </div>
    </div>
  );
}
