import { router, usePathname, type Href } from 'expo-router';
import { useEffect, useState, type ReactNode } from 'react';
import { Keyboard, ScrollView, View } from 'react-native';
import { SafeAreaInsetsContext, useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, Row, Txt } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { setDemoNow, takeDemoNext, useDemoNow } from '@/lib/demo';
import { space, useTheme } from '@/lib/theme';

/** In the demo account, a line under every page says who one is and keeps the steps of the scenario within reach. */
export function DemoFrame({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const insets = useSafeAreaInsets();
  const pathname = usePathname();
  const [typing, setTyping] = useState(false);
  const demo = Boolean(user?.demo);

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
      {bar ? <DemoBar bottom={insets.bottom} name={user?.name ?? ''} title={user?.designation ?? ''} onGuide={pathname === '/demo'} /> : null}
    </View>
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
          <Txt variant="bodyStrong">{now.title}</Txt>
          <Txt variant="caption" tone="muted">{now.story}</Txt>
          {now.steps.map((s, i) => (
            <Row key={s} style={{ gap: space.sm, alignItems: 'flex-start' }}>
              <Txt variant="bodyStrong" tone="muted">{`${i + 1}.`}</Txt>
              <Txt style={{ flex: 1 }}>{s}</Txt>
            </Row>
          ))}
          <Button
            small
            kind="secondary"
            title="Finish this one"
            onPress={() => {
              setOpen(false);
              setDemoNow(null);
            }}
            style={{ alignSelf: 'flex-start' }}
          />
        </ScrollView>
      ) : null}
      <Row style={{ gap: space.sm }}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Txt variant="caption" style={{ fontWeight: '700' }} numberOfLines={1}>{`Demo: ${name}`}</Txt>
          <Txt variant="caption" tone="muted" numberOfLines={1}>{title}</Txt>
        </View>
        {now && !onGuide ? <Button small kind="secondary" title={open ? 'Hide steps' : 'Steps'} onPress={() => setOpen(!open)} /> : null}
        {onGuide ? null : <Button small title="Scenarios" onPress={() => router.push('/demo')} />}
      </Row>
    </View>
  );
}
