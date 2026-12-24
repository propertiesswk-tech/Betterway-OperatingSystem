import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, Plus, ShieldAlert } from 'lucide-react';
import { WARNING_LEVELS } from '@shared/entities/people';
import { apiGet, apiPatch, apiPost } from '../../lib/api';
import { fmtDate } from '../../lib/format';
import { useLiveReload } from '../../lib/live';
import { useMeta } from '../../lib/meta';
import { useToast } from '../../lib/toast';
import { ActionButton, PageHeader, SectionCard, StatusBadge } from '../../ui/kit';
import { usePaged } from '../../components/paging';

interface WarningRow {
  id: number;
  warning_no?: string;
  employee_name?: string;
  subject?: string;
  description?: string;
  level?: string;
  status?: string;
  category?: string;
  expected_improvement?: string;
  consequence?: string;
  issued_by_name?: string;
  issue_date?: string;
  acknowledged_at?: string | null;
  employee_response?: string;
}

const CATEGORIES = [
  'Attendance & punctuality',
  'Conduct & behaviour',
  'Performance & targets',
  'CBUAE / compliance breach',
  'Client complaint',
  'Confidentiality / data',
  'Other',
];
const FIELD = 'w-full h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]';
const BLANK = { user_id: '', level: 'First written warning', category: 'Attendance & punctuality', subject: '', description: '', expected_improvement: '' };

/** One warning as the employee reads it, with the button to accept it. */
function MyWarning({ w, onDone }: { w: WarningRow; onDone: () => void }) {
  const toast = useToast();
  const [response, setResponse] = useState('');
  const [saving, setSaving] = useState(false);

  async function accept() {
    setSaving(true);
    try {
      await apiPatch('/api/v1/office/warnings', { id: String(w.id), action: 'acknowledge', response: response.trim() });
      toast.success('Saved. HR can see that you have read it.');
      onDone();
    } catch (err) {
      toast.error(err, 'Could not save');
    } finally {
      setSaving(false);
    }
  }

  const part = (label: string, value?: string) =>
    value ? (
      <div>
        <dt className="font-semibold text-[var(--bwos-muted,#516075)]">{label}</dt>
        <dd className="whitespace-pre-wrap">{value}</dd>
      </div>
    ) : null;

  return (
    <article className="p-4 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] space-y-3 text-sm">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="font-bold">{w.subject || w.level}</h3>
          <p className="text-xs text-[var(--bwos-muted,#516075)]">
            {w.warning_no} · {w.level} · {fmtDate(w.issue_date)}{w.issued_by_name ? ` · from ${w.issued_by_name}` : ''}
          </p>
        </div>
        <StatusBadge status={w.status || 'Issued'} />
      </div>
      <dl className="space-y-2">
        {part('What happened', w.description)}
        {part('What must change', w.expected_improvement)}
        {part('If it happens again', w.consequence)}
        {part('Your reply', w.employee_response)}
      </dl>
      {w.acknowledged_at ? (
        <p className="text-xs font-semibold text-[#0E6954] dark:text-[#8ADBC4]">You read and accepted this on {fmtDate(w.acknowledged_at)}.</p>
      ) : (
        <div className="space-y-2">
          <label className="block space-y-1">
            <span className="font-semibold">Your reply (optional)</span>
            <textarea rows={2} maxLength={1000} value={response} onChange={(e) => setResponse(e.target.value)} className="w-full px-3 py-2 rounded-xl bg-[var(--bwos-surface,#fff)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]" />
          </label>
          <p className="text-xs text-[var(--bwos-muted,#516075)]">Accepting means you received and read it. It does not mean you agree; write your side above if you want it on record.</p>
          <ActionButton variant="primary" loading={saving} onClick={() => void accept()} icon={<Check className="w-3.5 h-3.5" />}>I have read this</ActionButton>
        </div>
      )}
    </article>
  );
}

export function WarningsPage() {
  const toast = useToast();
  const { openEntities } = useMeta();
  const [rows, setRows] = useState<WarningRow[]>([]);
  const [manages, setManages] = useState<boolean | null>(null);
  const [staff, setStaff] = useState<Array<{ id: number; name: string; designation?: string }>>([]);
  const [form, setForm] = useState(BLANK);
  const [saving, setSaving] = useState(false);
  const set = (k: keyof typeof BLANK) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const canOpenRecord = !openEntities || openEntities.has('employee_warnings');

  async function load() {
    try {
      const res = await apiGet<{ warnings?: WarningRow[]; manages?: boolean }>('/api/warnings');
      setRows(res?.warnings || []);
      setManages(Boolean(res?.manages));
    } catch (err) {
      toast.error(err, 'Could not load warnings');
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (!manages) return;
    apiGet<{ members?: Array<{ id: number; name: string; designation?: string }> }>('/api/team')
      .then((res) => setStaff(res?.members || []))
      .catch(() => undefined);
  }, [manages]);
  useLiveReload(load, ['hr']);

  async function issueWarning(e: React.FormEvent) {
    e.preventDefault();
    const person = staff.find((s) => String(s.id) === form.user_id);
    if (!person) return;
    setSaving(true);
    try {
      await apiPost('/api/warnings', {
        ...form,
        user_id: person.id,
        employee_name: person.name,
        designation: person.designation || '',
        description: form.description.trim(),
        subject: form.subject.trim(),
      });
      setForm(BLANK);
      toast.success('Warning issued');
      load();
    } catch (err) {
      toast.error(err);
    } finally {
      setSaving(false);
    }
  }

  const paged = usePaged(rows);

  if (!manages) {
    return (
      <div className="space-y-5">
        <PageHeader eyebrow="HR & Team" title="My Warnings & Notices" subtitle="Only you, HR and the Owners can see these. Read each one and confirm it." />
        <SectionCard title={`For you (${rows.length})`}>
          <div className="space-y-3" data-testid="my-warnings">
            {manages === null && <p className="py-4 text-center text-sm text-[var(--bwos-muted,#516075)]">Loading…</p>}
            {manages === false && rows.length === 0 && <p className="py-4 text-center text-sm text-[var(--bwos-muted,#516075)]">You have no warnings or notices.</p>}
            {paged.rows.map((w) => <MyWarning key={w.id} w={w} onDone={load} />)}
          </div>
          {paged.pager}
        </SectionCard>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <PageHeader eyebrow="HR & Team" title="Warnings & Notices" subtitle="Confidential. The employee gets a notification, then reads and accepts it here or in the phone app." />
      <SectionCard title="Issue a warning">
        <form onSubmit={issueWarning} className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs" data-testid="warning-form">
          <label className="space-y-1">
            <span className="font-semibold">Staff member</span>
            <select required value={form.user_id} onChange={set('user_id')} className={FIELD}>
              <option value="">Choose…</option>
              {staff.map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </select>
          </label>
          <label className="space-y-1">
            <span className="font-semibold">Level</span>
            <select value={form.level} onChange={set('level')} className={FIELD}>
              {WARNING_LEVELS.map((l) => <option key={l}>{l}</option>)}
            </select>
          </label>
          <label className="space-y-1">
            <span className="font-semibold">Reason</span>
            <select value={form.category} onChange={set('category')} className={FIELD}>
              {CATEGORIES.map((c) => <option key={c}>{c}</option>)}
            </select>
          </label>
          <label className="space-y-1 sm:col-span-3">
            <span className="font-semibold">Subject</span>
            <input required maxLength={200} value={form.subject} onChange={set('subject')} className={FIELD} />
          </label>
          <label className="space-y-1 sm:col-span-3">
            <span className="font-semibold">What happened</span>
            <textarea required rows={3} value={form.description} onChange={set('description')} className={`${FIELD} h-auto py-2`} />
          </label>
          <label className="space-y-1 sm:col-span-3">
            <span className="font-semibold">What must change</span>
            <textarea rows={2} value={form.expected_improvement} onChange={set('expected_improvement')} className={`${FIELD} h-auto py-2`} />
          </label>
          <div>
            <ActionButton type="submit" variant="primary" loading={saving} icon={<Plus className="w-3.5 h-3.5" />}>Issue warning</ActionButton>
          </div>
        </form>
      </SectionCard>
      <SectionCard title={`Warnings (${rows.length})`} actions={<ShieldAlert className="w-4 h-4 text-amber-600" />}>
        <div className="space-y-2 text-xs" data-testid="warning-list">
          {rows.length === 0 && <p className="py-4 text-center text-[var(--bwos-muted,#516075)]">No warnings issued.</p>}
          {paged.rows.map((w) => (
            <div key={w.id} className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex flex-wrap justify-between items-center gap-2">
              <div className="min-w-0">
                <div className="font-bold">
                  {canOpenRecord ? <Link to={`/e/employee_warnings/${w.id}`} className="hover:underline">{w.employee_name} · {w.subject || w.level}</Link> : `${w.employee_name} · ${w.subject || w.level}`}
                </div>
                <div className="text-[11px] text-[var(--bwos-muted,#516075)]">
                  {w.warning_no} · {w.level} · {fmtDate(w.issue_date)}
                  {w.acknowledged_at ? ` · acknowledged ${fmtDate(w.acknowledged_at)}` : ''}
                </div>
                {w.employee_response && <div className="mt-1">Reply: {w.employee_response}</div>}
              </div>
              <StatusBadge status={w.status || 'Issued'} />
            </div>
          ))}
        </div>
        {paged.pager}
      </SectionCard>
    </div>
  );
}
