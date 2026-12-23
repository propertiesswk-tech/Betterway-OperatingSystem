import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowDown, ArrowUp, Eye, EyeOff, Plus, RotateCcw, Settings2, Trash2, X } from 'lucide-react';
import {
  useUiCustomiser,
  type FormCustomField,
  type FormLayoutConfig,
} from '../../context/UiCustomiserContext';

const FIELD_TYPES: ReadonlyArray<FormCustomField['type']> = ['text', 'number', 'date', 'textarea', 'select'];

export interface BuiltInFieldMeta {
  key: string;
  label: string;
  section?: string;
}

export function useFormCustomisation(form: string) {
  const { getFormLayout, saveFormLayout } = useUiCustomiser();
  const layout = getFormLayout(form);
  return {
    layout,
    isFieldVisible: (key: string) => !layout.hidden.includes(key),
    fieldLabel: (key: string, fallback: string) => layout.renamed[key]?.trim() || fallback,
    customFields: layout.fields,
    saveLayout: (next: FormLayoutConfig) => saveFormLayout(form, next),
  };
}

/**
 * Granular Form & Field Customiser:
 * Hide/unhide built-in fields, rename built-in field labels, and add custom fields/sections.
 * Owners/Admins publish to the workspace server; others with Change the Layout access save on their own browser.
 */
export function FormCustomiser({
  form,
  title,
  builtIns,
  allowAllStaff = false,
  buttonLabel = 'Customise Fields',
}: {
  form: string;
  title?: string;
  builtIns: BuiltInFieldMeta[];
  allowAllStaff?: boolean;
  buttonLabel?: string;
}) {
  const { canEdit, canCustomise, getFormLayout, saveFormLayout } = useUiCustomiser();
  const layout = getFormLayout(form);
  const [open, setOpen] = useState(false);
  const [fields, setFields] = useState<FormCustomField[]>([]);
  const [hidden, setHidden] = useState<string[]>([]);
  const [renamed, setRenamed] = useState<Record<string, string>>({});
  const [draft, setDraft] = useState({
    label: '',
    type: 'text' as FormCustomField['type'],
    section: 'Additional Details',
    options: '',
  });
  const [busy, setBusy] = useState(false);

  const permitted = canEdit || (allowAllStaff && canCustomise);

  useEffect(() => {
    if (!open) return;
    setFields([...layout.fields]);
    setHidden([...layout.hidden]);
    setRenamed({ ...layout.renamed });
  }, [open, layout]);

  if (!permitted) return null;

  const addField = () => {
    const label = draft.label.trim();
    if (!label) return;
    const base =
      label
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_|_$/g, '')
        .slice(0, 30) || 'field';
    let key = `x_${base}`;
    for (let i = 2; fields.some((f) => f.key === key); i++) key = `x_${base}_${i}`;
    setFields((prev) => [
      ...prev,
      {
        key,
        label,
        type: draft.type,
        section: draft.section.trim() || 'Additional Details',
        options:
          draft.type === 'select'
            ? draft.options
                .split(',')
                .map((o) => o.trim())
                .filter(Boolean)
            : undefined,
      },
    ]);
    setDraft((d) => ({ ...d, label: '', options: '' }));
  };

  const moveField = (idx: number, dir: -1 | 1) => {
    setFields((prev) => {
      const target = idx + dir;
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      [next[idx], next[target]] = [next[target], next[idx]];
      return next;
    });
  };

  const handleSave = async () => {
    setBusy(true);
    try {
      await saveFormLayout(form, { fields, hidden, renamed });
      setOpen(false);
    } finally {
      setBusy(false);
    }
  };

  const handleReset = async () => {
    setFields([]);
    setHidden([]);
    setRenamed({});
    setBusy(true);
    try {
      await saveFormLayout(form, { fields: [], hidden: [], renamed: {} });
      setOpen(false);
    } finally {
      setBusy(false);
    }
  };

  const activeOverrides = layout.hidden.length + Object.keys(layout.renamed).length + layout.fields.length;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        data-testid={`form-customiser-btn-${form}`}
        className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border border-[#D7B158]/50 bg-[#FAF5E8] dark:bg-[#070E1A] text-[#070E1A] dark:text-[#ECD9A2] text-xs font-bold hover:border-[#0E6954] cursor-pointer transition"
      >
        <Settings2 className="w-3.5 h-3.5 text-[#0E6954] dark:text-[#D7B158]" />
        <span>{buttonLabel}</span>
        {activeOverrides > 0 && (
          <span className="px-1.5 py-0.2 rounded-full bg-[#0E6954] text-white text-[10px] font-mono">
            {activeOverrides}
          </span>
        )}
      </button>

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Customise ${title || form}`}
          className="fixed inset-0 z-[110] flex items-center justify-center bg-black/60 backdrop-blur-xs p-3"
          onClick={() => setOpen(false)}
        >
          <div
            className="w-full max-w-2xl max-h-[88vh] rounded-2xl bg-[var(--bwos-surface,#FFFFFF)] text-[var(--bwos-ink,#070E1A)] border border-[#D7B158]/40 shadow-2xl flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 bg-[#070E1A] text-white border-b border-[#D7B158]/30 flex items-center justify-between">
              <div>
                <div className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#D7B158]">
                  Form & Field Customiser
                </div>
                <h3 className="text-sm font-bold">{title || form}</h3>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close form customiser"
                className="p-1.5 rounded-lg hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-5 text-xs flex-1">
              {/* Built-In Fields: Show / Hide + Rename Label */}
              {builtIns.length > 0 && (
                <div className="space-y-2">
                  <div className="font-bold text-[#0E6954] uppercase tracking-wider text-[10.5px]">
                    Built-In Fields — Show / Hide & Rename Labels ({builtIns.length - hidden.length}/{builtIns.length} visible)
                  </div>
                  <div className="space-y-1.5 max-h-60 overflow-y-auto pr-1">
                    {builtIns.map((b) => {
                      const isHidden = hidden.includes(b.key);
                      const customLabel = renamed[b.key] ?? '';
                      return (
                        <div
                          key={b.key}
                          className={`flex flex-wrap sm:flex-nowrap items-center gap-2 p-2 rounded-xl border ${
                            isHidden
                              ? 'bg-black/5 border-transparent opacity-60'
                              : 'bg-[var(--bwos-surface-2,#F6F4EF)] border-[var(--bwos-border,rgba(7,14,26,0.1))]'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() =>
                              setHidden((prev) =>
                                isHidden ? prev.filter((x) => x !== b.key) : [...prev, b.key],
                              )
                            }
                            title={isHidden ? 'Show field' : 'Hide field'}
                            className={`px-2 py-1 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer shrink-0 ${
                              isHidden
                                ? 'bg-slate-200 text-slate-600'
                                : 'bg-[#EDF7F4] text-[#0E6954] border border-[#0E6954]/25'
                            }`}
                          >
                            {isHidden ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                            {isHidden ? 'Hidden' : 'Visible'}
                          </button>
                          <span className={`text-[11px] font-semibold w-40 truncate ${isHidden ? 'line-through' : ''}`}>
                            {b.label}
                          </span>
                          <input
                            value={customLabel}
                            onChange={(e) =>
                              setRenamed((prev) => {
                                const next = { ...prev };
                                if (e.target.value) next[b.key] = e.target.value;
                                else delete next[b.key];
                                return next;
                              })
                            }
                            placeholder={`Rename "${b.label}"…`}
                            className="flex-1 min-w-[140px] h-7 px-2 rounded-lg bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))] text-[11px]"
                          />
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Add Custom Field */}
              <div className="rounded-xl border border-[var(--bwos-border,rgba(7,14,26,0.12))] bg-[var(--bwos-surface-2,#F6F4EF)] p-3.5 space-y-2.5">
                <div className="font-bold text-[#0E6954] uppercase tracking-wider text-[10.5px]">
                  Add Custom Field / Column
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                  <div className="sm:col-span-2">
                    <label className="block font-semibold mb-1">Field Label</label>
                    <input
                      value={draft.label}
                      onChange={(e) => setDraft((d) => ({ ...d, label: e.target.value }))}
                      placeholder="e.g. Emirates ID Expiry / Developer Name"
                      className="w-full h-8 px-2.5 rounded-lg bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">Type</label>
                    <select
                      value={draft.type}
                      onChange={(e) => setDraft((d) => ({ ...d, type: e.target.value as FormCustomField['type'] }))}
                      className="w-full h-8 px-2 rounded-lg bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                    >
                      {FIELD_TYPES.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">Section</label>
                    <input
                      value={draft.section}
                      onChange={(e) => setDraft((d) => ({ ...d, section: e.target.value }))}
                      className="w-full h-8 px-2.5 rounded-lg bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                    />
                  </div>
                  {draft.type === 'select' && (
                    <div className="sm:col-span-4">
                      <label className="block font-semibold mb-1">Dropdown Options (comma separated)</label>
                      <input
                        value={draft.options}
                        onChange={(e) => setDraft((d) => ({ ...d, options: e.target.value }))}
                        placeholder="Option A, Option B, Option C"
                        className="w-full h-8 px-2.5 rounded-lg bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                      />
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={addField}
                  className="h-8 px-3 rounded-lg bg-[#0E6954] hover:bg-[#0b5645] text-white font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" /> Add Field
                </button>
              </div>

              {/* Active Custom Fields */}
              {fields.length > 0 && (
                <div className="space-y-1.5">
                  <div className="font-bold text-[#0E6954] uppercase tracking-wider text-[10.5px]">
                    Custom Fields ({fields.length})
                  </div>
                  {fields.map((f, idx) => (
                    <div
                      key={f.key}
                      className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl border border-[var(--bwos-border,rgba(7,14,26,0.1))] bg-[var(--bwos-surface-2,#F6F4EF)]"
                    >
                      <div className="min-w-0">
                        <strong className="text-[var(--bwos-ink,#070E1A)]">{f.label}</strong>
                        <span className="ml-2 text-[10.5px] text-[var(--bwos-muted,#5E6B7B)]">
                          {f.type} · {f.section}
                        </span>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => moveField(idx, -1)}
                          disabled={idx === 0}
                          className="p-1 rounded hover:bg-black/5 disabled:opacity-30 cursor-pointer"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => moveField(idx, 1)}
                          disabled={idx === fields.length - 1}
                          className="p-1 rounded hover:bg-black/5 disabled:opacity-30 cursor-pointer"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setFields((prev) => prev.filter((x) => x.key !== f.key))}
                          className="p-1 rounded text-rose-600 hover:bg-rose-50 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="px-5 py-3 border-t border-[var(--bwos-border,rgba(7,14,26,0.1))] flex items-center justify-between gap-2 bg-[var(--bwos-surface-2,#F6F4EF)]">
              <button
                type="button"
                onClick={handleReset}
                disabled={busy}
                className="h-8 px-3 rounded-lg border border-black/15 bg-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" /> Reset Form
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="h-8 px-3 rounded-lg border border-black/15 bg-white text-xs font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleSave}
                  className="h-8 px-4 rounded-lg bg-[#0E6954] hover:bg-[#0b5645] text-white text-xs font-bold cursor-pointer disabled:opacity-60"
                >
                  {busy ? 'Saving…' : canEdit ? 'Save for Workspace' : 'Save Layout'}
                </button>
              </div>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
