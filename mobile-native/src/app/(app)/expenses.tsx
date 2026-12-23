import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, View } from 'react-native';

import { Choice, Page, useJob } from '@/components/page';
import { chooseAndPick, openRecordFile } from '@/components/record-files';
import { Badge, Button, Card, EmptyState, Field, KpiTile, Row, Segmented, Txt } from '@/components/ui';
import { api, uploadReceipt } from '@/lib/api';
import { type Expense, type ExpenseAction, type Expenses, money } from '@/lib/expenses';
import { dayLabel } from '@/lib/format';
import { space, useTheme } from '@/lib/theme';
import { useApi } from '@/lib/use-api';

const ACTION: Record<ExpenseAction, { label: string; kind: 'primary' | 'secondary'; ask?: string }> = {
  approve: { label: 'Approve', kind: 'primary' },
  reject: { label: 'Reject', kind: 'secondary', ask: 'Why is it rejected?' },
  claim: { label: 'Ask to be paid', kind: 'primary' },
  pay: { label: 'Mark as paid', kind: 'primary' },
  cancel: { label: 'Remove', kind: 'secondary' },
  accept: { label: 'Yes, I owe this', kind: 'primary' },
  decline: { label: 'Decline', kind: 'secondary', ask: 'Why do you decline?' },
  received: { label: 'I received the money', kind: 'primary' },
};
const TONE: Record<string, 'warning' | 'neutral' | 'gold' | 'success' | 'info' | 'danger'> = {
  Waiting: 'warning',
  'Payment asked': 'gold',
  Approved: 'success',
  Accepted: 'success',
  Paid: 'info',
  Settled: 'info',
  Rejected: 'danger',
  Declined: 'danger',
};
const needsMe = (i: Expense) => i.actions.some((a) => a !== 'cancel');

/** Money spent for the company and money colleagues owe each other: ask, approve, pay. Same list as the OS. */
export default function ExpensesScreen() {
  const t = useTheme();
  const res = useApi<Expenses>('/expenses', { pollMs: 120_000, areas: ['finance'] });
  const [tab, setTab] = useState<'company' | 'staff'>('company');
  const [who, setWho] = useState<'all' | 'todo' | 'mine'>('all');
  const d = res.data;
  const all = d?.[tab] ?? [];
  const rows = all.filter((i) => (who === 'mine' ? i.mine : who === 'todo' ? needsMe(i) : true));
  const mine = d?.company.filter((i) => i.mine) ?? [];
  const total = (status: string[]) => money(mine.filter((i) => status.includes(i.status)).reduce((n, i) => n + i.amount, 0));
  const waiting = d ? [...d.company, ...d.staff].filter(needsMe).length : 0;
  return (
    <Page title="My expenses" subtitle="Money you spent for the company, and money colleagues owe each other." feed={res}>
      {d ? (
        <>
          <Button title="Add an expense" icon="plus" onPress={() => router.push('/new-expense')} />
          <Row style={{ flexWrap: 'wrap', gap: space.md, alignItems: 'stretch' }}>
            <KpiTile icon="clock" label="Waiting for approval" value={total(['Waiting'])} tone={t.warning} />
            <KpiTile icon="checkCircle" label="Approved, not paid" value={total(['Approved', 'Payment asked'])} tone={t.success} />
            <KpiTile icon="money" label="Paid to you" value={total(['Paid'])} />
            <KpiTile icon="bell" label="For you to answer" value={String(waiting)} tone={waiting ? t.danger : undefined} />
          </Row>
          <Segmented value={tab} onChange={setTab} options={[{ value: 'company', label: 'From the company' }, { value: 'staff', label: 'Between colleagues' }]} />
          <Choice<'all' | 'todo' | 'mine'>
            options={[
              { value: 'all', label: 'All', count: all.length },
              { value: 'todo', label: 'For me to answer', count: all.filter(needsMe).length },
              ...(d.seesOthers && tab === 'company' ? [{ value: 'mine' as const, label: 'Only mine' }] : []),
            ]}
            value={who}
            onChange={setWho}
          />
          {rows.map((i) => (
            <ExpenseCard key={`${i.kind}-${i.id}`} i={i} reload={res.reload} />
          ))}
          {!rows.length ? (
            <EmptyState icon="money" title="Nothing here" body={tab === 'company' ? 'Add what you spent for the company and send it for approval.' : 'Ask a colleague for money they owe you, for example a shared taxi.'} />
          ) : null}
        </>
      ) : null}
    </Page>
  );
}

function ExpenseCard({ i, reload }: { i: Expense; reload: () => Promise<void> }) {
  const [busy, run] = useJob();
  const [asking, setAsking] = useState<ExpenseAction | null>(null);
  const [note, setNote] = useState('');
  const act = (a: ExpenseAction, text = '') =>
    run(async () => {
      await api(`/expenses/${i.kind}/${i.id}/${a}`, { body: { note: text } });
      setAsking(null);
      await reload();
    });
  const press = (a: ExpenseAction) => {
    if (ACTION[a].ask) return setAsking(a);
    if (a === 'cancel')
      return Alert.alert('Remove this expense?', i.description, [
        { text: 'Keep', style: 'cancel' },
        { text: 'Remove', style: 'destructive', onPress: () => void act(a) },
      ]);
    void act(a);
  };
  const addReceipt = async () => {
    const [file] = await chooseAndPick('Receipt');
    if (file) await run(() => uploadReceipt(i.kind, i.id, file).then(reload), 'Receipt not added');
  };
  return (
    <Card style={{ gap: space.sm }}>
      <Row style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <View style={{ flex: 1 }}>
          <Txt variant="bodyStrong">{money(i.amount)}</Txt>
          <Txt>{i.description}</Txt>
        </View>
        <Badge label={i.status} tone={TONE[i.status] ?? 'neutral'} />
      </Row>
      <Txt variant="caption" tone="muted">
        {[dayLabel(i.date), i.category, i.kind === 'staff' ? `${i.from} asks ${i.to}` : i.from, i.no].filter(Boolean).join(' · ')}
      </Txt>
      {i.reply ? <Txt variant="caption">{`Answer: ${i.reply}`}</Txt> : null}
      <Row style={{ flexWrap: 'wrap', gap: space.sm }}>
        {i.receiptFile ? (
          <Button small title="Open receipt" icon="paperclip" kind="ghost" onPress={() => void openRecordFile({ url: `/api/v1/expenses/${i.kind}/${i.id}/receipt`, name: i.receiptFile?.name ?? 'Receipt', mimeType: i.receiptFile?.mime ?? '' }).catch((e: Error) => Alert.alert('Could not open the receipt', e.message))} />
        ) : i.canAddReceipt ? (
          <Button small title="Add receipt" icon="camera" kind="secondary" loading={busy} onPress={() => void addReceipt()} />
        ) : (
          <Txt variant="caption" tone="faint">
            No receipt added
          </Txt>
        )}
        {i.actions.map((a) => (
          <Button key={a} small title={ACTION[a].label} kind={ACTION[a].kind} loading={busy} onPress={() => press(a)} />
        ))}
      </Row>
      {asking ? (
        <View style={{ gap: space.sm }}>
          <Field label={ACTION[asking].ask ?? ''} value={note} onChangeText={setNote} maxLength={500} multiline />
          <Row>
            <Button small title="Cancel" kind="ghost" onPress={() => setAsking(null)} style={{ flex: 1 }} />
            <Button small title={ACTION[asking].label} loading={busy} disabled={note.trim().length < 2} onPress={() => void act(asking, note)} style={{ flex: 1 }} />
          </Row>
        </View>
      ) : null}
    </Card>
  );
}
