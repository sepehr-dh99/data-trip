use super::*;
use crate::model::Driver;
use crate::sqlguard::{read_only_statement, GuardDialect};

fn hostile() -> Vec<String> {
    vec![
        "plain".into(),
        "it's".into(),
        "x'; DROP TABLE t; --".into(),
        "x\\'; DROP TABLE t; -- ".into(),
        "trailing\\".into(),
        "\\\\'".into(),
        "a\"b`c]d[e".into(),
        "$$ $q$".into(),
        "/* open".into(),
        "-- dash".into(),
        "new\nline".into(),
        "\u{65e5}\u{672c} \u{1F600}".into(),
        "Mixed Case".into(),
        "".into(),
        "n".repeat(5_000),
    ]
}

#[test]
fn literals_per_driver() {
    assert_eq!(lit(Driver::Mysql, "a'b\\c"), "'a''b\\\\c'");
    assert_eq!(lit(Driver::Mssql, "o'k"), "N'o''k'");
    assert_eq!(lit(Driver::Postgres, "x"), "'x'");
    assert_eq!(lit(Driver::Postgres, "it's"), "'it''s'");
    assert_eq!(lit(Driver::Postgres, "a\\b'"), "E'a\\\\b'''");
    assert_eq!(lit(Driver::Sqlite, "a\\b'"), "'a\\b'''");
    assert_eq!(lit(Driver::Redis, "x"), "'x'");
}

#[test]
fn ids_are_numbers() {
    assert_eq!(parse_oid("16384"), Some(16384));
    assert_eq!(parse_oid(" 42 "), Some(42));
    assert_eq!(parse_oid(""), None);
    assert_eq!(parse_oid("-1"), None);
    assert_eq!(parse_oid("1; DROP"), None);
    assert_eq!(parse_oid("99999999999"), None);
    assert_eq!(parse_object_id("-1073624922"), Some(-1_073_624_922));
    assert_eq!(parse_object_id("581577110"), Some(581_577_110));
    assert_eq!(parse_object_id("-"), None);
    assert_eq!(parse_object_id(""), None);
    assert_eq!(parse_object_id("1 OR 1=1"), None);
    assert_eq!(parse_object_id("--1"), None);
}

#[test]
fn postgres_queries_golden() {
    assert_eq!(
        pg_index_def("public", "ix'1"),
        "SELECT pg_get_indexdef(c.oid) FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relname = 'ix''1' AND c.relkind IN ('i', 'I')"
    );
    assert!(pg_object_head("s", "t").ends_with("WHERE n.nspname = 's' AND c.relname = 't'"));
    assert_eq!(pg_view_def(7), "SELECT pg_get_viewdef(7::oid, true)");
    assert_eq!(pg_partition_key(9), "SELECT pg_get_partkeydef(9::oid)");
    assert_eq!(pg_function_def(11), "SELECT pg_get_functiondef(11::oid)");
    let c16 = pg_table_columns(5, 160_000);
    assert!(
        c16.contains("pg_get_expr(d.adbin, d.adrelid), a.attidentity::text, a.attgenerated::text,")
    );
    assert!(c16.contains("WHERE a.attrelid = 5::oid"));
    let c11 = pg_table_columns(5, 110_000);
    assert!(c11.contains("a.attidentity::text, '',"));
    let c9 = pg_table_columns(5, 90_600);
    assert!(c9.contains("pg_get_expr(d.adbin, d.adrelid), '', '',"));
    assert!(pg_table_constraints(3).contains("WHERE conrelid = 3::oid"));
    assert!(pg_table_indexes(3).contains("WHERE i.indrelid = 3::oid"));
    assert!(pg_sequence(4).ends_with("WHERE s.seqrelid = 4::oid"));
    assert!(pg_sequence_owner(4).contains("d.objid = 4::oid"));
    assert!(pg_routines("s", "f").contains("WHERE n.nspname = 's' AND p.proname = 'f'"));
    assert_eq!(
        pg_extras_columns("Sales", "order", 120_000),
        "SELECT a.attname, col_description(a.attrelid, a.attnum), a.attidentity::text FROM pg_catalog.pg_attribute a WHERE a.attrelid = to_regclass('\"Sales\".\"order\"') AND a.attnum > 0 AND NOT a.attisdropped"
    );
    assert!(pg_extras_columns("s", "t", 90_000).contains("a.attnum), '' FROM"));
    assert!(pg_extras_fk_actions("s", "it's").ends_with("conrelid = to_regclass('s.\"it''s\"')"));
    assert_eq!(
        pg_extras_table_comment("public", "t"),
        "SELECT obj_description(to_regclass('public.t'), 'pg_class')"
    );
}

#[test]
fn mysql_queries_golden() {
    assert_eq!(my_ident("a`b"), "`a``b`");
    assert_eq!(mysql_qualified("db", "t"), "`db`.`t`");
    for (k, w) in [
        (MysqlObject::Table, "TABLE"),
        (MysqlObject::View, "VIEW"),
        (MysqlObject::Function, "FUNCTION"),
        (MysqlObject::Procedure, "PROCEDURE"),
        (MysqlObject::Sequence, "SEQUENCE"),
    ] {
        assert_eq!(
            mysql_show_create(k, "d`b", "n"),
            format!("SHOW CREATE {} `d``b`.`n`", w)
        );
    }
    assert_eq!(
        mysql_index_columns("db", "t", "ix", true),
        "SELECT CAST(NON_UNIQUE AS CHAR), COLUMN_NAME, INDEX_TYPE, CAST(SUB_PART AS CHAR), EXPRESSION FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = 'db' AND TABLE_NAME = 't' AND INDEX_NAME = 'ix' ORDER BY SEQ_IN_INDEX"
    );
    assert!(mysql_index_columns("db", "t", "ix", false).starts_with(
        "SELECT CAST(NON_UNIQUE AS CHAR), COLUMN_NAME, INDEX_TYPE, CAST(SUB_PART AS CHAR) FROM"
    ));
    assert!(mysql_extras_columns("d", "t").ends_with("TABLE_SCHEMA = 'd' AND TABLE_NAME = 't'"));
    assert!(
        mysql_extras_fk_rules("d", "t").ends_with("CONSTRAINT_SCHEMA = 'd' AND TABLE_NAME = 't'")
    );
    assert!(mysql_extras_table_comment("d", "t").starts_with("SELECT TABLE_COMMENT FROM"));
}

#[test]
fn sqlite_queries_golden() {
    assert_eq!(
        sqlite_index_sql("main", "ix"),
        "SELECT sql FROM \"main\".sqlite_master WHERE type = 'index' AND name = 'ix'"
    );
    assert_eq!(
        sqlite_object_sql("my\"db", "t'"),
        "SELECT sql FROM \"my\"\"db\".sqlite_master WHERE type IN ('table', 'view') AND name = 't'''"
    );
    assert!(sqlite_table_extras_sql("main", "t").contains("AND tbl_name = 't' AND sql IS NOT NULL"));
    assert_eq!(
        sqlite_create_table_sql("main", "t"),
        "SELECT sql FROM \"main\".sqlite_master WHERE type = 'table' AND name = 't'"
    );
}

#[test]
fn mssql_queries_golden() {
    assert!(ms_object("dbo", "o'k").ends_with("WHERE s.name = N'dbo' AND o.name = N'o''k'"));
    let all = ms_index_list(-5, None, false);
    assert!(all.contains(
        "WHERE i.object_id = -5 AND i.type > 0 AND i.is_primary_key = 0 AND i.is_unique_constraint = 0 ORDER BY"
    ));
    let one = ms_index_list(5, Some("PK_t"), true);
    assert!(one.contains("WHERE i.object_id = 5 AND i.type > 0 AND i.name = N'PK_t' ORDER BY"));
    assert!(ms_sequence(1).ends_with("FROM sys.sequences WHERE object_id = 1"));
    assert_eq!(ms_definition(77), "SELECT OBJECT_DEFINITION(77)");
    assert!(ms_comments(3).contains("ep.major_id = 3 AND ep.name = N'MS_Description'"));
    assert!(ms_table_columns(3).contains("WHERE c.object_id = 3 ORDER BY c.column_id"));
    assert!(ms_table_keys(3).contains("WHERE kc.parent_object_id = 3 ORDER BY"));
    assert!(ms_table_fks(3).contains("WHERE fk.parent_object_id = 3 ORDER BY"));
    assert_eq!(
        ms_table_checks(3),
        "SELECT name, definition FROM sys.check_constraints WHERE parent_object_id = 3 ORDER BY name"
    );
    assert!(ms_extras_columns(3).ends_with("WHERE c.object_id = 3"));
    assert_eq!(
        ms_extras_fk_actions(3),
        "SELECT name, delete_referential_action_desc FROM sys.foreign_keys WHERE parent_object_id = 3"
    );
}

/// Whatever the object names, every query stays one read-only statement (the literal never ends early),
/// under every lexing mode the read-only guard knows (MySQL NO_BACKSLASH_ESCAPES, PostgreSQL
/// standard_conforming_strings off, …).
#[test]
fn hostile_names_never_escape_their_literals() {
    for n in hostile() {
        let pg = [
            pg_index_def(&n, &n),
            pg_object_head(&n, &n),
            pg_routines(&n, &n),
            pg_extras_columns(&n, &n, 160_000),
            pg_extras_fk_actions(&n, &n),
            pg_extras_table_comment(&n, &n),
        ];
        for q in pg {
            assert!(read_only_statement(GuardDialect::Postgres, &q), "{}", q);
        }
        let my = [
            mysql_index_columns(&n, &n, &n, true),
            mysql_extras_columns(&n, &n),
            mysql_extras_fk_rules(&n, &n),
            mysql_extras_table_comment(&n, &n),
            mysql_show_create(MysqlObject::Table, &n, &n),
        ];
        for q in my {
            assert!(read_only_statement(GuardDialect::Mysql, &q), "{}", q);
        }
        let ms = [ms_object(&n, &n), ms_index_list(1, Some(&n), true)];
        for q in ms {
            assert!(read_only_statement(GuardDialect::Mssql, &q), "{}", q);
        }
        let lite = [
            sqlite_index_sql(&n, &n),
            sqlite_object_sql(&n, &n),
            sqlite_table_extras_sql(&n, &n),
            sqlite_create_table_sql(&n, &n),
        ];
        for q in lite {
            assert!(read_only_statement(GuardDialect::Sqlite, &q), "{}", q);
        }
    }
}

#[test]
fn id_queries_are_read_only() {
    let pg = [
        pg_view_def(1),
        pg_table_columns(1, 160_000),
        pg_table_constraints(1),
        pg_partition_key(1),
        pg_table_indexes(1),
        pg_sequence(1),
        pg_sequence_owner(1),
        pg_function_def(1),
    ];
    for q in pg {
        assert!(read_only_statement(GuardDialect::Postgres, &q), "{}", q);
    }
    let ms = [
        ms_index_list(-1, None, false),
        ms_sequence(1),
        ms_definition(1),
        ms_comments(1),
        ms_table_columns(1),
        ms_table_keys(1),
        ms_table_fks(1),
        ms_table_checks(1),
        ms_extras_columns(1),
        ms_extras_fk_actions(1),
    ];
    for q in ms {
        assert!(read_only_statement(GuardDialect::Mssql, &q), "{}", q);
    }
}
