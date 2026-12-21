import { useCallback, useEffect, useState } from 'react'
import { api, auth, SIGNED_OUT, type Me } from './api'
import DashboardView from './components/DashboardView'
import EntityView, { type Kind } from './components/EntityView'
import EventsView from './components/EventsView'
import SpendingView from './components/SpendingView'
import Login from './components/Login'
import UserMenu from './components/UserMenu'
import RegistrationView from './components/RegistrationView'
import Sidebar, { STATE_LABEL, TITLES, consumerTone, type View } from './components/Sidebar'
import { AccountView, UsersView } from './components/UsersView'
import { Toast, type Notify } from './components/ui'
import { errorText } from './format'
import { readQuery, usePoll, writeQuery } from './hooks'
import AboutButton from './components/About'

function initialView(admin: boolean): View {
  const v = readQuery('view')
  if (v === 'users') return admin ? v : 'dashboard'
  return v === 'spending' || v === 'cards' || v === 'merchants' || v === 'events' || v === 'registration' || v === 'account' ? v : 'dashboard'
}

/** Sign-in gate, as in EDS and PGaas: the console is only rendered for a signed-in user. */
export default function App() {
  // undefined: still asking the server; null: signed out.
  const [me, setMe] = useState<Me | null | undefined>(undefined)
  const [notice, setNotice] = useState<string>()

  useEffect(() => {
    auth
      .me()
      .then((m) => {
        // Back from Heimdall: drop ?signin=… / ?sub=… from the address once signed in.
        if (readQuery('signin')) writeQuery({ signin: '', sub: '' })
        setMe(m)
      })
      .catch(() => setMe(null))
    const signedOut = () => {
      setMe(null)
      setNotice('Your session ended. Please sign in again.')
    }
    window.addEventListener(SIGNED_OUT, signedOut)
    return () => window.removeEventListener(SIGNED_OUT, signedOut)
  }, [])

  if (me === undefined)
    return (
      <div className="login-screen">
        <p className="muted">
          connecting<span className="cursor" />
        </p>
      </div>
    )
  if (me === null)
    return (
      <Login
        notice={notice}
        onLogin={(m) => {
          setNotice(undefined)
          setMe(m)
        }}
      />
    )
  return (
    <Console
      key={me.id}
      me={me}
      onSignOut={() => {
        // Sign out of Falcon only, like apps that use "Sign in with Google". After a Heimdall sign-in the sign-in page
        // says who is still signed in at Heimdall and offers "Sign out of Heimdall too".
        void auth.logout().finally(() => {
          setNotice(undefined)
          setMe(null)
        })
      }}
    />
  )
}

function Console({ me, onSignOut }: { me: Me; onSignOut: () => void }) {
  const admin = me.role === 'admin'
  const [view, setViewState] = useState<View>(() => initialView(admin))
  const [toast, setToast] = useState<{ message: string; tone: 'ok' | 'bad' } | null>(null)
  const notify: Notify = useCallback((message, tone = 'ok') => setToast({ message, tone }), [])
  const status = usePoll(api.status, [], 2000)
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)

  const setView = (v: View) => {
    setViewState(v)
    writeQuery({ view: v === 'dashboard' ? '' : v })
  }
  // From a card to a merchant it was spent at, and back.
  const open = (kind: Kind, key: string) => {
    writeQuery({ [kind]: key })
    setView(kind === 'card' ? 'cards' : 'merchants')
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
      <Sidebar view={view} onView={setView} status={s} statusError={status.error} me={me} />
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
              {c.state !== 'NO_KEY' && admin && (
                <button onClick={toggleConsumer} disabled={busy} title="Pause stops asking ERS; events wait in Falcon's ERS consumer group until resumed">
                  {c.state === 'PAUSED' ? '▶ Resume' : '❚❚ Pause'}
                </button>
              )}
            </>
          )}
          <AboutButton />
          <UserMenu me={me} onAccount={() => setView('account')} onSignOut={onSignOut} />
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
        {view === 'spending' && <SpendingView />}
        {view === 'cards' && <EntityView key="card" kind="card" onOpen={open} />}
        {view === 'merchants' && <EntityView key="merchant" kind="merchant" onOpen={open} />}
        {view === 'events' && <EventsView />}
        {view === 'registration' && <RegistrationView status={s} />}
        {view === 'users' && admin && <UsersView me={me} notify={notify} />}
        {view === 'account' && <AccountView me={me} />}
      </main>
      {toast && <Toast message={toast.message} tone={toast.tone} onClose={() => setToast(null)} />}
    </div>
  )
}
