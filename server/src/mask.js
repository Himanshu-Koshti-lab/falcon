/**
 * Masks the values of fields the ERS registration marks sensitive, before they reach the database.
 * Numbers (card numbers): keep the last 4 digits. Text (names): keep the initials.
 */
export function mask(value) {
  if (value == null) return value
  const s = String(value).trim()
  const digits = s.replace(/[\s-]/g, '')
  if (/^\d+$/.test(digits)) return digits.length > 4 ? `•••• ${digits.slice(-4)}` : '••••'
  const initials = s
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => `${w[0].toUpperCase()}.`)
    .join(' ')
  return initials ? `${initials} •••` : '•••'
}

export function maskRecord(record, fields) {
  if (!record.data || typeof record.data !== 'object') return record
  const data = { ...record.data }
  for (const f of fields) {
    if (f.sensitive && f.name in data) data[f.name] = mask(data[f.name])
  }
  return { ...record, data }
}
