import { router } from 'expo-router';
import { Alert, Platform } from 'react-native';

import { apiPost, errorText } from '../api';

/**
 * Starts a LiveKit 1:1 or group team voice/video call via Betterway OS v5 (`POST /api/v1/calls`),
 * rings target colleagues in real time via SSE + FCM push, and opens the full-screen call room.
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
    const created = await apiPost<{
      ok: boolean;
      id: number;
      roomName: string;
      url: string;
      call?: { id?: string; roomName?: string; title?: string; group?: unknown };
    }>('/api/v1/calls', {
      action: 'start',
      entity: target.threadId ? 'chat_thread' : 'team_call',
      record_id: target.threadId ?? target.calleeId ?? 0,
      title,
      ...(target.calleeId ? { callee_user_id: target.calleeId } : {}),
      ...(target.userIds && target.userIds.length ? { user_ids: target.userIds } : {}),
      kind: video ? 'video' : 'voice',
      video,
    });
    router.push({
      pathname: '/call/[id]',
      params: {
        id: String(created.call?.id ?? created.id),
        roomName: created.call?.roomName || created.roomName,
        title: created.call?.title || title,
        video: video ? '1' : '0',
        group: created.call?.group || isGroup ? '1' : '0',
        caller: '1',
      },
    });
  } catch (e) {
    Alert.alert('Could not start call', errorText(e));
  }
}
