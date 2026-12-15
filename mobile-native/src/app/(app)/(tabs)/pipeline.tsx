import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { FlatList, RefreshControl, ScrollView, TextInput, View } from 'react-native';

import { Badge, Button, Card, Chip, EmptyState, ErrorBanner, Row, ScreenHeader, Segmented, Skeleton, Txt } from '@/components/ui';
import { aed, humanize, timeAgo } from '@/lib/format';
import { STAGES, stageOf } from '@/lib/stages';
import { Icon } from '@/components/icon';
import { fontFor, radius, space, useTheme } from '@/lib/theme';
import { useApi } from '@/lib/use-api';
import type { Lead, MortgageCase } from '@/lib/types';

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

  const cases = useApi<{ cases: MortgageCase[] }>(view === 'cases' ? '/pipeline/cases' : null, { pollMs: 90_000 });
  const leads = useApi<{ leads: Lead[]; todayCount: number }>(view === 'leads' ? '/crm/leads' : null, { pollMs: 90_000 });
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
    () => (leads.data?.leads ?? []).filter((l) => !needle || `${l.contact_name} ${l.reference_code} ${l.source_channel}`.toLowerCase().includes(needle)),
    [leads.data, needle],
  );
  const counts = useMemo(() => {
    const m: Record<string, number> = {};
    for (const c of cases.data?.cases ?? []) m[c.stage_code] = (m[c.stage_code] ?? 0) + 1;
    return m;
  }, [cases.data]);

  const header = (
    <View>
      <ScreenHeader
        subtitle={view === 'cases' ? `${cases.data?.cases.length ?? '–'} live cases` : `${leads.data?.todayCount ?? 0} new today`}
        title="Pipeline"
        right={
          <Row style={{ gap: space.sm }}>
            <Button small title="My day" kind="secondary" onPress={() => router.push('/day-log')} />
            <Button small title="Enquiry" icon="plus" onPress={() => router.push('/new-lead')} />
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
        <Row style={{ backgroundColor: t.surfaceAlt, borderRadius: radius.pill, paddingHorizontal: space.lg, height: 50 }}>
          <Icon name="search" size={18} color={t.text} />
          <TextInput
            value={q}
            onChangeText={setQ}
            placeholder={view === 'cases' ? 'Search client, case, community' : 'Search name, reference, source'}
            placeholderTextColor={t.textFaint}
            accessibilityLabel="Search pipeline"
            style={{ flex: 1, height: 50, color: t.text, fontSize: 16, fontFamily: fontFor(500) }}
            clearButtonMode="while-editing"
            autoCorrect={false}
          />
        </Row>
        {active.error ? <ErrorBanner message={active.error.message} onRetry={active.reload} /> : null}
      </View>
      {view === 'cases' ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm, paddingHorizontal: space.xl, paddingVertical: space.md }}>
          <Chip label="All" selected={!stage} onPress={() => setStage(null)} count={cases.data?.cases.length} />
          {STAGES.map((s) => (
            <Chip key={s.code} label={s.shortLabel} color={s.accentHex} selected={stage === s.code} count={counts[s.code] ?? 0} onPress={() => setStage(stage === s.code ? null : s.code)} />
          ))}
        </ScrollView>
      ) : (
        <View style={{ height: space.md }} />
      )}
      {active.loading && !active.data ? (
        <View style={{ paddingHorizontal: space.xl, gap: space.md }}>
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} height={92} />
          ))}
        </View>
      ) : null}
    </View>
  );

  const refresh = <RefreshControl refreshing={active.refreshing} onRefresh={active.refresh} tintColor={t.primary} />;
  const empty = active.loading ? undefined : active.error?.status === 403 ? (
    <EmptyState icon="lock" title="Pipeline not in your role" body="Ask an owner if you need access." />
  ) : (
    <EmptyState icon="pipeline" title={needle || stage ? 'No matches' : 'Nothing here yet'} body={needle || stage ? 'Try a different filter.' : undefined} />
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
        contentContainerStyle={{ paddingBottom: 120 }}
        ItemSeparatorComponent={() => <View style={{ height: space.sm }} />}
        renderItem={({ item: l }) => (
          <View style={{ paddingHorizontal: space.xl }}>
            <Card>
              <Row>
                <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                  <Txt variant="bodyStrong" numberOfLines={1}>
                    {l.contact_name}
                  </Txt>
                  <Txt variant="caption" tone="muted" numberOfLines={1}>
                    {l.reference_code} · {l.source_channel} · {l.contact_phone_masked}
                  </Txt>
                </View>
                <View style={{ alignItems: 'flex-end', gap: 4, flexShrink: 0 }}>
                  <Badge label={humanize(l.status)} tone={/won|converted/i.test(l.status) ? 'success' : /lost|junk/i.test(l.status) ? 'danger' : 'info'} />
                  <Txt variant="caption" tone="faint">
                    {timeAgo(l.created_at)}
                  </Txt>
                </View>
              </Row>
            </Card>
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
      contentContainerStyle={{ paddingBottom: 120 }}
      ItemSeparatorComponent={() => <View style={{ height: space.sm }} />}
      renderItem={({ item: c }) => {
        const st = stageOf(c.stage_code);
        return (
          <View style={{ paddingHorizontal: space.xl }}>
            <Card onPress={() => router.push({ pathname: '/case/[id]', params: { id: c.id } })}>
              <Row style={{ alignItems: 'flex-start' }}>
                <View style={{ width: 4, alignSelf: 'stretch', borderRadius: 2, backgroundColor: st.accentHex }} />
                <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                  <Row style={{ justifyContent: 'space-between', gap: 8 }}>
                    <Txt variant="bodyStrong" numberOfLines={1} style={{ flex: 1, minWidth: 0 }}>
                      {c.borrower_name}
                    </Txt>
                    <Txt variant="bodyStrong" style={{ flexShrink: 0 }}>{aed(c.requested_loan_aed)}</Txt>
                  </Row>
                  <Txt variant="caption" tone="muted" numberOfLines={1}>
                    {c.case_code} · {c.mortgage_type}
                  </Txt>
                  <Row style={{ gap: 6, marginTop: 4, flexWrap: 'wrap' }}>
                    <Badge label={`${String(st.order).padStart(2, '0')} ${st.shortLabel}`} tone="info" />
                    <Txt variant="caption" tone="faint" numberOfLines={1} style={{ flex: 1, minWidth: 60 }}>
                      {[c.community, c.emirate].filter(Boolean).join(', ')}
                    </Txt>
                    <Txt variant="caption" tone="faint" style={{ flexShrink: 0 }}>
                      {timeAgo(c.updated_at)}
                    </Txt>
                  </Row>
                </View>
              </Row>
            </Card>
          </View>
        );
      }}
    />
  );
}
