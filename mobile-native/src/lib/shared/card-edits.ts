/** What a person can change on a card, badge, banner, post or signature. The same in the browser and in the phone app. */
export interface DesignEdits {
  headline?: string
  subline?: string
  /** One more line of the person's own. */
  line?: string
  points?: Array<[heading: string, text: string]>
  show?: Record<string, boolean>
  picture?: string
  /** Which part of the own picture is shown: 0 top or left, 1 bottom or right. */
  at?: number
}
export interface EditableDesign {
  id: string
  name: string
  headline: string | null
  subline: string | null
  points: Array<[heading: string, text: string]> | null
  /** The most letters of the extra line; 0 when the design has no room for one. */
  line: number
  picture: boolean
  parts: Array<{ id: string; label: string; on: boolean }>
}

/** The values the form starts with: the saved changes, and the words of the design where nothing was changed. */
export const startOf = (d: EditableDesign, e: DesignEdits = {}): DesignEdits => ({
  ...(d.headline !== null && { headline: e.headline ?? d.headline }),
  ...(d.subline !== null && { subline: e.subline ?? d.subline }),
  ...(d.points && { points: e.points ?? d.points }),
  ...(d.line > 0 && { line: e.line ?? '' }),
  show: Object.fromEntries(d.parts.map((p) => [p.id, e.show?.[p.id] ?? p.on])),
  ...(d.picture && { picture: e.picture ?? '', at: e.at ?? 0.5 }),
})
/** The same without what is as the design was made, so the address of a preview stays short. */
export function onlyChanges(d: EditableDesign, v: DesignEdits): DesignEdits {
  const show = Object.fromEntries(d.parts.filter((p) => v.show?.[p.id] !== undefined && v.show[p.id] !== p.on).map((p) => [p.id, v.show![p.id]!]))
  return {
    ...(v.headline?.trim() && v.headline !== d.headline && { headline: v.headline }),
    ...(v.subline !== undefined && v.subline !== d.subline && { subline: v.subline }),
    ...(v.line?.trim() && { line: v.line }),
    ...(v.points && JSON.stringify(v.points) !== JSON.stringify(d.points) && { points: v.points }),
    ...(Object.keys(show).length > 0 && { show }),
    ...(v.picture && { picture: v.picture, ...(v.at !== undefined && v.at !== 0.5 && { at: v.at }) }),
  }
}
export const isEdited = (e: DesignEdits | undefined): boolean => Boolean(e && Object.keys(e).length)
/** Part of a picture's address while somebody edits. */
export const editQuery = (e: DesignEdits | null): string => (e ? `&edit=${encodeURIComponent(JSON.stringify(e))}` : '')
