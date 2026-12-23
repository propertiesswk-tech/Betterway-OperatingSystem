import { useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { View } from 'react-native';

import { Page } from '@/components/page';
import { Button, Card, Divider, EmptyState, Field, ListRow, SectionHeader, Txt } from '@/components/ui';
import type { DesksResponse } from '@/lib/desks';
import { explainButton, guideFor, PAGE_GUIDES, type PageGuide } from '@/lib/shared/guide';
import { space } from '@/lib/theme';
import { useApi } from '@/lib/use-api';

/** The button guide of the OS, with the same words: what a page is for, how to use it, and what each button does. */
export default function GuideScreen() {
  const { path = '' } = useLocalSearchParams<{ path?: string }>();
  const desks = useApi<DesksResponse>('/desks', { areas: ['settings', 'users'] });
  const [open, setOpen] = useState<PageGuide | null>(() => (path ? guideFor(path) : null));
  const [find, setFind] = useState('');
  const q = find.trim().toLowerCase();

  // Only the pages this person can open.
  const pages = useMemo(() => {
    const seen = new Set<PageGuide>();
    for (const f of desks.data?.folders ?? []) {
      for (const d of f.desks) {
        const g = guideFor(d.path);
        if (g) seen.add(g);
      }
    }
    return seen.size ? [...seen] : PAGE_GUIDES;
  }, [desks.data]);
  const buttons = useMemo(
    () => (q.length < 2 ? [] : pages.flatMap((g) => Object.keys(g.buttons ?? {}).filter((b) => b.toLowerCase().includes(q)).map((b) => ({ g, b })))).slice(0, 25),
    [pages, q],
  );

  if (open) return <PageHelp g={open} onBack={() => setOpen(null)} />;
  const shown = pages.filter((g) => !q || `${g.title} ${g.what}`.toLowerCase().includes(q));
  return (
    <Page title="Button guide" subtitle="What every page and button does, in simple words. Type the name of a button, or choose a page.">
      <Field label="Find a page or button" value={find} onChangeText={setFind} placeholder="Approve, lead, valuation…" autoCorrect={false} returnKeyType="search" />
      {buttons.length ? (
        <View>
          <SectionHeader title="Buttons" />
          <Card style={{ gap: space.lg }}>
            {buttons.map(({ g, b }) => (
              <ButtonHelp key={`${g.title}-${b}`} name={b} path={g.paths[0]} where={g.title} />
            ))}
          </Card>
        </View>
      ) : null}
      {shown.length ? (
        <View>
          <SectionHeader title="Pages" />
          <Card padded={false}>
            {shown.map((g, i) => (
              <View key={g.title}>
                {i ? <Divider inset={space.lg} /> : null}
                <ListRow title={g.title} subtitle={g.what} onPress={() => setOpen(g)} />
              </View>
            ))}
          </Card>
        </View>
      ) : !buttons.length ? (
        <EmptyState icon="search" title="Nothing with that name" body="Try one word, for example “approve” or “lead”." />
      ) : null}
    </Page>
  );
}

function PageHelp({ g, onBack }: { g: PageGuide; onBack: () => void }) {
  return (
    <Page title={g.title} subtitle={g.what}>
      <Button small title="All pages" icon="back" kind="ghost" onPress={onBack} style={{ alignSelf: 'flex-start' }} />
      <Txt variant="caption" tone="muted">{`Who uses it: ${g.who}`}</Txt>
      <View>
        <SectionHeader title="How to use it" />
        <Card style={{ gap: space.md }}>
          {g.steps.map((s, i) => (
            <View key={s} style={{ flexDirection: 'row', gap: space.md }}>
              <Txt variant="bodyStrong" tone="muted" style={{ minWidth: 20 }}>{`${i + 1}.`}</Txt>
              <Txt style={{ flex: 1 }}>{s}</Txt>
            </View>
          ))}
        </Card>
      </View>
      {g.cases.length ? (
        <View>
          <SectionHeader title="What if…" />
          <Card style={{ gap: space.lg }}>
            {g.cases.map(([what, then]) => (
              <View key={what} style={{ gap: 2 }}>
                <Txt variant="bodyStrong">{what}</Txt>
                <Txt tone="muted">{then}</Txt>
              </View>
            ))}
          </Card>
        </View>
      ) : null}
      {g.buttons ? (
        <View>
          <SectionHeader title="Buttons on this page" />
          <Card style={{ gap: space.lg }}>
            {Object.keys(g.buttons).map((b) => (
              <ButtonHelp key={b} name={b} path={g.paths[0]} />
            ))}
          </Card>
        </View>
      ) : null}
    </Page>
  );
}

function ButtonHelp({ name, path, where }: { name: string; path?: string; where?: string }) {
  const e = explainButton(name, path);
  return (
    <View style={{ gap: 2 }}>
      <Txt variant="bodyStrong">{name}</Txt>
      {where ? (
        <Txt variant="caption" tone="faint">
          {where}
        </Txt>
      ) : null}
      <Txt>{e.does}</Txt>
      {e.when ? <Txt variant="caption" tone="muted">{`When: ${e.when}`}</Txt> : null}
      {e.note ? <Txt variant="caption" tone="muted">{`Good to know: ${e.note}`}</Txt> : null}
    </View>
  );
}
