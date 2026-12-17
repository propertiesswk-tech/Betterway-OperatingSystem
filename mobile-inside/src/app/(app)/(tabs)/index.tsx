import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { FlatList, RefreshControl, ScrollView, View } from 'react-native';

import {
  SirenActivityCard,
  SirenFeaturedCard,
  SirenFilterPills,
  SirenReminderHero,
  SirenSectionHeader,
  SirenTopBar,
} from '@/components/siren-ui';
import { Empty, ErrorNote, Loading, Screen } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { timeShort } from '@/lib/format';
import { useLive, useLiveConnected } from '@/lib/live';
import { Brand, useTheme } from '@/lib/theme';
import type { ChatThread, VaultLead } from '@/lib/types';
import { useApi } from '@/lib/use-api';

type Tab = 'team' | 'whatsapp';
type PillKey = 'team' | 'whatsapp' | 'calls' | 'desk';

export default function Chats() {
  const t = useTheme();
  const { boot, hasPerm } = useAuth();
  const live = useLiveConnected();
  const [tab, setTab] = useState<Tab>('team');
  const [q, setQ] = useState('');

  const showCalls = hasPerm('tools.meetings_pbx_inside');
  const showLeads = hasPerm(['cases.crm_vault_assign', 'crm.leads_create_edit', 'crm.leads_view_all']);
  const showDesk = Boolean(boot?.permissions.advisor_desk ?? true) && hasPerm(['mortgage.eligibility_run', 'crm.cold_calling_desk']);

  const threadsRes = useApi<{ ok?: boolean; threads: ChatThread[] }>('/api/chat/threads', { pollMs: live ? 0 : 15_000 });
  const vaultRes = useApi<{ ok?: boolean; leads: VaultLead[] }>(tab === 'whatsapp' ? '/api/crm-vault/leads' : null, {
    pollMs: live ? 60_000 : 25_000,
  });

  useLive((e) => {
    if (e.event === 'chat') void threadsRes.reload();
    if ((e.event === 'notification' || e.event === 'notify') && tab === 'whatsapp') void vaultRes.reload();
  });

  const allThreads = threadsRes.data?.threads ?? [];
  const teamRows = useMemo(() => {
    const s = q.trim().toLowerCase();
    return allThreads.filter(
      (r) => !r.archived && (!s || `${r.title} ${r.description ?? ''}`.toLowerCase().includes(s)),
    );
  }, [allThreads, q]);

  const waLeads = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (vaultRes.data?.leads ?? []).filter(
      (l) => !s || `${l.vaultRef} ${l.clientName} ${l.communityArea} ${l.mortgagePurpose}`.toLowerCase().includes(s),
    );
  }, [vaultRes.data, q]);

  const heroSubtitle = useMemo(() => {
    const linePart = boot?.line.extension ? `PBX Ext ${boot.line.extension.number}` : 'Cloud PBX Ready';
    const eiborPart = boot?.eibor?.threeMonth
      ? `3M EIBOR ${Number(boot.eibor.threeMonth).toFixed(2)}%`
      : 'Dubai GST';
    return `${linePart} · ${eiborPart}`;
  }, [boot?.eibor?.threeMonth, boot?.line.extension]);

  const filterOptions = useMemo(
    () => [
      { value: 'team' as PillKey, label: 'Team Chats', count: teamRows.length || undefined, icon: 'inbox' as const },
      { value: 'whatsapp' as PillKey, label: 'Client WhatsApp', icon: 'chat' as const },
      ...(showCalls ? [{ value: 'calls' as PillKey, label: 'LiveKit Calls', icon: 'call' as const }] : []),
      ...(showDesk ? [{ value: 'desk' as PillKey, label: 'Advisor Desk', icon: 'desk' as const }] : []),
    ],
    [showCalls, showDesk, teamRows.length],
  );

  const handleSelectPill = (next: PillKey) => {
    if (next === 'team' || next === 'whatsapp') {
      setTab(next);
      return;
    }
    if (next === 'calls') {
      router.navigate('/calls');
      return;
    }
    router.navigate('/desk');
  };

  const listHeader = (
    <View style={{ paddingBottom: 6 }}>
      <SirenReminderHero
        icon="clock"
        title="Live Alert & Desk"
        subtitle={heroSubtitle}
        searchValue={q}
        onChangeSearch={setQ}
        searchPlaceholder={tab === 'team' ? 'Search team chats & channels…' : 'Search client WhatsApp Vault…'}
        onPressFilter={showDesk ? () => router.navigate('/desk') : () => router.push('/new-chat')}
        filterLabel="Open Advisor Desk"
      />

      <View style={{ marginTop: 12 }}>
        <SirenFilterPills<PillKey> options={filterOptions} value={tab} onChange={handleSelectPill} />
      </View>

      <SirenSectionHeader
        title="Recommended"
        actionLabel={showDesk ? 'See all »' : undefined}
        onPressAction={showDesk ? () => router.navigate('/desk') : undefined}
      />

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal: 18, gap: 14, paddingBottom: 4 }}
      >
        <SirenFeaturedCard
          featured
          icon="video"
          orgTitle="LiveKit HD Rooms"
          orgSubtitle="Team Voice & Video"
          badgeLabel="Live"
          pinIcon="flag"
          headline="Start 1:1 or Group Call"
          subtitle="Encrypted HD voice & video rooms over Wi-Fi or mobile data"
          avatars={['Advisory Desk', 'Operations', 'Underwriting']}
          extraCount={5}
          ctaLabel="Call ↗"
          onPress={() =>
            showCalls
              ? router.push({ pathname: '/call-people', params: { video: '0' } })
              : router.push('/new-chat')
          }
        />

        {showDesk ? (
          <SirenFeaturedCard
            featured={false}
            icon="desk"
            orgTitle="Advisor Desk"
            orgSubtitle="12-Stage Pipeline"
            badgeLabel="Today"
            pinIcon="pin"
            headline="Bank Logins, Valuations & NOCs"
            subtitle="Track daily UAE mortgage cases, bank submissions & trustee dates"
            avatars={['Mortgage Desk', 'Bank Login']}
            ctaLabel="Open ↗"
            onPress={() => router.navigate('/desk')}
          />
        ) : null}

        {showLeads ? (
          <SirenFeaturedCard
            featured={false}
            icon="shield"
            orgTitle="Client Privacy Vault"
            orgSubtitle="Screen Protected"
            badgeLabel="FLAG_SECURE"
            pinIcon="shield"
            headline="Protected Client Vault"
            subtitle="FLAG_SECURE masked calls, WhatsApp outreach & structured remarks"
            avatars={['Privacy Vault', 'Audit']}
            ctaLabel="Vault ↗"
            onPress={() => router.navigate('/leads')}
          />
        ) : null}
      </ScrollView>

      <SirenSectionHeader
        title="Latest Conversations"
        actionLabel="New chat »"
        onPressAction={() => router.push('/new-chat')}
      />
    </View>
  );

  return (
    <Screen>
      <SirenTopBar
        avatarName={boot?.user.name || 'Betterway'}
        avatarTone={Brand.midnight}
        online={live}
        onPressAvatar={() => router.navigate('/me')}
        eyebrow="Betterway Inside ▾"
        statusText={live ? 'Live · Connected to OS' : 'Reconnecting…'}
        statusIcon="wifi"
        statusOnline={live}
        onPressContext={() => router.navigate('/me')}
        rightIcon="plus"
        rightLabel="New chat"
        unreadCount={boot?.counts.unread_notifications ?? 0}
        onPressRight={() => router.push('/new-chat')}
      />

      {tab === 'team' ? (
        <FlatList
          data={threadsRes.loading && !threadsRes.data ? [] : teamRows}
          keyExtractor={(r) => String(r.id)}
          keyboardShouldPersistTaps="handled"
          ListHeaderComponent={listHeader}
          refreshControl={<RefreshControl refreshing={threadsRes.refreshing} onRefresh={threadsRes.refresh} tintColor={t.brand} />}
          contentContainerStyle={{ paddingBottom: 112 }}
          ItemSeparatorComponent={() => <View style={{ height: 12 }} />}
          ListEmptyComponent={
            threadsRes.loading ? (
              <Loading />
            ) : threadsRes.error && !threadsRes.data ? (
              <ErrorNote text={threadsRes.error} onRetry={() => void threadsRes.reload()} />
            ) : (
              <Empty
                icon="inbox"
                title="No team chats yet"
                body="Start a 1:1 or group conversation with Betterway colleagues."
              />
            )
          }
          renderItem={({ item }) => {
            const kindLabel = item.kind === 'dm' ? '1:1 Direct' : item.kind === 'channel' ? 'Broadcast Channel' : 'Advisory Group';
            return (
              <SirenActivityCard
                style={{ marginHorizontal: 18 }}
                avatarName={item.title || 'BW'}
                tone={item.kind === 'group' ? Brand.midnight : '#0E6954'}
                orgTitle={kindLabel}
                verifiedText={item.pinned ? 'Pinned workspace thread' : 'Encrypted Betterway Inside'}
                metaRight={timeShort(item.created_at)}
                badgeIcon={item.pinned ? 'pin' : item.muted ? 'bellOff' : 'chat'}
                badgeTone={item.pinned ? Brand.gold : '#0E6954'}
                headline={item.title || 'Mortgage Team Chat'}
                subtitle={
                  item.description ||
                  (item.kind === 'dm'
                    ? 'Direct message with colleague'
                    : item.kind === 'channel'
                      ? 'Official mortgage desk announcements'
                      : 'Real-time team collaboration room')
                }
                pills={[
                  kindLabel,
                  item.pinned ? 'Pinned' : 'Live SSE',
                  item.muted ? 'Muted' : 'Instant Push',
                ]}
                onPress={() => router.push({ pathname: '/chat/[id]', params: { id: String(item.id), title: item.title } })}
              />
            );
          }}
        />
      ) : (
        <FlatList
          data={vaultRes.loading && !vaultRes.data ? [] : waLeads}
          keyExtractor={(r) => String(r.id)}
          keyboardShouldPersistTaps="handled"
          ListHeaderComponent={listHeader}
          refreshControl={<RefreshControl refreshing={vaultRes.refreshing} onRefresh={vaultRes.refresh} tintColor={t.brand} />}
          contentContainerStyle={{ paddingBottom: 112 }}
          ItemSeparatorComponent={() => <View style={{ height: 12 }} />}
          ListEmptyComponent={
            vaultRes.loading ? (
              <Loading />
            ) : vaultRes.error && !vaultRes.data ? (
              <ErrorNote text={vaultRes.error} onRetry={() => void vaultRes.reload()} />
            ) : (
              <Empty
                icon="chat"
                title="No WhatsApp conversations"
                body="Assigned Client Vault leads ready for masked WhatsApp outreach appear here."
              />
            )
          }
          renderItem={({ item }) => (
            <SirenActivityCard
              style={{ marginHorizontal: 18 }}
              icon="chat"
              tone={t.whatsapp}
              orgTitle={`${item.vaultRef} · Client Vault`}
              verifiedText="FLAG_SECURE masked WhatsApp"
              metaRight={item.lastContactedAt ? timeShort(item.lastContactedAt) : 'Vault'}
              badgeIcon="shield"
              badgeTone="#0E6954"
              headline={`${item.vaultRef} · ${item.communityArea || item.mortgagePurpose || 'Dubai'}`}
              subtitle={item.advisorBrief || `Masked WhatsApp outreach (${item.phone || `•••• ${item.phoneLast4}`})`}
              pills={[
                item.status || 'Assigned',
                item.mortgagePurpose || 'Mortgage',
                item.loanBand || 'Masked Vault',
              ]}
              onPress={() =>
                router.push({
                  pathname: '/wa/[waId]',
                  params: { waId: `vault:${item.id}`, name: `${item.vaultRef} · ${item.communityArea || 'Client'}` },
                })
              }
            />
          )}
        />
      )}
    </Screen>
  );
}
