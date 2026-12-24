import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { Alert, FlatList, Linking, Pressable, RefreshControl, StyleSheet, TextInput, View } from 'react-native';

import { Icon } from '@/components/icon';
import { SirenActivityCard, SirenFilterPills } from '@/components/siren-ui';
import { Button, EmptyState, ErrorBanner, Row, ScreenHeader, Segmented, Skeleton, success, warn } from '@/components/ui';
import { api } from '@/lib/api';
import { callNumber } from '@/lib/contact';
import { aed, humanize, timeAgo } from '@/lib/format';
import { STAGES, stageOf } from '@/lib/stages';
import { fontFor, space, useTheme } from '@/lib/theme';
import type { Lead, MortgageCase } from '@/lib/types';
import { useApi } from '@/lib/use-api';

type View_ = 'cases' | 'leads';

export default function Pipeline() {
  const t = useTheme();
  const params = useLocalSearchParams<{ stage?: string; view?: string }>();
  const [view, setView] = useState<View_>(params.view === 'leads' ? 'leads' : 'cases');
  const [stage, setStage] = useState<string | null>(params.stage ?? null);
  const [q, setQ] = useState('');

  // Deep links from the Command screen (funnel rows, KPI tiles) re-target this tab (adjust-state-on-prop-change).
  const linkKey = `${params.stage ?? ''}|${params.view ?? ''}`;
  const [seenLink, setSeenLink] = useState(linkKey);
  if (linkKey !== seenLink) {
    setSeenLink(linkKey);
    if (params.stage) {
      setView('cases');
      setStage(params.stage);
    } else if (params.view === 'leads') setView('leads');
  }

  const cases = useApi<{ cases: MortgageCase[] }>(view === 'cases' ? '/cases' : null, { pollMs: 90_000, areas: ['cases'] });
  const leads = useApi<{ leads: Lead[]; todayCount?: number }>(view === 'leads' ? '/leads' : null, { pollMs: 90_000, areas: ['leads'] });
  const active = view === 'cases' ? cases : leads;

  const needle = q.trim().toLowerCase();
  const caseList = useMemo(
    () =>
      (cases.data?.cases ?? []).filter(
        (c) =>
          (!stage || c.stage_code === stage) &&
          (!needle || `${c.borrower_name} ${c.case_code} ${c.community} ${c.developer}`.toLowerCase().includes(needle)),
      ),
    [cases.data, stage, needle],
  );
  const leadList = useMemo(
    () =>
      (leads.data?.leads ?? []).filter(
        (l) => !needle || `${l.contact_name} ${l.reference_code} ${l.source_channel}`.toLowerCase().includes(needle),
      ),
    [leads.data, needle],
  );

  const stagePills = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const c of cases.data?.cases ?? []) counts[c.stage_code] = (counts[c.stage_code] ?? 0) + 1;
    return [
      { key: '__all__', label: 'All Stages', count: cases.data?.cases.length },
      ...STAGES.map((s) => ({
        key: s.code,
        label: s.shortLabel,
        count: counts[s.code] ?? 0,
      })),
    ];
  }, [cases.data]);

  const header = (
    <View>
      <ScreenHeader
        subtitle={
          view === 'cases'
            ? `${cases.data?.cases.length ?? '–'} open mortgage cases`
            : `${leads.data?.todayCount ?? 0} new leads today`
        }
        title="Mortgage cases"
        right={
          <Row style={{ gap: space.sm }}>
            <Button small title="My day" kind="secondary" onPress={() => router.push('/day-log')} />
            <Button small title="Lead" icon="plus" onPress={() => router.push('/new-lead')} />
          </Row>
        }
      />
      <View style={{ paddingHorizontal: space.xl, gap: space.md }}>
        <Segmented<View_>
          value={view}
          onChange={setView}
          options={[
            { value: 'cases', label: 'Mortgage cases' },
            { value: 'leads', label: 'Leads' },
          ]}
        />

        <View style={styles.frostedSearch}>
          <Icon name="search" size={18} color="#47534F" />
          <TextInput
            value={q}
            onChangeText={setQ}
            placeholder={view === 'cases' ? 'Search borrower, BW-REF, community…' : 'Search name, reference, source…'}
            placeholderTextColor="#7A8682"
            accessibilityLabel="Search pipeline"
            style={styles.searchInput}
            clearButtonMode="while-editing"
            autoCorrect={false}
          />
          {q ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Clear search"
              hitSlop={8}
              onPress={() => setQ('')}
              style={styles.clearBtn}>
              <Icon name="close" size={14} color="#47534F" />
            </Pressable>
          ) : (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Eligibility"
              hitSlop={8}
              onPress={() => router.push('/calculator')}
              style={styles.calcBtn}>
              <Icon name="calculator" size={16} color="#0E6954" />
            </Pressable>
          )}
        </View>

        {active.error ? <ErrorBanner message={active.error.message} onRetry={active.reload} /> : null}
      </View>

      {view === 'cases' ? (
        <SirenFilterPills
          items={stagePills}
          selectedKey={stage ?? '__all__'}
          onSelect={(key) => setStage(key === '__all__' || key === stage ? null : key)}
          contentContainerStyle={{ paddingHorizontal: space.xl, paddingVertical: space.md }}
        />
      ) : (
        <View style={{ height: space.md }} />
      )}

      {active.loading && !active.data ? (
        <View style={{ paddingHorizontal: space.xl, gap: space.md }}>
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} height={116} />
          ))}
        </View>
      ) : null}
    </View>
  );

  const refresh = <RefreshControl refreshing={active.refreshing} onRefresh={active.refresh} tintColor={t.brand} />;
  const empty = active.loading ? undefined : active.error?.status === 403 ? (
    <EmptyState icon="lock" title="Pipeline not in your role" body="Ask an owner if you need access." />
  ) : (
    <EmptyState
      icon="pipeline"
      title={needle || stage ? 'No matches' : 'Nothing here yet'}
      body={needle || stage ? 'Try clearing your filter or search query.' : undefined}
    />
  );

  if (view === 'leads') {
    return (
      <FlatList
        style={{ flex: 1, backgroundColor: t.bg }}
        data={leadList}
        keyExtractor={(l) => l.id}
        ListHeaderComponent={header}
        ListEmptyComponent={empty}
        refreshControl={refresh}
        contentContainerStyle={{ paddingBottom: 130 }}
        ItemSeparatorComponent={() => <View style={{ height: 12 }} />}
        renderItem={({ item: l }) => (
          <View style={{ paddingHorizontal: space.xl }}>
            <SirenActivityCard
              icon="personAdd"
              accentColor={/won|converted/i.test(l.status) ? '#0E6954' : /lost|junk/i.test(l.status) ? '#B91C1C' : '#0E6954'}
              eyebrow={`${l.reference_code} · Lead`}
              rightLabel={timeAgo(l.created_at)}
              headline={l.contact_name}
              subtitle={`${l.contact_phone_masked}${l.property_price_aed ? ` · Property ${aed(l.property_price_aed)}` : ''}`}
              tags={[humanize(l.status), l.source_channel, l.received_date_dubai || 'Dubai']}
              bookmarked={/won|converted|qualified/i.test(l.status)}
              onPress={() => {
                const canCall = Boolean(l.contact_phone && !/[•*]/.test(l.contact_phone));
                Alert.alert(
                  `${l.reference_code} · ${l.contact_name}`,
                  `Status: ${humanize(l.status)}\nSource: ${l.source_channel}`,
                  [
                    {
                      text: 'Convert to 12-Stage Case',
                      onPress: () => {
                        void api<{ case?: MortgageCase }>(`/api/pipeline/leads/${l.id}/convert`, { body: {} })
                          .then((res) => {
                            success();
                            leads.reload();
                            cases.reload();
                            setView('cases');
                            if (res.case?.id) {
                              router.push({ pathname: '/case/[id]', params: { id: res.case.id } });
                            }
                          })
                          .catch((err) => {
                            warn();
                            Alert.alert('Conversion failed', (err as Error).message);
                          });
                      },
                    },
                    ...(canCall
                      ? [{ text: 'Call Lead', onPress: () => void callNumber(l.contact_phone, l.contact_name) }]
                      : []),
                    { text: 'Close', style: 'cancel' as const },
                  ],
                );
              }}
            />
          </View>
        )}
      />
    );
  }

  return (
    <FlatList
      style={{ flex: 1, backgroundColor: t.bg }}
      data={caseList}
      keyExtractor={(c) => c.id}
      ListHeaderComponent={header}
      ListEmptyComponent={empty}
      refreshControl={refresh}
      contentContainerStyle={{ paddingBottom: 130 }}
      ItemSeparatorComponent={() => <View style={{ height: 12 }} />}
      renderItem={({ item: c }) => {
        const st = stageOf(c.stage_code);
        const location = [c.community, c.emirate].filter(Boolean).join(', ') || 'Dubai';
        return (
          <View style={{ paddingHorizontal: space.xl }}>
            <SirenActivityCard
              icon="bank"
              accentColor={st.accentHex || '#0E6954'}
              eyebrow={`${c.case_code} · ${st.ownerDesk}`}
              rightLabel={timeAgo(c.updated_at)}
              headline={c.borrower_name}
              subtitle={`${aed(c.requested_loan_aed)} loan · Property ${aed(c.property_price_aed)}`}
              tags={[`${String(st.order).padStart(2, '0')} ${st.shortLabel}`, c.mortgage_type, location]}
              bookmarked={st.order >= 6}
              onPress={() => router.push({ pathname: '/case/[id]', params: { id: c.id } })}
            />
          </View>
        );
      }}
    />
  );
}

const styles = StyleSheet.create({
  frostedSearch: {
    height: 52,
    borderRadius: 18,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E5EBE8',
    paddingLeft: 14,
    paddingRight: 7,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    shadowColor: '#070E1A',
    shadowOpacity: 0.05,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },
  searchInput: {
    flex: 1,
    height: '100%',
    color: '#070E1A',
    fontSize: 15,
    fontFamily: fontFor(500),
  },
  clearBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: '#EFF4F2',
    alignItems: 'center',
    justifyContent: 'center',
  },
  calcBtn: {
    width: 38,
    height: 38,
    borderRadius: 13,
    backgroundColor: '#E3F2EE',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
