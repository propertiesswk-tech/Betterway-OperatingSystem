// Whose calls a person may see. The Owners, HR and the office admin see every number, uploaded sheets included.
// Everyone else sees the numbers given to them and, when they lead a team, those given to the people in it. A manager
// is no exception: a number nobody has yet, or one given to another team, is not shown to them anywhere.
// Leading comes from the chart of positions; being a member of a team shows nothing of the others in it.
import type { SessionUser } from '../auth'
import { phoneKey } from '../../shared/calling-lists'
import { q } from '../db'
import { userHasRbacPermission } from '../lib/rbac-enforce'
import { roleSeesTeamDay, visibleStaff } from '../routes/staff-day'
import { ledUserIds } from './teams'

export interface CallScope {
  /** Sees every number. */
  all: boolean
  /** Sees numbers of other people too. */
  others: boolean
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
  if (user.party_id) return { all: false, others: false, where: () => ({ sql: '1=0', args: [] }), sees: () => false, seesPerson: () => false }
  if (userHasRbacPermission(user, 'crm.calling_lists_manage')) return { all: true, others: true, where: () => ({ sql: '1=1', args: [] }), sees: () => true, seesPerson: () => true }

  const led = ledUserIds(me)
  if (!led.size && !roleSeesTeamDay(user)) {
    // Works on their own numbers: the ones given to them and the ones they added.
    return {
      all: false,
      others: false,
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
    others: ids.length > 1,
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

/** For texts that many people read, such as the daily report: nobody's numbers are named. */
export const NO_CALLS: CallScope = { all: false, others: false, where: () => ({ sql: '1=0', args: [] }), sees: () => false, seesPerson: () => false }

/** The scope to read somebody's day with; none for the person themselves, who sees all of it. */
export const dayScope = (viewer: SessionUser, userId: number, calls = callScope(viewer)): CallScope | undefined => (Number(viewer.id) === Number(userId) ? undefined : calls)

type Row = Record<string, any>
const inChunks = (list: Array<string | number>, read: (part: Array<string | number>, marks: string) => void) => {
  for (let i = 0; i < list.length; i += 500) {
    const part = list.slice(i, i + 500)
    read(part, part.map(() => '?').join(','))
  }
}
const COLUMNS = 'c.assigned_to, c.owner_id, c.created_by, c.list_id'

/**
 * Lines of daily work about numbers of the calling lists that this scope may not see: that a call was made and what came
 * of it stays, whom they called does not. Decided when reading, because teams and numbers change after the line is written.
 */
export function hideCallWork(rows: Row[], calls?: CallScope): Row[] {
  if (!calls || calls.all) return rows
  const auto = rows.filter(r => r.source === 'call')
  if (!auto.length) return rows
  const reportOf = (r: Row) => Number(/^report:(\d+)$/.exec(String(r.source_key))?.[1] ?? 0)
  const phoneOf = (r: Row) => phoneKey(String(r.contact_phone ?? ''))
  const seen = new Set<number>()
  inChunks([...new Set(auto.map(reportOf).filter(Boolean))], (part, marks) => {
    for (const c of q.all<Row>(`SELECT r.id AS report_id, ${COLUMNS} FROM cold_call_reports r JOIN cold_calls c ON c.id = r.cold_call_id WHERE r.id IN (${marks})`, ...part)) if (calls.sees(c)) seen.add(Number(c.report_id))
  })
  const hiddenPhones = new Set<string>()
  inChunks([...new Set(auto.map(phoneOf).filter(Boolean))], (part, marks) => {
    for (const c of q.all<Row>(`SELECT c.phone_key, ${COLUMNS} FROM cold_calls c WHERE c.phone_key IN (${marks})`, ...part)) if (!calls.sees(c)) hiddenPhones.add(String(c.phone_key))
  })
  return rows.map(r => {
    if (r.source !== 'call') return r
    const report = reportOf(r)
    if (report ? seen.has(report) : !hiddenPhones.has(phoneOf(r))) return r
    return { ...r, title: /^Call from/.test(String(r.title)) ? 'Call from a number' : 'Called a number', contact_name: '', contact_phone: '', company: '', case_ref: '', notes: '' }
  })
}

/** The same for what the system planned: call-backs, and the numbers of a list still to call. */
export function hideCallPlans(rows: Row[], calls?: CallScope): Row[] {
  if (!calls || calls.all) return rows
  const numberOf = (r: Row) => Number(/^cold:(\d+):/.exec(String(r.source_key))?.[1] ?? 0)
  const seen = new Set<number>()
  inChunks([...new Set(rows.map(numberOf).filter(Boolean))], (part, marks) => {
    for (const c of q.all<Row>(`SELECT c.id, ${COLUMNS} FROM cold_calls c WHERE c.id IN (${marks})`, ...part)) if (calls.sees(c)) seen.add(Number(c.id))
  })
  const blank = { contact_name: '', contact_phone: '', company: '', case_ref: '', notes: '' }
  return rows.map(r => {
    const number = numberOf(r)
    if (number) return seen.has(number) ? r : { ...r, ...blank, title: 'Call back a number' }
    if (String(r.source_key).startsWith('numbers:') && !calls.seesPerson(Number(r.user_id))) return { ...r, ...blank, title: 'Call the numbers waiting' }
    return r
  })
}
