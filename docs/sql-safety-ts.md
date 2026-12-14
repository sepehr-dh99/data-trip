# SQL safety — TypeScript

The TypeScript part of the SQL-safety work. (Written as `docs/sql-safety-ts.md` because `docs/sql-safety.md`, owned by
the Rust side, did not exist yet; it can be pasted into that file as its "TypeScript" part.)

Goal: every SQL statement the UI builds, and every decision about which SQL runs, is covered by tests at 100 % line
and branch coverage (CI-enforced), and the generated SQL is executed against real databases by the Rust fixture
harness.

```
npm run test:sql      # = node scripts/coverage-ts.mjs && node scripts/emit-sql-fixtures.mjs
```

CI: step "SQL safety tests + coverage gate (TypeScript)" of the `check` job in `.github/workflows/release.yml`.

## Inventory

Every place in `src/` that builds SQL text or decides which SQL runs. "Gate" = in `scripts/sql-coverage.json` (100 %
line + branch). Modules marked *new* were split out of DOM code without changing behaviour.

| Module | What it can do to a database | Invariants (tested) |
|---|---|---|
| `src/ui/prodSafety.ts` (gate) | Classifies every console statement (production confirmation, paging, explain, reconnect retry); estimate queries (plain `EXPLAIN` / catalog reads); display text of grid edits; Redis / Kafka command classification | Never misses a write: corpus of write forms per dialect × 13 hiding variants (≈3 400 cases) — CTE with DML, `SELECT … INTO`, `INSERT … SELECT`, MERGE, UPSERT / REPLACE, CALL / EXEC / EXECUTE, DO, COPY, TRUNCATE, DDL, GRANT / REVOKE / DENY, LOCK, `SET GLOBAL`, `PRAGMA x = …`, side-effect calls (`nextval`, `setval`, `pg_terminate_backend`, `dblink`, `query_to_xml`, …), several statements, SQL Server batches without `;`, `BEGIN … END` blocks, executable comments `/*! … */`, MySQL `--x`, comments / strings / quoted names hiding or faking keywords, mixed case, leading parens. Reads with write words in strings / names / comments stay reads. Estimates are never ANALYZE and never more than one statement. Redis: superset of the backend's write list; Kafka: unknown commands are writes. |
| `src/ui/params.ts` (gate) | Substitutes parameter values as literals into the statement (injection-critical); `maskCode` (what is code / string / comment per dialect) is the base of every keyword search | A substituted value is exactly one literal token in every context and decodes to the value byte for byte (fuzzed: 20 000 random values + hostile list × 13 contexts × 2 token styles × 4 dialects, checked with an independent tokenizer `scripts/lib/sqllex.mjs`); tokens inside strings / comments / quoted names / dollar bodies are never substituted; numbers validated, negatives parenthesised (`x -(-1)`, never `--`); dates validated; NUL refused. |
| `src/ui/runSafety.ts` (gate, *new*, from `console.ts`) | "Confirm risky statements", reconnect retry, typed-transaction tracking (decides BEGIN vs SAVEPOINT for Explain ANALYZE) | Risky = DROP / TRUNCATE / UPDATE-DELETE without top-level WHERE in any statement of the text; only statements that can't change anything are re-run after a reconnect; `SET autocommit = 0` / `SET IMPLICIT_TRANSACTIONS ON` count as an open transaction. |
| `src/ui/explainSql.ts` (gate, *new*, from `explainPlan.ts` / `consoleOps.ts`) | EXPLAIN wrappers, the transaction ANALYZE runs in, SHOWPLAN / STATISTICS XML, plan-hint CREATE INDEX text | Every ANALYZE runs inside BEGIN … ROLLBACK (SAVEPOINT … ROLLBACK TO in a manual transaction) — also for SELECTs (a function may write); writes ask first; never more than one statement; DDL refused; a failed rollback is reported, never swallowed. |
| `src/ui/sqlutil.ts` (gate) | Paging / count wrappers (re-run the statement on every page), filter bar SQL, edit-context detection (which table / key grid edits go to), quoting | Wrappers only around exactly one read-only SELECT / WITH (never DML / DDL / `SELECT INTO` / `FOR UPDATE` / side-effect calls); the filter bar refuses a filter that adds a statement or writes (`filterProblem`); edits target the table the SELECT read (PostgreSQL case folding), never an alias / expression column; quoting survives every hostile name. |
| `src/ui/designerSql.ts` (gate) | CREATE / ALTER / DROP per dialect, SQLite copy-table rebuild, Apply order (`applyPlan`, *new*, from `designerPane.ts`), import CREATE TABLE | Data is only dropped for a column the user removed (randomised designs × 4 dialects); the rebuild copies every kept column and drops the old table only after the copy; a column the design doesn't list is kept; hostile names quoted; the confirmation shows every statement (`runnable` = what runs). |
| `src/ui/extractors.ts` (gate) | Copy as INSERT / UPDATE / WHERE / IN (pasted and run by the user) | UPDATE always carries the full key and refuses a row without one; truncated binary values are refused; literals decode to the value in every dialect. |
| `src/ui/exportFormat.ts` (gate) | SQL INSERT export | Literals decode to the value (MySQL backslashes doubled). |
| `src/ui/sessionsData.ts` (gate) | Session list queries; cancel / kill commands | List queries are reads; commands only for numeric ids (classified as writes, so production asks). |
| `src/ui/snippets.ts` (gate) | Snippet expansion | Every built-in expands to well-formed SQL; the UPDATE snippet keeps an empty WHERE (fails instead of updating every row). |
| `src/ui/sqlTemplates.ts` (gate, *new*, from `navigator.ts`, `explorer.ts`, `app.ts`, `aiContext.ts`, `crossSource.ts`, `importWizard.ts`, `console.ts`) | Open table (`SELECT * FROM …`, run at once), routine / sequence skeletons (inserted), AI sample rows (run at once), PostgreSQL `search_path`, example cross-source query, import plan preview | Run-at-once statements are reads; names quoted; catalog text inside comments can't end the comment. |
| `src/ui/erdSql.ts` (gate, v0.24) | Copy JOIN on an ERD relation: the JOIN clause following a foreign key, put on the clipboard (never run by the app) | Identifiers quoted when needed per dialect (hostile names stay one clause, checked with the reference lexer); parent qualified across schemas; alias for self-references. Tests `scripts/test-erd.mjs`; real-DB fixtures `ts-erd.jsonl` (hostile names, self-reference, two-column key, qualified parent on SQL Server / SQLite: the joined row counts). |
| `src/ui/federation.ts` (gate) | Routing: native vs cross-source vs error for each console statement | Covered with the routing tests; the cross-source rewrite per source is done by the backend (`crates/datatrip-core/src/fedsql.rs`, Rust side). |
| `src/sqlsplit.ts`, `src/ui/runGutter.ts` (gate; owned by the splitter work) | What "run statement at cursor / selection / run all" sends | Covered by `scripts/test-sqlsplit.mjs`, `test-grid-editor.mjs` and the splitter section of `test-sql-builders.mjs`. 0.7.0: compound bodies (BEGIN … END, MySQL `DELIMITER`) are one statement — golden corpus shared with Run SQL file (`scripts/fixtures/split-corpus.txt`), real-DB fixtures `ts-compound.jsonl` (schema-compare migrations split as Run all does). |
| `src/ui/consoleOps.ts`, `src/ui/console.ts` | The run path: split → parameters → confirmations (production / risky) → route → page or run; Explain; filter; reconnect | DOM / IPC glue; every decision it takes calls the gated modules above (`classifyStatement`, `riskOf`, `isReadOnlyStatement`, `txEffect`, `pagedSql`, `countSql`, `filterProblem`, `explainSteps`, `prepareParams`, `routeStatement`). |
| `src/ui/aiContext.ts`, `src/ui/aiCross.ts`, `src/ui/crossSource.ts` | Prompt text (CREATE TABLE descriptions, never run); cross-source check of AI SQL | Not executed; the one statement that runs (`sampleSql`) moved to `sqlTemplates.ts`. Tests: `test-ai-context.mjs`. |
| `src/ui/explainPlan.ts` | Plan parsing only (re-exports `explainSql.ts`) | — |
| `src/ui/settings.ts` | Defaults that decide what runs | Tested: confirmRisky on, autoReconnect only for reads, Explain ANALYZE off, AI samples off, AI blocked for production, page size 500, Count rows off. |
| `src/ui/grid.ts`, `src/ui/prodUi.ts` | Grid edits are sent as `RowEdit[]`; the backend builds the SQL (`apply_edits`); the confirmation shows `editStatements` | Display statements tested in `prodSafety.ts`. |

## Bugs found and fixed

| # | Where | Bug | Example | Fix |
|---|---|---|---|---|
| 1 | `params.ts` maskCode (SQL Server) | `]]` inside `[…]` ended the name early: a parameter inside the name was substituted, and a value containing `]` then closed the name — **injection** | `SELECT [a]]?b]` with value `x]; DROP TABLE t; --` | `]]` is an escape for SQL Server (not SQLite) |
| 2 | `params.ts` maskCode (SQL Server) | Block comments nest in T-SQL; the mask ended the comment at the first `*/` | `/* a /* b */ ? */` → value `*/ DROP TABLE t --` escaped the comment | nesting for SQL Server like PostgreSQL |
| 3 | `params.ts` maskCode (MySQL) | `--` without a following space is minus-minus in MySQL; the classifier read the rest of the line as a comment | `SELECT 5--1; DELETE FROM t` classified as a read | `--` is a comment only before space / control / end |
| 4 | `params.ts` maskCode (MySQL) | Executable comments `/*! … */`, `/*M! … */` run their body; they were masked as comments | `/*!50001 DROP TABLE t */` classified as a read | their body is code |
| 5 | `prodSafety.ts` classifier | Only the first statement of a text was classified | `SELECT 1; DELETE FROM t` → read | every `;`-separated statement; first write reported |
| 6 | classifier | SQL Server batches / blocks without `;` | `SELECT 1 DELETE FROM t`, `DECLARE @x int = 1 UPDATE t …`, `BEGIN UPDATE … END`, `PRINT 'x' DELETE …` → read | write words in control statements / SQL Server batches |
| 7 | classifier | `EXPLAIN ANALYSE` (British spelling), MySQL `DESCRIBE ANALYZE` / `DESC ANALYZE` run the statement | `EXPLAIN ANALYSE DELETE FROM t` → read | recognised |
| 8 | classifier | Writes in "read" heads | `SET GLOBAL …`, `SET PASSWORD`, `START REPLICA`, `RESET MASTER`, `PRAGMA user_version = 5`, `PRAGMA wal_checkpoint`, `{call p()}` → reads | classified as writes |
| 9 | classifier | SELECTs calling built-ins that write | `SELECT nextval('s')`, `setval`, `pg_terminate_backend`, `dblink('…','DELETE …')`, `query_to_xml('DELETE …')`, `NEXT VALUE FOR` → reads (paged, re-run on reconnect, no production confirmation) | classified as writes |
| 10 | classifier (Redis) | Writes missing from the list | `GEORADIUS … STORE`, `XREADGROUP`, `PUBLISH`, `CLIENT KILL`, `CLUSTER FAILOVER`, `MODULE LOAD`, `BF.ADD` / `TS.ADD` / `FT.CREATE` | added (module commands are writes unless a known read) |
| 11 | classifier (Kafka) | Unknown commands were reads | `reset offsets g` | everything but the read commands is a write |
| 12 | `estimateSql` | Ran `EXPLAIN <text>`: a second statement in the text would run; MySQL table names quoted with `''` only (backslash breaks the literal); `TRUNCATE TABLE x` had no estimate | `TRUNCATE TABLE \`t\\\`` | one statement only, `stringLiteral`, `nameParts` |
| 13 | `explainSql` / `runExplain` | ANALYZE ran outside a transaction unless the classifier said "write"; a failed ROLLBACK was swallowed; several statements reached EXPLAIN | `EXPLAIN SELECT 1; DELETE FROM t` (MySQL multi-statements) | every ANALYZE in BEGIN … ROLLBACK; rollback failure is an error; one statement only |
| 14 | `sqlutil.ts` paging | The wrapper used its own mask (no MySQL `#`, no PG dollar quotes / E-strings) and wrapped side-effect SELECTs (run again on every page / Count rows) | `SELECT nextval('s')` paged | dialect mask + never wrap what the classifier calls a write |
| 15 | filter bar (`console.ts` → `filterProblem`) | The typed WHERE / ORDER BY was run without any write confirmation, also with `;` | WHERE `1=1; DELETE FROM orders` | refused unless one read-only statement |
| 16 | `detectEditContext` | PostgreSQL: unquoted `Orders` resolved to the table `"Orders"` when both exist — edits to the wrong table | `SELECT * FROM Orders` with tables `orders` and `"Orders"` | unquoted names fold to lower case for PostgreSQL |
| 17 | extractors UPDATE | A row whose key value was missing / NULL got `WHERE id IS NULL` — could update other rows | key rows shorter than the selection | the row is left out with a comment |
| 18 | extractors INSERT / UPDATE | Binary values shortened for display (`0x…` + `…`) were written back as text | a 5 KB `bytea` | the row is left out with a comment |
| 19 | designer (MySQL) | `COMMENT 'C:\'` — the backslash escaped the closing quote | column comment ending in `\` | backslashes doubled for MySQL |
| 20 | designer (SQL Server) | `sp_rename N'dbo.t.c'` with dots / brackets in names could name another object | table `a.b` | `N'[dbo].[t].[c]'` |
| 21 | designer | Index / FK column lists left names with spaces / brackets / quotes unquoted (catalog-loaded indexes) | column `a b` in an index | known column names are quoted |
| 22 | designer (SQLite rebuild) | A column missing from the design (not marked deleted) was dropped by the rebuild | — | kept as is |
| 23 | SQL export (MySQL) | `'C:\'` broke the INSERT literal | value ending in `\` | backslashes doubled (**the Rust exporter `crates/datatrip-core/src/export.rs` `sql_string` needs the same change for byte parity**) |
| 24 | explain hint (SQL Server) | Missing-index DDL didn't escape `]` and kept `]]` from the plan XML | table `a]b` | bracket quoting, XML names un-bracketed properly |
| 25 | routine skeleton | Catalog argument text inside `/* … */` could end the comment | default `'*/ …'` | `*/` and `/*` defused |
| 26 | example query | A source / table name with a line break ended the `--` comment line | name `A\nDELETE …` | line breaks replaced |

Behaviour changes worth knowing: production confirmation now also asks for side-effect SELECTs and for unknown Kafka
commands; Explain ANALYZE of a SELECT also runs inside BEGIN … ROLLBACK; Copy as UPDATE leaves out rows with a NULL
key part (the old test expected `b IS NULL`).

## Tests

- `scripts/test-sql-safety.mjs` (27 tests): classifier corpus, dialect masking, parameter fuzz, estimates, explain,
  console decisions, Redis / Kafka, grid edit statements, settings defaults.
- `scripts/test-sql-builders.mjs` (26 tests): designer goldens per dialect + hostile names + randomised no-data-loss
  property, extractors, export, paging / count, filter bar, quoting, edit context, sessions, snippets, templates,
  routing, splitter / gutter branches.
- `scripts/lib/sqllex.mjs`: the independent reference tokenizer (PostgreSQL, MySQL / MariaDB, SQL Server, SQLite) the
  tests and the fixture emitter use.
- Also counted by the gate: `test-ops`, `test-extractors`, `test-data-tools`, `test-federation`, `test-grid-editor`,
  `test-inline-results`, `test-ai-context`, `test-sqlsplit`.

## Coverage gate

`scripts/coverage-ts.mjs` + `scripts/sql-coverage.json` (the module list and the test files — one place). No
dependencies: Node ≥ 22.18 strips TypeScript types by replacing them with spaces, so V8's byte offsets are offsets
into the `.ts` file (verified: V8 ranges sliced from the `.ts` source show the exact expressions). The script runs each
test file with `NODE_V8_COVERAGE`, merges the processes (an offset is covered when any process ran it) and requires,
per module:

- lines: every non-blank line; uncovered when any non-space character on it is in an unexecuted range;
- branches: every V8 block range (if / else arms, `?:` arms, right side of `&&` `||` `??`, switch cases, catch, loop
  bodies, code after an early return) plus every function body — the c8 / v8-to-istanbul semantics. V8 does not
  report the implicit "else" of an `if` without one; that path is only counted when code follows the `if`.

Both must be 100 %. Exclusions: `// coverage: <reason>` at the end of a line (or alone on the line above) excludes the
unexecuted ranges that start on that line; the reason is required, and an exclusion that excludes nothing fails the
gate. **There are currently no exclusions**: genuinely unreachable defensive branches were removed instead (casts where
TypeScript needed a value the code already guarantees).

Current numbers (all 100 %): prodSafety 568 lines / 432 branches, params 527 / 329, runSafety 45 / 34, explainSql
114 / 73, sqlutil 687 / 482, designerSql 573 / 443, extractors 388 / 254, exportFormat 117 / 112, sessionsData
235 / 130, snippets 173 / 81, sqlTemplates 189 / 148, federation 390 / 217, sqlsplit 675 / 444, runGutter 69 / 20.

## Fixtures for the real-database harness

`scripts/emit-sql-fixtures.mjs` writes `target/sql-fixtures/ts-<area>.jsonl` (areas: compound (0.7.0), designer,
extractors, params, paging, explain, estimates, sessions, snippets, templates, standard — 915 lines: postgres 190, mysql 195, mariadb 194,
mssql 171, sqlite 165) for postgres, mysql, mariadb, mssql and sqlite, in the
line contract `{id, dialect, fixture, setup?, sql, expect, verify?, unchanged?, rollback?}`. It is deterministic
(byte-identical output) and validates every line against the contract — plus that each statement is one statement with
nothing unterminated — before writing.

Assumptions for the harness: `setup`, `sql` and `verify` of one line run in order on one connection in auto-commit mode
(the explain lines open and roll back their own transaction, and the savepoint variants commit the user's transaction at
the end — the savepoint rollback alone must have undone the statement); `verify` compares cells as text (numbers
stringified, NULL → null; dates are cast to `YYYY-MM-DD` by the query); `{"error": s}` matches when `s` is a substring
of the server's message; unqualified names resolve in the test case's namespace (PostgreSQL `search_path`, MySQL /
SQL Server database). `ts-standard.jsonl` lines (`"fixture": "standard"`) run against the tables and rows of
`docs/sql-fixture-schema.json`, which the emitter reads, so their expectations follow the seed rows (every table,
hostile names included: open + page + count, AI sample, EXPLAIN ANALYZE of DELETE / UPDATE in auto-commit and inside a
committed user transaction with `"unchanged": "*"`, estimates, Copy as UPDATE by the full key, Copy as WHERE → DELETE).
The other files use `"fixture": "none"` and create their own tables (`dt_ts_* <dialect>`, dropped first in `setup`;
PostgreSQL AI sample: a temporary table reached as `"pg_temp"`). Server versions assumed for version-dependent SQL:
MySQL 8.0.18+ (EXPLAIN ANALYZE, written as multi-table UPDATE / DELETE, the forms it supports), MariaDB (no EXPLAIN
ANALYZE), SQL Server 2016+ (`DROP TABLE IF EXISTS`).

What the lines check: designer CREATE / ALTER / SQLite rebuild (catalog via information_schema / `pragma_table_info`,
rows preserved, MySQL comment with a backslash), Copy as INSERT / UPDATE / WHERE / IN on hostile values (exact table
contents afterwards), 48 parameter lines per dialect (41 hostile text values round-tripping byte-exact, 5 numbers incl.
negative ones after `-`, a date + NULL, tokens inside a string left alone),
paging (`LIMIT n+1` counts at several offsets) and Count rows, EXPLAIN and EXPLAIN ANALYZE of DML (plain, and inside the
user's manual transaction) with `"unchanged": "*"`, estimate queries, session list / lock-wait / cancel / kill queries,
every built-in snippet expanded, and the statements the UI runs by itself (open table, AI sample, `search_path`, filter).

Not emitted: the cross-source rewrite — TypeScript only routes a statement (native / cross-source / error); the per-source
SQL is built by the backend (`fedsql.rs`) and belongs to the Rust fixtures.
