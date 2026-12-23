import { router } from 'expo-router';
import { useState } from 'react';
import { Alert } from 'react-native';

import { DayPicker } from '@/components/day-picker';
import { Choice, Page, useJob } from '@/components/page';
import { chooseAndPick } from '@/components/record-files';
import { Button, Field, Segmented, Txt } from '@/components/ui';
import { api, type PickedMobileFile, uploadReceipt } from '@/lib/api';
import type { Expenses } from '@/lib/expenses';
import { todayDubai } from '@/lib/format';
import { EXPENSE_CATEGORIES } from '@/lib/shared/expenses';
import { useApi } from '@/lib/use-api';

export default function NewExpense() {
  const people = useApi<Expenses>('/expenses').data?.people ?? [];
  const today = todayDubai();
  const [payer, setPayer] = useState<'company' | 'colleague'>('company');
  const [who, setWho] = useState('');
  const [date, setDate] = useState(today);
  const [category, setCategory] = useState<(typeof EXPENSE_CATEGORIES)[number]>(EXPENSE_CATEGORIES[0]);
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const [file, setFile] = useState<PickedMobileFile | null>(null);
  const [busy, run] = useJob();
  const value = Number(amount.replace(/,/g, ''));

  const send = () =>
    run(async () => {
      const r = await api<{ kind: 'company' | 'staff'; id: number }>('/expenses', {
        body: { date, category, description, amount: value, claimFrom: payer === 'colleague' ? Number(who) : null },
      });
      // The expense is saved either way; a receipt that fails can be added again from the list.
      if (file) await uploadReceipt(r.kind, r.id, file).catch((e: Error) => Alert.alert('Saved, but the receipt was not added', e.message));
      router.back();
    }, 'Not sent');

  return (
    <Page title="Add an expense" subtitle="The person who answers it gets a notification at once.">
      <Txt variant="field">Who pays you back?</Txt>
      <Segmented value={payer} onChange={setPayer} options={[{ value: 'company', label: 'The company' }, { value: 'colleague', label: 'A colleague' }]} />
      {payer === 'colleague' ? <Choice label="Which colleague?" options={people.map((p) => ({ value: String(p.id), label: p.name }))} value={who} onChange={setWho} /> : null}
      <Field label="Amount (AED)" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" />
      <Choice label="What for?" options={EXPENSE_CATEGORIES.map((c) => ({ value: c, label: c }))} value={category} onChange={setCategory} />
      <Field label="Details" value={description} onChangeText={setDescription} placeholder="Taxi to the bank for a client signing" multiline maxLength={500} />
      <DayPicker label="Date" value={date} max={today} onChange={setDate} />
      <Button title={file ? `Receipt: ${file.name}` : 'Add a photo of the receipt'} icon="camera" kind="secondary" onPress={() => void chooseAndPick('Receipt').then((f) => f[0] && setFile(f[0]))} />
      <Button
        title={payer === 'company' ? 'Send for approval' : 'Ask for the money'}
        icon="send"
        loading={busy}
        disabled={!(value > 0) || description.trim().length < 2 || (payer === 'colleague' && !who)}
        onPress={() => void send()}
      />
      <Button title="Close" kind="ghost" onPress={() => router.back()} />
    </Page>
  );
}
