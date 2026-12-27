# Falcon

A small card-swipe consumer at the end of a chain: [EDS](https://github.com/Himanshu-Koshti-lab/event-data-service)
validates every swipe and publishes the ones it approves to `card-swipes-approved`, and Falcon reads them **straight
from Kafka**, with the access [ERS](https://github.com/Himanshu-Koshti-lab/event-register-service) granted: an approved
consumer registration names the topic, the consumer group and the fields Falcon may keep. Falcon masks the sensitive
ones, stores every swipe once in its own PostgreSQL database from [PGaas](https://github.com/Himanshu-Koshti-lab/PGaas),
and commits to Kafka only after it stored them, so a database outage or a crash loses nothing. A React UI shows what
arrived: swipes over time, top merchants, amounts, producers and every swipe. People sign in with a
Falcon password login (username or email) or with [Heimdall](https://github.com/Himanshu-Koshti-lab/heimdall)
("Sign in with Heimdall").

```
generator ──► card-swipes ──► EDS (validate) ──► card-swipes-approved ──► Falcon ──► PostgreSQL (PGaas)
                                   ┆                                        ┆   └──► React UI
                                   └──── ERS: may publish / may read ───────┘   (asked every minute, never per event)
```

Stack: Node + Express 5, `pg`, React 19 + Vite, the same design system as EDS, ERS, Hawkeye and Red Skull (ocean-blue accent).

**Watch the video** (54 seconds, with sound):

https://github.com/user-attachments/assets/9521e3d1-a53d-4bd5-9c13-8b5c1d7eab83

## Screenshots

| Sign in: password or Heimdall | Signed out of Falcon only |
|---|---|
| ![Sign-in page with the password form and Sign in with Heimdall](docs/screenshots/sign-in.png) | ![Signed out of Falcon, still signed in to Heimdall, with Sign out of Heimdall too](docs/screenshots/signed-out.png) |

**Users:** password logins and Heimdall accounts (let in by `sub`), each viewer or admin.

![Users: password logins and Heimdall accounts](docs/screenshots/users.png)

| Swipes per month | Spend per month |
|---|---|
| ![Spending view, swipes per month](docs/screenshots/spending-swipes-light.png) | ![Spending view, spend per month with tooltip](docs/screenshots/spending-spend-hover.png) |

![Spend breakdown by category, quarterly](docs/screenshots/spending-breakdown-quarterly-light.png)

More in [docs/screenshots.md](docs/screenshots.md).

## About

**ⓘ About** (top right, or `#about`) shows how swipes reach Falcon, and how to build a consumer like it: a moving diagram of who talks to whom, the steps with copyable snippets, code examples and how each call is secured.

| The About page | Who talks to whom, in order |
|---|---|
| ![About: what Falcon is and how to connect your app](docs/screenshots/about.png) | ![The moving diagram of the messages between your app and Falcon](docs/screenshots/about-flow.gif) |

## Run it

In kind (namespace `product-dev`, next to EDS and ERS):

```bash
make pgaas-token      # once: the app token a PGaas admin issued for falcon/dev
# once: put the ERS key and the Heimdall client secret in Vault Manager (docs/vault.md); Falcon does not start without them
make deploy           # image → kind → apply → wait for the database
make port-forward     # http://localhost:8199
```

Locally (after one `make deploy`, which creates the database): `ERS_KEY=ers_… make backend` and `make frontend`,
open http://localhost:5177.

## Docs

| | |
|---|---|
| [docs/ers-registration.md](docs/ers-registration.md) | Getting Falcon its ERS access key |
| [docs/vault.md](docs/vault.md) | The ERS key and Heimdall client secret from Vault Manager, with no stored credential |
| [docs/heimdall.md](docs/heimdall.md) | Sign-in: password logins and Heimdall; who gets in, registering Falcon, troubleshooting |
| [docs/configuration.md](docs/configuration.md) | Environment variables |
| [docs/api.md](docs/api.md) | The HTTP API the UI uses |
| [docs/development.md](docs/development.md) | Ports, layout, tests, releasing |
| [docs/screenshots.md](docs/screenshots.md) | What the UI looks like |
