import { useRef, useState, type FormEvent } from 'react'
import { auth, users, type Kind, type Me, type Role, type User } from '../api'
import { errorText, time } from '../format'
import { usePoll } from '../hooks'
import { Confirm, Modal, type Notify } from './ui'

const label = (u: User) => u.name || u.username || u.note || u.sub || u.id

/** Admins: who may use Falcon and as what. Password logins and Heimdall accounts, in one list. */
export function UsersView({ me, notify }: { me: Me; notify: Notify }) {
  const list = usePoll(users.list, [])
  const [adding, setAdding] = useState(false)
  const [resetting, setResetting] = useState<User | null>(null)
  const [removing, setRemoving] = useState<User | null>(null)
  const [pending, setPending] = useState(false)

  const setRole = async (u: User, role: Role) => {
    setPending(true)
    try {
      await users.setRole(u.id, role)
      notify(`${label(u)} is now ${role}`)
    } catch (e) {
      notify(errorText(e), 'bad')
    } finally {
      await list.refresh()
      setPending(false)
    }
  }

  return (
    <div className="main">
      <div className="card list">
        <div className="list-head">
          <span className="list-title">Users</span>
          <span className="muted small">viewer: read-only · admin: also the consumer and users</span>
          <div className="spacer" />
          <button className="primary" onClick={() => setAdding(true)}>
            + Add user
          </button>
        </div>
        {list.error && <div className="banner bad">{list.error}</div>}
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>User</th>
                <th>Signs in with</th>
                <th>Role</th>
                <th>Status</th>
                <th>Last sign-in</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {list.data?.map((u) => (
                <tr key={u.id}>
                  <td>
                    <span className="avatar small" style={{ marginRight: 10 }}>
                      {label(u).slice(0, 1).toUpperCase()}
                    </span>
                    <b>{label(u)}</b>
                    {u.id === me.id && <span className="faint"> (you)</span>}
                    <div className="muted small" style={{ marginLeft: 34 }}>
                      {[u.name ? u.username : null, u.email].filter(Boolean).join(' · ')}
                      {u.kind === 'heimdall' && (
                        <>
                          {u.username || u.email ? ' · ' : ''}
                          <code title="Heimdall account id (sub)">{u.sub}</code>
                        </>
                      )}
                    </div>
                  </td>
                  <td>
                    <KindTag kind={u.kind} />
                  </td>
                  <td>
                    <select className="status-select" value={u.role} disabled={pending} aria-label={`Role of ${label(u)}`} onChange={(e) => setRole(u, e.target.value as Role)}>
                      <option value="viewer">viewer</option>
                      <option value="admin">admin</option>
                    </select>
                  </td>
                  <td>{u.locked ? <span className="badge bad">locked</span> : <span className="badge ok">active</span>}</td>
                  <td className="when">{u.lastLoginAt ? time(u.lastLoginAt) : <span className="badge warn">not yet</span>}</td>
                  <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                    {u.kind === 'password' && (
                      <button className="tiny" onClick={() => setResetting(u)}>
                        Reset password
                      </button>
                    )}{' '}
                    {u.id !== me.id && (
                      <button className="tiny danger" onClick={() => setRemoving(u)}>
                        Remove
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="status-line">
          Password logins: bcrypt hashes, passwords sent only encrypted, five wrong passwords lock a login for 15 minutes (a reset unlocks it). Heimdall accounts: Falcon keeps no password; name and email are refreshed from Heimdall at every sign-in.
        </div>
      </div>

      {adding && (
        <AddUser
          onClose={() => setAdding(false)}
          onDone={async (name) => {
            await list.refresh()
            notify(`Added ${name}`)
          }}
        />
      )}
      {resetting && (
        <PasswordDialog
          title={`New password for ${label(resetting)}`}
          sub={`${label(resetting)} is signed out everywhere`}
          onClose={() => setResetting(null)}
          onSave={async (pw) => {
            await users.setPassword(resetting.id, pw)
            await list.refresh()
            notify(`Password of ${label(resetting)} changed; they were signed out`)
          }}
        />
      )}
      {removing && (
        <Confirm
          title={`Remove ${label(removing)} from Falcon?`}
          action="Remove user"
          onClose={() => setRemoving(null)}
          onConfirm={async () => {
            await users.remove(removing.id)
            await list.refresh()
            notify(`Removed ${label(removing)}`)
          }}
        >
          <p>
            They are signed out and can no longer sign in to Falcon.
            {removing.kind === 'heimdall' && ' Their Heimdall account stays.'}
          </p>
        </Confirm>
      )}
    </div>
  )
}

function KindTag({ kind }: { kind: Kind }) {
  return kind === 'heimdall' ? <span className="tag accent">Heimdall</span> : <span className="tag">password</span>
}

function AddUser({ onClose, onDone }: { onClose: () => void; onDone: (name: string) => Promise<void> }) {
  const [kind, setKind] = useState<Kind>('password')
  const [username, setUsername] = useState('')
  const [email, setEmail] = useState('')
  const [name, setName] = useState('')
  const [sub, setSub] = useState('')
  const [note, setNote] = useState('')
  const [role, setRole] = useState<Role>('viewer')
  const passwordRef = useRef<HTMLInputElement>(null)
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setPending(true)
    setError('')
    try {
      if (kind === 'password') {
        const field = passwordRef.current
        const password = field?.value ?? ''
        if (field) field.value = ''
        await users.addPassword({ username: username.trim(), email: email.trim(), name: name.trim(), password, role })
        await onDone(name.trim() || username.trim())
      } else {
        await users.addHeimdall(sub.trim(), role, note.trim())
        await onDone(note.trim() || sub.trim())
      }
      onClose()
    } catch (err) {
      setError(errorText(err))
      setPending(false)
    }
  }

  return (
    <Modal title="Add user" onClose={onClose}>
      <form className="modal-form" onSubmit={submit}>
        <div className="seg" role="radiogroup" aria-label="Signs in with">
          <button type="button" role="radio" aria-checked={kind === 'password'} className={kind === 'password' ? 'active' : ''} onClick={() => setKind('password')} disabled={pending}>
            Password login
          </button>
          <button type="button" role="radio" aria-checked={kind === 'heimdall'} className={kind === 'heimdall' ? 'active' : ''} onClick={() => setKind('heimdall')} disabled={pending}>
            Heimdall account
          </button>
        </div>
        {kind === 'password' ? (
          <>
            <label className="field">
              Username
              <input autoFocus value={username} onChange={(e) => setUsername(e.target.value)} required pattern="[a-z][a-z0-9._\-]{2,31}" title="3-32 characters: lowercase letters, digits, '.', '_' or '-', starting with a letter" autoComplete="off" spellCheck={false} disabled={pending} />
            </label>
            <label className="field">
              Email <span className="hint">optional; may be typed instead of the username</span>
              <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={254} autoComplete="off" spellCheck={false} disabled={pending} />
            </label>
            <label className="field">
              Name <span className="hint">optional</span>
              <input value={name} onChange={(e) => setName(e.target.value)} maxLength={128} autoComplete="off" disabled={pending} />
            </label>
            <label className="field">
              Password <span className="hint">at least 12 characters</span>
              <input type="password" ref={passwordRef} required minLength={12} autoComplete="new-password" disabled={pending} />
            </label>
          </>
        ) : (
          <>
            <label className="field">
              Heimdall id (sub) <span className="hint">shown to them on Falcon&apos;s sign-in page, or in Heimdall&apos;s Users list</span>
              <input autoFocus value={sub} onChange={(e) => setSub(e.target.value)} required maxLength={64} placeholder="d2e88d69-8c14-4b96-957a-c94d840352c0" autoComplete="off" spellCheck={false} disabled={pending} />
            </label>
            <label className="field">
              Note <span className="hint">optional, until their first sign-in shows the name</span>
              <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={128} placeholder="e.g. Rhea, payments team" autoComplete="off" disabled={pending} />
            </label>
          </>
        )}
        <label className="field">
          Role
          <select value={role} onChange={(e) => setRole(e.target.value as Role)} disabled={pending}>
            <option value="viewer">viewer: read-only</option>
            <option value="admin">admin: also pause the consumer and manage users</option>
          </select>
        </label>
        {error && <div className="banner bad">{error}</div>}
        <div className="modal-actions">
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button className="primary" type="submit" disabled={pending}>
            {pending ? 'Adding…' : 'Add user'}
          </button>
        </div>
      </form>
    </Modal>
  )
}

function PasswordDialog({ title, sub, onClose, onSave }: { title: string; sub: string; onClose: () => void; onSave: (password: string) => Promise<void> }) {
  const ref = useRef<HTMLInputElement>(null)
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const pw = ref.current?.value ?? ''
    if (ref.current) ref.current.value = ''
    setPending(true)
    setError('')
    try {
      await onSave(pw)
      onClose()
    } catch (err) {
      setError(errorText(err))
      setPending(false)
    }
  }
  return (
    <Modal title={title} sub={sub} onClose={onClose}>
      <form className="modal-form" onSubmit={submit}>
        <label className="field">
          New password <span className="hint">at least 12 characters</span>
          <input type="password" ref={ref} autoFocus required minLength={12} autoComplete="new-password" disabled={pending} />
        </label>
        {error && <div className="banner bad">{error}</div>}
        <div className="modal-actions">
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button className="primary" type="submit" disabled={pending}>
            {pending ? 'Saving…' : 'Set password'}
          </button>
        </div>
      </form>
    </Modal>
  )
}

/** Who you are signed in as; a password login can change its password here, a Heimdall account at Heimdall. */
export function AccountView({ me }: { me: Me }) {
  const rows: [string, string | null][] = [
    ['Name', me.name],
    ['Username', me.username],
    ['Email', me.email],
    ['Signs in with', me.kind === 'heimdall' ? 'Heimdall' : 'Falcon password'],
    ['Falcon role', me.role === 'admin' ? 'admin: full access and users' : 'viewer: read-only'],
  ]
  if (me.kind === 'heimdall') rows.push(['Heimdall id (sub)', me.sub])
  return (
    <div className="page">
      <div className="card" style={{ maxWidth: 560 }}>
        <div className="card-head">
          <span className="card-title">Account</span>
        </div>
        <table className="data-table">
          <tbody>
            {rows.map(([k, v]) => (
              <tr key={k}>
                <td className="muted" style={{ width: 160 }}>
                  {k}
                </td>
                <td>{k.startsWith('Heimdall id') ? <code className="small">{v}</code> : (v ?? '—')}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {me.kind === 'heimdall' && (
          <div className="form-actions" style={{ padding: 16 }}>
            <a className="button" href={me.heimdall} target="_blank" rel="noreferrer">
              Manage your account at Heimdall ↗
            </a>
          </div>
        )}
      </div>
      {me.kind === 'password' && <ChangePassword />}
    </div>
  )
}

/** Change your own password. Other devices are signed out. */
function ChangePassword() {
  // Read from the fields only at submit and cleared right away; never kept in React state.
  const currentRef = useRef<HTMLInputElement>(null)
  const nextRef = useRef<HTMLInputElement>(null)
  const repeatRef = useRef<HTMLInputElement>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [pending, setPending] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    setNotice('')
    const fields = [currentRef.current, nextRef.current, repeatRef.current]
    const [current, next, repeat] = fields.map((f) => f?.value ?? '')
    fields.forEach((f) => {
      if (f) f.value = ''
    })
    if (next !== repeat) {
      setError('The new passwords do not match')
      return
    }
    setPending(true)
    try {
      await auth.changePassword(current, next)
      setNotice('Password changed. Your other devices were signed out.')
    } catch (err) {
      setError(errorText(err))
    } finally {
      setPending(false)
    }
  }

  return (
    <div className="card" style={{ maxWidth: 560, marginTop: 16 }}>
      <div className="card-head">
        <span className="card-title">Change password</span>
      </div>
      <form className="form" onSubmit={submit}>
        <label className="field">
          Current password
          <input type="password" ref={currentRef} required autoComplete="current-password" disabled={pending} />
        </label>
        <label className="field">
          New password <span className="hint">at least 12 characters</span>
          <input type="password" ref={nextRef} required minLength={12} autoComplete="new-password" disabled={pending} />
        </label>
        <label className="field">
          New password again
          <input type="password" ref={repeatRef} required minLength={12} autoComplete="new-password" disabled={pending} />
        </label>
        {error && (
          <div role="alert" className="banner bad" style={{ margin: 0 }}>
            {error}
          </div>
        )}
        {notice && (
          <div role="status" className="banner ok" style={{ margin: 0 }}>
            {notice}
          </div>
        )}
        <div className="form-actions">
          <button className="primary" type="submit" disabled={pending}>
            {pending ? 'Changing…' : 'Change password'}
          </button>
        </div>
      </form>
    </div>
  )
}
