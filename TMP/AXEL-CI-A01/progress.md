# AXEL-CI-A01 — progress journal

Base 2fc9785, branch ci/selective-qualification. Local, uncommitted work only; no push, PR or merge.

- [x] 1. Analysis of ci.yml, Makefile and effective suite dependencies (see "Findings").
- [x] 2. Design: selector script + gate job; matrix in `.github/QUALIFICATION.md`.
- [x] 3. Selector implemented.
- [x] 4. 14 tests pass (+ mutation check).
- [x] 5. ci.yml rewritten (select, gate, workflow_dispatch).
- [x] 6. QUALIFICATION.md, AXEL-CI-A01.md written.
- [x] 7. Second pass done: pipefail fix + workflow structure test. DELIVERED, uncommitted.

## Findings (facts read from the repository)
- Planner job: `node --test apps/planner/mocks/planner-dataset/tests/*.test.mjs`. Reads only files under apps/planner
  (boundary.test.mjs scans `.md` there too) and apps/glisse/tests fixtures.
- Importer job: `make importer-qualify` runs the importer suites AND the Planner suite (qualify.mjs `plannerTests`).
  The importer imports apps/planner/.../synthetic.mjs and working.mjs, and schema.test.mjs reads backend/migrations (read only).
  So the Planner job is a strict subset of the Importer job (kept: "no suite removed").
- Database jobs: `make test` (compose + tests/integration/smoke.sql); `db-qualify` / `db-qualify-pg17` use
  backend/migrations/migrate.sh, tests/integration/db/**, compose.yaml. No reading of apps/ or backend/importer.
- No suite reads specs/, ideas/, README.md, AGENTS.md, backend/docs/ or backend/README.md.
- The workflow has no dependency cache to add: no package manager, `package-manager-cache: false`, no install step.
- Pitfall: a job skipped by `if` counts as passed for required checks, but a skipped *matrix* job keeps its unexpanded name
  and its required check stays pending. `paths-ignore` at workflow level also leaves required checks pending.

## Decisions (reversible)
1. No `paths`/`paths-ignore`; a `select` job decides, all jobs stay in the workflow.
2. Unknown path, empty list, git failure, odd path (quote, `..`, backslash) => full qualification.
3. Rename = old and new paths both classified; deletion = path classified like any other.
4. Matrix job keeps always running; its steps are guarded (stable check names).
5. A `CI gate` job (always runs) is the single check to require; changing branch protection is NOT done here.
- [x] 3,4 selector + 13 tests pass; 5 workflow + Makefile selection-test written (validate next)

## R1 (revision after independent review)
- [x] Gate: strict validation + check-gate.mjs + 8 behavioural tests.
- [x] Documentation exemption restricted to Markdown; T status refused; tests added.
- [x] Planner redundancy evaluated by experiment on a scratch copy: kept (reasons in QUALIFICATION.md).
- [x] actionlint 1.7.12 run from a scratch dir (checksum verified): clean except pre-existing SC2012 info.
- [x] Mutation checks (3) caught. 23/23 tests pass. Uncommitted, nothing pushed.
