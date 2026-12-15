import React, { useEffect, useState } from 'react';
import { BookOpen, FileDown, Plus } from 'lucide-react';
import { apiGet, apiPost, downloadAuthPostFile } from '../../lib/api';
import { useToast } from '../../lib/toast';
import { ActionButton, PageHeader, SectionCard } from '../../ui/kit';

export function WordStudioPage() {
  const toast = useToast();
  const [docs, setDocs] = useState<Array<Record<string, unknown>>>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [title, setTitle] = useState('Underwriting Exception Justification Memo');
  const [htmlContent, setHtmlContent] = useState('Dear Credit Committee,\n\nPlease find the mitigating compensation & liquidity profile for our client.');
  const [rtl, setRtl] = useState(false);

  async function load() {
    try {
      const res = await apiGet<{ documents?: Array<Record<string, unknown>> }>('/api/utilities/word');
      setDocs(Array.isArray(res?.documents) ? res.documents : []);
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function saveDoc(e: React.FormEvent) {
    e.preventDefault();
    try {
      const res = await apiPost<{ document?: { id?: number } }>('/api/utilities/word', {
        title: title.trim(),
        html_content: htmlContent,
        rtl,
        include_letterhead: true,
      });
      if (res?.document?.id) setSelectedId(res.document.id);
      toast.success('Document saved to Word Studio');
      load();
    } catch (err) {
      toast.error(err);
    }
  }

  async function exportPdf() {
    try {
      if (selectedId) {
        await downloadAuthPostFile(`/api/utilities/word/${selectedId}/pdf`, {}, `${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.pdf`);
      } else {
        await downloadAuthPostFile('/api/studio/render-pdf', { title, content: htmlContent }, 'letter.pdf');
      }
      toast.success('PDF exported');
    } catch (err) {
      toast.error(err);
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader eyebrow="Editorial & Bank Letters" title="Betterway Word Studio" />
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <SectionCard title="Compose Corporate Document" className="lg:col-span-2" actions={<BookOpen className="w-4 h-4 text-[#0E6954]" />}>
          <form onSubmit={saveDoc} className="space-y-3 text-xs">
            <input
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full h-10 px-3 rounded-xl font-semibold bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
            />
            <textarea
              rows={8}
              dir={rtl ? 'rtl' : 'ltr'}
              value={htmlContent}
              onChange={(e) => setHtmlContent(e.target.value)}
              className="w-full p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="inline-flex items-center gap-2 cursor-pointer font-semibold">
                <input type="checkbox" checked={rtl} onChange={(e) => setRtl(e.target.checked)} className="accent-[#0E6954]" />
                <span>Arabic RTL Alignment</span>
              </label>
              <div className="flex flex-wrap gap-2">
                <ActionButton type="submit" variant="primary" icon={<Plus className="w-3.5 h-3.5" />}>
                  Save Draft
                </ActionButton>
                <ActionButton variant="gold" icon={<FileDown className="w-3.5 h-3.5" />} onClick={exportPdf}>
                  Export PDF
                </ActionButton>
              </div>
            </div>
          </form>
        </SectionCard>

        <SectionCard title={`Saved Letters (${docs.length})`}>
          <div className="space-y-2 text-xs">
            {docs.map((d, i) => (
              <div
                key={String(d.id || i)}
                onClick={() => {
                  setSelectedId(Number(d.id) || null);
                  if (d.title) setTitle(String(d.title));
                  if (d.html_content) setHtmlContent(String(d.html_content));
                }}
                className={`p-3 rounded-xl cursor-pointer border font-semibold ${
                  selectedId === Number(d.id)
                    ? 'border-[#0E6954] bg-[#0E6954]/8'
                    : 'bg-[var(--bwos-surface-2,#F6F4EF)] border-transparent hover:border-[#0E6954]'
                }`}
              >
                {String(d.title || 'Untitled Document')}
              </div>
            ))}
          </div>
        </SectionCard>
      </div>
    </div>
  );
}
