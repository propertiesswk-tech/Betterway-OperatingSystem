import { NextResponse } from 'next/server';
import { requireSession } from '@/lib/auth/session';
import { genericError } from '@/lib/security/guards';
import { logAudit } from '@/lib/auth/approvals';
import { getCapabilitiesForRole } from '@/lib/auth/rbac';
import type { SessionUser } from '@/lib/domain/types';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { getMasterRegistry } from '@/lib/domain/masters';
import { listColdCallsForUser } from '@/lib/cold-calling/store';
import { listUnifiedLeadsForUser } from '@/lib/leads/store';
import { listCaseLoginsForUser } from '@/lib/case-logins/store';
import {
  canManageCompanyLedger,
  canViewAllStaffClaims,
  type CompanyExpenseRecord,
  type PettyCashEntry,
  type StaffExpenseClaim,
} from '@/lib/office/expenses-petty-cash';
import { listSettings, readSetting, writeSetting } from '@/lib/office/store';
import { PAGE_SCOPES, canUseScope, type FormLayouts } from '@/lib/office/types';
import { TASK_SUPERVISOR_ROLES } from '@/lib/tasks/unified';

/*
 * Values of Owner-added fields on forms whose records live in fixed tables (company records, CRM, pipeline, HR, accounts, board).
 * One app_settings row per record — `office:extras:<scope>:<recordId>` — so two people saving different records never
 * overwrite each other. Older data kept in a single `office:extras:<scope>` map is still read (per-record rows win).
 */
type Values = Record<string, string>;
const validScope = (s: string) =>
  (s.startsWith('master:') && Boolean(getMasterRegistry(s.slice('master:'.length)))) ||
  s in PAGE_SCOPES ||
  s === 'board';
const legacyKey = (scope: string) => `office:extras:${scope}`;
const rowPrefix = (scope: string) => `office:extras:${scope}:`;
const RESTRICTED_MASTER_READ = new Set(['master:office_branches', 'master:roles_permissions', 'master:employees', 'master:rera_brokers', 'master:chart_of_accounts']);
const PIPELINE_MASTER_READ = new Set(['master:contacts', 'master:master_vault_index']);

/** Record ids this user may touch when the scope is limited to the user's own rows; null = all rows. */
async function ownIds(scope: string, user: SessionUser): Promise<Set<string> | null> {
  if (scope === 'master:contacts') {
    const cap = getCapabilitiesForRole(user.role);
    if (cap.pipelineScope === 'ALL') return null;
    if (cap.pipelineScope === 'NONE') return new Set();
    const db = await getSupabaseAdmin();
    const { data, error } = await db.from('contacts').select('id').eq('assigned_advisor_id', user.id).limit(1000);
    if (error) throw new Error(error.message);
    return new Set((data ?? []).map((r: { id: unknown }) => String(r.id)));
  }

  if (scope === 'master:master_vault_index') {
    const cap = getCapabilitiesForRole(user.role);
    if (cap.pipelineScope === 'ALL') return null;
    if (cap.pipelineScope === 'NONE') return new Set();
    const ids = new Set<string>();
    const db = await getSupabaseAdmin();
    const [uploadedRes, casesRes, leadsRes, logins] = await Promise.all([
      db.from('master_vault_index').select('id').eq('uploaded_by', user.id).limit(1000),
      db.from('mortgage_cases').select('id').eq('advisor_id', user.id).limit(1000),
      db.from('leads').select('id').eq('assigned_to', user.id).limit(1000),
      listCaseLoginsForUser(user).catch(() => []),
    ]);
    for (const r of uploadedRes.data ?? []) ids.add(String((r as { id: unknown }).id));
    const ownedEntityIds = new Set<string>([
      ...(casesRes.data ?? []).map((r: { id: unknown }) => String(r.id)),
      ...(leadsRes.data ?? []).map((r: { id: unknown }) => String(r.id)),
      ...logins.map((c) => c.id),
    ]);
    if (ownedEntityIds.size > 0) {
      const { data: linked } = await db
        .from('master_vault_index')
        .select('id,entity_id')
        .in('entity_id', Array.from(ownedEntityIds).slice(0, 500))
        .limit(1000);
      for (const r of linked ?? []) ids.add(String((r as { id: unknown }).id));
    }
    return ids;
  }

  if (scope === 'page:expenses_hub') {
    if (canViewAllStaffClaims(user.role)) return null;
    const ids = new Set<string>();
    const claims = await listSettings<StaffExpenseClaim>('office:exp_claim:').catch(() => ({} as Record<string, StaffExpenseClaim>));
    for (const [k, c] of Object.entries(claims)) {
      if (c && c.submittedById === user.id) {
        ids.add(c.id || k);
      }
    }
    if (canManageCompanyLedger(user.role)) {
      const [company, petty] = await Promise.all([
        listSettings<CompanyExpenseRecord>('office:cmp_expense:').catch(() => ({} as Record<string, CompanyExpenseRecord>)),
        listSettings<PettyCashEntry>('office:petty_cash:').catch(() => ({} as Record<string, PettyCashEntry>)),
      ]);
      for (const [k, c] of Object.entries(company)) ids.add(c?.id || k);
      for (const [k, p] of Object.entries(petty)) ids.add(p?.id || k);
    }
    return ids;
  }

  if (scope === 'page:home_tasks') {
    if (TASK_SUPERVISOR_ROLES.has(user.role)) return null;
    const ids = new Set<string>();
    try {
      const db = await getSupabaseAdmin();
      const [assignedRes, createdRes] = await Promise.all([
        db.from('tasks').select('id').eq('assigned_to', user.id).limit(1000),
        db.from('tasks').select('id').eq('created_by', user.id).limit(1000),
      ]);
      for (const r of assignedRes.data ?? []) ids.add(String((r as { id: unknown }).id));
      for (const r of createdRes.data ?? []) ids.add(String((r as { id: unknown }).id));
    } catch {
      /* offline dev */
    }
    return ids;
  }

  if (scope === 'page:cold_calling' || scope === 'page:cold_followups') {
    const cap = getCapabilitiesForRole(user.role);
    if (cap.pipelineScope === 'ALL') return null;
    if (cap.pipelineScope === 'NONE') return new Set();
    const calls = await listColdCallsForUser(user).catch(() => []);
    return new Set(calls.map((c) => c.id));
  }

  const own = PAGE_SCOPES[scope]?.ownRows;
  if (!own || own.fullRoles.includes(user.role)) return null;
  const ids = new Set<string>();
  try {
    const db = await getSupabaseAdmin();
    const { data, error } = await db.from(own.table).select('id').eq(own.column, user.id).limit(1000);
    if (!error) {
      for (const r of data ?? []) ids.add(String((r as { id: unknown }).id));
    }
  } catch {
    /* allow app_settings-backed fallback below in offline dev */
  }
  if (scope === 'page:crm_leads') {
    const unified = await listUnifiedLeadsForUser(user).catch(() => []);
    for (const l of unified) ids.add(l.id);
  } else if (scope === 'page:pipeline_cases') {
    const cases = await listCaseLoginsForUser(user).catch(() => []);
    for (const c of cases) ids.add(c.id);
  }
  return ids;
}

export async function GET(req: Request) {
  const auth = await requireSession();
  if ('error' in auth) return auth.error;
  const scope = new URL(req.url).searchParams.get('scope') ?? '';
  if (!validScope(scope)) return NextResponse.json({ error: 'Bad scope' }, { status: 400 });
  if (RESTRICTED_MASTER_READ.has(scope) && auth.user.role !== 'OWNER' && auth.user.role !== 'OFFICE_ADMIN') {
    return NextResponse.json({ error: 'Not allowed' }, { status: 403 });
  }
  if (PIPELINE_MASTER_READ.has(scope) && getCapabilitiesForRole(auth.user.role).pipelineScope === 'NONE') {
    return NextResponse.json({ error: 'Not allowed' }, { status: 403 });
  }
  if (scope !== 'board' && !scope.startsWith('master:') && !canUseScope(scope, auth.user.role)) {
    return NextResponse.json({ error: 'Not allowed' }, { status: 403 });
  }
  try {
    const values: Record<string, Values> = {
      ...(await readSetting<Record<string, Values>>(legacyKey(scope), {})),
      ...(await listSettings<Values>(rowPrefix(scope))),
    };
    const allowed = await ownIds(scope, auth.user);
    const out = allowed ? Object.fromEntries(Object.entries(values).filter(([id]) => allowed.has(id))) : values;
    return NextResponse.json({ values: out });
  } catch (err) {
    return NextResponse.json({ error: genericError(err, 'Read failed') }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const auth = await requireSession();
  if ('error' in auth) return auth.error;
  const body = (await req.json()) as { scope?: string; id?: string; values?: Record<string, unknown> };
  const scope = String(body.scope ?? '');
  const id = String(body.id ?? '').slice(0, 80);
  if (!validScope(scope) || !/^[\w.:-]{1,80}$/.test(id)) return NextResponse.json({ error: 'scope and a valid id are required' }, { status: 400 });
  const canEditBoard = scope === 'board' && (auth.user.role === 'OWNER' || auth.user.role === 'OFFICE_ADMIN');
  if (!canEditBoard && !canUseScope(scope, auth.user.role)) return NextResponse.json({ error: 'You cannot edit these fields' }, { status: 403 });
  try {
    const allowedIds = await ownIds(scope, auth.user);
    if (allowedIds && !allowedIds.has(id)) return NextResponse.json({ error: 'You can only edit your own records' }, { status: 403 });
    // Hard enforcement: only fields the Owner actually defined for this form can be saved
    const layouts = await readSetting<FormLayouts>('office:form_layouts', {});
    const allowed = new Set((layouts[scope]?.fields ?? []).map((f) => f.key));
    const clean = Object.fromEntries(
      Object.entries(body.values ?? {})
        .filter(([k]) => allowed.has(k))
        .map(([k, v]) => [k, String(v ?? '').slice(0, 2000)]),
    );
    await writeSetting(`${rowPrefix(scope)}${id}`, clean, auth.user.id);
    await logAudit(auth.user, 'app_settings', `${rowPrefix(scope)}${id}`, 'OFFICE_EXTRAS_UPDATED', {
      scope,
      id,
      fields: Object.keys(clean),
    }).catch(() => {});
    return NextResponse.json({ ok: true, values: clean });
  } catch (err) {
    return NextResponse.json({ error: genericError(err, 'Save failed') }, { status: 500 });
  }
}
