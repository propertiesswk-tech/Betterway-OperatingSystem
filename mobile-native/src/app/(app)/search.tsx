import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { FlatList, Platform, TextInput, View } from 'react-native';

import { Badge, Card, EmptyState, ErrorBanner, Row, Txt } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { Icon } from '@/components/icon';
import { mapWebHrefToNativeRoute } from '@/lib/notifications-engine';
import { fontFor, radius, space, useTheme } from '@/lib/theme';

interface Hit {
  type: string;
  title: string;
  subtitle: string;
  href: string;
}

export default function Search() {
  const t = useTheme();
  const { user } = useAuth();
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<Hit[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Debounced server search (role-scoped: advisors only see their own cases and enquiries).
  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) return;
    const ctrl = new AbortController();
    const timer = setTimeout(() => {
      api<{ results: Hit[] }>(`/utilities/search?q=${encodeURIComponent(term)}`, { signal: ctrl.signal })
        .then((r) => {
          setHits(r.results);
          setError(null);
        })
        .catch((e) => e?.name !== 'AbortError' && setError(e instanceof ApiError ? e.message : 'Search failed'));
    }, 300);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [q]);

  const open = (h: Hit) => {
    if (h.type === 'Case' || h.type === 'Enquiry') {
      router.navigate({ pathname: '/pipeline', params: h.type === 'Enquiry' ? { view: 'leads' } : {} });
      return;
    }
    const target = mapWebHrefToNativeRoute(h.href, user?.id);
    if (target === '/notifications' && !h.href.includes('notification')) {
      router.navigate('/utilities' as never);
      return;
    }
    router.push(target as never);
  };

  return (
    <FlatList
      style={{ flex: 1, backgroundColor: t.bg }}
      data={q.trim().length >= 2 ? (hits ?? []) : []}
      keyExtractor={(h, i) => `${h.type}-${h.title}-${i}`}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ padding: space.xl, gap: space.sm }}
      ListHeaderComponent={
        <View style={{ gap: space.md, marginBottom: space.sm }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, height: 54, borderRadius: radius.pill, backgroundColor: t.surfaceAlt, paddingHorizontal: space.lg }}>
          <Icon name="search" size={20} color={t.text} />
          <TextInput
            autoFocus
            value={q}
            onChangeText={setQ}
            placeholder="Client, case code, bank, developer, community"
            placeholderTextColor={t.textFaint}
            autoCorrect={false}
            clearButtonMode="while-editing"
            accessibilityLabel="Search"
            style={[{ flex: 1, minWidth: 0, height: 54, color: t.text, fontSize: 17, fontFamily: fontFor(600) }, Platform.OS === 'web' && ({ outlineStyle: 'none' } as object)]}
          />
          </View>
          {error ? <ErrorBanner message={error} /> : null}
        </View>
      }
      ListEmptyComponent={<EmptyState icon="pipeline" title={q.trim().length < 2 ? 'Search everything' : 'No matches'} body={q.trim().length < 2 ? 'Type at least 2 letters.' : undefined} />}
      renderItem={({ item }) => (
        <Card onPress={() => open(item)}>
          <Row style={{ alignItems: 'flex-start', gap: space.sm }}>
            <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
              <Txt variant="bodyStrong" numberOfLines={2}>
                {item.title}
              </Txt>
              <Txt variant="caption" tone="muted" numberOfLines={2}>
                {item.subtitle}
              </Txt>
            </View>
            <Badge label={item.type} tone="info" />
          </Row>
        </Card>
      )}
    />
  );
}
