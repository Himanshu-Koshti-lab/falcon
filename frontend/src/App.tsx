import { useState } from 'react'
import { api } from './api'
import DashboardView from './components/DashboardView'
import EventsView from './components/EventsView'
import RegistrationView from './components/RegistrationView'
import Sidebar, { STATE_LABEL, TITLES, consumerTone, type View } from './components/Sidebar'
import { errorText } from './format'
import { readQuery, usePoll, writeQuery } from './hooks'

function initialView(): View {
  const v = readQuery('view')
  return v === 'events' || v === 'registration' ? v : 'dashboard'
}

export default function App() {
  const [view, setViewState] = useState<View>(initialView)
  const status = usePoll(api.status, [], 2000)
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)

  const setView = (v: View) => {
    setViewState(v)
    writeQuery({ view: v === 'dashboard' ? '' : v })
  }

  const s = status.data
  const c = s?.consumer
  const r = s?.ers.registration

  const toggleConsumer = async () => {
    setBusy(true)
    setActionError(null)
    try {
      await (c?.state === 'PAUSED' ? api.resume() : api.pause())
      await status.refresh()
    } catch (e) {
      setActionError(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="shell">
      <Sidebar view={view} onView={setView} status={s} statusError={status.error} />
      <main className="workspace">
        <header className="topbar">
          <div className="crumbs">
            <span className="crumb-root">Falcon</span>
            <span className="crumb-sep">/</span>
            <h1>{TITLES[view]}</h1>
          </div>
          {r && (
            <>
              <span className="pill" title="The event Falcon is registered for in ERS">
                <b>event</b> {r.event} v{r.version}
              </span>
              <span className="pill hide-narrow" title="The Kafka topic behind it (EDS's topic)">
                <b>topic</b> {r.topic}
              </span>
            </>
          )}
          <div className="spacer" />
          {c && (
            <>
              <span className={`badge ${consumerTone(s, null)}`} title={c.error ?? undefined}>
                <span className={`dot ${consumerTone(s, null)}`} />
                {STATE_LABEL[c.state]}
              </span>
              {c.state !== 'NO_KEY' && (
                <button onClick={toggleConsumer} disabled={busy} title="Pause stops asking ERS; events wait in Falcon's ERS consumer group until resumed">
                  {c.state === 'PAUSED' ? '▶ Resume' : '❚❚ Pause'}
                </button>
              )}
            </>
          )}
        </header>

        {status.error && !s && <div className="banner bad">Cannot reach the Falcon server: {status.error}</div>}
        {actionError && <div className="banner bad">{actionError}</div>}
        {s && !s.database.ok && <div className="banner bad">The database does not answer: {s.database.error}</div>}
        {c?.state === 'NO_KEY' && (
          <div className="banner warn">
            No ERS access key yet, so Falcon reads nothing. Register Falcon in ERS and give it the key:{' '}
            <button className="tiny" onClick={() => setView('registration')}>
              how
            </button>
          </div>
        )}
        {c?.state === 'ERROR' && <div className="banner bad">{c.error}</div>}

        {view === 'dashboard' && <DashboardView openEvents={() => setView('events')} />}
        {view === 'events' && <EventsView />}
        {view === 'registration' && <RegistrationView status={s} />}
      </main>
    </div>
  )
}
