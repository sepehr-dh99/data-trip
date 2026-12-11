// Schema compare (board AA): the wire types of schema_snapshot / schema_compare / schema_migration
// (crates/datatrip-core/src/schema_model.rs, schema_diff.rs, schema_migrate.rs). Types only.

export type ComparePart = "tables" | "constraints" | "indexes" | "views" | "routines" | "sequences" | "triggers";

/** A schema as the catalog describes it (one part per call; the backend merges them). Opaque to the UI. */
export interface SchemaSnapshot {
  dialect: "postgres" | "mysql" | "mssql" | "sqlite";
  mariadb: boolean;
  version: string;
  schema: string;
  parts: ComparePart[];
  tables: { name: string; columns: unknown[]; indexes: unknown[] }[];
  views: { name: string }[];
  routines: { name: string }[];
  sequences: { name: string }[];
  triggers: { name: string }[];
  errors: { part: ComparePart; message: string }[];
}

export interface CompareOptions {
  tables: boolean;
  columns: boolean;
  indexes: boolean;
  constraints: boolean;
  views: boolean;
  routines: boolean;
  sequences: boolean;
  triggers: boolean;
  ignoreWhitespace: boolean;
  ignoreCollation: boolean;
  ignoreOrder: boolean;
  ignoreNames: boolean;
}

export interface ScriptOptions {
  transaction: boolean;
  online: boolean;
  prechecks: boolean;
}

export interface CompareLabels {
  source: string;
  target: string;
  sourceName: string;
  targetName: string;
  generatedAt: string;
}

export interface DiffDetail {
  /** "+" only in the source, "-" only in the target, "~" different */
  glyph: string;
  label: string;
  detail: string;
}

export type DiffStatus = "source" | "target" | "different" | "equal";

export interface DiffObject {
  id: string;
  kind: string;
  name: string;
  table: string | null;
  status: DiffStatus;
  source: string[];
  target: string[];
  details: DiffDetail[];
}

export interface MigrationChange {
  id: string;
  object: string;
  glyph: string;
  label: string;
  /** 0 safe, 1 needs review, 2 loses data / can fail on existing rows */
  risk: number;
  note: string | null;
  requires: string[];
  unsupported: string | null;
}

export interface CompareResult {
  comparison: { objects: DiffObject[]; notCompared: string[] };
  changes: MigrationChange[];
  selection: string[];
}

export interface ScriptLine {
  text: string;
  /** c | b | k | check | c0 c1 c2 | r0 r1 r2 */
  kind: string;
}

export interface MigrationScript {
  text: string;
  lines: ScriptLine[];
  statements: string[];
  statementCount: number;
  precheckCount: number;
  selected: number;
  total: number;
  risky: number;
  skipped: string[];
  included: string[];
}
