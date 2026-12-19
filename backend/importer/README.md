# Planner JSON importer (dry run)

Turns the two private files of the Planner demonstrator, `planner-dataset.json`
and `planner-working.json`, into a relational plan for the schema in
`backend/migrations/`, and checks that plan against the files.

It is a dry run only. It contains no apply command, no database driver, no SQL
and no connection setting. It uses the Node.js standard library and nothing else.

## Run

Node.js 24.24 or a later 24 release. Every input must be a regular file that
belongs to you, with mode 0600 or 0400. The report's directory must exist with
mode 0700. Symbolic links are refused anywhere in these paths.

```sh
node backend/importer/cli.mjs dry-run \
  --dataset FILE --working FILE --profile FILE \
  --purpose initial --report NEW_FILE
```

| Option | Meaning |
|---|---|
| `--purpose` | `initial` or `final` |
| `--expect-dataset-sha256`, `--expect-working-sha256` | refuse files with another hash |
| `--structure-report` | structure diagnostic of the same two files; its figures must be equal |
| `--historical-report` | older diagnostic; differences are information only |

`verify` takes the same arguments and `--accepted-report FILE`. It repeats the
whole run and confirms the earlier report only if the files, profile, purpose,
program and result are the same. The run times, program versions and warnings of
the earlier report are not checked.

| Exit status | Meaning |
|---|---|
| 0 | accepted, or the earlier report is confirmed |
| 1 | not run: usage, file access or environment problem; or accepted, but the private copy could not be removed |
| 2 | refused: the content of a file or of the profile breaks a rule |
| 3 | mismatch: a check failed, or the earlier report differs |
| 4 | reserved |
| 5 | internal error |
| 129, 130, 143 | interrupted by SIGHUP, SIGINT or SIGTERM |

### Import profile

The profile holds the choices that the files do not contain. All keys are
required, and there is no default.

```json
{
  "profileVersion": 1,
  "organisation": { "code": "EXAMPLE", "name": "Example club" },
  "section": { "code": "SYNTHETIC", "name": "Example section" },
  "season": { "startsOn": null, "endsOn": null },
  "affiliationStart": { "rule": "earliest-week" },
  "skaterLabelForm": "planner-display"
}
```

- `section.code` must equal the `section` of the dataset.
- `affiliationStart` is `{ "rule": "earliest-week" }` or
  `{ "rule": "date", "date": "YYYY-MM-DD" }`.
- `skaterLabelForm` is `planner-display` (the form shown by the Planner) or
  `source` (the label of the dataset).

### Output

The console shows codes, totals and hashes. The report (mode 0600, never
overwritten) adds counts, check results, the two technical choices of the
profile and places such as
`activities[3].fields.resource`. Neither contains names, labels, comments,
identifiers, file paths or unexpected key names. Week codes and dates do appear
in the report: keep it private.

Two hashes matter:

- **plan**: the relational content. Files with the same content and another
  layout give the same plan hash. One exception comes from the Planner: it refuses
  an unedited activity whose time is written with `end` before `start`.
- **acceptance**: the exact files, profile, purpose, program, rules and plan. It
  changes as soon as one byte of an input file changes.

### Checks

| Check | Compares |
|---|---|
| V1 projection | every week rebuilt from the plan with the Planner's own view |
| V2 reconstruction | both files rebuilt from the plan with the files |
| V3 derivation | computed columns with a second, separate computation |
| V4 archival | the archival part with the bytes that were read |
| V5 storage | the plan with the rules of the schema that need no database |
| V6 structure diagnostic | the plan's figures with an optional diagnostic |

## Limits

- A successful run does not prove that PostgreSQL accepts the rows. In
  particular, names that differ by letter case only are compared as the Planner
  does, not as the database's collation does.
- Identifiers and codes are limited to 500 bytes, because PostgreSQL limits the
  size of index entries. Weeks multiplied by reference entities are limited to
  500,000, because the Planner repeats its lists for each week.
- The Planner modules are pinned by hash. After any change to them the importer
  stops with `planner-rules-changed`, until its rules are reviewed again.
- The Planner needs a file to read. The importer writes a private copy of the
  working file in the report's directory and removes it in the same run, also
  after an error or an ordinary interruption. It cannot do so after SIGKILL, a
  crash of Node.js (for example for lack of memory) or a power loss. The next
  run in that directory then warns with `stale-private-files` and deletes
  nothing. Remove the `.axel-importer-stage-*` directory yourself.
- File protection works against other users. It does not protect against
  programs that run under your own account.

Node.js can also restrict the run to the named paths:

```sh
node --permission --allow-fs-read="$PWD/backend/importer/*" \
  --allow-fs-read="$PWD/apps/planner/mocks/planner-dataset/*" \
  --allow-fs-read="/private/input/*" --allow-fs-read="/private/output/*" \
  --allow-fs-write="/private/output/*" \
  backend/importer/cli.mjs dry-run ...
```

## Qualification

```sh
make importer-qualify
```

This runs all importer suites and the Planner's own tests with synthetic data,
without a database or container, in about a minute. It writes the evidence
to `backend/importer/results/`, which Git ignores. It needs Python 3 on Linux
x86-64 for one test, which runs the importer while the kernel forbids sockets. A
skipped test counts as a missing result, so the target fails without it.

`tests/fixtures/expected-plan.json` was written by hand from the mapping
document. Do not regenerate it from the program's output.
