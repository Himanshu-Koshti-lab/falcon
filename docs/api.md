# API

The UI's API. No sign-in yet: reach it through `kubectl port-forward` only. Changes (`POST`) need the header
`X-Falcon: 1`, which a page on another site cannot send without a CORS preflight that Falcon never answers.

| | |
|---|---|
| `GET /api/status` | ERS url, the registration (event, topic, version, fields), consumer state (`NO_KEY`, `STARTING`, `RUNNING`, `PAUSED`, `ERROR`), received count, last poll, last error, database health |
| `GET /api/stats?minutes=15\|60\|360\|1440` | Totals, distinct cards (by last 4), malformed, per-bucket timeline (every bucket, empty ones too), top merchants, sum per currency, producers |
| `GET /api/events?limit=50&before=<id>&q=<text>` | Events newest first; `before` pages back; `q` searches the event data |
| `POST /api/consumer/pause`, `/resume` | Stop / start asking ERS. Events wait in the ERS consumer group meanwhile |
| `GET /healthz`, `GET /readyz` | Liveness; readiness (the database answers) |

Errors are `{"message": "…"}`.
