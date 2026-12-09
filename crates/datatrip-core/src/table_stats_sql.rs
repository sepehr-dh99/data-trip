//! Table statistics (v0.24, board AC), the pure part: the catalog queries behind `table_stats` (row
//! estimates, total size, last analyze / autoanalyze per table) and the decoding of their rows. Every query
//! only reads the server catalog / statistics views and is one statement that passes the read-only guard
//! (`sqlguard::read_only_statement`); schema names only become SQL through [`lit`]. See docs/sql-safety.md.
//!
//! Std only: `rustc --edition 2021 --test src/table_stats_sql.rs`.

/// Engine family of a statistics query.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum StatsDialect {
    Postgres,
    Mysql,
    Mssql,
    Sqlite,
}

/// A string literal: quotes doubled; MySQL also escapes backslashes; SQL Server `N'…'`; PostgreSQL `E'…'`
/// with doubled backslashes when the text has one (same value whatever `standard_conforming_strings` is).
pub fn lit(d: StatsDialect, s: &str) -> String {
    match d {
        StatsDialect::Mysql => format!("'{}'", s.replace('\\', "\\\\").replace('\'', "''")),
        StatsDialect::Mssql => format!("N'{}'", s.replace('\'', "''")),
        StatsDialect::Postgres if s.contains('\\') => {
            format!("E'{}'", s.replace('\\', "\\\\").replace('\'', "''"))
        }
        _ => format!("'{}'", s.replace('\'', "''")),
    }
}

// ---------------------------------------------------------------------------
// PostgreSQL
// ---------------------------------------------------------------------------

const PG_NOT_SYSTEM: &str = "n.nspname NOT IN ('pg_catalog', 'information_schema') \
     AND n.nspname NOT LIKE 'pg_toast%' AND n.nspname NOT LIKE 'pg_temp%'";

/// Tables, partitioned tables and materialized views of the current database (one schema when given).
/// Columns: schema, table, rows, total bytes, last analyze, last autoanalyze (Unix seconds).
///
/// Rows come from `pg_class.reltuples`; they are unknown (NULL) when the table was never analyzed
/// (`reltuples < 0` on PostgreSQL 14+, or `0` rows in `0` pages while the heap file already has data on
/// older versions) and for partitioned parents (their rows live in the partitions). Sizes are
/// `pg_total_relation_size` (heap + indexes + TOAST); partitioned parents have no storage of their own.
pub fn pg_table_stats(schema: Option<&str>) -> String {
    let filter = match schema {
        Some(s) => format!(" AND n.nspname = {}", lit(StatsDialect::Postgres, s)),
        None => String::new(),
    };
    format!(
        "SELECT n.nspname, c.relname, \
                CASE WHEN c.relkind = 'p' OR c.reltuples < 0 \
                       OR (c.reltuples = 0 AND c.relpages = 0 AND pg_catalog.pg_relation_size(c.oid) > 0) \
                     THEN NULL ELSE c.reltuples::bigint END, \
                CASE WHEN c.relkind = 'p' THEN NULL ELSE pg_catalog.pg_total_relation_size(c.oid) END, \
                floor(extract(epoch FROM s.last_analyze))::bigint, \
                floor(extract(epoch FROM s.last_autoanalyze))::bigint \
         FROM pg_catalog.pg_class c \
         JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace \
         LEFT JOIN pg_catalog.pg_stat_user_tables s ON s.relid = c.oid \
         WHERE c.relkind IN ('r', 'p', 'm') AND {}{} \
         ORDER BY n.nspname, c.relname",
        PG_NOT_SYSTEM, filter
    )
}

// ---------------------------------------------------------------------------
// MySQL / MariaDB
// ---------------------------------------------------------------------------

fn mysql_schema(schema: Option<&str>, col: &str) -> String {
    match schema {
        Some(s) => format!("{} = {}", col, lit(StatsDialect::Mysql, s)),
        None => format!("{} = DATABASE()", col),
    }
}

/// Base tables of the session's database (or `schema`). `TABLE_ROWS` is the storage engine's estimate
/// (InnoDB samples; MySQL 8 may serve it from its statistics cache); size = `DATA_LENGTH + INDEX_LENGTH`.
/// Columns as [`pg_table_stats`]; the analyze times come from [`mysql_analyze_times`].
pub fn mysql_table_stats(schema: Option<&str>) -> String {
    format!(
        "SELECT TABLE_SCHEMA, TABLE_NAME, TABLE_ROWS, DATA_LENGTH + INDEX_LENGTH, NULL, NULL \
         FROM information_schema.TABLES \
         WHERE TABLE_TYPE = 'BASE TABLE' AND {} \
         ORDER BY TABLE_NAME",
        mysql_schema(schema, "TABLE_SCHEMA")
    )
}

/// When InnoDB last recalculated the persistent statistics of each table (ANALYZE TABLE or the automatic
/// recalculation): schema, table, Unix seconds. Reads `mysql.innodb_table_stats`, which many users may not
/// read: a permission error only leaves the times unknown.
pub fn mysql_analyze_times(schema: Option<&str>) -> String {
    format!(
        "SELECT database_name, table_name, UNIX_TIMESTAMP(last_update) \
         FROM mysql.innodb_table_stats WHERE {}",
        mysql_schema(schema, "database_name")
    )
}

// ---------------------------------------------------------------------------
// SQL Server
// ---------------------------------------------------------------------------

fn mssql_filter(schema: Option<&str>) -> String {
    match schema {
        Some(s) => format!(" AND sc.name = {}", lit(StatsDialect::Mssql, s)),
        None => String::new(),
    }
}

/// Size in bytes of every allocation unit of a table (`sys.allocation_units` through `sys.partitions`).
const MSSQL_SIZE: &str = "(SELECT SUM(CAST(au.total_pages AS bigint)) * 8192 \
      FROM sys.partitions p2 \
      JOIN sys.allocation_units au \
        ON au.container_id = CASE WHEN au.type IN (1, 3) THEN p2.hobt_id ELSE p2.partition_id END \
      WHERE p2.object_id = t.object_id)";

/// Newest statistics update of a table (manual or automatic, SQL Server doesn't tell) as Unix seconds:
/// `STATS_DATE` is server local time, shifted to UTC.
const MSSQL_STATS_DATE: &str = "(SELECT DATEDIFF(SECOND, '19700101', \
        DATEADD(MINUTE, DATEDIFF(MINUTE, GETDATE(), GETUTCDATE()), MAX(STATS_DATE(st.object_id, st.stats_id)))) \
      FROM sys.stats st WHERE st.object_id = t.object_id)";

/// User tables of the session's database: rows from `sys.dm_db_partition_stats` (heap / clustered index,
/// exact), size from `sys.allocation_units`. Needs VIEW DATABASE STATE; see [`mssql_table_stats_fallback`].
pub fn mssql_table_stats(schema: Option<&str>) -> String {
    format!(
        "SELECT sc.name, t.name, \
                (SELECT SUM(ps.row_count) FROM sys.dm_db_partition_stats ps \
                 WHERE ps.object_id = t.object_id AND ps.index_id IN (0, 1)), \
                {}, {}, NULL \
         FROM sys.tables t JOIN sys.schemas sc ON sc.schema_id = t.schema_id \
         WHERE t.is_ms_shipped = 0{} \
         ORDER BY sc.name, t.name",
        MSSQL_SIZE,
        MSSQL_STATS_DATE,
        mssql_filter(schema)
    )
}

/// The same without VIEW DATABASE STATE: rows from `sys.partitions` (also maintained by the engine).
pub fn mssql_table_stats_fallback(schema: Option<&str>) -> String {
    format!(
        "SELECT sc.name, t.name, \
                (SELECT SUM(p.rows) FROM sys.partitions p \
                 WHERE p.object_id = t.object_id AND p.index_id IN (0, 1)), \
                {}, {}, NULL \
         FROM sys.tables t JOIN sys.schemas sc ON sc.schema_id = t.schema_id \
         WHERE t.is_ms_shipped = 0{} \
         ORDER BY sc.name, t.name",
        MSSQL_SIZE,
        MSSQL_STATS_DATE,
        mssql_filter(schema)
    )
}

// ---------------------------------------------------------------------------
// SQLite
// ---------------------------------------------------------------------------

/// The tables of the main database (one column: name).
pub const SQLITE_TABLES: &str = "SELECT name FROM sqlite_master \
     WHERE type = 'table' AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\' ORDER BY name";
/// 1 when `ANALYZE` has created `sqlite_stat1`, else 0.
pub const SQLITE_HAS_STAT1: &str =
    "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = 'sqlite_stat1'";
/// Row estimate per table from `sqlite_stat1` (the first number of a `stat` is the row count of the table or
/// of one of its indexes): table, rows.
pub const SQLITE_STAT1_ROWS: &str =
    "SELECT tbl, MAX(CAST(stat AS INTEGER)) FROM sqlite_stat1 GROUP BY tbl";

// ---------------------------------------------------------------------------
// Rows
// ---------------------------------------------------------------------------

/// One table's statistics (the wire type `TableStat` is built from it).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct StatRow {
    pub schema: String,
    pub name: String,
    pub rows: Option<i64>,
    pub total_bytes: Option<i64>,
    /// ISO 8601 UTC (`2026-12-08T09:14:00Z`).
    pub last_analyze: Option<String>,
    pub last_autoanalyze: Option<String>,
}

/// A count the catalog returned (integer or float text such as reltuples); negative / not a number → None.
pub fn parse_count(s: Option<&str>) -> Option<i64> {
    let t = s?.trim();
    let v: f64 = t.parse().ok()?;
    if !v.is_finite() || v < 0.0 || v > 9.0e18 {
        return None;
    }
    Some(v.round() as i64)
}

/// Unix seconds → `YYYY-MM-DDTHH:MM:SSZ` (proleptic Gregorian, UTC).
pub fn iso_from_epoch(secs: i64) -> String {
    let days = secs.div_euclid(86_400);
    let rem = secs.rem_euclid(86_400);
    // Civil date from days since 1970-01-01 (H. Hinnant's algorithm).
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = yoe + era * 400 + i64::from(month <= 2);
    format!(
        "{:04}-{:02}-{:02}T{:02}:{:02}:{:02}Z",
        year,
        month,
        day,
        rem / 3600,
        (rem % 3600) / 60,
        rem % 60
    )
}

/// A Unix-seconds cell → ISO text (None for NULL / not a number).
pub fn parse_epoch(s: Option<&str>) -> Option<String> {
    let t = s?.trim();
    let v: f64 = t.parse().ok()?;
    if !v.is_finite() || v.abs() > 1.0e13 {
        return None;
    }
    Some(iso_from_epoch(v.floor() as i64))
}

fn cell(r: &[Option<String>], i: usize) -> Option<&str> {
    r.get(i).and_then(|c| c.as_deref())
}

/// Rows of [`pg_table_stats`] / [`mysql_table_stats`] / [`mssql_table_stats`] (schema, table, rows, bytes,
/// last analyze, last autoanalyze). Rows without a table name are skipped.
pub fn stat_rows(rows: &[Vec<Option<String>>]) -> Vec<StatRow> {
    rows.iter()
        .filter_map(|r| {
            let name = cell(r, 1)?.to_string();
            Some(StatRow {
                schema: cell(r, 0).unwrap_or_default().to_string(),
                name,
                rows: parse_count(cell(r, 2)),
                total_bytes: parse_count(cell(r, 3)),
                last_analyze: parse_epoch(cell(r, 4)),
                last_autoanalyze: parse_epoch(cell(r, 5)),
            })
        })
        .collect()
}

/// Puts the [`mysql_analyze_times`] rows (schema, table, Unix seconds) into `last_analyze`.
pub fn merge_analyze_times(stats: &mut [StatRow], rows: &[Vec<Option<String>>]) {
    for r in rows {
        let (Some(schema), Some(table)) = (cell(r, 0), cell(r, 1)) else {
            continue;
        };
        if let Some(s) = stats
            .iter_mut()
            .find(|s| s.schema == schema && s.name == table)
        {
            s.last_analyze = parse_epoch(cell(r, 2));
        }
    }
}

/// SQLite: every table of [`SQLITE_TABLES`] with its `sqlite_stat1` estimate (None without one, e.g. before
/// the first ANALYZE). Sizes per table are not available (no `dbstat` in every build).
pub fn sqlite_stat_rows(
    tables: &[Vec<Option<String>>],
    stat1: &[Vec<Option<String>>],
) -> Vec<StatRow> {
    tables
        .iter()
        .filter_map(|r| cell(r, 0))
        .map(|name| StatRow {
            schema: "main".to_string(),
            name: name.to_string(),
            rows: stat1
                .iter()
                .find(|s| cell(s, 0) == Some(name))
                .and_then(|s| parse_count(cell(s, 1))),
            total_bytes: None,
            last_analyze: None,
            last_autoanalyze: None,
        })
        .collect()
}

/// True when the [`SQLITE_HAS_STAT1`] result says `sqlite_stat1` exists.
pub fn sqlite_has_stat1(rows: &[Vec<Option<String>>]) -> bool {
    rows.first()
        .and_then(|r| parse_count(cell(r, 0)))
        .is_some_and(|n| n > 0)
}

#[cfg(test)]
#[path = "table_stats_sql_tests.rs"]
mod tests;
