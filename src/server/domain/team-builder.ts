// Making a team in one go: choose the leader and the people under them. The organisation chart behind it (positions,
// who reports to whom) is written here, so nobody has to edit positions one by one.
import { createRecord, getDef, patchRecord, type Ctx } from '../engine'
import { loadUser } from '../auth'
import { q, tx } from '../db'
import { notify } from '../notify'
import { bad, notFound } from '../util'
import { activePositions, allTeams, type PositionNode, type TeamInfo } from './teams'
import { isOwnerBwUser, resolveBwRole, type BwRole } from '../../shared/bw-staff-access'

export const TEAM_EDITOR_ROLES: ReadonlySet<BwRole> = new Set<BwRole>(['OWNER', 'OFFICE_ADMIN', 'HR_MANAGER'])

export interface TeamPerson {
  id: number
  name: string
  designation: string
  isOwner: boolean
  /** The team this person is in now, and the team they lead now, by the leading position's id. */
  inTeam: string | null
  leadsTeam: string | null
}

export function teamPeople(teams: TeamInfo[] = allTeams()): TeamPerson[] {
  const inTeam = new Map<string, string>()
  const leads = new Map<string, string>()
  for (const t of teams) {
    if (t.leader.userId) leads.set(t.leader.userId, t.id)
    for (const m of t.members) if (m.userId && m.depth === 1) inTeam.set(m.userId, t.id)
  }
  return q
    .all<{ id: number; name: string; designation: string | null }>(
      `SELECT id, name, designation FROM users WHERE deleted_at IS NULL AND active = 1 AND party_id IS NULL ORDER BY name`,
    )
    .map(r => {
      const u = loadUser(Number(r.id))
      return {
        id: Number(r.id), name: String(r.name || 'Staff'), designation: String(r.designation || ''), isOwner: !!u && (u.isOwner || isOwnerBwUser(u)),
        inTeam: inTeam.get(String(r.id)) ?? null, leadsTeam: leads.get(String(r.id)) ?? null,
      }
    })
}

const names = (ids: Iterable<number>) => {
  const list = [...ids]
  if (!list.length) return []
  return q.all<{ name: string }>(`SELECT name FROM users WHERE id IN (${list.map(() => '?').join(',')}) ORDER BY name`, ...list).map(r => r.name)
}

/** The person's position; the first in the chart when they hold several. Made for them when they have none. */
function positionOf(userId: number, reportsTo: number | null, fallbackTitle: string, ctx: Ctx): PositionNode {
  const held = activePositions().find(p => p.holderId === userId)
  if (held) return held
  const u = q.get<{ name: string; designation: string | null; department_id?: number | null }>(`SELECT * FROM users WHERE id = ?`, userId)!
  let n = Number(q.val<number>(`SELECT COALESCE(MAX(id), 0) FROM positions`) ?? 0) + 1
  while (q.val(`SELECT id FROM positions WHERE code = ?`, `POS-${String(n).padStart(3, '0')}`)) n++
  const rec = createRecord(
    getDef('positions'),
    { code: `POS-${String(n).padStart(3, '0')}`, title: String(u.designation || '').trim() || fallbackTitle, reports_to_id: reportsTo, department_id: u.department_id ?? null, holder_user_id: userId, active: true },
    { ...ctx, system: true },
  )
  return { id: Number(rec.id), code: String(rec.code), title: String(rec.title), teamName: '', reportsTo, holderId: userId }
}

const employeeOf = (userId: number) => Number(q.val<number>(`SELECT id FROM employees WHERE user_id = ? AND deleted_at IS NULL ORDER BY id LIMIT 1`, userId) ?? 0)

/** The staff record's line manager follows the team, so leave and task rules agree with the chart. */
function setLineManager(userId: number, leaderId: number | null, ctx: Ctx) {
  const emp = employeeOf(userId)
  if (!emp) return
  const boss = leaderId ? employeeOf(leaderId) || null : null
  const now = q.val<number | null>(`SELECT manager_id FROM employees WHERE id = ?`, emp) ?? null
  if (Number(now ?? 0) !== Number(boss ?? 0)) patchRecord(getDef('employees'), emp, { manager_id: boss }, ctx)
}

export function saveTeam(input: { id?: number | null; name: string; leaderId: number; memberIds: number[] }, ctx: Ctx): TeamInfo {
  const people = new Map(teamPeople().map(p => [p.id, p]))
  const leader = people.get(input.leaderId)
  if (!leader) throw bad('Choose a leader from the staff list')
  const memberIds = [...new Set(input.memberIds.map(Number))].filter(id => id !== input.leaderId)
  if (!memberIds.length) throw bad('Choose at least one person for the team')
  for (const id of memberIds) {
    const p = people.get(id)
    if (!p) throw bad('One of the people chosen is no longer on the staff list')
    if (p.isOwner) throw bad(`${p.name} is an Owner and cannot be placed under a team leader`)
  }

  const before = input.id ? allTeams().find(t => Number(t.id) === Number(input.id)) : undefined
  if (input.id && !before) throw notFound('That team no longer exists')
  const beforeMembers = new Set((before?.members ?? []).filter(m => m.depth === 1 && m.userId).map(m => Number(m.userId)))
  if (leader.leadsTeam && leader.leadsTeam !== String(input.id ?? '')) {
    const other = allTeams().find(t => t.id === leader.leadsTeam)
    throw bad(`${leader.name} already leads ${other?.name ?? 'a team'}. Open that team to change its people.`)
  }

  const leadId = tx(() => {
    const def = getDef('positions')
    let lead: PositionNode
    if (before) {
      lead = activePositions().find(p => p.id === Number(before.id))!
      if (lead.holderId !== input.leaderId) {
        // The new leader takes the leading position; the old leader takes the place the new one leaves.
        const vacated = activePositions().find(p => p.holderId === input.leaderId)
        if (vacated) patchRecord(def, vacated.id, { holder_user_id: lead.holderId }, ctx)
        patchRecord(def, lead.id, { holder_user_id: input.leaderId }, ctx)
      }
    } else {
      lead = positionOf(input.leaderId, null, 'Team Leader', ctx)
    }
    if (lead.teamName !== input.name) patchRecord(def, lead.id, { team_name: input.name }, ctx)

    const chart = new Map(activePositions().map(p => [p.id, p]))
    const above = new Set<number>()
    for (let up = chart.get(lead.id)?.reportsTo ?? null; up && !above.has(up); up = chart.get(up)?.reportsTo ?? null) above.add(up)

    const kept = new Set<number>()
    for (const id of memberIds) {
      const p = positionOf(id, lead.id, 'Mortgage Advisor', ctx)
      if (above.has(p.id)) throw bad(`${people.get(id)!.name} is above ${leader.name} in the office, so they cannot be placed under them`)
      if (p.id === lead.id) continue
      kept.add(p.id)
      if (p.reportsTo !== lead.id) patchRecord(def, p.id, { reports_to_id: lead.id }, ctx)
      setLineManager(id, input.leaderId, ctx)
    }
    // Anyone taken off the team reports to whoever the leader reports to. Vacant places stay in the team.
    const up = chart.get(lead.id)?.reportsTo ?? null
    for (const p of activePositions()) {
      if (p.reportsTo !== lead.id || kept.has(p.id) || !p.holderId || !people.has(p.holderId)) continue
      patchRecord(def, p.id, { reports_to_id: up }, ctx)
      setLineManager(p.holderId, up ? (chart.get(up)?.holderId ?? null) : null, ctx)
    }
    return lead.id
  })

  const actor = Number(ctx.user?.id ?? 0)
  const joined = memberIds.filter(id => !beforeMembers.has(id))
  if (input.leaderId !== actor && (joined.length || Number(before?.leader.userId) !== input.leaderId)) {
    notify(input.leaderId, `You lead ${input.name}`, `Your people: ${names(memberIds).join(', ')}. Open My Team to see their day, calls, follow-ups and plans.`, '/my-team', 'task')
  }
  for (const id of joined) if (id !== actor) notify(id, `You are now in ${input.name}`, `Your team leader is ${leader.name}.`, '/my-team', 'info')
  return allTeams().find(t => Number(t.id) === leadId)!
}

/** Ends a team: its people report to whoever its leader reports to. Nobody loses their job title or access. */
export function endTeam(id: number, ctx: Ctx): void {
  const team = allTeams().find(t => Number(t.id) === id)
  if (!team) throw notFound('That team no longer exists')
  tx(() => {
    const def = getDef('positions')
    const all = activePositions()
    const lead = all.find(p => p.id === id)!
    const upHolder = lead.reportsTo ? (all.find(p => p.id === lead.reportsTo)?.holderId ?? null) : null
    for (const p of all.filter(x => x.reportsTo === id)) {
      patchRecord(def, p.id, { reports_to_id: lead.reportsTo }, ctx)
      if (p.holderId) setLineManager(p.holderId, upHolder, ctx)
    }
    if (lead.teamName) patchRecord(def, id, { team_name: '' }, ctx)
  })
}

export const roleMayEditTeams = (user: Parameters<typeof resolveBwRole>[0]): boolean => {
  const role = isOwnerBwUser(user) ? 'OWNER' : resolveBwRole(user)
  return !!role && TEAM_EDITOR_ROLES.has(role)
}
