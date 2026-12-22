import { useState } from 'react';
import { Alert, RefreshControl, Switch, View } from 'react-native';

import { Choice, NumField, Pair } from '@/components/desk/fields';
import { PreviewStudio } from '@/components/desk/preview-studio';
import { KeyboardScroll } from '@/components/keyboard-scroll';
import { Badge, Button, Card, Chip, Divider, EmptyState, ErrorBanner, Field, ListRow, Row, Segmented, Skeleton, success, Txt, warn } from '@/components/ui';
import { api } from '@/lib/api';
import { dubaiToday, HR_AREAS, monthRange, type HrDocumentRow, type IssuedDocument, type MyHrDesk, type SlipLine, type StaffPay } from '@/lib/hr';
import { aed, commissionSlipTotals, isIsoDate, longDate, monthlySalaryAed, type HrDocument } from '@/lib/shared/hr-desk';
import { space, useTheme } from '@/lib/theme';
import { useApi } from '@/lib/use-api';

type Issue = (body: object) => Promise<void>;

function StaffPicker({ staff, value, onPick }: { staff: StaffPay[]; value: number | null; onPick: (s: StaffPay | null) => void }) {
  const chosen = staff.find((s) => s.id === value);
  const [q, setQ] = useState('');
  if (chosen) {
    return (
      <Card style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
        <View style={{ flex: 1 }}>
          <Txt variant="bodyStrong">{chosen.name}</Txt>
          <Txt variant="caption" tone="muted">
            {chosen.designation}
          </Txt>
        </View>
        <Button small kind="secondary" title="Change" onPress={() => onPick(null)} />
      </Card>
    );
  }
  const found = staff.filter((s) => s.name.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <View style={{ gap: space.sm }}>
      <Field label="Staff member" placeholder="Search by name" value={q} onChangeText={setQ} />
      <Card padded={false}>
        {found.length === 0 ? <EmptyState icon="team" title="Nobody found" /> : null}
        {found.map((s, i) => (
          <View key={s.id}>
            {i ? <Divider inset={space.lg} /> : null}
            <ListRow title={s.name} subtitle={s.designation} onPress={() => onPick(s)} />
          </View>
        ))}
      </Card>
    </View>
  );
}

const DETAILS = [
  ['designation', 'Designation'],
  ['joinDate', 'Date of joining (YYYY-MM-DD)'],
  ['nationality', 'Nationality'],
  ['passportNo', 'Passport number'],
  ['emiratesId', 'Emirates ID'],
  ['bankName', 'Salary bank'],
  ['iban', 'Salary IBAN'],
  ['addressedTo', 'Addressed to (empty: To whom it may concern)'],
  ['purpose', 'Purpose'],
] as const;
type Details = Record<(typeof DETAILS)[number][0], string>;
const PAY = [
  ['basicAed', 'Basic salary'],
  ['housingAed', 'Housing'],
  ['transportAed', 'Transport'],
  ['otherAed', 'Other'],
] as const;
type Pay = Record<(typeof PAY)[number][0], string>;

function CertificateForm({ person, issue }: { person: StaffPay; issue: Issue }) {
  const [details, setDetails] = useState<Details>({ ...person, addressedTo: '', purpose: '' });
  const [pay, setPay] = useState<Pay>(() => Object.fromEntries(PAY.map(([k]) => [k, person[k] ? String(person[k]) : ''])) as Pay);
  const [saveToFile, setSaveToFile] = useState(false);
  const [busy, setBusy] = useState(false);
  const amounts = Object.fromEntries(PAY.map(([k]) => [k, Number(pay[k]) || 0])) as Record<(typeof PAY)[number][0], number>;
  const badDate = details.joinDate !== '' && !isIsoDate(details.joinDate);
  return (
    <>
      <Pair>
        {PAY.map(([k, label]) => (
          <NumField key={k} money label={`${label} (AED per month)`} value={pay[k]} onChange={(v) => setPay({ ...pay, [k]: v })} />
        ))}
      </Pair>
      <Txt variant="bodyStrong">Total monthly salary: {aed(monthlySalaryAed(amounts))}</Txt>
      {DETAILS.map(([k, label]) => (
        <Field key={k} label={label} value={details[k]} maxLength={160} onChangeText={(v) => setDetails({ ...details, [k]: v })} error={k === 'joinDate' && badDate ? 'Write the date like 2025-03-01' : undefined} />
      ))}
      <Txt variant="caption" tone="muted">
        Lines left empty do not appear on the certificate.
      </Txt>
      <Row>
        <Txt style={{ flex: 1 }}>Also save these details on the staff file</Txt>
        <Switch accessibilityLabel="Save on the staff file" value={saveToFile} onValueChange={setSaveToFile} trackColor={{ false: '#C9CFCC', true: '#0E6954' }} thumbColor="#ffffff" />
      </Row>
      <Button
        title="Create certificate"
        icon="doc"
        loading={busy}
        disabled={!(amounts.basicAed > 0) || badDate}
        onPress={() => {
          setBusy(true);
          void issue({ kind: 'Salary certificate', employeeId: person.id, ...details, ...amounts, saveToFile }).finally(() => setBusy(false));
        }}
      />
    </>
  );
}

function SlipForm({ person, issue }: { person: StaffPay; issue: Issue }) {
  const t = useTheme();
  const [period, setPeriod] = useState(() => monthRange(dubaiToday(), 0));
  const [skipped, setSkipped] = useState<string[]>([]);
  const [extras, setExtras] = useState<{ label: string; kind: 'add' | 'deduct'; amount: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const valid = isIsoDate(period.from) && isIsoDate(period.to) && period.to >= period.from;
  const { data, error, reload } = useApi<{ lines: SlipLine[] }>(valid ? `/api/hr-desk/commissions?employeeId=${person.id}&from=${period.from}&to=${period.to}` : null);
  const chosen = (data?.lines ?? []).filter((l) => !skipped.includes(l.key));
  const adjustments = extras
    .map((x) => ({ label: x.label.trim(), amountAed: (x.kind === 'add' ? 1 : -1) * (Number(x.amount) || 0) }))
    .filter((x) => x.label && x.amountAed);
  const totals = commissionSlipTotals({ lines: chosen, adjustments });
  return (
    <>
      <Row style={{ gap: space.sm, flexWrap: 'wrap' }}>
        {['This month', 'Last month'].map((label, back) => {
          const r = monthRange(dubaiToday(), back);
          return <Chip key={label} label={label} selected={r.from === period.from && r.to === period.to} onPress={() => setPeriod(r)} />;
        })}
      </Row>
      <Pair>
        <View style={{ flex: 1, minWidth: 130 }}>
          <Field label="From (YYYY-MM-DD)" value={period.from} onChangeText={(from) => setPeriod({ ...period, from })} />
        </View>
        <View style={{ flex: 1, minWidth: 130 }}>
          <Field label="To (YYYY-MM-DD)" value={period.to} onChangeText={(to) => setPeriod({ ...period, to })} />
        </View>
      </Pair>
      {error ? <ErrorBanner message={error.message} onRetry={reload} /> : null}
      {valid && !data && !error ? <Skeleton height={90} /> : null}
      {data ? (
        <Card padded={false}>
          {data.lines.length === 0 ? <EmptyState icon="money" title="No commission records in this period" body="Choose other dates, or add an amount below." /> : null}
          {data.lines.map((l, i) => (
            <View key={l.key}>
              {i ? <Divider inset={space.lg} /> : null}
              <ListRow
                title={`${l.reference} · ${aed(l.amountAed)}`}
                subtitle={[l.description, longDate(l.date), l.status].filter(Boolean).join(' · ')}
                right={<Badge label={skipped.includes(l.key) ? 'Left out' : 'Included'} tone={skipped.includes(l.key) ? 'neutral' : 'success'} />}
                onPress={() => setSkipped(skipped.includes(l.key) ? skipped.filter((k) => k !== l.key) : [...skipped, l.key])}
              />
            </View>
          ))}
        </Card>
      ) : null}
      {extras.map((x, i) => {
        const change = (patch: Partial<typeof x>) => setExtras(extras.map((e, ei) => (ei === i ? { ...e, ...patch } : e)));
        return (
          <Card key={i} style={{ gap: space.md }}>
            <Field label="Description" value={x.label} maxLength={120} onChangeText={(label) => change({ label })} />
            <Choice label="Type" value={x.kind} options={[{ value: 'add', label: 'Add' }, { value: 'deduct', label: 'Deduct' }]} onChange={(kind) => change({ kind })} />
            <NumField money label="Amount (AED)" value={x.amount} onChange={(amount) => change({ amount })} />
            <Button small kind="ghost" title="Remove" color={t.danger} onPress={() => setExtras(extras.filter((_, ei) => ei !== i))} />
          </Card>
        );
      })}
      <Button small kind="secondary" icon="plus" title="Add a bonus or deduction" onPress={() => setExtras([...extras, { label: '', kind: 'add', amount: '' }])} />
      <Txt variant="bodyStrong">Net commission: {aed(totals.net)}</Txt>
      <Button
        title="Create slip"
        icon="doc"
        loading={busy}
        disabled={!data || (!chosen.length && !adjustments.length)}
        onPress={() => {
          setBusy(true);
          void issue({ kind: 'Commission slip', employeeId: person.id, ...period, lineKeys: chosen.map((l) => l.key), adjustments }).finally(() => setBusy(false));
        }}
      />
    </>
  );
}

/** Salary certificates and commission slips: HR, Office Admin and Owners issue them; everyone opens their own. */
export default function HrDocuments() {
  const t = useTheme();
  const [tab, setTab] = useState<'list' | 'certificate' | 'slip'>('list');
  const [person, setPerson] = useState<StaffPay | null>(null);
  const [open, setOpen] = useState<HrDocument | null>(null);
  const me = useApi<MyHrDesk>('/api/hr-desk/me', { areas: HR_AREAS });
  const canIssue = !!me.data?.canIssueDocuments;
  const staff = useApi<{ staff: StaffPay[] }>(canIssue ? '/api/hr-desk/staff' : null, { areas: HR_AREAS });
  const all = useApi<{ documents: HrDocumentRow[] }>(canIssue ? '/api/hr-desk/documents' : null, { areas: HR_AREAS });
  const rows = canIssue ? all.data?.documents : me.data?.documents;
  const error = me.error ?? (canIssue ? staff.error ?? all.error : null);

  const issue: Issue = async (body) => {
    try {
      const r = await api<IssuedDocument>('/api/hr-desk/documents', { body });
      success();
      setOpen(r.document);
      setTab('list');
      setPerson(null);
      void all.refresh();
      void staff.refresh();
    } catch (err) {
      warn();
      Alert.alert('Not created', (err as Error).message);
    }
  };
  const view = async (d: HrDocumentRow) => {
    try {
      setOpen((await api<{ document: HrDocument }>(canIssue ? `/api/hr-desk/documents/${d.id}` : `/api/hr-desk/me/documents/${d.id}`)).document);
    } catch (err) {
      Alert.alert('Could not open it', (err as Error).message);
    }
  };

  return (
    <>
      <KeyboardScroll
        style={{ flex: 1, backgroundColor: t.bg }}
        contentContainerStyle={{ padding: space.xl, gap: space.lg, paddingBottom: 80 }}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={me.refreshing || all.refreshing} onRefresh={() => void Promise.all([me.refresh(), all.refresh()])} tintColor={t.primary} />}>
        {error && !rows ? <ErrorBanner message={error.message} onRetry={me.reload} /> : null}
        {canIssue ? (
          <Segmented
            value={tab}
            onChange={setTab}
            options={[
              { value: 'list', label: 'Issued' },
              { value: 'certificate', label: 'Certificate' },
              { value: 'slip', label: 'Slip' },
            ]}
          />
        ) : null}
        {tab === 'list' ? (
          <Card padded={false}>
            {!rows && !error ? <Skeleton height={160} /> : null}
            {rows?.length === 0 ? <EmptyState icon="doc" title="No documents yet" body={canIssue ? 'Create a certificate or a slip first.' : 'Salary certificates and commission slips from HR appear here.'} /> : null}
            {rows?.map((d, i) => (
              <View key={d.id}>
                {i ? <Divider inset={space.lg} /> : null}
                <ListRow
                  title={`${d.kind}${canIssue ? ` · ${d.employeeName}` : ''}`}
                  subtitle={`${d.docNo} · ${longDate(d.issueDate)} · ${aed(d.amountAed)}`}
                  right={d.status === 'Cancelled' ? <Badge label="Cancelled" tone="danger" /> : undefined}
                  onPress={() => void view(d)}
                />
              </View>
            ))}
          </Card>
        ) : !staff.data ? (
          <Skeleton height={200} />
        ) : (
          <>
            <StaffPicker staff={staff.data.staff} value={person?.id ?? null} onPick={setPerson} />
            {person ? tab === 'certificate' ? <CertificateForm key={person.id} person={person} issue={issue} /> : <SlipForm key={person.id} person={person} issue={issue} /> : null}
          </>
        )}
      </KeyboardScroll>
      {open ? <PreviewStudio source={open} onClose={() => setOpen(null)} /> : null}
    </>
  );
}
