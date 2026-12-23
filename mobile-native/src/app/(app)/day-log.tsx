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
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { clockDubai, dayLabel, shiftDate, timeAgo } from '@/lib/format';
import {
  EMPTY_WORK,
  itemLine,
  kindMeta,
  PLAN_STATE_META,
  WORK_KIND_META,
  WORK_KINDS,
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

  const logFromPlan = (p: PlanItem) => {
    setPlanItem(p);
    setKind(p.kind);
    setValues({ ...EMPTY_WORK, title: p.title, contactName: p.contactName, contactPhone: p.contactPhone, company: p.company, caseRef: p.caseRef });
    setNotice('');
  };

  const save = async () => {
    setBusy(true);
    try {
      const res = await api<{ planItem: PlanItem | null }>('/daily-work', { body: { kind, ...values, planItemId: planItem?.id } });
      success();
      setValues(EMPTY_WORK);
      setPlanItem(null);
      setNotice(res.planItem ? `Matched your plan: “${itemLine(res.planItem)}” is done.` : 'Added to today’s work.');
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
  const byKind = WORK_KINDS.map((k) => ({ k, items: (d?.entries ?? []).filter((e) => e.kind === k) })).filter((g) => g.items.length);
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
              {WORK_KINDS.map((k) => (
                <View key={k} style={{ width: '30%', minWidth: 92, gap: 2 }}>
                  <Row style={{ gap: 6 }}>
                    <Icon name={WORK_KIND_META[k].icon} size={14} color={d.counts.byKind[k] ? t.primary : t.textFaint} />
                    <Txt variant="numeral" style={{ fontSize: 20 }} tone={d.counts.byKind[k] ? 'text' : 'faint'}>
                      {d.counts.byKind[k] ?? 0}
                    </Txt>
                  </Row>
                  <Txt variant="caption" tone="muted" numberOfLines={1}>
                    {WORK_KIND_META[k].label}
                  </Txt>
                </View>
              ))}
            </Row>
            <Txt variant="caption" tone="faint" style={{ marginTop: space.md }}>
              Also recorded in the system: {d.counts.enquiries} new lead{d.counts.enquiries === 1 ? '' : 's'} · {d.counts.caseLogins} mortgage case
              {d.counts.caseLogins === 1 ? '' : 's'} opened · {d.counts.tasksDone} task{d.counts.tasksDone === 1 ? '' : 's'} completed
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
                  {d.canLog && p.state === 'due' ? (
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

          {d.canLog ? (
            <>
              <QuickCount entries={d.entries} onSaved={day.reload} />
              <ManyLines target="work" onSaved={day.reload} />
              <SectionHeader title="Record work done" />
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
              <Button title="Add to today’s work" loading={busy} onPress={save} />
              {notice ? (
                <Txt variant="caption" tone="success">
                  {notice}
                </Txt>
              ) : (
                <Txt variant="caption" tone="faint">
                  Work that matches an item in today’s plan (same section and the same client, phone, company or reference) marks it done.
                </Txt>
              )}
            </>
          ) : null}

          <SectionHeader title="Work done, by section" />
          {byKind.length === 0 ? (
            <EmptyState icon="tasks" title="Nothing recorded" body={d.canLog ? 'Add your first entry above.' : 'No work was recorded on this day.'} />
          ) : (
            byKind.map((g) => (
              <View key={g.k} style={{ gap: space.sm }}>
                <Row style={{ gap: space.sm }}>
                  <IconBubble name={WORK_KIND_META[g.k].icon} color={t.primary} size={28} />
                  <Txt variant="bodyStrong">
                    {WORK_KIND_META[g.k].label} · {d.counts.byKind[g.k] ?? g.items.length}
                  </Txt>
                </Row>
                <Card padded={false}>
                  {g.items.map((e, i) => (
                    <View key={e.id} style={{ padding: space.md, gap: 3, borderTopWidth: i ? 1 : 0, borderColor: t.border }}>
                      <Row style={{ justifyContent: 'space-between', gap: space.sm }}>
                        <Txt variant="bodyStrong" style={{ flex: 1 }} numberOfLines={2}>
                          {e.source === 'count' ? `${e.qty} counted` : itemLine(e)}
                        </Txt>
                        <Txt variant="caption" tone="faint">
                          {d.date === today ? timeAgo(e.createdAt) : clockDubai(e.createdAt)}
                        </Txt>
                      </Row>
                      {e.contactPhone ? (
                        <Txt variant="caption" tone="muted">
                          {e.contactPhone}
                        </Txt>
                      ) : null}
                      {e.outcome ? <Txt variant="body">Result: {e.outcome}</Txt> : null}
                      {e.notes ? (
                        <Txt variant="caption" tone="muted">
                          {e.notes}
                        </Txt>
                      ) : null}
                      <Row style={{ gap: space.sm, marginTop: 2 }}>
                        {e.planItemId ? <Badge label="From plan" tone="success" /> : null}
                        {e.source === 'follow-up' ? <Badge label="Follow-up log" tone="info" /> : null}
                        {d.canLog ? (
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
