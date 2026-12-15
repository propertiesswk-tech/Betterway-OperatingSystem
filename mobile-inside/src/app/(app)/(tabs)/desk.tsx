import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';

import { Icon, type IconName } from '@/components/icon';
import { Card, Empty, ErrorNote, Header, HeaderButton, Loading, Pill, Screen, SectionTitle, Segmented, Sheet, Stat, Txt } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { aed, clock, dateTime } from '@/lib/format';
import { useLive } from '@/lib/live';
import { statusTone } from '@/lib/status';
import { Brand, font, radius, space, useTheme } from '@/lib/theme';
import type { DeskEntry, DeskKind, DeskMeta, DeskToday } from '@/lib/types';
import { useApi } from '@/lib/use-api';

type DeskTab = 'today' | 'board' | 'team';

const KIND_ICON: Record<DeskKind, IconName> = {
  case: 'pipeline',
  bank_login: 'bank',
  valuation: 'building',
  noc: 'doc',
  contact: 'personAdd',
};

const KIND_LABEL: Record<DeskKind, string> = {
  case: 'Mortgage Case',
  bank_login: 'Bank Login',
  valuation: 'Valuation',
  noc: 'NOC / Trustee',
  contact: 'Client / Agent Contact',
};

function EntryRow({ e }: { e: DeskEntry }) {
  const t = useTheme();
  return (
    <Pressable
      onPress={() => router.push(`/desk/${e.id}`)}
      style={({ pressed }) => ({
        flexDirection: 'row',
        gap: space.md,
        alignItems: 'center',
        padding: space.lg,
        backgroundColor: pressed ? t.surfaceAlt : t.surface,
        borderRadius: radius.md,
        borderWidth: 1,
        borderColor: t.border,
      })}
    >
      <View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: t.brandSoft, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name={KIND_ICON[e.kind] ?? 'desk'} size={20} color={t.brand} />
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Text numberOfLines={1} style={{ fontFamily: font.semibold, fontSize: 15, color: t.text }}>
          {e.title}
        </Text>
        <Text numberOfLines={1} style={{ fontFamily: font.regular, fontSize: 13, color: t.textMuted }}>
          {[
            KIND_LABEL[e.kind] ?? e.kind,
            e.bank_name,
            e.loan_amount_aed ? aed(e.loan_amount_aed) : '',
            e.scheduled_at ? clock(e.scheduled_at) : '',
          ]
            .filter(Boolean)
            .join(' · ')}
        </Text>
      </View>
      <Pill label={e.status} tone={statusTone(e.status, t)} />
    </Pressable>
  );
}

export default function Desk() {
  const t = useTheme();
  const { boot } = useAuth();
  const supervisor = Boolean(boot?.permissions.advisor_desk_supervisor);
  const [view, setView] = useState<DeskTab>('today');
  const [add, setAdd] = useState(false);

  const todayPath = view === 'team' && supervisor ? '/api/advisor-desk/today?scope=team' : '/api/advisor-desk/today';
  const today = useApi<DeskToday>(todayPath, { pollMs: 60_000 });
  const meta = useApi<DeskMeta>('/api/advisor-desk/meta');
  const allEntries = useApi<{ ok: boolean; entries: DeskEntry[] }>(view === 'board' ? '/api/advisor-desk/entries' : null);

  useLive((e) => {
    if (e.event === 'inside' || e.event === 'notification') {
      void today.reload();
      if (view === 'board') void allEntries.reload();
    }
  });

  const d = today.data;
  const stages = meta.data?.stages ?? [];
  const boardEntries = allEntries.data?.entries ?? d?.entries ?? [];

  return (
    <Screen>
      <Header
        title="Advisor Desk"
        subtitle={d ? `Dubai · ${d.todayDubai}` : 'Cases, bank logins, valuations & NOCs'}
        right={<HeaderButton icon="plus" label="Add entry" onPress={() => setAdd(true)} />}
      />
      <View style={{ padding: space.lg }}>
        <Segmented<DeskTab>
          value={view}
          onChange={setView}
          options={[
            { value: 'today', label: 'Today' },
            { value: 'board', label: 'Pipeline' },
            ...(supervisor ? [{ value: 'team' as const, label: 'Team' }] : []),
          ]}
        />
      </View>

      {today.loading ? (
        <Loading />
      ) : today.error && !d ? (
        <ErrorNote text={today.error} onRetry={() => void today.reload()} />
      ) : !d ? null : (
        <ScrollView
          refreshControl={
            <RefreshControl
              refreshing={today.refreshing}
              onRefresh={() => {
                void today.refresh();
                if (view === 'board') void allEntries.refresh();
              }}
            />
          }
          contentContainerStyle={{ paddingBottom: 48 }}
        >
          {view === 'today' || view === 'team' ? (
            <>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md, paddingHorizontal: space.lg }}>
                <Stat label="Today entries" value={d.counts.total} />
                <Stat label="Loan volume" value={aed(d.totalLoanVolumeAed)} tone={t.brand} />
              </View>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md, paddingHorizontal: space.lg, marginTop: space.md }}>
                <Stat label="Cases" value={d.counts.case} />
                <Stat label="Bank logins" value={d.counts.bank_login} />
                <Stat label="Valuations" value={d.counts.valuation} />
                <Stat label="NOCs" value={d.counts.noc} />
              </View>

              <SectionTitle>{view === 'team' ? 'Team activity today' : 'Scheduled & active today'}</SectionTitle>
              <View style={{ paddingHorizontal: space.lg, gap: space.sm }}>
                {d.entries.length ? (
                  d.entries.map((e) => <EntryRow key={e.id} e={e} />)
                ) : (
                  <Empty
                    icon="desk"
                    title="Nothing logged yet today"
                    body="Tap + to log a mortgage case, bank login, property valuation, NOC/trustee milestone, or client contact."
                  />
                )}
              </View>
            </>
          ) : (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: space.lg, gap: space.md }}>
              {(stages.length ? stages : [{ code: '01_ENQUIRY', order: 1, label: 'Enquiry', shortLabel: '01 Enquiry', accentHex: Brand.midnight }]).map((st) => {
                const deals = boardEntries.filter((e) => (e.stage || '01_ENQUIRY') === st.code && (e.kind === 'case' || e.kind === 'bank_login'));
                return (
                  <View key={st.code} style={{ width: 264, gap: space.sm }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: space.sm }}>
                      <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: st.accentHex ?? st.color ?? Brand.gold }} />
                      <Txt variant="label" style={{ flex: 1 }}>
                        {st.shortLabel || st.label}
                      </Txt>
                      <Txt variant="small">{deals.length}</Txt>
                    </View>
                    {deals.length ? (
                      deals.map((e) => (
                        <Card key={e.id} onPress={() => router.push(`/desk/${e.id}`)} style={{ gap: 4 }}>
                          <Txt variant="label" numberOfLines={2}>
                            {e.title}
                          </Txt>
                          <Txt variant="small">
                            {[e.bank_name, e.loan_amount_aed ? aed(e.loan_amount_aed) : '', e.ltv_pct ? `${e.ltv_pct}% LTV` : '']
                              .filter(Boolean)
                              .join(' · ') || e.purpose}
                          </Txt>
                          {e.next_step_at ? (
                            <Txt variant="small" color={t.warning}>
                              Next: {dateTime(e.next_step_at)}
                            </Txt>
                          ) : null}
                        </Card>
                      ))
                    ) : (
                      <View style={{ borderWidth: 1, borderStyle: 'dashed', borderColor: t.border, borderRadius: radius.md, padding: space.lg }}>
                        <Txt variant="small">No cases in this stage</Txt>
                      </View>
                    )}
                  </View>
                );
              })}
            </ScrollView>
          )}
        </ScrollView>
      )}

      <Sheet visible={add} onClose={() => setAdd(false)} title="Add to Advisor Desk">
        {(Object.keys(KIND_LABEL) as DeskKind[]).map((k) => (
          <Pressable
            key={k}
            onPress={() => {
              setAdd(false);
              router.push({ pathname: '/desk/[id]', params: { id: 'new', kind: k } });
            }}
            style={({ pressed }) => ({
              flexDirection: 'row',
              alignItems: 'center',
              gap: space.lg,
              padding: space.lg,
              borderRadius: radius.md,
              backgroundColor: pressed ? t.surfaceAlt : t.surface,
              borderWidth: 1,
              borderColor: t.border,
            })}
          >
            <Icon name={KIND_ICON[k]} size={22} color={t.brand} />
            <Txt variant="label">{KIND_LABEL[k]}</Txt>
          </Pressable>
        ))}
      </Sheet>
    </Screen>
  );
}
