import { useState } from 'react';
import { Pressable, TextInput, View } from 'react-native';

import { Icon } from '@/components/icon';
import { useJob } from '@/components/page';
import { Card, tap, Txt } from '@/components/ui';
import { api } from '@/lib/api';
import { WORK_KIND_META, type WorkEntry, type WorkKind } from '@/lib/staff-day';
import { radius, space, useTheme } from '@/lib/theme';

/** What is counted most often comes first; the rest opens with one press. */
const COUNTED: WorkKind[] = ['CALL', 'FOLLOW_UP', 'MEETING', 'VISIT', 'DOCS', 'LOGIN', 'BANK', 'ENQUIRY', 'B2B', 'OTHER'];
const SHORT = 4;

/** Work done many times a day outside the app: type the number, or tap plus and minus. */
export function QuickCount({ entries, onSaved }: { entries: WorkEntry[]; onSaved: () => Promise<void> }) {
  const t = useTheme();
  const [busy, run] = useJob();
  const [last, setLast] = useState<WorkKind | null>(null);
  const [all, setAll] = useState(false);
  const [draft, setDraft] = useState<{ kind: WorkKind; text: string } | null>(null);
  const counted = (k: WorkKind) => entries.find((e) => e.kind === k && e.source === 'count')?.qty ?? 0;
  const save = (kind: WorkKind, change: { delta: number } | { qty: number }) => {
    setLast(kind);
    void run(async () => {
      await api('/daily-work/quick', { body: { kind, ...change } });
      await onSaved();
    });
  };
  const commit = (kind: WorkKind) => {
    const text = draft?.kind === kind ? draft.text : '';
    setDraft(null);
    if (text && Number(text) !== counted(kind)) save(kind, { qty: Number(text) });
  };
  const button = (kind: WorkKind, delta: 1 | -1) => {
    const off = busy || (delta < 0 ? !counted(kind) : counted(kind) >= 999);
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`One ${delta > 0 ? 'more' : 'fewer'}: ${WORK_KIND_META[kind].label}`}
        disabled={off}
        onPress={() => {
          tap();
          save(kind, { delta });
        }}
        style={{ width: 44, height: 44, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', backgroundColor: delta > 0 ? t.primary : t.surfaceAlt, opacity: off && !(busy && last === kind) ? 0.5 : 1 }}>
        {delta > 0 ? <Icon name="plus" size={18} color={t.primaryText} /> : <Txt style={{ fontSize: 22, lineHeight: 26 }}>−</Txt>}
      </Pressable>
    );
  };
  // A kind that was counted today is always shown.
  const shown = COUNTED.filter((k, i) => all || i < SHORT || counted(k));
  return (
    <Card style={{ gap: space.md }}>
      <View>
        <Txt variant="bodyStrong">Quick count</Txt>
        <Txt variant="caption" tone="muted">
          Only for work done outside the app. Press a number to type your own. Calls, follow-ups and tasks finished here are added by themselves.
        </Txt>
      </View>
      {shown.map((k) => (
        <View key={k} style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
          <Txt style={{ flex: 1 }}>{WORK_KIND_META[k].label}</Txt>
          {button(k, -1)}
          <TextInput
            accessibilityLabel={`Number of ${WORK_KIND_META[k].label.toLowerCase()}`}
            keyboardType="number-pad"
            maxLength={3}
            selectTextOnFocus
            value={draft?.kind === k ? draft.text : String(counted(k))}
            onFocus={() => setDraft({ kind: k, text: String(counted(k)) })}
            onChangeText={(v) => setDraft({ kind: k, text: v.replace(/\D/g, '') })}
            onBlur={() => commit(k)}
            returnKeyType="done"
            style={{ width: 60, height: 44, borderRadius: radius.md, textAlign: 'center', fontSize: 18, fontWeight: '700', paddingVertical: 0, color: t.text, backgroundColor: t.surfaceAlt }}
          />
          {button(k, 1)}
        </View>
      ))}
      {all ? null : (
        <Pressable accessibilityRole="button" hitSlop={10} onPress={() => setAll(true)}>
          <Txt variant="caption" tone="primary">
            Count other work »
          </Txt>
        </Pressable>
      )}
    </Card>
  );
}
