import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { PeopleList } from '@/components/give-to';
import { Icon } from '@/components/icon';
import { Choice, Page, useJob } from '@/components/page';
import { Tick } from '@/components/tick';
import { Badge, Button, Card, Divider, EmptyState, Field, Row, tap, Txt } from '@/components/ui';
import { api } from '@/lib/api';
import { type GiveResult, WORK_WORDS, type WorkKind, type WorkPage, type WorkPerson, type WorkRow, type WorkShow } from '@/lib/shared/give-out';
import { space, useTheme } from '@/lib/theme';
import { useApi } from '@/lib/use-api';

const KINDS = Object.keys(WORK_WORDS) as WorkKind[];

/** Numbers to call, leads and enquiries, given to the staff who take them forward. */
export default function AssignWorkScreen() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const [kind, setKind] = useState<WorkKind>('numbers');
  const [show, setShow] = useState<WorkShow>('none');
  const [find, setFind] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [ticked, setTicked] = useState<Map<number, WorkRow>>(new Map());
  const [giving, setGiving] = useState(false);
  useEffect(() => {
    const id = setTimeout(() => {
      setQ(find.trim());
      setPage(1);
    }, 350);
    return () => clearTimeout(id);
  }, [find]);
  const res = useApi<WorkPage>(`/assign-work?kind=${kind}&show=${show}&q=${encodeURIComponent(q)}&page=${page}`, { areas: ['leads', 'enquiries', 'team'] });
  const d = res.data;
  const words = WORK_WORDS[kind];
  /** Numbers still waiting on an uploaded sheet are not shown to a manager. */
  const officeOnly = kind === 'numbers' && show === 'none' && !!d && !d.all;
  const clear = () => setTicked(new Map());
  const tick = (rows: WorkRow[], on: boolean) =>
    setTicked((m) => {
      const next = new Map(m);
      for (const r of rows) if (on) next.set(r.id, r); else next.delete(r.id);
      return next;
    });
  const all = !!d?.rows.length && d.rows.every((r) => ticked.has(r.id));

  if (giving && d) {
    return <Give kind={kind} rows={[...ticked.values()]} people={d.people} me={d.me} onBack={() => setGiving(false)} onDone={() => { setGiving(false); clear(); void res.reload(); }} />;
  }
  const open = (r: WorkRow) => router.push(kind === 'numbers' ? { pathname: '/call-sheet/[id]', params: { id: String(r.id) } } : kind === 'leads' ? { pathname: '/enquiry/[id]', params: { id: String(r.id) } } : { pathname: '/enquiries/[id]', params: { id: String(r.id) } });
  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <Page title="Assign work" subtitle={d && !d.all ? 'Give numbers to call, leads and enquiries to your own people, or keep them for yourself.' : 'Give numbers to call, leads and enquiries to anyone in any department, or keep them for yourself.'} feed={res}>
        <Choice<WorkKind>
          scroll
          value={kind}
          onChange={(k) => {
            setKind(k);
            setShow(k === 'numbers' ? 'none' : 'fresh');
            setPage(1);
            clear();
          }}
          options={KINDS.map((k) => ({ value: k, label: WORK_WORDS[k].tab, count: d?.nobody[k] || undefined }))}
        />
        <Choice<WorkShow>
          scroll
          value={show}
          onChange={(v) => {
            setShow(v);
            setPage(1);
            clear();
          }}
          options={[{ value: 'none', label: 'Nobody has it' }, { value: 'fresh', label: words.fresh }, { value: 'all', label: 'All open' }]}
        />
        <Field label="Find a client or phone" value={find} onChangeText={setFind} autoCorrect={false} returnKeyType="search" />
        {d ? (
          <Row style={{ justifyContent: 'space-between' }}>
            <Txt variant="bodyStrong">{`${d.total.toLocaleString('en-US')} ${words.many}`}</Txt>
            {d.rows.length ? <Button small kind="secondary" title={all ? 'Untick this page' : 'Tick this page'} onPress={() => tick(d.rows, !all)} /> : null}
          </Row>
        ) : null}
        {d?.rows.length ? (
          <Card padded={false}>
            {d.rows.map((r, i) => {
              const on = ticked.has(r.id);
              return (
                <View key={r.id}>
                  {i ? <Divider /> : null}
                  <Row style={{ alignItems: 'flex-start', gap: 0 }}>
                    <Pressable
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: on }}
                      accessibilityLabel={`${r.name}, ${r.person ? `with ${r.person}` : 'nobody has it'}`}
                      onPress={() => {
                        tap();
                        tick([r], !on);
                      }}
                      style={{ flex: 1, flexDirection: 'row', gap: space.md, padding: space.md }}>
                      <Icon name={on ? 'checkCircle' : 'circle'} size={22} color={on ? t.primary : t.textFaint} />
                      <View style={{ flex: 1, gap: 2 }}>
                        <Txt variant="bodyStrong" numberOfLines={1}>
                          {r.name}
                        </Txt>
                        <Txt variant="caption" tone="muted" numberOfLines={2}>
                          {[r.phone, r.detail].filter(Boolean).join(' · ')}
                        </Txt>
                        <Row style={{ flexWrap: 'wrap', gap: space.sm }}>
                          <Badge label={r.status} tone={r.fresh ? 'gold' : 'info'} />
                          <Txt variant="caption" tone={r.person ? 'muted' : 'danger'}>
                            {r.person ? `With ${r.person}` : 'Nobody has it'}
                          </Txt>
                        </Row>
                      </View>
                    </Pressable>
                    <Pressable accessibilityRole="button" accessibilityLabel={`Open ${r.name}`} onPress={() => open(r)} hitSlop={6} style={{ padding: space.md }}>
                      <Icon name="chevron" size={16} color={t.textFaint} />
                    </Pressable>
                  </Row>
                </View>
              );
            })}
          </Card>
        ) : d ? (
          <EmptyState icon="checkCircle" title={officeOnly ? 'Nothing here for you to give out' : show === 'none' ? 'Everything is with somebody' : 'Nothing here'} body={officeOnly ? 'Numbers nobody has yet are given out by the Owners, HR and the office admin. Choose “All open” to see yours and those of your team.' : show === 'none' ? `Choose “${words.fresh}” or “All open” to move work from one person to another.` : 'Try another filter or search.'} />
        ) : null}
        {d && d.pages > 1 ? (
          <Row style={{ justifyContent: 'space-between' }}>
            <Button small title="Previous" kind="secondary" disabled={page <= 1} onPress={() => setPage(page - 1)} />
            <Txt variant="caption">{`Page ${d.page} of ${d.pages}`}</Txt>
            <Button small title="Next" kind="secondary" disabled={page >= d.pages} onPress={() => setPage(page + 1)} />
          </Row>
        ) : null}
      </Page>
      {ticked.size ? (
        <Row style={{ gap: space.md, padding: space.lg, paddingBottom: Math.max(insets.bottom, space.lg), borderTopWidth: 1, borderColor: t.border, backgroundColor: t.surface }}>
          <Button title={`Give ${ticked.size} to…`} icon="personAdd" onPress={() => setGiving(true)} style={{ flex: 1 }} />
          <Button title="Untick" kind="secondary" onPress={clear} />
        </Row>
      ) : null}
    </View>
  );
}

function Give({ kind, rows, people, me, onBack, onDone }: { kind: WorkKind; rows: WorkRow[]; people: WorkPerson[]; me: number; onBack: () => void; onDone: () => void }) {
  const [who, setWho] = useState<number[]>([]);
  const [dncr, setDncr] = useState(false);
  const [busy, run] = useJob();
  const words = WORK_WORDS[kind];
  const askDncr = rows.some((r) => r.dncr);
  const give = (userIds: number[]) =>
    run(async () => {
      const r = await api<GiveResult>('/assign-work', { body: { kind, ids: rows.map((x) => x.id), userIds, dncrChecked: dncr } });
      Alert.alert(r.changed ? (userIds.length ? 'Given' : 'Taken back') : 'Nothing moved', r.changed ? r.given.map((g) => `${g.name}: ${g.count}`).join('\n') || 'Nobody has it now.' : userIds.length ? 'They already have it.' : 'Nobody had it.');
      onDone();
    }, 'Not given');
  return (
    <Page title={`Who takes ${rows.length === 1 ? words.one : `${rows.length} ${words.many}`}?`} subtitle="Choose one person, or several to share them evenly. Each of them is told at once.">
      <PeopleList people={people} me={me} chosen={who} about={loadOf} onTap={(p) => setWho((w) => (w.includes(p.id) ? w.filter((x) => x !== p.id) : [...w, p.id]))} />
      {askDncr ? (
        <Card padded={false}>
          <Tick on={dncr} leader={false} title="Checked against the Do Not Call Registry" subtitle="We may contact these people" onPress={() => setDncr((x) => !x)} />
        </Card>
      ) : null}
      <Button title={who.length > 1 ? `Share between ${who.length} people` : 'Give'} icon="check" loading={busy} disabled={!who.length || (askDncr && !dncr)} onPress={() => void give(who)} />
      {rows.some((r) => r.person) ? <Button title="Take back, give to nobody" kind="secondary" disabled={busy} onPress={() => void give([])} /> : null}
      <Button title="Back" kind="secondary" disabled={busy} onPress={onBack} />
    </Page>
  );
}

/** "12 to call, 3 leads (1 late)" so work goes to whoever has room. */
function loadOf(p: WorkPerson): string {
  const parts = [p.numbers ? `${p.numbers} to call` : '', p.leads ? `${p.leads} ${p.leads === 1 ? 'lead' : 'leads'}${p.late ? ` (${p.late} late)` : ''}` : '', p.enquiries ? `${p.enquiries} ${p.enquiries === 1 ? 'enquiry' : 'enquiries'}` : ''];
  return parts.filter(Boolean).join(', ') || (p.numbers === null ? '' : 'Nothing yet');
}
