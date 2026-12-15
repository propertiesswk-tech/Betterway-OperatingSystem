import React, { useState } from 'react';
import { Eye, EyeOff, FileDown, Printer } from 'lucide-react';
import { ActionButton, ModalDialog } from '../ui/kit';
import { CorporateFooterBar } from '../ui/kit';

export function FilePreviewGate({
  open,
  onClose,
  title,
  subtitle,
  htmlContent,
  onDownloadPdf,
  onDownloadDocx,
  downloading,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  htmlContent: string;
  onDownloadPdf?: () => Promise<void> | void;
  onDownloadDocx?: () => Promise<void> | void;
  downloading?: boolean;
}) {
  const [hideInternalNotes, setHideInternalNotes] = useState(false);

  const sanitizedPreview = hideInternalNotes
    ? htmlContent.replace(/data-internal-only[^>]*>[\s\S]*?<\/[^>]+>/gi, '')
    : htmlContent;

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title={title}
      subtitle={subtitle || 'Review before printing or exporting sovereign corporate packets'}
      maxWidth="max-w-4xl"
      footer={
        <>
          <ActionButton
            variant="ghost"
            size="sm"
            icon={hideInternalNotes ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
            onClick={() => setHideInternalNotes((v) => !v)}
          >
            {hideInternalNotes ? 'Show Internal Clauses' : 'Hide Internal Clauses'}
          </ActionButton>
          <ActionButton variant="secondary" size="sm" icon={<Printer className="w-4 h-4" />} onClick={() => window.print()}>
            Browser Print
          </ActionButton>
          {onDownloadDocx && (
            <ActionButton
              variant="secondary"
              size="sm"
              loading={downloading}
              icon={<FileDown className="w-4 h-4" />}
              onClick={onDownloadDocx}
            >
              Export DOCX
            </ActionButton>
          )}
          {onDownloadPdf && (
            <ActionButton
              variant="primary"
              size="sm"
              loading={downloading}
              icon={<FileDown className="w-4 h-4" />}
              onClick={onDownloadPdf}
            >
              Download PDF
            </ActionButton>
          )}
        </>
      }
    >
      <div className="rounded-2xl border border-[var(--bwos-border,rgba(7,14,26,0.12))] bg-white text-[#070E1A] p-6 shadow-inner max-h-[60vh] overflow-y-auto">
        <div className="prose prose-sm max-w-none" dangerouslySetInnerHTML={{ __html: sanitizedPreview }} />
        <CorporateFooterBar compact />
      </div>
    </ModalDialog>
  );
}
