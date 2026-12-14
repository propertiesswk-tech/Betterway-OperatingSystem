import { NextResponse } from 'next/server';
import { requireSession } from '@/lib/auth/session';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { logAudit } from '@/lib/auth/approvals';
import { calculateUaeEosbGratuity, generateMohreWpsSif } from '@/lib/compliance/statutory';
import { clampString, ISO_DATE_RE, ISO_MONTH_RE, parseFiniteNumber } from '@/lib/security/guards';

const VALID_LEAVE_DECISIONS = new Set(['Approved', 'Rejected']);
const VALID_LEAVE_TYPES = new Set([
  'Annual Leave',
  'Sick Leave',
  'Medical Leave',
  'Off Day',
  'Emergency Leave',
  'Maternity / Paternity',
  'Unpaid Leave',
]);

export async function GET(req: Request) {
  const auth = await requireSession();
  if ('error' in auth) return auth.error;
  const url = new URL(req.url);
  const wpsPeriod = url.searchParams.get('wpsPeriod');
  const db = await getSupabaseAdmin();

  const canSeeSalaries = auth.user.role === 'OWNER' || auth.user.role === 'HR_MANAGER';
  const userCols = canSeeSalaries
    ? 'id,emp_code,name,name_ar,email,phone,role,tier,designation,department,avatar_url,portrait_url,initials,specialties,monthly_target_aed,active'
    : 'id,emp_code,name,name_ar,email,phone,role,tier,designation,department,avatar_url,portrait_url,initials,specialties,active';

  let compQ = db.from('hr_staff_compliance').select('*');
  let leaveQ = db.from('hr_leave_requests').select('*, users!hr_leave_requests_user_id_fkey(name,designation)').order('created_at', { ascending: false });
  if (!canSeeSalaries) {
    compQ = compQ.eq('user_id', auth.user.id);
    leaveQ = leaveQ.eq('user_id', auth.user.id);
  }

  const [usersRes, compRes, leavesRes] = await Promise.all([
    db.from('users').select(userCols).order('emp_code', { ascending: true }),
    compQ,
    leaveQ.limit(60),
  ]);

  if (wpsPeriod) {
    if (!canSeeSalaries) {
      return NextResponse.json({ error: 'WPS payroll export is strictly restricted to Owners & HR Manager.' }, { status: 403 });
    }
    if (!ISO_MONTH_RE.test(wpsPeriod)) {
      return NextResponse.json({ error: 'wpsPeriod must follow YYYY-MM format.' }, { status: 400 });
    }
    const employerId = (process.env.BW_MOHRE_EMPLOYER_ID || '').replace(/\D+/g, '');
    if (employerId.length < 8) {
      return NextResponse.json({ error: 'Set the company MOHRE employer id (BW_MOHRE_EMPLOYER_ID) before exporting a WPS file.' }, { status: 409 });
    }
    const rows = (compRes.data ?? []).filter((c) => Number(c.basic_salary_aed || 0) > 0);
    const incomplete = rows.filter((r) => !r.mohre_labour_card || !r.wps_routing_code || !/^AE\d{21}$/i.test(String(r.wps_iban || '').replace(/\s+/g, '')));
    if (incomplete.length > 0) {
      return NextResponse.json(
        { error: `${incomplete.length} employee(s) have no labour card, bank routing code or valid IBAN. Complete them before exporting.`, userIds: incomplete.map((r) => r.user_id) },
        { status: 409 },
      );
    }
    const sif = generateMohreWpsSif(
      employerId,
      wpsPeriod,
      rows.map((r) => ({
        molId: r.mohre_labour_card,
        routingCode: r.wps_routing_code,
        iban: r.wps_iban,
        fixedAed: Number(r.basic_salary_aed),
        variableAed: Number(r.allowances_aed),
      })),
    );
    await logAudit(auth.user, 'hr_staff_compliance', wpsPeriod, 'MOHRE_WPS_SIF_EXPORTED', {
      employeeCount: rows.length,
    });
    return new NextResponse(sif, {
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Content-Disposition': `attachment; filename="Betterway-MOHRE-WPS-${wpsPeriod}.SIF"`,
        'Cache-Control': 'no-store',
      },
    });
  }

  const compliance = (compRes.data ?? []).map((c) => {
    const joinMs = c.join_date ? new Date(c.join_date).getTime() : NaN;
    const years = Number.isFinite(joinMs) ? Math.max(0.5, (Date.now() - joinMs) / (365.25 * 86_400_000)) : 0;
    return {
      ...c,
      basic_salary_aed: canSeeSalaries ? c.basic_salary_aed : undefined,
      allowances_aed: canSeeSalaries ? c.allowances_aed : undefined,
      eosb_gratuity_aed: canSeeSalaries ? calculateUaeEosbGratuity(Number(c.basic_salary_aed || 0), years) : undefined,
    };
  });

  return NextResponse.json({
    staff: usersRes.data ?? [],
    compliance,
    leaves: leavesRes.data ?? [],
    canManageHr: canSeeSalaries,
  });
}

export async function POST(req: Request) {
  const auth = await requireSession();
  if ('error' in auth) return auth.error;
  try {
    const body = await req.json();
    const db = await getSupabaseAdmin();
    if (body.action === 'decide_leave') {
      if (auth.user.role !== 'OWNER' && auth.user.role !== 'HR_MANAGER') {
        return NextResponse.json({ error: 'Only Owners or HR Manager can decide leave requests' }, { status: 403 });
      }
      const decision = String(body.decision || '');
      if (!VALID_LEAVE_DECISIONS.has(decision)) {
        return NextResponse.json({ error: 'decision must be Approved or Rejected.' }, { status: 400 });
      }
      const leaveId = clampString(body.leaveId, 80);
      if (!leaveId) return NextResponse.json({ error: 'leaveId is required.' }, { status: 400 });
      const { data: leaveRow } = await db
        .from('hr_leave_requests')
        .select('id,user_id,status,leave_type,days')
        .eq('id', leaveId)
        .maybeSingle();
      if (!leaveRow) return NextResponse.json({ error: 'Leave request not found.' }, { status: 404 });
      if (String(leaveRow.status || '') !== 'Pending') {
        return NextResponse.json(
          { error: `CONFLICT: Leave request has already been decided (${leaveRow.status}).` },
          { status: 409 },
        );
      }
      if (leaveRow.user_id === auth.user.id && auth.user.role !== 'OWNER') {
        return NextResponse.json({ error: 'FORBIDDEN: You cannot decide your own leave request.' }, { status: 403 });
      }

      if (decision === 'Approved' && /annual/i.test(String(leaveRow.leave_type || ''))) {
        const { getStaffHrRecord } = await import('@/lib/hr/staff-master-store');
        const rec = await getStaffHrRecord(auth.user, String(leaveRow.user_id)).catch(() => null);
        if (rec && Number(rec.annualLeaveQuotaDays) > 0) {
          const thisYear = Number(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai', year: 'numeric' }).format(new Date()));
          const taken = rec.leaveYear === undefined || rec.leaveYear === thisYear ? Number(rec.annualLeaveTakenDays || 0) : 0;
          const left = Number(rec.annualLeaveQuotaDays) - taken;
          if (Number(leaveRow.days || 0) > left && body.allowOverBalance !== true) {
            return NextResponse.json(
              { error: `Only ${left} annual leave day(s) left this year; this request is ${leaveRow.days}. Approve again with "allow over balance" to override.`, daysLeft: left },
              { status: 409 },
            );
          }
        }
      }

      const { data, error } = await db
        .from('hr_leave_requests')
        .update({ status: decision, decided_by: auth.user.id })
        .eq('id', leaveId)
        .eq('status', 'Pending')
        .select('*')
        .maybeSingle();
      if (error) throw new Error(error.message);
      if (!data) {
        return NextResponse.json({ error: 'CONFLICT: Leave request was already decided concurrently.' }, { status: 409 });
      }
      if (decision === 'Approved') {
        const { syncApprovedLeaveToStaffMaster } = await import('@/lib/hr/staff-master-store');
        await syncApprovedLeaveToStaffMaster(
          String(data.user_id),
          String(data.leave_type || leaveRow.leave_type || 'Annual Leave'),
          Number(data.days ?? leaveRow.days ?? 0),
          auth.user.id,
        ).catch(() => undefined);
      }
      await logAudit(auth.user, 'hr_leave_requests', leaveId, `HR_LEAVE_${decision.toUpperCase()}`, {
        employeeId: data.user_id,
      });
      return NextResponse.json({ ok: true, leave: data });
    }

    const fromDate = String(body.fromDate || '').trim();
    const toDate = String(body.toDate || '').trim();
    if (!ISO_DATE_RE.test(fromDate) || !ISO_DATE_RE.test(toDate) || toDate < fromDate) {
      return NextResponse.json({ error: 'Valid ISO fromDate and toDate (toDate >= fromDate) are required.' }, { status: 400 });
    }
    const fromMs = Date.parse(`${fromDate}T00:00:00Z`);
    const toMs = Date.parse(`${toDate}T00:00:00Z`);
    const maxCalendarDays = Math.floor((toMs - fromMs) / 86_400_000) + 1;
    const requestedDays = Math.round(parseFiniteNumber(body.days, { fallback: maxCalendarDays, min: 1, max: 365 }));
    if (requestedDays > maxCalendarDays) {
      return NextResponse.json(
        { error: `Requested days (${requestedDays}) cannot exceed the inclusive calendar span (${maxCalendarDays} day(s)).` },
        { status: 400 },
      );
    }

    const { data: overlapping } = await db
      .from('hr_leave_requests')
      .select('id,from_date,to_date,status')
      .eq('user_id', auth.user.id)
      .in('status', ['Pending', 'Approved'])
      .lte('from_date', toDate)
      .gte('to_date', fromDate)
      .limit(5);
    if ((overlapping ?? []).length > 0) {
      return NextResponse.json(
        {
          error: `CONFLICT: You already have a ${overlapping![0].status} leave request (${overlapping![0].from_date} to ${overlapping![0].to_date}) overlapping these dates.`,
        },
        { status: 409 },
      );
    }

    const days = requestedDays;
    const leaveType = VALID_LEAVE_TYPES.has(String(body.leaveType)) ? String(body.leaveType) : 'Annual Leave';

    const { data, error } = await db
      .from('hr_leave_requests')
      .insert({
        user_id: auth.user.id,
        leave_type: leaveType,
        from_date: fromDate,
        to_date: toDate,
        days,
        reason: clampString(body.reason, 500),
      })
      .select('*')
      .single();
    if (error) throw new Error(error.message);
    await logAudit(auth.user, 'hr_leave_requests', data.id, 'HR_LEAVE_REQUESTED', { leaveType, days, fromDate, toDate });
    return NextResponse.json({ ok: true, leave: data }, { status: 201 });
  } catch (err: unknown) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'HR action failed' }, { status: 400 });
  }
}
