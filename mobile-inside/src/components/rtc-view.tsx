import type { ViewStyle } from 'react-native';

/** Web preview has no native video renderer; LiveKit video calls run on Android. */
export function VideoView(_props: { streamURL: string; style?: ViewStyle; mirror?: boolean; zOrder?: number }) {
  return null;
}
