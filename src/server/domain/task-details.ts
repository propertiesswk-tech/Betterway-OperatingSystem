// What a task is about, in words: the client, lead or case it belongs to, who gave it and the last thing written in it.
// For the lists of the two people of a task, and for the line it leaves in the day's work when it is finished.
import { q } from '../db'
import { safeJson } from '../util'

type Row = Record<string, any>

export interface TaskDetails {
  client: string
  /** Only for a lead the person who does the task looks after. */
  phone: string
  ref: string
  givenBy: string
  lastNote: string
}

const text = (v: unknown, max = 140) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max)

export function taskDetails(tasks: Row[]): Map<number, TaskDetails> {
  const out = new Map<number, TaskDetails>()
  if (!tasks.length) return out
  const read = (sql: (marks: string) => string, ids: unknown[]) => {
    const all: Row[] = []
    const list = [...new Set(ids.map(Number).filter(Boolean))]
    for (let i = 0; i < list.length; i += 500) {
      const part = list.slice(i, i + 500)
      all.push(...q.all<Row>(sql(part.map(() => '?').join(',')), ...part))
    }
    return new Map(all.map(r => [Number(r.id), r]))
  }
  const linked = (entity: string) => tasks.filter(t => t.link_entity === entity).map(t => t.link_id)
  const leads = read(m => `SELECT id, company, contact_name, phone, permanent_ref, lead_no, owner_id FROM leads WHERE id IN (${m})`, linked('leads'))
  const cases = read(m => `SELECT id, client_name, permanent_ref, case_no FROM mortgage_cases WHERE id IN (${m})`, linked('mortgage_cases'))
  const files = read(m => `SELECT id, main_applicant_json, permanent_ref, ref_id FROM case_logins WHERE id IN (${m})`, linked('case_logins'))
  const clients = read(m => `SELECT id, name FROM parties WHERE id IN (${m})`, linked('parties'))
  const people = read(m => `SELECT id, name FROM users WHERE id IN (${m})`, tasks.map(t => t.created_by))
  const notes = read(m => `SELECT task_id AS id, note FROM task_followups WHERE id IN (SELECT MAX(id) FROM task_followups WHERE task_id IN (${m}) GROUP BY task_id)`, tasks.map(t => t.id))
  for (const t of tasks) {
    const id = Number(t.link_id)
    const d: TaskDetails = { client: '', phone: '', ref: '', givenBy: '', lastNote: text(notes.get(Number(t.id))?.note, 400) }
    if (t.created_by && Number(t.created_by) !== Number(t.assignee_id)) d.givenBy = text(people.get(Number(t.created_by))?.name)
    if (t.link_entity === 'leads') {
      const l = leads.get(id)
      if (l) Object.assign(d, { client: text(l.company || l.contact_name), ref: text(l.permanent_ref || l.lead_no, 60), phone: Number(l.owner_id) === Number(t.assignee_id) ? text(l.phone, 40) : '' })
    } else if (t.link_entity === 'mortgage_cases') {
      const c = cases.get(id)
      if (c) Object.assign(d, { client: text(c.client_name), ref: text(c.permanent_ref || c.case_no, 60) })
    } else if (t.link_entity === 'case_logins') {
      const f = files.get(id)
      if (f) Object.assign(d, { client: text(safeJson<Row>(f.main_applicant_json, {}).fullName), ref: text(f.permanent_ref || f.ref_id, 60) })
    } else if (t.link_entity === 'parties') d.client = text(clients.get(id)?.name)
    else d.client = text(t.link_label)
    out.set(Number(t.id), d)
  }
  return out
}
