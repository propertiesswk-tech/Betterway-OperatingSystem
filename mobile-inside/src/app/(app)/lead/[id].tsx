import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, RefreshControl, ScrollView, View } from 'react-native';

import { BwLive } from '../../../../modules/bw-live';
import { ActionCircle, Button, Card, Chips, Empty, Field, Header, Loading, Pill, SectionTitle, Sheet, Txt } from '@/components/ui';
import { apiPost, errorText } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { dateTime, dubaiDate, dubaiIso } from '@/lib/format';
import { statusTone } from '@/lib/status';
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

interface RevealedPii {
  clientName: string;
  phone: string;
  email: string;
  privateDetails: string;
}

export default function LeadDetail() {
  const t = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { boot, refreshBoot } = useAuth();
  const vault = useApi<{ ok?: boolean; isOwner?: boolean; leads: VaultLead[] }>('/api/crm-vault/leads');
  const lead = (vault.data?.leads ?? []).find((r) => String(r.id) === String(id));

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
        <Header title="Vault Lead" onBack={() => router.back()} />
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
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <Header
        title={displayName}
        subtitle={isUnmasked ? `${lead.vaultRef} · FLAG_SECURE active` : 'Protected Vault lead · number hidden'}
        onBack={() => router.back()}
      />
      <ScrollView
        contentContainerStyle={{ paddingBottom: 48 }}
        refreshControl={<RefreshControl refreshing={vault.refreshing} onRefresh={vault.refresh} />}
      >
        <View style={{ padding: space.xl, gap: space.lg }}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            <Pill label={lead.status} tone={statusTone(lead.status, t)} />
            <Pill label={lead.mortgagePurpose || 'Mortgage'} />
            <Pill label={isUnmasked ? 'Unmasked' : 'Masked Vault'} tone={isUnmasked ? t.success : Brand.midnight} />
          </View>
          <View style={{ flexDirection: 'row', justifyContent: 'space-around' }}>
            <ActionCircle icon="call" label="Call" tone={t.success} onPress={() => void callVaultLead()} disabled={busy} />
            <ActionCircle icon="chat" label="WhatsApp" tone={t.whatsapp} onPress={() => setSheet('whatsapp')} />
            <ActionCircle icon="sms" label="SMS" tone={t.brand} onPress={() => setSheet('sms')} />
            <ActionCircle icon="note" label="Remark" tone={Brand.gold} onPress={() => setSheet('remark')} />
          </View>
          {isOwner && !revealed ? (
            <Button label="Audited Co-Owner Reveal" icon="eye" tone="secondary" onPress={() => setSheet('reveal')} />
          ) : null}
        </View>

        <SectionTitle>Mortgage Vault Profile</SectionTitle>
        <Card style={{ marginHorizontal: space.lg, gap: space.md }}>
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
            <View style={{ gap: 4, marginTop: space.sm }}>
              <Txt variant="label">Advisor brief</Txt>
              <Txt>{lead.advisorBrief}</Txt>
            </View>
          ) : null}
        </Card>

        <SectionTitle>Session activity & remarks</SectionTitle>
        {localHistory.length === 0 ? (
          <Empty
            icon="note"
            title="Log every client touchpoint"
            body="After each masked call or message, add a structured remark with outcome and next follow-up date."
          />
        ) : (
          <View style={{ paddingHorizontal: space.lg, gap: space.md }}>
            {localHistory.map((it) => (
              <Card key={it.key} style={{ gap: 4 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: space.sm }}>
                  <Txt variant="label" style={{ flex: 1 }}>
                    {it.head}
                  </Txt>
                  <Txt variant="small">{dateTime(it.at)}</Txt>
                </View>
                {it.text ? <Txt>{it.text}</Txt> : null}
              </Card>
            ))}
          </View>
        )}
      </ScrollView>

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
