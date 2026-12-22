# Selective qualification of pull requests

`ci.yml` runs a `select` job first. It lists the files changed by the pull request
(`git diff --name-status --no-renames <base> HEAD`, HEAD being the merge commit that the jobs test) and
`.github/scripts/select-qualification.mjs` turns the list into the jobs to run.
Pushes to `main` and manual runs (`workflow_dispatch`, "Run workflow" in the Actions tab) always run every job.

## Trigger matrix

First matching rule wins per path; the union over all changed paths is run. A rename or a copy counts both paths,
a deletion counts the deleted path.

| Changed path | Planner tests | Importer qualification | Database smoke | Database qualification (pg16, pg17) |
|---|:-:|:-:|:-:|:-:|
| `README.md`, `AGENTS.md`, `backend/README.md`, and **Markdown only** (`*.md`, lower case) under `specs/`, `ideas/`, `backend/docs/` (documentation) | – | – | – | – |
| `apps/**` (Planner, PDF recipe, shared Planner modules, Glisse) | yes | yes | – | – |
| `backend/importer/**` | – | yes | – | – |
| `backend/migrations/**`, `backend/checks/**` | – | yes | yes | yes |
| `tests/integration/**`, `compose.yaml` | – | – | yes | yes |
| `.github/**` (workflow, scripts, CODEOWNERS), `Makefile`, `.gitignore`, `.env.example`, `.gitmodules`, any other path, any non-Markdown file under `specs/`, `ideas/`, `backend/docs/` (JSON, SQL, scripts, images, HTML, no extension, `.MD`, `.md.bak`), a type change (file <-> symbolic link) | yes | yes | yes | yes |
| empty or unreadable change list, `git diff` failure, odd path (quote, backslash, `..`, `//`, control character) | yes | yes | yes | yes |
| any event other than `pull_request` (push to main, manual run) | yes | yes | yes | yes |

Why each dependency (read from the repository, not assumed):

- `apps/**` also selects the importer: `make importer-qualify` imports `synthetic.mjs` and `working.mjs` of the Planner
  and runs the Planner suite itself. The Planner suite scans the whole preview tree, `.md` files included.
- `backend/migrations/**` also selects the importer: `backend/importer/tests/schema.test.mjs` reads the migrations.
- No suite reads `specs/`, `ideas/`, `backend/docs/`, `backend/README.md` or the root README/AGENTS files. The exemption is
  limited to Markdown, the only format present there today; any other format could be consumed by a test or a tool and is
  not trusted. Markdown under `apps/`, `backend/importer/` or `backend/migrations/` follows its directory's rule.
- `.gitignore` is read through `git check-ignore` by the Planner boundary test, hence "any other path".

## Required checks

- `paths` / `paths-ignore` are not used: a workflow that does not start leaves its required checks "pending" forever.
- Skipped non-matrix jobs (`Planner tests`, `Importer qualification`, `Database smoke test`) report as skipped, which
  GitHub accepts for required checks.
- `Database qualification (pg16|pg17)` is a matrix job. A skipped matrix job keeps its unexpanded name and would leave the
  required checks pending, so the job always runs and only its steps are skipped.
- `CI gate` always runs (`.github/scripts/check-gate.mjs`, tested by `check-gate.test.mjs`). It fails unless `select` succeeded,
  every selected job succeeded and every unselected job was skipped. All four selection outputs, including the one for the
  always-running matrix job, must be exactly `true` or `false`; an absent or odd value fails the gate even if every job succeeded. Requiring `CI gate` is the robust configuration. The branch protection is not changed by this work: the
  repository owners decide whether to add `CI gate` to the required checks (the existing names keep working).

## Changing the rules

Edit `RULES` in `select-qualification.mjs` and add a case to `select-qualification.test.mjs` (`make selection-test`).
The selection tests run in the `select` job before the selection; a change to `.github/**` selects everything anyway.
When a suite starts reading a new directory, add that directory to the rule of the suite, or leave it uncategorised.

## Planner tests run twice when the importer is selected (kept)

`make importer-qualify` runs the Planner files too, and the Planner is never selected without the importer. Checked on a
scratch copy: with an added failing test, and with an added test file that does not parse, both `make importer-qualify` and
`node --test .../tests/*.test.mjs` fail (237 passed, 1 failed in both). Failure detection is therefore equivalent, but
equivalence is not complete: `qualify.mjs` runs the Planner files with concurrency 2 (the job uses the Node default) and
does not fail if no Planner test runs at all, and the separate `Planner tests` check is an independent, faster signal.
The redundancy is kept; removing it would need `qualify.mjs` changes, which are outside this mandate.

## Validating the workflow with actionlint

No system installation is needed. From a scratch directory: download `actionlint_<version>_linux_amd64.tar.gz` and
`actionlint_<version>_checksums.txt` from the `rhysd/actionlint` GitHub release, check the archive with `sha256sum -c`,
extract the `actionlint` binary there and run `./actionlint -no-color .github/workflows/ci.yml` from the repository root.
Needs outbound HTTPS to `api.github.com`, `github.com` and the release asset host (a human must allow it where the network is
filtered). The checksum file comes from the same release, so it detects corruption only, not a compromised release;
pin and review the version for a permanent CI step. The run with v1.7.12 reports one `info`
(`SC2012`, `ls -d` in "Check that the qualification ran"), identical on the unmodified workflow of HEAD, left untouched.
