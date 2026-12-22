import React, { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  BarChart3,
  CheckSquare,
  Columns,
  Eye,
  EyeOff,
  FileText,
  ListChecks,
  Plus,
  Rows,
  Table,
  Trash2,
} from 'lucide-react';
import {
  useUiCustomiser,
  type CustomSectionBlockItem,
} from '../../context/UiCustomiserContext';

function createStarterBlock(kind: CustomSectionBlockItem['kind'], title?: string): CustomSectionBlockItem {
  const id = `blk_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  if (kind === 'checklist') {
    return {
      id,
      kind,
      title: title || 'Custom Checklist & SOP',
      items: [
        { label: 'Verify Emirates ID & Passport copy', value: '', checked: false },
        { label: 'Confirm CBUAE DBR & LTV sizing', value: '', checked: false },
      ],
    };
  }
  if (kind === 'kv') {
    return {
      id,
      kind,
      title: title || 'Key Reference Summary',
      items: [
        { label: 'Desk Lead', value: 'Betterway DIFC Advisory' },
        { label: 'SLA Target', value: '24 Hours' },
      ],
    };
  }
  if (kind === 'table') {
    return {
      id,
      kind,
      title: title || 'Custom Reference Table',
      headers: ['Item', 'Category', 'Amount (AED)', 'Status'],
      rows: [
        ['Sample Entry 1', 'Reference', '10,000', 'Active'],
        ['Sample Entry 2', 'Reference', '25,000', 'Pending'],
      ],
    };
  }
  if (kind === 'kpi') {
    return {
      id,
      kind,
      title: title || 'Custom KPI Strip',
      items: [
        { label: 'Monthly Target', value: 'AED 45M' },
        { label: 'Priority Files', value: '14' },
        { label: 'Turnaround SLA', value: '48 hrs' },
      ],
    };
  }
  return {
    id,
    kind: 'note',
    title: title || 'Custom Executive Note',
    body: 'Click to edit permanent desk instructions, bank contact numbers, or compliance reminders.',
  };
}

export function CustomSectionBlocks({
  scope,
  allowAllStaff = false,
  compact = false,
}: {
  scope: string;
  allowAllStaff?: boolean;
  compact?: boolean;
}) {
  const { canEdit, canCustomise, editMode, getCustomSections, saveCustomSections } = useUiCustomiser();
  const blocks = getCustomSections(scope);
  const [newTitle, setNewTitle] = useState('');
  const [newKind, setNewKind] = useState<CustomSectionBlockItem['kind']>('note');
  const [showBuilder, setShowBuilder] = useState(false);

  const permitted = canEdit || (allowAllStaff && canCustomise);
  const visibleBlocks = blocks.filter((b) => !b.hidden || editMode || showBuilder);

  if (visibleBlocks.length === 0 && !editMode && !showBuilder && !permitted) return null;

  const commit = (next: CustomSectionBlockItem[]) => {
    void saveCustomSections(scope, next);
  };

  const addBlock = () => {
    const blk = createStarterBlock(newKind, newTitle.trim() || undefined);
    commit([...blocks, blk]);
    setNewTitle('');
  };

  const updateBlock = (id: string, updater: (b: CustomSectionBlockItem) => CustomSectionBlockItem) => {
    commit(blocks.map((b) => (b.id === id ? updater(b) : b)));
  };

  const moveBlock = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= blocks.length) return;
    const next = [...blocks];
    [next[idx], next[target]] = [next[target], next[idx]];
    commit(next);
  };

  const kindIcon = (k: CustomSectionBlockItem['kind']) => {
    if (k === 'table') return <Table className="w-3.5 h-3.5 text-[#0E6954]" />;
    if (k === 'checklist') return <CheckSquare className="w-3.5 h-3.5 text-[#0E6954]" />;
    if (k === 'kpi') return <BarChart3 className="w-3.5 h-3.5 text-[#D7B158]" />;
    if (k === 'kv') return <ListChecks className="w-3.5 h-3.5 text-[#0E6954]" />;
    return <FileText className="w-3.5 h-3.5 text-[#D7B158]" />;
  };

  return (
    <div className="space-y-3" data-testid={`custom-section-blocks-${scope}`}>
      {permitted && (editMode || showBuilder || !compact) && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setShowBuilder((v) => !v)}
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-xl border border-dashed border-[#D7B158] bg-[#FAF5E8]/70 dark:bg-[#070E1A] text-xs font-bold text-[#070E1A] dark:text-[#ECD9A2] cursor-pointer hover:border-[#0E6954]"
          >
            <Plus className="w-3.5 h-3.5 text-[#0E6954] dark:text-[#D7B158]" />
            {showBuilder ? 'Close Custom Section Builder' : `Add Custom Section Block (${blocks.length})`}
          </button>
        </div>
      )}

      {permitted && showBuilder && (
        <div className="rounded-2xl border border-[#D7B158]/50 bg-[var(--bwos-surface,#FFFFFF)] p-3.5 shadow-xs space-y-2.5 text-xs">
          <div className="font-bold text-[#0E6954] uppercase tracking-wider text-[10.5px]">
            Add Custom Block to &ldquo;{scope}&rdquo;
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
            <input
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="Block title (optional)…"
              className="sm:col-span-2 h-8 px-2.5 rounded-lg bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
            />
            <select
              value={newKind}
              onChange={(e) => setNewKind(e.target.value as CustomSectionBlockItem['kind'])}
              className="h-8 px-2 rounded-lg bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
            >
              <option value="note">Executive Note</option>
              <option value="checklist">Checklist / SOP</option>
              <option value="kv">Key-Value Summary</option>
              <option value="kpi">KPI Metric Strip</option>
              <option value="table">Editable Data Table</option>
            </select>
            <button
              type="button"
              onClick={addBlock}
              className="h-8 px-3 rounded-lg bg-[#0E6954] hover:bg-[#0b5645] text-white font-bold inline-flex items-center justify-center gap-1 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> Add Block
            </button>
          </div>
        </div>
      )}

      {visibleBlocks.map((blk) => {
        const realIdx = blocks.findIndex((b) => b.id === blk.id);
        return (
          <div
            key={blk.id}
            className={`rounded-2xl border p-4 bg-[var(--bwos-surface,#FFFFFF)] space-y-3 text-xs ${
              blk.hidden
                ? 'border-dashed border-[#D7B158] opacity-65'
                : 'border-[var(--bwos-border,rgba(7,14,26,0.12))]'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[var(--bwos-border,rgba(7,14,26,0.08))]">
              <div className="flex items-center gap-2 min-w-0 flex-1">
                {kindIcon(blk.kind)}
                {permitted ? (
                  <input
                    value={blk.title}
                    onChange={(e) => updateBlock(blk.id, (b) => ({ ...b, title: e.target.value }))}
                    className="flex-1 min-w-[140px] font-bold text-sm bg-transparent focus:bg-[#FAF5E8] dark:focus:bg-white/10 focus:outline-none rounded px-1"
                  />
                ) : (
                  <strong className="text-sm truncate">{blk.title}</strong>
                )}
              </div>
              {permitted && (
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => updateBlock(blk.id, (b) => ({ ...b, hidden: !b.hidden }))}
                    title={blk.hidden ? 'Unhide block' : 'Hide block'}
                    className="p-1 rounded hover:bg-black/5 cursor-pointer"
                  >
                    {blk.hidden ? <Eye className="w-3.5 h-3.5 text-[#0E6954]" /> : <EyeOff className="w-3.5 h-3.5" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => moveBlock(realIdx, -1)}
                    disabled={realIdx <= 0}
                    className="p-1 rounded hover:bg-black/5 disabled:opacity-30 cursor-pointer"
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => moveBlock(realIdx, 1)}
                    disabled={realIdx === blocks.length - 1}
                    className="p-1 rounded hover:bg-black/5 disabled:opacity-30 cursor-pointer"
                  >
                    <ArrowDown className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => commit(blocks.filter((x) => x.id !== blk.id))}
                    title="Delete custom block"
                    className="p-1 rounded text-rose-600 hover:bg-rose-50 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>

            {blk.kind === 'note' && (
              permitted ? (
                <textarea
                  rows={3}
                  value={blk.body || ''}
                  onChange={(e) => updateBlock(blk.id, (b) => ({ ...b, body: e.target.value }))}
                  className="w-full p-2.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.1))]"
                />
              ) : (
                <p className="whitespace-pre-line leading-relaxed">{blk.body}</p>
              )
            )}

            {blk.kind === 'checklist' && (
              <div className="space-y-1.5">
                {(blk.items ?? []).map((it, i) => (
                  <div key={i} className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={Boolean(it.checked)}
                      onChange={(e) =>
                        updateBlock(blk.id, (b) => {
                          const items = [...(b.items ?? [])];
                          items[i] = { ...items[i], checked: e.target.checked };
                          return { ...b, items };
                        })
                      }
                      className="accent-[#0E6954]"
                    />
                    <input
                      value={it.label}
                      readOnly={!permitted}
                      onChange={(e) =>
                        updateBlock(blk.id, (b) => {
                          const items = [...(b.items ?? [])];
                          items[i] = { ...items[i], label: e.target.value };
                          return { ...b, items };
                        })
                      }
                      className={`flex-1 bg-transparent focus:bg-[#FAF5E8] rounded px-1 ${
                        it.checked ? 'line-through opacity-60' : ''
                      }`}
                    />
                  </div>
                ))}
                {permitted && (
                  <button
                    type="button"
                    onClick={() =>
                      updateBlock(blk.id, (b) => ({
                        ...b,
                        items: [...(b.items ?? []), { label: 'New checklist item', value: '', checked: false }],
                      }))
                    }
                    className="text-[11px] font-bold text-[#0E6954] inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3 h-3" /> Add Item
                  </button>
                )}
              </div>
            )}

            {blk.kind === 'kv' && (
              <div className="space-y-1.5">
                {(blk.items ?? []).map((it, i) => (
                  <div key={i} className="grid grid-cols-2 gap-2">
                    <input
                      value={it.label}
                      readOnly={!permitted}
                      onChange={(e) =>
                        updateBlock(blk.id, (b) => {
                          const items = [...(b.items ?? [])];
                          items[i] = { ...items[i], label: e.target.value };
                          return { ...b, items };
                        })
                      }
                      className="h-8 px-2 rounded-lg bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.1))] font-semibold"
                    />
                    <input
                      value={it.value}
                      readOnly={!permitted}
                      onChange={(e) =>
                        updateBlock(blk.id, (b) => {
                          const items = [...(b.items ?? [])];
                          items[i] = { ...items[i], value: e.target.value };
                          return { ...b, items };
                        })
                      }
                      className="h-8 px-2 rounded-lg bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.1))] font-mono"
                    />
                  </div>
                ))}
                {permitted && (
                  <button
                    type="button"
                    onClick={() =>
                      updateBlock(blk.id, (b) => ({
                        ...b,
                        items: [...(b.items ?? []), { label: 'Label', value: 'Value' }],
                      }))
                    }
                    className="text-[11px] font-bold text-[#0E6954] inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3 h-3" /> Add Field
                  </button>
                )}
              </div>
            )}

            {blk.kind === 'kpi' && (
              <div className="space-y-2">
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                  {(blk.items ?? []).map((it, i) => (
                    <div
                      key={i}
                      className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.1))] border-t-2 border-t-[#0E6954]"
                    >
                      <input
                        value={it.label}
                        readOnly={!permitted}
                        onChange={(e) =>
                          updateBlock(blk.id, (b) => {
                            const items = [...(b.items ?? [])];
                            items[i] = { ...items[i], label: e.target.value };
                            return { ...b, items };
                          })
                        }
                        className="w-full text-[10px] font-bold uppercase tracking-wider opacity-75 bg-transparent focus:bg-white rounded px-0.5"
                      />
                      <input
                        value={it.value}
                        readOnly={!permitted}
                        onChange={(e) =>
                          updateBlock(blk.id, (b) => {
                            const items = [...(b.items ?? [])];
                            items[i] = { ...items[i], value: e.target.value };
                            return { ...b, items };
                          })
                        }
                        className="w-full text-base font-extrabold font-mono mt-1 bg-transparent focus:bg-white rounded px-0.5"
                      />
                    </div>
                  ))}
                </div>
                {permitted && (
                  <button
                    type="button"
                    onClick={() =>
                      updateBlock(blk.id, (b) => ({
                        ...b,
                        items: [...(b.items ?? []), { label: 'Metric', value: '0' }],
                      }))
                    }
                    className="text-[11px] font-bold text-[#0E6954] inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3 h-3" /> Add KPI Card
                  </button>
                )}
              </div>
            )}

            {blk.kind === 'table' && (
              <div className="space-y-2">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-[11px] border-collapse">
                    <thead>
                      <tr className="bg-[#070E1A] text-white">
                        {(blk.headers ?? []).map((h, ci) => (
                          <th key={ci} className="p-1.5 border border-[#070E1A]">
                            <input
                              value={h}
                              readOnly={!permitted}
                              onChange={(e) =>
                                updateBlock(blk.id, (b) => {
                                  const headers = [...(b.headers ?? [])];
                                  headers[ci] = e.target.value;
                                  return { ...b, headers };
                                })
                              }
                              className="w-full bg-transparent text-white font-bold focus:bg-white/15 rounded px-1"
                            />
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {(blk.rows ?? []).map((row, ri) => (
                        <tr key={ri} className={ri % 2 === 0 ? 'bg-white dark:bg-transparent' : 'bg-black/[0.02]'}>
                          {(blk.headers ?? []).map((_, ci) => (
                            <td key={ci} className="p-1 border border-[var(--bwos-border,rgba(7,14,26,0.1))]">
                              <input
                                value={row[ci] ?? ''}
                                readOnly={!permitted}
                                onChange={(e) =>
                                  updateBlock(blk.id, (b) => {
                                    const rows = (b.rows ?? []).map((r) => [...r]);
                                    rows[ri][ci] = e.target.value;
                                    return { ...b, rows };
                                  })
                                }
                                className="w-full bg-transparent focus:bg-[#FAF5E8] rounded px-1"
                              />
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {permitted && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        updateBlock(blk.id, (b) => ({
                          ...b,
                          rows: [...(b.rows ?? []), (b.headers ?? []).map(() => '')],
                        }))
                      }
                      className="text-[11px] font-bold text-[#0E6954] inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Rows className="w-3 h-3" /> + Row
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        updateBlock(blk.id, (b) => ({
                          ...b,
                          headers: [...(b.headers ?? []), `Column ${(b.headers?.length ?? 0) + 1}`],
                          rows: (b.rows ?? []).map((r) => [...r, '']),
                        }))
                      }
                      className="text-[11px] font-bold text-[#8A6518] inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Columns className="w-3 h-3" /> + Column
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
