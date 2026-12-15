import React, { useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Eye, FileDown, FileText, Search, Sparkles } from 'lucide-react';
import { apiGet, apiPost, downloadAuthPostFile } from '../lib/api';
import { useToast } from '../lib/toast';
import { FilePreviewGate, type PreviewCustomization } from '../components/FilePreviewGate';
import { ActionButton, PageHeader, SectionCard, StatusBadge } from '../ui/kit';

interface StudioTemplate {
  id: string;
  code: string;
  title: string;
  category: string;
  categoryId?: string;
  stageTag?: string;
  audience?: string;
  body_template: string;
}

function fillFields(raw: string, fields: Record<string, string>): string {
  let out = raw || '';
  for (const [k, v] of Object.entries(fields)) {
    if (!v.trim()) continue;
    const esc = k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    out = out.replace(new RegExp(`\\[${esc}\\]`, 'g'), v.trim());
    out = out.replace(new RegExp(`\\{\\{\\s*${esc}\\s*\\}\\}`, 'g'), v.trim());
  }
  return out;
}

export function StudioPage() {
  const toast = useToast();
  const { id: routeTemplateId } = useParams<{ id?: string }>();
  const [templates, setTemplates] = useState<StudioTemplate[]>([]);
  const [q, setQ] = useState('');
  const [category, setCategory] = useState('ALL');
  const [selected, setSelected] = useState<StudioTemplate | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({
    Client_Name: 'Amina Al Mansoori',
    Property_Address: 'Dubai Creek Harbour — Residence 2404',
    Loan_Amount_AED: '2,400,000',
    Bank_Name: 'Emirates NBD',
    Advisor_Name: 'Daniel Xavier',
  });
  const [bodyText, setBodyText] = useState('');
  const [previewHtml, setPreviewHtml] = useState('');
  const [previewOpen, setPreviewOpen] = useState(false);
  const [customization, setCustomization] = useState<PreviewCustomization>({
    show: { header: true, watermark: true, seal: true, signature: true, pageNumbers: true },
  });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    apiGet<{ templates?: StudioTemplate[] }>('/api/studio')
      .then((res) => {
        const list = Array.isArray(res?.templates) ? res.templates : [];
        setTemplates(list);
        const match = routeTemplateId
          ? list.find((t) => t.id === routeTemplateId || t.code === routeTemplateId)
          : undefined;
        const first = match || list[0] || null;
        if (first) {
          setSelected(first);
          setBodyText(fillFields(first.body_template || '', fields));
        }
      })
      .catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routeTemplateId]);

  function selectTemplate(tpl: StudioTemplate) {
    setSelected(tpl);
    setBodyText(fillFields(tpl.body_template || '', fields));
  }

  const categories = useMemo(() => {
    const set = new Set<string>(['ALL']);
    templates.forEach((t) => t.category && set.add(t.category));
    return Array.from(set);
  }, [templates]);

  const filtered = useMemo(() => {
    return templates.filter((t) => {
      if (category !== 'ALL' && t.category !== category) return false;
      if (q.trim()) {
        const hay = `${t.title} ${t.code} ${t.category} ${t.stageTag || ''}`.toLowerCase();
        if (!hay.includes(q.trim().toLowerCase())) return false;
      }
      return true;
    });
  }, [templates, category, q]);

  async function generatePreview(tpl: StudioTemplate) {
    setBusy(true);
    try {
      const filled = bodyText.trim() || fillFields(tpl.body_template || tpl.title, fields);
      const res = await apiPost<{ ok?: boolean; document?: { id?: number; title?: string; content?: string } }>(
        '/api/studio/generate',
        {
          templateCode: tpl.code || tpl.id,
          title: tpl.title,
          fields,
          bodyText: filled,
          includeSeal: customization.show?.seal ?? true,
          includeSignature: customization.show?.signature ?? true,
        },
      );
      const content = res?.document?.content || filled;
      setBodyText(content);
      setPreviewHtml(`<h2>${tpl.title}</h2><p style="white-space:pre-line">${content.replace(/</g, '&lt;')}</p>`);
      setPreviewOpen(true);
      toast.success('Sovereign packet generated & saved');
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
      const content = bodyText.trim() || fillFields(selected.body_template || selected.title, fields);
      await downloadAuthPostFile(
        '/api/studio/render-pdf',
        { title: selected.title, content, referenceCode: selected.code, customization },
        `${selected.code || selected.id}.pdf`,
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
      const content = bodyText.trim() || fillFields(selected.body_template || selected.title, fields);
      await downloadAuthPostFile(
        '/api/studio/render-docx',
        { title: selected.title, content, customization },
        `${selected.code || selected.id}.docx`,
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
          <Search className="w-4 h-4 text-[var(--bwos-muted,#516075)] absolute left-3 top-3" />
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
                onClick={() => selectTemplate(tpl)}
                className={`text-left p-4 rounded-2xl border transition-all cursor-pointer ${
                  active
                    ? 'border-[#0E6954] bg-[#0E6954]/8 shadow-sm'
                    : 'border-[var(--bwos-border,rgba(7,14,26,0.1))] bg-[var(--bwos-surface,#FFFFFF)] hover:border-[#0E6954]/40'
                }`}
              >
                <div className="flex items-start justify-between gap-2 mb-1">
                  <FileText className="w-4 h-4 text-[#0E6954] shrink-0 mt-0.5" />
                  <StatusBadge status="ACTIVE" label={tpl.stageTag || tpl.category} />
                </div>
                <div className="text-sm font-bold text-[var(--bwos-ink,#070E1A)]">{tpl.title}</div>
                <div className="text-[11px] font-mono text-[var(--bwos-muted,#516075)] mt-1">{tpl.code} • {tpl.audience || 'Client'}</div>
              </button>
            );
          })}
        </div>

        <SectionCard
          title={selected ? selected.title : 'Select a Template'}
          subtitle="Edit clauses, toggle letterhead/seal/watermark & render Sovereign PDF or DOCX"
        >
          {selected && (
            <div className="space-y-3 text-xs">
              {Object.entries(fields).map(([k, v]) => (
                <div key={k}>
                  <label className="block font-semibold mb-1">{k.replace(/_/g, ' ')}</label>
                  <input
                    type="text"
                    value={v}
                    onChange={(e) => {
                      const next = { ...fields, [k]: e.target.value };
                      setFields(next);
                      setBodyText(fillFields(selected.body_template || '', next));
                    }}
                    className="w-full h-9 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                  />
                </div>
              ))}
              <div>
                <label className="block font-semibold mb-1">Document Clauses (Editable)</label>
                <textarea
                  rows={5}
                  value={bodyText}
                  onChange={(e) => setBodyText(e.target.value)}
                  className="w-full p-2.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))] text-xs font-mono"
                />
              </div>
              <div className="pt-2 flex flex-col gap-2">
                <ActionButton
                  variant="primary"
                  loading={busy}
                  icon={<Eye className="w-4 h-4" />}
                  onClick={() => generatePreview(selected)}
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  Generate & Preview Packet
                </ActionButton>
                <div className="grid grid-cols-2 gap-2">
                  <ActionButton variant="gold" loading={busy} icon={<FileDown className="w-4 h-4" />} onClick={downloadPdf}>
                    Render PDF
                  </ActionButton>
                  <ActionButton variant="secondary" loading={busy} icon={<FileDown className="w-4 h-4" />} onClick={downloadDocx}>
                    Render DOCX
                  </ActionButton>
                </div>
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
        customization={customization}
        onChangeCustomization={setCustomization}
        onDownloadPdf={downloadPdf}
        onDownloadDocx={downloadDocx}
        downloading={busy}
      />
    </div>
  );
}
