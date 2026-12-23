# AXEL-PDF-A01 — PDF orientation and pagination options (Planner)

Branch `feat/pdf-orientation-pagination`, created from `main` at e300704 (up to date with `origin/main` at the time).
Local and uncommitted. No commit, push, merge or deployment. Synthetic data only.

**Overall (final, after R3 and the contradictory review): PASS.** The sections below are the history; where they conflict, the
"Final state" section at the end prevails (the portrait mechanism changed twice, R1 to R3, and the early "PARTIAL" and "Blockers" no longer apply).

## What was built (KISS: no new engine, dependency, or data-model change)
- `print-menu.js`: the menu accepts `settings`, labelled `<select>` controls above the actions. A change calls its handler,
  never closes the menu, never prints. Arrow keys inside a select are left to the select.
- `view.js`: two options kept for the page's lifetime (`printPrefs`), read when an action runs, so they are independent and
  survive week, day and view changes. The pagination label is contextual: "Un groupe par page", "Un formateur par page",
  "Une ressource par page" (EN: One group / coach / resource per page).
- `print.js`: `PRINT_DEFAULTS`, `printSettings` (unknown values fall back to the defaults), `individualSheets`, `fitTier`,
  `setOrientation`, `printSheets` (alias of the existing page-per-sheet printer). `renderSheet` reuses the coach-sheet
  mechanism: the repeated header gains an identity row (entity, seasonal code, dates) for any individualised page.
- `styles.css`: `.ps-tight` (spacing only) and the settings block of the menu. No type size is added or changed.
- `i18n.js`: the new French strings. `README.md` of the Planner: section "PDF options".
- Portrait is one late `@page{size:A4 portrait}` rule added at print time; landscape removes it. The stylesheet keeps
  `A4 landscape` and its margins, so the defaults print exactly as before. The rule is left in place after printing so a PDF
  taken afterwards has the same size; the next print resets it.

## Behaviour
| Orientation | Pagination | Current view and filters | All coaches of the week |
|---|---|---|---|
| Landscape | Compact (default) | unchanged | unchanged |
| Portrait | Compact | same sheet, A4 portrait | same sheets, A4 portrait |
| Landscape | Individualised | one page per lane of the view, filters respected | one page per coach, with fit |
| Portrait | Individualised | as above, A4 portrait | as above, A4 portrait |

- A lane is never rebuilt: individualised pages are the compact sheet's own lanes, so the business rules are unchanged
  (a group page names only its group, every coach of a shared session stays listed, filters and selections apply, colours,
  legend and times are the same). A filter matching nothing falls back to the compact sheet.
- Existing coach mode: kept as its own action, because its scope differs (whole week, ignores view and filters). With
  Individualised it only gains the fit; no logic is duplicated, both paths call the same renderer and page-break code.
- Fit: `fitTier` estimates the busiest day column from the text (pessimistic character width, whole wrapped lines) against the
  A4 page less the stylesheet margins and a fixed allowance for head, header rows and legend. Fits -> normal layout; else
  tight spacing (padding 3->2 pt, tile margin 2->1 pt). Type stays at 6.75 pt (the existing CSS test pins it), so there is no
  reduction of legibility. If it still does not fit, the table continues on a further page: lane title, entity row (entity,
  seasonal code, dates) and day headers repeat, entries never split (`break-inside:avoid`), the footer numbers the pages.

## Qualification results
Run locally on this branch:
- Planner suite (`node --test tests/*.test.mjs`): **253 passed, 0 failed** (237 existing + 15 in `tests/print-options.test.mjs` + 1 in `tests/app.test.mjs`). The existing 237 pass unmodified, including the CSS tests that pin 6.75 pt and the landscape margins.
- `make importer-qualify`: importer 360 passed, Planner 253 passed, 0 failed.
- `make selection-test` (CI selector): 23 passed.
- `pdf-recipe.mjs --selfcheck` (no browser): passed, now including the three views individualised.
- Mutation checks on a scratch copy, each caught: a lane dropped from the individualised pages (4 test failures + selfcheck), a wrong pagination label for the coach view (1), the portrait rule inverted (3).
- Covered by tests: defaults unchanged (no tier, no entity, plain `ps-lane`, no page rule); the four orientation x pagination
  combinations on the page rule and the number of sheets; independence of the two options; propagation from the menu to the
  rendered sheets through `view.js` (French labels per view, persistence across view changes); one sheet per lane in
  groups, coaches and resources views with the same activities as the compact sheet; group and coach rules; single and
  multiple selections and an empty selection; cancelled activities; a 600-activity week (every activity kept, tight tier
  chosen for a heavy resource page); CSS invariants (repeated header, no split entry, no `portrait` in the stylesheet, no type size in `.ps-tight`).

## Blockers
- **Native Chromium qualification: not run.** `make planner-pdf-qualify` fails with "Chromium did not start": the sandbox of
  this environment refuses Chromium's own sandbox (`chrome-sandbox` is not root-owned, mode 4755, and user namespaces are
  unavailable). Running it would need `--no-sandbox`, which the mandate's constraints forbid (no sandbox weakening).
- **Consequently** no PDF was rendered: physical page sizes, page counts, blank pages, overflow and the real effectiveness
  of the fit estimate are **unverified in a browser**. No example PDF is delivered; none was fabricated (the hand-built PDFs
  of `--selfcheck` are test fixtures, not exports).
- The recipe now contains the native checks (14 variants: 3 views x 4 combinations, plus the coach sheets in portrait,
  each with: every page A4 in the right orientation, page count equals text pages, a lane title on every page, no word
  crossing the side margins, one lane per page when individualised, and the existing tile oracle). **These new native paths
  were never executed**; only `node --check` and the selfcheck ran. Expect to fix small defects on the first run.

## Risks and limits
- The fit is an estimate. It only chooses between two spacings; an optimistic error produces a continuation page, never
  a truncated or dropped entry. A pessimistic error uses tight spacing on a page that would have fitted.
- Continuation pages are identified by the repeated lane title, entity row and page numbers; there is no explicit "continued"
  label (CSS cannot change a repeated header). Arbitration: accept, or add a measured, JavaScript-based marker later.
- Portrait keeps seven day columns (about 27 mm each), so long labels wrap more. A day-per-row portrait layout would be a
  larger change and was not made.
- Chromium and Firefox paginate differently; only a print check in each browser can confirm single-page fit.
- The portrait rule persists in the page after printing until the next print.

## Files
Modified: `apps/planner/mocks/planner-dataset/{print.js,print-menu.js,view.js,i18n.js,styles.css,README.md,qualification/pdf-recipe.mjs,tests/app.test.mjs}`.
New: `apps/planner/mocks/planner-dataset/tests/print-options.test.mjs`.

## Revision R1: native failure on portrait (20 pages measured landscape)

**Root cause: application defect, not a qualification-device defect.** The server sends `Content-Security-Policy: ... style-src 'self'` (`server.mjs`). The first mechanism injected `<style id="print-page">@page{size:A4 portrait}</style>`; Chromium refuses inline styles under that policy, so the rule never existed and every "portrait" page kept the stylesheet size (841.92 x 594.96 pt). Rule order, scope and print trigger were correct; the recipe (`printToPDF` + `preferCSSPageSize`) measured correctly. The DOM-double unit tests could not see the CSP.

**Minimal fix.** No injection any more. `print.js` writes `data-orientation` (portrait/landscape) on the print host; `styles.css` (in `@media print`) declares `@page portrait-a4{size:A4 portrait}` and `.print-sheet[data-orientation=portrait]{page:portrait-a4}`. The default `@page` (landscape, margins, footer) is unchanged and also applies to the named page. The attribute is always rewritten, so landscape -> portrait -> landscape needs no cleanup. CSP, recipe, expected dimensions and criteria are unchanged.

**Tests.** Planner 255/255, 0 failures; selfcheck passed. Added: attribute for the four combinations and for coach sheets; sequence L, P, L, P, P, L; unknown value falls back to landscape; CSP test (named page present, default `@page` intact, no `createElement('style')`/`insertRule`/`adoptedStyleSheets` in the scripts, policy `style-src 'self'` asserted). The DOM double in `coach-batch.test.mjs` gained `setAttribute`.

**Not verified here:** Chromium cannot start in the sandbox, so the fix is not natively qualified. The recipe variants already alternate landscape/portrait and reset at the end. Risk: named-page size is honoured by Chromium 85+; other browsers may differ.

## Revision R2: Firefox 158 (Linux), groups, portrait, one group per page

Chromium native qualification passed after R1. Firefox showed: page 1 landscape, page 2 portrait, mixed proportions, a blank last page, no orientation selector in its dialog (the selector is expected to be absent or inert when the page declares its size).

**Root cause (reasoned, not reproduced: no Firefox in the sandbox).** R1 put the page name on the print host (`.print-sheet`), a descendant of `body`. Everything before it is `display:none`, but the root and `body` keep the unnamed (landscape) page. A page name that differs between the root and a descendant is a name change in the flow: the spec forces a page break there, and Firefox applies it by opening a page of the unnamed type first (landscape), then the named one (portrait), with another forced break at the end (blank last page). Chromium resolves the first page from the first content and does not show it. The `break-before:page` of the individual sheets is not the cause: it is the same on every combination and was already clean in landscape.

**Fix, common to both engines, no browser-specific code.** The attribute moves to the root element: `html[data-orientation=portrait]{page:portrait-a4}`. One page name from the root on, so there is no name change, no extra forced break and every page has the same size. `print.js` sets it on `document.documentElement`. Still no inline style: the CSP is unchanged. Landscape/portrait/landscape still needs no cleanup (attribute always rewritten).

**Tests.** Planner 255/255, 0 failures; selfcheck passed. Added/changed: the attribute is read on the root for the four combinations, the sequence and the fallback; CSS test requires exactly one `page:` declaration, on `html`, and none on `.ps-*`/`.print-sheet` (the name must never change inside the document). Three existing DOM doubles gained `documentElement`.

**Not verified:** neither the Firefox preview nor the native run of R2. Risk: if Firefox still adds a page, the fallback is to drop the named page and keep landscape-only for Firefox, which would be browser-specific and needs your decision.

## Revision R3: Firefox still PARTIAL (PDF pages 842 x 596 pt despite portrait; first two pages laid out differently from the third)

Chromium PASS; Firefox: blank page gone, individualised pagination fine, but the named-page size is not honoured (A4 landscape throughout). R2 is therefore superseded: **named pages are abandoned** (the R1 and R2 mechanisms are removed), as the reviewer proposed.

**Feasibility checked before implementing.** (1) CSP: two same-origin `<link rel=stylesheet>` are allowed by `style-src 'self'`; nothing is injected. (2) Single active `@page`: each new file holds the only unnamed `@page` (size + the unchanged margins and footer boxes); a sheet whose `media` is `not all` is not applied by either engine, so exactly one page rule is in the cascade. (3) Switching: `link.media` is a plain DOM property; the cascade is recomputed synchronously, before print layout. (4) Loading: both sheets are fetched with the page; if the chosen one has no `sheet` yet, the print waits for its `load`/`error` (with a 2 s safety), once. Not reproducible here: Firefox rendering.

**Implementation.** `print-landscape.css` and `print-portrait.css` (new, served by `server.mjs`, only `@page`); `index.html` links them (`media="print"` for landscape, `media="not all"` for portrait, so the default and Ctrl+P without our menu stay landscape, without any script). `styles.css` no longer holds an `@page` (common styles are not duplicated). `print.js` `withOrientation` rewrites both `media` values before every print. No named page, no attribute, no injected style, no browser-specific branch. Portrait is not disabled for Firefox.

**Tests.** Planner 256/256, 0 failures; selfcheck passed. New: exactly one sheet active per combination and sequence L, P, L, P, P, L; fallback to landscape; wait-for-load then a single print; static check (one unnamed `@page` per sheet with identical margins/footer, none in `styles.css`, default links, both files served, `style-src 'self'` kept, no style injection in the scripts). The existing margins test in `print.test.mjs` now reads the default `@page` from `print-landscape.css` (same assertions); the app test reads the link media.

**Risk.** The first-vs-third page layout difference in Firefox may be the same size issue (page area differs); to be confirmed by the rerun.

## Final state and contradictory review of the full diff (R4)

**Mechanism in force.** Two static sheets `print-landscape.css` / `print-portrait.css`, each with the one unnamed `@page` (same margins and footer); `index.html` links landscape `media="print"` and portrait `media="not all"`; `print.js` `withOrientation` swaps the two `media` values before every print and waits for the chosen sheet if it is still loading. Named pages, root attribute and injected style no longer exist anywhere (R1 to R3 history above).

**Qualification (user-run natively, plus here).**
- Chromium: 18 PDF variants fully validated (sizes, page counts, no blank page, no overflow, expectations of the existing recipe).
- Firefox 158, Ubuntu, by visual review and physical PDF sizes: groups portrait individualised 3 pages; groups landscape individualised 3 pages; groups portrait compact 1 page; coaches portrait individualised 3 pages. No blank page, no mixed orientation, no information loss.
- Here: Planner 256/256, `make importer-qualify` importer 360 / Planner 256, 0 failed; `make selection-test` 23/23; recipe selfcheck passed.

**Contradictory review (findings; none blocking, no out-of-scope improvement made).**
- *CSP:* unchanged (`style-src 'self'`). Only same-origin sheets are added; no inline style, `insertRule` or adopted sheet; a test pins this and the policy string.
- *Sheet switch:* writing `media` on two links before printing is synchronous and idempotent; default and Ctrl+P without the menu stay landscape without script. Residual: the last chosen orientation stays active after a print, so a later native Ctrl+P (not through the menu) prints with that orientation. Same as the PDF taken afterwards; accepted and documented.
- *Races:* (1) a sheet still loading is awaited; `once` guarantees a single print for load, error and the 2 s safety. (2) If the user starts a second print within those 2 s, both prints use the last media written; extreme edge (both sheets are fetched at page load, so the wait is normally skipped); not changed.
- *Regressions:* default output unchanged (same model, same CSS minus the moved `@page`; defaults-unchanged test). One existing test was re-pointed (margins read from `print-landscape.css`, same assertions) and two DOM doubles were completed; no assertion was weakened.
- *KISS:* no new engine, dependency or data-model change; the fit changes spacing only. One dead alias (`printSheets`, introduced earlier by me and unused) was removed in this review.
- *Known limits (unchanged, documented above):* the fit is an estimate (an optimistic error only produces a continuation page, never loses an entry); continuation pages are identified by the repeated title, entity row, dates and page numbers, with no explicit "suite" label; portrait keeps 7 columns.
- *Git hygiene:* new untracked files to stage by name if a commit is authorized: `print-landscape.css`, `print-portrait.css`, `tests/print-options.test.mjs`. The sandbox placeholder files in the repository root (`.bashrc`, `.claude/`, etc.) and the earlier `AXEL-CI-A01*.md` must not be staged.

**Conclusion: PASS.**

**Commit (explicitly authorized).** `0acaf781b86ca2db863672c6866659e5fb42f9a0aca6e12e61ad0ea7720f1e85` (short `0acaf78`), branch `feat/pdf-orientation-pagination`, message `feat(planner): add PDF orientation and individual pagination`. 14 files, 613 insertions, 29 deletions, all under `apps/planner/mocks/planner-dataset/` (3 new: `print-landscape.css`, `print-portrait.css`, `tests/print-options.test.mjs`). `git diff --check` clean. Reports, sandbox placeholders and `AXEL-CI-A01*.md` excluded. Not pushed; no PR, merge or deployment. Final state: branch ahead of main by this commit; only the untracked files above remain.

## Next action
Awaiting your decision on a local commit (stage by name) and on pushing. The example PDFs are those kept by `AXEL_QUAL_KEEP=1` in your native runs.
