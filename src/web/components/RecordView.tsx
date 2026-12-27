import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, Edit3, FileSearch, Heart, MessageSquarePlus, Printer, Tag, Trash2 } from 'lucide-react';
import { apiDelete, apiGet, apiPost } from '../lib/api';
import { fmtDateTime, fmtRelativeTime } from '../lib/format';
import { useMeta, type WebEntityField } from '../lib/meta';
import { isLiveReload, useLiveReload } from '../lib/live';
import { areasForEntity } from '@shared/live-areas';
import { useToast } from '../lib/toast';
import { ActionButton, ModalDialog, PageHeader, SectionCard, SkeletonRows, StatusBadge } from '../ui/kit';
import { FieldValue, isEmptyValue } from './FieldValue';
import { RecordPhoneHero } from './RecordPhoneHero';
import { RecordFiles, type RecordFileType } from './RecordFiles';

/** Records whose files the phone app shows too: the same files list here. */
const FILE_RECORD_TYPES: Record<string, RecordFileType | undefined> = {
  leads: 'enquiry',
  mortgage_cases: 'case',
  tasks: 'task',
};

interface PanelData {
  comments?: Array<{ id: string; body: string; author_name?: string; created_at?: string }>;
  tags?: string[];
  likes?: number;
  liked?: boolean;
}

export function RecordView({ entity, id }: { entity: string; id: string }) {
  const { entities, hasPerm, isOwner } = useMeta();
  const navigate = useNavigate();
  // The case's bank statements against its requirements (Bank Statement Check, step 04).
  const canCto = entity === 'mortgage_cases' && ['pipeline.stage_advance', 'cases.login_create', 'cases.login_view_all'].some((p) => hasPerm(p));
  const toast = useToast();
  const def = entities[entity];

  const [record, setRecord] = useState<Record<string, unknown> | null>(null);
  const [panel, setPanel] = useState<PanelData>({});
  const [comment, setComment] = useState('');
  const [tagText, setTagText] = useState('');
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState<string | null>(null);
  const [showEmpty, setShowEmpty] = useState(false);
  const [askDelete, setAskDelete] = useState(false);
  const [reason, setReason] = useState('');
  const [deleting, setDeleting] = useState(false);

  const load = useCallback(async () => {
    if (!isLiveReload()) setLoading(true);
    try {
      const [recRes, panelRes] = await Promise.all([
        apiGet<{ row?: Record<string, unknown>; item?: Record<string, unknown> }>(
          `/api/e/${encodeURIComponent(entity)}/${encodeURIComponent(id)}`,
        ),
        apiGet<PanelData>(`/api/panel/${encodeURIComponent(entity)}/${encodeURIComponent(id)}`).catch(() => ({})),
      ]);
      setRecord(recRes?.row || recRes?.item || (recRes as Record<string, unknown>));
      setPanel(panelRes || {});
      setFailed(null);
    } catch (err) {
      setFailed(err instanceof Error ? err.message : 'This record could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, [entity, id, toast]);

  useEffect(() => {
    load();
  }, [load]);
  useLiveReload(load, areasForEntity(entity));

  async function addComment(e: React.FormEvent) {
    e.preventDefault();
    if (!comment.trim()) return;
    try {
      await apiPost(`/api/panel/${encodeURIComponent(entity)}/${encodeURIComponent(id)}/comments`, { body: comment.trim() });
      setComment('');
      load();
    } catch (err) {
      toast.error(err);
    }
  }

  async function addTag(e: React.FormEvent) {
    e.preventDefault();
    if (!tagText.trim()) return;
    try {
      await apiPost(`/api/panel/${encodeURIComponent(entity)}/${encodeURIComponent(id)}/tags`, { tag: tagText.trim() });
      setTagText('');
      load();
    } catch (err) {
      toast.error(err);
    }
  }

  async function toggleLike() {
    try {
      await apiPost(`/api/panel/${encodeURIComponent(entity)}/${encodeURIComponent(id)}/like`, {});
      load();
    } catch (err) {
      toast.error(err);
    }
  }

  async function handleDelete() {
    setDeleting(true);
    try {
      const res = await apiDelete<{ message?: string; pending_owner_approval?: boolean; queued_for_owner_approval?: boolean }>(
        `/api/e/${encodeURIComponent(entity)}/${encodeURIComponent(id)}${reason.trim() ? `?reason=${encodeURIComponent(reason.trim())}` : ''}`,
      );
      toast.success(res?.message || (res?.pending_owner_approval || res?.queued_for_owner_approval ? 'The Owners were asked to approve this deletion.' : 'Deleted.'));
      navigate(`/e/${encodeURIComponent(entity)}`);
    } catch (err) {
      toast.error(err);
    } finally {
      setDeleting(false);
    }
  }

  if (loading) {
    return (
      <SectionCard>
        <SkeletonRows rows={8} />
      </SectionCard>
    );
  }

  if (!record) {
    return (
      <SectionCard title="This record could not be opened">
        <p className="mb-4 text-sm text-[var(--bwos-muted,#5E6B7B)]">{failed || 'It may have been deleted.'}</p>
        <div className="flex flex-wrap gap-2">
          <ActionButton variant="primary" onClick={load}>Try again</ActionButton>
          <ActionButton variant="secondary" onClick={() => navigate(`/e/${encodeURIComponent(entity)}`)}>Back to {def?.plural ?? 'the list'}</ActionButton>
        </div>
      </SectionCard>
    );
  }

  // The server names the record and each linked record, so show those names, not their numbers.
  const labels = (record._labels && typeof record._labels === 'object' ? record._labels : {}) as Record<string, string>;
  const hidden = new Set(Array.isArray(record.maskedFields) ? (record.maskedFields as string[]) : []);
  const titleVal = String(
    record.client_name || record.contact_name || record.full_name || record._title || record.name || record.title || `${def?.label ?? 'Record'} ${id}`,
  );
  const phoneVal = record.phone ? String(record.phone) : record.client_phone ? String(record.client_phone) : undefined;
  const currency = typeof record.currency === 'string' && record.currency ? record.currency : undefined;

  // The same parts as the form, without the fields nobody filled in.
  const fields = (def?.fields ?? []).filter((f) => f.name in record || hidden.has(f.name));
  const empty = fields.filter((f) => isEmptyValue(record[f.name]) && !hidden.has(f.name)).length;
  const groups: Array<{ name: string; fields: WebEntityField[] }> = [];
  let section = '';
  for (const f of fields) {
    if (f.section) section = f.section;
    if (!showEmpty && isEmptyValue(record[f.name]) && !hidden.has(f.name)) continue;
    const last = groups.find((g) => g.name === section);
    if (last) last.fields.push(f);
    else groups.push({ name: section, fields: [f] });
  }
  const children = (record.children && typeof record.children === 'object' ? record.children : {}) as Record<string, Array<Record<string, unknown>>>;
  const childLists = (def?.children ?? []).flatMap((c) => {
    const rows = children[c.key] ?? [];
    if (!rows.length) return [];
    const childFields = entities[c.entity]?.fields ?? [];
    const cols = c.columns
      .map((name) => childFields.find((f) => f.name === name) ?? { name, label: name.replace(/_id$/, '').replace(/_/g, ' '), type: 'text' })
      .filter((f) => rows.some((r) => !isEmptyValue(r[f.name])));
    return [{ ...c, rows, cols }];
  });

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow={def?.label || entity.replace(/_/g, ' ')}
        title={titleVal}
        subtitle={record._title && record._title !== titleVal ? String(record._title) : undefined}
        badge={record.status || record.stage ? <StatusBadge status={record.status || record.stage} /> : undefined}
        actions={
          <>
            <ActionButton
              variant="secondary"
              size="sm"
              icon={<ArrowLeft className="w-3.5 h-3.5" />}
              onClick={() => navigate(`/e/${encodeURIComponent(entity)}`)}
            >
              List
            </ActionButton>
            {entity === 'mortgage_cases' && record && (record.permanent_ref || record.case_no) ? (
              <Link to={`/case-groups?ref=${encodeURIComponent(String(record.permanent_ref || record.case_no))}`} className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[var(--bwos-border,rgba(7,14,26,0.12))] px-3 text-xs font-semibold hover:bg-[var(--bwos-surface-2,#F6F4EF)]">
                Group
              </Link>
            ) : null}
            {canCto && (
              <Link to={`/statement-check?case=${encodeURIComponent(id)}`}>
                <ActionButton variant="secondary" size="sm" icon={<FileSearch className="w-3.5 h-3.5" />}>
                  Bank statements
                </ActionButton>
              </Link>
            )}
            <Link to={`/print/${encodeURIComponent(entity)}/${encodeURIComponent(id)}`}>
              <ActionButton variant="secondary" size="sm" icon={<Printer className="w-3.5 h-3.5" />}>
                Print
              </ActionButton>
            </Link>
            {def?.rights?.edit && (
              <ActionButton
                variant="primary"
                size="sm"
                icon={<Edit3 className="w-3.5 h-3.5" />}
                onClick={() => navigate(`/e/${encodeURIComponent(entity)}/${encodeURIComponent(id)}/edit`)}
              >
                Edit
              </ActionButton>
            )}
            {def?.rights?.delete && (
              <ActionButton variant="danger" size="sm" icon={<Trash2 className="w-3.5 h-3.5" />} onClick={() => setAskDelete(true)}>
                Delete
              </ActionButton>
            )}
          </>
        }
      />

      {phoneVal && (
        <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-2xl bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.1))]">
          <RecordPhoneHero phone={phoneVal} name={titleVal} leadId={entity === 'leads' ? id : undefined} caseId={id} />
          <ActionButton variant="ghost" size="sm" icon={<Heart className="w-3.5 h-3.5" />} onClick={toggleLike}>
            Star ({panel.likes || 0})
          </ActionButton>
        </div>
      )}

      <ModalDialog
        open={askDelete}
        onClose={() => setAskDelete(false)}
        title={`Delete ${titleVal}?`}
        subtitle={isOwner ? 'It leaves every list at once.' : 'An Owner decides. Until then it stays where it is.'}
        maxWidth="max-w-md"
        footer={
          <>
            <ActionButton variant="secondary" onClick={() => setAskDelete(false)}>Keep it</ActionButton>
            <ActionButton variant="danger" loading={deleting} disabled={deleting || (!isOwner && !reason.trim())} onClick={handleDelete}>
              {isOwner ? 'Delete' : 'Ask to delete'}
            </ActionButton>
          </>
        }
      >
        <label className="block text-sm font-medium">
          Why?{isOwner ? ' (optional)' : ''}
          <input
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="For example: entered twice"
            className="mt-1.5 w-full h-11 px-3 rounded-xl text-sm font-normal bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.12))]"
          />
        </label>
      </ModalDialog>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="space-y-4 lg:col-span-2 min-w-0">
          {groups.map((g, i) => (
            <SectionCard
              key={g.name || 'details'}
              title={g.name || 'Details'}
              actions={
                i === 0 && empty > 0 ? (
                  <ActionButton variant="ghost" size="sm" onClick={() => setShowEmpty((v) => !v)}>
                    {showEmpty ? 'Hide empty fields' : `Show ${empty} empty field${empty === 1 ? '' : 's'}`}
                  </ActionButton>
                ) : undefined
              }
            >
              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3.5">
                {g.fields.map((f) => (
                  <div key={f.name} className={`min-w-0 ${f.type === 'textarea' || f.type === 'json' ? 'sm:col-span-2' : ''}`}>
                    <dt className="text-xs text-[var(--bwos-muted,#5E6B7B)]">{f.label}</dt>
                    <dd className="mt-0.5 text-sm font-medium text-[var(--bwos-ink,#070E1A)] break-words">
                      {hidden.has(f.name) && isEmptyValue(record[f.name]) ? 'Hidden for your role' : <FieldValue field={f} value={record[f.name]} label={labels[f.name]} currency={currency} />}
                    </dd>
                  </div>
                ))}
              </dl>
            </SectionCard>
          ))}
          {childLists.map((c) => (
            <SectionCard key={c.key} title={c.label} noPad>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="text-xs text-[var(--bwos-muted,#5E6B7B)] border-b border-[var(--bwos-border,rgba(7,14,26,0.08))]">
                      {c.cols.map((f) => (
                        <th key={f.name} className={`px-4 py-2.5 font-medium ${f.type === 'money' ? 'text-right' : ''}`}>{f.label}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--bwos-border,rgba(7,14,26,0.08))]">
                    {c.rows.map((r, i) => (
                      <tr key={String(r.id ?? i)}>
                        {c.cols.map((f) => (
                          <td key={f.name} className={`px-4 py-2.5 align-top ${f.type === 'money' ? 'text-right tabular-nums whitespace-nowrap' : ''}`}>
                            <FieldValue field={f} value={r[f.name]} label={(r._labels as Record<string, string> | undefined)?.[f.name]} currency={currency} />
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </SectionCard>
          ))}
          {FILE_RECORD_TYPES[entity] && (
            <SectionCard>
              <RecordFiles type={FILE_RECORD_TYPES[entity]!} id={id} title={entity === 'leads' ? 'Enquiry files' : 'Files'} />
            </SectionCard>
          )}
          <p className="px-1 text-xs text-[var(--bwos-muted,#5E6B7B)]">
            {record.created_at ? `Added ${fmtDateTime(record.created_at)}` : ''}
            {record.updated_at && record.updated_at !== record.created_at ? `, last changed ${fmtDateTime(record.updated_at)}` : ''}
          </p>
        </div>

        <div className="space-y-4">
          <SectionCard title="Tags">
            <div className="flex flex-wrap gap-1.5 mb-3">
              {(panel.tags || []).map((t) => (
                <span key={t} className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[#0E6954]/12 text-[#0E6954]">
                  #{t}
                </span>
              ))}
            </div>
            <form onSubmit={addTag} className="flex gap-2">
              <input
                type="text"
                value={tagText}
                onChange={(e) => setTagText(e.target.value)}
                placeholder="For example: urgent"
                aria-label="New tag"
                className="flex-1 h-8 px-2.5 rounded-lg text-xs bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.12))]"
              />
              <ActionButton type="submit" variant="secondary" size="sm" icon={<Tag className="w-3 h-3" />}>
                Tag
              </ActionButton>
            </form>
          </SectionCard>

          <SectionCard title="Notes">
            <form onSubmit={addComment} className="space-y-2 mb-3">
              <textarea
                rows={2}
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                placeholder="Write a note for the team"
                aria-label="Note"
                className="w-full p-2.5 rounded-xl text-xs bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.12))]"
              />
              <ActionButton type="submit" variant="primary" size="sm" icon={<MessageSquarePlus className="w-3.5 h-3.5" />}>
                Add note
              </ActionButton>
            </form>
            <div className="space-y-2 max-h-64 overflow-y-auto">
              {(panel.comments || []).map((c) => (
                <div key={c.id} className="p-2.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] text-xs">
                  <div className="flex items-center justify-between text-[10px] text-[var(--bwos-muted,#5E6B7B)] mb-0.5">
                    <span className="font-bold text-[var(--bwos-ink,#070E1A)]">{c.author_name || 'Staff'}</span>
                    <span>{c.created_at ? fmtRelativeTime(c.created_at) : ''}</span>
                  </div>
                  <div>{c.body}</div>
                </div>
              ))}
            </div>
          </SectionCard>
        </div>
      </div>
    </div>
  );
}
