import React, { useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import {
  Check,
  Copy,
  Eye,
  FileDown,
  FilePlus2,
  FileText,
  Palette,
  Save,
  Search,
  Sparkles,
  UserCheck,
  X,
} from 'lucide-react';
import {
  DEFAULT_LETTERHEAD_PRESETS,
  DOCUMENT_STUDIO_CATEGORIES,
  DOCUMENT_STUDIO_TEMPLATES,
  type LetterheadAddressPreset,
} from '@shared/mortgage/document-studio-templates';
import { apiGet, apiPost, apiPut, downloadAuthPostFile } from '../../lib/api';
import { useMeta } from '../../lib/meta';
import { useToast } from '../../lib/toast';
import {
  DocumentPreviewStudio,
  type StudioDocumentPayload,
} from '../../components/studio/DocumentPreviewStudio';
import {
  LETTERHEAD_PRESETS,
  LETTERHEAD_STYLES,
  type LetterheadPreset,
  type LetterheadVisualStyle,
} from '../../components/studio/CorporateLetterheadShell';
import { ActionButton, PageHeader, SectionCard, StatusBadge } from '../../ui/kit';

interface StudioTemplate {
  id: string;
  code: string;
  title: string;
  category: string;
  categoryId?: string;
  stageTag?: string;
  audience?: string;
  isCustom?: boolean;
  body_template: string;
}

interface AutofillSource {
  kind: 'case_login' | 'lead';
  id: number;
  ref: string;
  clientName: string;
  coBorrowerName?: string;
  email: string;
  phone: string;
  property: string;
  propertyValueAed: number;
  loanAmountAed: number;
  bankName: string;
  advisorName: string;
  stage: string;
}

/** Extracts all unique [Field_Name] placeholders in order of appearance, skipping checkbox tokens like [ ]. */
export function extractTemplatePlaceholders(template: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  const re = /\[([A-Za-z][A-Za-z0-9_ -]{1,64})\]/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(template || '')) !== null) {
    const key = m[1].trim();
    if (!key || key.startsWith('IF ') || seen.has(key)) continue;
    seen.add(key);
    out.push(key);
  }
  return out;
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

function defaultPlaceholderValue(key: string, advisorName: string, advisorEmail: string): string {
  const low = key.toLowerCase();
  const today = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  if (low.includes('date')) return today;
  if (low.includes('case_ref') || low === 'ref_id' || low.includes('permanent_ref')) {
    return `BW-REF-${new Date().getFullYear()}-000101`;
  }
  if (low === 'advisor_name') return advisorName;
  if (low === 'advisor_email') return advisorEmail;
  if (low === 'coordinator_name') return 'Operations Manager';
  if (low === 'coordinator_email') return 'operations@betterwaymortgages.ae';
  if (low === 'bank_name') return 'Emirates NBD';
  return '';
}

function buildAutofillMapping(
  placeholders: string[],
  src: AutofillSource,
  advisorEmail: string,
): Record<string, string> {
  const out: Record<string, string> = {};
  const today = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  const ltv =
    src.propertyValueAed > 0 && src.loanAmountAed > 0
      ? String(Math.round((src.loanAmountAed / src.propertyValueAed) * 100))
      : '80';
  const downPayment = Math.max(0, src.propertyValueAed - src.loanAmountAed);

  for (const key of placeholders) {
    const low = key.toLowerCase();
    if (low.includes('case_ref') || low.includes('ref_id') || low.includes('permanent_ref')) {
      out[key] = src.ref;
    } else if (low.includes('co_borrower') && low.includes('name')) {
      out[key] = src.coBorrowerName || 'N/A';
    } else if (low.includes('applicant_full_name') || low === 'client_name' || low.includes('borrower_name')) {
      out[key] = src.clientName;
    } else if (low.includes('official_email') || low.includes('applicant_email') || low === 'client_email') {
      out[key] = src.email;
    } else if (low.includes('mobile') || low.includes('phone')) {
      out[key] = src.phone;
    } else if (low.includes('property_community') || low.includes('property_address')) {
      out[key] = src.property || 'Dubai, UAE';
    } else if (low.includes('property_value')) {
      out[key] = src.propertyValueAed ? src.propertyValueAed.toLocaleString('en-AE') : '';
    } else if (low.includes('requested_loan') || low.includes('loan_amount') || low.includes('approved_loan')) {
      out[key] = src.loanAmountAed ? src.loanAmountAed.toLocaleString('en-AE') : '';
    } else if (low.includes('down_payment')) {
      out[key] = downPayment ? downPayment.toLocaleString('en-AE') : '';
    } else if (low === 'ltv_pct') {
      out[key] = ltv;
    } else if (low === 'bank_name' || low === 'bank_option_1') {
      out[key] = src.bankName || 'Emirates NBD';
    } else if (low === 'advisor_name') {
      out[key] = src.advisorName;
    } else if (low === 'advisor_email') {
      out[key] = advisorEmail;
    } else if (low.includes('date')) {
      out[key] = today;
    }
  }
  return out;
}

export function StudioPage() {
  const toast = useToast();
  const { user } = useMeta();
  const { id: routeTemplateId } = useParams<{ id?: string }>();

  const [templates, setTemplates] = useState<StudioTemplate[]>(() =>
    DOCUMENT_STUDIO_TEMPLATES.map((t) => ({ ...t })),
  );
  const [q, setQ] = useState('');
  const [category, setCategory] = useState('ALL');
  const [selected, setSelected] = useState<StudioTemplate | null>(DOCUMENT_STUDIO_TEMPLATES[0] || null);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [bodyText, setBodyText] = useState('');
  const [busy, setBusy] = useState(false);
  const [copiedPlain, setCopiedPlain] = useState(false);

  // Persisted Letterhead Presets (4) & Visual Styles (3)
  const [letterheadPreset, setLetterheadPreset] = useState<LetterheadPreset>('executive-difc');
  const [visualStyle, setVisualStyle] = useState<LetterheadVisualStyle>('emerald-gold');
  const [officePresets, setOfficePresets] = useState<LetterheadAddressPreset[]>(DEFAULT_LETTERHEAD_PRESETS);
  const [activeOfficePresetId, setActiveOfficePresetId] = useState<string>(DEFAULT_LETTERHEAD_PRESETS[0].id);
  const [showLetterheadDrawer, setShowLetterheadDrawer] = useState(false);
  const [savingLetterhead, setSavingLetterhead] = useState(false);

  // 1-Click Auto-Fill from Mortgage Application / Lead
  const [sources, setSources] = useState<AutofillSource[]>([]);
  const [selectedSourceKey, setSelectedSourceKey] = useState('');

  // Custom Template Creator
  const [creatorOpen, setCreatorOpen] = useState(false);
  const [newTplTitle, setNewTplTitle] = useState('');
  const [newTplCode, setNewTplCode] = useState('');
  const [newTplCategory, setNewTplCategory] = useState(DOCUMENT_STUDIO_CATEGORIES[0].label);
  const [newTplAudience, setNewTplAudience] = useState<'Client' | 'Bank' | 'Developer' | 'Partner' | 'Staff / HR' | 'Internal / Compliance'>('Client');
  const [newTplBody, setNewTplBody] = useState(
    'DATE: [Document_Date]\nREFERENCE NO: [Case_Ref_ID]\n\nTO: [Applicant_Full_Name]\nPROPERTY: [Property_Community]\n\nDear [Applicant_Full_Name],\n\n[Body_Content]\n\nPrepared by: [Advisor_Name] — Betterway Mortgage Broker L.L.C',
  );

  // DocumentPreviewStudio state
  const [studioDoc, setStudioDoc] = useState<StudioDocumentPayload | null>(null);
  const [studioOpen, setStudioOpen] = useState(false);

  const advisorName = user?.name || 'Betterway Advisory Desk';
  const advisorEmail = user?.email || 'info@betterwaymortgages.ae';

  const placeholders = useMemo(
    () => (selected ? extractTemplatePlaceholders(selected.body_template || '') : []),
    [selected],
  );

  function initializeTemplate(tpl: StudioTemplate, keepExisting?: Record<string, string>) {
    const keys = extractTemplatePlaceholders(tpl.body_template || '');
    const nextFields: Record<string, string> = {};
    for (const k of keys) {
      nextFields[k] = keepExisting?.[k] || defaultPlaceholderValue(k, advisorName, advisorEmail);
    }
    setSelected(tpl);
    setFields(nextFields);
    setBodyText(fillFields(tpl.body_template || '', nextFields));
  }

  useEffect(() => {
    apiGet<{
      templates?: StudioTemplate[];
      letterheadConfig?: {
        defaultPreset?: LetterheadPreset;
        visualStyle?: LetterheadVisualStyle;
        presets?: LetterheadAddressPreset[];
      };
    }>('/api/studio')
      .then((res) => {
        const list =
          Array.isArray(res?.templates) && res.templates.length > 0
            ? res.templates
            : DOCUMENT_STUDIO_TEMPLATES.map((t) => ({ ...t }));
        setTemplates(list);
        if (res?.letterheadConfig) {
          if (res.letterheadConfig.defaultPreset) setLetterheadPreset(res.letterheadConfig.defaultPreset);
          if (res.letterheadConfig.visualStyle) setVisualStyle(res.letterheadConfig.visualStyle);
          if (Array.isArray(res.letterheadConfig.presets) && res.letterheadConfig.presets.length === 4) {
            setOfficePresets(res.letterheadConfig.presets);
          }
        }
        const match = routeTemplateId
          ? list.find((t) => t.id === routeTemplateId || t.code === routeTemplateId)
          : undefined;
        const first = match || list[0] || null;
        if (first) initializeTemplate(first);
      })
      .catch(() => {
        const first = DOCUMENT_STUDIO_TEMPLATES[0];
        if (first) initializeTemplate({ ...first });
      });

    apiGet<{ caseLogins?: AutofillSource[]; leads?: AutofillSource[] }>('/api/studio/autofill-sources')
      .then((res) => {
        const merged = [...(res?.caseLogins || []), ...(res?.leads || [])];
        setSources(merged);
      })
      .catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routeTemplateId]);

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

  function applyAutofill(sourceKey: string) {
    setSelectedSourceKey(sourceKey);
    if (!sourceKey || !selected) return;
    const src = sources.find((s) => `${s.kind}:${s.id}` === sourceKey);
    if (!src) return;
    const mapped = buildAutofillMapping(placeholders, src, advisorEmail);
    const merged = { ...fields, ...mapped };
    setFields(merged);
    setBodyText(fillFields(selected.body_template || '', merged));
    toast.success(`Auto-filled fields from ${src.ref} (${src.clientName})`);
  }

  async function saveLetterheadConfig() {
    setSavingLetterhead(true);
    try {
      await apiPut('/api/office/letterhead', {
        defaultPreset: letterheadPreset,
        visualStyle,
        presets: officePresets,
      });
      toast.success('4 letterhead presets & visual style saved');
    } catch (err) {
      toast.error(err);
    } finally {
      setSavingLetterhead(false);
    }
  }

  async function createCustomTemplate(e: React.FormEvent) {
    e.preventDefault();
    if (!newTplTitle.trim() || !newTplBody.trim()) return;
    setBusy(true);
    try {
      const res = await apiPost<{ template?: StudioTemplate }>('/api/studio/templates', {
        title: newTplTitle.trim(),
        code: newTplCode.trim() || undefined,
        category: newTplCategory,
        audience: newTplAudience,
        body_template: newTplBody,
      });
      if (res?.template) {
        setTemplates((prev) => [...prev, res.template!]);
        initializeTemplate(res.template);
      }
      setCreatorOpen(false);
      setNewTplTitle('');
      setNewTplCode('');
      toast.success('Custom reusable template saved to Letters & Templates');
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  }

  function buildStudioPayload(tpl: StudioTemplate, content: string): StudioDocumentPayload {
    const activeOffice = officePresets.find((p) => p.id === activeOfficePresetId) || officePresets[0];
    const refVal =
      fields.Case_Ref_ID ||
      fields.Ref_ID ||
      fields.Permanent_Ref ||
      `BW-REF-${new Date().getFullYear()}-${String(tpl.code).replace(/[^A-Z0-9]/g, '').slice(-6)}`;
    const clientVal =
      fields.Applicant_Full_Name || fields.Client_Name || fields.Borrower_Name || undefined;

    const filledKv = placeholders
      .filter((k) => Boolean(fields[k]?.trim()))
      .slice(0, 12)
      .map((k) => ({ label: k.replace(/_/g, ' '), value: fields[k].trim() }));

    return {
      title: tpl.title,
      docCategory: tpl.category.toUpperCase(),
      referenceCode: refVal,
      clientName: clientVal,
      advisorName: fields.Advisor_Name || advisorName,
      advisorEmail: fields.Advisor_Email || advisorEmail,
      executiveSummary: `${tpl.code} · ${tpl.stageTag || tpl.category} · Office: ${activeOffice?.label || 'Oud Metha HQ'} (${activeOffice?.phone || '+971 55 155 4680'})`,
      sections: [
        ...(filledKv.length > 0
          ? [{ id: 'meta', title: 'Document Parameters', type: 'kv' as const, kv: filledKv }]
          : []),
        {
          id: 'body',
          title: 'Official Corporate Document Body',
          type: 'text' as const,
          text: content,
        },
      ],
      footerNote: `${activeOffice?.address || ''} · ${activeOffice?.phone || ''}`.trim(),
    };
  }

  async function generateAndPreview(tpl: StudioTemplate) {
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
          includeSeal: true,
          includeSignature: true,
        },
      );
      const content = res?.document?.content || filled;
      setBodyText(content);
      setStudioDoc(buildStudioPayload(tpl, content));
      setStudioOpen(true);
      toast.success('Document generated & opened in Preview Studio');
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  }

  function openInStudioDirect() {
    if (!selected) return;
    const filled = bodyText.trim() || fillFields(selected.body_template || selected.title, fields);
    setStudioDoc(buildStudioPayload(selected, filled));
    setStudioOpen(true);
  }

  async function copyPlainText() {
    if (!selected) return;
    const filled = bodyText.trim() || fillFields(selected.body_template || selected.title, fields);
    try {
      await navigator.clipboard.writeText(filled);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = filled;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    setCopiedPlain(true);
    toast.success('Document plain text copied to clipboard');
    window.setTimeout(() => setCopiedPlain(false), 2000);
  }

  async function downloadServerPdf() {
    if (!selected) return;
    setBusy(true);
    try {
      const content = bodyText.trim() || fillFields(selected.body_template || selected.title, fields);
      await downloadAuthPostFile(
        '/api/studio/render-pdf',
        { title: selected.title, content, referenceCode: fields.Case_Ref_ID || selected.code },
        `${selected.code || selected.id}.pdf`,
      );
      toast.success('Sovereign PDF downloaded');
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  }

  async function downloadServerDocx() {
    if (!selected) return;
    setBusy(true);
    try {
      const content = bodyText.trim() || fillFields(selected.body_template || selected.title, fields);
      await downloadAuthPostFile(
        '/api/studio/render-docx',
        { title: selected.title, content },
        `${selected.code || selected.id}.docx`,
      );
      toast.success('Editable Word (.docx) downloaded');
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
        eyebrow="Sovereign Letters & Templates"
        title="Letters & Templates"
        subtitle="40+ official Betterway UAE mortgage templates with dynamic [Field_Name] extraction, 1-click Mortgage Application BW-REF auto-fill & persisted letterhead presets."
        badge={
          <span
            data-testid="studio-template-count"
            className="px-2.5 py-0.5 rounded-full bg-[#D7B158]/20 text-[#8F6B17] dark:text-[#D7B158] text-xs font-bold border border-[#D7B158]/40"
          >
            {displayCount} Templates
          </span>
        }
        actions={
          <div className="flex flex-wrap gap-2">
            <ActionButton
              variant="secondary"
              size="sm"
              icon={<Palette className="w-3.5 h-3.5" />}
              onClick={() => setShowLetterheadDrawer((v) => !v)}
            >
              Letterhead Presets (4)
            </ActionButton>
            <ActionButton
              variant="primary"
              size="sm"
              icon={<FilePlus2 className="w-3.5 h-3.5" />}
              onClick={() => setCreatorOpen(true)}
            >
              New Custom Template
            </ActionButton>
          </div>
        }
      />

      {/* Persisted 4 Letterhead Presets & 3 Visual Styles Panel */}
      {showLetterheadDrawer && (
        <SectionCard
          title="Corporate Letterhead Presets (4) & Visual Styles (3)"
          subtitle="Used on every document in Letters & Templates and Write a Letter"
          actions={
            <ActionButton
              variant="primary"
              size="sm"
              loading={savingLetterhead}
              icon={<Save className="w-3.5 h-3.5" />}
              onClick={saveLetterheadConfig}
            >
              Save Presets
            </ActionButton>
          }
        >
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
            <div className="space-y-2">
              <div className="font-bold text-[#0E6954] uppercase tracking-wider text-[10.5px]">
                Default Letterhead Header Layout (4)
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {LETTERHEAD_PRESETS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setLetterheadPreset(p.id)}
                    className={`p-2.5 rounded-xl border text-left cursor-pointer ${
                      letterheadPreset === p.id
                        ? 'bg-[#070E1A] text-white border-[#D7B158]'
                        : 'bg-[var(--bwos-surface-2,#F6F4EF)] border-[var(--bwos-border,rgba(7,14,26,0.12))]'
                    }`}
                  >
                    <div className="font-bold">{p.label}</div>
                    <div className="text-[10.5px] opacity-80">{p.tagline}</div>
                  </button>
                ))}
              </div>
              <div className="font-bold text-[#0E6954] uppercase tracking-wider text-[10.5px] pt-2">
                Visual Color Style (3)
              </div>
              <div className="grid grid-cols-3 gap-2">
                {LETTERHEAD_STYLES.map((st) => (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => setVisualStyle(st.id)}
                    className={`px-2.5 py-2 rounded-xl border font-semibold flex items-center gap-2 cursor-pointer ${
                      visualStyle === st.id
                        ? 'border-[#0E6954] bg-[#0E6954]/10 text-[#0E6954]'
                        : 'bg-[var(--bwos-surface-2,#F6F4EF)] border-[var(--bwos-border,rgba(7,14,26,0.12))]'
                    }`}
                  >
                    <span className="w-3 h-3 rounded-full border border-black/15 shrink-0" style={{ backgroundColor: st.swatch }} />
                    <span className="truncate">{st.label}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <div className="font-bold text-[#0E6954] uppercase tracking-wider text-[10.5px]">
                4 Office Branch Address Presets (Editable)
              </div>
              <div className="space-y-2">
                {officePresets.map((op, idx) => (
                  <div
                    key={op.id}
                    onClick={() => setActiveOfficePresetId(op.id)}
                    className={`p-2.5 rounded-xl border space-y-1.5 cursor-pointer ${
                      activeOfficePresetId === op.id
                        ? 'border-[#0E6954] bg-[#0E6954]/5'
                        : 'border-[var(--bwos-border,rgba(7,14,26,0.12))] bg-[var(--bwos-surface-2,#F6F4EF)]'
                    }`}
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                      <input
                        value={op.label}
                        onChange={(e) => {
                          const next = [...officePresets];
                          next[idx] = { ...op, label: e.target.value };
                          setOfficePresets(next);
                        }}
                        className="h-8 px-2 rounded-lg font-semibold bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                      />
                      <input
                        value={op.phone}
                        onChange={(e) => {
                          const next = [...officePresets];
                          next[idx] = { ...op, phone: e.target.value };
                          setOfficePresets(next);
                        }}
                        className="h-8 px-2 rounded-lg font-mono bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                      />
                    </div>
                    <input
                      value={op.address}
                      onChange={(e) => {
                        const next = [...officePresets];
                        next[idx] = { ...op, address: e.target.value };
                        setOfficePresets(next);
                      }}
                      className="w-full h-8 px-2 rounded-lg bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                    />
                  </div>
                ))}
              </div>
            </div>
          </div>
        </SectionCard>
      )}

      {/* Search & Category Filter */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-52 max-w-sm">
          <Search className="w-4 h-4 text-[var(--bwos-muted,#516075)] absolute left-3 top-3" />
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={`Search ${displayCount} templates…`}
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

      {/* Main Split Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Template Library */}
        <div className="lg:col-span-6 xl:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-3 max-h-[74vh] overflow-y-auto pr-1 content-start">
          {filtered.map((tpl) => {
            const active = selected?.id === tpl.id;
            const fieldCount = extractTemplatePlaceholders(tpl.body_template || '').length;
            return (
              <button
                key={tpl.id}
                type="button"
                onClick={() => initializeTemplate(tpl, fields)}
                className={`text-left p-4 rounded-2xl border transition-all cursor-pointer ${
                  active
                    ? 'border-[#0E6954] bg-[#0E6954]/8 shadow-sm'
                    : 'border-[var(--bwos-border,rgba(7,14,26,0.1))] bg-[var(--bwos-surface,#FFFFFF)] hover:border-[#0E6954]/40'
                }`}
              >
                <div className="flex items-start justify-between gap-2 mb-1">
                  <FileText className="w-4 h-4 text-[#0E6954] shrink-0 mt-0.5" />
                  <StatusBadge
                    status={tpl.isCustom ? 'INFO' : 'ACTIVE'}
                    label={tpl.isCustom ? 'Custom' : tpl.stageTag || tpl.category}
                  />
                </div>
                <div className="text-sm font-bold text-[var(--bwos-ink,#070E1A)]">{tpl.title}</div>
                <div className="text-[11px] font-mono text-[var(--bwos-muted,#516075)] mt-1">
                  {tpl.code} • {tpl.audience || 'Client'} • {fieldCount} fields
                </div>
              </button>
            );
          })}
        </div>

        {/* Dynamic Field Extractor & Generator */}
        <div className="lg:col-span-6 xl:col-span-5">
          <SectionCard
            title={selected ? selected.title : 'Select a Template'}
            subtitle={
              selected
                ? `${selected.code} · ${placeholders.length} dynamic [Field_Name] placeholders detected`
                : 'Select any corporate template to populate fields'
            }
          >
            {selected && (
              <div className="space-y-3 text-xs">
                {/* 1-Click Auto-Fill from Live Mortgage Application / Lead */}
                <div className="p-3 rounded-xl bg-[#0E6954]/8 border border-[#0E6954]/25 space-y-1.5">
                  <label className="flex items-center gap-1.5 font-bold text-[#0E6954]">
                    <UserCheck className="w-3.5 h-3.5" />
                    1-Click Auto-Fill from Mortgage Application / Lead (BW-REF)
                  </label>
                  <select
                    value={selectedSourceKey}
                    onChange={(e) => applyAutofill(e.target.value)}
                    data-testid="studio-autofill-select"
                    className="w-full h-9 px-2.5 rounded-lg bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.16))] text-xs"
                  >
                    <option value="">
                      {sources.length > 0
                        ? `Select from ${sources.length} live Mortgage Applications & Leads…`
                        : 'No live Mortgage Applications or Leads yet — enter fields below'}
                    </option>
                    {sources.map((s) => (
                      <option key={`${s.kind}:${s.id}`} value={`${s.kind}:${s.id}`}>
                        [{s.kind === 'case_login' ? 'CASE' : 'LEAD'}] {s.ref} — {s.clientName || 'Client'} ({s.bankName})
                      </option>
                    ))}
                  </select>
                </div>

                {/* Dynamic Extracted [Placeholder] Inputs */}
                <div className="max-h-60 overflow-y-auto pr-1 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {placeholders.map((k) => (
                    <div key={k}>
                      <label className="block font-semibold mb-1 text-[11px] truncate" title={`[${k}]`}>
                        {k.replace(/_/g, ' ')}
                      </label>
                      <input
                        type="text"
                        value={fields[k] ?? ''}
                        placeholder={`[${k}]`}
                        onChange={(e) => {
                          const next = { ...fields, [k]: e.target.value };
                          setFields(next);
                          setBodyText(fillFields(selected.body_template || '', next));
                        }}
                        className="w-full h-8 px-2.5 rounded-lg bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                      />
                    </div>
                  ))}
                </div>

                {/* Editable Document Text */}
                <div>
                  <label className="block font-semibold mb-1">Live Merged Document Body (Editable)</label>
                  <textarea
                    rows={6}
                    value={bodyText}
                    onChange={(e) => setBodyText(e.target.value)}
                    className="w-full p-2.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))] text-xs font-mono"
                  />
                </div>

                {/* Actions */}
                <div className="pt-1 flex flex-col gap-2">
                  <ActionButton
                    variant="primary"
                    loading={busy}
                    icon={<Sparkles className="w-4 h-4" />}
                    onClick={() => generateAndPreview(selected)}
                  >
                    Generate & Preview Packet
                  </ActionButton>
                  <div className="grid grid-cols-2 gap-2">
                    <ActionButton
                      variant="gold"
                      size="sm"
                      icon={<Eye className="w-3.5 h-3.5" />}
                      onClick={openInStudioDirect}
                    >
                      Open in Preview Studio
                    </ActionButton>
                    <ActionButton
                      variant="secondary"
                      size="sm"
                      icon={copiedPlain ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      onClick={copyPlainText}
                    >
                      {copiedPlain ? 'Copied Text' : 'Copy Plain Text'}
                    </ActionButton>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <ActionButton variant="secondary" size="sm" loading={busy} icon={<FileDown className="w-3.5 h-3.5" />} onClick={downloadServerPdf}>
                      Download PDF
                    </ActionButton>
                    <ActionButton variant="secondary" size="sm" loading={busy} icon={<FileDown className="w-3.5 h-3.5" />} onClick={downloadServerDocx}>
                      Download Word
                    </ActionButton>
                  </div>
                </div>
              </div>
            )}
          </SectionCard>
        </div>
      </div>

      {/* Custom Template Creator Modal */}
      {creatorOpen && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-2xl rounded-2xl bg-[var(--bwos-surface,#FFFFFF)] text-[var(--bwos-ink,#070E1A)] border border-[#D7B158]/40 shadow-2xl overflow-hidden">
            <div className="px-5 py-3.5 bg-[#070E1A] text-white flex items-center justify-between">
              <div className="font-bold text-sm">Create Reusable Custom Template ([Field_Name] Tags Supported)</div>
              <button type="button" onClick={() => setCreatorOpen(false)} className="p-1 rounded-lg hover:bg-white/10 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={createCustomTemplate} className="p-5 space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold mb-1">Template Title *</label>
                  <input
                    required
                    value={newTplTitle}
                    onChange={(e) => setNewTplTitle(e.target.value)}
                    placeholder="e.g., VIP Bank Valuation Waiver Request"
                    className="w-full h-9 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Template Code</label>
                  <input
                    value={newTplCode}
                    onChange={(e) => setNewTplCode(e.target.value)}
                    placeholder="e.g., BW-VIP-VAL"
                    className="w-full h-9 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold mb-1">Category</label>
                  <select
                    value={newTplCategory}
                    onChange={(e) => setNewTplCategory(e.target.value)}
                    className="w-full h-9 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                  >
                    {DOCUMENT_STUDIO_CATEGORIES.map((c) => (
                      <option key={c.id} value={c.label}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold mb-1">Audience</label>
                  <select
                    value={newTplAudience}
                    onChange={(e) => setNewTplAudience(e.target.value as typeof newTplAudience)}
                    className="w-full h-9 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                  >
                    {['Client', 'Bank', 'Developer', 'Partner', 'Staff / HR', 'Internal / Compliance'].map((a) => (
                      <option key={a} value={a}>{a}</option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label className="block font-semibold mb-1">
                  Template Body (wrap dynamic fields in [Square_Brackets]) *
                </label>
                <textarea
                  required
                  rows={8}
                  value={newTplBody}
                  onChange={(e) => setNewTplBody(e.target.value)}
                  className="w-full p-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                />
                <div className="mt-1 text-[11px] text-[#0E6954] font-semibold">
                  Detected placeholders: {extractTemplatePlaceholders(newTplBody).join(', ') || 'None'}
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <ActionButton variant="secondary" size="sm" onClick={() => setCreatorOpen(false)}>
                  Cancel
                </ActionButton>
                <ActionButton type="submit" variant="primary" size="sm" loading={busy} icon={<Save className="w-3.5 h-3.5" />}>
                  Save Reusable Template
                </ActionButton>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Sovereign DocumentPreviewStudio (A4 PDF / Word .doc / PNG / JPEG / WhatsApp) */}
      <DocumentPreviewStudio
        open={studioOpen}
        onClose={() => setStudioOpen(false)}
        document={studioDoc}
        onToast={(msg) => toast.success(msg)}
      />
    </div>
  );
}
