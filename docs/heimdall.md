# Sign-in with Heimdall

Falcon's sign-in page offers two ways in, into one list of users, each **viewer** (read-only) or **admin** (also
pause/resume the consumer and manage users):

- **Password**: Falcon's own logins, username **or email** + password (bcrypt, sent only RSA-encrypted, five wrong
  passwords lock a login for 15 minutes). The first admin and viewer come from `FALCON_ADMIN_PASSWORD` /
  `FALCON_VIEWER_PASSWORD`; kind dev: `admin` / `admin-dev-password`, `viewer` / `viewer-dev-password`.
- **Sign in with Heimdall**: a [Heimdall](https://github.com/Himanshu-Koshti-lab/heimdall) account (OpenID Connect,
  authorization code flow with PKCE); Falcon keeps no password for it. The button shows only when
  `FALCON_OIDC_CLIENT_SECRET` is set.

The rest of this page is about the Heimdall way.

```
browser ──"Sign in with Heimdall"──▶ /api/auth/login ──302──▶ Heimdall :8196 (password, session there)
browser ◀──302 /api/auth/callback?code&state── Heimdall
Falcon ──code + PKCE verifier + client secret──▶ Heimdall token endpoint (in-cluster Service)
Falcon: checks the ID token (RS256 by Heimdall's key, iss, aud=falcon, exp, nonce) → looks up its "sub" → session
```

## Who gets in

A user is a Heimdall account, known by its **`sub`**, the permanent account id in the ID token (a UUID). Names and
emails can change at Heimdall and are refreshed in Falcon at every sign-in; the `sub` never changes and is never
reused, so roles hang on it. **Never** grant a role from an email domain: sign-up at Heimdall is open and emails are not
verified.

- **First ones**: `FALCON_ADMINS` / `FALCON_VIEWERS` (comma-separated subs) are added at start-up when Falcon does not
  know them yet. Falcon refuses to start without any admin, password login or Heimdall account.
- **Everyone else**: an admin adds them on the **Users** screen (**Add user → Heimdall account**) by their sub. Someone who signs in before that sees
  "Your Heimdall account is not in Falcon yet" with their sub on the sign-in page, to pass to an admin.
- Removing a user signs them out of Falcon at once; their Heimdall account stays.

In kind dev (`deploy/overlays/dev`):

| Heimdall account | sub | Falcon role |
|---|---|---|
| `rhea.winter@admin.com` | `d2e88d69-8c14-4b96-957a-c94d840352c0` | admin |
| `nova.blake@viewer.com` | `a0b7e4d5-2335-4c35-b15c-18c3fea6a62c` | viewer |

## Registering Falcon at Heimdall (once)

As a Heimdall admin, **My apps → Register app** (or `POST /api/clients`):

| Field | Value |
|---|---|
| Client ID | `falcon` |
| Type | confidential |
| Redirect URIs | `http://localhost:8199/api/auth/callback` (kind), `http://localhost:5177/api/auth/callback` (`make backend` + Vite), `http://localhost:8099/api/auth/callback` (`make run`) |
| Post-logout redirect URIs | `http://localhost:8199/`, `http://localhost:5177/`, `http://localhost:8099/` |
| Scopes | `openid profile email` |
| Ask for consent | no (Falcon is a first-party app) |

Heimdall shows the client secret **once**. Save it as `FALCON_OIDC_CLIENT_SECRET` in Vault Manager (application `falcon`,
dev), then `kubectl -n product-dev rollout restart deploy/falcon` ([vault.md](vault.md)).

For local runs, also `make heimdall-secret`: `make backend` reads it from the Secret `falcon-heimdall`.

Lost it? Heimdall → My apps → Falcon → **New secret**, then store it again in both places (the old one stops working).

## Two addresses for Heimdall

Browsers reach Heimdall at the port-forward `http://localhost:8196`, which is also its issuer (`iss` in every token).
Falcon's pod cannot reach the laptop's localhost, so its own calls (discovery, token, keys) go to the Service
`http://heimdall.infra-dev.svc.cluster.local:8096` (`HEIMDALL_URL`): Falcon swaps the issuer prefix for it. The
issuer it checks in tokens stays `HEIMDALL_ISSUER`. NetworkPolicy allows it: both namespaces carry `env=dev`.

Locally (`make backend`/`make run`) both are `http://localhost:8196` and the secret is read from the kind Secret.

## Signing out

Like apps that use "Sign in with Google": **Sign out** ends the **Falcon** session only. The Heimdall session stays,
so Heimdall itself and other apps keep working.

- After a Heimdall sign-in, the sign-in page then says *"Signed out of Falcon. You're still signed in to Heimdall as
  rhea.winter"*, with **Sign out of Heimdall too** for shared computers. That link goes through Heimdall's
  end-session endpoint (`GET /api/auth/heimdall-logout` → `/connect/logout` with the ID token as `id_token_hint`),
  which ends the Heimdall session and returns to Falcon. Falcon keeps that ID token in an HttpOnly cookie
  (`FALCON_HEIMDALL_HINT`, path `/api/auth`, one hour) only for this; a new sign-in clears it.
- "Sign in with Heimdall" while still signed in there shows Heimdall's **account chooser**: *Continue as Rhea Winter*
  (no password) or *Use another account*.
- Falcon cannot see whether the Heimdall session is still alive (it may have ended there meanwhile); the note is what
  was true at sign-out.
- After a password sign-in, Sign out just signs out of Falcon; there is no Heimdall note.

## When it fails

The sign-in page says what went wrong (`?signin=…`), and Falcon's log says why:

| Page says | Log / cause | Fix |
|---|---|---|
| (no Heimdall button) | `FALCON_OIDC_CLIENT_SECRET` is not set (start-up log says so) | Set it: in kind in Vault Manager, locally `make heimdall-secret` |
| Heimdall cannot be reached | `sign-in: … fetch failed`: Heimdall down, or wrong `HEIMDALL_URL` | `kubectl -n infra-dev get pods -l app.kubernetes.io/name=heimdall` |
| Heimdall sign-in did not complete | `Heimdall answered 401 … invalid_client`: missing or wrong client secret | Update it: in kind in Vault Manager and restart Falcon, locally `make heimdall-secret` |
| (Heimdall shows an error page instead) | `redirect_uri` not registered for this address | add it to the Falcon app at Heimdall |
| Heimdall sign-in did not complete | `ID token issuer … is not …` | `HEIMDALL_ISSUER` must equal Heimdall's `HEIMDALL_ISSUER` |
| That sign-in expired | the sign-in took over 10 minutes, Falcon restarted meanwhile, or the callback was opened in another browser | sign in again |
| Not in Falcon yet | the account's sub is not on the Users list | an admin adds it |
