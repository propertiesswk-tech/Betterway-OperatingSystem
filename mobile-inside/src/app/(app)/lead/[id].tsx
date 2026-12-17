import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, RefreshControl, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BwLive } from '../../../../modules/bw-live';
import {
  SirenActionCapsule,
  SirenActivityCard,
  SirenAttributeStrip,
  SirenBentoPair,
  SirenDetailHeader,
  SirenMedallionSheet,
} from '@/components/siren-ui';
import { ActionCircle, Button, Card, Chips, Empty, Field, Loading, Sheet, Txt } from '@/components/ui';
import { apiPost, errorText } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { dateTime, dubaiDate, dubaiIso } from '@/lib/format';
import { Brand, space, useTheme } from '@/lib/theme';
import type { VaultLead } from '@/lib/types';
import { useApi } from '@/lib/use-api';

const FOLLOW_UPS = [
  { label: 'None', days: -1 },
  { label: 'Today', days: 0 },
  { label: 'Tomorrow', days: 1 },
  { label: 'In 3 days', days: 3 },
  { label: 'Next week', days: 7 },
] as const;

type DetailTab = 'profile' | 'activity';

interface RevealedPii {
  clientName: string;
  phone: string;
  email: string;
  privateDetails: string;
}

export default function LeadDetail() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { boot, refreshBoot } = useAuth();
  const vault = useApi<{ ok?: boolean; isOwner?: boolean; leads: VaultLead[] }>('/api/crm-vault/leads');
  const lead = (vault.data?.leads ?? []).find((r) => String(r.id) === String(id));

  const [detailTab, setDetailTab] = useState<DetailTab>('profile');
  const [sheet, setSheet] = useState<null | 'remark' | 'sms' | 'whatsapp' | 'reveal'>(null);
  const [outcome, setOutcome] = useState('Called');
  const [body, setBody] = useState('');
  const [follow, setFollow] = useState<(typeof FOLLOW_UPS)[number]['label']>('None');
  const [followTime, setFollowTime] = useState('11:00');
  const [msg, setMsg] = useState('');
  const [revealReason, setRevealReason] = useState('');
  const [revealed, setRevealed] = useState<RevealedPii | null>(null);
  const [localHistory, setLocalHistory] = useState<{ key: string; at: string; head: string; text: string }[]>([]);
  const [busy, setBusy] = useState(false);

  // Enforce ref-counted Android FLAG_SECURE for the entire lifecycle of the Vault Lead detail screen.
  useFocusEffect(
    useCallback(() => {
      BwLive.acquireScreenSecure();
      return () => {
        BwLive.releaseScreenSecure();
      };
    }, []),
  );

  if (vault.loading && !lead) return <Loading />;
  if (!lead) {
    return (
      <View style={{ flex: 1, backgroundColor: t.bg }}>
        <SirenDetailHeader title="Vault Lead" verifiedLabel="FLAG_SECURE" onBack={() => router.back()} />
        <Empty icon="leads" title="Lead not available" body="It may have been recalled or reassigned." />
      </View>
    );
  }

  const isOwner = Boolean(boot?.isOwner || vault.data?.isOwner);
  const isUnmasked = lead.shareMode === 'unmasked' || Boolean(revealed);
  const displayName = revealed?.clientName || (isUnmasked ? lead.clientName : lead.vaultRef);
  const displayPhone = revealed?.phone || lead.phone;
  const displayEmail = revealed?.email || lead.email;

  const callVaultLead = async () => {
    setBusy(true);
    try {
      await apiPost(`/api/crm-vault/leads/${lead.id}/log`, {
        channel: 'Call',
        status: 'Initiated',
        summary: `Initiated ${isUnmasked ? 'unmasked' : 'masked'} Vault call via Betterway Inside`,
      });
      if (revealed?.phone) {
        await apiPost('/api/pbx/call', {
          to: revealed.phone,
          lead_id: lead.id,
          contact_name: revealed.clientName || lead.vaultRef,
        });
      }
      setLocalHistory((prev) => [
        { key: `call-${Date.now()}`, at: new Date().toISOString(), head: 'Call · Initiated', text: 'Vault call logged via Betterway Cloud PBX.' },
        ...prev,
      ]);
      Alert.alert('Vault Call Logged', 'Call initiated and recorded in the Client Privacy Vault. Add a remark after your call.');
      setOutcome('Called');
      setTimeout(() => setSheet('remark'), 500);
      void vault.reload();
    } catch (e) {
      Alert.alert('Could not initiate call', errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const sendMsg = async () => {
    const clean = msg.trim();
    if (!clean) return;
    setBusy(true);
    try {
      const channel = sheet === 'sms' ? 'SMS' : 'WhatsApp';
      await apiPost(`/api/crm-vault/leads/${lead.id}/log`, {
        channel,
        status: 'Queued',
        summary: clean,
      });
      if (sheet === 'sms' && revealed?.phone) {
        await apiPost('/api/pbx/sms', { to: revealed.phone, message: clean }).catch(() => {});
      }
      setLocalHistory((prev) => [
        { key: `msg-${Date.now()}`, at: new Date().toISOString(), head: `${channel} · Queued`, text: clean },
        ...prev,
      ]);
      setMsg('');
      setSheet(null);
      void vault.reload();
    } catch (e) {
      Alert.alert('Not sent', errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const saveRemark = async () => {
    const f = FOLLOW_UPS.find((x) => x.label === follow)!;
    const next = f.days >= 0 ? dubaiIso(dubaiDate(f.days), followTime) : null;
    if (f.days >= 0 && !next) {
      Alert.alert('Check the time', 'Use 24-hour Dubai time, for example 14:30.');
      return;
    }
    setBusy(true);
    try {
      await apiPost(`/api/crm-vault/leads/${lead.id}/remark`, {
        outcome,
        body: body.trim(),
        next_follow_up_at: next ?? undefined,
      });
      setLocalHistory((prev) => [
        {
          key: `rem-${Date.now()}`,
          at: new Date().toISOString(),
          head: outcome,
          text: `${body.trim()}${next ? ` · Follow up ${dateTime(next)}` : ''}`,
        },
        ...prev,
      ]);
      setBody('');
      setFollow('None');
      setOutcome('Note');
      setSheet(null);
      void vault.reload();
      void refreshBoot().catch(() => {});
    } catch (e) {
      Alert.alert('Remark not saved', errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const revealPii = async () => {
    if (revealReason.trim().length < 4) {
      Alert.alert('Audit reason required', 'Enter a short reason (at least 4 characters) to log this Co-Owner PII unmask.');
      return;
    }
    setBusy(true);
    try {
      const res = await apiPost<RevealedPii & { ok: boolean }>(`/api/crm-vault/leads/${lead.id}/reveal`, {
        reason: revealReason.trim(),
      });
      setRevealed({
        clientName: res.clientName,
        phone: res.phone,
        email: res.email,
        privateDetails: res.privateDetails,
      });
      setRevealReason('');
      setSheet(null);
    } catch (e) {
      Alert.alert('Reveal denied', errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: '#FFFFFF' }}>
      <ScrollView
        contentContainerStyle={{ paddingBottom: 120 }}
        refreshControl={<RefreshControl refreshing={vault.refreshing} onRefresh={vault.refresh} tintColor={t.brand} />}
      >
        <SirenDetailHeader
          title={lead.vaultRef}
          verifiedLabel={isUnmasked ? 'Unmasked · FLAG_SECURE' : 'FLAG_SECURE Protected'}
          onBack={() => router.back()}
          rightIcon="note"
          rightLabel="Add Vault remark"
          onPressRight={() => setSheet('remark')}
        />

        <SirenMedallionSheet<DetailTab>
          medallionIcon={isUnmasked ? 'leads' : 'shield'}
          medallionText={isUnmasked ? displayName : undefined}
          medallionTone={isUnmasked ? '#0E6954' : Brand.midnight}
          title={displayName}
          subtitle={lead.loanBand || lead.mortgagePurpose || 'Protected Vault File'}
          tags={[lead.status, lead.mortgagePurpose || 'Mortgage', isUnmasked ? 'Unmasked' : 'FLAG_SECURE']}
          tabs={[
            { value: 'profile', label: 'Vault Profile', icon: 'shield' },
            { value: 'activity', label: 'Activity & Remarks', icon: 'note' },
          ]}
          activeTab={detailTab}
          onTabChange={setDetailTab}
        >
          <SirenAttributeStrip
            items={[
              { icon: 'pin', tone: '#0E6954', value: lead.communityArea || 'Dubai', label: 'Community' },
              { icon: 'money', tone: Brand.gold, value: lead.loanBand || 'UAE Mortgage', label: 'Loan Band' },
              { icon: 'shield', tone: Brand.midnight, value: lead.source || 'Vault', label: 'Source' },
            ]}
          />

          <View style={{ flexDirection: 'row', justifyContent: 'space-around', paddingVertical: 4 }}>
            <ActionCircle icon="call" label="Call" tone={t.success} onPress={() => void callVaultLead()} disabled={busy} />
            <ActionCircle icon="chat" label="WhatsApp" tone={t.whatsapp} onPress={() => setSheet('whatsapp')} />
            <ActionCircle icon="sms" label="SMS" tone={t.brand} onPress={() => setSheet('sms')} />
            <ActionCircle icon="note" label="Remark" tone={Brand.gold} onPress={() => setSheet('remark')} />
          </View>

          <SirenBentoPair
            items={[
              {
                icon: 'call',
                tone: '#0E6954',
                label: 'Phone',
                value: displayPhone || `•••• ${lead.phoneLast4}`,
                subvalue: isUnmasked ? 'Direct PBX ready' : 'Masked outreach',
              },
              {
                icon: isUnmasked ? 'eye' : 'lock',
                tone: isUnmasked ? '#0E6954' : Brand.midnight,
                label: 'Share Mode',
                value: isUnmasked ? 'Revealed' : 'Masked',
                subvalue: 'FLAG_SECURE active',
              },
            ]}
          />

          {detailTab === 'profile' ? (
            <View style={{ gap: 14 }}>
              {isOwner && !revealed ? (
                <Button
                  label="Audited Co-Owner Reveal"
                  icon="eye"
                  tone="secondary"
                  onPress={() => setSheet('reveal')}
                  style={{ borderRadius: 18 }}
                />
              ) : null}

              <Card style={{ backgroundColor: '#F7FAF8', borderRadius: 22, gap: space.md }}>
                {[
                  ['Vault Ref', lead.vaultRef],
                  ['Client', isUnmasked ? displayName : 'Hidden by Betterway Vault'],
                  ['Phone', displayPhone || `•••• ${lead.phoneLast4}`],
                  ...(displayEmail ? [['Email', displayEmail]] : []),
                  ['Community', lead.communityArea],
                  ['Purpose', lead.mortgagePurpose],
                  ['Loan Band', lead.loanBand],
                  ['Source', lead.source],
                  ...(revealed?.privateDetails ? [['Private Details', revealed.privateDetails]] : []),
                ]
                  .filter(([, v]) => v)
                  .map(([k, v]) => (
                    <View key={k} style={{ flexDirection: 'row', gap: space.md }}>
                      <Txt variant="muted" style={{ width: 112 }}>
                        {k}
                      </Txt>
                      <Txt style={{ flex: 1 }}>{v}</Txt>
                    </View>
                  ))}
                {lead.advisorBrief ? (
                  <View style={{ gap: 4, marginTop: space.xs }}>
                    <Txt variant="label">Advisor brief</Txt>
                    <Txt>{lead.advisorBrief}</Txt>
                  </View>
                ) : null}
              </Card>
            </View>
          ) : localHistory.length === 0 ? (
            <Empty
              icon="note"
              title="Log every client touchpoint"
              body="After each masked call or message, add a structured remark with outcome and next follow-up date."
            />
          ) : (
            <View style={{ gap: 12 }}>
              {localHistory.map((it) => (
                <SirenActivityCard
                  key={it.key}
                  icon="note"
                  tone="#0E6954"
                  orgTitle={lead.vaultRef}
                  verifiedText="Recorded in Vault session"
                  metaRight={dateTime(it.at)}
                  badgeIcon="checkCircle"
                  badgeTone="#0E6954"
                  headline={it.head}
                  subtitle={it.text || 'Outreach logged'}
                  pills={['FLAG_SECURE', lead.status]}
                />
              ))}
            </View>
          )}
        </SirenMedallionSheet>
      </ScrollView>

      <View
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: 0,
          paddingHorizontal: 18,
          paddingTop: 10,
          paddingBottom: Math.max(insets.bottom, 14),
          backgroundColor: 'rgba(255,255,255,0.94)',
          borderTopWidth: 1,
          borderTopColor: '#EBF0EE',
        }}
      >
        <SirenActionCapsule
          label="Call Vault Client"
          icon="call"
          loading={busy}
          disabled={busy}
          onPress={() => void callVaultLead()}
        />
      </View>

      <Sheet visible={sheet === 'remark'} onClose={() => setSheet(null)} title="Add Vault remark">
        <Chips
          label="Outcome"
          options={boot?.remark_outcomes ?? ['Called', 'Connected', 'No Answer', 'Follow-Up', 'Note']}
          value={outcome}
          onChange={setOutcome}
        />
        <Field
          label="Remark"
          placeholder="Salary profile, DBR check, property stage, next callback…"
          value={body}
          onChangeText={setBody}
          multiline
          style={{ minHeight: 96, textAlignVertical: 'top' }}
        />
        <Chips label="Next follow-up" options={FOLLOW_UPS.map((f) => f.label)} value={follow} onChange={setFollow} />
        {follow !== 'None' ? (
          <Field label="Time (Dubai, 24h)" value={followTime} onChangeText={setFollowTime} placeholder="11:00" keyboardType="numbers-and-punctuation" />
        ) : null}
        <Button label="Save remark" icon="check" loading={busy} onPress={() => void saveRemark()} />
      </Sheet>

      <Sheet visible={sheet === 'sms' || sheet === 'whatsapp'} onClose={() => setSheet(null)} title={sheet === 'sms' ? 'Send Masked SMS' : 'Send Masked WhatsApp'}>
        {!isUnmasked ? (
          <Txt variant="muted">The client number stays masked. Betterway logs and dispatches your outreach securely.</Txt>
        ) : null}
        <Field
          label="Message"
          value={msg}
          onChangeText={setMsg}
          multiline
          placeholder="Hello, this is your Mortgage Advisor at Betterway Mortgages…"
          style={{ minHeight: 120, textAlignVertical: 'top' }}
        />
        <Button
          label="Send"
          icon="send"
          tone={sheet === 'sms' ? 'primary' : 'whatsapp'}
          loading={busy}
          disabled={!msg.trim()}
          onPress={() => void sendMsg()}
        />
      </Sheet>

      <Sheet visible={sheet === 'reveal'} onClose={() => setSheet(null)} title="Audited Co-Owner Reveal">
        <Txt variant="muted">Every unmask is permanently recorded in the Betterway Privacy Vault audit log.</Txt>
        <Field
          label="Audit reason"
          value={revealReason}
          onChangeText={setRevealReason}
          placeholder="e.g. Direct bank placement verification call"
        />
        <Button label="Reveal PII" icon="eye" loading={busy} disabled={revealReason.trim().length < 4} onPress={() => void revealPii()} />
      </Sheet>
    </View>
  );
}
