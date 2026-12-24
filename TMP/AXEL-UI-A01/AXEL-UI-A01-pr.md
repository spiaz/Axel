# AXEL-UI-A01 — PR text, commit commands, deployment, rollback, real-data recipe

Prepared at R14. Status at R20: section 1 used for PR #36 (merged as `f4bf0b9`), section 2 executed (commit `23e8f04`). Sections 3 (deployment, rollback), 4 (real-data review) and 5 (exchange copy) are still to do; after the merge, rollback targets `12f744c` (or a revert PR of `f4bf0b9`). No commit, push, PR, merge or deployment without explicit authorisation.
Diff fingerprint to check before committing: `git diff | sha256sum | cut -c1-16` must print `8246e074284e18c7`.

## 1. Pull request

**Title** (repo style: `feat(planner): …`)

    feat(planner): professional Planner presentation (PDF and web)

**Description**

    ## Summary
    Mandate AXEL-UI-A01. Presentation only: removes the demonstrator, draft and
    unofficial mentions and gives the Planner PDFs a professional layout. No change
    to the data model, business rules, authentication, CSP, dependencies or
    infrastructure.

    - PDF: Axel mark and season in the head, entity name as 22 pt night-blue title,
      context line, `SE17 | Du … au …`, weekly table with grey headers and visible
      borders, legend 8 pt below the table, edition date, page n/N. No slot
      counters, time zone, generic warning or repeated title.
    - Tiles: text 7.25 pt, slightly more saturated tones; redundant lines removed
      only where strictly redundant (group on its own page, own coach on a coach
      page, "not recorded" on a "without group/coach" lane).
    - Legend sentence per view; "observed schedules do not confirm…" removed from
      the PDF, kept on the web page.
    - Web: demo banner removed (`PLANNER_DEMO` still accepted, ignored); title
      "Planning"; the week status label "Brouillon" becomes "Semaine de travail"
      (internal `draft` status unchanged in data and API); night-blue headings,
      grey table headers, visible borders.
    - The four orientation/pagination combinations and the Chromium/Firefox print
      solutions of AXEL-PDF-A01 are kept.

    ## Qualification
    - Planner tests 260/260; `make importer-qualify` passed; `make selection-test` 23/23;
      `git diff --check` clean; `pdf-recipe.mjs --selfcheck` passed.
    - Native Chromium recipe: 18/18 scenarios passed (run outside the CI sandbox).
    - Human review of the final PDFs (Firefox and web UI, after a server restart):
      passed on synthetic data.

    ## Known reserve
    Not yet reviewed on dense real data (synthetic only). Tile text grew 6.75 →
    7.25 pt, so a very loaded lane may spill onto one extra page earlier (head
    repeated, nothing lost). Review recipe in the PR follow-up; no blocker.

    ## Kept on purpose
    "Données fictives · Lecture seule" label and the web footer time zone.

    ## Review pointers
    17 files under `apps/planner/mocks/planner-dataset/`, +285/−191. Core:
    `print.js` (model, sheets, `contexts`, `redundant()`, `details()`), `styles.css`.

    Co-Authored-By trailer is on the commit; PR footer below.
    🤖 Generated with [Claude Code](https://claude.com/claude-code)

## 2. Commit commands (to run only after authorisation)

Run from the repository root on branch `feat/planner-presentation`.

```sh
git branch --show-current                      # feat/planner-presentation
git diff | sha256sum | cut -c1-16              # 8246e074284e18c7
git diff --check
git diff --cached --name-only                  # must be empty

D=apps/planner/mocks/planner-dataset
git add -- \
  $D/README.md $D/app.js $D/editor.js $D/i18n.js $D/index.html \
  $D/print-landscape.css $D/print-portrait.css $D/print.js \
  $D/qualification/pdf-recipe.mjs $D/server.mjs $D/styles.css $D/view.js \
  $D/tests/app.test.mjs $D/tests/coach-batch.test.mjs $D/tests/http.test.mjs \
  $D/tests/print-options.test.mjs $D/tests/print.test.mjs

git diff --cached --name-only | wc -l          # 17
git status --short | grep -v '^??'             # only the 17 "M " lines

git commit -F - <<'EOF'
feat(planner): professional Planner presentation (PDF and web)

Remove the demonstrator, draft and unofficial mentions, give the PDFs a
hierarchical head (brand, season, 22 pt entity title, context, reference),
harmonise tiles, legends and the web UI. Presentation only: no change to the
data model, rules, authentication, CSP or dependencies.

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>
EOF
```

Then, only on a separate authorisation: `git push -u origin feat/planner-presentation`, then open the PR with the text of section 1.
Never `git add -A`, `git add .` or `git commit -a`: the sandbox placeholders (`.bashrc`, `.mcp.json`, `.vscode`, `.claude/`, …) and `AXEL-*.md` must stay out.

## 3. Deployment, rollback

Context: the Planner is the local demonstrator (`node …/server.mjs`, `127.0.0.1:18766`, no build step, no dependency, no migration). `apps/planner/README.md`
holds no deployment configuration yet. The procedure is therefore: update the checkout, restart the process.

**Deploy** (after the PR is merged into `main`, on the host that runs the Planner)

1. Note the running commit: `git rev-parse --short HEAD` (this is the rollback point).
2. `git fetch origin && git checkout main && git pull --ff-only`.
3. Check: `node --test apps/planner/mocks/planner-dataset/tests/*.test.mjs` (260 tests).
4. **Restart the server process** (static files are read at start; R12 was run after a restart). Same arguments as before (`--file …` or `--edit …`).
5. Smoke test: open `http://127.0.0.1:18766/`: heading "Planning", no banner; print one sheet; no "Brouillon", "Démonstrateur", "Non officiel" or time zone in it.

**Rollback** (about two minutes, no data to restore)

1. `git checkout <commit noted at step 1>` (or `git revert -m 1 <merge commit>` if the merge must be undone in history, through a new PR).
2. Restart the server with the same arguments.
3. Why it is safe: no data format, API, status value or file layout changed. A `planner-working.json` written by the new version is read by the old one
   (the `draft` status is unchanged; only its label differs). `PLANNER_DEMO`, if set, is accepted by both versions.

## 4. Real-data review recipe (deferred reserve)

Done by the user, on the host that holds the data. The agent has no access to it and must not receive it.

1. Keep the JSON outside Git and web roots, mode 600 (README, "External JSON"). Start read-only: `node apps/planner/mocks/planner-dataset/server.mjs --file /absolute/path/to/input.json`
   ("Données privées" is shown; port 18766).
2. Pick the **densest** week and the most loaded lanes (the ones with the most tiles per cell) plus one coach with several groups and one resource.
3. Print Groupes, Formateurs and Ressources × Portrait/Paysage × Compacte/Individualisée (Chromium, then Firefox, margins "Par défaut").
4. Check: tile text readable and not clipped; a loaded lane that goes onto a second page repeats its head and loses no tile; no blank page; entity title once;
   legend 8 pt below the table and not cut; tones distinguishable (pink/orange, teal/blue); no removed mention; page `n/N`; edition date.
5. Native recipe on the same data is optional (the recipe oracle is built from synthetic sources).
6. Close the review: delete the printed PDFs if they hold real names, stop the server, never copy them into Git or the exchange branch.
   Report only PASS/FAIL and counts (pages, lanes), without names.

Acceptance: no loss, no clipping, no blank page. An extra continuation page on a very loaded lane is accepted and recorded.
If a lane is unreadable, the reversible lever is `TILE_PT` and `OVERHEAD` in `print.js` plus `.ps-entry` sizes in `styles.css` (a new graphic iteration, not part of this PR).

## 5. Publication to the exchange worktree (after authorisation)

`<exchange-worktree>/TMP/` was read-only for the agent at R14. From a shell with write access:

```sh
cd <exchange-worktree> && git branch --show-current     # exchange/ai-reports
mkdir -p TMP/AXEL-UI-A01
cp <repo>/AXEL-UI-A01.md <repo>/AXEL-UI-A01-progress.md \
   <repo>/AXEL-UI-A01-pr.md TMP/AXEL-UI-A01/
git status --short            # only TMP/AXEL-UI-A01/*
# then, on explicit authorisation only: git add TMP/AXEL-UI-A01/*.md && git commit && git push
```

The three files were checked: no real personal data, secret or private identity. Paths are written as placeholders (`<repo>`, `<exchange-worktree>`). Never merge `exchange/ai-reports` into `main`, or the reverse.
