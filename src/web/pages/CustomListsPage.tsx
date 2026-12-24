import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Download, ListChecks, Plus, Trash2 } from 'lucide-react';
import { apiDelete, apiGet, apiPost, downloadAuthFile } from '../lib/api';
import { useToast } from '../lib/toast';
import { ActionButton, EmptyState, PageHeader, SectionCard } from '../ui/kit';
import { useLiveReload } from '../lib/live';
import { usePaged } from '../components/paging';

interface CustomFieldDef {
  key: string;
  label: string;
  type: 'text' | 'number' | 'date' | 'status' | 'yes_no';
  required?: boolean;
}

interface CustomListDef {
  id: number;
  key: string;
  name: string;
  description?: string;
  fields: CustomFieldDef[];
}

export function CustomListsPage() {
  const toast = useToast();
  const navigate = useNavigate();
  const { key: paramKey } = useParams<{ key?: string }>();

  const [lists, setLists] = useState<CustomListDef[]>([]);
  const [selectedKey, setSelectedKey] = useState<string>(paramKey || '');
  const [activeList, setActiveList] = useState<CustomListDef | null>(null);
  const [rows, setRows] = useState<Array<{ id: number; data: Record<string, unknown>; created_by_name?: string }>>([]);
  const [newListName, setNewListName] = useState('');
  const [rowDraft, setRowDraft] = useState<Record<string, string>>({});

  useEffect(() => {
    if (paramKey) setSelectedKey(paramKey);
  }, [paramKey]);

  const loadLists = useCallback(async () => {
    try {
      const res = await apiGet<{ lists?: CustomListDef[] }>('/api/lists');
      const items = Array.isArray(res?.lists) ? res.lists : [];
      setLists(items);
      if (items[0] && !selectedKey && !paramKey) {
        setSelectedKey(items[0].key);
      }
    } catch {
      // ignore
    }
  }, [paramKey, selectedKey]);

  const loadRows = useCallback(async (listKey: string) => {
    if (!listKey) return;
    try {
      const res = await apiGet<{
        list?: CustomListDef;
        rows?: Array<{ id: number; data: Record<string, unknown>; created_by_name?: string }>;
      }>(`/api/lists/${encodeURIComponent(listKey)}`);
      setActiveList(res?.list || null);
      setRows(Array.isArray(res?.rows) ? res.rows : []);
    } catch {
      setRows([]);
    }
  }, []);

  useEffect(() => {
    loadLists();
  }, [loadLists]);
  useLiveReload(loadLists, ['lists']);

  useEffect(() => {
    if (selectedKey) loadRows(selectedKey);
  }, [selectedKey, loadRows]);

  async function createList(e: React.FormEvent) {
    e.preventDefault();
    if (!newListName.trim()) return;
    try {
      const created = await apiPost<CustomListDef>('/api/lists', {
        name: newListName.trim(),
        description: 'Betterway custom brokerage tracker',
        visible_to: 'staff',
        fields: [
          { key: 'item', label: 'Item / Contact', type: 'text', required: true },
          { key: 'owner', label: 'Owner / Bank', type: 'text', required: false },
          { key: 'notes', label: 'Notes', type: 'text', required: false },
        ],
      });
      setNewListName('');
      toast.success('Custom list created');
      if (created?.key) {
        setSelectedKey(created.key);
        navigate(`/lists/${encodeURIComponent(created.key)}`);
      }
      loadLists();
    } catch (err) {
      toast.error(err);
    }
  }

  async function addRow(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedKey) return;
    try {
      await apiPost(`/api/lists/${encodeURIComponent(selectedKey)}/rows`, {
        data: rowDraft,
      });
      setRowDraft({});
      toast.success('Row added');
      loadRows(selectedKey);
    } catch (err) {
      toast.error(err);
    }
  }

  async function removeRow(id: number) {
    if (!selectedKey) return;
    try {
      await apiDelete(`/api/lists/${encodeURIComponent(selectedKey)}/rows/${encodeURIComponent(String(id))}`);
      loadRows(selectedKey);
    } catch (err) {
      toast.error(err);
    }
  }

  const columns: CustomFieldDef[] =
    activeList?.fields && activeList.fields.length > 0
      ? activeList.fields
      : [
          { key: 'item', label: 'Item', type: 'text' },
          { key: 'notes', label: 'Notes', type: 'text' },
        ];
  const paged = usePaged(rows, { key: selectedKey });

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Tools"
        title="My Lists"
        subtitle="Your own trackers: bank contacts, trustee offices, developer dates or anything else."
        actions={
          selectedKey && (
            <ActionButton
              variant="secondary"
              size="sm"
              icon={<Download className="w-3.5 h-3.5" />}
              onClick={() => downloadAuthFile(`/api/lists/${encodeURIComponent(selectedKey)}/export.csv`, `${selectedKey}.csv`)}
            >
              Export CSV
            </ActionButton>
          )
        }
      />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <SectionCard title="Lists">
          <form onSubmit={createList} className="flex gap-2 mb-3">
            <input
              type="text"
              value={newListName}
              onChange={(e) => setNewListName(e.target.value)}
              placeholder="New list title…"
              className="flex-1 h-9 px-3 rounded-xl text-xs bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.12))]"
            />
            <ActionButton type="submit" variant="primary" size="sm" icon={<Plus className="w-3.5 h-3.5" />}>
              Add
            </ActionButton>
          </form>
          <div className="space-y-1.5">
            {lists.map((l) => (
              <button
                key={l.key}
                type="button"
                onClick={() => {
                  setSelectedKey(l.key);
                  navigate(`/lists/${encodeURIComponent(l.key)}`);
                }}
                className={`w-full text-left px-3 py-2 rounded-xl text-xs font-semibold cursor-pointer ${
                  selectedKey === l.key
                    ? 'bg-[#0E6954] text-white'
                    : 'bg-[var(--bwos-surface-2,#F6F4EF)] hover:bg-black/5'
                }`}
              >
                {l.name}
              </button>
            ))}
          </div>
        </SectionCard>

        <SectionCard title={activeList ? activeList.name : selectedKey ? `List — ${selectedKey}` : 'Select a List'} className="lg:col-span-2">
          {!selectedKey ? (
            <EmptyState icon={<ListChecks className="w-5 h-5" />} title="Create or select a custom list" />
          ) : (
            <div className="space-y-4">
              <form onSubmit={addRow} className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                {columns.slice(0, 3).map((col) => (
                  <input
                    key={col.key}
                    type={col.type === 'number' ? 'number' : col.type === 'date' ? 'date' : 'text'}
                    required={col.required}
                    value={rowDraft[col.key] || ''}
                    onChange={(e) => setRowDraft((prev) => ({ ...prev, [col.key]: e.target.value }))}
                    placeholder={col.label}
                    className="h-9 px-3 rounded-xl text-xs bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.12))]"
                  />
                ))}
                <ActionButton type="submit" variant="primary" size="sm">
                  Add Row
                </ActionButton>
              </form>

              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead>
                    <tr className="border-b border-[var(--bwos-border,rgba(7,14,26,0.1))] text-[var(--bwos-muted,#516075)]">
                      {columns.map((col) => (
                        <th key={col.key} className="py-2 pr-3 font-semibold">
                          {col.label}
                        </th>
                      ))}
                      <th className="py-2 pr-3 font-semibold">Added By</th>
                      <th className="py-2 text-right font-semibold">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--bwos-border,rgba(7,14,26,0.06))]">
                    {paged.rows.map((r) => (
                      <tr key={r.id}>
                        {columns.map((col) => (
                          <td key={col.key} className="py-2.5 pr-3">
                            {col.type === 'yes_no'
                              ? r.data?.[col.key]
                                ? 'Yes'
                                : 'No'
                              : String(r.data?.[col.key] ?? '—')}
                          </td>
                        ))}
                        <td className="py-2.5 pr-3 opacity-75">{r.created_by_name || 'Staff'}</td>
                        <td className="py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => removeRow(r.id)}
                            className="text-rose-600 p-1 hover:bg-rose-500/10 rounded cursor-pointer"
                            aria-label="Delete row"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {paged.pager}
            </div>
          )}
        </SectionCard>
      </div>
    </div>
  );
}
