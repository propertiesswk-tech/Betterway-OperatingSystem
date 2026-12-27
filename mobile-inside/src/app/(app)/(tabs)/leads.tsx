import { router, useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { FlatList, RefreshControl, View } from 'react-native';

import { BwLive } from '../../../../modules/bw-live';
import { SirenActivityCard, SirenFilterPills, SirenTopBar } from '@/components/siren-ui';
import { Empty, ErrorNote, Loading, Screen, SearchBar } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { timeShort } from '@/lib/format';
import { useLive, useLiveConnected } from '@/lib/live';
import { statusTone } from '@/lib/status';
import { Brand, space, useTheme } from '@/lib/theme';
import type { VaultLead } from '@/lib/types';
import { useApi } from '@/lib/use-api';

type Tab = 'mine' | 'assign';

export default function Leads() {
  const t = useTheme();
  const { boot } = useAuth();
  const live = useLiveConnected();
  const canAssign = Boolean(boot?.permissions.can_assign_leads);
  const canCreate = Boolean(canAssign && boot?.permissions.can_create_leads);
  const myId = boot?.user.id;
  const [tab, setTab] = useState<Tab>('mine');
  const [q, setQ] = useState('');

  // Enforce ref-counted Android FLAG_SECURE while the Client Privacy Vault screen is focused.
  useFocusEffect(
    useCallback(() => {
      BwLive.acquireScreenSecure();
      return () => {
        BwLive.releaseScreenSecure();
      };
    }, []),
  );

  const vault = useApi<{ ok?: boolean; isOwner?: boolean; leads: VaultLead[] }>('/api/crm-vault/leads', { pollMs: 60_000 });
  useLive((e) => {
    if (e.event === 'inside' || e.event === 'notification' || e.event === 'notify') {
      void vault.reload();
    }
  });

  const allLeads = vault.data?.leads ?? [];
  const s = q.trim().toLowerCase();

  const myRows = useMemo(() => {
    const base = canAssign ? allLeads : allLeads.filter((r) => !myId || r.assignedUserId === myId);
    return base.filter(
      (r) => !s || `${r.vaultRef} ${r.clientName} ${r.communityArea} ${r.mortgagePurpose} ${r.status}`.toLowerCase().includes(s),
    );
  }, [allLeads, canAssign, myId, s]);

  const poolRows = useMemo(
    () =>
      allLeads.filter(
        (r) => !s || `${r.vaultRef} ${r.clientName} ${r.communityArea} ${r.status}`.toLowerCase().includes(s),
      ),
    [allLeads, s],
  );

  const unassignedCount = allLeads.filter((r) => !r.assignedUserId).length;

  return (
    <Screen>
      <SirenTopBar
        avatarName={boot?.user.name || 'Betterway'}
        avatarUser={boot?.user.id}
        avatarTone={Brand.midnight}
        online={live}
        onPressAvatar={() => router.navigate('/me')}
        eyebrow="Client Privacy Vault ▾"
        statusText={
          tab === 'mine'
            ? `${myRows.length} protected leads`
            : `${unassignedCount} waiting to assign`
        }
        statusIcon="shield"
        statusOnline
        rightIcon={canCreate ? 'plus' : undefined}
        rightLabel="New vault lead"
        onPressRight={canCreate ? () => router.push('/assign/new') : undefined}
      />

      <View style={{ paddingBottom: space.md, gap: 10 }}>
        {canAssign ? (
          <SirenFilterPills<Tab>
            value={tab}
            onChange={setTab}
            options={[
              { value: 'mine', label: 'Vault Leads', count: myRows.length || undefined, icon: 'shield' },
              { value: 'assign', label: 'Assign Pool', count: unassignedCount || undefined, icon: 'personAdd' },
            ]}
          />
        ) : null}
        <View style={{ paddingHorizontal: 18 }}>
          <SearchBar value={q} onChangeText={setQ} placeholder="Search Vault ref, community, purpose or status…" />
        </View>
      </View>

      {vault.loading ? (
        <Loading />
      ) : vault.error && !vault.data ? (
        <ErrorNote text={vault.error} onRetry={() => void vault.reload()} />
      ) : tab === 'mine' ? (
        <FlatList
          data={myRows}
          keyExtractor={(r) => String(r.id)}
          keyboardShouldPersistTaps="handled"
          ItemSeparatorComponent={() => <View style={{ height: 12 }} />}
          refreshControl={<RefreshControl refreshing={vault.refreshing} onRefresh={vault.refresh} tintColor={t.brand} />}
          contentContainerStyle={{ paddingHorizontal: 18, paddingBottom: 112 }}
          ListEmptyComponent={
            <Empty
              icon="leads"
              title="No assigned Vault leads"
              body="Protected mortgage leads assigned to you appear here with screen-capture protection enabled."
            />
          }
          renderItem={({ item }) => {
            const masked = item.shareMode !== 'unmasked';
            const headline = masked
              ? `${item.vaultRef} · ${item.communityArea || item.mortgagePurpose || 'Dubai'}`
              : item.clientName || item.vaultRef;
            return (
              <SirenActivityCard
                icon={masked ? 'shield' : 'leads'}
                tone={masked ? Brand.midnight : '#0E6954'}
                orgTitle={item.vaultRef}
                verifiedText={masked ? 'Number hidden' : 'Details shared with you'}
                metaRight={item.lastContactedAt ? timeShort(item.lastContactedAt) : 'New'}
                badgeIcon="shield"
                badgeTone={statusTone(item.status, t)}
                headline={headline}
                subtitle={
                  item.advisorBrief ||
                  [item.mortgagePurpose, item.loanBand, item.phone || `•••• ${item.phoneLast4}`]
                    .filter(Boolean)
                    .join(' · ') ||
                  'Tap to call & log structured Vault remarks'
                }
                pills={[
                  item.status,
                  item.mortgagePurpose || 'Mortgage',
                  item.loanBand || (masked ? 'Hidden' : 'Shared'),
                ]}
                unread={!item.lastContactedAt}
                onPress={() => router.push(`/lead/${item.id}`)}
              />
            );
          }}
        />
      ) : (
        <FlatList
          data={poolRows}
          keyExtractor={(r) => String(r.id)}
          keyboardShouldPersistTaps="handled"
          ItemSeparatorComponent={() => <View style={{ height: 12 }} />}
          refreshControl={<RefreshControl refreshing={vault.refreshing} onRefresh={vault.refresh} tintColor={t.brand} />}
          contentContainerStyle={{ paddingHorizontal: 18, paddingBottom: 112 }}
          ListEmptyComponent={
            <Empty
              icon="leads"
              title="Vault is empty"
              body="Add leads to the Client Privacy Vault using the + button above."
            />
          }
          renderItem={({ item }) => (
            <SirenActivityCard
              icon={item.assignedUserId ? 'leads' : 'personAdd'}
              tone={item.assignedUserId ? '#0E6954' : t.warning}
              orgTitle={item.vaultRef}
              verifiedText={item.assignedUserId ? `Assigned · Advisor #${item.assignedUserId}` : 'Unassigned · Ready to route'}
              metaRight={item.status}
              badgeIcon="shield"
              badgeTone={item.assignedUserId ? '#0E6954' : Brand.gold}
              headline={`${item.vaultRef} · ${item.communityArea || item.mortgagePurpose || 'Dubai'}`}
              subtitle={item.advisorBrief || `${item.shareMode === 'unmasked' ? 'Details shared' : 'Details hidden'} · ${item.source || 'Vault'}`}
              pills={[
                item.status,
                item.assignedUserId ? `Advisor #${item.assignedUserId}` : 'Unassigned',
                item.shareMode === 'unmasked' ? 'Shared' : 'Hidden',
              ]}
              unread={!item.assignedUserId}
              onPress={() => router.push(`/assign/${item.id}`)}
            />
          )}
        />
      )}
    </Screen>
  );
}
