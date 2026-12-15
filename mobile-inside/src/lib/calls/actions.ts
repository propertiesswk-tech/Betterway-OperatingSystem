import { router } from 'expo-router';
import { Alert, Platform } from 'react-native';

import { apiPost, errorText } from '../api';

/**
 * Starts a LiveKit 1:1 or group team voice/video call via Betterway OS v5 (`POST /api/v1/calls`)
 * and opens the full-screen call room where `POST /api/v1/calls/voip-token` mints the LiveKit JWT.
 */
export async function startTeamCall(
  target: { threadId?: number; calleeId?: number; userIds?: number[]; title?: string },
  video: boolean,
) {
  if (Platform.OS === 'web') {
    Alert.alert('Use the Android app', 'Team voice and video calls run in Betterway Inside on Android.');
    return;
  }
  try {
    const isGroup = Boolean((target.userIds && target.userIds.length > 1) || target.threadId);
    const title = target.title || (isGroup ? 'Betterway Group Call' : 'Betterway Team Call');
    const created = await apiPost<{ ok: boolean; id: number; roomName: string; url: string }>('/api/v1/calls', {
      entity: target.threadId ? 'chat_thread' : 'team_call',
      record_id: target.threadId ?? target.calleeId ?? 0,
      title,
      callee_user_id: target.calleeId,
      kind: video ? 'video' : 'voice',
    });
    router.push({
      pathname: '/call/[id]',
      params: {
        id: String(created.id),
        roomName: created.roomName,
        title,
        video: video ? '1' : '0',
        group: isGroup ? '1' : '0',
      },
    });
  } catch (e) {
    Alert.alert('Could not start call', errorText(e));
  }
}
