import { Fragment, useEffect, useState } from 'react'
import { api, type EventRow } from '../api'
import { count, errorText, money, time } from '../format'
import { usePoll } from '../hooks'

const PAGE = 50

function preview(data: EventRow['data']) {
  if (!data) return <span className="faint">not JSON</span>
  return Object.entries(data).map(([k, v], i) => (
    <Fragment key={k}>
      {i > 0 && ' · '}
      <span className="k">{k}</span> {typeof v === 'object' ? JSON.stringify(v) : String(v)}
    </Fragment>
  ))
}

/** Newest first, refreshed every 3 s while on the first page. Click a row for the whole record. */
export default function EventsView() {
  const [input, setInput] = useState('')
  const [q, setQ] = useState('')
  const [older, setOlder] = useState<EventRow[]>([])
  const [olderDone, setOlderDone] = useState(false)
  const [loadingOlder, setLoadingOlder] = useState(false)
  const [olderError, setOlderError] = useState<string | null>(null)
  const [open, setOpen] = useState<number | null>(null)
  const page = usePoll(() => api.events(q), [q], 3000)

  useEffect(() => {
    const t = setTimeout(() => setQ(input.trim()), 300)
    return () => clearTimeout(t)
  }, [input])

  useEffect(() => {
    setOlder([])
    setOlderDone(false)
  }, [q])

  const first = page.data ?? []
  const firstIds = new Set(first.map((r) => r.id))
  const rows = [...first, ...older.filter((r) => !firstIds.has(r.id))]

  const loadOlder = async () => {
    const last = rows[rows.length - 1]
    if (!last) return
    setLoadingOlder(true)
    setOlderError(null)
    try {
      const more = await api.events(q, last.id)
      setOlder((o) => [...o, ...more])
      if (more.length < PAGE) setOlderDone(true)
    } catch (e) {
      setOlderError(errorText(e))
    } finally {
      setLoadingOlder(false)
    }
  }

  return (
    <div className="scroll">
      <div className="page">
        <div className="card">
          <div className="toolbar">
            <div className="search-box">
              <span className="search-icon" aria-hidden="true">
                ⌕
              </span>
              <input value={input} onChange={(e) => setInput(e.target.value)} placeholder="Search the event data (merchant, last 4, …)" aria-label="Search events" />
              {input && (
                <button className="icon tiny" onClick={() => setInput('')} aria-label="Clear search">
                  ✕
                </button>
              )}
            </div>
            <div className="spacer" />
            <span className="live-dot" title="Refreshes every 3 seconds" />
          </div>
          {page.error && <div className="banner bad">{page.error}</div>}
          {olderError && <div className="banner bad">{olderError}</div>}
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Received</th>
                  <th>Card</th>
                  <th>Merchant</th>
                  <th className="num">Amount</th>
                  <th className="hide-narrow">Data</th>
                  <th className="num hide-narrow">Partition · offset</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((x) => {
                  const d = x.data ?? {}
                  return (
                    <Fragment key={x.id}>
                      <tr className={`row ${open === x.id ? 'open' : ''}`} onClick={() => setOpen(open === x.id ? null : x.id)}>
                        <td className="when">{time(x.receivedAt)}</td>
                        <td className="pan">
                          {typeof d.cardNumber === 'string' ? d.cardNumber : typeof d.cardLast4 === 'string' ? `•••• ${d.cardLast4}` : <span className="faint">—</span>}
                        </td>
                        <td className="ellip">{typeof d.merchant === 'string' ? d.merchant : <span className="faint">—</span>}</td>
                        <td className="num mono-num">{typeof d.amount === 'number' ? money(d.amount, typeof d.currency === 'string' ? d.currency : null) : '—'}</td>
                        <td className="json-cell hide-narrow">{preview(x.data)}</td>
                        <td className="num mono-num muted hide-narrow">
                          {x.partition} · {x.offset}
                        </td>
                      </tr>
                      {open === x.id && (
                        <tr className="detail">
                          <td colSpan={6}>
                            <div className="kv wide">
                              <span className="k">Event</span>
                              <span className="v">
                                {x.event} {x.version ? `v${x.version}` : '(no version header)'}
                              </span>
                              <span className="k">Producer</span>
                              <span className="v">{x.producer ?? 'not written through ERS'}</span>
                              <span className="k">Kafka time</span>
                              <span className="v">{time(x.eventTime)}</span>
                              <span className="k">Kafka</span>
                              <span className="v">
                                partition {x.partition}, offset {x.offset}
                              </span>
                              <span className="k">Data</span>
                              <pre className="code" style={{ margin: 0 }}>
                                {x.data ? JSON.stringify(x.data, null, 2) : 'not a JSON object (malformed)'}
                              </pre>
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  )
                })}
                {page.data && rows.length === 0 && (
                  <tr>
                    <td colSpan={6} className="empty">
                      No events{q ? ' match this search' : ' yet'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
            {page.data && rows.length >= PAGE && !olderDone && (
              <div className="more">
                <button onClick={loadOlder} disabled={loadingOlder}>
                  {loadingOlder ? 'Loading…' : `Load ${PAGE} older`}
                </button>
              </div>
            )}
          </div>
          <div className="status-line">
            Showing {count(rows.length)} event{rows.length === 1 ? '' : 's'}, newest first · sensitive fields are masked before they are stored
          </div>
        </div>
      </div>
    </div>
  )
}
