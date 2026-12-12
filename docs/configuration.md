# Configuration

Everything is an environment variable.

| Variable | Default | |
|---|---|---|
| `DATABASE_URL` | (required) | PostgreSQL URL. kind: from the Secret `falcon-db` that pgaas-agent writes. Local: `scripts/pgaas-db.sh` |
| `ERS_URL` | `http://localhost:8098` | ERS. kind: `http://ers.product-dev.svc.cluster.local:8098`; `make backend`: `http://localhost:8198` |
| `ERS_KEY` | (none) | The ERS access key (`ers_…`). kind: Secret `falcon-ers-key` (`make ers-key`). Never sent to the browser |
| `PORT` | `8099` | HTTP port |
| `FALCON_POLL_MAX` | `100` | Events per call to ERS (ERS caps it with `ERS_CONSUME_MAX`) |
| `FALCON_POLL_WAIT_MS` | `5000` | How long ERS may wait for new events per call |
| `FALCON_RETRY_MS` | `5000` | Pause after an error before calling ERS again |
| `FALCON_MASK_SENSITIVE` | `true` | Mask the registration's sensitive fields before storing them |
| `FALCON_PUBLIC_DIR` | `frontend/dist` | The built UI (the image uses `/app/public`) |
