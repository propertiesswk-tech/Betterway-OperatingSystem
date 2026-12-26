import { router, type Href } from 'expo-router';
import { useMemo, useState } from 'react';
import { Alert, View } from 'react-native';

import { Choice, Page } from '@/components/page';
import { Avatar, Badge, Button, Card, Divider, EmptyState, Field, ListRow, Row, SectionHeader, Segmented, Txt } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { DEMO_GUIDE_PATH, setDemoNext, setDemoNow, type DemoGuide, type DemoPerson, type DemoScenario } from '@/lib/demo';
import { space } from '@/lib/theme';
import { useApi } from '@/lib/use-api';

/** Everything one can try in the demo account: choose a scenario, and its page opens as the right person. */
export default function DemoScreen() {
  const { becomeDemo } = useAuth();
  const guide = useApi<DemoGuide>(DEMO_GUIDE_PATH);
  const [view, setView] = useState<'scenarios' | 'people'>('scenarios');
  const [area, setArea] = useState('my_day');
  const [find, setFind] = useState('');
  const [open, setOpen] = useState('');
  const [busy, setBusy] = useState('');
  const data = guide.data;
  const people = useMemo(() => new Map(data?.people.map((p) => [p.seat, p])), [data]);
  const words = find.trim().toLowerCase();
  const desks = useMemo(() => {
    if (!data) return [];
    const hit = (s: DemoScenario, label: string) => !words || `${label} ${s.title} ${s.story} ${people.get(s.seat)?.name ?? ''}`.toLowerCase().includes(words);
    return data.areas
      .filter((a) => words || a.id === area)
      .flatMap((a) => a.desks)
      .map((d) => ({ ...d, list: data.scenarios.filter((s) => s.desk === d.id && hit(s, d.label)) }))
      .filter((d) => d.list.length);
  }, [data, area, words, people]);

  /** The app starts again as this person; nothing of the one before stays on the screen. */
  async function be(seat: string, key: string, path: string | null) {
    setBusy(key);
    setDemoNext(path);
    try {
      await becomeDemo(seat);
    } catch (e) {
      setDemoNext(null);
      Alert.alert('That did not work', e instanceof Error ? e.message : 'Try again.');
    } finally {
      setBusy('');
    }
  }
  function start(s: DemoScenario) {
    if (!s.os) return;
    setDemoNow(s);
    if (s.seat === data?.me) router.push(s.os as Href);
    else void be(s.seat, s.id, s.os);
  }

  return (
    <Page title="Try everything" subtitle="One company, nine people and a story for every page. All of it is invented, and nothing leaves the demo." feed={guide}>
      {data ? (
        <>
          <Segmented value={view} onChange={setView} options={[{ value: 'scenarios', label: 'Scenarios' }, { value: 'people', label: 'People' }]} />
          {view === 'people' ? (
            <Card padded={false}>
              {data.people.map((p, i) => (
                <View key={p.seat}>
                  {i ? <Divider inset={space.lg} /> : null}
                  <ListRow
                    title={p.name}
                    subtitle={busy === p.seat ? 'One moment…' : `${p.title}. ${p.about}`}
                    left={<Avatar name={p.name} size={40} />}
                    right={p.seat === data.me ? <Badge label="You" tone="success" /> : undefined}
                    onPress={p.seat === data.me || busy ? undefined : () => void be(p.seat, p.seat, '/')}
                  />
                </View>
              ))}
            </Card>
          ) : (
            <>
              <Field label="Find" value={find} onChangeText={setFind} placeholder="Leave, valuation, invoice…" autoCorrect={false} returnKeyType="search" />
              {words ? null : <Choice scroll options={data.areas.map((a) => ({ value: a.id, label: a.title }))} value={area} onChange={setArea} />}
              {desks.length ? null : <EmptyState icon="search" title="Nothing with these words" body="Try one word, for example “leave” or “invoice”." />}
              {desks.map((d) => (
                <View key={d.id}>
                  <SectionHeader title={d.label} />
                  <Card padded={false}>
                    {d.list.map((s, i) => (
                      <View key={s.id}>
                        {i ? <Divider inset={space.lg} /> : null}
                        <ListRow
                          title={s.title}
                          subtitle={people.get(s.seat)?.name}
                          right={s.os ? undefined : <Badge label={s.inside ? 'Betterway Inside' : 'On a computer'} />}
                          onPress={() => setOpen(open === s.id ? '' : s.id)}
                        />
                        {open === s.id ? <Story s={s} person={people.get(s.seat)} mine={s.seat === data.me} busy={busy === s.id} onStart={() => start(s)} /> : null}
                      </View>
                    ))}
                  </Card>
                </View>
              ))}
            </>
          )}
        </>
      ) : null}
    </Page>
  );
}

function Story({ s, person, mine, busy, onStart }: { s: DemoScenario; person?: DemoPerson; mine: boolean; busy: boolean; onStart: () => void }) {
  return (
    <View style={{ paddingHorizontal: space.lg, paddingBottom: space.lg, gap: space.md }}>
      <Txt>{s.story}</Txt>
      {s.steps.map((x, i) => (
        <Row key={x} style={{ gap: space.md, alignItems: 'flex-start' }}>
          <Txt variant="bodyStrong" tone="muted" style={{ minWidth: 20 }}>{`${i + 1}.`}</Txt>
          <Txt style={{ flex: 1 }}>{x}</Txt>
        </Row>
      ))}
      {s.os ? (
        <Button title={mine ? 'Open the page' : `Open as ${person?.name.split(' ')[0] ?? 'this person'}`} loading={busy} onPress={onStart} />
      ) : (
        <Txt variant="caption" tone="muted">
          {s.inside ? 'This one is in the Betterway Inside app. Sign in there with the same demo account.' : 'This page is only on a computer. Sign in there with the same demo account.'}
        </Txt>
      )}
    </View>
  );
}
