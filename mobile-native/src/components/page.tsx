import { type ReactNode, useState } from 'react';
import { Alert, RefreshControl, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { KeyboardScroll } from '@/components/keyboard-scroll';
import { Chip, ErrorBanner, Row, Skeleton, success, Txt, warn } from '@/components/ui';
import { space, useTheme } from '@/lib/theme';

interface Feed {
  data: unknown;
  error: { message: string } | null;
  refreshing: boolean;
  refresh: () => Promise<void>;
  reload: () => Promise<void>;
}

/** A page with its title, pull-to-refresh, the loading state and a retry when the connection fails. */
export function Page({ title, subtitle, feed, children }: { title: string; subtitle?: string; feed?: Feed; children?: ReactNode }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <KeyboardScroll
      style={{ flex: 1, backgroundColor: t.bg }}
      contentContainerStyle={{ padding: space.xl, paddingBottom: Math.max(insets.bottom, space.xl) + space.xxl, gap: space.lg }}
      refreshControl={feed ? <RefreshControl refreshing={feed.refreshing} onRefresh={() => void feed.refresh()} tintColor={t.primary} /> : undefined}>
      <View>
        <Txt variant="title">{title}</Txt>
        {subtitle ? (
          <Txt variant="caption" tone="muted">
            {subtitle}
          </Txt>
        ) : null}
      </View>
      {feed?.error ? <ErrorBanner message={feed.error.message} onRetry={() => void feed.reload()} /> : null}
      {feed && feed.data === undefined && !feed.error ? (
        <View style={{ gap: space.md }}>
          <Skeleton height={120} />
          <Skeleton height={220} />
        </View>
      ) : null}
      {children}
    </KeyboardScroll>
  );
}

/** One choice from a few: a line of chips, side-scrolling when `scroll` is set. */
export function Choice<T extends string>({
  label,
  options,
  value,
  onChange,
  scroll,
}: {
  label?: string;
  options: readonly { value: T; label: string; count?: number }[];
  value: T;
  onChange: (v: T) => void;
  scroll?: boolean;
}) {
  const chips = options.map((o) => <Chip key={o.value} label={o.label} count={o.count} selected={o.value === value} onPress={() => onChange(o.value)} />);
  return (
    <View style={{ gap: space.sm }}>
      {label ? <Txt variant="field">{label}</Txt> : null}
      {scroll ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm }}>
          {chips}
        </ScrollView>
      ) : (
        <Row style={{ gap: space.sm, flexWrap: 'wrap' }}>{chips}</Row>
      )}
    </View>
  );
}

/** Runs a save once at a time, with the buzz and the message when it fails. Resolves to true when it worked. */
export function useJob(): [boolean, (job: () => Promise<unknown>, failed?: string) => Promise<boolean>] {
  const [busy, setBusy] = useState(false);
  const run = async (job: () => Promise<unknown>, failed = 'Not saved') => {
    setBusy(true);
    try {
      await job();
      success();
      return true;
    } catch (err) {
      warn();
      Alert.alert(failed, (err as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  };
  return [busy, run];
}

/** Two columns of facts: "Days late", "2". */
export function Facts({ items }: { items: readonly (readonly [string, string | number])[] }) {
  return (
    <View style={{ gap: 6 }}>
      {items.map(([k, v]) => (
        <Row key={k} style={{ justifyContent: 'space-between' }}>
          <Txt variant="caption" tone="muted" style={{ flex: 1 }}>
            {k}
          </Txt>
          <Txt variant="caption" style={{ fontWeight: '700' }}>
            {String(v)}
          </Txt>
        </Row>
      ))}
    </View>
  );
}
