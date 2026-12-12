# Changelog

## 0.1.0

First version.

- Reads `card-swipe` (EDS's topic `card-swipes`) through an ERS CONSUMER registration: `GET /api/v1/events` in a
  loop, with the key kept on the server.
- Masks the registration's sensitive fields, then stores every event in PostgreSQL from PGaas
  (`falcon-dev-host-request-db`), skipping redeliveries.
- UI: dashboard (events over time with a table view, top merchants, amounts per currency, producers), events with
  search and detail, the registration and its fields, pause/resume, dark/light theme.
- kind: `product-dev` with pgaas-agent, `make pgaas-token`, `make ers-key`, `make deploy`, port-forward 8199.
