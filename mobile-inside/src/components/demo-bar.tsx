import { router, usePathname, type Href } from 'expo-router';
import { useEffect, useState, type ReactNode } from 'react';
import { Keyboard, Pressable, ScrollView, View } from 'react-native';
import { SafeAreaInsetsContext, useSafeAreaInsets } from 'react-native-safe-area-context';

import { Txt, tap } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { setDemoNow, takeDemoNext, useDemoNow } from '@/lib/demo';
import { radius, space, useTheme } from '@/lib/theme';

/** In the demo account, a line under every page says who one is and keeps the steps of the scenario within reach. */
export function DemoFrame({ children }: { children: ReactNode }) {
  const { boot } = useAuth();
  const insets = useSafeAreaInsets();
  const pathname = usePathname();
  const [typing, setTyping] = useState(false);
  const demo = Boolean(boot?.demo);

  useEffect(() => {
    if (!demo) return;
    const path = takeDemoNext();
    if (path) router.push(path as Href);
    const show = Keyboard.addListener('keyboardDidShow', () => setTyping(true));
    const hide = Keyboard.addListener('keyboardDidHide', () => setTyping(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, [demo]);

  if (!demo) return <>{children}</>;
  const bar = !typing && !pathname.startsWith('/call/');
  return (
    <View style={{ flex: 1 }}>
      <SafeAreaInsetsContext.Provider value={bar ? { ...insets, bottom: 0 } : insets}>
        <View style={{ flex: 1 }}>{children}</View>
      </SafeAreaInsetsContext.Provider>
      {bar ? <DemoBar bottom={insets.bottom} name={boot?.user.name ?? ''} title={boot?.user.role ?? ''} onGuide={pathname === '/demo'} /> : null}
    </View>
  );
}

function BarButton({ label, onPress, strong }: { label: string; onPress: () => void; strong?: boolean }) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      hitSlop={6}
      onPress={() => {
        tap();
        onPress();
      }}
      style={({ pressed }) => ({ minHeight: 40, justifyContent: 'center', paddingHorizontal: space.md, borderRadius: radius.md, backgroundColor: strong ? t.brand : t.surfaceAlt, opacity: pressed ? 0.85 : 1 })}>
      <Txt variant="label" color={strong ? t.onBrand : t.text}>{label}</Txt>
    </Pressable>
  );
}

function DemoBar({ bottom, name, title, onGuide }: { bottom: number; name: string; title: string; onGuide: boolean }) {
  const t = useTheme();
  const now = useDemoNow();
  const [open, setOpen] = useState(false);
  const steps = now && open && !onGuide;
  return (
    <View style={{ backgroundColor: t.surface, borderTopWidth: 1, borderColor: t.border, paddingHorizontal: space.lg, paddingTop: space.sm, paddingBottom: Math.max(bottom, space.sm) }}>
      {steps ? (
        <ScrollView style={{ maxHeight: 260 }} contentContainerStyle={{ gap: space.sm, paddingBottom: space.md }}>
          <Txt variant="label">{now.title}</Txt>
          <Txt variant="small">{now.story}</Txt>
          {now.steps.map((s, i) => (
            <View key={s} style={{ flexDirection: 'row', gap: space.sm }}>
              <Txt variant="label">{`${i + 1}.`}</Txt>
              <Txt style={{ flex: 1 }}>{s}</Txt>
            </View>
          ))}
          <View style={{ flexDirection: 'row' }}>
            <BarButton
              label="Finish this one"
              onPress={() => {
                setOpen(false);
                setDemoNow(null);
              }}
            />
          </View>
        </ScrollView>
      ) : null}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Txt variant="label" numberOfLines={1}>{`Demo: ${name}`}</Txt>
          <Txt variant="small" numberOfLines={1}>{title}</Txt>
        </View>
        {now && !onGuide ? <BarButton label={open ? 'Hide steps' : 'Steps'} onPress={() => setOpen(!open)} /> : null}
        {onGuide ? null : <BarButton strong label="Scenarios" onPress={() => router.push('/demo')} />}
      </View>
    </View>
  );
}
