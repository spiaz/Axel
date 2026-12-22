# AXEL-CI-A01 — selective qualification of pull requests

Base 2fc9785, branch `ci/selective-qualification`. Changes are local and uncommitted. Nothing was pushed, no PR, no merge,
no change to GitHub protections, migrations, data, Planner or importer behaviour, no new dependency.

## Analysis (facts from the repository)
- Four jobs, all independent: Database smoke (`make test`), Planner (`node --test .../tests/*.test.mjs`),
  Importer (`make importer-qualify`), Database qualification (matrix pg16/pg17, 20 min timeout, `docker pull` for pg17).
- Redundancy: `make importer-qualify` already runs the Planner suite (qualify.mjs), so the Planner job is a strict subset
  of the Importer job. Both are kept ("no suite removed"); they run in parallel, so it costs runner minutes, not wall time.
- Caching: none applicable. No package manager, no install step; `package-manager-cache: false`. The pg17 image pull and the
  compose pull are the only network costs and are avoided by not starting the database jobs. Jobs already run in parallel.
- Real cross-suite dependencies: see the matrix in `.github/QUALIFICATION.md` (Planner modules pinned by the importer,
  migrations read by the importer schema test, `.gitignore` read by the Planner boundary test).

## Changes
- `.github/workflows/ci.yml`: new `select` job, `needs`/`if` on the three simple jobs, step-level guards on the matrix job,
  new `CI gate` job, `workflow_dispatch` trigger (manual full run). `main` pushes: unchanged coverage (everything selected).
- `.github/scripts/select-qualification.mjs`: conservative selector (no dependency).
- `.github/scripts/select-qualification.test.mjs`: 14 tests; `make selection-test` target in the Makefile.
- `.github/QUALIFICATION.md`: matrix, rationale, required-check behaviour.

## Test results (run locally)
- `make selection-test`: 14 passed, 0 failed (documentation only, Planner/PDF, importer, migrations, database tooling,
  CI/uncategorised, mixed lists, deletions, renames and copies in both directions, empty/unreadable/odd input,
  non-PR events, 300-file list with one unknown file, CLI output, static guard on the workflow structure).
- Mutation check on a temporary copy (migrations rule narrowed to the importer): 5 tests failed, as they should.
- Selector replayed on real history: 6608995..2fc9785 -> importer only; 918c31e..6608995 -> everything (Makefile touched).
- Revised, see R1 below: actionlint now validates the workflow. The workflow was still **not run on GitHub**; a first
  run on a throwaway PR is needed.
- I did not run `make importer-qualify`, `make db-qualify` or Docker jobs for this mandate; the workflow does not change them.

## Expected gains (estimates, no CI measurement was made)
- Documentation-only PR: no qualification job runs apart from `select` and `CI gate` (a few seconds each plus runner start),
  instead of five job runs including two database qualifications and a pg17 image pull.
- Importer-only PR: the four other jobs are avoided; Planner-only PR avoids the database jobs; DB-tooling PR avoids Node suites.
- The only duration I measured is local and unrelated to CI: `make importer-qualify` took 48 s in the axel-dev container.
  Wall-clock time of a PR is the slowest selected job, so the gain is largest when the database qualification
  (the 20-minute-timeout job) is not selected; it is nil when everything is selected.

## Second adversarial pass — findings and handling
1. Selector crash would have produced empty outputs and skipped every job (so even old required check names pass):
   fixed with `set -euo pipefail`; the gate also rejects an output that is neither true nor false.
2. `git diff` failure or empty list -> everything. Quoted/unicode/odd paths -> everything.
3. Rename out of / into a qualified area -> both paths seen; a rename into an unknown path selects everything.
4. Skipped matrix job pending forever -> matrix job always runs, steps guarded.
5. A job added later escaping the gate or the selection -> static test on the workflow.
6. Importer pins Planner modules and reads migrations -> encoded in the matrix, with tests.
7. Selection logic edited together with the workflow -> `.github/**` selects everything.

## Limits and residual risks
- Hand-maintained dependency map: a new cross-directory dependency in a suite (a test that starts reading `specs/`, say)
  is missed until the matrix is updated. Mitigation: unknown paths select everything; documentation exclusion is the most
  exposed rule, verified today by grepping the suites, not enforced by a test.
- Tests that read the working tree through `git` (Planner boundary test) behave as before; they only run when selected.
- If `main` advances after a PR's last event, the merge commit and `BASE_SHA` can lag; the next event re-evaluates.
  Full qualification on every push to `main` backstops any omission, after merge rather than before.
- Existing required checks by old names accept "skipped"; only `CI gate` verifies that selected jobs passed and the
  selection itself succeeded. Protections were not inspected or changed; adding `CI gate` is for the owners to decide.
- Fork PRs, `merge_group` and other events are untested; non-PR events select everything.
- The Planner/PDF Chromium recipe (`make planner-pdf-qualify`) is not in CI today and is unchanged.

## R1 — revision after independent review (no commit, no push)

1. **Gate.** The verdict moved into `.github/scripts/check-gate.mjs` (the job checks out only `.github/scripts` and runs it).
   All four `WANT_*` outputs must be exactly `true` or `false`, including `WANT_QUALIFICATION` for the matrix job, even when
   every job succeeded. The old inline shell never validated that one. `check-gate.test.mjs`: 8 behavioural tests
   (valid selections, absent/odd outputs, failures, cancellations, skipped-when-selected, ran-when-unselected, matrix job,
   failed select, command line exit codes).
2. **Documentation exemption.** Only `*.md` under `specs/`, `ideas/`, `backend/docs/` (and the three root files) is exempt.
   Every other format there, `.MD`, `.md.bak`, `.md` as a bare name, renames between formats, and type changes (`T`, a
   file turned into a symbolic link) select everything. Current contents of those directories: Markdown only.
3. **Planner redundancy.** Kept, with evidence: injected failing and unparsable Planner tests are caught identically by
   `make importer-qualify` and by the Planner job (237 passed, 1 failed each). Not removed because qualify.mjs does not guard
   a run with zero Planner tests, uses concurrency 2, and the separate check is an independent signal (QUALIFICATION.md).
4. **actionlint.** v1.7.12 downloaded to a scratch directory with checksum verification, nothing installed. Result on the
   new workflow: no error; one `SC2012` info on the pre-existing `ls -d` step, identical on HEAD. Human prerequisite:
   outbound HTTPS to github.com for the download (done here through the sandbox network proxy).

**Results.** `make selection-test`: 23 passed, 0 failed (15 selector, 8 gate). Mutation checks on scratch copies, each caught:
gate not validating `WANT_QUALIFICATION` (2 failures), documentation exempt for any format (2), `T` accepted (1).

**Adversarial review of R1.** (a) `sparse-checkout` of `.github/scripts` in the gate: a failed checkout fails the job, hence
the gate (fails closed). (b) The gate now needs the runner's Node.js; ubuntu-latest provides it, and the script uses only
built-ins. (c) The gate script lives under `.github/`, so changing it selects everything and runs the gate tests in `select`.
(d) `T` rejected means a legitimate type change in documentation costs a full run: accepted trade-off.
(e) Residual: a Markdown file whose content a future test reads (e.g. a doc-consistency check) would be skipped until the
matrix is updated; unchanged limit, backstopped by full runs on main.
