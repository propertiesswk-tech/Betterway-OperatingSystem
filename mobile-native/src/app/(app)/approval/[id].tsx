import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Badge, Button, Card, Field, Row, success, Txt, warn } from '@/components/ui';
import { api } from '@/lib/api';
import { APPROVAL_KIND, isOpen, waitingOnCoOwner } from '@/lib/approvals';
import { useAuth } from '@/lib/auth';
import { aed, humanize, timeAgo } from '@/lib/format';
import { space, useTheme } from '@/lib/theme';
import { useApi } from '@/lib/use-api';
import type { Approval } from '@/lib/types';
import { KeyboardScroll } from '@/components/keyboard-scroll';

export default function ApprovalSheet() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { user, biometricLabel, confirmWithBiometrics } = useAuth();
  const { data, reload } = useApi<{ approvals: Approval[] }>('/approvals');
  const a = data?.approvals.find((x) => x.id === id);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState<'APPROVED' | 'REJECTED' | null>(null);

  if (!a) {
    return (
      <View style={{ flex: 1, padding: space.xl, backgroundColor: t.bg }}>
        <Txt tone="muted">Loading approval…</Txt>
      </View>
    );
  }

  const kind = APPROVAL_KIND[a.approval_kind]?.label ?? humanize(a.approval_kind);
  const canDecide = isOpen(a) && !waitingOnCoOwner(a, user?.id);

  const confirmDialog = (title: string, message: string) =>
    new Promise<boolean>((resolve) => {
      Alert.alert(title, message, [
        { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
        { text: title, style: title === 'Reject' ? 'destructive' : 'default', onPress: () => resolve(true) },
      ]);
    });

  const decide = async (decision: 'APPROVED' | 'REJECTED') => {
    if (decision === 'REJECTED' && !note.trim()) {
      warn();
      Alert.alert('Add a reason', 'Tell the team why this is rejected so they can fix it.');
      return;
    }
    // Money and destructive actions need owner biometric confirmation, or an explicit modal confirm on non-biometric devices.
    const ok = biometricLabel
      ? await confirmWithBiometrics(`${decision === 'APPROVED' ? 'Approve' : 'Reject'}: ${a.title}`)
      : await confirmDialog(
          decision === 'APPROVED' ? 'Approve' : 'Reject',
          `${decision === 'APPROVED' ? 'Confirm approval of' : 'Confirm rejection of'} "${a.title}"?`,
        );
    if (!ok) return;
    setBusy(decision);
    try {
      await api(`/approvals/${a.id}/decide`, { body: { decision, note: note.trim() } });
      success();
      reload();
      router.back();
    } catch (err) {
      warn();
      Alert.alert('Could not save decision', (err as Error).message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <KeyboardScroll
      style={{ flex: 1, backgroundColor: t.bg }}
      contentContainerStyle={{ padding: space.xl, paddingTop: space.xxl, paddingBottom: Math.max(insets.bottom, space.xl) + space.xl, gap: space.lg }}
      keyboardShouldPersistTaps="handled">
      <View style={{ gap: space.xs }}>
        <Row style={{ gap: 6, flexWrap: 'wrap' }}>
          <Txt variant="label" tone="faint">
            {kind}
          </Txt>
          {a.approval_mode === '2_OF_2' ? <Badge label="Both owners must approve" tone="gold" /> : null}
        </Row>
        <Txt variant="title">{a.title}</Txt>
        <Txt variant="caption" tone="faint">
          Requested {timeAgo(a.created_at)}
        </Txt>
      </View>

      {Number(a.amount_aed) > 0 ? (
        <Card>
          <Txt variant="label" tone="faint">
            Amount
          </Txt>
          <Txt variant="display" tone="accent" style={{ marginTop: 4 }}>
            {aed(a.amount_aed, false)}
          </Txt>
        </Card>
      ) : null}

      {a.summary ? (
        <Card>
          <Txt>{a.summary}</Txt>
        </Card>
      ) : null}

      {a.status === 'OWNER_1_APPROVED' ? (
        <Card>
          <Txt variant="bodyStrong">First owner approved</Txt>
          <Txt variant="caption" tone="muted">
            {waitingOnCoOwner(a, user?.id) ? 'You approved this. Waiting for your co-owner.' : 'Your approval completes it.'}
            {a.approver_1_note ? `  “${a.approver_1_note}”` : ''}
          </Txt>
        </Card>
      ) : null}

      {canDecide ? (
        <>
          <Field label="Note to team (required to reject)" value={note} onChangeText={setNote} placeholder="Optional for approval" multiline maxLength={1000} />
          <Row style={{ gap: space.md }}>
            <Button title="Reject" kind="secondary" style={{ flex: 1 }} loading={busy === 'REJECTED'} disabled={!!busy} onPress={() => decide('REJECTED')} />
            <Button title="Approve" icon="faceid" style={{ flex: 1.4 }} loading={busy === 'APPROVED'} disabled={!!busy} onPress={() => decide('APPROVED')} />
          </Row>
        </>
      ) : (
        <Badge label={humanize(a.status)} tone={a.status === 'APPROVED' ? 'success' : a.status === 'REJECTED' ? 'danger' : 'neutral'} />
      )}
      {a.rejection_note ? (
        <Txt variant="caption" tone="danger">
          Reason: {a.rejection_note}
        </Txt>
      ) : null}
    </KeyboardScroll>
  );
}
