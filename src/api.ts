// Typed wrappers around shared operations. Contract: see CONTRACT.md.
import { invoke } from "./platform";
import type { DuplicateResult, ExportResult as SourceExportResult, ImportChoice as SourceImportChoice, ImportOutcome as SourceImportOutcome, ImportPreview as SourceImportPreview, SourceExportOptions, TransferPolicy } from "./ui/sourceTypes";
import type { CompareLabels, CompareOptions, CompareResult, ComparePart, MigrationScript, SchemaSnapshot, ScriptOptions } from "./ui/compareTypes";
import type {
  ConnectionConfig,
  DatabaseNode,
  ExportFormat,
  HistoryEntry,
  TableStat,
  ObjectGroup,
  QueryResult,
  RedisScanResult,
  KafkaOverview,
  KafkaTopicDetail,
  KafkaConsumeRequest,
  KafkaConsumeResult,
  KafkaProduceRequest,
  KafkaProduceResult,
  KafkaGroupDetail,
  RegistryCheck,
  RegistryProduceCheck,
  RegistrySchemaText,
  RegistrySubjectDetail,
  RegistrySubjects,
  RedisValue,
  RowEdit,
  SchemaNode,
  ServerInfo,
  SessionInfo,
  VaultCheck,
  VaultProfile,
  VaultTokenInfo,
  ExplorerLayout,
  ExportOptions,
  SshProfile,
  SshCheck,
  ReconnectResult,
  FedSource,
  FedResult,
  AiProviderStatus,
  AiProviderId,
  AiModels,
  AiRequest,
  AiResult,
  UpdateStatus,
  UpdateInfo,
  TextFile,
  FileStat,
  SqlRunOptions,
  SqlRunProgress,
  DdlRequest,
  TableExtras,
  ImportFormat,
  ImportPreview,
  ImportRequest,
  ImportProgress,
  Relations,
  RelationPart,
} from "./types";

/** Normalizes any thrown value from invoke() into an Error with a readable message. */
async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  try {
    return await invoke<T>(cmd, args);
  } catch (e: unknown) {
    if (e && typeof e === "object" && "message" in e) {
      const o = e as { message: unknown; position?: unknown; line?: unknown };
      const err: Error & { position?: number; line?: number } = new Error(String(o.message));
      // v0.15: where a statement failed (1-based character offset / line of the executed SQL).
      if (typeof o.position === "number") err.position = o.position;
      if (typeof o.line === "number") err.line = o.line;
      throw err;
    }
    throw new Error(typeof e === "string" ? e : JSON.stringify(e));
  }
}

export const api = {
  listConnections: () => call<ConnectionConfig[]>("list_connections"),
  /** sentinelPassword (Redis Sentinel): null = keep the stored one, "" = clear. */
  saveConnection: (config: ConnectionConfig, password: string | null, sentinelPassword: string | null = null) =>
    call<ConnectionConfig>("save_connection", { config, password, sentinelPassword }),
  deleteConnection: (id: string) => call<null>("delete_connection", { id }),
  /** sentinelPassword: typed sentinel password (null = the stored one). */
  testConnection: (config: ConnectionConfig, password: string | null, vaultToken: string | null = null, sentinelPassword: string | null = null) =>
    call<ServerInfo>("test_connection", { config, password, vaultToken, sentinelPassword }),

  /** database: connect to this database instead of the connection's default (null = default). */
  openSession: (connectionId: string, database: string | null = null) =>
    call<SessionInfo>("open_session", { connectionId, database }),
  /** Databases on the session's server. */
  listDatabases: (sessionId: string) => call<DatabaseNode[]>("list_databases", { sessionId }),
  /** Server-level objects (roles, tablespaces, users, logins…), grouped. */
  listServerObjects: (sessionId: string) => call<ObjectGroup[]>("list_server_objects", { sessionId }),
  closeSession: (sessionId: string) => call<null>("close_session", { sessionId }),
  introspect: (sessionId: string) => call<SchemaNode[]>("introspect", { sessionId }),

  /** `history: false` (v0.16): not recorded in the query history (polling / helper statements). */
  execute: (sessionId: string, sql: string, maxRows: number, history?: boolean) =>
    call<QueryResult>("execute", history === false ? { sessionId, sql, maxRows, history: false } : { sessionId, sql, maxRows }),
  cancel: (sessionId: string) => call<null>("cancel", { sessionId }),
  setAutoCommit: (sessionId: string, autoCommit: boolean) =>
    call<null>("set_auto_commit", { sessionId, autoCommit }),
  commit: (sessionId: string) => call<null>("commit", { sessionId }),
  rollback: (sessionId: string) => call<null>("rollback", { sessionId }),
  applyEdits: (sessionId: string, edits: RowEdit[]) =>
    call<number>("apply_edits", { sessionId, edits }),

  listHistory: (connectionId: string | null, search: string | null, limit: number) =>
    call<HistoryEntry[]>("list_history", { connectionId, search, limit }),
  exportQuery: (sessionId: string, sql: string, format: ExportFormat, path: string) =>
    call<number>("export_query", { sessionId, sql, format, path }),

  /** Redis: one SCAN step on the session's database. pattern uses Redis glob syntax ("*" = all). */
  redisScan: (sessionId: string, pattern: string, cursor: string, count: number, keyType: string | null) =>
    call<RedisScanResult>("redis_scan", { sessionId, pattern, cursor, count, keyType }),
  /** Redis: a key's value, first `limit` elements for collections. */
  redisGet: (sessionId: string, key: string, limit: number) =>
    call<RedisValue>("redis_get", { sessionId, key, limit }),
  /** Redis: delete keys (UNLINK); returns how many existed. Refused on read-only connections. */
  redisDelete: (sessionId: string, keys: string[]) => call<number>("redis_delete", { sessionId, keys }),
  /** Redis: set TTL in seconds, or null to persist (remove expiry). Refused on read-only connections. */
  redisSetTtl: (sessionId: string, key: string, ttl: number | null) =>
    call<null>("redis_set_ttl", { sessionId, key, ttl }),

  /** Kafka: brokers, topics (internal ones only if config.kafka.showInternal) and consumer groups. */
  kafkaOverview: (sessionId: string) => call<KafkaOverview>("kafka_overview", { sessionId }),
  kafkaTopic: (sessionId: string, topic: string) => call<KafkaTopicDetail>("kafka_topic", { sessionId, topic }),
  /** Reads messages without joining or committing any consumer group. */
  kafkaConsume: (sessionId: string, request: KafkaConsumeRequest) =>
    call<KafkaConsumeResult>("kafka_consume", { sessionId, request }),
  /** Refused on read-only connections. */
  kafkaProduce: (sessionId: string, request: KafkaProduceRequest) =>
    call<KafkaProduceResult>("kafka_produce", { sessionId, request }),
  kafkaGroup: (sessionId: string, groupId: string) => call<KafkaGroupDetail>("kafka_group", { sessionId, groupId }),
  /** Reset a group's committed offsets for one topic. Group must be Empty. to: "earliest"|"latest"|"timestamp"|"offset". Refused on read-only. */
  kafkaResetOffsets: (sessionId: string, groupId: string, topic: string, to: string, value: number | null) =>
    call<number>("kafka_reset_offsets", { sessionId, groupId, topic, to, value }),
  kafkaCreateTopic: (sessionId: string, topic: string, partitions: number, replicationFactor: number) =>
    call<null>("kafka_create_topic", { sessionId, topic, partitions, replicationFactor }),
  kafkaDeleteTopic: (sessionId: string, topic: string) => call<null>("kafka_delete_topic", { sessionId, topic }),
  /** v0.24 schema registry (read-only). Test with the dialog's settings; typed secrets override stored ones. */
  kafkaRegistryTest: (config: ConnectionConfig, password: string | null, registrySecret: string | null) =>
    call<RegistryCheck>("kafka_registry_test", { config, password, registrySecret }),
  kafkaRegistrySubjects: (sessionId: string) => call<RegistrySubjects>("kafka_registry_subjects", { sessionId }),
  kafkaRegistrySubject: (sessionId: string, subject: string) => call<RegistrySubjectDetail>("kafka_registry_subject", { sessionId, subject }),
  /** version null = latest. */
  kafkaRegistrySchema: (sessionId: string, subject: string, version: number | null) =>
    call<RegistrySchemaText>("kafka_registry_schema", { sessionId, subject, version }),
  /** Produce "Use schema": template, and the value's problems / encoded size when `value` is given. */
  kafkaRegistryCheck: (sessionId: string, subject: string, version: number | null, value: string | null) =>
    call<RegistryProduceCheck>("kafka_registry_check", { sessionId, subject, version, value }),
  /** Stores ("" clears) a saved connection's registry password / bearer token. */
  setRegistrySecret: (connectionId: string, secret: string) => call<null>("set_registry_secret", { connectionId, secret }),

  // ── Explorer layout (order, folder color/icon) ──
  getExplorerLayout: () => call<ExplorerLayout>("get_explorer_layout"),
  saveExplorerLayout: (layout: ExplorerLayout) => call<null>("save_explorer_layout", { layout }),

  // ── Shared Vault profiles ──
  listVaultProfiles: () => call<VaultProfile[]>("list_vault_profiles"),
  /** token: null = keep stored token, "" = clear, otherwise store (keychain source). Returns the saved profile (id filled). */
  saveVaultProfile: (profile: VaultProfile, token: string | null) =>
    call<VaultProfile>("save_vault_profile", { profile, token }),
  deleteVaultProfile: (id: string) => call<null>("delete_vault_profile", { id }),
  /** Looks up the token (auth/token/lookup-self). token overrides the stored one (to check before saving). */
  vaultTokenInfo: (profile: VaultProfile, token: string | null) =>
    call<VaultTokenInfo>("vault_token_info", { profile, token }),
  renewVaultToken: (profileId: string) => call<VaultTokenInfo>("renew_vault_token", { profileId }),

  // ── Shared SSH tunnels ──
  listSshProfiles: () => call<SshProfile[]>("list_ssh_profiles"),
  /** secret = key passphrase or password; null = keep, "" = clear. */
  saveSshProfile: (profile: SshProfile, secret: string | null) =>
    call<SshProfile>("save_ssh_profile", { profile, secret }),
  deleteSshProfile: (id: string) => call<null>("delete_ssh_profile", { id }),
  /** Connects to the SSH server, checks the host key and (if trusted) authenticates. Never opens a tunnel. */
  testSshProfile: (profile: SshProfile, secret: string | null) =>
    call<SshCheck>("test_ssh_profile", { profile, secret }),
  /** Stores host:port → fingerprint as trusted (after the user confirms it). */
  trustSshHost: (host: string, port: number, fingerprint: string) =>
    call<null>("trust_ssh_host", { host, port, fingerprint }),

  /** Re-runs `sql` without a row limit and streams it to `path` in the chosen text format. Returns rows written. */
  exportQueryWith: (sessionId: string, sql: string, options: ExportOptions, path: string) =>
    call<number>("export_query_with", { sessionId, sql, options, path }),
  /** Writes UTF-8 text to a user-chosen path (max 512 MiB). Used to save already-loaded results. */
  writeTextFile: (path: string, content: string) => call<null>("write_text_file", { path, content }),

  /** Reads a UTF-8 text file chosen by the user (max 8 MiB). Used by importers. */
  readTextFile: (path: string) => call<string>("read_text_file", { path }),

  /** Resolves the Vault secret for this config and reports what it found (no secrets returned). */
  testVault: (config: ConnectionConfig, vaultToken: string | null) =>
    call<VaultCheck>("test_vault", { config, vaultToken }),
  /** Stores (or with "" clears) the Vault token in the OS keychain for tokenSource "keychain". */
  setVaultToken: (connectionId: string, token: string) =>
    call<null>("set_vault_token", { connectionId, token }),

  // ── v0.10 ──
  /** Raw settings object from <config>/settings.json ({} when none). Shape owned by src/ui/settings.ts. */
  getSettings: () => call<Record<string, unknown>>("get_settings"),
  saveSettings: (settings: Record<string, unknown>) => call<null>("save_settings", { settings }),
  /** Drops and re-opens every open session of a connection (fresh Vault credentials / SSH forward). */
  reconnectConnection: (connectionId: string) => call<ReconnectResult>("reconnect_connection", { connectionId }),
  /** Runs one SELECT across several data sources (see CONTRACT.md v0.10). */
  federatedExecute: (sources: FedSource[], sql: string, maxRows: number) =>
    call<FedResult>("federated_execute", { sources, sql, maxRows }),
  /** Browser OIDC sign-in for a Vault profile; resolves when the callback arrives (5 min timeout). */
  vaultOidcLogin: (profileId: string, role: string | null) =>
    call<VaultTokenInfo>("vault_oidc_login", { profileId, role }),
  vaultOidcCancel: () => call<null>("vault_oidc_cancel"),

  // ── v0.11 ──
  /** Raw workspace object from <config>/workspace.json ({} when none). Shape owned by src/ui/workspace.ts. */
  getWorkspace: () => call<Record<string, unknown>>("get_workspace"),
  saveWorkspace: (workspace: Record<string, unknown>) => call<null>("save_workspace", { workspace }),
  /** v0.25: the user's saved-query library from <config>/saved_queries.json ({} when none); private per user on the hosted build. Shape owned by src/ui/savedModel.ts. */
  getSavedQueries: () => call<Record<string, unknown>>("get_saved_queries"),
  saveSavedQueries: (library: Record<string, unknown>) => call<null>("save_saved_queries", { library }),
  /** Deletes history older than `days` days (0 = keep forever, no-op). Returns the deleted count. */
  pruneHistory: (days: number) => call<number>("prune_history", { days }),
  /** Deletes the history of one connection, or all history when null. Returns the deleted count. */
  clearHistory: (connectionId: string | null) => call<number>("clear_history", { connectionId }),
  /** Number of history entries (one connection, or all when null). */
  countHistory: (connectionId: string | null) => call<number>("count_history", { connectionId }),

  // ── v0.12: AI assistant ──
  /** Which AI providers are installed / configured / running. */
  aiProviders: () => call<AiProviderStatus[]>("ai_providers"),
  /** One generation (write / fix / explain / refine). Never executes anything. Cancelled → error "AI_CANCELLED: …". */
  aiGenerate: (request: AiRequest, sourceIds?: string[]) =>
    call<AiResult>("ai_generate", sourceIds === undefined ? { request } : { request, sourceIds }),
  aiCancel: () => call<null>("ai_cancel"),
  /** Stores (or with null clears) the OpenAI-compatible API key in the keychain; it is never read back. */
  aiSetApiKey: (key: string | null) => call<null>("ai_set_api_key", { key }),
  /** v0.15: the provider's model catalog (cached 10 min by the backend; refresh = reload). Never rejects for provider problems (see `error`). */
  aiModels: (provider: AiProviderId, baseUrl: string | null = null, refresh = false) => call<AiModels>("ai_models", { provider, baseUrl, refresh }),
  // ── v0.14: in-app updates ──
  updateStatus: () => call<UpdateStatus>("update_status"),
  updateCheck: (includePre: boolean) => call<UpdateInfo | null>("update_check", { includePre }),
  updateDownload: () => call<null>("update_download"),
  updateInstall: (restart: boolean) => call<null>("update_install", { restart }),
  updateOpenPage: (url: string) => call<null>("update_open_page", { url }),
  // ── v0.21: unsaved files on quit / close (desktop only) ──
  /** The frontend decides about quitting / closing the window (Tauri event "quit-requested"); false = exit as usual. */
  setExitGuard: (enabled: boolean) => call<null>("set_exit_guard", { enabled }),
  /** Quits DataTrip for real (after the unsaved-files check); not asked again. */
  appExit: () => call<null>("app_exit"),
  // ── v0.15: SQL files ──
  /** Reads a text file for a console (max 8 MiB; larger → error "FILE_TOO_LARGE: …"). */
  sqlFileRead: (path: string) => call<TextFile>("sql_file_read", { path }),
  /** Atomic write; with expectedMtimeMs a file changed on disk meanwhile → error "FILE_CHANGED: …". */
  sqlFileWrite: (path: string, text: string, expectedMtimeMs: number | null, bom = false) =>
    call<{ mtimeMs: number }>("sql_file_write", { path, text, expectedMtimeMs, bom }),
  /** Modification time and size; null when the file doesn't exist. */
  fileMtime: (path: string) => call<FileStat | null>("file_mtime", { path }),
  /** Runs a script file statement by statement (events "sqlfile-progress"); resolves with the final progress. */
  runSqlFile: (sessionId: string, path: string, options: SqlRunOptions, runId: string) =>
    call<SqlRunProgress>("run_sql_file", { sessionId, path, options, runId }),
  runSqlFileCancel: (runId: string) => call<null>("run_sql_file_cancel", { runId }),
  // ── v0.16: Show DDL, table designer, import ──
  /** CREATE statement(s) of one object, read from the catalog on that session. */
  getDdl: (sessionId: string, request: DdlRequest) => call<string>("get_ddl", { sessionId, request }),
  /** Column comments, default constraint names, identity columns… for the table designer. */
  tableExtras: (sessionId: string, schema: string | null, table: string) => call<TableExtras>("table_extras", { sessionId, schema, table }),
  /** Format detection + first rows (+ checks against target column types, one per source column). */
  importPreview: (path: string, format: ImportFormat | null, checkTypes: (string | null)[] | null = null) =>
    call<ImportPreview>("import_preview", { path, format, checkTypes }),
  /** Streams the file into the table (events "import-progress"); resolves with the final progress. */
  importRun: (sessionId: string, path: string, request: ImportRequest, runId: string) =>
    call<ImportProgress>("import_run", { sessionId, path, request, runId }),
  importCancel: (runId: string) => call<null>("import_cancel", { runId }),
  // ── v0.24: ERD diagram ──
  /** Foreign keys (with ON DELETE / ON UPDATE) and / or indexes of the session's database; a part that fails is in `errors`. */
  schemaRelations: (sessionId: string, parts: RelationPart[] | null = null) => call<Relations>("schema_relations", { sessionId, parts }),
  /** Desktop only: writes bytes given as hex (an exported diagram PNG) to a path from the save dialog. */
  writeBinaryFile: (path: string, hex: string) => call<null>("write_binary_file", { path, hex }),
  // ── board AA: schema compare ──
  /** One part of a schema's catalog snapshot (read-only catalog queries); a part that fails is in `errors`. */
  schemaSnapshot: (sessionId: string, schema: string, parts: ComparePart[] | null = null) => call<SchemaSnapshot>("schema_snapshot", { sessionId, schema, parts }),
  /** Pure: compares the two sides' snapshots (parts merged) and lists the changes that make the target like the source. */
  schemaCompare: (source: SchemaSnapshot[], target: SchemaSnapshot[], options: CompareOptions, script: ScriptOptions, labels: CompareLabels) =>
    call<CompareResult>("schema_compare", { source, target, options, script, labels }),
  /** Pure: the migration script of the ticked changes (it is only ever opened in a console). */
  schemaMigration: (source: SchemaSnapshot[], target: SchemaSnapshot[], options: CompareOptions, script: ScriptOptions, labels: CompareLabels, selected: string[]) =>
    call<MigrationScript>("schema_migration", { source, target, options, script, labels, selected }),
  // ── v0.24 (board AC): performance insights ──
  /** Row estimate, total size and last analyze / autoanalyze of every table of the session's database (or one schema). Read-only. */
  tableStats: (sessionId: string, schema: string | null = null) => call<TableStat[]>("table_stats", { sessionId, schema }),
  /** Runs of the same normalized query as `sql` (fingerprint), newest first; connectionId null = every connection. */
  historyRuns: (connectionId: string | null, sql: string, limit: number) => call<HistoryEntry[]>("history_runs", { connectionId, sql, limit }),
  /** The server id of the session's connection (PG pid, MySQL connection id, SQL Server session id); sends nothing. */
  sessionBackend: (sessionId: string) => call<number | null>("session_backend", { sessionId }),
  /** History entries that took at least minElapsedMs, newest first (History › Slow only, My slow queries). */
  slowHistory: (connectionId: string | null, search: string | null, minElapsedMs: number, limit: number) =>
    call<HistoryEntry[]>("slow_history", { connectionId, search, minElapsedMs: Math.max(0, Math.round(minElapsedMs)), limit }),
  // ── v0.26 (board AF): data source Duplicate / Export / Import ──
  /** A copy with a new id; copySecrets = also copy the saved secrets into the copy's own new entries (default: ask on connect). */
  duplicateConnection: (id: string, name: string, folder: string | null, copySecrets: boolean) =>
    call<DuplicateResult>("duplicate_connection", { id, name, folder, copySecrets }),
  /** The export file text and what happened to the passwords; passphrase null = no passwords, otherwise they are sealed with it (scrypt + AES-256-GCM). */
  exportDataSources: (ids: string[], options: SourceExportOptions, passphrase: string | null, exportedBy: string) =>
    call<SourceExportResult>("export_data_sources", { ids, options, passphrase, exportedBy }),
  /** Validates the file and sorts its data sources against the existing ones. Writes nothing; never connects. */
  importSourcesPreview: (text: string, passphrase: string | null) => call<SourceImportPreview>("import_sources_preview", { text, passphrase }),
  /** Writes the chosen rows (configuration only; never connects or runs anything). */
  importDataSources: (text: string, passphrase: string | null, choices: SourceImportChoice[], folders: "keep" | "one") =>
    call<SourceImportOutcome>("import_data_sources", { text, passphrase, choices, folders }),
  /** Hosted admin policy (desktop: everything allowed). */
  dataSourceTransferPolicy: () => call<TransferPolicy>("data_source_transfer_policy"),
};
