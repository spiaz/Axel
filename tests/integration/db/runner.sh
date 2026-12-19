#!/usr/bin/env bash
# Target-safety checks of backend/migrations/migrate.sh (RC-SQL-05).
#
#   runner.sh            offline: a stub replaces psql; needs no database
#   runner.sh database   on the verified disposable target (called by run.sh with
#                        TARGET_CID and RUN_DIR set): uses its own short-lived
#                        database axel_runner_check, never the qualified one
#
# A refused command must exit with an error and send no migration script.
# AXEL_MIGRATE selects another runner file (to reproduce a finding on an older version).
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
. "$here/lib/common.sh"
MIGRATE="${AXEL_MIGRATE:-$here/../../../backend/migrations/migrate.sh}"
mode="${1:-offline}"
work="$(mktemp -d)"
failures=0
unset AXEL_ENVIRONMENT

pass() { result PASS "runner ($mode): $1" "${2:-}"; }
fail() { result FAIL "runner ($mode): $1" "${2:-}"; failures=$((failures + 1)); }
last_line() { tail -n 1 "$work/out" | tr '|' ' '; }

refused() { # name pattern command...
  local name="$1" pattern="$2" before after code=0
  shift 2
  before="$(mutations)"
  timeout 60 "$@" > "$work/out" 2>&1 < /dev/null || code=$?
  after="$(mutations)"
  if [ "$code" -eq 0 ]; then fail "$name" "accepted (exit 0): $(last_line)"
  elif [ "$before" != "$after" ]; then fail "$name" "exit $code, but the target was changed"
  elif ! grep -qF -- "$pattern" "$work/out"; then fail "$name" "exit $code without '$pattern': $(last_line)"
  else pass "$name" "$(last_line)"; fi
}
accepted() { # name pattern command...
  local name="$1" pattern="$2" code=0
  shift 2
  timeout 60 "$@" > "$work/out" 2>&1 < /dev/null || code=$?
  if [ "$code" -ne 0 ]; then fail "$name" "exit $code: $(last_line)"
  elif [ -n "$pattern" ] && ! grep -qF -- "$pattern" "$work/out"; then fail "$name" "no '$pattern' in the output: $(last_line)"
  else pass "$name"; fi
}

offline() {
  export STUB_STATE="$work/state"
  # The stub answers the runner's queries from files: marker (environment|stored
  # identifier), live (cluster identifier), applied (version|checksum). `offline`
  # and `unreadable` make every query, or the reads of schema_migration, fail.
  cat > "$work/psql" <<'STUB'
#!/usr/bin/env bash
set -euo pipefail
sql=""; script=no; environment=""
while [ $# -gt 0 ]; do
  case "$1" in
    -c) sql="$2"; shift ;;
    -f) script=yes; shift ;;
    -v) case "$2" in environment=*) environment="${2#environment=}" ;; esac; shift ;;
  esac
  shift
done
if [ -e "$STUB_STATE/offline" ]; then echo "psql: error: connection refused" >&2; exit 2; fi
if [ "$script" = yes ]; then
  cat > "$STUB_STATE/script"
  echo x >> "$STUB_STATE/mutations"
  if grep -q 'CREATE TABLE IF NOT EXISTS axel_migration.installation' "$STUB_STATE/script"; then
    echo "$environment|$(cat "$STUB_STATE/live")" > "$STUB_STATE/marker"
  fi
  sed -n "s/^INSERT INTO axel_migration.schema_migration .*VALUES ('\(M[0-9]*\)', '[^']*', '\([0-9a-f]*\)');\$/\1|\2/p" "$STUB_STATE/script" >> "$STUB_STATE/applied"
  for version in $(sed -n "s/^DELETE FROM axel_migration.schema_migration WHERE version = '\(M[0-9]*\)';\$/\1/p" "$STUB_STATE/script"); do
    sed -i "/^$version|/d" "$STUB_STATE/applied"
  done
  exit 0
fi
case "$sql" in
  *to_regclass*) if [ -e "$STUB_STATE/marker" ]; then echo t; else echo f; fi ;;
  *pg_control_system*)
    if [ ! -e "$STUB_STATE/live" ]; then echo "ERROR:  permission denied for function pg_control_system" >&2; exit 3; fi
    if [ -s "$STUB_STATE/marker" ]; then echo "$(cat "$STUB_STATE/marker")|$(cat "$STUB_STATE/live")"; fi ;;
  *schema_migration*)
    if [ -e "$STUB_STATE/unreadable" ]; then echo "ERROR:  permission denied for table schema_migration" >&2; exit 3; fi
    case "$sql" in *checksum*) sort "$STUB_STATE/applied" ;; *) sort "$STUB_STATE/applied" | cut -d'|' -f1 ;; esac ;;
  *installation*) cut -d'|' -f1 "$STUB_STATE/marker" ;;
  *) echo "stub: unexpected query: $sql" >&2; exit 4 ;;
esac
STUB
  chmod +x "$work/psql"
  export AXEL_PSQL="$work/psql"
  mutations() { wc -l < "$STUB_STATE/mutations"; }
  fresh() { # marker applied-up-to
    rm -rf "$STUB_STATE"; mkdir "$STUB_STATE"
    echo 7001 > "$STUB_STATE/live"; : > "$STUB_STATE/applied"; : > "$STUB_STATE/mutations"
    [ -z "$1" ] || echo "$1" > "$STUB_STATE/marker"
    local n
    for n in $(seq 1 "${2:-0}"); do
      n="$(printf 'M%02d' "$n")"
      echo "$n|$(sha256sum "$here"/../../../backend/migrations/"$n"_*.up.sql | cut -d' ' -f1)" >> "$STUB_STATE/applied"
    done
  }

  fresh ""
  refused "a new target needs an environment" "set AXEL_ENVIRONMENT" "$MIGRATE" up M02
  refused "a new target needs a known environment" "set AXEL_ENVIRONMENT" env AXEL_ENVIRONMENT=other "$MIGRATE" up M02
  accepted "a new target is marked, then migrated" "applied M02" env AXEL_ENVIRONMENT=local_test "$MIGRATE" up M02
  accepted "a marked target needs no environment" "applied M03" "$MIGRATE" up M03
  accepted "the same environment is accepted" "applied M04" env AXEL_ENVIRONMENT=local_test "$MIGRATE" up M04
  accepted "matching checksums are reported" "checksums match" "$MIGRATE" verify
  accepted "down reverts the last migration" "reverted M04" "$MIGRATE" down
  if [ "$(cut -d'|' -f1 "$STUB_STATE/applied" | tr '\n' ' ')" = "M01 M02 M03 " ]; then pass "down reverts only the last migration"
  else fail "down reverts only the last migration" "left: $(tr '\n' ' ' < "$STUB_STATE/applied" | cut -c1-80)"; fi

  fresh "local_test|7001" 2
  refused "up under another environment" "marked local_test" env AXEL_ENVIRONMENT=hosted "$MIGRATE" up
  refused "down under another environment" "marked local_test" env AXEL_ENVIRONMENT=local_dev "$MIGRATE" down
  refused "up M00 under another environment" "marked local_test" env AXEL_ENVIRONMENT=hosted "$MIGRATE" up M00

  fresh "local_test|7002" 2
  refused "up on another cluster" "another cluster" "$MIGRATE" up
  refused "down on another cluster" "another cluster" "$MIGRATE" down
  fresh "local_test|unavailable" 2
  refused "up with an unverified stored identifier" "another cluster" "$MIGRATE" up

  fresh "local_test|7001" 2; rm "$STUB_STATE/live"
  refused "up when the cluster identifier cannot be read" "cannot be verified" "$MIGRATE" up
  refused "down when the cluster identifier cannot be read" "cannot be verified" "$MIGRATE" down
  fresh "local_test|7001" 2; : > "$STUB_STATE/marker"
  refused "up without an installation row" "cannot be verified" "$MIGRATE" up
  refused "down without an installation row" "cannot be verified" "$MIGRATE" down

  fresh "local_test|7001" 2; sed -i '1s/|.*/|0000000000000000000000000000000000000000000000000000000000000000/' "$STUB_STATE/applied"
  refused "up after an applied file changed" "checksum differs: M01" "$MIGRATE" up
  refused "down after an applied file changed" "checksum differs: M01" "$MIGRATE" down
  refused "verify reports a changed file" "checksum differs: M01" "$MIGRATE" verify
  fresh "local_test|7001" 2; echo "M42|$(printf '0%.0s' $(seq 1 64))" >> "$STUB_STATE/applied"
  refused "up over an applied migration without a file" "M42" "$MIGRATE" up
  refused "down over an applied migration without a file" "M42" "$MIGRATE" down

  fresh "local_test|7001" 2; : > "$STUB_STATE/unreadable"
  refused "verify when the checksums cannot be read" "cannot read" "$MIGRATE" verify
  refused "up when the applied migrations cannot be read" "cannot read" "$MIGRATE" up
  refused "down when the applied migrations cannot be read" "cannot read" "$MIGRATE" down
  refused "status when the applied migrations cannot be read" "cannot read" "$MIGRATE" status

  fresh "local_test|7001" 2; : > "$STUB_STATE/offline"
  refused "up without a connection" "cannot read" env AXEL_ENVIRONMENT=local_test "$MIGRATE" up
  refused "down without a connection" "cannot read" "$MIGRATE" down
  refused "verify without a connection" "cannot read" "$MIGRATE" verify
  refused "status without a connection" "cannot read" "$MIGRATE" status

  fresh "hosted|7001" 2
  refused "down on a hosted installation" "refused on a hosted" "$MIGRATE" down
  accepted "up on a verified hosted installation" "applied M03" env AXEL_ENVIRONMENT=hosted "$MIGRATE" up M03
}

database() {
  : "${TARGET_CID:?}"
  local db=axel_runner_check zero
  zero="$(printf '0%.0s' $(seq 1 64))"
  assert_marker
  pg -q -c "DROP DATABASE IF EXISTS $db" > /dev/null 2>&1
  pg -q -c "CREATE DATABASE $db" > /dev/null
  sqlv() { docker exec -i "$TARGET_CID" psql -X -U axel -d "$db" -v ON_ERROR_STOP=1 -q -At -c "$1"; }
  mutations() {
    sqlv "SELECT coalesce(to_regnamespace('axel')::text, 'none')"
    sqlv "SELECT count(*) FROM axel_migration.schema_migration"
  }
  export AXEL_PSQL="docker exec -i $TARGET_CID psql -X -U axel -d $db"
  accepted "a new target is marked" "" env AXEL_ENVIRONMENT=local_dev "$MIGRATE" up M00
  if [ "$(sqlv "SELECT environment = 'local_dev' AND system_identifier = (SELECT c.system_identifier::text FROM pg_control_system() c) FROM axel_migration.installation")" = t ]
  then pass "the marker names the environment and the cluster"; else fail "the marker names the environment and the cluster"; fi
  refused "up under another environment" "marked local_dev" env AXEL_ENVIRONMENT=local_test "$MIGRATE" up M01
  sqlv "UPDATE axel_migration.installation SET system_identifier = '1'"
  refused "up on another cluster" "another cluster" "$MIGRATE" up M01
  refused "down on another cluster" "another cluster" "$MIGRATE" down M00
  sqlv "UPDATE axel_migration.installation SET system_identifier = (SELECT c.system_identifier::text FROM pg_control_system() c)"
  sqlv "INSERT INTO axel_migration.schema_migration (version, name, checksum) VALUES ('M01', 'foundation', '$zero')"
  refused "up after an applied file changed" "checksum differs: M01" "$MIGRATE" up M02
  refused "down after an applied file changed" "checksum differs: M01" "$MIGRATE" down M00
  refused "verify reports a changed file" "checksum differs: M01" "$MIGRATE" verify
  sqlv "DELETE FROM axel_migration.schema_migration"
  sqlv "DELETE FROM axel_migration.installation"
  refused "up without an installation row" "cannot be verified" "$MIGRATE" up M01
  export AXEL_PSQL="docker exec -i $TARGET_CID psql -X -U axel -d axel_runner_missing"
  refused "verify without a connection" "cannot read" "$MIGRATE" verify
  refused "down without a connection" "cannot read" "$MIGRATE" down M00
  if [ "$(sqlv "SELECT to_regnamespace('axel') IS NULL")" = t ]; then pass "no refused command created the schema"; else fail "no refused command created the schema"; fi
  pg -q -c "DROP DATABASE $db" > /dev/null
}

case "$mode" in
  offline) offline ;;
  database) database ;;
  *) echo "usage: $0 [offline|database]" >&2; exit 2 ;;
esac
rm -rf "$work"
[ "$failures" -eq 0 ] || say "runner checks ($mode): $failures failed"
