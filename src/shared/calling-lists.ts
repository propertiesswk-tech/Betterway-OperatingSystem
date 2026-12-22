// Bulk calling lists: finding the phone and name columns in any file, whatever their place or heading.

export type ListField = 'phone' | 'name' | 'email' | 'company' | 'nationality' | 'salary' | 'interest' | 'loan' | 'remarks'

export const LIST_FIELD_LABELS: Record<ListField, string> = {
  phone: 'Phone number', name: 'Name', email: 'Email', company: 'Company', nationality: 'Nationality', salary: 'Monthly salary', interest: 'Property or area', loan: 'Loan amount', remarks: 'Remarks',
}

/** Column positions for each field, in the order they are used (first name then last name; mobile then landline). */
export type ListMapping = Partial<Record<ListField, number[]>>

const HEADINGS: Array<[ListField, RegExp]> = [
  ['email', /e-?mail|البريد|الايميل|الإيميل/i],
  ['phone', /phone|mobile|\bmob\b|\btel\b|telephone|contact\s*(no|num|#)|whats\s?app|\bcell\b|\bgsm\b|msisdn|^contact$|^(number|numbers|no\.?|num)$|هاتف|جوال|موبايل|متحرك|رقم التواصل|الرقم|फ़ोन|मोबाइल|телефон|电话|手机|t[ée]l[ée]phone|tel[ée]fono/i],
  ['company', /company|employer|organi[sz]ation|business name|firm|الشركة|جهة العمل/i],
  ['nationality', /nationality|country|citizen|الجنسية/i],
  ['salary', /salary|income|الراتب|الدخل/i],
  ['loan', /loan|finance amount|mortgage amount|القرض|التمويل/i],
  ['interest', /project|property|building|community|\barea\b|unit|location|interest|العقار|المشروع|المنطقة/i],
  ['remarks', /remark|comment|\bnotes?\b|feedback|ملاحظات/i],
  ['name', /name|client|customer|\bowner\b|buyer|contact person|lead|prospect|الاسم|اسم|العميل|المالك|नाम|имя|фио|姓名|nom\b|nombre/i],
]
/** Headings that are about a person but are not the person's name. */
const NOT_NAME = /project|building|company|file|user\s?name|agent|broker|employee|assigned|source|\bid\b|رقم/i

/** Digits only, Arabic and Persian digits included. */
export const phoneDigits = (raw: string) =>
  String(raw ?? '')
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/\D/g, '')

/**
 * The number ready to call, in international form, or null when the cell holds none. UAE numbers are completed when
 * written locally (050…, 50…, 04…) or when the spreadsheet dropped the leading zero. Two numbers in one cell: the first.
 */
export function callablePhone(raw: string): string | null {
  const text = String(raw ?? '').trim()
  if (!text) return null
  for (const part of text.split(/[/;,|\n]|\s{2,}|\bor\b|&/i)) {
    if (/[a-z]{4,}/i.test(part.replace(/phone|mobile|whatsapp|tel|ext/gi, '')) || /^\s*(\d{4}-\d{2}-\d{2}|\d{1,2}[.-]\d{1,2}[.-]\d{2,4})\b/.test(part)) continue
    let d = phoneDigits(part.replace(/\.0+$/, '').replace(/\b(ext|x)\.?\s*\d+$/i, ''))
    const plus = /^\s*\(?\+/.test(part)
    // An Emirates ID is not a phone number.
    if (/^784\d{12}$/.test(d)) continue
    if (d.startsWith('00')) d = d.slice(2)
    if (d.startsWith('9710')) d = `971${d.slice(4)}`
    if (!plus) {
      if (/^05\d{8}$/.test(d)) d = `971${d.slice(1)}`
      else if (/^5[024568]\d{7}$/.test(d)) d = `971${d}`
      else if (/^0[234679]\d{7}$/.test(d)) d = `971${d.slice(1)}`
      else if (/^(800|600)\d{3,7}$/.test(d)) return d
    }
    // A UAE number has a fixed length; any other country 8 to 15 digits.
    if (d.startsWith('971') ? /^971(5\d{8}|[234679]\d{7}|(800|600)\d{3,7})$/.test(d) : /^[1-9]\d{8,14}$/.test(d)) return `+${d}`
  }
  return null
}

export function prettyPhone(e164: string): string {
  const m = e164.match(/^\+971(5\d)(\d{3})(\d{4})$/)
  return m ? `+971 ${m[1]} ${m[2]} ${m[3]}` : e164
}

/** The same number however it is written: its last nine digits. */
export const phoneKey = (raw: string) => {
  const d = phoneDigits(raw)
  return d.length >= 9 ? d.slice(-9) : d
}

export interface FoundColumns {
  /** Rows before the data (titles and the heading row), from the start of the sheet. */
  skip: number
  headers: string[]
  mapping: ListMapping
}

/** Finds the heading row and what each column holds, from the first rows of a sheet. */
export function findColumns(rows: string[][]): FoundColumns {
  const width = Math.max(0, ...rows.map((r) => r.length))
  const role = (cell: string): ListField | null => {
    const c = String(cell ?? '').replace(/[_\s]+/g, ' ').trim()
    if (!c || c.length > 60 || callablePhone(c)) return null
    for (const [f, re] of HEADINGS) if (re.test(c) && !(f === 'name' && NOT_NAME.test(c))) return f
    return null
  }
  // The heading row: the one with the most known headings among the first rows, above the first number.
  let head = -1
  let best = 0
  for (let i = 0; i < Math.min(rows.length, 30); i++) {
    const cells = rows[i]!
    if (cells.some((c) => callablePhone(c))) break
    const known = cells.filter((c) => role(c)).length
    if (known > best) {
      best = known
      head = i
    }
  }
  // Headings nobody could know ("Ref", "Policy"): a first row of words alone above rows with figures.
  const first = rows.findIndex((r) => r.some((c) => c?.trim()))
  if (head < 0 && first >= 0 && rows[first]!.filter((c) => c?.trim()).length > 1 && !rows[first]!.some((c) => /\d/.test(phoneDigits(c))) && rows.slice(first + 1).some((r) => r.some((c) => phoneDigits(c ?? '')))) head = first
  const data = rows.slice(head + 1).filter((r) => r.some((c) => c?.trim()))
  const heads = head >= 0 ? rows[head]! : []
  const headers = Array.from({ length: width }, (_, i) => String(heads[i] ?? '').trim() || `Column ${i + 1}`)
  const roles = Array.from({ length: width }, (_, i) => role(heads[i] ?? ''))
  const share = (i: number, test: (c: string) => boolean) => {
    const filled = data.map((r) => r[i]?.trim() ?? '').filter(Boolean)
    return filled.length ? filled.filter(test).length / filled.length : 0
  }

  const mapping: ListMapping = {}
  const phones = Array.from({ length: width }, (_, i) => ({ i, score: share(i, (c) => callablePhone(c) != null) + (roles[i] === 'phone' ? 1 : 0), named: roles[i] === 'phone' }))
    // A long number under another heading (Emirates ID, amounts, reference) is a phone only when most cells fit one.
    .filter((c) => (c.named ? c.score > 1.05 : roles[c.i] == null && c.score > 0.7))
  const named = phones.filter((c) => c.named)
  const chosen = named.length ? named : phones.sort((a, b) => b.score - a.score).slice(0, 1)
  if (chosen.length) mapping.phone = chosen.map((c) => c.i).sort((a, b) => a - b)
  // A column named for a phone but with no number in the sample is still used when it is the only one.
  else if (roles.includes('phone')) mapping.phone = [roles.indexOf('phone')]

  for (const [f] of HEADINGS) {
    if (f === 'phone') continue
    const cols = roles.map((r, i) => (r === f && !mapping.phone?.includes(i) ? i : -1)).filter((i) => i >= 0)
    if (!cols.length) continue
    if (f === 'name') {
      const parts = cols.filter((i) => /first|middle|last|sur|family/i.test(headers[i]!))
      const full = cols.filter((i) => !parts.includes(i))
      mapping.name = full.length ? [full.find((i) => /name|اسم/i.test(headers[i]!)) ?? full[0]!] : parts
    } else mapping[f] = f === 'remarks' ? cols : [cols[0]!]
  }
  if (!mapping.email) {
    const at = Array.from({ length: width }, (_, i) => i).find((i) => share(i, (c) => /^\S+@\S+\.\S+$/.test(c)) > 0.7)
    if (at != null) mapping.email = [at]
  }
  if (!mapping.name) {
    // No heading: the first column of words that is not taken.
    const taken = new Set(Object.values(mapping).flat())
    const at = Array.from({ length: width }, (_, i) => i).find((i) => !taken.has(i) && roles[i] == null && share(i, (c) => /^[\p{L}\p{M} .'’-]{3,80}$/u.test(c)) > 0.7)
    if (at != null) mapping.name = [at]
  }
  return { skip: head + 1, headers, mapping }
}

export const CALL_OUTCOMES = [
  { value: 'no_answer', label: 'No answer' },
  { value: 'callback', label: 'Call back later' },
  { value: 'follow_up', label: 'Follow-up needed' },
  { value: 'interested', label: 'Interested' },
  { value: 'not_interested', label: 'Not interested' },
  { value: 'called', label: 'Spoke, no decision' },
  { value: 'dnc', label: 'Do not call again' },
] as const
export const OUTCOME_LABEL: Record<string, string> = { new: 'Not called yet', converted: 'Became a lead', ...Object.fromEntries(CALL_OUTCOMES.map((o) => [o.value, o.label])) }
