import React, { useEffect, useMemo, useState } from 'react';
import { Eye, FileDown, FileText, Search, Sparkles } from 'lucide-react';
import { apiGet, apiPost, downloadAuthPostFile } from '../lib/api';
import { useToast } from '../lib/toast';
import { FilePreviewGate } from '../components/FilePreviewGate';
import { ActionButton, PageHeader, SectionCard, StatusBadge } from '../ui/kit';

interface StudioTemplate {
  id: string;
  title: string;
  category: string;
  description?: string;
  fields?: Array<{ key: string; label: string; defaultValue?: string }>;
}

export function StudioPage() {
  const toast = useToast();
  const [templates, setTemplates] = useState<StudioTemplate[]>([]);
  const [q, setQ] = useState('');
  const [category, setCategory] = useState('ALL');
  const [selected, setSelected] = useState<StudioTemplate | null>(null);
  const [vars, setVars] = useState<Record<string, string>>({
    client_name: 'Amina Al Mansoori',
    property_address: 'Dubai Creek Harbour — Residence 2404',
    loan_amount_aed: '2,400,000',
    bank_name: 'Emirates NBD',
    advisor_name: 'Daniel Xavier',
  });
  const [previewHtml, setPreviewHtml] = useState('');
  const [previewOpen, setPreviewOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    apiGet<{ templates?: StudioTemplate[] }>('/api/studio')
      .then((res) => {
        const list = Array.isArray(res?.templates) ? res.templates : [];
        setTemplates(list);
        if (list[0]) setSelected(list[0]);
      })
      .catch(() => undefined);
  }, []);

  const categories = useMemo(() => {
    const set = new Set<string>(['ALL']);
    templates.forEach((t) => t.category && set.add(t.category));
    return Array.from(set);
  }, [templates]);

  const filtered = useMemo(() => {
    return templates.filter((t) => {
      if (category !== 'ALL' && t.category !== category) return false;
      if (q.trim()) {
        const hay = `${t.title} ${t.category} ${t.description || ''}`.toLowerCase();
        if (!hay.includes(q.trim().toLowerCase())) return false;
      }
      return true;
    });
  }, [templates, category, q]);

  async function generatePreview(tpl: StudioTemplate) {
    setBusy(true);
    try {
      const res = await apiPost<{ ok?: boolean; html?: string; document?: { html?: string } }>('/api/studio/generate', {
        templateId: tpl.id,
        variables: vars,
      });
      setPreviewHtml(res?.html || res?.document?.html || `<h2>${tpl.title}</h2><p>Prepared for ${vars.client_name}</p>`);
      setPreviewOpen(true);
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  }

  async function downloadPdf() {
    if (!selected) return;
    setBusy(true);
    try {
      await downloadAuthPostFile(
        '/api/studio/render-pdf',
        { templateId: selected.id, title: selected.title, html: previewHtml, variables: vars },
        `${selected.id}.pdf`,
      );
      toast.success('Sovereign PDF generated');
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  }

  async function downloadDocx() {
    if (!selected) return;
    setBusy(true);
    try {
      await downloadAuthPostFile(
        '/api/studio/render-docx',
        { templateId: selected.id, title: selected.title, html: previewHtml, variables: vars },
        `${selected.id}.docx`,
      );
      toast.success('Editable DOCX generated');
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  }

  const displayCount = templates.length || 40;

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Sovereign Document Studio"
        title="Document Studio"
        subtitle="Official Betterway UAE mortgage advisory, bank authorization, fee agreements & valuation packets."
        badge={
          <span
            data-testid="studio-template-count"
            className="px-2.5 py-0.5 rounded-full bg-[#D7B158]/20 text-[#8F6B17] dark:text-[#D7B158] text-xs font-bold border border-[#D7B158]/40"
          >
            {displayCount} Templates
          </span>
        }
      />

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-52 max-w-sm">
          <Search className="w-4 h-4 text-[var(--bwos-muted,#5E6B7B)] absolute left-3 top-3" />
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search 40 templates…"
            className="w-full h-10 pl-9 pr-3 rounded-xl text-xs bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.12))]"
          />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {categories.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setCategory(c)}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold cursor-pointer border ${
                category === c
                  ? 'bg-[#0E6954] text-white border-transparent'
                  : 'bg-[var(--bwos-surface,#FFFFFF)] border-[var(--bwos-border,rgba(7,14,26,0.12))]'
              }`}
            >
              {c}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="lg:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-3 max-h-[68vh] overflow-y-auto pr-1">
          {filtered.map((tpl) => {
            const active = selected?.id === tpl.id;
            return (
              <button
                key={tpl.id}
                type="button"
                onClick={() => setSelected(tpl)}
                className={`text-left p-4 rounded-2xl border transition-all cursor-pointer ${
                  active
                    ? 'border-[#0E6954] bg-[#0E6954]/8 shadow-sm'
                    : 'border-[var(--bwos-border,rgba(7,14,26,0.1))] bg-[var(--bwos-surface,#FFFFFF)] hover:border-[#0E6954]/40'
                }`}
              >
                <div className="flex items-start justify-between gap-2 mb-1">
                  <FileText className="w-4 h-4 text-[#0E6954] shrink-0 mt-0.5" />
                  <StatusBadge status="ACTIVE" label={tpl.category} />
                </div>
                <div className="text-sm font-bold text-[var(--bwos-ink,#070E1A)]">{tpl.title}</div>
                {tpl.description && (
                  <p className="text-[11px] text-[var(--bwos-muted,#5E6B7B)] mt-1 line-clamp-2">{tpl.description}</p>
                )}
              </button>
            );
          })}
        </div>

        <SectionCard
          title={selected ? selected.title : 'Select a Template'}
          subtitle="Fill borrower variables & inspect View/Hide preview before PDF/DOCX export"
        >
          {selected && (
            <div className="space-y-3 text-xs">
              {Object.entries(vars).map(([k, v]) => (
                <div key={k}>
                  <label className="block font-semibold capitalize mb-1">{k.replace(/_/g, ' ')}</label>
                  <input
                    type="text"
                    value={v}
                    onChange={(e) => setVars((prev) => ({ ...prev, [k]: e.target.value }))}
                    className="w-full h-9 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                  />
                </div>
              ))}
              <div className="pt-2 flex flex-col gap-2">
                <ActionButton
                  variant="primary"
                  loading={busy}
                  icon={<Eye className="w-4 h-4" />}
                  onClick={() => generatePreview(selected)}
                >
                  Preview & Customize Packet
                </ActionButton>
                <ActionButton
                  variant="gold"
                  loading={busy}
                  icon={<FileDown className="w-4 h-4" />}
                  onClick={async () => {
                    await generatePreview(selected);
                  }}
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  Render Sovereign PDF / DOCX
                </ActionButton>
              </div>
            </div>
          )}
        </SectionCard>
      </div>

      <FilePreviewGate
        open={previewOpen}
        onClose={() => setPreviewOpen(false)}
        title={selected?.title || 'Document Preview'}
        htmlContent={previewHtml}
        onDownloadPdf={downloadPdf}
        onDownloadDocx={downloadDocx}
        downloading={busy}
      />
    </div>
  );
}
