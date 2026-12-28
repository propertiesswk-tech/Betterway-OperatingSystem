import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, RefreshControl, ScrollView, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/components/icon';
import { KeyboardScroll } from '@/components/keyboard-scroll';
import { ManyLines } from '@/components/many-lines';
import { Badge, Button, Card, Chip, EmptyState, ErrorBanner, Row, SectionHeader, Skeleton, success, Txt, warn } from '@/components/ui';
import { WorkItemForm } from '@/components/work-item-form';
import { LinePhone, NumberReached } from '@/components/work-line';
import { api } from '@/lib/api';
import { dayLabel, shiftDate } from '@/lib/format';
import { EMPTY_WORK, itemLine, kindMeta, PLAN_STATE_META, reached, workBody, type PlanItem, type WorkKind, type WorkValues } from '@/lib/staff-day';
import { radius, space, useTheme } from '@/lib/theme';
import { useApi } from '@/lib/use-api';

type DayPlan = {
  today: string;
  date: string;
  nextWorkDate: string;
  minDate: string;
  maxDate: string;
  user: { id: string; name: string };
  self: boolean;
  canEdit: boolean;
  items: PlanItem[];
  upcoming: { date: string; count: number }[];
  needReason: PlanItem[];
};

/**
 * The plan for the next working day, in the same sections as daily work. On the day, work logged against an item
 * marks it done; anything left open is shown to the manager as not done, with the reason given here.
 */
export default function DayPlanScreen() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ userId?: string; date?: string }>();
  const [date, setDate] = useState(params.date ?? '');
  const qs = [params.userId ? `userId=${encodeURIComponent(params.userId)}` : '', date ? `date=${encodeURIComponent(date)}` : ''].filter(Boolean).join('&');
  const plan = useApi<DayPlan>(`/day-plan${qs ? `?${qs}` : ''}`, { areas: ['day'] });
  const p = plan.data;

  const [kind, setKind] = useState<WorkKind>('CALL');
  const [values, setValues] = useState<WorkValues>(EMPTY_WORK);
  const [busy, setBusy] = useState(false);

  const add = async () => {
    if (!p) return;
    setBusy(true);
    try {
      await api('/day-plan', { body: { date: p.date, kind, ...workBody(values) } });
      success();
      setValues(EMPTY_WORK);
      await plan.reload();
    } catch (err) {
      warn();
      Alert.alert('Could not add to the plan', (err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  // Follow-ups and call-backs due by then, and what is left from today.
  const fill = async () => {
    if (!p) return;
    setBusy(true);
    try {
      const r = await api<{ added: number }>('/day-plan/fill', { body: { date: p.date } });
      success();
      await plan.reload();
      if (!r.added) Alert.alert('Nothing to add', 'Everything open is in the plan already.');
    } catch (err) {
      warn();
      Alert.alert('Could not fill the plan', (err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const remove = (item: PlanItem) =>
    Alert.alert('Remove from the plan?', itemLine(item), [
      { text: 'Keep', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: async () => {
          try {
            await api(`/day-plan/${item.id}`, { method: 'DELETE' });
            await plan.reload();
          } catch (err) {
            Alert.alert('Could not remove', (err as Error).message);
          }
        },
      },
    ]);

  const today = p?.today ?? '';
  const ahead = p ? Array.from({ length: 14 }, (_, i) => shiftDate(p.minDate, i)).filter((x) => x <= p.maxDate) : [];
  const earlier = today ? Array.from({ length: 7 }, (_, i) => shiftDate(today, -i)) : [];
  const countFor = (x: string) => p?.upcoming.find((u) => u.date === x)?.count;
  const isFuture = !!p && p.date > today;

  return (
    <KeyboardScroll
      style={{ flex: 1, backgroundColor: t.bg }}
      contentContainerStyle={{ padding: space.xl, paddingBottom: Math.max(insets.bottom, space.xl) + space.xxl, gap: space.lg }}
      keyboardShouldPersistTaps="handled"
      refreshControl={<RefreshControl refreshing={plan.refreshing} onRefresh={plan.refresh} tintColor={t.primary} />}>
      <View>
        <Txt variant="title">Next-day plan</Txt>
        <Txt variant="caption" tone="muted">
          {p ? `${p.self ? 'My plan' : `${p.user.name}’s plan`} for ${p.date === today ? 'today' : dayLabel(p.date)}` : 'Plan tomorrow’s calls, visits and work'}
        </Txt>
      </View>

      {plan.error ? <ErrorBanner message={plan.error.message} onRetry={plan.reload} /> : null}

      {p?.self && p.needReason.length ? (
        <Card>
          <Txt variant="bodyStrong" tone="danger">
            {p.needReason.length} planned item{p.needReason.length === 1 ? ' was' : 's were'} not done
          </Txt>
          <Txt variant="caption" tone="muted" style={{ marginBottom: space.sm }}>
            Your manager sees these. Say why each one was not done.
          </Txt>
          {p.needReason.map((item) => (
            <ReasonRow key={item.id} item={item} onSaved={plan.reload} />
          ))}
        </Card>
      ) : null}

      {p ? (
        <>
          <Txt variant="field">Plan ahead</Txt>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm }}>
            {ahead.map((x) => (
              <Chip
                key={x}
                label={x === p.nextWorkDate ? `Next work day · ${dayLabel(x)}` : dayLabel(x)}
                count={countFor(x)}
                selected={p.date === x}
                onPress={() => setDate(x === p.nextWorkDate ? '' : x)}
              />
            ))}
          </ScrollView>
          <Txt variant="field">Check earlier plans</Txt>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm }}>
            {earlier.map((x, i) => (
              <Chip key={x} label={i === 0 ? 'Today' : i === 1 ? 'Yesterday' : dayLabel(x)} selected={p.date === x} onPress={() => setDate(x)} />
            ))}
          </ScrollView>
        </>
      ) : null}

      {!p ? (
        <Skeleton height={220} />
      ) : (
        <>
          <SectionHeader title={`${p.date === today ? 'Today' : dayLabel(p.date)} · ${p.items.length} item${p.items.length === 1 ? '' : 's'}`} />
          {p.items.length ? (
            <Card padded={false}>
              {p.items.map((item, i) => (
                <View key={item.id} style={{ padding: space.md, gap: 4, borderTopWidth: i ? 1 : 0, borderColor: t.border }}>
                  <Row style={{ justifyContent: 'space-between', gap: space.sm }}>
                    <Row style={{ gap: 6, flex: 1 }}>
                      <Icon name={kindMeta(item.kind).icon} size={14} color={t.textMuted} />
                      <Txt variant="bodyStrong" style={{ flex: 1 }} numberOfLines={2}>
                        {itemLine(item)}
                      </Txt>
                    </Row>
                    <Badge label={PLAN_STATE_META[item.state].label} tone={PLAN_STATE_META[item.state].tone} />
                  </Row>
                  <Txt variant="caption" tone="faint">
                    {item.qty ? 'Fills by itself as you work' : kindMeta(item.kind).label}
                  </Txt>
                  <LinePhone phone={item.contactPhone} name={item.contactName} />
                  {item.state === 'planned' ? null : <NumberReached item={item} />}
                  {item.notes ? (
                    <Txt variant="caption" tone="muted">
                      {item.notes}
                    </Txt>
                  ) : null}
                  {item.missReason ? (
                    <Txt variant="caption" tone="danger">
                      Reason: {item.missReason}
                    </Txt>
                  ) : null}
                  <Row style={{ gap: space.sm }}>
                    {p.self && item.state === 'due' ? (
                      <Button small kind="secondary" icon="check" title="Record as done" onPress={() => router.push('/day-log')} />
                    ) : null}
                    {p.canEdit ? (
                      <Pressable hitSlop={10} onPress={() => remove(item)} accessibilityLabel="Remove from plan" style={{ marginLeft: 'auto' }}>
                        <Icon name="trash" size={15} color={t.textFaint} />
                      </Pressable>
                    ) : null}
                  </Row>
                </View>
              ))}
            </Card>
          ) : (
            <EmptyState icon="calendar" title="Nothing planned" body={p.canEdit ? 'Add what you will do on this day below.' : 'No plan was made for this day.'} />
          )}

          {p.canEdit ? (
            <>
              <Button title="Fill it for me" icon="bolt" kind="gold" loading={busy} onPress={() => void fill()} />
              <Txt variant="caption" tone="faint">
                Adds the follow-ups and call-backs due by then, and what is left from today. Then add the rest.
              </Txt>
              <ManyLines target="plan" date={p.date} onSaved={plan.reload} />
              <SectionHeader title={`Add to ${dayLabel(p.date)}`} />
              <WorkItemForm kind={kind} onKind={setKind} values={values} onChange={setValues} notesLabel="Notes" />
              <Button title="Add to plan" icon="plus" loading={busy} onPress={add} />
              <Txt variant="caption" tone="faint">
                One thing to do, or a number to reach, such as 40 calls. A number fills by itself as you work.{' '}
                The plan can change until the day starts. On the day, record the work under Daily work; matching items are marked done.
              </Txt>
            </>
          ) : isFuture ? null : p.self ? (
            <Txt variant="caption" tone="faint">
              This day has started, so its plan is fixed. Record the work done under Daily work.
            </Txt>
          ) : null}
        </>
      )}
    </KeyboardScroll>
  );
}

function ReasonRow({ item, onSaved }: { item: PlanItem; onSaved: () => void }) {
  const t = useTheme();
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    if (!reason.trim()) return warn();
    setBusy(true);
    try {
      await api(`/day-plan/${item.id}/reason`, { body: { reason: reason.trim() } });
      success();
      onSaved();
    } catch (err) {
      warn();
      Alert.alert('Could not save', (err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <View style={{ gap: 6, paddingVertical: space.sm, borderTopWidth: 1, borderColor: t.border }}>
      <Txt variant="caption" tone="muted">
        {dayLabel(item.date)} · {kindMeta(item.kind).one}
      </Txt>
      <Txt variant="bodyStrong">{[itemLine(item), reached(item)].filter(Boolean).join(' · ')}</Txt>
      <Row style={{ gap: space.sm }}>
        <TextInput
          value={reason}
          onChangeText={setReason}
          placeholder="Why was it not done?"
          placeholderTextColor={t.textFaint}
          maxLength={300}
          style={{ flex: 1, backgroundColor: t.surfaceAlt, color: t.text, borderRadius: radius.md, paddingHorizontal: 12, paddingVertical: 8 }}
        />
        <Button small title="Save" loading={busy} onPress={save} />
      </Row>
    </View>
  );
}
