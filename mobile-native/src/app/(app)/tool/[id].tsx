import { Stack, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { Share, Switch, View } from 'react-native';

import { Button, Card, Chip, Divider, EmptyState, Field, Row, Txt } from '@/components/ui';
import { calcById } from '@/lib/calculators';
import { humanize } from '@/lib/format';
import { space, useTheme } from '@/lib/theme';
import { KeyboardScroll } from '@/components/keyboard-scroll';

export default function Tool() {
  const t = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const def = calcById(id);
  const [values, setValues] = useState<Record<string, string | boolean>>(() =>
    Object.fromEntries((def?.fields ?? []).map((f) => [f.key, f.kind === 'num' ? String(f.def) : f.def])),
  );

  const result = useMemo(() => {
    if (!def) return null;
    const parsed = Object.fromEntries(
      def.fields.map((f) => [f.key, f.kind === 'num' ? Number(String(values[f.key]).replace(/[^\d.-]/g, '')) || 0 : values[f.key]]),
    );
    try {
      return def.compute(parsed);
    } catch {
      return null;
    }
  }, [def, values]);

  if (!def) return <EmptyState icon="calculator" title="Tool not found" />;
  const set = (k: string, v: string | boolean) => setValues((p) => ({ ...p, [k]: v }));
  const toneColor = (tone?: string) => (tone === 'good' ? t.success : tone === 'bad' ? t.danger : tone === 'accent' ? t.accent : t.text);

  const share = () =>
    result &&
    Share.share({
      message: [`Betterway · ${def.title}`, `${result.headline.label}: ${result.headline.value}`, ...result.rows.map((r) => `${r.label}: ${r.value}`), result.note ?? '', 'Estimate only — lenders confirm in writing.']
        .filter(Boolean)
        .join('\n'),
    });

  return (
    <KeyboardScroll style={{ flex: 1, backgroundColor: t.bg }} contentContainerStyle={{ padding: space.xl, gap: space.lg, paddingBottom: 60 }} keyboardShouldPersistTaps="handled">
      <Stack.Screen options={{ title: def.title }} />
      {result ? (
        <Card>
          <Txt variant="label" tone="faint">
            {result.headline.label}
          </Txt>
          <Txt variant="display" tone="primary" adjustsFontSizeToFit numberOfLines={1}>
            {result.headline.value}
          </Txt>
          <Divider />
          {result.rows.map((r) => (
            <Row key={r.label} style={{ justifyContent: 'space-between', paddingVertical: 6 }}>
              <Txt tone="muted" style={{ flex: 1 }}>
                {r.label}
              </Txt>
              <Txt variant="bodyStrong" style={{ color: toneColor(r.tone), textAlign: 'right', flexShrink: 1 }}>
                {r.value}
              </Txt>
            </Row>
          ))}
          {result.note ? (
            <Txt variant="caption" tone="faint" style={{ marginTop: space.sm }}>
              {result.note}
            </Txt>
          ) : null}
        </Card>
      ) : null}

      {def.fields.map((f) =>
        f.kind === 'choice' ? (
          <View key={f.key} style={{ gap: space.sm }}>
            <Txt variant="label" tone="muted">
              {f.label}
            </Txt>
            <Row style={{ gap: space.sm, flexWrap: 'wrap' }}>
              {f.options.map((o) => (
                <Chip key={o} label={humanize(o).replace(/\bUae\b/, 'UAE')} selected={values[f.key] === o} onPress={() => set(f.key, o)} />
              ))}
            </Row>
          </View>
        ) : f.kind === 'toggle' ? (
          <Row key={f.key} style={{ justifyContent: 'space-between', alignItems: 'center', gap: space.sm }}>
            <Txt variant="bodyStrong" style={{ flex: 1 }}>
              {f.label}
            </Txt>
            <Switch value={Boolean(values[f.key])} onValueChange={(v) => set(f.key, v)} trackColor={{ false: t.border, true: '#0e6954' }} thumbColor="#ffffff" />
          </Row>
        ) : null,
      )}

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md }}>
        {def.fields.map((f) =>
          f.kind === 'num' ? (
            <View key={f.key} style={{ flexGrow: 1, flexBasis: '45%', minWidth: 138 }}>
              <Field label={f.suffix ? `${f.label} (${f.suffix})` : f.label} value={String(values[f.key])} onChangeText={(s) => set(f.key, s)} keyboardType="decimal-pad" />
            </View>
          ) : null,
        )}
      </View>

      <Button title="Share result" icon="chat" kind="secondary" onPress={share} />
      <Txt variant="caption" tone="faint">
        Same figures as Betterway OS on the web. Planning estimate using CBUAE and land-department rules, not a bank offer.
      </Txt>
    </KeyboardScroll>
  );
}
