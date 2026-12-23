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
