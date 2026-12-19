# API

The UI's API. Every call needs a signed-in session (the HttpOnly cookie `FALCON_SESSION`) except the sign-in
endpoints. Two ways to sign in, into one list of users ([heimdall.md](heimdall.md)): a Falcon password login, or a
Heimdall account. Two roles: **viewer** may read (`GET`) and change their own password; **admin** may also change
things (pause/resume) and manage users. Every change (`POST`, `PUT`, `DELETE`, sign-in included) needs the CSRF header
`X-XSRF-TOKEN` equal to the `XSRF-TOKEN` cookie that `GET /api/auth/csrf` sets. Passwords are never sent in plain
text: the browser encrypts `nonce + "\n" + password` with RSA-OAEP/SHA-256 under the key and single-use nonce from
`GET /api/auth/challenge`, and sends the base64 ciphertext as `credential`.

| Sign-in | |
|---|---|
| `GET /api/auth/csrf` | Sets the `XSRF-TOKEN` cookie (public) |
| `GET /api/auth/options` | `{password: true, heimdall, heimdallSession}`: whether the Heimdall button is offered, and after signing out of Falcon who is still signed in at Heimdall (`{username}` or null) (public) |
| `GET /api/auth/challenge` | `{publicKey, nonce, algorithm, expiresInSeconds}`; the nonce lasts 60 s and works once (public) |
| `POST /api/auth/login` `{login, credential}` | `login` is a username or the email of a password login. The user and the session cookie. Five wrong passwords in a row lock the login for 15 minutes (public) |
| `GET /api/auth/heimdall` | Redirects the browser to Heimdall (code flow with PKCE); a page load, not an XHR (public) |
| `GET /api/auth/callback?code&state` | Where Heimdall sends the browser back: checks the ID token, starts the session, redirects to `/`. On failure redirects to `/?signin=cancelled\|expired\|failed\|unavailable\|not-allowed` (with `&sub=` for not-allowed) (public) |
| `POST /api/auth/logout` | Ends the Falcon session only; answers `{heimdallSession}` (`{username}` after a Heimdall sign-in, else null) (public) |
| `GET /api/auth/heimdall-logout` | "Sign out of Heimdall too": redirects through Heimdall's end-session endpoint and back to Falcon (public) |
| `GET /api/auth/me` | `{id, kind, username, name, email, sub, role, heimdall}`; `kind` is `password` or `heimdall` |
| `POST /api/auth/password` `{current, next}` | Password logins: your own password, both encrypted under one challenge; signs out your other sessions |

| Users (admin) | |
|---|---|
| `GET /api/users` | `[{id, kind, role, username, email, name, sub, note, createdAt, lastLoginAt, locked}]` |
| `POST /api/users` `{kind: "password", username, email?, name?, credential, role}` | New password login: username `[a-z][a-z0-9._-]{2,31}`, password 12+ characters |
| `POST /api/users` `{kind: "heimdall", sub, note?, role}` | Lets a Heimdall account in |
| `PUT /api/users/{id}/password` `{credential}` | Password logins: new password; unlocks and signs it out everywhere |
| `PUT /api/users/{id}/role` `{role}` | Falcon keeps at least one admin |
| `DELETE /api/users/{id}` | Not yourself, not the last admin; signs them out |

| Data | |
|---|---|

| | |
|---|---|
| `GET /api/status` | ERS url, the registration (event, topic, version, fields), consumer state (`NO_KEY`, `STARTING`, `RUNNING`, `PAUSED`, `ERROR`), received count, last poll, last error, database health |
| `GET /api/stats?minutes=15\|60\|360\|1440` | Totals, distinct cards (by last 4), malformed, per-bucket timeline (every bucket, empty ones too), top merchants, sum per currency, producers |
| `GET /api/insights?months=3\|6\|12[&card=1234][&merchant=…]` | Calendar months (empty ones too), each with swipes, spend and the split per category; the categories over the range. Categories come from `merchantCategory` (MCC, `server/src/categories.js`): Grocery, Dining, Fuel, Travel, … ; unknown codes are *Other*, swipes without one *Uncategorized*. Amounts are summed in one currency, the one most swipes used (`currency`). `categoryField` says whether the registration includes `merchantCategory`. `card` (last 4 digits, from `cardLast4` or an older masked `cardNumber`) and `merchant` narrow everything to that card's or merchant's swipes. `cards` and `merchants` rank them over the range by spend (top 50 each; `cardsTotal`, `merchantsTotal` count all): the card list follows the merchant filter only, the merchant list the card filter only, so either can be switched directly |
| `GET /api/cards?months=3\|6\|12` | Every card with swipes in the range (`key` = last 4 digits), with `count`, `amount` (in `currency`, the one most swipes used) and `lastAt`; biggest spend first, up to 1000 (`total` counts all). For the Cards view |
| `GET /api/merchants?months=3\|6\|12` | The same per merchant (`key` = its name), plus its `category` (from the MCC most of its swipes carry). For the Merchants view |
| `GET /api/events?limit=50&before=<id>&q=<text>[&card=1234][&merchant=…]` | Events newest first; `before` pages back; `q` searches the event data; `card` (last 4 digits) and `merchant` keep only that card's or merchant's swipes |
| `POST /api/consumer/pause`, `/resume` | Admin. Stop / start asking ERS. Events wait in the ERS consumer group meanwhile |
| `GET /healthz`, `GET /readyz` | Liveness; readiness (the database answers) |

Errors are `{"message": "…"}`: 401 when not signed in, 403 for a viewer's change or a missing CSRF header.
