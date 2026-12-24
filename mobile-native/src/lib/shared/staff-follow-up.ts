/**
 * Following up staff: what each person has open now (cases, leads, tasks, calls), and questions to them that stay
 * open until they are answered. Copied to mobile-native/src/lib/shared.
 */
export type WaitState = 'ok' | 'late'

/** What moves a mortgage case on from each stage, in plain words. */
export const NEXT_STEP: Record<string, string> = {
  '01_ENQUIRY': 'Call the client and write down what they need',
  '02_ELIGIBILITY': 'Check the salary, debts and age, and how much they can borrow',
  '03_PICK_BANKS': 'Choose one to three banks and send the comparison',
  '04_COLLECT_PAPERS': 'Collect the missing papers from the client',
  '05_SUBMIT': 'Send the application to the bank and write the bank’s reference',
  '06_PRE_APPROVAL': 'Get the written pre-approval from the bank',
  '07_VALUATION': 'Book the valuation and write the value',
  '08_FOL': 'Get the final offer letter signed',
  '09_DEVELOPER_NOC': 'Get the NOC from the developer or the liability letter',
  '10_DISBURSAL': 'Finish the transfer at the trustee office and the payout',
}

export interface FollowUpPerson {
  id: number
  name: string
  designation: string
  /** "09:02", or empty when not in today. */
  checkIn: string
  dayStatus: string
  cases: number
  casesLate: number
  leads: number
  followUpsOverdue: number
  tasks: number
  tasksOverdue: number
  /** Null: in no team the viewer leads, so their numbers to call are not shown. */
  numbersToCall: number | null
  planToday: number
  planDone: number
  /** The last thing recorded by this person, any kind. */
  lastWorkAt: string | null
  waitingAnswers: number
  /** Everything late added up: the list starts with the person who needs it most. */
  late: number
}

export interface OpenCase {
  id: number
  ref: string
  client: string
  stage: string
  stageLabel: string
  since: string
  days: number
  state: WaitState
  next: string
  part: string
  banks: string[]
  loanAed: number
  canOpen: boolean
}
export interface OpenLead {
  id: number
  ref: string
  client: string
  status: string
  next: string | null
  state: WaitState
  last: string
  lastAt: string | null
  days: number | null
  canOpen: boolean
}
export interface OpenTask {
  id: number
  title: string
  due: string | null
  state: WaitState
  from: string
}
export interface PersonPipeline {
  cases: OpenCase[]
  leads: OpenLead[]
  tasks: OpenTask[]
  /** All open ones; the lists show the most urgent 100. */
  totals: { cases: number; leads: number; tasks: number }
  questions: StaffQuestion[]
  canAsk: boolean
}

export const ASK_ABOUT = ['General', 'Mortgage case', 'Lead', 'Task', 'Attendance', 'Daily work and plan'] as const
export type AskAbout = (typeof ASK_ABOUT)[number]
export type QuestionStatus = 'Waiting' | 'Answered' | 'Closed'

export interface StaffQuestion {
  id: number
  userId: number
  userName: string
  askedById: number
  askedBy: string
  about: AskAbout
  /** The client or task it is about, with its reference. */
  subject: string
  due: string
  status: QuestionStatus
  late: boolean
  messages: Array<{ id: number; authorId: number; author: string; body: string; at: string }>
  canAnswer: boolean
  canClose: boolean
}

/** A first sentence, so asking takes one tap. */
export function askText(about: AskAbout, name: string, subject = ''): string {
  const first = name.trim().split(/\s+/)[0] || name
  if (about === 'Mortgage case') return `Hello ${first}, what is the update on ${subject}? What is missing and when does it move on?`
  if (about === 'Lead') return `Hello ${first}, what did ${subject} say, and when do you call again?`
  if (about === 'Task') return `Hello ${first}, how far are you with “${subject}”?`
  if (about === 'Attendance') return `Hello ${first}, please tell me about your attendance: `
  if (about === 'Daily work and plan') return `Hello ${first}, please write today’s work and the plan for the next working day.`
  return `Hello ${first}, `
}
