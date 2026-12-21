import { useMemo, useState } from 'react';
import { RefreshControl, ScrollView, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { FollowUpCard, type FollowUp } from '@/components/follow-up-card';
import { KeyboardScroll } from '@/components/keyboard-scroll';
import { Chip, EmptyState, ErrorBanner, Segmented, Skeleton, Txt } from '@/components/ui';
import { radius, space, useTheme } from '@/lib/theme';
import { useApi } from '@/lib/use-api';

type FollowUps = {
  today: string;
  team: boolean;
  canTeam: boolean;
  overdue: FollowUp[];
  dueToday: FollowUp[];
  upcoming: FollowUp[];
  unscheduled: FollowUp[];
  types: string[];
  outcomes: string[];
  statuses: string[];
};
type Bucket = 'overdue' | 'dueToday' | 'upcoming' | 'unscheduled';
const BUCKETS: [Bucket, string][] = [
  ['overdue', 'Overdue'],
  ['dueToday', 'Today'],
  ['upcoming', 'Upcoming'],
  ['unscheduled', 'No date'],
];

/** Follow-ups on enquiries: who is due, the full contact history, and logging the next step. */
export default function FollowUpsScreen() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const [scope, setScope] = useState<'mine' | 'team'>('mine');
  const list = useApi<FollowUps>(`/follow-ups${scope === 'team' ? '?scope=team' : ''}`, { pollMs: 120_000, areas: ['leads'] });
  const d = list.data;
  const [picked, setPicked] = useState<Bucket | null>(null);
  const [q, setQ] = useState('');
  const bucket: Bucket = picked ?? (d && d.overdue.length ? 'overdue' : 'dueToday');

  const items = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (d?.[bucket] ?? []).filter((i) => !needle || `${i.name} ${i.ref} ${i.phone} ${i.source}`.toLowerCase().includes(needle));
  }, [d, bucket, q]);

  return (
    <KeyboardScroll
      style={{ flex: 1, backgroundColor: t.bg }}
      contentContainerStyle={{ padding: space.xl, paddingBottom: Math.max(insets.bottom, space.xl) + space.xxl, gap: space.lg }}
      keyboardShouldPersistTaps="handled"
      refreshControl={<RefreshControl refreshing={list.refreshing} onRefresh={list.refresh} tintColor={t.primary} />}>
      <View>
        <Txt variant="title">Follow-ups</Txt>
        <Txt variant="caption" tone="muted">
          {scope === 'team' ? 'All open enquiries' : 'Your open enquiries'}, by next follow-up date
        </Txt>
      </View>
      {d?.canTeam ? (
        <Segmented
          value={scope}
          onChange={setScope}
          options={[
            { value: 'mine', label: 'Mine' },
            { value: 'team', label: 'Team' },
          ]}
        />
      ) : null}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm }}>
        {BUCKETS.map(([k, label]) => (
          <Chip
            key={k}
            label={label}
            count={d ? d[k].length : undefined}
            color={k === 'overdue' && d?.overdue.length ? t.danger : undefined}
            selected={bucket === k}
            onPress={() => setPicked(k)}
          />
        ))}
      </ScrollView>
      <TextInput
        value={q}
        onChangeText={setQ}
        placeholder="Search name, reference, phone…"
        placeholderTextColor={t.textFaint}
        autoCorrect={false}
        style={{ backgroundColor: t.surfaceAlt, color: t.text, borderRadius: radius.md, paddingHorizontal: 14, paddingVertical: 10 }}
      />
      {list.error ? <ErrorBanner message={list.error.message} onRetry={list.reload} /> : null}
      {!d ? (
        <Skeleton height={200} />
      ) : items.length === 0 ? (
        <EmptyState icon="checkCircle" title="Nothing here" body={bucket === 'overdue' ? 'No overdue follow-ups.' : undefined} />
      ) : (
        items.map((i) => <FollowUpCard key={i.id} item={i} lists={d} showOwner={d.team} onSaved={list.reload} />)
      )}
    </KeyboardScroll>
  );
}

