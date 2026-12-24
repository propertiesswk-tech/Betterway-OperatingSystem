import React, { useEffect, useRef, useState } from 'react';
import mammoth from 'mammoth';
import DOMPurify from 'dompurify';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  BookOpen,
  FileDown,
  FileText,
  FileUp,
  Heading1,
  Heading2,
  Heading3,
  Italic,
  List,
  ListOrdered,
  PenTool,
  Printer,
  Save,
  ShieldCheck,
  Table2,
  Trash2,
  Underline,
} from 'lucide-react';
import { DOCUMENT_STUDIO_TEMPLATES } from '@shared/mortgage/document-studio-templates';
import {
  BW_COMPANY_EMAIL,
  BW_COMPANY_NAME,
  BW_COMPANY_PHONE,
  BW_DET_LICENCE,
  BW_DUL_NUMBER,
} from '@shared/corporate-footer';
import { apiDelete, apiGet, apiPatch, apiPost } from '../../lib/api';
import { useMeta } from '../../lib/meta';
import { useToast } from '../../lib/toast';
import {
  buildStandaloneLetterheadHtml,
  LETTERHEAD_PRESETS,
  type LetterheadPreset,
} from '../../components/studio/CorporateLetterheadShell';
import {
  DocumentPreviewStudio,
  type StudioDocumentPayload,
} from '../../components/studio/DocumentPreviewStudio';
import { ActionButton, PageHeader, SectionCard } from '../../ui/kit';
import { usePaged } from '../../components/paging';

interface WordDocRecord {
  id: number;
  title: string;
  html_content?: string;
  rtl?: number | boolean;
  include_letterhead?: number | boolean;
  updated_at?: string;
}

const DEFAULT_HTML = `<h2>Reasons for approval</h2>
<p>Dear Mortgage Credit Team,</p>
<p>Please find below the verified borrower profile, CBUAE 50% DBR compliance summary, and liquidity mitigants prepared by <strong>Betterway Mortgage Broker L.L.C</strong>.</p>
<ul>
  <li>Verified UAE Salary &amp; Credit Bureau (AECB) clearance attached.</li>
  <li>Equity down payment and Dubai Land Department (DLD) closing fees verified in liquid UAE accounts.</li>
</ul>`;

export function WordStudioPage() {
  const toast = useToast();
  const { user } = useMeta();
  const editorRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [docs, setDocs] = useState<WordDocRecord[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [title, setTitle] = useState('Underwriting Exception Justification Memo');
  const [refCode, setRefCode] = useState(`BW-REF-${new Date().getFullYear()}-000101`);
  const [rtl, setRtl] = useState(false);
  const [letterheadPreset, setLetterheadPreset] = useState<LetterheadPreset>('executive-difc');
  const [busy, setBusy] = useState(false);
  const [studioOpen, setStudioOpen] = useState(false);
  const [studioDoc, setStudioDoc] = useState<StudioDocumentPayload | null>(null);
  const [htmlSnapshot, setHtmlSnapshot] = useState<string>(DEFAULT_HTML);

  async function load() {
    try {
      const res = await apiGet<{ documents?: WordDocRecord[] }>('/api/utilities/word');
      setDocs(Array.isArray(res?.documents) ? res.documents : []);
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    load();
    if (editorRef.current && !editorRef.current.innerHTML) {
      editorRef.current.innerHTML = DOMPurify.sanitize(DEFAULT_HTML);
    }
  }, []);

  function syncHtml() {
    if (!editorRef.current) return '';
    const clean = DOMPurify.sanitize(editorRef.current.innerHTML);
    setHtmlSnapshot(clean);
    return clean;
  }

  function execCmd(command: string, value?: string) {
    editorRef.current?.focus();
    try {
      document.execCommand(command, false, value);
    } catch {
      // fallback ignored
    }
    syncHtml();
  }

  function insertHtmlAtCursor(html: string) {
    editorRef.current?.focus();
    const safe = DOMPurify.sanitize(html);
    try {
      document.execCommand('insertHTML', false, safe);
    } catch {
      if (editorRef.current) editorRef.current.innerHTML += safe;
    }
    syncHtml();
  }

  function insertTable() {
    insertHtmlAtCursor(
      `<table style="width:100%;border-collapse:collapse;margin:12px 0;font-size:12px">
        <thead><tr style="background:#070E1A;color:#FFFFFF"><th style="border:1px solid #DEDAD0;padding:6px">Item</th><th style="border:1px solid #DEDAD0;padding:6px">Details</th><th style="border:1px solid #DEDAD0;padding:6px">AED Amount</th></tr></thead>
        <tbody><tr><td style="border:1px solid #DEDAD0;padding:6px">Mortgage Facility</td><td style="border:1px solid #DEDAD0;padding:6px">Fixed 3-Year Rate</td><td style="border:1px solid #DEDAD0;padding:6px">2,000,000</td></tr></tbody>
      </table><p></p>`,
    );
  }

  function insertPermanentRefBadge() {
    insertHtmlAtCursor(
      `&nbsp;<span style="display:inline-block;padding:2px 8px;border-radius:4px;background:#070E1A;color:#D7B158;border:1px solid #D7B158;font-family:monospace;font-size:11px;font-weight:700">${refCode}</span>&nbsp;`,
    );
  }

  function insertCorporateSignatureBlock() {
    const advisor = user?.name || 'Betterway Advisory Desk';
    const email = user?.email || BW_COMPANY_EMAIL;
    insertHtmlAtCursor(
      `<div style="margin-top:20px;padding-top:12px;border-top:2px solid #D7B158">
        <p style="margin:0;font-weight:700;color:#070E1A">${advisor}</p>
        <p style="margin:2px 0 0;font-size:12px;color:#0E6954">${BW_COMPANY_NAME}</p>
        <p style="margin:2px 0 0;font-size:11px;color:#516075">DET Licence ${BW_DET_LICENCE} · DUL ${BW_DUL_NUMBER} · ${BW_COMPANY_PHONE} · ${email}</p>
      </div>`,
    );
  }

  function insertCorporateTemplate(tplId: string) {
    const tpl = DOCUMENT_STUDIO_TEMPLATES.find((t) => t.id === tplId);
    if (!tpl) return;
    setTitle(tpl.title);
    const formatted = tpl.body_template
      .split(/\n\n+/)
      .map((para) => `<p>${para.replace(/</g, '&lt;').replace(/\n/g, '<br/>')}</p>`)
      .join('');
    if (editorRef.current) {
      editorRef.current.innerHTML = DOMPurify.sanitize(formatted);
      syncHtml();
    }
    toast.success(`Inserted template: ${tpl.code}`);
  }

  async function handleImportDocx(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    try {
      const arrayBuffer = await file.arrayBuffer();
      const result = await mammoth.convertToHtml({ arrayBuffer });
      const clean = DOMPurify.sanitize(result.value || '<p>Imported document was empty.</p>');
      if (editorRef.current) {
        editorRef.current.innerHTML = clean;
      }
      setHtmlSnapshot(clean);
      setTitle(file.name.replace(/\.docx?$/i, ''));
      toast.success(`Imported ${file.name} via Mammoth`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to parse .docx file');
    } finally {
      setBusy(false);
      e.target.value = '';
    }
  }

  async function saveDraft(e?: React.FormEvent) {
    e?.preventDefault();
    const content = syncHtml();
    setBusy(true);
    try {
      if (selectedId) {
        await apiPatch(`/api/utilities/word/${selectedId}`, {
          title: title.trim() || 'Untitled Document',
          html_content: content,
          rtl,
          include_letterhead: true,
        });
        toast.success('Draft updated in Write a Letter');
      } else {
        const res = await apiPost<{ document?: { id?: number } }>('/api/utilities/word', {
          title: title.trim() || 'Untitled Document',
          html_content: content,
          rtl,
          include_letterhead: true,
        });
        if (res?.document?.id) setSelectedId(res.document.id);
        toast.success('Draft saved to Write a Letter');
      }
      try {
        localStorage.setItem('bwos_word_studio_last_draft', JSON.stringify({ title, refCode, content, rtl }));
      } catch {
        // ignore storage quota
      }
      load();
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  }

  async function deleteDoc(id: number) {
    try {
      await apiDelete(`/api/utilities/word/${id}`);
      if (selectedId === id) setSelectedId(null);
      toast.success('Draft moved to archive');
      load();
    } catch (err) {
      toast.error(err);
    }
  }

  function extractPlainText(html: string): string {
    const div = document.createElement('div');
    div.innerHTML = DOMPurify.sanitize(html);
    return div.innerText || div.textContent || '';
  }

  function exportWordDoc() {
    const content = syncHtml();
    const plain = extractPlainText(content);
    const fullHtml = buildStandaloneLetterheadHtml({
      docTitle: title || 'Betterway Corporate Document',
      docCategory: 'CORPORATE WORD STUDIO',
      referenceCode: refCode,
      issueDate: new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }),
      advisorName: user?.name || 'Betterway Advisory Desk',
      advisorEmail: user?.email || BW_COMPANY_EMAIL,
      preset: letterheadPreset,
      visualStyle: 'emerald-gold',
      sections: [{ title: 'Document Content', type: 'text', text: plain }],
      forWord: true,
    });
    const blob = new Blob(['\ufeff', fullHtml], { type: 'application/msword;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(title || 'betterway-letter').replace(/[^a-zA-Z0-9_-]+/g, '-')}.doc`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 10000);
    toast.success('Word (.doc) downloaded on Betterway letterhead');
  }

  function openPrintPreview() {
    const content = syncHtml();
    const plain = extractPlainText(content);
    setStudioDoc({
      title: title || 'Betterway Corporate Document',
      docCategory: 'CORPORATE WORD STUDIO',
      referenceCode: refCode,
      advisorName: user?.name || 'Betterway Advisory Desk',
      advisorEmail: user?.email || BW_COMPANY_EMAIL,
      sections: [{ id: 'content', title: 'Document Body', type: 'text', text: plain }],
    });
    setStudioOpen(true);
  }
  const docsPage = usePaged(docs, { open: selectedId });

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Tools"
        title="Write a Letter"
        subtitle="Write a letter or memo, open a Word file, add the case number, and save it as PDF or Word."
        actions={
          <div className="flex flex-wrap gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept=".docx"
              className="hidden"
              onChange={handleImportDocx}
            />
            <ActionButton
              variant="secondary"
              size="sm"
              loading={busy}
              icon={<FileUp className="w-3.5 h-3.5" />}
              onClick={() => fileInputRef.current?.click()}
            >
              Import .docx
            </ActionButton>
            <ActionButton variant="secondary" size="sm" icon={<FileDown className="w-3.5 h-3.5" />} onClick={exportWordDoc}>
              Export Word (.doc)
            </ActionButton>
            <ActionButton variant="gold" size="sm" icon={<Printer className="w-3.5 h-3.5" />} onClick={openPrintPreview}>
              Print or save as PDF
            </ActionButton>
          </div>
        }
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Main Rich Editor */}
        <div className="lg:col-span-8 xl:col-span-9 space-y-4">
          <SectionCard
            title="Rich Corporate Document Editor"
            actions={<BookOpen className="w-4 h-4 text-[#0E6954]" />}
          >
            <div className="space-y-3 text-xs">
              {/* Document Meta Row */}
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                <input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Document title…"
                  className="sm:col-span-5 h-10 px-3 rounded-xl font-bold bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                />
                <input
                  value={refCode}
                  onChange={(e) => setRefCode(e.target.value.toUpperCase())}
                  placeholder="BW-REF-2026-000101"
                  className="sm:col-span-3 h-10 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                />
                <select
                  value={letterheadPreset}
                  onChange={(e) => setLetterheadPreset(e.target.value as LetterheadPreset)}
                  aria-label="Letterhead Preset"
                  className="sm:col-span-4 h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                >
                  {LETTERHEAD_PRESETS.map((p) => (
                    <option key={p.id} value={p.id}>
                      Letterhead: {p.label}
                    </option>
                  ))}
                </select>
              </div>

              {/* Insert from 40 Corporate Templates */}
              <div className="flex flex-wrap items-center gap-2">
                <select
                  defaultValue=""
                  onChange={(e) => {
                    if (e.target.value) insertCorporateTemplate(e.target.value);
                    e.target.value = '';
                  }}
                  className="flex-1 min-w-52 h-9 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[#0E6954]/30 font-semibold"
                >
                  <option value="">Insert from 40 Corporate Mortgage Templates…</option>
                  {DOCUMENT_STUDIO_TEMPLATES.map((t) => (
                    <option key={t.id} value={t.id}>
                      [{t.code}] {t.title}
                    </option>
                  ))}
                </select>
                <label className="inline-flex items-center gap-1.5 px-3 h-9 rounded-xl border border-[var(--bwos-border,rgba(7,14,26,0.14))] cursor-pointer font-semibold">
                  <input type="checkbox" checked={rtl} onChange={(e) => setRtl(e.target.checked)} className="accent-[#0E6954]" />
                  <span>Arabic RTL</span>
                </label>
              </div>

              {/* Formatting Toolbar */}
              <div className="flex flex-wrap items-center gap-1 p-2 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.12))]">
                <button type="button" onClick={() => execCmd('formatBlock', 'H1')} title="Heading 1" className="p-1.5 rounded-lg hover:bg-black/10 cursor-pointer"><Heading1 className="w-4 h-4" /></button>
                <button type="button" onClick={() => execCmd('formatBlock', 'H2')} title="Heading 2" className="p-1.5 rounded-lg hover:bg-black/10 cursor-pointer"><Heading2 className="w-4 h-4" /></button>
                <button type="button" onClick={() => execCmd('formatBlock', 'H3')} title="Heading 3" className="p-1.5 rounded-lg hover:bg-black/10 cursor-pointer"><Heading3 className="w-4 h-4" /></button>
                <span className="w-px h-5 bg-black/15 mx-1" />
                <button type="button" onClick={() => execCmd('bold')} title="Bold" className="p-1.5 rounded-lg hover:bg-black/10 cursor-pointer"><Bold className="w-4 h-4" /></button>
                <button type="button" onClick={() => execCmd('italic')} title="Italic" className="p-1.5 rounded-lg hover:bg-black/10 cursor-pointer"><Italic className="w-4 h-4" /></button>
                <button type="button" onClick={() => execCmd('underline')} title="Underline" className="p-1.5 rounded-lg hover:bg-black/10 cursor-pointer"><Underline className="w-4 h-4" /></button>
                <span className="w-px h-5 bg-black/15 mx-1" />
                <button type="button" onClick={() => execCmd('insertUnorderedList')} title="Bullet List" className="p-1.5 rounded-lg hover:bg-black/10 cursor-pointer"><List className="w-4 h-4" /></button>
                <button type="button" onClick={() => execCmd('insertOrderedList')} title="Numbered List" className="p-1.5 rounded-lg hover:bg-black/10 cursor-pointer"><ListOrdered className="w-4 h-4" /></button>
                <button type="button" onClick={insertTable} title="Insert Table" className="p-1.5 rounded-lg hover:bg-black/10 cursor-pointer"><Table2 className="w-4 h-4" /></button>
                <span className="w-px h-5 bg-black/15 mx-1" />
                <button type="button" onClick={() => execCmd('justifyLeft')} title="Align Left" className="p-1.5 rounded-lg hover:bg-black/10 cursor-pointer"><AlignLeft className="w-4 h-4" /></button>
                <button type="button" onClick={() => execCmd('justifyCenter')} title="Align Center" className="p-1.5 rounded-lg hover:bg-black/10 cursor-pointer"><AlignCenter className="w-4 h-4" /></button>
                <button type="button" onClick={() => execCmd('justifyRight')} title="Align Right" className="p-1.5 rounded-lg hover:bg-black/10 cursor-pointer"><AlignRight className="w-4 h-4" /></button>
                <span className="w-px h-5 bg-black/15 mx-1" />
                <button
                  type="button"
                  onClick={insertPermanentRefBadge}
                  className="px-2.5 py-1 rounded-lg bg-[#070E1A] text-[#D7B158] font-mono text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  <ShieldCheck className="w-3 h-3" /> Add case number
                </button>
                <button
                  type="button"
                  onClick={insertCorporateSignatureBlock}
                  className="px-2.5 py-1 rounded-lg bg-[#0E6954]/12 text-[#0E6954] font-semibold text-[11px] inline-flex items-center gap-1 cursor-pointer"
                >
                  <PenTool className="w-3 h-3" /> Add signature lines
                </button>
              </div>

              {/* Editable Corporate Canvas */}
              <div
                ref={editorRef}
                contentEditable
                suppressContentEditableWarning
                dir={rtl ? 'rtl' : 'ltr'}
                onInput={syncHtml}
                className="min-h-[380px] p-5 rounded-xl bg-white text-[#070E1A] border border-[var(--bwos-border,rgba(7,14,26,0.16))] focus:outline-none focus:ring-2 focus:ring-[#0E6954]/40 prose prose-sm max-w-none leading-relaxed"
              />

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="text-[11px] text-[var(--bwos-muted,#516075)]">
                  Characters: {extractPlainText(htmlSnapshot).length.toLocaleString()} · Ready for A4 PDF &amp; MS Word export
                </div>
                <div className="flex flex-wrap gap-2">
                  <ActionButton variant="secondary" size="sm" onClick={() => { setSelectedId(null); setTitle('New Corporate Letter'); if (editorRef.current) editorRef.current.innerHTML = '<p></p>'; syncHtml(); }}>
                    New Blank Draft
                  </ActionButton>
                  <ActionButton variant="primary" size="sm" loading={busy} icon={<Save className="w-3.5 h-3.5" />} onClick={() => saveDraft()}>
                    {selectedId ? 'Update Saved Draft' : 'Save Draft'}
                  </ActionButton>
                </div>
              </div>
            </div>
          </SectionCard>
        </div>

        {/* Saved Drafts Sidebar */}
        <div className="lg:col-span-4 xl:col-span-3">
          <SectionCard title={`Saved Letters (${docs.length})`} subtitle="Click to load into editor">
            <div className="space-y-2 text-xs max-h-[560px] overflow-y-auto">
              {docs.length === 0 && (
                <div className="p-4 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] text-[var(--bwos-muted,#516075)] text-center">
                  No saved drafts yet. Compose a letter or import a .docx file and click Save Draft.
                </div>
              )}
              {docsPage.rows.map((d) => (
                <div
                  key={d.id}
                  onClick={() => {
                    setSelectedId(d.id);
                    setTitle(d.title || 'Untitled Document');
                    setRtl(Boolean(d.rtl));
                    if (editorRef.current) {
                      editorRef.current.innerHTML = DOMPurify.sanitize(d.html_content || `<p>${d.title}</p>`);
                      syncHtml();
                    }
                  }}
                  className={`p-3 rounded-xl cursor-pointer border flex items-start justify-between gap-2 ${
                    selectedId === d.id
                      ? 'border-[#0E6954] bg-[#0E6954]/8'
                      : 'bg-[var(--bwos-surface-2,#F6F4EF)] border-transparent hover:border-[#0E6954]'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="font-bold truncate flex items-center gap-1.5">
                      <FileText className="w-3.5 h-3.5 text-[#0E6954] shrink-0" />
                      <span className="truncate">{d.title || 'Untitled Document'}</span>
                    </div>
                    {d.updated_at && (
                      <div className="text-[10.5px] opacity-65 mt-0.5">{String(d.updated_at).slice(0, 10)}</div>
                    )}
                  </div>
                  <button
                    type="button"
                    aria-label="Delete draft"
                    onClick={(e) => {
                      e.stopPropagation();
                      deleteDoc(d.id);
                    }}
                    className="p-1 rounded hover:bg-rose-500/15 text-rose-600 cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
            {docsPage.pager}
          </SectionCard>
        </div>
      </div>

      <DocumentPreviewStudio
        open={studioOpen}
        onClose={() => setStudioOpen(false)}
        document={studioDoc}
        onToast={(msg) => toast.success(msg)}
      />
    </div>
  );
}
