# Development

## Ports

| | |
|---|---|
| 8099 | Express server (local run; it also serves the built UI) |
| 5177 | Vite dev server (proxies `/api` to 8099; `API_TARGET=http://localhost:8199` uses the kind Falcon instead) |
| 8199 | kind port-forward (`make port-forward`) |

## Layout

```
server/              Express API + the ERS consumer loop (src/consumer.js), migrations/ (plain SQL, run at start)
frontend/            React + Vite UI
deploy/base/         Falcon + pgaas-agent (Kustomize, no namespace)
deploy/overlays/dev/ product-dev: namespace objects shared with the other product apps, PGaas and ERS addresses
scripts/pgaas-db.sh  The kind database from your machine (port-forward 15432 + DATABASE_URL)
```

## Database

Migrations are the files in `server/migrations/`, applied in name order at start-up under an advisory lock and
recorded in `schema_migrations`. Add a new file; never change one that has run.

## Tests

`make test`: server unit tests (`node --test`) and the UI type check + lint.

## Releasing

1. A release PR: bump `server/package.json`, `frontend/package.json`, the image tag in `deploy/base/falcon.yaml`,
   and move CHANGELOG's *Unreleased* under the new version.
2. After merge: annotated tag `vX.Y.Z` on the merge commit and a GitHub release with the CHANGELOG section.
