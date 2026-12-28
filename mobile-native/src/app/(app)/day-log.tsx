import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, RefreshControl, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/components/icon';
import { KeyboardScroll } from '@/components/keyboard-scroll';
import { ManyLines } from '@/components/many-lines';
import { QuickCount } from '@/components/quick-count';
import { Badge, Button, Card, Chip, EmptyState, ErrorBanner, IconBubble, Row, SectionHeader, Skeleton, success, Txt, warn } from '@/components/ui';
import { WorkItemForm } from '@/components/work-item-form';
import { LinePhone, NumberReached } from '@/components/work-line';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { clockDubai, dayLabel, shiftDate } from '@/lib/format';
import {
  EMPTY_WORK,
  itemLine,
  kindMeta,
  PLAN_STATE_META,
  titleOf,
  WORK_GROUPS,
  WORK_KINDS,
  workBody,
  workGroup,
  type PlanItem,
  type WorkEntry,
  type WorkKind,
  type WorkValues,
} from '@/lib/staff-day';
import { space, useTheme } from '@/lib/theme';
import { useApi } from '@/lib/use-api';

type DailyWork = {
  today: string;
  date: string;
  user: { id: string; name: string };
  self: boolean;
  canLog: boolean;
  /** Today and yesterday: finished work can still be written down. */
  canAdd?: boolean;
  entries: WorkEntry[];
  plan: PlanItem[];
  counts: { byKind: Record<string, number>; enquiries: number; caseLogins: number; tasksDone: number };
  team: boolean;
  staff: { id: string; name: string }[];
};

/** Daily work: what each person did today, section by section, checked against the plan made for today. */
export default function DailyWorkScreen() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const params = useLocalSearchParams<{ userId?: string; date?: string; kind?: string }>();
  const [who, setWho] = useState(params.userId ?? '');
  const [date, setDate] = useState(params.date ?? '');
  const qs = [who ? `userId=${encodeURIComponent(who)}` : '', date ? `date=${encodeURIComponent(date)}` : ''].filter(Boolean).join('&');
  const day = useApi<DailyWork>(`/daily-work${qs ? `?${qs}` : ''}`, { pollMs: 120_000, areas: ['day', 'tasks', 'leads', 'cases'] });
  const d = day.data;

  const startKind = (WORK_KINDS as readonly string[]).includes(params.kind ?? '') ? (params.kind as WorkKind) : 'CALL';
  const [kind, setKind] = useState<WorkKind>(startKind);
  const [values, setValues] = useState<WorkValues>(EMPTY_WORK);
  const [planItem, setPlanItem] = useState<PlanItem | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [group, setGroup] = useState('');

  const logFromPlan = (p: PlanItem) => {
    setPlanItem(p);
    setKind(p.kind);
    setValues({ ...EMPTY_WORK, qty: p.qty ? String(Math.max(1, p.qty - (p.doneQty ?? 0))) : '', title: titleOf(p), contactName: p.contactName, contactPhone: p.contactPhone, company: p.company, caseRef: p.caseRef });
    setNotice('');
  };

  const save = async () => {
    setBusy(true);
    try {
      const res = await api<{ planItem: PlanItem | null }>('/daily-work', { body: { kind, ...workBody(values), planItemId: planItem?.id, ...(d && d.date !== d.today ? { date: d.date } : {}) } });
      success();
      setValues(EMPTY_WORK);
      setPlanItem(null);
      setNotice(res.planItem?.state === 'done' ? `Matched your plan: “${itemLine(res.planItem)}” is done.` : `Added to ${dayName} work.`);
      await day.reload();
    } catch (err) {
      warn();
      Alert.alert('Could not save', (err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const remove = (e: WorkEntry) =>
    Alert.alert('Remove this entry?', itemLine(e), [
      { text: 'Keep', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: async () => {
          try {
            await api(`/daily-work/${e.id}`, { method: 'DELETE' });
            await day.reload();
          } catch (err) {
            Alert.alert('Could not remove', (err as Error).message);
          }
        },
      },
    ]);

  const today = d?.today ?? '';
  const dates = today ? Array.from({ length: 7 }, (_, i) => shiftDate(today, -i)) : [];
  const dayName = !d || d.date === today ? 'today’s' : `${dayLabel(d.date)}’s`;
  const canAdd = d?.canAdd ?? d?.canLog ?? false;
  const groups = WORK_GROUPS.map((g) => {
    const items = (d?.entries ?? []).filter((e) => workGroup(e) === g.key);
    return { ...g, items, total: items.reduce((n, e) => n + e.qty, 0) };
  });
  const filled = groups.filter((g) => g.items.length);
  const open = filled.some((g) => g.key === group) ? group : '';
  const shown = open ? filled.filter((g) => g.key === open) : filled;
  const openPlan = (d?.plan ?? []).filter((p) => p.state !== 'done');

  return (
    <KeyboardScroll
      style={{ flex: 1, backgroundColor: t.bg }}
      contentContainerStyle={{ padding: space.xl, paddingBottom: Math.max(insets.bottom, space.xl) + space.xxl, gap: space.lg }}
      keyboardShouldPersistTaps="handled"
      refreshControl={<RefreshControl refreshing={day.refreshing} onRefresh={day.refresh} tintColor={t.primary} />}>
      <View>
        <Txt variant="title">Daily work</Txt>
        <Txt variant="caption" tone="muted">
          {d ? `${d.self ? 'My' : `${d.user.name}’s`} work · ${d.date === today ? 'Today' : dayLabel(d.date)}` : 'Calls, visits and work done, section by section'}
        </Txt>
      </View>

      {d?.team && d.staff.length > 1 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm }}>
          {d.staff.map((s) => (
            <Chip key={s.id} label={s.id === String(user?.id) ? 'Me' : s.name} selected={d.user.id === s.id} onPress={() => setWho(s.id)} />
          ))}
        </ScrollView>
      ) : null}
      {dates.length ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm }}>
          {dates.map((x, i) => (
            <Chip key={x} label={i === 0 ? 'Today' : i === 1 ? 'Yesterday' : dayLabel(x)} selected={(d?.date ?? today) === x} onPress={() => setDate(x === today ? '' : x)} />
          ))}
        </ScrollView>
      ) : null}

      {day.error ? <ErrorBanner message={day.error.message} onRetry={day.reload} /> : null}
      {!d ? (
        <View style={{ gap: space.md }}>
          <Skeleton height={140} />
          <Skeleton height={220} />
        </View>
      ) : (
        <>
          <Card>
            <Row style={{ flexWrap: 'wrap', rowGap: space.md, columnGap: space.md }}>
              {groups.map((g) => (
                <Pressable
                  key={g.key}
                  disabled={!g.total}
                  accessibilityRole="button"
                  accessibilityState={{ selected: open === g.key }}
                  accessibilityLabel={`${g.label}: ${g.total}`}
                  onPress={() => setGroup(open === g.key ? '' : g.key)}
                  style={{ width: '30%', minWidth: 92, gap: 2, borderRadius: 10, padding: 6, margin: -6, backgroundColor: open === g.key ? t.surfaceAlt : 'transparent' }}>
                  <Row style={{ gap: 6 }}>
                    <Icon name={g.icon} size={14} color={g.total ? t.primary : t.textFaint} />
                    <Txt variant="numeral" style={{ fontSize: 20 }} tone={g.total ? 'text' : 'faint'}>
                      {g.total}
                    </Txt>
                  </Row>
                  <Txt variant="caption" tone="muted" numberOfLines={1}>
                    {g.label}
                  </Txt>
                </Pressable>
              ))}
            </Row>
            <Txt variant="caption" tone="faint" style={{ marginTop: space.md }}>
              Press a number to see only that work, with its details, at the bottom of this page.
            </Txt>
          </Card>

          <SectionHeader
            title={`Plan for ${d.date === today ? 'today' : dayLabel(d.date)}`}
            action={d.self ? 'Next-day plan »' : undefined}
            onAction={d.self ? () => router.push('/day-plan') : undefined}
          />
          {d.plan.length ? (
            <Card padded={false}>
              {d.plan.map((p, i) => (
                <View key={p.id} style={{ padding: space.md, gap: 4, borderTopWidth: i ? 1 : 0, borderColor: t.border }}>
                  <Row style={{ justifyContent: 'space-between', gap: space.sm }}>
                    <Row style={{ gap: 6, flex: 1 }}>
                      <Icon name={kindMeta(p.kind).icon} size={14} color={t.textMuted} />
                      <Txt variant="bodyStrong" style={{ flex: 1 }} numberOfLines={2}>
                        {itemLine(p)}
                      </Txt>
                    </Row>
                    <Badge label={PLAN_STATE_META[p.state].label} tone={PLAN_STATE_META[p.state].tone} />
                  </Row>
                  <NumberReached item={p} />
                  <LinePhone phone={p.contactPhone} name={p.contactName} />
                  {p.notes ? (
                    <Txt variant="caption" tone="muted">
                      {p.notes}
                    </Txt>
                  ) : null}
                  {p.missReason ? (
                    <Txt variant="caption" tone="danger">
                      Reason: {p.missReason}
                    </Txt>
                  ) : null}
                  <HowDone item={p} entries={d.entries} />
                  {canAdd && p.state !== 'done' && p.state !== 'planned' ? (
                    <Row style={{ marginTop: 4 }}>
                      <Button small kind="secondary" icon="check" title="Record as done" onPress={() => logFromPlan(p)} />
                    </Row>
                  ) : null}
                </View>
              ))}
            </Card>
          ) : (
            <Txt variant="caption" tone="faint">
              No plan was made for this day.
            </Txt>
          )}
          {d.plan.length ? (
            <Txt variant="caption" tone={openPlan.length ? 'warning' : 'success'}>
              {d.plan.length - openPlan.length} of {d.plan.length} planned items done
              {openPlan.length && d.date < today ? ` · ${openPlan.length} not done` : ''}
            </Txt>
          ) : null}

          {canAdd ? (
            <>
              {d.date === today ? (
                <>
                  <QuickCount entries={d.entries} onSaved={day.reload} />
                  <ManyLines target="work" onSaved={day.reload} />
                </>
              ) : null}
              <SectionHeader title={d.date === today ? 'Record work done' : `Record work you forgot on ${dayLabel(d.date)}`} />
              {planItem ? (
                <Card>
                  <Row style={{ justifyContent: 'space-between', gap: space.sm }}>
                    <Txt variant="caption" style={{ flex: 1 }}>
                      Recording your planned item: {itemLine(planItem)}
                    </Txt>
                    <Pressable hitSlop={10} onPress={() => setPlanItem(null)} accessibilityLabel="Stop linking to the plan item">
                      <Icon name="close" size={14} color={t.textMuted} />
                    </Pressable>
                  </Row>
                </Card>
              ) : null}
              <WorkItemForm kind={kind} onKind={setKind} values={values} onChange={setValues} counts={d.counts.byKind} withOutcome notesLabel="What happened and what is next" />
              <Button title={`Add to ${dayName} work`} loading={busy} onPress={save} />
              {notice ? (
                <Txt variant="caption" tone="success">
                  {notice}
                </Txt>
              ) : (
                <Txt variant="caption" tone="faint">
                  One piece of work with its details, or a number such as 40 calls. Work that matches an item in the plan of the day (same section and the same client, phone, company or reference) marks it done.
                </Txt>
              )}
            </>
          ) : null}

          <SectionHeader title="Work done, by section" action={open ? 'Show all »' : undefined} onAction={open ? () => setGroup('') : undefined} />
          {filled.length === 0 ? (
            <EmptyState icon="tasks" title="Nothing recorded" body={canAdd ? 'Add your first entry above.' : 'No work was recorded on this day.'} />
          ) : (
            shown.map((g) => (
              <View key={g.key} style={{ gap: space.sm }}>
                <Row style={{ gap: space.sm }}>
                  <IconBubble name={g.icon} color={t.primary} size={28} />
                  <Txt variant="bodyStrong">
                    {g.label} · {g.total}
                  </Txt>
                </Row>
                <Card padded={false}>
                  {g.items.map((e, i) => (
                    <View key={e.id} style={{ padding: space.md, gap: 3, borderTopWidth: i ? 1 : 0, borderColor: t.border }}>
                      <Row style={{ justifyContent: 'space-between', gap: space.sm }}>
                        <Txt variant="bodyStrong" style={{ flex: 1 }} numberOfLines={3}>
                          {itemLine(e)}
                        </Txt>
                        <Txt variant="caption" tone="faint">
                          {clockDubai(e.createdAt)}
                        </Txt>
                      </Row>
                      <LinePhone phone={e.contactPhone} name={e.contactName} />
                      {e.outcome ? <Txt variant="body">Result: {e.outcome}</Txt> : null}
                      {e.notes ? (
                        <Txt variant="caption" tone="muted">
                          {e.notes}
                        </Txt>
                      ) : null}
                      <Row style={{ gap: space.sm, marginTop: 2 }}>
                        {e.planItemId ? <Badge label="From plan" tone="success" /> : null}
                        {e.source === 'follow-up' ? <Badge label="Follow-up log" tone="info" /> : null}
                        {e.source === 'count' ? <Badge label="Counted" tone="info" /> : null}
                        {d.canLog || (d.self && writtenOn(e) === today) ? (
                          <Pressable hitSlop={10} onPress={() => remove(e)} accessibilityLabel="Remove entry" style={{ marginLeft: 'auto' }}>
                            <Icon name="trash" size={15} color={t.textFaint} />
                          </Pressable>
                        ) : null}
                      </Row>
                    </View>
                  ))}
                </Card>
              </View>
            ))
          )}
        </>
      )}
    </KeyboardScroll>
  );
}

/** The Dubai day on which a line was written; yesterday's work can be written today. */
const writtenOn = (e: WorkEntry) => new Date(Date.parse(e.createdAt) + 4 * 3_600_000).toISOString().slice(0, 10);

/** What was recorded for a planned item that is done. */
function HowDone({ item, entries }: { item: PlanItem; entries: WorkEntry[] }) {
  const e = item.state === 'done' ? entries.find((x) => x.planItemId === item.id) : undefined;
  if (!e) return null;
  const words = [titleOf(e) === titleOf(item) ? '' : titleOf(e), e.outcome].filter(Boolean).join(': ');
  return (
    <Txt variant="caption" tone="success">
      Done at {clockDubai(e.createdAt)}
      {words ? ` · ${words}` : ''}
    </Txt>
  );
}
