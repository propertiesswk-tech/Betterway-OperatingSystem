/**
 * Names for "what changed" in live updates. The server sends these names (never record data) to every open OS page
 * and phone app after a save; each screen refetches with its own login when one of its areas changes.
 * `*` means anything may have changed (an Owner decision can run any kind of change).
 */

/** Record type → the desk area(s) that show it. Every record type is also an area of its own name. */
const ENTITY_AREAS: Record<string, readonly string[]> = {
  tasks: ['tasks'],
  work_items: ['tasks'],
  leads: ['leads'],
  contacts: ['leads'],
  parties: ['leads'],
  activities: ['leads'],
  cold_calls: ['leads'],
  enquiry_threads: ['enquiries'],
  staff_activity_reports: ['team'],
  staff_questions: ['team'],
  case_groups: ['groups'],
  staff_claims: ['finance'],
  lead_assignment_logs: ['leads'],
  mortgage_cases: ['cases'],
  client_mandates: ['cases'],
  bank_consultations: ['cases'],
  bank_submissions: ['cases'],
  case_valuations: ['cases'],
  fol_records: ['cases'],
  developer_nocs: ['cases'],
  dld_mortgage_filings: ['cases'],
  manager_cheques: ['cases'],
  deal_withdrawals: ['cases'],
  mortgage_proposals: ['cases'],
  quotations: ['cases'],
  rate_reset_schedules: ['cases'],
  attendance: ['attendance', 'day'],
  attendance_events: ['attendance', 'day'],
  field_sessions: ['field'],
  daily_reports: ['day'],
  leave_requests: ['hr'],
  hr_documents: ['hr'],
  employees: ['hr', 'users'],
  positions: ['hr', 'team'],
  employee_warnings: ['hr', 'office'],
  payslips: ['hr'],
  wps_batches: ['hr'],
  users: ['users'],
  roles: ['users'],
  departments: ['users'],
  universal_approvals: ['approvals'],
  recycle_bin_requests: ['approvals'],
  invoices: ['finance'],
  bills: ['finance'],
  receipts: ['finance'],
  payments: ['finance'],
  expenses: ['finance'],
  payout_requests: ['finance'],
  bank_transactions: ['finance'],
  agent_commissions: ['finance', 'office'],
  commission_payments: ['finance', 'office'],
  custom_invoices: ['finance', 'office'],
  partner_agencies: ['partners'],
  partner_plans: ['partners'],
  partner_referrals: ['partners'],
  partner_payouts: ['partners', 'finance'],
  attachments: ['files'],
  generated_docs: ['files'],
  esign_requests: ['files'],
  website_offers: ['website'],
  website_banners: ['website'],
  social_campaigns: ['social'],
}

export function areasForEntity(entity: string): string[] {
  return [...new Set([...(ENTITY_AREAS[entity] ?? []), entity])]
}

const ROUTES: [RegExp, string][] = [
  [/^(tasks|home\/tasks|work)(\/|$)/, 'tasks'],
  [/^(follow-ups|intake|crm|crm-vault|pipeline\/leads|cold-calling|calling-lists|external-lines)(\/|$)/, 'leads'],
  [/^(case-logins|pipeline|proposals|mortgage-desk\/valuations|mortgage-desk\/proposal|bank-forms|permanent-ref)(\/|$)/, 'cases'],
  [/^enquiry-desk(\/|$)/, 'enquiries'],
  [/^case-groups(\/|$)/, 'groups'],
  [/^(teams|staff-reports|staff-questions)(\/|$)/, 'team'],
  [/^salaries(\/|$)/, 'hr'],
  [/^expenses(\/|$)/, 'finance'],
  [/^(daily-work|day-plan|day-log|owner-suite\/next-day-plan)(\/|$)/, 'day'],
  [/^(attendance|reception-qr)(\/|$)/, 'attendance'],
  [/^office\/(ui-customisation|letterhead)(\/|$)/, 'settings'],
  [/^(office|home\/notes)(\/|$)/, 'office'],
  [/^(seal-approvals|decisions|owner-suite\/decisions|bw-ops|privacy-fast-track)(\/|$)/, 'approvals'],
  [/^(files|studio|company-vault)(\/|$)/, 'files'],
  [/^(hr|hr-desk|warnings)(\/|$)/, 'hr'],
  [/^(field-gps|field-reports)(\/|$)/, 'field'],
  [/^(finance|commissions)(\/|$)/, 'finance'],
  [/^(partners|partner-portal)(\/|$)/, 'partners'],
  [/^social-media(\/|$)/, 'social'],
  [/^website(\/|$)/, 'website'],
  [/^(layout|settings|admin\/settings)(\/|$)/, 'settings'],
  [/^admin(\/|$)/, 'users'],
]

/** Saves that change nothing other people see: sign-in, chat and calls (their own events), and pure calculations. */
const SILENT =
  /^(auth|notifications|push|chat|inside|calls|pbx|public|portal|live-chat|ai|omni-ai|panel|utilities|integrations|advisor-desk|mortgage-desk|offline-sync|academy|digital-cards)(\/|$)|\/(preview|render|assess|calculate|export|print|reveal)$/

/** Areas a successful write to an API path changes; empty when nobody else needs a refresh. */
export function areasForPath(url: string): string[] {
  const m = /^\/api\/(?:v1\/)?([^?]+)/.exec(url)
  if (!m) return []
  const path = m[1]!
  const entity = /^e\/([a-z0-9_]+)/.exec(path)?.[1]
  if (entity) return areasForEntity(entity)
  const known = ROUTES.find(([re]) => re.test(path))?.[1]
  if (known) return known === 'approvals' && /\/(decide|approve|restore|purge)$/.test(path) ? ['approvals', '*'] : [known]
  if (SILENT.test(path)) return []
  return [path.split('/')[0]!.replace(/-/g, '_')]
}

/** True when a ping naming `changed` areas concerns a screen that shows `wanted` areas. */
export function areasMatch(changed: string, wanted: Iterable<string>): boolean {
  const got = changed.split(',').map((a) => a.trim())
  if (got.includes('*')) return true
  for (const w of wanted) if (w === '*' || got.includes(w)) return true
  return false
}
