/** Check-in and visits, as the OS and the app show them. The rules themselves are on the server (domain/check-in.ts). */

/** Why somebody starts the day outside the office. */
export const FIELD_REASONS = ['Bank meeting', 'Client meeting', 'Property valuation', 'Trustee office or Land Department', 'Working from home', 'Other'] as const
export type FieldReason = (typeof FIELD_REASONS)[number]

export const VISIT_PURPOSES = ['Bank meeting', 'Client meeting', 'Property valuation', 'Trustee office or Land Department', 'Document pickup or signing', 'Other'] as const

/** The hand sign the server asks for. It changes every time, so an old photo does not fit. */
export const HAND_SIGNS = {
  thumb: 'a thumb up',
  one: 'one finger',
  two: 'two fingers',
  three: 'three fingers',
  four: 'four fingers',
  open: 'an open hand, all five fingers',
} as const
export type HandSign = keyof typeof HAND_SIGNS

/** The server asks for one photo: this sign, within five minutes. */
export interface PhotoTask {
  token: string
  sign: HandSign
  text: string
  expiresAt: string
  /** Only the first time, for the app: the phone keeps it and sends it with every check-in. */
  phoneKey?: string
}

/** Where a check-in stands. Only "Counted" and "Approved" go on the attendance sheet. */
export const REVIEW = { counted: 'Counted', waiting: 'Waiting for approval', approved: 'Approved', refused: 'Not accepted' } as const
export type ReviewStatus = (typeof REVIEW)[keyof typeof REVIEW]

export interface MyCheckIn {
  state: 'none' | 'waiting' | 'counted' | 'refused'
  time: string
  /** What the person can put right, or what the approver looks at. */
  reasons: string[]
  answer: string
  field: boolean
}

export interface CheckInRow {
  id: number
  userId: number
  name: string
  designation: string
  photoUrl: string | null
  sign: string
  date: string
  time: string
  lateMinutes: number
  status: ReviewStatus
  proof: string
  reasons: string[]
  notes: string
  lat: number | null
  lng: number | null
  accuracyM: number | null
  distanceM: number | null
  phone: string
  newPhone: boolean
  decidedBy: string
  decidedAt: string
  answer: string
  canDecide: boolean
}

/** Somebody going home. Never refused; the reasons say what looked odd. */
export interface LeftRow {
  id: number
  userId: number
  name: string
  time: string
  reasons: string[]
  lat: number | null
  lng: number | null
}

export interface VisitPoint {
  at: string
  lat: number
  lng: number
  accuracyM: number | null
  kind: 'start' | 'way' | 'arrived' | 'end'
}

export interface VisitRow {
  id: number
  userId: number
  name: string
  place: string
  purpose: string
  outcome: string
  state: 'on the way' | 'at the place' | 'finished' | 'closed by the system' | 'SOS'
  review: string
  reasons: string[]
  startedAt: string
  arrivedAt: string | null
  endedAt: string | null
  minutesAtPlace: number | null
  points: number
  photoUrl: string | null
  sign: string
  lat: number | null
  lng: number | null
  accuracyM: number | null
  decidedBy: string
  answer: string
  mine: boolean
  canDecide: boolean
}

export const kmText = (m: number): string => (m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m)} m`)
export const mapLink = (lat: number, lng: number): string => `https://maps.google.com/?q=${encodeURIComponent(`${lat},${lng}`)}`

/** What stands under "I am at the office". `names` are the Wi-Fi networks of the office. */
export function officeInternetText(t: { onOfficeWifiIp?: boolean; officeInternetSaved?: boolean; names?: string | null }): string {
  if (t.onOfficeWifiIp) return 'You are on the office internet. No photo is needed, and it counts at once.'
  if (t.officeInternetSaved === false) return 'The office internet is not saved yet. Scan the reception code with the app, or a manager approves your check-in.'
  return `You are not on the office internet. Join the Wi-Fi ${t.names || 'of the office'}, or scan the reception code with the app. Otherwise a manager approves your check-in.`
}

/** What stands above the photo when somebody is not on the office internet. */
export function noPhotoHint(t: { officeInternetSaved?: boolean; names?: string | null }): string {
  return t.officeInternetSaved ? `In the office? Join the Wi-Fi ${t.names || 'of the office'}. Then no photo is needed.` : ''
}
