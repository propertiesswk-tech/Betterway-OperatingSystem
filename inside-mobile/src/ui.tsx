import { type ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View, type TextInputProps, type ViewStyle } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { C } from './lib/theme';

export function Screen({ children, edges = ['top'] }: { children: ReactNode; edges?: ('top' | 'bottom')[] }) {
  return (
    <SafeAreaView style={s.screen} edges={edges}>
      {children}
    </SafeAreaView>
  );
}

export function Title({ children, sub }: { children: string; sub?: string }) {
  return (
    <View style={s.titleWrap}>
      <Text style={s.title}>{children}</Text>
      {sub ? <Text style={s.sub}>{sub}</Text> : null}
    </View>
  );
}

export function Avatar({ name, size = 46 }: { name: string; size?: number }) {
  const ini = name.split(' ').map((p) => p[0]).filter(Boolean).slice(0, 2).join('').toUpperCase() || '?';
  return (
    <View style={[s.avatar, { width: size, height: size, borderRadius: size / 2 }]}>
      <Text style={[s.avatarText, { fontSize: size * 0.36 }]}>{ini}</Text>
    </View>
  );
}

export function Row({ title, sub, right, badge, onPress, avatar }: { title: string; sub?: string; right?: string; badge?: number; onPress?: () => void; avatar?: boolean }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [s.row, pressed && { backgroundColor: C.panel }]}>
      {avatar !== false ? <Avatar name={title} /> : null}
      <View style={{ flex: 1, gap: 3 }}>
        <Text style={s.rowTitle} numberOfLines={1}>{title}</Text>
        {sub ? <Text style={s.rowSub} numberOfLines={1}>{sub}</Text> : null}
      </View>
      <View style={{ alignItems: 'flex-end', gap: 6 }}>
        {right ? <Text style={s.rowRight}>{right}</Text> : null}
        {badge ? <View style={s.badge}><Text style={s.badgeText}>{badge > 99 ? '99+' : badge}</Text></View> : null}
      </View>
    </Pressable>
  );
}

export function Button({ label, onPress, busy, kind = 'primary', style }: { label: string; onPress: () => void; busy?: boolean; kind?: 'primary' | 'ghost'; style?: ViewStyle }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={busy}
      style={({ pressed }) => [s.btn, kind === 'ghost' && s.btnGhost, pressed && { opacity: 0.8 }, style]}
    >
      {busy ? <ActivityIndicator color={kind === 'ghost' ? C.gold : C.ink} /> : <Text style={[s.btnText, kind === 'ghost' && { color: C.gold }]}>{label}</Text>}
    </Pressable>
  );
}

export function Field(props: TextInputProps & { label?: string }) {
  const { label, style, ...rest } = props;
  return (
    <View style={{ gap: 6 }}>
      {label ? <Text style={s.label}>{label}</Text> : null}
      <TextInput placeholderTextColor={C.muted} {...rest} style={[s.input, rest.multiline && { minHeight: 90, textAlignVertical: 'top' }, style]} />
    </View>
  );
}

export function Chip({ label, active, onPress }: { label: string; active?: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={[s.chip, active && s.chipOn]}>
      <Text style={[s.chipText, active && { color: C.ink }]}>{label}</Text>
    </Pressable>
  );
}

export const Empty = ({ text }: { text: string }) => <Text style={s.empty}>{text}</Text>;

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.navy },
  titleWrap: { paddingHorizontal: 20, paddingTop: 12, paddingBottom: 14, gap: 4 },
  title: { color: C.text, fontSize: 30, fontWeight: '800' },
  sub: { color: C.muted, fontSize: 14 },
  avatar: { backgroundColor: C.greenDark, alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: '#fff', fontWeight: '800' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 20, paddingVertical: 14 },
  rowTitle: { color: C.text, fontSize: 17, fontWeight: '700' },
  rowSub: { color: C.muted, fontSize: 14 },
  rowRight: { color: C.muted, fontSize: 12 },
  badge: { backgroundColor: C.green, minWidth: 22, height: 22, borderRadius: 11, paddingHorizontal: 6, alignItems: 'center', justifyContent: 'center' },
  badgeText: { color: '#fff', fontSize: 12, fontWeight: '800' },
  btn: { backgroundColor: C.gold, borderRadius: 16, paddingVertical: 16, alignItems: 'center' },
  btnGhost: { backgroundColor: 'transparent', borderWidth: 1, borderColor: C.gold },
  btnText: { color: C.ink, fontSize: 16, fontWeight: '800' },
  label: { color: C.muted, fontSize: 13, fontWeight: '600' },
  input: { backgroundColor: C.panel, color: C.text, borderRadius: 14, borderWidth: 1, borderColor: C.line, paddingHorizontal: 16, paddingVertical: 14, fontSize: 16 },
  chip: { borderRadius: 20, borderWidth: 1, borderColor: C.line, paddingHorizontal: 16, paddingVertical: 10, backgroundColor: C.panel },
  chipOn: { backgroundColor: C.gold, borderColor: C.gold },
  chipText: { color: C.text, fontSize: 14, fontWeight: '600' },
  empty: { color: C.muted, textAlign: 'center', padding: 40, fontSize: 15 },
});
