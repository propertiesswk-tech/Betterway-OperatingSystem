import { pushNotification } from '@/lib/notifications/notify-push';
import { NextResponse } from 'next/server';
import { requireSession } from '@/lib/auth/session';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { logAudit } from '@/lib/auth/approvals';
import {
  TASK_FOLLOWUP_CHANNELS,
  TASK_FOLLOWUP_OUTCOMES,
  TASK_FOLLOWUP_STAGES,
  type AttachmentItem,
  type TaskFollowUpChannel,
  type TaskFollowUpOutcome,
  type TaskFollowUpStage,
} from '@/lib/workspace/attachments-types';
import { appendTaskFollowUp, getTaskMeta, listScopeAttachments } from '@/lib/workspace/task-followups-server';
import { clampString, ISO_DATE_RE } from '@/lib/security/guards';

import { canAccessTask } from '@/lib/tasks/unified';

function canManageTask(user: { id: string; role: string }, task: { assigned_to: string; created_by: string }): boolean {
  return canAccessTask(user as Parameters<typeof canAccessTask>[0], task);
}

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const auth = await requireSession();
  if ('error' in auth) return auth.error;

  const { id } = await ctx.params;
  const db = await getSupabaseAdmin();
  const { data: task } = await db.from('tasks').select('*').eq('id', id).maybeSingle();
  if (!task) return NextResponse.json({ error: 'Task not found' }, { status: 404 });
  if (!canManageTask(auth.user, task)) {
    return NextResponse.json({ error: 'FORBIDDEN: You do not have access to this task.' }, { status: 403 });
  }

  const meta = await getTaskMeta(db, id, task.status, auth.user);
  return NextResponse.json({ task, meta });
}

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const auth = await requireSession();
  if ('error' in auth) return auth.error;

  const { id } = await ctx.params;
  const db = await getSupabaseAdmin();
  const { data: task } = await db.from('tasks').select('*').eq('id', id).maybeSingle();
  if (!task) return NextResponse.json({ error: 'Task not found' }, { status: 404 });
  if (!canManageTask(auth.user, task)) {
    return NextResponse.json({ error: 'FORBIDDEN: You do not have permission to follow up on this task.' }, { status: 403 });
  }

  try {
    const body = (await req.json()) as {
      channel?: TaskFollowUpChannel;
      outcome?: TaskFollowUpOutcome;
      note?: string;
      nextFollowUpDate?: string | null;
      nextFollowUpTime?: string | null;
      nextStage?: TaskFollowUpStage;
      attachments?: Array<{ id?: string }>;
      contactName?: string;
      contactPhone?: string;
      bankName?: string;
      syncDueDate?: boolean;
    };

    const note = clampString(body.note, 2000);
    if (!note) {
      return NextResponse.json({ error: 'Please write a short follow-up note first.' }, { status: 400 });
    }

    const channel: TaskFollowUpChannel =
      body.channel && TASK_FOLLOWUP_CHANNELS.includes(body.channel) ? body.channel : 'SIP Call';
    const outcome: TaskFollowUpOutcome =
      body.outcome && TASK_FOLLOWUP_OUTCOMES.includes(body.outcome)
        ? body.outcome
        : 'Reached — Moving Forward';
    const nextStage: TaskFollowUpStage =
      body.nextStage && TASK_FOLLOWUP_STAGES.includes(body.nextStage) ? body.nextStage : 'In Progress';

    // CRITICAL SECURITY FIX: Never trust client-supplied storagePath/dataUrl/downloadUrl.
    // Only link attachments that already exist server-side for this exact task scope & id.
    let verifiedAttachments: AttachmentItem[] = [];
    if (Array.isArray(body.attachments) && body.attachments.length > 0) {
      const requestedIds = new Set(
        body.attachments
          .slice(0, 10)
          .map((a) => (a && typeof a.id === 'string' ? a.id.trim() : ''))
          .filter(Boolean),
      );
      if (requestedIds.size > 0) {
        const storedTaskAttachments = await listScopeAttachments(db, 'task', id);
        verifiedAttachments = storedTaskAttachments.filter((a) => requestedIds.has(a.id));
      }
    }

    const safeNextDate = body.nextFollowUpDate && ISO_DATE_RE.test(body.nextFollowUpDate) ? body.nextFollowUpDate : null;
    const safeNextTime = body.nextFollowUpTime && /^\d{2}:\d{2}$/.test(body.nextFollowUpTime) ? body.nextFollowUpTime : null;

    const { meta, entry, deduplicated } = await appendTaskFollowUp(db, id, auth.user, {
      channel,
      outcome,
      note,
      nextFollowUpDate: safeNextDate,
      nextFollowUpTime: safeNextTime,
      nextStage,
      attachments: verifiedAttachments,
      contactName: body.contactName !== undefined ? clampString(body.contactName, 120) : undefined,
      contactPhone: body.contactPhone !== undefined ? clampString(body.contactPhone, 40) : undefined,
      bankName: body.bankName !== undefined ? clampString(body.bankName, 120) : undefined,
    });

    const nextStatus = nextStage === 'Done' ? 'Done' : nextStage === 'New' ? 'Todo' : 'In Progress';
    const taskPatch: Record<string, unknown> = {
      status: nextStatus,
      completed_at: nextStatus === 'Done' ? new Date().toISOString() : null,
    };
    if (body.syncDueDate && safeNextDate) {
      taskPatch.due_date = safeNextDate;
    }

    const { data: updatedTask } = await db
      .from('tasks')
      .update(taskPatch)
      .eq('id', id)
      .select('*')
      .single();

    if (nextStage === 'Escalated' && !deduplicated) {
      const { data: owners } = await db.from('users').select('id').eq('role', 'OWNER').eq('active', true);
      const notifs = (owners ?? [])
        .filter((o) => o.id !== auth.user.id)
        .map((o) => ({
          recipient_user_id: o.id,
          severity: 'warning',
          title: `Task Escalated: ${task.title}`,
          body: `${auth.user.name} (${channel}): ${note}`,
          href: '/os/place',
        }));
      if (notifs.length > 0) {
        await db.from('notifications').insert(notifs);
        await pushNotification(notifs.map((n) => n.recipient_user_id), {
          title: `Task escalated: ${task.title}`,
          body: `${auth.user.name} (${channel}): ${note}`,
          href: '/os/place',
          severity: 'warning',
        });
      }
    }

    await logAudit(auth.user, 'tasks', id, 'TASK_FOLLOWUP_LOGGED', {
      channel,
      outcome,
      nextStage,
      nextFollowUpDate: meta.nextFollowUpDate,
      attachments: entry.attachments.length,
    });

    return NextResponse.json({ ok: true, task: updatedTask ?? task, meta, entry }, { status: 201 });
  } catch (err: unknown) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Follow-up save failed' },
      { status: 400 },
    );
  }
}
