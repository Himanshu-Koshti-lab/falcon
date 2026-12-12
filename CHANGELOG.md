# Changelog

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
