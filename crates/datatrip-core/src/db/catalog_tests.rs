use super::*;
use crate::sqlguard::{read_only_statement, GuardDialect};

fn pg_queries() -> Vec<String> {
    let mut v = vec![
        pg_columns(),
        pg_primary_keys(),
        pg_schemas(),
        pg_indexes(),
        pg_foreign_keys(),
        pg_comments(),
        pg_routines(160_000),
        pg_routines(90_600),
        pg_sequences(),
    ];
    for q in [
        PG_SERVER_VERSION,
        PG_SERVER_VERSION_NUM,
        PG_CURRENT_SCHEMA,
        PG_CURRENT_DATABASE,
        PG_BACKEND_PID,
        PG_SCHEMA_NAMES,
        PG_LIST_DATABASES,
        PG_ROLES,
        PG_TABLESPACES,
    ] {
        v.push(q.to_string());
    }
    v
}

fn mysql_queries() -> Vec<String> {
    let mut v = Vec::new();
    for has_db in [true, false] {
        v.extend([
            mysql_columns(has_db),
            mysql_primary_keys(has_db),
            mysql_indexes(has_db),
            mysql_foreign_keys(has_db),
            mysql_comments(has_db),
            mysql_routines(has_db),
        ]);
    }
    for q in [
        MYSQL_VERSION,
        MYSQL_DATABASE,
        MYSQL_CONNECTION_ID,
        MYSQL_LIST_DATABASES,
        MYSQL_USERS,
    ] {
        v.push(q.to_string());
    }
    v
}

fn mssql_queries() -> Vec<String> {
    let mut v = vec![
        mssql_schemas(),
        mssql_indexes(),
        mssql_foreign_keys(),
        mssql_routines(),
        mssql_sequences(),
    ];
    for q in [
        MSSQL_VERSION,
        MSSQL_SCHEMA_NAME,
        MSSQL_DB_NAME,
        MSSQL_SPID,
        MSSQL_SCHEMA_NAMES,
        MSSQL_COLUMNS,
        MSSQL_PRIMARY_KEYS,
        MSSQL_LIST_DATABASES,
        MSSQL_LOGINS,
    ] {
        v.push(q.to_string());
    }
    v
}

#[test]
fn catalog_queries_are_single_read_only_statements() {
    let sets = [
        (GuardDialect::Postgres, pg_queries()),
        (GuardDialect::Mysql, mysql_queries()),
        (GuardDialect::Mssql, mssql_queries()),
        (
            GuardDialect::Sqlite,
            vec![
                SQLITE_VERSION.to_string(),
                SQLITE_COLUMNS.to_string(),
                SQLITE_INDEXES.to_string(),
                SQLITE_FOREIGN_KEYS.to_string(),
            ],
        ),
    ];
    for (d, queries) in sets {
        for q in queries {
            assert!(!q.contains(';'), "{}", q);
            let up = q.trim_start().to_ascii_uppercase();
            assert!(up.starts_with("SELECT") || up.starts_with("SHOW"), "{}", q);
            assert!(read_only_statement(d, &q), "{:?} guard refuses: {}", d, q);
        }
    }
}

#[test]
fn version_dependent_and_filtered_queries() {
    assert_eq!(pg_routines(110_000), pg_routines_11());
    assert_eq!(pg_routines(170_002), pg_routines_11());
    assert_eq!(pg_routines(109_999), pg_routines_10());
    assert!(pg_routines_11().contains("p.prokind IN ('f', 'p')"));
    assert!(pg_routines_10().contains("NOT p.proisagg"));
    for q in [
        pg_columns(),
        pg_primary_keys(),
        pg_schemas(),
        pg_indexes(),
        pg_foreign_keys(),
        pg_comments(),
        pg_routines_11(),
        pg_sequences(),
    ] {
        assert!(q.contains("n.nspname NOT IN ('pg_catalog', 'information_schema')"));
    }
    assert!(pg_sequences().contains("dep.objid = c.oid AND dep.deptype = 'e'"));
    assert!(pg_routines_11().contains("dep.objid = p.oid AND dep.deptype = 'e'"));
    assert_eq!(
        mysql_schema_filter("c.TABLE_SCHEMA", true),
        "c.TABLE_SCHEMA = DATABASE()"
    );
    assert_eq!(
        mysql_schema_filter("TABLE_SCHEMA", false),
        "TABLE_SCHEMA NOT IN ('information_schema', 'mysql', 'performance_schema', 'sys')"
    );
    assert!(mysql_columns(true).contains("WHERE c.TABLE_SCHEMA = DATABASE()"));
    assert!(mysql_routines(false).contains("WHERE r.ROUTINE_SCHEMA NOT IN ("));
    for q in [
        mssql_schemas(),
        mssql_indexes(),
        mssql_foreign_keys(),
        mssql_routines(),
        mssql_sequences(),
    ] {
        assert!(q.contains(
            "s.name NOT IN ('sys', 'INFORMATION_SCHEMA', 'guest') AND s.name NOT LIKE 'db[_]%'"
        ));
    }
}

#[test]
fn session_statements() {
    assert_eq!(
        PG_READ_ONLY_SESSION,
        "SET SESSION CHARACTERISTICS AS TRANSACTION READ ONLY"
    );
    assert_eq!(MYSQL_READ_ONLY_SESSION, "SET SESSION TRANSACTION READ ONLY");
    assert_eq!(SQLITE_QUERY_ONLY, "PRAGMA query_only = ON");
    assert_eq!(
        sqlite_page_limits(4096, 16_384),
        "PRAGMA max_page_count = 4096; PRAGMA temp.max_page_count = 16384"
    );
    assert_eq!(
        sqlite_page_limits(0, 0),
        "PRAGMA max_page_count = 1; PRAGMA temp.max_page_count = 1"
    );
    assert!(SQLITE_HARDEN.contains("trusted_schema = OFF"));
    assert_eq!(SQLITE_VACUUM_INTO, "VACUUM INTO ?");
    assert_eq!(SQLITE_DATABASE_LIST, "PRAGMA database_list");
    assert_eq!(SQLITE_PAGE_SIZE, "PRAGMA page_size");
    assert_eq!(SQLITE_TEMP_PAGE_SIZE, "PRAGMA temp.page_size");
}

#[test]
fn relation_queries_are_single_read_only_statements() {
    let sets = [
        (GuardDialect::Postgres, vec![pg_relation_fks()]),
        (
            GuardDialect::Mysql,
            vec![mysql_relation_fks(true), mysql_relation_fks(false)],
        ),
        (GuardDialect::Mssql, vec![mssql_relation_fks()]),
        (GuardDialect::Sqlite, vec![SQLITE_RELATION_FKS.to_string()]),
    ];
    for (d, queries) in sets {
        for q in queries {
            assert!(!q.contains(';'), "{}", q);
            assert!(q.trim_start().starts_with("SELECT"), "{}", q);
            assert!(read_only_statement(d, &q), "{:?} guard refuses: {}", d, q);
        }
    }
    // Same filters as the introspection queries; key order and rules selected.
    assert!(pg_relation_fks().contains("n.nspname NOT IN ('pg_catalog', 'information_schema')"));
    assert!(pg_relation_fks().contains("c.confdeltype::text, c.confupdtype::text"));
    assert!(pg_relation_fks().ends_with("ORDER BY n.nspname, t.relname, c.conname, k.ord"));
    assert!(mysql_relation_fks(true)
        .contains("WHERE k.REFERENCED_TABLE_NAME IS NOT NULL AND k.TABLE_SCHEMA = DATABASE()"));
    assert!(mysql_relation_fks(false).contains("k.TABLE_SCHEMA NOT IN ('information_schema'"));
    assert!(mysql_relation_fks(true)
        .contains("CAST(r.DELETE_RULE AS CHAR), CAST(r.UPDATE_RULE AS CHAR)"));
    assert!(mssql_relation_fks().contains(
        "s.name NOT IN ('sys', 'INFORMATION_SCHEMA', 'guest') AND s.name NOT LIKE 'db[_]%'"
    ));
    assert!(mssql_relation_fks().contains("fk.delete_referential_action_desc"));
    assert!(SQLITE_RELATION_FKS.contains("fk.on_delete, fk.on_update"));
}

#[test]
fn foreign_key_rules_are_normalised() {
    assert_eq!(fk_rule(None), "NO ACTION");
    assert_eq!(fk_rule(Some("")), "NO ACTION");
    // PostgreSQL confdeltype / confupdtype codes
    assert_eq!(fk_rule(Some("a")), "NO ACTION");
    assert_eq!(fk_rule(Some("r")), "RESTRICT");
    assert_eq!(fk_rule(Some("c")), "CASCADE");
    assert_eq!(fk_rule(Some("n")), "SET NULL");
    assert_eq!(fk_rule(Some("d")), "SET DEFAULT");
    // SQL Server
    assert_eq!(fk_rule(Some("NO_ACTION")), "NO ACTION");
    assert_eq!(fk_rule(Some("SET_DEFAULT")), "SET DEFAULT");
    // MySQL / MariaDB / SQLite
    assert_eq!(fk_rule(Some(" set  null ")), "SET NULL");
    assert_eq!(fk_rule(Some("CASCADE")), "CASCADE");
    assert_eq!(fk_rule(Some("RESTRICT")), "RESTRICT");
}
