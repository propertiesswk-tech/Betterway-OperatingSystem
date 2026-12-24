import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { Icon } from '@/components/icon';
import { useJob } from '@/components/page';
import { Card, tap, Txt } from '@/components/ui';
import { api } from '@/lib/api';
import { WORK_KIND_META, type WorkEntry, type WorkKind } from '@/lib/staff-day';
import { radius, space, useTheme } from '@/lib/theme';

const COUNTED: WorkKind[] = ['CALL', 'FOLLOW_UP', 'MEETING', 'VISIT', 'DOCS', 'LOGIN'];

/** Work done many times a day: tap plus for one more, minus when it was one too many. */
export function QuickCount({ entries, onSaved }: { entries: WorkEntry[]; onSaved: () => Promise<void> }) {
  const t = useTheme();
  const [busy, run] = useJob();
  const [last, setLast] = useState<WorkKind | null>(null);
  const counted = (k: WorkKind) => entries.find((e) => e.kind === k && e.source === 'count')?.qty ?? 0;
  const step = (kind: WorkKind, delta: number) => {
    tap();
    setLast(kind);
    void run(async () => {
      await api('/daily-work/quick', { body: { kind, delta } });
      await onSaved();
    });
  };
  const button = (kind: WorkKind, delta: 1 | -1) => {
    const off = busy || (delta < 0 && !counted(kind));
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`One ${delta > 0 ? 'more' : 'fewer'}: ${WORK_KIND_META[kind].label}`}
        disabled={off}
        onPress={() => step(kind, delta)}
        style={{ width: 44, height: 44, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', backgroundColor: delta > 0 ? t.primary : t.surfaceAlt, opacity: off && !(busy && last === kind) ? 0.5 : 1 }}>
        {delta > 0 ? <Icon name="plus" size={18} color={t.primaryText} /> : <Txt style={{ fontSize: 22, lineHeight: 26 }}>−</Txt>}
      </Pressable>
    );
  };
  return (
    <Card style={{ gap: space.md }}>
      <View>
        <Txt variant="bodyStrong">Quick count</Txt>
        <Txt variant="caption" tone="muted">
          Only for work done outside the app. Calls and follow-ups made here are added by themselves.
        </Txt>
      </View>
      {COUNTED.map((k) => (
        <View key={k} style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
          <Txt style={{ flex: 1 }}>{WORK_KIND_META[k].label}</Txt>
          {button(k, -1)}
          <Txt variant="bodyStrong" style={{ minWidth: 34, textAlign: 'center', fontSize: 18 }}>
            {String(counted(k))}
          </Txt>
          {button(k, 1)}
        </View>
      ))}
    </Card>
  );
}
