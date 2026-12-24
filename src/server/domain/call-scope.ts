// Whose calls a person may see. The Owners, HR and the office admin see every number, uploaded sheets included.
// Everyone else sees the numbers given to them and, when they lead a team, those given to the people in it. A manager
// is no exception: a number nobody has yet, or one given to another team, is not shown to them anywhere.
// Leading comes from the chart of positions; being a member of a team shows nothing of the others in it.
import type { SessionUser } from '../auth'
import { userHasRbacPermission } from '../lib/rbac-enforce'
import { roleSeesTeamDay, visibleStaff } from '../routes/staff-day'
import { ledUserIds } from './teams'

export interface CallScope {
  /** Sees every number. */
  all: boolean
  /** WHERE for cold_calls, with column names that work with and without an alias. */
  where(alias?: string): { sql: string; args: number[] }
  /** The same rule for one row that was already read. */
  sees(row: Record<string, any>): boolean
  /** Whether the numbers given to this person, and how many there are, may be shown. */
  seesPerson(userId: number): boolean
}

const id = (v: unknown): number | null => (v == null ? null : Number(v))

export function callScope(user: SessionUser): CallScope {
  const me = Number(user.id)
  if (user.party_id) return { all: false, where: () => ({ sql: '1=0', args: [] }), sees: () => false, seesPerson: () => false }
  if (userHasRbacPermission(user, 'crm.calling_lists_manage')) return { all: true, where: () => ({ sql: '1=1', args: [] }), sees: () => true, seesPerson: () => true }

  const led = ledUserIds(me)
  if (!led.size && !roleSeesTeamDay(user)) {
    // Works on their own numbers: the ones given to them and the ones they added.
    return {
      all: false,
      where: (alias = '') => {
        const c = alias && `${alias}.`
        return { sql: `(${c}assigned_to = ? OR ${c}owner_id = ? OR ${c}created_by = ?)`, args: [me, me, me] }
      },
      sees: r => [r.assigned_to, r.owner_id, r.created_by].some(v => id(v) === me),
      seesPerson: userId => Number(userId) === me,
    }
  }

  // visibleStaff leaves out a leader's own manager who is a member of a group they lead.
  const people = new Set([me, ...(led.size ? visibleStaff(user).map(p => Number(p.id)).filter(p => led.has(p)) : [])])
  const ids = [...people]
  return {
    all: false,
    where: (alias = '') => {
      const c = alias && `${alias}.`
      const holder = `COALESCE(${c}assigned_to, ${c}owner_id)`
      // A number they typed in themselves stays with them until somebody else has it; a row of an uploaded sheet never does.
      return { sql: `(${holder} IN (${ids.map(() => '?').join(',')}) OR (${holder} IS NULL AND ${c}list_id IS NULL AND ${c}created_by = ?))`, args: [...ids, me] }
    },
    sees: r => {
      const holder = id(r.assigned_to) ?? id(r.owner_id)
      return holder === null ? r.list_id == null && id(r.created_by) === me : people.has(holder)
    },
    seesPerson: userId => people.has(Number(userId)),
  }
}
