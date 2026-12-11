use super::*;
use crate::schema_model::ALL_PARTS;
use crate::sqlguard::{read_only_statement, GuardDialect};

fn guard(d: Dialect) -> GuardDialect {
    match d {
        Dialect::Postgres => GuardDialect::Postgres,
        Dialect::Mysql => GuardDialect::Mysql,
        Dialect::Mssql => GuardDialect::Mssql,
        Dialect::Sqlite => GuardDialect::Sqlite,
    }
}

const HOSTILE: &[&str] = &[
    "public",
    "o'neil",
    "back\\slash",
    "x'; DROP TABLE t; --",
    "\"quoted\"",
    "a]b`c",
    "ünï",
];

fn infos() -> Vec<ServerInfo> {
    vec![
        ServerInfo {
            pg_version: 160_004,
            mariadb: false,
        },
        ServerInfo {
            pg_version: 110_000,
            mariadb: true,
        },
        ServerInfo {
            pg_version: 100_000,
            mariadb: false,
        },
        ServerInfo {
            pg_version: 90_600,
            mariadb: false,
        },
    ]
}

#[test]
fn every_snapshot_statement_is_one_read_only_select() {
    let mut count = 0;
    for d in [
        Dialect::Postgres,
        Dialect::Mysql,
        Dialect::Mssql,
        Dialect::Sqlite,
    ] {
        for info in infos() {
            for part in ALL_PARTS {
                for schema in HOSTILE {
                    for q in part_queries(d, part, schema, info) {
                        assert!(
                            q.trim_start().starts_with("SELECT"),
                            "{:?} {}: {}",
                            d,
                            part,
                            q
                        );
                        assert!(
                            read_only_statement(guard(d), &q),
                            "{:?} {} guard refuses: {}",
                            d,
                            part,
                            q
                        );
                        count += 1;
                    }
                }
            }
        }
    }
    assert!(count > 300, "{}", count);
    assert!(read_only_statement(GuardDialect::Postgres, PG_VERSION));
    assert!(read_only_statement(GuardDialect::Mysql, MYSQL_VERSION));
    assert!(read_only_statement(GuardDialect::Mssql, MSSQL_VERSION));
}

#[test]
fn the_schema_only_enters_as_a_literal() {
    assert_eq!(lit(Dialect::Postgres, "o'neil"), "'o''neil'");
    assert_eq!(lit(Dialect::Postgres, "a\\b"), "E'a\\\\b'");
    assert_eq!(lit(Dialect::Mysql, "a\\'b"), "'a\\\\''b'");
    assert_eq!(lit(Dialect::Mssql, "o'neil"), "N'o''neil'");
    assert_eq!(lit(Dialect::Sqlite, "o'neil"), "'o''neil'");
    assert_eq!(sqlite_ident("a\"b"), "\"a\"\"b\"");
    let q = part_queries(
        Dialect::Postgres,
        PART_TABLES,
        "x'; DROP TABLE t; --",
        ServerInfo {
            pg_version: 160_000,
            mariadb: false,
        },
    );
    assert!(q[0].contains("n.nspname = 'x''; DROP TABLE t; --'"));
    let q = part_queries(Dialect::Mysql, PART_VIEWS, "db`x", ServerInfo::default());
    assert!(q[0].contains("TABLE_SCHEMA = 'db`x'"));
    let q = part_queries(Dialect::Mssql, PART_ROUTINES, "dbo", ServerInfo::default());
    assert!(q[0].contains("s.name = N'dbo'"));
    let q = part_queries(Dialect::Sqlite, PART_TABLES, "main", ServerInfo::default());
    assert!(q[0].contains("FROM \"main\".sqlite_master"));
    assert!(q[1].contains("pragma_table_xinfo(m.name, 'main')"));
}

#[test]
fn parts_per_engine_and_version() {
    let new = ServerInfo {
        pg_version: 160_000,
        mariadb: false,
    };
    let old = ServerInfo {
        pg_version: 90_600,
        mariadb: false,
    };
    let n = |d, p, i| part_queries(d, p, "s", i).len();
    assert_eq!(n(Dialect::Postgres, PART_TABLES, new), 1);
    assert_eq!(n(Dialect::Postgres, PART_VIEWS, new), 3);
    assert_eq!(n(Dialect::Postgres, PART_SEQUENCES, new), 1);
    assert_eq!(n(Dialect::Postgres, PART_SEQUENCES, old), 0);
    assert_eq!(n(Dialect::Postgres, "nope", new), 0);
    assert_eq!(n(Dialect::Mysql, PART_CONSTRAINTS, new), 3);
    assert_eq!(n(Dialect::Mysql, PART_SEQUENCES, new), 0);
    assert_eq!(n(Dialect::Mssql, PART_CONSTRAINTS, new), 3);
    assert_eq!(n(Dialect::Mssql, PART_VIEWS, new), 2);
    assert_eq!(n(Dialect::Mssql, "nope", new), 0);
    assert_eq!(n(Dialect::Sqlite, PART_TABLES, new), 2);
    assert_eq!(n(Dialect::Sqlite, PART_TRIGGERS, new), 1);
    assert_eq!(n(Dialect::Sqlite, PART_ROUTINES, new), 0);
    // version dependent columns
    let t16 = &part_queries(Dialect::Postgres, PART_TABLES, "s", new)[0];
    let t9 = &part_queries(Dialect::Postgres, PART_TABLES, "s", old)[0];
    assert!(t16.contains("a.attidentity::text") && t16.contains("a.attgenerated::text"));
    assert!(t16.contains("NOT c.relispartition") && !t9.contains("relispartition"));
    assert!(!t9.contains("pg_get_partkeydef") && t9.contains("''"));
    let r16 = &part_queries(Dialect::Postgres, PART_ROUTINES, "s", new)[0];
    let r9 = &part_queries(Dialect::Postgres, PART_ROUTINES, "s", old)[0];
    assert!(r16.contains("p.prokind IN ('f', 'p')"));
    assert!(r9.contains("NOT p.proisagg"));
    // MariaDB check constraints are per table
    let maria = ServerInfo {
        pg_version: 0,
        mariadb: true,
    };
    assert!(
        part_queries(Dialect::Mysql, PART_CONSTRAINTS, "s", maria)[2]
            .contains("cc.TABLE_NAME = tc.TABLE_NAME")
    );
    assert!(!part_queries(Dialect::Mysql, PART_CONSTRAINTS, "s", new)[2].contains("cc.TABLE_NAME"));
}
