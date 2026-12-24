// Assign Work: numbers to call, leads and enquiries given to the staff who take them forward. Shared by the OS and the app.
export type WorkKind = 'numbers' | 'leads' | 'enquiries'
/** Nobody has it yet, nobody has worked on it yet, or everything still open. */
export type WorkShow = 'none' | 'fresh' | 'all'

export const WORK_WORDS: Record<WorkKind, { tab: string; one: string; many: string; fresh: string; todo: string }> = {
  numbers: { tab: 'Numbers to call', one: 'a number to call', many: 'numbers to call', fresh: 'Not called yet', todo: 'Call each one and report back on it.' },
  leads: { tab: 'Leads', one: 'a lead', many: 'leads', fresh: 'Not contacted yet', todo: 'Call and take it forward.' },
  enquiries: { tab: 'Enquiries', one: 'an enquiry', many: 'enquiries', fresh: 'Waiting for an answer', todo: 'Answer and take it forward.' },
}

export interface GivePerson {
  id: number
  name: string
  job: string
  department: string
}
/** A person with what they already have. */
export interface WorkPerson extends GivePerson {
  /** Null: in no team the viewer leads, so their numbers to call are not shown. */
  numbers: number | null
  leads: number
  late: number
  enquiries: number
}
export interface WorkRow {
  id: number
  name: string
  phone: string
  detail: string
  status: string
  /** Not worked on yet. */
  fresh: boolean
  /** Who has it; empty when nobody does. */
  person: string
  at: string
  /** From a list that must first be confirmed as checked against the Do Not Call Registry. */
  dncr: boolean
}
export interface WorkPage {
  rows: WorkRow[]
  total: number
  page: number
  pages: number
  /** How many nobody has, by kind. */
  nobody: Record<WorkKind, number>
  people: WorkPerson[]
  me: number
  /** This person gives work to every department, not only to their own people. */
  all: boolean
}
export interface GiveResult {
  changed: number
  given: Array<{ id: number; name: string; count: number }>
  left: number
}

/** People by department, the viewer first, for a list to choose from. */
export function byDepartment<P extends GivePerson>(people: readonly P[], me: number): Array<{ department: string; people: P[] }> {
  const out: Array<{ department: string; people: P[] }> = []
  const self = people.find(p => p.id === me)
  if (self) out.push({ department: 'Me', people: [self] })
  for (const p of people) {
    if (p.id === me) continue
    const name = p.department || 'Other staff'
    const group = out.find(g => g.department === name && g.department !== 'Me')
    if (group) group.people.push(p)
    else out.push({ department: name, people: [p] })
  }
  const rank = (g: { department: string }) => (g.department === 'Me' ? 0 : g.department === 'Other staff' ? 2 : 1)
  return out.sort((a, b) => rank(a) - rank(b) || a.department.localeCompare(b.department))
}
