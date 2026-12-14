import { NextResponse } from 'next/server';
import { requireSession } from '@/lib/auth/session';
import { genericError } from '@/lib/security/guards';
import { logAudit } from '@/lib/auth/approvals';
import { getCapabilitiesForRole } from '@/lib/auth/rbac';
import { noteDataChange } from '@/lib/live/data-changes';
import { readSetting, withSharedLock, writeSetting } from '@/lib/office/store';
import type { SessionUser } from '@/lib/domain/types';

type DeskScope =
  | 'coordinator_manual_rows'
  | 'daily_plan_reports'
  | 'crm_email_log'
  | 'accounts_bank_reconcile';

const VALID_SCOPES = new Set<DeskScope>([
  'coordinator_manual_rows',
  'daily_plan_reports',
  'crm_email_log',
  'accounts_bank_reconcile',
]);

const SETTING_KEY = (scope: DeskScope) => `office:desk:${scope}`;

function canAccessScope(scope: DeskScope, user: SessionUser): boolean {
  if (scope === 'accounts_bank_reconcile') {
    return user.role === 'OWNER' || user.role === 'OFFICE_ADMIN';
  }
  if (scope === 'coordinator_manual_rows' || scope === 'crm_email_log') {
    return getCapabilitiesForRole(user.role).pipelineScope !== 'NONE';
  }
  return true;
}

function seesAllEntries(scope: DeskScope, user: SessionUser): boolean {
  if (user.isOwner || user.role === 'OFFICE_ADMIN') return true;
  if (scope === 'coordinator_manual_rows') {
    return getCapabilitiesForRole(user.role).pipelineScope === 'ALL' || user.role === 'OPERATIONS_MANAGER';
  }
  if (scope === 'crm_email_log') {
    return getCapabilitiesForRole(user.role).pipelineScope === 'ALL';
  }
  if (scope === 'daily_plan_reports') {
    return user.role === 'HR_MANAGER' || user.role === 'TEAM_MANAGER' || user.role === 'OPERATIONS_MANAGER';
  }
  return true;
}

const NO_STORE = { 'Cache-Control': 'private, no-store' };

export async function GET(req: Request) {
  const auth = await requireSession();
  if ('error' in auth) return auth.error;
  const scope = new URL(req.url).searchParams.get('scope') as DeskScope | null;
  if (!scope || !VALID_SCOPES.has(scope)) {
    return NextResponse.json({ error: 'Invalid desk scope' }, { status: 400, headers: NO_STORE });
  }
  if (!canAccessScope(scope, auth.user)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403, headers: NO_STORE });
  }
  try {
    if (scope === 'accounts_bank_reconcile') {
      const matched = await readSetting<Record<string, boolean>>(SETTING_KEY(scope), {});
      return NextResponse.json({ matched }, { headers: NO_STORE });
    }
    const items = await readSetting<Array<Record<string, unknown>>>(SETTING_KEY(scope), []);
    const full = seesAllEntries(scope, auth.user);
    const filtered = full
      ? items
      : items.filter((item) => {
          const ownerId = String(item.createdByUserId || item.staffId || '');
          return !ownerId || ownerId === auth.user.id;
        });
    return NextResponse.json({ items: filtered }, { headers: NO_STORE });
  } catch (err) {
    return NextResponse.json(
      { error: genericError(err, 'Failed to load desk state') },
      { status: 500, headers: NO_STORE },
    );
  }
}

export async function POST(req: Request) {
  const auth = await requireSession();
  if ('error' in auth) return auth.error;
  const body = (await req.json().catch(() => null)) as {
    scope?: DeskScope;
    action?: 'append' | 'upsert' | 'toggle_match';
    item?: Record<string, unknown>;
    id?: string;
    matched?: boolean;
  } | null;
  const scope = body?.scope;
  if (!scope || !VALID_SCOPES.has(scope)) {
    return NextResponse.json({ error: 'Invalid desk scope' }, { status: 400, headers: NO_STORE });
  }
  if (!canAccessScope(scope, auth.user)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403, headers: NO_STORE });
  }

  try {
    const result = await withSharedLock(`desk_${scope}`, async () => {
      if (scope === 'accounts_bank_reconcile') {
        const invoiceId = String(body.id || '').trim().slice(0, 100);
        if (!invoiceId) throw new Error('BAD_REQUEST: Invoice id is required');
        const current = await readSetting<Record<string, boolean>>(SETTING_KEY(scope), {});
        const nextVal = typeof body.matched === 'boolean' ? body.matched : !current[invoiceId];
        const next = { ...current, [invoiceId]: nextVal };
        if (!nextVal) delete next[invoiceId];
        await writeSetting(SETTING_KEY(scope), next, auth.user.id);
        noteDataChange('app_settings', SETTING_KEY(scope));
        return { matched: next };
      }

      const rawItem = body.item;
      if (!rawItem || typeof rawItem !== 'object' || Array.isArray(rawItem)) {
        throw new Error('BAD_REQUEST: item payload is required');
      }
      if (JSON.stringify(rawItem).length > 64_000) {
        throw new Error('BAD_REQUEST: item payload exceeds 64 KB limit');
      }
      const itemId = String(rawItem.id || `${scope}-${Date.now()}`).slice(0, 100);
      const current = await readSetting<Array<Record<string, unknown>>>(SETTING_KEY(scope), []);
      const idx = current.findIndex((x) => String(x.id) === itemId);
      const nowIso = new Date().toISOString();
      let stamped: Record<string, unknown>;
      let next: Array<Record<string, unknown>>;
      if (idx >= 0) {
        const existing = current[idx] ?? {};
        const existingOwner = String(existing.createdByUserId || existing.staffId || '');
        if (!seesAllEntries(scope, auth.user) && (!existingOwner || existingOwner !== auth.user.id)) {
          throw new Error('FORBIDDEN: You can only update your own entry');
        }
        stamped = {
          ...existing,
          ...rawItem,
          id: itemId,
          createdByUserId: String(existing.createdByUserId || existing.staffId || auth.user.id),
          createdByName: String(existing.createdByName || auth.user.name),
          updatedByUserId: auth.user.id,
          updatedAt: nowIso,
        };
        if (existing.staffId !== undefined && !seesAllEntries(scope, auth.user)) {
          stamped.staffId = existing.staffId;
        }
        next = current.map((x, i) => (i === idx ? stamped : x));
      } else {
        stamped = {
          ...rawItem,
          id: itemId,
          createdByUserId: auth.user.id,
          createdByName: auth.user.name,
          ...(scope === 'daily_plan_reports' ? { staffId: auth.user.id } : {}),
          updatedAt: nowIso,
        };
        next = [stamped, ...current].slice(0, 500);
      }
      await writeSetting(SETTING_KEY(scope), next, auth.user.id);
      noteDataChange('app_settings', SETTING_KEY(scope));
      const full = seesAllEntries(scope, auth.user);
      const visible = full
        ? next
        : next.filter((item) => {
            const ownerId = String(item.createdByUserId || item.staffId || '');
            return !ownerId || ownerId === auth.user.id;
          });
      return { item: stamped, items: visible };
    });

    await logAudit(auth.user, 'app_settings', SETTING_KEY(scope), 'OFFICE_DESK_STATE_SAVED', {
      scope,
      action: body.action || 'upsert',
    }).catch(() => {});

    return NextResponse.json({ ok: true, ...result }, { headers: NO_STORE });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Save failed';
    const status = msg.startsWith('BAD_REQUEST:') ? 400 : msg.startsWith('FORBIDDEN:') ? 403 : 500;
    return NextResponse.json({ error: msg.replace(/^[A-Z_]+:\s*/, '') }, { status, headers: NO_STORE });
  }
}
