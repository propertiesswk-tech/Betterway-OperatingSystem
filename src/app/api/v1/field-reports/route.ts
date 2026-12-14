import { pushNotification } from '@/lib/notifications/notify-push';
import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { requireSession } from '@/lib/auth/session';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { logAudit } from '@/lib/auth/approvals';
import { getFieldVerifiers, isFieldVerificationAuthority } from '@/lib/workspace/verifiers';
import { MORTGAGE_DEAL_CATEGORIES, MORTGAGE_FIELD_MEETING_TYPES, MORTGAGE_MET_ROLES } from '@/lib/workspace/domain';
import { clampString, ISO_DATE_RE, parseFiniteNumber, sanitizeSafeImageDataUrl } from '@/lib/security/guards';

import { maskPhoneForRole } from '@/lib/auth/masking';
import { isDemoSandboxUser } from '@/lib/demo/demo-sandbox';

function maskFieldReportPhones(r: Record<string, unknown>, user: Parameters<typeof maskPhoneForRole>[1]): Record<string, unknown> {
  if (user.isOwner || r.submitted_by_user_id === user.id) return r;
  return {
    ...r,
    met_person_phone: r.met_person_phone ? maskPhoneForRole(String(r.met_person_phone), user, false) : r.met_person_phone,
    owner_or_agent_phone: r.owner_or_agent_phone ? maskPhoneForRole(String(r.owner_or_agent_phone), user, false) : r.owner_or_agent_phone,
    third_party_phone: r.third_party_phone ? maskPhoneForRole(String(r.third_party_phone), user, false) : r.third_party_phone,
  };
}

export async function GET(req: Request) {
  const auth = await requireSession();
  if ('error' in auth) return auth.error;

  const url = new URL(req.url);
  const reportType = url.searchParams.get('reportType');
  const verificationStatus = url.searchParams.get('verificationStatus');
  const outcome = url.searchParams.get('outcome');

  const [db, isVerifier, verifiers] = await Promise.all([
    getSupabaseAdmin(),
    isFieldVerificationAuthority(auth.user),
    getFieldVerifiers(),
  ]);

  let q = db.from('forensic_field_reports').select('*').order('created_at', { ascending: false }).limit(150);
  if (!isVerifier) {
    q = q.eq('submitted_by_user_id', auth.user.id);
  }
  if (reportType && reportType !== 'ALL') q = q.eq('report_type', reportType);
  if (verificationStatus && verificationStatus !== 'ALL') q = q.eq('verification_status', verificationStatus);
  if (outcome && outcome !== 'ALL') q = q.eq('outcome', outcome);

  const [{ data: reports, error }, { data: myTasks }] = await Promise.all([
    q,
    db.from('tasks').select('*').eq('assigned_to', auth.user.id).order('due_date', { ascending: true }).limit(40),
  ]);
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });

  const safeReports = (reports ?? []).map((r: Record<string, unknown>) => maskFieldReportPhones(r, auth.user));

  return NextResponse.json({
    isVerifier,
    verifiers,
    myTasks: myTasks ?? [],
    reports: safeReports,
  });
}

export async function POST(req: Request) {
  const auth = await requireSession();
  if ('error' in auth) return auth.error;
  if (isDemoSandboxUser(auth.user)) {
    return NextResponse.json({ error: 'Demo Showcase is read-only.' }, { status: 403 });
  }

  try {
    const body = await req.json();
    const db = await getSupabaseAdmin();

    // 1. Authority Verification Action (Owners OR Owner-Assigned Verification Authorities ONLY)
    if (body.action === 'verify') {
      const allowed = await isFieldVerificationAuthority(auth.user);
      if (!allowed) {
        return NextResponse.json(
          { error: 'FORBIDDEN: Only Owners (Warda / Shabib) or Owner-assigned Verification Authorities can verify reports.' },
          { status: 403 },
        );
      }
      const reportId = String(body.reportId || '');
      const status = ['Verified', 'Flagged', 'Rejected'].includes(body.verificationStatus)
        ? body.verificationStatus
        : 'Verified';
      const notes = clampString(body.verificationNotes, 1000);
      const { data: target } = await db
        .from('forensic_field_reports')
        .select('id,submitted_by_user_id,verification_status')
        .eq('id', reportId)
        .maybeSingle();
      if (!target) return NextResponse.json({ error: 'Report not found' }, { status: 404 });
      if (target.submitted_by_user_id === auth.user.id && !auth.user.isOwner) {
        return NextResponse.json({ error: 'FORBIDDEN: You cannot verify a report you submitted.' }, { status: 403 });
      }
      if (
        !auth.user.isOwner &&
        (target.verification_status === 'Verified' || target.verification_status === 'Rejected')
      ) {
        return NextResponse.json(
          { error: `CONFLICT: Report already finalized (${target.verification_status}); only an Owner can override it.` },
          { status: 409 },
        );
      }

      const { data: updated, error } = await db
        .from('forensic_field_reports')
        .update({
          verification_status: status,
          verified_by_user_id: auth.user.id,
          verified_by_name: auth.user.name,
          verified_at: new Date().toISOString(),
          verification_notes: notes,
          updated_at: new Date().toISOString(),
        })
        .eq('id', reportId)
        .select('*')
        .single();
      if (error || !updated) throw new Error(error?.message || 'Report not found');

      await db.from('notifications').insert({
        recipient_user_id: updated.submitted_by_user_id,
        title: `Forensic Report ${updated.report_no}: ${status}`,
        body: `${auth.user.name} marked your ${updated.report_type} (${updated.building_or_project || updated.community}) as ${status}. ${notes}`,
        severity: status === 'Verified' ? 'info' : 'warning',
        href: '/os/field-gps',
      });
      await logAudit(auth.user, 'forensic_field_reports', updated.id, 'FORENSIC_REPORT_VERIFIED', {
        reportNo: updated.report_no,
        status,
      });
      return NextResponse.json({ ok: true, report: maskFieldReportPhones(updated as Record<string, unknown>, auth.user) });
    }

    // 2. Staff Own-Task Toggle (scoped strictly to auth.user.id)
    if (body.action === 'toggle_my_task') {
      const taskId = String(body.taskId || '');
      const nextStatus = body.status === 'Done' ? 'Done' : body.status === 'In Progress' ? 'In Progress' : 'Todo';
      const { data: existing } = await db.from('tasks').select('id,assigned_to').eq('id', taskId).maybeSingle();
      if (!existing || (existing.assigned_to !== auth.user.id && !auth.user.isOwner)) {
        return NextResponse.json({ error: 'FORBIDDEN: You can only toggle your own assigned tasks.' }, { status: 403 });
      }
      const { data, error } = await db
        .from('tasks')
        .update({ status: nextStatus, completed_at: nextStatus === 'Done' ? new Date().toISOString() : null })
        .eq('id', taskId)
        .select('*')
        .single();
      if (error) throw new Error(error.message);
      return NextResponse.json({ ok: true, task: data });
    }

    // 3. Submit New GPS-Pinned Mortgage Field Meeting Forensic Report (Any Authenticated Staff)
    const reportType = (MORTGAGE_FIELD_MEETING_TYPES as readonly string[]).includes(body.reportType)
      ? body.reportType
      : 'Client Consultation';
    const metPersonRole = (MORTGAGE_MET_ROLES as readonly string[]).includes(body.metPersonRole)
      ? body.metPersonRole
      : 'Borrower / Applicant';
    const dealCategory = (MORTGAGE_DEAL_CATEGORIES as readonly string[]).includes(body.dealCategory)
      ? body.dealCategory
      : 'Ready Home Purchase';
    const dubaiDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai' }).format(new Date());
    const reportNo = `MFR-${dubaiDate.slice(2, 4)}${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

    const cleanCommunity = clampString(body.community, 300);
    const cleanBuilding = clampString(body.buildingOrProject, 300);
    const cleanMetPerson = clampString(body.metPersonName, 300);
    const dupReportSince = new Date(Date.now() - 2 * 60 * 1000).toISOString();
    const { data: recentDup } = await db
      .from('forensic_field_reports')
      .select('*')
      .eq('submitted_by_user_id', auth.user.id)
      .eq('report_type', reportType)
      .eq('community', cleanCommunity)
      .eq('building_or_project', cleanBuilding)
      .eq('met_person_name', cleanMetPerson)
      .gte('created_at', dupReportSince)
      .limit(1)
      .maybeSingle();
    if (recentDup) {
      return NextResponse.json({ ok: true, report: recentDup, deduplicated: true }, { status: 200 });
    }

    // Strictly validate inline evidence photo data URLs (JPG/PNG/WEBP base64 only; blocks SVG/HTML XSS)
    const rawPhotos = Array.isArray(body.photos) ? body.photos.slice(0, 6) : [];
    const safePhotos: Array<{ name: string; caption: string; dataUrl: string; uploadedAt: string }> = [];
    for (const p of rawPhotos) {
      const cleanDataUrl = sanitizeSafeImageDataUrl((p as { dataUrl?: unknown })?.dataUrl);
      if (!cleanDataUrl) continue;
      safePhotos.push({
        name: clampString((p as { name?: unknown })?.name || 'mortgage-evidence.jpg', 80),
        caption: clampString((p as { caption?: unknown })?.caption || 'Mortgage Evidence Photo', 120),
        dataUrl: cleanDataUrl,
        uploadedAt: new Date().toISOString(),
      });
    }

    const safeJsonItems = (raw: unknown, max: number) =>
      (Array.isArray(raw) ? raw.slice(0, max) : [])
        .filter((it) => it && typeof it === 'object' && !Array.isArray(it))
        .map((it) =>
          Object.fromEntries(
            Object.entries(it as Record<string, unknown>)
              .slice(0, 12)
              .map(([k, v]) => [clampString(k, 40), typeof v === 'number' && Number.isFinite(v) ? v : clampString(v, 300)]),
          ),
        );
    const paymentStages = safeJsonItems(body.paymentStages, 20);
    const clientStageLog = safeJsonItems(body.stageLog, 30);
    const stageLog = clientStageLog.length
      ? clientStageLog
      : [
          {
            stage: `${reportType} GPS Pinned & Logged`,
            at: new Date().toISOString(),
            by: auth.user.name,
            note: `${body.buildingOrProject || body.community || 'Dubai Mortgage Desk'} · Met: ${body.metPersonName || 'Borrower / RM'}`,
          },
        ];

    const isAutoOwnerVerified = auth.user.isOwner && Boolean(body.autoVerifyOwner);

    const { data: created, error } = await db
      .from('forensic_field_reports')
      .insert({
        report_no: reportNo,
        report_type: reportType,
        submitted_by_user_id: auth.user.id,
        submitted_by_name: auth.user.name,
        visit_date: typeof body.visitDate === 'string' && ISO_DATE_RE.test(body.visitDate) ? body.visitDate : dubaiDate,
        community: clampString(body.community, 300),
        building_or_project: clampString(body.buildingOrProject, 300),
        unit_no: clampString(body.unitNo, 300),
        gps_lat: body.gpsLat !== undefined && Number.isFinite(Number(body.gpsLat)) ? parseFiniteNumber(body.gpsLat, { min: -90, max: 90 }) : null,
        gps_lng: body.gpsLng !== undefined && Number.isFinite(Number(body.gpsLng)) ? parseFiniteNumber(body.gpsLng, { min: -180, max: 180 }) : null,
        gps_accuracy_m: parseFiniteNumber(body.gpsAccuracyM, { fallback: 15, min: 0, max: 50_000 }),
        gps_address_label: clampString(body.gpsAddressLabel, 300),
        verification_status: isAutoOwnerVerified ? 'Verified' : 'Pending Verification',
        verified_by_user_id: isAutoOwnerVerified ? auth.user.id : null,
        verified_by_name: isAutoOwnerVerified ? auth.user.name : '',
        verified_at: isAutoOwnerVerified ? new Date().toISOString() : null,
        met_person_name: clampString(body.metPersonName, 300),
        met_person_role: metPersonRole,
        met_person_phone: clampString(body.metPersonPhone, 300),
        met_person_email: clampString(body.metPersonEmail, 300),
        owner_or_agent_name: clampString(body.ownerOrAgentName, 300),
        owner_or_agent_phone: clampString(body.ownerOrAgentPhone, 300),
        owner_or_agent_email: clampString(body.ownerOrAgentEmail, 300),
        is_third_party: Boolean(body.isThirdParty),
        third_party_agency: clampString(body.thirdPartyAgency, 300),
        third_party_agent_name: clampString(body.thirdPartyAgentName, 300),
        third_party_brn: clampString(body.thirdPartyBrn, 300),
        third_party_phone: clampString(body.thirdPartyPhone, 300),
        third_party_email: clampString(body.thirdPartyEmail, 300),
        deal_category: dealCategory,
        asking_price_aed: parseFiniteNumber(body.askingPriceAed, { fallback: 0, min: 0, max: 500_000_000 }),
        final_price_aed: parseFiniteNumber(body.finalPriceAed, { fallback: 0, min: 0, max: 500_000_000 }),
        yearly_rent_aed: parseFiniteNumber(body.yearlyRentAed, { fallback: 0, min: 0, max: 100_000_000 }),
        cheques_count: Math.round(parseFiniteNumber(body.chequesCount, { fallback: 0, min: 0, max: 24 })),
        outcome: clampString(body.outcome || 'Follow-Up Pending', 60),
        not_closed_reason: clampString(body.notClosedReason, 300),
        next_action_date: typeof body.nextActionDate === 'string' && ISO_DATE_RE.test(body.nextActionDate) ? body.nextActionDate : null,
        payment_summary_json: paymentStages,
        stage_log_json: stageLog,
        photos_json: safePhotos,
        forensic_notes: clampString(body.forensicNotes, 4000),
      })
      .select('*')
      .single();

    if (error || !created) throw new Error(error?.message || 'Forensic report save failed');

    // Notify Co-Owners + any designated Verification Authorities
    const verifiers = await getFieldVerifiers();
    const notifyIds = Array.from(new Set(['USR-01', 'USR-02', ...verifiers.map((v) => v.user_id)]));
    await db.from('notifications').insert(
      notifyIds.map((uid) => ({
        recipient_user_id: uid,
        title: `New ${reportType} Forensic Report (${reportNo})`,
        body: `${auth.user.name} submitted GPS-pinned ${reportType} at ${created.building_or_project || created.community} (${created.outcome}).`,
        severity: created.outcome === 'Closed' ? 'info' : 'warning',
        href: '/os/executive',
      })),
    );
    await pushNotification(notifyIds.filter((id) => id !== auth.user.id), {
      title: `New ${reportType} field report (${reportNo})`,
      body: `${auth.user.name} · ${created.building_or_project || created.community} (${created.outcome})`,
      href: '/os/executive',
      severity: created.outcome === 'Closed' ? 'info' : 'warning',
    });

    await logAudit(auth.user, 'forensic_field_reports', created.id, 'FORENSIC_REPORT_SUBMITTED', {
      reportNo,
      reportType,
      outcome: created.outcome,
    });

    return NextResponse.json({ ok: true, report: created }, { status: 201 });
  } catch (err: unknown) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Forensic report error' }, { status: 400 });
  }
}
