import { useState } from 'react'
import type { Insights } from '../api'
import { count, money, percent } from '../format'
import { OTHER, monthLabel, split, value, type Metric, type MonthStat, type Series } from '../spending'

type Grain = 'month' | 'quarter'

/** A month or a calendar quarter, its months summed. */
interface Period {
  key: string
  label: string
  short: string
  count: number
  amount: number
  categories: MonthStat['categories']
  /** Months of the period inside the loaded range (a quarter can be cut off by it). */
  have: number
  /** Holds the current month, so it is "so far". */
  current: boolean
}

const QUARTER_MONTHS = ['Jan–Mar', 'Apr–Jun', 'Jul–Sep', 'Oct–Dec']

function sum(months: MonthStat[]): Pick<Period, 'count' | 'amount' | 'categories'> {
  const categories: MonthStat['categories'] = {}
  for (const m of months) {
    for (const [name, v] of Object.entries(m.categories)) {
      const c = (categories[name] ??= { count: 0, amount: 0 })
      c.count += v.count
      c.amount += v.amount
    }
  }
  return { count: months.reduce((s, m) => s + m.count, 0), amount: months.reduce((s, m) => s + m.amount, 0), categories }
}

/** Oldest first, like `data.monthly`; the last month there is the current one. */
function periodsOf(data: Insights, grain: Grain): Period[] {
  const now = data.monthly[data.monthly.length - 1]?.month
  if (grain === 'month') {
    return data.monthly.map((m) => ({ key: m.month, label: monthLabel(m.month, true), short: monthLabel(m.month), ...sum([m]), have: 1, current: m.month === now }))
  }
  const groups = new Map<string, MonthStat[]>()
  for (const m of data.monthly) {
    const [y, mo] = m.month.split('-').map(Number)
    const key = `${y}-Q${Math.floor((mo - 1) / 3) + 1}`
    groups.set(key, [...(groups.get(key) ?? []), m])
  }
  return [...groups].map(([key, months]) => {
    const [y, q] = key.split('-Q').map(Number)
    return {
      key,
      label: `Q${q} ${y} · ${QUARTER_MONTHS[q - 1]}`,
      short: `Q${q} '${String(y).slice(2)}`,
      ...sum(months),
      have: months.length,
      current: months.some((m) => m.month === now),
    }
  })
}

const SIZE = 220
const R = 104
const R_IN = 66

function arc(a0: number, a1: number) {
  const p = (r: number, a: number) => `${SIZE / 2 + r * Math.sin(a)},${SIZE / 2 - r * Math.cos(a)}`
  const large = a1 - a0 > Math.PI ? 1 : 0
  return `M${p(R, a0)}A${R},${R} 0 ${large} 1 ${p(R, a1)}L${p(R_IN, a1)}A${R_IN},${R_IN} 0 ${large} 0 ${p(R_IN, a0)}Z`
}

/** Donut of one period: a slice per category in its series colour, the total (or the hovered slice) in the middle. */
function Donut({ parts, series, metric, currency, total, hover, setHover, caption }: {
  parts: number[]
  series: Series[]
  metric: Metric
  currency: string | null
  total: number
  hover: number | null
  setHover: (k: number | null) => void
  caption: string
}) {
  let a = 0
  const slices = parts.map((v, k) => {
    const a0 = a
    a += total > 0 ? (v / total) * 2 * Math.PI : 0
    return { k, v, a0, a1: a }
  })
  const h = hover === null ? null : slices[hover]
  return (
    <svg className="donut" width={SIZE} height={SIZE} viewBox={`0 0 ${SIZE} ${SIZE}`} role="img" aria-label={`${metric === 'amount' ? 'Spend' : 'Swipes'} by category, ${caption}`} onMouseLeave={() => setHover(null)}>
      {slices
        .filter((s) => s.v > 0)
        .map((s) =>
          s.a1 - s.a0 >= 2 * Math.PI - 1e-6 ? (
            <circle key={s.k} cx={SIZE / 2} cy={SIZE / 2} r={(R + R_IN) / 2} fill="none" stroke={series[s.k].color} strokeWidth={R - R_IN} onMouseEnter={() => setHover(s.k)} />
          ) : (
            <path
              key={s.k}
              d={arc(s.a0, s.a1)}
              fill={series[s.k].color}
              className="slice"
              opacity={hover === null || hover === s.k ? 1 : 0.35}
              onMouseEnter={() => setHover(s.k)}
            />
          ),
        )}
      <text x={SIZE / 2} y={SIZE / 2 - 14} textAnchor="middle" className="donut-k">
        {h ? series[h.k].name : metric === 'amount' ? 'Total spend' : 'Total swipes'}
      </text>
      <text x={SIZE / 2} y={SIZE / 2 + 9} textAnchor="middle" className="donut-v">
        {value(h ? h.v : total, metric, currency, true)}
      </text>
      <text x={SIZE / 2} y={SIZE / 2 + 27} textAnchor="middle" className="donut-k">
        {h ? `${percent(h.v / total, 1)} of ${caption}` : caption}
      </text>
    </svg>
  )
}

function Change({ now, before }: { now: number; before: number | undefined }) {
  if (before === undefined) return <span className="faint">—</span>
  if (before === 0) return <span className="faint">{now > 0 ? 'new' : '—'}</span>
  const d = now / before - 1
  return (
    <span className="delta">
      {d > 0.0005 ? '▲' : d < -0.0005 ? '▼' : '•'} {percent(Math.abs(d), 0)}
    </span>
  )
}

/**
 * Spend by category for one month or quarter: the periods in the range down the left (pick one), a donut of the
 * picked period, and every category's spend, share, swipes, average swipe and change against the period before.
 */
export default function SpendBreakdown({ data, series, months }: { data: Insights; series: Series[]; months: number }) {
  const [grain, setGrain] = useState<Grain>('month')
  const [picked, setPicked] = useState<string | null>(null)
  const [hover, setHover] = useState<number | null>(null)

  // Spend, unless the range has no amounts at all; then swipes stand in.
  const metric: Metric = data.currency && data.monthly.some((m) => m.amount > 0) ? 'amount' : 'count'
  const periods = periodsOf(data, grain)
  // The picked period, or the latest one (also when a range change drops the picked one).
  const found = periods.findIndex((x) => x.key === picked)
  const i = found >= 0 ? found : periods.length - 1
  const p = periods[i]
  const before = periods[i - 1]
  const peak = Math.max(0, ...periods.map((x) => x[metric]))

  if (!p) return <div className="empty">No months in this range</div>

  const parts = split(p, series, metric)
  const swipes = split(p, series, 'count')
  const amounts = split(p, series, 'amount')
  const prev = before ? split(before, series, metric) : undefined
  const total = p[metric]
  const caption = `${p.short}${p.current ? ' so far' : ''}`
  // Largest in this period first, Other last; colours stay with the category.
  const rows = series
    .map((s, k) => ({ s, k }))
    .filter(({ k }) => swipes[k] > 0 || (prev?.[k] ?? 0) > 0)
    .sort((a, b) => Number(a.s.name === OTHER) - Number(b.s.name === OTHER) || parts[b.k] - parts[a.k])
  const pick = (key: string) => {
    setPicked(key)
    setHover(null)
  }

  return (
    <div className="card">
      <div className="card-head">
        <span className="card-title">{metric === 'amount' ? 'Spend breakdown' : 'Swipes breakdown'}</span>
        <span className="card-sub">
          by category, per {grain}
          {metric === 'amount' && data.currency ? `, ${data.currency}` : ''}
          {metric === 'count' ? ' (no amounts in this range)' : ''}
        </span>
        <div className="spacer" />
        <div className="segmented" role="radiogroup" aria-label="Period">
          {(['month', 'quarter'] as const).map((g) => (
            <button key={g} role="radio" aria-checked={grain === g} className={grain === g ? 'active tiny' : 'tiny'} onClick={() => { setGrain(g); setPicked(null); setHover(null) }}>
              {g === 'month' ? 'Monthly' : 'Quarterly'}
            </button>
          ))}
        </div>
      </div>
      <div className="card-body breakdown">
        <div className="periods" role="listbox" aria-label={grain === 'month' ? 'Months' : 'Quarters'}>
          {[...periods].reverse().map((x) => (
            <button key={x.key} role="option" aria-selected={x.key === p.key} className={`period ${x.key === p.key ? 'on' : ''}`} onClick={() => pick(x.key)}>
              <span className="pl">
                {x.short}
                {x.current && <span className="faint"> · so far</span>}
                {grain === 'quarter' && x.have < 3 && !x.current && <span className="faint"> · {x.have} of 3 mo</span>}
              </span>
              <span className="pv">{value(x[metric], metric, data.currency, true)}</span>
              <span className="track">
                <span className="fill" style={{ width: `${peak > 0 ? (x[metric] / peak) * 100 : 0}%` }} />
              </span>
            </button>
          ))}
        </div>

        <div className="donut-wrap">
          {total > 0 ? (
            <Donut parts={parts} series={series} metric={metric} currency={data.currency} total={total} hover={hover} setHover={setHover} caption={caption} />
          ) : (
            <div className="chart-empty" style={{ height: SIZE, width: SIZE }}>
              Nothing in {p.short}
            </div>
          )}
          <div className="small muted center">
            {p.label}
            {p.current ? ' (so far)' : ''}
            {grain === 'quarter' && p.have < 3 && !p.current ? ` · only ${p.have} of its 3 months are in the last ${months}` : ''}
          </div>
        </div>

        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Category</th>
                <th className="num">Spend</th>
                <th className="num">Share</th>
                <th className="num">Swipes</th>
                <th className="num">Avg swipe</th>
                <th className="num">vs {before ? before.short : 'previous'}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ s, k }) => (
                <tr key={s.name} className={hover === k ? 'hl' : ''} onMouseEnter={() => setHover(k)} onMouseLeave={() => setHover(null)}>
                  <td>
                    <span className="cat-cell">
                      <i className="swatch" style={{ background: s.color }} />
                      {s.name}
                    </span>
                  </td>
                  <td className="num">{data.currency ? money(Math.round(amounts[k]), data.currency).replace(/\.00$/, '') : '—'}</td>
                  <td className="num">{total > 0 ? percent(parts[k] / total, 1) : '—'}</td>
                  <td className="num">{count(swipes[k])}</td>
                  <td className="num">{data.currency && swipes[k] > 0 ? money(amounts[k] / swipes[k], data.currency) : '—'}</td>
                  <td className="num">
                    <Change now={parts[k]} before={prev?.[k]} />
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td>
                  <b>Total</b>
                </td>
                <td className="num">
                  <b>{data.currency ? money(Math.round(p.amount), data.currency).replace(/\.00$/, '') : '—'}</b>
                </td>
                <td className="num">{total > 0 ? '100%' : '—'}</td>
                <td className="num">
                  <b>{count(p.count)}</b>
                </td>
                <td className="num">{data.currency && p.count > 0 ? money(p.amount / p.count, data.currency) : '—'}</td>
                <td className="num">
                  <Change now={total} before={before?.[metric]} />
                </td>
              </tr>
            </tfoot>
          </table>
          {p.current && before && <div className="small faint" style={{ marginTop: 6 }}>{p.short} is still running, so the change compares part of it with all of {before.short}.</div>}
        </div>
      </div>
    </div>
  )
}
