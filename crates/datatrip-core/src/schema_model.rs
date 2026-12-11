//! Schema compare (board AA): the snapshot of one schema as the catalog describes it. Plain data — the
//! catalog queries are in `schema_sql`, the row parsing in `schema_snapshot`, the canonical DDL in
//! `schema_canon`, the comparison in `schema_diff` and the migration script in `schema_migrate`.
//!
//! Every text that comes from the server (expressions, view / routine / trigger definitions) is kept as the
//! server wrote it; `schema_canon` decides how it is compared and shown.

use serde::{Deserialize, Serialize};

/// Engine family of a snapshot (MySQL and MariaDB compare with each other).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum Dialect {
    #[default]
    Postgres,
    Mysql,
    Mssql,
    Sqlite,
}

/// Parts of a snapshot (the setup screen's "Compare" options and the progress steps).
pub const PART_TABLES: &str = "tables";
pub const PART_CONSTRAINTS: &str = "constraints";
pub const PART_INDEXES: &str = "indexes";
pub const PART_VIEWS: &str = "views";
pub const PART_ROUTINES: &str = "routines";
pub const PART_SEQUENCES: &str = "sequences";
pub const PART_TRIGGERS: &str = "triggers";
pub const ALL_PARTS: [&str; 7] = [
    PART_TABLES,
    PART_CONSTRAINTS,
    PART_INDEXES,
    PART_VIEWS,
    PART_ROUTINES,
    PART_SEQUENCES,
    PART_TRIGGERS,
];

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SchemaSnapshot {
    pub dialect: Dialect,
    /// MariaDB server (MySQL family).
    #[serde(default)]
    pub mariadb: bool,
    /// Server version text (PostgreSQL `server_version_num`, MySQL `VERSION()`, SQL Server major version).
    #[serde(default)]
    pub version: String,
    /// The compared schema (MySQL: the database; SQLite: `main` or an attached database).
    pub schema: String,
    /// Parts that were read (a part asked for and not read is in `errors`).
    #[serde(default)]
    pub parts: Vec<String>,
    #[serde(default)]
    pub tables: Vec<Table>,
    #[serde(default)]
    pub views: Vec<View>,
    #[serde(default)]
    pub routines: Vec<Routine>,
    #[serde(default)]
    pub sequences: Vec<Sequence>,
    #[serde(default)]
    pub triggers: Vec<Trigger>,
    #[serde(default)]
    pub errors: Vec<PartError>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PartError {
    pub part: String,
    pub message: String,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Table {
    pub name: String,
    #[serde(default)]
    pub columns: Vec<Column>,
    #[serde(default)]
    pub primary_key: Option<Key>,
    #[serde(default)]
    pub uniques: Vec<Key>,
    #[serde(default)]
    pub checks: Vec<Check>,
    #[serde(default)]
    pub foreign_keys: Vec<ForeignKey>,
    #[serde(default)]
    pub indexes: Vec<Index>,
    /// Table options as DDL text: MySQL `ENGINE=InnoDB`, `COLLATE=…`; PostgreSQL `PARTITION BY …`; SQLite
    /// `WITHOUT ROWID` / `STRICT`.
    #[serde(default)]
    pub options: Vec<String>,
    /// SQLite: the CREATE TABLE text (`sqlite_master.sql`); the other engines: none.
    #[serde(default)]
    pub sql: Option<String>,
    /// SQLite: table-level constraint items of the CREATE TABLE text, whitespace kept.
    #[serde(default)]
    pub items: Vec<String>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Column {
    pub name: String,
    /// Type as the engine writes it (PostgreSQL `format_type`, MySQL `COLUMN_TYPE`, SQL Server `nvarchar(20)`,
    /// SQLite the declared type). PostgreSQL serial columns: `serial` / `bigserial` / `smallserial`.
    pub type_name: String,
    pub nullable: bool,
    /// Default expression as SQL text.
    #[serde(default)]
    pub default: Option<String>,
    /// PostgreSQL `ALWAYS` / `BY DEFAULT`; MySQL `AUTO_INCREMENT`; SQL Server `seed,increment`.
    #[serde(default)]
    pub identity: Option<String>,
    /// Generated / computed column expression.
    #[serde(default)]
    pub generated: Option<String>,
    /// Stored (PostgreSQL always; MySQL STORED; SQL Server PERSISTED).
    #[serde(default)]
    pub generated_stored: bool,
    /// Collation when it differs from the type's / table's / database's default.
    #[serde(default)]
    pub collation: Option<String>,
    /// MySQL: column comment (kept by MODIFY COLUMN; not compared).
    #[serde(default)]
    pub comment: Option<String>,
    /// MySQL: `on update CURRENT_TIMESTAMP` and the like.
    #[serde(default)]
    pub on_update: Option<String>,
    /// SQL Server: the default constraint's name (system-named ones too).
    #[serde(default)]
    pub default_name: Option<String>,
    #[serde(default)]
    pub default_auto_name: bool,
    /// SQLite: the column definition after the name, as written.
    #[serde(default)]
    pub definition: Option<String>,
}

/// Primary key or unique constraint (MySQL: unique index).
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Key {
    pub name: String,
    /// Key parts as DDL text without quoting decisions: column names (`a`), with `DESC` / prefix lengths in
    /// `parts` when present.
    pub columns: Vec<String>,
    /// Key part suffixes, pairwise with `columns` (`" DESC"`, MySQL `(10)`), empty strings when none.
    #[serde(default)]
    pub suffixes: Vec<String>,
    /// The engine named it (SQL Server `is_system_named`): matched by definition, never by name.
    #[serde(default)]
    pub auto_name: bool,
    /// SQL Server `CLUSTERED` / `NONCLUSTERED`.
    #[serde(default)]
    pub clustering: Option<String>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Check {
    pub name: String,
    /// The condition as the server writes it (PostgreSQL `CHECK (…)` text included).
    pub expression: String,
    #[serde(default)]
    pub auto_name: bool,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ForeignKey {
    pub name: String,
    pub columns: Vec<String>,
    pub ref_schema: String,
    pub ref_table: String,
    pub ref_columns: Vec<String>,
    pub on_delete: String,
    pub on_update: String,
    /// PostgreSQL: `DEFERRABLE` / `DEFERRABLE INITIALLY DEFERRED`, else empty.
    #[serde(default)]
    pub deferrable: String,
    #[serde(default)]
    pub auto_name: bool,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Index {
    pub name: String,
    pub unique: bool,
    /// Key columns (included columns not listed); an expression is `(expression)`.
    #[serde(default)]
    pub columns: Vec<String>,
    /// PostgreSQL / SQLite: the CREATE INDEX text from the server. MySQL / SQL Server: empty (built from
    /// the parts below).
    #[serde(default)]
    pub definition: String,
    /// Key part suffixes pairwise with `columns` (`" DESC"`, MySQL `(10)`).
    #[serde(default)]
    pub suffixes: Vec<String>,
    /// SQL Server INCLUDE columns.
    #[serde(default)]
    pub include: Vec<String>,
    /// SQL Server filter; MySQL index type (`FULLTEXT`, `SPATIAL`) goes in `method`.
    #[serde(default)]
    pub filter: Option<String>,
    /// SQL Server `CLUSTERED` / `NONCLUSTERED`; MySQL `FULLTEXT` / `SPATIAL` / `HASH`.
    #[serde(default)]
    pub method: Option<String>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct View {
    pub name: String,
    #[serde(default)]
    pub materialized: bool,
    /// PostgreSQL / MySQL: the SELECT (body); SQL Server / SQLite: the whole CREATE VIEW text.
    pub definition: String,
    /// Relations (and columns) the view reads, when the catalog says (PostgreSQL, SQL Server).
    #[serde(default)]
    pub depends_on: Vec<Dependency>,
    /// PostgreSQL: the view's columns `name type` in order (CREATE OR REPLACE needs the old ones first).
    #[serde(default)]
    pub columns: Vec<String>,
    /// MySQL: `WITH CASCADED CHECK OPTION` etc.; `SQL SECURITY INVOKER`.
    #[serde(default)]
    pub options: Vec<String>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Dependency {
    pub schema: String,
    pub name: String,
    #[serde(default)]
    pub column: Option<String>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Routine {
    pub name: String,
    /// `function` | `procedure`
    pub kind: String,
    /// Identity arguments `(bigint, text)` (PostgreSQL overloads); other engines `()`… as listed.
    #[serde(default)]
    pub signature: String,
    /// The whole CREATE text (PostgreSQL `pg_get_functiondef`, SQL Server module text, MySQL rebuilt from
    /// the catalog).
    pub definition: String,
    /// PostgreSQL `pg_get_function_result` (a change of it needs DROP + CREATE).
    #[serde(default)]
    pub result: String,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Sequence {
    pub name: String,
    pub data_type: String,
    pub start: String,
    pub increment: String,
    pub min: String,
    pub max: String,
    pub cache: String,
    pub cycle: bool,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Trigger {
    pub name: String,
    pub table: String,
    /// The whole CREATE TRIGGER text.
    pub definition: String,
}

impl SchemaSnapshot {
    pub fn has_part(&self, part: &str) -> bool {
        self.parts.iter().any(|p| p == part)
    }

    pub fn table(&self, name: &str) -> Option<&Table> {
        self.tables.iter().find(|t| t.name == name)
    }
}

impl Table {
    pub fn column(&self, name: &str) -> Option<&Column> {
        self.columns.iter().find(|c| c.name == name)
    }
}
