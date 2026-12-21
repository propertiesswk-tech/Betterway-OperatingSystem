// Who may change the organisation chart, and what a position may hold. The HR module alone is not enough:
// advisors have HR "create" for their own leave and reports, so positions are limited to Owners, Office Admin and HR.
import { q } from '../db'
import { registerEntityHooks, type Ctx } from '../engine'
import { bad, forbidden } from '../util'
import { isOwnerBwUser, resolveBwRole } from '../../shared/bw-staff-access'

const EDITORS = new Set(['OWNER', 'OFFICE_ADMIN', 'HR_MANAGER'])

function assertChartEditor(ctx: Ctx): void {
  if (ctx.system) return
  const u = ctx.user
  if (!u) throw forbidden('Sign in first')
  const role = u.isOwner || isOwnerBwUser(u) ? 'OWNER' : resolveBwRole(u)
  if (!role || !EDITORS.has(role)) throw forbidden('Only Owners, Office Admin and HR change positions and teams')
}

export function registerPositionRules(): void {
  registerEntityHooks('positions', {
    beforeSave({ rec, old, ctx }) {
      assertChartEditor(ctx)
      const id = Number(rec.id ?? old?.id ?? 0)
      const reportsTo = Number(rec.reports_to_id ?? 0)
      if (id && reportsTo && reportsTo === id) throw bad('A position cannot report to itself')
      const holder = Number(rec.holder_user_id ?? 0)
      if (holder) {
        const u = q.get<{ party_id: number | null; active: number | null }>(
          `SELECT party_id, active FROM users WHERE id = ? AND deleted_at IS NULL`,
          holder,
        )
        if (!u || u.party_id) throw bad('The holder must be a staff member')
      }
    },
    beforeDelete({ ctx }) {
      assertChartEditor(ctx)
    },
  })
}
