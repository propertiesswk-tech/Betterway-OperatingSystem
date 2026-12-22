import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { Columns, Eye, EyeOff, Plus, Trash2, X } from 'lucide-react';
import {
  useUiCustomiser,
  type CustomColumnDef,
} from '../../context/UiCustomiserContext';

export function useCustomColumns(scope: string) {
  const {
    canEdit,
    canCustomise,
    getCustomColumns,
    saveCustomColumns,
    getCustomColumnValue,
    setCustomColumnValue,
  } = useUiCustomiser();
  const columns = getCustomColumns(scope);
  const visibleColumns = columns.filter((c) => !c.hidden);

  return {
    scope,
    canEdit,
    canCustomise,
    columns,
    visibleColumns,
    saveColumns: (cols: CustomColumnDef[]) => saveCustomColumns(scope, cols),
    getValue: (rowId: string, colKey: string) => getCustomColumnValue(scope, rowId, colKey),
    setValue: (rowId: string, colKey: string, val: string) =>
      setCustomColumnValue(scope, rowId, colKey, val),
  };
}

export type CustomColumnsApi = ReturnType<typeof useCustomColumns>;

export function ExtraTh({ c, className = 'py-2 px-2.5' }: { c: CustomColumnsApi; className?: string }) {
  if (c.visibleColumns.length === 0) return null;
  return (
    <>
      {c.visibleColumns.map((col) => (
        <th key={col.key} className={className}>
          {col.label}
        </th>
      ))}
    </>
  );
}

export function ExtraTd({
  c,
  rowId,
  className = 'py-2 px-2.5',
}: {
  c: CustomColumnsApi;
  rowId: string;
  className?: string;
}) {
  if (c.visibleColumns.length === 0) return null;
  return (
    <>
      {c.visibleColumns.map((col) => {
        const val = c.getValue(rowId, col.key);
        return (
          <td key={col.key} className={className}>
            <input
              type={col.type === 'number' ? 'number' : col.type === 'date' ? 'date' : 'text'}
              value={val}
              onChange={(e) => c.setValue(rowId, col.key, e.target.value)}
              placeholder="—"
              aria-label={`${col.label} for ${rowId}`}
              className="w-full min-w-[72px] h-7 px-1.5 rounded bg-transparent hover:bg-black/5 focus:bg-white focus:outline-none focus:ring-1 focus:ring-[#0E6954] text-xs"
            />
          </td>
        );
      })}
    </>
  );
}

export function CustomColumnsManager({
  scope,
  title = 'Custom Table Columns',
  allowAllStaff = false,
}: {
  scope: string;
  title?: string;
  allowAllStaff?: boolean;
}) {
  const c = useCustomColumns(scope);
  const [open, setOpen] = useState(false);
  const [label, setLabel] = useState('');
  const [type, setType] = useState<CustomColumnDef['type']>('text');

  if (!c.canEdit && !(allowAllStaff && c.canCustomise)) return null;

  const addColumn = () => {
    const clean = label.trim();
    if (!clean) return;
    const base =
      clean
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_|_$/g, '')
        .slice(0, 24) || 'col';
    let key = `col_${base}`;
    for (let i = 2; c.columns.some((x) => x.key === key); i++) key = `col_${base}_${i}`;
    void c.saveColumns([...c.columns, { key, label: clean, type, hidden: false }]);
    setLabel('');
  };

  const toggleHidden = (key: string) => {
    void c.saveColumns(
      c.columns.map((col) => (col.key === key ? { ...col, hidden: !col.hidden } : col)),
    );
  };

  const renameCol = (key: string, nextLabel: string) => {
    void c.saveColumns(
      c.columns.map((col) => (col.key === key ? { ...col, label: nextLabel } : col)),
    );
  };

  const removeCol = (key: string) => {
    void c.saveColumns(c.columns.filter((col) => col.key !== key));
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border border-[var(--bwos-border,rgba(7,14,26,0.16))] bg-[var(--bwos-surface,#FFFFFF)] text-xs font-semibold hover:border-[#0E6954] cursor-pointer"
      >
        <Columns className="w-3.5 h-3.5 text-[#0E6954] dark:text-[#D7B158]" />
        <span>Custom Columns</span>
        {c.columns.length > 0 && (
          <span className="px-1.5 rounded-full bg-[#0E6954]/15 text-[#0E6954] text-[10px] font-mono font-bold">
            {c.visibleColumns.length}/{c.columns.length}
          </span>
        )}
      </button>

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
        <div
          role="dialog"
          aria-modal="true"
          aria-label={title}
          className="fixed inset-0 z-[110] flex items-center justify-center bg-black/60 backdrop-blur-xs p-3"
          onClick={() => setOpen(false)}
        >
          <div
            className="w-full max-w-lg rounded-2xl bg-[var(--bwos-surface,#FFFFFF)] text-[var(--bwos-ink,#070E1A)] border border-[#D7B158]/40 shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 bg-[#070E1A] text-white flex items-center justify-between">
              <div className="font-bold text-sm">{title}</div>
              <button type="button" onClick={() => setOpen(false)} className="p-1 rounded hover:bg-white/10 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-4 text-xs">
              <div className="flex gap-2">
                <input
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                  placeholder="New column name (e.g. RM Contact, Pre-Approval SLA)…"
                  className="flex-1 h-8 px-2.5 rounded-lg bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                />
                <select
                  value={type}
                  onChange={(e) => setType(e.target.value as CustomColumnDef['type'])}
                  className="h-8 px-2 rounded-lg bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                >
                  <option value="text">Text</option>
                  <option value="number">Number</option>
                  <option value="date">Date</option>
                </select>
                <button
                  type="button"
                  onClick={addColumn}
                  className="h-8 px-3 rounded-lg bg-[#0E6954] text-white font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" /> Add
                </button>
              </div>

              <div className="space-y-1.5 max-h-60 overflow-y-auto">
                {c.columns.length === 0 && (
                  <p className="text-[var(--bwos-muted,#5E6B7B)] text-center py-4">
                    No custom columns added yet for this table.
                  </p>
                )}
                {c.columns.map((col) => (
                  <div
                    key={col.key}
                    className="flex items-center gap-2 p-2 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.1))]"
                  >
                    <button
                      type="button"
                      onClick={() => toggleHidden(col.key)}
                      className="p-1 rounded hover:bg-black/5 cursor-pointer"
                      title={col.hidden ? 'Unhide column' : 'Hide column'}
                    >
                      {col.hidden ? <EyeOff className="w-3.5 h-3.5 text-slate-400" /> : <Eye className="w-3.5 h-3.5 text-[#0E6954]" />}
                    </button>
                    <input
                      value={col.label}
                      onChange={(e) => renameCol(col.key, e.target.value)}
                      className={`flex-1 h-7 px-2 rounded bg-white border border-black/10 font-semibold ${
                        col.hidden ? 'line-through opacity-60' : ''
                      }`}
                    />
                    <span className="text-[10px] uppercase opacity-60">{col.type}</span>
                    <button
                      type="button"
                      onClick={() => removeCol(col.key)}
                      className="p-1 rounded text-rose-600 hover:bg-rose-50 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
