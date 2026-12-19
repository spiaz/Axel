# SQL schema and logical model v0.3

This page maps each logical entity to its SQL table: the migration that creates
it and the main constraints. Column names follow logical model v0.3. The
differences are listed at the end. Section numbers refer to the logical model.
Each table carries a `COMMENT` naming its section.

## Business entities (42 including the M11 extension)

| Model | Entity | SQL table | Migration | Main keys and guards |
|---|---|---|---|---|
| 2.2 | organisation | `axel.organisation` | M02 | UK `code` |
| 2.2 | season | `axel.season` | M02 | UK `code`; `ends_on > starts_on` |
| 2.2 | section | `axel.section` | M02 | UK (`organisation_id`, `code`) |
| 2.2 | section_season | `axel.section_season` | M02 | PK (`section_id`, `season_id`); target of the extraction and week FKs |
| 2.1 | account | `axel.account` | M02 | kind `human` or `system`; closed implies `closed_at`; never deleted (I-38); seed: system account `00000000-0000-4000-8000-000000000001` |
| 2.1 | external_identity | `axel.external_identity` | M02 | UK (`provider`, `subject`); one active per account and provider; only revocation changes it (I-56) |
| 2.3 | skater | `axel.skater` | M03 | owned by the organisation; `display_label` potentially identifying |
| 2.3 | skater_section | `axel.skater_section` | M03 | inclusive dates; I-24 same organisation; I-51 no overlap |
| 2.3 | coach | `axel.coach` | M03 | owned by the organisation |
| 2.3 | coach_section | `axel.coach_section` | M03 | as skater_section |
| 2.3 | group | `axel.training_group` | M03 | SQL name per D-NAME; R9 attributes nullable and unused |
| 2.3 | resource | `axel.resource` | M03 | `kind` null or `ice`/`off_ice` (R9) |
| 2.3 | resource_section | `axel.resource_section` | M03 | as skater_section |
| 2.5 | legacy_identifier | `axel.legacy_identifier` | M03 (FKs in M04, M06, M07) | UK (`id_kind`, `namespace`, `legacy_value`); exactly one target matching `id_kind`; immutable (I-02) |
| 2.5 | source_file | `axel.source_file` | M04 | UK `sha256`; hash and size checked against `content` (I-48, I-59); content readable by `axel_import` only (I-27) |
| 2.5 | import_batch | `axel.import_batch` | M04 | I-44 backup reference on hosted applied imports; the outcome is recorded once; never deleted (I-59) |
| 2.5 | import_batch_file | `axel.import_batch_file` | M04 | relative logical path; immutable |
| 2.5 | extraction | `axel.extraction` | M04 | UK (`section_id`, `extraction_version`) (I-60); FK to section_season |
| 2.5 | source_week | `axel.source_week` | M04 | UK (`extraction_id`, `week_code`); Monday |
| 2.5 | source_block | `axel.source_block` | M04 | UK (`source_week_id`, `block_key`) (A3); times both null or a valid interval |
| 2.5 | source_activity | `axel.source_activity` | M04 | UK (`extraction_id`, `source_key`) (RC-06); `own_time_state` absent/unknown/known (RC-02a); four list states (I-16) |
| 2.5 | source_participant | `axel.source_participant` | M04 | one row per skater; I-16 at commit; labels and candidates stay in the archive (I-27) |
| 2.5 | operational_snapshot | `axel.operational_snapshot` | M04 | UK `source_file_id`; immutable |
| 2.6 | planning_week | `axel.planning_week` | M05 | UK (`section_id`, `date_start`), UK `source_week_id`, unique `lower(week_code)` per section and season (I-11); Monday and ISO week (I-12); `week_origin` drives the Draft tag (I-68); immutable |
| 2.6 | planning_revision | `axel.planning_revision` | M05 | one draft per week (I-08); created as draft, allowed transitions, frozen when not draft (I-05 guard, I-06); reason (I-07); `version` +1 (I-31) |
| 2.7 | activity | `axel.activity` | M06 | no week column (RC-01); one primary per source activity, split parts keep the origin (I-03); `creation_seq` (I-67); immutable (I-09) |
| 2.7 | activity_copy_provenance | `axel.activity_copy_provenance` | M06 (template FK in M07) | required for week and template copies at commit; immutable (I-13) |
| 2.7 | activity_version | `axel.activity_version` | M06 | composite FK to the revision's week (I-54); time model (I-19); comment of at most 2000 UTF-16 units (R2); P-PART; I-16 at commit; draft only (I-06); single placement (I-53); deleted only by a move to another draft, frozen once replaced (I-09); `row_version` +1 (I-31) |
| 2.7 | activity_coach | `axel.activity_coach` | M06 | ordered; organisation of the coach (I-24); as the two tables below: written under a lock on the version (I-16), frozen with a replaced version (I-09) |
| 2.7 | activity_group | `axel.activity_group` | M06 | a group of the section or a tolerated unresolved reference (I-65) |
| 2.7 | activity_participant | `axel.activity_participant` | M06 | open non-empty status (I-17); one row per skater (I-18) |
| 2.8 | template | `axel.template` | M07 | name trimmed, 1–100 UTF-16 units; unique `lower(name COLLATE "und-x-icu")` among live templates of a section (T-12); soft delete once (U4) |
| 2.8 | template_item | `axel.template_item` | M07 | object snapshot; immutable; none on a deleted template (L-TPL) |
| 2.9 | role | `axel.role` | M08 | 6 proposed codes seeded, labels only |
| 2.9 | permission | `axel.permission` | M08 | 13 codes seeded; `allowed_scopes` empty until B-2 |
| 2.9 | role_permission | `axel.role_permission` | M08 | empty until B-2 |
| 2.9 | access_grant | `axel.access_grant` | M08 | one scope column per `scope_kind`; human accounts only; organisation scope needs a reason and organisation-wide permissions (I-30); only revocation and the end date change it; never deleted |
| 2.11 | retention_policy | `axel.retention_policy` | M09 | 5 categories seeded without duration (B-3, I-39) |
| 2.10 | edit_workspace | `axel.edit_workspace` | M09 | one open or expired workspace per account and section (C-WS); immutable ownership (I-73); life cycle and `workspace_version` (I-72, I-74); saved only with its saved outcome (I-64) |
| 2.10 | workspace_command | `axel.workspace_command` | M09 | appended to an open workspace in `seq` order, under a lock on the workspace; identifiers and observed content fixed (I-70, I-71); only the preconditions change (rebase); purged only with a closed workspace |
| 2.11 | command_log | `axel.command_log` | M09 | append-only (I-37); actor (I-38); at most one `saved`/`conflict` outcome per `save_attempt_id` and non-null attempt, workspace and `section_id` on outcomes (I-64); a command applied at most once |
| extension | person | `axel.person` | M11 | verified links to profiles within one organisation and an optional human account |

## Entities deferred by the D29d scope (not created)

| Tag | Entities |
|---|---|
| [V] validation and publication | planning_transition, publication, revision_reference_label |
| [L] later | group_membership, extraction_activity_map |
| [F] families and bookings | family, family_link, booking_slot, booking_request, booking_decision |

No column, constraint or seed anticipates their business rules.

## Views (M10)

| Model | View | Content |
|---|---|---|
| 2.5 | `axel.source_activity_window` | effective source time: own interval when known; never inherited when explicitly unknown; block time when absent (I-69) |
| 2.5 | `axel.source_uncertainty` | uncertainties derived from stored facts, in the planner's order (I-21) |
| 12 | `axel.source_week_summary` | blocks and activities including alternatives; `retained_for_occupancy` (I-20) |
| 12 | `axel.week_projection` | working head of each week, operational values, ordered coach ids, groups and participants as JSON, no display label; replaced versions hidden, cancelled ones flagged |

All views use `security_invoker`. A caller needs privileges on the underlying
tables.

## Technical objects (not business entities)

| Object | Purpose |
|---|---|
| `axel_migration.installation` | singleton marker: environment (`local_test`, `local_dev`, `hosted`) and cluster `system_identifier` |
| `axel_migration.schema_migration` | applied versions with the SHA-256 of their up files |
| `axel_migration.setting` | choices that reverse migrations need: roles created, extension created, period-guard mode |
| `axel.environment()` | installation environment; `hosted` if no marker exists |
| `axel.working_head_revision(week)` | the draft, else the latest non-discarded revision |
| `axel.lock_revision_state(revision)` | share-lock read of a revision's state, `SECURITY DEFINER`, used by guards |
| `axel.lock_activity_version(version)`, `axel.lock_workspace_status(workspace)` | reads under a `FOR NO KEY UPDATE` row lock, `SECURITY DEFINER`, used by guards: writers of one version's assignments, or of one workspace's commands, follow one another |
| `axel.set_outcome_section()` | trigger: copies the workspace's section into a save outcome |
| `axel.save_attempt_outcome(actor, section, attempt)` | ownership-bound lookup of a recorded save outcome |
| `axel.js_length`, `axel.is_js_trimmed`, `axel.js_truthy`, `axel.is_identifier_set` | JavaScript parity helpers for planner rules |

## Differences from the logical model and implementation choices

1. **Retention purge mode is nullable.** `retention_policy.purge_mode` is
   nullable, with the check `retention_interval IS NULL OR purge_mode IS NOT NULL`.
   This keeps both values unset until B-3 instead of seeding an arbitrary mode.
2. **Period guard has two modes.** The guard uses an exclusion constraint
   (with `btree_gist`) or a trigger fallback that takes an advisory lock per
   entity and section. Both raise SQLSTATE 23P01. The GUC `axel.period_guard`
   selects the mode.
3. **Guards that rely on a lock refuse REPEATABLE READ.** This applies to the
   trigger period guard, single placement (I-53), list states of versions (I-16)
   and the append of workspace commands (RC-08a, I-70). They raise 0A000,
   because a snapshot taken before the lock could miss a concurrent change.
   READ COMMITTED and SERIALIZABLE are accepted.
4. **I-24 by date is application-level.** The database enforces organisation
   and section scoping. That a resource, coach or skater is affiliated on the
   week's date is left to the application. It can become a database rule later.
5. **`command_log.workspace_id` has no foreign key,** so that a workspace purge
   (I-74) keeps its audit rows. Outcome rows require the column to be non-null
   (I-64), and a commit-time trigger checks that the workspace exists and that
   the actor owns it.
6. **I-53 is not re-checked on revision state changes.** Discarding a draft
   after a move changes which revision is the working head. The activity can
   then be in two heads (when its old week falls back to a revision that still
   contains it) or in none. This depends on the validation workflow ([V], B-13) and is documented
   in the invariant coverage.
7. **Template names follow JavaScript rules exactly.** The trim set and length
   are those of JavaScript (`axel.is_js_trimmed`, `axel.js_length`), not
   PostgreSQL `btrim`/`char_length`.
8. **Week codes compare in ASCII.** Week code uniqueness uses
   `lower(week_code COLLATE "C")`, because the code pattern is ASCII.
9. **`command_log.section_id` is added to the model.** Only `saved` and `conflict`
   rows carry it. A trigger copies it from the workspace, and a different value
   is refused. Without it, the outcome of a purged workspace could not be
   returned within its section (I-64, I-73). The alternative, keeping the
   workspace row, would retain more data. The column names a section, not a
   person.
10. **A move ends in another draft (I-09).** A transaction that deletes a version
    and leaves the activity in the same draft is refused, even through another
    week. The net effect is an update of the version, which keeps `row_version`
    counting (I-31).
11. **A replaced version is copied in two steps.** Its assignments are frozen, so
    a new revision (D-COPY) or an import inserts the version and its assignments
    first and sets `replaced_by_activity_id` last. The copy then has
    `row_version` 1.
12. **Error codes are uniform.** Business-rule refusals raise SQLSTATE 23514,
    state and immutability refusals 55000, and overlap 23P01. Messages start with
    the invariant identifier, for example `I-53: ...`.
