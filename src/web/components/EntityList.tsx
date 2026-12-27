import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Download, Plus, RefreshCw, Search, Upload } from 'lucide-react';
import { apiGet, apiPost, downloadAuthFile } from '../lib/api';
import { fmtDate, fmtMoney } from '../lib/format';
import { FieldValue } from './FieldValue';
import { useMeta, type WebEntityDef } from '../lib/meta';
import { isLiveReload, useLiveReload } from '../lib/live';
import { areasForEntity } from '@shared/live-areas';
import { useToast } from '../lib/toast';
import { Pager } from './paging';
import { INPUT } from './staff/bits';
import { personField, useMayChoose, useWhose, WhoseChips } from './staff/whose';
import { ActionButton, EmptyState, PageHeader, SectionCard, SkeletonRows, StatusBadge } from '../ui/kit';

/** Not worth a column while others are waiting: nearly the same on every row, or said by another column. */
const MINOR = new Set(['permanent_ref', 'currency', 'branch_id', 'legal_entity_id', 'department_id']);
const MAX_COLUMNS = 7;

/** The number first, then the marked fields, and always the status and the amount. A column with nothing in it is left out. */
export function listColumns(def: WebEntityDef | undefined, rows: Array<Record<string, unknown>>): WebEntityDef['fields'] {
  const all = (def?.fields ?? []).filter((f) => f.listColumn !== false);
  const marked = all.filter((f) => f.list);
  if (!marked.length) return all.slice(0, 6);
  const filled = marked.filter((f) => !rows.length || rows.some((r) => r[f.name] != null && r[f.name] !== ''));
  const money = filled.filter((f) => f.type === 'money');
  const amount = money.find((f) => /^(total|amount|loan_amount|amount_aed)$/.test(f.name)) ?? money[0];
  const keep = new Set([filled[0], filled.find((f) => f.name === def?.statusField), amount].filter(Boolean));
  for (const minor of [false, true]) {
    for (const f of filled) if (keep.size < MAX_COLUMNS && MINOR.has(f.name) === minor) keep.add(f);
  }
  return filled.filter((f) => keep.has(f));
}

/** Records on one page. */
const PAGE = 50;

export function EntityList({
  entity,
  def: explicitDef,
  titleOverride,
}: {
  entity: string;
  def?: WebEntityDef;
  titleOverride?: string;
}) {
  const { entities } = useMeta();
  const navigate = useNavigate();
  const toast = useToast();
  const def = explicitDef || entities[entity];

  const [rows, setRows] = useState<Array<Record<string, unknown>>>([]);
  const [total, setTotal] = useState(0);
  const [q, setQ] = useState('');
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('');
  const statusField = def?.fields.find((f) => f.name === def.statusField && f.options?.length);
  // Records that belong to a person: a manager can look at their own or those of the team.
  const person = personField(def);
  const whose = useWhose(useMayChoose() && Boolean(person));
  const { holders } = whose;
  const filters = [
    ...(status && statusField ? [{ field: statusField.name, op: 'eq', value: status }] : []),
    ...(person && holders !== null ? [{ field: person, op: 'in', value: holders }] : []),
  ];
  const wanted = new URLSearchParams({ ...(q.trim() ? { q: q.trim() } : {}), ...(filters.length ? { filters: JSON.stringify(filters) } : {}) }).toString();
  // Another search or filter starts at page 1, another kind of record without a status.
  useEffect(() => setPage(1), [entity, wanted]);
  useEffect(() => setStatus(''), [entity]);

  const lastLoad = useRef(0);
  const load = useCallback(async () => {
    const turn = ++lastLoad.current;
    // Nobody in the team, or their names are still loading. The server would take an empty list as no filter.
    if (holders === '') {
      setRows([]);
      setTotal(0);
      setLoading(false);
      return;
    }
    if (!isLiveReload()) setLoading(true);
    try {
      const qs = new URLSearchParams(wanted);
      qs.set('page', String(page));
      qs.set('pageSize', String(PAGE));
      const res = await apiGet<{ ok?: boolean; rows?: Array<Record<string, unknown>>; items?: Array<Record<string, unknown>>; total?: number }>(
        `/api/e/${encodeURIComponent(entity)}?${qs.toString()}`,
      );
      if (turn !== lastLoad.current) return;
      const list = Array.isArray(res?.rows) ? res.rows : Array.isArray(res?.items) ? res.items : [];
      setRows(list);
      setTotal(typeof res?.total === 'number' ? res.total : list.length);
    } catch (err) {
      toast.error(err, `Failed to load ${entity}`);
    } finally {
      if (turn === lastLoad.current) setLoading(false);
    }
  }, [entity, wanted, holders, page, toast]);

  useEffect(() => {
    load();
  }, [load]);
  useLiveReload(load, areasForEntity(entity));

  async function handleExportCsv() {
    // An empty list of people would be read as no filter at all.
    if (holders === '') return void toast.warn('There are no records to download');
    try {
      await downloadAuthFile(`/api/e/${encodeURIComponent(entity)}/export.csv${wanted ? `?${wanted}` : ''}`, `${entity}.csv`);
      toast.success(`Exported ${entity}.csv`);
    } catch (err) {
      toast.error(err);
    }
  }

  async function handleImportCsv(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const res = await apiPost<{ imported?: number; changeRequestIds?: number[] }>(`/api/e/${encodeURIComponent(entity)}/import.csv`, {
        csv: await file.text(),
      });
      if (res?.changeRequestIds) toast.success(`${res.changeRequestIds.length} rows sent to an Owner for approval`);
      else toast.success(`${res?.imported ?? 0} rows added`);
      load();
    } catch (err) {
      toast.error(err);
    }
  }

  const columns = listColumns(def, rows);
  const fallbackKeys =
    rows[0] ? Object.keys(rows[0]).filter((k) => !['id', 'created_at', 'updated_at', 'deleted_at', '_labels', '_title', 'maskedFields'].includes(k)).slice(0, 5) : [];

  /** The server names each linked record in `_labels` (e.g. the person holding a position); show that, not its id. */
  function labelOf(row: Record<string, unknown>, key: string): unknown {
    const labels = row._labels;
    return labels && typeof labels === 'object' ? (labels as Record<string, unknown>)[key] || undefined : undefined;
  }

  const cell = (r: Record<string, unknown>, c: WebEntityDef['fields'][number]) => (
    <FieldValue field={c} value={r[c.name]} label={labelOf(r, c.name) as string | undefined} currency={typeof r.currency === 'string' ? r.currency : undefined} />
  );
  // On a phone a table hides the status and the amount to the right, so there each record is a block.
  const [first, ...others] = columns;
  const badge = others.find((c) => c.name === def?.statusField);
  const sum = others.find((c) => c.type === 'money');
  const facts = others.filter((c) => c !== badge && c !== sum).slice(0, 4);

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Records"
        title={titleOverride || def?.plural || entity.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())}
        subtitle={def?.description || `${total} active record${total === 1 ? '' : 's'}`}
        actions={
          <>
            <ActionButton variant="secondary" size="sm" icon={<RefreshCw className="w-3.5 h-3.5" />} onClick={load}>
              Refresh
            </ActionButton>
            {def?.rights?.export && (
              <ActionButton variant="secondary" size="sm" icon={<Download className="w-3.5 h-3.5" />} onClick={handleExportCsv}>
                Export CSV
              </ActionButton>
            )}
            {def?.rights?.create && (
            <label className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))] text-xs font-medium cursor-pointer hover:bg-[var(--bwos-surface-2,#F6F4EF)]">
              <Upload className="w-3.5 h-3.5" />
              Import CSV
              <input type="file" accept=".csv" onChange={handleImportCsv} className="sr-only" />
            </label>
            )}
            {def?.rights?.create && (
              <ActionButton
                variant="primary"
                size="sm"
                icon={<Plus className="w-3.5 h-3.5" />}
                onClick={() => navigate(`/e/${encodeURIComponent(entity)}/new`)}
              >
                New {def?.label || 'Record'}
              </ActionButton>
            )}
          </>
        }
      />

      <SectionCard noPad>
        <div className="p-3.5 border-b border-[var(--bwos-border,rgba(7,14,26,0.08))] flex flex-wrap items-center justify-between gap-2">
          <div className="relative flex-1 min-w-52 max-w-md">
            <Search className="w-4 h-4 text-[var(--bwos-muted,#5E6B7B)] absolute left-3 top-2.5" />
            <input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={`Search ${def?.plural || entity}…`}
              className="w-full h-9 pl-9 pr-3 rounded-xl text-xs bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.12))]"
            />
          </div>
          {statusField ? (
            <select value={status} onChange={(e) => setStatus(e.target.value)} aria-label={statusField.label} className={`${INPUT} sm:w-48`}>
              <option value="">{statusField.label}: all</option>
              {statusField.options!.map((o) => (typeof o === 'string' ? { value: o, label: o } : o)).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          ) : null}
          {person ? <WhoseChips state={whose} what="records" /> : null}
          <div className="text-xs text-[var(--bwos-muted,#5E6B7B)] tabular-nums">{total.toLocaleString('en-US')} found</div>
        </div>

        <div className="overflow-x-auto">
          {loading ? (
            <div className="p-4">
              <SkeletonRows rows={6} />
            </div>
          ) : rows.length === 0 ? (
            <EmptyState
              title="No matching records"
              description={def?.rights?.create ? 'Clear the search and the filters, or add the first record.' : 'Clear the search and the filters to see everything.'}
              action={
                def?.rights?.create && (
                  <ActionButton
                    variant="primary"
                    size="sm"
                    icon={<Plus className="w-3.5 h-3.5" />}
                    onClick={() => navigate(`/e/${encodeURIComponent(entity)}/new`)}
                  >
                    Create First Record
                  </ActionButton>
                )
              }
            />
          ) : (
            <>
            {first ? (
              <ul className="md:hidden divide-y divide-[var(--bwos-border,rgba(7,14,26,0.08))]">
                {rows.map((r, idx) => (
                  <li key={String(r.id || idx)}>
                    <Link to={`/e/${encodeURIComponent(entity)}/${encodeURIComponent(String(r.id || idx))}`} className="block px-4 py-3 active:bg-[var(--bwos-surface-2,#F6F4EF)]">
                      <span className="flex items-start justify-between gap-3">
                        <span className="min-w-0 text-sm font-semibold break-words">{cell(r, first)}</span>
                        {sum ? <span className="shrink-0 text-sm font-semibold tabular-nums">{cell(r, sum)}</span> : null}
                      </span>
                      <span className="mt-1 block text-xs leading-relaxed text-[var(--bwos-muted,#516075)] break-words">
                        {facts.filter((c) => r[c.name] != null && r[c.name] !== '').map((c, i) => (
                          <React.Fragment key={c.name}>{i ? ' · ' : ''}<FieldValue plain field={c} value={r[c.name]} label={labelOf(r, c.name) as string | undefined} /></React.Fragment>
                        ))}
                      </span>
                      {badge ? <span className="mt-1.5 inline-block">{cell(r, badge)}</span> : null}
                    </Link>
                  </li>
                ))}
              </ul>
            ) : null}
            <table className={`${first ? 'hidden md:table' : ''} w-full text-left border-collapse text-xs`}>
              <thead>
                <tr className="bg-[var(--bwos-surface-2,#F6F4EF)] text-[var(--bwos-muted,#5E6B7B)] border-b border-[var(--bwos-border,rgba(7,14,26,0.08))]">
                  {columns.length > 0
                    ? columns.map((c) => (
                        <th key={c.name} className="px-4 py-3 font-semibold uppercase tracking-wider text-[10px]">
                          {c.label}
                        </th>
                      ))
                    : fallbackKeys.map((k) => (
                        <th key={k} className="px-4 py-3 font-semibold uppercase tracking-wider text-[10px]">
                          {k.replace(/_/g, ' ')}
                        </th>
                      ))}
                  <th className="px-4 py-3 text-right font-semibold uppercase tracking-wider text-[10px]">Open</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--bwos-border,rgba(7,14,26,0.06))]">
                {rows.map((r, idx) => {
                  const id = String(r.id || idx);
                  return (
                    <tr
                      key={id}
                      onClick={() => navigate(`/e/${encodeURIComponent(entity)}/${encodeURIComponent(id)}`)}
                      className="hover:bg-[var(--bwos-surface-2,#F9F7F2)] cursor-pointer transition-colors"
                    >
                      {columns.length > 0
                        ? columns.map((c) => (
                            <td key={c.name} className="px-4 py-3 whitespace-nowrap max-w-xs truncate">
                              {cell(r, c)}
                            </td>
                          ))
                        : fallbackKeys.map((k) => (
                            <td key={k} className="px-4 py-3 whitespace-nowrap max-w-xs truncate">
                              {cell(r, { name: k, label: k, type: 'text' })}
                            </td>
                          ))}
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <Link
                          to={`/e/${encodeURIComponent(entity)}/${encodeURIComponent(id)}`}
                          onClick={(e) => e.stopPropagation()}
                          className="text-[#0E6954] dark:text-[#D7B158] font-semibold hover:underline"
                        >
                          View →
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            </>
          )}
        </div>
        <Pager page={page} size={PAGE} total={total} onPage={setPage} className="px-4 pb-3" />
      </SectionCard>
    </div>
  );
}
