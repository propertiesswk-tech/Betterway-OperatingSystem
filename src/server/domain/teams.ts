// Teams by position. A position reports to another position; a team is a position and every position below it.
// People are only the current holders of positions, so when someone joins, moves or leaves, the team stays as it is
// and whoever holds the position next sees and is seen exactly as their predecessor was.
import { q } from '../db'

export interface PositionNode {
  id: number
  code: string
  title: string
  teamName: string
  reportsTo: number | null
  holderId: number | null
}

export interface TeamMember {
  positionId: string
  positionCode: string
  positionTitle: string
  /** Levels below the team's leading position (1 = reports to it directly). The leader is 0. */
  depth: number
  isLeader: boolean
  userId: string | null
  name: string
  designation: string
}

export interface TeamInfo {
  /** The leading position's id; it identifies the team. */
  id: string
  name: string
  leader: TeamMember
  members: TeamMember[]
  /** The viewer holds the leading position (or one above it). */
  viewerLeads: boolean
  /** The viewer is not in this team but sees it by role (Owners, Office Admin, Operations and HR managers). */
  viewerOversees?: boolean
}

const num = (v: unknown): number | null => {
  const n = Number(v)
  return Number.isInteger(n) && n > 0 ? n : null
}

/** Active positions. A position with no `active` value counts as active. */
export function activePositions(): PositionNode[] {
  return q
    .all<Record<string, unknown>>(
      `SELECT id, code, title, team_name, reports_to_id, holder_user_id FROM positions
       WHERE deleted_at IS NULL AND (active IS NULL OR active <> 0)
       ORDER BY code ASC, id ASC`,
    )
    .map(r => ({
      id: Number(r.id),
      code: String(r.code ?? ''),
      title: String(r.title ?? ''),
      teamName: String(r.team_name ?? '').trim(),
      reportsTo: num(r.reports_to_id),
      holderId: num(r.holder_user_id),
    }))
}

interface Chart {
  byId: Map<number, PositionNode>
  children: Map<number, PositionNode[]>
  /** Active staff (not portal accounts) who may hold a position. */
  people: Map<number, { name: string; designation: string }>
}

function loadChart(): Chart {
  const all = activePositions()
  const byId = new Map(all.map(p => [p.id, p]))
  const children = new Map<number, PositionNode[]>()
  for (const p of all) {
    if (!p.reportsTo || !byId.has(p.reportsTo) || p.reportsTo === p.id) continue
    const list = children.get(p.reportsTo) ?? []
    list.push(p)
    children.set(p.reportsTo, list)
  }
  const holderIds = [...new Set(all.map(p => p.holderId).filter((x): x is number => !!x))]
  const people = new Map<number, { name: string; designation: string }>()
  if (holderIds.length) {
    const rows = q.all<{ id: number; name: string; designation: string | null }>(
      `SELECT id, name, designation FROM users
       WHERE deleted_at IS NULL AND active = 1 AND party_id IS NULL AND id IN (${holderIds.map(() => '?').join(', ')})`,
      ...holderIds,
    )
    for (const r of rows) people.set(Number(r.id), { name: String(r.name || 'Staff'), designation: String(r.designation || '') })
  }
  return { byId, children, people }
}

/** The holder of a position, when that person is active staff. */
function holderOf(chart: Chart, p: PositionNode): number | null {
  return p.holderId && chart.people.has(p.holderId) ? p.holderId : null
}

/** Every position below `rootId`, with its depth, top-down. Stops on a loop in the chart. */
function below(chart: Chart, rootId: number): Array<{ node: PositionNode; depth: number }> {
  const out: Array<{ node: PositionNode; depth: number }> = []
  const seen = new Set<number>([rootId])
  let level = (chart.children.get(rootId) ?? []).map(node => ({ node, depth: 1 }))
  while (level.length) {
    const next: Array<{ node: PositionNode; depth: number }> = []
    for (const item of level) {
      if (seen.has(item.node.id)) continue
      seen.add(item.node.id)
      out.push(item)
      for (const c of chart.children.get(item.node.id) ?? []) next.push({ node: c, depth: item.depth + 1 })
    }
    level = next
  }
  return out
}

/** Every position above `id` in its reporting line, nearest first. Stops on a loop. */
function above(chart: Chart, id: number): PositionNode[] {
  const out: PositionNode[] = []
  const seen = new Set<number>([id])
  let cur = chart.byId.get(id)?.reportsTo ?? null
  while (cur && !seen.has(cur)) {
    seen.add(cur)
    const p = chart.byId.get(cur)
    if (!p) break
    out.push(p)
    cur = p.reportsTo
  }
  return out
}

function heldBy(chart: Chart, userId: number): PositionNode[] {
  return [...chart.byId.values()].filter(p => holderOf(chart, p) === Number(userId))
}

/** People holding a position below any position this user holds: the people they lead. */
export function ledUserIds(userId: number): Set<number> {
  const out = new Set<number>()
  const chart = loadChart()
  for (const p of heldBy(chart, userId)) {
    for (const { node } of below(chart, p.id)) {
      const h = holderOf(chart, node)
      if (h && h !== Number(userId)) out.add(h)
    }
  }
  return out
}

/** People holding a position above any position this user holds: their line managers by position. */
export function positionLineManagerUserIds(userId: number): Set<number> {
  const out = new Set<number>()
  const chart = loadChart()
  for (const p of heldBy(chart, userId)) {
    for (const up of above(chart, p.id)) {
      const h = holderOf(chart, up)
      if (h && h !== Number(userId)) out.add(h)
    }
  }
  return out
}

/** The people below a leading position, each once at their nearest place; somebody can have a place in several teams. */
function roster(chart: Chart, lead: PositionNode): TeamMember[] {
  const seen = new Set<number | null>([holderOf(chart, lead)])
  return below(chart, lead.id)
    .filter(({ node }) => {
      const h = holderOf(chart, node)
      if (!h) return true
      if (seen.has(h)) return false
      seen.add(h)
      return true
    })
    .map(({ node, depth }) => member(chart, node, depth))
}

function member(chart: Chart, p: PositionNode, depth: number): TeamMember {
  const h = holderOf(chart, p)
  const person = h ? chart.people.get(h) : undefined
  return {
    positionId: String(p.id),
    positionCode: p.code,
    positionTitle: p.title,
    depth,
    isLeader: depth === 0,
    userId: h ? String(h) : null,
    name: person?.name ?? 'Vacant',
    designation: person?.designation ?? '',
  }
}

/**
 * The teams this user is part of: the team each of their positions leads, and the team led by the position each
 * of their positions reports to. A position with nobody under it and nobody above it is in no team.
 */
export function teamsForUser(userId: number): TeamInfo[] {
  const chart = loadChart()
  const teams = new Map<number, TeamInfo>()
  const add = (lead: PositionNode, viewerLeads: boolean) => {
    const existing = teams.get(lead.id)
    if (existing) {
      existing.viewerLeads = existing.viewerLeads || viewerLeads
      return
    }
    const members = roster(chart, lead)
    teams.set(lead.id, {
      id: String(lead.id),
      name: lead.teamName || lead.title,
      leader: member(chart, lead, 0),
      members,
      viewerLeads,
    })
  }
  for (const p of heldBy(chart, userId)) {
    if ((chart.children.get(p.id) ?? []).length) add(p, true)
    const parent = p.reportsTo ? chart.byId.get(p.reportsTo) : undefined
    if (parent) add(parent, false)
  }
  // Teams the user leads come first.
  return [...teams.values()].sort((a, b) => Number(b.viewerLeads) - Number(a.viewerLeads) || a.name.localeCompare(b.name))
}

/** Every team in the chart: each active position with positions below it, and each named team still waiting for people. */
export function allTeams(): TeamInfo[] {
  const chart = loadChart()
  return [...chart.byId.values()]
    .filter(p => p.teamName || (chart.children.get(p.id) ?? []).length > 0)
    .map(lead => ({
      id: String(lead.id),
      name: lead.teamName || lead.title,
      leader: member(chart, lead, 0),
      members: roster(chart, lead),
      viewerLeads: false,
    }))
    .sort((a, b) => a.name.localeCompare(b.name))
}
