// Pure mapping from the server's live stream to the pings screens react to (no React Native imports, so it is unit-tested).

/** A new alert row exactly as the server stored it (notifications table). */
export interface LiveNotification {
  id: number | string;
  kind?: string;
  title: string;
  body?: string;
  link?: string;
  created_at?: string;
}

/** A live ping from the server. Chat pings never carry message text; screens refetch. */
export interface LiveEvent {
  event: 'chat' | 'typing' | 'receipt' | 'call' | 'data' | 'notification';
  channel?: string;
  callId?: string;
  status?: string;
  /** For 'data': comma-separated areas that changed (cases, leads, tasks, approvals…). */
  areas?: string;
  /** For 'notification': the alert that was just created for this user. */
  notification?: LiveNotification;
}

/** Turns one server event into the ping the screens listen for; null when nothing should react. */
export function toLiveEvent(name: string, data: unknown): LiveEvent | null {
  const d = (data && typeof data === 'object' ? data : {}) as Record<string, any>;
  if (name === 'notification' || name === 'notify') {
    if (d.id == null || typeof d.title !== 'string') return null;
    return { event: 'notification', notification: d as LiveNotification };
  }
  // A record area changed (tasks, leads, cases, day, attendance, office, approvals): refetch what shows it.
  if (name === 'data') {
    const areas = typeof d.areas === 'string' ? d.areas.trim() : '';
    return areas ? { event: 'data', areas } : null;
  }
  if (name !== 'chat') return null;
  const channel = typeof d.channel === 'string' ? d.channel : undefined;
  if (d.type === 'call') {
    const call = (d.call ?? {}) as Record<string, unknown>;
    const callId = call.id ?? call.callId;
    return { event: 'call', callId: callId == null ? undefined : String(callId), status: typeof call.status === 'string' ? call.status : undefined };
  }
  // A typing ping without its channel would make every open chat refetch on each keystroke.
  if (d.type === 'typing') return channel ? { event: 'typing', channel } : null;
  if (d.type === 'receipt') return { event: 'receipt', channel };
  return { event: 'chat', channel };
}
