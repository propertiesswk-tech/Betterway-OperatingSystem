import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus, ShieldAlert } from 'lucide-react';
import { WARNING_LEVELS } from '@shared/entities/people';
import { apiGet, apiPost } from '../../lib/api';
import { fmtDate } from '../../lib/format';
import { useLiveReload } from '../../lib/live';
import { useMeta } from '../../lib/meta';
import { useToast } from '../../lib/toast';
import { ActionButton, PageHeader, SectionCard, StatusBadge } from '../../ui/kit';

interface WarningRow {
  id: number;
  warning_no?: string;
  employee_name?: string;
  subject?: string;
  description?: string;
  level?: string;
  status?: string;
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

export function WarningsPage() {
  const toast = useToast();
  const { openEntities } = useMeta();
  const [rows, setRows] = useState<WarningRow[]>([]);
  const [staff, setStaff] = useState<Array<{ id: number; name: string; designation?: string }>>([]);
  const [form, setForm] = useState(BLANK);
  const [saving, setSaving] = useState(false);
  const set = (k: keyof typeof BLANK) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const canOpenRecord = !openEntities || openEntities.has('employee_warnings');

  async function load() {
    try {
      const res = await apiGet<{ warnings?: WarningRow[] }>('/api/warnings');
      setRows(res?.warnings || []);
    } catch (err) {
      toast.error(err, 'Could not load warnings');
    }
  }

  useEffect(() => {
    load();
    apiGet<{ members?: Array<{ id: number; name: string; designation?: string }> }>('/api/team')
      .then((res) => setStaff(res?.members || []))
      .catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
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

  return (
    <div className="space-y-5">
      <PageHeader eyebrow="HR & Team" title="Warnings & Notices" subtitle="Confidential. The employee reads and acknowledges theirs in the phone app." />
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
          {rows.map((w) => (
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
      </SectionCard>
    </div>
  );
}
