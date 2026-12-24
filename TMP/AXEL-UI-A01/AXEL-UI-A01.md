# AXEL-UI-A01 — Planner presentation (PDF and web): final report (R20, development phase closed)

**Result: PASS, with one explicit operational reserve (dense real data not yet reviewed). Not blocking for the commit and the PR.**
Base `main` = `origin/main` = 12f744c. Branch `feat/planner-presentation`. **Merged into `main` as `f4bf0b9` (PR #36); feature commit `23e8f04`. Not deployed.** Development phase closed.
Companion files: `AXEL-UI-A01-progress.md` (journal), `AXEL-UI-A01-pr.md` (PR text, commit commands, deployment, rollback, real-data recipe).

## 1. Versions
- **V1**: first implementation (iteration 1). Superseded.
- **V2** (C01–C06): **rejected** at human review (legend spacing was in fact 0 because of a CSS specificity bug; coach name repeated on whole-week coach sheets). Superseded.
- **V3**: **graphic reference, validated** by the human recipe. Nothing graphic changed after V3; R10 only removed one dead constant (`categories` in `print.js`), no output change.

## 2. Qualification (cumulative, nothing re-run at R14)
| Step | Check | Result | Source |
| --- | --- | --- | --- |
| R10 | Planner tests (`node --test`) | 260/260 | run by the agent |
| R10 | `make importer-qualify` | passed (importer 360/360, planner 260/260, 100/100 planned cases named) | run by the agent |
| R10 | `make selection-test` | 23/23 | run by the agent |
| R10 | `git diff --check`; `pdf-recipe.mjs --selfcheck` | clean; passed | run by the agent |
| R11 | Native Chromium recipe (`make planner-pdf-qualify`), run outside the sandbox | **PASS, 18/18 scenarios**; PDFs kept in `/tmp/axel-qual-49etdj` | reported by the user |
| R12 | Human review, Firefox and web UI, final V3 after server restart | **PASS** on synthetic data | reported by the user |
| R13 | `--file` mode (external read-only JSON dataset) usable for a review on other data | available (already in `server.mjs`, README "External JSON"); real-data review **deferred**, no access to the host at present | reported by the user |
| R14 | Integrity checks (section 6) | pass | run by the agent |

R10 reserve "native Chromium not run" is **lifted** by R11. The 18 scenarios cover 3 views × orientations × paginations and the coach sheets.
The agent never saw R11/R12 outputs: they are recorded as reported.

## 3. Remaining reserve (explicit, operational, non-blocking)
**Dense real data.** All visual validation used synthetic data. Two points depend on density and are estimates from `fitTier`, not renders:
the tile text went 6.75 → 7.25 pt, so the "tight" tier starts one tile per cell sooner (landscape 8 → 7 tiles, portrait 10 → 9);
and the saturated tone backgrounds were checked numerically (black text contrast 16.2–18.7:1) and by the human V3 review on synthetic data only.
Failure mode if wrong: an extra continuation page (head repeated, nothing lost), not data loss.
Procedure: `AXEL-UI-A01-pr.md`, section 4. To be done by the user, off the agent's scope (no access to real data).

## 4. What changed (final V3 state)
- **PDF**: no demonstrator/draft/unofficial text, no slot counters, no time zone, no generic warning, no repeated title.
  Page head: Axel mark left, season right, entity name 22 pt bold night blue (`#14284b`), context line, `SE17 | Du … au …`, weekly table
  (grey headers `#e4e8ee`, borders .75 pt), legend 8 pt below the table, "Édité le dd.mm.yyyy", page `n/N` bottom right.
  Individualised sheets print the head once in `<thead>` (repeated on continuation pages); compact sheets keep a separate head.
- **Tiles**: text 7.25 pt; tone backgrounds saturation ×1.25, lightness −2 points (screen and PDF); redundancies removed only where strictly
  redundant: group name on a group page, own coach on a coach page, "Affectation non renseignée" on its own "Sans groupe/formateur" lane.
  `Invalid in source`, alternatives, uncertainty and co-coaches are kept.
- **Legend**: per-view sentence from a `contexts` table (groups none; coaches "Lignes : groupes — autres formateurs."; resources "Lignes : groupes — formateurs.");
  the "observed schedules do not confirm…" sentence is gone from the PDF, kept on the web page.
- **Web**: demo banner removed (`PLANNER_DEMO` still accepted and ignored); title and login heading "Planning" (en "Schedule");
  "Brouillon" → "Semaine de travail" / "Working week", "Créer le brouillon" → "Créer la semaine"; night-blue headings, grey table headers, visible borders.
- **Unchanged**: data model, business rules, authentication, CSP (`style-src 'self'`), dependencies, infrastructure, the week's internal `draft` status in data and API,
  the two static `@page` sheets of AXEL-PDF-A01 and their Chromium/Firefox switching.

## 5. Arbitrations (reversible)
1. "Brouillon" is also the internal status of a working week: label renamed, status kept, so imported and created weeks stay distinguishable.
2. Kept: "Données fictives · Lecture seule" (data-nature indicator) and the footer time zone of the web UI (the mandate targets the PDFs for the time zone).
3. Edition date in the body (margin boxes cannot hold a runtime date; CSP forbids injected styles); page number stays in `@bottom-right`.
4. README line 1 "Experimental Planner demonstrator" kept (developer documentation, not UI).

## 6. Integrity and audit (R14)
- `git diff --check`: clean. 17 files modified, **+285 / −191**, no file added or deleted, nothing staged.
- Fingerprint of the working-tree diff against `main` (sha256 prefix of `git diff`): `8246e074284e18c7`. Compare before committing; a different value means a change after this report.
- Sensitive content: no secret, token, key, e-mail or private path in added lines; no real data; sandbox placeholder files (`.bashrc`, `.mcp.json`, `.vscode`, `.claude/`, …) are untracked and excluded.
- Commit list below equals `git diff --name-only` (checked by script: identical, 17 = 17).
- Reports: grep for home paths, user names and `@` finds only CSS at-rules (`@page`, `@bottom-right`); paths in `AXEL-UI-A01-pr.md` are placeholders, and its only address is the public `noreply` commit trailer. No personal data, secret or private path.
- Adversarial points from R10 stand: no change to model, rules, authentication, CSP, filters or projection; participants stay "Prénom N."; print date is a date only;
  no new data request; residual complexity limited to the head-in-`thead` trick and the `redundant()` helper, both tested.

### Files for the future commit (17)
All under `apps/planner/mocks/planner-dataset/`: `README.md`, `app.js`, `editor.js`, `i18n.js`, `index.html`, `print-landscape.css`, `print-portrait.css`,
`print.js`, `qualification/pdf-recipe.mjs`, `server.mjs`, `styles.css`, `view.js`, `tests/app.test.mjs`, `tests/coach-batch.test.mjs`, `tests/http.test.mjs`,
`tests/print-options.test.mjs`, `tests/print.test.mjs`.
Excluded: `AXEL-UI-A01*.md` (exchange branch, `TMP/AXEL-UI-A01/`), `AXEL-CI-A01*`, every sandbox placeholder. Stage by name, never `git add -A`.

## 7. Exchange channel
The exchange worktree `TMP/` directory is still read-only for the agent (`touch` refused, re-tested at R14), so nothing was copied.
Deliverables to publish (after the user's authorisation): `AXEL-UI-A01.md`, `AXEL-UI-A01-progress.md`, `AXEL-UI-A01-pr.md`. Copy commands in `AXEL-UI-A01-pr.md`, section 5.
The R11 PDFs are in the user's `/tmp/axel-qual-49etdj`; they were not seen by the agent and are not part of the deliverables.

## 8. History of the iterations (short)
- **Iteration 1**: PDF hierarchy, mention cleanup, web harmonisation; 24 tests rewritten to the new rules.
- **Iteration 2 (V2, C01–C06)**: coach not repeated in own tiles (C01); observed-schedules sentence out of the PDF (C02); legend spacing (C03, ineffective: specificity bug);
  tile text 7.25 pt (C04); redundant "not recorded" removed (C05); tone saturation (C06). Rejected at review for the legend spacing and the coach name.
- **Iteration 3 (V3)**: `details()` omits filters equal to the page entity (coach name once); `.ps-sheet p.ps-foot{margin-top:8pt}` and `p.ps-issued{margin-top:2pt}` (~2.8 mm, now effective);
  per-view legend sentence. Tests 258 → 260. Validated.
- **R10**: audit, qualification, consolidation. **R11–R13**: results above.

## 9. Limits
The agent environment cannot start Chromium (`socket()` refused) nor write to the exchange worktree; neither was worked around.
Graphic validation (V3, synthetic) and native PDF qualification (18/18) are the user's, reported at R11/R12.

## 10. Commit (R15)
Explicit authorisation received. Before: branch `feat/planner-presentation`, fingerprint `8246e074284e18c7`, `git diff --check` clean, nothing staged, Git identity present.
Staged by name (17), committed as `23e8f04` "feat(planner): professional Planner presentation (PDF and web)" with the `Co-Authored-By` trailer.
After: 17 files, +285/−191 (as before); working tree has no remaining tracked change; no placeholder or report in the commit; Planner tests re-run after the commit.
Push, PR, merge, deployment: not done. The real-data reserve (section 3) stays open.

## 11. Publication, merge, closure (R16–R20)
| Step | Result | Source |
| --- | --- | --- |
| R16 | commit `23e8f04` published (pushed) | reported by the user |
| R17 | PR #36; CI passed | reported by the user |
| R18 | merged into `main`, merge commit `f4bf0b9` | reported by the user; confirmed locally at R20 |
| R19 | local `main` fast-forwarded; no tracked file modified | confirmed at R20: branch `main`, HEAD `f4bf0b9` = `origin/main`, `23e8f04` is an ancestor, 0 tracked change |

The agent did not push or open the PR; it did not see the CI run. **The full post-merge CI on `main` is still to be checked independently.**

Open items (deferred, none blocks closing the development phase):
1. **Post-merge CI on `main`**: verify independently.
2. **Deployment on VM8158**: deferred. Procedure: `AXEL-UI-A01-pr.md` section 3 (update checkout, restart the server, smoke test; rollback by checkout of the previous commit, `12f744c`, and restart).
3. **Dense real-data review**: deferred (section 3 above; recipe in `AXEL-UI-A01-pr.md` section 4). Explicit operational reserve, unchanged.
4. **Exchange publication**: the three reports are ready; the exchange worktree is still read-only for the agent (`touch` refused at R20), so the copy is to be done by the user (`AXEL-UI-A01-pr.md` section 5). A commit/push of `exchange/ai-reports` requires explicit authorisation.
