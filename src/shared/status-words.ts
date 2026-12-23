// Words shown to people for values that are stored in another form.
const STATUS_WORDS: Record<string, string> = {
  'Case Logged In': 'Case opened',
}
export const statusWord = (s: unknown): string => STATUS_WORDS[String(s ?? '')] ?? String(s ?? '')

export const ROLE_WORDS: Record<string, string> = {
  OWNER: 'Co-Owner',
  OFFICE_ADMIN: 'Office Administrator',
  TEAM_MANAGER: 'Sales Team Manager',
  OPERATIONS_MANAGER: 'Operations Manager',
  HR_MANAGER: 'HR & Licensing Manager',
  IT_MARKETING: 'Marketing & IT Lead',
  ADVISOR: 'Mortgage Advisor',
}
export const roleWord = (r: unknown): string => ROLE_WORDS[String(r ?? '')] ?? String(r ?? '')
