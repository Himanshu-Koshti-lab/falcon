import { useEffect, useRef, useState } from 'react'
import type { Stats } from '../api'
import { clock, count } from '../format'

const H = 260
const M = { top: 10, right: 6, bottom: 22, left: 44 }

/** 1, 2, 5 × 10^n at or above x: round axis maxima. */
function niceCeil(x: number) {
  if (x <= 0) return 4
  const p = 10 ** Math.floor(Math.log10(x))
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= x) return m * p
  return 10 * p
}

/** A bar with only its top corners rounded (the data end); the base stays square on the axis. */
function topRounded(x: number, y: number, w: number, h: number, r: number) {
  r = Math.max(0, Math.min(r, w / 2, h))
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`
}

/** Events received per time bucket: one series, so one colour and no legend. Hover a column for its number. */
export default function TimelineChart({ data }: { data: Stats }) {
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

  const b = data.timeline
  const total = b.reduce((s, x) => s + x.count, 0)
  const max = niceCeil(Math.max(0, ...b.map((x) => x.count)))
  const iw = width - M.left - M.right
  const ih = H - M.top - M.bottom
  const band = iw / Math.max(1, b.length)
  const gap = Math.min(2, band * 0.25) // 2px of surface between neighbouring bars
  const bw = Math.max(1, band - gap)
  const y = (v: number) => (v / max) * ih
  const ticks = [0, max / 2, max]
  const every = Math.max(1, Math.ceil(b.length / Math.max(2, Math.floor(iw / 70))))
  const h = hover === null ? null : b[hover]
  const tipLeft = hover === null ? 0 : Math.min(width - 190, Math.max(0, M.left + hover * band + band / 2 - 85))

  return (
    <div className="chart" ref={ref}>
      {total === 0 && <div className="chart-empty" style={{ height: H }}>No events in this window yet. Start EDS's test generator, or wait for swipes.</div>}
      {total > 0 && (
      <svg width={width} height={H} viewBox={`0 0 ${width} ${H}`} role="img" aria-label={`Events received per ${data.bucketMinutes} minute(s): ${count(total)} in total`} onMouseLeave={() => setHover(null)}>
        <g transform={`translate(${M.left},${M.top})`}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={0} x2={iw} y1={ih - y(t)} y2={ih - y(t)} className={t === 0 ? 'base' : 'grid'} />
              <text x={-8} y={ih - y(t) + 3.5} textAnchor="end" className="tick">
                {count(t)}
              </text>
            </g>
          ))}
          {b.map((x, i) => {
            const hb = y(x.count)
            return (
              <g key={x.at}>
                <rect className={`col-hit ${hover === i ? 'on' : ''}`} x={i * band} y={0} width={band} height={ih} onMouseEnter={() => setHover(i)} />
                {hb > 0 && <path className="b-count" d={topRounded(i * band + gap / 2, ih - hb, bw, hb, 4)} pointerEvents="none" />}
                {i % every === 0 && (
                  <text x={i * band + band / 2} y={ih + 15} textAnchor="middle" className="tick">
                    {clock(x.at)}
                  </text>
                )}
              </g>
            )
          })}
        </g>
      </svg>
      )}
      {h && total > 0 && (
        <div className="chart-tip" style={{ left: tipLeft, top: 4 }}>
          <span className="t">
            {new Date(h.at).toLocaleString([], { hour12: false })} · {data.bucketMinutes} min
          </span>
          <span className="r">
            <i style={{ background: 'var(--bar)' }} />
            Events <b>{count(h.count)}</b>
          </span>
        </div>
      )}
    </div>
  )
}

export function TimelineTable({ data }: { data: Stats }) {
  const rows = data.timeline.filter((b) => b.count > 0).reverse()
  return (
    <div className="table-wrap" style={{ maxHeight: 260 }}>
      <table className="data-table">
        <thead>
          <tr>
            <th>From</th>
            <th className="num">Events</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((b) => (
            <tr key={b.at}>
              <td className="when">{new Date(b.at).toLocaleString([], { hour12: false })}</td>
              <td className="num">{count(b.count)}</td>
            </tr>
          ))}
          {rows.length === 0 && (
            <tr>
              <td colSpan={2} className="empty">
                No events in this window
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  )
}
