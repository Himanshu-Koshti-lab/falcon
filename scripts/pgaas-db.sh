# Use Falcon's PGaas database (falcon-dev-host-request-db) from your machine.
#
#   source scripts/pgaas-db.sh       (`make backend` and `make run` do this for you)
#
# Reads the Secret "falcon-db" that pgaas-agent wrote in the kind cluster, makes sure PGaas's PostgreSQL is
# reachable on localhost:$PGAAS_LOCAL_PORT (a kubectl port-forward, started if needed), and exports
# DATABASE_URL for the app. The password is never printed or written to disk.
#
# Needs: kubectl pointing at the kind cluster, with Falcon deployed once (`make deploy`). The local run and
# the in-cluster Falcon then share the same events.

PGAAS_LOCAL_PORT="${PGAAS_LOCAL_PORT:-15432}"
# Falcon runs in product-dev; PGaas and its PostgreSQL in infra-dev.
FALCON_NS="${FALCON_NS:-product-dev}"
PGAAS_NS="${PGAAS_NS:-infra-dev}"
PGAAS_PF_PID_FILE="${PGAAS_PF_PID_FILE:-$(pwd)/.run/pgaas-port-forward.pid}"

_pgaas_fail() { echo "pgaas-db: $*" >&2; return 1; }

# Through stdin, not argv: the password never shows in the process list.
_pgaas_enc() { printf %s "$1" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>process.stdout.write(encodeURIComponent(s)))'; }

_pgaas_port_open() { (exec 3<>"/dev/tcp/127.0.0.1/$PGAAS_LOCAL_PORT") 2>/dev/null; }

pgaas_db_env() {
  command -v kubectl >/dev/null || { _pgaas_fail "kubectl not found"; return 1; }
  local value
  value=$(kubectl -n "$FALCON_NS" get secret falcon-db -o jsonpath='{.data.PGDATABASE}' 2>/dev/null)
  if [ -z "$value" ]; then
    _pgaas_fail "no Secret falcon-db in the cluster yet. Run 'make deploy' once (it gets the database from PGaas),
           or check: kubectl -n $FALCON_NS logs deploy/falcon -c pgaas-agent"
    return 1
  fi
  _pgaas_get() { kubectl -n "$FALCON_NS" get secret falcon-db -o jsonpath="{.data.$1}" | base64 -d; }

  # Reuse a port-forward that is already there (other apps' scripts use the same port), else start one.
  if ! _pgaas_port_open; then
    mkdir -p "$(dirname "$PGAAS_PF_PID_FILE")"
    kubectl -n "$PGAAS_NS" port-forward svc/postgres "$PGAAS_LOCAL_PORT:5432" >/dev/null 2>&1 &
    echo $! > "$PGAAS_PF_PID_FILE"
    for _ in $(seq 1 30); do _pgaas_port_open && break; sleep 0.3; done
    _pgaas_port_open || { _pgaas_fail "could not reach PGaas PostgreSQL on localhost:$PGAAS_LOCAL_PORT"; return 1; }
  fi

  local database user password; database=$(_pgaas_get PGDATABASE); user=$(_pgaas_get PGUSER); password=$(_pgaas_get PGPASSWORD)
  # The user name and password are URL-encoded, as pgaas-agent does for the in-cluster DATABASE_URL.
  export DATABASE_URL; DATABASE_URL="postgresql://$(_pgaas_enc "$user"):$(_pgaas_enc "$password")@localhost:$PGAAS_LOCAL_PORT/$database"
  echo "🐘 Database: $database from PGaas (localhost:$PGAAS_LOCAL_PORT)"
}

# Stops the port-forward, but only if this script started it.
pgaas_db_stop() {
  [ -f "$PGAAS_PF_PID_FILE" ] && kill "$(cat "$PGAAS_PF_PID_FILE")" 2>/dev/null
  rm -f "$PGAAS_PF_PID_FILE"
}

# PGAAS_DB_FUNCTIONS_ONLY=1 only defines the functions (`make down` uses it to call pgaas_db_stop).
[ "${PGAAS_DB_FUNCTIONS_ONLY:-}" = 1 ] || pgaas_db_env || return 1 2>/dev/null || exit 1
