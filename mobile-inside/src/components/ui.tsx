import * as Haptics from 'expo-haptics';
import { type ReactNode, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type TextProps,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAuth } from '@/lib/auth';
import { initials } from '@/lib/format';
import { font, radius, space, useTheme } from '@/lib/theme';
import { Icon, type IconName } from './icon';

export const tap = () => {
  if (Platform.OS !== 'web') void Haptics.selectionAsync().catch(() => {});
};

type TxtVariant = 'title' | 'heading' | 'body' | 'label' | 'muted' | 'small' | 'caption';

export function Txt({ variant = 'body', style, color, ...rest }: TextProps & { variant?: TxtVariant; color?: string }) {
  const t = useTheme();
  const v = {
    title: { fontFamily: font.heavy, fontSize: 28, lineHeight: 34, color: t.text },
    heading: { fontFamily: font.bold, fontSize: 18, lineHeight: 24, color: t.text },
    body: { fontFamily: font.regular, fontSize: 16, lineHeight: 23, color: t.text },
    label: { fontFamily: font.semibold, fontSize: 15, lineHeight: 21, color: t.text },
    muted: { fontFamily: font.regular, fontSize: 15, lineHeight: 21, color: t.textMuted },
    small: { fontFamily: font.medium, fontSize: 13, lineHeight: 18, color: t.textMuted },
    caption: { fontFamily: font.semibold, fontSize: 12, lineHeight: 16, color: t.textFaint, letterSpacing: 0.4, textTransform: 'uppercase' as const },
  }[variant];
  return <Text {...rest} style={[v, color ? { color } : null, style]} />;
}

/** Clean Frosted Sovereign white header with optional circular back button and right actions. */
export function Header({ title, subtitle, right, onBack }: { title: string; subtitle?: string; right?: ReactNode; onBack?: () => void }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View
      style={{
        backgroundColor: t.header,
        paddingTop: insets.top + space.sm,
        paddingBottom: space.md,
        paddingHorizontal: 18,
        borderBottomWidth: 1,
        borderBottomColor: '#E6ECE9',
        shadowColor: '#070E1A',
        shadowOpacity: 0.04,
        shadowRadius: 12,
        shadowOffset: { width: 0, height: 3 },
        elevation: 2,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 44 }}>
        {onBack ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Back"
            hitSlop={12}
            onPress={() => {
              tap();
              onBack();
            }}
            style={({ pressed }) => ({
              width: 38,
              height: 38,
              borderRadius: 19,
              backgroundColor: pressed ? '#E4ECE8' : '#F3F7F5',
              borderWidth: 1,
              borderColor: '#E5ECE9',
              alignItems: 'center',
              justifyContent: 'center',
            })}
          >
            <Icon name="back" size={20} color={t.onHeader} />
          </Pressable>
        ) : null}
        <View style={{ flex: 1 }}>
          <Text numberOfLines={1} style={{ fontFamily: font.heavy, fontSize: onBack ? 20 : 25, color: t.onHeader }}>
            {title}
          </Text>
          {subtitle ? (
            <Text numberOfLines={1} style={{ fontFamily: font.medium, fontSize: 13, color: t.onHeaderMuted, marginTop: 2 }}>
              {subtitle}
            </Text>
          ) : null}
        </View>
        {right}
      </View>
    </View>
  );
}

export function HeaderButton({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={10}
      onPress={() => {
        tap();
        onPress();
      }}
      style={({ pressed }) => ({
        width: 40,
        height: 40,
        borderRadius: 20,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: pressed ? t.headerButtonPressed : t.headerButton,
      })}
    >
      <Icon name={icon} size={20} color={t.onHeader} />
    </Pressable>
  );
}

export function Screen({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const t = useTheme();
  return <View style={[{ flex: 1, backgroundColor: t.bg }, style]}>{children}</View>;
}

export function Card({ children, style, onPress }: { children: ReactNode; style?: StyleProp<ViewStyle>; onPress?: () => void }) {
  const t = useTheme();
  const base: ViewStyle = {
    backgroundColor: t.surface,
    borderRadius: 22,
    padding: space.lg,
    borderWidth: 1,
    borderColor: '#E6EBE8',
    shadowColor: '#070E1A',
    shadowOpacity: 0.05,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 5 },
    elevation: 2,
  };
  if (!onPress) return <View style={[base, style]}>{children}</View>;
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [base, { opacity: pressed ? 0.88 : 1 }, style]}>
      {children}
    </Pressable>
  );
}

/** The photo of a colleague (`userId`), or the first letters of the name when there is none. `photo` shows another picture, for example one that was just chosen. */
export function Avatar({ name, size = 48, online, tone, userId, photo }: { name: string; size?: number; online?: boolean; tone?: string; userId?: number | string | null; photo?: string | null }) {
  const t = useTheme();
  const { photoOf } = useAuth();
  const [failed, setFailed] = useState<string | null>(null);
  const src = photo === undefined ? photoOf(userId) : photo;
  const round = { width: size, height: size, borderRadius: size / 2 };
  return (
    <View style={{ width: size, height: size }}>
      {src && src !== failed ? (
        <Image source={{ uri: src }} style={[round, { backgroundColor: t.surfaceAlt }]} onError={() => setFailed(src)} accessibilityIgnoresInvertColors />
      ) : (
        <View style={[round, { backgroundColor: tone ?? t.brandSoft, alignItems: 'center', justifyContent: 'center' }]}>
          <Text style={{ fontFamily: font.bold, fontSize: size * 0.36, color: tone ? '#fff' : t.brand }}>{initials(name)}</Text>
        </View>
      )}
      {online ? (
        <View
          style={{
            position: 'absolute',
            right: 0,
            bottom: 0,
            width: size * 0.28,
            height: size * 0.28,
            borderRadius: size,
            backgroundColor: t.success,
            borderWidth: 2,
            borderColor: t.surface,
          }}
        />
      ) : null}
    </View>
  );
}

export function Badge({ count, tone }: { count: number; tone?: string }) {
  const t = useTheme();
  if (!count) return null;
  return (
    <View
      style={{
        minWidth: 22,
        height: 22,
        borderRadius: 11,
        paddingHorizontal: 6,
        backgroundColor: tone ?? t.brand,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Text style={{ fontFamily: font.bold, fontSize: 12, color: '#fff' }}>{count > 99 ? '99+' : count}</Text>
    </View>
  );
}

export function Pill({ label, tone, soft = true }: { label: string; tone?: string; soft?: boolean }) {
  const t = useTheme();
  const c = tone ?? t.brand;
  return (
    <View
      style={{
        alignSelf: 'flex-start',
        flexShrink: 0,
        paddingHorizontal: 10,
        paddingVertical: 4,
        borderRadius: radius.pill,
        backgroundColor: soft ? `${c}1f` : c,
      }}
    >
      <Text numberOfLines={1} style={{ fontFamily: font.semibold, fontSize: 12, color: soft ? c : '#fff' }}>
        {label}
      </Text>
    </View>
  );
}

export function ListRow({
  title,
  subtitle,
  meta,
  left,
  right,
  onPress,
  onLongPress,
  bold,
}: {
  title: string;
  subtitle?: string;
  meta?: string;
  left?: ReactNode;
  right?: ReactNode;
  onPress?: () => void;
  onLongPress?: () => void;
  bold?: boolean;
}) {
  const t = useTheme();
  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.md,
        paddingHorizontal: space.lg,
        paddingVertical: 14,
        backgroundColor: pressed ? t.surfaceAlt : t.surface,
      })}
    >
      {left}
      <View style={{ flex: 1, minWidth: 0 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
          <Text numberOfLines={1} style={{ flex: 1, fontFamily: bold ? font.bold : font.semibold, fontSize: 16, color: t.text }}>
            {title}
          </Text>
          {meta ? <Text style={{ fontFamily: font.medium, fontSize: 12, color: bold ? t.brand : t.textFaint }}>{meta}</Text> : null}
        </View>
        {subtitle || right ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, marginTop: 3 }}>
            <Text numberOfLines={1} style={{ flex: 1, fontFamily: bold ? font.medium : font.regular, fontSize: 14, color: bold ? t.text : t.textMuted }}>
              {subtitle}
            </Text>
            {right}
          </View>
        ) : null}
      </View>
    </Pressable>
  );
}

export const Divider = ({ inset = 76 }: { inset?: number }) => {
  const t = useTheme();
  return <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: t.border, marginLeft: inset }} />;
};

export function Button({
  label,
  onPress,
  icon,
  tone = 'primary',
  loading,
  disabled,
  style,
}: {
  label: string;
  onPress: () => void;
  icon?: IconName;
  tone?: 'primary' | 'secondary' | 'danger' | 'success' | 'whatsapp';
  loading?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const t = useTheme();
  const bg = { primary: t.brand, secondary: t.surfaceAlt, danger: t.danger, success: t.success, whatsapp: t.whatsapp }[tone];
  const fg = tone === 'secondary' ? t.text : tone === 'primary' ? t.onBrand : '#fff';
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled || loading}
      onPress={() => {
        tap();
        onPress();
      }}
      style={({ pressed }) => [
        {
          minHeight: 52,
          borderRadius: radius.md,
          backgroundColor: bg,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: space.sm,
          paddingHorizontal: space.lg,
          opacity: disabled ? 0.45 : pressed ? 0.85 : 1,
        },
        style,
      ]}
    >
      {loading ? <ActivityIndicator color={fg} /> : icon ? <Icon name={icon} size={18} color={fg} /> : null}
      <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={{ flexShrink: 1, fontFamily: font.bold, fontSize: 16, color: fg }}>
        {label}
      </Text>
    </Pressable>
  );
}

export function ActionCircle({ icon, label, tone, onPress, disabled }: { icon: IconName; label: string; tone?: string; onPress: () => void; disabled?: boolean }) {
  const t = useTheme();
  const c = tone ?? t.brand;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={() => {
        tap();
        onPress();
      }}
      style={({ pressed }) => ({ alignItems: 'center', gap: 6, opacity: disabled ? 0.4 : pressed ? 0.7 : 1, minWidth: 68 })}
    >
      <View style={{ width: 54, height: 54, borderRadius: 27, backgroundColor: `${c}1f`, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name={icon} size={23} color={c} />
      </View>
      <Text style={{ fontFamily: font.semibold, fontSize: 13, color: t.text }}>{label}</Text>
    </Pressable>
  );
}

export function Field({ label, hint, style, ...rest }: TextInputProps & { label: string; hint?: string }) {
  const t = useTheme();
  return (
    <View style={{ gap: 6 }}>
      <Text style={{ fontFamily: font.semibold, fontSize: 14, color: t.textMuted }}>{label}</Text>
      <TextInput
        placeholderTextColor={t.textFaint}
        {...rest}
        style={[
          {
            minHeight: 52,
            borderRadius: radius.md,
            borderWidth: 1,
            borderColor: t.border,
            backgroundColor: t.surface,
            paddingHorizontal: space.lg,
            paddingVertical: 12,
            fontFamily: font.regular,
            fontSize: 16,
            color: t.text,
          },
          rest.multiline ? { minHeight: 96, textAlignVertical: 'top' } : null,
          style,
        ]}
      />
      {hint ? <Text style={{ fontFamily: font.regular, fontSize: 13, color: t.textFaint }}>{hint}</Text> : null}
    </View>
  );
}

export function Chips<T extends string>({ options, value, onChange, label }: { options: readonly T[]; value: T | ''; onChange: (v: T) => void; label?: string }) {
  const t = useTheme();
  return (
    <View style={{ gap: 8 }}>
      {label ? <Text style={{ fontFamily: font.semibold, fontSize: 14, color: t.textMuted }}>{label}</Text> : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {options.map((o) => {
          const on = o === value;
          return (
            <Pressable
              key={o}
              onPress={() => {
                tap();
                onChange(o);
              }}
              style={{
                paddingHorizontal: 14,
                paddingVertical: 9,
                borderRadius: radius.pill,
                backgroundColor: on ? t.brand : t.surface,
                borderWidth: 1,
                borderColor: on ? t.brand : t.border,
              }}
            >
              <Text style={{ fontFamily: font.semibold, fontSize: 14, color: on ? t.onBrand : t.text }}>{o}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export function Segmented<T extends string>({
  options,
  value,
  onChange,
}: {
  options: { value: T; label: string; count?: number }[];
  value: T;
  onChange: (v: T) => void;
}) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', backgroundColor: '#EAF0ED', borderRadius: 22, padding: 4, gap: 4 }}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={o.value}
            onPress={() => {
              tap();
              onChange(o.value);
            }}
            style={{
              flex: 1,
              flexDirection: 'row',
              gap: 6,
              alignItems: 'center',
              justifyContent: 'center',
              paddingVertical: 10,
              borderRadius: 18,
              backgroundColor: on ? t.surface : 'transparent',
              ...(on
                ? {
                    shadowColor: '#070E1A',
                    shadowOpacity: 0.07,
                    shadowRadius: 8,
                    shadowOffset: { width: 0, height: 2 },
                    elevation: 2,
                  }
                : null),
            }}
          >
            <Text style={{ fontFamily: font.bold, fontSize: 14, color: on ? t.text : t.textMuted }}>{o.label}</Text>
            {o.count ? <Badge count={o.count} /> : null}
          </Pressable>
        );
      })}
    </View>
  );
}

export function SearchBar({ value, onChangeText, placeholder }: { value: string; onChangeText: (s: string) => void; placeholder: string }) {
  const t = useTheme();
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.sm,
        backgroundColor: t.surface,
        borderRadius: 22,
        paddingHorizontal: space.lg,
        borderWidth: 1,
        borderColor: '#E5ECE9',
        minHeight: 50,
        shadowColor: '#070E1A',
        shadowOpacity: 0.04,
        shadowRadius: 10,
        shadowOffset: { width: 0, height: 3 },
        elevation: 2,
      }}
    >
      <Icon name="search" size={18} color={t.textFaint} />
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={t.textFaint}
        style={{ flex: 1, fontFamily: font.regular, fontSize: 15.5, color: t.text, paddingVertical: 10 }}
      />
    </View>
  );
}

export function Empty({ icon, title, body, action }: { icon: IconName; title: string; body?: string; action?: ReactNode }) {
  const t = useTheme();
  return (
    <View style={{ alignItems: 'center', paddingVertical: space.xxl * 2, paddingHorizontal: space.xl, gap: space.md }}>
      <View style={{ width: 72, height: 72, borderRadius: 36, backgroundColor: t.brandSoft, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name={icon} size={30} color={t.brand} />
      </View>
      <Txt variant="heading" style={{ textAlign: 'center' }}>
        {title}
      </Txt>
      {body ? (
        <Txt variant="muted" style={{ textAlign: 'center', maxWidth: 320 }}>
          {body}
        </Txt>
      ) : null}
      {action}
    </View>
  );
}

export function ErrorNote({ text, onRetry }: { text: string; onRetry?: () => void }) {
  const t = useTheme();
  return (
    <View style={{ margin: space.lg, padding: space.lg, borderRadius: radius.md, backgroundColor: `${t.danger}14`, gap: space.sm }}>
      <Txt variant="label" color={t.danger}>
        {text}
      </Txt>
      {onRetry ? (
        <Pressable onPress={onRetry}>
          <Txt variant="label" color={t.brand}>
            Try again
          </Txt>
        </Pressable>
      ) : null}
    </View>
  );
}

export const Loading = () => {
  const t = useTheme();
  return (
    <View style={{ paddingVertical: space.xxl * 2, alignItems: 'center' }}>
      <ActivityIndicator color={t.brand} />
    </View>
  );
};

/** Bottom sheet for forms (remark, assign, dial, reveal). Lifts cleanly with KeyboardAvoidingView on small phones. */
export function Sheet({ visible, onClose, title, children }: { visible: boolean; onClose: () => void; title: string; children: ReactNode }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1, justifyContent: 'flex-end' }}>
        <Pressable onPress={onClose} style={{ ...StyleSheet.absoluteFill, backgroundColor: 'rgba(7,14,26,0.52)' }} />
        <View style={{ backgroundColor: t.bg, borderTopLeftRadius: 24, borderTopRightRadius: 24, maxHeight: '88%', paddingBottom: insets.bottom + space.md }}>
          <View style={{ alignItems: 'center', paddingTop: 10 }}>
            <View style={{ width: 40, height: 5, borderRadius: 3, backgroundColor: t.border }} />
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: space.xl, paddingTop: space.md, paddingBottom: space.sm }}>
            <Txt variant="heading" style={{ flex: 1 }}>
              {title}
            </Txt>
            <Pressable accessibilityLabel="Close" hitSlop={12} onPress={onClose}>
              <Icon name="close" size={20} color={t.textMuted} />
            </Pressable>
          </View>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: space.xl, gap: space.lg }}>
            {children}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

export function SectionTitle({ children, right }: { children: string; right?: ReactNode }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: space.lg, paddingTop: space.xl, paddingBottom: space.sm }}>
      <Txt variant="caption" style={{ flex: 1 }}>
        {children}
      </Txt>
      {right}
    </View>
  );
}

export function Stat({ label, value, tone }: { label: string; value: string | number; tone?: string }) {
  const t = useTheme();
  return (
    <View
      style={{
        flex: 1,
        minWidth: 84,
        backgroundColor: t.surface,
        borderRadius: radius.md,
        padding: space.md,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: t.border,
        gap: 4,
      }}
    >
      <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6} style={{ fontFamily: font.heavy, fontSize: 24, color: tone ?? t.text }}>
        {value}
      </Text>
      <Text numberOfLines={2} style={{ fontFamily: font.medium, fontSize: 13, color: t.textMuted }}>
        {label}
      </Text>
    </View>
  );
}
