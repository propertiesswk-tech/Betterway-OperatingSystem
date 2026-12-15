import React, { useMemo, useState } from 'react';
import DOMPurify from 'dompurify';
import { Eye, EyeOff, FileDown, Printer } from 'lucide-react';
import { ActionButton, CorporateFooterBar, ModalDialog } from '../ui/kit';

export interface PreviewCustomization {
  show?: {
    header?: boolean;
    watermark?: boolean;
    seal?: boolean;
    signature?: boolean;
    pageNumbers?: boolean;
  };
}

export function FilePreviewGate({
  open,
  onClose,
  title,
  subtitle,
  htmlContent,
  customization,
  onChangeCustomization,
  onDownloadPdf,
  onDownloadDocx,
  downloading,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  htmlContent: string;
  customization?: PreviewCustomization;
  onChangeCustomization?: (next: PreviewCustomization) => void;
  onDownloadPdf?: () => Promise<void> | void;
  onDownloadDocx?: () => Promise<void> | void;
  downloading?: boolean;
}) {
  const [hideInternalNotes, setHideInternalNotes] = useState(false);

  const sanitizedPreview = useMemo(() => {
    const clean = DOMPurify.sanitize(htmlContent || '', {
      USE_PROFILES: { html: true },
      FORBID_TAGS: ['script', 'iframe', 'object', 'embed', 'form'],
    });
    if (!hideInternalNotes || typeof DOMParser === 'undefined') return clean;
    const doc = new DOMParser().parseFromString(clean, 'text/html');
    doc.querySelectorAll('[data-internal-only]').forEach((el) => el.remove());
    return doc.body.innerHTML;
  }, [htmlContent, hideInternalNotes]);

  const showCfg = customization?.show || {
    header: true,
    watermark: true,
    seal: true,
    signature: true,
    pageNumbers: true,
  };

  function toggleFlag(key: keyof NonNullable<PreviewCustomization['show']>) {
    if (!onChangeCustomization) return;
    onChangeCustomization({
      ...customization,
      show: {
        ...showCfg,
        [key]: !(showCfg[key] ?? true),
      },
    });
  }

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
      <div className="space-y-3">
        {onChangeCustomization && (
          <div className="flex flex-wrap items-center gap-3 text-xs px-3 py-2 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.08))]">
            <span className="font-semibold text-[var(--bwos-muted,#516075)]">Packet Layers:</span>
            {(['header', 'watermark', 'seal', 'signature', 'pageNumbers'] as const).map((k) => (
              <label key={k} className="inline-flex items-center gap-1.5 cursor-pointer capitalize">
                <input
                  type="checkbox"
                  checked={showCfg[k] ?? true}
                  onChange={() => toggleFlag(k)}
                  className="accent-[#0E6954]"
                />
                <span>{k === 'pageNumbers' ? 'Page Numbers' : k}</span>
              </label>
            ))}
          </div>
        )}
        <div className="rounded-2xl border border-[var(--bwos-border,rgba(7,14,26,0.12))] bg-white text-[#070E1A] p-6 shadow-inner max-h-[60vh] overflow-y-auto">
          <div className="prose prose-sm max-w-none" dangerouslySetInnerHTML={{ __html: sanitizedPreview }} />
          <CorporateFooterBar compact />
        </div>
      </div>
    </ModalDialog>
  );
}
