import { registerGlobals } from '@livekit/react-native';

import { initNativeRing } from './native-ring';

// WebRTC globals for LiveKit. The system call UI (expo-callkit-telecom) owns the iOS audio session,
// so LiveKit must not configure it itself.
registerGlobals({ autoConfigureAudioSession: false });
initNativeRing();
