import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { RefreshControl, ScrollView, View } from 'react-native';

import type { IconName } from '@/components/icon';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorBanner,
  IconBubble,
  KpiTile,
  SectionHeader,
  Segmented,
  Skeleton,
  Txt,
  type Tone,
} from '@/components/ui';
import { aed } from '@/lib/format';
import { PIPELINE_STAGES } from '@/lib/shared/workflow';
import { space, useTheme } from '@/lib/theme';
import { useApi } from '@/lib/use-api';

export type DeskKind = 'case' | 'bank_login' | 'valuation' | 'noc' | 'contact';

export interface AdvisorDeskEntry {
  id: number;
  kind: DeskKind;
  user_id: number;
  title: string;
  purpose: string;
  stage: string;
  status: string;
  contact_name: string;
  contact_phone: string;
  contact_email: string;
  community: string;
  project: string;
  bank_name: string;
  property_value_aed: number | null;
  loan_amount_aed: number | null;
  ltv_pct: number | null;
  scheduled_at: string | null;
  context: string;
  outcome: string;
  next_step: string;
  next_step_at: string | null;
  created_at: string;
}

interface TodayResponse {
  ok: boolean;
  todayDubai: string;
  counts: Record<DeskKind, number> & { total: number };
  totalLoanVolumeAed: number;
  entries: AdvisorDeskEntry[];
}

interface AllEntriesResponse {
  ok: boolean;
  count: number;
  entries: AdvisorDeskEntry[];
}

export const KIND_ICON: Record<DeskKind, IconName> = {
  case: 'pipeline',
  bank_login: 'bank',
  valuation: 'home',
  noc: 'doc',
  contact: 'personAdd',
};

export const KIND_LABEL: Record<DeskKind, string> = {
  case: 'New Case',
  bank_login: 'Bank Login',
  valuation: 'Valuation',
  noc: 'NOC / Trustee',
  contact: 'Contact',
};

const formatWhen = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString('en-GB', {
        timeZone: 'Asia/Dubai',
        day: '2-digit',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      })
    : '';

const statusTone = (status: string): Tone => {
  if (/completed|approved|disbursed/i.test(status)) return 'success';
  if (/cancel|rejected|declined/i.test(status)) return 'danger';
  if (/pending|in progress/i.test(status)) return 'warning';
  return 'info';
};

function EntryRow({ entry }: { entry: AdvisorDeskEntry }) {
  const t = useTheme();
  const sub = [
    KIND_LABEL[entry.kind] ?? entry.kind,
    entry.contact_name,
    entry.bank_name,
    entry.loan_amount_aed ? aed(entry.loan_amount_aed) : '',
    entry.ltv_pct ? `${entry.ltv_pct}% LTV` : '',
    entry.scheduled_at ? formatWhen(entry.scheduled_at) : '',
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <Card
      onPress={() => router.push({ pathname: '/desk/[id]', params: { id: String(entry.id) } })}
      style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
      <IconBubble name={KIND_ICON[entry.kind] ?? 'pipeline'} color={t.brand} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Txt variant="bodyStrong" numberOfLines={1}>
          {entry.title}
        </Txt>
        <Txt variant="caption" tone="muted" numberOfLines={1}>
          {sub || entry.community || 'Advisor Desk entry'}
        </Txt>
      </View>
      <Badge label={entry.status || 'Open'} tone={statusTone(entry.status || '')} />
    </Card>
  );
}

export default function AdvisorDeskScreen() {
  const t = useTheme();
  const [view, setView] = useState<'today' | 'board'>('today');
  const today = useApi<TodayResponse>('/api/advisor-desk/today', { areas: ['cases'], pollMs: 60_000 });
  const all = useApi<AllEntriesResponse>(view === 'board' ? '/api/advisor-desk/entries' : null, { areas: ['cases'], pollMs: 60_000 });
  const d = today.data;

  const activeRefresh = view === 'board' ? all.refresh : today.refresh;
  const isRefreshing = view === 'board' ? all.refreshing : today.refreshing;

  const caseEntries = (all.data?.entries ?? d?.entries ?? []).filter((e) => e.kind === 'case' || Boolean(e.stage));

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: t.bg }}
      contentContainerStyle={{ padding: space.xl, gap: space.lg, paddingBottom: 80 }}
      refreshControl={<RefreshControl refreshing={isRefreshing} onRefresh={activeRefresh} tintColor={t.brand} />}>
      <Stack.Screen options={{ title: 'Advisor Desk' }} />
      <Txt tone="muted">
        {d ? `Dubai mortgage desk · ${d.todayDubai}` : 'Cases, bank logins, valuations, NOCs and client contacts.'}
      </Txt>

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        {(Object.keys(KIND_LABEL) as DeskKind[]).map((k) => (
          <Button
            key={k}
            small
            kind="secondary"
            icon="plus"
            title={KIND_LABEL[k]}
            onPress={() => router.push({ pathname: '/desk/[id]', params: { id: 'new', kind: k } })}
          />
        ))}
      </View>

      <Segmented
        value={view}
        onChange={setView}
        options={[
          { value: 'today', label: 'Today' },
          { value: 'board', label: 'Pipeline board' },
        ]}
      />

      {today.error && !d ? <ErrorBanner message={today.error.message} onRetry={today.reload} /> : null}

      {!d ? (
        <Skeleton height={220} />
      ) : view === 'today' ? (
        <>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md }}>
            <KpiTile label="Today's items" value={String(d.counts.total)} icon="pipeline" onPress={() => setView('board')} />
            <KpiTile label="Loan volume" value={d.totalLoanVolumeAed ? aed(d.totalLoanVolumeAed) : 'AED 0'} icon="money" tone={t.success} />
            <KpiTile label="Bank logins" value={String(d.counts.bank_login)} icon="bank" />
            <KpiTile label="Valuations" value={String(d.counts.valuation)} icon="home" />
          </View>

          <SectionHeader title="Today on your desk" />
          {d.entries.length ? (
            d.entries.map((entry) => <EntryRow key={entry.id} entry={entry} />)
          ) : (
            <EmptyState
              icon="note"
              title="Nothing logged yet today"
              body="Tap a button above to log a new mortgage case, bank login, valuation, NOC, or contact."
            />
          )}
        </>
      ) : all.error && !all.data ? (
        <ErrorBanner message={all.error.message} onRetry={all.reload} />
      ) : caseEntries.length === 0 ? (
        <EmptyState
          icon="pipeline"
          title="No mortgage cases on your board"
          body="Tap New Case or Bank Login above to log your first deal onto the 12-stage UAE pipeline board."
        />
      ) : (
        PIPELINE_STAGES.map((stage) => {
          const items = caseEntries.filter((e) => e.stage === stage.code);
          if (!items.length) return null;
          return (
            <View key={stage.code} style={{ gap: space.sm }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, marginTop: space.sm }}>
                <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: stage.accentHex }} />
                <Txt variant="bodyStrong" style={{ flex: 1 }}>
                  {stage.order}. {stage.label}
                </Txt>
                <Txt variant="caption" tone="muted">
                  {items.length}
                </Txt>
              </View>
              {items.map((entry) => (
                <EntryRow key={entry.id} entry={entry} />
              ))}
            </View>
          );
        })
      )}
    </ScrollView>
  );
}
