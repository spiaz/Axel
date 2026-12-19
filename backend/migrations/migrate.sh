#!/usr/bin/env bash
# Axel schema migrations: apply, revert, list and verify the versioned migrations
# M01 to M11 of this folder. Each migration runs in one transaction and records
# itself in axel_migration.schema_migration with the SHA-256 of its up file.
#
# Usage:
#   migrate.sh up [Mnn]      apply pending migrations up to Mnn (default: all)
#   migrate.sh down [Mnn]    revert applied migrations above Mnn (default: the last one;
#                            M00 reverts everything). Local installations only.
#   migrate.sh status        list applied migrations
#   migrate.sh verify        check applied checksums against the files
#
# Environment:
#   AXEL_PSQL         command that runs psql on the target and reads SQL from
#                     standard input (default: "psql -X", with the usual PG* variables)
#   AXEL_ENVIRONMENT  local_test, local_dev or hosted; required only to mark a new
#                     target. A marked target keeps its environment: up and down
#                     are refused when this variable names another one.
#
# up and down change nothing unless the installation marker names the running
# cluster and every applied migration still matches its file. A target that cannot
# be read is refused, never taken for a new or an empty one.
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
read -r -a PSQL <<< "${AXEL_PSQL:-psql -X}"

die() { echo "migrate: $*" >&2; exit 1; }
# Reads the script from standard input; --single-transaction applies to -f.
sql() { "${PSQL[@]}" -q -v ON_ERROR_STOP=1 --single-transaction "$@" -f -; }
value() { "${PSQL[@]}" -q -At -v ON_ERROR_STOP=1 -c "$1"; }

migrations() { (cd "$here" && ls M[0-9][0-9]_*.up.sql | sort); }
version_of() { basename "$1" | cut -c1-3; }
file_of() { (cd "$here" && ls "$1"_*.up.sql); }
checksum() { sha256sum "$here/$1" | cut -d' ' -f1; }

# Reads are checked one by one: bash ignores a failed command substitution in a
# test, in a for list or in <( ).
bootstrapped() {
  local found
  found="$(value "SELECT to_regclass('axel_migration.installation') IS NOT NULL")" || die "cannot read the target"
  [ "$found" = "t" ]
}
environment() { value "SELECT environment FROM axel_migration.installation" || die "cannot read the installation marker"; }
applied() { value "SELECT version FROM axel_migration.schema_migration ORDER BY version" || die "cannot read the applied migrations"; }

# The marker must name this environment (when AXEL_ENVIRONMENT is set) and the
# cluster that is running. There is no automatic rebinding to another cluster.
assert_target() {
  local row env stored live
  row="$(value "SELECT i.environment || '|' || i.system_identifier || '|' || (SELECT c.system_identifier::text FROM pg_control_system() AS c)
                FROM axel_migration.installation AS i")" || die "the target cannot be verified"
  IFS='|' read -r env stored live <<< "$row"
  case "$env" in local_test|local_dev|hosted) ;; *) die "the target cannot be verified: no valid installation marker" ;; esac
  [[ "$live" =~ ^[0-9]+$ ]] || die "the target cannot be verified: no cluster identifier"
  [ "$stored" = "$live" ] || die "the installation marker belongs to another cluster"
  if [ -n "${AXEL_ENVIRONMENT:-}" ] && [ "$AXEL_ENVIRONMENT" != "$env" ]; then
    die "the target is marked $env and cannot be used as $AXEL_ENVIRONMENT"
  fi
}

# Every applied migration has a local up file with the recorded checksum.
check_applied() {
  local rows version stored file actual failed=0
  rows="$(value "SELECT version || '|' || checksum FROM axel_migration.schema_migration ORDER BY version")" \
    || die "cannot read the applied migrations"
  while IFS='|' read -r version stored; do
    [ -n "$version" ] || continue
    file="$(file_of "$version" 2> /dev/null)" || die "applied migration $version has no file here"
    actual="$(checksum "$file")" || die "cannot read $file"
    if [ "$actual" != "$stored" ]; then echo "checksum differs: $version" >&2; failed=1; fi
  done <<< "$rows"
  return "$failed"
}

assert_mutable() {
  assert_target
  check_applied || die "applied migrations differ from the files; nothing was changed"
}

bootstrap() {
  if bootstrapped; then return; fi
  case "${AXEL_ENVIRONMENT:-}" in
    local_test|local_dev|hosted) ;;
    *) die "new target: set AXEL_ENVIRONMENT to local_test, local_dev or hosted" ;;
  esac
  sql -v environment="$AXEL_ENVIRONMENT" < "$here/bootstrap.sql"
}

up() {
  local target="${1:-M99}" already files file version name expected=1
  already="$(applied)"
  files="$(migrations)" || die "cannot list the migration files"
  for file in $files; do
    version="$(version_of "$file")"
    [ "$version" \> "$target" ] && break
    if [ "$version" != "$(printf 'M%02d' "$expected")" ]; then die "unexpected migration file $file"; fi
    expected=$((expected + 1))
    if grep -qx "$version" <<< "$already"; then continue; fi
    name="${file%.up.sql}"
    {
      printf 'SET client_min_messages = warning;\n'
      cat "$here/$file"
      printf "\nRESET ROLE;\nINSERT INTO axel_migration.schema_migration (version, name, checksum) VALUES ('%s', '%s', '%s');\n" \
        "$version" "${name#M[0-9][0-9]_}" "$(checksum "$file")"
    } | sql
    echo "applied $version"
  done
}

down() {
  local env target versions version file
  env="$(environment)"
  case "$env" in local_test|local_dev) ;; *) die "down is refused on a $env installation" ;; esac
  versions="$(applied)"
  if [ $# -gt 0 ]; then
    target="$1"
  elif [ "$(wc -l <<< "$versions")" -le 1 ]; then
    target=M00
  else
    target="$(tail -n 2 <<< "$versions" | head -n 1)"
  fi
  for version in $(sort -r <<< "$versions"); do
    [ "$version" \> "$target" ] || break
    file="$(file_of "$version")"
    {
      printf 'SET client_min_messages = warning;\n'
      cat "$here/${file%.up.sql}.down.sql"
      printf "\nRESET ROLE;\nDELETE FROM axel_migration.schema_migration WHERE version = '%s';\n" "$version"
    } | sql
    echo "reverted $version"
  done
}

verify() {
  check_applied || return 1
  echo "checksums match"
}

command="${1:-}"
shift || true
case "$command" in
  up) bootstrap; assert_mutable; up "$@" ;;
  down) bootstrapped || die "target has no migration metadata"; assert_mutable; down "$@" ;;
  status) if bootstrapped; then applied; else echo "no migration metadata"; fi ;;
  verify) bootstrapped || die "target has no migration metadata"; verify ;;
  *) sed -n '2,24p' "$0"; exit 2 ;;
esac
