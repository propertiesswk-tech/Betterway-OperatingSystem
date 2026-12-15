import React, { useEffect, useState } from 'react';
import { BookOpen, FileDown, Plus } from 'lucide-react';
import { apiGet, apiPost, downloadAuthPostFile } from '../../lib/api';
import { useToast } from '../../lib/toast';
import { ActionButton, PageHeader, SectionCard } from '../../ui/kit';

export function WordStudioPage() {
  const toast = useToast();
  const [docs, setDocs] = useState<Array<Record<string, unknown>>>([]);
  const [title, setTitle] = useState('Underwriting Exception Justification Memo');
  const [content, setContent] = useState('Dear Credit Committee,\n\nPlease find the mitigating compensation & liquidity profile for our client.');

  async function load() {
    try {
      const res = await apiGet<{ docs?: Array<Record<string, unknown>>; rows?: Array<Record<string, unknown>> }>('/api/utilities/word');
      setDocs(res?.docs || res?.rows || []);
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
      await apiPost('/api/utilities/word', { title: title.trim(), content });
      toast.success('Document saved to Word Studio');
      load();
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
            <input required value={title} onChange={(e) => setTitle(e.target.value)} className="w-full h-10 px-3 rounded-xl font-semibold bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]" />
            <textarea rows={8} value={content} onChange={(e) => setContent(e.target.value)} className="w-full p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]" />
            <div className="flex flex-wrap gap-2">
              <ActionButton type="submit" variant="primary" icon={<Plus className="w-3.5 h-3.5" />}>Save Draft</ActionButton>
              <ActionButton
                variant="gold"
                icon={<FileDown className="w-3.5 h-3.5" />}
                onClick={() => downloadAuthPostFile('/api/studio/render-pdf', { title, html: `<h1>${title}</h1><p>${content}</p>` }, 'letter.pdf')}
              >
                Export PDF
              </ActionButton>
            </div>
          </form>
        </SectionCard>

        <SectionCard title={`Saved Letters (${docs.length})`}>
          <div className="space-y-2 text-xs">
            {docs.map((d, i) => (
              <div
                key={String(d.id || i)}
                onClick={() => {
                  if (d.title) setTitle(String(d.title));
                  if (d.content) setContent(String(d.content));
                }}
                className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] cursor-pointer hover:border-[#0E6954] border border-transparent font-semibold"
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
