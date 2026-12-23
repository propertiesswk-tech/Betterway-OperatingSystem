/** A UAE mobile number the way people read it: +971 50 123 4567. Other numbers stay as they are. */
export function phoneText(raw: string): string {
  const d = String(raw || '').replace(/\D/g, '')
  return d.startsWith('971') && d.length === 12 ? `+971 ${d.slice(3, 5)} ${d.slice(5, 8)} ${d.slice(8)}` : String(raw || '')
}
