/** A manager's report to the Owners about one member of staff, built from their activity record. */
export const REPORT_CONCERNS = [
  'Attendance and lateness',
  'Work not recorded',
  'Planned work not done',
  'Follow-ups not done',
  'Conduct',
  'Client complaint',
  'Good work',
  'Other',
] as const
export type ReportConcern = (typeof REPORT_CONCERNS)[number]

export const REPORT_DECISIONS = {
  'No action': 'Closes the report. Nothing is sent to the person.',
  'Speak to the person': 'Gives the manager who reported it a task to speak to them.',
  'Written warning': 'Issues a warning letter to the person, kept in Warnings & Notices. They are asked to read and accept it.',
  'Ask for more information': 'Sends the report back to the manager with your question.',
  'Say well done': 'Sends the person a message of thanks from you.',
} as const
export type ReportDecision = keyof typeof REPORT_DECISIONS

export type ReportStatus = 'Sent to Owners' | 'More information asked' | 'Action taken' | 'Closed'
