import type { ViewStyle } from 'react-native';
import { RTCView } from '@livekit/react-native-webrtc';

export function VideoView({ streamURL, style, mirror, zOrder }: { streamURL: string; style?: ViewStyle; mirror?: boolean; zOrder?: number }) {
  return <RTCView streamURL={streamURL} style={style} mirror={mirror} zOrder={zOrder} objectFit="cover" />;
}
