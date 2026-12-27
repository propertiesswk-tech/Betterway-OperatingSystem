import { useState } from 'react';
import { Alert, Pressable, View } from 'react-native';

import { Choice, Facts, Page, useJob } from '@/components/page';
import { Button, Card, Divider, EmptyState, Field, KpiTile, ListRow, Row, tap, Txt } from '@/components/ui';
import { api } from '@/lib/api';
import { downloadAndShare } from '@/lib/files';
import { dayLabel, todayDubai } from '@/lib/format';
import { type AttendancePolicy, DAY_CODES, DAY_MARKS, type DayCode, type MonthDay, type MonthRow } from '@/lib/shared/attendance-month';
import { radius, space, type Theme, useTheme } from '@/lib/theme';
import { useApi } from '@/lib/use-api';

type Sheet = {
  month: string;
  today: string;
  scope: 'everyone' | 'team' | 'me';
  canEdit: boolean;
  canSetPolicy: boolean;
  seesPay: boolean;
  policy: AttendancePolicy;
  rows: MonthRow[];
  totals: { present: number; late: number; absent: number; paidLeave: number; unpaidLeave: number; hours: number; gross: number; deduction: number; added: number; takenOff: number; net: number };
};
const plain = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const aed = (n: number) => `AED ${plain(n)}`;
const markLabel = (m: string) => (m === 'Remote' ? 'Working from home' : m === 'Field Bank Visit' ? 'Bank or client visit' : m);
const monthLabel = (m: string) => new Date(`${m}-15T00:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
function shiftMonth(m: string, n: number): string {
  const d = new Date(`${m}-15T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.toISOString().slice(0, 7);
}
function colourOf(code: DayCode, t: Theme): string {
  if (code === 'P') return t.success;
  if (code === 'L' || code === 'H' || code === 'W') return t.warning;
  if (code === 'A' || code === 'U') return t.danger;
  if (code === 'F' || code === 'R') return t.info;
  if (code === 'V' || code === 'PH') return t.gold;
  return t.textFaint;
}

/** The month as one letter per day. Staff see their own; a leader their team; HR and the office admin correct days. */
export default function AttendanceSheetScreen() {
  const t = useTheme();
  const now = todayDubai().slice(0, 7);
  const [month, setMonth] = useState(now);
  const [open, setOpen] = useState<number | null>(null);
  const res = useApi<Sheet>(`/attendance/month?month=${month}`, { pollMs: 180_000, areas: ['attendance', 'hr'] });
  const [busy, run] = useJob();
  const d = res.data;
  const row = d ? (d.scope === 'me' ? d.rows[0] : d.rows.find((r) => r.employeeId === open)) : undefined;
  return (
    <Page title={d?.scope === 'me' ? 'My attendance' : 'Attendance sheet'} subtitle={d?.canEdit ? 'Choose a person, then a day, to correct it.' : 'HR and the office admin correct mistakes.'} feed={res}>
      <Row style={{ justifyContent: 'space-between' }}>
        <Button small title="Earlier" kind="secondary" onPress={() => setMonth((m) => shiftMonth(m, -1))} />
        <Txt variant="bodyStrong">{monthLabel(month)}</Txt>
        <Button small title="Later" kind="secondary" disabled={month >= now} onPress={() => setMonth((m) => shiftMonth(m, 1))} />
      </Row>
      {d ? (
        <Row style={{ flexWrap: 'wrap', gap: space.md, alignItems: 'stretch' }}>
          <KpiTile icon="checkCircle" label="Days present" value={String(d.totals.present)} hint={`${d.totals.hours} hours`} tone={t.success} />
          <KpiTile icon="clock" label="Late" value={String(d.totals.late)} tone={t.warning} />
          <KpiTile icon="warning" label="Absent" value={String(d.totals.absent)} hint={`${d.totals.unpaidLeave} unpaid leave`} tone={t.danger} />
          {d.seesPay ? <KpiTile icon="money" label="Taken off for days, AED" value={plain(d.totals.deduction)} hint={`To pay ${aed(d.totals.net)}`} /> : <KpiTile icon="calendar" label="Paid leave" value={String(d.totals.paidLeave)} />}
        </Row>
      ) : null}

      {d && row ? (
        <PersonMonth key={`${row.employeeId}-${month}`} d={d} r={row} reload={res.reload} onBack={d.scope === 'me' ? undefined : () => setOpen(null)} />
      ) : d?.rows.length ? (
        <Card padded={false}>
          {d.rows.map((r, i) => (
            <View key={r.employeeId}>
              {i ? <Divider inset={space.lg} /> : null}
              <ListRow
                title={r.name}
                subtitle={r.noRecord ? 'No check-in at all this month' : `Present ${r.present} · Late ${r.late} · Absent ${r.absent} · Leave ${r.paidLeave + r.unpaidLeave}`}
                right={d.seesPay && r.deduction ? <Txt variant="caption" tone="danger">{`− ${aed(r.deduction)}`}</Txt> : undefined}
                onPress={() => setOpen(r.employeeId)}
              />
            </View>
          ))}
        </Card>
      ) : d ? (
        <EmptyState icon="calendar" title="No staff on the sheet" body="People appear here once HR adds their staff record and links it to their sign-in." />
      ) : null}

      {d ? <Legend /> : null}
      {d?.policy.latesPerDay ? (
        <Txt variant="caption" tone="faint">
          {`Every ${d.policy.latesPerDay} late days cost one day of pay.`}
        </Txt>
      ) : null}
      {d?.rows.length ? (
        <Button title="Send as Excel file" icon="download" kind="secondary" loading={busy} onPress={() => void run(() => downloadAndShare(`/attendance/month?month=${month}&format=csv`, `attendance-${month}.csv`, 'text/csv'), 'Could not make the file')} />
      ) : null}
    </Page>
  );
}

function PersonMonth({ d, r, reload, onBack }: { d: Sheet; r: MonthRow; reload: () => Promise<void>; onBack?: () => void }) {
  const t = useTheme();
  const [date, setDate] = useState('');
  const day = r.days.find((x) => x.date === date);
  // The calendar starts on Monday.
  const lead = r.days[0] ? (new Date(`${r.days[0].date}T12:00:00Z`).getUTCDay() + 6) % 7 : 0;
  return (
    <View style={{ gap: space.lg }}>
      {onBack ? <Button small title="All staff" icon="back" kind="ghost" onPress={onBack} style={{ alignSelf: 'flex-start' }} /> : null}
      <Card style={{ gap: space.md }}>
        <Txt variant="bodyStrong">{r.name}</Txt>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
          {['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'].map((x) => (
            <Txt key={x} variant="caption" tone="faint" style={{ width: `${100 / 7}%`, textAlign: 'center' }}>
              {x}
            </Txt>
          ))}
          {Array.from({ length: lead }, (_, i) => (
            <View key={`empty-${i}`} style={{ width: `${100 / 7}%` }} />
          ))}
          {r.days.map((x) => {
            const c = colourOf(x.code, t);
            const quiet = !x.code || x.code === 'O';
            return (
              <Pressable
                key={x.date}
                accessibilityRole="button"
                accessibilityLabel={`${dayLabel(x.date)}: ${x.code ? DAY_CODES[x.code].label : 'nothing yet'}`}
                accessibilityState={{ selected: x.date === date }}
                onPress={() => {
                  tap();
                  setDate(x.date === date ? '' : x.date);
                }}
                style={{ width: `${100 / 7}%`, padding: 2 }}>
                <View
                  style={{
                    minHeight: 46,
                    alignItems: 'center',
                    justifyContent: 'center',
                    borderRadius: radius.sm,
                    borderWidth: x.date === date ? 2 : 0,
                    borderColor: t.primary,
                    backgroundColor: quiet ? 'transparent' : `${c}22`,
                  }}>
                  <Txt variant="caption" tone="faint" style={{ fontSize: 11 }}>
                    {String(Number(x.date.slice(8)))}
                  </Txt>
                  <Txt variant="caption" style={{ fontWeight: '800', color: quiet ? t.textFaint : c }}>
                    {x.code || '·'}
                  </Txt>
                </View>
              </Pressable>
            );
          })}
        </View>
        {day ? <DayDetail key={day.date} d={d} r={r} day={day} reload={reload} /> : <Txt variant="caption" tone="faint">Choose a day to see its times.</Txt>}
      </Card>
      <Card>
        <Facts
          items={[
            ['Present', r.present],
            ['Late', r.late ? `${r.late} (${r.lateMinutes} min)` : 0],
            ['Half days', r.half],
            ['Absent', r.absent],
            ['Paid leave', r.paidLeave],
            ['Unpaid leave', r.unpaidLeave],
            ['Hours at work', r.hours],
            ...(r.gross ? ([['Salary', aed(r.gross)], ['Taken off for days', r.noRecord && !r.deduction && r.payStatus === 'To check' ? 'Check the days first' : aed(r.deduction)], ...(r.added ? [['Added', aed(r.added)] as const] : []), ...(r.takenOff ? [['Taken off', aed(r.takenOff)] as const] : []), [r.payStatus === 'Paid' ? 'Paid' : 'To pay', aed(r.net)]] as const) : []),
          ]}
        />
      </Card>
    </View>
  );
}

function DayDetail({ d, r, day, reload }: { d: Sheet; r: MonthRow; day: MonthDay; reload: () => Promise<void> }) {
  const [status, setStatus] = useState('');
  const [reason, setReason] = useState('');
  const [busy, run] = useJob();
  const holiday = d.policy.holidays.includes(day.date);
  const mark = (value: string, forEveryone = false) =>
    run(async () => {
      await api('/attendance/month/mark', { body: { date: day.date, employeeId: forEveryone ? null : r.employeeId, status: value, reason } });
      await reload();
    });
  return (
    <View style={{ gap: space.md }}>
      <Txt>
        <Txt variant="bodyStrong">{dayLabel(day.date)}: </Txt>
        {`${day.code ? DAY_CODES[day.code].label : 'nothing yet'}${day.in ? `, in ${day.in}` : ''}${day.out ? `, out ${day.out}` : ''}${day.lateMinutes ? `, ${day.lateMinutes} minutes late` : ''}`}
      </Txt>
      {d.canEdit && day.date <= d.today ? (
        <>
          <Choice label="Change to" options={DAY_MARKS.map((m) => ({ value: m as string, label: markLabel(m) }))} value={status} onChange={setStatus} />
          {status ? (
            <>
              <Field label="Reason" value={reason} onChangeText={setReason} maxLength={300} />
              <Txt variant="caption" tone="faint">{`${r.name} gets a message about the change.`}</Txt>
              <Button title="Save" loading={busy} onPress={() => void mark(status)} />
            </>
          ) : null}
        </>
      ) : null}
      {d.canEdit ? (
        <Button
          small
          kind="ghost"
          title={holiday ? 'Make it a working day again' : 'Make this day a public holiday'}
          onPress={() =>
            Alert.alert(holiday ? 'A normal working day again?' : 'Public holiday for everybody?', holiday ? 'Attendance counts again on this day.' : 'Nobody is marked absent on this day and nothing is deducted.', [
              { text: 'Cancel', style: 'cancel' },
              { text: 'Yes', onPress: () => void mark(holiday ? 'Working day' : 'Public holiday', true) },
            ])
          }
        />
      ) : null}
    </View>
  );
}

function Legend() {
  const [open, setOpen] = useState(false);
  return (
    <View>
      <Button small title={open ? 'Hide what the letters mean' : 'What the letters mean'} kind="ghost" onPress={() => setOpen((x) => !x)} style={{ alignSelf: 'flex-start' }} />
      {open ? (
        <Card>
          <Facts items={Object.entries(DAY_CODES).map(([k, v]) => [`${k}  ${v.label}`, v.costs] as const)} />
        </Card>
      ) : null}
    </View>
  );
}
