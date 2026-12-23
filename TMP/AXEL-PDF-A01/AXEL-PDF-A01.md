# AXEL-PDF-A01 — PDF orientation and pagination options (Planner)

Branch `feat/pdf-orientation-pagination`, created from `main` at e300704 (up to date with `origin/main` at the time).
Local and uncommitted. No commit, push, merge or deployment. Synthetic data only.

**Overall: PARTIAL.** Implementation and non-browser qualification pass. The native Chromium qualification could not run in
this environment, and no example PDF was produced (see "Blockers").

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

## Next action
Run `make planner-pdf-qualify` where Chromium starts (add `AXEL_QUAL_KEEP=1` to keep the generated synthetic PDFs, which are
the representative examples to review), then fix whatever the new native checks reveal. Nothing was committed.
