# Changelog

## 4.5.2 — 2026-12-23
### Changed
- In kind, ERS is reached at its new Service name `event-register-service`.

## 4.5.1 — 2026-12-23
### Changed
- **The pod's ServiceAccount is now `falcon`** (was `falcon-pgaas-agent`), named after the app. The Service, Role and
  RoleBinding `falcon-pgaas-agent` keep their names, so the PGaas registry entry is unchanged. Before deploying, allow
  `product-dev` / `falcon` on the application's Kubernetes access tab in Vault Manager. `make deploy` removes the old account.

## 4.5.0 — 2026-12-23
### Added
- **Secrets from Vault Manager.** In kind, the ERS key and the Heimdall client secret are read from Vault Manager each
  time the pod starts, by the `vault-agent` init container, which signs in with the pod's own ServiceAccount token: no
  vault credential is stored. Setup: `docs/vault.md`.
- `FALCON_SECRETS_DIR`: a directory with one file per setting. The files win over the environment.

### Changed
- In kind, Falcon does not start when the vault is down, refuses access or lacks a key. Running pods are not affected.
- `make ers-key` and `make heimdall-secret` no longer affect Falcon in kind. `make backend` still uses the Heimdall one.
- The Registration and About pages, the docs and `make deploy` point to Vault Manager.

## 4.4.1 — 2026-12-23
### Changed
- **Bolder text.** The base font weight is 500 instead of 400, so body text no longer looks faint.

## 4.4.0 — 2026-12-22
### Added
- **About** (`ⓘ About` at the top right, `#about`): how swipes reach Falcon, and how to build a consumer like it. A moving diagram plays the messages
  between your app and Falcon in order, followed by the steps with copyable snippets, code examples and a
  who-talks-to-whom table. No API change.

### Removed
- **Dark theme.** Falcon is light only: the Dark / Light switch is gone from the login page and the profile menu,
  and a saved `falcon.theme` choice is ignored.

## 4.3.0 — 2026-12-19
### Changed
- **Ocean-blue palette.** The accent is now the shared scale `#0077b6 #0096c7 #00b4d8 #48cae4 #90e0ef #ade8f4
  #caf0f8` (cyan on dark with dark text on solid buttons, deep ocean blue on light), like Vault Manager 2.5.0.
  Highlights, glows, the avatar and the favicon follow it; status colours are unchanged.
- **Light theme by default.** Until you pick one with the Dark / Light switch, the app opens in the light theme
  (it used to follow the system setting). A saved choice is kept.

## 4.2.0 — 2026-12-19

### Changed
- **Full width.** The views use the whole window, as in Red Skull: no padding and no frames round the content. The
  stats, the cards of a page, the two columns and the Cards / Merchants list and detail are split by thin lines instead
  of gaps. The top bar has a line under it.

### Added
- **Cards and Merchants views** in the sidebar. Each lists every card (last 4 digits) or merchant of the last 3, 6 or
  12 months, searchable and biggest spend first. Picking one shows its spend and swipes per month by category, its
  categories, its recent swipes, and the other side: where a card was spent, or which cards paid a merchant. A click
  there opens that merchant or card. `GET /api/cards` and `GET /api/merchants` list them; `GET /api/insights` takes
  `card` and `merchant`, and `GET /api/events` takes `card` and `merchant` too.
- **Heartbeat in the log.** Every 5 minutes Falcon logs one line, so `kubectl logs` shows it is alive even when no
  swipes arrive: `heartbeat: up 2h 13m · db UP · consumer RUNNING · stored 120 (+20) · lag 0 · last event … · rss 80MB`.
  `FALCON_HEARTBEAT_MS` sets the interval (`0` turns it off).

## 4.1.0 — 2026-12-18

### Changed
- **Profile menu at the top right.** Your avatar at the right end of the top bar opens a menu with who you are (name,
  role, what it may do), the **Dark / Light** switch, **Account** and **Sign out**. It closes on Escape or a click
  elsewhere. The sidebar keeps the views and the consumer box; the user block, theme switch and buttons at its foot
  are gone (the collapsed rail shows no foot at all).

### Fixed
- **The Kafka consumer re-read its first batch forever.** Falcon commits offsets itself (`eachBatchAutoResolve`
  off) but never called `resolveOffset`, and KafkaJS fetches from the last *resolved* offset, which is set only when
  partitions are assigned. So after each start or rebalance Falcon stored one batch, then fetched the same batch
  again and again (stored as duplicates, so nothing), using a full CPU while the lag grew, until the next rebalance.
  Each stored batch is now resolved before it is committed, so the consumer keeps moving through the topic.

## 4.0.0 — 2026-12-17

People sign in with a Falcon password login **or with Heimdall**; signing out of Falcon leaves Heimdall signed in,
like apps that use "Sign in with Google". New **Spending** view with a spend breakdown by category.

### Breaking
- **Quick login**: the sign-in page no longer lists the dev password logins with their passwords.
  `FALCON_DEV_LOGIN` and `GET /api/auth/dev-accounts` are gone. Sign in with the username and password, or with
  Heimdall.
- Migration `004_password_and_heimdall.sql` moves users to one table keyed by an id (`kind` password or heimdall)
  and sessions to that id. Password logins are kept with their passwords; **everyone is signed out once**.
- API: users are addressed by id (`/api/users/{id}`), `POST /api/auth/login` takes `login` (username or email),
  `POST /api/auth/logout` answers `{heimdallSession}`.

### Added
- **Spending view**: swipes and spend per calendar month, stacked by category (Grocery, Dining, Fuel, Travel, Health,
  Apparel, Electronics, Entertainment, Shopping, Bills; the rest *Other*), over 3, 6 or 12 months, as a chart or a
  table; every category's share over the range; this month so far against last month; the top category by spend.
  Categories come from EDS's `merchantCategory` (MCC), so Falcon's ERS registration needs that field.
- **Spend breakdown** on the Spending view: a pie (donut) of spend by category for any month or calendar quarter in
  the range (**Monthly / Quarterly**), each period's total spend listed beside it to pick from, and a table per
  category with spend, share, swipes, average swipe and the change against the period before. The current month or
  quarter is marked *so far*.
- `GET /api/insights?months=3|6|12` behind it.
- **Sign in with Heimdall**, next to the password logins. The sign-in page has the password form (username **or
  email**) and, when `FALCON_OIDC_CLIENT_SECRET` is set, a "Sign in with Heimdall" button (OpenID Connect, code flow
  with PKCE, Falcon as confidential client `falcon`). Heimdall accounts are let in by their `sub`, each viewer or
  admin, from `FALCON_ADMINS` / `FALCON_VIEWERS` or the Users screen; someone not listed sees their sub on the sign-in
  page. Sign-out ends the Falcon session only (see Changed).
- Password logins may have an email, which can be typed instead of the username.
- Users screen: both kinds in one list ("Signs in with"), Add user as password login or Heimdall account. Account
  screen: who you are; change password for password logins, a link to Heimdall for Heimdall accounts.
- Settings: `HEIMDALL_ISSUER`, `HEIMDALL_URL`, `FALCON_OIDC_CLIENT_ID`, `FALCON_OIDC_CLIENT_SECRET` (Secret
  `falcon-heimdall`, `make heimdall-secret`), `FALCON_PUBLIC_URL`, `FALCON_ADMINS`, `FALCON_VIEWERS`.

### Changed
- **Sign out ends the Falcon session only**, like apps that use "Sign in with Google"; the Heimdall session stays.
  After a Heimdall sign-in the sign-in page says who is still signed in at Heimdall and offers **Sign out of Heimdall
  too** (`GET /api/auth/heimdall-logout`). With Heimdall's account chooser, signing in again asks "Continue as …?".

## 3.0.0 — 2026-12-13

Major release: Falcon reads the swipes EDS approved straight from Kafka; ERS grants the access.

### Breaking
- **Kafka direct instead of ERS's event API.** Falcon needs an ERS **CONSUMER** registration with delivery
  **Kafka direct**, for `card-swipe-approved` v1 (what EDS publishes for every swipe it approves). It reads the
  topic, group and fields from `GET /api/v1/registration` at start-up and every minute (`FALCON_ERS_CHECK_MS`), and
  reads Kafka with KafkaJS; an ERS-API registration is refused. `FALCON_POLL_MAX` and `FALCON_POLL_WAIT_MS` are
  gone; `FALCON_KAFKA_BROKERS` overrides the brokers ERS hands out, for local runs.

### Changed
- **Commit after store.** Each batch is stored before its offsets are committed; with the database down the batch
  is retried (1 s doubling to 30 s), the sidebar shows *waiting for database*. Before, ERS committed on hand-out, so
  a batch Falcon failed to store was lost.
- **Stored once by swipeId** as well as by Kafka position (migration 003), since EDS may publish a swipe again.
- **Only approved fields are kept**: Falcon drops the rest of each record itself.
- 401 from ERS (revoked, key replaced) stops reading at the next check-in; the sidebar says *revoked in ERS*.
- The dashboard and the events list show the event Falcon is registered for now; cards count `cardLast4`; the
  sidebar and registration page show the consumer group and lag.

### Fixed
- **Falcon crashed when the database closed an idle connection** (restart, outage): the pool had no error listener,
  so Node exited. It now logs and reconnects.

## 2.0.0 — 2026-12-13

Major release: Falcon now needs a sign-in.

### Breaking

- Every `/api` call except sign-in needs a session; changes need the `X-XSRF-TOKEN` CSRF header instead of
  `X-Falcon: 1`. Scripts that called the API without signing in stop working.
- Falcon will not start on a database without logins unless `FALCON_ADMIN_PASSWORD` is set (kind dev: Secret
  `falcon-logins`, made by the overlay).

### Added

- **Sign-in with two roles, as in EDS**: `viewer` (read-only) and `admin` (also pause/resume the consumer and manage
  logins). Logins and sessions live in Falcon's PGaas database (migration `002_logins.sql`); bcrypt hashes, five
  wrong passwords lock a login for 15 minutes, at least one admin is kept. Passwords travel only RSA-OAEP encrypted
  under a single-use nonce; changes need the `X-XSRF-TOKEN` CSRF header (it replaces `X-Falcon: 1`).
- UI: sign-in page (with one-click dev logins when `FALCON_DEV_LOGIN=true`), the signed-in user in the sidebar,
  Users (admin) and Change password views. Pause/Resume is shown to admins only.
- First logins from `FALCON_ADMIN_PASSWORD` / `FALCON_VIEWER_PASSWORD`; kind dev: Secret `falcon-logins` with the
  dev passwords `admin-dev-password` / `viewer-dev-password`, the same as EDS.

### Changed

- The sidebar pins the consumer box and the signed-in user to the bottom.
- `/api/status` reports the version from `server/package.json` (it said 0.1.0 when not started through npm).

## 1.0.0 — 2026-12-13

First major release: Falcon runs in kind with its database delivered by a pgaas-agent sidecar.


- **pgaas-agent is a sidecar in Falcon's pod** instead of a Deployment of its own: one pod (`2/2`) per Falcon. Only
  the agent container gets a Kubernetes token. The Service `falcon-pgaas-agent` keeps its name, so the PGaas registry
  entry is unchanged. `make deploy` removes the old agent Deployment.
- The Service `falcon-pgaas-agent` routes to pods that are not Ready yet (`publishNotReadyAddresses`). The pod is only
  Ready once Falcon runs, and Falcon needs the Secret the agent writes: without it a first install (no `falcon-db`
  yet) could never receive PGaas's delivery, and during a rollout the delivery went to the old pod.

## 0.1.0

First version.

- Reads `card-swipe` (EDS's topic `card-swipes`) through an ERS CONSUMER registration: `GET /api/v1/events` in a
  loop, with the key kept on the server.
- Masks the registration's sensitive fields, then stores every event in PostgreSQL from PGaas
  (`falcon-dev-host-request-db`), skipping redeliveries.
- UI: dashboard (events over time with a table view, top merchants, amounts per currency, producers), events with
  search and detail, the registration and its fields, pause/resume, dark/light theme.
- kind: `product-dev` with pgaas-agent, `make pgaas-token`, `make ers-key`, `make deploy`, port-forward 8199.
