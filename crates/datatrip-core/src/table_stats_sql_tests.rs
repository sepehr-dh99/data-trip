use super::*;
use crate::sqlguard::{read_only_statement, GuardDialect};

fn hostile() -> Vec<String> {
    vec![
        "public".into(),
        "it's".into(),
        "x'; DROP TABLE t; --".into(),
        "x\\'; DROP TABLE t; -- ".into(),
        "trailing\\".into(),
        "a\"b`c]d[e".into(),
        "$$ $q$".into(),
        "/* open".into(),
        "new\nline".into(),
        "\u{65e5}\u{672c} \u{1F600}".into(),
        "".into(),
    ]
}

fn opt(s: &str) -> Option<String> {
    Some(s.to_string())
}

#[test]
fn literals() {
    assert_eq!(lit(StatsDialect::Mysql, "a'b\\c"), "'a''b\\\\c'");
    assert_eq!(lit(StatsDialect::Mssql, "o'k"), "N'o''k'");
    assert_eq!(lit(StatsDialect::Postgres, "it's"), "'it''s'");
    assert_eq!(lit(StatsDialect::Postgres, "a\\b'"), "E'a\\\\b'''");
    assert_eq!(lit(StatsDialect::Sqlite, "x'"), "'x'''");
}

#[test]
fn queries_per_dialect() {
    let pg = pg_table_stats(None);
    assert!(pg.contains("pg_catalog.pg_total_relation_size(c.oid)"));
    assert!(pg.contains("pg_catalog.pg_stat_user_tables"));
    assert!(pg.contains("c.reltuples < 0"));
    assert!(!pg.contains("n.nspname = '"));
    assert!(pg_table_stats(Some("sales")).contains(" AND n.nspname = 'sales' ORDER BY"));
    let my = mysql_table_stats(None);
    assert!(my.contains("TABLE_SCHEMA = DATABASE()"));
    assert!(my.contains("DATA_LENGTH + INDEX_LENGTH"));
    assert!(mysql_table_stats(Some("shop")).contains("TABLE_SCHEMA = 'shop'"));
    assert!(mysql_analyze_times(None).contains("database_name = DATABASE()"));
    assert!(mysql_analyze_times(Some("s")).contains("database_name = 's'"));
    let ms = mssql_table_stats(None);
    assert!(ms.contains("sys.dm_db_partition_stats"));
    assert!(ms.contains("sys.allocation_units"));
    assert!(!ms.contains("sc.name = N'"));
    assert!(mssql_table_stats(Some("dbo")).contains("AND sc.name = N'dbo'"));
    let fb = mssql_table_stats_fallback(Some("dbo"));
    assert!(fb.contains("FROM sys.partitions p") && !fb.contains("dm_db_partition_stats"));
    assert!(mssql_table_stats_fallback(None).contains("is_ms_shipped = 0 ORDER BY"));
}

/// Every query is one read-only statement whatever schema name it carries.
#[test]
fn hostile_schemas_stay_literals_and_read_only() {
    for s in hostile() {
        let cases = [
            (GuardDialect::Postgres, pg_table_stats(Some(&s))),
            (GuardDialect::Mysql, mysql_table_stats(Some(&s))),
            (GuardDialect::Mysql, mysql_analyze_times(Some(&s))),
            (GuardDialect::Mssql, mssql_table_stats(Some(&s))),
            (GuardDialect::Mssql, mssql_table_stats_fallback(Some(&s))),
        ];
        for (d, q) in cases {
            assert!(read_only_statement(d, &q), "{:?} refused: {}", d, q);
        }
    }
    for (d, q) in [
        (GuardDialect::Postgres, pg_table_stats(None)),
        (GuardDialect::Mysql, mysql_table_stats(None)),
        (GuardDialect::Mysql, mysql_analyze_times(None)),
        (GuardDialect::Mssql, mssql_table_stats(None)),
        (GuardDialect::Mssql, mssql_table_stats_fallback(None)),
        (GuardDialect::Sqlite, SQLITE_TABLES.to_string()),
        (GuardDialect::Sqlite, SQLITE_HAS_STAT1.to_string()),
        (GuardDialect::Sqlite, SQLITE_STAT1_ROWS.to_string()),
    ] {
        assert!(read_only_statement(d, &q), "{:?} refused: {}", d, q);
    }
}

#[test]
fn counts() {
    assert_eq!(parse_count(Some("42")), Some(42));
    assert_eq!(parse_count(Some(" 1e+06 ")), Some(1_000_000));
    assert_eq!(parse_count(Some("12.6")), Some(13));
    assert_eq!(parse_count(Some("-1")), None);
    assert_eq!(parse_count(Some("NaN")), None);
    assert_eq!(parse_count(Some("1e30")), None);
    assert_eq!(parse_count(Some("x")), None);
    assert_eq!(parse_count(None), None);
}

#[test]
fn epochs() {
    assert_eq!(iso_from_epoch(0), "1970-01-01T00:00:00Z");
    assert_eq!(iso_from_epoch(951_782_400), "2000-02-29T00:00:00Z");
    assert_eq!(iso_from_epoch(1_796_721_240), "2026-12-08T09:14:00Z");
    assert_eq!(iso_from_epoch(-1), "1969-12-31T23:59:59Z");
    assert_eq!(iso_from_epoch(4_107_542_399), "2100-02-28T23:59:59Z");
    assert_eq!(
        parse_epoch(Some("1796721240.75")),
        opt("2026-12-08T09:14:00Z")
    );
    assert_eq!(parse_epoch(Some("inf")), None);
    assert_eq!(parse_epoch(Some("1e20")), None);
    assert_eq!(parse_epoch(Some("")), None);
    assert_eq!(parse_epoch(None), None);
}

#[test]
fn rows_decode() {
    let rows = vec![
        vec![
            opt("public"),
            opt("orders"),
            opt("83000000"),
            opt("4096"),
            opt("1796721240"),
            None,
        ],
        vec![opt("public"), None, opt("1"), None, None, None],
        vec![None, opt("t"), None, None, None, opt("0")],
        vec![opt("s"), opt("short")],
    ];
    let s = stat_rows(&rows);
    assert_eq!(s.len(), 3);
    assert_eq!(
        s[0],
        StatRow {
            schema: "public".into(),
            name: "orders".into(),
            rows: Some(83_000_000),
            total_bytes: Some(4096),
            last_analyze: opt("2026-12-08T09:14:00Z"),
            last_autoanalyze: None,
        }
    );
    assert_eq!(s[1].schema, "");
    assert_eq!(s[1].rows, None);
    assert_eq!(s[1].last_autoanalyze, opt("1970-01-01T00:00:00Z"));
    assert_eq!(s[2].rows, None);
    assert_eq!(s[2].total_bytes, None);

    let mut m = stat_rows(&[
        vec![opt("shop"), opt("a"), opt("1"), opt("2"), None, None],
        vec![opt("shop"), opt("b"), opt("1"), opt("2"), None, None],
    ]);
    merge_analyze_times(
        &mut m,
        &[
            vec![opt("shop"), opt("b"), opt("0")],
            vec![opt("shop"), opt("gone"), opt("0")],
            vec![opt("other"), opt("a"), opt("0")],
            vec![opt("shop"), None, opt("0")],
            vec![None, opt("a"), opt("0")],
        ],
    );
    assert_eq!(m[0].last_analyze, None);
    assert_eq!(m[1].last_analyze, opt("1970-01-01T00:00:00Z"));
}

#[test]
fn sqlite_rows() {
    assert!(sqlite_has_stat1(&[vec![opt("1")]]));
    assert!(!sqlite_has_stat1(&[vec![opt("0")]]));
    assert!(!sqlite_has_stat1(&[vec![None]]));
    assert!(!sqlite_has_stat1(&[]));
    let tables = vec![vec![opt("a")], vec![opt("b")], vec![None]];
    let s = sqlite_stat_rows(&tables, &[vec![opt("b"), opt("12")], vec![None, opt("3")]]);
    assert_eq!(s.len(), 2);
    assert_eq!(s[0].schema, "main");
    assert_eq!(s[0].rows, None);
    assert_eq!(s[1].rows, Some(12));
    assert_eq!(s[1].total_bytes, None);
    assert!(sqlite_stat_rows(&tables, &[])
        .iter()
        .all(|r| r.rows.is_none()));
}
