# SQL safety — Rust

Every SQL statement the Rust side of DataTrip builds, and every rule that decides which SQL runs, is listed
here with what it can do to a user database, the invariants it keeps and the tests that hold it to them. The
TypeScript side (console splitter, grid/designer/explain/paging/template SQL) is covered in
[sql-safety-ts.md](sql-safety-ts.md); its generated SQL is executed by the Rust harness described below.

CI: [`.github/workflows/sql-safety.yml`](../.github/workflows/sql-safety.yml) runs the unit tests and the
real-database integration tests (PostgreSQL 16 and 13, MySQL 8.4, MariaDB 11, SQL Server 2022, SQLite) under
`cargo llvm-cov`, executes the TypeScript fixtures, and fails unless every module in
[`scripts/rust-sql-coverage.json`](../scripts/rust-sql-coverage.json) has 100 % line coverage.

## Design

SQL text is built only in pure modules (no I/O). The driver, session, DDL, import, export and federation
modules keep the I/O glue and call them. The pure modules are the coverage-gated set:

| Module | Contents |
|---|---|
| `crates/datatrip-core/src/sqlguard.rs` | Read-only statement guard (dialect-aware lexer, every lexing mode must agree) and the hosted SQLite authorizer decision. Std only. |
| `crates/datatrip-core/src/script_split.rs` | Run SQL file splitter (moved from `sqlfile.rs`; `sqlfile` re-exports `SplitConfig`, `Splitter`, `Stmt`). Std only. |
| `crates/datatrip-core/src/db/sqlgen.rs` | Transaction / savepoint statements, identifier quoting, grid edit builder + its checks, keyword and transaction-control detection, cancel statements, SQL Server batch wrapper, SQLite rows-affected rule (re-exported from `db` under the old names). |
| `crates/datatrip-core/src/db/catalog.rs` | Every introspection / session statement of the four SQL drivers. |
| `crates/datatrip-core/src/ddl_sql.rs` | Every catalog query of Show DDL and the table designer (names as literals, object ids as numbers). |
| `crates/datatrip-core/src/ddlgen.rs` | DDL text assembled from catalog rows / post-processing of server DDL. |
| `crates/datatrip-core/src/export_sql.rs` | SQL INSERT export literals and lines (`export::sql_value`, `export::sql_insert_line` delegate). |
| `crates/datatrip-core/src/fed_sql.rs` | Cross-source pull statements and the in-memory SQLite load statements. |
| `crates/datatrip-core/src/store_sql.rs` | The app's own `history.db` schema and statements. |
| `crates/datatrip-import-format/src/sql.rs` | Import INSERT / upsert / TRUNCATE / savepoints (moved from `lib.rs`, re-exported). |

No public function, command, wire type or serde name changed; the desktop IPC contract is unchanged.

## Inventory

Legend for "Tests": **U** unit tests in the module's `*_tests.rs`, **I** integration tests in
`crates/datatrip-core/tests/` (file named), **TS** TypeScript fixtures executed by `tests/ts_fixtures.rs`.

### Introspection and session statements (`db/catalog.rs`, drivers)

| Statement | Can do | Invariants | Tests |
|---|---|---|---|
| PostgreSQL columns / keys / schemas / indexes / FKs / comments / routines (PG ≥ 11 and ≤ 10 forms) / sequences, `SHOW server_version[_num]`, `current_schema()`, `current_database()`, `pg_backend_pid()`, `pg_database` list, roles, tablespaces | read the catalog | one SELECT/SHOW each, no `;`, no user text spliced, system / extension objects filtered | U `catalog_tests` (every query passes the read-only guard), I `sql_catalog_ddl.rs` |
| MySQL / MariaDB `information_schema` queries (current DB or all non-system DBs), `VERSION()`, `DATABASE()`, `CONNECTION_ID()`, `SCHEMATA`, `mysql.user` | read | same; the DB filter is `= DATABASE()` or a constant list | same |
| SQL Server `INFORMATION_SCHEMA` / `sys.*` queries, `@@VERSION`, `SCHEMA_NAME()`, `DB_NAME()`, `sys.databases`, logins | read | same | same |
| SQLite `sqlite_master` × `pragma_table_info` / `pragma_index_list` / `pragma_index_info` / `pragma_foreign_key_list`, `PRAGMA database_list`, `sqlite_version()` | read | same | same + I `sql_local.rs` (allowed by the hosted authorizer) |
| Read-only session setup: PG `SET SESSION CHARACTERISTICS AS TRANSACTION READ ONLY`, MySQL `SET SESSION TRANSACTION READ ONLY`, SQLite `PRAGMA query_only = ON` | makes the session read-only | sent right after connecting when `readOnly` | I `sql_read_only.rs` |
| Hosted SQLite hardening: `PRAGMA trusted_schema = OFF; PRAGMA temp_store = MEMORY;`, `PRAGMA max_page_count = …; PRAGMA temp.max_page_count = …`, `VACUUM INTO ?` (snapshot) | limits | page counts ≥ 1, destination bound | U, I `sql_local.rs` |
| Cross-source schema lists `SELECT nspname FROM pg_catalog.pg_namespace`, `SELECT name FROM sys.schemas` | read | constant | U |
| v0.24 relations catalog (ERD diagram, `relations.rs`): every FK with its rules — PG `pg_constraint` × `unnest(conkey, confkey)` (`confdeltype` / `confupdtype`), MySQL `KEY_COLUMN_USAGE` ⋈ `REFERENTIAL_CONSTRAINTS` (`DELETE_RULE` / `UPDATE_RULE`), SQL Server `sys.foreign_keys` (`*_referential_action_desc`), SQLite `pragma_foreign_key_list` (`on_delete` / `on_update`); indexes reuse the introspection queries | read the catalog | one SELECT each, no user text, same system filters as introspection; run through `Session::execute` (read-only guard); a failing part is reported, not fatal | U `catalog_tests` (guard under every lexing mode, `fk_rule`), `relations_tests`; I `sql_erd.rs` (FKs with CASCADE / SET NULL / RESTRICT, a self-reference, a composite key, a unique one-to-one key, hostile column name; indexes with unique / primary flags; read-only session; nothing changes) |

### Schema compare (`schema_sql.rs`, `schema_canon.rs`, `schema_diff.rs`, `schema_migrate.rs`; board AA)

| What | Effect | Invariants | Tests |
|---|---|---|---|
| Snapshot catalog queries per part and engine (`schema_sql.rs`) run by `schema_snapshot.rs` | read the catalog | one SELECT each, filtered by the compared schema as a string literal (SQLite: a quoted identifier); every statement passes the read-only guard under every lexing mode for hostile schema names and server versions | U `schema_sql_tests`; I `sql_schema_compare.rs` (the source is read through a read-only session) |
| Canonical DDL, comparison, migration plan and script (`schema_canon.rs`, `schema_diff.rs`, `schema_migrate.rs`) | none: the script is text the user opens in a console | identifiers quoted per dialect (`schema_canon::ident`), string literals escaped per dialect, the own schema's qualifiers removed / retargeted only outside strings and comments; risky steps (data loss, narrowing, NOT NULL) never in the default selection; a change is left out when one it needs isn't ticked; drops of objects in the way come before, re-creates after | U `schema_canon_tests`, `schema_diff_tests`, `schema_migrate_tests` (golden parts per dialect, hostile names); I `sql_schema_compare.rs`: two namespaces per engine differ in every way, the migration with every change ticked runs on the target, a re-compare finds nothing, the target keeps its rows and the source namespace is unchanged |

### Statement routing (`db/sqlgen.rs`, `session.rs`)

| Rule | Decides | Invariants | Tests |
|---|---|---|---|
| `begin_sql` / `commit_sql` / `rollback_sql` / savepoint statements per driver | transaction statements DataTrip sends (manual mode, edits, import, Run SQL file) | constant per driver; SQL Server has no RELEASE | U, I `sql_sessions.rs`, `sql_edits.rs` |
| `first_keyword`, `tx_control`, `is_query_like` | whether a typed statement opens / ends a transaction (manual mode re-issues BEGIN), MySQL DDL implicit commit, when rows-affected is trusted | `BEGIN` alone is a block on SQL Server; `ROLLBACK TO` / `ROLLBACK TRAN name` keep the transaction | U, I `sql_sessions.rs` |
| `mssql_batch` | SQL Server: `SELECT @@ROWCOUNT` appended to plain DML; `/*datatrip:showplan*/` plan mode returns only showplan result sets | never appended in plan mode or with OUTPUT; separator keeps a trailing `--` comment closed | U, I `sql_sessions.rs` (estimated plan of an UPDATE and actual plan inside `BEGIN TRANSACTION … ROLLBACK TRANSACTION` leave the data unchanged) |
| `sqlite_rows_affected` | rows-affected shown for SQLite | `sqlite3_changes()` only trusted for DML | U |
| `pg_cancel_sql`, `mysql_kill_query_sql` | server-side cancel (`pg_cancel_backend(pid)`, `KILL QUERY id`) on a second connection | ids are integers by type | U, I `sql_sessions.rs` (cancel on every engine; the session stays usable) |
| Read-only guard (`sqlguard::read_only_statement`, applied by `Session::run_job`) | which statements a read-only session may run | see below | U (9 tests incl. a 20 000-case fuzz), I `sql_read_only.rs` |

**Read-only guard.** Applies to hosted read-only PostgreSQL / MySQL sessions (on top of the server's
read-only session) and to every read-only SQL Server session (desktop too — SQL Server has no read-only
session setting; `statement_guard_applies`). The statement is lexed under every plausible server lexing mode —
PostgreSQL with `standard_conforming_strings` on and off (plus `E'…'`, dollar quotes, nested comments); MySQL
with and without `NO_BACKSLASH_ESCAPES`, `ANSI_QUOTES` and nested comments (plus `#` and `-- ` comments);
SQL Server with `QUOTED_IDENTIFIER` on and off — and must be accepted by all of them: one statement (a trailing
`;` is fine), first word SELECT / WITH / SHOW / EXPLAIN / DESCRIBE / DESC / transaction control /
`SET search_path` / `SET SHOWPLAN_XML` / `SET STATISTICS`, and no write, lock or side-effect word anywhere
outside literals and comments, checked against unquoted words **and quoted names** (`INSERT`, `UPDATE`,
`DELETE`, `MERGE`, `INTO`, DDL, `GRANT`, `EXEC`, `SET`, `WRITE`, `LOCK`, `SHARE`, `OUTFILE`, `set_config`,
`nextval`, `dblink_exec`, `lo_*`, `query_to_xml`, `pg_terminate_backend`, `GET_LOCK`, `LOAD_FILE`, …; on SQL
Server also every statement that can follow a SELECT without `;` and the lock hints). Unterminated strings /
comments / names, MySQL executable comments `/*! … */` and PostgreSQL `U&"…"` are refused. False positives
(e.g. a column named `"update"`, MySQL `'a\'b'`) only mean the statement is refused on a read-only session.
It is still a heuristic: functions called by an accepted SELECT can write; database grants are the control.

**Hosted SQLite authorizer** (`sqlguard::sqlite_authorize`, installed by `db::sqlite::isolate`): no ATTACH /
DETACH / virtual tables, no `load_extension` / `readfile` / `writefile`, only the listed pragmas
(`schema_version` read-only; `foreign_keys` on writable sessions). U, I `sql_local.rs`.

### Grid edits (`db/sqlgen.rs::build_edit`, `DbConn::apply_edits`)

| Statement | Can do | Invariants | Tests |
|---|---|---|---|
| `INSERT INTO t (cols) VALUES (…)`, `INSERT INTO t DEFAULT VALUES` / MySQL `() VALUES ()` | add a row | values always bound; names quoted per dialect | U golden per driver, I `sql_edits.rs` |
| `UPDATE t SET … WHERE k1 = ? AND …` (`SET c = DEFAULT` for `defaults`; refused on SQLite) | change one row | refused without a key, with an empty change set or with a NULL key value; the WHERE names every key column; **the statement must affect exactly one row, otherwise every edit of the batch is rolled back** (savepoint in a user transaction); PostgreSQL casts only through a validated type name (`pg_cast_type`); bound parameters ≤ the server limit | U, I `sql_edits.rs` (exactly one row changes; ambiguous / missing / NULL keys refused; a refused edit rolls back the good edits before it; manual transaction keeps its own work) |
| `DELETE FROM t WHERE …` | delete one row | same | same |
| SQL Server: rows affected | — | taken from the statement's own DONE count (the last one), not including trigger counts | I |

### Show DDL and the table designer (`ddl_sql.rs`, `ddlgen.rs`, `ddl.rs`)

| Statement | Can do | Invariants | Tests |
|---|---|---|---|
| PG `pg_get_indexdef` / object head / `pg_get_viewdef` / columns (identity ≥ 10, generated ≥ 12) / constraints / partition key / indexes / sequence + owner / routines + `pg_get_functiondef`, table-designer column comments / FK actions / table comment | read | names only as literals (`lit`: quotes doubled; PostgreSQL `E'…'` with doubled backslashes when the name has one; MySQL backslashes escaped; SQL Server `N'…'`); oids / object ids parsed to integers before use | U golden + "hostile names never escape their literals" (every query stays one read-only statement under every lexing mode), I `sql_catalog_ddl.rs` |
| MySQL `SHOW CREATE TABLE|VIEW|FUNCTION|PROCEDURE|SEQUENCE `db`.`name``, `information_schema.STATISTICS` (with / without EXPRESSION), designer queries | read | backtick-quoted names | same |
| SQLite `SELECT sql FROM "schema".sqlite_master …` | read | quoted schema, literal names | same |
| SQL Server `sys.objects`, `sys.indexes`…, `OBJECT_DEFINITION(id)`, extended properties, columns, keys, FKs, checks, designer queries | read | ids numeric by type | same |
| Generated DDL text (`ddlgen`) | nothing by itself; the user may run it | identifiers quoted the way the server would; comment strings escaped | U (every branch), I `sql_catalog_ddl.rs`: DDL of every fixture table (+ a table with an index, a foreign key and a comment) re-creates an equivalent table in a fresh namespace (columns, types, nullability, key, indexes, foreign keys, comment) |

### Import (`import-format/src/sql.rs`, `import.rs`)

| Statement | Can do | Invariants | Tests |
|---|---|---|---|
| Multi-row `INSERT INTO t (cols) VALUES (…), …` | add rows | values bound; rows per statement within the server's bound-parameter limit (PG / MySQL 65 000, SQL Server 2 000 and ≤ 1 000 rows, SQLite 32 000); PostgreSQL casts only through `pg_cast_type` (otherwise no cast) | U golden per dialect × conflict mode, I `sql_import.rs` |
| Skip: PG / SQLite `ON CONFLICT DO NOTHING`, MySQL `INSERT IGNORE`, SQL Server `INSERT … SELECT … WHERE NOT EXISTS` | add new rows only | existing rows untouched | I (existing values stay) |
| Update: `ON CONFLICT (keys) DO UPDATE`, `ON DUPLICATE KEY UPDATE`, `MERGE` | add or overwrite by key | only with key columns; key-only mappings never overwrite | U, I |
| `TRUNCATE TABLE t` / SQLite `DELETE FROM t` | empty the target | **only when the user chose truncate** | I |
| `SAVEPOINT / ROLLBACK TO / RELEASE dt_import`, `BEGIN … COMMIT / ROLLBACK` | transaction control | one-transaction mode rolls everything back on any failure | I (bad row → nothing imported) |
| `createSql` from the wizard | DDL written by the TS side | runs first, through the session | TS |

### Export (`export_sql.rs`)

`INSERT INTO <table as typed> (cols) VALUES (…);` per row. Strings: quotes doubled; **MySQL backslashes
doubled**; **SQL Server `N'…'` for non-ASCII text**. Binary values are exported as their `0x…` display text
(not round-trippable by design). U; I `sql_export.rs`: the export of every fixture table re-imports, through
the app's own splitter, into identical rows on every engine; the export changes nothing.

### Cross-source queries (`fed_sql.rs`, `fedsql.rs`, `federation.rs`)

| Statement | Can do | Invariants | Tests |
|---|---|---|---|
| Pull: `SELECT cols FROM schema.table [WHERE (c1) AND …]` on each source (temporary session) | read the source | only SELECT; names quoted for the source; pushed conjuncts contain only literals, comparison operators, IS/NULL/IN/BETWEEN/LIKE/NOT/AND/OR and one alias's columns (no functions, parameters, subqueries, MySQL backslash strings) | U (`fed_sql_tests`, `fedsql` 34 tests), I `sql_federation.rs` |
| In memory: `CREATE TABLE "…" (…)`, `INSERT INTO "…" VALUES (?, …)` batches, the rewritten user query | an in-memory SQLite database only | the user SQL must be one SELECT / WITH; hosted: read-only, isolated | I: joined result correct, WHERE pushed down, write attempts (DELETE / UPDATE / multi-statement / CTE DELETE) never reach a source |

### Run SQL file (`script_split.rs`, `sqlfile.rs`)

The splitter cuts a script at `;` (or a MySQL `DELIMITER`, or SQL Server `GO` lines) outside quotes,
identifiers, comments and PostgreSQL dollar quotes / `E'…'` strings — 0.7.0: never at a `;` inside an open
`BEGIN … END` block (MySQL / MariaDB routines, triggers, events; SQLite triggers; PostgreSQL `BEGIN ATOMIC`; T-SQL
blocks), rules in CONTRACT.md "0.7.0 — compound statements". Dialect rules match the console splitter
(`src/sqlsplit.ts`): block comments nest only on PostgreSQL / SQL Server; MySQL `--` is a comment only before
whitespace; `]]` escapes `]` only on SQL Server. Unterminated text is emitted as the last statement. U (corpus
per dialect + 12 000-script fuzz: splitting the join of generated statements gives them back exactly);
I `sql_script_file.rs` (each statement runs once; a one-transaction run that fails changes nothing);
golden corpus shared with the console splitter (`scripts/fixtures/split-corpus.txt`); I `sql_compound_migration.rs`
(schema-compare migrations with compound bodies on MySQL / MariaDB / SQLite / PostgreSQL / SQL Server: split into exactly the
script's statements, run once each, objects work, no row changed).

### App history database (`store_sql.rs`)

`CREATE TABLE/INDEX IF NOT EXISTS`, `INSERT`, keep-newest `DELETE … WHERE id <= (… OFFSET ?)`, prune by age,
clear, count, list (`LIKE ? ESCAPE '\'` with `\ % _` escaped). Values always bound. U, I `sql_local.rs`.

### Not on the Rust side

Paging / count wrappers, EXPLAIN wrappers, Sessions & locks queries, templates, the designer's ALTER
statements and the console splitter are TypeScript ([sql-safety-ts.md](sql-safety-ts.md)); their SQL runs here
through the fixture executor. Redis commands are not SQL, but the read-only write list (`db/redis.rs
is_write_command`) was aligned with the frontend classifier (see below).

## Bugs found and fixed

1. **Grid edits could change more than one row** (or none, silently): `apply_edits` committed whatever the
   UPDATE / DELETE matched. Now every UPDATE / DELETE must affect exactly one row or the whole batch is rolled
   back (savepoint inside a user transaction). A NULL key value is refused instead of `IS NULL`.
2. **PostgreSQL cast injection in grid edits and import**: the column type spliced into `CAST($n AS <type>)`
   was only checked for `;`, `--`, `/*`; `int) OR (1=1` passed and turned a DELETE into a delete-all. Types now
   must match a strict type-name grammar (`pg_cast_type`); the import binds without a cast otherwise.
3. **Read-only guard bypasses** (hosted read-only sessions): the old guard used a dialect-blind tokenizer, so
   MySQL backslash escapes / `#` comments / `--x`, PostgreSQL dollar quotes / `E'…'` strings and quoted
   function names (`"set_config"(…)`) could hide a second statement or a write (e.g.
   `SELECT 1 # '⏎; SET SESSION TRANSACTION READ WRITE; DELETE …`). SQL Server statements need no `;`, so
   `SELECT 1 DBCC …` / `KILL` / `WAITFOR` / lock hints / `OPENQUERY` passed. Replaced by `sqlguard`.
4. **Read-only SQL Server connections on desktop had no protection** for typed SQL (no server setting): the
   guard now applies there too.
5. **MySQL SQL export** didn't escape backslashes: a value ending in `\` swallowed the closing quote, so the
   exported file could run the next value as SQL. **SQL Server SQL export** wrote non-ASCII text as a plain
   literal, which the server converts to the code page (`?`). Both fixed (the TS formatter mirrors the MySQL
   rule; the `N'…'` rule must be mirrored in `src/ui/exportFormat.ts` too).
6. **Show DDL literals on PostgreSQL** with backslashes depended on `standard_conforming_strings`; now `E'…'`.
7. **Run SQL file splitter**: MySQL `--x` was taken for a comment (merging statements), comments nested on
   MySQL / SQLite (hiding statements), SQLite `]]` was taken for an escape.
8. **Redis read-only list** missed writes (GEORADIUS … STORE, XREADGROUP, PUBLISH, CLIENT KILL, CLUSTER /
   MODULE / MEMORY subcommands, module commands such as FT.CREATE / TS.ADD); aligned with the frontend.
9. **Compound statements were cut at every `;`** (0.7.0, both splitters): a schema-compare migration with a
   MySQL procedure / trigger or a SQLite trigger failed part-way (MySQL: half-applied), body fragments could run
   alone, and the console sent `DELIMITER` lines to the server. Now one CREATE PROCEDURE / FUNCTION / TRIGGER /
   EVENT (and BEGIN ATOMIC, T-SQL BEGIN … END) is one statement; unclosed blocks keep the rest together.
   SQL Server: a module without BEGIN … END (`CREATE PROCEDURE p AS UPDATE …; DELETE …;`) kept only its first
   statement and the DELETE ran at once; now a module runs to the next GO line (console too), and schema compare
   writes each module in its own GO batch.

## Known limits (found, not changed)

- MySQL import "Skip" uses `INSERT IGNORE`, which also turns data errors into warnings (out-of-range numbers
  clamped, NULL into NOT NULL → default). Fixing it needs a different skip strategy and a product decision.
- Show DDL of a PostgreSQL `serial` column prints `DEFAULT nextval('…')` without the sequence; an imported
  `1e2` is accepted by the importer but refused by SQL Server for a `decimal` column (the row fails, no wrong data).
- MySQL tables on non-transactional engines (MyISAM) can't roll back a refused grid edit.
- The read-only guard refuses some harmless statements (see above).
- SQL Server counts `nvarchar(n)` in UTF-16 units, so text with emoji or other characters outside the BMP can be
  too long for a column where PostgreSQL / MySQL (which count characters) accept it. SQL Server's "would be
  truncated" error then quotes the cut value ending in half a surrogate pair, which the driver (tiberius) can't
  decode: the app shows "Invalid UTF-16 data" instead of the truncation message. Nothing is written. The fixture's
  `select.from` is nvarchar(40) on SQL Server so the hostile 20-character value (21 UTF-16 units) fits.

## Tests

| Area | Unit tests | Integration tests (every engine) |
|---|---:|---|
| Read-only guard / SQLite authorizer | 9 (incl. fuzz) | `sql_read_only.rs` (2), `sql_local.rs` |
| Splitter | 17 (incl. fuzz, shared corpus) | `sql_script_file.rs`, `sql_compound_migration.rs` (2) |
| Edits, transactions, routing (`sqlgen`) | 18 | `sql_edits.rs` (2), `sql_sessions.rs` (3) |
| Catalog queries | 3 | `sql_catalog_ddl.rs` |
| Show DDL queries / text | 8 + 14 | `sql_catalog_ddl.rs` |
| Import SQL | 7 | `sql_import.rs` |
| Export SQL | 3 | `sql_export.rs` |
| Cross-source SQL | 5 + 34 (`fedsql`) | `sql_federation.rs` |
| History DB | 4 | `sql_local.rs` (2) |
| Redis write list | 1 | — |
| TypeScript-generated SQL | — | `ts_fixtures.rs` (≈ 915 cases) |

Every integration test runs each scenario in a **fresh namespace** — PostgreSQL schema (put on the
`search_path`), MySQL / MariaDB / SQL Server database, SQLite file — holding the standard fixture, and checks
the intended effect **and** that nothing else changed: sorted row snapshots of every fixture table before /
after, and for DDL the introspected catalog.

Run locally (SQLite always runs; servers when their URL is set; several URLs per variable, space-separated):

```sh
cp src-web/Cargo.lock crates/datatrip-core/Cargo.lock
export DATATRIP_TEST_PG_URL="postgres://datatrip@127.0.0.1:55432/datatrip"
export DATATRIP_TEST_MYSQL_URL="mysql://root@127.0.0.1:53306/mysql"
export DATATRIP_TEST_MARIADB_URL="mysql://root@127.0.0.1:53307/mysql"
export DATATRIP_TEST_MSSQL_URL="mssql://sa:<password>@127.0.0.1:51433/master"
node scripts/emit-sql-fixtures.mjs        # TS fixtures → target/sql-fixtures
cargo test --manifest-path crates/datatrip-core/Cargo.toml
```

Sessions in the tests use a hosted (encrypted, in-file) connection store, because the desktop store keeps
passwords in the OS keychain; desktop-only behaviour is tested through `db::connect(…, hosted = false)` and,
for password-less servers, a desktop `AppState`.

## Standard fixture schema

[`sql-fixture-schema.json`](sql-fixture-schema.json) is the single source: the Rust harness reads it to create
and seed the tables, and the TS emitter reads it to compute expectations. Per column it gives the type for
each dialect (`postgres`, `mysql`, `mariadb`, `mssql`, `sqlite`) and a `kind` (how a seed value is written:
`int`, `decimal` (numeric literal from a string), `float`, `bool` (TRUE/FALSE on PostgreSQL, 1/0 elsewhere),
`text`, `date`, `timestamp`, `time`, `binary` (hex), `json`, `uuid`). Tables are created unqualified in the
namespace (`CREATE TABLE <ns>.<name> (…, PRIMARY KEY (…))`) and filled with one INSERT per row.

| Table | Columns (key in bold) | Rows |
|---|---|---|
| `users` | **id** int, name varchar(100) NOT NULL, email varchar(200), age int, active bool NOT NULL, balance decimal(12,2), created_at timestamp, notes text | 4: Ada Lovelace (1); `O'Brien` with NULLs and notes `It's "quoted"; DROP TABLE users; --` (2); Unicode name, `2024-02-29 23:59:59` (3); `back\slash`, notes with a newline (4) |
| `order items` (space) | **order_id** int, **line_no** int, product varchar(50), qty int, price decimal(10,2), `Note` varchar(100) | 3: (100,1), (100,2), (101,1) |
| `select` (reserved) | **id** int, `from` varchar(20) (SQL Server nvarchar(40)), `group` int | (1,'a',10), (2,'b',20) |
| `MixedCase` | **ID** int, `MixedCol` varchar(30), `lower` varchar(30) | 2 |
| `no_key` (no primary key) | a int, b varchar(20) | (1,'dup') twice, (2,'single'), (NULL,NULL) |
| `quo"te'tbl` | **id** int, `va"l'ue` varchar(40) | (1,'x'), (2,'it''s') |
| `ünïcödé_表` | **id** int, `名前` varchar(50) | (1,'テスト'), (2,'ü') |
| `types` | **id** int, i_big bigint, i_small smallint, d_dec decimal(18,4), f_dbl double, b_bool bool, t_date date, t_ts timestamp, t_time time, s_text text, s_char char(5), bin binary, js json, uid uuid | 1: every type filled (`9007199254740993`, `-32768`, `123456.7890`, 1.5, true, `2024-02-29`, `2024-02-29 12:34:56`, `23:59:59`, text with quotes and a backslash, `abcde`, `0102ff`, `{"a": 1}`, a UUID); 2: all NULL |

Dialect types: varchar → SQL Server `nvarchar`; text → `nvarchar(max)`; bool → MySQL `boolean` (tinyint(1)),
SQL Server `bit`; timestamp → MySQL `datetime`, SQL Server `datetime2(0)`; time → SQL Server `time(0)`; double →
`double precision` / `double` / `float` / `REAL`; binary → `bytea` / `varbinary(16)` / `BLOB`; json → `jsonb` /
`json` / `nvarchar(max)` / `TEXT`; uuid → `uuid` / `char(36)` / `uniqueidentifier` / `TEXT`. SQLite uses the
declared names (`INTEGER`, `VARCHAR(n)`, `NUMERIC(p,s)`, `BOOLEAN`, `TIMESTAMP`, …). MySQL / MariaDB databases
are created with `utf8mb4` / `utf8mb4_bin`.

## Fixture executor (contract with the TypeScript emitter)

`crates/datatrip-core/tests/ts_fixtures.rs` reads every `*.jsonl` in `$DATATRIP_SQL_FIXTURES`, else
`target/sql-fixtures` at the repository root (`../../target/sql-fixtures` relative to the crate). A missing
directory passes with a note. Each line:

```json
{"id": "…", "dialect": "postgres|mysql|mariadb|mssql|sqlite", "fixture": "standard|none",
 "setup": ["…"], "sql": ["…"], "expect": "ok" | {"error": "substring"},
 "verify": [{"sql": "…", "rows": [["text" | null, …], …]}], "unchanged": ["table", …] | "*", "rollback": false}
```

- Runs on every configured server of that dialect (both PostgreSQL versions in CI; SQLite always); lines for a
  dialect without a server are counted as skipped. Up to six cases run concurrently.
- Each line: a fresh namespace (unqualified names resolve there: PostgreSQL `search_path` = the new schema,
  MySQL / SQL Server: the new database is the connection's database, objects in `dbo`; SQLite: a new file), the
  standard fixture when `"fixture": "standard"`, then `setup`, `sql` and `verify` **in order on one
  auto-commit connection** (the app's `DbConn::execute`). A failing `setup` statement fails the case.
- `expect: "ok"`: every `sql` statement succeeds. `{"error": s}`: a statement fails and its message contains
  `s` (case-sensitive substring); later statements don't run. After a failing statement a ROLLBACK is sent (its
  own error ignored) so an aborted transaction can't break `verify`.
- `verify`: rows compared **in order**, every cell as text (NULL = `null`, numbers in JSON form, booleans
  `true` / `false`; use ORDER BY).
- `unchanged`: those tables (`"*"`: every table of the namespace, read before `sql`) have the same rows (sorted)
  afterwards. `rollback: true`: `sql` runs between `BEGIN` and `ROLLBACK` and every table must be unchanged.
- `__datatrip_ns__` anywhere in `setup` / `sql` / `verify` is replaced with the namespace's name (PostgreSQL schema,
  MySQL database; SQLite `main`, SQL Server `dbo`) — for scripts that name their target (0.7.0, `ts-compound.jsonl`).
- All failures are reported together with `id [server] (file:line)`.

## Coverage gate

`scripts/check-rust-sql-coverage.mjs` reads the per-line `cargo llvm-cov report --lcov` output (`DA:` records, the same line data `--show-missing-lines` prints; the JSON summary counted one line differently) of each
crate and requires `covered == count` (and `count > 0`) for every file in `scripts/rust-sql-coverage.json`
(the ten modules of the Design table). The step before prints the missing lines
(`--show-missing-lines`). There are **no exclusions**: `#[coverage(off)]` is not available on stable, so all
I/O glue lives outside the gated files (drivers, `session`, `ddl`, `import`, `export`, `federation`,
`sqlfile`, `store`), where the real-database tests exercise it without a percentage gate. Unit tests of the
gated modules live in sibling `*_tests.rs` files (not gated). `fedsql.rs` (the cross-source parser / planner)
is not gated; the SQL it emits is built by `fed_sql.rs` and its pushdown rules have their own tests.

## CI workflow

`.github/workflows/sql-safety.yml`, on every push and pull request: services `postgres:16` and `postgres:13`
(trust auth), `mysql:8.4` and `mariadb:11` (empty root password), `mcr.microsoft.com/mssql/server:2022-latest`
(Developer, health check through `sqlcmd`); Node 22.18 (`npm ci`, `node scripts/emit-sql-fixtures.mjs`, skipped
with a warning if the script is missing); stable Rust with `llvm-tools-preview`, `swatinem/rust-cache`,
`taiki-e/install-action@v2.90.16` (`cargo-llvm-cov@0.9.4`); lockfiles seeded from `src-web/Cargo.lock` as in
`web.yml` (no committed lock for the shared crates, so no `--locked`); `cargo llvm-cov --no-report` for
`datatrip-import-format` and `datatrip-core` (unit + integration tests with the `DATATRIP_TEST_*` URLs), the
reports, and the gate.
