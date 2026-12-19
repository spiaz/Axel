# Shared functions of the database qualification. Sourced by run.sh and
# concurrency.sh; not executable on its own.
#
# Target safety: every destructive step runs only against a target whose
# identity was established by several independent facts, never by the database
# name alone. See backend/migrations/README.md, "Disposable target checks".

say() { echo "db-qualify: $*"; }
die() { echo "db-qualify: STOP: $*" >&2; exit 1; }
result() { echo "axel-test|$1|$2|${3:-}"; }

# psql on the target. TARGET_CID is set by resolve_target_*.
pg() { docker exec -i "${PG_ENV[@]}" "$TARGET_CID" psql -X -U axel -d axel -v ON_ERROR_STOP=1 "$@"; }
pgv() { pg -q -At -c "$1"; }
PG_ENV=(-e PGAPPNAME=axel-db-qualify)

# The axel-test compose database of `make test` (PostgreSQL 16).
resolve_target_pg16() {
  local repo="$1" port="${TEST_DB_PORT:-55433}" ids mount binding image project service workdir
  ids="$(AXEL_DB_PORT="$port" docker compose -f "$repo/compose.yaml" -p axel-test ps -q db)" \
    || die "cannot list the axel-test compose project; start it with: make db-qualify"
  [ "$(wc -w <<< "$ids")" -eq 1 ] || die "expected exactly one running db container in compose project axel-test, found: ${ids:-none}"
  TARGET_CID="$ids"
  project="$(docker inspect -f '{{index .Config.Labels "com.docker.compose.project"}}' "$TARGET_CID")"
  service="$(docker inspect -f '{{index .Config.Labels "com.docker.compose.service"}}' "$TARGET_CID")"
  workdir="$(docker inspect -f '{{index .Config.Labels "com.docker.compose.project.working_dir"}}' "$TARGET_CID")"
  mount="$(docker inspect -f '{{range .Mounts}}{{if eq .Destination "/var/lib/postgresql/data"}}{{.Type}}:{{.Name}}{{end}}{{end}}' "$TARGET_CID")"
  binding="$(docker port "$TARGET_CID" 5432/tcp | tr '\n' ' ')"
  image="$(docker inspect -f '{{.Config.Image}}' "$TARGET_CID")"
  [ "$project" = "axel-test" ] || die "container project label is '$project', not axel-test"
  [ "$service" = "db" ] || die "container service label is '$service', not db"
  [ "$(cd "$workdir" 2>/dev/null && pwd -P)" = "$(cd "$repo" && pwd -P)" ] || die "container belongs to compose files in '$workdir', not this checkout"
  [ "$mount" = "volume:axel-test_postgres-data" ] || die "data directory is '$mount', not the axel-test_postgres-data volume"
  [ "$binding" = "127.0.0.1:$port " ] || die "port binding is '$binding', not 127.0.0.1:$port only"
  [ "$image" = "postgres:16-bookworm" ] || die "image is '$image', not postgres:16-bookworm"
  EXPECTED_MAJOR=16
  say "target: compose project axel-test, service db, volume axel-test_postgres-data, 127.0.0.1:$port, $image"
}

# A throwaway PostgreSQL 17 container on tmpfs, only if its image is already
# present: nothing is pulled. Returns 2 when no image is available.
start_target_pg17() {
  local run_id="$1" image="" candidate secret
  for candidate in postgres:17-bookworm postgres:17; do
    if docker image inspect "$candidate" > /dev/null 2>&1; then image="$candidate"; break; fi
  done
  [ -n "$image" ] || return 2
  secret="$(od -An -N16 -tx1 /dev/urandom | tr -d ' \n')"
  TARGET_CID="$(docker run -d --rm --pull never --name "axel-d29d-pg17-$run_id" \
    --label axel.qualification=d29d --label "axel.run=$run_id" \
    --tmpfs /var/lib/postgresql/data:rw \
    -e POSTGRES_USER=axel -e POSTGRES_DB=axel -e POSTGRES_PASSWORD="$secret" "$image")"
  PG17_CONTAINER="$TARGET_CID"
  local i
  for i in $(seq 1 60); do
    if docker exec "$TARGET_CID" pg_isready -q -h 127.0.0.1 -U axel -d axel 2> /dev/null; then break; fi
    sleep 1
  done
  docker exec "$TARGET_CID" pg_isready -q -h 127.0.0.1 -U axel -d axel || die "PostgreSQL 17 container did not start"
  [ "$(docker inspect -f '{{index .Config.Labels "axel.run"}}' "$TARGET_CID")" = "$run_id" ] || die "PG17 container label mismatch"
  [ -z "$(docker port "$TARGET_CID")" ] || die "PG17 container publishes a port"
  docker inspect -f '{{json .HostConfig.Tmpfs}}' "$TARGET_CID" | grep -q '/var/lib/postgresql/data' || die "PG17 data directory is not on tmpfs"
  EXPECTED_MAJOR=17
  say "target: throwaway container axel-d29d-pg17-$run_id ($image, tmpfs, no published port)"
}

stop_target_pg17() {
  if [ -n "${PG17_CONTAINER:-}" ]; then
    docker stop "$PG17_CONTAINER" > /dev/null 2>&1 || true
    say "stopped throwaway PostgreSQL 17 container"
  fi
}

# Content checks of the target, before anything is written.
verify_target_content() {
  local version super marker
  version="$(pgv 'SHOW server_version_num')"
  [ "$((version / 10000))" -eq "$EXPECTED_MAJOR" ] || die "server version $version, expected major $EXPECTED_MAJOR"
  [ "$(pgv 'SELECT current_database()')" = "axel" ] || die "unexpected database"
  super="$(pgv 'SELECT rolsuper FROM pg_roles WHERE rolname = current_user')"
  [ "$super" = "t" ] || die "the local test user must be a superuser of the disposable cluster (role creation, pg_control_system)"
  marker="$(pgv "SELECT to_regclass('axel_migration.installation') IS NOT NULL")"
  if [ "$marker" = "t" ]; then
    assert_marker
    say "target marker: local_test, system identifier matches the running cluster"
  else
    [ "$(pgv "SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
              WHERE n.nspname NOT IN ('pg_catalog', 'information_schema', 'axel_test') AND n.nspname !~ '^pg_'")" = "0" ] \
      || die "the database holds objects but no installation marker; refusing to touch it (recreate it with: make reset-test)"
    [ "$(pgv "SELECT count(*) FROM pg_roles WHERE rolname IN ('axel_owner', 'axel_app', 'axel_import')")" = "0" ] \
      || die "axel_* roles exist without an installation marker; refusing to touch the cluster (make reset-test)"
    say "target: empty database without marker; it will be marked local_test"
  fi
  say "server version $version"
}

# Before every destructive step: the marker says local_test and names the
# running cluster's own system identifier.
assert_marker() {
  local env stored live
  env="$(pgv 'SELECT environment FROM axel_migration.installation')"
  stored="$(pgv 'SELECT system_identifier FROM axel_migration.installation')"
  live="$(pgv 'SELECT system_identifier::text FROM pg_control_system()')"
  [ "$env" = "local_test" ] || die "installation marker says '$env', not local_test"
  [ -n "$live" ] && [ "$stored" = "$live" ] || die "installation marker belongs to another cluster"
}
