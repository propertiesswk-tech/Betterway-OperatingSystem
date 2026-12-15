import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { KeyboardScroll } from '@/components/keyboard-scroll';
import { Badge, Button, Card, ErrorBanner, Field, Row, Skeleton, success, Txt, warn } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { aed, humanize, timeAgo } from '@/lib/format';
import { space, useTheme } from '@/lib/theme';
import { useApi } from '@/lib/use-api';

import type { OwnerDecisionItem } from '../(tabs)/approvals';

export default function ApprovalSheet() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { id, kind: kindParam } = useLocalSearchParams<{ id: string; kind?: string }>();
  const { biometricLabel, confirmWithBiometrics } = useAuth();
  const { data, error, loading, reload } = useApi<{ decisions: OwnerDecisionItem[] }>('/api/decisions');
  const a =
    data?.decisions.find((x) => String(x.id) === String(id) && (!kindParam || x.kind === kindParam)) ??
    data?.decisions.find((x) => String(x.id) === String(id));
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState<'APPROVED' | 'REJECTED' | null>(null);

  if (error && !data) {
    return (
      <View style={{ flex: 1, padding: space.xl, backgroundColor: t.bg }}>
        <ErrorBanner message={error.message} onRetry={reload} />
      </View>
    );
  }

  if (loading && !data) {
    return (
      <View style={{ flex: 1, padding: space.xl, backgroundColor: t.bg }}>
        <Skeleton height={220} />
      </View>
    );
  }

  if (!a) {
    return (
      <View style={{ flex: 1, padding: space.xl, gap: space.md, backgroundColor: t.bg }}>
        <Txt variant="h2">Decision already processed</Txt>
        <Txt tone="muted">This approval request is no longer pending in the Co-Owner queue.</Txt>
        <Button title="Back to approvals" kind="secondary" onPress={() => router.back()} />
      </View>
    );
  }

  const isSecondOwnerStep = /owner.?1.?approved|second owner/i.test(String(a.status || ''));
  const canDecide = !/^(approved|rejected|restored)/i.test(String(a.status || '')) || isSecondOwnerStep;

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
    const ok = biometricLabel
      ? await confirmWithBiometrics(`${decision === 'APPROVED' ? 'Approve' : 'Reject'}: ${a.title}`)
      : await confirmDialog(
          decision === 'APPROVED' ? 'Approve' : 'Reject',
          `${decision === 'APPROVED' ? 'Confirm approval of' : 'Confirm rejection of'} "${a.title}"?`,
        );
    if (!ok) return;
    setBusy(decision);
    try {
      await api(`/api/decisions/${encodeURIComponent(String(a.id))}/decide`, {
        method: 'POST',
        body: { decision, note: note.trim(), kind: a.kind },
      });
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
      contentContainerStyle={{
        padding: space.xl,
        paddingTop: space.xxl,
        paddingBottom: Math.max(insets.bottom, space.xl) + space.xl,
        gap: space.lg,
      }}
      keyboardShouldPersistTaps="handled">
      <View style={{ gap: space.xs }}>
        <Row style={{ gap: 6, flexWrap: 'wrap' }}>
          <Txt variant="label" tone="faint">
            {a.kind_label || humanize(a.kind)}
          </Txt>
          {a.approval_mode === '2_OF_2' ? <Badge label="Both owners must approve" tone="gold" /> : null}
        </Row>
        <Txt variant="title">{a.title}</Txt>
        <Txt variant="caption" tone="faint">
          {[a.requested_by ? `Requested by ${a.requested_by}` : '', a.requested_at ? timeAgo(a.requested_at) : '']
            .filter(Boolean)
            .join(' · ')}
        </Txt>
      </View>

      {Number(a.amount_aed) > 0 ? (
        <Card>
          <Txt variant="label" tone="faint">
            Amount
          </Txt>
          <Txt variant="display" tone="accent" style={{ marginTop: 4 }}>
            {aed(Number(a.amount_aed), false)}
          </Txt>
        </Card>
      ) : null}

      {a.detail ? (
        <Card>
          <Txt>{a.detail}</Txt>
        </Card>
      ) : null}

      {isSecondOwnerStep ? (
        <Card>
          <Txt variant="bodyStrong">First owner approved (2-of-2 Dual-Owner)</Txt>
          <Txt variant="caption" tone="muted">
            Second Co-Owner sign-off completes this request.
          </Txt>
        </Card>
      ) : null}

      {canDecide ? (
        <>
          <Field
            label="Note to team (required to reject)"
            value={note}
            onChangeText={setNote}
            placeholder="Optional for approval"
            multiline
            maxLength={1000}
          />
          <Row style={{ gap: space.md }}>
            <Button
              title="Reject"
              kind="secondary"
              style={{ flex: 1 }}
              loading={busy === 'REJECTED'}
              disabled={!!busy}
              onPress={() => void decide('REJECTED')}
            />
            <Button
              title="Approve"
              icon="faceid"
              style={{ flex: 1.4 }}
              loading={busy === 'APPROVED'}
              disabled={!!busy}
              onPress={() => void decide('APPROVED')}
            />
          </Row>
        </>
      ) : (
        <Badge
          label={humanize(a.status)}
          tone={/approved/i.test(a.status) ? 'success' : /rejected/i.test(a.status) ? 'danger' : 'neutral'}
        />
      )}
    </KeyboardScroll>
  );
}
