//! Catalog (introspection) and session statements of the SQL drivers, as pure functions so they can be
//! unit tested and checked against the read-only guard (see docs/sql-safety.md). Every query here only
//! reads the server catalog; the driver modules run them and assemble the schema tree.

// ---------------------------------------------------------------------------
// PostgreSQL
// ---------------------------------------------------------------------------

/// Sent right after connecting on read-only connections.
pub const PG_READ_ONLY_SESSION: &str = "SET SESSION CHARACTERISTICS AS TRANSACTION READ ONLY";
pub const PG_SERVER_VERSION: &str = "SHOW server_version";
pub const PG_SERVER_VERSION_NUM: &str = "SHOW server_version_num";
pub const PG_CURRENT_SCHEMA: &str = "SELECT current_schema()";
pub const PG_CURRENT_DATABASE: &str = "SELECT current_database()";
pub const PG_BACKEND_PID: &str = "SELECT pg_backend_pid()";
/// Schema names of the current database (cross-source `source.x.table`: database or schema?).
pub const PG_SCHEMA_NAMES: &str = "SELECT nspname FROM pg_catalog.pg_namespace";

const NOT_SYSTEM: &str = "n.nspname NOT IN ('pg_catalog', 'information_schema') \
     AND n.nspname NOT LIKE 'pg_toast%' AND n.nspname NOT LIKE 'pg_temp%'";

/// Not extension-owned (hides e.g. PostGIS functions).
const NOT_EXTENSION: &str =
    "NOT EXISTS (SELECT 1 FROM pg_catalog.pg_depend dep WHERE dep.objid = {oid} AND dep.deptype = 'e')";

pub fn pg_columns() -> String {
    format!(
        "SELECT n.nspname, c.relname, \
                CASE c.relkind WHEN 'v' THEN 'view' WHEN 'm' THEN 'materialized' ELSE 'table' END, \
                a.attname, format_type(a.atttypid, a.atttypmod), \
                CASE WHEN a.attnotnull THEN '0' ELSE '1' END, \
                pg_get_expr(d.adbin, d.adrelid), \
                a.attnum::text \
         FROM pg_catalog.pg_class c \
         JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace \
         JOIN pg_catalog.pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped \
         LEFT JOIN pg_catalog.pg_attrdef d ON d.adrelid = c.oid AND d.adnum = a.attnum \
         WHERE c.relkind IN ('r', 'p', 'v', 'm', 'f') AND {} \
         ORDER BY n.nspname, c.relname, a.attnum",
        NOT_SYSTEM
    )
}

pub fn pg_primary_keys() -> String {
    format!(
        "SELECT n.nspname, c.relname, a.attname \
         FROM pg_catalog.pg_index i \
         JOIN pg_catalog.pg_class c ON c.oid = i.indrelid \
         JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace \
         CROSS JOIN LATERAL unnest(i.indkey) WITH ORDINALITY AS k(attnum, ord) \
         JOIN pg_catalog.pg_attribute a ON a.attrelid = c.oid AND a.attnum = k.attnum \
         WHERE i.indisprimary AND {} \
         ORDER BY n.nspname, c.relname, k.ord",
        NOT_SYSTEM
    )
}

pub fn pg_schemas() -> String {
    format!(
        "SELECT n.nspname FROM pg_catalog.pg_namespace n WHERE {} ORDER BY n.nspname",
        NOT_SYSTEM
    )
}

pub fn pg_indexes() -> String {
    format!(
        "SELECT n.nspname, t.relname, i.relname, \
                CASE WHEN x.indisunique THEN '1' ELSE '0' END, \
                CASE WHEN x.indisprimary THEN '1' ELSE '0' END, \
                COALESCE(a.attname::text, pg_get_indexdef(x.indexrelid, k.n, true)) \
         FROM pg_catalog.pg_index x \
         JOIN pg_catalog.pg_class t ON t.oid = x.indrelid \
         JOIN pg_catalog.pg_class i ON i.oid = x.indexrelid \
         JOIN pg_catalog.pg_namespace n ON n.oid = t.relnamespace \
         CROSS JOIN LATERAL generate_series(1, x.indnatts::int) AS k(n) \
         LEFT JOIN pg_catalog.pg_attribute a \
           ON a.attrelid = t.oid AND a.attnum = x.indkey[k.n - 1] \
         WHERE t.relkind IN ('r', 'p', 'm') AND {} \
         ORDER BY n.nspname, t.relname, i.relname, k.n",
        NOT_SYSTEM
    )
}

pub fn pg_foreign_keys() -> String {
    format!(
        "SELECT n.nspname, t.relname, c.conname, a.attname, rn.nspname, rt.relname, ra.attname \
         FROM pg_catalog.pg_constraint c \
         JOIN pg_catalog.pg_class t ON t.oid = c.conrelid \
         JOIN pg_catalog.pg_namespace n ON n.oid = t.relnamespace \
         JOIN pg_catalog.pg_class rt ON rt.oid = c.confrelid \
         JOIN pg_catalog.pg_namespace rn ON rn.oid = rt.relnamespace \
         CROSS JOIN LATERAL unnest(c.conkey, c.confkey) WITH ORDINALITY AS k(attnum, rattnum, ord) \
         JOIN pg_catalog.pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k.attnum \
         JOIN pg_catalog.pg_attribute ra ON ra.attrelid = c.confrelid AND ra.attnum = k.rattnum \
         WHERE c.contype = 'f' AND {} \
         ORDER BY n.nspname, t.relname, c.conname, k.ord",
        NOT_SYSTEM
    )
}

pub fn pg_comments() -> String {
    format!(
        "SELECT n.nspname, c.relname, obj_description(c.oid, 'pg_class') \
         FROM pg_catalog.pg_class c \
         JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace \
         WHERE c.relkind IN ('r', 'p', 'v', 'm', 'f') AND {} \
           AND obj_description(c.oid, 'pg_class') IS NOT NULL",
        NOT_SYSTEM
    )
}

pub fn pg_routines_11() -> String {
    format!(
        "SELECT n.nspname, p.proname, \
                CASE WHEN p.prokind = 'p' THEN 'procedure' ELSE 'function' END, \
                '(' || pg_get_function_identity_arguments(p.oid) || ')', \
                CASE WHEN p.prokind = 'p' THEN NULL ELSE pg_get_function_result(p.oid) END \
         FROM pg_catalog.pg_proc p \
         JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace \
         WHERE p.prokind IN ('f', 'p') AND {} AND {} \
         ORDER BY n.nspname, p.proname, p.oid",
        NOT_SYSTEM,
        NOT_EXTENSION.replace("{oid}", "p.oid")
    )
}

pub fn pg_routines_10() -> String {
    format!(
        "SELECT n.nspname, p.proname, 'function', \
                '(' || pg_get_function_identity_arguments(p.oid) || ')', \
                pg_get_function_result(p.oid) \
         FROM pg_catalog.pg_proc p \
         JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace \
         WHERE NOT p.proisagg AND NOT p.proiswindow AND {} AND {} \
         ORDER BY n.nspname, p.proname, p.oid",
        NOT_SYSTEM,
        NOT_EXTENSION.replace("{oid}", "p.oid")
    )
}

pub fn pg_sequences() -> String {
    format!(
        "SELECT n.nspname, c.relname \
         FROM pg_catalog.pg_class c \
         JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace \
         WHERE c.relkind = 'S' AND {} AND {} \
         ORDER BY n.nspname, c.relname",
        NOT_SYSTEM,
        NOT_EXTENSION.replace("{oid}", "c.oid")
    )
}

/// Routines: `pg_proc.prokind` exists from PostgreSQL 11; older servers have no procedures.
pub fn pg_routines(server_version_num: i64) -> String {
    if server_version_num >= 110_000 {
        pg_routines_11()
    } else {
        pg_routines_10()
    }
}

pub const PG_LIST_DATABASES: &str = "SELECT d.datname, \
                          CASE WHEN d.datname = current_database() THEN '1' ELSE '0' END, \
                          CASE WHEN has_database_privilege(d.datname, 'CONNECT') \
                               THEN pg_database_size(d.datname) END, \
                          shobj_description(d.oid, 'pg_database') \
                   FROM pg_database d \
                   WHERE NOT d.datistemplate AND d.datallowconn \
                     AND has_database_privilege(d.datname, 'CONNECT')";

pub const PG_ROLES: &str = "SELECT rolname, CASE WHEN rolsuper THEN '1' ELSE '0' END, \
                                CASE WHEN rolcanlogin THEN '1' ELSE '0' END \
                         FROM pg_roles WHERE rolname NOT LIKE 'pg\\_%' ORDER BY rolname";

pub const PG_TABLESPACES: &str = "SELECT t.spcname, pg_get_userbyid(t.spcowner) \
                      FROM pg_tablespace t ORDER BY t.spcname";

// ---------------------------------------------------------------------------
// MySQL / MariaDB
// ---------------------------------------------------------------------------

/// Sent right after connecting on read-only connections.
pub const MYSQL_READ_ONLY_SESSION: &str = "SET SESSION TRANSACTION READ ONLY";
pub const MYSQL_VERSION: &str = "SELECT VERSION()";
pub const MYSQL_DATABASE: &str = "SELECT DATABASE()";
pub const MYSQL_CONNECTION_ID: &str = "SELECT CONNECTION_ID()";

const SYSTEM_DBS: &str = "('information_schema', 'mysql', 'performance_schema', 'sys')";

/// Schema filter on `col`: the session's database, or every non-system database if none is selected.
pub fn mysql_schema_filter(col: &str, has_db: bool) -> String {
    if has_db {
        format!("{} = DATABASE()", col)
    } else {
        format!("{} NOT IN {}", col, SYSTEM_DBS)
    }
}

pub fn mysql_columns(has_db: bool) -> String {
    format!(
        "SELECT CAST(c.TABLE_SCHEMA AS CHAR), CAST(c.TABLE_NAME AS CHAR), \
                CAST(CASE WHEN t.TABLE_TYPE = 'VIEW' THEN 'view' ELSE 'table' END AS CHAR), \
                CAST(c.COLUMN_NAME AS CHAR), CAST(c.COLUMN_TYPE AS CHAR), \
                CAST(CASE WHEN c.IS_NULLABLE = 'YES' THEN '1' ELSE '0' END AS CHAR), \
                CAST(c.COLUMN_DEFAULT AS CHAR), CAST(c.ORDINAL_POSITION AS CHAR) \
         FROM information_schema.COLUMNS c \
         JOIN information_schema.TABLES t \
           ON t.TABLE_SCHEMA = c.TABLE_SCHEMA AND t.TABLE_NAME = c.TABLE_NAME \
         WHERE {} \
         ORDER BY c.TABLE_SCHEMA, c.TABLE_NAME, c.ORDINAL_POSITION",
        mysql_schema_filter("c.TABLE_SCHEMA", has_db)
    )
}

pub fn mysql_primary_keys(has_db: bool) -> String {
    format!(
        "SELECT CAST(TABLE_SCHEMA AS CHAR), CAST(TABLE_NAME AS CHAR), CAST(COLUMN_NAME AS CHAR) \
         FROM information_schema.KEY_COLUMN_USAGE \
         WHERE CONSTRAINT_NAME = 'PRIMARY' AND {} \
         ORDER BY TABLE_SCHEMA, TABLE_NAME, ORDINAL_POSITION",
        mysql_schema_filter("TABLE_SCHEMA", has_db)
    )
}

pub fn mysql_indexes(has_db: bool) -> String {
    format!(
        "SELECT CAST(TABLE_SCHEMA AS CHAR), CAST(TABLE_NAME AS CHAR), CAST(INDEX_NAME AS CHAR), \
                CAST(CASE WHEN NON_UNIQUE = 0 THEN '1' ELSE '0' END AS CHAR), \
                CAST(CASE WHEN INDEX_NAME = 'PRIMARY' THEN '1' ELSE '0' END AS CHAR), \
                CAST(COLUMN_NAME AS CHAR) \
         FROM information_schema.STATISTICS \
         WHERE {} \
         ORDER BY TABLE_SCHEMA, TABLE_NAME, INDEX_NAME, SEQ_IN_INDEX",
        mysql_schema_filter("TABLE_SCHEMA", has_db)
    )
}

pub fn mysql_foreign_keys(has_db: bool) -> String {
    format!(
        "SELECT CAST(TABLE_SCHEMA AS CHAR), CAST(TABLE_NAME AS CHAR), CAST(CONSTRAINT_NAME AS CHAR), \
                CAST(COLUMN_NAME AS CHAR), CAST(REFERENCED_TABLE_SCHEMA AS CHAR), \
                CAST(REFERENCED_TABLE_NAME AS CHAR), CAST(REFERENCED_COLUMN_NAME AS CHAR) \
         FROM information_schema.KEY_COLUMN_USAGE \
         WHERE REFERENCED_TABLE_NAME IS NOT NULL AND {} \
         ORDER BY TABLE_SCHEMA, TABLE_NAME, CONSTRAINT_NAME, ORDINAL_POSITION",
        mysql_schema_filter("TABLE_SCHEMA", has_db)
    )
}

pub fn mysql_comments(has_db: bool) -> String {
    format!(
        "SELECT CAST(TABLE_SCHEMA AS CHAR), CAST(TABLE_NAME AS CHAR), CAST(TABLE_COMMENT AS CHAR) \
         FROM information_schema.TABLES \
         WHERE TABLE_COMMENT <> '' AND TABLE_COMMENT <> 'VIEW' AND {}",
        mysql_schema_filter("TABLE_SCHEMA", has_db)
    )
}

pub fn mysql_routines(has_db: bool) -> String {
    format!(
        "SELECT CAST(r.ROUTINE_SCHEMA AS CHAR), CAST(r.ROUTINE_NAME AS CHAR), \
                CAST(LOWER(r.ROUTINE_TYPE) AS CHAR), \
                CAST(CONCAT('(', IFNULL((SELECT GROUP_CONCAT(CONCAT_WS(' ', p.PARAMETER_MODE, p.PARAMETER_NAME, p.DTD_IDENTIFIER) \
                                                ORDER BY p.ORDINAL_POSITION SEPARATOR ', ') \
                                         FROM information_schema.PARAMETERS p \
                                         WHERE p.SPECIFIC_SCHEMA = r.ROUTINE_SCHEMA \
                                           AND p.SPECIFIC_NAME = r.SPECIFIC_NAME \
                                           AND p.ORDINAL_POSITION > 0), ''), ')') AS CHAR), \
                CAST(CASE WHEN r.ROUTINE_TYPE = 'FUNCTION' THEN r.DTD_IDENTIFIER END AS CHAR) \
         FROM information_schema.ROUTINES r \
         WHERE {} \
         ORDER BY r.ROUTINE_SCHEMA, r.ROUTINE_NAME",
        mysql_schema_filter("r.ROUTINE_SCHEMA", has_db)
    )
}

pub const MYSQL_LIST_DATABASES: &str =
    "SELECT CAST(SCHEMA_NAME AS CHAR), CAST(DATABASE() AS CHAR) \
                   FROM information_schema.SCHEMATA";

pub const MYSQL_USERS: &str =
    "SELECT CAST(user AS CHAR), CAST(host AS CHAR) FROM mysql.user ORDER BY user, host";

// ---------------------------------------------------------------------------
// SQL Server
// ---------------------------------------------------------------------------

pub const MSSQL_VERSION: &str = "SELECT @@VERSION";
pub const MSSQL_SCHEMA_NAME: &str = "SELECT SCHEMA_NAME()";
pub const MSSQL_DB_NAME: &str = "SELECT DB_NAME()";
/// v0.24: the session id (`backend_id`) — Still running reads what this session waits on from a second session.
pub const MSSQL_SPID: &str = "SELECT CAST(@@SPID AS int)";
/// Schema names of the current database (cross-source `source.x.table`: database or schema?).
pub const MSSQL_SCHEMA_NAMES: &str = "SELECT name FROM sys.schemas";

const SCHEMA_OK: &str =
    "{s}.name NOT IN ('sys', 'INFORMATION_SCHEMA', 'guest') AND {s}.name NOT LIKE 'db[_]%'";

pub const MSSQL_COLUMNS: &str = "SELECT c.TABLE_SCHEMA, c.TABLE_NAME, \
                CASE WHEN t.TABLE_TYPE = 'VIEW' THEN 'view' ELSE 'table' END, \
                c.COLUMN_NAME, \
                CASE \
                  WHEN c.DATA_TYPE IN ('varchar','nvarchar','char','nchar','varbinary','binary') \
                    THEN c.DATA_TYPE + '(' + CASE WHEN c.CHARACTER_MAXIMUM_LENGTH = -1 THEN 'max' \
                         ELSE CAST(c.CHARACTER_MAXIMUM_LENGTH AS varchar(10)) END + ')' \
                  WHEN c.DATA_TYPE IN ('decimal','numeric') \
                    THEN c.DATA_TYPE + '(' + CAST(c.NUMERIC_PRECISION AS varchar(10)) + ',' \
                         + CAST(c.NUMERIC_SCALE AS varchar(10)) + ')' \
                  ELSE c.DATA_TYPE END, \
                CASE WHEN c.IS_NULLABLE = 'YES' THEN '1' ELSE '0' END, \
                c.COLUMN_DEFAULT, \
                CAST(c.ORDINAL_POSITION AS varchar(10)) \
             FROM INFORMATION_SCHEMA.COLUMNS c \
             JOIN INFORMATION_SCHEMA.TABLES t \
               ON t.TABLE_SCHEMA = c.TABLE_SCHEMA AND t.TABLE_NAME = c.TABLE_NAME \
             WHERE c.TABLE_SCHEMA NOT IN ('sys', 'INFORMATION_SCHEMA', 'guest') \
               AND c.TABLE_SCHEMA NOT LIKE 'db[_]%' \
             ORDER BY c.TABLE_SCHEMA, c.TABLE_NAME, c.ORDINAL_POSITION";

pub const MSSQL_PRIMARY_KEYS: &str = "SELECT kcu.TABLE_SCHEMA, kcu.TABLE_NAME, kcu.COLUMN_NAME \
             FROM INFORMATION_SCHEMA.TABLE_CONSTRAINTS tc \
             JOIN INFORMATION_SCHEMA.KEY_COLUMN_USAGE kcu \
               ON kcu.CONSTRAINT_NAME = tc.CONSTRAINT_NAME \
              AND kcu.CONSTRAINT_SCHEMA = tc.CONSTRAINT_SCHEMA \
              AND kcu.TABLE_NAME = tc.TABLE_NAME \
             WHERE tc.CONSTRAINT_TYPE = 'PRIMARY KEY' \
             ORDER BY kcu.TABLE_SCHEMA, kcu.TABLE_NAME, kcu.ORDINAL_POSITION";

pub fn mssql_schemas() -> String {
    format!(
        "SELECT s.name FROM sys.schemas s WHERE {} ORDER BY s.name",
        SCHEMA_OK.replace("{s}", "s")
    )
}

pub fn mssql_indexes() -> String {
    format!(
        "SELECT s.name, t.name, i.name, \
                CASE WHEN i.is_unique = 1 THEN '1' ELSE '0' END, \
                CASE WHEN i.is_primary_key = 1 THEN '1' ELSE '0' END, c.name \
         FROM sys.indexes i \
         JOIN sys.tables t ON t.object_id = i.object_id \
         JOIN sys.schemas s ON s.schema_id = t.schema_id \
         JOIN sys.index_columns ic ON ic.object_id = i.object_id AND ic.index_id = i.index_id \
                                  AND ic.is_included_column = 0 \
         JOIN sys.columns c ON c.object_id = ic.object_id AND c.column_id = ic.column_id \
         WHERE i.type > 0 AND i.is_hypothetical = 0 AND i.name IS NOT NULL AND {} \
         ORDER BY s.name, t.name, i.name, ic.key_ordinal, ic.index_column_id",
        SCHEMA_OK.replace("{s}", "s")
    )
}

pub fn mssql_foreign_keys() -> String {
    format!(
        "SELECT s.name, t.name, fk.name, pc.name, rs.name, rt.name, rc.name \
         FROM sys.foreign_keys fk \
         JOIN sys.tables t ON t.object_id = fk.parent_object_id \
         JOIN sys.schemas s ON s.schema_id = t.schema_id \
         JOIN sys.foreign_key_columns fkc ON fkc.constraint_object_id = fk.object_id \
         JOIN sys.columns pc ON pc.object_id = fkc.parent_object_id AND pc.column_id = fkc.parent_column_id \
         JOIN sys.tables rt ON rt.object_id = fk.referenced_object_id \
         JOIN sys.schemas rs ON rs.schema_id = rt.schema_id \
         JOIN sys.columns rc ON rc.object_id = fkc.referenced_object_id AND rc.column_id = fkc.referenced_column_id \
         WHERE {} \
         ORDER BY s.name, t.name, fk.name, fkc.constraint_column_id",
        SCHEMA_OK.replace("{s}", "s")
    )
}

pub fn mssql_routines() -> String {
    format!(
        "SELECT s.name, o.name, CASE WHEN o.type = 'P' THEN 'procedure' ELSE 'function' END, \
                '(' + ISNULL(STUFF((SELECT ', ' + p.name + ' ' + TYPE_NAME(p.user_type_id) \
                                    FROM sys.parameters p \
                                    WHERE p.object_id = o.object_id AND p.parameter_id > 0 \
                                    ORDER BY p.parameter_id FOR XML PATH('')), 1, 2, ''), '') + ')', \
                (SELECT TYPE_NAME(p.user_type_id) FROM sys.parameters p \
                 WHERE p.object_id = o.object_id AND p.parameter_id = 0) \
         FROM sys.objects o JOIN sys.schemas s ON s.schema_id = o.schema_id \
         WHERE o.type IN ('P', 'FN', 'IF', 'TF') AND o.is_ms_shipped = 0 AND {} \
         ORDER BY s.name, o.name",
        SCHEMA_OK.replace("{s}", "s")
    )
}

pub fn mssql_sequences() -> String {
    format!(
        "SELECT s.name, q.name FROM sys.sequences q \
         JOIN sys.schemas s ON s.schema_id = q.schema_id \
         WHERE {} ORDER BY s.name, q.name",
        SCHEMA_OK.replace("{s}", "s")
    )
}

pub const MSSQL_LIST_DATABASES: &str =
    "SELECT name, CASE WHEN name = DB_NAME() THEN 1 ELSE 0 END, database_id \
                   FROM sys.databases WHERE HAS_DBACCESS(name) = 1";

pub const MSSQL_LOGINS: &str = "SELECT name, LOWER(type_desc) FROM sys.server_principals \
                   WHERE type IN ('S', 'U', 'G') AND name NOT LIKE '##%' ORDER BY name";

// ---------------------------------------------------------------------------
// SQLite
// ---------------------------------------------------------------------------

/// Read-only connections (desktop and hosted).
pub const SQLITE_QUERY_ONLY: &str = "PRAGMA query_only = ON";
pub const SQLITE_VERSION: &str = "select sqlite_version()";
/// Hosted connections and snapshots: no code from the schema, temp tables in memory.
pub const SQLITE_HARDEN: &str = "PRAGMA trusted_schema = OFF; PRAGMA temp_store = MEMORY;";
pub const SQLITE_PAGE_SIZE: &str = "PRAGMA page_size";
pub const SQLITE_TEMP_PAGE_SIZE: &str = "PRAGMA temp.page_size";
/// Hosted snapshot of a workspace database (the destination is bound).
pub const SQLITE_VACUUM_INTO: &str = "VACUUM INTO ?";
pub const SQLITE_DATABASE_LIST: &str = "PRAGMA database_list";

/// Hosted size limits: the main database may grow to `main_pages`, the temp database to `temp_pages`.
pub fn sqlite_page_limits(main_pages: u64, temp_pages: u64) -> String {
    format!(
        "PRAGMA max_page_count = {}; PRAGMA temp.max_page_count = {}",
        main_pages.max(1),
        temp_pages.max(1)
    )
}

/// Every table / view joined with its PRAGMA table_info rows.
pub const SQLITE_COLUMNS: &str =
    "SELECT m.name, m.type, p.name, p.type, p.\"notnull\", p.dflt_value, p.pk \
                   FROM sqlite_master m, pragma_table_info(m.name) p \
                   WHERE m.type IN ('table', 'view') AND m.name NOT LIKE 'sqlite\\_%' ESCAPE '\\' \
                   ORDER BY m.name, p.cid";

pub const SQLITE_INDEXES: &str = "SELECT m.name, il.name, CAST(il.\"unique\" AS TEXT), \
                              CASE WHEN il.origin = 'pk' THEN '1' ELSE '0' END, ii.name \
                       FROM sqlite_master m, pragma_index_list(m.name) il, pragma_index_info(il.name) ii \
                       WHERE m.type = 'table' AND m.name NOT LIKE 'sqlite\\_%' ESCAPE '\\' \
                       ORDER BY m.name, il.name, ii.seqno";

pub const SQLITE_FOREIGN_KEYS: &str = "SELECT m.name, fk.id, fk.\"from\", fk.\"table\", fk.\"to\" \
                      FROM sqlite_master m, pragma_foreign_key_list(m.name) fk \
                      WHERE m.type = 'table' AND m.name NOT LIKE 'sqlite\\_%' ESCAPE '\\' \
                      ORDER BY m.name, fk.id, fk.seq";

// ---------------------------------------------------------------------------
// Relations (v0.24: ERD diagram, meant for schema compare too; `relations.rs` runs them)
//
// Every foreign key of the database with its ON DELETE / ON UPDATE rules, one row per column pair in key
// order: [schema, table, constraint, ref schema, ref table, on delete, on update, column, ref column].
// SQLite: [table, id, ref table, column, ref column (NULL = the parent's primary key), on delete, on update].
// Indexes (unique / primary flags, columns in order) reuse the introspection queries above.
// ---------------------------------------------------------------------------

pub fn pg_relation_fks() -> String {
    format!(
        "SELECT n.nspname, t.relname, c.conname, rn.nspname, rt.relname, \
                c.confdeltype::text, c.confupdtype::text, a.attname, ra.attname \
         FROM pg_catalog.pg_constraint c \
         JOIN pg_catalog.pg_class t ON t.oid = c.conrelid \
         JOIN pg_catalog.pg_namespace n ON n.oid = t.relnamespace \
         JOIN pg_catalog.pg_class rt ON rt.oid = c.confrelid \
         JOIN pg_catalog.pg_namespace rn ON rn.oid = rt.relnamespace \
         CROSS JOIN LATERAL unnest(c.conkey, c.confkey) WITH ORDINALITY AS k(attnum, rattnum, ord) \
         JOIN pg_catalog.pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k.attnum \
         JOIN pg_catalog.pg_attribute ra ON ra.attrelid = c.confrelid AND ra.attnum = k.rattnum \
         WHERE c.contype = 'f' AND {} \
         ORDER BY n.nspname, t.relname, c.conname, k.ord",
        NOT_SYSTEM
    )
}

pub fn mysql_relation_fks(has_db: bool) -> String {
    format!(
        "SELECT CAST(k.TABLE_SCHEMA AS CHAR), CAST(k.TABLE_NAME AS CHAR), CAST(k.CONSTRAINT_NAME AS CHAR), \
                CAST(k.REFERENCED_TABLE_SCHEMA AS CHAR), CAST(k.REFERENCED_TABLE_NAME AS CHAR), \
                CAST(r.DELETE_RULE AS CHAR), CAST(r.UPDATE_RULE AS CHAR), \
                CAST(k.COLUMN_NAME AS CHAR), CAST(k.REFERENCED_COLUMN_NAME AS CHAR) \
         FROM information_schema.KEY_COLUMN_USAGE k \
         JOIN information_schema.REFERENTIAL_CONSTRAINTS r \
           ON r.CONSTRAINT_SCHEMA = k.CONSTRAINT_SCHEMA AND r.CONSTRAINT_NAME = k.CONSTRAINT_NAME \
          AND r.TABLE_NAME = k.TABLE_NAME \
         WHERE k.REFERENCED_TABLE_NAME IS NOT NULL AND {} \
         ORDER BY k.TABLE_SCHEMA, k.TABLE_NAME, k.CONSTRAINT_NAME, k.ORDINAL_POSITION",
        mysql_schema_filter("k.TABLE_SCHEMA", has_db)
    )
}

pub fn mssql_relation_fks() -> String {
    format!(
        "SELECT s.name, t.name, fk.name, rs.name, rt.name, \
                fk.delete_referential_action_desc, fk.update_referential_action_desc, pc.name, rc.name \
         FROM sys.foreign_keys fk \
         JOIN sys.tables t ON t.object_id = fk.parent_object_id \
         JOIN sys.schemas s ON s.schema_id = t.schema_id \
         JOIN sys.foreign_key_columns fkc ON fkc.constraint_object_id = fk.object_id \
         JOIN sys.columns pc ON pc.object_id = fkc.parent_object_id AND pc.column_id = fkc.parent_column_id \
         JOIN sys.tables rt ON rt.object_id = fk.referenced_object_id \
         JOIN sys.schemas rs ON rs.schema_id = rt.schema_id \
         JOIN sys.columns rc ON rc.object_id = fkc.referenced_object_id AND rc.column_id = fkc.referenced_column_id \
         WHERE {} \
         ORDER BY s.name, t.name, fk.name, fkc.constraint_column_id",
        SCHEMA_OK.replace("{s}", "s")
    )
}

pub const SQLITE_RELATION_FKS: &str =
    "SELECT m.name, fk.id, fk.\"table\", fk.\"from\", fk.\"to\", fk.on_delete, fk.on_update \
                      FROM sqlite_master m, pragma_foreign_key_list(m.name) fk \
                      WHERE m.type = 'table' AND m.name NOT LIKE 'sqlite\\_%' ESCAPE '\\' \
                      ORDER BY m.name, fk.id, fk.seq";

/// A foreign key rule as the catalog reports it → `NO ACTION` / `RESTRICT` / `CASCADE` / `SET NULL` /
/// `SET DEFAULT`: PostgreSQL's one-letter `confdeltype` codes, SQL Server's `SET_NULL` style, MySQL / SQLite
/// words. Missing → `NO ACTION`.
pub fn fk_rule(raw: Option<&str>) -> String {
    match raw.map(str::trim).unwrap_or("") {
        "" | "a" => "NO ACTION".to_string(),
        "r" => "RESTRICT".to_string(),
        "c" => "CASCADE".to_string(),
        "n" => "SET NULL".to_string(),
        "d" => "SET DEFAULT".to_string(),
        other => other
            .replace('_', " ")
            .split_whitespace()
            .collect::<Vec<_>>()
            .join(" ")
            .to_ascii_uppercase(),
    }
}

#[cfg(test)]
#[path = "catalog_tests.rs"]
mod tests;
