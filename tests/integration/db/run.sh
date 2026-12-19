#!/usr/bin/env bash
# D29d database qualification of the Axel schema on a disposable local PostgreSQL.
#
#   tests/integration/db/run.sh pg16   the axel-test compose database (make db-qualify)
#   tests/integration/db/run.sh pg17   a throwaway PostgreSQL 17 container, only if
#                                      its image is already present (make db-qualify-pg17)
#
# Sequence (see backend/migrations/README.md):
#   0. migration runner safety against a stub (no database);
#   1. identify and verify the target; stop at the first doubt;
#   2. bootstrap the local_test marker; snapshot the catalog;
#   3. for each migration: apply, check, snapshot, revert, compare, re-apply, compare;
#   4. full reverse, compare with the initial snapshot;
#   5. full forward, functional suites, concurrency checks;
#   6. full reverse, fresh forward replay, suites again;
#   7. trigger fallback of the period guard (no btree_gist): reverse, forward with
#      axel.period_guard=trigger, suites, concurrency;
#   8. full reverse, final comparison; migration runner safety on a short-lived
#      database of its own; remove the test helpers, summary.
# Only synthetic data is written. Results go to tests/integration/db/results/
# (ignored by git). Exit status 0 only when every check passed.
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
repo="$(cd "$here/../../.." && pwd)"
. "$here/lib/common.sh"

target="${1:-}"
case "$target" in pg16|pg17) ;; *) echo "usage: $0 pg16|pg17" >&2; exit 2 ;; esac
command -v docker > /dev/null || die "docker is required"
command -v node > /dev/null || die "node is required (T-12 cases)"

run_id="$(date -u +%Y%m%dT%H%M%SZ)-$target"
RUN_DIR="$here/results/$run_id"
mkdir -p "$RUN_DIR"
export RUN_DIR
exec > >(tee -a "$RUN_DIR/run.log") 2>&1
say "run $run_id"
"$here/runner.sh" offline || result FAIL "runner (offline)" "script aborted"

if [ "$target" = pg16 ]; then
  resolve_target_pg16 "$repo"
else
  trap stop_target_pg17 EXIT
  if ! start_target_pg17 "$run_id"; then
    result INFO "pg17" "no postgres:17 image present locally; PostgreSQL 17 qualification not run (nothing pulled)"
    exit 0
  fi
fi
export TARGET_CID
verify_target_content

MIGRATE="$repo/backend/migrations/migrate.sh"
psql_base="docker exec -i -e PGAPPNAME=axel-migrate $TARGET_CID psql -X -U axel -d axel"
export AXEL_PSQL="$psql_base"
aborted=0

migrate() { "$MIGRATE" "$@" > "$RUN_DIR/migrate.out" 2>&1 || { cat "$RUN_DIR/migrate.out"; return 1; }; }
must() { # label command...
  local label="$1"; shift
  if "$@"; then return 0; fi
  result FAIL "$label" "command failed; the run stops here (state left for inspection; make reset-test recreates the volume)"
  aborted=1
  summary
  exit 1
}
snapshot() { pg -q -At -f - < "$here/lib/catalog.sql" > "$RUN_DIR/catalog-$1.txt"; }
same() { # label snapshot-a snapshot-b
  if cmp -s "$RUN_DIR/catalog-$2.txt" "$RUN_DIR/catalog-$3.txt"; then
    result PASS "$1"
  else
    diff "$RUN_DIR/catalog-$2.txt" "$RUN_DIR/catalog-$3.txt" > "$RUN_DIR/diff-$2-$3.txt" || true
    result FAIL "$1" "catalog differs, see diff-$2-$3.txt"
  fi
}
down_all() { assert_marker; migrate down M00; }
install_helpers() { pg -q -f - < "$here/lib/assert.sql" > /dev/null && pg -q -f - < "$here/lib/fixture.sql" > /dev/null; }

suites() { # pass-label
  local file name out
  for file in "$here"/suite/*.sql; do
    name="$(basename "$file" .sql)"
    out="$RUN_DIR/$1-$name.log"
    if { echo 'BEGIN;'; cat "$file"; [ "$name" = 06_template ] && node "$here/t12_unicode.mjs"; echo 'ROLLBACK;'; } \
         | pg -q -At -f - > "$out" 2>&1; then
      say "$1 $name: $(grep -c 'axel-test|PASS|' "$out" || true) pass, $(grep -c 'axel-test|FAIL|' "$out" || true) fail, $(grep -c 'axel-test|INFO|' "$out" || true) info"
    else
      result FAIL "$1 $name" "suite aborted: $(grep -m1 'ERROR' "$out")"
    fi
    grep 'axel-test|FAIL|' "$out" | sed 's/^.*axel-test|FAIL|/  failed: /' || true
  done
}

summary() {
  local pass fail info
  pass="$(cat "$RUN_DIR"/*.log | grep -c 'axel-test|PASS|' || true)"
  fail="$(cat "$RUN_DIR"/*.log | grep -c 'axel-test|FAIL|' || true)"
  info="$(cat "$RUN_DIR"/*.log | grep -c 'axel-test|INFO|' || true)"
  say "summary $run_id: $pass pass, $fail fail, $info info$([ "$aborted" = 1 ] && echo ', ABORTED')"
  say "results: $RUN_DIR"
  [ "$fail" = 0 ] && [ "$aborted" = 0 ]
}

# 2. Prepare: revert an earlier run, install helpers, bootstrap, snapshot.
if [ "$(pgv "SELECT to_regclass('axel_migration.schema_migration') IS NOT NULL")" = t ] \
   && [ -n "$(pgv 'SELECT version FROM axel_migration.schema_migration LIMIT 1')" ]; then
  say "reverting the migrations of an earlier run"
  must "prepare: revert earlier run" down_all
fi
must "prepare: test helpers" install_helpers
must "bootstrap: local_test marker" env AXEL_ENVIRONMENT=local_test "$MIGRATE" up M00
assert_marker
result PASS "bootstrap: marker local_test bound to this cluster"
snapshot M00
cp "$RUN_DIR/catalog-M00.txt" "$RUN_DIR/catalog-initial.txt"

# 3. Each migration in order: apply, test, reverse, re-apply.
previous=M00
for n in $(seq 1 11); do
  step="$(printf 'M%02d' "$n")"
  must "$step up" migrate up "$step"
  pg -q -At -v step="$step" -f - < "$here/steps.sql" > "$RUN_DIR/step-$step.log" 2>&1 \
    || result FAIL "$step checks" "aborted: $(grep -m1 ERROR "$RUN_DIR/step-$step.log")"
  say "$step: $(grep -c 'axel-test|PASS|' "$RUN_DIR/step-$step.log" || true) pass, $(grep -c 'axel-test|FAIL|' "$RUN_DIR/step-$step.log" || true) fail"
  snapshot "$step"
  assert_marker
  must "$step down" migrate down "$previous"
  snapshot "$step-reverted"
  same "$step reverse restores the catalog of $previous" "$previous" "$step-reverted"
  must "$step re-apply" migrate up "$step"
  snapshot "$step-reapplied"
  same "$step re-apply reproduces the catalog" "$step" "$step-reapplied"
  must "$step checksums" migrate verify
  previous="$step"
done

# 4. Full reverse.
must "full reverse" down_all
snapshot full-reverse
same "full reverse restores the initial catalog" M00 full-reverse

# 5. Full forward, suites, concurrency.
must "full forward" migrate up
snapshot full-forward
same "full forward reproduces the step-by-step catalog" M11 full-forward
suites forward
CONCURRENCY_LABEL=concurrency-forward "$here/concurrency.sh" || result FAIL "concurrency (forward)" "script aborted"

# 6. Full reverse and fresh forward replay.
must "reverse before replay" down_all
snapshot replay-reverse
same "reverse after data restores the initial catalog" M00 replay-reverse
must "fresh forward replay" migrate up
snapshot replay
same "fresh replay reproduces the catalog" M11 replay
suites replay

# 7. Period guard trigger fallback (as without btree_gist).
must "reverse before trigger mode" down_all
must "forward in trigger mode" env AXEL_PSQL="docker exec -i -e PGAPPNAME=axel-migrate -e PGOPTIONS=--axel.period_guard=trigger $TARGET_CID psql -X -U axel -d axel" "$MIGRATE" up
if [ "$(pgv "SELECT value FROM axel_migration.setting WHERE key = 'period_guard'")" = trigger ] \
   && [ "$(pgv "SELECT count(*) FROM pg_constraint WHERE contype = 'x' AND connamespace = 'axel'::regnamespace")" = 0 ]; then
  result PASS "trigger mode: period guard installed as triggers, no exclusion constraint"
else
  result FAIL "trigger mode: period guard installed as triggers, no exclusion constraint"
fi
suites trigger
CONCURRENCY_LABEL=concurrency-trigger "$here/concurrency.sh" || result FAIL "concurrency (trigger mode)" "script aborted"

# 8. Final reverse and cleanup.
must "final reverse" down_all
snapshot final
same "final reverse restores the initial catalog" M00 final
"$here/runner.sh" database || result FAIL "runner (database)" "script aborted"
pg -q -c 'DROP SCHEMA axel_test CASCADE' > /dev/null
say "left: the local_test marker schema axel_migration (empty of migrations); everything else reverted"
summary
