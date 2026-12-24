// Where the lines of a day's work come from, and how a change in the system is put into words.
// Kept apart from the pages that use it, so all of them can read it whatever loads first.
import { ENTITIES } from '../../shared/entities'
import { safeJson } from '../util'
import { findPipelineStageDef } from '../../shared/mortgage/workflow'

type Row = Record<string, any>

/** Lines the system writes by itself (domain/day-sync.ts). Each of them has its own record elsewhere. */
export const AUTO_SOURCES = ['call', 'activity', 'lead', 'case', 'task', 'visit', 'record'] as const
export type AutoSource = (typeof AUTO_SOURCES)[number]

const AUTO = new Set<string>(AUTO_SOURCES)
export const isAuto = (source: unknown) => AUTO.has(String(source ?? ''))

/** New leads, opened cases and finished tasks have a number of their own next to the day's work, so they are not counted a second time. */
const COUNTED_APART = new Set<string>(['lead', 'case', 'task'])
export const countedApart = (source: unknown) => COUNTED_APART.has(String(source ?? ''))

const quoted = (list: Iterable<string>) => [...list].map(s => `'${s}'`).join(',')
export const COUNTED_APART_SQL = quoted(COUNTED_APART)

/** Lines already counted from their own record: what the person counted or typed is everything else. */
const COUNTED_ELSEWHERE = new Set<string>(['follow-up', ...AUTO_SOURCES])
export const countedElsewhere = (source: unknown) => COUNTED_ELSEWHERE.has(String(source ?? ''))
export const COUNTED_ELSEWHERE_SQL = quoted(COUNTED_ELSEWHERE)

const ACTION_WORDS: Record<string, string> = { create: 'Added', update: 'Changed', patch: 'Changed', delete: 'Deleted', restore: 'Restored', export: 'Exported', print: 'Printed', upload: 'Uploaded', download: 'Downloaded', reveal: 'Opened hidden details of', approve: 'Approved', reject: 'Rejected' }

export function recordLine(r: Row): string {
  const label = (ENTITIES as Row)[r.entity]?.label ?? String(r.entity).replace(/_/g, ' ')
  const word = ACTION_WORDS[String(r.action)] ?? String(r.action).replace(/[_-]/g, ' ').replace(/^./, c => c.toUpperCase())
  return `${word} ${String(label).toLowerCase()}`
}

/** How long a case has been in its stage, and whether that is longer than the stage allows. */
export function waiting(c: Row): { since: string; hours: number; late: boolean } {
  const since = String([...safeJson<Row[]>(c.stage_history_json, [])].reverse().find(h => h.stage === c.pipeline_stage)?.updatedAt || c.created_at || c.updated_at || '')
  const hours = Math.max(0, (Date.now() - Date.parse(since)) / 3_600_000) || 0
  const allowed = findPipelineStageDef(c.pipeline_stage).slaHours
  return { since, hours, late: allowed > 0 && hours > allowed }
}
