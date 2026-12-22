import { useMemo, useState, type ReactNode } from 'react';
import { FlatList, KeyboardAvoidingView, Modal, Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/components/icon';
import { Badge, Button, Chip, Divider, Field, Row, Txt } from '@/components/ui';
import { radius, space, useTheme } from '@/lib/theme';

const grouped = (v: string) => {
  const n = Number(v);
  return v.trim() && Number.isFinite(n) && n >= 1000 ? `AED ${n.toLocaleString('en-US', { maximumFractionDigits: 2 })}` : '';
};

/** A number box. Keeps digits and one point only; `money` shows the amount with thousands separators under it. */
export function NumField({
  label,
  value,
  onChange,
  money,
  placeholder,
  testID,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  money?: boolean;
  placeholder?: string;
  testID?: string;
}) {
  const hint = money ? grouped(value) : '';
  return (
    <View style={{ flex: 1, minWidth: 130 }}>
      <Field
        label={label}
        value={value}
        placeholder={placeholder}
        keyboardType="decimal-pad"
        testID={testID}
        accessibilityLabel={label}
        onChangeText={(s) => onChange(s.replace(/[^\d.]/g, '').replace(/(\..*)\./g, '$1'))}
      />
      {hint ? (
        <Txt variant="caption" tone="faint" style={{ marginTop: 2 }}>
          {hint}
        </Txt>
      ) : null}
    </View>
  );
}

/** Two boxes side by side; they stack on a narrow phone or with large text. */
export function Pair({ children }: { children: ReactNode }) {
  return <Row style={{ gap: space.md, flexWrap: 'wrap', alignItems: 'flex-start' }}>{children}</Row>;
}

export function Choice<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <View style={{ gap: 6 }}>
      <Txt variant="field">{label}</Txt>
      <Row style={{ flexWrap: 'wrap', gap: space.sm }}>
        {options.map((o) => (
          <Chip key={o.value} label={o.label} selected={o.value === value} onPress={() => onChange(o.value)} />
        ))}
      </Row>
    </View>
  );
}

/** A titled part of the form that opens and closes. */
export function Fold({ title, hint, badge, open, onToggle, children }: { title: string; hint?: string; badge?: string; open: boolean; onToggle: () => void; children: ReactNode }) {
  const t = useTheme();
  return (
    <View style={{ borderRadius: radius.md, borderWidth: 1, borderColor: t.border, backgroundColor: t.surface }}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={onToggle} style={{ padding: space.lg }}>
        <Row>
          <View style={{ flex: 1 }}>
            <Txt variant="bodyStrong">{title}</Txt>
            {hint ? (
              <Txt variant="caption" tone="muted">
                {hint}
              </Txt>
            ) : null}
          </View>
          {badge ? <Badge label={badge} tone="warning" /> : null}
          <View style={{ transform: [{ rotate: open ? '-90deg' : '90deg' }] }}>
            <Icon name="chevron" size={14} color={t.textFaint} />
          </View>
        </Row>
      </Pressable>
      {open ? <View style={{ padding: space.lg, paddingTop: 0, gap: space.md }}>{children}</View> : null}
    </View>
  );
}

export interface PickItem {
  key: string;
  title: string;
  subtitle?: string;
  badge?: string;
}

/** The box that opens a picker, showing the current choice. */
export function PickButton({ label, value, onPress, testID }: { label: string; value: string; onPress: () => void; testID?: string }) {
  const t = useTheme();
  return (
    <View style={{ gap: 6 }}>
      <Txt variant="field">{label}</Txt>
      <Pressable
        testID={testID}
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${value}. Tap to change`}
        onPress={onPress}
        style={({ pressed }) => ({
          minHeight: 54,
          borderRadius: radius.md,
          paddingHorizontal: space.lg,
          backgroundColor: t.surfaceAlt,
          flexDirection: 'row',
          alignItems: 'center',
          gap: space.sm,
          opacity: pressed ? 0.8 : 1,
        })}
      >
        <Txt variant="bodyStrong" style={{ flex: 1 }} numberOfLines={2}>
          {value}
        </Txt>
        <View style={{ transform: [{ rotate: '90deg' }] }}>
          <Icon name="chevron" size={14} color={t.textMuted} />
        </View>
      </Pressable>
    </View>
  );
}

/** Full-screen searchable list (banks, enquiries). */
export function PickerSheet({
  title,
  items,
  selected,
  empty,
  onPick,
  onClose,
}: {
  title: string;
  items: PickItem[];
  selected?: string;
  empty?: string;
  onPick: (key: string) => void;
  onClose: () => void;
}) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const [q, setQ] = useState('');
  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return s ? items.filter((i) => `${i.title} ${i.subtitle ?? ''}`.toLowerCase().includes(s)) : items;
  }, [q, items]);
  return (
    <Modal visible animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: t.bg, paddingTop: insets.top + space.md }}>
        <Row style={{ paddingHorizontal: space.xl, paddingBottom: space.md }}>
          <Txt variant="h2" style={{ flex: 1 }}>
            {title}
          </Txt>
          <Button small kind="secondary" title="Close" onPress={onClose} />
        </Row>
        <View style={{ paddingHorizontal: space.xl, paddingBottom: space.md }}>
          <Field label="Search" value={q} onChangeText={setQ} autoCorrect={false} />
        </View>
        <FlatList
          data={shown}
          keyExtractor={(i) => i.key}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingBottom: insets.bottom + space.xl, backgroundColor: t.surface }}
          ItemSeparatorComponent={Divider}
          ListEmptyComponent={
            <Txt tone="muted" style={{ padding: space.xl }}>
              {empty ?? 'Nothing matches.'}
            </Txt>
          }
          renderItem={({ item }) => (
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ selected: item.key === selected }}
              onPress={() => onPick(item.key)}
              style={({ pressed }) => ({ paddingHorizontal: space.xl, paddingVertical: space.md, minHeight: 56, backgroundColor: pressed ? t.surfaceAlt : t.surface })}
            >
              <Row>
                <View style={{ flex: 1 }}>
                  <Txt variant="bodyStrong">{item.title}</Txt>
                  {item.subtitle ? (
                    <Txt variant="caption" tone="muted">
                      {item.subtitle}
                    </Txt>
                  ) : null}
                </View>
                {item.badge ? <Badge label={item.badge} /> : null}
                {item.key === selected ? <Icon name="check" size={18} color={t.success} /> : null}
              </Row>
            </Pressable>
          )}
        />
      </KeyboardAvoidingView>
    </Modal>
  );
}
