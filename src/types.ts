// IPC contract types. Mirrors src-tauri/src/model.rs. Do not change shapes without updating both sides.

export type Driver = "postgres" | "mysql" | "sqlite" | "mssql" | "redis" | "kafka";

export interface ConnectionConfig {
  id: string;
  name: string;
  driver: Driver;
  host?: string | null;
  port?: number | null;
  database?: string | null;
  username?: string | null;
  filePath?: string | null;
  sslMode?: "disable" | "prefer" | "require" | "verify-ca" | "verify-full" | null;
  trustServerCertificate?: boolean;
  /** PEM CA bundle for verify-ca / verify-full (PostgreSQL, MySQL). */
  sslCaPath?: string | null;
  /** Client certificate / key for mutual TLS (PostgreSQL, MySQL). */
  sslCertPath?: string | null;
  sslKeyPath?: string | null;
  /** Connect through this shared SSH tunnel (SshProfile.id). */
  sshProfileId?: string | null;
  color?: string | null;
  /** Built-in explorer icon name (e.g. "globe"); null = driver badge. */
  icon?: string | null;
  readOnly?: boolean;
  /** How credentials are obtained. Default "password" (OS keychain). */
  authMethod?: AuthMethod;
  /** Required when authMethod === "vault". */
  vault?: VaultConfig | null;
  /** Explorer folder this data source is grouped under (e.g. "Production"); null = top level. */
  folder?: string | null;
  /** Which databases/schemas the explorer shows. null = everything. */
  scope?: ExplorerScope | null;
  /** Kafka only. `host` holds the bootstrap servers ("b1:9092,b2:9092"); username/password are SASL creds. */
  kafka?: KafkaConfig | null;
  /** Redis only: standalone (host/port) or Sentinel. null = standalone. */
  redis?: RedisOptions | null;
  /** v0.16: production data source (colored bar, write confirmation, AI blocking). null / enabled false = not marked. */
  production?: ProductionOptions | null;
  /** v0.24: performance flags of this data source (Settings › Performance). null = defaults. */
  performance?: PerformanceOptions | null;
}

/** v0.24: per data source performance flags (mirror of model.rs PerformanceOptions). */
export interface PerformanceOptions {
  /** Pre-run warning (default true). */
  warn?: boolean;
  /** Still running: live wait polling (default true). */
  wait?: boolean;
  /** Insights enabled — set when the Performance tab is first opened (default false). */
  insights?: boolean;
}

/** v0.16: production safety options of a data source (mirror of model.rs ProductionOptions). */
export interface ProductionOptions {
  enabled?: boolean;
  /** Bar / tag color, e.g. "#FF1A3C". */
  color?: string | null;
  /** INSERT / UPDATE / DELETE / MERGE / DDL ask first (default true). */
  confirmWrites?: boolean;
  /** DROP / TRUNCATE require typing the data source name (default true). */
  typeNameForDrop?: boolean;
}

export type RedisMode = "standalone" | "sentinel";
export type RedisReadFrom = "master" | "replica";

/** Redis topology. In sentinel mode host/port are ignored: the sentinels report the master. */
export interface RedisOptions {
  mode?: RedisMode;
  /** "host:port" (default port 26379), tried in order. */
  sentinels?: string[];
  /** Monitored master name, e.g. "mymaster". */
  masterName?: string;
  readFrom?: RedisReadFrom;
  /** ACL user for the sentinels (optional; used only with sentinelAuth). */
  sentinelUsername?: string | null;
  /** Sentinels have their own password (keychain, separate from the master password). */
  sentinelAuth?: boolean;
}

/** Explorer visibility for one data source (stored with the connection, UI-only). */
export interface ExplorerScope {
  /** Visible databases; null = all. */
  databases: string[] | null;
  /** Per database: visible schemas; a database missing here shows all its schemas. */
  schemas: Record<string, string[]>;
  /** Show databases that appear on the server later. */
  showNew: boolean;
}

export type AuthMethod = "password" | "vault";

/** file = ~/.vault-token (as written by `vault login`), env = VAULT_TOKEN, keychain = set via setVaultToken */
export type VaultTokenSource = "file" | "env" | "keychain" | "oidc";

/** HashiCorp Vault credential source: KV v1, KV v2 (<mount>/data/<path>) or dynamic engines (database/creds/<role>). */
export interface VaultConfig {
  address?: string | null;
  namespace?: string | null;
  tokenSource?: VaultTokenSource;
  tokenFile?: string | null;
  secretPath: string;
  usernameKey?: string | null;
  passwordKey?: string | null;
  caCertPath?: string | null;
  skipTlsVerify?: boolean;
  /** Shared Vault profile; when set, address/namespace/token/TLS come from the profile. */
  profileId?: string | null;
}

/** A shared Vault login (e.g. "Prod Vault"). The token is kept in the OS keychain, never returned. */
export interface VaultProfile {
  id: string;
  name: string;
  address?: string | null;
  namespace?: string | null;
  /** keychain = pasted token · file = read tokenFile each use · env = VAULT_TOKEN */
  tokenSource?: VaultTokenSource;
  tokenFile?: string | null;
  caCertPath?: string | null;
  skipTlsVerify?: boolean;
  color?: string | null;
  /** OIDC sign-in (tokenSource "oidc"): auth mount, default "oidc". */
  oidcMount?: string | null;
  /** OIDC role; null = the mount's default role. */
  oidcRole?: string | null;
}

export interface VaultTokenInfo {
  displayName: string | null;
  policies: string[];
  /** Remaining seconds; 0 = never expires. */
  ttlSecs: number;
  expireTime: string | null;
  renewable: boolean;
}

/** A shared SSH tunnel (bastion). Passphrase/password live in the OS keychain. */
export interface SshProfile {
  id: string;
  name: string;
  host: string;
  port?: number | null;
  user: string;
  /** "key" (default) | "password" | "agent" */
  authMethod?: "key" | "password" | "agent" | null;
  privateKeyPath?: string | null;
  keepaliveSecs?: number | null;
}

export interface SshCheck {
  fingerprint: string;
  keyType: string;
  hostKeyStatus: "trusted" | "new" | "changed";
  authenticated: boolean;
}

/** Result of testVault — never includes secrets. */
export interface VaultCheck {
  username: string | null;
  secretKind: "kv2" | "kv1" | "dynamic";
  leaseDurationSecs: number | null;
  renewable: boolean;
}

export interface ServerInfo {
  version: string;
  /** Step-by-step report (Redis Sentinel); each line starts with "✓ ", "✕ " or "! " (note). */
  details?: string[] | null;
}

export interface SessionInfo {
  sessionId: string;
  connectionId: string;
  driver: Driver;
  serverVersion: string;
  defaultSchema: string | null;
  /** Database this session is connected to. */
  database: string | null;
}

/** A database on the server (PG/MSSQL catalogs, MySQL databases, SQLite "main"). */
export interface DatabaseNode {
  name: string;
  isCurrent: boolean;
  isSystem: boolean;
  sizeBytes: number | null;
  comment: string | null;
}

/** Group of server-level objects shown under "Server objects" (Roles, Tablespaces, Users, Logins…). */
export interface ObjectGroup {
  label: string;
  items: ObjectItem[];
  error: string | null;
}

export interface ObjectItem {
  name: string;
  detail: string | null;
}

export type Cell = null | boolean | number | string;

export interface ColumnMeta {
  name: string;
  typeName: string;
}

export interface QueryResult {
  columns: ColumnMeta[];
  rows: Cell[][];
  rowsAffected: number | null;
  truncated: boolean;
  elapsedMs: number;
  statement: string;
}

export interface ColumnNode {
  name: string;
  dataType: string;
  nullable: boolean;
  defaultValue: string | null;
}

export type TableKind = "table" | "view" | "materialized";

export interface TableNode {
  name: string;
  kind: TableKind;
  columns: ColumnNode[];
  primaryKey: string[];
  indexes: IndexNode[];
  foreignKeys: ForeignKeyNode[];
  comment: string | null;
}

export interface IndexNode {
  name: string;
  columns: string[];
  unique: boolean;
  primary: boolean;
}

export interface ForeignKeyNode {
  name: string;
  columns: string[];
  refSchema: string | null;
  refTable: string;
  refColumns: string[];
}

export type RoutineKind = "function" | "procedure";

export interface RoutineNode {
  name: string;
  kind: RoutineKind;
  arguments: string | null;
  returnType: string | null;
}

export interface SchemaNode {
  name: string;
  tables: TableNode[];
  routines: RoutineNode[];
  sequences: string[];
}

export type EditKind = "insert" | "update" | "delete";

export interface RowEdit {
  kind: EditKind;
  schema: string | null;
  table: string;
  key: Record<string, Cell>;
  changes: Record<string, Cell>;
  columnTypes: Record<string, string>;
  /** Update only: columns set to their default (`SET c = DEFAULT`), none of them in `changes`. */
  defaults?: string[];
}

export interface HistoryEntry {
  id: number;
  connectionId: string;
  sql: string;
  executedAt: string;
  elapsedMs: number;
  rows: number | null;
  ok: boolean;
  error: string | null;
  /** v0.24: normalized-query fingerprint (literals → ?, IN lists folded, case / whitespace normalized); null for old rows not migrated. */
  fingerprint?: string | null;
}

/** v0.24 (board AC): statistics of one table (mirror of datatrip-core table_stats::TableStat). Unknown → null. */
export interface TableStat {
  schema: string;
  name: string;
  /** Planner / storage-engine row estimate (null = unknown, e.g. never analyzed). */
  rows: number | null;
  /** Table + indexes in bytes (null on SQLite / partitioned parents). */
  totalBytes: number | null;
  /** ISO 8601 UTC. */
  lastAnalyze: string | null;
  /** PostgreSQL only. */
  lastAutoanalyze: string | null;
}

export type ExportFormat = "csv" | "json";

export interface AppError {
  message: string;
  /** v0.15: 1-based character offset into the executed statement where it failed (when the driver knows). */
  position?: number;
  /** v0.15: 1-based line of the executed statement where it failed. */
  line?: number;
}

export const DEFAULT_PORTS: Record<Driver, number | null> = {
  postgres: 5432,
  mysql: 3306,
  sqlite: null,
  mssql: 1433,
  redis: 6379,
  kafka: 9092,
};

export const DRIVER_LABELS: Record<Driver, string> = {
  postgres: "PostgreSQL",
  mysql: "MySQL / MariaDB",
  sqlite: "SQLite",
  mssql: "SQL Server",
  redis: "Redis",
  kafka: "Kafka",
};

// ── Redis ───────────────────────────────────────────────────────────────────

export interface RedisKey {
  key: string;
  /** "string" | "hash" | "list" | "set" | "zset" | "stream" | "ReJSON-RL" | other */
  keyType: string;
  /** Seconds to live; null = no expiry. */
  ttl: number | null;
}

export interface RedisScanResult {
  /** Pass to the next call; "0" when complete. */
  cursor: string;
  keys: RedisKey[];
  done: boolean;
}

/** A key's value. `value` shape by type:
 *  string/ReJSON-RL: string · hash: {field,value}[] · list/set: string[] ·
 *  zset: {member,score}[] · stream: {id, fields: Record<string,string>}[] */
export interface RedisValue {
  key: string;
  keyType: string;
  ttl: number | null;
  size: number | null;
  memoryBytes: number | null;
  value: unknown;
  truncated: boolean;
}

// ── Kafka ───────────────────────────────────────────────────────────────────

export interface KafkaConfig {
  /** "plaintext" | "ssl" | "sasl_plaintext" | "sasl_ssl" */
  securityProtocol?: string | null;
  /** "PLAIN" | "SCRAM-SHA-256" | "SCRAM-SHA-512" | "OAUTHBEARER" */
  saslMechanism?: string | null;
  caCertPath?: string | null;
  clientCertPath?: string | null;
  clientKeyPath?: string | null;
  skipTlsVerify?: boolean;
  showInternal?: boolean;
  /** v0.24: schema registry (null / missing = not set up). */
  schemaRegistry?: SchemaRegistryConfig | null;
}
/** v0.24 (board AD): read-only schema registry of a Kafka data source. Secrets: set_registry_secret. */
export interface SchemaRegistryConfig {
  enabled: boolean;
  /** "confluent" (default) | "apicurio" (…/apis/ccompat/v7) */
  api?: string | null;
  url: string;
  /** "none" | "basic" | "bearer" */
  auth?: string | null;
  username?: string | null;
  sameAsSasl?: boolean;
  trustBrokerCa?: boolean;
}
/** v0.24: a registry-framed key / value — `json` when decoded, `error` (kind) + `detail` otherwise. */
export interface KafkaDecoded {
  /** "confluent" | "apicurio" | "header" */
  wire: string;
  schemaId: number;
  prefixLen: number;
  idHeader?: string;
  /** "avro" | "protobuf" | "json" */
  format?: string;
  subject?: string;
  version?: number;
  messageType?: string;
  json?: unknown;
  /** "unknownId" | "registryDown" | "auth" | "decode" | "schema" */
  error?: string;
  detail?: string;
}
export interface RegistryCheck { ok: boolean; kind: string; message: string; product: string | null; subjects: number | null; compatibility: string | null; }
export interface RegistrySubjectInfo { name: string; format: string | null; latestVersion: number | null; latestId: number | null; }
export interface RegistrySubjects { subjects: RegistrySubjectInfo[]; compatibility: string | null; }
export interface RegistryVersion { version: number; id: number | null; }
export interface RegistryReference { name: string; subject: string; version: number; }
export interface RegistrySchemaText { subject: string; version: number; id: number; format: string; schema: string; references: RegistryReference[]; }
export interface RegistrySubjectDetail {
  subject: string;
  /** Newest first. */
  versions: RegistryVersion[];
  compatibility: string | null;
  /** "subject" | "global" | "unknown" */
  compatibilitySource: string;
  latest: RegistrySchemaText;
  truncated: boolean;
}
export interface RegistryIssue { pointer: string; message: string; line: number | null; }
export interface RegistryProduceCheck {
  subject: string;
  version: number;
  schemaId: number;
  format: string;
  typeName: string;
  template: string;
  issues: RegistryIssue[];
  notes: string[];
  encodedBytes: number | null;
  prefixHex: string;
}
export interface KafkaBroker { id: number; host: string; port: number; isController: boolean; }
export interface KafkaTopicInfo { name: string; partitions: number; replicationFactor: number; internal: boolean; }
export interface KafkaGroupInfo { groupId: string; state: string; protocolType: string; members: number; }
export interface KafkaOverview { clusterId: string | null; brokers: KafkaBroker[]; topics: KafkaTopicInfo[]; groups: KafkaGroupInfo[]; }
export interface KafkaPartitionInfo { id: number; leader: number; replicas: number[]; isr: number[]; low: number; high: number; }
export interface KafkaConfigEntry { name: string; value: string | null; isDefault: boolean; }
export interface KafkaTopicDetail { name: string; internal: boolean; partitions: KafkaPartitionInfo[]; messageCount: number; configs: KafkaConfigEntry[]; }
export interface KafkaHeader { key: string; value: string | null; }
export interface KafkaMessage {
  partition: number; offset: number; timestampMs: number | null;
  key: string | null; value: string | null; headers: KafkaHeader[];
  keySize: number; valueSize: number; valueTruncated: boolean;
  /** v0.24: registry-framed value / key decoded with its schema (`value` / `key` keep the raw form). */
  decoded?: KafkaDecoded; keyDecoded?: KafkaDecoded;
}
export type KafkaFrom = "latest" | "earliest" | "timestamp" | "offset" | "positions";
export interface KafkaConsumeRequest {
  topic: string; partition?: number | null; from: KafkaFrom;
  timestampMs?: number | null; offset?: number | null; positions?: Record<number, number> | null;
  limit: number; keyContains?: string | null; valueContains?: string | null; timeoutMs?: number | null;
}
export interface KafkaConsumeResult { messages: KafkaMessage[]; nextPositions: Record<number, number>; reachedEnd: boolean; scanned: number; /** v0.24 */ registryError?: string; }
/** v0.24: encode `value` (JSON) with an existing registry schema (version null = latest). */
export interface KafkaProduceSchema { subject: string; version: number | null; }
export interface KafkaProduceRequest { topic: string; partition?: number | null; key?: string | null; value?: string | null; headers: KafkaHeader[]; valueSchema?: KafkaProduceSchema | null; }
export interface KafkaProduceResult { partition: number; offset: number; schemaId?: number; }
export interface KafkaGroupMember { memberId: string; clientId: string; host: string; assignments: string[]; }
export interface KafkaGroupOffset { topic: string; partition: number; committed: number | null; end: number; lag: number | null; }
export interface KafkaGroupDetail { groupId: string; state: string; protocol: string; members: KafkaGroupMember[]; offsets: KafkaGroupOffset[]; totalLag: number; }

// ── Explorer layout ─────────────────────────────────────────────────────────

export interface FolderMeta {
  name: string;
  color?: string | null;
  /** Built-in icon name; null = folder icon. */
  icon?: string | null;
}

/** Stored in <config>/explorer_layout.json. Items missing from the lists are appended alphabetically. */
export interface ExplorerLayout {
  /** Top-level order: "folder:<name>" and "conn:<id>" entries. */
  order: string[];
  /** Folder name -> connection ids in display order. */
  folderOrder: Record<string, string[]>;
  folders: FolderMeta[];
}

// ── Export with options ─────────────────────────────────────────────────────

export type ExportTextFormat = "csv" | "tsv" | "json" | "sql" | "markdown";

/** Must produce byte-identical output in src/ui/exportFormat.ts and src-tauri/src/export.rs (CONTRACT "v0.9"). */
export interface ExportOptions {
  format: ExportTextFormat;
  includeHeader: boolean;
  /** CSV only. Default ",". */
  delimiter?: string | null;
  /** CSV only. Default "\"". "" = never quote. */
  quote?: string | null;
  /** NULL text for CSV/TSV/Markdown. Default "". */
  nullText?: string | null;
  /** "\n" (default) | "\r\n" */
  lineEnding?: string | null;
  /** SQL INSERT target, already qualified/quoted. Default "my_table". */
  tableName?: string | null;
}

// ── v0.10: reconnect, cross-source queries ──
export interface ReconnectResult {
  sessions: number;
  skippedInTx: number;
  elapsedMs: number;
}

/** A data source a cross-source query may refer to: `alias` = its slug or an attached alias (its exact name, quoted, works too). */
export interface FedSource {
  alias: string;
  connectionId: string;
  /** Database for `alias.table` / `alias.schema.table`; `alias.database.table` names its own. null = connection default. */
  database: string | null;
}

export interface FedStep {
  /** The source's name as written in the SQL ("" for the in-memory join). */
  alias: string;
  connectionId: string;
  sourceName: string;
  /** Database the pull ran in (null for the in-memory join). */
  database: string | null;
  sql: string;
  rows: number;
  elapsedMs: number;
}

export interface FedResult {
  result: QueryResult;
  plan: FedStep[];
}

// ── v0.12: AI assistant (src-tauri/src/ai.rs) ──
export type AiProviderId = "codex" | "claude" | "opencode" | "openai" | "ollama";
export type AiMode = "write" | "fix" | "explain" | "refine";

export interface AiProviderStatus {
  id: AiProviderId;
  /** Installed (CLI found) / key stored (openai) / server running (ollama). */
  available: boolean;
  /** Codex: an auth file exists; null = unknown. */
  signedIn: boolean | null;
  path: string | null;
  detail: string;
  /** Ollama: installed models. */
  models: string[];
}

export interface AiRequest {
  provider: AiProviderId;
  model?: string | null;
  baseUrl?: string | null;
  mode: AiMode;
  prompt: string;
  driver: string;
  dialectHint?: string | null;
  schemaContext: string;
  currentSql?: string | null;
  error?: string | null;
  /** v0.15: the request may need other data sources (schemaContext holds the cross-source rules + schemas). */
  crossSource?: boolean;
}

/** v0.15: one entry of a provider's model catalog (`ai_models`). */
export interface AiModel {
  id: string;
  label?: string;
  /** e.g. "suggested", "from config.toml", "alias". */
  note?: string;
}

export interface AiModels {
  models: AiModel[];
  /** Where the list came from, e.g. "`opencode models`". */
  source: string;
  error?: string;
}

export interface AiResult {
  sql: string | null;
  explanation: string | null;
  elapsedMs: number;
  provider: AiProviderId;
}

// ── v0.14: in-app updates ──
export interface UpdateStatus {
  configured: boolean;
  currentVersion: string;
  platform: "macos" | "windows" | "linux";
}

export interface UpdateInfo {
  version: string;
  currentVersion: string;
  notes: string | null;
  date: string | null;
  url: string;
}

// ── v0.15: SQL files ──
export interface TextFile {
  text: string;
  mtimeMs: number;
  size: number;
  /** The file started with a UTF-8 BOM (removed from `text`; pass it back when saving). */
  bom: boolean;
}

export interface FileStat {
  mtimeMs: number;
  size: number;
}

export interface SqlRunOptions {
  stopOnError: boolean;
  /** Statements per transaction; null = auto-commit every statement. */
  batchTx: number | null;
  singleTx: boolean;
}

export interface SqlRunFailure {
  line: number;
  statement: string;
  message: string;
}

/** `sqlfile-progress` event payload (and the final result of run_sql_file). */
export interface SqlRunProgress {
  runId: string;
  done: number;
  total: number | null;
  ok: number;
  failed: number;
  rolledBack: number;
  bytesDone: number;
  bytesTotal: number;
  elapsedMs: number;
  lastError: SqlRunFailure | null;
  finished: boolean;
  cancelled: boolean;
  stopped: string | null;
  note: string | null;
}

// ── v0.16: Show DDL, table extras, import (src-tauri/src/ddl.rs, import.rs) ──
export type DdlKind = "table" | "view" | "materialized" | "function" | "procedure" | "sequence" | "index";

export interface DdlRequest {
  kind: DdlKind;
  schema: string | null;
  name: string;
  /** Routines: the argument list as the explorer shows it (picks one overload). */
  arguments?: string | null;
  /** Indexes: their table. */
  table?: string | null;
  options: { indexes: boolean; comments: boolean; qualified: boolean };
}

export interface TableExtras {
  comments: Record<string, string>;
  /** SQL Server: default constraint name by column. */
  defaultConstraints: Record<string, string>;
  /** Identity / AUTO_INCREMENT columns ("*" = SQLite AUTOINCREMENT on the integer primary key). */
  autoIncrement: string[];
  fkOnDelete: Record<string, string>;
  createSql: string | null;
  tableComment: string | null;
}

export interface ImportFormat {
  kind: "csv" | "json" | "ndjson" | null;
  delimiter: string | null;
  /** "" = no quoting. */
  quote: string | null;
  header: boolean | null;
  encoding: "utf8" | "utf16le" | "utf16be" | "latin1" | null;
  nullText: string;
  dateFormat: string;
  flatten: boolean | null;
}

export interface ImportInferred {
  kind: "int" | "bigint" | "decimal" | "bool" | "date" | "timestamp" | "json" | "text";
  maxLen: number;
  precision: number;
  scale: number;
  nullable: boolean;
}

export interface ImportCheck {
  value: string;
  line: number;
  message: string;
  bad: number;
  fix: { label: string; kind: "dateFormat" | "nullText"; value: string } | null;
}

export interface ImportPreview {
  format: ImportFormat;
  columns: string[];
  rows: (string | null)[][];
  lines: number[];
  sampleRows: number;
  totalRows: number | null;
  estimatedRows: number;
  fileSize: number;
  warnings: string[];
  encodingNote: string | null;
  inferred: ImportInferred[];
  checks: (ImportCheck | null)[];
}

export interface ImportRequest {
  format: ImportFormat;
  sourceColumns: string[];
  target: { schema: string | null; table: string; createSql: string[] };
  mapping: { source: number; column: string; typeName: string }[];
  keyColumns: string[];
  options: { truncate: boolean; onConflict: "fail" | "skip" | "update"; batchSize: number; transaction: "batch" | "single"; stopAfter: number };
}

export interface ImportFailure {
  n: number;
  line: number;
  column: string | null;
  value: string | null;
  message: string;
  row: (string | null)[];
}

export interface ImportProgress {
  runId: string;
  rowsRead: number;
  inserted: number;
  skipped: number;
  failed: number;
  bytesDone: number;
  bytesTotal: number;
  elapsedMs: number;
  /** Failures since the previous event (dedupe by `n`). */
  failures: ImportFailure[];
  finished: boolean;
  cancelled: boolean;
  rolledBack: boolean;
  stopped: string | null;
  note: string | null;
}

// ── v0.24: ERD diagram — relations catalog (crates/datatrip-core/src/relations.rs; reused by schema compare) ──
/** One foreign key: columns in key order, pairwise with `refColumns`. */
export interface RelationFk {
  schema: string;
  table: string;
  /** Constraint name (SQLite: "<table>_fk_<id>"). */
  name: string;
  columns: string[];
  refSchema: string;
  refTable: string;
  /** Empty when the key references the parent's primary key implicitly (SQLite). */
  refColumns: string[];
  /** "NO ACTION" | "RESTRICT" | "CASCADE" | "SET NULL" | "SET DEFAULT" */
  onDelete: string;
  onUpdate: string;
}

export interface RelationIndex {
  schema: string;
  table: string;
  name: string;
  /** Key columns in order; an expression is "(expression)". */
  columns: string[];
  unique: boolean;
  primary: boolean;
}

export type RelationPart = "foreignKeys" | "indexes";

export interface Relations {
  /** null when not asked for or not readable (see errors). */
  foreignKeys: RelationFk[] | null;
  indexes: RelationIndex[] | null;
  errors: { part: RelationPart; message: string }[];
}
