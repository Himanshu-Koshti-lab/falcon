import { SIGN_IN_URL } from '../api'
import { ThemeSwitch } from '../theme'

/** Why the last sign-in came back without a session (?signin=… from /api/auth/callback). */
const MESSAGES: Record<string, string> = {
  cancelled: 'Sign-in was cancelled at Heimdall.',
  expired: 'That sign-in expired or was opened in another browser: please try again.',
  failed: 'Heimdall sign-in did not complete: please try again.',
  unavailable: 'Heimdall cannot be reached right now: please try again in a moment.',
}

/** The only page shown until someone signs in. Falcon keeps no passwords: accounts live in Heimdall. */
export default function Login({ notice }: { notice?: string }) {
  const q = new URLSearchParams(window.location.search)
  const reason = q.get('signin')
  const sub = q.get('sub')

  return (
    <div className="login-screen">
      <ThemeSwitch className="login-theme" />
      <div className="login-card card" aria-labelledby="login-title">
        <div className="login-brand">
          <img src="/favicon.svg" alt="" width={40} height={40} />
          <div>
            <h1 id="login-title" className="login-title">
              Falcon
            </h1>
            <div className="muted small">Card-swipe consumer: events from EDS, read through ERS</div>
          </div>
        </div>
        {notice && !reason && <div className="banner warn">{notice}</div>}
        {reason === 'not-allowed' ? (
          <div role="alert" className="banner bad">
            Your Heimdall account is not in Falcon yet. Ask a Falcon admin to add it with this id:
            <code className="sub-id">{sub}</code>
          </div>
        ) : (
          reason && (
            <div role="alert" className="banner bad">
              {MESSAGES[reason] ?? MESSAGES.failed}
            </div>
          )
        )}
        <a className="button primary sso" href={SIGN_IN_URL}>
          <span className="sso-mark" aria-hidden="true">
            ᚺ
          </span>
          Sign in with Heimdall
        </a>
        <p className="muted small login-note">Falcon keeps no passwords: you sign in with your Heimdall account. An admin decides who may use Falcon and whether as viewer or admin.</p>
      </div>
    </div>
  )
}
