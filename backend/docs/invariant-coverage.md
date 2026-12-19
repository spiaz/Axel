# Invariant coverage of the initial schema (D29d)

This page shows where each invariant of logical model v0.3 is guaranteed:

- **DB**: PostgreSQL enforces it. The test column names the suite of
  `tests/integration/db/` that proves it.
- **APP**: the backend command layer must enforce it. These are requirements,
  not implemented behaviour.
- **Deferred**: the invariant belongs to a later phase or entity, such as
  [V] validation and publication, [L], [F] families and bookings, the import
  phase or cutover.

D29d delivers the schema and its database guarantees only. Apply and Save are
not implemented. A database guarantee is necessary for an invariant marked
DB + APP, but it is not sufficient.

Suites: `01` catalog, `02` identity/reference/grants, `03` import/source,
`04` planning, `05` activity, `06` template (with the generated T-12 cases),
`07` workspace/audit, `08` privileges, `09` projection, `C` concurrency.sh,
`S` per-step checks, `R` runner.sh (migration runner safety).

## Invariants

| Invariant | DB guarantee | Test | APP requirement | Deferred |
|---|---|---|---|---|
| I-01 Projection equivalence | `week_projection` gives the working head with operational values | 09 | the projection equals the planner's for every week | full proof with real data in the import phase |
| I-02 Identifiers resolvable | `legacy_identifier`: unique value, exactly one typed target, immutable; explicit UUIDs kept | 02 | resolve legacy ids on import | import tooling |
| I-03 Origin consistency | one primary activity per source activity; split parts keep the section and origin | 05 | — | — |
| I-04 Source immutability | no update, delete or truncate on source tables, archives and snapshots, for any role | 03, 08 | — | — |
| I-05 Revision state machine | created as draft; only the allowed transitions; identity and reason immutable | 04 | who may validate, publish or reopen | [V] workflows |
| I-06 Non-draft immutability | versions and assignments of a non-draft revision cannot be inserted, updated or deleted; non-draft `version` frozen | 04, 05 | — | — |
| I-07 Reason on reopen | a revision based on a validated or published one needs a reason | 04 | — | — |
| I-08 One draft per week | partial unique index, also under concurrency | 04, C | — | — |
| I-09 No physical deletion | activities never deleted; a version is deleted only when the same transaction places the activity in another draft, so deleting and inserting it again in its own draft is refused; replaced versions and their assignments are frozen, never deleted or moved | 05, C | write the net effect of a Save that moves an activity away and back as an update; copy a replaced version with its assignments first, then set `replaced_by_activity_id` | — |
| I-10 Cancelled activities | cancelled versions kept and flagged in the projection | 09 | exclude them from displays, PDFs and copies | — |
| I-11 Week identity | unique date, source week and case-folded code; weeks immutable | 04 | — | — |
| I-12 Monday and ISO week | checks | 04 | — | — |
| I-13 Copy provenance | required for week and template copies at commit, refused for other kinds, immutable | 05 | — | — |
| I-14 Draft visibility | — | — | filter drafts by permission | [F] families |
| I-15 Unknown is never free | `free` is allowed only as stored data (merges can carry it); no list state creates rows | 05 | never create `free` from absent, unknown or none | — |
| I-16 Four list states | `listed` has rows; absent, unknown and none have none; checked at commit for sources and versions; writers of one version's assignments are serialised by a row lock on the version; REPEATABLE READ refused | 03, 05, C | — | — |
| I-17 Participant status | non-empty open text | 05 | — | — |
| I-18 One skater per version | partial unique index | 05 | — | — |
| I-19 Time model | 0..1440, 1440 as an end only; null exactly when unknown; individual implies activity time | 03, 05 | — | — |
| I-20 Alternative counting | `source_week_summary` | 03 | — | — |
| I-21 Uncertainties | `source_uncertainty`, derived, in planner order | 03 | — | — |
| I-22 Activity types | non-empty open text; unknown types surfaced by the view | 03 | — | — |
| I-23 Stable identity, historical labels | stable UUIDs; current labels on reference rows | 01 | audit renames | [V] label snapshots |
| I-24 Section scoping | references belong to the activity's organisation or section; source and copy links stay in the section | 02, 03, 05, 06 | affiliation valid on the week's date | possible DB rule later |
| I-25 Server-side filtering | — | — | filter every response by grants | — |
| I-26 Transmission versus export | separate permission codes seeded | 01 | enforce both controls | B-2, B-8 |
| I-27 Candidates and labels stay in the archive | only `axel_import` reads `source_file.content`; no label columns in source participants | 08 | — | — |
| I-28 Minimised responses | the projection carries no label | 09 | minimise every response | — |
| I-29 Families | — | — | — | [F] |
| I-30 Scoped grants | one scope column per kind; human accounts; organisation scope needs a reason and organisation-wide permissions; revocation only | 02 | evaluate grants | B-2 matrix |
| I-31 Full precondition check | `version` and `row_version` move by one; a stale conditional update changes nothing, also concurrently | 04, 05, C | check every precondition of every command at Save | — |
| I-32 No silent overwrite | conditional updates | C | answer 409 with the conflict | — |
| I-33 Atomic save | single transaction semantics and deferred checks | 07 | one transaction per Save, ordered locks | — |
| I-34 Isolated unsaved edits | a saved or discarded workspace is closed | 07, C | keep edits in the workspace until Save | — |
| I-35 Audit per change | applied rows only with a saved outcome; a command applied once; none for a conflicting attempt | 07 | write one row per change, save and export | — |
| I-36 Previous and new values | `before` and `after` columns | 07 | fill and minimise them | — |
| I-37 Append-only audit | no update, delete or truncate on `command_log`; runtime roles have INSERT only | 07, 08 | — | — |
| I-38 Actor is an account | actor required except for an unauthenticated refusal; accounts never deleted | 02, 07 | — | — |
| I-39 Configurable retention | null interval purges nothing; categories seeded without duration | 01, 07 | purge jobs | B-3 durations |
| I-40 Retention keeps structure | — | — | purge procedure | B-3 |
| I-41 Single writer | — | — | — | cutover (OPS) |
| I-42 Read-only shadow | — | — | — | D-READONLY, import phase |
| I-43 Generated JSON exports | — | — | — | cutover |
| I-44 Backup before change | applied import on a hosted marker needs `backup_reference` | 03 | verify the backup | OPS |
| I-45 No hosted write without approval | — | — | — | OPS |
| I-46 Dry run first | — | — | — | import phase |
| I-47 Count reconciliation | — | — | — | import phase |
| I-48 Hash reconciliation | stored hash and size equal the content's | 03 | — | — |
| I-49 Duplicate rejection | distinct identifier lists, unique blocks, week codes and assignments | 03, 04, 05 | — | import diagnostics |
| I-50 Unknown values reported | uncertainties view | 03 | — | import report |
| I-51 No overlapping periods | exclusion constraint or trigger fallback, same SQLSTATE; also concurrent | 02, C (both modes) | — | group_membership [L] |
| I-52 Local wall-clock time | minutes of the day, no timezone conversion stored | 05 | — | — |
| I-53 Single placement | at most one version in the working heads; checked at commit with a per-activity lock; also concurrent; REPEATABLE READ refused | 05, C | moves as delete plus insert in one Save | re-check on discard or validation [V], B-13 |
| I-54 Version week = revision week | composite foreign key | 05 | — | — |
| I-55 Publication | — | — | — | [V] |
| I-56 Actor from verified authentication | `external_identity` unique and revocable only | 02 | resolve the actor from a verified assertion | — |
| I-57 Operational precedence | the projection reads operational rows only; source rows immutable | 03, 09 | never rebuild from the source | import phase |
| I-58 Explicit empty lists persist | `none` stays distinct from `absent` and `unknown` | 05 | — | — |
| I-59 Mandatory raw archive | archive integrity; batches append-only | 03 | archive every file read | import tooling |
| I-60 Extraction binding | unique section and extraction version | 03 | reuse identical content | import tooling |
| I-61 Rollback regimes | — | — | — | OPS, D-ROLLBACK |
| I-62 Fenced cutover | — | — | — | cutover |
| I-63 Refusals leave no change | a conflict outcome closes nothing and applies nothing | 07, C | log refusals in a separate transaction | — |
| I-64 Idempotent save | at most one outcome per attempt (also concurrent); outcome rows carry a non-null attempt and workspace; rows of an attempt bound to one workspace and owner; saved outcome ⇔ workspace saved with the same attempt; ownership-bound lookup function that still answers once the workspace is purged | 07, C | see "Save attempts" below | — |
| I-65 Tolerated references | an unresolved reference only where the reference source activity lists it | 05 | — | — |
| I-66 Label snapshot immutability | — | — | — | [V] |
| I-67 Row order | `creation_seq` identity, unique | 09 | order ties as the planner does | — |
| I-68 Draft tag | `draft_tag` from `week_origin` | 09 | — | — |
| I-69 Explicitly unknown own interval | `own_time_state` and the window view | 03 | — | — |
| I-70 Identifiers fixed at Apply | generated ids are UUID strings, unique in a command and in a workspace, also concurrently: commands of one workspace are appended one after the other under a row lock, REPEATABLE READ refused; payload fixed | 07, C | generate ids at Apply and replay them | — |
| I-71 Copied content observed at Apply | `observed_content` fixed after insert | 07 | record it at Apply | — |
| I-72 Workspace version | moves by at most one; stale conditional update changes nothing, also concurrent | 07, C | send and check the tab's version | — |
| I-73 Workspace ownership | owner and section immutable; outcomes only by the owner, with the workspace's section set by the database; lookup bound to actor and section | 07 | find the workspace from the verified account and section | — |
| I-74 No silent loss | commands only in open workspaces; no purge while open, while expired with a null retention, or before `expires_at` + the chosen duration has passed (probe, rolled back) | 07 | warn before expiry | B-3 duration |
| T-12 Case-insensitive names | `lower()` under ICU root in the unique index; JavaScript trim and length rules; parity cases generated from Node | 06, C | — | Unicode version differences reported as INFO |

## Scenarios

| Scenario | Database part covered | Remaining |
|---|---|---|
| X-01 Move across weeks | 05: delete plus insert keeps one place, assignments recreated | Save command |
| X-02 Move into a new draft week | 04, 05: new planner-draft week, revision and version | Save command |
| X-03 Concurrent moves | C: the second move is refused at commit, one place remains | conflict response |
| X-04 Move and publication | — | [V], B-13 |
| X-05 Explicitly unknown own interval | 03: `unknown` never inherits the block time | — |
| X-06 Deterministic replay | 07: ids and observed content fixed; dependencies ordered | replay engine |
| X-07 Retry after conflict | 07: one conflict outcome per attempt; a new attempt is a new row | retry flow |
| X-08 Two tabs | 07, C: stale `workspace_version` update changes nothing | `workspace_changed` response |

## Save attempts: PostgreSQL guarantees and backend obligations

**PostgreSQL guarantees:**

- At most one `saved` or `conflict` row per `save_attempt_id`. The partial
  unique index `command_log_attempt_outcome_uk` holds this even for
  simultaneous submissions; the second one fails with 23505.
- An outcome row always names its attempt and workspace
  (`command_log_outcome_ck`). A refusal or conflict names its outcome code.
- At commit:
  - all rows of an attempt name the same workspace and actor;
  - the actor of an applied, saved or conflict row owns the workspace;
  - applied rows exist only together with a `saved` outcome;
  - a conflicting attempt applies nothing;
  - a `saved` outcome exists if and only if its workspace is `saved` with that
    attempt.
- A closed workspace never changes again, and a second attempt on a saved
  workspace fails (I-34).
- `axel.save_attempt_outcome(actor, section, attempt)` returns an outcome only
  when the actor recorded it, as owner of the workspace, in that section.
  Another account's attempt identifier returns nothing. The answer does not need
  the workspace row: the outcome keeps its own `section_id`, copied from the
  workspace by a trigger. It stays available after the workspace is purged, as
  long as the audit row is kept (category `audit`, B-3).

**Not guaranteed by PostgreSQL. The backend command layer must:**

1. **Authenticate first.** Resolve the actor from a verified assertion (I-56)
   before looking at any `save_attempt_id`. Then call `save_attempt_outcome`
   with that actor and the requested section. Never look up an outcome by the
   attempt identifier alone.
2. **Record outcomes atomically.** Write the `saved` outcome, every `applied`
   row and the business changes, and close the workspace, all in one
   transaction.
3. **Record conflicts separately.** Write the `conflict` outcome and the
   refusal rows in their own transaction after rolling back the business
   changes (I-63). The database cannot prove that a conflict row exists, only
   that there is at most one.
4. **Bind the request identity.** A retry with the same `save_attempt_id` must
   carry the same workspace and command set. Compare the request with the
   recorded attempt and refuse a mismatch. The schema stores the binding but
   does not hash request bodies.
5. **Make retries idempotent.** When an outcome exists, return it instead of
   applying again. On a unique violation (23505) from a concurrent duplicate,
   read and return the winning outcome, after the ownership check of step 1.
6. **Check every precondition at Save** (I-31): revision states, `version` and
   `row_version` of every touched row, and `workspace_version` (I-72). Take row
   locks in a fixed order, so that concurrent saves do not deadlock.
7. **Do not add applied rows to an attempt that is already saved.** The schema
   accepts later applied rows that join an existing `saved` attempt of the same
   owner and workspace.
8. **Purge in a later transaction.** An outcome is checked against its workspace
   at commit, so a Save cannot also delete the workspace it closes.

## Other limits worth knowing

- **Purge of an expired workspace is not locked against its renewal.** Nothing is
  exposed while the `workspace` retention interval is unset (B-3): an expired
  workspace cannot be purged at all. Before B-3 sets a duration, the purge job must
  lock the workspace row first, or the guard must do it.
- **Isolation level.** Planning and workspace writes run under READ COMMITTED or
  SERIALIZABLE. Guards that depend on a lock refuse REPEATABLE READ (0A000).
  Under SERIALIZABLE the backend must retry on 40001, and at any level on a
  deadlock (40P01).

- **Triggers can be disabled by the owner.** `axel_owner` (and any superuser)
  can disable triggers or drop constraints. Runtime roles cannot (suite 08).
  Hosted operations must not run the application as the owner.
- **The environment marker is a guard, not a security control.**
  `axel.environment()` relies on `axel_migration.installation`, which a
  superuser can change. It protects against mistakes, not against an
  administrator.
- **Unicode versions can drift.** T-12 parity depends on the Unicode versions
  of Node's ICU and the database host's ICU. The generated cases report the two
  versions. Characters whose mapping is newer than the server's ICU are
  reported as INFO, not as failures.
- **I-53 after discards.** See difference 6 in
  [schema-correspondence.md](schema-correspondence.md).
