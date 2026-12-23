import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, Edit3, FileSearch, Heart, MessageSquarePlus, Printer, Tag, Trash2 } from 'lucide-react';
import { apiDelete, apiGet, apiPost } from '../lib/api';
import { fmtDateTime, fmtMoney, fmtRelativeTime } from '../lib/format';
import { useMeta } from '../lib/meta';
import { isLiveReload, useLiveReload } from '../lib/live';
import { areasForEntity } from '@shared/live-areas';
import { useToast } from '../lib/toast';
import { ActionButton, PageHeader, SectionCard, SkeletonRows, StatusBadge } from '../ui/kit';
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
  const { entities, hasPerm } = useMeta();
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
    } catch (err) {
      toast.error(err);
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
    try {
      await apiDelete(`/api/e/${encodeURIComponent(entity)}/${encodeURIComponent(id)}`);
      toast.success('Record moved to Recycle Bin (subject to owner review)');
      navigate(`/e/${encodeURIComponent(entity)}`);
    } catch (err) {
      toast.error(err);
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
      <SectionCard title="Record Not Found">
        <ActionButton variant="secondary" onClick={() => navigate(`/e/${encodeURIComponent(entity)}`)}>
          Back to {entity}
        </ActionButton>
      </SectionCard>
    );
  }

  const titleField = def?.primaryField || 'name';
  const titleVal = String(
    record[titleField] || record.title || record.client_name || record.full_name || record.reference_no || id,
  );
  const phoneVal = record.phone ? String(record.phone) : record.client_phone ? String(record.client_phone) : undefined;
  // The server names each linked record in `_labels` (e.g. the person holding a position), so show that, not its id.
  const labels = (record._labels && typeof record._labels === 'object' ? record._labels : {}) as Record<string, unknown>;
  const entries = Object.entries(record).filter(
    ([k]) => !['password_hash', 'totp_secret', '_labels', '_title', 'maskedFields'].includes(k),
  );

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow={def?.label || entity}
        title={titleVal}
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
              <ActionButton variant="danger" size="sm" icon={<Trash2 className="w-3.5 h-3.5" />} onClick={handleDelete}>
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

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <SectionCard title="Record Fields" className="lg:col-span-2">
          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            {entries.map(([k, v]) => {
              const display =
                v === null || v === undefined || v === ''
                  ? '—'
                  : labels[k]
                    ? String(labels[k])
                  : /amount|price|salary|loan|fee|aed|income/i.test(k) && !Number.isNaN(Number(v))
                    ? fmtMoney(Number(v))
                    : /_at$|date$/i.test(k) && typeof v === 'string'
                      ? fmtDateTime(v)
                      : typeof v === 'object'
                        ? JSON.stringify(v)
                        : String(v);
              return (
                <div key={k} className="p-2.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)]">
                  <dt className="text-[10px] uppercase tracking-wider text-[var(--bwos-muted,#5E6B7B)] font-semibold">
                    {k.replace(/_/g, ' ')}
                  </dt>
                  <dd className="mt-0.5 font-medium text-[var(--bwos-ink,#070E1A)] break-words">{display}</dd>
                </div>
              );
            })}
          </dl>
          {FILE_RECORD_TYPES[entity] && (
            <div className="mt-4">
              <RecordFiles type={FILE_RECORD_TYPES[entity]!} id={id} title={entity === 'leads' ? 'Enquiry files' : 'Files'} />
            </div>
          )}
        </SectionCard>

        <div className="space-y-4">
          <SectionCard title="Case Tags">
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
                placeholder="Add tag…"
                className="flex-1 h-8 px-2.5 rounded-lg text-xs bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.12))]"
              />
              <ActionButton type="submit" variant="secondary" size="sm" icon={<Tag className="w-3 h-3" />}>
                Tag
              </ActionButton>
            </form>
          </SectionCard>

          <SectionCard title="Case Notes & Activity">
            <form onSubmit={addComment} className="space-y-2 mb-3">
              <textarea
                rows={2}
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                placeholder="Add RM note or underwriting comment…"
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
