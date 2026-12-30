use super::*;
use crate::model::{Driver, EditKind, RowEdit};
use serde_json::{json, Value};
use std::collections::BTreeMap;

const SQL_DRIVERS: [Driver; 4] = [
    Driver::Postgres,
    Driver::Mysql,
    Driver::Sqlite,
    Driver::Mssql,
];

fn edit(
    kind: EditKind,
    schema: Option<&str>,
    table: &str,
    key: &[(&str, Value)],
    changes: &[(&str, Value)],
    types: &[(&str, &str)],
) -> RowEdit {
    let map = |xs: &[(&str, Value)]| -> BTreeMap<String, Value> {
        xs.iter().map(|(k, v)| (k.to_string(), v.clone())).collect()
    };
    RowEdit {
        kind,
        schema: schema.map(str::to_string),
        table: table.to_string(),
        key: map(key),
        changes: map(changes),
        column_types: types
            .iter()
            .map(|(k, v)| (k.to_string(), v.to_string()))
            .collect(),
        defaults: Vec::new(),
    }
}

/// Reverses `quote_ident` (for round-trip checks).
fn unquote(d: Driver, q: &str) -> String {
    let (open, close) = match d {
        Driver::Mysql => ('`', '`'),
        Driver::Mssql => ('[', ']'),
        _ => ('"', '"'),
    };
    assert!(q.starts_with(open) && q.ends_with(close), "{}", q);
    let inner = &q[open.len_utf8()..q.len() - close.len_utf8()];
    // Every close char inside must be doubled.
    let doubled: String = [close, close].iter().collect();
    assert!(
        !inner.replace(&doubled, "").contains(close),
        "undoubled close in {}",
        q
    );
    inner.replace(&doubled, &close.to_string())
}

fn hostile_names() -> Vec<String> {
    vec![
        "plain".into(),
        "Mixed Case".into(),
        "select".into(),
        "order".into(),
        "a\"b".into(),
        "a\"\"b\"".into(),
        "x]y".into(),
        "]]".into(),
        "[x]".into(),
        "a`b".into(),
        "``".into(),
        "it's".into(),
        "back\\slash\\".into(),
        "semi;colon".into(),
        "-- comment".into(),
        "/* block */".into(),
        "$$dollar$$".into(),
        "new\nline\r\n".into(),
        "nul\u{0}byte".into(),
        "\u{65e5}\u{672c}\u{8a9e} \u{1F600}".into(),
        " lead and trail ".into(),
        "".into(),
        "x".repeat(10_000),
    ]
}

#[test]
fn transaction_statements_per_driver() {
    let cases = [
        (
            Driver::Postgres,
            "BEGIN",
            "SAVEPOINT dt_edits",
            "ROLLBACK TO SAVEPOINT dt_edits",
        ),
        (
            Driver::Mysql,
            "START TRANSACTION",
            "SAVEPOINT dt_edits",
            "ROLLBACK TO SAVEPOINT dt_edits",
        ),
        (
            Driver::Sqlite,
            "BEGIN",
            "SAVEPOINT dt_edits",
            "ROLLBACK TO SAVEPOINT dt_edits",
        ),
        (
            Driver::Mssql,
            "BEGIN TRANSACTION",
            "SAVE TRANSACTION dt_edits",
            "ROLLBACK TRANSACTION dt_edits",
        ),
    ];
    for (d, begin, save, back) in cases {
        assert_eq!(begin_sql(d), begin);
        assert_eq!(savepoint_sql(d), save);
        assert_eq!(rollback_to_sql(d), back);
    }
    assert_eq!(begin_sql(Driver::Redis), "");
    assert_eq!(begin_sql(Driver::Kafka), "");
    assert_eq!(commit_sql(Driver::Mssql), "COMMIT TRANSACTION");
    assert_eq!(rollback_sql(Driver::Mssql), "ROLLBACK TRANSACTION");
    assert_eq!(release_sql(Driver::Mssql), None);
    for d in [Driver::Postgres, Driver::Mysql, Driver::Sqlite] {
        assert_eq!(commit_sql(d), "COMMIT");
        assert_eq!(rollback_sql(d), "ROLLBACK");
        assert_eq!(release_sql(d), Some("RELEASE SAVEPOINT dt_edits"));
    }
}

#[test]
fn identifiers_are_quoted_and_round_trip() {
    for d in SQL_DRIVERS
        .iter()
        .copied()
        .chain([Driver::Redis, Driver::Kafka])
    {
        for name in hostile_names() {
            let q = quote_ident(d, &name);
            assert_eq!(unquote(d, &q), name, "{:?}", d);
        }
    }
    assert_eq!(quote_ident(Driver::Postgres, "a\"b"), "\"a\"\"b\"");
    assert_eq!(quote_ident(Driver::Mysql, "a`b"), "`a``b`");
    assert_eq!(quote_ident(Driver::Mssql, "x]y"), "[x]]y]");
    assert_eq!(quote_ident(Driver::Sqlite, "select"), "\"select\"");
    assert_eq!(
        qualified_name(Driver::Postgres, Some("s"), "t"),
        "\"s\".\"t\""
    );
    assert_eq!(qualified_name(Driver::Mssql, Some("  "), "t"), "[t]");
    assert_eq!(qualified_name(Driver::Mysql, Some(""), "t"), "`t`");
    assert_eq!(qualified_name(Driver::Sqlite, None, "t"), "\"t\"");
}

#[test]
fn update_golden_per_driver() {
    let e = edit(
        EditKind::Update,
        Some("public"),
        "users",
        &[("id", json!(7))],
        &[("name", json!("x")), ("email", json!(null))],
        &[("id", "integer"), ("name", "text"), ("email", "text")],
    );
    let (sql, p) = build_edit(Driver::Postgres, &e).unwrap();
    assert_eq!(
        sql,
        "UPDATE \"public\".\"users\" SET \"email\" = NULL, \"name\" = CAST($1 AS text) WHERE \"id\" = CAST($2 AS integer)"
    );
    assert_eq!(p, vec![json!("x"), json!(7)]);
    let (sql, p) = build_edit(Driver::Mysql, &e).unwrap();
    assert_eq!(
        sql,
        "UPDATE `public`.`users` SET `email` = NULL, `name` = ? WHERE `id` = ?"
    );
    assert_eq!(p, vec![json!("x"), json!(7)]);
    let (sql, _) = build_edit(Driver::Sqlite, &e).unwrap();
    assert_eq!(
        sql,
        "UPDATE \"public\".\"users\" SET \"email\" = NULL, \"name\" = ? WHERE \"id\" = ?"
    );
    let (sql, p) = build_edit(Driver::Mssql, &e).unwrap();
    assert_eq!(
        sql,
        "UPDATE [public].[users] SET [email] = NULL, [name] = @P1 WHERE [id] = @P2"
    );
    assert_eq!(p.len(), 2);
}

#[test]
fn update_to_the_column_default() {
    let mut e = edit(
        EditKind::Update,
        None,
        "t",
        &[("id", json!(7))],
        &[("a", json!("x"))],
        &[],
    );
    e.defaults = vec!["we\"ird".into()];
    let (sql, p) = build_edit(Driver::Postgres, &e).unwrap();
    assert_eq!(
        sql,
        "UPDATE \"t\" SET \"a\" = $1, \"we\"\"ird\" = DEFAULT WHERE \"id\" = $2"
    );
    assert_eq!(p, vec![json!("x"), json!(7)]);
    // Only defaults, no values.
    e.changes.clear();
    e.defaults = vec!["a".into()];
    let (sql, p) = build_edit(Driver::Mysql, &e).unwrap();
    assert_eq!(sql, "UPDATE `t` SET `a` = DEFAULT WHERE `id` = ?");
    assert_eq!(p, vec![json!(7)]);
    let (sql, _) = build_edit(Driver::Mssql, &e).unwrap();
    assert_eq!(sql, "UPDATE [t] SET [a] = DEFAULT WHERE [id] = @P1");
    // SQLite has no DEFAULT in UPDATE.
    let err = build_edit(Driver::Sqlite, &e).unwrap_err().message;
    assert!(err.contains("SQLite"), "{}", err);
    // Older frontends send no `defaults`.
    let e: RowEdit =
        serde_json::from_value(json!({ "kind": "delete", "schema": null, "table": "t" })).unwrap();
    assert!(e.defaults.is_empty());
}

#[test]
fn insert_and_delete_golden() {
    let ins = edit(
        EditKind::Insert,
        None,
        "t",
        &[],
        &[("a", json!(null)), ("b", json!(5))],
        &[("b", "integer")],
    );
    assert_eq!(
        build_edit(Driver::Postgres, &ins).unwrap(),
        (
            "INSERT INTO \"t\" (\"a\", \"b\") VALUES (NULL, CAST($1 AS integer))".to_string(),
            vec![json!(5)]
        )
    );
    assert_eq!(
        build_edit(Driver::Mssql, &ins).unwrap().0,
        "INSERT INTO [t] ([a], [b]) VALUES (NULL, @P1)"
    );
    let empty = edit(EditKind::Insert, Some("s"), "t", &[], &[], &[]);
    assert_eq!(
        build_edit(Driver::Mysql, &empty).unwrap().0,
        "INSERT INTO `s`.`t` () VALUES ()"
    );
    for d in [Driver::Postgres, Driver::Sqlite, Driver::Mssql] {
        let (sql, p) = build_edit(d, &empty).unwrap();
        assert!(sql.ends_with(" DEFAULT VALUES"), "{}", sql);
        assert!(p.is_empty());
    }
    // Composite keys: every key column is in the WHERE.
    let del = edit(
        EditKind::Delete,
        None,
        "order items",
        &[("order_id", json!(10)), ("line_no", json!(2))],
        &[],
        &[("order_id", "bigint"), ("line_no", "integer")],
    );
    assert_eq!(
        build_edit(Driver::Postgres, &del).unwrap(),
        (
            "DELETE FROM \"order items\" WHERE \"line_no\" = CAST($1 AS integer) AND \"order_id\" = CAST($2 AS bigint)"
                .to_string(),
            vec![json!(2), json!(10)]
        )
    );
    assert_eq!(
        build_edit(Driver::Mysql, &del).unwrap().0,
        "DELETE FROM `order items` WHERE `line_no` = ? AND `order_id` = ?"
    );
    assert_eq!(
        build_edit(Driver::Mssql, &del).unwrap().0,
        "DELETE FROM [order items] WHERE [line_no] = @P1 AND [order_id] = @P2"
    );
}

#[test]
fn every_update_and_delete_has_a_where_on_the_full_key() {
    for d in SQL_DRIVERS {
        for kind in [EditKind::Update, EditKind::Delete] {
            let e = edit(
                kind,
                Some("sch"),
                "tbl",
                &[("k1", json!(1)), ("k2", json!("two")), ("k3", json!(true))],
                &[("v", json!("new"))],
                &[],
            );
            let (sql, params) = build_edit(d, &e).unwrap();
            let wh = sql.split(" WHERE ").nth(1).expect("WHERE");
            for k in ["k1", "k2", "k3"] {
                assert!(wh.contains(&quote_ident(d, k)), "{}", sql);
            }
            assert_eq!(wh.matches(" AND ").count(), 2, "{}", sql);
            let expected = if kind == EditKind::Update { 4 } else { 3 };
            assert_eq!(params.len(), expected);
        }
    }
}

#[test]
fn hostile_names_and_values_never_reach_the_sql_text_unquoted() {
    let value = "'); DROP TABLE users; -- \\ \" ` ] $$ /*";
    for d in SQL_DRIVERS {
        for name in hostile_names() {
            let e = edit(
                EditKind::Update,
                Some(&name),
                &name,
                &[(&name, json!(value))],
                &[(&format!("{}2", name), json!(value))],
                &[],
            );
            let (sql, params) = build_edit(d, &e).unwrap();
            assert!(!sql.contains(value), "{}", sql);
            assert_eq!(params, vec![json!(value), json!(value)]);
            let table = qualified_name(d, Some(&name), &name);
            assert!(
                sql.starts_with(&format!("UPDATE {} SET ", table)) || name.trim().is_empty(),
                "{}",
                sql
            );
        }
    }
}

#[test]
fn refuses_missing_keys_null_keys_and_empty_updates() {
    for d in SQL_DRIVERS {
        let no_key = edit(EditKind::Update, None, "t", &[], &[("a", json!(1))], &[]);
        assert!(build_edit(d, &no_key)
            .unwrap_err()
            .message
            .contains("without a key"));
        let no_key = edit(EditKind::Delete, None, "t", &[], &[], &[]);
        assert!(build_edit(d, &no_key)
            .unwrap_err()
            .message
            .contains("without a key"));
        let no_change = edit(EditKind::Update, None, "t", &[("id", json!(1))], &[], &[]);
        assert_eq!(
            build_edit(d, &no_change).unwrap_err().message,
            "Update has no changes"
        );
        for kind in [EditKind::Update, EditKind::Delete] {
            let null_key = edit(
                kind,
                None,
                "t",
                &[("id", json!(1)), ("part", json!(null))],
                &[("a", json!(1))],
                &[],
            );
            let err = build_edit(d, &null_key).unwrap_err().message;
            assert!(err.contains("part") && err.contains("NULL"), "{}", err);
        }
    }
}

#[test]
fn postgres_cast_types_are_validated() {
    for t in [
        "integer",
        "  text ",
        "character varying(20)",
        "numeric(10, 2)",
        "numeric(10,2)",
        "timestamp(3) with time zone",
        "time without time zone",
        "interval day to second(3)",
        "double precision",
        "bit varying(5)",
        "\"MyType\"",
        "public.\"My Enum\"",
        "\"we\"\"ird; -- type\"",
        "int[]",
        "int4[3]",
        "text[][]",
        "character(1)[]",
        "\"MyType\"[]",
        "geometry(Point,4326)",
        "_int4",
        "pg_catalog.int4",
        "\"\u{e9}tat\"",
    ] {
        assert_eq!(pg_cast_type(t), Some(t.trim()), "{}", t);
    }
    for t in [
        "",
        "   ",
        "int; DROP TABLE x",
        "int) OR (1=1",
        "int) OR 1=1 OR (1",
        "int -- x",
        "int/* x */",
        "text'",
        "(int)",
        "int(",
        "int)",
        "numeric((1))",
        "numeric(\"x\")",
        "numeric(1.5)",
        "int[",
        "int[a]",
        "int[1",
        "\"unterminated",
        "1abc",
        "int\u{0}",
        "x - y",
        "int||'a'",
        "int::text",
        "int\ntext",
        "[]",
        "a.b[1](2)x(",
    ] {
        assert_eq!(pg_cast_type(t), None, "{:?}", t);
    }
    // The edit builder refuses such a type instead of splicing it.
    let e = edit(
        EditKind::Delete,
        None,
        "t",
        &[("id", json!(1))],
        &[],
        &[("id", "int) OR (1=1")],
    );
    assert_eq!(
        build_edit(Driver::Postgres, &e).unwrap_err().message,
        "Invalid column type: int) OR (1=1"
    );
    // Other drivers never splice types.
    assert!(build_edit(Driver::Mysql, &e).is_ok());
    // An empty type binds without a cast.
    let e = edit(
        EditKind::Delete,
        None,
        "t",
        &[("id", json!(1))],
        &[],
        &[("id", " ")],
    );
    assert_eq!(
        build_edit(Driver::Postgres, &e).unwrap().0,
        "DELETE FROM \"t\" WHERE \"id\" = $1"
    );
}

#[test]
fn integer_keys_bind_as_integers_outside_postgres() {
    let big = "9007199254740993";
    let e = edit(
        EditKind::Delete,
        None,
        "t",
        &[
            ("a", json!(big)),
            ("b", json!("18446744073709551615")),
            ("c", json!(" 12 ")),
            ("d", json!("12x")),
            ("e", json!("5")),
            ("f", json!(true)),
        ],
        &[],
        &[
            ("a", "bigint"),
            ("b", "BIGINT UNSIGNED"),
            ("c", "int(11)"),
            ("d", "int"),
            ("e", "varchar(10)"),
            ("f", "tinyint(1)"),
        ],
    );
    let (_, p) = build_edit(Driver::Mysql, &e).unwrap();
    assert_eq!(
        p,
        vec![
            json!(9_007_199_254_740_993_i64),
            json!(18_446_744_073_709_551_615_u64),
            json!(12),
            json!("12x"),
            json!("5"),
            json!(true),
        ]
    );
    // PostgreSQL binds text and casts on the server.
    let (_, p) = build_edit(Driver::Postgres, &e).unwrap();
    assert_eq!(p[0], json!(big));
    for t in [
        "TINYINT",
        "SMALLINT",
        "MEDIUMINT",
        "INT",
        "INTEGER",
        "BIGINT",
        "INT2",
        "INT4",
        "INT8",
        "SMALLSERIAL",
        "SERIAL",
        "BIGSERIAL",
        "OID",
        "YEAR",
    ] {
        assert!(is_int_name(t));
    }
    assert!(!is_int_name("NUMERIC"));
}

#[test]
fn bind_parameter_counts_respect_each_server_limit() {
    assert_eq!(param_limit(Driver::Postgres), 65_535);
    assert_eq!(param_limit(Driver::Mysql), 65_535);
    assert_eq!(param_limit(Driver::Mssql), 2_100);
    assert_eq!(param_limit(Driver::Sqlite), 32_766);
    assert_eq!(param_limit(Driver::Redis), usize::MAX);
    assert_eq!(param_limit(Driver::Kafka), usize::MAX);
    for d in SQL_DRIVERS {
        let limit = param_limit(d);
        let make = |n: usize| -> RowEdit {
            let changes: BTreeMap<String, Value> = (0..n)
                .map(|i| (format!("c{}", i), json!(i as i64)))
                .collect();
            RowEdit {
                kind: EditKind::Update,
                schema: None,
                table: "wide".into(),
                key: [("id".to_string(), json!(1))].into_iter().collect(),
                changes,
                column_types: BTreeMap::new(),
                defaults: Vec::new(),
            }
        };
        let (sql, p) = build_edit(d, &make(limit - 1)).unwrap();
        assert_eq!(p.len(), limit);
        if d == Driver::Mssql {
            assert!(sql.ends_with(&format!("WHERE [id] = @P{}", limit)));
        }
        let err = build_edit(d, &make(limit)).unwrap_err().message;
        assert!(err.contains(&format!("at most {}", limit)), "{}", err);
    }
}

#[test]
fn edits_must_affect_exactly_one_row() {
    let up = edit(EditKind::Update, None, "t", &[("id", json!(1))], &[], &[]);
    let del = edit(EditKind::Delete, None, "t", &[("id", json!(1))], &[], &[]);
    let ins = edit(EditKind::Insert, None, "t", &[], &[], &[]);
    for n in [0, 1, 2, 100] {
        assert!(edit_count_error(&ins, n).is_none());
    }
    assert!(edit_count_error(&up, 1).is_none());
    assert!(edit_count_error(&del, 1).is_none());
    let m = edit_count_error(&up, 0).unwrap().message;
    assert!(m.contains("update matched no row of t"), "{}", m);
    let m = edit_count_error(&del, 3).unwrap().message;
    assert!(
        m.contains("delete would have changed 3 rows of t instead of one"),
        "{}",
        m
    );
}

#[test]
fn values_as_postgres_text() {
    assert_eq!(value_to_text(&json!(null)), None);
    assert_eq!(value_to_text(&json!("x'y")), Some("x'y".to_string()));
    assert_eq!(value_to_text(&json!(true)), Some("true".to_string()));
    assert_eq!(value_to_text(&json!(false)), Some("false".to_string()));
    assert_eq!(value_to_text(&json!(-5)), Some("-5".to_string()));
    assert_eq!(value_to_text(&json!(2.5)), Some("2.5".to_string()));
}

#[test]
fn first_keyword_skips_comments_parentheses_and_semicolons() {
    assert_eq!(first_keyword("SELECT 1"), "SELECT");
    assert_eq!(first_keyword("  -- c\n /* x */ ( select 1"), "SELECT");
    assert_eq!(first_keyword(";;\n with x as (select 1) select 1"), "WITH");
    assert_eq!(first_keyword("/* only"), "");
    assert_eq!(first_keyword("-- only"), "");
    assert_eq!(first_keyword(""), "");
    assert_eq!(first_keyword("SELECT1"), "SELECT");
    assert_eq!(first_keyword("\u{e9}lan"), "\u{c9}LAN");
    assert_eq!(first_keyword(&format!("{}SELECT", " ".repeat(5000))), "");
}

#[test]
fn transaction_control_detection() {
    use TxControl::*;
    let cases: &[(Driver, &str, Option<TxControl>)] = &[
        (Driver::Postgres, "BEGIN", Some(Begin)),
        (
            Driver::Postgres,
            "begin isolation level serializable",
            Some(Begin),
        ),
        (Driver::Mysql, "START TRANSACTION", Some(Begin)),
        (Driver::Mysql, "START SLAVE", None),
        (Driver::Mssql, "BEGIN", None),
        (Driver::Mssql, "BEGIN TRY SELECT 1 END TRY", None),
        (Driver::Mssql, "BEGIN TRAN", Some(Begin)),
        (Driver::Mssql, "BEGIN TRANSACTION", Some(Begin)),
        (Driver::Mssql, "BEGIN DISTRIBUTED TRANSACTION", Some(Begin)),
        (Driver::Sqlite, "COMMIT", Some(End)),
        (Driver::Mssql, "COMMIT TRANSACTION", Some(End)),
        (Driver::Postgres, "END", Some(End)),
        (Driver::Sqlite, "END TRANSACTION", Some(End)),
        (Driver::Mysql, "END", None),
        (Driver::Postgres, "ABORT", Some(End)),
        (Driver::Mysql, "ABORT", None),
        (Driver::Postgres, "ROLLBACK", Some(End)),
        (Driver::Postgres, "ROLLBACK TO SAVEPOINT a", None),
        (Driver::Mysql, "ROLLBACK WORK TO a", None),
        (Driver::Mssql, "ROLLBACK", Some(End)),
        (Driver::Mssql, "ROLLBACK TRANSACTION", Some(End)),
        (Driver::Mssql, "ROLLBACK TRAN dt_explain", None),
        (
            Driver::Mysql,
            "CREATE TABLE t (a int)",
            Some(ImplicitCommit),
        ),
        (
            Driver::Mysql,
            "ALTER TABLE t ADD b int",
            Some(ImplicitCommit),
        ),
        (Driver::Mysql, "DROP TABLE t", Some(ImplicitCommit)),
        (Driver::Mysql, "RENAME TABLE a TO b", Some(ImplicitCommit)),
        (Driver::Mysql, "TRUNCATE TABLE t", Some(ImplicitCommit)),
        (Driver::Mysql, "CREATE TEMPORARY TABLE t (a int)", None),
        (Driver::Postgres, "CREATE TABLE t (a int)", None),
        (Driver::Postgres, "-- c\nCOMMIT;", Some(End)),
        (Driver::Postgres, "SELECT 1", None),
        (Driver::Postgres, "", None),
    ];
    for (d, sql, want) in cases {
        assert_eq!(tx_control(*d, sql), *want, "{:?} {}", d, sql);
    }
}

#[test]
fn query_like_keywords() {
    for k in [
        "SELECT", "WITH", "SHOW", "VALUES", "TABLE", "EXPLAIN", "DESCRIBE", "DESC", "PRAGMA",
    ] {
        assert!(is_query_like(k));
    }
    for k in ["INSERT", "UPDATE", "DELETE", "CREATE", "", "select"] {
        assert!(!is_query_like(k));
    }
}

#[test]
fn cancel_statements() {
    assert_eq!(pg_cancel_sql(4242), "SELECT pg_cancel_backend(4242)");
    assert_eq!(mysql_kill_query_sql(17), "KILL QUERY 17");
    assert_eq!(mysql_kill_query_sql(-1), "KILL QUERY -1");
}

#[test]
fn mssql_batches() {
    let b = mssql_batch("SELECT * FROM t");
    assert_eq!(
        b,
        MssqlBatch {
            batch: "SELECT * FROM t".into(),
            plan_mode: false,
            dml: false
        }
    );
    let b = mssql_batch("UPDATE t SET a = 1");
    assert!(b.dml && !b.plan_mode);
    assert_eq!(b.batch, "UPDATE t SET a = 1\n;SELECT @@ROWCOUNT");
    let b = mssql_batch("DELETE FROM t WHERE id = 1;  ");
    assert_eq!(b.batch, "DELETE FROM t WHERE id = 1;  \nSELECT @@ROWCOUNT");
    let b = mssql_batch("UPDATE t SET a = 1 -- trailing comment");
    assert_eq!(
        b.batch,
        "UPDATE t SET a = 1 -- trailing comment\n;SELECT @@ROWCOUNT"
    );
    assert!(mssql_batch("/* x */ INSERT INTO t VALUES (1)").dml);
    assert!(mssql_batch("MERGE t USING s ON 1 = 0 WHEN NOT MATCHED THEN INSERT VALUES (1);").dml);
    let b = mssql_batch("DELETE FROM t OUTPUT deleted.id");
    assert!(!b.dml);
    assert_eq!(b.batch, "DELETE FROM t OUTPUT deleted.id");
    let b = mssql_batch("  /*datatrip:showplan*/ UPDATE t SET a = 1");
    assert!(b.plan_mode && !b.dml);
    assert_eq!(b.batch, "  /*datatrip:showplan*/ UPDATE t SET a = 1");
    assert!(is_showplan_column("Microsoft SQL Server 2005 XML Showplan"));
    assert!(!is_showplan_column("plan"));
}

#[test]
fn sqlite_rows_affected_rule() {
    assert_eq!(sqlite_rows_affected("SELECT", true, 5), None);
    assert_eq!(sqlite_rows_affected("INSERT", false, 3), Some(3));
    assert_eq!(sqlite_rows_affected("UPDATE", false, 0), Some(0));
    assert_eq!(sqlite_rows_affected("DELETE", false, 2), Some(2));
    assert_eq!(sqlite_rows_affected("REPLACE", false, 1), Some(1));
    // A SELECT without rows: sqlite3_changes() would be stale.
    assert_eq!(sqlite_rows_affected("SELECT", false, 9), None);
    assert_eq!(sqlite_rows_affected("CREATE", false, 9), Some(0));
}
