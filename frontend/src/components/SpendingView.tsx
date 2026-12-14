import { useEffect, useRef, useState } from 'react'
import { api, type Insights } from '../api'
import { count, money, moneyShort, percent } from '../format'
import { usePoll } from '../hooks'

const RANGES = [
  { months: 3, label: '3m' },
  { months: 6, label: '6m' },
  { months: 12, label: '12m' },
]

type Metric = 'count' | 'amount'

/** Named categories get the eight categorical slots, largest first; the rest (and Uncategorized) fold into Other. */
const SLOTS = 8
const FOLDED = new Set(['Other', 'Uncategorized'])
const OTHER = 'Other'

interface Series {
  name: string
  color: string
}

// Ranked by spend (swipes break ties, and stand in when there are no amounts) whatever is shown, so switching
// Swipes/Spend keeps every category in its colour.
function seriesOf(data: Insights): Series[] {
  const named = data.categories
    .filter((c) => !FOLDED.has(c.name) && c.count > 0)
    .sort((a, b) => b.amount - a.amount || b.count - a.count || a.name.localeCompare(b.name))
  const top = named.slice(0, SLOTS).map((c, i) => ({ name: c.name, color: `var(--cat-${i + 1})` }))
  const rest = data.categories.some((c) => c.count > 0 && !top.some((t) => t.name === c.name))
  return rest ? [...top, { name: OTHER, color: 'var(--cat-other)' }] : top
}

/** One month split into the series: the top categories by name, everything else summed into Other. */
function split(m: Insights['monthly'][number], series: Series[], metric: Metric): number[] {
  const named = new Set(series.map((s) => s.name).filter((n) => n !== OTHER))
  return series.map((s) => {
    if (s.name !== OTHER) return m.categories[s.name]?.[metric] ?? 0
    return Object.entries(m.categories).reduce((sum, [name, v]) => (named.has(name) ? sum : sum + v[metric]), 0)
  })
}

const monthLabel = (key: string, long = false) => {
  const [y, m] = key.split('-').map(Number)
  const d = new Date(y, m - 1, 1)
  return long ? d.toLocaleDateString('en-US', { month: 'long', year: 'numeric' }) : `${d.toLocaleDateString('en-US', { month: 'short' })} '${String(y).slice(2)}`
}

/** Whole rupees in the tooltip and table; ₹12.4L style on axes, totals and bars. */
function value(v: number, metric: Metric, currency: string | null, short = false) {
  if (metric === 'count') return count(v)
  return short ? moneyShort(v, currency ?? 'INR') : money(Math.round(v), currency).replace(/\.00$/, '')
}

/** 1, 2, 2.5, 5 × 10^n at or above x. */
function niceCeil(x: number) {
  if (x <= 0) return 4
  const p = 10 ** Math.floor(Math.log10(x))
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= x) return m * p
  return 10 * p
}

function topRounded(x: number, y: number, w: number, h: number, r: number) {
  r = Math.max(0, Math.min(r, w / 2, h))
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`
}

function Legend({ series }: { series: Series[] }) {
  return (
    <div className="legend wrap">
      {series.map((s) => (
        <span key={s.name}>
          <i style={{ background: s.color }} />
          {s.name}
        </span>
      ))}
    </div>
  )
}

const H = 280
const M = { top: 22, right: 6, bottom: 24, left: 58 }

/** Stacked columns, one per month, the categories as segments; the month's total sits on top. Hover for the split. */
function MonthlyChart({ data, series, metric }: { data: Insights; series: Series[]; metric: Metric }) {
  const ref = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(800)
  const [hover, setHover] = useState<number | null>(null)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(300, e.contentRect.width)))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const months = data.monthly
  const totals = months.map((m) => m[metric])
  const max = niceCeil(Math.max(0, ...totals))
  const iw = width - M.left - M.right
  const ih = H - M.top - M.bottom
  const band = iw / months.length
  const bw = Math.min(56, band * 0.62)
  const y = (v: number) => (v / max) * ih
  const ticks = [0, max / 2, max]
  const GAP = 2
  const h = hover === null ? null : months[hover]
  const tipLeft = hover === null ? 0 : Math.min(width - 210, Math.max(0, M.left + hover * band + band / 2 - 100))

  if (totals.every((t) => t === 0)) {
    return <div className="chart-empty" style={{ height: H }}>{metric === 'amount' ? 'No amounts in this range yet.' : 'No swipes in this range yet.'}</div>
  }

  return (
    <div className="chart" ref={ref}>
      <svg width={width} height={H} viewBox={`0 0 ${width} ${H}`} role="img" aria-label={`${metric === 'count' ? 'Swipes' : 'Spend'} per month by category`} onMouseLeave={() => setHover(null)}>
        <g transform={`translate(${M.left},${M.top})`}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={0} x2={iw} y1={ih - y(t)} y2={ih - y(t)} className={t === 0 ? 'base' : 'grid'} />
              <text x={-8} y={ih - y(t) + 3.5} textAnchor="end" className="tick">
                {value(t, metric, data.currency, true)}
              </text>
            </g>
          ))}
          {months.map((m, i) => {
            const x = i * band + (band - bw) / 2
            const parts = split(m, series, metric)
            const visible = parts.map((v, k) => (y(v) >= 0.5 ? k : -1)).filter((k) => k >= 0)
            const last = visible[visible.length - 1]
            let base = ih
            return (
              <g key={m.month}>
                <rect className={`col-hit ${hover === i ? 'on' : ''}`} x={i * band} y={-M.top} width={band} height={ih + M.top} onMouseEnter={() => setHover(i)} />
                {visible.map((k) => {
                  const full = y(parts[k])
                  const top = base - full
                  // 2px of surface between stacked segments: each gives up its top 2px (unless it is the column's top).
                  const hh = k === last ? full : Math.max(0.5, full - GAP)
                  const seg =
                    k === last ? (
                      <path key={k} d={topRounded(x, top, bw, hh, 4)} fill={series[k].color} pointerEvents="none" />
                    ) : (
                      <rect key={k} x={x} y={top + (full - hh)} width={bw} height={hh} fill={series[k].color} pointerEvents="none" />
                    )
                  base = top
                  return seg
                })}
                {m[metric] > 0 && (
                  <text x={i * band + band / 2} y={ih - y(m[metric]) - 6} textAnchor="middle" className="tick strong">
                    {value(m[metric], metric, data.currency, true)}
                  </text>
                )}
                <text x={i * band + band / 2} y={ih + 16} textAnchor="middle" className="tick">
                  {monthLabel(m.month)}
                </text>
              </g>
            )
          })}
        </g>
      </svg>
      {h && (
        <div className="chart-tip" style={{ left: tipLeft, top: 4 }}>
          <span className="t">{monthLabel(h.month, true)}</span>
          {series.map((s, k) => (
            <span className="r" key={s.name}>
              <i style={{ background: s.color }} />
              {s.name} <b>{value(split(h, series, metric)[k], metric, data.currency)}</b>
            </span>
          ))}
          <span className="r total">
            Total <b>{value(h[metric], metric, data.currency)}</b>
          </span>
        </div>
      )}
    </div>
  )
}

function MonthlyTable({ data, series, metric }: { data: Insights; series: Series[]; metric: Metric }) {
  return (
    <div className="table-wrap" style={{ maxHeight: 280 }}>
      <table className="data-table">
        <thead>
          <tr>
            <th>Month</th>
            {series.map((s) => (
              <th key={s.name} className="num">
                {s.name}
              </th>
            ))}
            <th className="num">Total</th>
          </tr>
        </thead>
        <tbody>
          {[...data.monthly].reverse().map((m) => (
            <tr key={m.month}>
              <td className="when">{monthLabel(m.month, true)}</td>
              {split(m, series, metric).map((v, k) => (
                <td key={k} className="num">
                  {value(v, metric, data.currency)}
                </td>
              ))}
              <td className="num">
                <b>{value(m[metric], metric, data.currency)}</b>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** Every category over the range, largest first, in its series colour (folded ones in Other's grey). */
function CategoryBars({ data, series, metric }: { data: Insights; series: Series[]; metric: Metric }) {
  const rows = data.categories.filter((c) => c[metric] > 0).sort((a, b) => b[metric] - a[metric])
  if (rows.length === 0) return <div className="empty">No swipes in this range</div>
  const top = rows[0][metric]
  const total = rows.reduce((s, r) => s + r[metric], 0)
  const color = (name: string) => series.find((s) => s.name === name)?.color ?? 'var(--cat-other)'
  return (
    <div className="reasons">
      {rows.map((r) => (
        <div key={r.name} className="reason-row plain cat-row" title={`${count(r.count)} swipes · ${money(r.amount, data.currency)}`}>
          <span className="lbl">
            <i className="swatch" style={{ background: color(r.name) }} />
            {r.name}
          </span>
          <span className="track">
            <span className="fill" style={{ width: `${(r[metric] / top) * 100}%`, display: 'block', background: color(r.name) }} />
          </span>
          <span className="n">{value(r[metric], metric, data.currency, true)}</span>
          <span className="pct">{percent(r[metric] / total, 0)}</span>
        </div>
      ))}
    </div>
  )
}

/** Monthly swipes and spending by category (grocery, fuel, dining…), from the MCC EDS publishes as merchantCategory. */
export default function SpendingView() {
  const [months, setMonths] = useState(6)
  const [metric, setMetric] = useState<Metric>('count')
  const [asTable, setAsTable] = useState(false)
  const insights = usePoll(() => api.insights(months), [months], 30_000)
  const d = insights.data
  const series = d ? seriesOf(d) : []
  const cur = d?.monthly[d.monthly.length - 1]
  const prev = d?.monthly[d.monthly.length - 2]
  const topCat = cur
    ? Object.entries(cur.categories)
        .filter(([n]) => !FOLDED.has(n))
        .sort((a, b) => b[1].amount - a[1].amount || b[1].count - a[1].count)[0]
    : undefined

  return (
    <div className="scroll">
      <div className="page">
        <div className="toolbar card">
          <span className="muted small">Range</span>
          <div className="segmented" role="radiogroup" aria-label="Months">
            {RANGES.map((r) => (
              <button key={r.months} role="radio" aria-checked={months === r.months} className={months === r.months ? 'active' : ''} onClick={() => setMonths(r.months)}>
                {r.label}
              </button>
            ))}
          </div>
          <span className="muted small" style={{ marginLeft: 8 }}>
            Show
          </span>
          <div className="segmented" role="radiogroup" aria-label="Measure">
            <button role="radio" aria-checked={metric === 'count'} className={metric === 'count' ? 'active' : ''} onClick={() => setMetric('count')}>
              Swipes
            </button>
            <button role="radio" aria-checked={metric === 'amount'} className={metric === 'amount' ? 'active' : ''} onClick={() => setMetric('amount')}>
              Spend
            </button>
          </div>
          <div className="spacer" />
          <span className="small faint">calendar months · refreshes every 30 s</span>
        </div>

        {insights.error && <div className="banner bad">{insights.error}</div>}
        {d?.categoryField === false && (
          <div className="banner warn">
            Falcon's ERS registration does not include <b>merchantCategory</b>, so every swipe is <i>Uncategorized</i>. Request access again with that field
            (docs/ers-registration.md).
          </div>
        )}

        <section className="stats four" style={{ padding: 0 }}>
          <div className="stat accent">
            <span className="stat-label">Swipes this month</span>
            <span className="stat-value">{count(cur?.count)}</span>
            <span className="stat-sub">{prev ? `so far · ${count(prev.count)} last month` : 'so far'}</span>
          </div>
          <div className="stat">
            <span className="stat-label">Spend this month</span>
            <span className="stat-value">{cur && d ? moneyShort(cur.amount, d.currency ?? 'INR') : '—'}</span>
            <span className="stat-sub">{prev && d ? `so far · ${moneyShort(prev.amount, d.currency ?? 'INR')} last month` : 'so far'}</span>
          </div>
          <div className="stat">
            <span className="stat-label">Average swipe</span>
            <span className="stat-value">{cur && d && cur.count > 0 ? money(cur.amount / cur.count, d.currency) : '—'}</span>
            <span className="stat-sub">this month{d?.currency ? `, in ${d.currency}` : ''}</span>
          </div>
          <div className="stat">
            <span className="stat-label">Top category</span>
            <span className="stat-value">{topCat?.[0] ?? '—'}</span>
            <span className="stat-sub">{topCat && cur && cur.amount > 0 ? `${percent(topCat[1].amount / cur.amount, 0)} of this month's spend` : 'by spend, this month'}</span>
          </div>
        </section>

        <div className="grid-2">
          <div className="card">
            <div className="card-head">
              <span className="card-title">{metric === 'count' ? 'Swipes per month' : 'Spend per month'}</span>
              <span className="card-sub">by category{metric === 'amount' && d?.currency ? `, ${d.currency}` : ''}</span>
              <div className="spacer" />
              <div className="segmented">
                <button className={!asTable ? 'active tiny' : 'tiny'} onClick={() => setAsTable(false)}>
                  Chart
                </button>
                <button className={asTable ? 'active tiny' : 'tiny'} onClick={() => setAsTable(true)}>
                  Table
                </button>
              </div>
            </div>
            <div className="card-body">
              {!d ? (
                <div className="chart-empty">Loading…</div>
              ) : (
                <>
                  {series.length > 0 && !asTable && <Legend series={series} />}
                  {asTable ? <MonthlyTable data={d} series={series} metric={metric} /> : <MonthlyChart data={d} series={series} metric={metric} />}
                </>
              )}
            </div>
          </div>

          <div className="card">
            <div className="card-head">
              <span className="card-title">Categories</span>
              <span className="card-sub">
                {metric === 'count' ? 'swipes' : 'spend'} over the last {months} months
              </span>
            </div>
            <div className="card-body">{d ? <CategoryBars data={d} series={series} metric={metric} /> : <div className="empty">Loading…</div>}</div>
          </div>
        </div>
      </div>
    </div>
  )
}
