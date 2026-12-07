use super::*;
use crate::Dialect;

const ALL: [Dialect; 4] = [
    Dialect::Postgres,
    Dialect::Mysql,
    Dialect::Sqlite,
    Dialect::Mssql,
];

fn s(v: &[&str]) -> Vec<String> {
    v.iter().map(|x| x.to_string()).collect()
}

fn spec<'a>(
    d: Dialect,
    table: &'a str,
    cols: &'a [String],
    types: &'a [String],
    keys: &'a [String],
    conflict: Conflict,
) -> InsertSpec<'a> {
    InsertSpec {
        dialect: d,
        table,
        cols,
        types,
        keys,
        conflict,
    }
}

#[test]
fn identifiers() {
    assert_eq!(quote_ident(Dialect::Mysql, "a`b"), "`a``b`");
    assert_eq!(quote_ident(Dialect::Mssql, "a]b"), "[a]]b]");
    assert_eq!(quote_ident(Dialect::Postgres, "a\"b"), "\"a\"\"b\"");
    assert_eq!(quote_ident(Dialect::Sqlite, "select"), "\"select\"");
    assert_eq!(qualified(Dialect::Postgres, Some("s"), "t"), "\"s\".\"t\"");
    assert_eq!(qualified(Dialect::Mssql, Some(" "), "t"), "[t]");
    assert_eq!(qualified(Dialect::Mysql, None, "t"), "`t`");
    assert_eq!(Conflict::parse("skip"), Conflict::Skip);
    assert_eq!(Conflict::parse("update"), Conflict::Update);
    assert_eq!(Conflict::parse("fail"), Conflict::Fail);
    assert_eq!(Conflict::parse("anything"), Conflict::Fail);
}

#[test]
fn golden_inserts_per_dialect_and_conflict_mode() {
    let cols = s(&["id", "name"]);
    let types = s(&["integer", "text"]);
    let keys = s(&["id"]);
    let none: Vec<String> = Vec::new();
    let cases: Vec<(Dialect, Conflict, &[String], &str)> = vec![
        (
            Dialect::Postgres,
            Conflict::Fail,
            &keys,
            "INSERT INTO \"t\" (\"id\", \"name\") VALUES (CAST($1 AS integer), CAST($2 AS text)), (CAST($3 AS integer), CAST($4 AS text))",
        ),
        (
            Dialect::Postgres,
            Conflict::Skip,
            &none,
            "INSERT INTO \"t\" (\"id\", \"name\") VALUES (CAST($1 AS integer), CAST($2 AS text)), (CAST($3 AS integer), CAST($4 AS text)) ON CONFLICT DO NOTHING",
        ),
        (
            Dialect::Postgres,
            Conflict::Update,
            &keys,
            "INSERT INTO \"t\" (\"id\", \"name\") VALUES (CAST($1 AS integer), CAST($2 AS text)), (CAST($3 AS integer), CAST($4 AS text)) ON CONFLICT (\"id\") DO UPDATE SET \"name\" = EXCLUDED.\"name\"",
        ),
        (
            Dialect::Sqlite,
            Conflict::Update,
            &keys,
            "INSERT INTO \"t\" (\"id\", \"name\") VALUES (?, ?), (?, ?) ON CONFLICT (\"id\") DO UPDATE SET \"name\" = excluded.\"name\"",
        ),
        (
            Dialect::Sqlite,
            Conflict::Update,
            &none,
            "INSERT INTO \"t\" (\"id\", \"name\") VALUES (?, ?), (?, ?) ON CONFLICT DO NOTHING",
        ),
        (
            Dialect::Mysql,
            Conflict::Fail,
            &none,
            "INSERT INTO `t` (`id`, `name`) VALUES (?, ?), (?, ?)",
        ),
        (
            Dialect::Mysql,
            Conflict::Skip,
            &keys,
            "INSERT IGNORE INTO `t` (`id`, `name`) VALUES (?, ?), (?, ?)",
        ),
        (
            Dialect::Mysql,
            Conflict::Update,
            &keys,
            "INSERT INTO `t` (`id`, `name`) VALUES (?, ?), (?, ?) ON DUPLICATE KEY UPDATE `name` = VALUES(`name`)",
        ),
        (
            Dialect::Mssql,
            Conflict::Fail,
            &keys,
            "INSERT INTO [t] ([id], [name]) VALUES (@P1, @P2), (@P3, @P4)",
        ),
        (
            Dialect::Mssql,
            Conflict::Skip,
            &none,
            "INSERT INTO [t] ([id], [name]) VALUES (@P1, @P2), (@P3, @P4)",
        ),
        (
            Dialect::Mssql,
            Conflict::Skip,
            &keys,
            "INSERT INTO [t] ([id], [name]) SELECT s.[id], s.[name] FROM (VALUES (@P1, @P2), (@P3, @P4)) AS s ([id], [name]) WHERE NOT EXISTS (SELECT 1 FROM [t] AS t WHERE t.[id] = s.[id])",
        ),
        (
            Dialect::Mssql,
            Conflict::Update,
            &keys,
            "MERGE INTO [t] AS t USING (VALUES (@P1, @P2), (@P3, @P4)) AS s ([id], [name]) ON t.[id] = s.[id] WHEN MATCHED THEN UPDATE SET t.[name] = s.[name] WHEN NOT MATCHED THEN INSERT ([id], [name]) VALUES (s.[id], s.[name]);",
        ),
    ];
    for (d, c, k, want) in cases {
        let table = quote_ident(d, "t");
        assert_eq!(
            insert_sql(&spec(d, &table, &cols, &types, k, c), 2),
            want,
            "{:?} {:?}",
            d,
            c
        );
    }
}

#[test]
fn update_with_only_key_columns_never_overwrites() {
    let cols = s(&["id"]);
    let keys = s(&["id"]);
    let types = s(&["integer"]);
    assert!(insert_sql(
        &spec(
            Dialect::Postgres,
            "\"t\"",
            &cols,
            &types,
            &keys,
            Conflict::Update
        ),
        1
    )
    .ends_with("ON CONFLICT (\"id\") DO NOTHING"));
    assert_eq!(
        insert_sql(
            &spec(
                Dialect::Mysql,
                "`t`",
                &cols,
                &types,
                &keys,
                Conflict::Update
            ),
            1
        ),
        "INSERT IGNORE INTO `t` (`id`) VALUES (?)"
    );
    let ms = insert_sql(
        &spec(
            Dialect::Mssql,
            "[t]",
            &cols,
            &types,
            &keys,
            Conflict::Update,
        ),
        1,
    );
    assert!(!ms.contains("WHEN MATCHED"), "{}", ms);
    assert!(ms.contains("WHEN NOT MATCHED THEN INSERT ([id]) VALUES (s.[id]);"));
    // Keys that aren't imported columns are ignored.
    let other_keys = s(&["nope"]);
    assert!(insert_sql(
        &spec(
            Dialect::Postgres,
            "\"t\"",
            &cols,
            &types,
            &other_keys,
            Conflict::Update
        ),
        1
    )
    .ends_with("ON CONFLICT DO NOTHING"));
}

#[test]
fn postgres_casts_only_safe_type_names() {
    let cols = s(&["a", "b", "c", "d"]);
    let types = s(&["numeric(10, 2)", "int) OR (1=1", "", "text; DROP TABLE x"]);
    let sql = insert_sql(
        &spec(
            Dialect::Postgres,
            "\"t\"",
            &cols,
            &types,
            &[],
            Conflict::Fail,
        ),
        1,
    );
    assert_eq!(
        sql,
        "INSERT INTO \"t\" (\"a\", \"b\", \"c\", \"d\") VALUES (CAST($1 AS numeric(10, 2)), $2, $3, $4)"
    );
    // Missing types bind without a cast.
    let short = s(&["integer"]);
    assert!(insert_sql(
        &spec(
            Dialect::Postgres,
            "\"t\"",
            &cols,
            &short,
            &[],
            Conflict::Fail
        ),
        1
    )
    .contains("VALUES (CAST($1 AS integer), $2, $3, $4)"));
    for ok in [
        "integer",
        "int4[3]",
        "character varying(20)",
        "\"My Type\"[]",
        "public.x",
        "geometry(Point,4326)",
    ] {
        assert_eq!(pg_cast_type(ok), Some(ok));
    }
    for bad in [
        "", "(int)", "int)", "int(", "a((1))", "a(\"x\")", "x - y", "int[", "int[a]", "\"open",
        "1x", "a(1.5)",
    ] {
        assert_eq!(pg_cast_type(bad), None, "{}", bad);
    }
}

#[test]
fn hostile_names_are_quoted() {
    let cols = s(&["a\"b", "c`d", "e]f", "'; DROP TABLE x; --"]);
    for d in ALL {
        let table = qualified(d, Some("s\"`]"), "t\"`]");
        let sql = insert_sql(&spec(d, &table, &cols, &[], &[], Conflict::Fail), 1);
        for c in &cols {
            assert!(sql.contains(&quote_ident(d, c)), "{}", sql);
        }
        assert!(sql.starts_with(&format!("INSERT INTO {} (", table)));
    }
}

#[test]
fn placeholders_stay_within_each_server_limit() {
    assert_eq!(param_limit(Dialect::Postgres), 65_000);
    assert_eq!(param_limit(Dialect::Mysql), 65_000);
    assert_eq!(param_limit(Dialect::Mssql), 2_000);
    assert_eq!(param_limit(Dialect::Sqlite), 32_000);
    for d in ALL {
        for ncols in [1usize, 2, 7, 100, 999, 2_000, 2_001, 40_000] {
            for batch in [0usize, 1, 500, 1000, 100_000] {
                let n = rows_per_statement(d, ncols, batch);
                assert!(n >= 1);
                assert!(n <= batch.max(1));
                if ncols <= param_limit(d) {
                    assert!(n * ncols <= param_limit(d), "{:?} {} {}", d, ncols, batch);
                }
                if d == Dialect::Mssql {
                    assert!(n <= 1000);
                }
            }
        }
    }
    // The text has exactly rows × columns placeholders, numbered in order.
    let cols: Vec<String> = (0..5).map(|i| format!("c{}", i)).collect();
    let sql = insert_sql(
        &spec(Dialect::Mssql, "[t]", &cols, &[], &[], Conflict::Fail),
        400,
    );
    assert_eq!(sql.matches("@P").count(), 2000);
    assert!(sql.ends_with("@P2000)"));
    let sql = insert_sql(
        &spec(Dialect::Mysql, "`t`", &cols, &[], &[], Conflict::Fail),
        3,
    );
    assert_eq!(sql.matches('?').count(), 15);
}

#[test]
fn truncate_and_savepoints() {
    assert_eq!(truncate_sql(Dialect::Sqlite, "\"t\""), "DELETE FROM \"t\"");
    assert_eq!(truncate_sql(Dialect::Mssql, "[t]"), "TRUNCATE TABLE [t]");
    assert_eq!(
        truncate_sql(Dialect::Postgres, "\"t\""),
        "TRUNCATE TABLE \"t\""
    );
    assert_eq!(truncate_sql(Dialect::Mysql, "`t`"), "TRUNCATE TABLE `t`");
    assert_eq!(savepoint_sql(Dialect::Mssql), "SAVE TRANSACTION dt_import");
    assert_eq!(
        rollback_to_sql(Dialect::Mssql),
        "ROLLBACK TRANSACTION dt_import"
    );
    assert_eq!(release_sql(Dialect::Mssql), None);
    for d in [Dialect::Postgres, Dialect::Mysql, Dialect::Sqlite] {
        assert_eq!(savepoint_sql(d), "SAVEPOINT dt_import");
        assert_eq!(rollback_to_sql(d), "ROLLBACK TO SAVEPOINT dt_import");
        assert_eq!(release_sql(d), Some("RELEASE SAVEPOINT dt_import"));
    }
}
