import { Stack, router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, ScrollView, View } from 'react-native';

import { Button, Card, Chip, EmptyState, Field, SectionHeader, Txt } from '@/components/ui';
import { api } from '@/lib/api';
import { space, useTheme } from '@/lib/theme';
import { LEAD_STAGES, type VaultLead } from '@/lib/types';
import { useApi } from '@/lib/use-api';

export default function LeadDetail() {
  const t = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, reload } = useApi<{ leads: VaultLead[] }>('/inside/lead-vault', { pollMs: 30_000 });
  const lead = data?.leads.find((l) => l.id === id);
  const [remark, setRemark] = useState('');
  const [busy, setBusy] = useState(false);

  if (!lead) return <View style={{ flex: 1, backgroundColor: t.bg }}><EmptyState icon="team" title="Lead not found" body="It may have been reassigned to someone else." /></View>;

  const patch = async (body: Record<string, unknown>) => {
    setBusy(true);
    try {
      await api('/inside/lead-vault', { method: 'PATCH', body: { id: lead.id, ...body } });
      reload();
    } catch (e) {
      Alert.alert('Not saved', e instanceof Error ? e.message : 'Please try again.');
    } finally {
      setBusy(false);
    }
  };
  const call = async () => {
    try {
      const r = await api<{ message?: string }>('/pbx/call', { body: { vaultId: lead.id, caseRef: lead.vaultCode } });
      Alert.alert('Calling', r.message || 'Your phone will ring first, then we connect the client.');
    } catch (e) {
      Alert.alert('Call failed', e instanceof Error ? e.message : 'Please try again.');
    }
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: t.bg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Stack.Screen options={{ title: lead.displayName }} />
      <ScrollView contentContainerStyle={{ padding: space.xl, gap: space.lg, paddingBottom: 80 }} keyboardShouldPersistTaps="handled">
        <Card>
          <Txt tone="muted">{lead.vaultCode} · {lead.borrowerProfile}</Txt>
          <Txt variant="title">{lead.revealed ? lead.revealedPhone : lead.phoneDisplay}</Txt>
          <Txt tone="muted">{lead.propertyType} · {lead.community} · {lead.loanRangeLabel}</Txt>
          {lead.advisorBrief ? <Txt style={{ marginTop: space.sm }}>{lead.advisorBrief}</Txt> : null}
        </Card>
        <View style={{ flexDirection: 'row', gap: space.md }}>
          <View style={{ flex: 1 }}><Button title="Call" icon="call" onPress={call} /></View>
          <View style={{ flex: 1 }}><Button title="WhatsApp" icon="chat" kind="secondary" onPress={() => router.push({ pathname: '/wa/[key]', params: { key: `vault:${lead.id}`, name: lead.displayName } })} /></View>
        </View>
        <SectionHeader title="Stage" />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
          {LEAD_STAGES.map((s) => <Chip key={s} label={s} selected={lead.stage === s} onPress={() => patch({ stage: s })} />)}
        </View>
        <SectionHeader title="Add a remark" />
        <Field label="What was said, what happens next" value={remark} onChangeText={setRemark} multiline />
        <Button title="Save remark" loading={busy} disabled={!remark.trim()} onPress={async () => { await patch({ activityNote: remark.trim() }); setRemark(''); }} />
        <SectionHeader title="History" />
        {[...lead.activityLog].reverse().map((a) => (
          <Card key={a.id}>
            <Txt variant="bodyStrong">{a.actorName} · {a.action}</Txt>
            {a.note ? <Txt>{a.note}</Txt> : null}
            <Txt variant="caption" tone="faint">{new Date(a.at).toLocaleString('en-GB', { timeZone: 'Asia/Dubai' })}</Txt>
          </Card>
        ))}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
