// Making a team in one go: choose the leader and the people under them. The organisation chart behind it (positions,
// who reports to whom) is written here, so nobody has to edit positions one by one.
import { createRecord, deleteRecord, getDef, patchRecord, type Ctx } from '../engine'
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
  /** Every team this person is in, and every team they lead, by the leading position's id. */
  inTeams: string[]
  leadsTeams: string[]
  /** The first of each. Phones with an older version of the app read these. */
  inTeam: string | null
  leadsTeam: string | null
}

export function teamPeople(teams: TeamInfo[] = allTeams()): TeamPerson[] {
  const inTeams = new Map<string, string[]>()
  const leads = new Map<string, string[]>()
  const put = (m: Map<string, string[]>, who: string, team: string) => m.set(who, [...(m.get(who) ?? []), team])
  for (const t of teams) {
    if (t.leader.userId) put(leads, t.leader.userId, t.id)
    for (const m of t.members) if (m.userId && m.depth === 1) put(inTeams, m.userId, t.id)
  }
  return q
    .all<{ id: number; name: string; designation: string | null }>(
      `SELECT id, name, designation FROM users WHERE deleted_at IS NULL AND active = 1 AND party_id IS NULL ORDER BY name`,
    )
    .map(r => {
      const u = loadUser(Number(r.id))
      const inside = inTeams.get(String(r.id)) ?? []
      const leading = leads.get(String(r.id)) ?? []
      return {
        id: Number(r.id), name: String(r.name || 'Staff'), designation: String(r.designation || ''), isOwner: !!u && (u.isOwner || isOwnerBwUser(u)),
        inTeams: inside, leadsTeams: leading, inTeam: inside[0] ?? null, leadsTeam: leading[0] ?? null,
      }
    })
}

const names = (ids: Iterable<number>) => {
  const list = [...ids]
  if (!list.length) return []
  return q.all<{ name: string }>(`SELECT name FROM users WHERE id IN (${list.map(() => '?').join(',')}) ORDER BY name`, ...list).map(r => r.name)
}

/**
 * Places in teams. A person has one place in the chart for each team they are in, so they can be in several teams and
 * lead some of them. The place HR gave them is their own (its code, title and duties stay); places made here for one
 * more team have a code that starts with "TEAM-" and go away when the person leaves that team.
 */
const isExtra = (p: PositionNode) => p.code.startsWith('TEAM-')
const heldBy = (userId: number, all = activePositions()) => all.filter(p => p.holderId === userId).sort((a, b) => Number(isExtra(a)) - Number(isExtra(b)))
const leadsAny = (p: PositionNode, all: PositionNode[]) => !!p.teamName || all.some(x => x.reportsTo === p.id)

/** A place of this person that belongs to no team: nobody below it, and above it nobody or only the Owners. */
function freePlace(userId: number): PositionNode | undefined {
  const all = activePositions()
  return heldBy(userId, all).find(p => {
    if (leadsAny(p, all)) return false
    const up = all.find(x => x.id === p.reportsTo)
    const boss = up?.holderId ? loadUser(up.holderId) : null
    return !up || (!up.teamName && (!boss || boss.isOwner || isOwnerBwUser(boss)))
  })
}

function newPlace(userId: number, reportsTo: number | null, fallbackTitle: string, ctx: Ctx): PositionNode {
  const own = heldBy(userId)[0]
  const u = q.get<{ designation: string | null; department_id?: number | null }>(`SELECT * FROM users WHERE id = ?`, userId)!
  const start = own ? 'TEAM-' : 'POS-'
  let n = Number(q.val<number>(`SELECT COALESCE(MAX(id), 0) FROM positions`) ?? 0) + 1
  const code = () => `${start}${String(n).padStart(3, '0')}`
  while (q.val(`SELECT id FROM positions WHERE code = ?`, code())) n++
  const rec = createRecord(
    getDef('positions'),
    { code: code(), title: String(u.designation || '').trim() || own?.title || fallbackTitle, reports_to_id: reportsTo, department_id: u.department_id ?? null, holder_user_id: userId, active: true },
    { ...ctx, system: true },
  )
  return { id: Number(rec.id), code: String(rec.code), title: String(rec.title), teamName: '', reportsTo, holderId: userId }
}

/** Gives a person a place directly under this leading position, beside any other team they are in. */
function putIn(userId: number, leadId: number, ctx: Ctx): void {
  if (heldBy(userId).some(p => p.reportsTo === leadId)) return
  const free = freePlace(userId)
  if (free && free.id !== leadId) patchRecord(getDef('positions'), free.id, { reports_to_id: leadId }, ctx)
  else newPlace(userId, leadId, 'Mortgage Advisor', ctx)
}

/** Takes one place out of the team it is in. An extra place goes away; their own place reports to `up` from now on. */
function takeOut(p: PositionNode, up: number | null, ctx: Ctx): void {
  const all = activePositions()
  const others = heldBy(Number(p.holderId), all).filter(x => x.id !== p.id)
  if (isExtra(p) && !leadsAny(p, all)) deleteRecord(getDef('positions'), p.id, { ...ctx, system: true })
  else patchRecord(getDef('positions'), p.id, { reports_to_id: up && !others.some(x => x.reportsTo === up || x.id === up) ? up : null }, ctx)
}

const employeeOf = (userId: number) => Number(q.val<number>(`SELECT id FROM employees WHERE user_id = ? AND deleted_at IS NULL ORDER BY id LIMIT 1`, userId) ?? 0)

/** The line manager in the staff file is the leader above the person's own place, else above their first other team. */
function followLineManager(userId: number, ctx: Ctx): void {
  const emp = employeeOf(userId)
  if (!emp) return
  const all = activePositions()
  const bossOf = (p: PositionNode) => all.find(x => x.id === p.reportsTo)?.holderId ?? null
  const boss = heldBy(userId, all).map(bossOf).find(id => id && id !== userId) ?? null
  const wanted = boss ? employeeOf(boss) || null : null
  const now = q.val<number | null>(`SELECT manager_id FROM employees WHERE id = ?`, emp) ?? null
  if (Number(now ?? 0) !== Number(wanted ?? 0)) patchRecord(getDef('employees'), emp, { manager_id: wanted }, ctx)
}

/** Another person takes the leading position. Whoever led until now stays in the team, unless they are an Owner. */
function changeLeader(lead: PositionNode, leaderId: number, stays: boolean, ctx: Ctx): void {
  const def = getDef('positions')
  const all = activePositions()
  const inside = heldBy(leaderId, all).find(p => p.reportsTo === lead.id)
  const old = lead.holderId
  patchRecord(def, lead.id, { holder_user_id: leaderId }, ctx)
  // The place the new leader leaves goes to the old leader; with a team of its own below it, it stays with its holder.
  if (inside && !leadsAny(inside, all) && old && stays) return void patchRecord(def, inside.id, { holder_user_id: old }, ctx)
  if (inside) takeOut({ ...inside, holderId: leaderId }, lead.reportsTo, ctx)
  if (old && stays) putIn(old, lead.id, ctx)
}

const directMembers = (t: TeamInfo) => t.members.filter(m => m.depth === 1 && m.userId).map(m => Number(m.userId))
const teamById = (id: number) => allTeams().find(t => Number(t.id) === id)

/** Makes a team, or gives an existing one exactly these people. Other teams of the same people stay as they are. */
export function saveTeam(input: { id?: number | null; name: string; leaderId: number; memberIds: number[]; from?: number }, ctx: Ctx): TeamInfo {
  const people = new Map(teamPeople([]).map(p => [p.id, p]))
  const leader = people.get(input.leaderId)
  if (!leader) throw bad('Choose a leader from the staff list')
  const memberIds = [...new Set(input.memberIds.map(Number))].filter(id => id !== input.leaderId)
  for (const id of memberIds) {
    const p = people.get(id)
    if (!p) throw bad('One of the people chosen is no longer on the staff list')
    if (p.isOwner) throw bad(`${p.name} is an Owner and cannot be placed under a team leader`)
  }
  const before = input.id ? teamById(Number(input.id)) : undefined
  if (input.id && !before) throw notFound('That team no longer exists')
  const beforeMembers = new Set(before ? directMembers(before) : [])

  const leadId = tx(() => {
    const def = getDef('positions')
    const lead = before ? activePositions().find(p => p.id === Number(before.id))! : (freePlace(input.leaderId) ?? newPlace(input.leaderId, null, 'Team Leader', ctx))
    const oldLeader = lead.holderId
    if (oldLeader !== input.leaderId) changeLeader(lead, input.leaderId, !!oldLeader && memberIds.includes(oldLeader), ctx)
    if (lead.teamName !== input.name) patchRecord(def, lead.id, { team_name: input.name }, ctx)
    // Moved here from another team: their place comes along. Somebody who leads people from that place keeps it.
    const moving = (input.from && input.from !== lead.id ? activePositions() : []).filter(p => p.reportsTo === input.from && p.holderId && memberIds.includes(p.holderId) && !beforeMembers.has(p.holderId))
    for (const p of moving) {
      const all = activePositions()
      if (!leadsAny(p, all) && p.id !== lead.id && !all.some(x => x.holderId === p.holderId && x.reportsTo === lead.id)) patchRecord(def, p.id, { reports_to_id: lead.id }, ctx)
      else if (p.id !== lead.id) takeOut(p, null, ctx)
    }
    for (const id of memberIds) putIn(id, lead.id, ctx)
    // Anyone taken off the team reports to whoever the leader reports to. Vacant places stay in the team.
    const changed = new Set([...memberIds, input.leaderId, ...(oldLeader ? [oldLeader] : [])])
    for (const p of activePositions()) {
      if (p.reportsTo !== lead.id || !p.holderId || !people.has(p.holderId) || memberIds.includes(p.holderId)) continue
      takeOut(p, lead.reportsTo, ctx)
      changed.add(p.holderId)
    }
    for (const id of changed) if (people.has(id)) followLineManager(id, ctx)
    return lead.id
  })

  const actor = Number(ctx.user?.id ?? 0)
  const joined = memberIds.filter(id => !beforeMembers.has(id))
  if (input.leaderId !== actor && (joined.length || Number(before?.leader.userId) !== input.leaderId)) {
    notify(input.leaderId, `You lead ${input.name}`, memberIds.length ? `Your people: ${names(memberIds).join(', ')}. Open My Team to see their day, calls, follow-ups and plans.` : 'HR will add your people. You are told when they join.', '/my-team', 'task')
  }
  for (const id of joined) if (id !== actor) notify(id, `You are now in ${input.name}`, `The team leader is ${leader.name}.`, '/my-team', 'info')
  return teamById(leadId)!
}

/**
 * One change to a team that exists: put people in, take people out, another leader or another name. The rest stays.
 * People who join also stay in the teams they are in already; with `from` they leave that one.
 */
export function changeTeam(id: number, c: { add?: number[]; remove?: number[]; from?: number; leaderId?: number; name?: string }, ctx: Ctx): TeamInfo {
  const team = teamById(id)
  if (!team) throw notFound('That team no longer exists')
  const oldLeader = Number(team.leader.userId) || 0
  const leaderId = c.leaderId ?? oldLeader
  if (!leaderId) throw bad(`Choose who leads ${team.name} first`)
  const out = new Set(c.remove ?? [])
  const members = new Set(directMembers(team).filter(m => !out.has(m)))
  for (const m of c.add ?? []) members.add(m)
  // The person who led it until now stays in the team. An Owner is never placed under anyone.
  if (oldLeader && oldLeader !== leaderId && !teamPeople([]).find(p => p.id === oldLeader)?.isOwner) members.add(oldLeader)
  members.delete(leaderId)
  return saveTeam({ id, name: c.name ?? team.name, leaderId, memberIds: [...members], from: c.from }, ctx)
}

/** Ends a team: its people report to whoever its leader reports to. Nobody loses their job title or access. */
export function endTeam(id: number, ctx: Ctx): void {
  const team = teamById(id)
  if (!team) throw notFound('That team no longer exists')
  tx(() => {
    const lead = activePositions().find(p => p.id === id)!
    if (lead.teamName) patchRecord(getDef('positions'), id, { team_name: '' }, ctx)
    const below = activePositions().filter(x => x.reportsTo === id)
    for (const p of below) {
      if (p.holderId) takeOut(p, lead.reportsTo, ctx)
      else patchRecord(getDef('positions'), p.id, { reports_to_id: lead.reportsTo }, ctx)
    }
    // The place made only to lead this team goes with it.
    if (isExtra(lead) && !activePositions().some(x => x.reportsTo === id)) deleteRecord(getDef('positions'), id, { ...ctx, system: true })
    for (const who of new Set([lead.holderId, ...below.map(p => p.holderId)])) if (who) followLineManager(who, ctx)
  })
}

export const roleMayEditTeams = (user: Parameters<typeof resolveBwRole>[0]): boolean => {
  const role = isOwnerBwUser(user) ? 'OWNER' : resolveBwRole(user)
  return !!role && TEAM_EDITOR_ROLES.has(role)
}
