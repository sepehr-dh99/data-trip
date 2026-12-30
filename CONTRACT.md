# DataTrip — architecture & IPC contract

DataTrip is an original, clean-room, cross-platform database IDE: Tauri 2 (Rust backend) + Vite/TypeScript
frontend with no UI framework, CodeMirror 6 for the SQL editor. Nothing here is derived from any other
product's code or assets. Do NOT copy names, icons, or text from other products.

**Nothing can be compiled in the authoring environment** (no crates.io / npm access). CI on GitHub Actions
is the first compiler. Therefore: use only well-known, stable APIs you are certain of; prefer simple code
over clever code; no macros/APIs you are unsure exist in the pinned major versions.

## Layout

The paths below describe the original desktop layout. Shared Rust modules now live in
`crates/datatrip-core/src/` and the import parser in `crates/datatrip-import-format/src/`.
Tauri IPC remains in `src-tauri/src/`; the headless adapter is `src-web/src/`. See [WEB.md](WEB.md)
for launch, configuration, deployment and validation. The existing IPC wire contract still applies.

```
package.json  index.html  vite.config.ts  tsconfig.json
src/                    frontend (vanilla TS)
  main.ts               bootstraps app
  types.ts              IPC types (mirror of src-tauri/src/model.rs)   <- CONTRACT, do not change shapes
  api.ts                typed invoke() wrappers                        <- CONTRACT
  sqlsplit.ts           statement splitter (quotes, comments, $$ bodies)
  ui/*.ts               components
  styles/glass.css      liquid-glass design system
src-tauri/
  Cargo.toml  build.rs  tauri.conf.json  capabilities/default.json  icons/
  src/main.rs           calls datatrip_lib::run()
  src/lib.rs            builder, plugins, state, invoke_handler
  src/model.rs          IPC types                                      <- CONTRACT
  src/error.rs          AppError
  src/commands.rs       #[tauri::command] fns (names/args below)       <- CONTRACT
  src/store.rs          connection configs (JSON in app config dir) + passwords (keyring) + history (SQLite in app data dir)
  src/session.rs        open sessions registry, cancel, tx mode
  src/db/mod.rs         `DbConn` enum over drivers + shared helpers (quoting, value conversion)
  src/db/{postgres,mysql,sqlite,mssql}.rs
  src/export.rs         CSV / JSON streaming export
.github/workflows/release.yml
```

## Values on the wire
Cells are `serde_json::Value`:
- NULL -> `null`; bool -> bool; integers that fit i64 -> number; floats -> number (NaN/Inf -> string)
- numeric/decimal, i128/u64 overflow, money -> **string** (exact)
- date/time/timestamp/uuid/json/inet/interval/enum/anything else -> **string** (ISO 8601 for temporal)
- binary -> string `"0x" + lowercase hex`, truncated to 4096 bytes with suffix `"…"` when longer
- Unknown/undecodable type -> string `"<type_name>"` (never fail the whole query because of one column)

## Commands (Rust snake_case names; JS passes args in camelCase)

| command | args | returns |
|---|---|---|
| list_connections | – | ConnectionConfig[] |
| save_connection | config: ConnectionConfig, password: string\|null | ConnectionConfig (id filled if empty). password null = keep existing; "" = clear |
| delete_connection | id: string | null |
| test_connection | config, password: string\|null | ServerInfo |
| open_session | connectionId: string | SessionInfo |
| close_session | sessionId: string | null |
| introspect | sessionId | SchemaNode[] |
| execute | sessionId, sql: string, maxRows: number | QueryResult |
| cancel | sessionId | null |
| set_auto_commit | sessionId, autoCommit: boolean | null |
| commit | sessionId | null |
| rollback | sessionId | null |
| apply_edits | sessionId, edits: RowEdit[] | number (rows affected) |
| list_history | connectionId: string\|null, search: string\|null, limit: number | HistoryEntry[] |
| export_query | sessionId, sql, format: "csv"\|"json", path: string | number (rows written) |

Errors: every command returns `Result<T, AppError>`; AppError serializes as `{ "message": string }`.
The frontend shows `message`.

## Semantics
- A session = one dedicated physical connection (needed for manual transactions) behind a `tokio::sync::Mutex`.
- `execute` runs exactly ONE statement (frontend splits scripts). Fetch rows streaming, stop after `maxRows`,
  set `truncated=true` if more existed. Non-row statements fill `rowsAffected`. Records history (ok or error).
- `cancel` aborts the running execute task (AbortHandle). Postgres: also send a server-side cancel when
  feasible; otherwise mark the session connection broken and transparently reconnect on next use.
- Auto-commit default true. When switched off: issue BEGIN on the session connection before the next
  statement if no tx is open; `commit`/`rollback` end it. `SessionInfo.inTransaction` not tracked by UI beyond toggle.
- `read_only` connections: refuse apply_edits and send read-only session settings where the driver supports it.
- `apply_edits` runs all edits in ONE transaction (savepoint if a manual tx is already open), parameterized,
  identifiers quoted per dialect. Postgres: bind non-null values as text and cast `CAST($n AS <column type>)`
  using `columnTypes`. Others: bind as text/number/bool directly.
- `introspect` returns all non-system schemas with tables/views and their columns + primary keys.
  SQLite: one schema "main". MySQL: databases = schemas (exclude information_schema, mysql, performance_schema, sys).
  MSSQL: schemas of the current database (exclude sys, INFORMATION_SCHEMA, db_* roles, guest).
- History DB: `history(id INTEGER PK, connection_id TEXT, sql TEXT, executed_at TEXT ISO, elapsed_ms INTEGER, rows INTEGER NULL, ok INTEGER, error TEXT NULL)`; keep last 5000.
- Passwords: `keyring` service "DataTrip", user = connection id. Never written to the JSON file.
- Keychain storage (0.7.4): every desktop secret goes through `keychain.rs`; the service / user names in this document
  are logical keys. macOS release builds keep them all in ONE keychain item (service "DataTrip-Secrets", user "all",
  JSON `{service: {user: secret}}`), read once at launch (`keychain::warm`) and cached for the run, so macOS asks at
  most once per launch (and never again after "Always Allow" while the app's signature stays the same). A secret
  missing from it is read from its old per-item entry, saved into the bundle and that entry deleted. An unreadable
  bundle (denied, not JSON) is an error for the run and is never overwritten. Windows / Linux keep one item per
  secret. Debug desktop builds use `<app data>/dev-secrets.json` (mode 0600, plain text; copies missing secrets from
  the keychain once without deleting them); `DATATRIP_DEV_KEYCHAIN=1` uses the keychain instead.

## v0.2 additions

| command | args | returns |
|---|---|---|
| read_text_file | path: string | string (UTF-8, max 8 MiB) |
| test_vault | config: ConnectionConfig, vaultToken: string\|null | VaultCheck |
| set_vault_token | connectionId, token: string ("" clears) | null |

- `ConnectionConfig.authMethod` = "password" (default) | "vault"; `vault: VaultConfig`.
- Vault: GET `{address}/v1/{secretPath}` with `X-Vault-Token` (+ `X-Vault-Namespace`). KV v2 data at
  `data.data`, KV v1 / dynamic at `data`. Dynamic secrets (response has `lease_id`) are cached per connection
  until 30 s before lease expiry so console tabs share one generated DB user; leases are not revoked on close
  (Vault expires them). The Vault username replaces `ConnectionConfig.username` for that connect.
- DataGrip import (frontend only): parses `#DataSourceSettings#` clipboard blocks and `.idea/dataSources.xml`
  (+ optional `dataSources.local.xml` for user names) into ConnectionConfig. DataGrip `uuid` becomes the
  connection id, so re-importing updates instead of duplicating. Passwords are never imported.

## v0.3 additions — server / database / schema explorer

| command | args | returns |
|---|---|---|
| open_session | connectionId, database: string\|null | SessionInfo (now includes `database`) |
| list_databases | sessionId | DatabaseNode[] |
| list_server_objects | sessionId | ObjectGroup[] |

- `open_session` with a database connects to that database instead of the config's default
  (PG/MSSQL: separate connection to that catalog; MySQL: that default database; SQLite: ignored).
- `introspect` returns only the session's database: PG/MSSQL → its non-system schemas; MySQL → exactly one
  SchemaNode named after the current database; SQLite → "main". It now also fills tables' indexes, foreign keys
  and comments, materialized views (PG, kind "materialized"), and per-schema routines and sequences.
- `list_databases`: PG `pg_database` (not template, datallowconn, CONNECT privilege; size when permitted);
  MySQL `SHOW DATABASES` (system ones flagged); MSSQL `sys.databases` with `HAS_DBACCESS = 1` (system flagged);
  SQLite: `main`. Sorted: current first, then user databases A–Z, then system.
- `list_server_objects`: PG → Roles (login/superuser detail), Tablespaces; MySQL → Users (`mysql.user`, may be
  denied → group with `error`); MSSQL → Logins (`sys.server_principals` S/U/G), Databases are listed separately;
  SQLite → []. A permission error on one group never fails the command.
- Explorer tree (DataGrip-style): Connection → Databases (current expanded) and Server objects → Database →
  Schemas (always shown for PG/MSSQL; MySQL/SQLite skip the schema level) → Tables / Views / Materialized views /
  Routines / Sequences → Table → Columns / Keys / Foreign keys / Indexes. Each console is bound to
  (connection, database).

## v0.4 additions — compact explorer, folders, visibility scope, navigator

- `ConnectionConfig.folder` (string|null) groups data sources into explorer folders.
- `ConnectionConfig.scope` (ExplorerScope|null): `databases` (null = all), `schemas` (db → visible schemas;
  missing = all), `showNew` (databases created later are shown). Stored with the connection; UI-only.
- Explorer default density is compact (22 px rows) with a Comfortable option persisted in local settings.
- The capsule shows a breadcrumb navigator `<data source> › <database> › <schema> › Go to…`; each segment opens
  a searchable switcher (↵ switches the console, ⌘/Ctrl+↵ opens a new console there).

## v0.5 additions — Redis

Driver `"redis"` (default port 6379). Config fields used: host, port, username (ACL user, optional), password
(keychain or Vault), database = DB index as text ("0"–"15", default "0"), sslMode "require" = TLS (rediss),
readOnly.

| command | args | returns |
|---|---|---|
| redis_scan | sessionId, pattern, cursor, count, keyType: string\|null | RedisScanResult |
| redis_get | sessionId, key, limit | RedisValue |
| redis_delete | sessionId, keys: string[] | number |
| redis_set_ttl | sessionId, key, ttl: number\|null | null |

- `open_session(connectionId, database)` with database "3" selects DB 3. SessionInfo.database = "3"; serverVersion
  from INFO server (redis_version / valkey_version); defaultSchema = null.
- `execute(sessionId, text, maxRows)` runs ONE Redis command line (shell-like tokenizing: whitespace separates,
  "…" and '…' quote with \-escapes in double quotes). Reply → QueryResult: simple/bulk string, integer, nil →
  one row, column "value" (integer as number); arrays → one row per element, column "value" (nested arrays /
  maps rendered as JSON text); RESP3 maps / HGETALL-style replies of known commands (HGETALL, CONFIG GET,
  XRANGE…) may use columns "field","value"; errors → AppError with the Redis error text. `rowsAffected` = integer
  reply for write commands (DEL, HSET, …). MULTI/EXEC, SUBSCRIBE/PSUBSCRIBE/MONITOR are refused with a clear message.
  Read-only connections refuse write commands (by command name list). History recorded as for SQL.
- `list_databases`: CONFIG GET databases (fallback 16) + INFO keyspace counts; DatabaseNode name "0".."N-1",
  comment = "<keys> keys", is_current for the session DB; sizeBytes null.
- `list_server_objects`: groups "Server" (version, mode, os, uptime), "Memory" (used/peak/maxmemory/policy),
  "Clients" (connected, blocked), "Persistence" (rdb/aof) from INFO; ACL-denied → group error.
- `introspect` for Redis returns [] (the explorer uses redis_scan instead).
- `export_query` runs the command and exports its QueryResult rows.
- Transactions: set_auto_commit/commit/rollback are no-ops for Redis; the UI hides them.
- Cancel aborts the running command task and reconnects.
- DataGrip import: `jdbc:redis://[user:pass@]host[:port][/db]` (and `jdbc:redis:ssl://`) → redis.

## v0.6 additions — Kafka (rust-rdkafka / librdkafka)

Driver `"kafka"` (default port 9092). `host` = bootstrap servers (comma separated; `port` used only when a server
lacks one). SASL creds = username + password (keychain or Vault). `kafka: KafkaConfig` holds security protocol,
SASL mechanism, CA / client cert paths, skip TLS verify, show internal topics. Kerberos (GSSAPI) is not supported.

| command | args | returns |
|---|---|---|
| kafka_overview | sessionId | KafkaOverview |
| kafka_topic | sessionId, topic | KafkaTopicDetail |
| kafka_consume | sessionId, request: KafkaConsumeRequest | KafkaConsumeResult |
| kafka_produce | sessionId, request: KafkaProduceRequest | KafkaProduceResult |
| kafka_group | sessionId, groupId | KafkaGroupDetail |
| kafka_reset_offsets | sessionId, groupId, topic, to, value | number (partitions reset) |
| kafka_create_topic | sessionId, topic, partitions, replicationFactor | null |
| kafka_delete_topic | sessionId, topic | null |

- Consuming never joins or commits a group: manual partition assignment, `enable.auto.commit=false`, a throwaway
  `group.id` (`datatrip-browser-<uuid>`). "latest" = the newest `limit` messages spread over partitions.
- Produce / reset offsets / create & delete topic are refused on read-only connections. Reset requires the group
  to be Empty.
- `execute` on Kafka runs a small command language (one per line):
  `topics` · `groups` · `brokers` · `describe topic <t>` · `describe group <g>` ·
  `consume <t> [--from-beginning|--latest|--from-timestamp <ISO>|--offset <n>] [--partition <n>] [--limit <n>]
   [--key-contains <s>] [--value-contains <s>]` · `produce <t> [key=<k>] [partition=<n>] [header.<k>=<v>]… value=<v>`
  (values may be quoted) · `create topic <t> [partitions=<n>] [replication=<n>]` · `delete topic <t>`.
- `list_databases` → [] ; `list_server_objects` → groups "Cluster" (id, controller, broker count) and "Brokers";
  `introspect` → []. Transactions are no-ops; cancel aborts the job and reconnects.
- DataGrip import: `jdbc:kafka://…`-style or Kafka data sources → unsupported for now (DataGrip stores Kafka
  connections outside dataSources.xml).

## v0.7 additions — shared Vault profiles, SSH tunnels, SSL files

| command | args | returns |
|---|---|---|
| list_vault_profiles | – | VaultProfile[] |
| save_vault_profile | profile, token: string\|null | VaultProfile |
| delete_vault_profile | id | null (refused while connections use it: error lists their names) |
| vault_token_info | profile, token: string\|null | VaultTokenInfo |
| renew_vault_token | profileId | VaultTokenInfo |
| list_ssh_profiles | – | SshProfile[] |
| save_ssh_profile | profile, secret: string\|null | SshProfile |
| delete_ssh_profile | id | null (refused while used) |
| test_ssh_profile | profile, secret: string\|null | SshCheck |
| trust_ssh_host | host, port, fingerprint | null |

- Profiles are stored in `<config>/vault_profiles.json` and `<config>/ssh_profiles.json`; secrets in the keychain.
- `VaultConfig.profileId`: credentials resolution takes address/namespace/token/TLS from the profile; the
  connection keeps secretPath/usernameKey/passwordKey. Saving a profile invalidates the credential cache of every
  connection using it. A Vault 403 with a profile token yields an AppError whose message starts with
  `VAULT_TOKEN_INVALID:<profileId>:` so the UI can offer "Paste new token".
- `ConnectionConfig.sshProfileId`: before connecting, the backend opens (or reuses) an SSH session for the profile
  (russh, keep-alive) and a local forward 127.0.0.1:<ephemeral> → <db host>:<db port> resolved on the SSH server;
  the driver connects to the local end. One SSH session per profile is shared by all sessions; forwards are
  reference-counted and closed when unused. Host keys: trusted store `<data>/known_hosts.json` (+ read-only
  ~/.ssh/known_hosts); unknown host → AppError `SSH_HOST_UNKNOWN:<host>:<port>:<fingerprint>`; changed key →
  `SSH_HOST_CHANGED:…` (hard failure). Supported: PostgreSQL, MySQL, SQL Server, Redis. Kafka over SSH: refused
  with a clear message (brokers advertise their own addresses).
- SSL: sslMode "verify-ca"/"verify-full" + sslCaPath, sslCertPath, sslKeyPath for PostgreSQL and MySQL.
- DataGrip import: `<ssh-properties><enabled>true</enabled>` → warning "uses an SSH tunnel — choose an SSH
  configuration after import"; `<ssl-config>` (ca-cert, client-cert, client-key, mode) mapped when present.

## v0.8 additions — explorer order + appearance

| command | args | returns |
|---|---|---|
| get_explorer_layout | – | ExplorerLayout |
| save_explorer_layout | layout | null |

- `ConnectionConfig.icon` (built-in icon name) + existing `color` style a data source's badge.
- `ExplorerLayout` (`<config>/explorer_layout.json`): top-level order (`folder:<name>`, `conn:<id>`), per-folder
  connection order, folder color/icon. Items missing from the layout are appended alphabetically; stale entries
  are dropped on the next save. Renaming a folder must rename its keys; ungrouping removes them.

## v0.9 additions — export with preview, options and clipboard

| command | args | returns |
|---|---|---|
| export_query_with | sessionId, sql, options: ExportOptions, path | number (rows) |
| write_text_file | path, content | null |

Exact output (frontend `src/ui/exportFormat.ts` and backend `export.rs` must match byte for byte).
Cell → text: NULL → nullText (default ""); bool → `true`/`false`; number → JSON number text as received;
string → as is. Lines end with lineEnding (default "\n"), including after the last line; an empty result
with header still writes the header line.
- **csv**: fields joined by delimiter (default ","). With quote q (default `"`; "" disables quoting), a field
  is quoted when it contains the delimiter, q, `\r` or `\n`, or starts/ends with a space; inner q is doubled.
  NULL is never quoted. Header = column names (same quoting rule) when includeHeader.
- **tsv**: tab-joined, never quoted; in values `\` → `\\`, tab → `\t`, `\n` → `\n` (backslash n), `\r` → `\r`.
- **json**: includeHeader → `[` + objects `{"col": value, …}` one per line, 2-space indented, separated by
  `,` + lineEnding, closing `]`; otherwise arrays of values. Values: NULL → null, bool/number native (number
  text kept verbatim), string → JSON string. Duplicate column names get suffixes `_2`, `_3`. Empty → `[]`.
- **sql**: one statement per row: `INSERT INTO <tableName> (<cols>) VALUES (<vals>);` — the column list only
  when includeHeader; columns quoted with the dialect's identifier quotes (PG/SQLite `"`, MySQL backtick,
  MSSQL `[]`); strings single-quoted with `'` doubled; NULL → `NULL`; bool → `TRUE`/`FALSE` (MSSQL: 1/0).
- **markdown**: `| a | b |` header + `| --- | --- |` (header required: if includeHeader is false, use
  `col1…colN`), cells with `|` → `\|` and newlines → `<br>`, NULL → nullText.

## v0.10 additions — settings, tabs, run gutter, paging, reconnect, cross-source queries, Vault OIDC

Approved designs (read them, they are the spec for look and behavior): `/home/claude/canvas/project/`
`Settings.dc.html` (I), `ConsoleUX.dc.html` (J), `ResultsGrid.dc.html` (K), `CrossSourceOidc.dc.html` (L).

| command | args | returns |
|---|---|---|
| get_settings | – | object (raw JSON; `{}` when none) |
| save_settings | settings: object | null |
| reconnect_connection | connectionId | ReconnectResult |
| federated_execute | sources: FedSource[], sql, maxRows | FedResult |
| vault_oidc_login | profileId, role: string\|null | VaultTokenInfo |
| vault_oidc_cancel | – | null |

- **Settings**: stored verbatim in `<config>/settings.json` (atomic write). The frontend owns the shape
  (`AppSettings` in `src/ui/settings.ts`), merging defaults for missing keys.
- **reconnect_connection**: for every open session of that connection: invalidate the credential cache, drop the
  physical connection and reconnect now (fresh Vault credentials, fresh SSH forward) keeping the session id. In a
  transaction → that session is skipped and reported. `ReconnectResult { sessions: number, skippedInTx: number,
  elapsedMs: number }`. No open session → `sessions: 0` (frontend then just connects).
- **federated_execute** (naming superseded by v0.13 — cross-source naming): `FedSource { alias: string, connectionId: string, database: string|null }`. The SQL
  refers to tables as `alias.schema.table` or `alias.table` (alias case-insensitive, `[A-Za-z_][A-Za-z0-9_]*`).
  For each distinct referenced table the backend pulls rows from that source (a temporary session per source),
  then loads them into an in-memory SQLite database and runs the query there (SQLite dialect for the outer query;
  references are rewritten to quoted table names). Pushdown, only when provably safe: projection to the columns
  referenced as `<tableAlias>.<col>` (none if `*`/unqualified columns appear) and top-level `AND`-ed WHERE
  conjuncts that reference exactly one table alias and contain no subquery; literals kept verbatim. Pull cap per
  table: 200 000 rows (exceeding → error naming the table, suggesting a WHERE filter). Only SELECT/WITH.
  `FedResult { result: QueryResult, plan: FedStep[] }`, `FedStep { alias, connectionId, sourceName, sql,
  rows, elapsedMs }` — one step per pull plus a last step `{alias:"", sourceName:"DataTrip", sql:"join … (in
  memory)"}`. Result is read-only. Supported sources: PostgreSQL, MySQL, SQLite, SQL Server.
- **Vault OIDC**: `VaultTokenSource` gains `"oidc"`; `VaultProfile` gains `oidcMount?: string|null` (default
  "oidc") and `oidcRole?: string|null`. `vault_oidc_login`: POST `<addr>/v1/auth/<mount>/oidc/auth_url`
  `{role, redirect_uri:"http://localhost:8250/oidc/callback", client_nonce}`, opens the returned auth_url in the
  default browser, listens on 127.0.0.1:8250 for `GET /oidc/callback?code&state` (answers a small "You can close
  this tab" page), then GET `<addr>/v1/auth/<mount>/oidc/callback?code&state&client_nonce` → `auth.client_token`,
  stored in the keychain exactly like a pasted token; invalidates the cache of connections using the profile;
  returns `vault_token_info`. Times out after 5 min; `vault_oidc_cancel` aborts a pending login (error
  `OIDC_CANCELLED`). Port busy → error saying so. Renewal: frontend calls `renew_vault_token` when a renewable
  OIDC token has < 1/3 of its TTL left (checked every 5 min while the app is open).
- **Paging** (frontend only): a single SELECT/WITH statement is paged by re-running it wrapped:
  PG/MySQL/SQLite `SELECT * FROM (<sql>) AS _dt_page LIMIT <n+1> OFFSET <m>`; MSSQL
  `SELECT * FROM (<sql>) AS _dt_page ORDER BY (SELECT NULL) OFFSET <m> ROWS FETCH NEXT <n+1> ROWS ONLY`
  (inner trailing `;` removed; inner ORDER BY kept for PG/MySQL/SQLite; MSSQL with inner ORDER BY and no TOP →
  page 1 only, pager disabled with a tooltip). n+1 rows fetched → "more available". Count rows:
  `SELECT COUNT(*) FROM (<sql>) AS _dt_count`. Other statements and Redis/Kafka: no pager.

## v0.11 additions — restore consoles, tab order, auto-reconnect, history retention, Format SQL, source databases

| command | args | returns |
|---|---|---|
| get_workspace | – | object (raw JSON; `{}` when none) |
| save_workspace | workspace: object | null |
| prune_history | days: number (u32) | number (entries deleted; `0` days = keep forever → no-op, returns 0) |
| clear_history | connectionId: string\|null | number (entries deleted; null = all history) |
| count_history | connectionId: string\|null | number (entries; null = all history) |

- **Workspace** (`<config>/workspace.json`, same atomic write and file lock as settings.json; refused unless a JSON
  object). The frontend owns the shape (`src/ui/workspace.ts`): `{ version: 1, tabs: WsTab[], active: number }`,
  `tabs` in **manual order** (the order drag-reordering in the rail / top strip produces), `active` = index or -1.
  `WsTab { kind: "console"|"key"|"topic"|"group", key, name, connId, title, database, console?, keyType? }` —
  `key` is the TabStrip's stable tab key at save time (pinned tabs and custom-group members refer to it; a restored
  tab adopts it, so pins/groups match before the data source is connected), `name` the manual tab name (null =
  automatic), `title` the console title / Redis key / topic / group id, `database` the Redis DB index for key tabs.
  `console: { sql, cursor, database, dbHint, schema, schemaExplicit, table, ownAlias, ownDb, sources: {alias,
  connId, database}[], fedShown }` (`dbHint` = effective database when saved, used for tab names until connected;
  `ownAlias` only when edited; `ownDb` = database of the console's own cross-source source, null = the console's).
- Saving (only while `data.restoreConsoles` is on, and never before the saved workspace was restored): debounced
  1 s after tab open / close / activate / reorder / rename, editor text or cursor changes, database / schema /
  source changes; flushed on `beforeunload`, `pagehide`, window blur and `visibilitychange: hidden`. Turning the
  setting off cancels pending saves and writes an empty workspace. If the connection list can't be loaded at start,
  nothing is restored or saved in that session.
- Restoring (at start, when the setting is on): tabs whose connection no longer exists are skipped, the rest are
  recreated in saved order **without connecting**. Consoles get text, cursor, bindings and attached sources (sources
  of deleted / unsupported connections dropped) and connect their data source (explorer connect, with the usual
  Vault / SSH recovery) on first activation or first run. Redis key / Kafka topic / group tabs are placeholders
  until activated, then replaced in place by the real tab (same key, name and position). The saved active tab is
  activated (so only its data source connects at launch).
- **Auto-reconnect** (frontend; `data.autoReconnect`): a SQL console statement failing with a connection-lost error
  (conservative match: connection closed/reset/lost/aborted, broken pipe, terminating connection, server closed the
  connection, lost connection, server has gone away, unexpected EOF, not connected, pool timed out, connection/IO
  "timed out"; never VAULT_/SSH_/OIDC_ errors) while auto-commit is on → `reconnect_connection` silently and re-run
  once, only for read-only statements (first keyword SELECT / WITH / SHOW / EXPLAIN / DESCRIBE / DESC and no
  data-changing keyword anywhere outside literals/comments: INSERT, UPDATE, DELETE, MERGE, INTO, ANALYZE, SET, …).
  Not retried when the reconnect reports 0 sessions or skipped sessions in a transaction. Otherwise (setting off,
  manual transaction, writing statement, Redis/Kafka, retry failed) the error view shows "Connection lost" with a
  **Reconnect** button (explorer reconnect). A statement inside a manual transaction is never retried.
- **History retention** (`data.historyDays` 30 | 90 | 365 | 0): the frontend calls `prune_history` at start and
  whenever the setting changes. Deletion is by `executed_at < now − days` (RFC 3339 UTC text compares in time
  order); index `idx_history_time (executed_at)`. Settings › Data & history › "Clear history…" asks for
  confirmation (showing `count_history(null)`), calls `clear_history(null)` and refreshes the History panel
  (window event `dt-history-changed`). The 5000-entry cap stays.
- **Format SQL** (action `formatSql`, DataTrip/DataGrip preset ⌥⌘L / Ctrl+Alt+L, VS Code preset ⇧⌥F; frontend only,
  npm `sql-formatter` ^15.4): formats the selection (surrounding whitespace kept) or else the statement at the
  cursor (its terminating `;` stays outside the replaced range) with `{ language: postgresql|mysql|sqlite|transactsql,
  keywordCase: "upper", tabWidth: 2, linesBetweenQueries: 1 }`, as one isolated undo step. Formatter errors → toast
  "Couldn't format: …", text untouched. No-op in Redis / Kafka consoles. Works with focus in the console editor or
  outside any text field.
- **Cross-source source databases**: each Sources chip of a server-type source (PostgreSQL, MySQL, SQL Server) has a
  database picker listing the data source's databases (`list_databases` via the explorer's connection entry; the
  source is connected in the explorer first when needed). Attached sources: null = the connection's default
  database. The console's own source: null = the console's current database. Sent as `FedSource.database` and
  persisted in the workspace.

## v0.12 additions

### Redis Sentinel

Approved design: `/home/claude/canvas/project/RedisSentinel.dc.html`.

| command | args (change) | returns |
|---|---|---|
| save_connection | + sentinelPassword: string\|null | ConnectionConfig. null = keep the stored sentinel password, "" = clear |
| test_connection | + sentinelPassword: string\|null | ServerInfo (+ `details`). null/"" = use the stored one |

- `ConnectionConfig.redis: RedisOptions | null` (null = standalone; all fields `#[serde(default)]`):
  `{ mode: "standalone"|"sentinel", sentinels: string[] ("host:port", default port 26379, tried in order),
  masterName: string, readFrom: "master"|"replica", sentinelUsername: string|null, sentinelAuth: boolean }`.
  In sentinel mode `host`/`port` are ignored (kept so switching back restores them); `username`/password (keychain or
  Vault), `database` (DB index), `sslMode` "require" (TLS) and `readOnly` apply to the resolved node.
- Sentinel password: keychain service "DataTrip", user `<connection id>:sentinel` (never from Vault, never in JSON,
  never sent to the UI; deleted with the connection). Used only when `sentinelAuth`.
- `ServerInfo.details?: string[]` — test report lines, each starting with `"✓ "`, `"✕ "` or `"! "` (note), e.g.
  `✕ 10.0.40.11:26379 — connection refused, trying next`, `✓ 10.0.40.12:26379 answered: master “mymaster” is
  10.0.40.21:6379`, `✓ Replicas: 10.0.40.22:6379, 10.0.40.23:6379 (down)`, `✓ Connected to master · role master ·
  AUTH ok · db 14 · PING 4 ms`. Absent for every other driver / standalone.
- Resolution (backend `db/redis.rs`, on every physical connect, so reconnects follow a failover): for each sentinel in
  order (through its own SSH forward when `sshProfileId` is set; SSH errors abort at once): connect (3 s), `AUTH
  [user] pass` when `sentinelAuth`, `SENTINEL get-master-addr-by-name <master>` (nil → that sentinel doesn't know the
  master → next), `SENTINEL replicas <master>` (fallback `SENTINEL slaves`). First answer wins. readFrom "replica"
  → first replica whose flags lack s_down / o_down / disconnected and whose master-link-status is ok; none → the
  master, with a `!` note. Then connect to that node like standalone (TLS uses the same setting as for the
  sentinels; new SSH forward to the reported address, resolved on the SSH server), `ROLE`: a master that answers
  `slave` → resolve once more, then error. PING latency closes the report. Whole connect capped at 45 s.
- Errors: all sentinels failed → `Couldn't reach any sentinel: a:26379 (connection refused); b:26379 (timed out after
  3 s).`; no sentinel knows the name → `Sentinel doesn't know master '<name>' (asked …). Check the master name.`;
  sentinel AUTH → `Sentinel authentication failed: …` (NOAUTH → "needs a password (turn on “Sentinels need their own
  password”)"); master AUTH → `Authentication failed at the master <addr>: …`; other master errors → `Couldn't connect
  to the master <addr> reported by sentinel <addr>: …`.
- Dialog: Redis gets Mode Standalone | Sentinel; sentinel shows the nodes chip input (Enter / comma / paste a comma- or
  space-separated list, validated, ✕ removes, Backspace on empty input removes the last), Master name (empty =
  "mymaster"), Read from Master | Replica, switch "Sentinels need their own password" → username (optional) +
  password; the auth section is titled "Master authentication"; the SSH summary notes "tunnels the sentinels and the
  master they report". Test connection renders `details` with ✓ / ✕ / ! and colours the chips' dots.
- UI labels: `sentinelLabel(cfg)` in `src/ui/redis.ts` → `"sentinel: <master>"` (explorer tooltip, console result
  pill, import preview) instead of host:port.
- DataGrip import: DataGrip's Redis driver has no Sentinel URL, so `jdbc:redis:sentinel…` stays unsupported (message
  points to Mode: Sentinel).

### Navigation & cross-source UX

Approved designs: `/home/claude/canvas/project/Navigation.dc.html` (M), `CrossSourceUX.dc.html` (O). Frontend only,
except the macOS menu bar (`src-tauri/src/app_menu.rs`); no new commands.

- **Sidebar**: the + next to the explorer filter only adds a connection. A toolbar at the bottom of the sidebar has
  Settings (⌘,), Vault profiles, SSH configurations, Query history (⇧⌘H), Import from DataGrip (tooltips: name +
  shortcut) and a "⌘K" pill (command palette). Density moved to View › Compact explorer / Settings › Appearance.
- **Keymap**: new actions `commandPalette` (default Mod-K, all presets) and `askAi` (Mod-I). Both are matched by a
  window *capture* keydown listener in `App` (so CodeMirror's Mod-I "select parent syntax" never sees them), except
  while an `.overlay` dialog is open.
- **Command palette** (`src/ui/palette.ts`): groups Actions (every command with its current shortcut label),
  Data sources (→ open a console), Open tabs (→ activate), Tables (only metadata the explorer already loaded: each
  connected SQL source's default database + databases whose introspection is ready; capped at 5000; → open data like
  a double-click). Fuzzy subsequence filter (substring and word starts rank first), ↑↓ ↵ Esc.
- **Command ids** (`MenuCommand` in `src/ui/appMenu.ts`, dispatched by `App.runCommand(id)`; the macOS menu uses the
  same ids): about, settings, keyboardShortcuts, helpShortcuts, newConnection, newConsole, newCrossSource,
  importDataGrip, vaultProfiles, sshProfiles, reopenTab, closeTab, undo, redo, cut, copy, paste, selectAll,
  tabsTop, tabsLeft, tabsRight, toggleSidebar, compactExplorer, queryHistory, commandPalette, helpPalette,
  runStatement, runAll, cancel, formatSql, askAi, attachSource, reconnect, nextTab, prevTab, jumpToTab,
  crossSourceGuide.
- **macOS menu bar**: `app_menu::with_app_menu(builder)` (cfg macOS; a no-op elsewhere) sets DataTrip (About, Settings…,
  Keyboard shortcuts…, Hide, Hide others, Show all, Quit), File, Edit (predefined undo / redo / cut / copy / paste /
  select all, which keep their accelerators), View, Console, Window (predefined minimize / zoom + tab items), Help.
  Custom items have **no accelerators** (the webview handles and remaps those shortcuts; an accelerator would
  double-fire) and emit the Tauri event **`menu`** with the item id as payload (`core:default` covers listening).
- **Windows / Linux**: no native menu bar. A ☰ button at the left of the console tab bar opens the same structure
  as a two-level in-app dropdown (menu titles → items, with shortcut hints and check marks). Its Edit items act on
  the element that had focus before the menu opened (`execCommand`; paste via `navigator.clipboard.readText`).
- **Ask AI hook**: `askAi` (shortcut, menu, palette) dispatches `window` CustomEvent **`dt-action`** with
  `detail: { id: "askAi" }`, `cancelable: true`. The AI assistant listens for it and calls `preventDefault()` when it
  handled it; unhandled → toast "Ask AI isn't available in this build".
- **Explorer multi-select**: ⌘-click (Ctrl-click elsewhere) on data-source rows toggles them into a selection (the
  first ⌘-click keeps the previously selected source); a plain click clears it. Right-click inside a selection of ≥ 2:
  "N data sources selected", **New cross-source console (N sources)** (SQL sources only, needs 2), Reconnect all,
  Disconnect all, Clear selection.
- **New cross-source console** (explorer selection, File menu, palette; without a selection a picker of SQL data
  sources asks for ≥ 2, the first picked is the console's own source): a console titled "cross-source" (then
  "cross-source 2"…) with the others attached (alias = slug), the Sources strip open and the guide card. The tab
  shows a badge "N sources" (`TabPane.sourceBadge`; the automatic name then omits the database) while sources are
  attached. `WsConsole.crossSource?: boolean` restores it.
- **Guide card**: three steps + "Insert an example query" over the editor; hidden on the first `beforeinput` (typing,
  paste, delete) or ✕; "How does this work?" in the Sources strip (and Help › Cross-source queries guide) shows it
  again. The example (`exampleQuery` in `src/ui/crossSource.ts`) connects / loads the sources if needed and picks one
  table from each of the first two sources with tables: best join `a.<singular(b)>_id = b.id` (either way), then a
  shared `*_id` column, then shared uuid/email/code/sku/name, then `id`; plain tables and the default schema first.
  No join column → the first table of each with a first-column join and a comment to adjust it. Names are bare when
  lower-case identifiers, else double-quoted.
- **Completion** (v0.13 changes completion, the underline and drag insertion — see below): `<alias>.` completes the source's schemas, `<alias>.<schema>.` its tables (own alias and attached
  aliases, only while the Sources strip is in use); introspection comes from the explorer store and is loaded
  lazily (the source is connected in the explorer if needed).
- **Unattached alias**: in SQL consoles of a cross-source driver, `foo.schema.table` (outside strings / comments, not
  preceded by `.`) where `foo` equals the alias slug of a SQL data source that is neither the console's nor
  attached, and is not a database name of the console's server, gets a wavy underline; hovering shows "foo isn't
  attached to this console" with **Attach <Source> (<driver>) as foo** and **Choose source…** (attaches the picked
  one as foo).
- **Drag a table in**: explorer table / view rows of SQL sources are draggable (`application/x-datatrip-table`, JSON
  `{connId, database, schema, table}`; text/plain = the qualified name). Over a console editor a dashed overlay says
  what the drop does. Same data source → inserts `schema.table` (dialect-qualified; `ownAlias.schema.table` while
  the console runs cross-source). Another SQL source → attaches it (alias = slug, unique; its database = the table's
  database when that isn't the default) unless already attached, and inserts `alias.schema.table` at the drop point.
- `tauri.conf.json`: the main window has `dragDropEnabled: false` (no native file drops are used; on Windows the
  native handler otherwise swallows HTML5 drag and drop inside the webview).

### AI assistant

Approved design: `/home/claude/canvas/project/AiAssist.dc.html` (N). Backend `src-tauri/src/ai.rs` (commands
registered as `ai::…` in `lib.rs`, state `ai::AiState` managed separately from `AppState`); frontend
`src/ui/ai.ts` (context, prod detection, providers), `aiPanel.ts` (prompt box, action bar, Fix with AI),
`aiEditor.ts` (CodeMirror extension), `aiSettings.ts` (Settings › AI assistant), `src/styles/ai.css`.

| command | args | returns |
|---|---|---|
| ai_providers | – | AiProviderStatus[] (codex, claude, openai, ollama — always in that order) |
| ai_generate | request: AiRequest | AiResult |
| ai_cancel | – | null |
| ai_set_api_key | key: string\|null | null (null / "" clears) |

- `AiProviderStatus { id, available, signedIn: bool|null, path: string|null, detail, models: string[] }`.
  Codex/Claude: `available` = the CLI (`codex`, `claude`; Windows `.exe`/`.cmd`/`.bat`) is found on PATH or in
  /opt/homebrew/bin, /usr/local/bin, /usr/bin, ~/.local/bin, ~/.npm-global/bin, ~/.volta/bin, ~/.bun/bin,
  ~/.claude/local, ~/.cargo/bin, ~/.nvm/versions/node/*/bin (newest first), %APPDATA%\npm (GUI apps on macOS get a
  minimal PATH). Codex `signedIn` = `$CODEX_HOME/auth.json` (default `~/.codex/auth.json`) exists (no process is
  started); Claude `signedIn` = null. openai: `available` = an API key is stored. ollama: GET
  `http://127.0.0.1:11434/api/tags` (1 s timeout) → `available` + `models`.
- `AiRequest { provider: "codex"|"claude"|"openai"|"ollama", model?, baseUrl?, mode: "write"|"fix"|"explain"|"refine",
  prompt, driver, dialectHint?, schemaContext, currentSql?, error? }` → `AiResult { sql: string|null, explanation:
  string|null, elapsedMs, provider }`. The backend builds ONE prompt (rules: "You write <dialect> SQL for DataTrip …
  exactly one ```sql code block and at most two short sentences …", the schema context, then per mode the request /
  the failed statement + error / the previous SQL + requested change / the SQL to explain), runs the provider and
  parses the first ```sql block (else the first fenced block, else the whole reply) as `sql`, the remaining prose as
  `explanation`. `explain` → `sql` null, `explanation` = the reply without fences. **Generated SQL is never
  executed.** Empty reply / no SQL → error.
  - codex: `codex exec --skip-git-repo-check --sandbox read-only --color never --output-last-message <tmp>/answer.md
    [--model m] -` with the prompt on stdin; reply = that file (stdout as fallback).
  - claude: `claude -p --output-format text [--model m]`, prompt on stdin, reply = stdout.
  - Both: `tokio::process`, no shell, cwd = a fresh empty temp dir (deleted afterwards, also on cancel), PATH = the
    CLI's directory + the extra directories + the inherited PATH (node-based CLIs need `node`), `NO_COLOR=1`,
    Windows CREATE_NO_WINDOW, `kill_on_drop`. Non-zero exit → error with the stderr tail; auth-looking errors say to
    run `codex login` / `claude`. Not found → "Codex CLI not found. Install it with `npm i -g @openai/codex`, then run
    `codex login` …".
  - openai: POST `{baseUrl or https://api.openai.com/v1}/chat/completions` `{model (default gpt-4o-mini), messages:
    [{role:"user", content: prompt}]}` with `Authorization: Bearer <key>`; reply = `choices[0].message.content`.
  - ollama: POST `http://127.0.0.1:11434/api/chat` `{model (default: first installed), messages, stream:false}`;
    reply = `message.content`.
  - Timeout 120 s (error names the provider). One request at a time app-wide: a new `ai_generate` cancels the
    previous one; `ai_cancel` kills the process / drops the HTTP request. Cancelled → error starting `AI_CANCELLED:`
    (the UI drops it silently).
- API key: keychain service `"DataTrip-AI"`, user `"openai-api-key"` (in-memory fallback for this run when no
  keychain works). Never returned to the UI.
- **Settings** `ai: { provider (default "codex"), model ("" = provider default; Codex / Claude / API), baseUrl,
  ollamaModel ("" = first installed), autoTables (true), samples (false), blockProd (true) }`. Settings › AI assistant:
  provider cards with live status (● Signed in / Not signed in / Not found, ● Installed, ● Key set / Not set,
  ● Running / Not running) + "Check again", Model, API key (write-only: Save / Clear) + Base URL for the API, Ollama
  model (+ installed models as chips), and the three toggles.
- **Production data sources**: `readOnly`, or "prod" / "production" as a word of the name or folder
  (`/(^|[^a-z0-9])prod(uction)?([^a-z0-9]|$)/i`, so "Prod PG", "eu-prod", "prod_db", folder "Production", not
  "products"). With `blockProd` on they get no AI at all (Ask AI → info toast naming the setting; no Fix with AI
  button); everything else works normally. Sample rows are never sent for them, whatever `samples` says.
- **Schema context** (frontend, `buildSchemaContext`, from the explorer's cached introspection of the console's
  database, loaded on demand): tables are scored against the words of the request + the SQL / error it is about
  (table name or schema.table = 10, all parts of a multi-word name = 8, else 3 per name part; +1 per non-generic
  column name, max 4; naive singular/plural). With `autoTables`: tables scoring ≥ 2 (max 25) + tables they
  reference and tables referencing them (FKs) up to 25 in full; nothing matched → whole schema when ≤ 25 tables, else
  table names only. Without `autoTables`: whole schema when ≤ 60 tables, else as with it. Full tables are rendered as
  `CREATE TABLE schema.table (col type [NOT NULL], …, PRIMARY KEY (…), FOREIGN KEY (…) REFERENCES …);` (views as
  `CREATE VIEW`, max 80 columns, schema-qualified for PostgreSQL / SQL Server, quoted only when needed), the rest as
  one `-- Other tables (names only): …` line (max 300); total ≤ 60 000 chars. Samples (`samples` on, not prod): `SELECT
  * … LIMIT 20` (MSSQL `TOP 20`) on the console's session for the 3 best tables, appended as comment lines (cells ≤ 40
  chars). These sample queries go through `execute`, so they appear in the query history.
- **UI** (SQL consoles only; Redis / Kafka and cross-source runs get no AI): "✦ Ask AI ⌘I" in the capsule controls
  and the `askAi` action (`dt-action` event, handled by the visible console; no console → toast) open the prompt box
  under the cursor line: input, Generate ↵ (Esc closes), chips "<source> · <database>", "Tables: … (picked from your
  question)" (live), "Schema only · no row data" / "Schema + 20 sample rows", provider chip (→ Settings). With a
  selection it also offers **Explain selection** (mode explain, shown in the box). Running: spinner + Cancel (button
  or Esc) → `ai_cancel`. Errors stay in the box with "AI settings…".
- **Pending insertion** (`aiEditor.ts`): the SQL is inserted after the statement under the cursor (or on the empty
  cursor line; an unterminated previous statement gets a pending `;`) with `addToHistory: false`; its lines are
  purple-tinted with a `+` in the line-number gutter (`gutterLineClass`) and a block widget action bar below:
  "<Provider> · 2.1 s · used N tables", **Accept ⇥** (Tab), **Reject esc** (Esc), **Refine…** (box with the previous
  prompt, mode refine with the pending SQL; the result replaces the pending one), **Explain** (the reply's sentences,
  else a mode explain request; shown under the bar). Accept removes the pending text without history and re-applies
  it as ONE isolated undo step (`isolateHistory "full"`, userEvent `input.ai`), then toasts "Inserted — nothing runs
  until you press ⌘↵". Reject removes it without a trace in the history. Restore-on-launch saves the text without
  pending AI text.
- **Fix with AI**: the error view of a failed SQL statement (not connection-lost, not cross-source) shows "✦ Fix with
  AI" + "Copy error" + the board's hint. It finds the statement in the editor (same normalized text, the one under
  the cursor first; gone → toast), sends mode fix with the statement + error + context, and shows a line diff over
  it: removed lines red / struck out with `−`, added lines green with `+` right after them, same action bar; Accept
  replaces the statement (its `;` stays) as one undo step. An unchanged reply → toast "found nothing to change".

## v0.13 — cross-source naming

Request: "select * from dataSource1.DbName.TableName join dataSource2.DbName.TableName" in any console. No new
commands; `federated_execute` keeps its signature (v0.10) with new naming rules, and `FedStep` gains `database`.

- **References**: `<source>.<database>.<table>`; PostgreSQL / SQL Server also `<source>.<database>.<schema>.<table>`.
  `<source>` is a data source of the connection list written as its **slug** — lower case, every run of characters
  other than ASCII a–z / 0–9 → `_`, trimmed of `_` ("Asia32" → `asia32`, "Stage MySQL" → `stage_mysql`;
  `fedsql::slug` = `sourceSlug` in `src/ui/federation.ts`) — or its **exact name quoted** with `"…"`, `` `…` `` or
  `[…]` (`"Stage MySQL".shop.users`), case-insensitive. Attached aliases (Sources strip) stay extra names. A slug two
  data sources share → error `'x' matches more than one data source (A, B). Quote the exact name, e.g.
  "A".database.table, or rename one of them.` (frontend before running, backend too). A slug that isn't a plain
  identifier (empty, leading digit) can only be written quoted.
- **Parts** (backend `fedsql::plan`): `source.table` → the FedSource's database, unqualified (search_path /
  default schema). `source.x.table`: SQLite → x is the database ("main", the file's name, anything: ignored);
  MySQL → x is the database (= schema; no listing); PostgreSQL / SQL Server → x is a **database** when the server
  lists one of that name (case-insensitive, its exact name is used; schema = `public` / `dbo`), else a **schema** of
  the FedSource's database (the pre-v0.13 `alias.schema.table` form), else error `'x' is neither a database nor a
  schema on <Source>`. `source.db.schema.table` (PG / MSSQL): db must be a listed database (else `'x' is not a
  database on <Source>`). MySQL / SQLite 4 parts and 5+ parts → errors. First part matching no source → `No data
  source named 'x'. Write dataSource.database.table — …`.
- **Source lookup** (`fedsql::lookup_source`, per tier; two different sources on one tier → the ambiguity error):
  quoted first part → exact data source names; then the FedSource aliases; then slugs of the names. The backend
  merges FedSources with the same (connection, database) into one source answering to all their aliases; only the
  first source of a connection answers to its exact name / slug.
- **Database vs schema**: `fedsql::middle_parts(sql, sources)` lists the (source, x) pairs to decide (a dry run of
  the planner); `federation.rs` opens one temporary session per such source on its default database, lists the
  databases (`list_databases`, cached per run) and, only when x isn't one, the schemas (`pg_namespace` /
  `sys.schemas`). `fedsql::plan(sql, sources, classify)` takes the answers as a closure (`Middle::Database(exact)
  | Middle::Schema | Err`), so it stays std-only and unit-tested.
- **Pulls** run per (source, database) pair: one temporary session per pair with `ConnectionConfig.database`
  overridden to that database (the default pair reuses the listing session; a named database equal to the
  connected one counts as the default pair); pairs are pulled concurrently, every session is closed (also on
  errors). Unchanged: 200 000-row cap, projection / WHERE pushdown rules, SQLite in-memory tables named by the full
  reference (`asia32.postgres.users`), one plan step per pull + the join step. Two spellings of one table
  (`lite.users`, `lite_file.main.users`) are pulled once.
- `FedStep { alias (the first part as written), connectionId, sourceName, database: string|null (the database the
  pull ran in; null for the join step), sql (the pull SQL), rows, elapsedMs }`. "How it ran" shows
  `<source> · <database>`.
- **Routing in every SQL console** (PostgreSQL / MySQL / SQLite / SQL Server; frontend, `routeStatement` in
  `src/ui/federation.ts`, node tests `node scripts/test-federation.mjs`): `findTableRefs` finds dotted names in
  table positions (after FROM / JOIN / INTO / UPDATE, a comma of a FROM list; outside strings / comments) and
  `resolveSource` maps a first part: attached alias / the strip's own alias → that source; a database of the
  console's server or a schema of its database (cached explorer lists) → native; quoted → exact data source name;
  else slug. Slug / name references need 3+ parts (SQLite sources: 2+). A statement runs through
  `federated_execute` when a reference names a data source other than the console's own, or (with sources
  attached) an attached alias / the own alias; otherwise on the session as before (MSSQL `db.schema.table`, MySQL
  `db.table` stay native). Each statement of Run all is routed on its own. `fedSourcesFor` sends: attached aliases
  (their database), the strip's own alias, the console's own connection under its slug (database = the console's
  current database), and every other referenced source under its slug (database = its attachment's, else null);
  aliases unique, valid identifiers (a source without one gets `aliasSlug`, written quoted in SQL). Ambiguous slug →
  error result before running. Cross-source errors get no "Fix with AI"; "Load more" re-runs with the same sources.
- **Editor**: completion `source.` → the source's databases (SQLite: also its tables; attached / own alias: also the
  schemas of its database), `source.db.` → tables of the default schema + schemas (PG / MSSQL; MySQL: the
  database's tables; not a database → tables of that schema, older form), `source.db.schema.` → tables;
  introspection loaded lazily (explorer connect, `ensureDb`). Quoted first parts complete too. The "isn't attached"
  underline is gone; references of 3+ parts whose first part is no data source / database / schema get a wavy
  underline "No data source named 'x'." (with "Use a data source as x…", which attaches the picked one under that
  alias); an ambiguous slug is underlined with the ambiguity message. Marks only once the console's source is
  connected.
- **Guide card** step 2: "Write dataSource.database.table — e.g. asia32.postgres.users JOIN stage_mysql.shop.users —
  the data source name is its name in the explorer, in lowercase with _ for spaces (or quote it)" (with the
  console's own source names when known); step 1 says nothing needs attaching. **Example query** and **drag a
  table** insert `tableRef(...)`: `slug.database.table` (PG / MSSQL schema other than public / dbo → 4 parts; SQLite
  `slug.main.table`; a source without a plain slug → its quoted name). Dragging from another data source no longer
  attaches it. The own source's table inserts `schema.table`, or `slug.database.table` when the statement at the
  drop point runs across sources.
- **Explorer**: the tooltip of a SQL data source ends with "Use in SQL as <slug>".

- **OpenCode** (provider id `"opencode"`): `opencode run [--model provider/model] <prompt>` in an empty temp dir,
  with `OPENCODE_CONFIG_CONTENT={"permission":{"edit":"deny","bash":"deny","webfetch":"deny"}}`; prompts over
  24 000 characters are written to `request.md` in that dir and the model is asked to read it (Windows command
  lines are capped at 32 767 chars). Signed in = `$XDG_DATA_HOME/opencode/auth.json` (default
  `~/.local/share/opencode`) exists. Also found in `~/.opencode/bin`.

## v0.14 — in-app updates

| command | args | returns |
|---|---|---|
| update_status | – | UpdateStatus `{configured, currentVersion, platform}` |
| update_check | includePre | UpdateInfo `{version, currentVersion, notes, date, url}` \| null |
| update_download | – | null (emits `update-progress` `{downloaded, total}`) |
| update_install | restart | null (restart = relaunch now; Windows always relaunches) |
| update_open_page | url (must be a github.com/sepehr-dh99/data-trip/ page) | null |

- tauri-plugin-updater. The manifest is the `latest.json` asset of the newest non-draft GitHub release
  (pre-releases only with includePre). The minisign public key is compiled in from the build env
  `DATATRIP_UPDATER_PUBKEY` (CI: repository variable `TAURI_UPDATER_PUBKEY`); without it `configured` is false
  and checks are refused. CI signs update bundles only when the `TAURI_SIGNING_PRIVATE_KEY` secret exists
  (merging `src-tauri/tauri.updater.conf.json` → `bundle.createUpdaterArtifacts`).
- Settings `updates { auto, background, prerelease, skipped }`; the frontend (src/ui/updates.ts) checks 6 s
  after launch and hourly when the last check is older than a day; "Later" skips that version until a newer one.

## v0.15 — SQL files & help

Approved designs: `/home/claude/canvas/project/SqlFiles.dc.html` (R), `HelpCenter.dc.html` (S).
Backend `src-tauri/src/sqlfile.rs` (commands registered as `sqlfile::…`, state `sqlfile::SqlFileRuns`); frontend
`src/ui/sqlFiles.ts`, `src/ui/help.ts`, `src/ui/tour.ts`, content `src/help/articles.ts`, styles
`src/styles/files.css`, `src/styles/help.css`.

| command | args | returns |
|---|---|---|
| sql_file_read | path | TextFile `{text, mtimeMs, size, bom}` (max 8 MiB, else error `FILE_TOO_LARGE: …`; UTF-8 only; BOM removed) |
| sql_file_write | path, text, expectedMtimeMs: number\|null, bom: bool\|null | `{mtimeMs}` |
| file_mtime | path | FileStat `{mtimeMs, size}` \| null (missing) |
| run_sql_file | sessionId, path, options: SqlRunOptions, runId | SqlRunProgress (final) |
| run_sql_file_cancel | runId | null |

- The existing `read_text_file` / `write_text_file` (importers / export, v0.2 / v0.9) are unchanged; the file
  commands above are new names so their callers keep working.
- **sql_file_write**: atomic (temp file + rename, `export::write_text_atomic`), through a symlink to its target,
  the old file's permissions kept, BOM re-added when `bom`. With `expectedMtimeMs` and an existing file whose mtime
  differs (≥ 1 ms) → error `FILE_CHANGED: <name> was changed on disk …` (nothing written). mtimes are ms since the
  epoch.
- **run_sql_file**: SQL drivers only. A blocking thread reads the file line by line (never whole), splits it
  (`sqlfile::Splitter`: '…' / "…" / `…` / [..] quotes, -- and nested /* */ comments, PostgreSQL `$tag$` bodies and
  E'…', MySQL backslash escapes, `#` comments, `/*! … */` kept as content, client `DELIMITER x`; SQL Server lines
  `GO` / `GO n` end a batch, and a file containing GO is split on GO only; 0.7.0: a `;` inside an open BEGIN … END
  block is part of the statement — see "0.7.0 — compound statements"), counts the statements in a first pass,
  then streams them through a channel. Each statement runs with `Session::execute(sql, 1)` (no history). Options
  `SqlRunOptions { stopOnError, batchTx: number|null (statements per transaction; null/0 = auto-commit), singleTx }`:
  DataTrip sends `begin_sql` / `commit_sql` around batches (or the whole file); a failure inside a transaction rolls
  it back (`rolledBack` += the statements that had succeeded in it; the failure message says so) and singleTx stops.
  If the file contains its own BEGIN / COMMIT (`db::tx_control`), DataTrip commits what it opened and stops wrapping
  (note). MySQL DDL (implicit commit) ends DataTrip's transaction (note in singleTx). `stopOnError` → stops at the
  first failure. Events **`sqlfile-progress`** = `SqlRunProgress { runId, done, total|null, ok, failed, rolledBack,
  bytesDone, bytesTotal, elapsedMs, lastError: {line (1-based, where the statement starts), statement (first 200
  chars, whitespace collapsed), message}|null, finished, cancelled, stopped: string|null (why it ended early),
  note: string|null }`: at most every 120 ms, plus one event per failure (with `lastError`) and a final one
  (`finished`). Cancel: sets the flag and `Session::cancel` (the running statement), an open transaction is rolled
  back, `cancelled: true`.
- **Frontend runs on a dedicated session** (`open_session(connId, database)`, closed afterwards), so the console's
  transaction mode / running statements are not involved.

### SQL files (board R)
- Keymap actions `saveFile` (Mod-S), `saveFileAs` (Mod-Shift-S), `openFile` (Mod-O), `help` (F1) in all presets.
  Menu command ids: `saveFile`, `saveFileAs`, `exportSelection`, `openFile`, `runSqlFile`, `help`, `welcomeTour`
  (macOS menu: File › Open SQL file… / Save / Save as… / Export selection as .sql… / Run SQL file on a data source…,
  Help › DataTrip help / Welcome tour). Mod-S with the result grid focused still submits grid edits (the grid
  handles it first).
- **File ▾** (first button of a console's capsule controls): Save, Save as…, Export selection as .sql… ("Export
  console…" without a selection), Open SQL file…, Run SQL file on a data source… (this console's data source /
  database), Recent files (settings `files.recent`, max 10; also a "Recent files" group in ⌘K).
- **Binding** (`ConsolePane.file: FileBinding`): `bind(path, text, mtimeMs, bom)` sets the tab title to the file
  name (`TabPane.filePath`; `autoName` = the file name, tooltip `<path> — <data source>`), the saved baseline and
  the line-ending style (CRLF kept on save). ● (`dirty`) = editor text ≠ last saved / loaded text (debounced
  120 ms). ⌘S writes back with `expectedMtimeMs`; `FILE_CHANGED` → confirm Overwrite (writes without the check) or
  Cancel (shows the banner). Save as (native save dialog) writes without the check and rebinds. Saving remembers
  the file's target (`files.targets[path] = {connId, database}`, max 200) and adds it to recents. Closing a dirty
  file console asks first.
- **Changed on disk**: on window focus / visibility and tab activation, `file_mtime`; a different mtime → read the
  file; same text → silently adopt; else banner "<name> changed on disk since you opened it." **Reload from
  disk** (one undoable change), **Keep mine** (adopts the disk mtime: the next save overwrites), **Compare** (new
  console "<name> (on disk)", editor read-only via `EditorState.readOnly`, info banner; Save as makes it a normal
  file console). Missing file → banner "was moved or deleted" with Save it again / Save as… / Dismiss.
- **Open** (⌘O, File ▾, menu, palette): native open dialog (filters .sql/.txt, all files) → an open console of that
  path is activated instead → `sql_file_read` (`FILE_TOO_LARGE` → offer Run SQL file) → "Open <name>" picker
  (path · size · statement count; "Run it against": the remembered target, the current console's, the explorer
  selection, then every SQL data source, connected first; a Database select for connected servers with several
  databases; "Remember for this file") → `openConsole(connId, {sql, database, title: name})` + `bind`. A recent file
  with a remembered target opens directly.
- **Drop**: window capture-phase `dragenter/over/leave/drop` for `Files` (the window keeps `dragDropEnabled:false`;
  in-page table drags are untouched): overlay "Drop to open as a new console"; .sql/.txt files ≤ 8 MiB are read
  with `File.text()` and opened (picker without "Remember") as **unbound** consoles named after the file; toast
  "Opened a copy — use Save as to choose where it's saved".
- **Workspace**: `WsConsole.file?: {path, mtimeMs, dirty} | null`. On restore the file is read again: same mtime →
  that text is the baseline; changed → banner (baseline = disk text when the console had unsaved changes).
- **Run SQL file** (explorer data source menu "Run SQL file…", File ▾, File menu, palette): open dialog → data source
  (the console's / the explorer's; from the menu or palette with a console: that console; else the picker) → the
  panel at the bottom of a console of that data source and database (the active one if it matches, else a new
  console "run <name>"): options (Stop on first error; One transaction per [500] statements — default on; Run in a
  single transaction), production / read-only warning, **Run** → progress bar, done / total, ✓ ok, ✕ failed,
  ↺ rolled back, elapsed and time left, failures "✕ line N <statement> — <message>" (max 1000 listed), notes;
  **Stop** → `run_sql_file_cancel`; finished → Run again / Close (+ toast when the console isn't active).

### Help (board S)
- **Help center** (`openHelp(id?)`; F1, the "?" in the sidebar toolbar, Help › DataTrip help, ⌘K "Help"): dialog
  with search (all words must match title / lead / body / keywords; title hits first), the topic list of the
  board (Getting started, Connect to a database, Consoles & running SQL, Results, editing & export, SQL files,
  Cross-source queries, AI assistant, Vault, SSH & OIDC, Kafka & Redis, Keyboard shortcuts, Troubleshooting; a
  topic with several articles lists them under it), and the article view (crumb, title, lead, body, **Try it**
  button — a command id or "open a new console with this SQL" —, **Copy example** for the first code block,
  Related links). Esc closes (first clears the search), F1 toggles, ⌘F focuses search. "Keyboard shortcuts" is
  generated from `ACTIONS` with the current bindings.
- **Content** (`src/help/articles.ts`): Markdown subset rendered to DOM nodes only (no innerHTML): `##`/`###`,
  paragraphs, `- ` lists, `1. ` numbered steps, `> ` tips, ```sql blocks (small highlighter using the
  `--syn-*` colors), `` `code` ``, `**bold**`, `[text](#article-id)`, `{key:actionId}` (current shortcut),
  `{bind:Mod-S}`, `{modkey}`.
- **Help from errors**: `ERROR_HELP` (regex → article id, some only for Vault data sources) + `errorHelpButton(msg,
  {vault})` → "? What does this mean?" opening a compact popover (crumb, title, lead, body, "Open the full
  article ↗", related). Used in the console error view, the connection dialog's Test / Save errors and the Kafka
  topic error view.
- **? hints** (`helpHint(articleId, tip)`): native tooltip with one line; click → the popover with the tip on top.
  Connection dialog: Security protocol, Bootstrap servers (Kafka), SSH tunnel, Vault profile, Sentinel nodes,
  Master name; Vault profiles: OIDC Mount path and Role.
- **Welcome tour** (`src/ui/tour.ts`): 4 steps anchored to the explorer tree, the visible console's gutter (else
  Run / New console), the ⌘K pill and the ? button; spotlight ring + card (Step n of 4, Next / Done, Skip tour; Esc
  skips, ←/→). Shown ~0.9 s after the first launch while `settings.help.tourDone` is false and no dialog is open;
  finishing or skipping sets it. Help › Welcome tour (and the help center's footer link) restarts it.
- Settings additions: `files { recent: string[], targets: Record<path, {connId, database}> }`, `help { tourDone }`.

## v0.15 — AI, safeguards, error positions

| command | args | returns |
|---|---|---|
| ai_models | provider, baseUrl: string\|null, refresh: bool\|null | AiModels `{ models: {id, label?, note?}[], source: string, error?: string }` |

**Cross-source AI requests** (frontend `src/ui/aiCross.ts`, pure; node tests `node scripts/test-ai-context.mjs`;
the single-source helpers moved from `ai.ts` to the pure `src/ui/aiContext.ts`, re-exported by `ai.ts`).
- Every request's `schemaContext` starts with "Data sources you can use …": one line per SQL data source — its SQL
  name (`sourceRef`: slug, or quoted name), driver, and for the console's own source "this console · current
  database X". Names only, no schema. Sources AI is blocked for (production, `blockProd`) are left out.
- `detectCrossSource(text, sources, sqlUses)` over cached explorer metadata only: another source's slug (≥ 3 chars,
  not generic) or quoted exact name in the request; a table (≥ 4 chars) named in the request that only another source
  has (only once the own schema is loaded; tables compared without a plural "s"); a non-system database (≥ 3 chars)
  only another server has; the sources the SQL being refined / fixed already reads from (`routeStatement`). Words
  like "across / between … sources|databases|servers", "cross-source", "federated" make it explicit (then a table
  named in the request picks a source even when the own source has one of that name).
- Cross mode (`AiRequest.crossSource: true`): the involved sources are connected and introspected lazily (explorer
  connect + `ensureDb`, attached database or the default); `buildCrossContext` sends the cross-source rules
  (`source.database.table` / `source.database.schema.table`, slug or quoted exact name, SQLite outer query —
  strftime, `||`, no ILIKE, LIMIT —, alias every table, filters on one table get pushed down, one read-only SELECT)
  with a short example over the involved sources, then each source's tables as `CREATE TABLE
  source.database[.schema].table (…)` (columns quoted the SQLite way). The 25-table budget is split: each source
  gets an equal share of what it wants (v0.12 picking rules per source), leftovers go to sources wanting more; the
  rest of each source is a names-only line. Samples (when allowed) only from the own source. The backend prompt then
  says: write ONE cross-source SELECT following the rules if the request needs other sources, else a normal
  `<dialect>` query.
- Prod sources: a blocked source the request names (or its SQL uses) → the request is refused in the prompt box
  ("“X” is a production data source and “Block AI for production data sources” is on …"); a blocked source matched
  only by a table / database → excluded, with a warn chip "X: AI blocked".
- Chips: "Across: a · b" (tooltip: why each source was picked), "Tables: src.table, …(from each source)".
- Check before showing (`checkCrossSql`, with the console's RouteContext): ambiguous / unknown data source names,
  `source.table` without the database (non-SQLite), tables without a data source in a cross-source query (CTE names
  excepted), non-SQLite syntax in the outer query (ILIKE, `::`, NOW(), DATE_TRUNC, EXTRACT, INTERVAL, GETDATE,
  DATEADD…, TOP, ISNULL, TO_CHAR / DATE_FORMAT, FETCH FIRST), writes, blocked sources, and a query that doesn't read
  from a source the request named. Problems → ONE automatic `refine` request "DataTrip checked this cross-source query
  … found: …. Fix exactly these problems …"; what is still wrong afterwards → info toast after insertion.

**Model catalogs** (`ai_models`, cached 10 min per provider + base URL; `refresh` reloads; failures with no models
aren't cached). Never rejects for provider problems: `error` says what went wrong.
- opencode: `opencode models` (run like the generation CLIs: no shell, AppImage env cleaned, PATH search, empty temp
  dir, 15 s) — every output line that is a single `provider/model` token; banners / warnings skipped.
- codex: `codex debug models` (experimental) — JSON → every object's `slug` / `id` / `model` string (label from
  `display_name`; `visibility: "hide"` skipped), else lines that look like model ids. Not available / empty → the
  top-level `model` of `$CODEX_HOME/config.toml` (default `~/.codex`; note "from config.toml") + suggested models
  (note "suggested"): gpt-6.2-sol, gpt-6.2-astra, gpt-6.1-sol, gpt-6-luna (Codex docs, Nov 2026).
- claude: the aliases sonnet, opus, haiku, opusplan (note "alias") + claude-opus-5-5, claude-haiku-5-5 ("pinned").
- openai: GET `{baseUrl or https://api.openai.com/v1}/models` with the stored key → `data[].id`, sorted.
- ollama: `/api/tags`.
- Settings › AI assistant › Model is a searchable picker: "Default" (= "", provider default), the catalog (OpenCode
  grouped by the provider prefix), a typed value kept as a custom model ("Use “x”"), ↻ reloads, the line under it
  shows "N models · from `opencode models`" or the error. The prompt box's provider chip shows the chosen model
  ("Codex · gpt-6.2-sol", "OpenCode · default model").

**Connection safeguards** (frontend, `console.ts`).
- Settings `data.idleDisconnectMinutes`: 5 | 15 | 30 | 60 | 120 | 0 (never), default 15; Settings › Data & history
  "Disconnect idle consoles after" (select). Every 30 s, a SQL / Redis console (not Kafka) whose session is open,
  with no run / typing / focus-in for that long, not running, auto-commit, no typed BEGIN / START TRANSACTION /
  SAVEPOINT (Redis MULTI) without COMMIT / ROLLBACK (/ EXEC, DISCARD) since, no AI request running and its editor not
  focused in a focused window → `close_session`. The next run (or paging, Load more, edits, count) reopens it via
  `ensureSession` (search_path re-applied). Status text and tab tooltip: "Disconnected after 15 min idle — reconnects
  on next run" (`TabPane.statusHint`).
- Editor hibernation: consoles in most-recently-used order (activation / focus / wake); only the 10 most recent keep
  a CodeMirror `EditorView`. `SqlEditor.hibernate()` keeps the `EditorState` (text, undo history, selection, pending
  AI text, error mark) and a scroll snapshot and destroys the view; `state`, `getText()`, statements, cursor, edits
  (`dispatch` applies to the saved state), undo / redo keep working; anything needing the view (`focus`, `cmView`,
  coordinates) recreates it first (`wake()`, inserted as the container's first child, scroll restored). Not while
  the console is visible or its AI request runs; the AI prompt box is closed first. Result grids are kept as they are.

**Error positions**.
- `AppError` serializes `{ message, position?, line? }` (fields only when known; messages unchanged): PostgreSQL —
  `PgDatabaseError::position()` `Original(n)` → `position` (1-based character of the executed SQL); MySQL — "… near
  '<rest>' at line N" → `line`, and `DbConn::execute` locates `<rest>` from that line on → `position`
  (`near ''` → the statement's end); SQL Server — tiberius `TokenError::line()` → `line`. The frontend `api` keeps
  them on the thrown `Error` (`err.position`, `err.line`).
- Console: a failed statement run from the editor is found in the document (the copy at / nearest the caret); the
  position (code points → UTF-16; the pager's wrapper offset removed) or line maps to the document; the token there
  (word, quoted name / literal, else one character; at the end: the last token) gets a red wavy underline with the
  message on hover (`SqlEditor.setErrorMark`), and the error view gets **Go to error · line L, column C** (caret
  there). Cleared by any edit and on the next run. Cross-source and Redis / Kafka errors get none.

## v0.16 — parameters, explain, sessions, snippets, production safety

Approved designs: `/home/claude/canvas/project/ParamsExplain.dc.html` (U), `OpsSafety.dc.html` (W). Frontend only
except two model fields and two macOS menu items; **no new commands**. Pure logic with node tests
(`node scripts/test-ops.mjs`): `src/ui/params.ts`, `explainPlan.ts`, `sessionsData.ts`, `snippets.ts`, `prodSafety.ts`.
UI: `paramsPopover.ts`, `explainView.ts`, `consoleOps.ts` (console glue), `sessionsPane.ts`, `opsDialogs.ts`,
`opsEditor.ts` (CodeMirror), `snippetSettings.ts`, `prodUi.ts`; styles `src/styles/ops.css`.

### Model
- `ConnectionConfig.production: ProductionOptions | null` (`#[serde(default)]`; mirrored in `types.ts`):
  `{ enabled: bool (default false), color: string|null ("#FF1A3C", "#ff9f0a", "#bf5af2", "#0a84ff", "#30d158"),
  confirmWrites: bool (default true), typeNameForDrop: bool (default true) }`. Stored verbatim, enforced by the
  frontend. The dialog writes null until the switch was ever turned on.
- Settings: `snippets { user: Snippet[], hidden: string[] (built-ins removed), expandKey: "tab"|"enter"|"space",
  inCompletion: bool }`, `Snippet { abbr ([A-Za-z_][A-Za-z0-9_]{0,31}), name, body, dialects: ("postgres"|"mysql"|
  "mssql"|"sqlite")[] }`; `explain { analyze (false), buffers (false) }`.
- Workspace: `WsConsole.params?: { remember, values: Record<key, {kind: "text"|"number"|"date", value, isNull}>,
  at }` (only saved while "Remember values for this console" is on).
- `TabPane.kind` gains `"sessions"` (not restored on launch). Menu command ids: `explain`, `sessions`, `snippets`
  (macOS menu: Console › Explain plan, Tools › Sessions & locks). Keymap action `explain` (Mod-Alt-E, all presets).

### Query parameters (board U)
- Detection (`scanParams`, per statement, SQL drivers only; none for Redis / Kafka): `:name` everywhere — not `::`,
  not `:=`, not directly after an identifier character / `]` / `)` / quote (`arr[lo:hi]`); `?` for MySQL, SQLite,
  SQL Server (never PostgreSQL: `?|` JSON operators), SQLite `?NNN` numbered; `$n` for PostgreSQL. Skipped: strings
  (MySQL / `E'…'` backslash escapes), quoted identifiers, `--` / `#` (MySQL) / nested `/* */` comments, `$tag$`
  bodies, and statements starting with PREPARE / CREATE FUNCTION / PROCEDURE / TRIGGER. Keys: `:name`, `$n`, and
  positional `?1…` numbered across one run. Tokens are highlighted in the editor (`cm-sql-param`).
- Inference (`describeParams`, cached explorer schema only): `col op :p`, `:p op col`, `col IN (…, :p`,
  `col BETWEEN :a AND :b`, `SET col = :p`; aliases from FROM / JOIN / UPDATE / INTO → `table.column · type`, kind
  number / date / text from the type.
- Running a statement (or Run all / gutter ▶ / Explain) with parameters opens **Run with parameters** under it
  (fixed-position popover): label + hint, text / number / date, value, NULL toggle, validation (number
  `^[+-]?…$`; date `YYYY-MM-DD[ hh:mm[:ss[.ffffff]]][zone]`; empty number / date → "Enter a value or choose NULL";
  empty text allowed), "Remember values for this console" (+ "last used N min ago"), Cancel Esc, Run ↵ / ⌘↵.
- **Binding = literal substitution in the frontend** (decision: the drivers run statements through the simple
  query protocol — sqlx `raw_sql`, tiberius `simple_query` — and real binds would need typed values per driver,
  PostgreSQL casts to the compared column's type, and would not survive the pager wrapper or cross-source routing
  without backend changes CI can't verify here). `paramLiteral`: NULL → `NULL`; number → validated text, negative in
  parentheses (`x - (-1)`); date → quoted string; text → PostgreSQL `'…'` (`''` doubled) or `E'…'` with `\\` doubled
  when it has a backslash; MySQL `'…'`, or `_utf8mb4 X'<hex>'` when it has a backslash / control character (safe with
  and without NO_BACKSLASH_ESCAPES); SQL Server `N'…'`; SQLite `'…'`; NUL characters refused. Cross-source statements
  are substituted in the SQLite dialect. The substituted text goes through paging, Count rows, Load more, history.
- Result: chips `:id = 1042` above the result + **Edit parameters** (re-runs the original); a NULL compared with
  `=` / `<>` / `!=` adds "A comparison with NULL is never true … write col IS NULL instead". Errors map back to the
  original text (`mapParamError`: position through the substitution edits and the pager wrapper) for the underline;
  the error view and Fix with AI get the original statement.

### Explain (board U)
- `explain` (⌥⌘E / Ctrl+Alt+E in the editor or outside text fields; console capsule **Explain**; Console menu; ⌘K):
  the statement at the cursor (first of a selection; parameters asked first; not for cross-source / Redis / Kafka).
  Statements: PostgreSQL `EXPLAIN (FORMAT JSON[, ANALYZE[, BUFFERS]])`; MySQL `EXPLAIN FORMAT=JSON`, with ANALYZE on
  8.0.18+ (not MariaDB) `EXPLAIN ANALYZE` (text tree); SQLite `EXPLAIN QUERY PLAN` (tree from id / parent); SQL Server
  `SET SHOWPLAN_XML ON` / statement / `SET SHOWPLAN_XML OFF` as separate executes (estimated plan; RelOp PhysicalOp /
  EstimateRows / EstimatedTotalSubtreeCost / Object / Predicate, MissingIndex → hint). DDL is refused.
- ANALYZE of a write (`classifyStatement`) asks first and runs `BEGIN` (MySQL `START TRANSACTION`) … `ROLLBACK`; in a
  manual / typed transaction `SAVEPOINT dt_explain` … `ROLLBACK TO SAVEPOINT dt_explain` + `RELEASE`. The switches
  persist in `settings.explain`; toggling them in the plan header re-explains.
- Plan view (result item "Plan"): ANALYZE banner, header (info: EXPLAIN ANALYZE · execution · planning · time; ANALYZE
  / BUFFERS switches; Tree / Raw; Copy plan), hint line, tree (node + relation / index, detail line; rows est → actual
  with `×N under/over` when ≥ 10×; self time — inclusive `Actual Total Time × loops` minus children — or share of self
  cost; cost; slowest node badge), details of the clicked node. Raw: PostgreSQL text plan rendered from the JSON,
  MySQL JSON / tree text, SQLite tree, SQL Server XML. Hint (`planHint`): the full scan (Seq Scan, MySQL ALL / Table
  scan, SQLite `SCAN t`, SQL Server Table / Clustered Index Scan) with the largest share, when dominant (slowest or
  ≥ 30 %) and large (≥ 10 000 rows scanned; SQLite always), with a column from its filter (else the statement's
  WHERE) → text + `CREATE INDEX idx_<table>_<col> ON <schema.table> (<col>);` (SQL Server: its MissingIndex).

### Sessions & locks (board W)
- Explorer data source menu **Sessions & locks** (SQL sources), Console menu, ⌘K → a tab (`SessionsPane`) per data
  source with its **own session** (`open_session(connId, null)`, closed with the tab). SQLite → "doesn't apply".
- Queries (`sessionQueries`): PostgreSQL `pg_stat_activity` + `array_to_string(pg_blocking_pids(pid), ',')`, duration
  from query_start (active) / xact_start (idle in transaction) / state_change, `pid = pg_backend_pid()` = self,
  non-client backend_type = background. MySQL `information_schema.PROCESSLIST` (Sleep → idle, Query → active, Daemon
  / Binlog → background, `CONNECTION_ID()` = self) + `INNODB_TRX` (sleeping with a transaction → idle in transaction)
  + lock waits from `sys.innodb_lock_waits`, else `performance_schema.data_lock_waits`, else
  `information_schema.INNODB_LOCK_WAITS` (first that works). SQL Server `sys.dm_exec_sessions` + `dm_exec_requests`
  (+ `blocking_session_id`) + `dm_exec_sql_text`, user processes, `@@SPID` = self.
- UI: columns pid · user · application · state (dot, `blocks N` / `this tab` badges) · duration · waiting on · query;
  Active only, Hide idle, search; Auto-refresh 2 / 5 / 10 s (default 5, only while visible); lock chain banner
  (`lockChains`: roots that block and wait for nobody listed, largest first; cycles reported) with Select blocker;
  row details with the full query, Copy query, **Cancel query** / **Kill session** → confirmation with the exact
  command: PostgreSQL `SELECT pg_cancel_backend(pid)` / `pg_terminate_backend(pid)`, MySQL `KILL QUERY pid` /
  `KILL pid`, SQL Server `KILL pid` (no cancel). The tab's own session is disabled; pids must be digits.

### Snippets (board W)
- Built-ins: sel, selw, cnt, ins, upd, del, j, lj, gb, ob, selc, today, lim (PG / MySQL / SQLite), top (SQL Server),
  locks (PostgreSQL). A user snippet with a built-in's abbreviation replaces it (Reset to built-in), hidden
  built-ins are removed (Restore built-in snippets).
- Expansion (SQL consoles): the expand key (Tab default) with completion closed and a word before the caret (line
  start / after whitespace, `(`, `,`, `;`; not in a string, comment or after `.`) equal to an abbreviation for the
  console's dialect; with completion open Tab accepts a selected snippet item (items: label = abbreviation, detail
  `{} name`, info = body). Bodies become CodeMirror `snippet()` templates: `$TABLE` → `${1:table}`, `$COLUMN` →
  `${2:column}` (repeats linked), `$CURSOR` → `${3}`, `$SELECTION` → the text the typed abbreviation replaced, `$DATE`
  → `'YYYY-MM-DD'` (unquoted inside quotes), braces escaped. A first `$TABLE` / `$COLUMN` field (or the caret after
  FROM / JOIN / INTO / UPDATE) opens completion; inside a selected `table` / `column` field it lists the cached tables
  / the statement's columns unfiltered. Settings › **Snippets**: list, editor (abbreviation, description, body,
  placeholder chips, dialects), Expand with Tab / Enter / Space, Show in completion.

### Production safety (board W)
- Connection dialog section **Production data source** (switch, color, Confirm before writes, Type the data source
  name for DROP / TRUNCATE, explorer preview). Marked sources: explorer `PROD` tag in the color, ⌘K detail "· PROD",
  a `PRODUCTION · <name>` bar at the top of their consoles (note: writes ask / DROP & TRUNCATE ask / no confirmation).
- Before running (after parameters): writes among the statements that run natively (`classifyStatement`: INSERT /
  REPLACE / UPSERT, UPDATE, DELETE, MERGE, SELECT … INTO, data-modifying WITH, EXPLAIN ANALYZE of a write, DDL — CREATE
  / ALTER / DROP / TRUNCATE / RENAME / GRANT / REVOKE / COMMENT —, CALL / EXEC / DO / COPY …) need confirmation when
  `confirmWrites`, or when destructive (DROP / TRUNCATE) and `typeNameForDrop`. One write → dialog: data source ·
  database, statement kind, table, filter (UPDATE / DELETE; "(no WHERE clause)" in red), **Affects** filled in later
  from an estimate (PostgreSQL `EXPLAIN (FORMAT JSON)` Plan Rows — ModifyTable's input —, MySQL `EXPLAIN` rows,
  DROP / TRUNCATE `pg_class.reltuples` / `information_schema.TABLES.TABLE_ROWS`; only with an open auto-commit
  session and no typed transaction, 4 s cap), warning (no WHERE / data removed permanently), the statement, and the
  typed name when required. Several → one summary dialog. Cancel → nothing runs. When the production dialog applies,
  Settings › Confirm risky statements is not asked as well (otherwise it still applies).
- AI: `isProdConnection` = marked production first; the name / folder "prod" and read-only heuristic stays as the
  fallback; the refusal names the reason ("is marked as a production data source").
- Not covered by the confirmation: grid edits (apply_edits), Run SQL file (keeps its own production warning) and
  Redis / Kafka consoles. (v0.17: grid edits, Redis and Kafka are covered now — see "v0.17 — gap fixes (safety
  coverage…)".)

## v0.16 — value viewer, DDL, import, table designer

Approved designs: `/home/claude/canvas/project/ValueDdl.dc.html` (T), `ImportDesign.dc.html` (V). Backend
`src-tauri/src/ddl.rs` + `ddlgen.rs` (std-only text assembly, `rustc --edition 2021 --test src/ddlgen.rs`),
`import.rs` + `importfmt.rs` (std-only parsing / conversion / SQL, `rustc --edition 2021 --test src/importfmt.rs`),
state `import::ImportRuns`; one new session job `Job::Params { sql, params }` (`Session::exec_params`, rows affected;
refused on read-only; `DbConn::exec_edit` is now pub). Frontend `src/ui/valueViewer.ts` + `valueFormat.ts` (pure),
`ddlPane.ts`, `designerPane.ts` + `designerSql.ts` (pure), `importWizard.ts`, `sqlHighlight.ts` (pure), glue
`dataTools.ts` / `dataActions.ts`, styles `src/styles/data.css`; node tests `node scripts/test-data-tools.mjs`.

| command | args | returns |
|---|---|---|
| get_ddl | sessionId, request: DdlRequest | string (the CREATE statement(s), ends with "\n") |
| table_extras | sessionId, schema: string\|null, table | TableExtras |
| import_preview | path, format: ImportFormat\|null, checkTypes: (string\|null)[]\|null | ImportPreview |
| import_run | sessionId, path, request: ImportRequest, runId | ImportProgress (final; events `import-progress`) |
| import_cancel | runId | null |

### Cell value viewer (frontend only)
- A panel docked right of the ResultGrid (`.grid.vv-open`, width min(452px, 46%)); follows the selected cell (the
  grid calls `viewer.update()` from `updateBar`). Opens on double-click of a cell that `wantsViewer` (string longer
  than 120 chars or with a line break, json/jsonb column, `{…}`/`[…]` that parses, binary column; other cells keep the
  inline editor), ⇧↵ with the grid focused, or the cell menu **Open value** (⇧↵). Esc closes it.
- Modes Text | JSON | Hex; default Hex for bytea/BLOB/binary/varbinary/image or `0x…` values, JSON for json columns or
  parseable JSON, else Text; a mode picked by hand sticks while the selection stays in that column. JSON uses its own
  parser (numbers kept verbatim), 2-space pretty lines with ▾/▸ fold per container, Fold all (= every container
  under the root) / Unfold all; Wrap (remembered, localStorage `dt.viewer.wrap`); size (UTF-8 bytes) + line count;
  Copy (whole value). Caps: 2 MB of text, 20 000 JSON lines, 64 KB of hex (notes say so); binary cells carry the first
  4 KB (v0.1 wire rule) — noted.
- ✎ Edit (editable results only; not binary, not > 2 MB): CodeMirror `TextEditor` with JSON colors while valid; JSON
  (json column or JSON mode) is validated live (`✕ message · line L, column C`, Save disabled). **Save to grid**
  (⌘↵) → the grid's `setCell(ri, c, parseValue(...))`: a pending edit, Submit / Revert as before. A value that was
  single-line is stored compacted (numbers verbatim), otherwise as typed.

### Show DDL
- `DdlRequest { kind: "table"|"view"|"materialized"|"function"|"procedure"|"sequence"|"index", schema, name, arguments?
  (routine overload, as introspected), table? (indexes), options: { indexes, comments, qualified } }` (options default
  true). Runs catalog queries with `Session::execute` on the explorer session of that database (no history).
- PostgreSQL: CREATE TABLE built from pg_attribute (format_type, NOT NULL, pg_get_expr defaults, identity PG10+,
  generated PG12+, non-default collation), pg_get_constraintdef (p, u, c, x, f), `PARTITION BY` (pg_get_partkeydef),
  UNLOGGED, indexes not backing a constraint via pg_get_indexdef, COMMENT ON TABLE / COLUMN; views
  `CREATE OR REPLACE VIEW … AS` pg_get_viewdef, materialized views (+ indexes); functions / procedures
  pg_get_functiondef (+ COMMENT ON FUNCTION); sequences from pg_sequence (PG10+) + OWNED BY; foreign tables noted.
  Unqualified: DataTrip's own names are bare and `ON schema.` of index defs / the routine header are stripped.
- MySQL: SHOW CREATE TABLE / VIEW / FUNCTION / PROCEDURE (routines wrapped in `DELIMITER ;;`), MariaDB SHOW CREATE
  SEQUENCE; indexes from information_schema.STATISTICS. Indexes off = plain / FULLTEXT / SPATIAL KEY lines dropped;
  comments off = ` COMMENT '…'` clauses removed; qualified = `` `db`. `` inserted before the object name.
- SQL Server: built from sys.columns / identity_columns / default_constraints / computed_columns / key_constraints /
  foreign_keys / check_constraints / indexes (INCLUDE, filter, columnstore; XML / spatial noted) and MS_Description
  (sp_addextendedproperty); views / procedures / functions / triggers OBJECT_DEFINITION (NULL → encrypted or no VIEW
  DEFINITION permission); sequences from sys.sequences; PK / UQ indexes as ALTER TABLE … ADD CONSTRAINT.
- SQLite: sqlite_master.sql of the table / view, its indexes (when on) and triggers; automatic indexes noted.
- UI: explorer menus of tables / views / materialized views, routines, sequences and index rows get **Show DDL**
  (hint = the shortcut); action `showDdl` (default Mod-Alt-D in every preset; acts on the explorer's selected row, else
  the active console's table; not while typing in a text field), command id `showDdl` (File menu, palette). A tab
  `TabPane.kind "ddl"` titled `<name> — DDL` (an open one for the same object is focused and reloaded): header path +
  kind · data source, toggles (Indexes only for tables / materialized views; Comments and Schema-qualified disabled for
  SQLite), Copy, **Open in console** (new console on that database, not run, toast); body = numbered, highlighted
  lines starting with `-- db.schema.name · kind · source (driver)`; footer "Read from the catalog · N lines · HH:MM".
  DDL and designer tabs are not restored on launch (workspace `active` index counts saved tabs only).
  Note: macOS reserves ⌥⌘D for "Hide Dock" — remap in Settings › Keymap if it doesn't reach the app.

### Table designer
- Explorer: schema rows (and MySQL / SQLite database rows) › **New table…**; table rows › **Edit table…**; command ids
  `newTable`, `designTable` (palette / File menu use the explorer selection or the active console). A tab
  `TabPane.kind "design"` ("<table> — Design" / "New table — Design").
- Loaded from the explorer's introspection (columns, PK, indexes, FKs) plus `table_extras`: `TableExtras { comments
  (column → text), defaultConstraints (MSSQL column → constraint name), autoIncrement (identity / AUTO_INCREMENT
  columns; "*" = SQLite AUTOINCREMENT), fkOnDelete (fk → action, NO ACTION omitted), createSql (SQLite), tableComment }`
  (each part best-effort).
- Columns grid: name, type (free text + ▾ per-dialect list `TYPE_LISTS`), Not null, Default (SQL expression; true /
  false → 1 / 0 outside PostgreSQL, now() → SYSUTCDATETIME() / CURRENT_TIMESTAMP), PK (sets Not null), comment;
  ▲▼ reorder, ✕ drop (new rows are removed), ↺ restore; rows marked new / changed / dropped. Indexes (name, columns as
  typed, unique; the PK index is read-only) and Foreign keys (new: name, columns, referenced table + columns, ON DELETE;
  existing: drop / restore only; "Referenced by" from explorer metadata).
- SQL (`designSql`, `src/ui/designerSql.ts`): new table → CREATE TABLE (+ PRIMARY KEY, FK constraints; MSSQL
  `CONSTRAINT PK_<t>`), CREATE INDEX, comments (PG COMMENT ON, MSSQL sp_addextendedproperty, MySQL inline COMMENT,
  SQLite note). Existing: dropped FKs / indexes first, then per column — PG ADD / DROP / RENAME COLUMN, ALTER COLUMN
  TYPE … USING col::type, SET / DROP NOT NULL, SET / DROP DEFAULT, COMMENT ON COLUMN; MySQL ADD COLUMN … AFTER / FIRST,
  RENAME COLUMN (rename only), CHANGE / MODIFY COLUMN with the full definition (AUTO_INCREMENT and COMMENT kept),
  reorder via MODIFY … AFTER; MSSQL ADD … NULL|NOT NULL [CONSTRAINT DF_<t>_<c> DEFAULT …], drop the default constraint
  before DROP COLUMN / a default change, sp_rename for columns / indexes / the table, ALTER COLUMN type NULL|NOT NULL,
  sp_add/update/dropextendedproperty; PK change (DROP CONSTRAINT <pk name> + ADD PRIMARY KEY; MySQL DROP PRIMARY KEY,
  ADD PRIMARY KEY); new / changed indexes (changed = drop + create; renamed only → ALTER INDEX … RENAME / RENAME INDEX /
  sp_rename); new FKs; table rename last. Identifiers quoted only when needed. Reorder on PG / MSSQL → note only.
  SQLite: ADD COLUMN (unless PK or NOT NULL without default), RENAME COLUMN, DROP COLUMN, indexes in place; type / NOT
  NULL / default / PK / order / FK changes → the rebuild: `PRAGMA foreign_keys = OFF; CREATE TABLE <t>_new (…);
  INSERT INTO <t>_new (kept cols) SELECT original names FROM <t>; DROP TABLE <t>; ALTER TABLE <t>_new RENAME TO <t>;`
  recreate indexes, `PRAGMA foreign_keys = ON;` (INTEGER PRIMARY KEY AUTOINCREMENT kept).
- Apply… → confirmation (statements, data source · dialect · production flag; MySQL: "commits each DDL statement on
  its own…") → a dedicated session (`open_session`, closed afterwards) runs `BEGIN` / `BEGIN TRANSACTION`, the
  statements via `execute` (so they are in the history), COMMIT; any error → ROLLBACK, the message and the failing
  statement are shown. MySQL: no transaction, stops at the first error. SQLite PRAGMAs run outside the transaction.
  Then `store.refreshDb` and the design reloads ("✓ Applied N statements in X ms · table reloaded"). Read-only data
  sources: Apply disabled.

### Import data
- `ImportFormat { kind: "csv"|"json"|"ndjson"|null, delimiter, quote ("" = none, null = "), header, encoding:
  "utf8"|"utf16le"|"utf16be"|"latin1"|null, nullText, dateFormat, flatten }` — null = detect. Detection (first 1 MiB):
  BOM / valid UTF-8 / UTF-16 without BOM (zero-byte pattern) / else Latin-1 (Windows-1252, note); kind by extension
  (.csv .tsv .tab .txt .json .ndjson .jsonl) then content (`[` → array, `{` → NDJSON); delimiter among , ; Tab | with
  the most consistent field count over ≤ 40 complete records; header = first row has no empty / duplicate / numeric /
  date values.
- CSV parser (`importfmt::CsvParser`, streaming): quoted fields with doubled quotes, delimiters and line breaks inside
  quotes, CRLF / LF / CR, BOM dropped by the decoder, blank lines skipped, records keep their 1-based start line;
  unterminated quote reported. JSON arrays are split element by element (`JsonArraySplitter`) and parsed with
  serde_json; NDJSON line by line. JSON objects: nested objects → `a.b` columns when flatten (default), arrays / other
  objects → JSON text, null → NULL; columns = union of keys in the sample, in first-seen order.
- NULL rules: empty field (CSV) is NULL; a value equal to nullText is NULL (JSON: only nullText).
- `ImportPreview { format (effective, all set), columns, rows (first 50), lines, sampleRows (≤ 1000), totalRows (exact
  when the whole file fit in 1 MiB) | null, estimatedRows, fileSize, warnings (one column → "delimiter is probably
  wrong", ragged rows, undecodable characters, Latin-1 mojibake → "most likely UTF-8", header off, unterminated quote,
  bad JSON records), encodingNote, inferred: { kind: int|bigint|decimal|bool|date|timestamp|json|text, maxLen,
  precision, scale, nullable }[], checks: (ImportCheck|null)[] }`. `checkTypes[i]` = target type of source column i:
  each sample value is converted; `ImportCheck { value, line, message, bad (count), fix: { label, kind:
  "dateFormat"|"nullText", value } | null }` — fix = the first of `DATE_CANDIDATES` parsing every sample value, or
  "Treat “x” as NULL" when all failing values are the same short text.
- Conversion (`importfmt::convert`, per target type class): int types → i64 (12.0 accepted); numeric / decimal / money
  / float → validated number text (SQLite: number); bool (bool, boolean, bit, tinyint(1)) ← true/false/t/f/yes/no/y/n/
  1/0 → PG 'true'/'false', MSSQL bit, MySQL / SQLite 1/0; date → `YYYY-MM-DD`; timestamp / datetime / datetime2 →
  `YYYY-MM-DD HH:MM:SS[.f]` (zone kept for timestamptz / datetimeoffset and SQLite); values parsed with dateFormat
  (tokens y M d H m s S; Y/D accepted; lower-case `mm` before any hour = month) else ISO (`-` or `/`, `T` or space,
  Z / ±HH[:MM]); char/varchar(n) length checked; other types as text. A row with a failing value is reported (line,
  column, value, message) without reaching the server.
- `ImportRequest { format (the preview's effective one), sourceColumns, target: { schema, table, createSql: string[] (run
  first) }, mapping: { source (index), column, typeName }[], keyColumns, options: { truncate, onConflict:
  fail|skip|update, batchSize (1–100000), transaction: batch|single, stopAfter (failed rows; 0 = never) } }`.
- import_run: refused on read-only and for Redis / Kafka. A blocking thread reads 256 KB chunks and sends batches
  of rows; each batch becomes multi-row INSERTs with bound parameters, rows per statement = min(batch, param limit /
  columns) with limits PG 65 000, MySQL 65 000, SQLite 32 000, MSSQL 2 000 parameters and ≤ 1000 rows. PG placeholders
  `CAST($n AS <column type>)`, MySQL / SQLite `?`, MSSQL `@Pn`. Conflicts: PG / SQLite `ON CONFLICT DO NOTHING` /
  `ON CONFLICT (keys) DO UPDATE SET c = EXCLUDED.c`; MySQL `INSERT IGNORE` / `ON DUPLICATE KEY UPDATE c = VALUES(c)`;
  MSSQL skip = `INSERT … SELECT … FROM (VALUES …) AS s (…) WHERE NOT EXISTS (… key match)`, update = `MERGE … WHEN
  MATCHED THEN UPDATE … WHEN NOT MATCHED THEN INSERT …;`. Update needs the keys mapped (also skip on MSSQL); a table
  without non-key columns updates nothing. Skip counts `rows − affected` as skipped.
- Transactions: **batch** — BEGIN / INSERTs / COMMIT per batch; a failing batch is rolled back and retried row by row
  (each row on its own) to report the failing rows. **single** — BEGIN at the start (TRUNCATE inside it, except MySQL
  where it runs first with a note), a SAVEPOINT `dt_import` per statement (MSSQL SAVE TRANSACTION), failing statements
  rolled back to it and retried row by row with a savepoint each; at the end COMMIT only when nothing failed, else
  ROLLBACK (`rolledBack`, counts reset, note "One transaction (all or nothing) …"). A server that ends the transaction
  stops the run. `stopAfter` failed rows → stopped. TRUNCATE (SQLite `DELETE FROM`) runs before the rows.
- `ImportProgress { runId, rowsRead, inserted (update mode: inserted or updated), skipped, failed, bytesDone,
  bytesTotal, elapsedMs, failures: { n (sequence, dedupe), line, column, value, message, row (mapped source values) }[]
  (new since the previous event; first 1000 kept), finished, cancelled, rolledBack, stopped, note }`, events at most
  every 150 ms plus one per batch with failures and a final one. import_cancel: flag + `Session::cancel`; an open
  transaction is rolled back.
- UI (`importWizard.ts`): explorer table rows › **Import data…** (that table), schema rows (and MySQL / SQLite
  database rows) › Import data… (choose a table or create one), command id `importData` (File menu, palette). Steps
  File (native open dialog: csv tsv txt tab json ndjson jsonl) → Format (file type, delimiter, quote, header,
  flatten, encoding, NULL text, date format; preview re-read on every change; warnings) → Target (existing table:
  name / contains auto-mapping, a menu per source column incl. "skip", the backend checks with one-click fixes; new
  table: name (file name), include / name / type per column with `typeForKind` defaults per dialect and the ▾ type
  list) → Options (truncate with warning, conflict seg only with the key mapped, batch size, transactions, stop after,
  SQL plan text, production note) → Import (production or truncate → confirm first; a dedicated session; progress bar
  by bytes, counts, rows/s and time left, failed rows (first 200 shown), Stop; afterwards Save failed rows as CSV…
  (line + mapped source columns + error), Copy errors, Open <table>). Closing while running continues in the
  background with a toast at the end. The explorer database is refreshed after a created table / inserted rows.
- Not in this version: dropping a file onto the wizard, pasting from the clipboard (the board's "Paste from
  clipboard"), Pause.

## v0.17 — gap fixes (tab restore, file binding, grid hibernation)

Frontend only; no new commands. Pure logic with node tests: `src/ui/hibernate.ts` (`node scripts/test-hibernate.mjs`).

### Restored tabs
- `WsTab.kind` gains `"sessions"` and `"ddl"` (supersedes "not restored on launch" in both v0.16 sections). Table
  designer tabs are still **not** restored (an unsaved design would be stale; reopen with Edit table…); the workspace
  `active` index counts every tab except designers.
- `WsTab.sessions?: WsSessions { activeOnly, hideIdle, query, auto, every: 2|5|10 }` (default 5). Restored
  `SessionsPane(connId, { state, ensure })` opens no session and runs nothing until first shown; then it connects the
  data source (`ensureConn`, usual recovery), loads and starts auto-refresh (failure → message, retried on the next
  show). Filter / interval changes save the workspace (`onChange`). "Reopen closed tab" brings a Sessions tab back with
  its filters too (before v0.17 it wrongly opened a Kafka group tab).
- `WsTab.ddl?: WsDdl { kind: DdlKind, database (real name), schema, name, arguments, table, options: { indexes,
  comments, qualified } }`; a tab without a valid kind / name is skipped. Restored `DdlPane(target, { lazy: true,
  options })` reads the DDL (`get_ddl`, connecting first) when first shown; toggles save the workspace. DDL tabs of
  non-SQL drivers are dropped. DDL tabs are still not on the "Reopen closed tab" stack.
- As before, tabs whose data source no longer exists are dropped silently.

### File binding
- "Reopen closed tab" keeps the console's binding: `FileBinding.memo(): FileMemo { path, saved (baseline text),
  mtimeMs, eol, bom, dirty, pending (undecided changed-on-disk version) } | null` (null for plain / read-only compare
  consoles) is stored on the closed-tab stack; `adopt(memo)` after reopening restores it without reading the file
  (title = file name, ● = dirty, the changed-on-disk banner if one was pending), then runs `checkDisk()`. Save writes
  to the same file with `expectedMtimeMs`, so `FILE_CHANGED` still guards it.
- App restart (v0.15 `WsConsole.file`): unchanged, plus `restore()` keeps `dirty` from the workspace until the file's
  baseline is read (also when it can't be read), so the ● and the close prompt stay.

### Result-grid hibernation
- Consoles in most-recently-used order (the editor hibernation order and count: `LIVE_CONSOLES` = 10). After every
  `touchConsole` (activation / focus / creation) and after a run that ended while the console was hidden,
  `planHibernation(mru, { live: 10, rowBudget: data.hibernateResultRows })` returns per console `keep | hibernate |
  release`: the first 10 and every visible, running (`busy`) or pending-edit console keep; the others hibernate, and
  release when their kept rows (sum over results, released ones count 0) exceed the budget (> 0).
- **Hibernate**: each result grid's `viewState()` (scroll — tracked from scroll events, since a hidden grid reads 0 —,
  anchor / head selection, widths, base widths, client sort column / direction, filter text, pill meta, value viewer
  open) is kept, `ResultGrid.dispose()` (settings listener, ResizeObserver, animation frame, inline editor, value
  viewer, DOM) and an empty slot takes its element's place. The `QueryResult` (`item.last`), paging, filter-bar state,
  parameters and maxRows stay. Shown again (console `focus()` → the active result; result tab activation → that one)
  → `makeGrid` + `applyGrid` (cross-source: read-only `setResult`) + `setPaging` + `setServerSort` + `restoreView`.
  Never while the grid has pending edits (the whole console is skipped).
- **Release**: rows dropped (`item.last.rows = []`, columns kept), the slot becomes an `r-message` "Results released to
  save memory" with "<n> rows · <columns>", the statement and **Run again** → rebuilds an empty grid with the column
  headers and `rerun(item)` (same session via `ensureSession`, the substituted statement = same parameter values; paged
  results reload their page, cross-source ones re-run with their sources), then re-applies widths / sort / filter /
  scroll. The filter bar is hidden while released. Nothing re-runs by itself.

### Settings
- `data.hibernateResultRows`: number, default 100 000, clamped 0–100 000 000, 0 = never release rows. Settings › Data &
  history › "Release hidden results above": 25 000 / 100 000 / 500 000 rows / Never (another stored value is shown as
  an extra option).
- Unchanged and still relevant: `data.restoreConsoles` (restore on launch), `data.idleDisconnectMinutes`; the live
  editor / grid count (10) is a constant, not a setting.

## v0.17 — gap fixes (safety coverage, Redis/Kafka help, MSSQL actual plan)

Frontend plus one backend change (`db/mssql.rs`); **no new commands**. Pure logic with node tests
(`node scripts/test-ops.mjs`): `src/ui/prodSafety.ts` (classifiers, edit statements), `src/ui/explainPlan.ts` (actual
plan), `src/help/articles.ts` (`errorArticleFor`).

### Production confirmation: grid edits, Redis, Kafka
- All use the v0.16 production dialog (`opsConfirm`, production color, typed-name step) and the same rule: asked when
  **Confirm before writes**, or when destructive and **Type the data source name** (then the name is required). When
  the production dialog applies it replaces the plain confirmation of that action (never two prompts); otherwise the
  old flow is unchanged.
- **Grid edits** (`ConsolePane.submitEdits`, before `apply_edits`; `confirmProdEdits`): rows Data source · database,
  Changes ("2 updates, 1 insert, 3 deletes" — `summarizeEdits` / `editCountsText`), Table(s); warning when rows are
  deleted; the SQL block = `editStatements` (the shape of the backend's `build_edit`: quoted identifiers, values written
  as literals for reading — the backend still binds them as parameters), first 8 / ≤ 1600 chars, then `-- +N more`
  (`statementListText`). Cancel → nothing is sent, the changes stay pending. Grid edits never trigger Settings ›
  Confirm risky statements (each targets one row by its key).
- **Redis** (`classifyRedisCommand`, mirrors `db/redis.rs is_write_command`; tokenizer `redisArgs`): reads pass; writes
  (SET…, DEL, UNLINK, EXPIRE*, HSET, LPUSH, INCR*, *STORE, SORT … STORE, CONFIG SET / REWRITE / RESETSTAT, ACL changes,
  SCRIPT / FUNCTION changes, EVAL / FCALL, JSON.*…) are writes; FLUSHDB, FLUSHALL, SWAPDB, SHUTDOWN, SCRIPT / FUNCTION
  FLUSH are destructive. Console runs (`confirmProdCommands`: every non-comment line of the statements; one → Data
  source · dbN, Command, Key / Keys, warning, the command line; several → summary). Explorer / key tab
  (`confirmProdRedisAction`): Set TTL (`EXPIRE key n` / `PERSIST key`, after the TTL prompt), Delete key (`DEL key`,
  replaces the plain confirm), folder › delete the loaded keys (bulk: destructive → typed data source name; note "Only
  keys already loaded…").
- **Kafka** (`classifyKafkaCommand`: `produce`, `create topic` = writes, `delete topic` = destructive; `KafkaAction` +
  `kafkaActionText` for the panes): console lines as above; Produce message dialog (topic, partition, the equivalent
  `produce …` line), Create topic, Reset offsets (group, topic, target, partition count) via `confirmProdKafka`.
  **Delete topic** on production: the production dialog replaces the type-the-topic prompt and always needs a typed name
  — the data source name when "Type the data source name" is on, else the topic name. The Kafka dialogs' Escape handler
  leaves an open production dialog alone.
- `OpsConfirmOptions.typeLabel` (accessible label of the typed field). Connection dialog texts and the PRODUCTION bar
  note mention the new coverage (bar: "FLUSHDB / FLUSHALL ask for the name", "delete topic asks for the name").
- Still not covered: Run SQL file and Import data (their own production warnings).

### Error help for Redis / Kafka
- `ERROR_HELP` entries may carry `drivers` (only those drivers match); `errorArticleFor(msg, {vault, driver})` (pure)
  is used by `helpForError`. New articles (topic Troubleshooting): `trouble-redis-command` (unknown command, wrong
  number of arguments, syntax error, quoting, WRONGTYPE, not an integer / float, MULTI / SUBSCRIBE / SELECT refused,
  read-only), `trouble-redis-server` (READONLY replica, MOVED / ASK / CROSSSLOT / CLUSTERDOWN, OOM, NOPERM, LOADING,
  BUSY, MISCONF, MASTERDOWN, NOSCRIPT), `trouble-kafka-command` (the console language, Usage / Expected name=value /
  numbers / timestamps, read-only), `trouble-kafka-admin` (already exists, unknown topic, replication factor,
  partitions, authorization, policy violation, group must be Empty, message too large). Cross-source entries are
  limited to the SQL drivers; Redis / Kafka errors never lead to SQL articles.
- `errorHelpButton(msg, {vault, driver, command})`: for the command articles the popover's tip line is the command's
  syntax (`REDIS_COMMANDS` / `KAFKA_COMMANDS` signature; unknown Redis command → spelling / module note; unknown Kafka
  command → the command list). Used by the console error view (driver + the failed line for Redis / Kafka consoles),
  the key tab ("Could not read the key"), the Kafka topic and group tabs and the Kafka dialogs' error lines (produce,
  create topic, reset offsets). AI (Fix with AI) stays SQL-only: it isn't offered in Redis / Kafka consoles.

### SQL Server actual plan (ANALYZE)
- `analyzeSupported("mssql") = true`. `explainRequest` for SQL Server: estimated `SET SHOWPLAN_XML ON` / statement /
  `SET SHOWPLAN_XML OFF`; ANALYZE `SET STATISTICS XML ON` / statement / `SET STATISTICS XML OFF` (separate executes,
  OFF always runs). The statement is sent as `/*datatrip:showplan*/ <statement>` (`MSSQL_SHOWPLAN_MARKER`).
- Backend `mssql::stream`: a statement starting with that marker runs in **plan mode** — no `SELECT @@ROWCOUNT`
  appended (this also fixes the estimated plan of INSERT / UPDATE / DELETE / MERGE, whose XML was swallowed by the
  row-count handling), result sets whose first column name contains "showplan" (`Microsoft SQL Server 2005 XML
  Showplan`) are returned as one column `Showplan` with one row per plan, every other result set (the rows of an
  analyzed SELECT) is read and dropped.
- Writes: after the same ANALYZE confirmation as PostgreSQL, inside `BEGIN TRANSACTION` … `ROLLBACK TRANSACTION`; in a
  manual / typed transaction `SAVE TRANSACTION dt_explain` … `ROLLBACK TRANSACTION dt_explain` (no RELEASE;
  `db::tx_control` treats `ROLLBACK TRAN <name>` as a savepoint rollback).
- Parser (`parseMssqlXml(xml, sql, analyze)`): `RunTimeInformation / RunTimeCountersPerThread` of each RelOp → rows =
  Σ ActualRows over threads; executions = Σ ActualExecutions, except a parallel operator every active thread ran at
  most once counts as 1; `actRows` = rows / executions (per execution, like PostgreSQL's per-loop rows), `loops` =
  executions; inclusive `totalMs` = the largest ActualElapsedms of a thread (batch-mode operators report their own time:
  their children's inclusive time is added); `removed` = Σ ActualRowsRead − rows; details line "Actual rows: N,
  executions: N, threads, rows read, CPU, logical reads, batch mode". An operator without counters never ran (0 rows,
  0 executions). `QueryTimeStats ElapsedTime` → execution time, `QueryPlan CompileTime` → planning time (first
  statement). Self time, misestimate flags (×N under / over), slowest node and the index hint then work as for
  PostgreSQL; without ActualElapsedms (before SQL Server 2016 SP1) the share falls back to cost. Plan header: "Actual
  plan (STATISTICS XML)".

## v0.18 — post-merge fixes (desktop, clippy, CI, web client)

No new commands and no wire-shape changes. Pure browser-client logic: `src/webClient.ts`
(`node scripts/test-web-client.mjs`).

### Desktop behaviour restored after the core split
- **Import preview limits** are a parameter: `importfmt::preview::preview(…, limits: Option<PreviewLimits>)` and
  `datatrip_core::import::import_preview(path, format, checkTypes, limits)`. Desktop (`src-tauri`) passes `None` (no
  column / cell caps, as before the web port); the web server and the Wasm preview pass `PreviewLimits::HOSTED`
  (4096 columns, 2 000 000 sample cells; over → "The file has too many columns / The sample has too many cells to
  preview.").
- **Background tasks** in the core use `datatrip_core::rt::spawn`: the current Tokio runtime when there is one, else a
  lazily created one-worker background runtime (never panics; `None` only if no runtime can be created). Used for the
  SSH idle close (runs from `ForwardLease::drop`, possibly outside a runtime), the SSH accept loop / bridges and the
  Vault OIDC callback connections.
- **Cancel** keeps the job in `running` (so `close` can still abort it after a server-side cancel and hosted job
  accounting sees it until it ends) but remembers the job it cancelled: a second Cancel of the same job is a no-op.
  Jobs still remove themselves from `running`; after close, operations answer "Session not found".
- **JSON key order**: `serde_json`'s `preserve_order` is enabled by `crates/datatrip-import-format` and therefore in
  every build (desktop, web, Wasm). The pre-split desktop build did not enable it (no `indexmap` dependency of
  `serde_json`; the baseline import test `json_records_flatten` failed because nested keys came out sorted), so
  import columns of JSON / NDJSON files are now in the file's key order ("first-seen order" as this contract always
  said) instead of alphabetical inside each object. Other effects: `serde_json::Value` objects keep insertion order
  when serialized (settings / workspace JSON, JSON cells); `Value` equality is unaffected (order-insensitive). No code
  relies on sorted keys.
- `src-tauri/Cargo.toml` lists only what the adapter uses (`tauri`, the two plugins, `datatrip-core`, `serde`,
  `serde_json`, `reqwest` for the updater manifest; `tempfile` for the IPC fixture example). `rust-version` is removed
  (it claimed 1.77, older than the locked dependencies need). `src-tauri/Cargo.lock` drops the four unused direct
  dependencies on the next `cargo` run (they stay as transitive ones); commit that refresh before using `--locked`.
- The adapters alias the shared modules as `shared` (`use datatrip_core::commands as shared;`), not `core`.

### Clippy and CI
- Clippy is enforced (`-D warnings`, no `continue-on-error`) for `src-tauri`, `crates/datatrip-core` (with and without
  `desktop-keychain`), `crates/datatrip-import-format` (release workflow check job) and `src-web` (web workflow, with
  `--locked`). Clippy lints only the package it runs for, so the shared crates are linted from their own manifests;
  their lockfiles are not committed, so CI seeds them from `src-tauri/Cargo.lock` (release) / `src-web/Cargo.lock`
  (web, also for the shared crates' tests) to use the shipped dependency versions.
- Fixed lints: Kafka topic configs (`manual_flatten`), `TextRows` / `SessionRegistry` `Default`, `DbConn`
  (`large_enum_variant`, allowed: one long-lived value per session), `make_group` (`redundant_closure`), Markdown
  escaping (`collapsible_str_replace`), JSON array draining (`mem::take`), the `RedisValue` doc list, `BrokenOnAbort`
  (`explicit_auto_deref`), Vault OIDC sign-in (`OidcEndpoint` groups client / config / address / mount), the preview's
  table type (`type_complexity`).
- Installers still build only for `v*` tags, manual runs or a head commit message containing `[build]`. Updater: with
  `TAURI_SIGNING_PRIVATE_KEY` and `vars.TAURI_UPDATER_PUBKEY` the generated `tauri.updater-ci.conf.json` is used;
  with the key but no public key the build prints a `::warning::` and builds without updater artifacts (as before).
- **Operation parity gate**: `node scripts/check-operation-parity.mjs` (both workflows) fails unless every `call("…")`
  in `src/api.ts` is registered in `src-tauri/src/lib.rs` and in `src-web/src/operations.rs`. A desktop-only command
  must be added to the script's `desktopOnly` list instead (today: the five updater commands), and the web UI must not
  offer it.

### Web client
- **Events**: one shared `/events` stream per page (`EventHub`), opened by the first `listen()` and closed with the
  last unsubscribe, multiplexed by event name; dropped or refused streams reconnect with backoff (1 s, 2 s, 4 s … 30
  s, reset once connected). `listen()` on web never rejects (it resolves once the stream is open, or at once while it
  is down); Import data and Run SQL file also treat a failed `listen()` as "no progress events" — their final state
  comes from the operation's POST or `GET /jobs/{id}`. No server change: `/events` already carries every event name
  of the session (limit 4 streams per browser session = 4 pages).
- **Browser-reserved shortcuts**: on web, preset bindings the browser keeps (`Mod-N`, `Mod-Shift-N`, `Mod-T`,
  `Mod-Shift-T`, `Mod-W`, `Mod-Shift-W`, `Mod-Q`, `Ctrl-Tab`, `Ctrl-Shift-Tab`, `Ctrl-PageUp/PageDown`) become web
  defaults: New console `Alt-N`, Close tab `Alt-W`, Reopen closed tab `Alt-Shift-T`, Next / Previous tab
  `Alt-PageDown` / `Alt-PageUp` (`webBindings`). User overrides still win; Settings › Keymap "Default:" and the help
  articles (`{key:…}`) show the platform's binding (the two hard-coded "⌘K" in articles now use `{key:commandPalette}`).
- **Unload safety**: `save_workspace` / `save_settings` are "durable" requests: not tied to the page's abort signal,
  sent with `keepalive` while the page's in-flight keepalive bodies stay within 64 KiB (else a regular fetch; a
  keepalive refused by the quota is resent normally). `reload()` (sign-out, expired session, identity change, back /
  forward cache) waits up to 3 s for in-flight durable requests before navigating. The browser's own `beforeunload`
  prompt appears while a console bound to a SQL file has unsaved changes or an Import data / Run SQL file job runs
  (`trackJob`, `setUnsavedFilesCheck` in `platform.ts`); not for `reload()`.
- **Vault on web**: "Token file" and "VAULT_TOKEN env" are offered only on desktop (still shown for a profile that
  already uses one); the token hint says "save it (encrypted) in your workspace", the connection dialog's token source
  "Saved (encrypted)" (desktop: "Keychain"), and a new inline Vault token source defaults to it on web.
- **Browser file permissions**: `requestPermission` is only called with transient user activation and only for user
  actions (save, open / run, reading a file); background checks (`file_mtime`) only query. A "prompt" state off-gesture
  throws `PERMISSION_DEFERRED: …`: a restored console keeps the workspace's text and its dot, and its baseline is read
  on the first change check after access was granted by a save or open (no banner).
- **Open guards**: `guardOpen(key, open)` (`src/ui/dialogs.ts`, `createOpenGuard`): a second trigger while a lazily
  loaded dialog / tab is loading reuses the pending open — Settings, connection dialog, DataGrip import, Import data,
  table designer (per target).
- Palette "Sign out" uses the `x` icon. The restore-failure toast says "Restart DataTrip to try again" on desktop.
- AI on web never sends a base URL (the server's configured endpoint is used), also for model lists.
- **Sign-out** removes the workspace's `localStorage` keys (`dt.web.<workspace>.*`) and deletes the IndexedDB database
  `datatrip-files-<workspace>` (waits at most 1.5 s, e.g. when another tab still holds it).
- File chooser fallback: when the input's `cancel` event never comes, focus returning to the page resolves the pick
  1 s later (the chosen file, or none). Toasts and file metas show the file name for web file references
  (`<uuid>/name`, `browser-file/<uuid>/name`, `local/<uuid>/name`), never the internal ID.
- Auto-reconnect stays desktop-only: hosted mode does not replay statements after a lost connection (the server also
  disables its transparent retry for hosted executes, see WEB.md), and the client-side read-only classification is not
  strict enough to make a replay safe.

## v0.18 — hosted hardening

Hosted runtime only; desktop commands and wire types are unchanged.

- **Downloads**: `POST /api/v1/files/ticket` `{ file: "<id>/<name>" }` (binding header required) → `{ ticket: uuid }`; then navigate to `GET /api/v1/files/<id>/<name>?ticket=<uuid>` (cookie-authenticated, single use, 60 s). `?binding=` is no longer accepted. `src/webFiles.ts` requests the ticket.
- **Cookies**: over HTTPS the cookies are `__Host-datatrip_session` / `__Host-datatrip_oidc`; loopback HTTP keeps `datatrip_session` / `datatrip_oidc`. `POST /logout` always clears both, and answers 401 (session kept) when the binding header is wrong.
- **Errors**: hosted connects to internal addresses fail with `… is a private, loopback or link-local network address, which this instance does not allow` (or `… is outside the instance's allowed endpoints`). Sign-in throttling answers 429 `Too many sign-in attempts; try again in N seconds`. Guest pool full: 503 `Guest session limit reached; try again later`. Hosted SQLite statements over 60 s or cancelled fail with SQLite's `interrupted` error. Hosted Vault secret paths with empty/`.`/`..` segments, `?`, `#`, `%` or `\` are rejected; a missing key no longer lists the secret's keys. Server paths never appear in hosted error messages.
- **Operations**: request bodies must be `application/json` and are read only after authorization (10 MiB limit).
- **Configuration** (see WEB.md): `allowPrivateNetworks`, `trustedProxies`, `maxSessions`, `guestMaxSessions`, `guestSessionSeconds`, `guestIdleSeconds`, `sqliteMemoryMib`, `maxConnections`; OIDC `allowedSubjects`, `allowedEmailDomains`, `allowedGroups`, `groupsClaim`, `allowAnyIssuerUser` (one rule required).

## v0.19 — web access UI

Board X "Web access". Web UI only, except the Export busy state and the two failure toasts (both builds). Pure logic
with node tests: `src/webUi.ts` (`node scripts/test-web-ui.mjs`); DOM in `src/web.ts` (sign-in), `src/webDialogs.ts`
(dialogs, save-failed card), `src/ui/account.ts` (account chip), `src/ui/sqlFiles.ts` (file-access strip); styles in
`src/styles/web.css` (loaded by the web entry only) and `files.css` / `glass.css` (strip, toasts, export).

### Wire / configuration (hosted server)
- `GET /api/v1/session` entry: optional `instanceName` (string; omitted when not configured). Config key
  `instanceName` (optional, at most 80 characters, no control characters); the sign-in screen shows it under
  "DataTrip", else "Team instance".
- Session description (`session` of the entry, and the replies of `POST /login/local` / `/login/guest`) gains
  `name` (local: the user name; OIDC: the ID token's `name`, else `preferred_username`, else the e-mail, else the
  subject — at most 64 characters, control characters removed; guest: "Guest") and `method` (`"local" | "oidc" |
  "guest"`). Only for display; nothing authorizes on them.

### Sign-in screen (`signInLayout`)
- Logo, "DataTrip", instance subtitle, "Sign in". "Continue with single sign-on" (primary) only with OIDC, then the
  "or with a DataTrip account" divider when local accounts are enabled too. Username / Password (`aria-label`s,
  autocomplete) with Sign in — primary when there is no single sign-on, secondary otherwise. The error line under the
  fields (`role="alert"`) shows the server's message (`Invalid username or password`, `Too many sign-in attempts; try
  again in N seconds / minutes`, guest pool full …; a transport failure → "Could not reach DataTrip. Try again.";
  `?signInFailed` → "Sign-in failed. Try again."). "Continue as guest" + note only when guest access is enabled; the
  privacy footer line always.
- A guest-only instance still skips the screen on a fresh visit (not after sign-out or a failed sign-in).

### Account chip
- `Platform.account?: { name?, method?, guest }` (web). Bottom of the sidebar, below the tools row: avatar initial,
  name, method ("Single sign-on" / "DataTrip account" / "Guest"; an older server without `method`: "Private
  workspace"). Click → menu above the chip (`showMenu` with the new `MenuOptions.head` / `className` / `width`): name,
  "Signed in with single sign-on · private workspace" (or "… a DataTrip account …" / "Guest · …"), Help & shortcuts
  (help binding), Settings (settings binding), Sign out (accent). Sign out stays in ⌘K and ☰ › Help. The ☰ button
  replaces the macOS window buttons on web (unchanged).

### File-access strip
- `Platform.requestFileAccess?(path)` (web: `browserHandles.request` → `requestPermission({ mode: "readwrite" })`,
  only from the click). When a restored console's baseline read fails with `PERMISSION_DEFERRED`, or a save of the
  bound browser file does, the console's banner shows (`data-kind="access"`, `role="status"`): "Allow DataTrip to keep
  saving <file>" / "The browser needs your OK again after the page reloaded. Your text here is safe either way."
  **Grant access** → granted: "Access granted" for 2.5 s, then the baseline is read (or the change check resumes);
  refused → error toast, strip stays. **Not now** hides it for that console until the next page load or save attempt.
  The `PERMISSION_DEFERRED` message is now "The browser needs your OK again to use <file>." (Supersedes "no banner"
  in v0.18 › Browser file permissions; background checks still never ask.)

### Dialogs (replace the browser's `confirm()` / `prompt()` / `alert()`)
- Web dialogs: `role="dialog"`, `aria-modal`, titled by their heading; one window capture `keydown` listener
  (registered when `webDialogs.ts` loads, before any app dialog) gives Escape (cancel) and Tab / Shift+Tab (focus kept
  inside) to the topmost web dialog only — e.g. Save as over Export results does not close Export. Scrim click cancels;
  focus returns to where it was.
- **Upload consent** (`confirmUpload(file, reason)`, `uploadConsentText`): title, file chip (type badge = extension
  ≤ 4 characters else FILE, name, "<size> · on this computer"), explanation, Cancel / primary. Reasons: `preview`
  ("Preview this file on the server?" / "Upload and preview" — worker preview unavailable), `import` (import of a file
  previewed in the browser), `run` / `script` (Run SQL file), `open-sql` (no File System Access), `sqlite`,
  `material`. Cancel → `No file uploaded` (as before). Texts say the truth about retention: import / script uploads
  are deleted when the browser session ends (sign-out / expiry), not when the import finishes.
- **Save as** (`saveAsDialog`, `saveModeChoice`): File name (validated like the server: not empty, ≤ 180, no `/ \ :`
  or control characters), then the mode note and primary button: `pick` ("Choose a folder": "Choose location…" →
  `showSaveFilePicker` from the click; cancelling the picker keeps the dialog open), `download` ("Download": the file
  is created in the workspace and downloaded), `workspace` (new SQLite database: "Create"). The segmented control
  appears only when both `pick` and `download` are possible (SQL file, not a local copy, browser has the picker).
  Title for a SQL console: "Save console as SQL file", else the caller's title.
- A console bound to a workspace SQL file (download mode) downloads a new copy on **every** successful save
  (`FileBinding.writeTo` calls `Platform.download`; Save as no longer downloads separately).
- Sign-out failure: error toast "Couldn’t sign out. Check your connection and try again." (was `alert`).

### Save-failed card and retry
- `Platform.saveStatus?(key: "workspace" | "settings", retry | null)` replaces the `dt-workspace-save-failed` window
  event: `WorkspaceSaver` / settings report every background save's success (`null`) or failure (with a retry).
  `SaveRetry` (pure): retries every failing save every 10 s while any fails, **Retry now** at once (restarting the
  interval), `lastSaved` = last success in this page; **Dismiss** hides the card (retries go on) until all saves
  succeeded and a new failure starts. A workspace retry with nothing to write any more (restore turned off) ends the
  failure.
- Card (`role="alert"`, bottom right): "Couldn’t save your workspace", "Retrying every 10 seconds · last saved
  <relative time>" (`relativeTime`: just now / N min / hours / days ago; without a success in this page only the first
  part), explanation, Retry now / Dismiss (and ✕). Disappears when every save succeeded. While a save is failing the
  browser's leave-page prompt is active too.

### Both builds
- **Export results**: while the save dialog is open (native on desktop, Save as on web) Save shows "Exporting…"
  (accent, dimmed; still guarded against a second click) and the footer note "Waiting for the save dialog…"; Copy is
  disabled; after a path is chosen the note clears and "Exporting…" stays until the file is written.
- Toasts with a title and a sub line (`toastTitled`): "Couldn’t restore your workspace" / "Your saved tabs are
  untouched. Restart DataTrip to try again." (web: "Reload to try again."; the error goes to the console);
  "Couldn’t open <thing>" / "Part of the app failed to load. Try again." when a lazily loaded dialog / tab fails to
  load its chunk (`isModuleLoadError`; other errors: "Couldn’t open <thing>: <message>") — Settings, the connection
  dialog, DataGrip import, Table designer, Import data.

## v0.20 — grid and gutter fixes

Frontend only; no new commands, no new UI. Pure logic with node tests (`node scripts/test-grid-editor.mjs`):
`src/ui/gridSelection.ts`, `src/ui/runGutter.ts`, `src/sqlsplit.ts`.

- **Result-grid selection painting** (board K): what is painted is exactly the selection rectangle. A single cell or a
  cell range (click, Shift-click, drag, Shift+arrows) tints only its cells (`.g-cell.sel`, head cell `.cur` ring) and
  marks the row numbers of its rows (`.g-row.rowhint` → row number in `--text-2`); the whole-row band
  (`.g-row.rowsel`, rounded `r0` / `r1`) only when every column is selected (row numbers, ⌘A, a range across all
  columns), without the extra cell tint inside it. Copy / Copy with header / Copy as… are unchanged: the selected
  columns of the selected rows (TSV via `selectionTsv`). The selection is still one rectangle (no ⌘-click ranges, no
  column selection from the header — a header click sorts). Hibernation keeps anchor / head as before.
- **Row elements**: a rendered row keeps its element while it stays in the window (`windowDiff`); selection changes,
  edits and refreshes only update classes / text in place (before, every selection change returned all rows to the
  pool and took them out in reverse order).
- **Double-click on a cell** acts on the second press (`mousedown` with `detail` 2, `doubleClickAction`; the press's
  default is prevented so the inline editor keeps focus): long / JSON / binary values open the value viewer, others the
  inline editor; read-only results show their reason as before; the row-number column does nothing. Supersedes
  "double-click" = the `dblclick` event in the v0.16 value viewer section.
- **Run gutter ▶** (board J): one ▶ per statement on the line of its first token that is not a comment (a comment line
  above it, or a comment after the previous statement's `;`, no longer takes the ▶); statements sharing a line share
  one ▶ (it runs the statement under the caret when that one is on the line, else the first; red when it is the caret's
  statement). The caret's highlight starts at the statement's first line that does not end the previous statement. The
  ▶ click puts the caret at the statement's first token. The run text itself is unchanged (leading comments included).
- **Splitter**: `Statement` gains `contentStart` (first non-comment token) and `terminated`; `SplitOptions.hashComments`
  (`#` line comments, on for MySQL in `splitOptionsFor`, so a `;` or `'` after `#` no longer splits a statement or opens
  a string — also for Run statement / paging). `resplitStatements(prev, sql, change, opts)` re-splits after an edit:
  statements ended by a `;` before the change are kept, the scan restarts after them and stops once it ends a statement
  at a `;` that ended an old one after the change (the rest is shifted). The editor's run field uses it per transaction
  (equal to a full split; random-edit tests), Redis / Kafka stay one ▶ per command line.

## v0.21 — copy as, unsaved files

Board Y, scenes "Copy as" and "Unsaved files". Pure logic with node tests (`node scripts/test-extractors.mjs`):
`src/ui/extractors.ts` (copy formats), `src/ui/unsavedFiles.ts` (file list, labels, exit gate). DOM: `src/ui/grid.ts`
(cell menu, toolbar chip, preview), `src/ui/menu.ts` (submenus), `src/ui/unsavedDialog.ts` + `src/ui/modal.ts`.

### Copy as (both builds, frontend only)
- **Cell menu**: Copy (⌘C / Ctrl+C, the default format), Copy with column names (keymap action `copyWithHeaders`,
  default `Mod-Shift-C`, handled by the focused grid; no preset or browser binding uses it), **Copy as ▸** (a submenu:
  `MenuItem.submenu`, opened on hover / click / → / Enter, ← / Escape back; `MenuItem.onActive` on hover / focus,
  `MenuItem.title`): Tab-separated, CSV, JSON, Markdown table, SQL INSERT, SQL UPDATE (hint "needs key"; disabled with
  the reason when the result has no known key), WHERE clause, IN list, HTML table. Picking one copies at once and toasts
  "Copied N rows as <format>". The rest of the menu (Export…, Open value, Edit cell, Set NULL, Delete / Add row) is
  unchanged. Redis / Kafka / key-viewer grids (`plainMenu`) offer the non-SQL formats only and always copy
  Tab-separated with ⌘C.
- **Input**: exactly the selection rectangle (rows in display order × the selected columns; whole rows when rows are
  selected), typed cell values with pending edits applied. Dialect = the result's connection (`setExportInfo`).
- **Formats** (`extract(format, input)`): Tab-separated = `selectionTsv` (unchanged; header row only for "with column
  names"); CSV = header + RFC 4180 quoting (`"` doubled; fields with `,` `"` CR LF quoted), `\n` line ends, NULL empty;
  JSON = `[\n  {…},\n  {…}\n]`, keys made unique like Export (`a`, `a_2`), NULL → null, booleans, numbers and numeric
  text of numeric columns as numbers unless unsafe in JavaScript (integers beyond 2^53, more than 15 significant digits
  → string), everything else strings; Markdown = header, `| --- |` separator, `|` → `\|`, line breaks → `<br>`, NULL
  empty; HTML = `<table>` with `<th>` / `<td>` rows, `& < > " '` escaped, NULL empty.
- **SQL literals** (`sqlLiteral`): NULL; numbers raw, numeric text of numeric columns raw; booleans TRUE / FALSE (SQL
  Server 1 / 0); `0x…` of a binary column → PostgreSQL `'\x…'::bytea`, MySQL / SQLite `X'…'`, SQL Server `0x…`;
  everything else (dates, JSON, text) a quoted string with `''` doubling — MySQL also doubles backslashes, SQL Server
  prefixes `N` when the text is not ASCII. Identifiers: `quoteIfNeeded` per dialect; for editable results the table
  column behind a result column (aliases resolved; computed columns are left out of INSERT / UPDATE).
- **INSERT**: one statement per row into the result's table — the editable result's `schema.table` (each part quoted
  only when needed; SQLite's `main` left out), else the table of a simple single-table SELECT (`exportTable`), else
  `<table>`. **UPDATE** (needs the edit context's primary key, all key columns in the result): one statement per row,
  `SET` the selected non-key table columns, `WHERE key = <the row's key as loaded>` (`IS NULL` for NULL parts); only
  key columns selected → a `-- Select at least one column besides the key (…)` comment.
- **WHERE clause**: one column → `WHERE c = v` (one distinct value) or `WHERE c IN (v1, v2)`; NULL → `c IS NULL`, both
  → `WHERE (c IN (…) OR c IS NULL)`; several columns → `WHERE a = 1 AND b = 'x'` for one row, else one parenthesized
  conjunction per distinct row joined with `\n   OR `. **IN list**: `(v1, v2)` / `((1, 'a'), (2, 'b'))`, repeated
  values once.
- **Preview** (board): hovering / focusing a Copy as entry opens a panel at the bottom of the result (`.g-preview`):
  "Preview · <format>", "N rows × M columns", for INSERT / UPDATE "Table <name>", **Copy** ("Copied ✓"), ✕ (also
  Escape in the grid). It follows selection changes, closes with a new result, and shows at most 200 rows / 200 lines
  / 100 000 characters with a note ("Preview shows the first 200 rows · Copy copies all N"). Copying is never capped;
  over 100 000 cells a toast says it is copying first.
- **Toolbar chip** "⌘C copies as: <format> ▾" in the result pill (label `formatBinding("Mod-C")`: ⌘C /
  Ctrl+C): a radio menu of every format but UPDATE; stored in Settings `grid.copyFormat` (default `"tsv"` = the
  behaviour before v0.21, also Settings › Results grid). Plain copy flashes "Copied N cells" (TSV) / "Copied N rows as
  <format>" in the pill. Copy with column names: TSV (default TSV or IN list) gets a header row; the other formats
  already carry the names and stay as they are.
- **Palette**: "Copy selection as…" (`copySelectionAs`) opens the formats at the selection of the visible result grid
  of the active tab (the one focused last).

### Unsaved files on quit / close / sign out
- **Which files**: consoles bound to a SQL file with unsaved changes (`FileBinding.unsavedState()`), in tab order;
  untitled consoles and read-only compare tabs are not listed. Line: file name, "<console> · <folder>" (desktop, home
  shortened to `~`) / "<console> · in this browser" (web), state "N lines changed" (lines between the common first and
  last lines of the saved and current text) / "modified" (baseline unknown, texts over 4 MB) / "new, never saved".
- **Dialog** (`role="dialog"`, `aria-modal`, titled by its heading, focus trap, Escape / scrim = Cancel — the frame
  `ui/modal.ts`, which `webDialogs.ts` now uses too): "Quit DataTrip with unsaved files?" / "Close DataTrip with unsaved
  files?" / "Sign out with unsaved files?" / "Restart DataTrip with unsaved files?", "N SQL files have changes that
  aren’t saved to disk. Choose which to save before you quit.", the list (all checked), a note, Cancel | Don't save
  (web: Sign out without saving) | "Save N and quit / close / sign out / restart" (no file checked: Quit / Close / Sign
  out / Restart). Saving uses each console's Save (FILE_CHANGED asks before overwriting); a cancelled or failed save
  stops: DataTrip stays open on that console with a toast. Then the workspace is saved (at most 3 s) and the action
  runs. Nothing unsaved → no dialog.
- **Desktop**: `src-tauri/src/exit.rs`. The frontend listens for the event `quit-requested` (payload `"close"` |
  `"quit"`) and then calls `set_exit_guard(true)` (`false` on `pagehide`). While guarded: the window's close request is
  prevented and asked (`"close"`); the macOS app menu's Quit is now a custom item `quit` with `CmdOrCtrl+Q` (not
  predefined) and asks (`"quit"`), without the guard it exits at once; `RunEvent::ExitRequested` without an exit code
  is prevented and asked while the main window exists. `app_exit` marks the exit approved and calls `app.exit(0)`;
  exits with a code (that one, the updater's restart) are never held. Both commands are desktop-only
  (`check-operation-parity.mjs`). The frontend's exit gate (`exitGate`) runs one decision at a time; once quitting was
  chosen, a further request exits without asking (no loop). The update restart asks the same question first
  (`setBeforeRestart` may return `false` = stay). Exits the app can't intercept (e.g. the system ending the process)
  are unchanged.
- **Web**: Sign out (account menu, ⌘K, ☰ › Help) asks first; closing the tab keeps the browser's own leave-page
  prompt (v0.18).

## v0.21 — results under statements

Board Y, scene "Results under statements". Frontend only; no new commands, no wire changes. Pure logic with node
tests: `src/ui/inlineResults.ts` (`node scripts/test-inline-results.mjs`); block DOM in `src/ui/inlineView.ts`, block
widgets in `src/ui/editor.ts`, wiring in `src/ui/console.ts`, styles in `src/styles/inline.css`.

### Switch and settings
- Each console has a **Results** segmented switch at the end of its capsule controls: **Panel** (the result panel,
  unchanged) | **Under statements**. `ConsolePane.resultsMode`, `setResultsMode(mode)`, `toggleResultsMode()`.
- `WsConsole.results?: "panel" | "under"` (workspace); absent (older workspaces) → the setting below. Reopen closed
  tab does not carry it (the console starts with the setting, like its results are not kept either).
- Settings › **Console** (new section): `console.showResults: "panel" | "under"` (default `"panel"`, the mode of new
  consoles) and `console.inlineRows` (rows in a block: 5 / 10 / 20 / 50, default 10, clamped 1–100; applies to
  blocks built afterwards).
- Keymap / ⌘K: **Toggle results under statements** (`toggleInlineResults`, MenuCommand id too); no default binding in
  any preset (not in the native / ☰ menu).

### Blocks
- A block is a CodeMirror block widget (`Decoration.widget({ block: true, side: 1 })`) at the end of the statement's
  last line, provided by a state field (`makeInlineField`) next to the run gutter's field. Statements sharing a line
  stack their blocks in statement order. Widgets add no gutter markers: the v0.20 ▶ placement is unchanged.
- **Anchors** (`InlineAnchor { key, from, to, sql, stale }`) follow edits (`relocateAnchors`): start mapped forward,
  end backward, then snapped to the run field's statement whose code (from its first non-comment token) overlaps;
  dropped when the range collapsed (statement deleted / replaced as a whole) or no statement is there any more
  (deleted, commented out). `stale` = the statement's text differs from the text that ran, whitespace-insensitive
  (undo makes it fresh; reformatting does not fade) → the block is faded (`.ir-stale`, opacity) until it runs again.
  A re-anchored block (`rebaseInline`) is stale at once if the statement changed while it ran. Two blocks merged
  onto one statement both fade; the next result there removes the other.
- **Performance**: the widget's `eq` compares the result id (+ fade); the block element is built once per result
  by the console and moved into a fresh host on each draw; a fade change only toggles a class (`updateDOM`). Edits
  rebuild the decoration set from cached decorations (no DOM work).
- **Content** (`inlineView.ts`): header — ▾ / ▸ collapse, title (`inlineTitle`: the first top-level FROM table of a
  SELECT / WITH, the target of UPDATE / INSERT / DELETE, the command of a Redis / Kafka line, else "Result"; errors
  "Error" in red), meta (`rowsMeta`: "3 rows · 14 ms", "500+ rows · 1.20 s", counted totals; `okMeta`: "Updated 3
  rows" / "Inserted …" / "Deleted …", else "Done · 4 ms"; `errorMeta`: "after 6 ms", measured in the client), **Open
  in results ⤢** (not for errors), ✕. Body — rows: a plain read-only table of the first `inlineRows` rows (type
  colors like the grid's `k-*` classes under `html.grid-types`, numbers right-aligned, NULL text, values cut at 200
  characters + CSS ellipsis at 280 px, horizontal scroll inside the block), footer (`rowsFooter`: "All 3 rows shown",
  "Showing 10 of 500+ rows — Open in results for more", "No rows"); statements without rows: "3 rows affected" /
  "Statement executed"; errors: the message plus Reconnect / Go to error / Fix with AI / What does this mean? as in
  the panel. Cells: click / drag / Shift-click select a rectangle, ⌘C copies it as TSV (⇧⌘C with column names),
  ⌘A selects all, Esc clears.
- Running: an existing block dims with "Running…"; a statement without one shows a collapsed "Running…" placeholder
  that is removed if the statement never runs (an earlier one failed, Cancel).

### Results stay result tabs
- In "Under statements" a run does not clear the panel: every result is still a result tab (`ResultItem`, now with
  `kind`, `ok`, `err`, `inlineKey`), and each block is a view of one tab (`inline: Map<key, ResultItem>`). Re-running a
  statement replaces its block and removes the previous tab. Before each run (and Explain), tabs without a live block
  (closed ✕, statement deleted, Explain plans, results that could not be placed) leave the panel — never tabs with
  pending edits. Result tab labels become "<title> · <rows>".
- Statements are placed by the positions the run came from (statement at the cursor, the selection's statements,
  Run all, gutter ▶); other runs (history, Edit parameters, Run SQL text) locate the text in the editor. A result
  that cannot be placed shows in the panel (opened as below).
- **Open in results ⤢**: the panel comes back (`.console.inline-results.peek`, strip "Result panel · Hide panel") with
  that tab active; everything works there as before (all rows, paging, Count rows, export, value viewer, copy,
  edits, filter bar). Hide panel / switching modes hides it again. Explain plan always shows in the panel (opened the
  same way). Filter / sort, Load more, Count rows, Run again and loading page 1 again update the block (later pages stay in the panel).
- Switching to "Under statements" gives the panel's results whose statement is still in the editor a block (newest
  first); switching to "Panel" removes the blocks (the tabs stay).
- **Hibernation** (v0.17): blocks hold only their shown rows; when a result is released, its block becomes
  "Results released · N rows", collapsed, with **Run again** (`runAgain`, the same statement and parameter values).
- Unchanged: parameters popover (asked before the run), production confirmations, risky-statement confirmation,
  cross-source results (shown inline like any other), Redis / Kafka consoles (replies inline per command line).

### v0.21 — initial bundle
The web build's initial JavaScript must stay under 400 kB gzip (checked in `scripts/test-web-browser.mjs`). The help center and article texts (`src/ui/helpView.ts`, `src/help/articles.ts`) and the explain plan parser and view (`src/ui/explainPlan.ts`, `src/ui/explainView.ts`) now load on first use. `src/ui/help.ts` keeps the entry points (`openHelp`, `errorHelpButton`, `helpHint`) and the error → article matching (`src/help/errorHelp.ts`), so whether an error gets a "What does this mean?" button is still decided at once.

### v0.21.1 (release 0.6.1) — quit guard only for the main window
The unsaved-files guard (`exit.rs`) asked the frontend whenever *any* window was about to close. When the Vault OIDC sign-in window closed (DataTrip closes it once the login finishes, or the user closes it to cancel), the frontend took that as "close DataTrip" and quit the app. Only the main window (`exit::MAIN_WINDOW`, label `main`) now goes through the question (`exit::guards_close_of`); other windows close normally.

## v0.22 — blank lines separate statements

Bug: two queries separated only by blank lines (the first without a `;`) got one ▶, and run at the cursor sent both
as one statement. Frontend only (no commands, no server change); the Run SQL file splitter (`sqlfile.rs`) is
unchanged. Pure logic with node tests (`node scripts/test-sqlsplit.mjs`): `src/sqlsplit.ts`; options in
`src/ui/sqlutil.ts` (`splitOptionsFor`); `src/ui/runGutter.ts` unchanged apart from a note.

- **Where**: `SplitOptions.blankLines` (default off) + `SplitOptions.dialect` (`postgres` | `mysql` | `sqlite` |
  `mssql`; absent = generic, the most conservative). `splitOptionsFor` turns it on for the four SQL drivers, so it
  applies wherever the console splits: run gutter ▶ (incremental `resplitStatements`), run at cursor / Format SQL /
  insert position (`statementAt`), Run all and the statements of a selection, parameter highlighting, the paging
  check (one SELECT). Redis / Kafka consoles keep one ▶ per command line. Callers without options (SQL file
  statement counts, `console.ts` drag and drop) split on `;` only, as before.
- **`;` is unchanged**: a `;` (outside strings, quoted names, comments, `$tag$` bodies, `[…]`) always ends a statement
  exactly as before (0.7.0: except inside a BEGIN … END block / under a MySQL `DELIMITER`); blank lines only split
  *inside* what `;` leaves together.
- **A blank-line split** happens at a run of whitespace containing ≥ 2 line breaks (at least one whitespace-only
  line; comments around it are fine, blank lines inside a comment / string don't count) after the statement has
  content, only when **all** of these hold:
  1. top level: parenthesis depth 0, no open `BEGIN … END` block, no open `CASE … END`, no MySQL client `DELIMITER`
     other than `;` active (strings, quoted names, comments, dollar bodies are skipped by the scanner anyway);
  2. the statement so far is not one that runs on into a body: `CREATE` / `ALTER` of a TRIGGER, FUNCTION, PROCEDURE /
     PROC, EVENT, RULE or PACKAGE (detected before the object kind is settled, e.g. after `OR REPLACE`, `DEFINER=…`);
     statements starting IF, WHILE, ELSE, ELSEIF, ELSIF, LOOP, REPEAT (T-SQL / MySQL control flow), MERGE; `ALTER
     DEFAULT PRIVILEGES`;
  3. its head is complete: WITH has reached its main statement (SELECT / INSERT / UPDATE / DELETE / MERGE / VALUES /
     TABLE at top level; a WITH right after `AS` / `FOR` — `CREATE … AS WITH`, `CURSOR FOR WITH` — starts a CTE list
     again); INSERT / REPLACE has its body (VALUES / VALUE / SELECT / WITH (→ CTE rule) / TABLE / SET / EXEC /
     EXECUTE, or `(SELECT …)`); UPDATE has reached SET; EXPLAIN has reached the explained statement (SELECT, WITH,
     INSERT, UPDATE, DELETE, MERGE, VALUES, TABLE, EXECUTE, CREATE, DECLARE, REPLACE; then that statement's rules);
     CREATE TABLE has its column list `(`, AS, LIKE or a query; CREATE VIEW has AS; DECLARE … CURSOR has FOR;
  4. the statement does not end in a continuation: punctuation other than `)` `]` `}` `?` (comma, `(`, `.`, `=`, `<`,
     `>`, `+`, `-`, `*` (not a wildcard: after `.` `,` `(` or a keyword — `RETURNING *`, `t.*`), `/`, `||`, `::`,
     `:` …), or one of the words UNION INTERSECT EXCEPT MINUS ALL DISTINCT AS
     AND OR NOT XOR ON USING JOIN INNER LEFT RIGHT FULL OUTER CROSS NATURAL LATERAL APPLY STRAIGHT_JOIN FROM WHERE SET
     SELECT INTO VALUES VALUE BY THEN ELSE WHEN IN IS LIKE ILIKE BETWEEN RETURNING WITH RECURSIVE TABLE OVER PARTITION
     WINDOW LIMIT OFFSET HAVING GROUP ORDER CASE FOR EACH OF AFTER BEFORE INSTEAD DO ANY SOME EXISTS ESCAPE SIMILAR
     REGEXP RLIKE GLOB MATCH AT COLLATE INTERVAL TOP NULLS CHARACTER TO ADD MODIFY CHANGE RENAME CONSTRAINT REFERENCES
     PRIMARY UNIQUE CREATE ALTER TRUNCATE GRANT REVOKE DENY INSERT REPLACE MERGE DELETE EXPLAIN COPY DECLARE CURSOR
     CALL EXEC EXECUTE DESCRIBE SHOW USE LOCK COMMENT PRAGMA ATTACH DETACH REFRESH PREPARE DEALLOCATE RELEASE BULK IF
     ELSIF ELSEIF WHILE RETURN RETURNS DIV MOD TEMP TEMPORARY MATERIALIZED VIEW FETCH FILTER WITHIN OUTPUT
     DISTINCTROW; also `DUPLICATE KEY` / `NO KEY` (→ UPDATE), `END TRY` (→ BEGIN CATCH). Not: `DEFAULT VALUES`, and ON
     after `=` or in a SET / PRAGMA statement (`SET NOCOUNT ON`). A word after `.` is a name, never a keyword;
  5. (0.7.0: SQL Server `GO` / `GO n` lines end the statement themselves — "0.7.0 — compound statements");
  6. the first token after the blank lines (comments skipped) starts a statement in the dialect:
     - all: SELECT WITH INSERT UPDATE DELETE CREATE ALTER DROP VALUES BEGIN COMMIT ROLLBACK SAVEPOINT RELEASE EXPLAIN;
     - PostgreSQL also MERGE TRUNCATE GRANT REVOKE COMMENT ANALYZE VACUUM SET SHOW START CALL EXECUTE PREPARE
       DEALLOCATE DECLARE COPY LOCK REINDEX CLUSTER REFRESH LISTEN NOTIFY UNLISTEN RESET DISCARD CHECKPOINT DO;
     - MySQL also REPLACE TRUNCATE GRANT REVOKE DESCRIBE ANALYZE OPTIMIZE SET SHOW USE START CALL EXECUTE PREPARE
       DEALLOCATE DECLARE LOCK UNLOCK;
     - SQLite also REPLACE ANALYZE VACUUM PRAGMA ATTACH DETACH REINDEX;
     - SQL Server also MERGE TRUNCATE GRANT REVOKE DENY SET USE SAVE EXEC EXECUTE DECLARE PRINT RAISERROR THROW DBCC
       WAITFOR IF WHILE;
     - generic (no dialect) also TRUNCATE GRANT REVOKE SET.
     With checks: WITH only as `WITH name AS` / `WITH name (` / `WITH RECURSIVE` (not WITH (NOLOCK), WITH TIME ZONE,
     WITH CHECK OPTION, WITH ROLLUP, WITH ORDINALITY …); DROP only before an object kind (TABLE VIEW INDEX SEQUENCE
     SCHEMA DATABASE FUNCTION PROCEDURE PROC TRIGGER TYPE USER ROLE DOMAIN EXTENSION MATERIALIZED SERVER EVENT LOGIN
     COLLATION CONVERSION AGGREGATE OPERATOR POLICY PUBLICATION SUBSCRIPTION RULE STATISTICS TABLESPACE TEXT LANGUAGE
     OWNED TEMPORARY SYNONYM ASSEMBLY CERTIFICATE CREDENTIAL ACCESS CAST TRANSFORM PACKAGE — so DROP COLUMN /
     CONSTRAINT / DEFAULT continue an ALTER TABLE), ALTER the same plus SYSTEM, FOREIGN, LARGE, DEFAULT PRIVILEGES;
     SET never after an UPDATE / INSERT / REPLACE / MERGE / ALTER / CREATE statement or one containing a top-level
     UPDATE (ON CONFLICT DO UPDATE SET, FOR UPDATE …); REPLACE not before `(` (the function); START only before
     TRANSACTION; SAVE only before TRAN / TRANSACTION; COMMENT only before ON; USE not before INDEX / KEY; LOCK not
     before IN; DO only before a string / dollar body or LANGUAGE; ANALYZE not after VACUUM / FREEZE / VERBOSE; IF not
     after an object kind / COLUMN / CONSTRAINT (`DROP TABLE ↵ IF EXISTS`); MySQL: SELECT / WITH / VALUES / TABLE /
     REPLACE never split from a CREATE TABLE that has no query / LIKE yet (`CREATE TABLE t (…) SELECT …`). TABLE and
     DESC are not statement starts (ORDER BY x ↵ DESC).
- **Blocks** (0.7.0: they also keep `;` inside the statement — "0.7.0 — compound statements"): no blank-line split
  inside an open BEGIN … END block or CASE … END, nor while a MySQL client `DELIMITER` other than `;` is active.
- **The split**: the first statement ends at its last token / trailing comment before the blank run (`terminated:
  false`, `endWithTerminator = end`); the next starts at the first non-whitespace after it (a comment there is its
  leading comment), its ▶ on its first non-comment line (`contentStart`, v0.20). Run at the cursor on the blank lines
  between two statements: today's gap rule — the closest statement before the caret, else the one after (`statementAt`);
  the gutter highlights no statement there (`activeRunStmt`).
- **Incremental**: `Statement` gains `decidedBy` (the text before it decided the statement and its following boundary;
  `endWithTerminator` for a `;`, past the next statement's first token(s) for blank lines, length + 1 for the last) and
  `carry` (0.7.0: the active MySQL client delimiter after the terminator when it isn't `;`, else ""; blocks never
  cross a boundary). `resplitStatements` keeps the statements
  with `decidedBy ≤ change.fromA`, resumes at the boundary after them (after the `;` with its carry, or at the next
  statement's start with neutral state) and stops at the first boundary after the change that was an old boundary with
  the same state. Equal to a full split (randomized edit tests per dialect); a plain full split costs about the same
  as before, with `blankLines` ≈ 1.3–1.5×.
- **Known conservative cases** (no split; add a `;`): a SET after an UPDATE / INSERT / ALTER / CREATE statement; any
  statement after a routine, IF / WHILE, MERGE or ALTER DEFAULT PRIVILEGES; after an unclosed BEGIN (generic, SQL
  Server) or `(`. **Known splits that may surprise**: MySQL `ALTER TABLE t ↵ DROP INDEX i` (INDEX is an object kind;
  both halves then fail); SQL Server batches that use variables across blank lines (`DECLARE @x …` ↵ `SELECT @x`) now
  run as separate statements, as they already did with `;`.
- **Dialect lexing** (all splits, `;` included; `splitOptionsFor` sets them): `SplitOptions.dashCommentSpace` — MySQL /
  MariaDB `--` starts a comment only before whitespace, a control character or the end (`SELECT 5--1; DELETE FROM t`
  is two statements; before, `--1; DELETE…` was taken for a comment and merged them); `SplitOptions.nestedComments`
  (default true) — block comments nest in PostgreSQL and SQL Server, not in MySQL / SQLite (there the first `*/` ends
  the comment); `SplitOptions.bracketEscapes` (default true) — `]]` inside `[…]` is an escaped `]` in SQL Server,
  SQLite's `[names]` have no escape (`[a]]` ends at the first `]`). Tested against an independent reference lexer
  (random texts, every dialect, with and without blank-line rules).

## SQL safety — TypeScript (tests, coverage gate, real-DB fixtures)

See [docs/sql-safety-ts.md](docs/sql-safety-ts.md). `npm run test:sql` runs the SQL tests with 100 % line and branch
coverage required for the modules in `scripts/sql-coverage.json` (CI: `check` job) and writes
`target/sql-fixtures/ts-*.jsonl` for the real-database harness. Pure modules split out for it (no behaviour change):
`src/ui/runSafety.ts` (risky / read-only / typed-transaction decisions of the console), `src/ui/explainSql.ts` (EXPLAIN
wrappers and the BEGIN … ROLLBACK every ANALYZE runs in), `src/ui/sqlTemplates.ts` (statements the UI writes or runs by
itself), `designerSql.applyPlan` (Apply order). Every SQL-building or SQL-deciding module added later goes into
`scripts/sql-coverage.json`.

## SQL safety — Rust (tests, real-database harness, coverage gate)

See [docs/sql-safety.md](docs/sql-safety.md). No command, argument or wire-type change. Behaviour changes:

- **Grid edits** (`apply_edits`): every UPDATE / DELETE must affect exactly one row, otherwise all edits of the call
  are rolled back (savepoint inside a manual transaction) and the error says how many rows matched; a NULL key
  value is refused (`Cannot change a row whose key column <c> is NULL`); PostgreSQL column types are only used in
  `CAST($n AS <type>)` when they are plain type names (`Invalid column type: …` otherwise). SQL Server counts
  the statement's own rows (not its triggers').
- **Read-only sessions**: the statement guard (hosted PostgreSQL / MySQL and now every SQL Server read-only
  session, desktop included) is dialect-aware (`crates/datatrip-core/src/sqlguard.rs`): one statement, read-only
  first word, no write / lock / side-effect word or quoted name anywhere, under every lexing mode of the server.
  `SHOW …` (MySQL `SHOW CREATE …`) is accepted on hosted read-only MySQL; MySQL `'a\'b'` literals are refused
  there (write `'a''b'`). Redis read-only refuses the same writes as the frontend's `classifyRedisCommand`.
- **Export as SQL**: MySQL doubles backslashes in string literals; SQL Server writes non-ASCII strings as `N'…'`.
- **Run SQL file splitter**: MySQL `--` is a comment only before whitespace; block comments nest only on
  PostgreSQL / SQL Server; `]]` escapes `]` only on SQL Server (same rules as `src/sqlsplit.ts`).
- **Import**: a PostgreSQL target type that isn't a plain type name binds without a cast.
- CI: `.github/workflows/sql-safety.yml` (PostgreSQL 16 + 13, MySQL 8.4, MariaDB 11, SQL Server 2022, SQLite);
  the gated modules are listed in `scripts/rust-sql-coverage.json`; the standard fixture is
  `docs/sql-fixture-schema.json`.

### v0.23 — MySQL `_bin` collation text
MySQL sets the BINARY flag on text columns with a `_bin` collation (e.g. `utf8mb4_bin`), and sqlx 0.8 reports them as VARBINARY / BLOB without exposing the character set, so their values were shown as `0x…` hex. Found by the real-database edit tests. `db/mysql.rs` `binary_as_text` now sends a BINARY/BLOB-typed value as text when its bytes are valid UTF-8 with no control characters other than tab / CR / LF; real binary data (and BIT / GEOMETRY) stays `0x…`. Grid edits are unaffected (they use the catalog type, and the same bytes are written back); the value viewer opens such text in Text / JSON mode (`valueFormat.defaultMode` only picks Hex for `0x…` values or non-text cells of binary columns).

### v0.23 — SQL Server negative decimals
tiberius' `Display` for `Numeric` prints a sign on both the integer and the fractional part (`-5.25` became `-5.-25`), so negative DECIMAL / NUMERIC values from SQL Server showed wrong in the grid and broke SQL export, Copy as and re-import. Found by the real-database export round-trip test. `db/mssql.rs` `numeric_text` now formats the unscaled value and scale itself.

## v0.24 — performance insights & slow query detection (board AC)

Approved design: `/home/claude/canvas/project/Performance.dc.html` (generator `gen/perf.py`).

### Table statistics (shared API — the SQL editor, board AB, consumes it)

| command | args | returns |
|---|---|---|
| table_stats | sessionId, schema: string\|null | TableStat[] |

- `TableStat { schema, name, rows: number|null, totalBytes: number|null, lastAnalyze: string|null, lastAutoanalyze:
  string|null }` (ISO 8601 UTC `2026-12-08T09:14:00Z`; null = unknown). One entry per table of the session's database
  (`schema` limits it to one schema; MySQL: one database; SQLite: always `main`).
- Per engine (pure, coverage-gated `crates/datatrip-core/src/table_stats_sql.rs`; I/O glue `table_stats.rs`; real-DB
  test `tests/sql_table_stats.rs` through a **read-only** session — every query passes the read-only guard):
  PostgreSQL `pg_class.reltuples` (null when never analyzed: `reltuples < 0`, or 0 rows in 0 pages while the heap has
  data; partitioned parents null), `pg_total_relation_size`, `pg_stat_user_tables.last_analyze / last_autoanalyze`
  (tables, partitioned tables, materialized views); MySQL / MariaDB `information_schema.TABLES` `TABLE_ROWS`,
  `DATA_LENGTH + INDEX_LENGTH` (base tables), last analyze = `mysql.innodb_table_stats.last_update` when readable;
  SQL Server rows `sys.dm_db_partition_stats` (heap / clustered index; without VIEW DATABASE STATE: `sys.partitions`),
  size `sys.allocation_units`, last analyze = newest `STATS_DATE` (UTC); SQLite `sqlite_stat1` (first number of
  `stat`, max per table) when ANALYZE has run, else rows null; size null.
- Frontend: `src/ui/tableStats.ts` (wiring) + `src/ui/tableStatsCore.ts` (pure, gated, tests in
  `scripts/test-perf.mjs`):

```ts
getTableStats(connectionId: string, database: string | null): Promise<Map<string, TableStat>>
peekTableStats(connectionId: string, database: string | null): Map<string, TableStat> | undefined
statKey(driver, schema, table): string            // map key
identKey(driver, ident, quoted): string           // fold one identifier as the server resolves it
findStat(map, driver, { schema: string|null, table }, defaultSchema: string|null): TableStat | undefined
invalidateTableStats(connectionId?: string): void
TABLE_STATS_TTL_MS                                // 10 min
```

  - Keys: `schema + "." + table` as the catalog spells them, **lower-cased for MySQL / MariaDB, SQL Server and
    SQLite**; PostgreSQL keeps the catalog spelling (fold an unquoted reference with `identKey(driver, x, false)`
    first: unquoted → lower case, quoted → as written). Two tables with the same key (MySQL names differing only in
    case): the entry with more rows (unknown counts as more) wins, so lookups stay conservative.
  - `database` null = the connection's default database (the explorer's main session); another name runs on the
    explorer's session of that database (`store.ensureDb`, opened if needed). Rejects when the data source isn't
    connected in the explorer, is Redis / Kafka, or the server refuses — treat a rejection as "unknown".
  - Cache: one in-flight request per (connection, database); entries live `TABLE_STATS_TTL_MS`; **every schema
    refresh of the connection** (`store.onSchema`: explorer Refresh, DDL run in a console, connect / reconnect) drops
    them, and a refresh during a request drops that request's result. `peekTableStats` never sends anything (use it in
    render / completion paths; call `getTableStats` once when a console connects to warm it).
  - `findStat`: qualified reference → exactly that schema; unqualified → the default schema first (PostgreSQL search
    path head, SQL Server default schema, MySQL database, SQLite `main`), else the only table of that name in any
    schema; undefined when unknown / ambiguous.

### History runs (slow marks, regressions, My slow queries)

| command | args | returns |
|---|---|---|
| history_runs | connectionId: string\|null, sql, limit | HistoryEntry[] |
| slow_history | connectionId: string\|null, search: string\|null, minElapsedMs, limit | HistoryEntry[] |
| session_backend | sessionId | number\|null |

- `HistoryEntry.fingerprint: string|null` — normalized query (`crates/datatrip-core/src/query_fingerprint.rs`, pure,
  coverage-gated): comments / whitespace dropped, literals and parameters → `?`, words lower-cased (quoted names kept),
  `IN (…)` folded, alike `VALUES` tuples folded, DataTrip's paging wrapper removed. Stored with every new history row;
  opening an older `history.db` adds the column (`ADD COLUMN`, rows kept) and back-fills it (`PRAGMA user_version` =
  fingerprint version, so a later normalization change re-fingerprints). SQL in `store_sql.rs` (gated); real-file test
  `tests/sql_history_fingerprint.rs`.
- `history_runs`: entries with the fingerprint of `sql` (one connection, or all when null), newest first. `slow_history`:
  entries with `elapsedMs >= minElapsedMs` (History › Slow only, My slow queries), newest first. Both read the local
  history only — nothing is sent to a data source. Web: limits capped at 500, `sql` ≤ 256 KiB.
- `session_backend`: the server id of a session's connection (PostgreSQL pid, MySQL connection id, SQL Server session
  id) for "Still running"; sends nothing; null when unknown.

### Settings and per data source flags

- `settings.json` `performance` (`src/ui/perfSettings.ts`, pure, gated; Settings › Performance, `perfSettingsUi.ts`):
  `{ warn: true, warnRows: 100000|1000000|10000000 = 1000000, selectGuard: false, stillAfter: 3|5|10|30 = 5,
  showWait: true, notify: true, slowMs: 1000|2000|5000|10000 = 2000, regression: 2|3|5 = 3, prodStrict: true }`.
  Unknown keys dropped, bad values → defaults. `prodStrict` on a production data source: warning threshold ÷ 10
  (100k by default), Still running after at most 3 s.
- `ConnectionConfig.performance: PerformanceOptions | null` (model.rs, beside `production`): `{ warn = true, wait = true,
  insights = false }`. `insights` turns on when the Performance tab of the source is first opened (the config is saved
  with it). SQLite: no live wait, no insights (warning only).

### Pre-run guard (console Run)

- Pure part `src/ui/perfGuard.ts` (gated); glue `perfConsole.ts`, loaded with the first run (dynamic import). Runs
  after the parameters popover and before the production / risky confirmations; never in a manual or typed transaction,
  never for Redis / Kafka, cross-source statements or production writes (those get the estimate in their single
  confirmation instead: a "Reads ~83M rows · Seq Scan …" line from the same plain EXPLAIN).
- Candidates: one SELECT (plain reads; only with `selectGuard`, off by default since 0.7.2 — a console SELECT fetches
  only its first 500 rows anyway; the 0.7.0 `checkSelect` key, on by default, is dropped), UPDATE, DELETE. The tables after FROM / JOIN / UPDATE /
  USING are looked up in the cached table statistics (`peekTableStats`, else `getTableStats` raced against 1 s): all
  known and together under the threshold → the statement runs with **zero extra round-trips**. Otherwise one plain
  EXPLAIN (never ANALYZE; SQL Server `SHOWPLAN_XML`, SQLite `EXPLAIN QUERY PLAN`) on the console's session with a 1.5 s
  timeout; a timeout / error lets the run go ahead. The plan's scanned rows above the threshold → the warning chip under
  the statement: "Scans ~83M rows · Seq Scan on payments …" with **Run anyway ↵**, **Explain** (plan view; nothing
  runs), **Add LIMIT 500** (plain SELECT only; writes `LIMIT 500` / SQL Server `TOP (500)` into the editor and checks the
  new plan again) and **✕ / Esc** (nothing runs; ⌥-click: never warn for this exact statement again this session).
  The user's SQL is never changed without the Add LIMIT click; the guard never blocks without a visible choice.

### While running / after

- "Still running" (`stillRunning`) after `stillAfter` seconds: elapsed time, Explain plan (a second session — the
  explorer's — never the running statement's: PostgreSQL plain EXPLAIN, MySQL `EXPLAIN FOR CONNECTION`, SQL Server the
  running request's plan), Cancel; with `showWait` and the source's `wait` flag, every 2 s the live wait from the second
  session (`liveWaitSql`: `pg_stat_activity` + `pg_blocking_pids`, PROCESSLIST + `sys.innodb_lock_waits`,
  `sys.dm_exec_requests`) and, for a lock, the blocking session with "Open Sessions & locks".
- Runs over 30 s that end in a tab that isn't shown (or while DataTrip is in the background) → toast / system
  notification (`notify`).
- After a run ≥ `slowMs`: a "slow" chip on its result tab (`slow · 3.4×` when it is a regression); History marks slow
  entries, has **Slow only**, and expands an entry into its runs chart (median line, ≤ 12 newest runs), the note,
  Explain, Open in console and All runs. Regression = this run ≥ `regression` × the median of **at least 3** earlier
  successful runs of the same fingerprint (`perfHistory.ts`, pure, gated; failed runs are never a baseline).

### Performance tab (insights)

- `TabPane.kind = "performance"`, one per data source, `src/ui/perfPane.ts` loaded on first open (dynamic import), not
  restored on launch. Opened from the explorer's data source menu › Performance insights, ⌘K "Performance insights of
  <source>" / "My slow queries" (section `mine`), the app menu (and macOS native menu) Performance insights, and the
  remappable keymap action `performance` (no default binding).
- Its own read-only session; every statement is one read of statistics views / catalogs from `src/ui/perfSql.ts`
  (pure, gated; every statement runs on PostgreSQL 13 / 16, MySQL 8.4, MariaDB 11 and SQL Server 2022 in
  `ts-perf.jsonl`, both the Ready and Not set up paths through `when` probes). Sections: Top queries
  (`pg_stat_statements` since reset; `events_statements_summary_by_digest` since start; Query Store last hour / 24 h /
  7 days, else the plan cache; "Last hour" on PostgreSQL / MySQL = the difference of DataTrip's own readings, one every
  5 minutes while the tab is open), Indexes (unused since reset / start, duplicate or prefix-covered; primary keys,
  unique indexes and constraint indexes never listed), Tables & vacuum / Tables (dead rows, autovacuum, DATA_FREE,
  SQL Server fragmentation on request), Transactions (open > 5 min, blocking, holds back vacuum), Cache & I/O, and My
  slow queries (local history grouped by fingerprint: runs, median, worst, last, trend — works for every engine,
  SQLite included).
- States per section: Loading, Ready, Not set up (setup SQL with "Open setup SQL in console", Check again), No
  permission (the GRANT to ask for, Copy GRANT), Error. Actions (Drop…, VACUUM…, OPTIMIZE…, REORGANIZE…, setup, Query
  Store on) only open their SQL in a new console; running it there goes through the production confirmation.

## v0.24 — ERD schema diagram (board Z)

A read-only diagram tab (`TabPane.kind = "diagram"`, `src/ui/erdPane.ts`, loaded on first use through
`src/ui/erdOpen.ts`; styles `src/styles/erd.css`). Not restored on launch and not in "Reopen closed tab" (its layout is
saved on its own).

### Command

| command | args | returns |
|---|---|---|
| schema_relations | sessionId, parts: ("foreignKeys" \| "indexes")[] \| null | Relations |
| write_binary_file (desktop only) | path, hex: string | null |

```ts
Relations { foreignKeys: RelationFk[] | null, indexes: RelationIndex[] | null, errors: { part, message }[] }
RelationFk { schema, table, name, columns: string[], refSchema, refTable, refColumns: string[], onDelete, onUpdate }
RelationIndex { schema, table, name, columns: string[], unique: boolean, primary: boolean }
```

- Rust: `crates/datatrip-core/src/relations.rs` (I/O glue + row grouping, unit tests `relations_tests.rs`); SQL in the
  coverage-gated `db/catalog.rs` (`pg_relation_fks`, `mysql_relation_fks(has_db)`, `mssql_relation_fks`,
  `SQLITE_RELATION_FKS`, rule normalisation `fk_rule`); indexes reuse the introspection index queries. Each statement
  runs through `Session::execute` (read-only guard applies, no history). Desktop adapter `src-tauri/src/erd.rs`; web
  `src-web/src/operations.rs` (per-user session, ≤ 8 parts).
- Scope: PostgreSQL / SQL Server every non-system schema of the session's database; MySQL / MariaDB the current
  database (`DATABASE()`; every non-system one without); SQLite `main`. One FK row per column pair in key order.
- `onDelete` / `onUpdate`: `NO ACTION` | `RESTRICT` | `CASCADE` | `SET NULL` | `SET DEFAULT` (PostgreSQL codes, SQL
  Server `SET_NULL` style and MySQL words normalised; MariaDB reports an unspecified rule as `RESTRICT`, MySQL as
  `NO ACTION`). SQLite: constraint name `<table>_fk_<id>` (as the explorer shows it); `refColumns` empty when the key
  references the parent's primary key implicitly (the UI uses the parent's key).
- A part that fails (timeout, permission) is in `errors` with its message — the other part still comes back; the call
  itself only fails for an unknown session or a Redis / Kafka source. More than 500 000 catalog rows for a part = that
  part fails (never cut silently).
- Meant for reuse (schema compare): `RelationFk` / `RelationIndex` plus `introspect` (columns, types, nullability,
  primary keys) describe a schema's tables and constraints; `buildModel` (`src/ui/erdModel.ts`) turns them into
  tables with markers and relations with cardinality / index coverage.
- `write_binary_file`: hex text → bytes, written atomically (temp file + rename) to a path from the save dialog, ≤ 256 MiB.
  Desktop only (`scripts/check-operation-parity.mjs`); the browser build downloads the PNG itself.

### Opening

- Explorer: database row › **Show diagram** (scope database), schema row › Show diagram (scope schema), table ›
  **Show diagram from here** (start from that table). ⌘/Ctrl-click tables (one database; another database starts a
  new selection; the first ⌘-click keeps the selected table) — the selection's menu: Open data (n tabs), Show diagram,
  Show diagram with related (+ one FK hop), Copy names, Clear selection. Nothing else in the explorer changed.
- ⌥⌘U / Ctrl+Alt+U (`showDiagram`, menu Tools › Show diagram, native macOS menu too): the explorer's selected
  table (start from it) / schema / database, else the active tab's database.
- ⌘K: "Show diagram" per loaded database (the current one first, with the shortcut), "Show diagram from table…"
  (a table picker), group "Recent diagrams" (saved layouts).
- `DiagramRequest { connId, database (real name), scope: database | schema | tables (+related) | focus }`; one tab per
  (connection, database, scope) — opening it again focuses it.

### Behaviour

- Data: columns / types / nullability / primary keys from the explorer's introspection (`store.schemasFor`), then
  `schema_relations` for indexes, then foreign keys (loading card with steps, Cancel → `cancel` on that session).
  Explorer refreshes re-read the relations and keep the layout. Base tables only (no views).
- Markers: PK; FK (column of any FK); UQ (the only column of a unique, non-primary index); IX (leads another index);
  `?` nullable. Types shortened (`timestamp with time zone` → `timestamptz`, `character varying(n)` → `varchar(n)`,
  MySQL display widths dropped…).
- Relations: unique FK (columns = a unique index / the primary key) → one-to-one; a nullable FK column → optional
  parent end; self-references loop; multi-column keys one bracketed line. Index check: some index (or the primary key)
  whose leading columns are the FK columns; none → ⚠ in the tooltip and "⚠ n without index" in the tab's controls
  (click highlights them). Relations are never inferred from column names.
- No foreign keys → info banner and a grid; a failed part → warning banner with Retry (that part only).
- Large scopes: more than 80 tables and no start table → nothing drawn, a picker (most connected tables) and
  "Draw all n (keys only)"; the table list (☰ Tables) shows every table by schema with a checkbox, hop distance and
  ⌖ (start from); Related 0 / 1 / 2 / 3 / All hops in both directions across schemas; "+n" on a card adds its hidden
  neighbours. More than 40 cards → columns Keys unless the user picked a mode.
- Layout (`src/ui/erdLayout.ts`): components laid out separately (layers by longest path, parents left, cycles broken,
  barycenter ordering, tall layers wrapped, isotonic alignment), isolated tables in a grid; Group lays out each schema
  on its own. Cards that were dragged keep their place; new tables are placed beside them.
- Saved (`src/ui/erdStore.ts`, local preferences `dt.erd.layout.<[conn, db, scope]>`, recent list `dt.erd.recent`)
  after a drag, zoom / pan, collapse or a toggle: positions, collapsed cards, zoom, pan, columns mode (when chosen),
  color, group. Reset to auto layout forgets the positions; "Use on <data source>…" copies the layout to the same
  database name (else the default database) and scope of another SQL data source.
- Card actions: double-click → open data (console with `SELECT * …`, run); menu: Open data, Show DDL (⌥⌘D also works
  on the selected card), Edit table… (designer), Copy name, Select related tables, Show only this and related,
  Collapse / Expand, Hide from diagram.
- Copy JOIN (`src/ui/erdSql.ts`, coverage-gated, run on every engine by `ts-erd.jsonl` fixtures):
  `JOIN <parent> [AS parent] ON <parent>.<col> = <child>.<col> [AND …]`; parent schema-qualified when it is in
  another schema than the child; alias `parent` (`parent_row` when the child is called `parent`) for equal names;
  identifiers quoted only when needed.
- Export (`erdExport.ts`, `erdSvg.ts`, golden tests `scripts/test-erd.mjs`): PNG 1× / 2× (≤ 16 000 px per side,
  transparent optional; Copy image → clipboard), SVG (system fonts, nothing embedded), Mermaid (types without commas,
  non-default schemas prefixed `schema_table`, names reduced to `[A-Za-z0-9_]` and made unique), DBML (quoted names,
  composite keys as index blocks, rules as ref settings), PlantUML (a package per schema, `*` = NOT NULL).

## v0.24 — Kafka schema registry (board AD)

Approved design: `/home/claude/canvas/project/SchemaRegistry.dc.html`. Read-only registry: DataTrip only sends GET
requests (never registers schemas, changes compatibility or deletes); Produce encodes with an existing schema.

### Model
- `KafkaConfig.schemaRegistry: SchemaRegistryConfig | null` (all fields `#[serde(default)]`, old configs load
  unchanged): `{ enabled, api: "confluent"|"apicurio", url, auth: "none"|"basic"|"bearer", username, sameAsSasl,
  trustBrokerCa }`. Apicurio is used through its Confluent-compatible API (`…/apis/ccompat/v7`).
- Secret (basic password or bearer token): `set_registry_secret(connectionId, secret)` ("" clears) → keychain user
  `<id>:registry` (desktop) / `registry_secret` of the encrypted hosted record, which is dropped when the registry
  URL, API, auth kind or user changes. `sameAsSasl` uses the Kafka SASL user / password (Vault included); hosted, a
  registry change then counts as a destination change for the stored SASL password. Deleted with the connection.
- `KafkaMessage.decoded` / `keyDecoded: KafkaDecoded` (only registry-framed values when a registry is on; `value` /
  `key` keep the text / hex form for "Raw bytes"): `{ wire: "confluent"|"apicurio"|"header", schemaId, prefixLen,
  idHeader?, format?: "avro"|"protobuf"|"json", subject?, version?, messageType?, json? | error?:
  "unknownId"|"registryDown"|"auth"|"decode"|"schema", detail? }`. `KafkaConsumeResult.registryError?` = why the
  registry counted as offline during that read. `KafkaProduceRequest.valueSchema?: { subject, version|null }`;
  `KafkaProduceResult.schemaId?`.

### Commands
| command | args | returns |
|---|---|---|
| kafka_registry_test | config, password\|null, registrySecret\|null | RegistryCheck `{ ok, kind, message, product, subjects, compatibility }` |
| kafka_registry_subjects | sessionId | `{ subjects: {name, format, latestVersion, latestId}[], compatibility }` |
| kafka_registry_subject | sessionId, subject | `{ subject, versions: {version, id}[] (newest first, ids for the newest 50), compatibility, compatibilitySource: "subject"\|"global"\|"unknown", latest: RegistrySchemaText, truncated }` |
| kafka_registry_schema | sessionId, subject, version\|null | `{ subject, version, id, format, schema, references }` |
| kafka_registry_check | sessionId, subject, version\|null, value\|null | `{ subject, version, schemaId, format, typeName, template, issues: {pointer, message, line}[], notes, encodedBytes, prefixHex }` |
| set_registry_secret | connectionId, secret | null |

`kind` of a failed test / registry call: `auth` (401/403), `timeout` (connect 5 s / request 10 s), `unreachable`,
`notRegistry` (HTML or a 404 without a registry error body: "For Apicurio use …/apis/ccompat/v7"), `notFound`,
`server`, `config`. Hosted: registered in `src-web/src/operations.rs` (session operations through the user's own
session registry; test validated like `test_connection`, audited with the registry host only); the registry URL goes
through the workspace egress policy (IP-literal check, policy DNS resolver, no redirects, no proxy) and the brokers'
CA file reference is resolved like the Kafka CA.

### Decoding (`crates/datatrip-core/src/kafka_registry.rs`, `sr_*.rs`)
- On the raw bytes, before the text / hex conversion: `apicurio.<value|key>.globalId` / `.contentId` header → header
  framing; else byte 0 = 0x00 and ≥ 5 bytes → Confluent (4-byte id); when bytes 1–4 are all zero and ≥ 9 bytes →
  Apicurio 8-byte global id. Anything else is shown as before.
- Ids are fetched with `GET /schemas/ids/{id}` (+ `/schemas/ids/{id}/versions` for subject / version), references
  with `/subjects/{s}/versions/{v}` (depth ≤ 8, ≤ 64), compiled and cached per session (unknown ids too). After one
  network failure the rest of that read does not call the registry again (values stay raw, "registry offline").
- Avro (`sr_avro.rs`): natural JSON — no union wrappers (accepted when encoding), decimals as strings with the
  declared scale, date / time / timestamp(-millis|micros|nanos) / local-timestamp as ISO text, uuid, duration,
  bytes / fixed base64, maps as objects; block-encoded arrays / maps incl. negative counts with sizes.
- Protobuf (`sr_proto.rs`): proto3 + basic proto2 parser (package, imports — registry references and embedded
  google/protobuf well-known types —, nested types, maps, oneof, packed / unpacked); proto3 JSON mapping (JSON names,
  64-bit integers as strings, bytes base64, enums by name, WKT JSON forms; absent proto3 scalars shown with their
  default). Confluent message indexes after the id (a single 0 = first message); Apicurio `Ref` name prefix.
  Produce encodes the file's first message. Not supported: groups, extensions.
- JSON Schema (`sr_jsonschema.rs`): body = UTF-8 JSON; Produce validates type, enum, const, properties, required,
  additionalProperties, items / prefixItems, item / property counts, uniqueItems, ranges (incl. draft-4 booleans),
  multipleOf, lengths, simple `pattern`s (bounded backtracking matcher), allOf / anyOf / oneOf / not, local $ref.
  Other keywords (format, patternProperties, if / then / else, …) are returned as notes ("… is not checked here").
- Value / key filters also match the decoded JSON text. The console's `consume` shows decoded values;
  `produce <t> schema=<subject>[@<version>] value=<json>` encodes like Produce › Use schema.
- All decoders are pure, never panic on malformed input (property tests: decode(encode(x)) == x; random / mutated
  bytes); malformed data returns a decode error shown in the detail panel ("stopped at byte N").

### UI
- Connection dialog › **Schema Registry** (`registryConn.ts`, vault-adv style): switch, API, URL, auth, "Same as
  Kafka SASL", "Trust the brokers' CA" (shown when a Kafka CA file is set), **Test registry**.
- Explorer › Kafka › **Schemas** (between Topics and Consumer groups): subjects with AV / PB / JS chip and latest
  version; states not set up / loading / unreachable · Retry / no subjects. ⌘K / Console menu › Kafka schema registry.
- Subject tab (`subjectPane.ts`, lazy; kind "subject", not restored on launch): versions with ids, compatibility with
  its source, highlighted schema, line diff with the previous version, Used by (TopicNameStrategy) / References,
  Copy schema, Open topic; loading / unreachable / not set up states.
- Topic tab: subject chips, Show Decoded | Raw bytes, Fields as columns, badges (`Avro · v7`, `raw · id 2210?`,
  `raw · registry offline`, `raw · decode error`), "N of M decoded", offline banner (Retry / Edit connection…),
  detail panel with Schema row (Open ›), wire-format strip, reason note, Decoded | Hex. Resend… of a decoded message
  opens Produce in "Use schema" on its subject and version.
- Produce: Plain | Use schema (`produceSchema.ts`, lazy): subject + version, format / id chip, Insert template, live
  check (debounced `kafka_registry_check`, problem lines marked in the editor and listed), Send refuses until valid,
  encoding note. Production confirmation adds a **Schema** row; its command text shows
  `value=<Avro, schema id 1043, 64 B>`.
- Tests: Rust unit tests in `sr_*_tests.rs` and `kafka_registry_tests.rs` (fake transport + an in-process HTTP stub on
  127.0.0.1); `scripts/test-registry.mjs` for `registryView.ts`.

## v0.25 — saved queries & quick charts (board AE)

Owner-approved: saved queries live in the user's workspace (private per user on the hosted build); "Load all" in a
chart is capped at 50,000 rows; a saved query that has a chart opens on the chart.

### Storage and commands
- `get_saved_queries` / `save_saved_queries { library }`: `<config>/saved_queries.json` next to `workspace.json`
  (`profiles.rs`, written atomically). Hosted: `Profiles` is created per owner under `<data>/workspaces/<hash>/`, so a
  user's library is never visible to another user; guests get an ephemeral one. Desktop and web are shared
  operations (`src-tauri` + `src-web/src/operations.rs`, `api.ts`).
- Backend only refuses what can't be a library (`saved_queries.rs::validate`: a JSON object, `queries` a list of at most
  5,000 objects, at most 8 MiB serialized). The shape is owned by `src/ui/savedModel.ts`:
  `{ v: 1, queries: SavedQuery[], folders: string[] }`; `SavedQuery` = id, name, folder (`A/B`), scope
  (`source` | `engine` | `any`), description, tags, sql, params (`key`, `kind`, `default`, `defaultNull`), ask, star,
  chart, createdAt / updatedAt, lastRun. Reading is tolerant (bad entries dropped, never thrown).
- Every change (`savedStore.ts mutateLibrary`) re-reads the stored document, applies the change on top and writes it,
  one change at a time, so two windows of one user don't overwrite each other's additions.

### Safety
- Saved queries never run by themselves. Run opens a console tab named after the query and calls the console's own
  `runAll` (`consoleSaved.ts runSaved`): production confirmation, risky-statement check, parameter binding and the
  pre-run guard all apply. The run prompt's values reach the console as `preset` for `prepareParams`; they become SQL
  only through `substituteParams` (quoted per dialect, validated). Relative date defaults (`today`, `today-30d`,
  `today+2w`) are resolved to `YYYY-MM-DD` before that.
- `savedRules.ts` (gated, 100 % line + branch): scope → candidate data sources and the preselected one (console's own,
  else last-run, else first), parameter scan numbered like a console run, defaults, the run plan (asks when the query is
  saved with "Ask for values on every run" and has parameters, when a value is invalid, when no source is
  preselected), and `canReloadForChart` (= `isPageable`: "Load all" runs the statement again only when it is one
  read-only SELECT).
- `savedQueryFile.ts` (gated): the `.sql` format. Header lines are single `--` comment lines: control characters and
  line / paragraph separators in a name, folder, tag, description or default become spaces, so no value can end its
  comment and put SQL on the next line (checked with the reference lexer on 4 dialects; real-database fixture
  `ts-saved.jsonl`: the hostile header runs and a guard table survives). The SQL body is written byte for byte
  (LF line ends, no leading blank lines / trailing whitespace); a body containing a line that looks like a header
  (`-- @datatrip …`) is refused on export. Header-less files import as one query named after the file.

### File format
```
-- @datatrip saved-query 1
-- name: …            -- folder: A/B          -- runs-on: postgresql|mysql|sqlite|mssql|any
-- description: …     -- tags: a, b           -- favourite: yes   -- ask: no
-- param :from_date date default=today-30d    -- param :status text default='refunded'
-- chart: {"type":"bar","x":"reason","y":"refunds"}
-- @end
SELECT …
```
Several queries may share one file (a folder / "all" export): each starts with its own header and its body ends at the
next valid header. Unknown keys and future versions are read leniently with a note. A source-scoped query exports as
its engine (a file doesn't know your data sources). **Deviation from the board:** import reads one file at a time (the
platform file picker has no multi-select / folder mode) and export writes one file with several headers instead of
a folder of files.

### UI (all loaded on first use; initial web bundle +≈0.8 kB gzip: button, commands, hooks)
- Library drawer (`savedDrawer.ts`, bookmark button, ⇧⌘L): search, scope chip All sources / Runs here, Favourites,
  Recently run, folders (collapsed state kept in preferences), details card, ⋯ menu, Delete with Undo (9 s).
- Save query (`savedDialog.ts`, ⌥⌘S): statement at cursor | whole console, name, folder, runs on, description, tags,
  parameters with kind (inferred from the compared column) and default, Replace / Use "Name (2)" on a name clash.
- Run prompt (`savedRun.ts`): data source (when several), kind / value / NULL per parameter, validation, "Make these the
  query's defaults". Palette (`savedPalette.ts`): ↵ run, ⌥↵ open in console, ⌘↵ run with defaults.
- Import / export dialogs (`savedFiles.ts`): preview of the file, new / identical / changed, Replace / Keep both / Skip.
- Charts: `chartConfig.ts` (saved settings), `chartModel.ts` (column kinds, suggestion, aggregation: top N + Others,
  NULL as "(null)", date buckets auto day / week / month; geometry for bar, line, area, pie, scatter, number),
  `chartSvg.ts` (hand-written SVG, all data text escaped), `chartPane.ts` (settings panel, hover tips, toolbar),
  `chartExport.ts` (Copy PNG / SVG at 2×, Save image; desktop via `write_binary_file`, web downloads).
  The grid's **Chart** button opens the view over the grid (`consoleSaved.ts openChart`); a hibernated grid rebuilds it.
- Keymap: `saveQuery` (⌥⌘S), `savedQueries` (⇧⌘L; also wins inside the editor over CodeMirror's select-matches).
  Menus (macOS native `app_menu.rs` + ☰): Save query…, Saved queries; import / export in ⌘K and the drawer.
- Tests: `scripts/test-saved.mjs` (library model, file format incl. random round trips and hostile content, rules,
  chart model / SVG); coverage gate for `savedQueryFile.ts` and `savedRules.ts`; Rust `saved_queries.rs` unit tests.

## v0.25 — schema compare & migration script (board AA)

Approved design: `dev/design-gen/schemacompare.py`. A tab (`TabPane.kind = "compare"`, `src/ui/comparePane.ts`, loaded
on first use; styles `src/styles/compare.css`; pure UI helpers `src/ui/compareDiff.ts`, wire types
`src/ui/compareTypes.ts`). Not restored on launch, not in "Reopen closed tab".

### Commands

| command | args | returns |
|---|---|---|
| schema_snapshot | sessionId, schema, parts: ComparePart[] \| null | SchemaSnapshot |
| schema_compare | source: SchemaSnapshot[], target: SchemaSnapshot[], options: CompareOptions, script: ScriptOptions, labels | CompareResult |
| schema_migration | source, target, options, script, labels, selected: string[] | MigrationScript |

```ts
ComparePart = "tables" | "constraints" | "indexes" | "views" | "routines" | "sequences" | "triggers"
CompareOptions { tables, columns, indexes, constraints, views, routines, sequences, triggers, ignoreWhitespace,
  ignoreCollation, ignoreOrder, ignoreNames: boolean }        // defaults: all on, whitespace + order ignored
ScriptOptions { transaction, online, prechecks: boolean }   // defaults: true, false, true
Labels { source, target, sourceName, targetName, generatedAt }  // header / notes only
CompareResult { comparison: { objects: DiffObject[], notCompared: string[] }, changes: MigrationChange[], selection: string[] }
DiffObject { id, kind, name, table, status: "source"|"target"|"different"|"equal", source: string[], target: string[],
  details: { glyph: "+"|"-"|"~", label, detail }[] }
MigrationChange { id, object, glyph, label, risk: 0|1|2, note, requires: string[], unsupported: string | null }
MigrationScript { text, lines: { text, kind }[], statements: string[], statementCount, precheckCount, selected, total,
  risky, skipped: string[], included: string[] }
```

- `schema_snapshot` (Rust `schema_snapshot.rs`; SQL in the coverage-gated `schema_sql.rs`): one part of one schema
  (MySQL: the database; SQLite: `main` or an attached one), 1–3 catalog SELECTs per part, each through
  `Session::execute` (read-only guard, no history; ≤ 500 000 rows else the part fails). A part that fails is in
  `errors`; Redis / Kafka sessions are refused. PostgreSQL < 10 has no sequences part (error). The UI reads each part
  of both sides in parallel (progress per part) and sends the parts back; the backend merges them.
- `schema_compare` / `schema_migration` are pure (desktop and web; web ≤ 32 parts per side, ≤ 10 MiB body):
  canonical DDL (`schema_canon.rs`), comparison (`schema_diff.rs`), plan + script (`schema_migrate.rs`), all three
  coverage-gated. Same engine family on both sides (MySQL ↔ MariaDB allowed), else an error.
- Matching: tables / views / sequences by name, routines by kind + name + identity arguments, triggers by table + name,
  columns by name (a renamed column = drop + add), constraints / indexes by name — by definition with Ignore names
  or when the engine named them (SQL Server `is_system_named`). The own schema's qualifiers are dropped from
  expressions and bodies before comparing (also PostgreSQL `'schema.seq'::regclass`); bodies compare without
  comments / whitespace / keyword case unless that option is off. PostgreSQL serial columns are `serial` / `bigserial`
  / `smallserial`; their own sequences, identity and extension objects are not listed.
- Plan: changes in phases — drop triggers, views, foreign keys, indexes, keys; drop tables; sequences; (PostgreSQL)
  routines; create tables (no FKs); alter tables; add keys; create indexes; add FKs; routines; views (dependency
  order); triggers; drop routines; drop sequences; then (PostgreSQL online) CONCURRENTLY index builds after the
  transaction. Objects in the way are dropped and re-created inside the change that needs it (FKs on a column whose
  type changes; SQL Server indexes / keys / checks / defaults of an altered column; PostgreSQL views reading a
  changed / dropped column or table, transitively; SQLite views and triggers naming a rebuilt table). A changed
  object that is in the way is listed in `requires` instead; the script leaves out a change whose requirements
  aren't ticked (`skipped`).
- Risk: 2 = drop table / column, narrower type (string length, numeric digits, integer range), other type
  conversions, NOT NULL on an existing column, SQLite rebuild that drops columns or adds NOT NULL; 1 = drops of views,
  routines, triggers, indexes, constraints, sequences, PostgreSQL view rebuilds (grants lost), table option changes,
  SQL Server sequence type changes; 0 = the rest. `selection` = risk 0 and supported. Pre-checks (read-only
  `SELECT count(*) …`) for NOT NULL and narrowing. Unsupported (listed with the reason, never in the script):
  PostgreSQL partitioning changes, serial ↔ other types, a column becoming / stopping being generated; SQL Server
  IDENTITY changes.
- Dialects: PostgreSQL `SET search_path TO <target>, public` (+ `check_function_bodies = false` when routines are
  created), `BEGIN` / `COMMIT`, names qualified with the target schema; MySQL `USE`, no transaction, `MODIFY COLUMN`
  with the full definition (the target's column comment kept), `AFTER` for added columns, bodies with `;` between
  `DELIMITER $$` lines in the text (`statements` without them; 0.7.0: both the console's Run all and Run SQL file split
  the text into exactly `statements`); SQL Server `BEGIN TRANSACTION`, modules with
  `CREATE OR ALTER …` (target schema) each in its own batch — a `GO` line before and after, as SSMS scripts them (0.7.0;
  before: `EXEC sp_executesql N'…'`), `DEFAULT … FOR`; SQLite `PRAGMA foreign_keys = OFF`
  around the transaction, table rebuild (create `<t>_new` from the source text → copy common columns → drop →
  rename → indexes and triggers of the table), `PRAGMA foreign_key_check` after.
- The script only opens in a console on the target (`openConsole` with `title: "migration.sql"`); the console's
  production confirmation applies when the user runs it.

### UI

- Open: explorer schema row (MySQL / SQLite database row) › Compare schema with… (that schema as the source); ⌘K and
  Tools menu (macOS native too) › Schema compare… (the explorer selection as the source); ⌘K "Compare: <profile>".
- Setup: source / target cards (data source, database, schema; other engines marked, same engine required, the
  target ring is red on production), swap, Compare / Ignore options (n/a ones disabled), engine note, saved
  comparisons (right-click removes one), Save as comparison profile (+ name), Compare; progress per side and part,
  a failed part → Retry / Compare without it.
- Differences: pair header (Re-compare, Migration script →), filters All / Only in source / Only in target /
  Different (counts), Show equal, filter text; tree by kind; detail with status, breakdown chips, Next difference and
  the side-by-side DDL (LCS line diff, changed middle of a line highlighted). "The schemas match" when nothing differs.
- Migration script: direction (make target like source / the reverse), changes (Changes + "Needs review · unticked by
  default"; ticking ticks what a change needs, unticking unticks what needs it), One transaction / Online index builds
  / Pre-checks, script with risk-colored lines, Copy, Save .sql…, Open in console.
- After DDL on either side (explorer refresh) the result is marked out of date (Re-compare now); after a re-compare,
  "n resolved, m left".
- Profiles: local preferences `dt.compare.profiles` (pair, options, palette flag, last run) — never passwords.
- Tests: Rust unit tests `schema_sql_tests.rs` (every statement × hostile schema names × versions passes the guard),
  `schema_canon_tests.rs`, `schema_diff_tests.rs`, `schema_migrate_tests.rs` (fixture `schema_fixture_tests.rs`:
  goldens per dialect), `schema_snapshot_tests.rs`; real databases `tests/sql_schema_compare.rs`; UI
  `scripts/test-compare.mjs`.

## v0.25 — smarter SQL editor (board AB)

Frontend only: no new backend command and no new SQL. Schema data comes from what is already loaded: the explorer's
introspection of the console's database (columns with types / nullability / defaults, primary keys, foreign keys,
indexes, table comments), wave 1's `table_stats` through `src/ui/tableStats.ts` (`getTableStats` asked once per data
source + database, `peekTableStats` everywhere else; contract unchanged), and column comments through the existing
`table_extras` — only when a hover card / completion detail shows a column, cached per table until the schema is
refreshed (`store.onSchema`).

### Modules
- `src/ui/sqlScope.ts` (pure, coverage-gated): tolerant tokenizer (on `maskCode`) and scope resolver for one statement —
  CTEs, FROM / JOIN / UPDATE / DELETE / INSERT table references with aliases and column aliases, derived tables and
  subqueries as nested scopes, set-operation parts, select / GROUP BY items, column references, clauses, and the
  completion context at a position (`table`, `join`, `member`, `column`, `insertCols`, `none`). Never throws.
- `src/ui/insightCore.ts` (pure, coverage-gated): catalog (`buildCatalog`; names resolve like the server: PostgreSQL
  folds unquoted names, the default schema first, else a unique table of that name; qualified names in an unknown
  schema / 3+ parts are "can't tell" and never flagged), completions, the inspections with their quick fixes (text
  edits; "Add LIMIT 500" reuses `perfGuard.addLimit`), symbols, hover cards, rename alias.
- `src/ui/insightSettings.ts` (pure, coverage-gated): Settings › Code insight (`settings.json` `insight`, stored as
  written; merged by `readInsight` in the lazy modules).
- `src/ui/codeInsight.ts` + `insightSettingsUi.ts`: the CodeMirror side and the settings section, one lazy chunk
  (`console.ts` / `settingsDialog.ts` load it with `import()`). Hooks: `SqlEditor.setInsight` (a compartment; while
  set, lang-sql's own schema completion is off so items aren't duplicated) and `SqlEditor.sqlStatements` (the run
  gutter's incremental statement list); `ConsoleHost.revealInExplorer(keys, want)` / `openConsole`;
  `Explorer.revealKey`.

### Behaviour
- Completion: after JOIN, tables linked by an FK to a table in FROM (both directions, one item per key path) with alias
  and ON (`Tab` inserts and selects the condition), then the others by name; alias.→ columns with type / PK / FK /
  nullability and an info panel; ambiguous bare names offered qualified; tables outside the default schema inserted
  qualified; schemas re-open completion. Without typing, the popup opens only after JOIN / FROM / `.`.
- Inspections (ids: `unknown` error, `ambiguous` error, `nowhere` warn, `star` hint, `nulleq` warn, `groupby` error —
  PostgreSQL / MySQL allow columns of a grouped primary key, off for SQLite —, `unused` hint, shown faded): unknown
  columns are checked for qualified references only; `star` = top-level SELECT * without LIMIT / TOP / WHERE / GROUP
  BY on a table whose estimate ≥ the threshold (1M default; production data sources at most 100k). Linting is
  debounced (400 ms) and cached per statement text; documents over 400k characters are not inspected.
- Quick fixes only edit the text (one undo step); "Refresh schema of <db>" re-introspects (`store.refreshDb`). Nothing
  ever runs SQL; running is never blocked (risk / production confirmations apply as before).
- Problem chips at the editor's bottom right → Problems list (Configure… → Settings › Code insight); scrollbar ticks.
- Go to declaration: ⌘/Ctrl-click, F12 (`goToDeclaration`), palette, Console menu (macOS native menu too). Setting
  `goTo`: explorer (default) or DDL; ⌘B stays Toggle sidebar. Keys: `quickFix` ⌥↵ (keymap), fixed ⌥⇧↵ (apply first fix)
  and ⇧F6 (rename alias); ⌥⌘D on a name in the editor shows that table's DDL.
- Initial web bundle: ≈560 bytes gzip of hooks; everything else is in the lazy chunk.

## 0.7.0 — compound statements (splitters)

Bug (release blocker): both statement splitters cut at every `;` outside strings / comments, so a routine or trigger
body with several statements (schema-compare migrations: MySQL / MariaDB procedures, functions, triggers, events;
SQLite triggers; PostgreSQL `BEGIN ATOMIC`) was sent in fragments — the script failed part-way (MySQL: half-applied,
DDL commits on its own) and fragments of the body could run on their own. The console also sent `DELIMITER $$` lines
to the server. Fixed in both splitters with the same rules: `src/sqlsplit.ts` (console: Run all, run at cursor, the
gutter, selections — whenever `SplitOptions.dialect` is set, i.e. `splitOptionsFor`) and
`crates/datatrip-core/src/script_split.rs` (Run SQL file; `SplitConfig.blocks: Blocks`, set by
`SplitConfig::for_driver`). Callers without a dialect (SQL file statement counts, drag and drop) still split on `;` only.

- **Tokens**: words, quoted names / strings / dollar bodies (opaque), punctuation; comments and whitespace skipped. A
  word right after `.` is a name, never a keyword. Digit- / `$`-led words are numbers.
- **Routine head**: the statement starts with CREATE / ALTER and, at parenthesis depth 0 and before an object kind
  (TABLE, VIEW, INDEX, …) settles it, has TRIGGER / FUNCTION / PROCEDURE / PROC / EVENT / RULE / PACKAGE (DEFINER = …,
  OR REPLACE, TEMP … may come before). `… AS WITH` before that ends the head.
- **BEGIN** opens a block, decided by the next token: never before the terminator or TRANSACTION, TRAN, WORK, DEFERRED,
  IMMEDIATE, EXCLUSIVE, ISOLATION, READ, DISTRIBUTED, DIALOG, CONVERSATION (transactions: `BEGIN;`, `BEGIN WORK`,
  `BEGIN IMMEDIATE`, `BEGIN TRAN` …); PostgreSQL: only `BEGIN ATOMIC`; MySQL / MariaDB: in a routine head, an open
  block, after `label:`, or `BEGIN NOT ATOMIC`; SQLite: in a trigger (routine head) or an open block; SQL Server:
  always (IF … BEGIN … END, BEGIN TRY … END TRY are blocks).
- **SQL Server batches**: a line holding only `GO` / `GO n` (any case, outside strings / comments / `[names]`) ends the
  statement — open block or not — and belongs to none (console too; before 0.7.0 the console kept GO lines in the
  text). A **module** — the routine head is PROC / PROCEDURE / FUNCTION / TRIGGER (CREATE, CREATE OR ALTER, ALTER) —
  is never ended by `;`: it runs to the next GO line or the end, as T-SQL compiles a module's body to the end of its
  batch (`CREATE PROCEDURE p AS UPDATE t SET a = 1; DELETE FROM t2;` is one statement: the DELETE is part of p, never
  run on its own). Views / other statements end at `;` as before. Run SQL file then sends a file that has GO lines
  batch by batch (unchanged).
- **CASE** opens a CASE (not `END CASE`). **END** is decided by the next token: END CASE closes a CASE; END IF / LOOP /
  WHILE / REPEAT / FOR / CONVERSATION close nothing; otherwise END closes the innermost CASE, or the innermost block —
  PostgreSQL, SQL Server: always (END is reserved); SQLite: only right before the terminator (`END;`, the end);
  MySQL / MariaDB: right before the terminator or `END label` + terminator (END is not reserved there:
  `SELECT start, end FROM t` inside a body stays a name).
- **`;`** ends the statement only when no block is open (open CASEs alone don't hold it; they are reset at the
  boundary). Blocks never cross a boundary.
- **MySQL `DELIMITER x`** (client command): a line whose first word is DELIMITER, followed by blanks and an argument,
  when no statement has started (comments before it belong to no statement; console: blank lines before it end the
  statement above). x = the first whitespace-separated token (the rest of the line is ignored); the line is never
  sent. While x ≠ `;`, x (outside quotes / comments; a word ends where x starts: `END$$`) always ends the statement —
  open block or not, exactly as the mysql client — and `;` is ordinary text. `DELIMITER ;` restores `;`.
- **Unbalanced / malformed** (conservative): an unclosed block keeps the rest of the text (up to a client delimiter or
  GO line) in that one statement — the server rejects it as a whole and no body fragment runs on its own; extra ENDs
  close nothing. Known limits: an END used as a plain name right before `;` inside a MySQL / SQLite body (`SELECT a, end;`)
  closes the block early — quote it; a BEGIN used as a name inside a body opens a block (the rest stays together);
  a T-SQL module without a GO after it swallows the statements below it (as in T-SQL: they'd be part of its body —
  the console shows one ▶ for all of it); PostgreSQL CREATE RULE with several parenthesized actions isn't recognised.
- **Tests**: shared golden corpus `scripts/fixtures/split-corpus.txt` (13 cases × dialects) run by both
  `scripts/test-sqlsplit.mjs` (with and without blank-line rules) and `script_split_tests.rs` (fed line by line);
  per-splitter unit tests; incremental re-split through DELIMITER blocks. Real databases:
  `crates/datatrip-core/tests/sql_compound_migration.rs` builds the objects on MySQL / MariaDB / SQLite / PostgreSQL /
  SQL Server (a procedure and a trigger with two-statement bodies, no BEGIN … END),
  generates the schema-compare migration, checks the Run SQL file splitter yields exactly `script.statements`, runs it
  with `run_sql_file`, then: no failures, rows unchanged, re-compare empty, objects work (CALL / trigger / function).
  The same test keeps the golden migrations `scripts/fixtures/migration-compound-{mysql,sqlite,postgres,mssql}.sql` current
  (`DATATRIP_BLESS=1`); `scripts/emit-sql-fixtures.mjs` splits them with the console splitter (`ts-compound.jsonl`:
  objects created, no row changed; objects work) — `__datatrip_ns__` in fixture statements is the test namespace.
- **UI**: schema compare's footer and help no longer send MySQL / SQLite users to Run SQL file.


## v0.26 — data source Duplicate / Export / Import (board AF · Explorer tree)

Pure: `crates/datatrip-core/src/source_transfer.rs` (file format, strict parse, classify, plan) and `source_crypto.rs`
(passphrase encryption). I/O: `source_ops.rs`. Desktop adapter `src-tauri/src/sources.rs`; hosted operations in
`src-web/src/operations.rs`. No SQL is built or run; nothing connects.

### Commands (camelCase args)

| Command | Args | Returns |
| --- | --- | --- |
| `duplicate_connection` | `id, name, folder, copySecrets` | `DuplicateResult {config, secretsCopied, noSavedPassword, unreadableReason}` (0.7.1) |
| `export_data_sources` | `ids, options {folders, scope, production, profiles}, passphrase \| null, exportedBy` | `ExportResult {text, encrypted, passwordsIncluded, sourcesWithPasswords, noSavedPassword, unreadable, unreadableReason}` (0.7.1) |
| `import_sources_preview` | `text, passphrase \| null` | `ImportPreview {version, exportedBy, exportedAt, encrypted, sealed, unlocked, secretsBlocked, rows[]}` |
| `import_data_sources` | `text, passphrase \| null, choices [{index, action}], folders "keep" \| "one"` | `ImportOutcome {added, keptBoth, replaced, skipped, secretsSaved, sshAdded, vaultAdded, folders[], ids[]}` |
| `data_source_transfer_policy` | — | `{passwordExport}` (desktop: true) |

`ImportRow`: `index, name, driver, target, production, folder, status "new"|"same"|"diff", differs
"type"|"file"|"host"|"port"|"database"|"user"|null, existingId, existingProduction, action (default), bothName, secrets,
ssh/vault {name, kind "adds"|"uses"|"differs"|"missing"} | null`.

### Secrets

- **Duplicate**: `copySecrets` false (the dialog's default, “Ask me for the password”) copies no secret. True copies the
  stored password / Kafka SASL password, Redis sentinel password and schema-registry secret into **new** entries of the
  copy (desktop keychain users `<new id>`, `<new id>:sentinel`, `<new id>:registry`; hosted: the copy's own record), so
  deleting or changing either never affects the other. Per-connection Vault tokens are never copied; SSH and Vault
  profiles are shared references (reused, never duplicated). The copy keeps `production`.
- **Export**: no passphrase → no secret at all (`"password": null` on every entry). With a passphrase (8–1024
  characters) each stored secret is sealed: key = scrypt(passphrase, 16-byte random salt, N=2^17, r=8, p=1, 32 bytes);
  value = `dt1:<hex 12-byte random nonce>:<hex AES-256-GCM ciphertext+tag>` with AAD
  `"datatrip.data-sources/v1\0<kind>\0<data source name>"` (kind `password` / `sentinel` / `registry`), so secrets cannot be
  swapped between entries. `encryption.check` seals the constant `"datatrip"` (AAD `"datatrip.data-sources/check"`).
  Crates: `scrypt` 0.11 (no default features) and `aes-gcm` 0.10, both already in every lockfile (no new crate).
- **Import**: a wrong passphrase (check or any secret fails) is an error and nothing is written. Imported secrets are saved
  like typed ones (keychain / hosted encrypted store). Plain-text `password` values are refused.
- Hosted policy: instance config `allowPasswordExport` (default `false`). Off: export with a passphrase is refused (403);
  import ignores the file's secrets (`secretsBlocked`). Duplicate's copy stays inside the encrypted store and is allowed.

### File format (version 1, `*.datatrip-sources.json`, UTF-8 JSON, optional BOM)

```json
{
  "format": "datatrip.data-sources", "version": 1, "exportedBy": "DataTrip 0.26.0", "exportedAt": "2026-12-15T10:00:00Z",
  "encryption": { "kdf": "scrypt", "logN": 17, "r": 8, "p": 1, "salt": "<32 hex>", "cipher": "aes-256-gcm", "check": "dt1:…" },
  "folders": [{ "name": "Production", "color": "#ff453a", "icon": null }],
  "sshProfiles": [ /* SshProfile, no secret */ ], "vaultProfiles": [ /* VaultProfile, no token */ ],
  "dataSources": [ { /* ConnectionConfig fields without "id" */ "password": null, "passwordEnc": "dt1:…", "sentinelPasswordEnc": "dt1:…", "registrySecretEnc": "dt1:…" } ]
}
```

`encryption` and the `*Enc` keys exist only with a passphrase; `folders` only with `options.folders` (folders of the
exported sources), `sshProfiles` / `vaultProfiles` only with `options.profiles` (the ones they reference). Unticked
options strip `folder`/`color`/`icon`, `scope`, `production` from each entry.

**Validation** (all-or-nothing): ≤ 4 MiB; `format` exact; `version` 1 (higher → “written by a newer DataTrip”); no unknown
key at the top level or at any depth of an entry / profile / folder (an entry is deserialized, serialized again and every
input key must survive); known enum values only (driver, auth method, …); ≤ 500 data sources, ≤ 200 profiles of each
kind, ≤ 500 folders; entry ≤ 64 KiB, profile ≤ 16 KiB; names (sources, folders, profiles) trimmed, non-empty, ≤ 512 bytes,
no control (except tab) or bidi-override characters; SQLite ⇔ `filePath`; unique profile ids; `*Enc` shape-checked and
only with `encryption`; scrypt `logN` 15–17, `r` 8, `p` 1, 16-byte salt (a hostile file cannot ask for more memory than
export uses).

### Import rules

- Rows are matched by exact name: none → **new** (Add); same type, file, host, port, database and user → **same** (Skip);
  otherwise **diff** (Keep both, named `<name> (imported)`, `(imported 2)`, …). Replace is never a default, keeps the
  target's id and its PROD flag when the file has none, and clears stored secrets when the destination changed (unless
  the file brings them). Add is refused for an existing name, Replace for a new one.
- Imported data sources get new ids, keep the file's `production`, and are never connected. Folder mode `one` puts all in
  “Imported”. SSH / Vault profiles resolve by name: an existing one is used (never overwritten, `differs` when its
  settings differ); otherwise added (new id, no secret). A reference with no profile in the file and none here is dropped.
- Hosted: at most 100 data sources per workspace (checked before writing); every planned config passes the Save
  validation (endpoints, workspace files, Vault server policy) and every new SSH profile the SSH endpoint list.

### UI (`src/ui/sourceTransfer.ts` + `sourceTransferText.ts` + `styles/sources.css`, one lazy chunk)

Data source menu: **Duplicate…** under Edit…, **Export data source…** in its own group; folder menu **Export folder “…”…**;
multi-selection **Export N data sources…**. File › Import data sources ▸ From DataTrip file… / From DataGrip… (native
macOS submenu; flat entries in the ☰ menu), File › Export data sources…, Duplicate data source…; ⌘K “Import data
sources”, “Export data sources”, “Duplicate data source…”; keymap action `duplicateSource` (no default binding). The
sidebar's download button offers the two import choices. Desktop saves with the system dialog; web downloads (the server
keeps no copy) and reads the import file in the browser. Tests: `source_transfer_tests.rs` (round trips with hostile
names, malformed files, swapped / tampered secrets), `tests/source_transfer.rs` (hosted store: duplicate secrets
independence, export → import between workspaces, wrong passphrase, skip / keep both / replace),
`scripts/test-source-transfer.mjs` (dialog texts and rules).

## v0.26 — explorer tree (board AF)

Frontend only (`src/ui/explorer.ts`, pure logic in `src/ui/treeModel.ts` and `src/ui/treeReveal.ts`, styles `src/styles/tree.css`;
tests `scripts/test-tree.mjs`). No backend change.

- **Structure**: the *Columns* and *Keys* folders are gone. A table's children are its columns (key icon = primary key,
  arrow = foreign key with the target in the tooltip, trailing `?` after the type = nullable), then the *Foreign keys* and
  *Indexes* groups (collapsed). Row keys of columns are unchanged (`t:…:col:<name>`); `…:cols` / `…:keys` keys no longer exist.
- **Click behaviour** (`clickAction`): tables / views select on click (also the first click of a double-click); the chevron
  toggles; double-click or ↵ opens data and never touches expansion (a double-click on the chevron does not open).
  Containers (data sources, databases, schemas, folders, group headers) keep click-to-toggle; the second click of a
  double-click on them is ignored. Keys (`navCommand`): ↑ ↓ move; → expands, on an open row selects the first child;
  ← collapses, on a closed or leaf row selects the parent; ↵ activates.
- **Row estimates**: base tables of SQL sources show `~83M` as muted meta, from `tableStats.ts` (`peekTableStats`); the
  first visible table of a (data source, database) triggers one `getTableStats` (in flight and failures — 5 min — are
  remembered), then the rows repaint. Never a query per render or scroll; views show none.
- **Kind tints**: CSS tokens `--tint-db / -schema / -table / -view / -routine / -seq / -index / -fk / -key / -col / -topic /
  -cgroup / -server` (+ `--tree-guide*`, `--tree-count-bg`, `--tree-pin-*`) in `tree.css`, with dark values on `:root` and
  light values on `:root[data-theme="light"]` (the app ships the dark theme only today). Every kind keeps its own icon.
- **Indent guides**: the `.indent` span's background (no extra DOM); the selected row's parent level is brighter along its run.
- **Pinned header** (`pinnedHeader`): always on; up to 3 rows (more ancestors → first, the middle as one `a › b` line,
  nearest parent); user folders never pin; none while the first ancestor is still in view. Click scrolls the ancestor to just
  below its own header and selects it; its chevron toggles it. Rows are virtualized as before (the header is a 0-height
  sticky element in `.tree`).
- **Header buttons**: *Collapse all* (clears every expanded key except user folders; connections stay connected) and
  *Reveal* (`ExplorerHost.activeConsoleTarget` → `planReveal`, loaded on first use: opens data source › database › schema ›
  Tables / Views group, selects the table, scrolls it to the middle; disabled when the console has no table).
- **Data source row** shows the server version as muted meta (`shortVersion`).

### 0.7.1 fix — “Include passwords” with nothing sealed

- Export writes the `encryption` header only when at least one secret was sealed; otherwise the file is a plain one
  (even with a passphrase) and `ExportResult` says why: `noSavedPassword` (password data sources with nothing saved) and
  `unreadable` + `unreadableReason` (saved, but the OS keychain refused: keyring error kind and platform message, e.g.
  `NoStorageAccess: …` after a rebuilt / re-signed macOS app — never the secret). Only the secrets a source can have are
  read (`expected_secrets`: password for password auth — Kafka only with SASL —, sentinel with `sentinelAuth`, registry
  with basic / bearer auth not “same as SASL”). `store::read_secrets` / `secret_read.rs` tell NoEntry from other keyring
  errors; connecting still treats both as “no password”. Duplicate with “Copy the saved password” reports the same.
- Import: a file with an `encryption` header (still validated) and no sealed value — as 0.7.0 wrote — imports as a file
  without passwords; no passphrase is asked. Wrong passphrase, tampered secrets and malformed files are still refused.
- UI: the import dialog shows a file error in the file bar (error style) and in full in the table; Export and Duplicate
  toasts say how many passwords were included / copied and warn (error toast) when none were, or some could not be read.

### App themes (Settings › Appearance › Theme)

- `appearance.theme` (id from `src/ui/appThemes.ts`, unknown ids → `datatrip`). Themes: DataTrip (default), Graphite,
  Abyss, Nord, Dracula, Tokyo Night, Catppuccin, Rosé Pine, Gruvbox, Evergreen, Ember, Synthwave — all dark.
- A theme is a small palette (canvas, glass surface, text, three glow colors) that `appThemeVars` derives into the
  glass.css §1 tokens (`--bg`, `--surface-rgb`, text levels, fills, selection, glass backgrounds, solids, `--glow-b/c/d`),
  set inline on `<html>` by `applySettings`; all `APP_THEME_TOKENS` are cleared first. The default theme sets none, so it
  is exactly the stylesheet. With Reduce transparency the glass backgrounds are opaque mixes of the same palette.
- Picking a theme card also sets the theme's accent and its editor text-color preset (both stay editable). Appearance ›
  Reset returns to DataTrip. `--surface-rgb` replaces the hardcoded `rgba(40, 40, 46, a)` popover backgrounds.
- Test: `node --experimental-strip-types scripts/test-app-themes.mjs`.

### Result grid: cell menu actions, edited rows keep their place

- **Set Now** (cell menu, only on date / time columns of an editable result): writes the current value into the clicked
  column of the selected rows, as a pending edit; the menu shows the value. `nowValue` (`src/ui/rowEdits.ts`): columns
  without a time zone get the computer's clock, zone-aware ones (and MySQL `TIMESTAMP`, sessions run in UTC) the instant
  in UTC. **Set Now (UTC)** (only when it differs) writes UTC into a column without a zone. Whole seconds. Not for intervals, ranges, arrays, `year`, SQL Server `timestamp` (rowversion).
- Like Set Now, these write the clicked column of the selected rows as pending edits: **Set Default** (disabled without a
  default), **Generate UUID** (uuid, uniqueidentifier, guid, char(36); one per row), **Toggle true / false** (boolean, bit,
  tinyint(1); NULL → true).
- **Set Default** adds `RowEdit.defaults: string[]` (optional, updates only): `SET c = DEFAULT`; the pending cell shows
  DEFAULT. A new row leaves the column out instead. SQLite has no DEFAULT in UPDATE: constant defaults are sent as their
  value, expression defaults are disabled, and the backend refuses `defaults`.
- **Revert cell(s)** drops the pending changes of the selected cells. **Duplicate row** adds pending new rows with the
  selected rows' values, without primary key and computed / binary columns. **Filter by this value** (results with a filter
  bar) adds `col = value` / `col IS NULL` to the WHERE and runs it (`whereWithValue`; `whereColumns` refuses expressions
  and renamed columns).
- Every action on several rows takes the selected rows before changing the first one (with a row filter or a sort, each
  change can re-order the shown rows; Set NULL used to hit the wrong ones).
- **After Submit** a simple SELECT without ORDER BY keeps the rows in the order shown before (PostgreSQL returns an updated
  row last): matched by primary key, new rows after them. Shown rows the reload pushed off the page are read by key within
  the statement's WHERE (up to 500, not in the history), so the page can hold a few more rows than its size. With an ORDER
  BY the server's order stands. Scroll position and selection stay. Running the query again shows the server's order.
