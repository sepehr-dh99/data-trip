# DataTrip web

> **Status: preview — do not expose to untrusted users until the v0.18 hosted hardening has passed its integration runs (CI build, `scripts/test-web-*.mjs` against live services) and an external review.** v0.18 adds default-deny egress to internal networks, single-connection SSH forwards, SQLite memory/time/size limits, per-address sign-in throttling, a separate guest pool, OIDC account allow rules and download tickets (see [Hosted hardening](#hosted-hardening)). Read-only mode remains a heuristic and history/settings are not encrypted at rest; see [Known limits](#known-limits).

The headless build is a **hosted preview**. The paired workstation companion is not implemented; laptop-only network access, CLI sign-ins and native workstation file workflows therefore still require desktop. See [validation status](#validation-status) before using the web mode with real data.

## Launch

Install dependencies with `npm ci`, then use `npm run local` for desktop or
`npm run local -- web` to start the headless server and Vite together. The web
launcher uses `src-web/dev.yml` and stores its development key in
`.datatrip-web/local-workspace-key` unless `DATATRIP_WEB_WORKSPACE_KEY` is set.
The first launch compiles the Rust dependencies. Press Ctrl+C to stop the launcher and its child processes.

Desktop uses the existing commands:

```sh
npm ci
npm run tauri dev
npm run tauri build
```

Desktop uses Vite port `1420`, builds `dist/`, and uses Tauri's existing app directories and OS keychain. It does not read web configuration or build Wasm.

Web development uses two terminals from the repository root:

```sh
export DATATRIP_WEB_WORKSPACE_KEY="$(openssl rand -hex 32)"
npm run web:server -- --config src-web/dev.yml
```

```sh
npm run web:dev
```

Open `http://127.0.0.1:1421`. Vite proxies `/api` to `127.0.0.1:8080`. `DATATRIP_WEB_DEV_PORT` and `DATATRIP_WEB_API` override the Vite endpoints; set `publicOrigin` in the server config to match the browser origin. `src-web/dev.yml` explicitly opts in to guest access and writes to `.datatrip-web/dev`. Use a dedicated directory per instance; never point web at the desktop app directories.

To build and run web without Vite:

```sh
rustup target add wasm32-unknown-unknown
cargo install --locked wasm-bindgen-cli --version 0.2.130
npm ci
npm run web:build
cargo build --locked --release --manifest-path src-web/Cargo.toml
src-web/target/release/datatrip-web --config /path/to/web.yml
```

Set `assetsDir: dist-web` when launching from the repository root. The server serves the assets and `/api/v1` at the same origin. `npm run web:wasm` also enables the worker in dev mode. Without the worker, DataTrip asks (in an app dialog) before it uploads the import file for native preview. The native importer executes the import in both modes.

## Instance configuration

The server validates YAML on startup. Supply a random, stable **32-byte hex** workspace key in the environment variable named by `workspaceKeyEnv`. Keep it outside the data volume and back it up alongside the volume. A different key cannot decrypt an existing workspace. Local users are configured by stable IDs, unique usernames and Argon2id password hashes. To create or rotate a password:

```sh
src-web/target/release/datatrip-web hash-password
```

Replace `passwordHash` and restart. Browser sessions are process-local; every restart invalidates them. Keep the user's `id` the same to preserve the workspace on username/password changes. Removing an account revokes its login but does not delete its workspace. OIDC identities use the verified issuer and subject.

Connection and profile passwords, tokens, and API keys are stored encrypted. Query history, settings, workspace layout, uploaded files (including certificates and private-key files) and SQLite databases are **not** encrypted by DataTrip; they rely on volume encryption for at-rest protection.

Login-required example:

```yaml
bind: 0.0.0.0:8080
publicOrigin: https://datatrip.example.org
dataDir: /data
assetsDir: /app/dist-web
workspaceKeyEnv: DATATRIP_WEB_WORKSPACE_KEY
auth:
  oidc:
    issuer: https://login.example.org/
    clientId: datatrip
    clientSecretEnv: DATATRIP_OIDC_CLIENT_SECRET
    allowedEmailDomains: [example.org]
  local:
    users:
      - id: operator-1
        username: operator
        passwordHash: "<replace with the generated Argon2id hash>"
restrictDatabaseEndpoint: true
databaseEndpoints:
  - 10.42.1.20:5432
restrictVaultServer: true
vaultServers:
  - "https://vault.example.org:8200"
trustedProxies: [10.0.0.0/8]
```

Omit `local` or `oidc` for a single sign-in method. The optional `instanceName` (at most 80 characters) is shown under “DataTrip” on the sign-in screen; without it the screen says “Team instance”. Register `https://datatrip.example.org/api/v1/login/oidc/callback` with the instance identity provider. OIDC discovery failure prevents startup, even with other configured modes. OIDC also needs at least one allow rule, otherwise startup fails: `allowedSubjects` (exact `sub` values), `allowedEmailDomains` (the ID token must carry `email_verified: true`), `allowedGroups` (read from the claim named by `groupsClaim`, default `groups`; a value starting with `/` is a JSON pointer into the ID token), or an explicit `allowAnyIssuerUser: true`. An account passes when any rule matches. For mixed mode add `anonymous: true` under `auth`. For guest-only mode use `auth: { anonymous: true }`; expired guests are removed. With the key omitted, anonymous access is disabled.

### Outbound network policy

Hosted instances refuse internal destinations by default. After DNS resolution every address of a database host, Redis node (including the master and replicas that sentinels advertise), Kafka bootstrap server and advertised broker, and Vault server is checked; loopback, unspecified, private (RFC 1918), shared/CGNAT `100.64.0.0/10`, link-local (including `169.254.169.254` and `fd00:ec2::254`), unique-local `fc00::/7`, multicast, broadcast/reserved, documentation ranges and IPv4-mapped/compatible, NAT64 and 6to4 forms of those are refused. The driver then connects to the checked address, so a DNS answer cannot change between check and connect. When TLS verifies the server name (PostgreSQL `verify-full`, MySQL `verify-full`/`verify-identity`, SQL Server `require` without trusting the certificate, Redis TLS) the name is kept for verification; an internal service would then also need a certificate for that name.

- `allowPrivateNetworks` (default `false`) lifts the internal-address rule for the whole instance. Use it only for single-tenant deployments.
- `allowPasswordExport` (default `false`, v0.26) lets users put their saved passwords — encrypted with a passphrase — into a data source export file and import passwords from one. Off: exported files never contain passwords and passwords in imported files are ignored (the first connect asks).
- Entries in `databaseEndpoints` are always allowed, even when they are internal. `restrictDatabaseEndpoint: true` (default `false`) additionally refuses everything that is not listed; entries are exact numeric IP:port pairs, including Redis Sentinel endpoints and their advertised nodes, and an omitted or empty list then denies all network database connections. SQLite uses workspace file IDs in either mode.
- `vaultServers` lists trusted Vault base URLs; listed servers may be internal. `restrictVaultServer: true` (default `false`) refuses unlisted servers. Unlisted servers are resolved through the policy (also for IP-literal URLs); hosted Vault requests do not follow redirects. Both modes require a workspace token (Keychain or OIDC). Hosted secret paths must be plain `/`-separated segments (no empty, `.` or `..` segments, `?`, `#`, `%` or `\`), and a missing key is reported without listing the secret's other keys. The hosted Vault OIDC callback is `/api/v1/vault-oidc/callback` over HTTPS; workstation token files and environment credentials are desktop-only.
- `sshEndpoints` is a mandatory allowlist for SSH servers (numeric IP:port). The database host behind a tunnel is resolved by the bastion, so configure the bastion to restrict forwarded destinations.
- `openaiUrl` and `ollamaUrl` take a single operator-approved base URL each; users cannot choose AI endpoints. Hosted AI never invokes the workstation CLI.
- `kafkaNetworkPolicy` defaults to `false` and keeps Kafka disabled. librdkafka connects to the brokers a cluster advertises before DataTrip can inspect them; DataTrip checks the bootstrap servers before and every advertised broker after connecting and closes the connection when one is internal, but only a deployment egress filter can stop the first connection attempt. Only enable it when deployment egress filtering is in place for **all** broker addresses. When `restrictDatabaseEndpoint` is enabled, list the Kafka bootstrap endpoints in `databaseEndpoints` as well.

The server prints one `DataTrip web egress policy: …` line at startup. Still apply default-deny egress for the runtime at the deployment level, including DNS, OIDC, Vault, AI, SSH and the allowed database destinations, and use trusted database servers and provider endpoints.

Use browser uploads for credentials that are files. Restrict database users' privileges at the database; UI prompts and session read-only settings are safeguards and cannot replace database grants.

Set `readOnly: true` to force read-only connections for the entire hosted instance. Hosted read-only mode is a **heuristic**: statements are classified from their text (PostgreSQL/MySQL/SQL Server) or with SQLite's `query_only`, and stored functions, procedures, triggers or extensions invoked by an apparently read-only statement can still write. Provision database roles with matching grants; that is the only reliable control.

### Sessions and sign-in limits

| Key | Default | Meaning |
| --- | ---: | --- |
| `sessionSeconds` | 28800 | Lifetime of a named browser session. |
| `maxSessions` | 256 | Browser sessions across all users. When full, a named sign-in ends the least recently used guest session; guests are refused. |
| `guestMaxSessions` | 32 | Guest sessions (part of `maxSessions`). |
| `guestSessionSeconds` | 3600 | Lifetime of a guest session. |
| `guestIdleSeconds` | 900 | A guest session without requests for this long ends. |
| `guestSignInsPerAddress` | 10 | Guest sign-ins per client address in a 10-minute window. |
| `trustedProxies` | `[]` | IPs/CIDRs of reverse proxies whose `X-Forwarded-For` names the client. Empty: the socket peer address is the client. |
| `maxConnections` | 1024 | Concurrent HTTP connections; further connections wait to be accepted. |
| `sqliteMemoryMib` | 512 | Memory all SQLite connections of the process may allocate together. |

Each workspace keeps at most four browser sessions; a fresh sign-in ends the oldest one. Local sign-in is throttled per client address (20 attempts per minute, exponential backoff after 10 failures) and per submitted user name (8 per minute, backoff after 5 failures; unknown names are throttled like real ones). Guest sign-in allows 10 per client address per 10 minutes, and each client address may have 8 pending OIDC sign-ins. Behind an ingress, set `trustedProxies` so that limits apply per real client instead of per ingress address.

Cookies use the `__Host-` prefix with `Secure; HttpOnly; SameSite=Lax` when `publicOrigin` is HTTPS (plain names on loopback HTTP development). Logout always clears the browser's cookies. File downloads use a single-use ticket valid for 60 seconds instead of putting the session binding in the URL.

## Browser UI

The sign-in screen shows only the methods the instance enables (single sign-on, DataTrip accounts, guest access) and the server's error under the fields, including the sign-in throttle's wait time. A guest-only instance opens the IDE directly. The signed-in account (name and sign-in method) sits at the bottom of the sidebar; its menu has Help, Settings and Sign out (Sign out is also in ⌘K).

- **Saving SQL files**: Save as asks for a file name. Browsers with the File System Access API (Chromium) can “Choose a folder”: later saves go to the same file. Other browsers download a new copy on every save. After a page reload the browser needs your OK again before DataTrip may write to a chosen file; a strip above that console offers **Grant access** (your text is kept either way).
- **Uploads** for a server-side preview, import, Run SQL file, or opening a file the browser cannot keep open are always confirmed in a dialog first. Import and script uploads are temporary and are deleted when the browser session ends.
- **Workspace saves**: when the workspace or settings cannot be saved, a card says so and DataTrip retries every 10 seconds (or at once with **Retry now**); keep the tab open until it succeeds.

## OCI image and Kubernetes contract

```sh
docker build -t datatrip-web:local .
docker volume create datatrip-web-data
export DATATRIP_WEB_WORKSPACE_KEY="<32 hex-encoded bytes>"
docker run --name datatrip-web --read-only --tmpfs /tmp \
  -p 127.0.0.1:8080:8080 \
  --mount type=volume,src=datatrip-web-data,dst=/data \
  --mount "type=bind,src=$PWD/src-web/container.example.yml,dst=/etc/datatrip/web.yml,readonly" \
  -e DATATRIP_WEB_WORKSPACE_KEY datatrip-web:local
```

Here “32 hex-encoded bytes” means **64 hex characters**; generate the value with `openssl rand -hex 32`. The example config is for local guest smoke tests only: it enables guest access and must not be deployed as is.

- Use one replica. Use `Recreate` or another rollout strategy that releases the old mount before the new process starts. The web process locks its own data directory.
- Run as UID/GID `10001` with read-only root files, a writable persistent `/data` volume and separate writable `/tmp`. Mount the config read-only and inject the workspace key and any OIDC client secret through the deployment secret mechanism.
- Terminate TLS at the ingress; configure the external HTTPS `publicOrigin`. Keep `/api/v1` and application assets same-origin. Disable proxy buffering for SSE and use upload limits consistent with the server. The image binds `8080` with the sample config; point probes to the configured internal port and set `DATATRIP_PROBE_PORT` when changing it.
- Probe `/livez` and `/readyz` independently. Readiness becomes unavailable during drain; customer database failures are application errors. Allow `drainSeconds` (default 15) plus runtime cleanup and ingress propagation in the termination grace period.
- The server reads each request head within 15 seconds and closes HTTP/1.1 connections idle for 120 seconds. Operation and upload bodies are read only after the session is authorized (operations up to 10 MiB, other JSON requests up to 256 KiB). The ingress should still apply its own connection and request-rate limits.
- `datatrip-web healthcheck --config <path>` probes `/readyz` on the configured bind address (loopback of the same family when bound to `0.0.0.0`/`::`). Without `--config` it uses `DATATRIP_PROBE_ADDR`, else `127.0.0.1:$DATATRIP_PROBE_PORT`.
- Size memory, CPU and disk for the concurrent workload. The server limits database connections to 16 per browser session, regular jobs to eight per session, and long-running jobs to two per session; it closes idle connections after `idleSeconds` (default 900). Uploads are capped at 128 MiB per file, 512 MiB of file payloads per workspace and 16 SQLite databases per workspace. A workspace SQLite database may grow to the remaining quota (journal and WAL files count) when it is opened; several databases opened at the same time can each use that remainder, so the quota is approximate. Hosted SQLite statements stop after 60 seconds or on Cancel, the in-memory temp database is limited to 64 MiB, ATTACH is disabled, and all SQLite connections share `sqliteMemoryMib`. Provision additional room for SQLite growth, settings, history, temporary file writes and concurrent workspaces.
- A session/transaction belongs to the running process. After restart, sign in again, reopen the saved console and reconnect. The web adapter does not automatically replay a SQL statement after transport loss; in-flight writes can have an unknown outcome. Long jobs have a session-scoped run ID and terminal state while that session survives.

## Hosted hardening

v0.18 changes, all limited to the hosted runtime (the desktop app is unchanged):

- **Egress**: default-deny for internal destinations as described in [Outbound network policy](#outbound-network-policy).
- **SSH forwards**: a hosted forward listens on `127.0.0.1` but accepts only the connections its owning browser session announced: each lease acquisition (immediately before the driver connects) allows exactly one accepted connection within 20 seconds; all other local connections are closed at once. Together with the loopback refusal above, other users cannot reach a forward through DataTrip's connectors. Drivers that accept a custom stream would avoid the listener entirely, but sqlx and redis connect by address, so the listener stays.
- **SQLite**: per-statement time limit and cancellation through SQLite's progress handler, temp database and process heap limits, no ATTACH, size limited by the remaining quota.
- **Sign-in**: per-address and per-account throttles with backoff, separate guest pool with idle timeout, OIDC allow rules, `__Host-` cookies.
- **Downloads**: single-use tickets.
- **Errors and audit**: server paths are removed from error messages. Sign-in (success, failure, throttled), sign-out, session eviction and connection test/open (driver, target host and port, direct or SSH) are written to stderr as `audit event=… key=value` lines. Passwords, tokens and SQL text are never logged.
- **HTTP**: connection cap, request-head and idle timeouts, authentication before large bodies, healthcheck on the bound address.

### Known limits

- Hosted read-only mode is a heuristic (see above); database grants are the control.
- History, settings, workspace layout, uploaded files and SQLite databases are not encrypted at rest by DataTrip.
- Kafka depends on deployment egress filtering for the first connection to advertised brokers.
- The SQLite quota is approximate when several databases of a workspace are open at once.
- Sign-in throttles, sessions and download tickets are process-local and reset on restart.

## Adding shared behavior

Implement native behavior and wire types in `crates/datatrip-core/src/` (SQL and engine-specific work in `db/`). Register thin Tauri commands under `src-tauri/src/` and explicit HTTP operations in `src-web/src/operations.rs`. The web boundary owns authorization and maps opaque file references. Expose the operation in `src/api.ts`; UI components live in `src/ui/`. For import format changes, edit `crates/datatrip-import-format/src/`; `crates/datatrip-wasm/` only binds preview.

`node scripts/check-operation-parity.mjs` checks registrations against the shared API. `scripts/test-web-postgres.mjs` can run the same scenario through both transports:

```sh
cargo build --manifest-path src-tauri/Cargo.toml --example ipc_fixture
DATATRIP_TEST_IPC=src-tauri/target/debug/examples/ipc_fixture node scripts/test-web-postgres.mjs
node scripts/test-web-files.mjs
DATATRIP_TEST_EXPIRY=1 node scripts/test-web-auth.mjs
```

## Validation status

| Workflow | Local result |
| --- | --- |
| Desktop | Build without `dist-web` or generated Wasm; Linux dev startup and packaged `.deb`/AppImage startup. A disposable key produced a signed Linux AppImage. Pre-port settings, connections, profiles, workspace JSON and history reads checked through Tauri IPC dispatch. Windows and macOS installers and an actual signed update download/install were not run. |
| PostgreSQL 18 and MariaDB 11 | Shared fixtures pass through Tauri IPC dispatch (mock runtime) and real HTTP. PostgreSQL covers error positions, paging, commit/rollback, cancellation and reconnect; MariaDB covers password authentication, query wires and commit/rollback. |
| Hosted SQLite and cross-source | SQLite query, native preview and CSV/TSV/JSON/SQL/Markdown export bytes matched through Tauri IPC dispatch and HTTP. Hosted DDL, row edits, SQLite/PostgreSQL joins, table import with progress, SQL scripts, and a 20 MiB streamed upload/paced download passed. A downloaded SQLite snapshot included only committed changes while the original had an open write transaction. |
| SQL Server 2022 | The same authentication, query, commit/rollback and error-line fixture passed through Tauri IPC dispatch and HTTP. |
| Redis/Sentinel and Kafka | Redis browse/TTL/delete/read-only, Sentinel discovery, and Kafka 4.1 broker discovery, topic create/delete, produce and consume passed through Tauri IPC dispatch and HTTP. A Sentinel replica promotion and reconnect passed over HTTP. Kafka failover, group administration and production prompts were not exercised. |
| DataTrip sign-in | Local-only, OIDC-only, both, guest-only and mixed passed; startup rejection, rate limiting, PKCE, wrong state/audience, logout, rotation, expiry, named persistence and graceful transaction rollback checked. Firefox exercised switching identities in the same browser. |
| Browser and Wasm | Chromium, Firefox and WebKit matched native preview, including invalid input and explicit-upload fallback. Browser-granted save-back was not covered by the automated browser fixture. |
| External credentials | Hosted Vault/SSH and OpenAI-compatible/Ollama adapters are wired. Local HTTP fixtures cover Vault profile token lookup and dynamic-secret result shape, AI model listing and generation, and secret isolation. Real provider authentication, Vault OIDC, mTLS and credential recovery still require integration tests. |
| Container | Built the multi-stage OCI image with equivalent Docker Hub base images mirrored on Public ECR (`RUST_IMAGE`, `NODE_IMAGE`, `RUNTIME_IMAGE`). `bash scripts/test-web-image.sh datatrip-web:validated` passed: non-root and read-only root, same-origin serving, Wasm MIME/cache, probes, persistence after restart and rollback of a live SQLite transaction. |
| Workstation access | Companion, enrollment and revocation remain unimplemented. |

The operation parity check establishes registration. The fixtures above exercise representative paths, not the complete per-engine matrix from the implementation plan.

Baseline: commit `2bce6e310bbf8e14b471cc6ec7d36b51e7bcaab7` passed the desktop frontend build, 71 JS checks and Linux `cargo check`, and built and launched the `.deb`. The baseline Rust suite was 79/80: JSON-flattening sorted nested keys alphabetically. The port preserves the contract's original source order, and the moved core/parser suite passed 80/80. Baseline strict desktop Clippy reported nine lints; the desktop and web entry packages pass strict Clippy, and CI now also runs strict Clippy on `crates/datatrip-core` and `crates/datatrip-import-format` from their own manifests (Clippy does not lint path dependencies; see CONTRACT.md v0.18).

The Linux signing smoke exposed a configuration discrepancy: the updater read the compiled-in public key, but the Tauri 2 CLI bundler also requires that key in its merged updater config. Release CI now gives the same repository public key to both. The release tag, installer matrix and signing secrets retain their existing entry points.

Representative validation commands (with the hosts and disposable credentials configured as in the fixtures):

```sh
npm run typecheck
npm run build
npm run web:build
for script in scripts/test-{ai-context,data-tools,federation,hibernate,ops}.mjs; do node "$script"; done
node scripts/check-operation-parity.mjs
cargo check --locked --manifest-path src-tauri/Cargo.toml
cargo clippy --locked --manifest-path src-tauri/Cargo.toml -- -D warnings
cargo test --manifest-path crates/datatrip-core/Cargo.toml
cargo clippy --manifest-path crates/datatrip-core/Cargo.toml --features desktop-keychain -- -D warnings
cargo clippy --manifest-path crates/datatrip-import-format/Cargo.toml -- -D warnings
cargo test --manifest-path crates/datatrip-import-format/Cargo.toml
cargo clippy --locked --manifest-path src-web/Cargo.toml -- -D warnings
cargo build --locked --release --manifest-path src-web/Cargo.toml
npm run tauri -- build --debug --bundles deb
npm run tauri -- build --debug --bundles appimage
DATATRIP_TEST_ORIGIN=http://127.0.0.1:8082 DATATRIP_TEST_MYSQL=127.0.0.1 \
  DATATRIP_TEST_MSSQL_PASSWORD='<disposable SQL Server sa password>' \
  DATATRIP_TEST_IPC=src-tauri/target/debug/examples/ipc_fixture node scripts/test-web-postgres.mjs
DATATRIP_TEST_ORIGIN=http://127.0.0.1:8082 DATATRIP_TEST_FED=1 DATATRIP_TEST_SQLITE_SNAPSHOT=1 \
  DATATRIP_TEST_LARGE_FILES=1 node scripts/test-web-files.mjs
DATATRIP_TEST_KAFKA=127.0.0.1:59092 node scripts/test-web-brokers.mjs
DATATRIP_TEST_REDIS=127.0.0.1:56379 DATATRIP_TEST_SENTINEL=127.0.0.1:56381 \
  DATATRIP_TEST_REDIS_FAILOVER=/path/to/redis-cli node scripts/test-web-brokers.mjs
DATATRIP_TEST_EXPIRY=1 node scripts/test-web-auth.mjs
```

### Performance

Linux x86-64, Core i7-13620H, Node 26.13.1, Vite 6.4.6. Node's `gzipSync` counted JS needed through the initial IDE bootstrap: **504.07 → about 387 kB** (−23%, under 400 kB). Initial CSS was 31.27 → 32.41 kB. First use downloads an additional 76.94 kB for SQL formatting, 92.03 kB for import (including 74.76 kB Wasm), 9.75 kB for connection settings, and 13.89 kB for application settings.

`scripts/test-web-browser.mjs` measures five fresh contexts against the built web assets. The pre-port timing baseline serves the original desktop bundle with only its startup IPC mocked. It is a shell-render comparison, not an equivalent authenticated/database workload.

```sh
PLAYWRIGHT_MODULE=/path/to/playwright/index.mjs \
  DATATRIP_TEST_ORIGIN=http://127.0.0.1:8082 \
  DATATRIP_TEST_BASELINE_ORIGIN=http://127.0.0.1:8084 \
  DATATRIP_TEST_DEV_ORIGIN=http://127.0.0.1:1421 \
  DATATRIP_TEST_BROWSER_SQL=1 node scripts/test-web-browser.mjs
```

Serve `dist/` built from the baseline revision on port `8084`. On port `8082` run the headless server with guest access and the disposable PostgreSQL endpoint; port `1421` is used to force the browser worker fallback against Vite. Leave out `DATATRIP_TEST_BROWSER_SQL` for preview and startup smoke only.

| Metric | Chromium 158 | Firefox 159 | WebKit 27.2 |
| --- | ---: | ---: | ---: |
| Median cold navigation to shell, pre-port → web | 270 → 353 ms | 574 → 327 ms | — → 770 ms |
| Restored editor visible | 626 ms | 255 ms | — |
| First query through first result grid | 350 ms | 1,035 ms | — |
| 12 MB CSV worker preview (bounded sample) | 306 ms | 199 ms | 391 ms |
| Expand grid to 8,000 rows and scroll to last row | 1,249 ms | 5,711 ms | — |

Chromium heap delta for the 8,000-row scenario was 3.9 MiB. Comparable pre-port first-query, preview, and heap measurements are unavailable, because the pre-port bundle did not have a browser transport for these operations.
