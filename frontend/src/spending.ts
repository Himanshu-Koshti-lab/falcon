import type { Insights } from './api'
import { count, money, moneyShort } from './format'

export type Metric = 'count' | 'amount'
export type MonthStat = Insights['monthly'][number]

/** Named categories get the eight categorical slots, largest first; the rest (and Uncategorized) fold into Other. */
const SLOTS = 8
export const FOLDED = new Set(['Other', 'Uncategorized'])
export const OTHER = 'Other'

export interface Series {
  name: string
  color: string
}

// Ranked by spend (swipes break ties, and stand in when there are no amounts) whatever is shown, so switching
// Swipes/Spend keeps every category in its colour.
export function seriesOf(data: Insights): Series[] {
  const named = data.categories
    .filter((c) => !FOLDED.has(c.name) && c.count > 0)
    .sort((a, b) => b.amount - a.amount || b.count - a.count || a.name.localeCompare(b.name))
  const top = named.slice(0, SLOTS).map((c, i) => ({ name: c.name, color: `var(--cat-${i + 1})` }))
  const rest = data.categories.some((c) => c.count > 0 && !top.some((t) => t.name === c.name))
  return rest ? [...top, { name: OTHER, color: 'var(--cat-other)' }] : top
}

/** One month (or period) split into the series: the top categories by name, everything else summed into Other. */
export function split(m: Pick<MonthStat, 'categories'>, series: Series[], metric: Metric): number[] {
  const named = new Set(series.map((s) => s.name).filter((n) => n !== OTHER))
  return series.map((s) => {
    if (s.name !== OTHER) return m.categories[s.name]?.[metric] ?? 0
    return Object.entries(m.categories).reduce((sum, [name, v]) => (named.has(name) ? sum : sum + v[metric]), 0)
  })
}

export const monthLabel = (key: string, long = false) => {
  const [y, m] = key.split('-').map(Number)
  const d = new Date(y, m - 1, 1)
  return long ? d.toLocaleDateString('en-US', { month: 'long', year: 'numeric' }) : `${d.toLocaleDateString('en-US', { month: 'short' })} '${String(y).slice(2)}`
}

/** Whole rupees in tooltips and tables; ₹12.4L style on axes, totals and bars. */
export function value(v: number, metric: Metric, currency: string | null, short = false) {
  if (metric === 'count') return count(v)
  return short ? moneyShort(v, currency ?? 'INR') : money(Math.round(v), currency).replace(/\.00$/, '')
}
