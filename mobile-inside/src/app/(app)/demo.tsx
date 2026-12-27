import { router, type Href } from 'expo-router';
import { useMemo, useState } from 'react';
import { Alert, ScrollView, View } from 'react-native';

import { Avatar, Button, Card, Divider, ErrorNote, Header, ListRow, Loading, Pill, Screen, SectionTitle, Segmented, Txt } from '@/components/ui';
import { errorText } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { DEMO_GUIDE_PATH, setDemoNext, setDemoNow, type DemoGuide, type DemoScenario } from '@/lib/demo';
import { space, useTheme } from '@/lib/theme';
import { useApi } from '@/lib/use-api';

/** What one can try in this app with the demo account: choose a scenario, and its page opens as the right person. */
export default function DemoScreen() {
  const t = useTheme();
  const { becomeDemo } = useAuth();
  const guide = useApi<DemoGuide>(DEMO_GUIDE_PATH);
  const [view, setView] = useState<'scenarios' | 'people'>('scenarios');
  const [open, setOpen] = useState('');
  const [busy, setBusy] = useState('');
  const data = guide.data;
  const people = useMemo(() => new Map(data?.people.map((p) => [p.seat, p])), [data]);
  const here = data?.scenarios.filter((s) => s.inside) ?? [];

  /** The app starts again as this person; nothing of the one before stays on the screen. */
  async function be(seat: string, key: string, path: string | null) {
    setBusy(key);
    setDemoNext(path);
    try {
      await becomeDemo(seat);
    } catch (e) {
      setDemoNext(null);
      Alert.alert('That did not work', errorText(e));
    } finally {
      setBusy('');
    }
  }
  function start(s: DemoScenario) {
    if (!s.inside) return;
    setDemoNow(s);
    if (s.seat === data?.me) router.push(s.inside as Href);
    else void be(s.seat, s.id, s.inside);
  }

  return (
    <Screen>
      <Header title="Try everything" subtitle="Demo account" onBack={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
      <ScrollView contentContainerStyle={{ paddingBottom: space.xxl, gap: space.md }}>
        <Txt variant="muted" style={{ paddingHorizontal: space.lg, paddingTop: space.md }}>
          One company, nine people and a story for every page. All of it is invented, and nothing leaves the demo.
        </Txt>
        {guide.error ? <ErrorNote text={guide.error} onRetry={() => void guide.reload()} /> : null}
        {!data && !guide.error ? <Loading /> : null}
        {data ? (
          <>
            <View style={{ paddingHorizontal: space.lg }}>
              <Segmented value={view} onChange={setView} options={[{ value: 'scenarios', label: 'Scenarios' }, { value: 'people', label: 'People' }]} />
            </View>
            <Card style={{ marginHorizontal: space.lg, padding: 0, overflow: 'hidden' }}>
              {view === 'people'
                ? data.people.map((p, i) => (
                    <View key={p.seat}>
                      {i ? <Divider inset={space.lg} /> : null}
                      <ListRow
                        title={p.name}
                        subtitle={busy === p.seat ? 'One moment…' : p.title}
                        left={<Avatar name={p.name} userId={p.id} size={40} />}
                        right={p.seat === data.me ? <Pill label="You" tone={t.success} /> : undefined}
                        onPress={p.seat === data.me || busy ? undefined : () => void be(p.seat, p.seat, '/')}
                      />
                    </View>
                  ))
                : here.map((s, i) => (
                    <View key={s.id}>
                      {i ? <Divider inset={space.lg} /> : null}
                      <ListRow title={s.title} subtitle={people.get(s.seat)?.name} onPress={() => setOpen(open === s.id ? '' : s.id)} />
                      {open === s.id ? (
                        <View style={{ paddingHorizontal: space.lg, paddingBottom: space.lg, gap: space.md }}>
                          <Txt>{s.story}</Txt>
                          {s.steps.map((x, n) => (
                            <View key={x} style={{ flexDirection: 'row', gap: space.md }}>
                              <Txt variant="label" style={{ minWidth: 20 }}>{`${n + 1}.`}</Txt>
                              <Txt style={{ flex: 1 }}>{x}</Txt>
                            </View>
                          ))}
                          <Button
                            label={s.seat === data.me ? 'Open the page' : `Open as ${people.get(s.seat)?.name.split(' ')[0] ?? 'this person'}`}
                            loading={busy === s.id}
                            onPress={() => start(s)}
                          />
                        </View>
                      ) : null}
                    </View>
                  ))}
            </Card>
            {view === 'scenarios' ? (
              <>
                <SectionTitle>More to try</SectionTitle>
                <Txt variant="muted" style={{ paddingHorizontal: space.lg }}>
                  {`${data.scenarios.length - here.length} more scenarios are in the Betterway OS app and on a computer. Sign in there with the same demo account.`}
                </Txt>
              </>
            ) : null}
          </>
        ) : null}
      </ScrollView>
    </Screen>
  );
}
