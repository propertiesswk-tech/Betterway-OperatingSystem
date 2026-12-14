import { useState } from 'react';
import { Alert, FlatList, Pressable, View } from 'react-native';

import { Button, ListRow, SectionHeader, Txt } from '@/components/ui';
import { api } from '@/lib/api';
import { timeAgo } from '@/lib/format';
import { space, useTheme } from '@/lib/theme';
import type { PbxCdr } from '@/lib/types';
import { useApi } from '@/lib/use-api';

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '+', '0', '⌫'];

export default function Phone() {
  const t = useTheme();
  const [num, setNum] = useState('');
  const [busy, setBusy] = useState(false);
  const { data, reload } = useApi<{ calls: PbxCdr[] }>('/pbx/calls', { pollMs: 20_000 });

  const press = (k: string) => setNum((n) => (k === '⌫' ? n.slice(0, -1) : n.length < 20 ? n + k : n));
  const dial = async (to: string, name?: string) => {
    if (!to || busy) return;
    setBusy(true);
    try {
      const r = await api<{ message?: string }>('/pbx/call', { body: { to, contactName: name } });
      Alert.alert('Calling', r.message || 'Your phone will ring first, then we connect the client.');
      setNum('');
      reload();
    } catch (e) {
      Alert.alert('Call failed', e instanceof Error ? e.message : 'Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <FlatList
      style={{ flex: 1, backgroundColor: t.bg }}
      data={data?.calls ?? []}
      keyExtractor={(c) => c.id}
      contentContainerStyle={{ paddingBottom: 80 }}
      ListHeaderComponent={
        <View style={{ padding: space.xl, gap: space.md }}>
          <Txt tone="muted">Calls to clients go through the office phone line. Your phone rings first, then we connect the client.</Txt>
          <Txt variant="title" style={{ textAlign: 'center', minHeight: 40 }} numberOfLines={1}>
            {num || ' '}
          </Txt>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: space.md }}>
            {KEYS.map((k) => (
              <Pressable
                key={k}
                accessibilityLabel={k === '⌫' ? 'Delete digit' : k}
                onPress={() => press(k)}
                style={({ pressed }) => ({ width: '29%', minHeight: 56, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: pressed ? t.border : t.surface })}>
                <Txt variant="title">{k}</Txt>
              </Pressable>
            ))}
          </View>
          <Button title="Call" icon="call" loading={busy} disabled={!num} onPress={() => dial(num)} />
          <SectionHeader title="Recent calls" />
        </View>
      }
      renderItem={({ item }) => {
        const other = item.matchedContactName || item.destinationNumber || item.callerNumber || 'Unknown';
        return (
          <ListRow
            title={other}
            subtitle={`${item.direction === 'INBOUND' ? 'Incoming' : 'Outgoing'}${item.disposition ? ` · ${item.disposition}` : ''}${item.durationSec ? ` · ${item.durationSec}s` : ''}`}
            right={item.startedAt ? <Txt variant="caption" tone="faint">{timeAgo(item.startedAt)}</Txt> : undefined}
            onPress={item.vaultLocked ? undefined : () => dial(item.direction === 'INBOUND' ? item.callerNumber ?? '' : item.destinationNumber ?? '', item.matchedContactName)}
          />
        );
      }}
    />
  );
}
