import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, View } from 'react-native';

import { Icon } from '@/components/icon';
import { Button, Card, Chip, ErrorBanner, Field, Row, success, Txt, warn } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { aed } from '@/lib/format';
import { deleteOffice, saveOffice, shareCommissionPdf } from '@/lib/office';
import {
  ADMIN_ROLES,
  UAE_VAT_PCT,
  commissionFigures,
  dubaiToday,
  emptyBank,
  isValidIban,
  isValidSwift,
  newId,
  type AgentCommission,
  type CommissionPayment,
  type PaymentMethod,
} from '@/lib/shared/office';
import { space, useTheme } from '@/lib/theme';
import { useApi } from '@/lib/use-api';
import { KeyboardScroll } from '@/components/keyboard-scroll';

const TYPES: AgentCommission['agentType'][] = ['External agent', 'Referral partner', 'Agency', 'In-house advisor'];
const METHODS: PaymentMethod[] = ['Bank transfer', 'Cheque', 'Cash', 'Card', 'Other'];
const STATUSES: AgentCommission['status'][] = ['Pending', 'Partly paid', 'Paid', 'On hold', 'Cancelled'];

function blank(): AgentCommission {
  const now = new Date().toISOString();
  return {
    id: newId('com'),
    agentName: '',
    agentType: 'External agent',
    agentUserId: '',
    agentCompany: '',
    agentPhone: '',
    agentEmail: '',
    agentBank: emptyBank(),
    clientName: '',
    caseRef: '',
    bank: '',
    loanAmount: 0,
    commissionPct: 0.25,
    commissionAmount: 0,
    vatPct: UAE_VAT_PCT,
    currency: 'AED',
    dealDate: dubaiToday(),
    status: 'Pending',
    payments: [],
    notes: '',
    extra: {},
    createdBy: '',
    createdAt: now,
    updatedAt: now,
  };
}

/** One agent commission: details, payments and statement PDF. Editing is for the Owner and Office Admin. */
export default function CommissionScreen() {
  const t = useTheme();
  const { user } = useAuth();
  const admin = !!user && ADMIN_ROLES.has(user.role);
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { data: listData, error, reload } = useApi<{ rows: AgentCommission[] }>('/office/commissions', { areas: ['office', 'finance'] });
  const [c, setC] = useState<AgentCommission | null>(null);
  const [numDrafts, setNumDrafts] = useState<Record<string, string>>({});
  const [pay, setPay] = useState({ amount: '', method: 'Bank transfer' as PaymentMethod, reference: '', date: dubaiToday() });
  const [busy, setBusy] = useState(false);
  const current = c ?? (!listData ? null : id ? listData.rows.find((r) => r.id === id) ?? null : admin ? blank() : null);
  if (!current) {
    return (
      <View style={{ flex: 1, backgroundColor: t.bg, padding: space.xl }}>
        {error ? <ErrorBanner message={error.message} onRetry={reload} /> : null}
        <Txt tone="muted">{listData ? 'Commission not found.' : error ? 'Could not load commission.' : 'Loading…'}</Txt>
      </View>
    );
  }
  const x = current;
  const f = commissionFigures(x);
  const set = <K extends keyof AgentCommission>(k: K, v: AgentCommission[K]) => setC({ ...x, [k]: v });
  const setBank = (k: keyof AgentCommission['agentBank'], v: string) => set('agentBank', { ...x.agentBank, [k]: ['iban', 'swift', 'ifsc'].includes(k) ? v.toUpperCase() : v });
  const num = (v: string) => Number(v.replace(/,/g, '')) || 0;
  const numVal = (k: 'loanAmount' | 'commissionPct' | 'commissionAmount') => (numDrafts[k] !== undefined ? numDrafts[k] : String(x[k]));
  const onNumChange = (k: 'loanAmount' | 'commissionPct' | 'commissionAmount', raw: string) => {
    setNumDrafts((prev) => ({ ...prev, [k]: raw }));
    set(k, num(raw));
  };

  const save = async (rec: AgentCommission) => {
    if (!rec.agentName.trim()) {
      warn();
      return Alert.alert('Add the agent name');
    }
    setBusy(true);
    try {
      setC(await saveOffice<AgentCommission>('commissions', rec));
      setNumDrafts({});
      success();
    } catch (err) {
      warn();
      Alert.alert('Could not save', (err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const addPayment = () => {
    const amount = num(pay.amount);
    if (!(amount > 0)) return warn();
    const p: CommissionPayment = { id: newId('pay'), date: pay.date, amount, method: pay.method, reference: pay.reference, note: '' };
    setPay({ ...pay, amount: '', reference: '' });
    void save({ ...x, payments: [...x.payments, p] });
  };

  // A case commission is worked out in the OS; the Owner approves it and marks it paid.
  const fromCase = x.source === 'case';
  const mayEdit = admin && !fromCase;
  const ro = !mayEdit;
  const decide = async (step: 'approve' | 'pay') => {
    setBusy(true);
    try {
      await api(`/api/commissions/${x.recordId}/${step}`, { method: 'POST', body: {} });
      await reload();
      success();
    } catch (err) {
      warn();
      Alert.alert('Could not save', (err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <KeyboardScroll style={{ flex: 1, backgroundColor: t.bg }} contentContainerStyle={{ padding: space.xl, gap: space.md, paddingBottom: 100 }} keyboardShouldPersistTaps="handled">
      <Card style={{ gap: 4 }}>
        <Txt variant="field">
          {x.status}
        </Txt>
        <Txt variant="title">{aed(f.gross)}</Txt>
        <Txt tone="muted">
          Commission {aed(f.base)} + VAT {aed(f.vat)} · paid {aed(f.paid)} · balance {aed(f.balance)}
        </Txt>
      </Card>
      {fromCase ? <Txt tone="muted">From the mortgage case. {x.approved ? 'Approved, waiting for payment.' : x.status === 'Pending' ? 'Waiting for an Owner to approve.' : ''}</Txt> : null}
      {fromCase && user?.isOwner && x.status === 'Pending' ? (
        <Button
          title={x.approved ? 'Mark paid' : 'Approve'}
          icon="check"
          disabled={busy}
          onPress={() =>
            Alert.alert(x.approved ? 'Mark this commission paid?' : 'Approve this commission?', `${x.agentName} · ${aed(f.gross, false)}`, [
              { text: 'Cancel', style: 'cancel' },
              { text: x.approved ? 'Mark paid' : 'Approve', onPress: () => void decide(x.approved ? 'pay' : 'approve') },
            ])
          }
        />
      ) : null}

      <Txt variant="h2">Agent</Txt>
      <Field label="Agent name" value={x.agentName} onChangeText={(v) => set('agentName', v)} editable={!ro} />
      <Row style={{ gap: space.sm, flexWrap: 'wrap' }}>
        {TYPES.map((k) => (
          <Chip key={k} label={k} selected={x.agentType === k} onPress={ro ? undefined : () => set('agentType', k)} />
        ))}
      </Row>
      <Field label="Company / agency" value={x.agentCompany} onChangeText={(v) => set('agentCompany', v)} editable={!ro} />
      <Field label="Contact number" value={x.agentPhone} onChangeText={(v) => set('agentPhone', v)} keyboardType="phone-pad" editable={!ro} />
      <Field label="Email" value={x.agentEmail} onChangeText={(v) => set('agentEmail', v)} keyboardType="email-address" autoCapitalize="none" editable={!ro} />
      {mayEdit ? <Field label="Staff user id (lets an in-house advisor see this record)" value={x.agentUserId} onChangeText={(v) => set('agentUserId', v)} autoCapitalize="characters" /> : null}

      <Txt variant="h2">Deal</Txt>
      <Field label="Client name" value={x.clientName} onChangeText={(v) => set('clientName', v)} editable={!ro} />
      <Field label="Case / file ref" value={x.caseRef} onChangeText={(v) => set('caseRef', v)} editable={!ro} />
      <Field label="Bank" value={x.bank} onChangeText={(v) => set('bank', v)} editable={!ro} />
      <Field label="Deal date" value={x.dealDate} onChangeText={(v) => set('dealDate', v)} editable={!ro} />
      <Field label="Loan amount (AED)" value={numVal('loanAmount')} onChangeText={(v) => onNumChange('loanAmount', v)} keyboardType="decimal-pad" editable={!ro} />
      <Row style={{ gap: space.md, flexWrap: 'wrap' }}>
        <View style={{ flex: 1, minWidth: 135 }}>
          <Field label="Commission % of loan" value={numVal('commissionPct')} onChangeText={(v) => onNumChange('commissionPct', v)} keyboardType="decimal-pad" editable={!ro} />
        </View>
        <View style={{ flex: 1, minWidth: 135 }}>
          <Field label="Or fixed (excl. VAT)" value={numVal('commissionAmount')} onChangeText={(v) => onNumChange('commissionAmount', v)} keyboardType="decimal-pad" editable={!ro} />
        </View>
      </Row>
      {mayEdit ? (
        <>
          <Row style={{ gap: space.sm }}>
            <Chip label="VAT 5%" selected={x.vatPct === 5} onPress={() => set('vatPct', 5)} />
            <Chip label="No VAT" selected={x.vatPct === 0} onPress={() => set('vatPct', 0)} />
          </Row>
          <Row style={{ gap: space.sm, flexWrap: 'wrap' }}>
            {STATUSES.map((s) => (
              <Chip key={s} label={s} selected={x.status === s} onPress={() => set('status', s)} />
            ))}
          </Row>
        </>
      ) : null}

      <Txt variant="h2">Agent bank account</Txt>
      <Field label="Account name" value={x.agentBank.accountName} onChangeText={(v) => setBank('accountName', v)} editable={!ro} />
      <Field label="Bank" value={x.agentBank.bankName} onChangeText={(v) => setBank('bankName', v)} editable={!ro} />
      <Field label="IBAN" value={x.agentBank.iban} onChangeText={(v) => setBank('iban', v)} autoCapitalize="characters" editable={!ro} error={x.agentBank.iban && !isValidIban(x.agentBank.iban) ? 'IBAN check failed' : undefined} />
      <Field label="SWIFT" value={x.agentBank.swift} onChangeText={(v) => setBank('swift', v)} autoCapitalize="characters" editable={!ro} error={x.agentBank.swift && !isValidSwift(x.agentBank.swift) ? 'SWIFT is 8 or 11 characters' : undefined} />
      <Field label="IFSC (India)" value={x.agentBank.ifsc} onChangeText={(v) => setBank('ifsc', v)} autoCapitalize="characters" editable={!ro} />

      <Txt variant="h2">Payment records</Txt>
      {x.payments.length === 0 ? <Txt tone="muted">No payments recorded yet.</Txt> : null}
      {x.payments.map((p) => (
        <Card key={p.id}>
          <Row style={{ justifyContent: 'space-between', alignItems: 'center' }}>
            <View style={{ flex: 1 }}>
              <Txt variant="bodyStrong">{aed(p.amount)}</Txt>
              <Txt variant="caption" tone="muted">
                {p.date} · {p.method}
                {p.reference ? ` · ${p.reference}` : ''}
              </Txt>
            </View>
            {mayEdit ? (
              <Pressable
                hitSlop={10}
                accessibilityLabel="Remove payment"
                onPress={() =>
                  Alert.alert('Remove this payment?', aed(p.amount), [
                    { text: 'Cancel', style: 'cancel' },
                    { text: 'Remove', style: 'destructive', onPress: () => void save({ ...x, payments: x.payments.filter((y) => y.id !== p.id) }) },
                  ])
                }>
                <Icon name="close" size={16} color={t.danger} />
              </Pressable>
            ) : null}
          </Row>
        </Card>
      ))}
      {mayEdit && x.createdBy ? (
        <Card style={{ gap: space.sm }}>
          <Txt variant="field">
            Record a payment
          </Txt>
          <Row style={{ gap: space.md }}>
            <View style={{ flex: 1 }}>
              <Field label="Amount" value={pay.amount} onChangeText={(v) => setPay({ ...pay, amount: v })} keyboardType="decimal-pad" placeholder={String(Math.max(0, f.balance))} />
            </View>
            <View style={{ flex: 1 }}>
              <Field label="Date" value={pay.date} onChangeText={(v) => setPay({ ...pay, date: v })} />
            </View>
          </Row>
          <Row style={{ gap: space.sm, flexWrap: 'wrap' }}>
            {METHODS.map((m) => (
              <Chip key={m} label={m} selected={pay.method === m} onPress={() => setPay({ ...pay, method: m })} />
            ))}
          </Row>
          <Field label="Reference / cheque no." value={pay.reference} onChangeText={(v) => setPay({ ...pay, reference: v })} />
          <Button title="Add payment" icon="money" kind="secondary" onPress={addPayment} disabled={busy} />
        </Card>
      ) : null}

      <Field label="Notes" value={x.notes} onChangeText={(v) => set('notes', v)} multiline editable={!ro} />

      {mayEdit ? <Button title={busy ? 'Saving…' : 'Save'} icon="check" onPress={() => void save(x)} disabled={busy} /> : null}
      {x.createdBy ? <Button title="Share statement PDF" icon="send" kind="secondary" onPress={() => void shareCommissionPdf(x).catch((e: Error) => Alert.alert('Could not share', e.message))} /> : null}
      {mayEdit && x.createdBy ? (
        <Button
          title="Delete record"
          kind="danger"
          onPress={() =>
            Alert.alert(`Delete the commission record for ${x.agentName}?`, 'This cannot be undone.', [
              { text: 'Cancel', style: 'cancel' },
              {
                text: 'Delete',
                style: 'destructive',
                onPress: async () => {
                  try {
                    await deleteOffice('commissions', x.id);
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
