import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, RefreshControl, ScrollView, View } from 'react-native';

import { Icon, type IconName } from '@/components/icon';
import { SirenActivityCard, SirenBentoPair, SirenFilterPills, SirenSectionHeader, SirenTopBar } from '@/components/siren-ui';
import { Card, Empty, ErrorNote, Loading, Screen, Sheet, Stat, Txt } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { aed, clock, dateTime } from '@/lib/format';
import { useLive, useLiveConnected } from '@/lib/live';
import { statusTone } from '@/lib/status';
import { Brand, space, useTheme } from '@/lib/theme';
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

export default function Desk() {
  const t = useTheme();
  const { boot } = useAuth();
  const live = useLiveConnected();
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
      <SirenTopBar
        avatarName={boot?.user.name || 'Betterway'}
        avatarUser={boot?.user.id}
        avatarTone={Brand.midnight}
        online={live}
        onPressAvatar={() => router.navigate('/me')}
        eyebrow="Advisor Desk ▾"
        statusText={d ? `Dubai · ${d.todayDubai}` : 'Cases, Bank Logins, Valuations & NOCs'}
        statusIcon="desk"
        statusOnline={live}
        rightIcon="plus"
        rightLabel="Add entry"
        onPressRight={() => setAdd(true)}
      />

      <View style={{ paddingBottom: space.sm }}>
        <SirenFilterPills<DeskTab>
          value={view}
          onChange={setView}
          options={[
            { value: 'today', label: 'Today', count: d?.counts.total || undefined, icon: 'clock' },
            { value: 'board', label: '12-Stage Pipeline', icon: 'pipeline' },
            ...(supervisor ? [{ value: 'team' as const, label: 'Team Desk', icon: 'team' as const }] : []),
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
              tintColor={t.brand}
              onRefresh={() => {
                void today.refresh();
                if (view === 'board') void allEntries.refresh();
              }}
            />
          }
          contentContainerStyle={{ paddingBottom: 112 }}
        >
          {view === 'today' || view === 'team' ? (
            <>
              <View style={{ paddingHorizontal: 18, paddingTop: 6, gap: 12 }}>
                <SirenBentoPair
                  items={[
                    {
                      icon: 'desk',
                      tone: '#0E6954',
                      label: 'Today Entries',
                      value: String(d.counts.total),
                      subvalue: `${d.counts.case} mortgage cases`,
                    },
                    {
                      icon: 'money',
                      tone: Brand.gold,
                      label: 'Loan Volume',
                      value: aed(d.totalLoanVolumeAed),
                      subvalue: 'Active UAE pipeline',
                    },
                  ]}
                />
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
                  <Stat label="Cases" value={d.counts.case} />
                  <Stat label="Bank logins" value={d.counts.bank_login} />
                  <Stat label="Valuations" value={d.counts.valuation} />
                  <Stat label="NOCs" value={d.counts.noc} />
                </View>
              </View>

              <SirenSectionHeader
                title={view === 'team' ? 'Team Activity Today' : 'Scheduled & Active Today'}
                actionLabel="Add + »"
                onPressAction={() => setAdd(true)}
              />

              <View style={{ paddingHorizontal: 18, gap: 12 }}>
                {d.entries.length ? (
                  d.entries.map((e) => (
                    <SirenActivityCard
                      key={e.id}
                      icon={KIND_ICON[e.kind] ?? 'desk'}
                      tone="#0E6954"
                      orgTitle={KIND_LABEL[e.kind] ?? e.kind}
                      verifiedText={e.bank_name ? `${e.bank_name} · ${e.stage || 'Active'}` : 'Betterway Advisor Desk'}
                      metaRight={e.scheduled_at ? clock(e.scheduled_at) : undefined}
                      badgeIcon="flag"
                      badgeTone={statusTone(e.status, t)}
                      headline={e.title}
                      subtitle={
                        [e.community, e.project, e.next_step].filter(Boolean).join(' · ') ||
                        e.purpose ||
                        'Tap to update milestone & bank notes'
                      }
                      pills={[
                        e.status,
                        ...(e.loan_amount_aed ? [aed(e.loan_amount_aed)] : []),
                        ...(e.bank_name ? [e.bank_name] : e.purpose ? [e.purpose] : []),
                      ]}
                      onPress={() => router.push(`/desk/${e.id}`)}
                    />
                  ))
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
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ paddingHorizontal: 18, paddingTop: 8, gap: 14 }}
            >
              {(stages.length
                ? stages
                : [{ code: '01_ENQUIRY', order: 1, label: 'Enquiry', shortLabel: '01 Enquiry', accentHex: Brand.midnight }]
              ).map((st) => {
                const deals = boardEntries.filter(
                  (e) => (e.stage || '01_ENQUIRY') === st.code && (e.kind === 'case' || e.kind === 'bank_login'),
                );
                return (
                  <View key={st.code} style={{ width: 272, gap: 10 }}>
                    <View
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: space.sm,
                        backgroundColor: '#FFFFFF',
                        borderRadius: 18,
                        paddingHorizontal: 14,
                        paddingVertical: 10,
                        borderWidth: 1,
                        borderColor: '#E6ECE9',
                      }}
                    >
                      <View
                        style={{
                          width: 10,
                          height: 10,
                          borderRadius: 5,
                          backgroundColor: st.accentHex ?? st.color ?? Brand.gold,
                        }}
                      />
                      <Txt variant="label" style={{ flex: 1 }}>
                        {st.shortLabel || st.label}
                      </Txt>
                      <Txt variant="small">{deals.length}</Txt>
                    </View>
                    {deals.length ? (
                      deals.map((e) => (
                        <Card key={e.id} onPress={() => router.push(`/desk/${e.id}`)} style={{ gap: 6, borderRadius: 22 }}>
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
                      <View
                        style={{
                          borderWidth: 1,
                          borderStyle: 'dashed',
                          borderColor: t.border,
                          borderRadius: 20,
                          padding: space.lg,
                          backgroundColor: 'rgba(255,255,255,0.45)',
                        }}
                      >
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
              borderRadius: 20,
              backgroundColor: pressed ? t.surfaceAlt : t.surface,
              borderWidth: 1,
              borderColor: '#E5ECE9',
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
