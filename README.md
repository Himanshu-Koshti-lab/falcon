# Falcon

A small card-swipe consumer. Falcon reads the `card-swipe` events that [EDS](https://github.com/Himanshu-Koshti-lab/event-data-service)
validates, **through [ERS](https://github.com/Himanshu-Koshti-lab/event-register-service)** (never from Kafka directly): it holds an
approved ERS consumer registration, gets only the fields it was approved for, masks the sensitive ones and stores
every event in its own PostgreSQL database from [PGaas](https://github.com/Himanshu-Koshti-lab/PGaas). A React UI
shows what arrived: events over time, top merchants, amounts, producers and every event.

```
EDS generator ──► Kafka card-swipes ──► ERS (key, fields, group ers.falcon.<id>) ──► Falcon ──► PostgreSQL (PGaas)
                                                                                      └──► React UI
```

Stack: Node + Express 5, `pg`, React 19 + Vite, the same design system as EDS, ERS, Hawkeye and Red Skull (sky accent).

## Run it

In kind (namespace `product-dev`, next to EDS and ERS):

```bash
make pgaas-token      # once: the app token a PGaas admin issued for falcon/dev
make deploy           # image → kind → apply → wait for the database
make ers-key          # once: the key of Falcon's approved ERS registration (docs/ers-registration.md)
make port-forward     # http://localhost:8199
```

Locally (after one `make deploy`, which creates the database): `ERS_KEY=ers_… make backend` and `make frontend`,
open http://localhost:5177.

## Docs

| | |
|---|---|
| [docs/ers-registration.md](docs/ers-registration.md) | Getting Falcon its ERS access key |
| [docs/configuration.md](docs/configuration.md) | Environment variables |
| [docs/api.md](docs/api.md) | The HTTP API the UI uses |
| [docs/development.md](docs/development.md) | Ports, layout, tests, releasing |
