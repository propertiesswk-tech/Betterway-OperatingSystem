import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useState, type ReactNode } from 'react';
import Animated, { useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type TextProps,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { getActiveApiBaseUrl } from '@/lib/config';
import { Brand, fontFor, radius, space, useTheme } from '@/lib/theme';
import { Icon, type IconName } from './icon';

type Variant = 'display' | 'title' | 'h2' | 'body' | 'bodyStrong' | 'caption' | 'label' | 'field' | 'numeral';

const TYPE: Record<Variant, TextStyle> = {
  display: { fontSize: 34, lineHeight: 40, fontWeight: '800', letterSpacing: -0.9 },
  title: { fontSize: 24, lineHeight: 30, fontWeight: '800', letterSpacing: -0.5 },
  h2: { fontSize: 20, lineHeight: 26, fontWeight: '700', letterSpacing: -0.3 },
  body: { fontSize: 15, lineHeight: 21 },
  bodyStrong: { fontSize: 15, fontWeight: '600', lineHeight: 21 },
  caption: { fontSize: 13, lineHeight: 18 },
  label: { fontSize: 11, fontWeight: '700', letterSpacing: 1, textTransform: 'uppercase' },
  /** Form field / group label. */
  field: { fontSize: 13, lineHeight: 18, fontWeight: '600' },
  numeral: { fontSize: 24, fontWeight: '800', letterSpacing: -0.5, fontVariant: ['tabular-nums'] },
};

export function Txt({
  variant = 'body',
  tone = 'text',
  style,
  ...rest
}: TextProps & { variant?: Variant; tone?: 'text' | 'muted' | 'faint' | 'primary' | 'accent' | 'danger' | 'success' | 'warning' | 'heroText' | 'heroMuted' }) {
  const t = useTheme();
  const color = {
    text: t.text,
    muted: t.textMuted,
    faint: t.textFaint,
    primary: t.brand,
    accent: t.accent,
    danger: t.danger,
    success: t.success,
    warning: t.warning,
    heroText: t.heroText,
    heroMuted: t.heroMuted,
  }[tone];
  const flat = StyleSheet.flatten([TYPE[variant], { color }, style]) ?? {};
  // one Plus Jakarta Sans family per weight; system font only if a screen asks for its own family
  return <Text {...rest} style={[flat, !flat.fontFamily && { fontFamily: fontFor(flat.fontWeight), fontWeight: undefined }]} />;
}

export const tap = () => void Haptics.selectionAsync().catch(() => {});
export const success = () => void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
export const warn = () => void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});

export function Card({ children, onPress, style, padded = true }: { children: ReactNode; onPress?: () => void; style?: StyleProp<ViewStyle>; padded?: boolean }) {
  const t = useTheme();
  const base = [styles.card, { backgroundColor: t.surface, borderColor: t.border, borderRadius: t.cardRadius }, padded && { padding: space.lg }, style];
  if (!onPress) return <View style={base}>{children}</View>;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => {
        tap();
        onPress();
      }}
      style={({ pressed }) => [base, pressed && { opacity: 0.85, transform: [{ scale: 0.985 }] }]}>
      {children}
    </Pressable>
  );
}

export function Button({
  title,
  onPress,
  kind = 'primary',
  icon,
  loading,
  disabled,
  style,
  small,
  color,
}: {
  title: string;
  onPress: () => void;
  kind?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'gold';
  icon?: IconName;
  loading?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  small?: boolean;
  /** Text/icon colour override for buttons on fixed-colour (hero) backgrounds. */
  color?: string;
}) {
  const t = useTheme();
  const base = {
    primary: { bg: t.primary, fg: t.primaryText, border: t.primary },
    secondary: { bg: t.surfaceAlt, fg: t.text, border: t.surfaceAlt },
    ghost: { bg: 'transparent', fg: t.primary, border: 'transparent' },
    danger: { bg: t.danger, fg: '#fff', border: t.danger },
    gold: { bg: t.gold, fg: '#0a0d0c', border: t.gold },
  }[kind];
  const palette = color ? { ...base, fg: color } : base;
  const off = disabled || loading;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: off, busy: loading }}
      disabled={off}
      onPress={() => {
        tap();
        onPress();
      }}
      style={({ pressed }) => [
        styles.button,
        small && styles.buttonSmall,
        { backgroundColor: palette.bg, borderColor: palette.border, opacity: off ? 0.55 : pressed ? 0.85 : 1 },
        style,
      ]}>
      {loading ? (
        <ActivityIndicator color={palette.fg} />
      ) : (
        <>
          {icon ? <Icon name={icon} size={small ? 15 : 18} color={palette.fg} /> : null}
          <Text
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.82}
            style={[styles.buttonText, small && { fontSize: 14 }, { color: palette.fg, flexShrink: 1 }]}>
            {title}
          </Text>
        </>
      )}
    </Pressable>
  );
}

export function Chip({ label, selected, onPress, count, color }: { label: string; selected?: boolean; onPress?: () => void; count?: number; color?: string }) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: !!selected }}
      accessibilityLabel={count !== undefined ? `${label}, ${count}` : label}
      hitSlop={6}
      onPress={() => {
        tap();
        onPress?.();
      }}
      style={[
        styles.chip,
        { borderColor: selected ? (color ?? t.primary) : t.surfaceAlt, backgroundColor: selected ? (color ?? t.primary) : t.surfaceAlt },
      ]}>
      <Text numberOfLines={1} style={[styles.chipText, { color: selected ? (color ? '#fff' : t.primaryText) : t.text, flexShrink: 1 }]}>
        {label}
      </Text>
      {count !== undefined ? (
        <Text style={[styles.chipCount, { color: selected ? (color ? '#fff' : t.primaryText) : t.textMuted }]}>{count}</Text>
      ) : null}
    </Pressable>
  );
}

export type Tone = 'neutral' | 'success' | 'warning' | 'danger' | 'info' | 'gold';
export function Badge({ label, tone = 'neutral', style }: { label: string; tone?: Tone; style?: StyleProp<ViewStyle> }) {
  const t = useTheme();
  const c = { neutral: t.textMuted, success: t.success, warning: t.warning, danger: t.danger, info: t.info, gold: t.accent }[tone];
  return (
    <View style={[styles.badge, { backgroundColor: `${c}1f`, borderColor: `${c}40` }, style]}>
      <Text style={[styles.badgeText, { color: c }]} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

const absUrl = (u: string | null | undefined) =>
  !u ? null : /^[a-z]+:/i.test(u) ? u : `${getActiveApiBaseUrl()}${u.startsWith('/') ? '' : '/'}${u}`;

export function Avatar({ name, initials, url, size = 40, online }: { name?: string; initials?: string; url?: string | null; size?: number; online?: boolean }) {
  const t = useTheme();
  const src = absUrl(url);
  // A photo that was just replaced on another device is gone: the letters stand in until the new one is known.
  const [gone, setGone] = useState<string | null>(null);
  const letters = (initials || (name || '?').split(' ').map((p) => p[0]).slice(0, 2).join('')).toUpperCase();
  return (
    <View style={{ width: size, height: size }}>
      {src && src !== gone ? (
        <Image source={src} onError={() => setGone(src)} style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: t.surfaceAlt }} contentFit="cover" transition={150} />
      ) : (
        <LinearGradient
          colors={[Brand.teal, Brand.emerald]}
          style={{ width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ color: '#fff', fontFamily: fontFor(700), fontSize: size * 0.38 }}>{letters}</Text>
        </LinearGradient>
      )}
      {online !== undefined ? (
        <View
          style={{
            position: 'absolute',
            right: 0,
            bottom: 0,
            width: size * 0.3,
            height: size * 0.3,
            borderRadius: size,
            borderWidth: 2,
            borderColor: t.surface,
            backgroundColor: online ? t.success : t.textFaint,
          }}
        />
      ) : null}
    </View>
  );
}

/** Branded large header used at the top of each tab (scrolls with content). */
export function ScreenHeader({ title, subtitle, right }: { title: string; subtitle?: string; right?: ReactNode }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.header, { paddingTop: insets.top + space.md }]}>
      <View style={{ flex: 1, minWidth: 0 }}>
        {subtitle ? (
          <Txt variant="caption" tone="muted" numberOfLines={1} style={{ marginBottom: 2, fontWeight: '600' }}>
            {subtitle}
          </Txt>
        ) : null}
        <Txt variant="display" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.76}>
          {title}
        </Txt>
      </View>
      {right ? <View style={{ flexShrink: 0 }}>{right}</View> : null}
    </View>
  );
}

export function SectionHeader({ title, action, onAction }: { title: string; action?: string; onAction?: () => void }) {
  return (
    <View style={styles.sectionHeader}>
      <Txt variant="h2" numberOfLines={1} style={{ flex: 1, minWidth: 0 }}>
        {title}
      </Txt>
      {action ? (
        <Pressable hitSlop={10} onPress={onAction} style={{ flexShrink: 0 }}>
          <Txt variant="caption" tone="primary" style={{ fontWeight: '600' }}>
            {action}
          </Txt>
        </Pressable>
      ) : null}
    </View>
  );
}

export function KpiTile({ label, value, hint, icon, tone, onPress }: { label: string; value: string; hint?: string; icon: IconName; tone?: string; onPress?: () => void }) {
  const t = useTheme();
  const c = tone ?? t.primary;
  return (
    <Card onPress={onPress} style={{ flex: 1, minWidth: '46%', backgroundColor: t.surfaceAlt, borderColor: t.surfaceAlt }}>
      <View style={[styles.kpiIcon, { backgroundColor: t.surface }]}>
        <Icon name={icon} size={16} color={c} />
      </View>
      <Txt variant="numeral" style={{ marginTop: space.md }} numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </Txt>
      <Txt variant="caption" tone="muted" numberOfLines={1}>
        {label}
      </Txt>
      {hint ? (
        <Txt variant="caption" tone="faint" style={{ fontSize: 12 }} numberOfLines={1}>
          {hint}
        </Txt>
      ) : null}
    </Card>
  );
}

export function Row({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[{ flexDirection: 'row', alignItems: 'center', gap: space.md }, style]}>{children}</View>;
}

export function ListRow({
  title,
  subtitle,
  left,
  right,
  onPress,
  chevron = !!onPress,
  emphasis = false,
}: {
  title: string;
  subtitle?: string;
  /** Unread look: darker, heavier subtitle. */
  emphasis?: boolean;
  left?: ReactNode;
  right?: ReactNode;
  onPress?: () => void;
  chevron?: boolean;
}) {
  const t = useTheme();
  const body = (
    <Row style={styles.listRow}>
      {left}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Txt variant="bodyStrong" numberOfLines={1}>
          {title}
        </Txt>
        {subtitle ? (
          <Txt variant="caption" tone={emphasis ? 'text' : 'muted'} numberOfLines={2} style={emphasis ? { fontWeight: '600' } : undefined}>
            {subtitle}
          </Txt>
        ) : null}
      </View>
      {right}
      {chevron ? <Icon name="chevron" size={14} color={t.textFaint} /> : null}
    </Row>
  );
  if (!onPress) return body;
  return (
    <Pressable
      onPress={() => {
        tap();
        onPress();
      }}
      style={({ pressed }) => pressed && { backgroundColor: t.surfaceAlt }}>
      {body}
    </Pressable>
  );
}

export function Divider({ inset = 0 }: { inset?: number }) {
  const t = useTheme();
  return <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: t.border, marginLeft: inset }} />;
}

export function Segmented<T extends string>({ value, options, onChange }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  const t = useTheme();
  return (
    <View accessibilityRole="tablist" style={[styles.segmented, { backgroundColor: t.surfaceAlt }]}>
      {options.map((o) => {
        const active = o.value === value;
        return (
          <Pressable
            key={o.value}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            hitSlop={{ top: 4, bottom: 4 }}
            onPress={() => {
              tap();
              onChange(o.value);
            }}
            style={[styles.segment, active && { backgroundColor: t.surface, shadowColor: '#000', shadowOpacity: 0.08, shadowRadius: 4, shadowOffset: { width: 0, height: 1 }, elevation: 1 }]}>
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.8}
              style={{ fontFamily: fontFor(600), fontSize: 14, color: active ? t.text : t.textMuted }}>
              {o.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function Field({ label, error, ...props }: TextInputProps & { label: string; error?: string }) {
  const t = useTheme();
  const [focused, setFocused] = useState(false);
  return (
    <View style={{ gap: 6 }}>
      <Txt variant="field">{label}</Txt>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={t.textFaint}
        {...props}
        onFocus={(e) => {
          setFocused(true);
          props.onFocus?.(e);
        }}
        onBlur={(e) => {
          setFocused(false);
          props.onBlur?.(e);
        }}
        style={[
          styles.input,
          { backgroundColor: focused ? t.surface : t.surfaceAlt, borderColor: error ? t.danger : focused ? t.primary : t.surfaceAlt, color: t.text },
          props.multiline && { minHeight: 96, textAlignVertical: 'top', paddingTop: 12 },
          props.style,
        ]}
      />
      {error ? (
        <Txt variant="caption" tone="danger">
          {error}
        </Txt>
      ) : null}
    </View>
  );
}

export function EmptyState({ icon, title, body, action }: { icon: IconName; title: string; body?: string; action?: ReactNode }) {
  const t = useTheme();
  return (
    <View style={styles.empty}>
      <View style={[styles.emptyIcon, { backgroundColor: t.surfaceAlt }]}>
        <Icon name={icon} size={26} color={t.textMuted} />
      </View>
      <Txt variant="h2" style={{ textAlign: 'center' }}>
        {title}
      </Txt>
      {body ? (
        <Txt tone="muted" style={{ textAlign: 'center' }}>
          {body}
        </Txt>
      ) : null}
      {action}
    </View>
  );
}

export function ErrorBanner({ message, onRetry }: { message: string; onRetry?: () => void }) {
  const t = useTheme();
  return (
    <Pressable
      onPress={onRetry}
      disabled={!onRetry}
      accessibilityRole={onRetry ? 'button' : 'alert'}
      accessibilityLiveRegion="polite"
      style={[styles.errorBanner, { backgroundColor: `${t.danger}14`, borderColor: `${t.danger}40` }]}>
      <Icon name="warning" size={16} color={t.danger} />
      <Txt variant="caption" style={{ flex: 1, color: t.danger }}>
        {onRetry && !/[.!?…]$/.test(message) ? `${message}.` : message}
        {onRetry ? ' Tap to retry.' : ''}
      </Txt>
    </Pressable>
  );
}

export function Skeleton({ height = 72, style }: { height?: number; style?: StyleProp<ViewStyle> }) {
  const t = useTheme();
  const pulse = useSharedValue(0.5);
  useEffect(() => {
    // reanimated honours the OS reduce-motion setting by default
    pulse.value = withRepeat(withTiming(1, { duration: 850 }), -1, true);
  }, [pulse]);
  const animated = useAnimatedStyle(() => ({ opacity: pulse.value }));
  return (
    <Animated.View
      accessibilityRole="progressbar"
      accessibilityLabel="Loading"
      style={[{ height, borderRadius: radius.lg, backgroundColor: t.surfaceAlt }, animated, style]}
    />
  );
}

export function ProgressBar({ value, color }: { value: number; color?: string }) {
  const t = useTheme();
  return (
    <View
      accessibilityRole="progressbar"
      accessibilityValue={{ min: 0, max: 100, now: Math.round(Math.max(0, Math.min(1, value)) * 100) }}
      style={{ height: 6, borderRadius: 3, backgroundColor: t.surfaceAlt, overflow: 'hidden' }}>
      <View style={{ width: `${Math.max(0, Math.min(100, value * 100))}%`, height: 6, borderRadius: 3, backgroundColor: color ?? t.primary }} />
    </View>
  );
}

export const priorityTone = (p: string): Tone => (p === 'Critical' ? 'danger' : p === 'High' ? 'warning' : p === 'Low' ? 'neutral' : 'info');

const styles = StyleSheet.create({
  card: {
    borderRadius: 22,
    borderWidth: 1,
    shadowColor: '#070E1A',
    shadowOpacity: 0.05,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 5 },
    elevation: 2,
  },
  button: {
    minHeight: 54,
    borderRadius: radius.md,
    paddingHorizontal: space.xl,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.sm,
    borderWidth: 1,
  },
  buttonSmall: { minHeight: 40, paddingHorizontal: space.lg, borderRadius: radius.pill },
  buttonText: { fontSize: 16, fontFamily: fontFor(600) },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, paddingVertical: 6, minHeight: 36, maxWidth: '100%', borderRadius: radius.pill, borderWidth: 1 },
  chipText: { fontSize: 14, fontWeight: '600' },
  chipCount: { fontSize: 13, fontWeight: '700' },
  badge: { paddingHorizontal: 10, paddingVertical: 3, borderRadius: radius.pill, borderWidth: StyleSheet.hairlineWidth, alignSelf: 'flex-start' },
  badgeText: { fontSize: 11, fontWeight: '700', letterSpacing: 0.25 },
  header: { flexDirection: 'row', alignItems: 'flex-end', paddingHorizontal: space.xl, paddingBottom: space.lg, gap: space.md },
  sectionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: space.sm, marginTop: space.xxl + 4, marginBottom: space.md },
  kpiIcon: { width: 34, height: 34, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  listRow: { paddingVertical: space.md, paddingHorizontal: space.lg, minHeight: 56 },
  segmented: { flexDirection: 'row', borderRadius: radius.pill, padding: 4 },
  segment: { flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 36, paddingHorizontal: 6, borderRadius: radius.pill },
  input: { minHeight: 54, borderWidth: 1.5, borderRadius: radius.md, paddingHorizontal: space.lg, fontSize: 16 },
  empty: { alignItems: 'center', gap: space.sm, paddingVertical: 48, paddingHorizontal: space.xl },
  emptyIcon: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center', marginBottom: space.sm },
  errorBanner: { flexDirection: 'row', alignItems: 'center', gap: space.sm, padding: space.md, borderRadius: radius.md, borderWidth: 1, marginBottom: space.md },
});

export function IconBubble({ name, color, size = 36 }: { name: IconName; color: string; size?: number }) {
  return (
    <View style={{ width: size, height: size, borderRadius: size * 0.3, backgroundColor: `${color}17`, alignItems: 'center', justifyContent: 'center' }}>
      <Icon name={name} size={size * 0.47} color={color} />
    </View>
  );
}
