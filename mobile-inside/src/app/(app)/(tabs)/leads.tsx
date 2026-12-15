import { router, useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { FlatList, RefreshControl, View } from 'react-native';

import { BwLive } from '../../../../modules/bw-live';
import { Icon } from '@/components/icon';
import { Avatar, Divider, Empty, ErrorNote, Header, HeaderButton, ListRow, Loading, Pill, Screen, SearchBar, Segmented } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { timeShort } from '@/lib/format';
import { useLive } from '@/lib/live';
import { statusTone } from '@/lib/status';
import { Brand, space, useTheme } from '@/lib/theme';
import type { VaultLead } from '@/lib/types';
import { useApi } from '@/lib/use-api';

type Tab = 'mine' | 'assign';

export default function Leads() {
  const t = useTheme();
  const { boot } = useAuth();
  const canAssign = Boolean(boot?.permissions.can_assign_leads);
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
      <Header
        title="Client Vault"
        subtitle={
          tab === 'mine'
            ? `${myRows.length} protected leads · FLAG_SECURE active`
            : `${unassignedCount} waiting to assign · FLAG_SECURE active`
        }
        right={
          canAssign && boot?.permissions.can_create_leads ? (
            <HeaderButton icon="plus" label="New vault lead" onPress={() => router.push('/assign/new')} />
          ) : undefined
        }
      />
      <View style={{ padding: space.lg, gap: space.md }}>
        {canAssign ? (
          <Segmented<Tab>
            value={tab}
            onChange={setTab}
            options={[
              { value: 'mine', label: 'Vault leads', count: myRows.length || undefined },
              { value: 'assign', label: 'Assign', count: unassignedCount || undefined },
            ]}
          />
        ) : null}
        <SearchBar value={q} onChangeText={setQ} placeholder="Search by ref, area, purpose or status" />
      </View>

      {vault.loading ? (
        <Loading />
      ) : vault.error && !vault.data ? (
        <ErrorNote text={vault.error} onRetry={() => void vault.reload()} />
      ) : tab === 'mine' ? (
        <FlatList
          data={myRows}
          keyExtractor={(r) => String(r.id)}
          ItemSeparatorComponent={() => <Divider />}
          refreshControl={<RefreshControl refreshing={vault.refreshing} onRefresh={vault.refresh} />}
          contentContainerStyle={{ paddingBottom: 48 }}
          ListEmptyComponent={
            <Empty
              icon="leads"
              title="No assigned Vault leads"
              body="Protected mortgage leads assigned to you appear here with screen-capture protection enabled."
            />
          }
          renderItem={({ item }) => {
            const masked = item.shareMode !== 'unmasked';
            const title = masked
              ? `${item.vaultRef} · ${item.communityArea || item.mortgagePurpose}`
              : item.clientName || item.vaultRef;
            return (
              <ListRow
                title={title}
                subtitle={[item.mortgagePurpose, item.loanBand, item.phone].filter(Boolean).join(' · ') || item.advisorBrief || 'Tap to call & log remarks'}
                meta={item.lastContactedAt ? timeShort(item.lastContactedAt) : 'New'}
                bold={!item.lastContactedAt}
                left={<Avatar name={masked ? item.vaultRef.replace(/\W/g, '') : title} tone={masked ? Brand.midnight : t.brand} />}
                right={
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    {masked ? <Icon name="shield" size={14} color={Brand.gold} /> : null}
                    <Pill label={item.status} tone={statusTone(item.status, t)} />
                  </View>
                }
                onPress={() => router.push(`/lead/${item.id}`)}
              />
            );
          }}
        />
      ) : (
        <FlatList
          data={poolRows}
          keyExtractor={(r) => String(r.id)}
          ItemSeparatorComponent={() => <Divider />}
          refreshControl={<RefreshControl refreshing={vault.refreshing} onRefresh={vault.refresh} />}
          contentContainerStyle={{ paddingBottom: 48 }}
          ListEmptyComponent={
            <Empty
              icon="leads"
              title="Vault is empty"
              body="Add leads to the Client Privacy Vault using the + button above."
            />
          }
          renderItem={({ item }) => (
            <ListRow
              title={`${item.vaultRef} · ${item.communityArea || item.mortgagePurpose}`}
              subtitle={item.assignedUserId ? `Assigned (Advisor #${item.assignedUserId}) · ${item.shareMode}` : 'Unassigned · In Vault'}
              meta={item.status}
              bold={!item.assignedUserId}
              left={<Avatar name={item.assignedUserId ? `A${item.assignedUserId}` : '?'} tone={item.assignedUserId ? t.brand : t.warning} />}
              onPress={() => router.push(`/assign/${item.id}`)}
            />
          )}
        />
      )}
    </Screen>
  );
}
