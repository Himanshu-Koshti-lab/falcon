# Falcon's secrets from Vault Manager

In kind, Falcon reads its ERS key and its Heimdall client secret from
[Vault Manager](https://github.com/Himanshu-Koshti-lab/vault-manager/blob/main/docs/kubernetes-access.md) each time its pod
starts. No vault credential is stored: the init container `vault-agent` signs in with the pod's ServiceAccount token and
writes one file per key to an in-memory volume. Falcon turns the files into environment variables
(`server/src/secretFiles.js`).

## Set it up (once)

This needs a Vault Manager with Kubernetes access, running in `infra-dev`.

1. In the vault-manager repo: `make agent-image`.
2. In Vault Manager: create the application `falcon`. In **dev**, add the secrets `ERS_KEY` and `FALCON_OIDC_CLIENT_SECRET`.
3. On its **Kubernetes access** tab, add namespace `product-dev`, ServiceAccount `falcon-pgaas-agent` (the one Falcon's pod runs as).
4. Here: `make deploy`. Then check `kubectl -n product-dev logs deploy/falcon -c vault-agent`.
5. Once it works, delete the old ERS key: `kubectl -n product-dev delete secret falcon-ers-key`. Keep `falcon-heimdall` if
   you run Falcon locally: `make backend` reads it, and without it only password logins work there.

**Changing a value:** update it in Vault Manager, then `kubectl -n product-dev rollout restart deploy/falcon`.
While this is on, `make ers-key` and `make heimdall-secret` have no effect in kind: the vault's values win.

**Turning it off:** remove `components` from `deploy/overlays/dev/kustomization.yaml` and deploy. Falcon uses the two
Secrets again: create them first with `make ers-key` and `make heimdall-secret`.

If the vault is down, access is refused or a key is missing, a new pod does not start. A running one is not affected.
