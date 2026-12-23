// Bulk calling lists, for the Owners, the office admin, HR and the managers: upload a file of numbers of any size,
// share the numbers out to the people who will call, and follow what each one reports on each number.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ArrowLeft, Download, FileSpreadsheet, Loader2, RefreshCw, Search, Trash2, Upload, UserPlus } from 'lucide-react';
import { CALL_OUTCOMES, LIST_FIELD_LABELS, OUTCOME_LABEL, type ListField, type ListMapping } from '@shared/calling-lists';
import { apiDelete, apiGet, apiPatch, apiPost, downloadAuthFile } from '../../lib/api';
import { fmtDateTime } from '../../lib/format';
import { isLiveReload, useLiveReload } from '../../lib/live';
import { useToast } from '../../lib/toast';
import { uploadAnySize } from '../../lib/upload';
import { CallReportDialog } from '../../components/CallReportDialog';
import { sizeLabel } from '../../components/RecordFiles';
import { ActionButton, EmptyState, ErrorBox, PageHeader, SectionCard, SkeletonRows, StatTile } from '../../ui/kit';

interface CallingList {
  id: number; name: string; notes: string; fileName: string; size: number; status: string; progress: string; error: string;
  columns: string[]; mapping: ListMapping; totalRows: number; imported: number; duplicates: number; invalid: number;
  createdByName: string; createdAt: string; numbers: number; assigned: number; called: number; interested: number; converted: number;
  dncrCheckedAt: string | null; dncrCheckedBy: string;
}
interface Person { id: number; name: string; role: string; waiting: number }
interface Progress { id: number; name: string; numbers: number; called: number; interested: number; converted: number; callbacks: number; lastAt: string | null }
interface Row {
  id: number; row: number; name: string; phone: string; status: string; assignedTo: number | null; assignedName: string; attempts: number; remarks: string; callbackAt: string | null; reportedAt: string | null; ref: string; source: string[];
}

const n = (v: number) => v.toLocaleString('en-US');
const working = (l: CallingList) => l.status === 'queued' || l.status === 'importing';
const input = 'h-9 rounded-xl border border-[var(--bwos-border,rgba(7,14,26,0.14))] bg-[var(--bwos-surface,#FFFFFF)] px-3 text-xs';
const API = '/api/v1/calling-lists';

function Bar({ value, of }: { value: number; of: number }) {
  const pct = of ? Math.round((value / of) * 100) : 0;
  return (
    <div className="flex items-center gap-2 min-w-[110px]">
      <div className="h-1.5 flex-1 rounded-full bg-black/10 overflow-hidden">
        <div className="h-full bg-[#0E6954]" style={{ width: `${pct}%` }} />
      </div>
      <span className="font-mono text-[11px] w-9 text-right">{pct}%</span>
    </div>
  );
}

export function CallingListsPage() {
  const [params, setParams] = useSearchParams();
  const openId = Number(params.get('list')) || 0;
  const open = (id: number) => setParams(id ? { list: String(id) } : {});
  return openId ? <OneList key={openId} id={openId} onBack={() => open(0)} /> : <AllLists onOpen={open} />;
}

function AllLists({ onOpen }: { onOpen: (id: number) => void }) {
  const toast = useToast();
  const [lists, setLists] = useState<CallingList[] | null>(null);
  const [error, setError] = useState('');
  const [name, setName] = useState('');
  const [sending, setSending] = useState<{ name: string; at: number } | null>(null);
  const [over, setOver] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try {
      setLists((await apiGet<{ lists: CallingList[] }>(API)).lists);
      setError('');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  useLiveReload(load, ['leads']);
  const busy = lists?.some(working);
  useEffect(() => {
    if (!busy) return;
    const t = window.setInterval(() => void load(), 2500);
    return () => window.clearInterval(t);
  }, [busy, load]);

  async function add(files: File[]) {
    if (!files.length || sending) return;
    const failed: string[] = [];
    let last = 0;
    for (const f of files) {
      try {
        setSending({ name: f.name, at: 0 });
        last = (await uploadAnySize<{ listId: number }>('calling-list', { name: files.length === 1 ? name : '' }, f, { onProgress: (at) => setSending({ name: f.name, at }) })).listId;
      } catch (e) {
        failed.push(`${f.name}: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    setSending(null);
    if (failed.length) toast.error(failed.join('\n'), 'Not uploaded');
    if (last) {
      toast.success('The file is uploaded. The numbers are being added.');
      setName('');
      if (files.length === 1) onOpen(last);
      else await load();
    }
  }

  return (
    <div className="space-y-5" data-testid="calling-lists-page">
      <PageHeader eyebrow="Lead calling" title="Calling Lists" subtitle="Upload a file of numbers, assign them to the people who will call, and see what was reported on each number." />
      <SectionCard title="Upload a list" subtitle="Excel or CSV with any number of rows and columns. The phone and name columns are found for you; every other column stays with its number.">
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setOver(false);
            void add(Array.from(e.dataTransfer.files));
          }}
          className={`rounded-2xl border-2 border-dashed p-5 flex flex-wrap items-center gap-3 text-xs ${over ? 'border-[#0E6954] bg-[#0E6954]/5' : 'border-[var(--bwos-border,rgba(7,14,26,0.16))]'}`}
        >
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} placeholder="Name of the list (the file's name if left empty)" aria-label="Name of the list" className={`${input} w-full sm:w-80`} />
          <input ref={fileRef} type="file" multiple hidden data-testid="calling-file" accept=".xlsx,.xlsm,.xls,.xlsb,.ods,.csv,.tsv,.txt" onChange={(e) => { void add(Array.from(e.target.files ?? [])); e.target.value = ''; }} />
          <ActionButton variant="primary" icon={<Upload className="w-4 h-4" />} onClick={() => fileRef.current?.click()} disabled={Boolean(sending)}>
            {sending ? `Uploading ${Math.round(sending.at * 100)}%` : 'Choose file'}
          </ActionButton>
          {sending ? (
            <div className="basis-full space-y-1" role="status">
              <div className="truncate">{sending.name}</div>
              <div className="h-2 rounded-full bg-black/10 overflow-hidden">
                <div className="h-full bg-[#0E6954] transition-[width]" style={{ width: `${Math.round(sending.at * 100)}%` }} />
              </div>
              <div className="opacity-70">Keep this page open. A dropped connection carries on by itself.</div>
            </div>
          ) : (
            <span className="opacity-70">or drop it here</span>
          )}
        </div>
      </SectionCard>
      {error && <ErrorBox message={error} onRetry={() => void load()} />}
      <SectionCard title={`Lists${lists ? ` (${lists.length})` : ''}`} noPad>
        {!lists ? (
          <div className="p-4"><SkeletonRows /></div>
        ) : !lists.length ? (
          <EmptyState icon={<FileSpreadsheet className="w-5 h-5" />} title="No lists yet" description="Upload the first file above. Its numbers can be assigned as soon as it has been read." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs min-w-[720px]">
              <thead className="text-left opacity-70">
                <tr>
                  <th className="p-3">List</th>
                  <th className="p-3 text-right">Numbers</th>
                  <th className="p-3">Assigned</th>
                  <th className="p-3">Called</th>
                  <th className="p-3 text-right">Interested</th>
                  <th className="p-3 text-right">Leads</th>
                </tr>
              </thead>
              <tbody>
                {lists.map((l) => (
                  <tr key={l.id} className="border-t border-black/5 hover:bg-black/[0.02]">
                    <td className="p-3">
                      <button type="button" onClick={() => onOpen(l.id)} className="font-bold text-[13px] text-left hover:underline cursor-pointer">
                        {l.name}
                      </button>
                      <div className="opacity-70">
                        {l.createdByName}, {fmtDateTime(l.createdAt)}
                      </div>
                    </td>
                    {working(l) ? (
                      <td colSpan={5} className="p-3">
                        <span className="inline-flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> {l.progress || 'Reading the file'}</span>
                      </td>
                    ) : l.status === 'failed' ? (
                      <td colSpan={5} className="p-3 text-red-700">{l.error}</td>
                    ) : (
                      <>
                        <td className="p-3 text-right font-mono">{n(l.numbers)}</td>
                        <td className="p-3"><Bar value={l.assigned} of={l.numbers} /></td>
                        <td className="p-3"><Bar value={l.called} of={l.numbers} /></td>
                        <td className="p-3 text-right font-mono">{n(l.interested)}</td>
                        <td className="p-3 text-right font-mono">{n(l.converted)}</td>
                      </>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </SectionCard>
    </div>
  );
}

function ColumnPicker({ list, onDone }: { list: CallingList; onDone: () => void }) {
  const toast = useToast();
  const [map, setMap] = useState<ListMapping>(list.mapping);
  const [busy, setBusy] = useState(false);
  const fields = Object.keys(LIST_FIELD_LABELS) as ListField[];
  return (
    <div className="space-y-3 text-xs" data-testid="calling-columns">
      <div className="grid sm:grid-cols-3 gap-3">
        {fields.map((f) => (
          <label key={f} className="block">
            <span className="block font-semibold mb-1">{LIST_FIELD_LABELS[f]}</span>
            <select value={map[f]?.[0] ?? ''} onChange={(e) => setMap((m) => ({ ...m, [f]: e.target.value === '' ? [] : [Number(e.target.value)] }))} className={`${input} w-full`}>
              <option value="">{f === 'phone' ? 'Choose the column' : 'Not in the file'}</option>
              {list.columns.map((c, i) => (
                <option key={i} value={i}>{c}</option>
              ))}
            </select>
          </label>
        ))}
      </div>
      <ActionButton
        variant="primary"
        size="sm"
        loading={busy}
        disabled={!map.phone?.length}
        onClick={async () => {
          setBusy(true);
          try {
            await apiPost(`${API}/${list.id}/reimport`, { mapping: map });
            onDone();
          } catch (e) {
            toast.error(e);
          } finally {
            setBusy(false);
          }
        }}
      >
        Read the file with these columns
      </ActionButton>
    </div>
  );
}

function OneList({ id, onBack }: { id: number; onBack: () => void }) {
  const toast = useToast();
  const [list, setList] = useState<CallingList | null>(null);
  const [progress, setProgress] = useState<Progress[]>([]);
  const [outcomes, setOutcomes] = useState<Record<string, number>>({});
  const [people, setPeople] = useState<Person[]>([]);
  const [rows, setRows] = useState<{ rows: Row[]; page: number; pages: number; total: number } | null>(null);
  const [status, setStatus] = useState('all');
  const [assigned, setAssigned] = useState('');
  const [dncr, setDncr] = useState(false);
  const [search, setSearch] = useState('');
  const [term, setTerm] = useState('');
  const [page, setPage] = useState(1);
  const [ticked, setTicked] = useState<Set<number>>(new Set());
  const [who, setWho] = useState<number[]>([]);
  const [count, setCount] = useState('');
  const [from, setFrom] = useState('unassigned');
  const [busy, setBusy] = useState(false);
  const [columnsOpen, setColumnsOpen] = useState(false);
  const [view, setView] = useState<number | null>(null);
  const [error, setError] = useState('');

  const filter = useMemo(() => {
    const qs = new URLSearchParams();
    if (status !== 'all') qs.set('status', status);
    if (assigned) qs.set('assigned', assigned);
    if (term) qs.set('q', term);
    return qs.toString();
  }, [status, assigned, term]);

  const loadHead = useCallback(async () => {
    try {
      const [r, p] = await Promise.all([apiGet<{ list: CallingList; people: Progress[]; outcomes: Record<string, number> }>(`${API}/${id}`), apiGet<{ people: Person[] }>(`${API}/people`)]);
      setList(r.list);
      setProgress(r.people);
      setOutcomes(r.outcomes);
      setPeople(p.people);
      setError('');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [id]);
  const loadRows = useCallback(async () => {
    try {
      setRows(await apiGet(`${API}/${id}/rows?page=${page}&${filter}`));
    } catch (e) {
      if (!isLiveReload()) toast.error(e);
    }
  }, [id, page, filter, toast]);
  const reload = useCallback(async () => {
    await Promise.all([loadHead(), loadRows()]);
  }, [loadHead, loadRows]);

  useEffect(() => {
    void loadHead();
  }, [loadHead]);
  const isReady = list?.status === 'ready';
  useEffect(() => {
    if (isReady) void loadRows();
  }, [isReady, loadRows]);
  useLiveReload(reload, ['leads']);
  const reading = Boolean(list && working(list));
  useEffect(() => {
    if (!reading) return;
    const t = window.setInterval(() => void loadHead(), 1500);
    return () => window.clearInterval(t);
  }, [reading, loadHead]);
  useEffect(() => {
    const t = window.setTimeout(() => {
      setTerm(search.trim());
      setPage(1);
    }, 350);
    return () => window.clearTimeout(t);
  }, [search]);
  useEffect(() => setTicked(new Set()), [filter, page]);

  async function act(fn: () => Promise<void>) {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  }
  const assign = (userIds: number[]) =>
    act(async () => {
      const each = Number(count);
      const body = { dncrChecked: dncr, ...(ticked.size ? { userIds, ids: [...ticked] } : { userIds, from, ...(count ? { count: each * Math.max(1, userIds.length) } : {}) }) };
      const res = await apiPost<{ changed: number; given: Array<{ name: string; numbers: number }> }>(`${API}/${id}/assign`, body);
      if (!res.changed) toast.warn('There were no numbers to move. Numbers already reported on stay with the person who called.');
      else toast.success(res.given.length ? res.given.map((g) => `${g.name}: ${n(g.numbers)}`).join('\n') : `${n(res.changed)} numbers taken back`, res.given.length ? 'Assigned' : undefined);
      setTicked(new Set());
      setCount('');
      await reload();
    });

  if (error) return <ErrorBox message={error} onRetry={() => void loadHead()} />;
  if (!list) return <SkeletonRows />;
  const free = list.numbers - list.assigned;
  const pool = from === 'unassigned' ? free : people.find((p) => String(p.id) === from) ? (progress.find((p) => String(p.id) === from)?.numbers ?? 0) - (progress.find((p) => String(p.id) === from)?.called ?? 0) : 0;
  const amount = ticked.size || Math.min(pool, count ? Number(count) * Math.max(1, who.length) : pool);
  const shownCols = list.columns.map((c, i) => ({ c, i })).filter(({ i }) => !list.mapping.phone?.includes(i) && !list.mapping.name?.includes(i));
  const allTicked = Boolean(rows?.rows.length && rows.rows.every((r) => ticked.has(r.id)));

  return (
    <div className="space-y-5" data-testid="calling-list">
      <PageHeader
        eyebrow="Calling Lists"
        title={list.name}
        subtitle={`${list.fileName} (${sizeLabel(list.size)}), uploaded by ${list.createdByName}, ${fmtDateTime(list.createdAt)}`}
        actions={
          <div className="flex flex-wrap gap-2">
            <ActionButton size="sm" icon={<ArrowLeft className="w-3.5 h-3.5" />} onClick={onBack}>All lists</ActionButton>
            <ActionButton size="sm" icon={<RefreshCw className="w-3.5 h-3.5" />} onClick={() => void reload()}>Refresh</ActionButton>
            {isReady && (
              <ActionButton size="sm" icon={<Download className="w-3.5 h-3.5" />} onClick={() => void act(() => downloadAuthFile(`${API}/${id}/export.csv?${filter}`, `${list.name}.csv`))} disabled={busy}>
                Download with reports
              </ActionButton>
            )}
            <ActionButton
              size="sm"
              onClick={() => {
                const next = window.prompt('Name of the list', list.name)?.trim();
                if (next) void act(async () => { await apiPatch(`${API}/${id}`, { name: next }); await loadHead(); });
              }}
            >
              Rename
            </ActionButton>
            <ActionButton
              size="sm"
              icon={<Trash2 className="w-3.5 h-3.5" />}
              disabled={busy || reading}
              onClick={() => window.confirm(`Remove “${list.name}” and its numbers from everyone's call sheet? Leads made from it stay.`) && void act(async () => { await apiDelete(`${API}/${id}`); toast.success('List removed'); onBack(); })}
            >
              Remove
            </ActionButton>
          </div>
        }
      />

      {reading && (
        <div className="p-5 rounded-2xl border border-[var(--bwos-border,rgba(7,14,26,0.14))] flex items-center gap-3 text-sm" role="status">
          <Loader2 className="w-5 h-5 animate-spin text-[#0E6954]" />
          <span>{list.progress || 'Reading the file'}. You can leave this page: you get a notification when the numbers are ready.</span>
        </div>
      )}
      {list.status === 'failed' && (
        <SectionCard title="This file needs you" subtitle={list.error}>
          {list.columns.length > 0 ? <ColumnPicker list={list} onDone={() => void loadHead()} /> : <span className="text-xs">Remove this list and upload the file again.</span>}
        </SectionCard>
      )}
      {(isReady || list.status === 'failed') && list.duplicates + list.invalid > 0 && (
        <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-950 text-xs flex flex-wrap items-center gap-x-3 gap-y-1">
          <span>
            {n(list.totalRows)} rows read. {list.duplicates > 0 && `${n(list.duplicates)} left out because the number is already on a list or repeated. `}
            {list.invalid > 0 && `${n(list.invalid)} left out because they have no number that can be called.`}
          </span>
          <button type="button" className="font-bold underline cursor-pointer" onClick={() => void act(() => downloadAuthFile(`${API}/${id}/rejects.csv`, `${list.name} - left out.csv`))}>
            Download the rows left out
          </button>
        </div>
      )}

      {isReady && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
            <StatTile label="Numbers" value={n(list.numbers)} />
            <StatTile label="Not assigned" value={n(free)} />
            <StatTile label="Called" value={n(list.called)} />
            <StatTile label="Interested" value={n(list.interested)} />
            <StatTile label="Became leads" value={n(list.converted)} />
          </div>

          <SectionCard title="Assign numbers" subtitle={ticked.size ? `The ${n(ticked.size)} ticked numbers` : 'Choose who will call. More than one person: the numbers are shared evenly. Each gets a notification.'}>
            <div className="space-y-3 text-xs" data-testid="calling-assign">
              <div className="flex flex-wrap gap-1.5">
                {people.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    aria-pressed={who.includes(p.id)}
                    onClick={() => setWho((w) => (w.includes(p.id) ? w.filter((x) => x !== p.id) : [...w, p.id]))}
                    className={`px-3 py-1.5 rounded-xl border text-left cursor-pointer ${who.includes(p.id) ? 'bg-[#0E6954] text-white border-[#0E6954]' : 'border-[var(--bwos-border,rgba(7,14,26,0.16))]'}`}
                  >
                    <b>{p.name}</b> <span className="opacity-75">{n(p.waiting)} waiting</span>
                  </button>
                ))}
                {!people.length && <span>No active staff work the Cold Calling desk.</span>}
              </div>
              {list.dncrCheckedAt ? (
                <p>Checked against the Do Not Call Registry, confirmed by {list.dncrCheckedBy || 'a manager'} on {fmtDateTime(list.dncrCheckedAt)}.</p>
              ) : (
                <label className="flex items-start gap-2 leading-snug">
                  <input type="checkbox" checked={dncr} onChange={(e) => setDncr(e.target.checked)} className="mt-0.5" data-testid="calling-dncr" />
                  <span>This list was checked against the UAE Do Not Call Registry (DNCR), and we may contact these people. You confirm this once for each list.</span>
                </label>
              )}
              <div className="flex flex-wrap items-end gap-3">
                {!ticked.size && (
                  <>
                    <label className="block">
                      <span className="block font-semibold mb-1">Take from</span>
                      <select value={from} onChange={(e) => setFrom(e.target.value)} className={input}>
                        <option value="unassigned">Not assigned yet ({n(free)})</option>
                        {progress.map((p) => (
                          <option key={p.id} value={p.id}>{p.name}: not called yet ({n(p.numbers - p.called)})</option>
                        ))}
                      </select>
                    </label>
                    <label className="block">
                      <span className="block font-semibold mb-1">Numbers for each person</span>
                      <input type="number" min={1} value={count} onChange={(e) => setCount(e.target.value)} placeholder="All of them" className={`${input} w-36`} />
                    </label>
                  </>
                )}
                <ActionButton variant="primary" icon={<UserPlus className="w-4 h-4" />} loading={busy} disabled={!who.length || !amount || !(list.dncrCheckedAt || dncr)} onClick={() => void assign(who)}>
                  Assign {n(amount)} {amount === 1 ? 'number' : 'numbers'}
                </ActionButton>
                {(ticked.size > 0 || from !== 'unassigned') && (
                  <ActionButton disabled={busy} onClick={() => void assign([])}>
                    Take back, assign to nobody
                  </ActionButton>
                )}
              </div>
            </div>
          </SectionCard>

          {progress.length > 0 && (
            <SectionCard title="Who is calling" noPad>
              <div className="overflow-x-auto">
                <table className="w-full text-xs min-w-[640px]" data-testid="calling-people">
                  <thead className="text-left opacity-70">
                    <tr>
                      <th className="p-3">Person</th>
                      <th className="p-3 text-right">Numbers</th>
                      <th className="p-3">Called</th>
                      <th className="p-3 text-right">To call back</th>
                      <th className="p-3 text-right">Interested</th>
                      <th className="p-3 text-right">Leads</th>
                      <th className="p-3">Last report</th>
                    </tr>
                  </thead>
                  <tbody>
                    {progress.map((p) => (
                      <tr key={p.id} className="border-t border-black/5">
                        <td className="p-3">
                          <button type="button" className="font-bold hover:underline cursor-pointer" onClick={() => { setAssigned(String(p.id)); setPage(1); }}>{p.name}</button>
                        </td>
                        <td className="p-3 text-right font-mono">{n(p.numbers)}</td>
                        <td className="p-3"><Bar value={p.called} of={p.numbers} /></td>
                        <td className="p-3 text-right font-mono">{n(p.callbacks)}</td>
                        <td className="p-3 text-right font-mono">{n(p.interested)}</td>
                        <td className="p-3 text-right font-mono">{n(p.converted)}</td>
                        <td className="p-3">{p.lastAt ? fmtDateTime(p.lastAt) : 'None yet'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </SectionCard>
          )}

          <SectionCard
            title={`Numbers${rows ? ` (${n(rows.total)})` : ''}`}
            subtitle="Open a number to see every report on it."
            actions={
              list.called === 0 ? (
                <ActionButton size="sm" variant="ghost" onClick={() => setColumnsOpen((v) => !v)}>Change the columns</ActionButton>
              ) : undefined
            }
            noPad
          >
            {columnsOpen && list.called === 0 && (
              <div className="p-4 border-b border-black/5 space-y-2">
                <div className="text-xs">The file is read again with the columns you choose, and its numbers have to be assigned again.</div>
                <ColumnPicker list={list} onDone={() => { setColumnsOpen(false); void loadHead(); }} />
              </div>
            )}
            <div className="p-3 flex flex-wrap gap-2 text-xs">
              <div className="relative">
                <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 opacity-55" />
                <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Number, name or any column" aria-label="Search the list" className={`${input} pl-8 w-60`} />
              </div>
              <select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} aria-label="Result" className={input}>
                <option value="all">Every result</option>
                <option value="reported">Reported ({n(list.called)})</option>
                {['new', ...CALL_OUTCOMES.map((o) => o.value), 'converted'].map((v) => (
                  <option key={v} value={v}>{OUTCOME_LABEL[v]} ({n(outcomes[v] ?? 0)})</option>
                ))}
              </select>
              <select value={assigned} onChange={(e) => { setAssigned(e.target.value); setPage(1); }} aria-label="Assigned to" className={input}>
                <option value="">Everyone</option>
                <option value="none">Not assigned</option>
                {progress.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </div>
            {!rows ? (
              <div className="p-4"><SkeletonRows /></div>
            ) : !rows.rows.length ? (
              <EmptyState title="No numbers match" description="Clear the search or choose another result." />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs min-w-[860px]" data-testid="calling-rows">
                  <thead className="text-left opacity-70">
                    <tr>
                      <th className="p-3 w-8">
                        <input type="checkbox" aria-label="Tick this page" checked={allTicked} onChange={(e) => setTicked(new Set(e.target.checked ? rows.rows.map((r) => r.id) : []))} />
                      </th>
                      <th className="p-3">Row</th>
                      <th className="p-3">Number</th>
                      <th className="p-3">Assigned to</th>
                      <th className="p-3">Result</th>
                      <th className="p-3">Report</th>
                      {shownCols.slice(0, 6).map(({ c, i }) => <th key={i} className="p-3 whitespace-nowrap">{c}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.rows.map((r) => (
                      <tr key={r.id} className="border-t border-black/5 align-top">
                        <td className="p-3">
                          <input
                            type="checkbox"
                            aria-label={`Tick ${r.name}`}
                            checked={ticked.has(r.id)}
                            onChange={(e) => setTicked((t) => { const next = new Set(t); if (e.target.checked) next.add(r.id); else next.delete(r.id); return next; })}
                          />
                        </td>
                        <td className="p-3 font-mono opacity-70">{r.row}</td>
                        <td className="p-3">
                          <button type="button" onClick={() => setView(r.id)} className="text-left hover:underline cursor-pointer">
                            <b className="block">{r.name}</b>
                            <span className="font-mono whitespace-nowrap">{r.phone}</span>
                          </button>
                        </td>
                        <td className="p-3">{r.assignedName || <span className="opacity-60">Nobody</span>}</td>
                        <td className="p-3 font-semibold whitespace-nowrap">{OUTCOME_LABEL[r.status] ?? r.status}</td>
                        <td className="p-3 max-w-[260px]">
                          {r.reportedAt && r.remarks && <div className="line-clamp-2 break-words">{r.remarks}</div>}
                          {r.reportedAt && <div className="opacity-65">{fmtDateTime(r.reportedAt)}</div>}
                          {r.callbackAt && <div className="opacity-65">Call again {r.callbackAt.replace('T', ' ').slice(0, 16)}</div>}
                        </td>
                        {shownCols.slice(0, 6).map(({ i }) => (
                          <td key={i} dir="auto" className="p-3 max-w-[200px] truncate" title={r.source[i] || undefined}>{r.source[i]}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {rows && rows.pages > 1 && (
              <div className="p-3 flex items-center justify-end gap-3 text-xs">
                <ActionButton size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</ActionButton>
                <span>Page {n(rows.page)} of {n(rows.pages)}</span>
                <ActionButton size="sm" disabled={page >= rows.pages} onClick={() => setPage(page + 1)}>Next</ActionButton>
              </div>
            )}
          </SectionCard>
        </>
      )}
      {view != null && <CallReportDialog id={view} source={`${API}/${id}/rows/${view}`} readOnly onClose={() => setView(null)} />}
    </div>
  );
}
