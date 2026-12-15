import React, { useCallback, useEffect, useState } from 'react';
import { Download, ListChecks, Plus, Trash2 } from 'lucide-react';
import { apiDelete, apiGet, apiPost, downloadAuthFile } from '../lib/api';
import { useToast } from '../lib/toast';
import { ActionButton, EmptyState, PageHeader, SectionCard } from '../ui/kit';

interface CustomListDef {
  key: string;
  title: string;
  description?: string;
  columns?: string[];
}

export function CustomListsPage() {
  const toast = useToast();
  const [lists, setLists] = useState<CustomListDef[]>([]);
  const [selectedKey, setSelectedKey] = useState<string>('');
  const [rows, setRows] = useState<Array<Record<string, unknown>>>([]);
  const [newListTitle, setNewListTitle] = useState('');
  const [newRowLabel, setNewRowLabel] = useState('');

  const loadLists = useCallback(async () => {
    try {
      const res = await apiGet<{ lists?: CustomListDef[] }>('/api/lists');
      const items = Array.isArray(res?.lists) ? res.lists : [];
      setLists(items);
      if (items[0] && !selectedKey) setSelectedKey(items[0].key);
    } catch {
      // ignore
    }
  }, [selectedKey]);

  const loadRows = useCallback(async (key: string) => {
    if (!key) return;
    try {
      const res = await apiGet<{ rows?: Array<Record<string, unknown>> }>(`/api/lists/${encodeURIComponent(key)}`);
      setRows(Array.isArray(res?.rows) ? res.rows : []);
    } catch {
      setRows([]);
    }
  }, []);

  useEffect(() => {
    loadLists();
  }, [loadLists]);

  useEffect(() => {
    if (selectedKey) loadRows(selectedKey);
  }, [selectedKey, loadRows]);

  async function createList(e: React.FormEvent) {
    e.preventDefault();
    if (!newListTitle.trim()) return;
    try {
      const key = newListTitle.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_');
      await apiPost('/api/lists', { key, title: newListTitle.trim(), columns: ['Item', 'Owner', 'Notes'] });
      setNewListTitle('');
      toast.success('Custom list created');
      setSelectedKey(key);
      loadLists();
    } catch (err) {
      toast.error(err);
    }
  }

  async function addRow(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedKey || !newRowLabel.trim()) return;
    try {
      await apiPost(`/api/lists/${encodeURIComponent(selectedKey)}/rows`, {
        data: { Item: newRowLabel.trim(), Status: 'ACTIVE' },
      });
      setNewRowLabel('');
      loadRows(selectedKey);
    } catch (err) {
      toast.error(err);
    }
  }

  async function removeRow(id: string) {
    if (!selectedKey) return;
    try {
      await apiDelete(`/api/lists/${encodeURIComponent(selectedKey)}/rows/${encodeURIComponent(id)}`);
      loadRows(selectedKey);
    } catch (err) {
      toast.error(err);
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Workspace Ledgers"
        title="Custom Brokerage Lists"
        subtitle="Create structured trackers for bank RM contacts, trustee centres & developer schedules."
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
              value={newListTitle}
              onChange={(e) => setNewListTitle(e.target.value)}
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
                onClick={() => setSelectedKey(l.key)}
                className={`w-full text-left px-3 py-2 rounded-xl text-xs font-semibold cursor-pointer ${
                  selectedKey === l.key
                    ? 'bg-[#0E6954] text-white'
                    : 'bg-[var(--bwos-surface-2,#F6F4EF)] hover:bg-black/5'
                }`}
              >
                {l.title}
              </button>
            ))}
          </div>
        </SectionCard>

        <SectionCard title={selectedKey ? `Rows — ${selectedKey}` : 'Select a List'} className="lg:col-span-2">
          {!selectedKey ? (
            <EmptyState icon={<ListChecks className="w-5 h-5" />} title="Create or select a custom list" />
          ) : (
            <div className="space-y-3">
              <form onSubmit={addRow} className="flex gap-2">
                <input
                  type="text"
                  value={newRowLabel}
                  onChange={(e) => setNewRowLabel(e.target.value)}
                  placeholder="Add list entry…"
                  className="flex-1 h-9 px-3 rounded-xl text-xs bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.12))]"
                />
                <ActionButton type="submit" variant="primary" size="sm">
                  Add Row
                </ActionButton>
              </form>
              <div className="space-y-2">
                {rows.map((r, idx) => (
                  <div
                    key={String(r.id || idx)}
                    className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex items-center justify-between text-xs"
                  >
                    <span className="truncate">{JSON.stringify(r.data || r)}</span>
                    {Boolean(r.id) && (
                      <button
                        type="button"
                        onClick={() => removeRow(String(r.id))}
                        className="text-rose-600 p-1 hover:bg-rose-500/10 rounded cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </SectionCard>
      </div>
    </div>
  );
}
