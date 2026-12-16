import { useState, type FormEvent } from 'react'
import { users, type Me, type Role, type User } from '../api'
import { errorText, time } from '../format'
import { usePoll } from '../hooks'
import { Confirm, Modal, type Notify } from './ui'

const label = (u: User) => u.name || u.username || u.note || u.sub

/** Admins: which Heimdall accounts may use Falcon, and as viewer or admin. Falcon keeps no passwords. */
export function UsersView({ me, notify }: { me: Me; notify: Notify }) {
  const list = usePoll(users.list, [])
  const [adding, setAdding] = useState(false)
  const [removing, setRemoving] = useState<User | null>(null)
  const [pending, setPending] = useState(false)

  const setRole = async (u: User, role: Role) => {
    setPending(true)
    try {
      await users.setRole(u.sub, role)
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
          <span className="muted small">Heimdall accounts · viewer: read-only · admin: also the consumer and users</span>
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
                <th>Role</th>
                <th>Heimdall id (sub)</th>
                <th>Last sign-in</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {list.data?.map((u) => (
                <tr key={u.sub}>
                  <td>
                    <span className="avatar small" style={{ marginRight: 10 }}>
                      {label(u).slice(0, 1).toUpperCase()}
                    </span>
                    <b>{label(u)}</b>
                    {u.sub === me.sub && <span className="faint"> (you)</span>}
                    {(u.username || u.email) && (
                      <div className="muted small" style={{ marginLeft: 34 }}>
                        {[u.username, u.email].filter(Boolean).join(' · ')}
                      </div>
                    )}
                  </td>
                  <td>
                    <select className="status-select" value={u.role} disabled={pending} aria-label={`Role of ${label(u)}`} onChange={(e) => setRole(u, e.target.value as Role)}>
                      <option value="viewer">viewer</option>
                      <option value="admin">admin</option>
                    </select>
                  </td>
                  <td>
                    <code className="small">{u.sub}</code>
                  </td>
                  <td className="when">{u.lastLoginAt ? time(u.lastLoginAt) : <span className="badge warn">not yet</span>}</td>
                  <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                    {u.sub !== me.sub && (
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
          People sign in with their Heimdall account; Falcon lets in only the accounts listed here. Name and email are refreshed from Heimdall at every sign-in. Someone not listed sees their Heimdall id on the sign-in page: add them with it.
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
      {removing && (
        <Confirm
          title={`Remove ${label(removing)} from Falcon?`}
          action="Remove user"
          onClose={() => setRemoving(null)}
          onConfirm={async () => {
            await users.remove(removing.sub)
            await list.refresh()
            notify(`Removed ${label(removing)}`)
          }}
        >
          <p>They are signed out of Falcon and can no longer sign in to it. Their Heimdall account stays.</p>
        </Confirm>
      )}
    </div>
  )
}

function AddUser({ onClose, onDone }: { onClose: () => void; onDone: (name: string) => Promise<void> }) {
  const [sub, setSub] = useState('')
  const [note, setNote] = useState('')
  const [role, setRole] = useState<Role>('viewer')
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setPending(true)
    setError('')
    try {
      await users.add(sub.trim(), role, note.trim())
      await onDone(note.trim() || sub.trim())
      onClose()
    } catch (err) {
      setError(errorText(err))
      setPending(false)
    }
  }

  return (
    <Modal title="Add user" sub="A Heimdall account, by its id" onClose={onClose}>
      <form className="modal-form" onSubmit={submit}>
        <label className="field">
          Heimdall id (sub) <span className="hint">shown to them on Falcon&apos;s sign-in page, or in Heimdall&apos;s Users list</span>
          <input autoFocus value={sub} onChange={(e) => setSub(e.target.value)} required maxLength={64} placeholder="d2e88d69-8c14-4b96-957a-c94d840352c0" autoComplete="off" spellCheck={false} disabled={pending} />
        </label>
        <label className="field">
          Note <span className="hint">optional, until their first sign-in shows the name</span>
          <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={128} placeholder="e.g. Rhea, payments team" autoComplete="off" disabled={pending} />
        </label>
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

/** Who you are signed in as. Password, name and email are managed at Heimdall. */
export function AccountView({ me }: { me: Me }) {
  const rows: [string, string | null][] = [
    ['Name', me.name],
    ['Username', me.username],
    ['Email', me.email],
    ['Falcon role', me.role === 'admin' ? 'admin: full access and users' : 'viewer: read-only'],
    ['Heimdall id (sub)', me.sub],
  ]
  return (
    <div className="page">
      <div className="card" style={{ maxWidth: 560 }}>
        <div className="card-head">
          <span className="card-title">Account</span>
          <span className="card-sub">signed in with Heimdall</span>
        </div>
        <table className="data-table">
          <tbody>
            {rows.map(([k, v]) => (
              <tr key={k}>
                <td className="muted" style={{ width: 160 }}>
                  {k}
                </td>
                <td>{k.startsWith('Heimdall') ? <code className="small">{v}</code> : (v ?? '—')}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="form-actions" style={{ padding: 16 }}>
          <a className="button" href={me.heimdall} target="_blank" rel="noreferrer">
            Manage your account at Heimdall ↗
          </a>
        </div>
      </div>
    </div>
  )
}
