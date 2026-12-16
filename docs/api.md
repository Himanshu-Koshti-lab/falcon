# API

The UI's API. Every call needs a signed-in session (the HttpOnly cookie `FALCON_SESSION`) except the sign-in
endpoints. People sign in with Heimdall ([heimdall.md](heimdall.md)); Falcon keeps no passwords. Two roles: **viewer**
may read (`GET`); **admin** may also change things (pause/resume) and manage users. Every change (`POST`, `PUT`,
`DELETE`, sign-out included) needs the CSRF header `X-XSRF-TOKEN` equal to the `XSRF-TOKEN` cookie that
`GET /api/auth/csrf` sets.

| Sign-in | |
|---|---|
| `GET /api/auth/csrf` | Sets the `XSRF-TOKEN` cookie (public) |
| `GET /api/auth/login` | Redirects the browser to Heimdall (code flow with PKCE); a page load, not an XHR (public) |
| `GET /api/auth/callback?code&state` | Where Heimdall sends the browser back: checks the ID token, starts the session, redirects to `/`. On failure redirects to `/?signin=cancelled\|expired\|failed\|unavailable\|not-allowed` (with `&sub=` for not-allowed) (public) |
| `POST /api/auth/logout` | Ends the session; answers `{logoutUrl}`, Heimdall's end-session URL, to sign out there too (public) |
| `GET /api/auth/me` | `{sub, username, name, email, role, heimdall}` |

| Users (admin) | |
|---|---|
| `GET /api/users` | `[{sub, role, username, name, email, note, createdAt, lastLoginAt}]`; username, name and email come from Heimdall at sign-in (null before the first) |
| `POST /api/users` `{sub, role, note?}` | Lets a Heimdall account in, as `viewer` or `admin` |
| `PUT /api/users/{sub}/role` `{role}` | Falcon keeps at least one admin |
| `DELETE /api/users/{sub}` | Not yourself, not the last admin; signs them out of Falcon |

| Data | |
|---|---|

| | |
|---|---|
| `GET /api/status` | ERS url, the registration (event, topic, version, fields), consumer state (`NO_KEY`, `STARTING`, `RUNNING`, `PAUSED`, `ERROR`), received count, last poll, last error, database health |
| `GET /api/stats?minutes=15\|60\|360\|1440` | Totals, distinct cards (by last 4), malformed, per-bucket timeline (every bucket, empty ones too), top merchants, sum per currency, producers |
| `GET /api/events?limit=50&before=<id>&q=<text>` | Events newest first; `before` pages back; `q` searches the event data |
| `POST /api/consumer/pause`, `/resume` | Admin. Stop / start asking ERS. Events wait in the ERS consumer group meanwhile |
| `GET /healthz`, `GET /readyz` | Liveness; readiness (the database answers) |

Errors are `{"message": "…"}`: 401 when not signed in, 403 for a viewer's change or a missing CSRF header.
