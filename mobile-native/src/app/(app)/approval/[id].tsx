import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { KeyboardScroll } from '@/components/keyboard-scroll';
import { RecordFiles } from '@/components/record-files';
import {
  SirenActionCapsule,
  SirenAttributeStrip,
  SirenBentoPair,
  SirenDetailHeader,
  SirenMedallionSheet,
} from '@/components/siren-ui';
import { Badge, Button, Card, ErrorBanner, Field, Skeleton, success, Txt, warn } from '@/components/ui';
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
  const { data, error, loading, reload } = useApi<{ decisions: OwnerDecisionItem[] }>('/api/decisions', { areas: ['approvals'] });
  const a =
    data?.decisions.find((x) => String(x.id) === String(id) && (!kindParam || x.kind === kindParam)) ??
    data?.decisions.find((x) => String(x.id) === String(id));
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState<'APPROVED' | 'REJECTED' | null>(null);

  if (error && !data) {
    return (
      <View style={{ flex: 1, backgroundColor: t.bg }}>
        <SirenDetailHeader title="Owner Decision" verified={false} />
        <View style={{ padding: space.xl }}>
          <ErrorBanner message={error.message} onRetry={reload} />
        </View>
      </View>
    );
  }

  if (loading && !data) {
    return (
      <View style={{ flex: 1, backgroundColor: t.bg }}>
        <SirenDetailHeader title="Owner Decision" verified={false} />
        <View style={{ padding: space.xl }}>
          <Skeleton height={240} />
        </View>
      </View>
    );
  }

  if (!a) {
    return (
      <View style={{ flex: 1, backgroundColor: t.bg }}>
        <SirenDetailHeader title="Decision Queue" verified />
        <View style={{ padding: space.xl, gap: space.md }}>
          <Txt variant="h2">Decision already processed</Txt>
          <Txt tone="muted">This approval request is no longer pending in the Co-Owner queue.</Txt>
          <Button title="Back to approvals" kind="secondary" onPress={() => router.back()} />
        </View>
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
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <KeyboardScroll
        style={{ flex: 1, backgroundColor: t.bg }}
        contentContainerStyle={{
          paddingBottom: Math.max(insets.bottom, 16) + 96,
        }}
        keyboardShouldPersistTaps="handled">
        <SirenDetailHeader title={a.kind_label || humanize(a.kind)} verified />

        <View style={{ paddingHorizontal: space.md }}>
          <SirenMedallionSheet
            icon="approvals"
            iconColor="#D7B158"
            title={a.title}
            subtitle={Number(a.amount_aed) > 0 ? aed(Number(a.amount_aed), false) : 'Co-Owner Governance Queue'}
            tags={[
              a.kind_label || humanize(a.kind),
              a.approval_mode === '2_OF_2' ? '2-of-2 Quorum' : '1-of-2 Owner',
              humanize(a.status),
            ]}>
            <SirenAttributeStrip
              items={[
                {
                  icon: 'shield',
                  iconColor: '#D7B158',
                  value: a.approval_mode === '2_OF_2' ? '2-of-2' : '1-of-2',
                  label: 'Quorum',
                },
                {
                  icon: 'me',
                  iconColor: '#0E6954',
                  value: a.requested_by || 'System',
                  label: 'Requested By',
                },
                {
                  icon: 'clock',
                  iconColor: '#179373',
                  value: a.requested_at ? timeAgo(a.requested_at) : 'Live',
                  label: 'Submitted',
                },
              ]}
            />

            <SirenBentoPair
              left={{
                icon: 'money',
                iconColor: '#D7B158',
                label: 'Financial Value',
                value: Number(a.amount_aed) > 0 ? aed(Number(a.amount_aed), false) : 'Governance Sign-Off',
              }}
              right={{
                icon: 'approvals',
                iconColor: '#0E6954',
                label: 'Queue Status',
                value: isSecondOwnerStep ? 'Needs 2nd Owner' : humanize(a.status),
              }}
            />

            {a.detail ? (
              <View style={styles.detailBox}>
                <Txt variant="label" tone="faint" style={{ marginBottom: 4 }}>
                  Request Summary
                </Txt>
                <Txt>{a.detail}</Txt>
              </View>
            ) : null}

            {isSecondOwnerStep ? (
              <Card style={{ backgroundColor: '#FDF8EC', borderColor: '#EAD69E' }}>
                <Txt variant="bodyStrong">First owner approved (2-of-2 Dual-Owner)</Txt>
                <Txt variant="caption" tone="muted">
                  Second Co-Owner sign-off completes this request.
                </Txt>
              </Card>
            ) : null}

            {canDecide ? (
              <View style={{ gap: 12 }}>
                <Field
                  label="Note to team (required to reject)"
                  value={note}
                  onChangeText={setNote}
                  placeholder="Optional note for approval, required if rejecting"
                  multiline
                  maxLength={1000}
                />
                <Button
                  title="Reject Decision"
                  kind="secondary"
                  loading={busy === 'REJECTED'}
                  disabled={!!busy}
                  onPress={() => void decide('REJECTED')}
                />
              </View>
            ) : (
              <Badge
                label={humanize(a.status)}
                tone={/approved/i.test(a.status) ? 'success' : /rejected/i.test(a.status) ? 'danger' : 'neutral'}
              />
            )}
          </SirenMedallionSheet>
          <RecordFiles type="approval" id={`${a.kind}:${a.id}`} title="Supporting files" />
        </View>
      </KeyboardScroll>

      <View style={[styles.bottomBar, { paddingBottom: Math.max(insets.bottom, 14) }]}>
        {canDecide ? (
          <SirenActionCapsule
            label={biometricLabel ? `Approve · ${biometricLabel}` : 'Approve Decision'}
            icon="faceid"
            loading={busy === 'APPROVED'}
            disabled={!!busy}
            onPress={() => void decide('APPROVED')}
          />
        ) : (
          <SirenActionCapsule label="Back to Approvals" icon="back" onPress={() => router.back()} />
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  detailBox: {
    backgroundColor: '#F7FAF8',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#E6ECE9',
    padding: 16,
  },
  bottomBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: space.xl,
    paddingTop: 10,
    backgroundColor: 'rgba(241, 239, 233, 0.94)',
  },
});
