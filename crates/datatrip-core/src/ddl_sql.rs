//! Show DDL / table designer catalog queries (v0.16), the pure part: every statement `ddl` runs on a
//! session, built from object names (as string literals) and numeric object ids. Names never become SQL
//! text other than through [`lit`] / quoted identifiers; ids are numbers by type. See docs/sql-safety.md.

use crate::model::Driver;

/// A string literal for catalog lookups: quotes doubled; MySQL also escapes backslashes; SQL Server
/// `N'…'`; PostgreSQL `E'…'` with doubled backslashes when the text has one (so the value is the same
/// whatever `standard_conforming_strings` says).
pub fn lit(d: Driver, s: &str) -> String {
    match d {
        Driver::Mysql => format!("'{}'", s.replace('\\', "\\\\").replace('\'', "''")),
        Driver::Mssql => format!("N'{}'", s.replace('\'', "''")),
        Driver::Postgres if s.contains('\\') => {
            format!("E'{}'", s.replace('\\', "\\\\").replace('\'', "''"))
        }
        _ => format!("'{}'", s.replace('\'', "''")),
    }
}

/// A PostgreSQL oid as the catalog returns it (`c.oid::text`).
pub fn parse_oid(s: &str) -> Option<u32> {
    let t = s.trim();
    if t.is_empty() || !t.chars().all(|c| c.is_ascii_digit()) {
        return None;
    }
    t.parse::<u32>().ok()
}

/// A SQL Server object id as the catalog returns it (may be negative for system objects).
pub fn parse_object_id(s: &str) -> Option<i64> {
    let t = s.trim();
    let digits = t.strip_prefix('-').unwrap_or(t);
    if digits.is_empty() || !digits.chars().all(|c| c.is_ascii_digit()) {
        return None;
    }
    t.parse::<i64>().ok()
}

// ---------------------------------------------------------------------------
// PostgreSQL
// ---------------------------------------------------------------------------

pub fn pg_index_def(schema: &str, name: &str) -> String {
    let d = Driver::Postgres;
    format!(
        "SELECT pg_get_indexdef(c.oid) FROM pg_catalog.pg_class c \
         JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace \
         WHERE n.nspname = {} AND c.relname = {} AND c.relkind IN ('i', 'I')",
        lit(d, schema),
        lit(d, name)
    )
}

/// oid, relkind, comment and persistence of a relation.
pub fn pg_object_head(schema: &str, name: &str) -> String {
    let d = Driver::Postgres;
    format!(
        "SELECT c.oid::text, c.relkind::text, obj_description(c.oid, 'pg_class'), c.relpersistence::text \
         FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace \
         WHERE n.nspname = {} AND c.relname = {}",
        lit(d, schema),
        lit(d, name)
    )
}

pub fn pg_view_def(oid: u32) -> String {
    format!("SELECT pg_get_viewdef({}::oid, true)", oid)
}

/// Column rows of a table; identity (PostgreSQL 10+) and generated (12+) columns by server version.
pub fn pg_table_columns(oid: u32, server_version_num: i64) -> String {
    let identity = if server_version_num >= 100_000 {
        "a.attidentity::text"
    } else {
        "''"
    };
    let generated = if server_version_num >= 120_000 {
        "a.attgenerated::text"
    } else {
        "''"
    };
    format!(
        "SELECT a.attname, format_type(a.atttypid, a.atttypmod), \
                CASE WHEN a.attnotnull THEN '1' ELSE '0' END, \
                pg_get_expr(d.adbin, d.adrelid), {}, {}, \
                CASE WHEN a.attcollation <> 0 AND a.attcollation <> t.typcollation \
                     THEN (SELECT co.collname FROM pg_catalog.pg_collation co WHERE co.oid = a.attcollation) END, \
                col_description(a.attrelid, a.attnum) \
         FROM pg_catalog.pg_attribute a \
         JOIN pg_catalog.pg_type t ON t.oid = a.atttypid \
         LEFT JOIN pg_catalog.pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum \
         WHERE a.attrelid = {}::oid AND a.attnum > 0 AND NOT a.attisdropped \
         ORDER BY a.attnum",
        identity, generated, oid
    )
}

pub fn pg_table_constraints(oid: u32) -> String {
    format!(
        "SELECT conname, pg_get_constraintdef(oid, true) FROM pg_catalog.pg_constraint \
         WHERE conrelid = {}::oid AND contype IN ('p', 'u', 'c', 'f', 'x') \
         ORDER BY CASE contype WHEN 'p' THEN 0 WHEN 'u' THEN 1 WHEN 'c' THEN 2 WHEN 'x' THEN 3 ELSE 4 END, conname",
        oid
    )
}

pub fn pg_partition_key(oid: u32) -> String {
    format!("SELECT pg_get_partkeydef({}::oid)", oid)
}

/// Indexes of a relation that don't back a constraint.
pub fn pg_table_indexes(oid: u32) -> String {
    format!(
        "SELECT pg_get_indexdef(i.indexrelid) FROM pg_catalog.pg_index i \
         JOIN pg_catalog.pg_class ic ON ic.oid = i.indexrelid \
         WHERE i.indrelid = {}::oid AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_constraint c \
           WHERE c.conindid = i.indexrelid AND c.conrelid = i.indrelid AND c.contype IN ('p', 'u', 'x')) \
         ORDER BY ic.relname",
        oid
    )
}

pub fn pg_sequence(oid: u32) -> String {
    format!(
        "SELECT format_type(s.seqtypid, NULL), s.seqstart::text, s.seqincrement::text, s.seqmin::text, \
                s.seqmax::text, s.seqcache::text, CASE WHEN s.seqcycle THEN '1' ELSE '0' END \
         FROM pg_catalog.pg_sequence s WHERE s.seqrelid = {}::oid",
        oid
    )
}

pub fn pg_sequence_owner(oid: u32) -> String {
    format!(
        "SELECT tn.nspname, t.relname, a.attname FROM pg_catalog.pg_depend d \
         JOIN pg_catalog.pg_class t ON t.oid = d.refobjid \
         JOIN pg_catalog.pg_namespace tn ON tn.oid = t.relnamespace \
         JOIN pg_catalog.pg_attribute a ON a.attrelid = d.refobjid AND a.attnum = d.refobjsubid \
         WHERE d.classid = 'pg_catalog.pg_class'::regclass AND d.objid = {}::oid AND d.deptype IN ('a', 'i') LIMIT 1",
        oid
    )
}

/// Overloads of a routine: oid, identity arguments, comment.
pub fn pg_routines(schema: &str, name: &str) -> String {
    let d = Driver::Postgres;
    format!(
        "SELECT p.oid::text, pg_get_function_identity_arguments(p.oid), obj_description(p.oid, 'pg_proc') \
         FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace \
         WHERE n.nspname = {} AND p.proname = {} ORDER BY p.oid",
        lit(d, schema),
        lit(d, name)
    )
}

pub fn pg_function_def(oid: u32) -> String {
    format!("SELECT pg_get_functiondef({}::oid)", oid)
}

/// `to_regclass('"schema"."table"')` argument of the table designer queries.
fn pg_regclass(schema: &str, table: &str) -> String {
    lit(
        Driver::Postgres,
        &format!(
            "{}.{}",
            crate::ddlgen::pg_ident(schema),
            crate::ddlgen::pg_ident(table)
        ),
    )
}

/// Table designer: column comments and identity flags.
pub fn pg_extras_columns(schema: &str, table: &str, server_version_num: i64) -> String {
    let ident = if server_version_num >= 100_000 {
        "a.attidentity::text"
    } else {
        "''"
    };
    format!(
        "SELECT a.attname, col_description(a.attrelid, a.attnum), {} FROM pg_catalog.pg_attribute a \
         WHERE a.attrelid = to_regclass({}) AND a.attnum > 0 AND NOT a.attisdropped",
        ident,
        pg_regclass(schema, table)
    )
}

/// Table designer: ON DELETE actions of the foreign keys.
pub fn pg_extras_fk_actions(schema: &str, table: &str) -> String {
    format!(
        "SELECT conname, confdeltype::text FROM pg_catalog.pg_constraint WHERE contype = 'f' AND conrelid = to_regclass({})",
        pg_regclass(schema, table)
    )
}

pub fn pg_extras_table_comment(schema: &str, table: &str) -> String {
    format!(
        "SELECT obj_description(to_regclass({}), 'pg_class')",
        pg_regclass(schema, table)
    )
}

// ---------------------------------------------------------------------------
// MySQL / MariaDB
// ---------------------------------------------------------------------------

pub fn my_ident(s: &str) -> String {
    format!("`{}`", s.replace('`', "``"))
}

/// `` `db`.`name` ``
pub fn mysql_qualified(db: &str, name: &str) -> String {
    format!("{}.{}", my_ident(db), my_ident(name))
}

/// `SHOW CREATE TABLE | VIEW | FUNCTION | PROCEDURE | SEQUENCE` of `db`.`name`.
pub fn mysql_show_create(kind: MysqlObject, db: &str, name: &str) -> String {
    let word = match kind {
        MysqlObject::Table => "TABLE",
        MysqlObject::View => "VIEW",
        MysqlObject::Function => "FUNCTION",
        MysqlObject::Procedure => "PROCEDURE",
        MysqlObject::Sequence => "SEQUENCE",
    };
    format!("SHOW CREATE {} {}", word, mysql_qualified(db, name))
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum MysqlObject {
    Table,
    View,
    Function,
    Procedure,
    Sequence,
}

/// Index columns in order; `with_expression`: the EXPRESSION column (MySQL 8.0.13+, not MariaDB).
pub fn mysql_index_columns(db: &str, table: &str, index: &str, with_expression: bool) -> String {
    let d = Driver::Mysql;
    format!(
        "SELECT CAST(NON_UNIQUE AS CHAR), COLUMN_NAME, INDEX_TYPE, CAST(SUB_PART AS CHAR){} \
         FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = {} AND TABLE_NAME = {} AND INDEX_NAME = {} ORDER BY SEQ_IN_INDEX",
        if with_expression { ", EXPRESSION" } else { "" },
        lit(d, db),
        lit(d, table),
        lit(d, index)
    )
}

pub fn mysql_extras_columns(db: &str, table: &str) -> String {
    let d = Driver::Mysql;
    format!(
        "SELECT COLUMN_NAME, COLUMN_COMMENT, EXTRA FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = {} AND TABLE_NAME = {}",
        lit(d, db),
        lit(d, table)
    )
}

pub fn mysql_extras_fk_rules(db: &str, table: &str) -> String {
    let d = Driver::Mysql;
    format!(
        "SELECT CONSTRAINT_NAME, DELETE_RULE FROM information_schema.REFERENTIAL_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = {} AND TABLE_NAME = {}",
        lit(d, db),
        lit(d, table)
    )
}

pub fn mysql_extras_table_comment(db: &str, table: &str) -> String {
    let d = Driver::Mysql;
    format!(
        "SELECT TABLE_COMMENT FROM information_schema.TABLES WHERE TABLE_SCHEMA = {} AND TABLE_NAME = {}",
        lit(d, db),
        lit(d, table)
    )
}

// ---------------------------------------------------------------------------
// SQLite
// ---------------------------------------------------------------------------

fn sqlite_master(schema: &str) -> String {
    format!(
        "{}.sqlite_master",
        crate::db::sqlgen::quote_ident(Driver::Sqlite, schema)
    )
}

pub fn sqlite_index_sql(schema: &str, name: &str) -> String {
    format!(
        "SELECT sql FROM {} WHERE type = 'index' AND name = {}",
        sqlite_master(schema),
        lit(Driver::Sqlite, name)
    )
}

pub fn sqlite_object_sql(schema: &str, name: &str) -> String {
    format!(
        "SELECT sql FROM {} WHERE type IN ('table', 'view') AND name = {}",
        sqlite_master(schema),
        lit(Driver::Sqlite, name)
    )
}

/// Indexes and triggers of a table (indexes first).
pub fn sqlite_table_extras_sql(schema: &str, table: &str) -> String {
    format!(
        "SELECT sql FROM {} WHERE type IN ('index', 'trigger') AND tbl_name = {} AND sql IS NOT NULL \
         ORDER BY CASE type WHEN 'index' THEN 0 ELSE 1 END, name",
        sqlite_master(schema),
        lit(Driver::Sqlite, table)
    )
}

/// Table designer: the CREATE TABLE statement.
pub fn sqlite_create_table_sql(schema: &str, table: &str) -> String {
    format!(
        "SELECT sql FROM {} WHERE type = 'table' AND name = {}",
        sqlite_master(schema),
        lit(Driver::Sqlite, table)
    )
}

// ---------------------------------------------------------------------------
// SQL Server
// ---------------------------------------------------------------------------

/// object_id and type of `schema.name`.
pub fn ms_object(schema: &str, name: &str) -> String {
    let d = Driver::Mssql;
    format!(
        "SELECT CAST(o.object_id AS nvarchar(20)), RTRIM(o.type) FROM sys.objects o \
         JOIN sys.schemas s ON s.schema_id = o.schema_id WHERE s.name = {} AND o.name = {}",
        lit(d, schema),
        lit(d, name)
    )
}

/// Index rows of a table: one index (`only`) or all; `constraints`: also PRIMARY KEY / UNIQUE ones.
pub fn ms_index_list(id: i64, only: Option<&str>, constraints: bool) -> String {
    let filter = match only {
        Some(n) => format!(" AND i.name = {}", lit(Driver::Mssql, n)),
        None => String::new(),
    };
    let cons = if constraints {
        ""
    } else {
        " AND i.is_primary_key = 0 AND i.is_unique_constraint = 0"
    };
    format!(
        "SELECT i.name, CASE WHEN i.is_unique = 1 THEN '1' ELSE '0' END, i.type_desc, \
                CASE WHEN i.is_primary_key = 1 THEN '1' ELSE '0' END, CASE WHEN i.is_unique_constraint = 1 THEN '1' ELSE '0' END, \
                CASE WHEN ic.is_included_column = 1 THEN '1' ELSE '0' END, c.name, \
                CASE WHEN ic.is_descending_key = 1 THEN '1' ELSE '0' END, i.filter_definition \
         FROM sys.indexes i \
         JOIN sys.index_columns ic ON ic.object_id = i.object_id AND ic.index_id = i.index_id \
         JOIN sys.columns c ON c.object_id = ic.object_id AND c.column_id = ic.column_id \
         WHERE i.object_id = {} AND i.type > 0{}{} \
         ORDER BY i.name, ic.is_included_column, ic.key_ordinal, ic.index_column_id",
        id, cons, filter
    )
}

pub fn ms_sequence(id: i64) -> String {
    format!(
        "SELECT TYPE_NAME(user_type_id), CAST(start_value AS nvarchar(40)), CAST(increment AS nvarchar(40)), \
                CAST(minimum_value AS nvarchar(40)), CAST(maximum_value AS nvarchar(40)), \
                CASE WHEN is_cycling = 1 THEN '1' ELSE '0' END, CASE WHEN is_cached = 1 THEN '1' ELSE '0' END, \
                CAST(cache_size AS nvarchar(20)) \
         FROM sys.sequences WHERE object_id = {}",
        id
    )
}

pub fn ms_definition(id: i64) -> String {
    format!("SELECT OBJECT_DEFINITION({})", id)
}

/// MS_Description extended properties of an object (minor_id 0) and its columns.
pub fn ms_comments(id: i64) -> String {
    format!(
        "SELECT CAST(ep.minor_id AS nvarchar(20)), CAST(ep.value AS nvarchar(max)) FROM sys.extended_properties ep \
         WHERE ep.class = 1 AND ep.major_id = {} AND ep.name = N'MS_Description'",
        id
    )
}

pub fn ms_table_columns(id: i64) -> String {
    format!(
        "SELECT c.name, TYPE_NAME(c.user_type_id), CAST(c.max_length AS nvarchar(20)), CAST(c.precision AS nvarchar(20)), \
                CAST(c.scale AS nvarchar(20)), CASE WHEN c.is_nullable = 1 THEN '1' ELSE '0' END, \
                CASE WHEN c.is_identity = 1 THEN '1' ELSE '0' END, CAST(ic.seed_value AS nvarchar(40)), \
                CAST(ic.increment_value AS nvarchar(40)), dc.name, dc.definition, cc.definition, \
                CASE WHEN cc.is_persisted = 1 THEN '1' ELSE '0' END, c.collation_name, \
                CAST(c.column_id AS nvarchar(20)), \
                CAST(DATABASEPROPERTYEX(DB_NAME(), 'Collation') AS nvarchar(200)) \
         FROM sys.columns c \
         LEFT JOIN sys.identity_columns ic ON ic.object_id = c.object_id AND ic.column_id = c.column_id \
         LEFT JOIN sys.default_constraints dc ON dc.object_id = c.default_object_id \
         LEFT JOIN sys.computed_columns cc ON cc.object_id = c.object_id AND cc.column_id = c.column_id \
         WHERE c.object_id = {} ORDER BY c.column_id",
        id
    )
}

pub fn ms_table_keys(id: i64) -> String {
    format!(
        "SELECT kc.name, RTRIM(kc.type), i.type_desc, col.name, CASE WHEN ic.is_descending_key = 1 THEN '1' ELSE '0' END \
         FROM sys.key_constraints kc \
         JOIN sys.indexes i ON i.object_id = kc.parent_object_id AND i.index_id = kc.unique_index_id \
         JOIN sys.index_columns ic ON ic.object_id = i.object_id AND ic.index_id = i.index_id \
         JOIN sys.columns col ON col.object_id = ic.object_id AND col.column_id = ic.column_id \
         WHERE kc.parent_object_id = {} ORDER BY kc.type, kc.name, ic.key_ordinal",
        id
    )
}

pub fn ms_table_fks(id: i64) -> String {
    format!(
        "SELECT fk.name, pc.name, SCHEMA_NAME(rt.schema_id), rt.name, rc.name, \
                fk.delete_referential_action_desc, fk.update_referential_action_desc \
         FROM sys.foreign_keys fk \
         JOIN sys.foreign_key_columns fkc ON fkc.constraint_object_id = fk.object_id \
         JOIN sys.columns pc ON pc.object_id = fkc.parent_object_id AND pc.column_id = fkc.parent_column_id \
         JOIN sys.tables rt ON rt.object_id = fkc.referenced_object_id \
         JOIN sys.columns rc ON rc.object_id = fkc.referenced_object_id AND rc.column_id = fkc.referenced_column_id \
         WHERE fk.parent_object_id = {} ORDER BY fk.name, fkc.constraint_column_id",
        id
    )
}

pub fn ms_table_checks(id: i64) -> String {
    format!(
        "SELECT name, definition FROM sys.check_constraints WHERE parent_object_id = {} ORDER BY name",
        id
    )
}

/// Table designer: column ids, names, default constraint names and identity flags.
pub fn ms_extras_columns(id: i64) -> String {
    format!(
        "SELECT CAST(c.column_id AS nvarchar(20)), c.name, dc.name, CASE WHEN c.is_identity = 1 THEN '1' ELSE '0' END \
         FROM sys.columns c LEFT JOIN sys.default_constraints dc ON dc.object_id = c.default_object_id \
         WHERE c.object_id = {}",
        id
    )
}

/// Table designer: ON DELETE actions of the foreign keys.
pub fn ms_extras_fk_actions(id: i64) -> String {
    format!(
        "SELECT name, delete_referential_action_desc FROM sys.foreign_keys WHERE parent_object_id = {}",
        id
    )
}

#[cfg(test)]
#[path = "ddl_sql_tests.rs"]
mod tests;
