import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Alert, Linking, Pressable, RefreshControl, ScrollView, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { KeyboardScroll } from '@/components/keyboard-scroll';
import { Badge, Button, Card, Chip, EmptyState, ErrorBanner, Field, Row, SectionHeader, Skeleton, success, Txt, warn } from '@/components/ui';
import { api } from '@/lib/api';
import { callNumber } from '@/lib/contact';
import { aed, dayLabel, timeAgo, todayDubai } from '@/lib/format';
import { UAE_BANKS } from '@/lib/shared/banks';
import { BANK_STATUSES, bankStatusTone, CLOSED_BANK_STATUSES as CLOSED } from '@/lib/staff-day';
import { stageOf } from '@/lib/stages';
import { radius, space, useTheme } from '@/lib/theme';
import { useApi } from '@/lib/use-api';

type CaseBase = {
  caseId: string;
  refId: string;
  clientName: string;
  pipelineStage: string;
  createdByName: string;
  coordinatorName: string;
  loanAed: number;
  propertyValueAed: number;
};
type BankLogin = CaseBase & {
  id: string;
  bankName: string;
  status: string;
  bankPortalRef: string;
  appliedAt: string | null;
  rmName: string;
  rmPhone: string;
  rmEmail: string;
  folAmountAed: number | null;
  folDate: string | null;
  notes: string;
  updatedAt: string | null;
  history: { at: string | null; by: string; event: string; toStatus: string }[];
};
type BankLogins = { logins: BankLogin[]; withoutBank: (CaseBase & { createdDateDubai: string })[]; byStatus: Record<string, number>; casesVisible: number };

/** Every bank submission on the cases this person may see: status, bank reference, RM, offer letter and history. */
export default function BankLoginsScreen() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const res = useApi<BankLogins>('/bank-logins', { pollMs: 120_000, areas: ['cases'] });
  const d = res.data;
  const [filter, setFilter] = useState<string>('active');
  const [q, setQ] = useState('');

  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (d?.logins ?? []).filter(
      (l) =>
        (filter === 'all' || (filter === 'active' ? !CLOSED.has(l.status) : l.status === filter)) &&
        (!needle || `${l.clientName} ${l.refId} ${l.bankName} ${l.bankPortalRef} ${l.rmName}`.toLowerCase().includes(needle)),
    );
  }, [d, filter, q]);

  return (
    <KeyboardScroll
      style={{ flex: 1, backgroundColor: t.bg }}
      contentContainerStyle={{ padding: space.xl, paddingBottom: Math.max(insets.bottom, space.xl) + space.xxl, gap: space.lg }}
      keyboardShouldPersistTaps="handled"
      refreshControl={<RefreshControl refreshing={res.refreshing} onRefresh={res.refresh} tintColor={t.primary} />}>
      <View>
        <Txt variant="title">Bank logins</Txt>
        <Txt variant="caption" tone="muted">
          {d ? `${d.logins.length} bank submission${d.logins.length === 1 ? '' : 's'} across ${d.casesVisible} case${d.casesVisible === 1 ? '' : 's'}` : 'Applications submitted to banks'}
        </Txt>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm }}>
        <Chip label="Active" count={d ? d.logins.filter((l) => !CLOSED.has(l.status)).length : undefined} selected={filter === 'active'} onPress={() => setFilter('active')} />
        <Chip label="All" count={d?.logins.length} selected={filter === 'all'} onPress={() => setFilter('all')} />
        {BANK_STATUSES.filter((s) => d?.byStatus[s]).map((s) => (
          <Chip key={s} label={s} count={d?.byStatus[s]} selected={filter === s} onPress={() => setFilter(s)} />
        ))}
      </ScrollView>
      <TextInput
        value={q}
        onChangeText={setQ}
        placeholder="Search client, reference, bank, RM…"
        placeholderTextColor={t.textFaint}
        autoCorrect={false}
        style={{ backgroundColor: t.surfaceAlt, color: t.text, borderRadius: radius.md, paddingHorizontal: 14, paddingVertical: 10 }}
      />
      {res.error ? <ErrorBanner message={res.error.message} onRetry={res.reload} /> : null}
      {!d ? (
        <Skeleton height={220} />
      ) : list.length === 0 ? (
        <EmptyState icon="bank" title="No bank logins here" body={filter === 'active' ? 'No live bank submissions.' : undefined} />
      ) : (
        list.map((l) => <LoginCard key={l.id} login={l} onSaved={res.reload} />)
      )}

      {d && d.withoutBank.length ? (
        <>
          <SectionHeader title={`Cases not yet sent to a bank · ${d.withoutBank.length}`} />
          {d.withoutBank.map((c) => (
            <NoBankCard key={c.caseId} item={c} onSaved={res.reload} />
          ))}
        </>
      ) : null}
    </KeyboardScroll>
  );
}

function LoginCard({ login: l, onSaved }: { login: BankLogin; onSaved: () => void }) {
  const t = useTheme();
  const [edit, setEdit] = useState(false);
  const [history, setHistory] = useState(false);
  const facts: [string, string][] = [
    ['Client', `${l.clientName} · ${l.refId}`],
    ['Stage', stageOf(l.pipelineStage)?.label ?? l.pipelineStage],
    ['Loan', l.loanAed ? aed(l.loanAed, false) : '—'],
    ...(l.propertyValueAed ? ([['Property value', aed(l.propertyValueAed, false)]] as [string, string][]) : []),
    ['Bank reference', l.bankPortalRef || '—'],
    ['Submitted', l.appliedAt ? dayLabel(l.appliedAt.slice(0, 10)) : '—'],
    ['Bank RM', [l.rmName, l.rmPhone, l.rmEmail].filter(Boolean).join(' · ') || '—'],
    ...(l.folAmountAed || l.folDate ? ([['Offer letter (FOL)', [l.folAmountAed ? aed(l.folAmountAed, false) : '', l.folDate ? dayLabel(l.folDate.slice(0, 10)) : ''].filter(Boolean).join(' · ')]] as [string, string][]) : []),
    ['Case by', [l.createdByName, l.coordinatorName ? `coordinator ${l.coordinatorName}` : ''].filter(Boolean).join(' · ')],
  ];
  return (
    <Card>
      <Row style={{ justifyContent: 'space-between', gap: space.sm }}>
        <Txt variant="bodyStrong" style={{ flex: 1 }}>
          {l.bankName}
        </Txt>
        <Badge label={l.status} tone={bankStatusTone(l.status)} />
      </Row>
      <View style={{ marginTop: space.sm, gap: 4 }}>
        {facts.map(([k, v]) => (
          <Row key={k} style={{ gap: space.md, alignItems: 'flex-start' }}>
            <Txt variant="caption" tone="faint" style={{ width: 108 }}>
              {k}
            </Txt>
            <Txt variant="caption" style={{ flex: 1 }}>
              {v}
            </Txt>
          </Row>
        ))}
        {l.notes ? (
          <Txt variant="caption" tone="muted">
            {l.notes}
          </Txt>
        ) : null}
        {l.updatedAt ? (
          <Txt variant="caption" tone="faint">
            Updated {timeAgo(l.updatedAt)}
          </Txt>
        ) : null}
      </View>
      <Row style={{ gap: space.sm, marginTop: space.sm, flexWrap: 'wrap' }}>
        <Button small title={edit ? 'Close' : 'Update'} icon={edit ? 'close' : 'bank'} onPress={() => setEdit((v) => !v)} />
        <Button small kind="secondary" title="Case file" icon="doc" onPress={() => router.push({ pathname: '/case-file/[id]', params: { id: l.caseId } })} />
        {l.rmPhone ? <Button small kind="secondary" icon="call" title="Call RM" onPress={() => void callNumber(l.rmPhone, l.rmName)} /> : null}
        {l.history.length ? (
          <Pressable onPress={() => setHistory((v) => !v)} hitSlop={8} style={{ justifyContent: 'center' }}>
            <Txt variant="caption" tone="primary" style={{ fontWeight: '700' }}>
              {history ? 'Hide history' : `History (${l.history.length})`}
            </Txt>
          </Pressable>
        ) : null}
      </Row>
      {history ? (
        <View style={{ marginTop: space.sm, gap: 6 }}>
          {l.history.map((h, i) => (
            <View key={`${h.at}-${i}`} style={{ paddingLeft: space.sm, borderLeftWidth: 2, borderColor: t.border }}>
              <Txt variant="caption" style={{ fontWeight: '700' }}>
                {h.toStatus || h.event}
              </Txt>
              <Txt variant="caption" tone="faint">
                {[h.at ? timeAgo(h.at) : '', h.by, h.toStatus && h.event ? h.event : ''].filter(Boolean).join(' · ')}
              </Txt>
            </View>
          ))}
        </View>
      ) : null}
      {edit ? (
        <BankLoginEditor
          caseId={l.caseId}
          bankName={l.bankName}
          initial={l}
          onSaved={() => {
            setEdit(false);
            onSaved();
          }}
        />
      ) : null}
    </Card>
  );
}

function NoBankCard({ item, onSaved }: { item: CaseBase & { createdDateDubai: string }; onSaved: () => void }) {
  const [add, setAdd] = useState(false);
  return (
    <Card>
      <Row style={{ justifyContent: 'space-between', gap: space.sm }}>
        <View style={{ flex: 1 }}>
          <Txt variant="bodyStrong">{item.clientName}</Txt>
          <Txt variant="caption" tone="faint">
            {item.refId} · {stageOf(item.pipelineStage)?.shortLabel ?? item.pipelineStage}
            {item.loanAed ? ` · ${aed(item.loanAed)}` : ''}
          </Txt>
        </View>
        <Button small title={add ? 'Close' : 'Add bank'} icon={add ? 'close' : 'plus'} onPress={() => setAdd((v) => !v)} />
      </Row>
      {add ? (
        <BankLoginEditor
          caseId={item.caseId}
          onSaved={() => {
            setAdd(false);
            onSaved();
          }}
        />
      ) : null}
    </Card>
  );
}

/** Add a bank submission to a case, or update one: same PATCH as the case screen. */
function BankLoginEditor({
  caseId,
  bankName,
  initial,
  onSaved,
}: {
  caseId: string;
  bankName?: string;
  initial?: Partial<BankLogin>;
  onSaved: () => void;
}) {
  const t = useTheme();
  const [bank, setBank] = useState(bankName ?? '');
  const [status, setStatus] = useState(initial?.status ?? 'Prepared');
  const [ref, setRef] = useState(initial?.bankPortalRef ?? '');
  const [rmName, setRmName] = useState(initial?.rmName ?? '');
  const [rmPhone, setRmPhone] = useState(initial?.rmPhone ?? '');
  const [rmEmail, setRmEmail] = useState(initial?.rmEmail ?? '');
  const [fol, setFol] = useState(initial?.folAmountAed ? String(initial.folAmountAed) : '');
  const [folDate, setFolDate] = useState(initial?.folDate ?? '');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);

  const save = async () => {
    if (bank.trim().length < 2) {
      warn();
      return Alert.alert('Pick the bank');
    }
    setBusy(true);
    try {
      await api(`/case-logins/${caseId}`, {
        method: 'PATCH',
        body: {
          bankLogin: {
            bankName: bank.trim(),
            status,
            bankPortalRef: ref.trim() || undefined,
            rmName: rmName.trim() || undefined,
            rmPhone: rmPhone.trim() || undefined,
            rmEmail: rmEmail.trim() || undefined,
            folAmountAed: Number(fol.replace(/[^\d.]/g, '')) || undefined,
            folDate: folDate.trim() || (status === 'FOL Issued' && fol ? todayDubai() : undefined),
            appliedAt: !initial && status !== 'Prepared' ? new Date().toISOString() : undefined,
            notes: notes.trim() || undefined,
          },
        },
      });
      success();
      onSaved();
    } catch (err) {
      warn();
      Alert.alert('Could not save', (err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={{ marginTop: space.md, paddingTop: space.md, borderTopWidth: 1, borderColor: t.border, gap: space.md }}>
      {!bankName ? (
        <>
          <Txt variant="field">Bank *</Txt>
          <Row style={{ gap: space.sm, flexWrap: 'wrap' }}>
            {UAE_BANKS.map((b) => (
              <Chip key={b.id} label={b.short || b.name} selected={bank === b.name} onPress={() => setBank(b.name)} />
            ))}
          </Row>
        </>
      ) : null}
      <Txt variant="field">Status</Txt>
      <Row style={{ gap: space.sm, flexWrap: 'wrap' }}>
        {BANK_STATUSES.map((s) => (
          <Chip key={s} label={s} selected={status === s} onPress={() => setStatus(s)} />
        ))}
      </Row>
      <Field label="Bank reference / application no." value={ref} onChangeText={setRef} autoCapitalize="characters" maxLength={80} />
      <Row style={{ gap: space.md, flexWrap: 'wrap' }}>
        <View style={{ flex: 1, minWidth: 140 }}>
          <Field label="RM name" value={rmName} onChangeText={setRmName} maxLength={100} />
        </View>
        <View style={{ flex: 1, minWidth: 140 }}>
          <Field label="RM phone" value={rmPhone} onChangeText={setRmPhone} keyboardType="phone-pad" maxLength={40} />
        </View>
      </Row>
      <Field label="RM email" value={rmEmail} onChangeText={setRmEmail} keyboardType="email-address" autoCapitalize="none" maxLength={160} />
      {status === 'FOL Issued' || status === 'Disbursed' || fol ? (
        <Row style={{ gap: space.md, flexWrap: 'wrap' }}>
          <View style={{ flex: 1, minWidth: 140 }}>
            <Field label="Offer letter amount (AED)" value={fol} onChangeText={setFol} keyboardType="number-pad" />
          </View>
          <View style={{ flex: 1, minWidth: 140 }}>
            <Field label="Offer letter date" value={folDate} onChangeText={setFolDate} placeholder="YYYY-MM-DD" maxLength={10} />
          </View>
        </Row>
      ) : null}
      <Field label="Note for the history" value={notes} onChangeText={setNotes} maxLength={400} />
      <Button title={bankName ? 'Save update' : 'Add bank login'} icon="check" loading={busy} onPress={save} />
    </View>
  );
}
