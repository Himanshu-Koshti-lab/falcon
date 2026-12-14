# API

The UI's API, as in EDS. Every call needs a signed-in session (the HttpOnly cookie `FALCON_SESSION`) except the
sign-in endpoints. Two roles: **viewer** may read (`GET`); **admin** may also change things (pause/resume) and manage
logins. Every change (`POST`, `PUT`, `DELETE`, sign-in included) needs the CSRF header `X-XSRF-TOKEN` equal to the
`XSRF-TOKEN` cookie that `GET /api/auth/csrf` sets. Passwords are never sent in plain text: the browser encrypts
`nonce + "\n" + password` with RSA-OAEP/SHA-256 under the key and single-use nonce from `GET /api/auth/challenge`,
and sends the base64 ciphertext as `credential`.

| Sign-in | |
|---|---|
| `GET /api/auth/csrf` | Sets the `XSRF-TOKEN` cookie (public) |
| `GET /api/auth/challenge` | `{publicKey, nonce, algorithm, expiresInSeconds}`; the nonce lasts 60 s and works once (public) |
| `POST /api/auth/login` `{username, credential}` | `{username, role}` and the session cookie. Five wrong passwords in a row lock the login for 15 minutes (public) |
| `POST /api/auth/logout` | Ends the session (public) |
| `GET /api/auth/me` | `{username, role}` |
| `POST /api/auth/password` `{current, next}` | Your own password, both encrypted under one challenge; signs out your other sessions |
| `GET /api/auth/dev-accounts` | Only with `FALCON_DEV_LOGIN=true`: the seeded logins and passwords, for one-click sign-in. 404 otherwise |

| Logins (admin) | |
|---|---|
| `GET /api/users` | `[{username, role, createdAt, locked}]` |
| `POST /api/users` `{username, credential, role}` | New login: username `[a-z][a-z0-9._-]{2,31}`, password 12+ characters, role `viewer` or `admin` |
| `PUT /api/users/{name}/password` `{credential}` | New password; unlocks the login and signs it out everywhere |
| `PUT /api/users/{name}/role` `{role}` | Falcon keeps at least one admin |
| `DELETE /api/users/{name}` | Not your own login, not the last admin |

| Data | |
|---|---|

| | |
|---|---|
| `GET /api/status` | ERS url, the registration (event, topic, version, fields), consumer state (`NO_KEY`, `STARTING`, `RUNNING`, `PAUSED`, `ERROR`), received count, last poll, last error, database health |
| `GET /api/stats?minutes=15\|60\|360\|1440` | Totals, distinct cards (by last 4), malformed, per-bucket timeline (every bucket, empty ones too), top merchants, sum per currency, producers |
| `GET /api/insights?months=3\|6\|12` | Calendar months (empty ones too), each with swipes, spend and the split per category; the categories over the range. Categories come from `merchantCategory` (MCC, `server/src/categories.js`): Grocery, Dining, Fuel, Travel, … ; unknown codes are *Other*, swipes without one *Uncategorized*. Amounts are summed in one currency, the one most swipes used (`currency`). `categoryField` says whether the registration includes `merchantCategory` |
| `GET /api/events?limit=50&before=<id>&q=<text>` | Events newest first; `before` pages back; `q` searches the event data |
| `POST /api/consumer/pause`, `/resume` | Admin. Stop / start asking ERS. Events wait in the ERS consumer group meanwhile |
| `GET /healthz`, `GET /readyz` | Liveness; readiness (the database answers) |

Errors are `{"message": "…"}`: 401 when not signed in, 403 for a viewer's change or a missing CSRF header.
