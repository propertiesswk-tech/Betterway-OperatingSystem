import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, View } from 'react-native';

import { Icon } from '@/components/icon';
import { Button, Card, Chip, ErrorBanner, Field, Row, success, Txt, warn } from '@/components/ui';
import { deleteOffice, saveOffice, shareInvoicePdf } from '@/lib/office';
import {
  UAE_VAT_PCT,
  dubaiToday,
  emptyBank,
  emptyParty,
  invoiceTotals,
  isValidIban,
  isValidIfsc,
  isValidSwift,
  isValidTrn,
  newId,
  type BankDetails,
  type Invoice,
  type InvoiceKind,
  type InvoiceParty,
  type InvoiceStatus,
} from '@/lib/shared/office';
import { space, useTheme } from '@/lib/theme';
import { useApi } from '@/lib/use-api';
import { KeyboardScroll } from '@/components/keyboard-scroll';

const KINDS: InvoiceKind[] = ['Tax Invoice', 'Proforma Invoice', 'Commission Invoice', 'Credit Note'];
const STATUSES: InvoiceStatus[] = ['Draft', 'Issued', 'Paid', 'Cancelled'];
const CURRENCIES = ['AED', 'USD', 'EUR', 'GBP', 'INR', 'SAR'];

function blank(existing: Invoice[]): Invoice {
  const last = existing[0];
  const today = dubaiToday();
  const dueDubai = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai' }).format(new Date(Date.now() + 30 * 86_400_000));
  return {
    id: newId('inv'),
    kind: 'Tax Invoice',
    number: '',
    issueDate: today,
    supplyDate: today,
    dueDate: dueDubai,
    currency: 'AED',
    status: 'Draft',
    seller: last?.seller ?? { ...emptyParty(), name: 'Betterway Mortgage Broker L.L.C', company: 'Betterway Mortgage Broker L.L.C', address: 'Office 603, B1, Abdulla Ali Hamad Saeed Bu Haleeba Building, Umm Hurair 2, Dubai, UAE' },
    client: emptyParty(),
    payTo: last?.payTo ?? { ...emptyBank(), accountName: 'Betterway Mortgage Broker L.L.C' },
    clientBank: emptyBank(),
    lines: [{ id: newId('ln'), description: 'Mortgage advisory & processing fee', qty: 1, rate: 0, vatPct: UAE_VAT_PCT }],
    notes: '',
    terms: 'Payment due within 30 days by bank transfer. Please quote the invoice number as the payment reference.',
    extra: {},
    createdBy: '',
    createdAt: '',
    updatedAt: '',
  };
}

/** Same invoice as the web OS: UAE VAT, TRN, IBAN / SWIFT / IFSC, client account details; save and share as a letterhead PDF. */
export default function InvoiceEditor() {
  const t = useTheme();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { data: listData, error, reload } = useApi<{ rows: Invoice[] }>('/office/invoices', { areas: ['office', 'finance'] });
  const [inv, setInv] = useState<Invoice | null>(null);
  const [lineDrafts, setLineDrafts] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  // wait for the list so a new invoice starts with the last invoice's seller and bank details
  const list = listData?.rows ?? [];
  const current = inv ?? (!listData ? null : id ? list.find((r) => r.id === id) ?? null : blank(list));
  if (!current) {
    return (
      <View style={{ flex: 1, backgroundColor: t.bg, padding: space.xl }}>
        {error ? <ErrorBanner message={error.message} onRetry={reload} /> : null}
        <Txt tone="muted">{listData ? 'Invoice not found.' : error ? 'Could not load invoice.' : 'Loading…'}</Txt>
      </View>
    );
  }
  const i = current;
  const set = <K extends keyof Invoice>(k: K, v: Invoice[K]) => setInv({ ...i, [k]: v });
  const party = (k: 'client' | 'seller', f: keyof InvoiceParty) => (v: string) => set(k, { ...i[k], [f]: v });
  const bank = (k: 'payTo' | 'clientBank', f: keyof BankDetails) => (v: string) => set(k, { ...i[k], [f]: ['iban', 'swift', 'ifsc'].includes(f) ? v.toUpperCase() : v });
  const tot = invoiceTotals(i.lines);

  const save = async (andShare: boolean) => {
    if (!i.client.name.trim() && !i.client.company.trim()) {
      warn();
      return Alert.alert('Add the client / party name');
    }
    setBusy(true);
    try {
      const rec = await saveOffice<Invoice>('invoices', i);
      setInv(rec);
      setLineDrafts({});
      success();
      if (andShare) await shareInvoicePdf(rec);
    } catch (err) {
      warn();
      Alert.alert('Could not save the invoice', (err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const bankFields = (k: 'payTo' | 'clientBank') => {
    const b = i[k];
    return (
      <>
        <Field label="Account name" value={b.accountName} onChangeText={bank(k, 'accountName')} />
        <Field label="Bank" value={b.bankName} onChangeText={bank(k, 'bankName')} />
        <Field label="Account number" value={b.accountNumber} onChangeText={bank(k, 'accountNumber')} />
        <Field label="IBAN" value={b.iban} onChangeText={bank(k, 'iban')} autoCapitalize="characters" error={b.iban && !isValidIban(b.iban) ? 'IBAN check failed (UAE: AE + 21 digits)' : undefined} />
        <Field label="SWIFT / BIC" value={b.swift} onChangeText={bank(k, 'swift')} autoCapitalize="characters" error={b.swift && !isValidSwift(b.swift) ? 'SWIFT is 8 or 11 characters' : undefined} />
        <Field label="IFSC (India)" value={b.ifsc} onChangeText={bank(k, 'ifsc')} autoCapitalize="characters" error={b.ifsc && !isValidIfsc(b.ifsc) ? 'IFSC is 11 characters, 5th is 0' : undefined} />
      </>
    );
  };

  return (
    <KeyboardScroll style={{ flex: 1, backgroundColor: t.bg }} contentContainerStyle={{ padding: space.xl, gap: space.md, paddingBottom: 100 }} keyboardShouldPersistTaps="handled">
      <Row style={{ gap: space.sm, flexWrap: 'wrap' }}>
        {KINDS.map((k) => (
          <Chip key={k} label={k} selected={i.kind === k} onPress={() => set('kind', k)} />
        ))}
      </Row>
      <Row style={{ gap: space.md, flexWrap: 'wrap' }}>
        <View style={{ flex: 1, minWidth: 135 }}>
          <Field label="Invoice no." value={i.number} placeholder="Given when saved" editable={false} />
        </View>
        <View style={{ flex: 1, minWidth: 135 }}>
          <Field label="Date" value={i.issueDate} onChangeText={(v) => set('issueDate', v)} />
        </View>
      </Row>
      <Row style={{ gap: space.md, flexWrap: 'wrap' }}>
        <View style={{ flex: 1, minWidth: 135 }}>
          <Field label="Due date" value={i.dueDate} onChangeText={(v) => set('dueDate', v)} />
        </View>
        <View style={{ flex: 1, minWidth: 135 }}>
          <Field label="Currency" value={i.currency} onChangeText={(v) => set('currency', v.toUpperCase().slice(0, 3))} placeholder={CURRENCIES.join(' / ')} />
        </View>
      </Row>
      <Row style={{ gap: space.sm, flexWrap: 'wrap' }}>
        {STATUSES.map((s) => (
          <Chip key={s} label={s} selected={i.status === s} onPress={() => set('status', s)} />
        ))}
      </Row>

      <Txt variant="h2">Bill to (client / party)</Txt>
      <Field label="Person / party name" value={i.client.name} onChangeText={party('client', 'name')} />
      <Field label="Company" value={i.client.company} onChangeText={party('client', 'company')} />
      <Field label="TRN (15 digits)" value={i.client.trn} onChangeText={party('client', 'trn')} keyboardType="number-pad" error={i.client.trn && !isValidTrn(i.client.trn) ? 'TRN should be 15 digits' : undefined} />
      <Field label="Concerned person" value={i.client.contactPerson} onChangeText={party('client', 'contactPerson')} />
      <Field label="Contact number" value={i.client.phone} onChangeText={party('client', 'phone')} keyboardType="phone-pad" />
      <Field label="Email" value={i.client.email} onChangeText={party('client', 'email')} keyboardType="email-address" autoCapitalize="none" />
      <Field label="Address" value={i.client.address} onChangeText={party('client', 'address')} multiline />

      <Row style={{ justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: space.sm }}>
        <Txt variant="h2">Line items</Txt>
        <Button title="Add row" icon="plus" small kind="secondary" onPress={() => set('lines', [...i.lines, { id: newId('ln'), description: '', qty: 1, rate: 0, vatPct: UAE_VAT_PCT }])} />
      </Row>
      {i.lines.map((l, idx) => {
        const upd = (patch: Partial<typeof l>) => set('lines', i.lines.map((x) => (x.id === l.id ? { ...x, ...patch } : x)));
        const qKey = `${l.id}:qty`;
        const rKey = `${l.id}:rate`;
        return (
          <Card key={l.id} style={{ gap: space.sm }}>
            <Row style={{ justifyContent: 'space-between' }}>
              <Txt variant="label" tone="muted">
                Row {idx + 1}
              </Txt>
              <Pressable onPress={() => set('lines', i.lines.filter((x) => x.id !== l.id))} accessibilityLabel="Remove row" hitSlop={10}>
                <Icon name="close" size={16} color={t.danger} />
              </Pressable>
            </Row>
            <Field label="Description" value={l.description} onChangeText={(v) => upd({ description: v })} />
            <Row style={{ gap: space.md, flexWrap: 'wrap' }}>
              <View style={{ flex: 1, minWidth: 96 }}>
                <Field
                  label="Qty"
                  value={lineDrafts[qKey] !== undefined ? lineDrafts[qKey] : String(l.qty)}
                  onChangeText={(v) => {
                    setLineDrafts((p) => ({ ...p, [qKey]: v }));
                    upd({ qty: Number(v.replace(/,/g, '')) || 0 });
                  }}
                  keyboardType="decimal-pad"
                />
              </View>
              <View style={{ flex: 2, minWidth: 140 }}>
                <Field
                  label="Rate (excl. VAT)"
                  value={lineDrafts[rKey] !== undefined ? lineDrafts[rKey] : String(l.rate)}
                  onChangeText={(v) => {
                    setLineDrafts((p) => ({ ...p, [rKey]: v }));
                    upd({ rate: Number(v.replace(/,/g, '')) || 0 });
                  }}
                  keyboardType="decimal-pad"
                />
              </View>
            </Row>
            <Row style={{ gap: space.sm, flexWrap: 'wrap' }}>
              <Chip label="VAT 5%" selected={l.vatPct === 5} onPress={() => upd({ vatPct: 5 })} />
              <Chip label="0% / exempt" selected={l.vatPct === 0} onPress={() => upd({ vatPct: 0 })} />
            </Row>
          </Card>
        );
      })}
      <Card style={{ gap: 4 }}>
        <Row style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }}>
          <Txt>Subtotal</Txt>
          <Txt variant="bodyStrong">{i.currency} {tot.subtotal.toFixed(2)}</Txt>
        </Row>
        <Row style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }}>
          <Txt>VAT</Txt>
          <Txt variant="bodyStrong">{i.currency} {tot.vat.toFixed(2)}</Txt>
        </Row>
        <Row style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }}>
          <Txt variant="h2">Total</Txt>
          <Txt variant="h2">{i.currency} {tot.total.toFixed(2)}</Txt>
        </Row>
      </Card>

      <Txt variant="h2">Pay to (our account)</Txt>
      {bankFields('payTo')}
      <Txt variant="h2">Client / party account</Txt>
      {bankFields('clientBank')}

      <Field label="Notes" value={i.notes} onChangeText={(v) => set('notes', v)} multiline />
      <Field label="Payment terms" value={i.terms} onChangeText={(v) => set('terms', v)} multiline />

      <Button title={busy ? 'Saving…' : 'Save & share PDF'} icon="send" onPress={() => void save(true)} disabled={busy} />
      <Button title="Save" kind="secondary" onPress={() => void save(false)} disabled={busy} />
      {id ? (
        <Button
          title="Delete invoice"
          kind="danger"
          onPress={() =>
            Alert.alert(`Delete invoice ${i.number}?`, 'This cannot be undone.', [
              { text: 'Cancel', style: 'cancel' },
              {
                text: 'Delete',
                style: 'destructive',
                onPress: async () => {
                  try {
                    const res = await deleteOffice('invoices', i.id);
                    if (res.pending_owner_approval) Alert.alert('Sent to the Owner', 'It is removed once an Owner approves.');
                    router.back();
                  } catch (err) {
                    Alert.alert('Could not delete', (err as Error).message);
                  }
                },
              },
            ])
          }
        />
      ) : null}
    </KeyboardScroll>
  );
}
