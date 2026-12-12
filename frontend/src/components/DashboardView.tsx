import { useState } from 'react'
import { api } from '../api'
import { ago, count, money, percent } from '../format'
import { usePoll } from '../hooks'
import TimelineChart, { TimelineTable } from './TimelineChart'

const WINDOWS = [
  { minutes: 15, label: '15m' },
  { minutes: 60, label: '1h' },
  { minutes: 360, label: '6h' },
  { minutes: 1440, label: '24h' },
]

function Bars({ rows, empty }: { rows: { name: string; count: number; sub?: string }[]; empty: string }) {
  if (rows.length === 0) return <div className="empty">{empty}</div>
  const top = rows[0].count
  const total = rows.reduce((s, r) => s + r.count, 0)
  return (
    <div className="reasons">
      {rows.map((r) => (
        <div key={r.name} className="reason-row plain" title={r.sub}>
          <span className="lbl">{r.name}</span>
          <span className="track">
            <span className="fill" style={{ width: `${(r.count / top) * 100}%`, display: 'block' }} />
          </span>
          <span className="n">{count(r.count)}</span>
          <span className="pct">{percent(r.count / total, 0)}</span>
        </div>
      ))}
    </div>
  )
}

export default function DashboardView({ openEvents }: { openEvents: () => void }) {
  const [minutes, setMinutes] = useState(60)
  const [asTable, setAsTable] = useState(false)
  const stats = usePoll(() => api.stats(minutes), [minutes], 3000)
  const s = stats.data

  return (
    <div className="scroll">
      <div className="page">
        <div className="toolbar card">
          <span className="muted small">Window</span>
          <div className="segmented" role="radiogroup" aria-label="Time window">
            {WINDOWS.map((w) => (
              <button key={w.minutes} role="radio" aria-checked={minutes === w.minutes} className={minutes === w.minutes ? 'active' : ''} onClick={() => setMinutes(w.minutes)}>
                {w.label}
              </button>
            ))}
          </div>
          <span className="small faint">{s?.lastAt ? `last event ${ago(s.lastAt)}` : 'no events in this window'}</span>
          <div className="spacer" />
          <span className="live-dot" title="Refreshes every 3 seconds" />
        </div>

        {stats.error && <div className="banner bad">{stats.error}</div>}

        <section className="stats four" style={{ padding: 0 }}>
          <div className="stat accent">
            <span className="stat-label">Events received</span>
            <span className="stat-value">{count(s?.total)}</span>
            <span className="stat-sub">in the window</span>
          </div>
          <div className="stat">
            <span className="stat-label">Cards</span>
            <span className="stat-value">{count(s?.cards)}</span>
            <span className="stat-sub">distinct, by the last 4 digits</span>
          </div>
          <div className="stat">
            <span className="stat-label">Per minute</span>
            <span className="stat-value">{s ? (s.total / s.minutes).toFixed(1) : '—'}</span>
            <span className="stat-sub">average over the window</span>
          </div>
          <div className={`stat ${s && s.malformed > 0 ? 'bad' : ''}`}>
            <span className="stat-label">Malformed</span>
            <span className="stat-value">{count(s?.malformed)}</span>
            <span className="stat-sub">records that were not JSON</span>
          </div>
        </section>

        <div className="grid-2">
          <div className="card">
            <div className="card-head">
              <span className="card-title">Events received over time</span>
              <span className="card-sub">{s ? `per ${s.bucketMinutes} min` : ''}</span>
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
            <div className="card-body">{s ? asTable ? <TimelineTable data={s} /> : <TimelineChart data={s} /> : <div className="chart-empty">Loading…</div>}</div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div className="card">
              <div className="card-head">
                <span className="card-title">Top merchants</span>
                <span className="card-sub">events per merchant</span>
              </div>
              <div className="card-body">
                <Bars rows={s?.merchants ?? []} empty="No merchant field in these events" />
              </div>
            </div>
            <div className="card">
              <div className="card-head">
                <span className="card-title">Amounts</span>
                <span className="card-sub">sum per currency</span>
              </div>
              <div className="card-body">
                <Bars rows={(s?.currencies ?? []).map((c) => ({ name: `${money(c.amount, c.currency)}`, count: c.count, sub: c.currency }))} empty="No amount field in these events" />
              </div>
            </div>
            <div className="card">
              <div className="card-head">
                <span className="card-title">Producers</span>
                <span className="card-sub">from the ers-producer header</span>
                <div className="spacer" />
                <button className="tiny" onClick={openEvents}>
                  See events →
                </button>
              </div>
              <div className="card-body">
                <Bars rows={s?.producers ?? []} empty="No events in this window" />
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
