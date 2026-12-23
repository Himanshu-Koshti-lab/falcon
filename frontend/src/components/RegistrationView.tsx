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
                  <span className="v">
                    {r.direction}, {r.delivery === 'DIRECT' ? 'Kafka direct' : 'through ERS'}
                  </span>
                  <span className="k">Kafka</span>
                  <span className="v">{r.bootstrapServers ?? '—'}</span>
                  <span className="k">Consumer group</span>
                  <span className="v">{r.consumerGroup ?? '—'} (named by ERS)</span>
                  <span className="k">Lag</span>
                  <span className="v">{c?.lag == null ? '—' : `${c.lag} records not committed yet`}</span>
                  <span className="k">ERS</span>
                  <span className="v">{status?.ers.url}</span>
                  <span className="k">Last check-in</span>
                  <span className="v">{c?.lastCheckAt ? `${time(c.lastCheckAt)} (${ago(c.lastCheckAt)}), every minute` : '—'}</span>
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
                  In ERS (<span className="inline-code">localhost:8198</span>), request a <b>CONSUMER</b> registration through <b>Kafka direct</b>: app{' '}
                  <span className="inline-code">falcon-application</span>, event <span className="inline-code">card-swipe-approved</span> v1, the fields Falcon shows (swipeId, cardLast4,
                  merchant, amount, currency, …) and a purpose. Include <span className="inline-code">swipeId</span>: Falcon uses it to store each swipe once.
                </li>
                <li>An ERS admin approves it.</li>
                <li>On the registration, issue the access key. ERS shows it once.</li>
                <li>
                  Give it to Falcon: in kind, save it as <span className="inline-code">ERS_KEY</span> in Vault Manager (application falcon, dev) and restart Falcon; locally{' '}
                  <span className="inline-code">ERS_KEY=ers_… make backend</span>.
                </li>
              </ol>
              <p className="muted small" style={{ marginBottom: 0 }}>
                The key stays on the server: the browser never sees it. Falcon asks ERS every minute whether it may still read, and reads Kafka itself in the group ERS names: no ERS call
                per event. EDS publishes every swipe it approves; its test generator makes some.
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
