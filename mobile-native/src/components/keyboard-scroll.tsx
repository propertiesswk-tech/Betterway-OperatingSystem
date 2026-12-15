import { useHeaderHeight } from 'expo-router/react-navigation';
import type { ReactNode } from 'react';
import { KeyboardAvoidingView, ScrollView, type ScrollViewProps } from 'react-native';

/**
 * Scrollable form screen that stays above the keyboard. Expo apps are edge-to-edge on Android,
 * so the window no longer resizes for the keyboard and every form needs `behavior="padding"`.
 */
export function KeyboardScroll({ children, ...props }: ScrollViewProps & { children?: ReactNode }) {
  const headerHeight = useHeaderHeight();
  return (
    <KeyboardAvoidingView behavior="padding" keyboardVerticalOffset={headerHeight} style={{ flex: 1 }}>
      <ScrollView keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive" {...props}>
        {children}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
