import { useEffect, useMemo, useRef, useState } from 'react'
import { api, type Insights, type RankItem, type RankList } from '../api'
import { ago, count, money, moneyShort, percent, time } from '../format'
import { readQuery, usePoll, writeQuery } from '../hooks'
import { seriesOf, value, type Metric } from '../spending'
import { CategoryBars, Legend, MonthlyChart, RANGES } from './SpendingView'

export type Kind = 'card' | 'merchant'

export const cardLabel = (last4: string) => `•••• ${last4}`
const labelOf = (kind: Kind, key: string) => (kind === 'card' ? cardLabel(key) : key)

const WORDS = {
  card: { one: 'card', many: 'cards', other: 'merchant', search: 'Last 4 digits…', pick: 'Pick a card to see its spending.' },
  merchant: { one: 'merchant', many: 'merchants', other: 'card', search: 'Merchant name…', pick: 'Pick a merchant to see what it received.' },
} as const

interface Ranked {
  key: string
  label: string
  sub?: string | null
  count: number
  amount: number
}

/** Ranked bars, one per card or merchant. Clicking a row calls onPick with its key. */
function RankBars({ rows, metric, currency, hint, onPick }: {
  rows: Ranked[]
  metric: Metric
  currency: string | null
  hint: string
  onPick: (key: string) => void
}) {
  const shown = rows.filter((r) => r[metric] > 0).sort((a, b) => b[metric] - a[metric] || b.count - a.count)
  if (shown.length === 0) return <div className="empty">No swipes in this range</div>
  const top = Math.max(...shown.map((r) => r[metric]), 1)
  const sum = shown.reduce((s, r) => s + r[metric], 0)
  return (
    <div className="reasons rank-list">
      {shown.map((r) => (
        <button key={r.key} className="reason-row rank-row" title={`${r.label}: ${count(r.count)} swipes · ${money(r.amount, currency)}. ${hint}`} onClick={() => onPick(r.key)}>
          <span className="lbl">
            {r.label}
            {r.sub && <span className="tag">{r.sub}</span>}
          </span>
          <span className="track">
            <span className="fill" style={{ width: `${(r[metric] / top) * 100}%`, display: 'block' }} />
          </span>
          <span className="n">{value(r[metric], metric, currency, true)}</span>
          <span className="pct">{sum > 0 ? percent(r[metric] / sum, 0) : ''}</span>
        </button>
      ))}
    </div>
  )
}

/** Left: every card (or merchant) of the range, searchable, biggest spend first. */
function EntityList({ kind, list, error, selected, onSelect, months, setMonths }: {
  kind: Kind
  list: RankList | null
  error: string | null
  selected: string | null
  onSelect: (key: string) => void
  months: number
  setMonths: (m: number) => void
}) {
  const w = WORDS[kind]
  const [q, setQ] = useState('')
  const items = (list?.items ?? []).filter((i) => !q || i.key.toLowerCase().includes(q.trim().toLowerCase()) || (i.category ?? '').toLowerCase().includes(q.trim().toLowerCase()))
  return (
    <aside className="card entity-list">
      <div className="toolbar">
        <div className="search-box">
          <span className="search-icon" aria-hidden="true">
            ⌕
          </span>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={w.search} aria-label={`Search ${w.many}`} />
        </div>
        <div className="segmented" role="radiogroup" aria-label="Months">
          {RANGES.map((r) => (
            <button key={r.months} role="radio" aria-checked={months === r.months} className={months === r.months ? 'active' : ''} onClick={() => setMonths(r.months)}>
              {r.label}
            </button>
          ))}
        </div>
      </div>
      <div className="entity-count small faint">
        {list ? `${count(list.total)} ${list.total === 1 ? w.one : w.many} · last ${months} months · by spend` : 'Loading…'}
        {list && list.total > list.items.length ? ` · top ${count(list.items.length)}` : ''}
      </div>
      {error && <div className="banner bad">{error}</div>}
      <div className="entity-items" role="listbox" aria-label={w.many}>
        {items.map((i) => (
          <button key={i.key} role="option" aria-selected={i.key === selected} className={`entity-item ${i.key === selected ? 'on' : ''}`} onClick={() => onSelect(i.key)}>
            <span className="name">
              {labelOf(kind, i.key)}
              {i.category && <span className="tag">{i.category}</span>}
            </span>
            <span className="amt">{list?.currency ? moneyShort(i.amount, list.currency) : count(i.count)}</span>
            <span className="meta">
              {count(i.count)} swipes · last {ago(i.lastAt)}
            </span>
          </button>
        ))}
        {list && items.length === 0 && <div className="empty">{q ? `No ${w.many} match "${q}"` : `No swipes in the last ${months} months`}</div>}
      </div>
    </aside>
  )
}

/** Right: one card's (or merchant's) spending: per month by category, categories, the other side, recent swipes. */
function EntityDetail({ kind, item, months, onOpen }: {
  kind: Kind
  item: RankItem | null
  months: number
  onOpen: (kind: Kind, key: string) => void
}) {
  const w = WORDS[kind]
  const [metric, setMetric] = useState<Metric>('amount')
  const key = item?.key ?? null
  const filter = kind === 'card' ? { card: key, merchant: null } : { card: null, merchant: key }
  const insights = usePoll(() => (key ? api.insights(months, filter) : Promise.resolve(null)), [kind, key, months], 30_000)
  const recent = usePoll(() => (key ? api.events('', undefined, filter, 15) : Promise.resolve([])), [kind, key], 10_000)
  // Keep the last answer for the same card while a new range loads, so the page does not flash.
  const last = useRef<{ key: string | null; data: Insights | null }>({ key: null, data: null })
  if (insights.data) last.current = { key, data: insights.data }
  const d = insights.data ?? (last.current.key === key ? last.current.data : null)

  if (!item) return <div className="card empty entity-pick">{w.pick}</div>

  const series = d ? seriesOf(d) : []
  const total = d ? d.monthly.reduce((s, m) => ({ count: s.count + m.count, amount: s.amount + m.amount }), { count: 0, amount: 0 }) : null
  const topCat = d?.categories.filter((c) => c.name !== 'Uncategorized').sort((a, b) => b.amount - a.amount || b.count - a.count)[0]
  const other: Ranked[] =
    kind === 'card'
      ? (d?.merchants ?? []).map((m) => ({ key: m.name, label: m.name, count: m.count, amount: m.amount }))
      : (d?.cards ?? []).map((c) => ({ key: c.card, label: cardLabel(c.card), count: c.count, amount: c.amount }))
  const otherKind: Kind = kind === 'card' ? 'merchant' : 'card'
  const currency = d?.currency ?? null

  return (
    <section className="entity-detail">
      <div className="card toolbar entity-head">
        <span className="entity-title">{labelOf(kind, item.key)}</span>
        {item.category && <span className="tag">{item.category}</span>}
        <span className="small faint">last swipe {ago(item.lastAt)}</span>
        <div className="spacer" />
        <div className="segmented" role="radiogroup" aria-label="Measure">
          <button role="radio" aria-checked={metric === 'count'} className={metric === 'count' ? 'active' : ''} onClick={() => setMetric('count')}>
            Swipes
          </button>
          <button role="radio" aria-checked={metric === 'amount'} className={metric === 'amount' ? 'active' : ''} onClick={() => setMetric('amount')}>
            Spend
          </button>
        </div>
      </div>

      {insights.error && <div className="banner bad">{insights.error}</div>}

      <section className="stats four" style={{ padding: 0 }}>
        <div className="stat accent">
          <span className="stat-label">{kind === 'card' ? 'Spent' : 'Received'}</span>
          <span className="stat-value">{total && currency ? moneyShort(total.amount, currency) : '—'}</span>
          <span className="stat-sub">last {months} months</span>
        </div>
        <div className="stat">
          <span className="stat-label">Swipes</span>
          <span className="stat-value">{count(total?.count)}</span>
          <span className="stat-sub">last {months} months</span>
        </div>
        <div className="stat">
          <span className="stat-label">Average swipe</span>
          <span className="stat-value">{total && total.count > 0 ? money(total.amount / total.count, currency) : '—'}</span>
          <span className="stat-sub">{currency ? `in ${currency}` : ' '}</span>
        </div>
        <div className="stat">
          <span className="stat-label">{kind === 'card' ? 'Top category' : `${d?.cardsTotal === 1 ? 'Card' : 'Cards'} that paid`}</span>
          <span className="stat-value">{kind === 'card' ? (topCat?.name ?? '—') : count(d?.cardsTotal)}</span>
          <span className="stat-sub">
            {kind === 'card'
              ? topCat && total && total.amount > 0
                ? `${percent(topCat.amount / total.amount, 0)} of the spend`
                : 'by spend'
              : 'distinct, by the last 4 digits'}
          </span>
        </div>
      </section>

      <div className="grid-2">
        <div className="card">
          <div className="card-head">
            <span className="card-title">{metric === 'count' ? 'Swipes per month' : 'Spend per month'}</span>
            <span className="card-sub">by category{metric === 'amount' && currency ? `, ${currency}` : ''}</span>
          </div>
          <div className="card-body">
            {!d ? (
              <div className="chart-empty">Loading…</div>
            ) : (
              <>
                {series.length > 0 && <Legend series={series} />}
                <MonthlyChart data={d} series={series} metric={metric} />
              </>
            )}
          </div>
        </div>
        <div className="card">
          <div className="card-head">
            <span className="card-title">{kind === 'card' ? 'Where it was spent' : 'Cards that paid'}</span>
            <span className="card-sub">{kind === 'card' ? 'merchants that received the swipes' : 'by the last 4 digits'}</span>
          </div>
          <div className="card-body">
            {d ? (
              <RankBars rows={other} metric={metric} currency={currency} hint={`Click to open this ${w.other}`} onPick={(k) => onOpen(otherKind, k)} />
            ) : (
              <div className="empty">Loading…</div>
            )}
          </div>
        </div>
      </div>

      <div className="grid-2">
        <div className="card">
          <div className="card-head">
            <span className="card-title">Recent swipes</span>
            <span className="card-sub">newest first · refreshes every 10 s</span>
          </div>
          <div className="table-wrap" style={{ maxHeight: 360 }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Received</th>
                  <th>{kind === 'card' ? 'Merchant' : 'Card'}</th>
                  <th className="num">Amount</th>
                </tr>
              </thead>
              <tbody>
                {(recent.data ?? []).map((x) => {
                  const r = x.data ?? {}
                  const last4 = typeof r.cardLast4 === 'string' ? r.cardLast4 : typeof r.cardNumber === 'string' ? r.cardNumber.slice(-4) : null
                  const merchant = typeof r.merchant === 'string' ? r.merchant : null
                  const link = kind === 'card' ? merchant : last4
                  return (
                    <tr key={x.id}>
                      <td className="when">{time(x.receivedAt)}</td>
                      <td>
                        {link ? (
                          <button className="link" onClick={() => onOpen(otherKind, link)}>
                            {labelOf(otherKind, link)}
                          </button>
                        ) : (
                          <span className="faint">—</span>
                        )}
                      </td>
                      <td className="num mono-num">{typeof r.amount === 'number' ? money(r.amount, typeof r.currency === 'string' ? r.currency : null) : '—'}</td>
                    </tr>
                  )
                })}
                {recent.data && recent.data.length === 0 && (
                  <tr>
                    <td colSpan={3} className="empty">
                      No swipes yet
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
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
    </section>
  )
}

/** The Cards or the Merchants view: the list on the left, the chosen one's spending on the right. */
export default function EntityView({ kind, onOpen }: { kind: Kind; onOpen: (kind: Kind, key: string) => void }) {
  const [months, setMonths] = useState(6)
  const [selected, setSelected] = useState<string | null>(() => readQuery(kind) || null)
  const list = usePoll(() => (kind === 'card' ? api.cards(months) : api.merchants(months)), [kind, months], 30_000)
  const lastList = useRef<RankList | null>(null)
  if (list.data) lastList.current = list.data
  const data = list.data ?? lastList.current

  const select = (key: string) => {
    setSelected(key)
    writeQuery({ [kind]: key })
  }

  // Nothing chosen yet: open the biggest spender, so the page is never blank.
  useEffect(() => {
    if (!selected && data?.items[0]) select(data.items[0].key)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, selected])

  const item = useMemo(() => {
    if (!selected) return null
    return data?.items.find((i) => i.key === selected) ?? { key: selected, category: null, count: 0, amount: 0, lastAt: null }
  }, [data, selected])

  return (
    <div className="scroll">
      <div className="page entity">
        <EntityList kind={kind} list={data} error={list.error} selected={selected} onSelect={select} months={months} setMonths={setMonths} />
        <EntityDetail kind={kind} item={item} months={months} onOpen={onOpen} />
      </div>
    </div>
  )
}
