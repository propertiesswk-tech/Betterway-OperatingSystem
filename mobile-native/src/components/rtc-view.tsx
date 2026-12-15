import type { ViewStyle } from 'react-native';

/** Web preview has no native video renderer; calls run in the phone app. */
export function VideoView(_props: { streamURL: string; style?: ViewStyle; mirror?: boolean; zOrder?: number }) {
  return null;
}
