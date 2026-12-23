.PHONY: install backend frontend build run test image kind-load pgaas-token check-token ers-key heimdall-secret deploy status port-forward undeploy clean

# Recipes use bash: `source` and /dev/tcp in scripts/pgaas-db.sh.
SHELL := /bin/bash

VERSION := $(shell node -p "require('./server/package.json').version")
IMAGE ?= falcon:$(VERSION)

install:
	cd server && npm install
	cd frontend && npm install

## Local development: `make backend` and `make frontend` in two terminals, open http://localhost:5177.
## The server uses Falcon's PGaas database from kind (scripts/pgaas-db.sh), so `make deploy` must have run once.
## ERS: the kind port-forward (`make port-forward` in the ERS repo, localhost:8198) and your key in ERS_KEY:
##   ERS_KEY=ers_… make backend
ERS_URL ?= http://localhost:8198
## Development password logins (admin and viewer), created on first start.
DEV_LOGINS ?= FALCON_ADMIN_PASSWORD=admin-dev-password FALCON_VIEWER_PASSWORD=viewer-dev-password
## Sign-in with Heimdall: the kind Heimdall (`make port-forward` in the Heimdall repo, localhost:8196), the same
## client secret as in kind (read from the Secret falcon-heimdall), the dev admin and viewer by their Heimdall "sub".
## Open Falcon on Vite's address (5177) for `make backend`, on 8099 for `make run`: that is where Heimdall sends you back.
HEIMDALL_ISSUER ?= http://localhost:8196
FALCON_ADMINS   ?= d2e88d69-8c14-4b96-957a-c94d840352c0
FALCON_VIEWERS  ?= a0b7e4d5-2335-4c35-b15c-18c3fea6a62c
OIDC_SECRET      = $$(kubectl -n product-dev get secret falcon-heimdall -o jsonpath='{.data.FALCON_OIDC_CLIENT_SECRET}' 2>/dev/null | base64 -d 2>/dev/null)
SIGN_IN          = HEIMDALL_ISSUER=$(HEIMDALL_ISSUER) FALCON_ADMINS=$(FALCON_ADMINS) FALCON_VIEWERS=$(FALCON_VIEWERS) FALCON_OIDC_CLIENT_SECRET="$(OIDC_SECRET)"

backend:
	source scripts/pgaas-db.sh && cd server && ERS_URL=$(ERS_URL) $(DEV_LOGINS) $(SIGN_IN) FALCON_PUBLIC_URL=http://localhost:5177 npm run dev

frontend:
	cd frontend && npm install && npm run dev

## One server with the UI bundled in, on the PGaas database: open http://localhost:8099.
build:
	cd frontend && npm ci && npm run build
	cd server && npm ci

run: build
	source scripts/pgaas-db.sh && cd server && ERS_URL=$(ERS_URL) $(DEV_LOGINS) $(SIGN_IN) FALCON_PUBLIC_URL=http://localhost:8099 npm start

## Server unit tests and the UI type check + lint
test:
	cd server && npm test
	cd frontend && npm run build && npm run lint

image:
	docker build -t $(IMAGE) .

# ---- kind --------------------------------------------------------------------------------------------------------
# Falcon in the local kind cluster: namespace product-$(ENV), its database from PGaas in infra-$(ENV), ERS in the
# same namespace. Manifests in deploy/overlays/$(ENV)/.
#   make pgaas-token    store the app token a PGaas admin issued for falcon/dev (once; asks for it, does not echo it)
#   With Vault Manager (docs/vault.md, on in dev) the next two are not used in kind; heimdall-secret still serves `make backend`.
#   make ers-key        store the access key of Falcon's ERS registration (once; asks for it, does not echo it)
#   make heimdall-secret store Falcon's client secret at Heimdall (once; asks for it, does not echo it)
#   make deploy         image → load into kind → apply → wait for the database
#   make port-forward   open http://localhost:$(LOCAL_PORT)
#   make undeploy       delete Falcon (the shared namespace and the database in PGaas stay)
KIND_CLUSTER ?= learn
ENV          ?= dev
NS           := product-$(ENV)
OVERLAY      := deploy/overlays/$(ENV)
# True when the overlay takes the ERS key and Heimdall secret from Vault Manager (docs/vault.md), not from Secrets.
USES_VAULT   := grep -q "^ *- .*components/vault-agent" $(OVERLAY)/kustomization.yaml
# Local ports per environment: dev 8199 (8099 is the local run).
LOCAL_PORT   ?= 8199

kind-load: image
	kind load docker-image $(IMAGE) --name $(KIND_CLUSTER)

## The token from PGaas → Registry → falcon/dev → issue token. pgaas-agent uses it to ask for the database.
pgaas-token:
	@kubectl apply -f $(OVERLAY)/namespace.yaml >/dev/null
	@printf "PGaas app token for falcon/$(ENV): "; stty -echo 2>/dev/null; read token; stty echo 2>/dev/null; echo; \
	  test -n "$$token" || { echo "no token given"; exit 1; }; \
	  kubectl -n $(NS) create secret generic falcon-pgaas-token --from-literal=PGAAS_TOKEN="$$token" \
	    --dry-run=client -o yaml | kubectl apply -f - >/dev/null && echo "secret/falcon-pgaas-token saved"
	@kubectl -n $(NS) rollout restart deploy/falcon >/dev/null 2>&1 || true

check-token:
	@kubectl -n $(NS) get secret falcon-pgaas-token >/dev/null 2>&1 || \
	  { echo "No PGaas app token yet: ask a PGaas admin to issue one for falcon/$(ENV), then run: make pgaas-token"; exit 1; }

## The key ERS shows once, after an admin approved Falcon's CONSUMER registration (docs/ers-registration.md).
ers-key:
	@kubectl apply -f $(OVERLAY)/namespace.yaml >/dev/null
	@printf "ERS access key for falcon (ers_…): "; stty -echo 2>/dev/null; read key; stty echo 2>/dev/null; echo; \
	  case "$$key" in ers_*) ;; *) echo "that does not look like an ERS key (ers_…)"; exit 1;; esac; \
	  kubectl -n $(NS) create secret generic falcon-ers-key --from-literal=ERS_KEY="$$key" \
	    --dry-run=client -o yaml | kubectl label --local -f - app.kubernetes.io/part-of=falcon -o yaml | kubectl apply -f - >/dev/null && echo "secret/falcon-ers-key saved"
	@kubectl -n $(NS) rollout restart deploy/falcon >/dev/null 2>&1 || true

## The client secret Heimdall showed once when the app "falcon" was registered (Heimdall → My apps; docs/heimdall.md).
heimdall-secret:
	@kubectl apply -f $(OVERLAY)/namespace.yaml >/dev/null
	@printf "Heimdall client secret for falcon: "; stty -echo 2>/dev/null; read secret; stty echo 2>/dev/null; echo; \
	  test -n "$$secret" || { echo "no secret given"; exit 1; }; \
	  kubectl -n $(NS) create secret generic falcon-heimdall --from-literal=FALCON_OIDC_CLIENT_SECRET="$$secret" \
	    --dry-run=client -o yaml | kubectl label --local -f - app.kubernetes.io/part-of=falcon -o yaml | kubectl apply -f - >/dev/null && echo "secret/falcon-heimdall saved"
	@kubectl -n $(NS) rollout restart deploy/falcon >/dev/null 2>&1 || true

deploy: kind-load check-token
	@# pgaas-agent used to be a Deployment of its own; it is a sidecar in Falcon's pod now, so the old one goes.
	@kubectl -n $(NS) delete deploy/falcon-pgaas-agent --ignore-not-found >/dev/null
	@# Same image tag after a rebuild: if it was already running, restart it so the pod picks up the new image.
	@existed=$$(kubectl -n $(NS) get deploy/falcon -o name 2>/dev/null); \
	  kubectl apply -k $(OVERLAY) && \
	  if [ -n "$$existed" ]; then kubectl -n $(NS) rollout restart deploy/falcon; fi
	@# Falcon waits for the Secret falcon-db, which its pgaas-agent sidecar writes once PGaas sends the credentials.
	kubectl -n $(NS) rollout status deploy/falcon --timeout=300s || \
	  { echo "Still waiting for the database: kubectl -n $(NS) logs deploy/falcon -c pgaas-agent"; exit 1; }
	@# The pod's ServiceAccount used to be called falcon-pgaas-agent; now that no pod runs as it, it goes.
	@kubectl -n $(NS) delete serviceaccount/falcon-pgaas-agent --ignore-not-found >/dev/null
	@$(USES_VAULT) || kubectl -n $(NS) get secret falcon-ers-key >/dev/null 2>&1 || echo "No ERS key yet: Falcon runs but reads nothing. Register it in ERS, then: make ers-key"
	@$(USES_VAULT) || kubectl -n $(NS) get secret falcon-heimdall >/dev/null 2>&1 || echo "No Heimdall client secret yet: only password logins work. Register falcon at Heimdall (docs/heimdall.md), then: make heimdall-secret"
	@echo "Now: make port-forward  ->  http://localhost:$(LOCAL_PORT)"

status:
	kubectl -n $(NS) get pods,svc -o wide -l app.kubernetes.io/part-of=falcon
	@db=$$(kubectl -n $(NS) get secret falcon-db -o jsonpath='{.data.PGDATABASE}' 2>/dev/null | base64 -d); \
	  echo "database: $${db:-not delivered yet (kubectl -n $(NS) logs deploy/falcon -c pgaas-agent)}"

port-forward:
	kubectl -n $(NS) port-forward svc/falcon $(LOCAL_PORT):8099

## The namespace is shared with the other product apps, so only Falcon's own objects go. The database stays in PGaas.
undeploy:
	kubectl -n $(NS) delete -k deploy/base --ignore-not-found
	kubectl -n $(NS) delete secret/falcon-pgaas-token secret/falcon-db secret/falcon-ers-key secret/falcon-heimdall --ignore-not-found

clean:
	rm -rf frontend/dist server/node_modules frontend/node_modules .run
