import type { SessionUser } from '@/lib/domain/types';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { notifyOwners } from '@/lib/auth/approvals';
import { clampString, parseFiniteNumber } from '@/lib/security/guards';
import { withSharedLock } from '@/lib/office/store';
import { dispatchExpoPushToUsers } from '@/lib/notifications/push-dispatch';

function assertValidCoords(lat: number, lng: number) {
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    throw new Error('Valid GPS latitude (-90..90) and longitude (-180..180) are required.');
  }
}

export async function startFieldVisit(
  input: {
    purpose: string;
    destinationLabel: string;
    caseId?: string;
    lat: number;
    lng: number;
    accuracyM?: number;
  },
  actor: SessionUser,
) {
  assertValidCoords(input.lat, input.lng);
  return withSharedLock(`field_gps_user_${actor.id}`, async () => {
    const db = await getSupabaseAdmin();
    const { data: activeVisit } = await db
      .from('field_visits')
      .select('id,status,destination_label')
      .eq('user_id', actor.id)
      .in('status', ['ACTIVE', 'SOS'])
      .limit(1)
      .maybeSingle();
    if (activeVisit) {
      throw new Error(
        `CONFLICT: You already have an active field visit (${activeVisit.destination_label || activeVisit.id}). Check out before starting another.`,
      );
    }
    const { data, error } = await db
      .from('field_visits')
      .insert({
        user_id: actor.id,
        user_name: actor.name,
        purpose: clampString(input.purpose, 140) || 'Bank / Valuation Field Visit',
        destination_label: clampString(input.destinationLabel, 200) || 'Dubai Field Destination',
        case_id: input.caseId || null,
        status: 'ACTIVE',
        start_lat: input.lat,
        start_lng: input.lng,
        last_lat: input.lat,
        last_lng: input.lng,
        accuracy_m: parseFiniteNumber(input.accuracyM, { fallback: 15, min: 0, max: 50_000 }),
        waypoints: [{ lat: input.lat, lng: input.lng, at: new Date().toISOString(), label: 'Check-In' }],
      })
      .select('*')
      .single();
    if (error || !data) throw new Error(`Field visit start failed: ${error?.message}`);
    return data;
  });
}

export async function pingFieldWaypoint(visitId: string, lat: number, lng: number, note = 'GPS Ping') {
  assertValidCoords(lat, lng);
  const safeId = String(visitId || '').replace(/[^a-zA-Z0-9_.:-]/g, '_').slice(0, 64);
  return withSharedLock(`field_gps_visit_${safeId}`, async () => {
    const db = await getSupabaseAdmin();
    const { data: existing } = await db.from('field_visits').select('waypoints,status').eq('id', visitId).maybeSingle();
    if (!existing) throw new Error('Field visit not found.');
    if (existing.status !== 'ACTIVE' && existing.status !== 'SOS') {
      throw new Error('Cannot log waypoint on a completed field visit.');
    }
    const prev = Array.isArray(existing.waypoints) ? existing.waypoints.slice(-199) : [];
    const { data, error } = await db
      .from('field_visits')
      .update({
        last_lat: lat,
        last_lng: lng,
        waypoints: [...prev, { lat, lng, at: new Date().toISOString(), label: clampString(note || 'GPS Ping', 120) }],
      })
      .eq('id', visitId)
      .select('*')
      .single();
    if (error) throw new Error(error.message);
    return data;
  });
}

export async function endFieldVisit(visitId: string, outcomeNotes: string) {
  const safeId = String(visitId || '').replace(/[^a-zA-Z0-9_.:-]/g, '_').slice(0, 64);
  return withSharedLock(`field_gps_visit_${safeId}`, async () => {
    const db = await getSupabaseAdmin();
    const { data, error } = await db
      .from('field_visits')
      .update({
        status: 'COMPLETED',
        outcome_notes: clampString(outcomeNotes, 1000),
        ended_at: new Date().toISOString(),
      })
      .eq('id', visitId)
      .in('status', ['ACTIVE', 'SOS'])
      .select('*')
      .single();
    if (error || !data) throw new Error(error?.message || 'Active field visit not found.');
    return data;
  });
}

export async function triggerFieldSos(visitId: string, reason: string, actor: SessionUser) {
  const safeId = String(visitId || '').replace(/[^a-zA-Z0-9_.:-]/g, '_').slice(0, 64);
  return withSharedLock(`field_gps_visit_${safeId}`, async () => {
    const db = await getSupabaseAdmin();
    const safeReason = clampString(reason || 'Field Emergency SOS', 500);
    const { data, error } = await db
      .from('field_visits')
      .update({
        status: 'SOS',
        outcome_notes: `SOS: ${safeReason}`,
      })
      .eq('id', visitId)
      .in('status', ['ACTIVE', 'SOS'])
      .select('*')
      .single();
    if (error || !data) throw new Error(`SOS failed: ${error?.message || 'Active visit not found'}`);

    const mapsLink = `https://maps.google.com/?q=${encodeURIComponent(`${data.last_lat},${data.last_lng}`)}`;
    await notifyOwners(
      `FIELD SOS ALERT — ${actor.name}`,
      `${actor.name} triggered SOS at ${data.destination_label} (${data.purpose}): ${safeReason}. GPS: ${mapsLink}`,
      '/os/field-gps',
      'critical',
    );

    await db.from('chat_messages').insert({
      channel: 'urgent-alerts',
      sender_id: actor.id,
      sender_name: actor.name,
      sender_role: actor.role,
      sender_avatar: actor.avatarUrl || '',
      message_kind: 'SOS',
      body: `SOS ALERT from ${actor.name} at ${data.destination_label}: ${safeReason} · GPS (${Number(data.last_lat).toFixed(4)}, ${Number(data.last_lng).toFixed(4)})`,
      metadata: { visitId, lat: data.last_lat, lng: data.last_lng, mapsLink },
    });

    // The bell and chat row alone do not reach a locked phone: push the SOS to the owners' devices too.
    await dispatchExpoPushToUsers(['USR-01', 'USR-02'], {
      title: `FIELD SOS — ${actor.name}`,
      body: `${data.destination_label}: ${safeReason}`.slice(0, 220),
      channelId: 'urgent-alerts',
      androidChannelId: 'urgent-alerts',
      priority: 'high',
      severity: 'critical',
      url: '/os/field-gps',
      data: { visitId: String(visitId), mapsLink },
    }).catch(() => undefined);

    return data;
  });
}
