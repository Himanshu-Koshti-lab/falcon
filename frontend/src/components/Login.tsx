import { useEffect, useRef, useState, type FormEvent } from 'react'
import { auth, HEIMDALL_SIGN_IN_URL, HEIMDALL_SIGN_OUT_URL, type DevAccount, type Me } from '../api'
import { ThemeSwitch } from '../theme'

/** Why the last Heimdall sign-in came back without a session (?signin=… from /api/auth/callback). */
const MESSAGES: Record<string, string> = {
  cancelled: 'Sign-in was cancelled at Heimdall.',
  expired: 'That sign-in expired or was opened in another browser: please try again.',
  failed: 'Heimdall sign-in did not complete: please try again.',
  unavailable: 'Heimdall cannot be reached right now: sign in with your password, or try again in a moment.',
}

/** The only page shown until someone signs in: a Falcon password login, or "Sign in with Heimdall". */
export default function Login({ onLogin, notice }: { onLogin: (me: Me) => void; notice?: string }) {
  const q = new URLSearchParams(window.location.search)
  const reason = q.get('signin')
  const sub = q.get('sub')

  const [login, setLogin] = useState('')
  // The password is read from the field only at submit, never kept in React state, and cleared right away.
  const passwordRef = useRef<HTMLInputElement>(null)
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  const [heimdall, setHeimdall] = useState(false)
  const [heimdallUser, setHeimdallUser] = useState<string | null>(null)
  const [devAccounts, setDevAccounts] = useState<DevAccount[]>([])

  useEffect(() => {
    auth
      .options()
      .then((o) => {
        setHeimdall(o.heimdall)
        setHeimdallUser(o.heimdallSession?.username ?? null)
      })
      .catch(() => setHeimdall(false))
    auth.devAccounts().then(setDevAccounts)
  }, [])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const field = passwordRef.current
    const secret = field?.value ?? ''
    if (field) field.value = ''
    await signIn(login.trim(), secret)
  }

  async function signIn(name: string, secret: string) {
    setPending(true)
    setError('')
    try {
      onLogin(await auth.login(name, secret))
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setPending(false)
    }
  }

  const banner = error ? (
    <div role="alert" className="banner bad">
      {error}
    </div>
  ) : reason === 'not-allowed' ? (
    <div role="alert" className="banner bad">
      Your Heimdall account is not in Falcon yet. Ask a Falcon admin to add it with this id:
      <code className="sub-id">{sub}</code>
    </div>
  ) : reason ? (
    <div role="alert" className="banner bad">
      {MESSAGES[reason] ?? MESSAGES.failed}
    </div>
  ) : notice ? (
    <div className="banner warn">{notice}</div>
  ) : heimdallUser ? (
    <div role="status" className="banner ok signed-out">
      <span>
        Signed out of Falcon. You&apos;re still signed in to Heimdall as <b>{heimdallUser}</b>.
      </span>
      <a href={HEIMDALL_SIGN_OUT_URL} title="On a shared computer: also end the Heimdall session, so the next person has to type a password">
        Sign out of Heimdall too
      </a>
    </div>
  ) : null

  return (
    <div className="login-screen">
      <ThemeSwitch className="login-theme" />
      <form className="login-card card" onSubmit={submit} aria-labelledby="login-title">
        <div className="login-brand">
          <img src="/favicon.svg" alt="" width={40} height={40} />
          <div>
            <h1 id="login-title" className="login-title">
              Falcon
            </h1>
            <div className="muted small">Card-swipe consumer: events from EDS, read through ERS</div>
          </div>
        </div>
        {banner}
        <label className="field">
          <span>Username or email</span>
          <input value={login} onChange={(e) => setLogin(e.target.value)} autoComplete="username" autoCapitalize="none" spellCheck={false} required autoFocus disabled={pending} />
        </label>
        <label className="field">
          <span>Password</span>
          <input type="password" ref={passwordRef} autoComplete="current-password" required disabled={pending} />
        </label>
        <button className="primary" type="submit" disabled={pending}>
          {pending ? 'Signing in…' : 'Sign in'}
        </button>
        {heimdall && (
          <>
            <div className="login-or" aria-hidden="true">
              <span>or</span>
            </div>
            <a className="button sso" href={HEIMDALL_SIGN_IN_URL} aria-disabled={pending}>
              <span className="sso-mark" aria-hidden="true">
                ᚺ
              </span>
              Sign in with Heimdall
            </a>
          </>
        )}
        <p className="muted small login-note">
          Ask a Falcon admin for an account{heimdall ? ', or to let your Heimdall account in' : ''}. Five wrong passwords lock a login for 15 minutes.
        </p>
        {devAccounts.length > 0 && (
          <div className="dev-login">
            <div className="dev-login-head">
              <span className="tag accent">dev</span>
              <span className="muted small">Quick login · FALCON_DEV_LOGIN is on</span>
            </div>
            {devAccounts.map((a) => (
              <button
                type="button"
                className="dev-account"
                key={a.username}
                disabled={pending}
                onClick={() => {
                  setLogin(a.username)
                  void signIn(a.username, a.password)
                }}
              >
                <span className="avatar small">{a.username.slice(0, 1).toUpperCase()}</span>
                <span className="dev-cred">
                  <span>
                    <b>{a.username}</b>
                    <span className={`tag role ${a.role === 'admin' ? 'accent' : ''}`}>{a.role}</span>
                  </span>
                  <code className="dev-login-pass">{a.password}</code>
                </span>
                <span className="dev-go">→</span>
              </button>
            ))}
            <p className="muted small login-note">Development only: never turn this on where others can reach Falcon.</p>
          </div>
        )}
      </form>
    </div>
  )
}
