/**
 * A group for one mortgage case (or one topic): its people, their updates, and follow-ups with a name and a day.
 * Copied to mobile-native/src/lib/shared.
 */
export interface GroupCase {
  ref: string
  client: string
  stageLabel: string
  /** Full days in this stage, when known, and whether that is longer than the stage allows. */
  days: number | null
  late: boolean
  next: string
  banks: string[]
  /** Where the viewer opens the case; null for people who may not open the client file. */
  webPath: string | null
  appPath: string | null
}

export interface GroupPerson {
  id: number
  name: string
  designation: string
  leader: boolean
  /** Whether the viewer may give this person a follow-up. */
  canGive: boolean
}

export interface GroupUpdate {
  id: number
  /** `update` is written by a person; `event` is written by the system, for example when the case moves on. */
  kind: 'update' | 'event'
  authorId: number | null
  author: string
  body: string
  at: string
}

export interface GroupFollowUp {
  id: number
  title: string
  toId: number
  to: string
  by: string
  due: string | null
  done: boolean
  late: boolean
  canChange: boolean
}

export interface CaseGroupRow {
  id: number
  title: string
  open: boolean
  case: GroupCase | null
  leader: string
  people: number
  followUps: number
  late: number
  /** Updates the viewer has not read yet. */
  unread: number
  last: string
  lastAt: string
  /** The viewer is one of its people (Owners, HR and the Office Admin see every group). */
  mine: boolean
}

export interface CaseGroup extends Omit<CaseGroupRow, 'people'> {
  people: GroupPerson[]
  updates: GroupUpdate[]
  followUpList: GroupFollowUp[]
  canManage: boolean
}

/** A case somebody can start a group for. */
export interface CaseChoice {
  ref: string
  client: string
  stageLabel: string
  /** The people who already work on it: they are chosen first. */
  peopleIds: number[]
  /** The open group of this case, if there is one. `canOpen` is false when the viewer is not in it. */
  group: { id: number; title: string; leader: string; canOpen: boolean } | null
}

/** "Omar Hassan · BW-REF-00012", the name offered for a new group. */
export const groupTitle = (c: Pick<CaseChoice, 'client' | 'ref'>) => [c.client, c.ref].filter(Boolean).join(' · ')
