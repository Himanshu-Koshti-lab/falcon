# Configuration

Everything is an environment variable.

| Variable | Default | |
|---|---|---|
| `DATABASE_URL` | (required) | PostgreSQL URL. kind: from the Secret `falcon-db` that pgaas-agent writes. Local: `scripts/pgaas-db.sh` |
| `ERS_URL` | `http://localhost:8098` | ERS. kind: `http://event-register-service.product-dev.svc.cluster.local:8098`; `make backend`: `http://localhost:8198` |
| `FALCON_SECRETS_DIR` | (none) | A directory with one file per setting, named after it; the files win over the environment. kind: `/vault/secrets`, written by vault-agent ([vault.md](vault.md)) |
| `ERS_KEY` | (none) | The ERS access key (`ers_…`). kind: from Vault Manager ([vault.md](vault.md)). Never sent to the browser |
| `PORT` | `8099` | HTTP port |
| `FALCON_ERS_CHECK_MS` | `60000` | How often Falcon asks ERS whether its registration still stands (it stops reading on 401) |
| `FALCON_RETRY_MS` | `5000` | Until ERS answers, or after an error, ask again this often |
| `FALCON_HEARTBEAT_MS` | `300000` | Log a `heartbeat:` line this often (uptime, database, consumer state, events stored since the last one, lag); `0` turns it off |
| `FALCON_KAFKA_BROKERS` | (none) | Kafka brokers to use instead of the `bootstrapServers` ERS hands out: for a local run against the kind ERS |
| `FALCON_MASK_SENSITIVE` | `true` | Mask the registration's sensitive fields before storing them |
| `FALCON_ADMIN_USERNAME` | `admin` | The first admin password login, created at start-up when that username does not exist yet |
| `FALCON_ADMIN_PASSWORD` | (none) | Its password (12+ characters). kind: Secret `falcon-logins` |
| `FALCON_VIEWER_USERNAME` | `viewer` | A read-only password login, created the same way (optional) |
| `FALCON_VIEWER_PASSWORD` | (none) | Its password. Logins that exist are never changed from here: change passwords in the UI |
| `HEIMDALL_ISSUER` | `http://localhost:8196` | Heimdall's issuer: where browsers go to sign in, and the `iss` Falcon checks in ID tokens ([sign-in](heimdall.md)) |
| `HEIMDALL_URL` | (the issuer) | Another address of the same Heimdall for Falcon's own calls (discovery, token, keys). kind: `http://heimdall.infra-dev.svc.cluster.local:8096` |
| `FALCON_OIDC_CLIENT_ID` | `falcon` | Falcon's client ID at Heimdall |
| `FALCON_OIDC_CLIENT_SECRET` | (none) | Its client secret. kind: from Vault Manager ([vault.md](vault.md)). Never sent to the browser. Unset: no Heimdall button, password logins only |
| `FALCON_PUBLIC_URL` | `http://localhost:8099` | Where browsers reach Falcon: Heimdall sends them back to `<this>/api/auth/callback`, which must be registered there. kind: `http://localhost:8199`; `make backend`: `http://localhost:5177` |
| `FALCON_ADMINS` | (none) | Heimdall accounts (their `sub`, comma-separated) added as admin at start-up when Falcon does not know them yet. Falcon refuses to start without any admin (password or Heimdall) |
| `FALCON_VIEWERS` | (none) | The same, as read-only viewers. Known users are never changed from here: roles are managed on the Users screen |
| `FALCON_SESSION_IDLE_MINUTES` | `60` | A session ends after this long without requests… |
| `FALCON_SESSION_MAX_HOURS` | `12` | …or this long after sign-in |
| `FALCON_SECURE_COOKIE` | `false` | Mark the cookies Secure (turn on behind HTTPS) |
| `FALCON_PUBLIC_DIR` | `frontend/dist` | The built UI (the image uses `/app/public`) |
