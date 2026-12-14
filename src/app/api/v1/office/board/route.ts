import { NextResponse } from 'next/server';
import { requireSession } from '@/lib/auth/session';
import { genericError } from '@/lib/security/guards';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { hydrateTasksWithMeta } from '@/lib/workspace/task-followups-server';
import {
  canManageAllTasks,
  dubaiDateIso,
  dubaiDayFromIso,
  normalizeUnifiedTask,
  sortUnifiedTasks,
} from '@/lib/tasks/unified';
import { listAllCaseLoginsSummaryForBoard } from '@/lib/case-logins/store';
import {
  ADMIN_ROLES,
  BOARD_DEPARTMENTS,
  boardDepartmentFor,
  type BoardDepartment,
  type BoardPayload,
  type BoardStaff,
  type BoardTask,
} from '@/lib/office/types';

const CLOSED_STAGES = ['10_DISBURSAL', '11_COMMISSION', '12_CLIENT_CARE'];

/** Home board: per-department daily tasks, completed tasks and closings for every staff member, plus unified assigned tasks with attachments & follow-ups. */
export async function GET() {
  const auth = await requireSession();
  if ('error' in auth) return auth.error;
  const me = auth.user;
  const today = dubaiDateIso();
  const month = today.slice(0, 7);
  const since = dubaiDateIso(new Date(Date.now() - 45 * 86_400_000));

  try {
    const db = await getSupabaseAdmin();
    const [usersRes, tasksRes, casesRes, boardLogins] = await Promise.all([
      db.from('users').select('id,name,designation,department,active').eq('active', true).limit(200),
      db.from('tasks').select('*').or(`status.neq.Done,due_date.gte.${since}`).limit(1000),
      db
        .from('mortgage_cases')
        .select('case_code,advisor_id,stage_code,transfer_date,updated_at,requested_loan_aed')
        .eq('deleted_soft', false)
        .in('stage_code', CLOSED_STAGES)
        .limit(2000),
      listAllCaseLoginsSummaryForBoard(),
    ]);
    if (usersRes.error) throw new Error(usersRes.error.message);
    if (tasksRes.error) throw new Error(tasksRes.error.message);
    if (casesRes.error) throw new Error(casesRes.error.message);
    const users = (usersRes.data ?? []) as Array<{ id: string; name: string; designation: string; department: string }>;
    const nameOf = new Map(users.map((u) => [u.id, u.name]));
    const rawTasks = (tasksRes.data ?? []) as Array<{
      id: string;
      title: string;
      description?: string;
      priority: string;
      status: string;
      due_date: string;
      assigned_to: string;
      created_by: string;
      case_id?: string | null;
      completed_at: string | null;
    }>;
    const dbCases = (casesRes.data ?? []) as Array<{
      case_code?: string | null;
      advisor_id: string | null;
      transfer_date: string | null;
      updated_at: string;
      requested_loan_aed: number;
    }>;
    const seenCaseCodes = new Set(dbCases.map((c) => String(c.case_code || '').trim().toUpperCase()).filter(Boolean));
    const closedLogins = boardLogins
      .filter((l) => {
        if (l.allDeclined) return false;
        if (!CLOSED_STAGES.includes(l.pipelineStage)) return false;
        const ref = String(l.refId || '').trim().toUpperCase();
        return !ref || !seenCaseCodes.has(ref);
      })
      .map((l) => ({
        case_code: l.refId,
        advisor_id: l.createdByUserId,
        transfer_date: dubaiDayFromIso(l.updatedAt) || l.createdDateDubai,
        updated_at: l.updatedAt,
        requested_loan_aed: l.requestedLoanAed,
      }));
    const cases = [...dbCases, ...closedLogins];

    const showMoney = ADMIN_ROLES.has(me.role);
    const seeAllTasks = canManageAllTasks(me.role);

    const staff: BoardStaff[] = users.map((u) => {
      const mine = rawTasks.filter((t) => t.assigned_to === u.id);
      const closed = cases.filter((c) => c.advisor_id === u.id);
      const closedDay = (c: (typeof closed)[number]) => c.transfer_date ?? dubaiDayFromIso(c.updated_at);
      const monthClosed = closed.filter((c) => closedDay(c).startsWith(month));
      return {
        id: u.id,
        name: u.name,
        designation: u.designation,
        department: u.department,
        dailyTasks: mine.filter((t) => t.due_date === today || dubaiDayFromIso(t.completed_at) === today).length,
        completedToday: mine.filter((t) => t.status === 'Done' && dubaiDayFromIso(t.completed_at) === today).length,
        openOverdue: mine.filter((t) => t.status !== 'Done' && t.due_date < today).length,
        closingsToday: closed.filter((c) => closedDay(c) === today).length,
        closingsMonth: monthClosed.length,
        closingsMonthAmount: showMoney ? monthClosed.reduce((s, c) => s + Number(c.requested_loan_aed || 0), 0) : 0,
      };
    });

    const departments: BoardDepartment[] = BOARD_DEPARTMENTS.map((d) => {
      const list = staff.filter((s) => boardDepartmentFor(s.department) === d.key);
      const sum = (k: keyof BoardStaff) => list.reduce((n, s) => n + Number(s[k] || 0), 0);
      return {
        key: d.key,
        label: d.label,
        staff: list,
        totals: {
          dailyTasks: sum('dailyTasks'),
          completedToday: sum('completedToday'),
          closingsToday: sum('closingsToday'),
          closingsMonth: sum('closingsMonth'),
          closingsMonthAmount: sum('closingsMonthAmount'),
        },
      };
    });

    const priorityRank = (p: string) => (p === 'Critical' ? 0 : p === 'High' ? 1 : p === 'Normal' ? 2 : 3);
    const visibleRaw = rawTasks
      .filter((t) => seeAllTasks || t.assigned_to === me.id || t.created_by === me.id)
      .filter((t) => t.due_date >= today || t.status !== 'Done' || dubaiDayFromIso(t.completed_at) === today)
      .sort((a, b) => {
        const doneDiff = (a.status === 'Done' ? 1 : 0) - (b.status === 'Done' ? 1 : 0);
        if (doneDiff !== 0) return doneDiff;
        const dueDiff = String(a.due_date || '').localeCompare(String(b.due_date || ''));
        if (dueDiff !== 0) return dueDiff;
        return priorityRank(a.priority) - priorityRank(b.priority);
      })
      .slice(0, 150);

    const hydrated = await hydrateTasksWithMeta(db, visibleRaw, me);
    const boardTasks: BoardTask[] = sortUnifiedTasks(
      hydrated.map((t) => normalizeUnifiedTask(t as Record<string, unknown>, nameOf)),
    ) as unknown as BoardTask[];

    const payload: BoardPayload = { date: today, departments, tasks: boardTasks };
    return NextResponse.json(payload);
  } catch (err) {
    if (
      process.env.NODE_ENV !== 'production' &&
      process.env.NEXT_PUBLIC_DEMO_MODE === 'true' &&
      err instanceof Error &&
      err.message.includes('NEXT_PUBLIC_SUPABASE_URL is required')
    ) {
      const { OFFICIAL_ROSTER } = await import('@/lib/domain/staff');
      const staff: BoardStaff[] = OFFICIAL_ROSTER.map((u, idx) => ({
        id: u.id,
        name: u.name,
        designation: u.designation,
        department: u.department,
        dailyTasks: (idx % 3) + 1,
        completedToday: idx % 2,
        openOverdue: idx === 2 ? 1 : 0,
        closingsToday: idx === 0 ? 1 : 0,
        closingsMonth: (idx % 4) + 1,
        closingsMonthAmount: ADMIN_ROLES.has(me.role) ? ((idx % 3) + 1) * 2_400_000 : 0,
      }));
      const departments: BoardDepartment[] = BOARD_DEPARTMENTS.map((d) => {
        const list = staff.filter((s) => boardDepartmentFor(s.department) === d.key);
        const sum = (k: keyof BoardStaff) => list.reduce((n, s) => n + Number(s[k] || 0), 0);
        return {
          key: d.key,
          label: d.label,
          staff: list,
          totals: {
            dailyTasks: sum('dailyTasks'),
            completedToday: sum('completedToday'),
            closingsToday: sum('closingsToday'),
            closingsMonth: sum('closingsMonth'),
            closingsMonthAmount: sum('closingsMonthAmount'),
          },
        };
      });
      return NextResponse.json({ date: today, departments, tasks: [] } satisfies BoardPayload);
    }
    return NextResponse.json({ error: genericError(err, 'Board failed') }, { status: 500 });
  }
}
