use super::*;
use crate::fedsql::{Dialect, Name};
use crate::model::ColumnMeta;
use serde_json::json;

fn n(text: &str, quoted: bool) -> Name {
    Name {
        text: text.to_string(),
        quoted,
    }
}

#[test]
fn quoting_keeps_meaning_per_dialect() {
    assert_eq!(quote_raw(Dialect::Mysql, "a`b"), "`a``b`");
    assert_eq!(quote_raw(Dialect::Mssql, "a]b"), "[a]]b]");
    assert_eq!(quote_raw(Dialect::Postgres, "a\"b"), "\"a\"\"b\"");
    assert_eq!(quote_raw(Dialect::Sqlite, "x"), "\"x\"");
    assert_eq!(
        quote_name(Dialect::Postgres, &n("Users", false)),
        "\"users\""
    );
    assert_eq!(
        quote_name(Dialect::Postgres, &n("Users", true)),
        "\"Users\""
    );
    assert_eq!(quote_name(Dialect::Mysql, &n("Users", false)), "`Users`");
}

#[test]
fn pull_statements_are_plain_selects() {
    let cols = [n("id", false), n("Na`me", true)];
    assert_eq!(
        pull_sql(
            Dialect::Mysql,
            Some(&cols),
            None,
            &n("t", false),
            &["`id` > 5".to_string(), "`id` < 9".to_string()]
        ),
        "SELECT `id`, `Na``me` FROM `t` WHERE (`id` > 5) AND (`id` < 9)"
    );
    assert_eq!(
        pull_sql(
            Dialect::Postgres,
            None,
            Some(&n("Sales", false)),
            &n("Orders", true),
            &[]
        ),
        "SELECT * FROM \"sales\".\"Orders\""
    );
    assert_eq!(
        pull_sql(
            Dialect::Mssql,
            Some(&[]),
            Some(&n("dbo", false)),
            &n("x]y", true),
            &[]
        ),
        "SELECT * FROM [dbo].[x]]y]"
    );
    // Hostile names stay quoted identifiers.
    let evil = n("t\"; DROP TABLE x; --", true);
    assert_eq!(
        pull_sql(Dialect::Sqlite, None, None, &evil, &[]),
        "SELECT * FROM \"t\"\"; DROP TABLE x; --\""
    );
}

#[test]
fn in_memory_load_statements() {
    assert_eq!(
        create_table_sql(
            "pg.public.t",
            &["id".into(), "na\"me".into(), "x".into()],
            &["INTEGER", "TEXT", ""]
        ),
        "CREATE TABLE \"pg.public.t\" (\"id\" INTEGER, \"na\"\"me\" TEXT, \"x\")"
    );
    assert_eq!(
        create_table_sql("t", &["a".into()], &[]),
        "CREATE TABLE \"t\" (\"a\")"
    );
    assert_eq!(
        insert_sql("t", 2, 3),
        "INSERT INTO \"t\" VALUES (?, ?), (?, ?), (?, ?)"
    );
    assert_eq!(rows_per_insert(1), MAX_ROWS_PER_INSERT);
    assert_eq!(rows_per_insert(0), MAX_ROWS_PER_INSERT);
    assert_eq!(rows_per_insert(100), 320);
    assert_eq!(rows_per_insert(40_000), 1);
    for ncols in [1usize, 7, 64, 1000, 32_000] {
        assert!(rows_per_insert(ncols) * ncols <= SQLITE_MAX_VARS || rows_per_insert(ncols) == 1);
    }
}

#[test]
fn column_types_from_values_and_source_types() {
    let rows = vec![
        vec![
            json!(1),
            json!(1.5),
            json!("a"),
            json!(null),
            json!("12.50"),
            json!(true),
            json!([1]),
        ],
        vec![
            json!(2),
            json!(2),
            json!("b"),
            json!(null),
            json!("3"),
            json!(false),
            json!(null),
        ],
    ];
    assert_eq!(column_type(&rows, 0, "int4"), "INTEGER");
    assert_eq!(column_type(&rows, 1, "float8"), "REAL");
    assert_eq!(column_type(&rows, 2, "text"), "TEXT");
    assert_eq!(column_type(&rows, 3, "int8"), "INTEGER");
    assert_eq!(column_type(&rows, 3, "numeric(10,2)"), "NUMERIC");
    assert_eq!(column_type(&rows, 3, "double precision"), "REAL");
    assert_eq!(column_type(&rows, 3, "BIT"), "INTEGER");
    assert_eq!(column_type(&rows, 3, "varchar"), "TEXT");
    assert_eq!(column_type(&rows, 4, "numeric"), "NUMERIC");
    assert_eq!(column_type(&rows, 4, "varchar"), "TEXT");
    assert_eq!(column_type(&rows, 5, "bool"), "INTEGER");
    assert_eq!(column_type(&rows, 6, "json"), "");
    assert_eq!(column_type(&rows, 9, "int"), "INTEGER");
    let mixed = vec![vec![json!(1)], vec![json!("x")]];
    assert_eq!(column_type(&mixed, 0, "sql_variant"), "");
    let big = vec![vec![json!(18_446_744_073_709_551_615_u64)]];
    assert_eq!(column_type(&big, 0, "numeric"), "INTEGER");
}

#[test]
fn unique_column_names() {
    let c = |name: &str| ColumnMeta {
        name: name.to_string(),
        type_name: "int".to_string(),
    };
    assert_eq!(
        unique_columns(&[c("id"), c("ID"), c(""), c("id_2"), c(" ")]),
        vec!["id", "ID_2", "column3", "id_2_2", "column5"]
    );
}
