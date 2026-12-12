import type { Status } from '../api'
import { ago, time } from '../format'

/** What Falcon may read, from ERS's GET /api/v1/registration, and how to set it up. */
export default function RegistrationView({ status }: { status: Status | null }) {
  const r = status?.ers.registration
  const c = status?.consumer
  return (
    <div className="scroll">
      <div className="page">
        <div className="grid-2">
          <div className="card">
            <div className="card-head">
              <span className="card-title">Registration</span>
              <span className="card-sub">{r ? `#${r.id} in ERS` : 'not read yet'}</span>
            </div>
            <div className="card-body">
              {!r && <div className="empty">{status?.ers.keyConfigured ? 'Waiting for ERS to answer…' : 'No ERS key configured: follow the steps on the right.'}</div>}
              {r && (
                <div className="kv wide">
                  <span className="k">Application</span>
                  <span className="v">{r.app}</span>
                  <span className="k">Event</span>
                  <span className="v">
                    {r.event} v{r.version}
                  </span>
                  <span className="k">Topic</span>
                  <span className="v">{r.topic}</span>
                  <span className="k">Direction</span>
                  <span className="v">{r.direction}</span>
                  <span className="k">ERS</span>
                  <span className="v">{status?.ers.url}</span>
                  <span className="k">Consumer group</span>
                  <span className="v">kept by ERS (ers.{r.app}.{r.id})</span>
                  <span className="k">Last call to ERS</span>
                  <span className="v">{c?.lastPollAt ? `${time(c.lastPollAt)} (${ago(c.lastPollAt)})` : '—'}</span>
                  <span className="k">Masking</span>
                  <span className="v">{c?.masking ? 'on: sensitive fields are masked before they are stored' : 'OFF (FALCON_MASK_SENSITIVE=false)'}</span>
                </div>
              )}
            </div>
            {r && (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Field</th>
                      <th>Type</th>
                      <th>Required</th>
                      <th>Sensitive</th>
                      <th>Description</th>
                    </tr>
                  </thead>
                  <tbody>
                    {r.fields.map((f) => (
                      <tr key={f.name}>
                        <td className="strong">{f.name}</td>
                        <td className="muted">{f.type}</td>
                        <td>{f.required ? 'yes' : <span className="faint">no</span>}</td>
                        <td>{f.sensitive ? <span className="tag warn">masked</span> : <span className="faint">no</span>}</td>
                        <td className="muted">{f.description ?? ''}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="card">
            <div className="card-head">
              <span className="card-title">Set up access in ERS</span>
            </div>
            <div className="card-body">
              <ol className="steps">
                <li>
                  In ERS (<span className="inline-code">localhost:8198</span>), request a <b>CONSUMER</b> registration: app <span className="inline-code">falcon</span>, event{' '}
                  <span className="inline-code">card-swipe</span>, a version, the fields Falcon shows (cardNumber, merchant, amount, currency, …) and a purpose.
                </li>
                <li>An ERS admin approves it.</li>
                <li>On the registration, issue the access key. ERS shows it once.</li>
                <li>
                  Give it to Falcon: in kind <span className="inline-code">make ers-key</span> (it saves the Secret falcon-ers-key and restarts Falcon); locally{' '}
                  <span className="inline-code">ERS_KEY=ers_… make backend</span>.
                </li>
              </ol>
              <p className="muted small" style={{ marginBottom: 0 }}>
                The key stays on the server: the browser never sees it. EDS's test generator fills the topic with swipes.
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
