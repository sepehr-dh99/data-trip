//! Schema compare (board AA): reads a schema snapshot. The catalog statements are in the coverage-gated
//! `schema_sql`; this module runs them through `Session::execute` (read-only catalog queries, no history, the
//! read-only guard applies) and turns the rows into `schema_model` values. A part that fails (timeout,
//! permission) is reported in `errors`; the others still come back.

use crate::db::{self, catalog};
use crate::error::{AppError, AppResult};
use crate::model::Driver;
use crate::schema_canon::{is_table_constraint, sqlite_column_item, sqlite_parse_table};
use crate::schema_model::*;
use crate::schema_sql::{self, ServerInfo};
use crate::session::Session;
use crate::AppState;
use std::sync::Arc;

pub type Row = Vec<Option<String>>;

/// Catalog rows per statement at most (a part with more fails instead of being cut silently).
const MAX_ROWS: usize = 500_000;

fn cell(r: &[Option<String>], i: usize) -> Option<String> {
    r.get(i).cloned().flatten()
}

fn text(r: &[Option<String>], i: usize) -> String {
    cell(r, i).unwrap_or_default()
}

fn flag(r: &[Option<String>], i: usize) -> bool {
    text(r, i).trim() == "1"
}

fn non_empty(v: Option<String>) -> Option<String> {
    v.filter(|s| !s.trim().is_empty())
}

/// The table named `name` (added at the end when it isn't there yet).
fn table_mut<'a>(tables: &'a mut Vec<Table>, name: &str) -> &'a mut Table {
    match tables.iter().position(|t| t.name == name) {
        Some(i) => &mut tables[i],
        None => {
            tables.push(Table {
                name: name.to_string(),
                ..Default::default()
            });
            tables.last_mut().expect("just pushed")
        }
    }
}

/// Rows grouped by the first `n` cells (consecutive rows only: the queries order by them).
fn groups(rows: &[Row], n: usize) -> Vec<&[Row]> {
    let mut out: Vec<&[Row]> = Vec::new();
    let mut start = 0;
    for i in 1..=rows.len() {
        if i == rows.len()
            || rows[i][..n.min(rows[i].len())] != rows[start][..n.min(rows[start].len())]
        {
            if i > start {
                out.push(&rows[start..i]);
            }
            start = i;
        }
    }
    out
}

/// MySQL family: `RESTRICT` and `NO ACTION` mean the same (MariaDB reports an unspecified rule as RESTRICT).
fn rule(d: Dialect, raw: Option<&str>) -> String {
    let r = catalog::fk_rule(raw);
    if d == Dialect::Mysql && r == "RESTRICT" {
        "NO ACTION".to_string()
    } else {
        r
    }
}

// ---------------------------------------------------------------------------
// PostgreSQL
// ---------------------------------------------------------------------------

/// `nextval('seq'::regclass)` (qualified or not) of the column's own sequence → a serial column.
fn pg_serial(type_name: &str, default: Option<&str>, owned: Option<&str>) -> Option<&'static str> {
    let seq = owned?;
    let inner = default?
        .strip_prefix("nextval('")?
        .strip_suffix("'::regclass)")?
        .replace('"', "");
    let last = inner.rsplit('.').next().unwrap_or("");
    if last != seq.replace('"', "") {
        return None;
    }
    match type_name {
        "integer" => Some("serial"),
        "bigint" => Some("bigserial"),
        "smallint" => Some("smallserial"),
        _ => None,
    }
}

/// [table, column, type, nullable, default, identity, generated, collation, owned sequence, partition key]
pub fn pg_tables(rows: &[Row]) -> Vec<Table> {
    let mut out: Vec<Table> = Vec::new();
    for r in rows {
        let t = table_mut(&mut out, &text(r, 0));
        if let Some(pk) = non_empty(cell(r, 9)) {
            let opt = format!("PARTITION BY {}", pk);
            if !t.options.contains(&opt) {
                t.options.push(opt);
            }
        }
        let Some(name) = cell(r, 1) else { continue };
        let mut type_name = text(r, 2);
        let mut default = cell(r, 4);
        let identity = match text(r, 5).as_str() {
            "a" => Some("ALWAYS".to_string()),
            "d" => Some("BY DEFAULT".to_string()),
            _ => None,
        };
        let mut generated = None;
        if text(r, 6) == "s" {
            generated = default.take();
        }
        if identity.is_none() && generated.is_none() {
            if let Some(s) = pg_serial(&type_name, default.as_deref(), cell(r, 8).as_deref()) {
                type_name = s.to_string();
                default = None;
            }
        }
        t.columns.push(Column {
            name,
            type_name,
            nullable: flag(r, 3),
            default,
            generated_stored: generated.is_some(),
            identity,
            generated,
            collation: cell(r, 7),
            ..Default::default()
        });
    }
    out
}

/// [table, name, type p/u/c/f, check text, ref schema, ref table, on delete, on update, deferrable, column,
/// ref column] — merged into `tables`.
pub fn pg_constraints(tables: &mut Vec<Table>, rows: &[Row]) {
    for g in groups(rows, 3) {
        let r = &g[0];
        let t = table_mut(tables, &text(r, 0));
        let name = text(r, 1);
        let cols: Vec<String> = g.iter().filter_map(|x| cell(x, 9)).collect();
        match text(r, 2).as_str() {
            "p" | "u" => {
                let k = Key {
                    name,
                    suffixes: vec![String::new(); cols.len()],
                    columns: cols,
                    ..Default::default()
                };
                if text(r, 2) == "p" {
                    t.primary_key = Some(k);
                } else {
                    t.uniques.push(k);
                }
            }
            "c" => t.checks.push(Check {
                name,
                expression: text(r, 3),
                auto_name: false,
            }),
            _ => t.foreign_keys.push(ForeignKey {
                name,
                columns: cols,
                ref_schema: text(r, 4),
                ref_table: text(r, 5),
                ref_columns: g.iter().filter_map(|x| cell(x, 10)).collect(),
                on_delete: rule(Dialect::Postgres, cell(r, 6).as_deref()),
                on_update: rule(Dialect::Postgres, cell(r, 7).as_deref()),
                deferrable: text(r, 8),
                auto_name: false,
            }),
        }
    }
}

/// [table, index, unique, definition, column]
pub fn pg_indexes(tables: &mut Vec<Table>, rows: &[Row]) {
    for g in groups(rows, 2) {
        let r = &g[0];
        let t = table_mut(tables, &text(r, 0));
        t.indexes.push(Index {
            name: text(r, 1),
            unique: flag(r, 2),
            definition: text(r, 3),
            columns: g
                .iter()
                .map(|x| cell(x, 4).unwrap_or_else(|| "(expression)".to_string()))
                .collect(),
            ..Default::default()
        });
    }
}

/// Views [name, relkind, definition], their columns [view, column, type] and what they read [view, schema,
/// relation, column].
pub fn pg_views(defs: &[Row], cols: &[Row], deps: &[Row]) -> Vec<View> {
    defs.iter()
        .map(|r| {
            let name = text(r, 0);
            View {
                materialized: text(r, 1) == "m",
                definition: text(r, 2),
                columns: cols
                    .iter()
                    .filter(|c| text(c, 0) == name)
                    .map(|c| format!("{} {}", text(c, 1), text(c, 2)))
                    .collect(),
                depends_on: dependencies(&name, deps),
                options: Vec::new(),
                name,
            }
        })
        .collect()
}

fn dependencies(view: &str, deps: &[Row]) -> Vec<Dependency> {
    deps.iter()
        .filter(|d| text(d, 0) == view)
        .map(|d| Dependency {
            schema: text(d, 1),
            name: text(d, 2),
            column: cell(d, 3),
        })
        .collect()
}

/// [name, signature, kind, definition, result]
pub fn pg_routines(rows: &[Row]) -> Vec<Routine> {
    rows.iter()
        .map(|r| Routine {
            name: text(r, 0),
            signature: text(r, 1),
            kind: text(r, 2),
            definition: text(r, 3),
            result: text(r, 4),
        })
        .collect()
}

/// [name, type, start, increment, min, max, cache, cycle] (PostgreSQL and SQL Server)
pub fn sequences(rows: &[Row]) -> Vec<Sequence> {
    rows.iter()
        .map(|r| Sequence {
            name: text(r, 0),
            data_type: text(r, 1),
            start: text(r, 2),
            increment: text(r, 3),
            min: text(r, 4),
            max: text(r, 5),
            cache: text(r, 6),
            cycle: flag(r, 7),
        })
        .collect()
}

/// [name, table, definition] (PostgreSQL and SQL Server)
pub fn triggers(rows: &[Row]) -> Vec<Trigger> {
    rows.iter()
        .map(|r| Trigger {
            name: text(r, 0),
            table: text(r, 1),
            definition: text(r, 2),
        })
        .collect()
}

// ---------------------------------------------------------------------------
// MySQL / MariaDB
// ---------------------------------------------------------------------------

const MYSQL_INTS: &[&str] = &["tinyint", "smallint", "mediumint", "int", "bigint"];
const MYSQL_NUMERIC: &[&str] = &[
    "tinyint",
    "smallint",
    "mediumint",
    "int",
    "bigint",
    "decimal",
    "numeric",
    "float",
    "double",
    "real",
    "bit",
    "year",
];

/// Integer display widths dropped (`int(11)` → `int`; MySQL 8.0.19+ doesn't show them, MariaDB does),
/// except `tinyint(1)` (booleans).
fn mysql_type(column_type: &str, data_type: &str) -> String {
    let dt = data_type.to_ascii_lowercase();
    if MYSQL_INTS.contains(&dt.as_str()) {
        if let (Some(open), Some(close)) = (column_type.find('('), column_type.find(')')) {
            if close > open && !column_type.starts_with("tinyint(1)") {
                return format!("{}{}", &column_type[..open], &column_type[close + 1..]);
            }
        }
    }
    column_type.to_string()
}

/// The column default as SQL text. MariaDB reports SQL already (`'x'`, `NULL`, `current_timestamp()`); MySQL
/// reports a literal's value (quoted here unless numeric) and flags expressions with DEFAULT_GENERATED.
fn mysql_default(
    raw: Option<String>,
    extra: &str,
    data_type: &str,
    mariadb: bool,
) -> Option<String> {
    let v = raw?;
    if mariadb {
        return if v == "NULL" { None } else { Some(v) };
    }
    if extra.contains("default_generated") {
        let up = v.to_ascii_uppercase();
        if up.starts_with("CURRENT_TIMESTAMP")
            || up.starts_with("NOW(")
            || up.starts_with("LOCALTIME")
        {
            return Some(v);
        }
        return Some(format!("({})", v));
    }
    let dt = data_type.to_ascii_lowercase();
    if MYSQL_NUMERIC.contains(&dt.as_str()) {
        Some(v)
    } else {
        Some(format!("'{}'", v.replace('\\', "\\\\").replace('\'', "''")))
    }
}

/// [table, column, column type, nullable, default, extra, generation expression, collation, comment,
/// engine, table collation, data type]
pub fn mysql_tables(rows: &[Row], mariadb: bool) -> Vec<Table> {
    let mut out: Vec<Table> = Vec::new();
    for r in rows {
        let t = table_mut(&mut out, &text(r, 0));
        if t.options.is_empty() {
            if let Some(e) = non_empty(cell(r, 9)) {
                t.options.push(format!("ENGINE={}", e));
            }
            if let Some(c) = non_empty(cell(r, 10)) {
                t.options.push(format!("COLLATE={}", c));
            }
        }
        let Some(name) = cell(r, 1) else { continue };
        let extra = text(r, 5).to_ascii_lowercase();
        let data_type = text(r, 11);
        let generated = if extra.contains("generated") && !extra.contains("default_generated") {
            non_empty(cell(r, 6))
        } else {
            None
        };
        let on_update = extra
            .find("on update ")
            .map(|p| text(r, 5)[p + 10..].trim().to_string());
        let table_coll = cell(r, 10);
        t.columns.push(Column {
            name,
            type_name: mysql_type(&text(r, 2), &data_type),
            nullable: flag(r, 3),
            default: if generated.is_some() {
                None
            } else {
                mysql_default(cell(r, 4), &extra, &data_type, mariadb)
            },
            identity: extra
                .contains("auto_increment")
                .then(|| "AUTO_INCREMENT".to_string()),
            generated_stored: extra.contains("stored") || extra.contains("persistent"),
            generated,
            collation: cell(r, 7).filter(|c| Some(c) != table_coll.as_ref()),
            comment: non_empty(cell(r, 8)),
            on_update,
            ..Default::default()
        });
    }
    out
}

/// Index rows [table, index, column, sub part, collation A/D, index type] → (name, columns, suffixes, type).
/// (table, index, columns, suffixes, index type)
type IndexGroup = (String, String, Vec<String>, Vec<String>, String);

fn mysql_index_groups(rows: &[Row]) -> Vec<IndexGroup> {
    groups(rows, 2)
        .into_iter()
        .map(|g| {
            let cols = g
                .iter()
                .map(|x| cell(x, 2).unwrap_or_else(|| "(expression)".to_string()))
                .collect();
            let suffixes = g
                .iter()
                .map(|x| {
                    let mut s = cell(x, 3).map(|p| format!("({})", p)).unwrap_or_default();
                    if text(x, 4) == "D" {
                        s.push_str(" DESC");
                    }
                    s
                })
                .collect();
            (
                text(&g[0], 0),
                text(&g[0], 1),
                cols,
                suffixes,
                text(&g[0], 5),
            )
        })
        .collect()
}

/// Unique index rows (primary key + unique keys), foreign key rows [table, name, ref schema, ref table, on
/// delete, on update, column, ref column] and check rows [table, name, clause].
pub fn mysql_constraints(tables: &mut Vec<Table>, keys: &[Row], fks: &[Row], checks: &[Row]) {
    for (table, name, columns, suffixes, _) in mysql_index_groups(keys) {
        let t = table_mut(tables, &table);
        let k = Key {
            name: name.clone(),
            columns,
            suffixes,
            ..Default::default()
        };
        if name == "PRIMARY" {
            t.primary_key = Some(k);
        } else {
            t.uniques.push(k);
        }
    }
    for g in groups(fks, 2) {
        let r = &g[0];
        let t = table_mut(tables, &text(r, 0));
        t.foreign_keys.push(ForeignKey {
            name: text(r, 1),
            ref_schema: text(r, 2),
            ref_table: text(r, 3),
            on_delete: rule(Dialect::Mysql, cell(r, 4).as_deref()),
            on_update: rule(Dialect::Mysql, cell(r, 5).as_deref()),
            columns: g.iter().map(|x| text(x, 6)).collect(),
            ref_columns: g.iter().map(|x| text(x, 7)).collect(),
            ..Default::default()
        });
    }
    for r in checks {
        table_mut(tables, &text(r, 0)).checks.push(Check {
            name: text(r, 1),
            expression: text(r, 2),
            auto_name: false,
        });
    }
}

/// Non-unique index rows.
pub fn mysql_indexes(tables: &mut Vec<Table>, rows: &[Row]) {
    for (table, name, columns, suffixes, kind) in mysql_index_groups(rows) {
        let k = kind.to_ascii_uppercase();
        table_mut(tables, &table).indexes.push(Index {
            name,
            unique: false,
            columns,
            suffixes,
            method: matches!(k.as_str(), "FULLTEXT" | "SPATIAL").then_some(k),
            ..Default::default()
        });
    }
}

/// [name, definition, check option, security type]
pub fn mysql_views(rows: &[Row]) -> Vec<View> {
    rows.iter()
        .map(|r| {
            let mut options = Vec::new();
            let check = text(r, 2).to_ascii_uppercase();
            if !check.is_empty() && check != "NONE" {
                options.push(format!("WITH {} CHECK OPTION", check));
            }
            View {
                name: text(r, 0),
                definition: text(r, 1),
                options,
                ..Default::default()
            }
        })
        .collect()
}

fn mysql_q(name: &str) -> String {
    format!("`{}`", name.replace('`', "``"))
}

/// [name, type, returns, body, deterministic, data access, security, parameter mode, name, type] → the
/// CREATE text (no DEFINER).
pub fn mysql_routines(rows: &[Row]) -> Vec<Routine> {
    groups(rows, 2)
        .into_iter()
        .map(|g| {
            let r = &g[0];
            let kind = text(r, 1);
            let function = kind == "function";
            let params: Vec<(String, String)> = g
                .iter()
                .filter_map(|x| {
                    let name = cell(x, 8)?;
                    let mode = if function {
                        String::new()
                    } else {
                        format!("{} ", text(x, 7))
                    };
                    Some((
                        format!("{}{} {}", mode, mysql_q(&name), text(x, 9)),
                        text(x, 9),
                    ))
                })
                .collect();
            let mut head = format!(
                "CREATE {} {}({})",
                kind.to_ascii_uppercase(),
                mysql_q(&text(r, 0)),
                params
                    .iter()
                    .map(|p| p.0.clone())
                    .collect::<Vec<_>>()
                    .join(", ")
            );
            if function {
                head.push_str(&format!(" RETURNS {}", text(r, 2)));
            }
            let mut lines = vec![head];
            if text(r, 4) == "YES" {
                lines.push("DETERMINISTIC".to_string());
            }
            let access = text(r, 5);
            if !access.is_empty() && access != "CONTAINS SQL" {
                lines.push(access);
            }
            if text(r, 6) == "INVOKER" {
                lines.push("SQL SECURITY INVOKER".to_string());
            }
            lines.push(text(r, 3));
            Routine {
                name: text(r, 0),
                signature: format!(
                    "({})",
                    params
                        .iter()
                        .map(|p| p.1.clone())
                        .collect::<Vec<_>>()
                        .join(", ")
                ),
                kind,
                definition: lines.join("\n"),
                result: if function { text(r, 2) } else { String::new() },
            }
        })
        .collect()
}

/// [name, table, timing, event, statement]
pub fn mysql_triggers(rows: &[Row]) -> Vec<Trigger> {
    rows.iter()
        .map(|r| Trigger {
            name: text(r, 0),
            table: text(r, 1),
            definition: format!(
                "CREATE TRIGGER {} {} {} ON {} FOR EACH ROW\n{}",
                mysql_q(&text(r, 0)),
                text(r, 2),
                text(r, 3),
                mysql_q(&text(r, 1)),
                text(r, 4)
            ),
        })
        .collect()
}

// ---------------------------------------------------------------------------
// SQL Server
// ---------------------------------------------------------------------------

fn num(r: &[Option<String>], i: usize) -> i64 {
    text(r, i).trim().parse().unwrap_or(0)
}

/// [table, column, type, max length, precision, scale, nullable, default, default name, default system-named,
/// identity "seed,increment", computed, persisted, collation, user type schema]
pub fn mssql_tables(rows: &[Row]) -> Vec<Table> {
    let mut out: Vec<Table> = Vec::new();
    for r in rows {
        let t = table_mut(&mut out, &text(r, 0));
        let Some(name) = cell(r, 1) else { continue };
        let ty = text(r, 2);
        let type_name = match cell(r, 14) {
            Some(s) => format!("[{}].[{}]", s.replace(']', "]]"), ty.replace(']', "]]")),
            None => crate::ddlgen::ms_type(&ty, num(r, 3), num(r, 4), num(r, 5)),
        };
        let generated = cell(r, 11);
        t.columns.push(Column {
            name,
            type_name,
            nullable: flag(r, 6),
            default: cell(r, 7),
            default_name: cell(r, 8),
            default_auto_name: flag(r, 9),
            identity: cell(r, 10),
            generated_stored: generated.is_some() && flag(r, 12),
            generated,
            collation: cell(r, 13),
            ..Default::default()
        });
    }
    out
}

/// Key rows [table, name, PK/UQ, system-named, type desc, column, descending], foreign key rows [table, name,
/// ref schema, ref table, on delete, on update, column, ref column, system-named], check rows [table, name,
/// definition, system-named].
pub fn mssql_constraints(tables: &mut Vec<Table>, keys: &[Row], fks: &[Row], checks: &[Row]) {
    for g in groups(keys, 3) {
        let r = &g[0];
        let t = table_mut(tables, &text(r, 0));
        let k = Key {
            name: text(r, 1),
            columns: g.iter().map(|x| text(x, 5)).collect(),
            suffixes: g
                .iter()
                .map(|x| if flag(x, 6) { " DESC" } else { " ASC" }.to_string())
                .collect(),
            auto_name: flag(r, 3),
            clustering: non_empty(cell(r, 4)),
        };
        if text(r, 2).trim() == "PK" {
            t.primary_key = Some(k);
        } else {
            t.uniques.push(k);
        }
    }
    for g in groups(fks, 2) {
        let r = &g[0];
        let t = table_mut(tables, &text(r, 0));
        t.foreign_keys.push(ForeignKey {
            name: text(r, 1),
            ref_schema: text(r, 2),
            ref_table: text(r, 3),
            on_delete: rule(Dialect::Mssql, cell(r, 4).as_deref()),
            on_update: rule(Dialect::Mssql, cell(r, 5).as_deref()),
            columns: g.iter().map(|x| text(x, 6)).collect(),
            ref_columns: g.iter().map(|x| text(x, 7)).collect(),
            auto_name: flag(r, 8),
            ..Default::default()
        });
    }
    for r in checks {
        table_mut(tables, &text(r, 0)).checks.push(Check {
            name: text(r, 1),
            expression: text(r, 2),
            auto_name: flag(r, 3),
        });
    }
}

/// [table, index, unique, type desc, filter, column, descending, included]
pub fn mssql_indexes(tables: &mut Vec<Table>, rows: &[Row]) {
    for g in groups(rows, 2) {
        let r = &g[0];
        let keys: Vec<&Row> = g.iter().filter(|x| !flag(x, 7)).collect();
        table_mut(tables, &text(r, 0)).indexes.push(Index {
            name: text(r, 1),
            unique: flag(r, 2),
            method: non_empty(cell(r, 3)),
            filter: cell(r, 4),
            columns: keys.iter().map(|x| text(x, 5)).collect(),
            suffixes: keys
                .iter()
                .map(|x| if flag(x, 6) { " DESC" } else { " ASC" }.to_string())
                .collect(),
            include: g
                .iter()
                .filter(|x| flag(x, 7))
                .map(|x| text(x, 5))
                .collect(),
            definition: String::new(),
        });
    }
}

/// Views [name, definition] and what they read [view, schema, name, column].
pub fn mssql_views(defs: &[Row], deps: &[Row]) -> Vec<View> {
    defs.iter()
        .map(|r| View {
            name: text(r, 0),
            definition: text(r, 1),
            depends_on: dependencies(&text(r, 0), deps),
            ..Default::default()
        })
        .collect()
}

/// [name, kind, definition]
pub fn mssql_routines(rows: &[Row]) -> Vec<Routine> {
    rows.iter()
        .map(|r| Routine {
            name: text(r, 0),
            kind: text(r, 1),
            signature: String::new(),
            definition: text(r, 2),
            result: String::new(),
        })
        .collect()
}

// ---------------------------------------------------------------------------
// SQLite
// ---------------------------------------------------------------------------

/// `sqlite_master` rows [type, name, table, sql] plus the columns [table, column, type, notnull, default, pk,
/// hidden] (None when tables weren't asked for): tables with their items, indexes, views and triggers.
pub fn sqlite_snapshot(
    snap: &mut SchemaSnapshot,
    master: &[Row],
    cols: Option<&[Row]>,
    parts: &[&str],
) {
    let want = |p: &str| parts.contains(&p);
    for r in master {
        let kind = text(r, 0);
        let name = text(r, 1);
        let sql = text(r, 3);
        match kind.as_str() {
            "table" if want(PART_TABLES) || want(PART_CONSTRAINTS) || want(PART_INDEXES) => {
                let parsed = sqlite_parse_table(&sql);
                let t = table_mut(&mut snap.tables, &name);
                t.sql = Some(sql.clone());
                if let Some(p) = parsed {
                    if !p.options.is_empty() {
                        t.options = vec![p.options.clone()];
                    }
                    let mut defs = Vec::new();
                    for item in p.items {
                        if is_table_constraint(&item) {
                            if want(PART_CONSTRAINTS) {
                                t.items.push(item);
                            }
                        } else {
                            defs.push(sqlite_column_item(&item));
                        }
                    }
                    if let Some(rows) = cols {
                        for c in rows.iter().filter(|c| text(c, 0) == name) {
                            let hidden = num(c, 6);
                            if hidden == 1 {
                                continue;
                            }
                            let cname = text(c, 1);
                            let def = defs
                                .iter()
                                .find(|(n, _)| n.eq_ignore_ascii_case(&cname))
                                .map(|(_, d)| d.clone());
                            t.columns.push(Column {
                                type_name: text(c, 2),
                                nullable: !flag(c, 3),
                                default: cell(c, 4),
                                generated: (hidden >= 2).then(String::new),
                                definition: def,
                                name: cname,
                                ..Default::default()
                            });
                        }
                    }
                }
            }
            "index" if want(PART_INDEXES) => {
                let up = sql.trim_start().to_ascii_uppercase();
                table_mut(&mut snap.tables, &text(r, 2))
                    .indexes
                    .push(Index {
                        name,
                        unique: up.starts_with("CREATE UNIQUE"),
                        definition: sql,
                        ..Default::default()
                    });
            }
            "view" if want(PART_VIEWS) => snap.views.push(View {
                name,
                definition: sql,
                ..Default::default()
            }),
            "trigger" if want(PART_TRIGGERS) => snap.triggers.push(Trigger {
                name,
                table: text(r, 2),
                definition: sql,
            }),
            _ => {}
        }
    }
}

// ---------------------------------------------------------------------------
// Assembling a part from its statements' rows
// ---------------------------------------------------------------------------

fn empty(rows: &[Vec<Row>], i: usize) -> &[Row] {
    rows.get(i).map(Vec::as_slice).unwrap_or(&[])
}

/// Merges one part's rows (one list per statement of `schema_sql::part_queries`) into the snapshot.
pub fn merge_part(snap: &mut SchemaSnapshot, part: &str, rows: &[Vec<Row>]) {
    let d = snap.dialect;
    let r0 = empty(rows, 0);
    match (d, part) {
        (Dialect::Sqlite, _) => {
            let cols = rows.get(1).map(Vec::as_slice);
            sqlite_snapshot(snap, r0, cols, &[part]);
        }
        (Dialect::Postgres, PART_TABLES) => snap.tables = pg_tables(r0),
        (Dialect::Postgres, PART_CONSTRAINTS) => pg_constraints(&mut snap.tables, r0),
        (Dialect::Postgres, PART_INDEXES) => pg_indexes(&mut snap.tables, r0),
        (Dialect::Postgres, PART_VIEWS) => {
            snap.views = pg_views(r0, empty(rows, 1), empty(rows, 2))
        }
        (Dialect::Postgres, PART_ROUTINES) => snap.routines = pg_routines(r0),
        (Dialect::Mysql, PART_TABLES) => snap.tables = mysql_tables(r0, snap.mariadb),
        (Dialect::Mysql, PART_CONSTRAINTS) => {
            mysql_constraints(&mut snap.tables, r0, empty(rows, 1), empty(rows, 2))
        }
        (Dialect::Mysql, PART_INDEXES) => mysql_indexes(&mut snap.tables, r0),
        (Dialect::Mysql, PART_VIEWS) => snap.views = mysql_views(r0),
        (Dialect::Mysql, PART_ROUTINES) => snap.routines = mysql_routines(r0),
        (Dialect::Mysql, PART_TRIGGERS) => snap.triggers = mysql_triggers(r0),
        (Dialect::Mssql, PART_TABLES) => snap.tables = mssql_tables(r0),
        (Dialect::Mssql, PART_CONSTRAINTS) => {
            mssql_constraints(&mut snap.tables, r0, empty(rows, 1), empty(rows, 2))
        }
        (Dialect::Mssql, PART_INDEXES) => mssql_indexes(&mut snap.tables, r0),
        (Dialect::Mssql, PART_VIEWS) => snap.views = mssql_views(r0, empty(rows, 1)),
        (Dialect::Mssql, PART_ROUTINES) => snap.routines = mssql_routines(r0),
        (_, PART_SEQUENCES) => snap.sequences = sequences(r0),
        (_, PART_TRIGGERS) => snap.triggers = triggers(r0),
        _ => {}
    }
}

/// Parts in the order they are read (tables first: the other parts attach to them).
pub fn ordered_parts(parts: Option<Vec<String>>) -> Vec<String> {
    ALL_PARTS
        .iter()
        .filter(|p| parts.as_ref().is_none_or(|l| l.iter().any(|x| x == *p)))
        .map(|p| p.to_string())
        .collect()
}

pub fn dialect_of(driver: Driver) -> Option<Dialect> {
    match driver {
        Driver::Postgres => Some(Dialect::Postgres),
        Driver::Mysql => Some(Dialect::Mysql),
        Driver::Mssql => Some(Dialect::Mssql),
        Driver::Sqlite => Some(Dialect::Sqlite),
        Driver::Redis | Driver::Kafka => None,
    }
}

/// "Not in <engine>" for parts an engine doesn't have.
pub fn unsupported_part(d: Dialect, part: &str) -> Option<&'static str> {
    match (d, part) {
        (Dialect::Sqlite, PART_ROUTINES) => Some("SQLite has no stored functions or procedures"),
        (Dialect::Sqlite, PART_SEQUENCES) => Some("SQLite has no sequences"),
        (Dialect::Mysql, PART_SEQUENCES) => Some("MySQL has no sequences"),
        _ => None,
    }
}

// ---------------------------------------------------------------------------
// I/O glue
// ---------------------------------------------------------------------------

async fn rows(session: &Arc<Session>, sql: String) -> AppResult<Vec<Row>> {
    let r = session.execute(sql, MAX_ROWS).await?;
    if r.truncated {
        return Err(AppError::new(format!(
            "The catalog has more than {} rows for this part",
            MAX_ROWS
        )));
    }
    Ok(r.rows
        .iter()
        .map(|row| row.iter().map(db::value_to_opt_string).collect())
        .collect())
}

async fn server_info(session: &Arc<Session>, d: Dialect) -> AppResult<(ServerInfo, String)> {
    let q = match d {
        Dialect::Postgres => schema_sql::PG_VERSION,
        Dialect::Mysql => schema_sql::MYSQL_VERSION,
        Dialect::Mssql => schema_sql::MSSQL_VERSION,
        Dialect::Sqlite => return Ok((ServerInfo::default(), String::new())),
    };
    let r = rows(session, q.to_string()).await?;
    let v = r.first().map(|x| text(x, 0)).unwrap_or_default();
    Ok((
        ServerInfo {
            pg_version: v.trim().parse().unwrap_or(0),
            mariadb: v.to_ascii_lowercase().contains("mariadb"),
        },
        v,
    ))
}

/// Reads the asked parts (None = all) of `schema` on the session. The call fails only for an unknown session
/// or a non-SQL source; a part that can't be read is in `errors`.
pub async fn schema_snapshot(
    state: &AppState,
    session_id: String,
    schema: String,
    parts: Option<Vec<String>>,
) -> AppResult<SchemaSnapshot> {
    let session = state.sessions.get(&session_id)?;
    let d = dialect_of(session.config.driver).ok_or_else(|| {
        AppError::new(
            "Schema compare works with PostgreSQL, MySQL, SQLite and SQL Server data sources.",
        )
    })?;
    let (info, version) = server_info(&session, d).await?;
    let mut snap = SchemaSnapshot {
        dialect: d,
        mariadb: info.mariadb,
        version,
        schema: schema.clone(),
        ..Default::default()
    };
    for part in ordered_parts(parts) {
        if unsupported_part(d, &part).is_some() {
            continue;
        }
        let queries = schema_sql::part_queries(d, &part, &schema, info);
        if queries.is_empty() {
            snap.errors.push(PartError {
                part: part.clone(),
                message: "Needs PostgreSQL 10 or later".to_string(),
            });
            continue;
        }
        let mut got = Vec::new();
        let mut failed = None;
        for q in queries {
            match rows(&session, q).await {
                Ok(r) => got.push(r),
                Err(e) => {
                    failed = Some(e.message);
                    break;
                }
            }
        }
        match failed {
            Some(message) => snap.errors.push(PartError {
                part: part.clone(),
                message,
            }),
            None => {
                merge_part(&mut snap, &part, &got);
                snap.parts.push(part);
            }
        }
    }
    Ok(snap)
}

#[cfg(test)]
#[path = "schema_snapshot_tests.rs"]
mod tests;
