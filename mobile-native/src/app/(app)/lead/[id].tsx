import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  SirenActionCapsule,
  SirenAttributeStrip,
  SirenBentoPair,
  SirenDetailHeader,
  SirenFilterPills,
  SirenMedallionSheet,
} from '@/components/siren-ui';
import { Button, Card, EmptyState, Field, SectionHeader, Txt } from '@/components/ui';
import { api } from '@/lib/api';
import { space, useTheme } from '@/lib/theme';
import { LEAD_STAGES, type VaultLead } from '@/lib/types';
import { useApi } from '@/lib/use-api';

type LeadTab = 'profile' | 'activity';

export default function LeadDetail() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, reload } = useApi<{ leads: VaultLead[] }>('/inside/lead-vault', { areas: ['leads'], pollMs: 30_000 });
  const lead = data?.leads.find((l) => l.id === id);
  const [tab, setTab] = useState<LeadTab>('profile');
  const [remark, setRemark] = useState('');
  const [busy, setBusy] = useState(false);

  if (!lead) {
    return (
      <View style={{ flex: 1, backgroundColor: t.bg }}>
        <SirenDetailHeader title="Client Vault" verified={false} />
        <EmptyState icon="team" title="Lead not found" body="It may have been reassigned to someone else." />
      </View>
    );
  }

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

  const openWhatsApp = () =>
    router.push({ pathname: '/wa/[key]', params: { key: `vault:${lead.id}`, name: lead.displayName } });

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: t.bg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, 16) + 96 }}
        keyboardShouldPersistTaps="handled">
        <SirenDetailHeader
          title={lead.vaultCode}
          verified
          rightIcon="chat"
          rightAccessibilityLabel="Open WhatsApp"
          onPressRight={openWhatsApp}
        />

        <View style={{ paddingHorizontal: space.md }}>
          <SirenMedallionSheet
            icon="shield"
            iconColor="#0E6954"
            title={lead.displayName}
            subtitle={`${lead.revealed ? lead.revealedPhone : lead.phoneDisplay} · ${lead.loanRangeLabel}`}
            tags={[lead.stage, lead.propertyType, lead.revealed ? 'Unmasked' : 'Masked Vault']}
            tabs={[
              { key: 'profile', label: 'Vault Profile', icon: 'shield' },
              { key: 'activity', label: 'Remarks & Log', icon: 'note' },
            ]}
            activeTab={tab}
            onChangeTab={(k) => setTab(k as LeadTab)}>
            <SirenAttributeStrip
              items={[
                {
                  icon: 'pin',
                  iconColor: '#0E6954',
                  value: lead.community || 'Dubai',
                  label: 'Community',
                },
                {
                  icon: 'money',
                  iconColor: '#D7B158',
                  value: lead.loanRangeLabel || 'UAE Loan',
                  label: 'Loan Band',
                },
                {
                  icon: 'me',
                  iconColor: '#179373',
                  value: lead.borrowerProfile || 'Resident',
                  label: 'Profile',
                },
              ]}
            />

            {tab === 'profile' ? (
              <View style={{ gap: 14 }}>
                <SirenBentoPair
                  left={{
                    icon: 'building',
                    iconColor: '#0E6954',
                    label: 'Asset Type',
                    value: lead.propertyType || 'Residential',
                  }}
                  right={{
                    icon: 'pipeline',
                    iconColor: '#D7B158',
                    label: 'Current Stage',
                    value: lead.stage,
                  }}
                />

                {lead.advisorBrief ? (
                  <View style={styles.briefBox}>
                    <Txt variant="label" tone="faint" style={{ marginBottom: 4 }}>
                      Advisor Brief
                    </Txt>
                    <Txt>{lead.advisorBrief}</Txt>
                  </View>
                ) : null}

                <View style={{ gap: 8 }}>
                  <Txt variant="field">Update Lead Stage</Txt>
                  <SirenFilterPills
                    items={LEAD_STAGES.map((s) => ({ key: s, label: s }))}
                    selectedKey={lead.stage}
                    onSelect={(s) => void patch({ stage: s })}
                  />
                </View>

                <Button title="WhatsApp Client" icon="chat" kind="secondary" onPress={openWhatsApp} />
              </View>
            ) : (
              <View style={{ gap: 12 }}>
                <Field
                  label="What was said, what happens next"
                  value={remark}
                  onChangeText={setRemark}
                  placeholder="Log call outcome or borrower requirements…"
                  multiline
                />
                <Button
                  title="Save remark"
                  loading={busy}
                  disabled={!remark.trim()}
                  onPress={async () => {
                    await patch({ activityNote: remark.trim() });
                    setRemark('');
                  }}
                />

                <SectionHeader title="History" />
                {lead.activityLog.length ? (
                  [...lead.activityLog].reverse().map((a) => (
                    <Card key={a.id}>
                      <Txt variant="bodyStrong">
                        {a.actorName} · {a.action}
                      </Txt>
                      {a.note ? <Txt style={{ marginTop: 2 }}>{a.note}</Txt> : null}
                      <Txt variant="caption" tone="faint" style={{ marginTop: 4 }}>
                        {new Date(a.at).toLocaleString('en-GB', { timeZone: 'Asia/Dubai' })}
                      </Txt>
                    </Card>
                  ))
                ) : (
                  <EmptyState icon="note" title="No remarks yet" />
                )}
              </View>
            )}
          </SirenMedallionSheet>
        </View>
      </ScrollView>

      <View style={[styles.bottomBar, { paddingBottom: Math.max(insets.bottom, 14) }]}>
        <SirenActionCapsule label="Call Vault Client" icon="call" onPress={() => void call()} />
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  briefBox: {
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
