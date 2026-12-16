// Spending categories from the merchant category code (MCC, ISO 18245) that EDS publishes as `merchantCategory`.
// Only the codes card swipes here actually carry are named; any other code is "Other", a swipe without one
// (or a registration that does not include the field) is "Uncategorized".

const RANGES = [
  // [first MCC, last MCC, category]
  [3000, 3350, 'Travel'], // airlines
  [3351, 3999, 'Travel'], // car rental, hotels
  [4011, 4131, 'Travel'], // rail, local transport, bus
  [4411, 4789, 'Travel'], // cruises, airlines, travel agencies, tolls
]

const CODES = {
  Grocery: [5411, 5422, 5441, 5451, 5462, 5499],
  Fuel: [5172, 5541, 5542, 5552, 5983],
  Dining: [5811, 5812, 5813, 5814],
  Health: [5122, 5912, 8011, 8021, 8031, 8041, 8042, 8043, 8049, 8050, 8062, 8071, 8099],
  Shopping: [5199, 5300, 5309, 5310, 5311, 5331, 5399, 5942, 5943, 5945, 5947, 5948, 5970, 5977, 5992, 5994, 5999],
  Apparel: [5611, 5621, 5631, 5641, 5651, 5655, 5661, 5681, 5691, 5697, 5698, 5699],
  Electronics: [4812, 5044, 5045, 5722, 5732, 5733, 5734, 5735, 5946],
  Entertainment: [5815, 5816, 5817, 5818, 7832, 7841, 7911, 7922, 7929, 7932, 7933, 7941, 7991, 7992, 7993, 7994, 7996, 7997, 7998, 7999],
  Bills: [4814, 4899, 4900],
}

const BY_CODE = new Map()
for (const [name, codes] of Object.entries(CODES)) for (const c of codes) BY_CODE.set(c, name)

export const UNCATEGORIZED = 'Uncategorized'
export const OTHER = 'Other'

/** '5411' → 'Grocery'; null/'' → 'Uncategorized'; an unknown or malformed code → 'Other'. */
export function categoryOf(mcc) {
  if (mcc === null || mcc === undefined || String(mcc).trim() === '') return UNCATEGORIZED
  const s = String(mcc).trim()
  if (!/^\d{4}$/.test(s)) return OTHER
  const n = Number(s)
  const named = BY_CODE.get(n)
  if (named) return named
  for (const [from, to, name] of RANGES) if (n >= from && n <= to) return name
  return OTHER
}

/** 'YYYY-MM' of the `count` calendar months ending with the month of `now`, oldest first. */
export function monthKeys(count, now = new Date()) {
  const keys = []
  for (let i = count - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1))
    keys.push(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`)
  }
  return keys
}

/**
 * Rows of (month, mcc, currency, n, amount) → the insights answer: every month of the range (empty ones too), each
 * with its categories, and the categories over the whole range. Amounts are summed in one currency only (the one most
 * swipes used), since rupees and dollars do not add up; swipes are counted whatever their currency.
 */
export function summarize(rows, months, now = new Date()) {
  const byCurrency = new Map()
  for (const r of rows) if (r.currency) byCurrency.set(r.currency, (byCurrency.get(r.currency) ?? 0) + Number(r.n))
  const currency = [...byCurrency.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] ?? null

  const keys = monthKeys(months, now)
  const monthly = new Map(keys.map((k) => [k, { month: k, count: 0, amount: 0, categories: {} }]))
  const totals = new Map()
  for (const r of rows) {
    const m = monthly.get(r.month)
    if (!m) continue
    const name = categoryOf(r.mcc)
    const n = Number(r.n)
    const amount = r.currency === currency && r.amount != null ? Number(r.amount) : 0
    m.count += n
    m.amount += amount
    const c = (m.categories[name] ??= { count: 0, amount: 0 })
    c.count += n
    c.amount += amount
    const t = totals.get(name) ?? { name, count: 0, amount: 0 }
    t.count += n
    t.amount += amount
    totals.set(name, t)
  }
  const round = (x) => Math.round(x * 100) / 100
  for (const m of monthly.values()) {
    m.amount = round(m.amount)
    for (const c of Object.values(m.categories)) c.amount = round(c.amount)
  }
  const categories = [...totals.values()]
    .map((c) => ({ ...c, amount: round(c.amount) }))
    .sort((a, b) => b.count - a.count || b.amount - a.amount || a.name.localeCompare(b.name))
  return { months, currency, monthly: [...monthly.values()], categories }
}
