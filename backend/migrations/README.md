# Axel schema migrations

Logical model v0.3 plus the M11 person extension: 42 business entities in schema
`axel`, 4 views, and their constraints, triggers, indexes, non-personal seeds and
privileges. The migrations store and guard planning data. They do not perform
Apply or Save: the backend command layer is a later step (see
[invariant coverage](../docs/invariant-coverage.md)).

| File | Content |
|---|---|
| `bootstrap.sql` | technical schema `axel_migration` (installation marker, applied migrations, settings) |
| `M01_foundation` | roles, schema `axel`, period-guard mode, shared functions |
| `M02_identity` | organisation, season, section, section_season, account, external_identity |
| `M03_reference` | skater, coach, training_group, resource, their section affiliations, legacy_identifier |
| `M04_import` | source_file, import_batch, import_batch_file, extraction, source_week, source_block, source_activity, source_participant, operational_snapshot |
| `M05_planning` | planning_week, planning_revision |
| `M06_activity` | activity, activity_copy_provenance, activity_version, activity_coach, activity_group, activity_participant |
| `M07_template` | template, template_item |
| `M08_authorisation` | role, permission, role_permission, access_grant |
| `M09_workspace_audit` | retention_policy, edit_workspace, workspace_command, command_log |
| `M10_views_guards` | views, immutability and append-only triggers, runtime privileges |
| `M11_person` | optional organisation-scoped identity links, owner only |

Each `Mnn_*.up.sql` has a reverse `Mnn_*.down.sql`. The table-by-table
correspondence with the logical model is in
[schema-correspondence.md](../docs/schema-correspondence.md).

## Requirements

- PostgreSQL 16 or 17 with ICU support (the `und-x-icu` collation). The
  `btree_gist` extension is used when available; otherwise a trigger guard takes
  its place.
- A superuser of the target cluster. M01 creates the roles if they are missing
  and checks the roles it finds.
- `psql` and `sha256sum`. There is no ORM and no other dependency.

## Roles

| Role | Use |
|---|---|
| `axel_owner` | owns every object in `axel`; only migrations act as it (`SET LOCAL ROLE`) |
| `axel_app` | application runtime: reads everything except archived file content; writes drafts, workspaces and audit rows; never updates or deletes source or audit rows |
| `axel_import` | import runtime: the only runtime role that reads `source_file.content`; inserts archives, source rows, references and the initial planning layer |

All three roles are `NOLOGIN` group roles. Operations grant membership of
`axel_app` or `axel_import` to login roles. That step, like hosted role
creation, belongs to the deployment procedure and is not done by these files.

## Running

`migrate.sh` reads the SQL from this directory and runs each migration in one
transaction through `psql --single-transaction -f -`. It records each applied
migration in `axel_migration.schema_migration` with the SHA-256 of its up file.

```sh
export AXEL_PSQL='psql -X -h 127.0.0.1 -p 55433 -U axel -d axel'   # or: docker exec -i <container> psql -X -U axel -d axel
AXEL_ENVIRONMENT=local_test backend/migrations/migrate.sh up       # first run: marks the target, then applies M01..M11
backend/migrations/migrate.sh status                              # applied versions
backend/migrations/migrate.sh verify                              # stored checksums against the files
backend/migrations/migrate.sh up M05                              # apply up to M05
```

`AXEL_ENVIRONMENT` (`local_test`, `local_dev` or `hosted`) is needed only to mark
a new target. A marked target keeps its environment: running `up` or `down` with
another value is refused. A database without a marker counts as `hosted` in
`axel.environment()`, the strictest case.

Period guard: `PGOPTIONS=--axel.period_guard=trigger` forces the trigger
fallback (as without `btree_gist`), and `exclusion` requires `btree_gist`. The
default, `auto`, uses `btree_gist` when the server offers it. The chosen mode is
recorded in `axel_migration.setting`.

### Target checks of the runner

`up` and `down` change nothing unless all of the following hold:

- the target can be read, and its marker row exists and names a known environment;
- `AXEL_ENVIRONMENT`, when set, is the marker's environment;
- the marker's `system_identifier` is the running cluster's, read from
  `pg_control_system()`;
- every applied migration has its `up` file here, with the recorded checksum.

A failed read is an error. It is never taken for a new target, an empty list of
migrations or matching checksums; this also holds for `status` and `verify`.
Bootstrap refuses a cluster whose identifier it cannot read.

There is no command to bind a marker to another cluster. A database restored
elsewhere keeps the old identifier and is refused until the restore procedure
(T-17, not yet defined) says otherwise. Checksums cover the `up` files only: a
changed `down` file is not detected.

If an applied migration file changes on the disposable database, for example
after an interrupted qualification, `down` is refused too. Recreate the volume
with `make reset-test`.

## Rollback

```sh
backend/migrations/migrate.sh down        # revert the last applied migration
backend/migrations/migrate.sh down M06    # revert everything above M06
backend/migrations/migrate.sh down M00    # revert all migrations
```

`down` is refused unless the installation marker says `local_test` or
`local_dev`. On a hosted database, rollback follows the migration strategy
(backup restore, D-ROLLBACK), not these scripts. Reverse migrations drop tables
with their data. M01 removes only the roles, the extension and the owner
membership that it created itself (recorded in `axel_migration.setting`).
Schema `axel_migration` and its marker stay, so later runs still recognise
the target.

## Qualification (D29d)

The qualification runs only on the disposable local test database, with
synthetic data:

```sh
make db-qualify          # PostgreSQL 16, compose project axel-test, port 127.0.0.1:55433
make db-qualify-pg17     # optional: throwaway PostgreSQL 17 container, only if its image is already present
```

`tests/integration/db/run.sh` first checks the runner's refusals against a stub of
`psql` (`runner.sh`, which also runs alone, without a database). It then performs,
in order:

1. Target identification (below). It stops at the first doubt.
2. Bootstrap of the `local_test` marker and a catalog snapshot.
3. For each migration M01 to M11: apply, run the step checks, snapshot, revert,
   compare with the previous snapshot, re-apply, compare again, verify checksums.
4. Full reverse, compared with the initial catalog.
5. Full forward. Functional suites (`tests/integration/db/suite/`, each in a
   rolled-back transaction), T-12 Unicode parity cases generated by Node
   (`t12_unicode.mjs`), and concurrency checks on separate connections
   (`concurrency.sh`, committed synthetic data).
6. Full reverse and a fresh forward replay, followed by the suites again.
7. The period-guard trigger fallback (`axel.period_guard=trigger`): suites and
   concurrency again.
8. Final reverse. The runner's refusals again, on a short-lived database of the
   same cluster (`axel_runner_check`, dropped afterwards). Removal of the
   `axel_test` helper schema, and a summary.

Results go to `tests/integration/db/results/<run>/`, which git ignores:
`run.log`, one log per suite, catalog snapshots, and diffs when a comparison
fails. The exit status is 0 only if every check passed. Logs hold only synthetic
values and contain no credentials.

Catalog comparisons use effective privileges. PostgreSQL stores no ACL (NULL,
meaning the built-in default for the owner) until the first `GRANT` on an
object. After that it stores an explicit list, even once every grant has been
revoked. The snapshot therefore replaces a NULL ACL with `acldefault()` for
its owner and sorts the items. A reverse that leaves the owner's default rights
in explicit form compares equal. A grant left to any other role, or to
PUBLIC, still shows as a difference. Restoring the NULL form would need a direct
catalog update by a superuser, which the migrations do not perform.

### Disposable target checks

The database name is never enough on its own. Before writing anything,
`run.sh pg16` requires all of the following:

- exactly one running container for compose project `axel-test`, service `db`;
- compose files located in this checkout;
- a data directory on the `axel-test_postgres-data` volume;
- a port binding of `127.0.0.1:<TEST_DB_PORT>` (default 55433), and nothing else;
- the image `postgres:16-bookworm` and server major version 16;
- one of these two states:
  - an installation marker that says `local_test` and records the running
    cluster's own `system_identifier`;
  - or, before the first run, a database with no object outside the system
    schemas and no `axel_*` role.

The marker check is repeated before every reverse.

`run.sh pg17` starts its own container: it adds a run label, puts the data
directory on tmpfs, publishes no port, and uses an image already present
locally (`--pull never`). It removes the container at exit. If no
`postgres:17` image is present, it reports this and stops; nothing is installed.

If a run stops halfway, the state stays in place for inspection.
`make reset-test` recreates the disposable volume.

See the [person extension and hosting checks](../docs/identity-rollout.md) before staging an upgrade.
