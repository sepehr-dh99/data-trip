//! Schema compare (board AA), the catalog queries of a schema snapshot — pure and coverage-gated (see
//! docs/sql-safety.md). Every statement only reads the catalog, passes the read-only guard (`sqlguard`) and
//! is filtered by the compared schema, which only enters the SQL text as a string literal ([`lit`]) or, for
//! SQLite, as a quoted identifier ([`sqlite_ident`]). Each part is one to three statements (one round trip
//! each), so a whole snapshot is about a dozen catalog queries.

use crate::schema_model::{
    Dialect, PART_CONSTRAINTS, PART_INDEXES, PART_ROUTINES, PART_SEQUENCES, PART_TABLES,
    PART_TRIGGERS, PART_VIEWS,
};

pub const PG_VERSION: &str = "SHOW server_version_num";
pub const MYSQL_VERSION: &str = "SELECT CAST(VERSION() AS CHAR)";
pub const MSSQL_VERSION: &str =
    "SELECT CAST(SERVERPROPERTY('ProductMajorVersion') AS nvarchar(20))";

/// Server details the statements depend on.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct ServerInfo {
    /// PostgreSQL `server_version_num` (e.g. 160004).
    pub pg_version: i64,
    /// MySQL family: a MariaDB server.
    pub mariadb: bool,
}

/// A string literal: quotes doubled; MySQL also doubles backslashes; SQL Server `N'…'`; PostgreSQL `E'…'`
/// with doubled backslashes when the text has one (the same value whatever `standard_conforming_strings`).
pub fn lit(d: Dialect, s: &str) -> String {
    match d {
        Dialect::Mysql => format!("'{}'", s.replace('\\', "\\\\").replace('\'', "''")),
        Dialect::Mssql => format!("N'{}'", s.replace('\'', "''")),
        Dialect::Postgres if s.contains('\\') => {
            format!("E'{}'", s.replace('\\', "\\\\").replace('\'', "''"))
        }
        _ => format!("'{}'", s.replace('\'', "''")),
    }
}

/// SQLite double-quoted identifier.
pub fn sqlite_ident(s: &str) -> String {
    format!("\"{}\"", s.replace('"', "\"\""))
}

/// The statements of one part, in the order `schema_snapshot` reads their rows. Empty: the engine has no
/// such objects (SQLite routines / sequences, MySQL sequences) or the server is too old (PostgreSQL < 10
/// sequences).
pub fn part_queries(d: Dialect, part: &str, schema: &str, info: ServerInfo) -> Vec<String> {
    match d {
        Dialect::Postgres => pg(part, &lit(d, schema), info.pg_version),
        Dialect::Mysql => mysql(part, &lit(d, schema), info.mariadb),
        Dialect::Mssql => mssql(part, &lit(d, schema)),
        Dialect::Sqlite => sqlite(part, schema),
    }
}

// ---------------------------------------------------------------------------
// PostgreSQL
// ---------------------------------------------------------------------------

const PG_NOT_EXTENSION: &str = "NOT EXISTS (SELECT 1 FROM pg_catalog.pg_depend e \
     WHERE e.objid = {oid} AND e.deptype = 'e')";

fn pg_not_partition(v: i64, alias: &str) -> String {
    if v >= 100_000 {
        format!(" AND NOT {}.relispartition", alias)
    } else {
        String::new()
    }
}

fn pg(part: &str, s: &str, v: i64) -> Vec<String> {
    let np_c = pg_not_partition(v, "c");
    let np_t = pg_not_partition(v, "t");
    match part {
        PART_TABLES => {
            let identity = if v >= 100_000 {
                "a.attidentity::text"
            } else {
                "''"
            };
            let generated = if v >= 120_000 {
                "a.attgenerated::text"
            } else {
                "''"
            };
            let partkey = if v >= 100_000 {
                "CASE WHEN c.relkind = 'p' THEN pg_get_partkeydef(c.oid) END"
            } else {
                "NULL"
            };
            vec![format!(
                "SELECT c.relname, a.attname, format_type(a.atttypid, a.atttypmod), \
                        CASE WHEN a.attnotnull THEN '0' ELSE '1' END, pg_get_expr(d.adbin, d.adrelid), \
                        {identity}, {generated}, \
                        CASE WHEN a.attcollation <> 0 AND a.attcollation <> ty.typcollation THEN co.collname END, \
                        (SELECT q.relname FROM pg_catalog.pg_depend o \
                           JOIN pg_catalog.pg_class q ON q.oid = o.objid \
                          WHERE o.classid = 'pg_catalog.pg_class'::regclass AND o.refobjid = c.oid \
                            AND o.refobjsubid = a.attnum AND o.deptype = 'a' AND q.relkind = 'S' LIMIT 1), \
                        {partkey} \
                 FROM pg_catalog.pg_class c \
                 JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace \
                 LEFT JOIN pg_catalog.pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped \
                 LEFT JOIN pg_catalog.pg_type ty ON ty.oid = a.atttypid \
                 LEFT JOIN pg_catalog.pg_attrdef d ON d.adrelid = c.oid AND d.adnum = a.attnum \
                 LEFT JOIN pg_catalog.pg_collation co ON co.oid = a.attcollation \
                 WHERE n.nspname = {s} AND c.relkind IN ('r', 'p'){np_c} \
                 ORDER BY c.relname, a.attnum"
            )]
        }
        PART_CONSTRAINTS => vec![format!(
            "SELECT t.relname, c.conname, c.contype::text, \
                    CASE WHEN c.contype = 'c' THEN pg_get_constraintdef(c.oid, true) END, \
                    rn.nspname, rt.relname, c.confdeltype::text, c.confupdtype::text, \
                    CASE WHEN c.condeferrable AND c.condeferred THEN 'DEFERRABLE INITIALLY DEFERRED' \
                         WHEN c.condeferrable THEN 'DEFERRABLE' ELSE '' END, \
                    a.attname, ra.attname \
             FROM pg_catalog.pg_constraint c \
             JOIN pg_catalog.pg_class t ON t.oid = c.conrelid \
             JOIN pg_catalog.pg_namespace n ON n.oid = t.relnamespace \
             LEFT JOIN pg_catalog.pg_class rt ON rt.oid = c.confrelid \
             LEFT JOIN pg_catalog.pg_namespace rn ON rn.oid = rt.relnamespace \
             LEFT JOIN LATERAL unnest(c.conkey, c.confkey) WITH ORDINALITY AS k(attnum, rattnum, ord) \
               ON c.contype <> 'c' \
             LEFT JOIN pg_catalog.pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k.attnum \
             LEFT JOIN pg_catalog.pg_attribute ra ON ra.attrelid = c.confrelid AND ra.attnum = k.rattnum \
             WHERE n.nspname = {s} AND c.contype IN ('p', 'u', 'c', 'f') AND t.relkind IN ('r', 'p'){np_t} \
             ORDER BY t.relname, c.contype, c.conname, k.ord"
        )],
        PART_INDEXES => vec![format!(
            "SELECT t.relname, i.relname, CASE WHEN x.indisunique THEN '1' ELSE '0' END, \
                    pg_get_indexdef(x.indexrelid), a.attname \
             FROM pg_catalog.pg_index x \
             JOIN pg_catalog.pg_class i ON i.oid = x.indexrelid \
             JOIN pg_catalog.pg_class t ON t.oid = x.indrelid \
             JOIN pg_catalog.pg_namespace n ON n.oid = t.relnamespace \
             LEFT JOIN LATERAL unnest(x.indkey) WITH ORDINALITY AS k(attnum, ord) ON true \
             LEFT JOIN pg_catalog.pg_attribute a ON a.attrelid = t.oid AND a.attnum = k.attnum \
             WHERE n.nspname = {s} AND t.relkind IN ('r', 'p'){np_t} \
               AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_constraint c \
                                WHERE c.conindid = x.indexrelid AND c.conrelid = x.indrelid \
                                  AND c.contype IN ('p', 'u', 'x')) \
             ORDER BY t.relname, i.relname, k.ord"
        )],
        PART_VIEWS => vec![
            format!(
                "SELECT c.relname, c.relkind::text, pg_get_viewdef(c.oid, true) \
                 FROM pg_catalog.pg_class c \
                 JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace \
                 WHERE n.nspname = {s} AND c.relkind IN ('v', 'm') AND {} \
                 ORDER BY c.relname",
                PG_NOT_EXTENSION.replace("{oid}", "c.oid")
            ),
            format!(
                "SELECT c.relname, a.attname, format_type(a.atttypid, a.atttypmod) \
                 FROM pg_catalog.pg_class c \
                 JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace \
                 JOIN pg_catalog.pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped \
                 WHERE n.nspname = {s} AND c.relkind IN ('v', 'm') \
                 ORDER BY c.relname, a.attnum"
            ),
            format!(
                "SELECT DISTINCT v.relname, rn.nspname, r.relname, ra.attname \
                 FROM pg_catalog.pg_depend d \
                 JOIN pg_catalog.pg_rewrite w ON w.oid = d.objid \
                 JOIN pg_catalog.pg_class v ON v.oid = w.ev_class \
                 JOIN pg_catalog.pg_namespace vn ON vn.oid = v.relnamespace \
                 JOIN pg_catalog.pg_class r ON r.oid = d.refobjid \
                 JOIN pg_catalog.pg_namespace rn ON rn.oid = r.relnamespace \
                 LEFT JOIN pg_catalog.pg_attribute ra ON ra.attrelid = r.oid AND ra.attnum = d.refobjsubid \
                   AND d.refobjsubid > 0 \
                 WHERE d.classid = 'pg_catalog.pg_rewrite'::regclass \
                   AND d.refclassid = 'pg_catalog.pg_class'::regclass \
                   AND vn.nspname = {s} AND r.oid <> v.oid \
                 ORDER BY v.relname, rn.nspname, r.relname, ra.attname"
            ),
        ],
        PART_ROUTINES => {
            let kinds = if v >= 110_000 {
                "p.prokind IN ('f', 'p')"
            } else {
                "NOT p.proisagg AND NOT p.proiswindow"
            };
            let kind = if v >= 110_000 {
                "CASE WHEN p.prokind = 'p' THEN 'procedure' ELSE 'function' END"
            } else {
                "'function'"
            };
            vec![format!(
                "SELECT p.proname, '(' || pg_get_function_identity_arguments(p.oid) || ')', {kind}, \
                        pg_get_functiondef(p.oid), COALESCE(pg_get_function_result(p.oid), '') \
                 FROM pg_catalog.pg_proc p \
                 JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace \
                 WHERE n.nspname = {s} AND {kinds} AND {} \
                 ORDER BY p.proname, 2",
                PG_NOT_EXTENSION.replace("{oid}", "p.oid")
            )]
        }
        PART_SEQUENCES if v >= 100_000 => vec![format!(
            "SELECT c.relname, format_type(q.seqtypid, NULL), q.seqstart::text, q.seqincrement::text, \
                    q.seqmin::text, q.seqmax::text, q.seqcache::text, CASE WHEN q.seqcycle THEN '1' ELSE '0' END \
             FROM pg_catalog.pg_sequence q \
             JOIN pg_catalog.pg_class c ON c.oid = q.seqrelid \
             JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace \
             WHERE n.nspname = {s} \
               AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_depend o WHERE o.objid = c.oid \
                                AND o.classid = 'pg_catalog.pg_class'::regclass AND o.deptype IN ('a', 'i', 'e')) \
             ORDER BY c.relname"
        )],
        PART_TRIGGERS => vec![format!(
            "SELECT g.tgname, c.relname, pg_get_triggerdef(g.oid, true) \
             FROM pg_catalog.pg_trigger g \
             JOIN pg_catalog.pg_class c ON c.oid = g.tgrelid \
             JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace \
             WHERE n.nspname = {s} AND NOT g.tgisinternal{np_c} \
             ORDER BY c.relname, g.tgname"
        )],
        _ => Vec::new(),
    }
}

// ---------------------------------------------------------------------------
// MySQL / MariaDB
// ---------------------------------------------------------------------------

fn mysql(part: &str, s: &str, mariadb: bool) -> Vec<String> {
    match part {
        PART_TABLES => vec![format!(
            "SELECT CAST(t.TABLE_NAME AS CHAR), CAST(c.COLUMN_NAME AS CHAR), CAST(c.COLUMN_TYPE AS CHAR), \
                    CAST(CASE WHEN c.IS_NULLABLE = 'YES' THEN '1' ELSE '0' END AS CHAR), \
                    CAST(c.COLUMN_DEFAULT AS CHAR), CAST(c.EXTRA AS CHAR), CAST(c.GENERATION_EXPRESSION AS CHAR), \
                    CAST(c.COLLATION_NAME AS CHAR), CAST(c.COLUMN_COMMENT AS CHAR), CAST(t.ENGINE AS CHAR), \
                    CAST(t.TABLE_COLLATION AS CHAR), CAST(c.DATA_TYPE AS CHAR) \
             FROM information_schema.TABLES t \
             LEFT JOIN information_schema.COLUMNS c \
               ON c.TABLE_SCHEMA = t.TABLE_SCHEMA AND c.TABLE_NAME = t.TABLE_NAME \
             WHERE t.TABLE_SCHEMA = {s} AND t.TABLE_TYPE = 'BASE TABLE' \
             ORDER BY t.TABLE_NAME, c.ORDINAL_POSITION"
        )],
        PART_CONSTRAINTS => {
            let check_join = if mariadb {
                "cc.CONSTRAINT_SCHEMA = tc.CONSTRAINT_SCHEMA AND cc.CONSTRAINT_NAME = tc.CONSTRAINT_NAME \
                 AND cc.TABLE_NAME = tc.TABLE_NAME"
            } else {
                "cc.CONSTRAINT_SCHEMA = tc.CONSTRAINT_SCHEMA AND cc.CONSTRAINT_NAME = tc.CONSTRAINT_NAME"
            };
            vec![
                mysql_statistics(s, "0"),
                format!(
                    "SELECT CAST(k.TABLE_NAME AS CHAR), CAST(k.CONSTRAINT_NAME AS CHAR), \
                            CAST(k.REFERENCED_TABLE_SCHEMA AS CHAR), CAST(k.REFERENCED_TABLE_NAME AS CHAR), \
                            CAST(r.DELETE_RULE AS CHAR), CAST(r.UPDATE_RULE AS CHAR), \
                            CAST(k.COLUMN_NAME AS CHAR), CAST(k.REFERENCED_COLUMN_NAME AS CHAR) \
                     FROM information_schema.KEY_COLUMN_USAGE k \
                     JOIN information_schema.REFERENTIAL_CONSTRAINTS r \
                       ON r.CONSTRAINT_SCHEMA = k.CONSTRAINT_SCHEMA AND r.CONSTRAINT_NAME = k.CONSTRAINT_NAME \
                      AND r.TABLE_NAME = k.TABLE_NAME \
                     WHERE k.TABLE_SCHEMA = {s} AND k.REFERENCED_TABLE_NAME IS NOT NULL \
                     ORDER BY k.TABLE_NAME, k.CONSTRAINT_NAME, k.ORDINAL_POSITION"
                ),
                format!(
                    "SELECT CAST(tc.TABLE_NAME AS CHAR), CAST(tc.CONSTRAINT_NAME AS CHAR), \
                            CAST(cc.CHECK_CLAUSE AS CHAR) \
                     FROM information_schema.TABLE_CONSTRAINTS tc \
                     JOIN information_schema.CHECK_CONSTRAINTS cc ON {check_join} \
                     WHERE tc.TABLE_SCHEMA = {s} AND tc.CONSTRAINT_TYPE = 'CHECK' \
                     ORDER BY tc.TABLE_NAME, tc.CONSTRAINT_NAME"
                ),
            ]
        }
        PART_INDEXES => vec![mysql_statistics(s, "1")],
        PART_VIEWS => vec![format!(
            "SELECT CAST(TABLE_NAME AS CHAR), CAST(VIEW_DEFINITION AS CHAR), CAST(CHECK_OPTION AS CHAR), \
                    CAST(SECURITY_TYPE AS CHAR) \
             FROM information_schema.VIEWS \
             WHERE TABLE_SCHEMA = {s} \
             ORDER BY TABLE_NAME"
        )],
        PART_ROUTINES => vec![format!(
            "SELECT CAST(r.ROUTINE_NAME AS CHAR), CAST(LOWER(r.ROUTINE_TYPE) AS CHAR), \
                    CAST(r.DTD_IDENTIFIER AS CHAR), CAST(r.ROUTINE_DEFINITION AS CHAR), \
                    CAST(r.IS_DETERMINISTIC AS CHAR), CAST(r.SQL_DATA_ACCESS AS CHAR), \
                    CAST(r.SECURITY_TYPE AS CHAR), CAST(p.PARAMETER_MODE AS CHAR), \
                    CAST(p.PARAMETER_NAME AS CHAR), CAST(p.DTD_IDENTIFIER AS CHAR) \
             FROM information_schema.ROUTINES r \
             LEFT JOIN information_schema.PARAMETERS p \
               ON p.SPECIFIC_SCHEMA = r.ROUTINE_SCHEMA AND p.SPECIFIC_NAME = r.SPECIFIC_NAME \
              AND p.ROUTINE_TYPE = r.ROUTINE_TYPE AND p.ORDINAL_POSITION > 0 \
             WHERE r.ROUTINE_SCHEMA = {s} \
             ORDER BY r.ROUTINE_NAME, r.ROUTINE_TYPE, p.ORDINAL_POSITION"
        )],
        PART_TRIGGERS => vec![format!(
            "SELECT CAST(TRIGGER_NAME AS CHAR), CAST(EVENT_OBJECT_TABLE AS CHAR), CAST(ACTION_TIMING AS CHAR), \
                    CAST(EVENT_MANIPULATION AS CHAR), CAST(ACTION_STATEMENT AS CHAR) \
             FROM information_schema.TRIGGERS \
             WHERE TRIGGER_SCHEMA = {s} \
             ORDER BY EVENT_OBJECT_TABLE, ACTION_TIMING, EVENT_MANIPULATION, ACTION_ORDER"
        )],
        _ => Vec::new(),
    }
}

/// Index rows: unique ones (`non_unique` 0: primary key and unique keys) or the others (1).
fn mysql_statistics(s: &str, non_unique: &str) -> String {
    format!(
        "SELECT CAST(TABLE_NAME AS CHAR), CAST(INDEX_NAME AS CHAR), CAST(COLUMN_NAME AS CHAR), \
                CAST(SUB_PART AS CHAR), CAST(COLLATION AS CHAR), CAST(INDEX_TYPE AS CHAR) \
         FROM information_schema.STATISTICS \
         WHERE TABLE_SCHEMA = {s} AND NON_UNIQUE = {non_unique} \
         ORDER BY TABLE_NAME, INDEX_NAME, SEQ_IN_INDEX"
    )
}

// ---------------------------------------------------------------------------
// SQL Server
// ---------------------------------------------------------------------------

fn mssql(part: &str, s: &str) -> Vec<String> {
    match part {
        PART_TABLES => vec![format!(
            "SELECT t.name, c.name, ty.name, CAST(c.max_length AS int), CAST(c.precision AS int), \
                    CAST(c.scale AS int), CASE WHEN c.is_nullable = 1 THEN '1' ELSE '0' END, \
                    dc.definition, dc.name, CASE WHEN dc.is_system_named = 1 THEN '1' ELSE '0' END, \
                    CASE WHEN c.is_identity = 1 THEN CAST(ic.seed_value AS nvarchar(40)) + ',' \
                         + CAST(ic.increment_value AS nvarchar(40)) END, \
                    cc.definition, CASE WHEN cc.is_persisted = 1 THEN '1' ELSE '0' END, \
                    CASE WHEN c.collation_name COLLATE DATABASE_DEFAULT \
                              <> CAST(DATABASEPROPERTYEX(DB_NAME(), 'Collation') AS nvarchar(128)) \
                              COLLATE DATABASE_DEFAULT \
                         THEN c.collation_name END, \
                    CASE WHEN ty.is_user_defined = 1 THEN SCHEMA_NAME(ty.schema_id) END \
             FROM sys.tables t \
             JOIN sys.schemas s ON s.schema_id = t.schema_id \
             LEFT JOIN sys.columns c ON c.object_id = t.object_id \
             LEFT JOIN sys.types ty ON ty.user_type_id = c.user_type_id \
             LEFT JOIN sys.default_constraints dc ON dc.object_id = c.default_object_id \
             LEFT JOIN sys.identity_columns ic ON ic.object_id = c.object_id AND ic.column_id = c.column_id \
             LEFT JOIN sys.computed_columns cc ON cc.object_id = c.object_id AND cc.column_id = c.column_id \
             WHERE s.name = {s} AND t.is_ms_shipped = 0 \
             ORDER BY t.name, c.column_id"
        )],
        PART_CONSTRAINTS => vec![
            format!(
                "SELECT t.name, k.name, k.type, CASE WHEN k.is_system_named = 1 THEN '1' ELSE '0' END, \
                        i.type_desc, c.name, CASE WHEN ic.is_descending_key = 1 THEN '1' ELSE '0' END \
                 FROM sys.key_constraints k \
                 JOIN sys.tables t ON t.object_id = k.parent_object_id \
                 JOIN sys.schemas s ON s.schema_id = t.schema_id \
                 JOIN sys.indexes i ON i.object_id = k.parent_object_id AND i.index_id = k.unique_index_id \
                 JOIN sys.index_columns ic ON ic.object_id = i.object_id AND ic.index_id = i.index_id \
                  AND ic.key_ordinal > 0 \
                 JOIN sys.columns c ON c.object_id = ic.object_id AND c.column_id = ic.column_id \
                 WHERE s.name = {s} \
                 ORDER BY t.name, k.type, k.name, ic.key_ordinal"
            ),
            format!(
                "SELECT t.name, fk.name, rs.name, rt.name, fk.delete_referential_action_desc, \
                        fk.update_referential_action_desc, pc.name, rc.name, \
                        CASE WHEN fk.is_system_named = 1 THEN '1' ELSE '0' END \
                 FROM sys.foreign_keys fk \
                 JOIN sys.tables t ON t.object_id = fk.parent_object_id \
                 JOIN sys.schemas s ON s.schema_id = t.schema_id \
                 JOIN sys.foreign_key_columns fkc ON fkc.constraint_object_id = fk.object_id \
                 JOIN sys.columns pc ON pc.object_id = fkc.parent_object_id AND pc.column_id = fkc.parent_column_id \
                 JOIN sys.tables rt ON rt.object_id = fk.referenced_object_id \
                 JOIN sys.schemas rs ON rs.schema_id = rt.schema_id \
                 JOIN sys.columns rc ON rc.object_id = fkc.referenced_object_id \
                  AND rc.column_id = fkc.referenced_column_id \
                 WHERE s.name = {s} \
                 ORDER BY t.name, fk.name, fkc.constraint_column_id"
            ),
            format!(
                "SELECT t.name, k.name, k.definition, CASE WHEN k.is_system_named = 1 THEN '1' ELSE '0' END \
                 FROM sys.check_constraints k \
                 JOIN sys.tables t ON t.object_id = k.parent_object_id \
                 JOIN sys.schemas s ON s.schema_id = t.schema_id \
                 WHERE s.name = {s} \
                 ORDER BY t.name, k.name"
            ),
        ],
        PART_INDEXES => vec![format!(
            "SELECT t.name, i.name, CASE WHEN i.is_unique = 1 THEN '1' ELSE '0' END, i.type_desc, \
                    i.filter_definition, c.name, CASE WHEN ic.is_descending_key = 1 THEN '1' ELSE '0' END, \
                    CASE WHEN ic.is_included_column = 1 THEN '1' ELSE '0' END \
             FROM sys.indexes i \
             JOIN sys.tables t ON t.object_id = i.object_id \
             JOIN sys.schemas s ON s.schema_id = t.schema_id \
             JOIN sys.index_columns ic ON ic.object_id = i.object_id AND ic.index_id = i.index_id \
             JOIN sys.columns c ON c.object_id = ic.object_id AND c.column_id = ic.column_id \
             WHERE s.name = {s} AND i.is_primary_key = 0 AND i.is_unique_constraint = 0 \
               AND i.type IN (1, 2) AND i.is_hypothetical = 0 \
             ORDER BY t.name, i.name, ic.is_included_column, ic.key_ordinal, ic.index_column_id"
        )],
        PART_VIEWS => vec![
            format!(
                "SELECT v.name, m.definition \
                 FROM sys.views v \
                 JOIN sys.schemas s ON s.schema_id = v.schema_id \
                 JOIN sys.sql_modules m ON m.object_id = v.object_id \
                 WHERE s.name = {s} AND v.is_ms_shipped = 0 \
                 ORDER BY v.name"
            ),
            format!(
                "SELECT DISTINCT v.name, COALESCE(d.referenced_schema_name, s.name), d.referenced_entity_name, \
                        CASE WHEN d.referenced_minor_id > 0 \
                             THEN COL_NAME(d.referenced_id, d.referenced_minor_id) END \
                 FROM sys.sql_expression_dependencies d \
                 JOIN sys.views v ON v.object_id = d.referencing_id \
                 JOIN sys.schemas s ON s.schema_id = v.schema_id \
                 WHERE s.name = {s} AND d.referenced_entity_name IS NOT NULL \
                 ORDER BY v.name, 2, 3, 4"
            ),
        ],
        PART_ROUTINES => vec![format!(
            "SELECT o.name, CASE WHEN o.type = 'P' THEN 'procedure' ELSE 'function' END, m.definition \
             FROM sys.objects o \
             JOIN sys.schemas s ON s.schema_id = o.schema_id \
             JOIN sys.sql_modules m ON m.object_id = o.object_id \
             WHERE s.name = {s} AND o.type IN ('P', 'FN', 'IF', 'TF') AND o.is_ms_shipped = 0 \
             ORDER BY o.name"
        )],
        PART_SEQUENCES => vec![format!(
            "SELECT q.name, TYPE_NAME(q.user_type_id), CAST(q.start_value AS nvarchar(40)), \
                    CAST(q.increment AS nvarchar(40)), CAST(q.minimum_value AS nvarchar(40)), \
                    CAST(q.maximum_value AS nvarchar(40)), \
                    CASE WHEN q.is_cached = 1 THEN COALESCE(CAST(q.cache_size AS nvarchar(20)), '') ELSE '0' END, \
                    CASE WHEN q.is_cycling = 1 THEN '1' ELSE '0' END \
             FROM sys.sequences q \
             JOIN sys.schemas s ON s.schema_id = q.schema_id \
             WHERE s.name = {s} \
             ORDER BY q.name"
        )],
        PART_TRIGGERS => vec![format!(
            "SELECT g.name, o.name, m.definition \
             FROM sys.triggers g \
             JOIN sys.objects o ON o.object_id = g.parent_id \
             JOIN sys.schemas s ON s.schema_id = o.schema_id \
             JOIN sys.sql_modules m ON m.object_id = g.object_id \
             WHERE s.name = {s} AND g.is_ms_shipped = 0 \
             ORDER BY o.name, g.name"
        )],
        _ => Vec::new(),
    }
}

// ---------------------------------------------------------------------------
// SQLite: every part reads `sqlite_master` (the CREATE texts); tables also read their columns.
// ---------------------------------------------------------------------------

fn sqlite(part: &str, schema: &str) -> Vec<String> {
    let q = sqlite_ident(schema);
    let master = format!(
        "SELECT m.type, m.name, m.tbl_name, m.sql FROM {q}.sqlite_master m \
         WHERE m.name NOT LIKE 'sqlite\\_%' ESCAPE '\\' AND m.sql IS NOT NULL \
         ORDER BY m.type, m.name"
    );
    match part {
        PART_TABLES => vec![
            master,
            format!(
                "SELECT m.name, p.name, p.type, p.\"notnull\", p.dflt_value, p.pk, p.hidden \
                 FROM {q}.sqlite_master m, pragma_table_xinfo(m.name, {}) p \
                 WHERE m.type = 'table' AND m.name NOT LIKE 'sqlite\\_%' ESCAPE '\\' \
                 ORDER BY m.name, p.cid",
                lit(Dialect::Sqlite, schema)
            ),
        ],
        PART_CONSTRAINTS | PART_INDEXES | PART_VIEWS | PART_TRIGGERS => vec![master],
        _ => Vec::new(),
    }
}

#[cfg(test)]
#[path = "schema_sql_tests.rs"]
mod tests;
