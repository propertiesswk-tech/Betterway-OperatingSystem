import React, { useEffect, useMemo, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { aed, commissionSlipTotals, monthlySalaryAed } from '@shared/hr-documents';
import { apiGet, apiPost } from '../../lib/api';
import { useToast } from '../../lib/toast';
import { ActionButton, EmptyState, SectionCard } from '../../ui/kit';
import { HR_INPUT, HrField } from './LeaveRequestDialog';
import type { IssuedDocument, SlipLine, StaffPay } from './hr-types';

interface Props {
  staff: StaffPay[];
  onIssued: (doc: IssuedDocument) => void;
}

function StaffPicker({ staff, value, onChange }: { staff: StaffPay[]; value: string; onChange: (id: string) => void }) {
  return (
    <HrField label="Staff member">
      <select required name="employee" value={value} onChange={(e) => onChange(e.target.value)} className={HR_INPUT}>
        <option value="">Choose a person</option>
        {staff.map((s) => (
          <option key={s.id} value={s.id}>
            {s.name}
            {s.designation ? ` · ${s.designation}` : ''}
          </option>
        ))}
      </select>
    </HrField>
  );
}

const MONEY_FIELDS = [
  ['basicAed', 'Basic salary (AED per month)'],
  ['housingAed', 'Housing allowance'],
  ['transportAed', 'Transport allowance'],
  ['otherAed', 'Other allowances'],
] as const;
const TEXT_FIELDS = [
  ['designation', 'Designation'],
  ['nationality', 'Nationality'],
  ['passportNo', 'Passport number'],
  ['emiratesId', 'Emirates ID'],
  ['bankName', 'Salary bank'],
  ['iban', 'Salary IBAN'],
] as const;

type CertificateForm = Record<(typeof MONEY_FIELDS)[number][0] | (typeof TEXT_FIELDS)[number][0] | 'joinDate' | 'addressedTo' | 'purpose', string>;

const certificateFrom = (s?: StaffPay): CertificateForm => ({
  designation: s?.designation ?? '',
  nationality: s?.nationality ?? '',
  passportNo: s?.passportNo ?? '',
  emiratesId: s?.emiratesId ?? '',
  bankName: s?.bankName ?? '',
  iban: s?.iban ?? '',
  joinDate: s?.joinDate ?? '',
  basicAed: s?.basicAed ? String(s.basicAed) : '',
  housingAed: s?.housingAed ? String(s.housingAed) : '',
  transportAed: s?.transportAed ? String(s.transportAed) : '',
  otherAed: s?.otherAed ? String(s.otherAed) : '',
  addressedTo: '',
  purpose: '',
});

export function SalaryCertificateForm({ staff, onIssued }: Props) {
  const toast = useToast();
  const [employeeId, setEmployeeId] = useState('');
  const [form, setForm] = useState<CertificateForm>(certificateFrom());
  const [saveToFile, setSaveToFile] = useState(false);
  const [busy, setBusy] = useState(false);
  const set = (key: keyof CertificateForm) => (e: React.ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const amounts = Object.fromEntries(MONEY_FIELDS.map(([k]) => [k, Number(form[k]) || 0])) as Record<(typeof MONEY_FIELDS)[number][0], number>;
  const missing = employeeId ? TEXT_FIELDS.slice(0, 4).filter(([k]) => !form[k].trim()).map(([, label]) => label.toLowerCase()) : [];
  if (employeeId && !form.joinDate) missing.push('date of joining');

  async function issue(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await apiPost<IssuedDocument>('/api/hr-desk/documents', { kind: 'Salary certificate', employeeId: Number(employeeId), ...form, ...amounts, saveToFile });
      onIssued(res);
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <SectionCard title="Salary certificate" subtitle="Filled in from the staff file. Check it, then create it: it gets a number and opens on the letterhead, ready to print or send.">
      <form onSubmit={issue} className="space-y-4" data-testid="certificate-form">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <StaffPicker
            staff={staff}
            value={employeeId}
            onChange={(id) => {
              setEmployeeId(id);
              setForm(certificateFrom(staff.find((s) => String(s.id) === id)));
            }}
          />
          <HrField label="Addressed to" hint="Leave empty for “To whom it may concern”.">
            <input name="addressedTo" value={form.addressedTo} maxLength={160} onChange={set('addressedTo')} placeholder="Bank, embassy or authority" className={HR_INPUT} />
          </HrField>
        </div>
        {employeeId && (
          <>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {MONEY_FIELDS.map(([k, label]) => (
                <HrField key={k} label={label}>
                  <input name={k} type="number" min={0} step="0.01" required={k === 'basicAed'} value={form[k]} onChange={set(k)} className={HR_INPUT} />
                </HrField>
              ))}
            </div>
            <p className="text-sm font-semibold">Total monthly salary: {aed(monthlySalaryAed(amounts))}</p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {TEXT_FIELDS.map(([k, label]) => (
                <HrField key={k} label={label}>
                  <input name={k} value={form[k]} maxLength={120} onChange={set(k)} className={HR_INPUT} />
                </HrField>
              ))}
              <HrField label="Date of joining">
                <input name="joinDate" type="date" value={form.joinDate} onChange={set('joinDate')} className={HR_INPUT} />
              </HrField>
              <HrField label="Purpose">
                <input name="purpose" value={form.purpose} maxLength={200} onChange={set('purpose')} placeholder="Home finance, visa…" className={HR_INPUT} />
              </HrField>
            </div>
            {missing.length > 0 && (
              <p className="text-xs text-amber-700 dark:text-amber-300">Not on the staff file: {missing.join(', ')}. Lines left empty do not appear on the certificate.</p>
            )}
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={saveToFile} onChange={(e) => setSaveToFile(e.target.checked)} />
              Also save these details and the salary on the staff file
            </label>
          </>
        )}
        <ActionButton type="submit" variant="primary" loading={busy} disabled={!employeeId || !(amounts.basicAed > 0)}>
          Create certificate
        </ActionButton>
      </form>
    </SectionCard>
  );
}

const monthStart = () => {
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dubai' });
  return { from: `${today.slice(0, 7)}-01`, to: today };
};

export function CommissionSlipForm({ staff, onIssued }: Props) {
  const toast = useToast();
  const [employeeId, setEmployeeId] = useState('');
  const [period, setPeriod] = useState(monthStart);
  const [lines, setLines] = useState<SlipLine[] | null>(null);
  const [skipped, setSkipped] = useState<string[]>([]);
  const [adjustments, setAdjustments] = useState<Array<{ label: string; kind: 'add' | 'deduct'; amount: string }>>([]);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setLines(null);
    setSkipped([]);
    if (!employeeId || !period.from || !period.to || period.to < period.from) return;
    let stale = false;
    apiGet<{ lines: SlipLine[] }>(`/api/hr-desk/commissions?employeeId=${employeeId}&from=${period.from}&to=${period.to}`)
      .then((r) => !stale && setLines(r.lines))
      .catch((err) => !stale && toast.error(err));
    return () => {
      stale = true;
    };
    // toast is stable for the life of the page
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [employeeId, period]);

  const chosen = useMemo(() => (lines ?? []).filter((l) => !skipped.includes(l.key)), [lines, skipped]);
  const extra = adjustments
    .map((a) => ({ label: a.label.trim(), amountAed: (a.kind === 'add' ? 1 : -1) * (Number(a.amount) || 0) }))
    .filter((a) => a.label && a.amountAed);
  const totals = commissionSlipTotals({ lines: chosen, adjustments: extra });

  async function issue(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await apiPost<IssuedDocument>('/api/hr-desk/documents', {
        kind: 'Commission slip',
        employeeId: Number(employeeId),
        ...period,
        lineKeys: chosen.map((l) => l.key),
        adjustments: extra,
        note,
      });
      onIssued(res);
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <SectionCard title="Commission slip" subtitle="Lists the person's commission records for the period. Add a bonus or take off an advance before you create it.">
      <form onSubmit={issue} className="space-y-4" data-testid="slip-form">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          <StaffPicker staff={staff} value={employeeId} onChange={setEmployeeId} />
          <HrField label="From">
            <input required type="date" value={period.from} onChange={(e) => setPeriod((p) => ({ ...p, from: e.target.value }))} className={HR_INPUT} />
          </HrField>
          <HrField label="To">
            <input required type="date" min={period.from} value={period.to} onChange={(e) => setPeriod((p) => ({ ...p, to: e.target.value }))} className={HR_INPUT} />
          </HrField>
        </div>
        {lines && lines.length === 0 && (
          <EmptyState title="No commission records in this period" description="Record the commission in Commissions first, choose other dates, or add an amount below." />
        )}
        {lines && lines.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[36rem] text-left text-sm">
              <thead className="text-xs text-[var(--bwos-muted,#5E6B7B)]">
                <tr>
                  <th className="p-2">Include</th>
                  <th className="p-2">Case</th>
                  <th className="p-2">Date</th>
                  <th className="p-2">Status</th>
                  <th className="p-2 text-right">Commission</th>
                </tr>
              </thead>
              <tbody>
                {lines.map((l) => (
                  <tr key={l.key} className="border-t border-[var(--bwos-border,rgba(7,14,26,0.08))]">
                    <td className="p-2">
                      <input
                        type="checkbox"
                        aria-label={`Include ${l.reference}`}
                        checked={!skipped.includes(l.key)}
                        onChange={() => setSkipped((s) => (s.includes(l.key) ? s.filter((k) => k !== l.key) : [...s, l.key]))}
                      />
                    </td>
                    <td className="p-2">
                      <span className="font-semibold">{l.reference}</span>
                      <span className="block text-xs text-[var(--bwos-muted,#5E6B7B)]">{l.description}</span>
                    </td>
                    <td className="p-2 whitespace-nowrap">{l.date}</td>
                    <td className="p-2">{l.status}</td>
                    <td className="p-2 text-right whitespace-nowrap">{aed(l.amountAed)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {employeeId && (
          <>
            {adjustments.map((a, i) => {
              const change = (patch: Partial<typeof a>) => setAdjustments((xs) => xs.map((x, xi) => (xi === i ? { ...x, ...patch } : x)));
              return (
                <div key={i} className="grid grid-cols-[1fr_auto] items-end gap-2 sm:grid-cols-[2fr_1fr_1fr_auto]">
                  <HrField label="Description">
                    <input value={a.label} maxLength={120} onChange={(e) => change({ label: e.target.value })} className={HR_INPUT} />
                  </HrField>
                  <HrField label="Type">
                    <select value={a.kind} onChange={(e) => change({ kind: e.target.value as 'add' | 'deduct' })} className={HR_INPUT}>
                      <option value="add">Add</option>
                      <option value="deduct">Deduct</option>
                    </select>
                  </HrField>
                  <HrField label="Amount (AED)">
                    <input type="number" min={0} step="0.01" value={a.amount} onChange={(e) => change({ amount: e.target.value })} className={HR_INPUT} />
                  </HrField>
                  <ActionButton variant="ghost" aria-label="Remove this line" icon={<Trash2 className="h-4 w-4" />} onClick={() => setAdjustments((xs) => xs.filter((_, xi) => xi !== i))} />
                </div>
              );
            })}
            <ActionButton size="sm" icon={<Plus className="h-3.5 w-3.5" />} onClick={() => setAdjustments((xs) => [...xs, { label: '', kind: 'add', amount: '' }])}>
              Add a bonus or deduction
            </ActionButton>
            <HrField label="Note on the slip">
              <input value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} className={HR_INPUT} />
            </HrField>
            <p className="text-sm font-semibold">Net commission: {aed(totals.net)}</p>
          </>
        )}
        <ActionButton type="submit" variant="primary" loading={busy} disabled={!employeeId || lines == null || (!chosen.length && !extra.length)}>
          Create slip
        </ActionButton>
      </form>
    </SectionCard>
  );
}
