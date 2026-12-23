# AXEL-PDF-A01 — progress journal

Branch `feat/pdf-orientation-pagination` from main e300704. Local, uncommitted.

- [x] Branch created; print architecture read (print.js, print-menu.js, view.js, styles.css, pdf-recipe.mjs, tests).
- [x] Design: two independent options; defaults reproduce current output; portrait via a late `@page` size rule;
      individualised = the compact sheet's own lanes, one sheet per lane; fit = spacing only (6.75 pt is pinned by an existing test).
- [x] Implementation: print.js, print-menu.js, view.js, i18n.js, styles.css, README.
- [x] Two decisions: (1) "All coaches of the week" kept as a separate action (different scope), sharing the renderer;
      (2) EN labels "Compact pages"/"Individual pages" because plain "Compact" collided with the density button in an existing test.
- [x] Tests: 15 new in print-options.test.mjs + 1 in app.test.mjs; full Planner suite 253/253; importer-qualify passes; selfcheck passes.
- [x] Mutation checks: 3 scratch mutations, all caught.
- [x] PDF recipe extended (page size, count, blank pages, margins, one lane per page; 14 variants). Not executed natively.
- [ ] BLOCKED: native Chromium qualification (Chromium sandbox refused here; `--no-sandbox` not allowed). No example PDFs.
- [x] Adversarial audit: see the report (fit estimate, continuation marker, portrait column width, rule persistence).
- [x] Reports copied to Axel-exchange/TMP/AXEL-PDF-A01/ (no personal data; synthetic names only). Nothing committed or pushed there.

Resume point: run `AXEL_QUAL_KEEP=1 make planner-pdf-qualify` where Chromium starts, fix the first failures in the new native checks.

## R1 (native run from SSH: 20 failures, all portrait pages measured 841.92 x 594.96 pt)
- [x] Root cause: the server CSP (`style-src 'self'`) blocks the injected `<style id="print-page">`; the portrait rule never existed. Application defect, not a recipe defect (recipe, expected sizes and criteria untouched).
- [x] Fix: `data-orientation` on the print host + named `@page portrait-a4{size:A4 portrait}` in `styles.css` (inside `@media print`); no injected style.
- [x] Tests: Planner 255/255, selfcheck passed. New: attribute per combination, landscape/portrait/landscape sequence, unknown value, CSP-safety test.
- [x] Chromium native requalification: passed (run from SSH by the user).

## R2 (Firefox 158: page 1 landscape, page 2 portrait, blank last page)
- [x] Cause: page name set on a descendant (print host) differs from the root's unnamed page; the name change forces breaks, Firefox opens an extra unnamed page first and a blank one last.
- [x] Fix: `html[data-orientation=portrait]{page:portrait-a4}`, attribute on `document.documentElement`; CSP untouched, no browser-specific code.
- [x] Tests: Planner 255/255, selfcheck passed; CSS test: a single `page:` on `html`.
- [x] Result: Chromium PASS; Firefox PARTIAL (blank page gone, but 842 x 596 pt pages despite portrait): named pages insufficient.

## R3 (two static page sheets)
- [x] Feasibility: CSP OK (same-origin sheets), one unnamed @page active at a time via `link.media`, switch is synchronous, print waits for a still-loading sheet.
- [x] Implemented: `print-landscape.css`, `print-portrait.css`, links in `index.html`, served by `server.mjs`, `@page` removed from `styles.css`, `withOrientation` in `print.js`; named page and root attribute removed.
- [x] Tests: Planner 256/256, selfcheck passed; static and behavioural tests added.
- [x] Result (user): Chromium 18 variants PASS; Firefox 158 four scenarios validated (3, 3, 1, 3 pages), no blank page, no mixed orientation.

## R4 (contradictory review of the full diff)
- [x] CSP, sheet switch, races, regressions, KISS reviewed (see report, "Final state"). One dead alias `printSheets` removed. No out-of-scope change.
- [x] Re-run here: Planner 256/256, importer-qualify 360/256 0 failed, selection-test 23/23, selfcheck passed.
- [x] Conclusion: PASS.

## Commit (authorized)
- [x] `git diff --check` clean; 14 files staged by name; commit `0acaf78` (full SHA in the report), `feat(planner): add PDF orientation and individual pagination`. Not pushed.
