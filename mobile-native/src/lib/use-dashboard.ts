import { useCallback, useMemo, useState } from 'react';

import { useAuth } from './auth';
import { STAGES } from './stages';
import type { ApprovalLite, DashboardOverview, StageCount, Task, TeamMemberSummary } from './types';
import { useApi } from './use-api';

interface BootstrapResponse {
  ok?: boolean;
  isOwner?: boolean;
  eibor?: { threeMonth?: number };
  unreadNotifications?: number;
  openTasks?: number;
  photos?: Record<string, string>;
}

interface MobileDashboardResponse {
  ok?: boolean;
  today?: string;
  cases?: Record<string, any>[];
  caseLoginsCount?: number;
}

interface MobileTasksResponse {
  ok?: boolean;
  tasks?: Record<string, any>[];
}

interface OwnerHomeResponse {
  ok?: boolean;
  pendingDecisions?: number;
  decisions?: {
    id: number | string;
    kind: string;
    approval_mode: '1_OF_2' | '2_OF_2';
    title: string;
    status: string;
  }[];
  today?: {
    date?: string;
    staffTotal?: number;
    staffCheckedIn?: number;
    newLeadsToday?: number;
    openMortgageCases?: number;
    activeCaseLogins?: number;
    disbursedVolumeAed?: number;
    collectedMonthAed?: number;
    overdueTasks?: number;
  };
}

interface EmployeesResponse {
  rows?: Record<string, any>[];
}

function normalizeTaskRow(r: Record<string, any>): Task {
  return {
    id: String(r.id ?? ''),
    title: String(r.title ?? 'Task'),
    description: String(r.description ?? r.notes ?? ''),
    priority: (r.priority as Task['priority']) || 'Normal',
    status: (r.status as Task['status']) || 'Todo',
    due_date: String(r.due_date ?? r.dueDate ?? '9999-12-31').slice(0, 10),
    assigned_to: String(r.assignee_id ?? r.assigned_to ?? ''),
    created_by: String(r.created_by ?? ''),
    case_id: r.case_id != null ? String(r.case_id) : null,
    completed_at: r.completed_at ? String(r.completed_at) : null,
    fromName: r.fromName ? String(r.fromName) : undefined,
    toName: r.toName ? String(r.toName) : undefined,
    attachmentCount: Number(r.attachmentCount ?? 0) || 0,
  };
}

function initialsFrom(name: string): string {
  const p = name.trim().split(/\s+/).filter(Boolean);
  if (!p.length) return 'BW';
  if (p.length === 1) return p[0]!.slice(0, 2).toUpperCase();
  return `${p[0]![0] ?? ''}${p[p.length - 1]![0] ?? ''}`.toUpperCase();
}

/**
 * Aggregates real Betterway OS v5 Fastify endpoints (`/api/v1/bootstrap`, `/api/v1/dashboard`,
 * `/api/v1/tasks`, `/api/owner/home`, and `/api/e/employees`) into the mobile `DashboardOverview` model.
 */
export function useDashboardOverview(pollMs = 120_000) {
  const { user, hasPerm } = useAuth();
  const isOwner = !!user?.isOwner;

  const bootstrap = useApi<BootstrapResponse>('/bootstrap', { pollMs, areas: ['users'] });
  // Live: a saved task, approval, check-in, enquiry or case refreshes Home within a second.
  const dash = useApi<MobileDashboardResponse>('/dashboard', { pollMs, areas: ['tasks', 'approvals', 'attendance', 'leads', 'cases'] });
  const tasksApi = useApi<MobileTasksResponse>('/tasks', { pollMs, areas: ['tasks'] });
  const ownerHome = useApi<OwnerHomeResponse>(isOwner ? '/api/owner/home' : null, {
    pollMs,
    areas: ['tasks', 'approvals', 'attendance', 'leads', 'cases'],
  });
  const employees = useApi<EmployeesResponse>(hasPerm('governance.hr_360_dossiers') ? '/api/e/employees?pageSize=50' : null, { pollMs: 120_000, areas: ['hr'] });
  const [taskOverrides, setTaskOverrides] = useState<Record<string, Task>>({});

  const data = useMemo<DashboardOverview | null>(() => {
    if (!user) return null;
    if (!dash.data && !bootstrap.data && !ownerHome.data && !tasksApi.data) return null;

    const todayDubai =
      dash.data?.today ||
      ownerHome.data?.today?.date ||
      new Date().toISOString().slice(0, 10);

    const rawCases = dash.data?.cases ?? [];
    const loanBookAed = rawCases.reduce((sum, c) => {
      const loan = Number(c.requested_loan_aed ?? c.loan_amount_aed ?? 0);
      return sum + (Number.isFinite(loan) ? loan : 0);
    }, 0);

    const stageMap = new Map<string, { count: number; vol: number }>();
    for (const c of rawCases) {
      const code = String(c.stage_code ?? c.stage ?? '01_ENQUIRY');
      const prev = stageMap.get(code) ?? { count: 0, vol: 0 };
      const loan = Number(c.requested_loan_aed ?? c.loan_amount_aed ?? 0);
      stageMap.set(code, { count: prev.count + 1, vol: prev.vol + (Number.isFinite(loan) ? loan : 0) });
    }
    const stageCounts: StageCount[] = STAGES.map((s) => {
      const bucket = stageMap.get(s.code) ?? { count: 0, vol: 0 };
      return {
        code: s.code,
        order: s.order,
        label: s.label,
        shortLabel: s.shortLabel,
        count: bucket.count,
        loanVolumeAed: bucket.vol,
        accentHex: s.accentHex,
      };
    });

    const allTasks = (tasksApi.data?.tasks ?? []).map((raw) => {
      const norm = normalizeTaskRow(raw);
      return taskOverrides[norm.id] ?? norm;
    });

    const myTasks = allTasks.filter((t) => t.assigned_to === user.id || t.created_by === user.id);

    const empRows = employees.data?.rows ?? [];
    const teamTaskSummary: TeamMemberSummary[] = empRows.map((e) => {
      const uid = String(e.user_id ?? e.id ?? '');
      const fullName = String(e.name ?? e.full_name ?? 'Betterway Staff');
      const memberTasks = allTasks.filter((t) => t.assigned_to === uid);
      return {
        userId: uid,
        name: fullName,
        designation: String(e.designation ?? e.role ?? 'Staff'),
        avatarUrl: bootstrap.data?.photos?.[uid] ?? null,
        initials: initialsFrom(fullName),
        openCount: memberTasks.filter((t) => t.status !== 'Done').length,
        criticalCount: memberTasks.filter((t) => t.status !== 'Done' && (t.priority === 'Critical' || t.due_date < todayDubai)).length,
        doneCount: memberTasks.filter((t) => t.status === 'Done').length,
        checkedInToday: false,
      };
    });

    const pendingApprovals: ApprovalLite[] = (ownerHome.data?.decisions ?? []).map((d) => ({
      id: String(d.id),
      approval_kind: d.kind,
      approval_mode: d.approval_mode,
      title: d.title,
      status: (d.status as ApprovalLite['status']) || 'PENDING',
    }));

    const ownerToday = ownerHome.data?.today;
    const activeCasesCount = ownerToday?.openMortgageCases ?? rawCases.length;
    const expectedDsaAed = Math.round(loanBookAed * 0.008);

    return {
      user,
      todayDubai,
      kpis: {
        loanBookAed,
        expectedDsaAed,
        activeCasesCount,
        totalLeadsCount: ownerToday?.newLeadsToday ?? 0,
        todayEnquiriesCount: ownerToday?.newLeadsToday ?? 0,
        checkedInCount: ownerToday?.staffCheckedIn ?? 0,
        totalStaffCount: ownerToday?.staffTotal ?? (teamTaskSummary.length || 9),
        activeFieldVisitsCount: 0,
        pendingApprovalsCount: ownerHome.data?.pendingDecisions ?? pendingApprovals.length,
        eibor3m: Number(bootstrap.data?.eibor?.threeMonth ?? 3.85),
      },
      stageCounts,
      myTasks,
      teamTasks: allTasks,
      teamTaskSummary,
      assignedClients: [],
      upcomingDeadlines: [],
      criticalAlerts: [],
      pendingApprovals,
    };
  }, [user, dash.data, bootstrap.data, ownerHome.data, tasksApi.data, employees.data, taskOverrides]);

  const loading = dash.loading && bootstrap.loading && (!isOwner || ownerHome.loading);
  const refreshing = dash.refreshing || bootstrap.refreshing || ownerHome.refreshing || tasksApi.refreshing;
  const error = dash.error || bootstrap.error || (isOwner ? ownerHome.error : null);

  const refresh = useCallback(() => {
    dash.refresh();
    bootstrap.refresh();
    tasksApi.refresh();
    if (isOwner) ownerHome.refresh();
    employees.refresh();
  }, [dash, bootstrap, tasksApi, ownerHome, employees, isOwner]);

  const reload = useCallback(() => {
    dash.reload();
    bootstrap.reload();
    tasksApi.reload();
    if (isOwner) ownerHome.reload();
    employees.reload();
  }, [dash, bootstrap, tasksApi, ownerHome, employees, isOwner]);

  const updateTaskLocal = useCallback((next: Task) => {
    setTaskOverrides((prev) => ({ ...prev, [next.id]: next }));
  }, []);

  return {
    data,
    error,
    loading,
    refreshing,
    refresh,
    reload,
    updateTaskLocal,
    unreadNotifications: bootstrap.data?.unreadNotifications ?? 0,
  };
}
