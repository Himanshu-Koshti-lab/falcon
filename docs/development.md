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
deploy/base/         Falcon with its pgaas-agent sidecar in one pod (Kustomize, no namespace)
deploy/overlays/dev/ product-dev: namespace objects shared with the other product apps, PGaas and ERS addresses
scripts/pgaas-db.sh  The kind database from your machine (port-forward 15432 + DATABASE_URL)
```

## pgaas-agent as a sidecar

pgaas-agent runs **in Falcon's pod**, as a native sidecar (an init container with `restartPolicy: Always`), so
`kubectl get pods` shows one pod, `falcon-…  2/2`. It starts first; on the very first start Falcon waits for the
Secret `falcon-db` that the agent writes once PGaas delivers.

- **Only the agent has a Kubernetes token.** The pod runs as the ServiceAccount `falcon-pgaas-agent` with
  `automountServiceAccountToken: false`; the projected volume `agent-sa` (token, CA, namespace) is mounted into the
  agent container alone. The Falcon container has no `/var/run/secrets/kubernetes.io/serviceaccount`.
- **The registry address did not change.** The Service `falcon-pgaas-agent` now selects the Falcon pods and targets
  the sidecar's port 8080, so `http://falcon-pgaas-agent.product-dev.svc.cluster.local:8080` still works.
- Logs: `kubectl -n product-dev logs deploy/falcon -c pgaas-agent`.

## Database

Migrations are the files in `server/migrations/`, applied in name order at start-up under an advisory lock and
recorded in `schema_migrations`. Add a new file; never change one that has run.

## Tests

`make test`: server unit tests (`node --test`) and the UI type check + lint.

## Releasing

1. A release PR: bump `server/package.json`, `frontend/package.json`, the image tag in `deploy/base/falcon.yaml`,
   and move CHANGELOG's *Unreleased* under the new version.
2. After merge: annotated tag `vX.Y.Z` on the merge commit and a GitHub release with the CHANGELOG section.
