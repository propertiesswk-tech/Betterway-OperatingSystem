import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, ScrollView, View } from 'react-native';

import { Badge, Button, Card, Chip, ErrorBanner, Field, Row, success, Txt, warn } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { actOffice, deleteOffice, saveOffice, shareWarningPdf } from '@/lib/office';
import { WARNING_CATEGORIES, WARNING_LEVELS, WARNING_ROLES, dubaiToday, newId, type BoardPayload, type WarningRecord } from '@/lib/shared/office';
import { space, useTheme } from '@/lib/theme';
import { useApi } from '@/lib/use-api';
import { KeyboardScroll } from '@/components/keyboard-scroll';

function blank(): WarningRecord {
  const now = new Date().toISOString();
  const today = dubaiToday();
  return {
    id: newId('warn'),
    refNo: '',
    employeeId: '',
    employeeName: '',
    employeeDesignation: '',
    department: '',
    level: 'Verbal warning (recorded)',
    category: 'Attendance & punctuality',
    incidentDate: today,
    issuedDate: today,
    subject: '',
    details: '',
    previousWarnings: '',
    actionRequired: '',
    consequence: 'Any repetition may lead to further disciplinary action in line with UAE Labour Law (Federal Decree-Law No. 33 of 2021) and company policy.',
    reviewDate: '',
    witness: '',
    acknowledged: false,
    acknowledgedAt: '',
    employeeResponse: '',
    status: 'Open',
    extra: {},
    issuedBy: '',
    issuedByName: '',
    createdAt: now,
    updatedAt: now,
  };
}

/** HR, the office admin and owners issue or edit a warning; the employee reads it, acknowledges and adds a response; anyone with access can share the letter as a PDF. */
export default function WarningScreen() {
  const t = useTheme();
  const { user } = useAuth();
  const owner = !!user && WARNING_ROLES.has(user.role);
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { data: listData, error, reload } = useApi<{ rows: WarningRecord[] }>('/office/warnings', { areas: ['office', 'hr'] });
  const staff = (useApi<BoardPayload>(owner ? '/office/board' : null).data?.departments ?? []).flatMap((d) => d.staff);
  const [w, setW] = useState<WarningRecord | null>(null);
  const [editing, setEditing] = useState(!id);
  const [response, setResponse] = useState('');
  const [busy, setBusy] = useState(false);
  const current = w ?? (!listData ? null : id ? listData.rows.find((r) => r.id === id) ?? null : owner ? blank() : null);
  if (!current) {
    return (
      <View style={{ flex: 1, backgroundColor: t.bg, padding: space.xl }}>
        {error ? <ErrorBanner message={error.message} onRetry={reload} /> : null}
        <Txt tone="muted">{listData ? 'Warning not found.' : error ? 'Could not load warning.' : 'Loading…'}</Txt>
      </View>
    );
  }
  const x = current;
  const set = <K extends keyof WarningRecord>(k: K, v: WarningRecord[K]) => setW({ ...x, [k]: v });

  const save = async () => {
    if (!x.employeeId) {
      warn();
      return Alert.alert('Choose the employee');
    }
    if (!x.subject.trim() || !x.details.trim()) {
      warn();
      return Alert.alert('Add the subject and the full details');
    }
    setBusy(true);
    try {
      setW(await saveOffice<WarningRecord>('warnings', x));
      setEditing(false);
      success();
    } catch (err) {
      warn();
      Alert.alert('Could not save', (err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const acknowledge = async () => {
    setBusy(true);
    try {
      setW(await actOffice<WarningRecord>('warnings', x.id, 'acknowledge', { response }));
      success();
    } catch (err) {
      warn();
      Alert.alert('Could not acknowledge', (err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (owner && editing) {
    return (
      <ScrollView style={{ flex: 1, backgroundColor: t.bg }} contentContainerStyle={{ padding: space.xl, gap: space.md, paddingBottom: 100 }} keyboardShouldPersistTaps="handled">
        <Txt variant="field">
          Employee
        </Txt>
        <Row style={{ gap: space.sm, flexWrap: 'wrap' }}>
          {staff.map((s) => (
            <Chip
              key={s.id}
              label={s.name}
              selected={x.employeeId === s.id}
              onPress={() => setW({ ...x, employeeId: s.id, employeeName: s.name, employeeDesignation: s.designation, department: s.department })}
            />
          ))}
        </Row>
        <Txt variant="field">
          Level
        </Txt>
        <Row style={{ gap: space.sm, flexWrap: 'wrap' }}>
          {WARNING_LEVELS.map((l) => (
            <Chip key={l} label={l} selected={x.level === l} onPress={() => set('level', l)} />
          ))}
        </Row>
        <Txt variant="field">
          Category
        </Txt>
        <Row style={{ gap: space.sm, flexWrap: 'wrap' }}>
          {WARNING_CATEGORIES.map((c) => (
            <Chip key={c} label={c} selected={x.category === c} onPress={() => set('category', c)} />
          ))}
        </Row>
        <Row style={{ gap: space.md, flexWrap: 'wrap' }}>
          <View style={{ flex: 1, minWidth: 135 }}>
            <Field label="Incident date" value={x.incidentDate} onChangeText={(v) => set('incidentDate', v)} />
          </View>
          <View style={{ flex: 1, minWidth: 135 }}>
            <Field label="Issued date" value={x.issuedDate} onChangeText={(v) => set('issuedDate', v)} />
          </View>
        </Row>
        <Field label="Subject" value={x.subject} onChangeText={(v) => set('subject', v)} maxLength={160} />
        <Field label="Full details of the incident" value={x.details} onChangeText={(v) => set('details', v)} multiline />
        <Field label="Previous warnings / history" value={x.previousWarnings} onChangeText={(v) => set('previousWarnings', v)} multiline />
        <Field label="Improvement / action required" value={x.actionRequired} onChangeText={(v) => set('actionRequired', v)} multiline />
        <Field label="Consequence if repeated" value={x.consequence} onChangeText={(v) => set('consequence', v)} multiline />
        <Row style={{ gap: space.md, flexWrap: 'wrap' }}>
          <View style={{ flex: 1, minWidth: 135 }}>
            <Field label="Review date" value={x.reviewDate} onChangeText={(v) => set('reviewDate', v)} placeholder="YYYY-MM-DD" />
          </View>
          <View style={{ flex: 1, minWidth: 135 }}>
            <Field label="Witness" value={x.witness} onChangeText={(v) => set('witness', v)} />
          </View>
        </Row>
        <Row style={{ gap: space.sm, flexWrap: 'wrap' }}>
          {(['Open', 'Closed', 'Withdrawn'] as const).map((s) => (
            <Chip key={s} label={s} selected={x.status === s} onPress={() => set('status', s)} />
          ))}
        </Row>
        <Button title={busy ? 'Saving…' : 'Save to register'} icon="check" onPress={() => void save()} disabled={busy} />
        {id ? <Button title="Cancel" kind="ghost" onPress={() => setEditing(false)} /> : null}
      </ScrollView>
    );
  }

  const part = (label: string, v: string) =>
    v ? (
      <View style={{ gap: 2 }}>
        <Txt variant="label" tone="primary">
          {label}
        </Txt>
        <Txt>{v}</Txt>
      </View>
    ) : null;

  return (
    <KeyboardScroll style={{ flex: 1, backgroundColor: t.bg }} contentContainerStyle={{ padding: space.xl, gap: space.md, paddingBottom: 100 }}>
      <Card style={{ gap: space.md }}>
        <Row style={{ justifyContent: 'space-between', alignItems: 'center' }}>
          <Txt variant="h2" tone="danger" style={{ flex: 1 }}>
            {x.level}
          </Txt>
          <Badge label={x.acknowledged ? 'Acknowledged' : 'To acknowledge'} tone={x.acknowledged ? 'success' : 'warning'} />
        </Row>
        <Txt tone="muted">
          {x.refNo ? `${x.refNo} · ` : ''}issued {x.issuedDate} by {x.issuedByName} · {x.status}
        </Txt>
        <Txt variant="bodyStrong">
          {x.employeeName}
          {x.employeeDesignation ? ` · ${x.employeeDesignation}` : ''}
        </Txt>
        <Txt variant="title">{x.subject}</Txt>
        {part('Category', `${x.category} · incident ${x.incidentDate}`)}
        {part('Details of the incident', x.details)}
        {part('Previous warnings', x.previousWarnings)}
        {part('Improvement / action required', x.actionRequired)}
        {part('Consequence if repeated', x.consequence)}
        {part('Review date', x.reviewDate)}
        {part('Witness', x.witness)}
        {part('Employee response', x.employeeResponse)}
      </Card>

      {x.employeeId === user?.id && !x.acknowledged ? (
        <Card style={{ gap: space.sm }}>
          <Txt variant="bodyStrong">Acknowledge this warning</Txt>
          <Txt variant="caption" tone="muted">
            Acknowledging confirms you received this letter. It does not mean you agree. Add your response if you want it on record.
          </Txt>
          <Field label="Your response (optional)" value={response} onChangeText={setResponse} multiline />
          <Button title={busy ? 'Saving…' : 'Acknowledge receipt'} icon="check" onPress={() => void acknowledge()} disabled={busy} />
        </Card>
      ) : null}

      <Button title="Share letter PDF" icon="send" kind="secondary" onPress={() => void shareWarningPdf(x).catch((e: Error) => Alert.alert('Could not share', e.message))} />
      {owner ? <Button title="Edit" icon="note" kind="secondary" onPress={() => setEditing(true)} /> : null}
      {owner ? (
        <Button
          title="Delete from register"
          kind="danger"
          onPress={() =>
            Alert.alert(`Delete warning ${x.refNo}?`, 'This removes it from the register.', [
              { text: 'Cancel', style: 'cancel' },
              {
                text: 'Delete',
                style: 'destructive',
                onPress: async () => {
                  try {
                    const res = await deleteOffice('warnings', x.id);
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
