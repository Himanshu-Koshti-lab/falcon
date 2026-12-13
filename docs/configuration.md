# Configuration

Everything is an environment variable.

| Variable | Default | |
|---|---|---|
| `DATABASE_URL` | (required) | PostgreSQL URL. kind: from the Secret `falcon-db` that pgaas-agent writes. Local: `scripts/pgaas-db.sh` |
| `ERS_URL` | `http://localhost:8098` | ERS. kind: `http://ers.product-dev.svc.cluster.local:8098`; `make backend`: `http://localhost:8198` |
| `ERS_KEY` | (none) | The ERS access key (`ers_…`). kind: Secret `falcon-ers-key` (`make ers-key`). Never sent to the browser |
| `PORT` | `8099` | HTTP port |
| `FALCON_ERS_CHECK_MS` | `60000` | How often Falcon asks ERS whether its registration still stands (it stops reading on 401) |
| `FALCON_RETRY_MS` | `5000` | Until ERS answers, or after an error, ask again this often |
| `FALCON_KAFKA_BROKERS` | (none) | Kafka brokers to use instead of the `bootstrapServers` ERS hands out: for a local run against the kind ERS |
| `FALCON_MASK_SENSITIVE` | `true` | Mask the registration's sensitive fields before storing them |
| `FALCON_ADMIN_USERNAME` | `admin` | The first admin login, created at start-up when that username does not exist yet |
| `FALCON_ADMIN_PASSWORD` | (none) | Its password (12+ characters). With no logins at all and no admin password, Falcon refuses to start. kind: Secret `falcon-logins` |
| `FALCON_VIEWER_USERNAME` | `viewer` | A read-only login, created the same way (optional) |
| `FALCON_VIEWER_PASSWORD` | (none) | Its password. Logins that exist are never changed from here: change passwords in the UI |
| `FALCON_SESSION_IDLE_MINUTES` | `60` | A session ends after this long without requests… |
| `FALCON_SESSION_MAX_HOURS` | `12` | …or this long after sign-in |
| `FALCON_SECURE_COOKIE` | `false` | Mark the cookies Secure (turn on behind HTTPS) |
| `FALCON_DEV_LOGIN` | `false` | **Development only**: the sign-in page lists the seeded logins with their passwords for one-click sign-in. On in `make backend`/`make run` and the kind dev overlay |
| `FALCON_PUBLIC_DIR` | `frontend/dist` | The built UI (the image uses `/app/public`) |
