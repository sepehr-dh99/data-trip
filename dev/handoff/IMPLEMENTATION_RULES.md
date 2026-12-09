# DataTrip implementation rules (read fully before starting)

Code: /home/claude/datatrip — NOT a git repo. Do not run git anywhere (/home/claude/data-trip is the lead's
clone: never touch it). Do not push, publish or edit the design canvas.

## Project
DataTrip is a database IDE: Tauri 2 desktop app + a hosted browser build sharing one TypeScript + CodeMirror 6 UI
(src/). Rust: crates/datatrip-core (all backend logic), crates/datatrip-import-format, crates/datatrip-wasm,
src-tauri (thin IPC adapters), src-web (axum server for the browser build). Read CONTRACT.md (all sections),
docs/sql-safety.md and docs/sql-safety-ts.md before coding. Approved designs (the SPEC) are interactive boards:
/home/claude/canvas/project/<Name>.dc.html, with readable Python generators in /home/claude/gen/<name>.py
(markup + the JS logic at the bottom show exact texts, states and behaviour). Match them using the app's real CSS
and components (src/styles/*.css, src/ui/*). Board-only "Preview"/demo toggles are not part of the app.
Where the board's caption lists the owner's approved answers, follow them.

## Parallel work
Two other engineers work in the same tree at the same time on other features. Shared files (app.ts, settings.ts,
settingsDialog.ts, keymap.ts, appMenu.ts, palette.ts, explorer.ts, console.ts, editor.ts, grid.ts, api.ts,
types.ts, help/articles.ts, CONTRACT.md, README.md, src-tauri/src/lib.rs, commands.rs, app_menu.rs,
crates/datatrip-core/src/{lib.rs,model.rs,commands.rs,db/catalog.rs,db/mod.rs}, src-web/src/operations.rs,
scripts/sql-coverage.json, scripts/rust-sql-coverage.json, scripts/check-operation-parity.mjs, workflows):
re-read immediately before each edit, make small localized edits, never reformat a whole file. If an edit fails
because the file changed, re-read and redo. Put your feature in NEW files wherever possible.

## Safety (the owner's top priority: the app must never wreck a database)
- Every piece of code that builds SQL text or decides which SQL runs goes in a PURE module (no I/O) and is added
  to the 100% coverage gates: TypeScript → scripts/sql-coverage.json (100% line+branch, `node
  scripts/coverage-ts.mjs`); Rust → scripts/rust-sql-coverage.json (100% line, enforced in
  .github/workflows/sql-safety.yml). Test hostile identifiers/values and per-dialect output (golden tests).
- Every new SQL statement must also run against REAL databases in CI: Rust integration tests in
  crates/datatrip-core/tests/ (see existing sql_*.rs and the fixture schema docs/sql-fixture-schema.json), or TS
  fixtures emitted by scripts/emit-sql-fixtures.mjs (contract in docs/sql-safety.md). Check effects AND that
  nothing else changed.
- Read-only features must pass the read-only guard (crates/datatrip-core/src/sqlguard.rs) and never write.
  Anything that would change a database only produces SQL in a console (openConsole with prefilled SQL); the
  existing production confirmation (src/ui/prodUi.ts, prodSafety.ts) applies when the user runs it.
- New backend commands: register in src-tauri (generate_handler!) AND either in src-web/src/operations.rs (with
  hosted safety: egress policy, read-only, per-user isolation — see WEB.md) or as desktop-only in
  scripts/check-operation-parity.mjs. Keep api.ts in sync. `node scripts/check-operation-parity.mjs` must pass.

## Building without a compiler
There is NO cargo / crate registry here: Rust cannot be compiled locally; CI (cargo check, clippy -D warnings on
Linux/macOS/Windows, tests on real DBs) is the first compiler. So: follow existing patterns exactly, use only
crate APIs already used in the repo at the locked versions (src-tauri/Cargo.lock, src-web/Cargo.lock),
`rustfmt --edition 2021` touched files, compile std-only pure modules standalone with `rustc --edition 2021
--test file.rs` to run their tests. DO NOT add new crates or npm packages (lockfiles can't be updated here). If
you believe a dependency is truly unavoidable, stop and report instead.
Async fns reachable from session jobs must return BoxFuture (HRTB issue; see session.rs).

## Checks before you report
/home/claude/tscheck.sh (fix every real error); all node tests:
`for t in scripts/test-*.mjs; do case $t in *test-web-postgres*|*test-web-files*|*test-web-brokers*|*test-web-browser*|*test-web-auth*) continue;; esac; node $t || echo FAIL $t; done`;
`node scripts/coverage-ts.mjs`; `node scripts/emit-sql-fixtures.mjs`; `node scripts/check-operation-parity.mjs`;
`node scripts/check-tauri-versions.mjs`; rustfmt --check on touched Rust files. Web bundle budget: the initial
web JS must stay < 400 kB gzip — load big new features lazily (dynamic import), like helpView/explainView.
Add help articles (src/help/articles.ts), keymap/palette/menu entries (macOS native menu in app_menu.rs too),
a CONTRACT.md section for your feature, README feature lines.

## Report
What you built per board scene, files changed, tests (counts) and coverage status, SQL added and where it's
tested on real DBs, deviations from the board and why, anything you're unsure compiles, open issues.
