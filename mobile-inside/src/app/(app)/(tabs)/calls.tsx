import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, FlatList, Linking, Pressable, RefreshControl, Text, View } from 'react-native';

import { Icon, type IconName } from '@/components/icon';
import { SirenActivityCard, SirenFilterPills, SirenTopBar } from '@/components/siren-ui';
import { Avatar, Button, Card, Empty, ErrorNote, Field, Loading, Screen, SearchBar, Sheet, tap, Txt } from '@/components/ui';
import { apiPost, errorText } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { startTeamCall } from '@/lib/calls/actions';
import { duration, timeShort } from '@/lib/format';
import { useLive, useLiveConnected } from '@/lib/live';
import { Brand, font, space, useTheme } from '@/lib/theme';
import type { PbxCall, TeamMember } from '@/lib/types';
import { useApi } from '@/lib/use-api';

type Filter = 'all' | 'missed';
type Mode = 'team' | 'line';
const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '+', '0', '⌫'] as const;

function callIcon(c: PbxCall): { icon: IconName; missed: boolean } {
  const state = String(c.event_state ?? '');
  const missed = c.direction === 'in' && /miss|no_answer|cancel|busy|fail/i.test(state);
  if (missed) return { icon: 'callMissed', missed: true };
  return { icon: c.direction === 'out' ? 'callOut' : 'callIn', missed: false };
}

function RoundIcon({ icon, label, tone, onPress }: { icon: IconName; label: string; tone?: string; onPress: () => void }) {
  const t = useTheme();
  const c = tone ?? t.brand;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={6}
      onPress={() => {
        tap();
        onPress();
      }}
      style={({ pressed }) => ({
        width: 42,
        height: 42,
        borderRadius: 21,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: pressed ? '#D6ECE5' : `${c}16`,
      })}
    >
      <Icon name={icon} size={19} color={c} />
    </Pressable>
  );
}

/** LiveKit 1:1 and group team voice/video calls over Wi-Fi or mobile data. */
function TeamCalls() {
  const t = useTheme();
  const { boot } = useAuth();
  const myId = boot?.user.id;
  const team = useApi<{ ok?: boolean; members: TeamMember[] }>('/api/team', { pollMs: 60_000 });
  const [q, setQ] = useState('');
  const s = q.trim().toLowerCase();
  const rows = (team.data?.members ?? [])
    .filter((p) => p.id !== myId && (!s || `${p.name} ${p.designation ?? ''} ${p.email}`.toLowerCase().includes(s)))
    .sort((a, b) => a.name.localeCompare(b.name));

  return (
    <>
      <View style={{ paddingHorizontal: 18, paddingBottom: space.md, gap: space.md }}>
        <SearchBar value={q} onChangeText={setQ} placeholder="Search Betterway team colleagues…" />
        <View style={{ flexDirection: 'row', gap: space.sm }}>
          <Button
            label="Group voice"
            icon="call"
            tone="primary"
            onPress={() => router.push({ pathname: '/call-people', params: { video: '0' } })}
            style={{ flex: 1, borderRadius: 18 }}
          />
          <Button
            label="Group video"
            icon="video"
            tone="secondary"
            onPress={() => router.push({ pathname: '/call-people', params: { video: '1' } })}
            style={{ flex: 1, borderRadius: 18, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E5ECE9' }}
          />
        </View>
      </View>
      {team.loading ? (
        <Loading />
      ) : team.error && !team.data ? (
        <ErrorNote text={team.error} onRetry={() => void team.reload()} />
      ) : (
        <FlatList
          data={rows}
          keyExtractor={(p) => String(p.id)}
          keyboardShouldPersistTaps="handled"
          ItemSeparatorComponent={() => <View style={{ height: 10 }} />}
          refreshControl={<RefreshControl refreshing={team.refreshing} onRefresh={team.refresh} tintColor={t.brand} />}
          contentContainerStyle={{ paddingHorizontal: 18, paddingBottom: 110 }}
          ListEmptyComponent={
            <Empty
              icon="team"
              title={q ? 'No colleagues found' : 'No colleagues available'}
              body="LiveKit team voice and video calls work over Wi-Fi and mobile data."
            />
          }
          renderItem={({ item }) => (
            <Card style={{ borderRadius: 24, padding: 16 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <Avatar name={item.name} size={46} online />
                <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                  <Text numberOfLines={1} style={{ fontFamily: font.bold, fontSize: 16, color: t.text }}>
                    {item.name}
                  </Text>
                  <Text numberOfLines={1} style={{ fontFamily: font.medium, fontSize: 13, color: t.textMuted }}>
                    {item.designation || 'Betterway Mortgages'}
                  </Text>
                </View>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <RoundIcon
                    icon="call"
                    label={`Voice call ${item.name}`}
                    onPress={() => void startTeamCall({ calleeId: item.id, title: item.name }, false)}
                  />
                  <RoundIcon
                    icon="video"
                    tone={Brand.midnight}
                    label={`Video call ${item.name}`}
                    onPress={() => void startTeamCall({ calleeId: item.id, title: item.name }, true)}
                  />
                </View>
              </View>
            </Card>
          )}
        />
      )}
    </>
  );
}

export default function Calls() {
  const t = useTheme();
  const { boot } = useAuth();
  const live = useLiveConnected();
  const [mode, setMode] = useState<Mode>('team');
  const [filter, setFilter] = useState<Filter>('all');
  const [pad, setPad] = useState(false);
  const [smsSheet, setSmsSheet] = useState(false);
  const [num, setNum] = useState('');
  const [smsText, setSmsText] = useState('');
  const [dialing, setDialing] = useState(false);
  const calls = useApi<{ ok?: boolean; calls: PbxCall[] }>('/api/pbx/cdrs', { pollMs: 30_000 });

  useLive((e) => {
    if (e.event === 'pbx' || e.event === 'notification') void calls.reload();
  });

  const rows = (calls.data?.calls ?? []).filter((c) => filter === 'all' || callIcon(c).missed);
  const ext = boot?.line.extension;

  const dial = async (to: string, contactName?: string) => {
    if (!to.trim()) return;
    setDialing(true);
    tap();
    try {
      const r = await apiPost<{ ok: boolean; callId?: string; status?: string; pbxConfigured?: boolean }>('/api/pbx/call', {
        to: to.trim(),
        ...(contactName ? { contact_name: contactName } : {}),
      });
      setPad(false);
      setNum('');
      void calls.reload();
      if (r.pbxConfigured) {
        Alert.alert(
          'Cloud PBX Call Initiated',
          `Ref ${r.callId || 'PBX'} (${r.status || 'initiated'}). Zadarma Cloud PBX is ringing your extension.`,
        );
      } else {
        const cleanTel = to.replace(/[^\d+*#]/g, '');
        if (cleanTel) {
          await Linking.openURL(`tel:${cleanTel}`).catch(() => {
            Alert.alert('Call Logged', `Logged outbound call to ${to.trim()} (${r.callId || 'CDR'}).`);
          });
        }
      }
    } catch (e) {
      Alert.alert('Could not place call', errorText(e));
    } finally {
      setDialing(false);
    }
  };

  const sendSms = async () => {
    if (!num.trim() || !smsText.trim()) return;
    setDialing(true);
    try {
      await apiPost('/api/pbx/sms', { to: num.trim(), message: smsText.trim() });
      setSmsSheet(false);
      setSmsText('');
      Alert.alert('SMS Queued', 'Your Cloud PBX SMS has been queued for delivery.');
    } catch (e) {
      Alert.alert('Could not send SMS', errorText(e));
    } finally {
      setDialing(false);
    }
  };

  const nameOf = (c: PbxCall) => c.contact_name || c.destination || c.caller_id || 'Unknown';

  const statusLine =
    mode === 'team'
      ? 'LiveKit HD Voice & Video'
      : ext
        ? `Zadarma Cloud PBX · Ext ${ext.number}`
        : boot?.line.pbx_configured
          ? 'Zadarma Cloud PBX · Ready'
          : 'Cloud PBX Dialer & History';

  return (
    <Screen>
      <SirenTopBar
        avatarName={boot?.user.name || 'Betterway'}
        avatarTone={Brand.midnight}
        online={live}
        onPressAvatar={() => router.navigate('/me')}
        eyebrow="Betterway Calling ▾"
        statusText={statusLine}
        statusIcon="call"
        statusOnline={live}
        rightIcon="dialpad"
        rightLabel="Open dial pad"
        onPressRight={() => {
          setMode('line');
          setPad(true);
        }}
      />

      <View style={{ paddingBottom: space.sm, gap: 8 }}>
        <SirenFilterPills<Mode>
          value={mode}
          onChange={setMode}
          options={[
            { value: 'team', label: 'Team LiveKit', icon: 'video' },
            { value: 'line', label: 'Cloud PBX Line', count: calls.data?.calls?.length || undefined, icon: 'call' },
          ]}
        />
        {mode === 'line' ? (
          <SirenFilterPills<Filter>
            value={filter}
            onChange={setFilter}
            options={[
              { value: 'all', label: 'All Calls' },
              { value: 'missed', label: 'Missed Calls', icon: 'callMissed' },
            ]}
          />
        ) : null}
      </View>

      {mode === 'team' ? (
        <TeamCalls />
      ) : calls.loading ? (
        <Loading />
      ) : calls.error && !calls.data ? (
        <ErrorNote text={calls.error} onRetry={() => void calls.reload()} />
      ) : (
        <FlatList
          data={rows}
          keyExtractor={(c) => String(c.id)}
          ItemSeparatorComponent={() => <View style={{ height: 12 }} />}
          refreshControl={<RefreshControl refreshing={calls.refreshing} onRefresh={calls.refresh} tintColor={t.brand} />}
          contentContainerStyle={{ paddingHorizontal: 18, paddingTop: 6, paddingBottom: 112 }}
          ListEmptyComponent={
            <Empty
              icon="call"
              title={filter === 'missed' ? 'No missed calls' : 'No PBX calls yet'}
              body="Calls made and received on Betterway Cloud PBX appear here."
            />
          }
          renderItem={({ item }) => {
            const ci = callIcon(item);
            const name = nameOf(item);
            const target = item.destination || item.caller_id || '';
            const dirLabel =
              item.direction === 'out'
                ? 'Outgoing'
                : item.direction === 'internal'
                  ? 'Internal'
                  : ci.missed
                    ? 'Missed'
                    : 'Incoming';
            return (
              <SirenActivityCard
                icon={ci.icon}
                tone={ci.missed ? t.danger : '#0E6954'}
                orgTitle="Zadarma Cloud PBX"
                verifiedText={item.lead_id ? 'Linked to Client Vault' : 'CDR Call Log'}
                metaRight={timeShort(item.created_at)}
                badgeIcon={ci.icon}
                badgeTone={ci.missed ? t.danger : '#0E6954'}
                headline={name}
                subtitle={target && target !== name ? target : 'Tap to return call or queue Cloud PBX SMS'}
                pills={[
                  dirLabel,
                  ...(item.duration ? [duration(item.duration)] : []),
                  ...(item.event_state ? [item.event_state] : []),
                ]}
                onPress={() => {
                  if (item.lead_id) {
                    router.push(`/lead/${item.lead_id}`);
                  } else if (target) {
                    Alert.alert(name, target, [
                      { text: 'Cancel', style: 'cancel' },
                      {
                        text: 'Send SMS',
                        onPress: () => {
                          setNum(target);
                          setSmsSheet(true);
                        },
                      },
                      { text: 'Call back', onPress: () => void dial(target, item.contact_name || undefined) },
                    ]);
                  }
                }}
              />
            );
          }}
        />
      )}

      <Sheet visible={pad} onClose={() => setPad(false)} title="Cloud PBX Dial Pad">
        <Text
          style={{
            fontFamily: font.bold,
            fontSize: 30,
            textAlign: 'center',
            color: t.text,
            minHeight: 42,
            letterSpacing: 1,
            fontVariant: ['tabular-nums'],
          }}
        >
          {num || ' '}
        </Text>
        <Txt variant="muted" style={{ textAlign: 'center', marginBottom: space.md }}>
          Zadarma Cloud PBX rings your extension first, then bridges the client number.
        </Txt>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: space.md }}>
          {KEYS.map((k) => (
            <Pressable
              key={k}
              accessibilityLabel={k === '⌫' ? 'Delete' : k}
              onPress={() => {
                tap();
                setNum((n) => (k === '⌫' ? n.slice(0, -1) : (n + k).slice(0, 20)));
              }}
              onLongPress={() => k === '⌫' && setNum('')}
              style={({ pressed }) => ({
                width: '28%',
                height: 60,
                borderRadius: 30,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: pressed ? t.brandSoft : '#FFFFFF',
                borderWidth: 1,
                borderColor: '#E5ECE9',
              })}
            >
              <Text style={{ fontFamily: font.semibold, fontSize: 25, color: t.text }}>{k}</Text>
            </Pressable>
          ))}
        </View>
        <View style={{ flexDirection: 'row', gap: space.sm, marginTop: space.md }}>
          <Button
            label="SMS"
            icon="sms"
            tone="secondary"
            disabled={!num || dialing}
            onPress={() => {
              setPad(false);
              setSmsSheet(true);
            }}
            style={{ flex: 1 }}
          />
          <Button
            label={dialing ? 'Calling…' : 'Call'}
            icon="call"
            tone="success"
            disabled={!num || dialing}
            onPress={() => void dial(num)}
            style={{ flex: 2 }}
          />
        </View>
      </Sheet>

      <Sheet visible={smsSheet} onClose={() => setSmsSheet(false)} title="Send Cloud PBX SMS">
        <Field label="Recipient number" value={num} onChangeText={setNum} keyboardType="phone-pad" placeholder="+971 5x xxx xxxx" />
        <Field label="Message" value={smsText} onChangeText={setSmsText} multiline placeholder="Hello from Betterway Mortgages…" />
        <Button label="Send SMS" icon="send" loading={dialing} disabled={!num.trim() || !smsText.trim()} onPress={() => void sendSms()} />
      </Sheet>
    </Screen>
  );
}
