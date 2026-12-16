import { useEffect, useState } from 'react'
import type { Me, Status } from '../api'
import { ago, count } from '../format'
import { ThemeSwitch, ThemeToggle } from '../theme'

export type View = 'dashboard' | 'spending' | 'events' | 'registration' | 'users' | 'account'

export const TITLES: Record<View, string> = {
  dashboard: 'Dashboard',
  spending: 'Spending',
  events: 'Events',
  registration: 'ERS registration',
  users: 'Users',
  account: 'Account',
}

type NavItem = { id: View; glyph: string; hint: string }

const ADMIN_NAV: NavItem[] = [{ id: 'users', glyph: '⚇', hint: 'Who may use Falcon, and as what' }]

const NAV: NavItem[] = [
  { id: 'dashboard', glyph: '◰', hint: 'Events received over time, merchants, amounts' },
  { id: 'spending', glyph: '▥', hint: 'Swipes and spend per month, by category (grocery, fuel, dining…)' },
  { id: 'events', glyph: '≡', hint: 'Every event received from ERS, newest first' },
  { id: 'registration', glyph: '⚿', hint: 'What Falcon may read: the ERS registration and its fields' },
]

const KEY = 'falcon.sidebar'

function initiallyCollapsed() {
  try {
    return localStorage.getItem(KEY) === 'collapsed'
  } catch {
    return false
  }
}

export function consumerTone(s: Status | null, error: string | null) {
  if (!s) return error ? 'bad' : 'none'
  return { RUNNING: 'ok', PAUSED: 'warn', STARTING: 'warn', WAITING_DB: 'bad', REVOKED: 'bad', NO_KEY: 'idle', ERROR: 'bad' }[s.consumer.state] ?? 'none'
}

export const STATE_LABEL: Record<Status['consumer']['state'], string> = {
  RUNNING: 'consuming',
  PAUSED: 'paused',
  STARTING: 'starting',
  WAITING_DB: 'waiting for database',
  REVOKED: 'revoked in ERS',
  NO_KEY: 'no ERS key',
  ERROR: 'error',
}

/** Left rail: brand, views, the consumer's state, the signed-in session, theme. Collapses to icons (button or the [ key). */
export default function Sidebar({
  view,
  onView,
  status,
  statusError,
  me,
  onSignOut,
}: {
  view: View
  onView: (v: View) => void
  status: Status | null
  statusError: string | null
  me: Me
  onSignOut: () => void
}) {
  const admin = me.role === 'admin'
  const [collapsed, setCollapsed] = useState(initiallyCollapsed)
  const toggle = () =>
    setCollapsed((c) => {
      try {
        localStorage.setItem(KEY, c ? 'expanded' : 'collapsed')
      } catch {
        // storage blocked: the choice lasts for this page only
      }
      return !c
    })

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (e.key !== '[' || e.ctrlKey || e.metaKey || e.altKey || t.closest('input, textarea, select, [contenteditable]')) return
      toggle()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const c = status?.consumer
  return (
    <aside className={`sidebar ${collapsed ? 'collapsed' : ''}`} aria-label="Sidebar">
      <div className="sb-brand">
        <img src="/favicon.svg" alt="Falcon" className="sb-logo" width={32} height={32} title={collapsed ? 'Falcon · card-swipe consumer' : undefined} />
        <div className="sb-brand-text">
          <div className="sb-title">Falcon</div>
          <div className="sb-sub">Card-swipe consumer</div>
        </div>
        <button className="icon sb-toggle" onClick={toggle} aria-expanded={!collapsed} aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} title={`${collapsed ? 'Expand' : 'Collapse'} sidebar  [`}>
          <Chevron left={!collapsed} />
        </button>
      </div>

      <div className="sb-groups">
        {[
          { label: 'Views', items: NAV },
          ...(admin ? [{ label: 'Admin', items: ADMIN_NAV }] : []),
        ].map((g) => (
          <div key={g.label} className="sb-group">
            <div className="sb-section">
              <span>{g.label}</span>
            </div>
            <nav className="sb-nav" aria-label={g.label}>
              {g.items.map((n) => (
                <button key={n.id} className={`nav-item ${view === n.id ? 'active' : ''}`} onClick={() => onView(n.id)} title={collapsed ? TITLES[n.id] : n.hint} aria-label={TITLES[n.id]}>
                  <span className="nav-glyph">{n.glyph}</span>
                  <span className="nav-label">{TITLES[n.id]}</span>
                </button>
              ))}
            </nav>
          </div>
        ))}
      </div>

      <div className="sb-foot">
        <div className="consumer-box" title={c?.error ?? statusError ?? undefined}>
          <div className="row">
            <span className={`dot ${consumerTone(status, statusError)}`} />
            <span className="strong">Consumer</span>
            <span className="v">{c ? STATE_LABEL[c.state] : statusError ? 'unreachable' : '…'}</span>
          </div>
          <div className="row">
            <span className="k">received</span>
            <span className="v" title="Since Falcon started">
              {count(c?.received)}
            </span>
          </div>
          <div className="row">
            <span className="k">lag</span>
            <span className="v" title="Records on the topic Falcon's group has not committed yet">
              {c?.lag == null ? '—' : count(c.lag)}
            </span>
          </div>
          <div className="row">
            <span className="k">last event</span>
            <span className="v">{ago(c?.lastEventAt ?? null)}</span>
          </div>
        </div>
        <div className="sb-user" title={collapsed ? `${me.username} (${me.role})` : undefined}>
          <span className="avatar">{me.username.slice(0, 1).toUpperCase()}</span>
          <div className="sb-user-main">
            <div className="sb-user-name">
              {me.username}
              <span className={`tag role ${admin ? 'accent' : ''}`}>{me.role}</span>
            </div>
            <div className="sb-user-cap">{admin ? 'Full access & users' : 'Read-only access'}</div>
          </div>
        </div>
        {collapsed ? <ThemeToggle /> : <ThemeSwitch />}
        <div className="sb-actions">
          <button className={view === 'account' ? 'active' : ''} onClick={() => onView('account')}>
            Account
          </button>
          <button className="sb-signout" onClick={onSignOut}>
            Sign out
          </button>
        </div>
      </div>
    </aside>
  )
}

function Chevron({ left }: { left: boolean }) {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="4" width="18" height="16" rx="2.5" />
      <path d="M9 4v16" />
      <path d={left ? 'M16 10l-2 2 2 2' : 'M13 10l2 2-2 2'} />
    </svg>
  )
}
