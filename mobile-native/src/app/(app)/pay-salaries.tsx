import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, View } from 'react-native';

import { DayPicker } from '@/components/day-picker';
import { PreviewStudio } from '@/components/desk/preview-studio';
import { NumField } from '@/components/desk/fields';
import { Choice, Facts, Page, useJob } from '@/components/page';
import { Badge, Button, Card, Divider, EmptyState, Field, KpiTile, Row, Txt } from '@/components/ui';
import { api } from '@/lib/api';
import { downloadAndShare, shareText } from '@/lib/files';
import { dayLabel, todayDubai } from '@/lib/format';
import type { HrDocument } from '@/lib/shared/hr-desk';
import { ADDITION_NAMES, DEDUCTION_NAMES, monthName, nextPeriod, PAY_METHODS, type PayMethod, salaryOf, type SalaryMonth, type SalaryRow, type SalaryStatus } from '@/lib/shared/salary';
import { space, useTheme } from '@/lib/theme';
import { useApi } from '@/lib/use-api';

const TONE: Record<SalaryStatus, 'warning' | 'info' | 'success'> = { 'To check': 'warning', Approved: 'info', Paid: 'success' };
const num = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const aed = (n: number) => `AED ${num(n)}`;
const people = (n: number) => `${n} ${n === 1 ? 'person' : 'people'}`;
type Filter = 'all' | SalaryStatus;

/** The month's salaries: check, approve, bank file, mark as paid. Same list and amounts as in the OS. */
export default function PaySalariesScreen() {
  const t = useTheme();
  const asked = String(useLocalSearchParams<{ month?: string }>().month ?? '');
  const today = todayDubai();
  const now = today.slice(0, 7);
  // Until the 20th people still work on last month's salaries.
  const [month, setMonth] = useState(/^\d{4}-(0[1-9]|1[0-2])$/.test(asked) ? asked : Number(today.slice(8)) < 20 ? nextPeriod(now, -1) : now);
  const [filter, setFilter] = useState<Filter>('all');
  const [open, setOpen] = useState<number | null>(null);
  const [step, setStep] = useState<'approve' | 'pay' | null>(null);
  const [slip, setSlip] = useState<HrDocument | null>(null);
  const res = useApi<SalaryMonth>(`/salaries?month=${month}`, { pollMs: 180_000, areas: ['attendance', 'hr'] });
  const [busy, run] = useJob();
  const d = res.data?.month === month ? res.data : undefined;
  const rows = d?.rows ?? [];
  const row = rows.find((r) => r.employeeId === open);
  const shown = filter === 'all' ? rows : rows.filter((r) => r.status === filter);
  const toApprove = rows.filter((r) => r.canAct && r.status === 'To check' && r.gross > 0 && r.net >= 0);
  const toPay = rows.filter((r) => r.canAct && r.status === 'Approved' && !r.changedAed);
  const go = (n: number) => {
    setMonth((m) => nextPeriod(m, n));
    setOpen(null);
    setStep(null);
  };
  const bankFile = () =>
    run(async () => {
      const f = await api<{ name: string; content: string }>(`/salaries/${month}/bank-file?format=json`);
      await shareText(f.name, f.content);
    }, 'No bank file yet');

  return (
    <>
      <Page title="Pay salaries" subtitle={d && !d.canPay ? 'HR and the Owners approve and pay the salaries.' : 'Check, approve, send the bank file, then mark as paid.'} feed={res}>
        <Row style={{ justifyContent: 'space-between' }}>
          <Button small title="Earlier" kind="secondary" onPress={() => go(-1)} />
          <Txt variant="bodyStrong">{monthName(month)}</Txt>
          <Button small title="Later" kind="secondary" disabled={month >= now} onPress={() => go(1)} />
        </Row>
        {d && row ? (
          <Person key={`${row.employeeId}-${row.status}`} row={row} d={d} reload={res.reload} onBack={() => setOpen(null)} onSlip={setSlip} />
        ) : d && step ? (
          <Step key={step} step={step} rows={step === 'approve' ? toApprove : toPay} d={d} reload={res.reload} onBack={() => setStep(null)} />
        ) : d ? (
          <>
            <Row style={{ flexWrap: 'wrap', gap: space.md, alignItems: 'stretch' }}>
              <KpiTile icon="money" label="All salaries, AED" value={num(d.totals.net)} hint={people(d.totals.people)} />
              <KpiTile icon="checkCircle" label="Paid, AED" value={num(d.totals.paid)} tone={t.success} />
              <KpiTile icon="clock" label="Still to pay, AED" value={num(d.totals.left)} tone={t.warning} />
              <KpiTile icon="calendar" label="Taken off for days" value={num(d.totals.attendance)} />
            </Row>
            {d.running ? <Txt variant="caption" tone="muted">{`${monthName(month)} is not finished. A later absence changes the amount.`}</Txt> : null}
            {d.canPay && rows.length ? (
              <View style={{ gap: space.sm }}>
                {toApprove.length ? <Button title={`Approve (${toApprove.length})`} icon="checkCircle" onPress={() => setStep('approve')} /> : null}
                {toPay.length ? <Button title={`Mark as paid (${toPay.length})`} icon="money" kind="gold" onPress={() => setStep('pay')} /> : null}
                {rows.some((r) => r.status !== 'To check' && r.method === PAY_METHODS[0]) ? <Button title="Bank file" icon="download" kind="secondary" loading={busy} onPress={() => void bankFile()} /> : null}
              </View>
            ) : null}
            <Choice<Filter> scroll value={filter} onChange={setFilter} options={[{ value: 'all', label: 'Everyone', count: rows.length }, ...(['To check', 'Approved', 'Paid'] as const).map((s) => ({ value: s, label: s, count: rows.filter((r) => r.status === s).length }))]} />
            {shown.length ? (
              <Card padded={false}>
                {shown.map((r, i) => (
                  <View key={r.employeeId}>
                    {i ? <Divider inset={space.lg} /> : null}
                    <Pressable accessibilityRole="button" onPress={() => setOpen(r.employeeId)} style={{ padding: space.lg, gap: 4 }}>
                      <Row style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
                        <Txt variant="bodyStrong" style={{ flex: 1 }}>{r.name}</Txt>
                        <Badge label={r.status} tone={TONE[r.status]} />
                      </Row>
                      <Row style={{ justifyContent: 'space-between' }}>
                        <Txt variant="caption" tone="muted" style={{ flex: 1 }}>{r.daysNotPaid ? `${r.daysNotPaid} days not paid` : r.designation}</Txt>
                        <Txt variant="bodyStrong">{aed(r.net)}</Txt>
                      </Row>
                      {r.check.length ? <Txt variant="caption" tone="warning">{`${r.check.join('. ')}.`}</Txt> : null}
                      {d.canPay && !r.canAct && r.status !== 'Paid' ? <Txt variant="caption" tone="faint">An Owner approves and pays this salary.</Txt> : null}
                    </Pressable>
                  </View>
                ))}
              </Card>
            ) : (
              <EmptyState icon="money" title="Nobody here" body="People appear once their monthly salary is on the staff file." />
            )}
            {rows.length ? <Button title="Send as Excel file" icon="download" kind="secondary" loading={busy} onPress={() => void run(() => downloadAndShare(`/salaries/${month}/sheet`, `salaries-${month}.csv`, 'text/csv'), 'Could not make the file')} /> : null}
          </>
        ) : null}
      </Page>
      {slip ? <PreviewStudio source={slip} onClose={() => setSlip(null)} /> : null}
    </>
  );
}

function Step({ step, rows, d, reload, onBack }: { step: 'approve' | 'pay'; rows: SalaryRow[]; d: SalaryMonth; reload: () => Promise<void>; onBack: () => void }) {
  const [left, setLeft] = useState<number[]>([]);
  const [paidOn, setPaidOn] = useState(d.today);
  const [reference, setReference] = useState('');
  const [busy, run] = useJob();
  const chosen = rows.filter((r) => !left.includes(r.employeeId));
  const save = async () => {
    const ok = await run(async () => {
      await api(`/salaries/${d.month}/${step}`, { body: { employeeIds: chosen.map((r) => r.employeeId), ...(step === 'pay' ? { paidOn, reference } : {}) } });
      await reload();
    });
    if (ok) onBack();
  };
  return (
    <View style={{ gap: space.lg }}>
      <Button small title="All salaries" icon="back" kind="ghost" onPress={onBack} style={{ alignSelf: 'flex-start' }} />
      <Card style={{ gap: space.md }}>
        <Txt variant="bodyStrong">{step === 'approve' ? 'Approve these salaries' : 'These were paid'}</Txt>
        <Txt variant="caption" tone="muted">Tap a name to leave it out.</Txt>
        {rows.map((r) => {
          const on = !left.includes(r.employeeId);
          return (
            <Pressable key={r.employeeId} accessibilityRole="checkbox" accessibilityState={{ checked: on }} onPress={() => setLeft((x) => (on ? [...x, r.employeeId] : x.filter((i) => i !== r.employeeId)))} style={{ minHeight: 44, justifyContent: 'center', opacity: on ? 1 : 0.45 }}>
              <Row style={{ justifyContent: 'space-between' }}>
                <Txt style={{ flex: 1 }}>{`${on ? '✓ ' : ''}${r.name}`}</Txt>
                <Txt variant="bodyStrong">{aed(r.net)}</Txt>
              </Row>
            </Pressable>
          );
        })}
        <Divider />
        <Row style={{ justifyContent: 'space-between' }}>
          <Txt variant="bodyStrong">{people(chosen.length)}</Txt>
          <Txt variant="bodyStrong">{aed(chosen.reduce((s, r) => s + r.net, 0))}</Txt>
        </Row>
      </Card>
      {step === 'pay' ? (
        <Card style={{ gap: space.md }}>
          <DayPicker label="Paid on" value={paidOn} min={`${d.month}-01`} max={d.today} onChange={setPaidOn} />
          <Field label="Bank reference, if you have one" value={reference} onChangeText={setReference} maxLength={80} />
          <Txt variant="caption" tone="muted">Do this after the bank sent the money. The system does not move money. Each person gets a message and the payslip.</Txt>
        </Card>
      ) : (
        <Txt variant="caption" tone="muted">{d.running ? 'The month is not finished. A later absence is not taken off unless you open the salary again.' : 'The salary and the days are fixed from now on. You can open a salary again until it is paid.'}</Txt>
      )}
      <Button title={step === 'approve' ? 'Approve' : 'Mark as paid'} kind={step === 'approve' ? 'primary' : 'gold'} loading={busy} disabled={!chosen.length} onPress={() => void save()} />
    </View>
  );
}

interface Draft {
  kind: 'add' | 'off';
  label: string;
  amount: string;
}

function Person({ row, d, reload, onBack, onSlip }: { row: SalaryRow; d: SalaryMonth; reload: () => Promise<void>; onBack: () => void; onSlip: (doc: HrDocument) => void }) {
  const t = useTheme();
  const editable = row.canAct && row.status === 'To check' && row.gross > 0;
  const taken = row.lines.filter((l) => l.source === 'commission');
  const [drafts, setDrafts] = useState<Draft[]>(() => row.lines.filter((l) => l.source === 'manual').map((l) => ({ kind: l.amountAed < 0 ? 'off' : 'add', label: l.label, amount: String(Math.abs(l.amountAed)) })));
  const [commissionIds, setCommissionIds] = useState<number[]>(() => taken.map((l) => l.refId!));
  const [method, setMethod] = useState<PayMethod>(row.method);
  const [note, setNote] = useState(row.note);
  const [reason, setReason] = useState<string | null>(null);
  const [busy, run] = useJob();

  const commissions = [...taken.map((l) => ({ id: l.refId!, label: l.label, amountAed: l.amountAed })), ...row.commissions.map((c) => ({ id: c.id, label: `Commission ${c.ref}${c.client ? `, ${c.client}` : ''}`, amountAed: c.amountAed }))];
  const manual = drafts.map((x) => ({ label: x.label, amountAed: (x.kind === 'off' ? -1 : 1) * (Number(x.amount) || 0) }));
  const lines = editable ? [...manual, ...commissions.filter((c) => commissionIds.includes(c.id)), ...row.lines.filter((l) => l.source === 'attendance-correction')] : row.lines;
  const f = salaryOf(row, row.workingDays, row.daysNotPaid, lines);
  const change = (i: number, next: Partial<Draft>) => setDrafts((x) => x.map((y, j) => (j === i ? { ...y, ...next } : y)));
  const post = (what: string, body: Record<string, unknown> = {}, close = false) =>
    run(async () => {
      await api(`/salaries/${d.month}/${what}`, { body: { employeeId: row.employeeId, ...body } });
      await reload();
    }).then((ok) => { if (ok && close) onBack(); });
  const save = (approve: boolean) =>
    run(async () => {
      await api(`/salaries/${d.month}/${row.employeeId}`, { method: 'PUT', body: { lines: manual.filter((l) => l.amountAed), ...(d.isOwner ? { commissionIds } : {}), method, note } });
      if (approve) await api(`/salaries/${d.month}/approve`, { body: { employeeIds: [row.employeeId] } });
      await reload();
    }).then((ok) => { if (ok && approve) onBack(); });

  const parts = ([['Basic salary', row.basicAed], ['Housing allowance', row.housingAed], ['Transport allowance', row.transportAed], ['Other allowances', row.otherAed]] as const).filter(([l, v]) => v || l === 'Basic salary');
  return (
    <View style={{ gap: space.lg }}>
      <Button small title="All salaries" icon="back" kind="ghost" onPress={onBack} style={{ alignSelf: 'flex-start' }} />
      <Card style={{ gap: space.md }}>
        <Row style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <View style={{ flex: 1 }}>
            <Txt variant="bodyStrong">{row.name}</Txt>
            <Txt variant="caption" tone="muted">{row.designation}</Txt>
          </View>
          <Badge label={row.status} tone={TONE[row.status]} />
        </Row>
        <Facts
          items={[
            ...parts.map(([l, v]) => [l, num(v)] as const),
            ['Monthly salary', num(f.gross)],
            [row.daysNotPaid ? `${row.daysNotPaid} days not paid × ${num(f.dayPay)}` : 'Days not paid', row.daysNotPaid ? num(-f.attendance) : '0'],
            ...lines.filter((l) => l.amountAed).map((l) => [l.label || 'Write what it is for', num(l.amountAed)] as const),
          ]}
        />
        {row.daysWhy ? <Txt variant="caption" tone="faint">{row.daysWhy}</Txt> : null}
        <Divider />
        <Row style={{ justifyContent: 'space-between' }}>
          <Txt variant="bodyStrong">To pay</Txt>
          <Txt variant="h2">{aed(f.net)}</Txt>
        </Row>
        {row.check.length ? <Txt variant="caption" tone="warning">{`${row.check.join('. ')}.`}</Txt> : null}
        {method === PAY_METHODS[0] && row.bankGaps.length && row.status !== 'Paid' ? <Txt variant="caption" tone="warning">{`Missing for the bank file: ${row.bankGaps.join(', ')}. Add it to the staff file in the OS.`}</Txt> : null}
        {!editable && (row.approvedBy || row.paidOn) ? (
          <Txt variant="caption" tone="muted">{[row.approvedBy ? `Approved by ${row.approvedBy}` : '', row.paidOn ? `paid on ${dayLabel(row.paidOn)}` : '', row.method, row.reference].filter(Boolean).join(' · ')}</Txt>
        ) : null}
      </Card>

      {editable ? (
        <>
          {drafts.map((x, i) => (
            <Card key={i} style={{ gap: space.md }}>
              <Choice scroll label={x.kind === 'add' ? 'Added for' : 'Taken off for'} value={x.label} onChange={(label) => change(i, { label })} options={(x.kind === 'add' ? ADDITION_NAMES : DEDUCTION_NAMES).map((n) => ({ value: n as string, label: n }))} />
              <Field label="Name" value={x.label} onChangeText={(label) => change(i, { label })} maxLength={120} />
              <NumField money label="Amount (AED)" value={x.amount} onChange={(amount) => change(i, { amount })} />
              <Button small kind="ghost" title="Remove" color={t.danger} onPress={() => setDrafts((y) => y.filter((_, j) => j !== i))} />
            </Card>
          ))}
          <Row>
            <Button small title="Add to salary" icon="plus" kind="secondary" style={{ flex: 1 }} onPress={() => setDrafts((x) => [...x, { kind: 'add', label: 'Overtime', amount: '' }])} />
            <Button small title="Take off" icon="plus" kind="secondary" style={{ flex: 1 }} onPress={() => setDrafts((x) => [...x, { kind: 'off', label: 'Salary advance', amount: '' }])} />
          </Row>
          {d.isOwner && commissions.length ? (
            <Card style={{ gap: space.sm }}>
              <Txt variant="field">Approved commissions to pay with this salary</Txt>
              {commissions.map((c) => {
                const on = commissionIds.includes(c.id);
                return (
                  <Pressable key={c.id} accessibilityRole="checkbox" accessibilityState={{ checked: on }} onPress={() => setCommissionIds((x) => (on ? x.filter((y) => y !== c.id) : [...x, c.id]))} style={{ minHeight: 44, justifyContent: 'center' }}>
                    <Row style={{ justifyContent: 'space-between' }}>
                      <Txt style={{ flex: 1 }}>{`${on ? '✓ ' : ''}${c.label}`}</Txt>
                      <Txt variant="bodyStrong">{aed(c.amountAed)}</Txt>
                    </Row>
                  </Pressable>
                );
              })}
            </Card>
          ) : null}
          <Choice<PayMethod> label="Paid by" value={method} onChange={setMethod} options={PAY_METHODS.map((m) => ({ value: m, label: m }))} />
          <Field label="Note for HR and the Owners" value={note} onChangeText={setNote} maxLength={500} />
          <Button title="Save and approve" loading={busy} disabled={f.net < 0} onPress={() => void save(true)} />
          <Button title="Save" kind="secondary" loading={busy} onPress={() => void save(false)} />
        </>
      ) : null}
      {row.documentId ? <Button title="Payslip" icon="doc" kind="secondary" loading={busy} onPress={() => void run(async () => onSlip((await api<{ document: HrDocument }>(`/api/hr-desk/documents/${row.documentId}`)).document), 'Could not open it')} /> : null}
      {row.canAct && row.status === 'Paid' && row.changedAed ? <Button title="Put the difference into next month" loading={busy} onPress={() => void post('carry')} /> : null}
      {row.canAct && row.status === 'Approved' ? <Button title="Open again" kind="secondary" loading={busy} onPress={() => void post('reopen')} /> : null}
      {d.isOwner && row.status === 'Paid' ? (
        reason === null ? (
          <Button title="Take payment back" kind="ghost" onPress={() => setReason('')} />
        ) : (
          <Card style={{ gap: space.md }}>
            <Field label="Why is the payment taken back?" value={reason} onChangeText={setReason} maxLength={300} />
            <Button
              title="Take payment back"
              kind="danger"
              loading={busy}
              disabled={reason.trim().length < 3}
              onPress={() =>
                Alert.alert('Take this payment back?', 'The payslip is cancelled and the person is told.', [
                  { text: 'Cancel', style: 'cancel' },
                  { text: 'Take back', style: 'destructive', onPress: () => void post('reopen', { reason }) },
                ])
              }
            />
          </Card>
        )
      ) : null}
    </View>
  );
}
