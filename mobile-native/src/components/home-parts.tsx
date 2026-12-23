import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { Children, isValidElement, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Icon, type IconName } from '@/components/icon';
import { Badge, Card, Divider, IconBubble, Row, tap, Txt, type Tone } from '@/components/ui';
import type { Shortcut } from '@/lib/shortcuts';
import { Brand, radius, space, useTheme } from '@/lib/theme';

const press = (run: () => void) => () => {
  tap();
  run();
};

/** Search on the left, every page on the right. */
export function HomeSearch() {
  const t = useTheme();
  return (
    <Row style={{ gap: 10, paddingHorizontal: space.xl }}>
      <Pressable
        accessibilityRole="search"
        accessibilityLabel="Search"
        onPress={press(() => router.push('/search'))}
        style={({ pressed }) => [styles.search, { backgroundColor: t.surface, borderColor: t.border, opacity: pressed ? 0.8 : 1 }]}>
        <Icon name="search" size={19} color={t.brand} />
        <Txt tone="muted" numberOfLines={1} style={{ flex: 1, minWidth: 0 }}>
          Search client or case
        </Txt>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="All pages"
        onPress={press(() => router.push('/desks'))}
        style={({ pressed }) => [styles.allPages, { backgroundColor: t.surface, borderColor: t.border, opacity: pressed ? 0.8 : 1 }]}>
        <Icon name="grid" size={20} color={t.brand} />
      </Pressable>
    </Row>
  );
}

export type NextUp = { kind: string; title: string; icon: IconName; go: () => void };

/** The one thing to do next. */
export function NextUpCard({ next }: { next: NextUp }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${next.kind}: ${next.title}`}
      onPress={press(next.go)}
      style={({ pressed }) => pressed && { opacity: 0.9 }}>
      <LinearGradient colors={[Brand.teal, Brand.emeraldDeep]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.next}>
        <View style={styles.nextIcon}>
          <Icon name={next.icon} size={22} color={Brand.teal} />
        </View>
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Txt variant="caption" style={{ color: '#D7ECE5' }} numberOfLines={1}>
            {next.kind}
          </Txt>
          <Txt variant="bodyStrong" numberOfLines={2} style={{ color: '#FFFFFF', fontSize: 16 }}>
            {next.title}
          </Txt>
        </View>
        <Icon name="arrow" size={20} color="#FFFFFF" />
      </LinearGradient>
    </Pressable>
  );
}

export type Stat = { label: string; value: string | number; go: () => void };

/** Three numbers of today in one card. Each one opens its list. */
export function StatRow({ stats }: { stats: Stat[] }) {
  const t = useTheme();
  return (
    <Card padded={false} style={{ flexDirection: 'row' }}>
      {stats.map((s, i) => (
        <Pressable
          key={s.label}
          accessibilityRole="button"
          accessibilityLabel={`${s.label}: ${s.value}`}
          onPress={press(s.go)}
          style={({ pressed }) => [styles.stat, i > 0 && { borderLeftWidth: 1, borderLeftColor: t.border }, pressed && { opacity: 0.6 }]}>
          <Txt variant="numeral" numberOfLines={1} adjustsFontSizeToFit tone={s.value === 0 ? 'faint' : 'text'}>
            {s.value}
          </Txt>
          <Txt variant="caption" tone="muted" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85} style={{ fontSize: 12.5 }}>
            {s.label}
          </Txt>
        </Pressable>
      ))}
    </Card>
  );
}

/** Shortcuts, four in a row. */
export function ShortcutTiles({ items }: { items: Shortcut[] }) {
  const t = useTheme();
  return (
    <View style={styles.tiles}>
      {items.map((it) => (
        <Pressable
          key={it.key}
          onPress={press(it.onPress)}
          accessibilityRole="button"
          accessibilityLabel={it.badge ? `${it.label}, ${it.badge} new` : it.label}
          style={({ pressed }) => [styles.tileWrap, pressed && { opacity: 0.7 }]}>
          <View style={[styles.tile, { backgroundColor: t.surface, borderColor: t.border }]}>
            {it.image ? (
              <Image source={it.image} style={styles.tileImage} contentFit="contain" accessibilityIgnoresInvertColors />
            ) : (
              <Icon name={it.icon} size={24} color={t.brand} />
            )}
            {it.badge ? (
              <View style={[styles.tileBadge, { backgroundColor: t.danger, borderColor: t.bg }]}>
                <Txt style={styles.tileBadgeText}>{it.badge > 99 ? '99+' : it.badge}</Txt>
              </View>
            ) : it.dot ? (
              <View style={[styles.tileDot, { backgroundColor: t.gold, borderColor: t.bg }]} />
            ) : null}
          </View>
          <Txt variant="caption" style={styles.tileLabel} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85}>
            {it.label}
          </Txt>
        </Pressable>
      ))}
    </View>
  );
}

/** Lines in one card, with a thin rule between them. */
export function Lines({ children }: { children: ReactNode }) {
  return (
    <Card padded={false}>
      {Children.toArray(children).map((line, i) => (
        // Its own key: an opened line stays open when another one comes or goes.
        <View key={(isValidElement(line) && line.key) || i}>
          {i ? <Divider inset={64} /> : null}
          {line}
        </View>
      ))}
    </Card>
  );
}

/**
 * One line for each area: name, what stands there now and, only when something is late, a small mark.
 * With content a press opens it under the line; with `onPress` it opens the page.
 */
export function Line({
  icon,
  title,
  summary,
  mark,
  markTone = 'danger',
  startOpen = false,
  onPress,
  children,
}: {
  icon: IconName;
  title: string;
  summary?: string;
  mark?: string;
  markTone?: Tone;
  startOpen?: boolean;
  onPress?: () => void;
  children?: ReactNode;
}) {
  const t = useTheme();
  const [touched, setOpen] = useState<boolean | null>(null);
  const folds = !onPress;
  const open = folds && (touched ?? startOpen);
  return (
    <View>
      <Pressable
        accessibilityRole="button"
        accessibilityState={folds ? { expanded: open } : undefined}
        accessibilityLabel={[title, summary, mark].filter(Boolean).join(', ')}
        onPress={press(onPress ?? (() => setOpen(!open)))}
        style={({ pressed }) => [styles.line, pressed && { opacity: 0.6 }]}>
        <IconBubble name={icon} color={t.brand} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Txt variant="bodyStrong" numberOfLines={1}>
            {title}
          </Txt>
          {summary ? (
            <Txt variant="caption" tone="muted" numberOfLines={1}>
              {summary}
            </Txt>
          ) : null}
        </View>
        {mark ? <Badge label={mark} tone={markTone} style={{ alignSelf: 'center' }} /> : null}
        <View style={styles.arrow}>
          <Icon name={folds ? (open ? 'up' : 'down') : 'chevron'} size={folds ? 18 : 14} color={t.textFaint} />
        </View>
      </Pressable>
      {open ? <View style={{ paddingBottom: space.lg }}>{children}</View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  search: { flex: 1, height: 48, borderRadius: 24, borderWidth: 1, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: space.lg },
  allPages: { width: 48, height: 48, borderRadius: 24, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  next: { borderRadius: radius.lg, padding: space.lg, flexDirection: 'row', alignItems: 'center', gap: 14 },
  nextIcon: { width: 44, height: 44, borderRadius: 15, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  stat: { flex: 1, minWidth: 0, paddingVertical: 14, paddingHorizontal: 13 },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', rowGap: space.lg },
  tileWrap: { width: '25%', alignItems: 'center', paddingHorizontal: 2 },
  tile: { width: 56, height: 56, borderRadius: 18, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  tileImage: { width: 56, height: 56, borderRadius: 18 },
  tileLabel: { fontWeight: '600', marginTop: 6, textAlign: 'center', fontSize: 12 },
  tileBadge: {
    position: 'absolute',
    top: -6,
    right: -8,
    minWidth: 21,
    height: 21,
    borderRadius: 11,
    paddingHorizontal: 5,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tileBadgeText: { color: '#FFFFFF', fontSize: 10.5, lineHeight: 14, fontWeight: '800' },
  tileDot: { position: 'absolute', top: -3, right: -3, width: 13, height: 13, borderRadius: 7, borderWidth: 2 },
  line: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, paddingVertical: 13 },
  arrow: { width: 18, alignItems: 'center' },
});
