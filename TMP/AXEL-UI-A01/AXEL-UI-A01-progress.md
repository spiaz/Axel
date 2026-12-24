# AXEL-UI-A01 — progress journal

Base main 12f744c (= origin/main), branch feat/planner-presentation. Local, uncommitted work only.

- [x] 1. Base: main synced with origin/main, branch created, untracked AXEL-CI-A01* files untouched.
- [x] 2. Review of existing code (print.js, print-*.css, styles.css, view.js, i18n.js, server.mjs, tests, pdf-recipe.mjs). Baseline: 256 tests pass.
- [x] 3. Design proposal + critique (in AXEL-UI-A01.md).
- [x] 4. Implementation (print model/render/CSS, i18n, web UI, tests).
- [ ] 5. Previews, native Chromium qualification: BLOCKED (sandbox). Firefox recipe written in AXEL-UI-A01.md §7.
- [x] 6. Code-reading audit and report done; exchange copy see below.

## Blocker (found at step 2)
Chromium cannot start in the sandbox: `socket() failed: Operation not permitted` (process_singleton_posix.cc).
Not worked around. Native PDF qualification, PDF previews and web screenshots need the user to run them outside the sandbox
(`! CHROMIUM_FLAGS=--no-sandbox AXEL_QUAL_KEEP=1 node apps/planner/mocks/planner-dataset/qualification/pdf-recipe.mjs`).
Without a browser: unit tests + `pdf-recipe.mjs --selfcheck` only => result at best PARTIAL.

## Decisions (reversible)
1. Head of an individualised page = first row of the table header (printed once, repeated on continuation).
2. Edition date in the body (margin boxes cannot hold a runtime date); page number kept in the margin as n/N.
3. "Brouillon" kept as a neutral "Semaine de travail" (internal status), removed from PDFs.
4. Group name not repeated in tiles of a group table/page; coaches all kept.
5. Tile size 6.75 pt unchanged (fitTier calibration cannot be re-checked without a browser).
Next action: user runs the native recipe and reviews previews; then authorise commit/push if accepted.

## Iteration 2 (C01–C06)
- [x] C01–C06 implemented, tests 258/258, selfcheck passes, README updated, before-tree kept in scratchpad.
- [ ] Native Chromium qualification, regenerated PDFs, before/after comparison: BLOCKED again (Chromium `socket()` refused).
- [ ] Copy to Axel-exchange/TMP/AXEL-UI-A01/: BLOCKED (read-only file system). Reports checked: no personal data, secret or private path.
- Decisions: C03 = 13 pt margin (was 6); C04 = 7.25 pt; C06 = saturation x1.25, lightness -2 points.
Next action: user runs the recipe outside the sandbox (command in AXEL-UI-A01.md §1) or lifts the two restrictions; then compare and decide on commit.

## Iteration 3 (V3)
- [x] Coach name no longer repeated (printed selection filter equal to the page entity omitted); legend spacing fixed (specificity bug, 8 pt); line-order sentence per view. 260/260 tests, selfcheck OK, README and report updated.
- [ ] Native Chromium qualification, V3 PDFs (compact/individual x portrait/landscape): BLOCKED (sandbox `socket()`).
- [ ] Copy to Axel-exchange/TMP/AXEL-UI-A01/: BLOCKED (read-only file system).
Next action: user runs the recipe outside the sandbox (AXEL-UI-A01.md section 1) and checks the V3 PDFs.

## R10 (final)
- [x] Full-diff audit, tests 260/260, importer qualification, selection tests 23/23, diff --check, selfcheck. Dead constant removed.
- [x] V3 recorded as the human-validated graphic reference; V2 marked rejected.
- [ ] Native Chromium run by the agent: not possible (sandbox). Exchange copy: not possible (read-only). Commit file list in AXEL-UI-A01.md.
Verdict: PASS with reservations. Next action: user authorises (or does) the exchange copy and the commit of the listed files.

## R14 (consolidation, no application file touched)
- [x] R11 recorded: native Chromium recipe 18/18 PASS, run by the user outside the sandbox (reported). R10 Chromium reserve lifted.
- [x] R12 recorded: human Firefox and web UI review of final V3 after server restart, PASS on synthetic data (reported).
- [x] R13 recorded: `--file` mode allows a read-only external dataset review; real-data review DEFERRED (no access to the host). Explicit operational reserve, non-blocking.
- [x] Report rewritten (`AXEL-UI-A01.md`): duplicate heading and obsolete "blocker/Firefox to run" sections removed; V1/V2/V3 distinguished.
- [x] Checks: file list = `git diff --name-only` (17 = 17); `git diff --check` clean; nothing staged; no file added/deleted; +285/-191;
      diff fingerprint `8246e074284e18c7`; no secret/e-mail/private path in added lines. Qualifications not re-run.
- [x] Deliverables prepared: `AXEL-UI-A01-pr.md` (PR title/description, explicit-staging commit commands, deployment, rollback, real-data recipe, exchange copy).
- [ ] Copy to the exchange worktree: still BLOCKED (read-only, `touch` refused at R14). Commands ready in `AXEL-UI-A01-pr.md` section 5.
- [ ] Commit, push, PR, deployment: NOT done, awaiting explicit authorisation.
Verdict: PASS with one explicit operational reserve (dense real data). Next action: user authorises the commit (section 2 of the PR file), then the push and PR; copies the three reports to the exchange worktree.

## R15 (local commit)
- [x] Pre-checks (branch, fingerprint 8246e074284e18c7, diff --check, empty index, identity), 17 files staged by name, commit 23e8f04.
- [x] Post-checks: 17 files, +285/-191, no tracked change left, 1 commit ahead of origin/main, tests re-run.
- [ ] Push, PR, merge, deployment: NOT done (no authorisation). Real-data reserve kept. Exchange copy still blocked (read-only).
Next action: authorise the push and PR (title/description in AXEL-UI-A01-pr.md), and copy the three reports to the exchange worktree.

## R20 (closure of the development phase)
- [x] R16 push of 23e8f04, R17 PR #36 with CI passed (user-confirmed), R18 merge `f4bf0b9`, R19 local fast-forward of main: recorded.
- [x] Local check: on `main`, HEAD f4bf0b9 = origin/main, 23e8f04 ancestor, no tracked change.
- [ ] Post-merge CI on main: to verify independently (not seen by the agent).
- [ ] Deployment VM8158 and real-data review: DEFERRED.
- [ ] Exchange copy of the three reports: BLOCKED for the agent (read-only); user copies, commit/push on explicit authorisation.
Development phase closed. No application change, commit, push or deployment at R20.
