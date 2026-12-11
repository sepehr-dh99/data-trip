use super::*;

const ALL: [Dialect; 4] = [
    Dialect::Postgres,
    Dialect::Mysql,
    Dialect::Mssql,
    Dialect::Sqlite,
];

#[test]
fn identifiers_are_quoted_per_dialect() {
    assert_eq!(ident(Dialect::Postgres, "refunds"), "refunds");
    assert_eq!(ident(Dialect::Postgres, "Refunds"), "\"Refunds\"");
    assert_eq!(ident(Dialect::Postgres, "we\"ird"), "\"we\"\"ird\"");
    assert_eq!(ident(Dialect::Mysql, "a`b"), "`a``b`");
    assert_eq!(ident(Dialect::Mssql, "a]b"), "[a]]b]");
    assert_eq!(ident(Dialect::Sqlite, "refunds"), "refunds");
    assert_eq!(ident(Dialect::Sqlite, "order"), "\"order\"");
    assert_eq!(ident(Dialect::Sqlite, "a\"b"), "\"a\"\"b\"");
    assert_eq!(ident(Dialect::Sqlite, "9x"), "\"9x\"");
    assert_eq!(qname(Dialect::Mssql, Some("dbo"), "t"), "[dbo].[t]");
    assert_eq!(qname(Dialect::Sqlite, None, "t"), "t");
    assert_eq!(string_lit(Dialect::Mysql, "a\\'b"), "'a\\\\''b'");
    assert_eq!(string_lit(Dialect::Mssql, "o'n"), "N'o''n'");
    assert_eq!(string_lit(Dialect::Postgres, "o'n"), "'o''n'");
}

#[test]
fn the_lexer_knows_each_engines_quotes_and_comments() {
    for d in ALL {
        let sql = "SELECT 'a;b', \"x\" -- c\n/* d */ FROM t1.t WHERE a = 1.5e3 ;";
        let toks = lex(d, sql);
        assert_eq!(
            toks.iter().map(|t| t.text).collect::<String>(),
            sql,
            "{:?}",
            d
        );
    }
    let kinds = |d, s| lex(d, s).iter().map(|t| t.kind).collect::<Vec<_>>();
    assert_eq!(kinds(Dialect::Mysql, "\"s\""), vec![Kind::Str]);
    assert_eq!(kinds(Dialect::Postgres, "\"s\""), vec![Kind::Ident]);
    assert_eq!(kinds(Dialect::Mysql, "`a`"), vec![Kind::Ident]);
    assert_eq!(kinds(Dialect::Mysql, "# c"), vec![Kind::Comment]);
    assert_eq!(kinds(Dialect::Postgres, "# c")[0], Kind::Punct);
    assert_eq!(kinds(Dialect::Mssql, "[a]]b]"), vec![Kind::Ident]);
    assert_eq!(kinds(Dialect::Sqlite, "[a]"), vec![Kind::Ident]);
    assert_eq!(kinds(Dialect::Postgres, "[a]")[0], Kind::Punct);
    assert_eq!(kinds(Dialect::Postgres, "E'a\\'b'"), vec![Kind::Str]);
    assert_eq!(kinds(Dialect::Mssql, "N'a'"), vec![Kind::Str]);
    assert_eq!(kinds(Dialect::Mssql, "@p"), vec![Kind::Word]);
    assert_eq!(kinds(Dialect::Postgres, "$f$ a; 'b $f$"), vec![Kind::Str]);
    assert_eq!(kinds(Dialect::Postgres, "$$x$$"), vec![Kind::Str]);
    assert_eq!(kinds(Dialect::Postgres, "$1")[0], Kind::Punct);
    assert_eq!(
        kinds(Dialect::Postgres, "$a b"),
        vec![Kind::Punct, Kind::Word, Kind::Space, Kind::Word]
    );
    assert_eq!(
        kinds(Dialect::Postgres, "$t$ unterminated"),
        vec![Kind::Str]
    );
    assert_eq!(kinds(Dialect::Postgres, "$ab")[0], Kind::Punct);
    assert_eq!(kinds(Dialect::Postgres, "/* a /* b */ c */x").len(), 2);
    assert_eq!(kinds(Dialect::Mysql, "/* a /* b */ c */x").len(), 7);
    assert_eq!(kinds(Dialect::Mysql, "'a\\'b'"), vec![Kind::Str]);
    assert_eq!(kinds(Dialect::Postgres, "'unterminated"), vec![Kind::Str]);
    assert_eq!(kinds(Dialect::Postgres, "ünï"), vec![Kind::Word]);
    let t = lex(Dialect::Mssql, "[a]]b]");
    assert_eq!(ident_value(&t[0]), "a]b");
    assert_eq!(ident_value(&lex(Dialect::Mysql, "`a``b`")[0]), "a`b");
    assert_eq!(
        ident_value(&lex(Dialect::Postgres, "\"a\"\"b\"")[0]),
        "a\"b"
    );
    assert_eq!(ident_value(&lex(Dialect::Postgres, "word")[0]), "word");
}

#[test]
fn schema_qualifiers_are_removed_or_replaced_outside_strings() {
    let d = Dialect::Postgres;
    assert_eq!(
        requalify(
            d,
            "SELECT stage.f(x) FROM stage.payments p JOIN other.t ON 'stage.x' = p.a",
            "stage",
            None
        ),
        "SELECT f(x) FROM payments p JOIN other.t ON 'stage.x' = p.a"
    );
    assert_eq!(
        requalify(d, "FROM \"Stage\".t, Stage.u", "Stage", None),
        "FROM t, Stage.u"
    );
    assert_eq!(
        requalify(d, "FROM stage.t", "stage", Some("prod")),
        "FROM prod.t"
    );
    assert_eq!(
        requalify(d, "FROM stage.t", "stage", Some("stage")),
        "FROM stage.t"
    );
    assert_eq!(requalify(d, "db.stage.t", "stage", None), "db.stage.t");
    assert_eq!(requalify(d, "stage. 1", "stage", None), "stage. 1");
    // sequences in defaults
    assert_eq!(
        requalify(d, "nextval('stage.seq'::regclass)", "stage", None),
        "nextval('seq'::regclass)"
    );
    assert_eq!(
        requalify(d, "nextval('stage.seq'::regclass)", "stage", Some("Prod")),
        "nextval('\"Prod\".seq'::regclass)"
    );
    assert_eq!(
        requalify(d, "nextval('other.seq'::regclass)", "stage", None),
        "nextval('other.seq'::regclass)"
    );
    assert_eq!(requalify(d, "'x'::text", "stage", None), "'x'::text");
    assert_eq!(
        requalify(d, "'x'::regclass", "stage", None),
        "'x'::regclass"
    );
    assert_eq!(requalify(d, "''::regclass", "stage", None), "''::regclass");
    assert_eq!(
        requalify(d, "'1.x'::regclass", "stage", None),
        "'1.x'::regclass"
    );
    assert_eq!(
        requalify(Dialect::Mssql, "[dbo].[t] JOIN DBO.u", "dbo", Some("app")),
        "[app].[t] JOIN [app].u"
    );
    assert_eq!(requalify(Dialect::Mysql, "`db`.`t`", "DB", None), "`t`");
}

#[test]
fn comparison_keys_ignore_layout_and_case() {
    let d = Dialect::Sqlite;
    assert_eq!(
        norm(d, "numeric(14, 2)  NOT NULL -- x"),
        norm(d, "NUMERIC (14,2) not null")
    );
    assert_eq!(norm(d, "\"refunds\""), norm(d, "refunds"));
    assert_ne!(norm(d, "'a'"), norm(d, "'A'"));
    assert_eq!(norm(Dialect::Postgres, "\"Refunds\""), "\"Refunds\"");
    assert_eq!(norm(Dialect::Postgres, "\"refunds\""), "REFUNDS");
    assert_eq!(norm(Dialect::Mssql, "[a b]"), "[a b]");
    assert_eq!(collapse(d, "a  b\n -- c\n d"), "a b -- c\nd");
    assert_eq!(collapse(d, "a /* x */\n b"), "a /* x */ b");
    assert_eq!(
        split_items(d, "a int, b numeric(1, 2), CHECK (a > 0), "),
        vec!["a int", "b numeric(1, 2)", "CHECK (a > 0)"]
    );
    assert_eq!(strip_semicolon(" x ; "), " x");
    assert_eq!(terminated("x;"), "x;");
    assert_eq!(lines_of("\n  a  \nb\n\n"), vec!["  a", "b"]);
    assert_eq!(lines_of(""), Vec::<String>::new());
}

#[test]
fn sqlite_create_table_texts_are_taken_apart() {
    let sql = "CREATE TABLE IF NOT EXISTS \"main\".\"we\"\"ird\" (\n  id INTEGER PRIMARY KEY,\n  \"a b\" TEXT DEFAULT 'x,y',\n  CONSTRAINT c CHECK (id > 0)\n) WITHOUT ROWID;";
    let p = sqlite_parse_table(sql).expect("parsed");
    assert_eq!(&sql[p.name_start..p.name_end], "\"main\".\"we\"\"ird\"");
    assert_eq!(p.items.len(), 3);
    assert_eq!(p.options, "WITHOUT ROWID");
    assert!(is_table_constraint(&p.items[2]));
    assert!(!is_table_constraint(&p.items[1]));
    assert!(is_table_constraint("PRIMARY KEY (a)"));
    assert_eq!(
        sqlite_column_item(&p.items[1]),
        ("a b".to_string(), "TEXT DEFAULT 'x,y'".to_string())
    );
    assert_eq!(sqlite_column_item("(x"), ("(x".to_string(), String::new()));
    assert_eq!(
        sqlite_rename_create("CREATE TEMP TABLE t(a)", "t_new").as_deref(),
        Some("CREATE TEMP TABLE t_new(a)")
    );
    for bad in [
        "SELECT 1",
        "CREATE VIEW v AS SELECT 1",
        "CREATE TABLE",
        "CREATE TABLE t AS SELECT 1",
        "CREATE TABLE t (a",
        "CREATE TABLE 'x' (a)",
        "CREATE TABLE s.",
        "CREATE TABLE x",
    ] {
        assert!(sqlite_parse_table(bad).is_none(), "{}", bad);
    }
    assert!(sqlite_rename_create("x", "y").is_none());
}

#[test]
fn sql_server_module_heads_are_rewritten() {
    let def = "-- note\nCREATE   VIEW dbo.v_pay AS SELECT a FROM dbo.payments";
    assert_eq!(ms_module_head(def).map(|x| x.0), Some("VIEW".to_string()));
    assert_eq!(
        ms_module(
            def,
            "CREATE OR ALTER",
            Some("app"),
            "v_pay",
            "dbo",
            Some("app")
        ),
        "CREATE OR ALTER VIEW [app].[v_pay] AS SELECT a FROM [app].payments"
    );
    assert_eq!(
        ms_module(
            "create or alter proc [dbo].[p] as select 1",
            "CREATE",
            None,
            "p",
            "dbo",
            None
        ),
        "CREATE PROCEDURE [p] as select 1"
    );
    assert_eq!(
        ms_module("SELECT dbo.x", "CREATE", None, "x", "dbo", None),
        "SELECT x"
    );
    assert!(ms_module_head("CREATE TABLE t (a int)").is_none());
    assert!(ms_module_head("CREATE VIEW").is_none());
    assert!(ms_module_head("CREATE VIEW (").is_none());
}

fn canon(d: Dialect) -> Canon<'static> {
    Canon {
        dialect: d,
        schema: "stage",
        qualify: Some("stage"),
        ignore_names: false,
        ignore_collation: false,
    }
}

fn col(name: &str, ty: &str) -> Column {
    Column {
        name: name.into(),
        type_name: ty.into(),
        nullable: true,
        ..Default::default()
    }
}

#[test]
fn column_definitions_per_dialect() {
    let pg = canon(Dialect::Postgres);
    let mut c = col("amount", "numeric(14,2)");
    c.nullable = false;
    c.default = Some("stage.f()".into());
    c.collation = Some("C".into());
    assert_eq!(
        pg.column_line(&c),
        "amount numeric(14,2) COLLATE \"C\" NOT NULL DEFAULT f()"
    );
    let mut i = col("id", "bigint");
    i.identity = Some("BY DEFAULT".into());
    assert_eq!(pg.column_def(&i), "bigint GENERATED BY DEFAULT AS IDENTITY");
    let mut g = col("total", "numeric");
    g.generated = Some("a * b".into());
    assert_eq!(
        pg.column_def(&g),
        "numeric GENERATED ALWAYS AS (a * b) STORED"
    );
    let mut nc = pg;
    nc.ignore_collation = true;
    assert_eq!(nc.column_def(&c), "numeric(14,2) NOT NULL DEFAULT f()");

    let my = canon(Dialect::Mysql);
    let mut m = col("ts", "datetime");
    m.nullable = false;
    m.default = Some("CURRENT_TIMESTAMP".into());
    m.on_update = Some("CURRENT_TIMESTAMP".into());
    m.collation = Some("utf8mb4_bin".into());
    assert_eq!(my.column_line(&m), "`ts` datetime COLLATE utf8mb4_bin NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP");
    let mut a = col("id", "int");
    a.identity = Some("AUTO_INCREMENT".into());
    a.nullable = false;
    assert_eq!(my.column_def(&a), "int NOT NULL AUTO_INCREMENT");
    let mut v = col("v", "int");
    v.generated = Some("a + 1".into());
    assert_eq!(my.column_def(&v), "int GENERATED ALWAYS AS (a + 1) VIRTUAL");
    v.generated_stored = true;
    assert_eq!(my.column_def(&v), "int GENERATED ALWAYS AS (a + 1) STORED");

    let ms = canon(Dialect::Mssql);
    let mut s = col("id", "int");
    s.identity = Some("1,1".into());
    s.nullable = false;
    s.collation = Some("Latin1_General_BIN".into());
    s.default = Some("((0))".into());
    assert_eq!(
        ms.column_line(&s),
        "[id] int COLLATE Latin1_General_BIN IDENTITY(1,1) NOT NULL DEFAULT ((0))"
    );
    let mut x = col("t", "int");
    x.generated = Some("([a]*(2))".into());
    assert_eq!(ms.column_def(&x), "AS ([a]*(2))");
    x.generated_stored = true;
    assert_eq!(ms.column_def(&x), "AS ([a]*(2)) PERSISTED");
    assert_eq!(ms.column_def(&col("n", "int")), "int NULL");

    let sq = canon(Dialect::Sqlite);
    let mut q = col("a", "TEXT");
    assert_eq!(sq.column_def(&q), "TEXT");
    q.definition = Some("TEXT   NOT NULL".into());
    assert_eq!(sq.column_line(&q), "a TEXT NOT NULL");
}

fn key(name: &str, cols: &[&str]) -> Key {
    Key {
        name: name.into(),
        columns: cols.iter().map(|c| c.to_string()).collect(),
        suffixes: vec![String::new(); cols.len()],
        ..Default::default()
    }
}

#[test]
fn constraints_and_indexes() {
    let pg = canon(Dialect::Postgres);
    assert_eq!(
        pg.primary_key(&key("t_pkey", &["id"])),
        "CONSTRAINT t_pkey PRIMARY KEY (id)"
    );
    assert_eq!(
        pg.unique(&key("t_a_key", &["a", "(lower(b))"])),
        "CONSTRAINT t_a_key UNIQUE (a, (lower(b)))"
    );
    assert_eq!(
        pg.check(&Check {
            name: "ck".into(),
            expression: "CHECK ((a > 0))".into(),
            auto_name: false
        }),
        "CONSTRAINT ck CHECK ((a > 0))"
    );
    let fk = ForeignKey {
        name: "fk".into(),
        columns: vec!["p".into()],
        ref_schema: "stage".into(),
        ref_table: "payments".into(),
        ref_columns: vec!["id".into()],
        on_delete: "CASCADE".into(),
        on_update: "SET NULL".into(),
        deferrable: "DEFERRABLE".into(),
        auto_name: false,
    };
    assert_eq!(
        pg.foreign_key(&fk),
        vec![
            "CONSTRAINT fk",
            "    FOREIGN KEY (p) REFERENCES stage.payments (id)",
            "    ON DELETE CASCADE",
            "    ON UPDATE SET NULL",
            "    DEFERRABLE"
        ]
    );
    let mut other = fk.clone();
    other.ref_schema = "billing".into();
    other.on_delete = "NO ACTION".into();
    other.on_update = "NO ACTION".into();
    other.deferrable = String::new();
    other.auto_name = true;
    assert_eq!(
        pg.foreign_key(&other),
        vec!["FOREIGN KEY (p) REFERENCES billing.payments (id)"]
    );
    let mut auto = fk.clone();
    auto.auto_name = true;
    assert_eq!(pg.foreign_key(&auto)[1], "ON DELETE CASCADE");

    let my = canon(Dialect::Mysql);
    let mut k = key("PRIMARY", &["id", "code"]);
    k.suffixes = vec![String::new(), "(10)".into()];
    assert_eq!(my.primary_key(&k), "PRIMARY KEY (`id`, `code`(10))");
    assert_eq!(my.unique(&key("u", &["a"])), "UNIQUE KEY `u` (`a`)");
    let mut myn = my;
    myn.ignore_names = true;
    assert_eq!(myn.unique(&key("u", &["a"])), "UNIQUE KEY (`a`)");
    assert_eq!(
        my.check(&Check {
            name: "c".into(),
            expression: "(`a` > 0)".into(),
            auto_name: false
        }),
        "CONSTRAINT `c` CHECK ((`a` > 0))"
    );

    let ms = canon(Dialect::Mssql);
    let mut mk = key("PK__t__1", &["id"]);
    mk.auto_name = true;
    mk.clustering = Some("CLUSTERED".into());
    mk.suffixes = vec![" ASC".into()];
    assert_eq!(ms.primary_key(&mk), "PRIMARY KEY CLUSTERED ([id] ASC)");
    assert_eq!(
        ms.check(&Check {
            name: "c".into(),
            expression: "([a]>(0))".into(),
            auto_name: false
        }),
        "CONSTRAINT [c] CHECK ([a]>(0))"
    );

    // indexes
    let ix = Index {
        name: "ix_a".into(),
        definition: "CREATE INDEX ix_a ON stage.t USING btree (a);".into(),
        ..Default::default()
    };
    assert_eq!(pg.index("t", &ix), "CREATE INDEX ix_a ON t USING btree (a)");
    let mut pgn = pg;
    pgn.ignore_names = true;
    assert_eq!(pgn.index("t", &ix), "CREATE INDEX ON t USING btree (a)");
    let sx = Index {
        name: "ix".into(),
        definition: "CREATE  UNIQUE INDEX ix ON t (a)".into(),
        ..Default::default()
    };
    assert_eq!(
        canon(Dialect::Sqlite).index("t", &sx),
        "CREATE UNIQUE INDEX ix ON t (a)"
    );
    let mx = Index {
        name: "ix".into(),
        columns: vec!["a".into(), "b".into()],
        suffixes: vec!["(5)".into(), " DESC".into()],
        ..Default::default()
    };
    assert_eq!(
        my.index("t", &mx),
        "CREATE INDEX `ix` ON `stage`.`t` (`a`(5), `b` DESC)"
    );
    let mut ft = mx.clone();
    ft.method = Some("FULLTEXT".into());
    assert_eq!(
        myn.index("t", &ft),
        "CREATE FULLTEXT INDEX ON `stage`.`t` (`a`(5), `b` DESC)"
    );
    let mut un = mx.clone();
    un.unique = true;
    assert!(my.index("t", &un).starts_with("CREATE UNIQUE INDEX"));
    let sx = Index {
        name: "ix".into(),
        unique: true,
        columns: vec!["a".into()],
        suffixes: vec![" DESC".into()],
        include: vec!["b".into()],
        filter: Some("([a] IS NOT NULL)".into()),
        method: Some("NONCLUSTERED".into()),
        ..Default::default()
    };
    assert_eq!(
        ms.index("t", &sx),
        "CREATE UNIQUE NONCLUSTERED INDEX [ix] ON [stage].[t] ([a] DESC) INCLUDE ([b]) WHERE ([a] IS NOT NULL)"
    );
    let mut msn = ms;
    msn.ignore_names = true;
    let plain = Index {
        name: "i".into(),
        columns: vec!["a".into()],
        ..Default::default()
    };
    assert_eq!(msn.index("t", &plain), "CREATE INDEX ON [stage].[t] ([a])");
    assert_eq!(
        drop_index_name(Dialect::Postgres, "CREATE INDEX CONCURRENTLY ix ON t (a)"),
        "CREATE INDEX CONCURRENTLY ON t (a)"
    );
    assert_eq!(
        drop_index_name(Dialect::Postgres, "CREATE INDEX ON t (a)"),
        "CREATE INDEX ON t (a)"
    );
}

#[test]
fn whole_tables_views_routines_sequences_triggers() {
    let pg = canon(Dialect::Postgres);
    let mut t = Table {
        name: "refunds".into(),
        columns: vec![col("id", "bigint"), col("amount", "numeric")],
        primary_key: Some(key("refunds_pkey", &["id"])),
        uniques: vec![key("u2", &["amount"]), key("u1", &["id", "amount"])],
        checks: vec![Check {
            name: "c".into(),
            expression: "CHECK (amount > 0)".into(),
            auto_name: false,
        }],
        foreign_keys: vec![ForeignKey {
            name: "fk".into(),
            columns: vec!["id".into()],
            ref_schema: "stage".into(),
            ref_table: "p".into(),
            ref_columns: vec!["id".into()],
            on_delete: "NO ACTION".into(),
            on_update: "NO ACTION".into(),
            ..Default::default()
        }],
        indexes: vec![Index {
            name: "ix".into(),
            definition: "CREATE INDEX ix ON stage.refunds USING btree (amount)".into(),
            ..Default::default()
        }],
        options: vec!["PARTITION BY RANGE (id)".into()],
        ..Default::default()
    };
    let lines = pg.table_lines(&t, Some(&["amount".to_string()]));
    assert_eq!(
        lines,
        vec![
            "CREATE TABLE stage.refunds (",
            "    amount numeric,",
            "    id bigint,",
            "    CONSTRAINT refunds_pkey PRIMARY KEY (id),",
            "    CONSTRAINT u1 UNIQUE (id, amount),",
            "    CONSTRAINT u2 UNIQUE (amount),",
            "    CONSTRAINT c CHECK (amount > 0),",
            "    CONSTRAINT fk",
            "        FOREIGN KEY (id) REFERENCES stage.p (id)",
            ") PARTITION BY RANGE (id);",
            "CREATE INDEX ix",
            "    ON refunds USING btree (amount);",
        ]
    );
    let my = canon(Dialect::Mysql);
    t.options = vec!["ENGINE=InnoDB".into(), "COLLATE=utf8mb4_bin".into()];
    t.indexes = vec![];
    assert!(my
        .table_lines(&t, None)
        .contains(&") ENGINE=InnoDB COLLATE=utf8mb4_bin;".to_string()));
    let mut myi = my;
    myi.ignore_collation = true;
    assert_eq!(myi.table_options(&t), " ENGINE=InnoDB");
    let sq = canon(Dialect::Sqlite);
    let st = Table {
        name: "t".into(),
        columns: vec![Column {
            name: "a".into(),
            type_name: "INT".into(),
            definition: Some("INT".into()),
            ..Default::default()
        }],
        items: vec!["UNIQUE (a)".into(), "CHECK (a  > 0)".into()],
        indexes: vec![
            Index {
                name: "i".into(),
                definition: "CREATE INDEX i ON t(a)".into(),
                ..Default::default()
            },
            Index {
                name: "j".into(),
                definition: "create index j on t(a)".into(),
                ..Default::default()
            },
        ],
        ..Default::default()
    };
    assert_eq!(
        sq.table_lines(&st, None),
        vec![
            "CREATE TABLE stage.t (",
            "    a INT,",
            "    CHECK (a > 0),",
            "    UNIQUE (a)",
            ");",
            "CREATE INDEX i",
            "    ON t(a);",
            "create index j on t(a);"
        ]
    );
    let empty = Table {
        name: "e".into(),
        ..Default::default()
    };
    assert_eq!(
        pg.table_lines(&empty, None),
        vec!["CREATE TABLE stage.e (", ");"]
    );

    let v = View {
        name: "v".into(),
        definition: " SELECT a\n   FROM stage.t;".into(),
        ..Default::default()
    };
    assert_eq!(
        pg.view_lines(&v),
        vec!["CREATE VIEW stage.v AS", " SELECT a", "   FROM t;"]
    );
    let mv = View {
        name: "m".into(),
        materialized: true,
        definition: "select 1".into(),
        options: vec!["WITH CASCADED CHECK OPTION".into()],
        ..Default::default()
    };
    assert_eq!(
        pg.view_lines(&mv),
        vec![
            "CREATE MATERIALIZED VIEW stage.m AS",
            "select 1 WITH CASCADED CHECK OPTION;"
        ]
    );
    let empty_view = View {
        name: "e".into(),
        definition: String::new(),
        ..Default::default()
    };
    assert_eq!(pg.view_lines(&empty_view), vec!["CREATE VIEW stage.e AS"]);
    let ms = canon(Dialect::Mssql);
    let mv2 = View {
        name: "v".into(),
        definition: "CREATE VIEW stage.v AS SELECT 1 FROM stage.t".into(),
        ..Default::default()
    };
    assert_eq!(
        ms.view_lines(&mv2),
        vec!["CREATE VIEW [stage].[v] AS SELECT 1 FROM t;"]
    );
    assert_eq!(
        sq.view_lines(&View {
            name: "v".into(),
            definition: "CREATE VIEW v AS SELECT 1".into(),
            ..Default::default()
        }),
        vec!["CREATE VIEW v AS SELECT 1;"]
    );
    let r = Routine {
        name: "f".into(),
        kind: "function".into(),
        definition: "CREATE OR REPLACE FUNCTION stage.f()\n RETURNS int\n".into(),
        ..Default::default()
    };
    assert_eq!(
        pg.routine_lines(&r),
        vec!["CREATE OR REPLACE FUNCTION f()", " RETURNS int"]
    );
    let mr = Routine {
        name: "f".into(),
        kind: "function".into(),
        definition: "CREATE FUNCTION dbo.f() RETURNS int AS BEGIN RETURN 1 END".into(),
        ..Default::default()
    };
    assert_eq!(
        ms.routine_lines(&mr),
        vec!["CREATE FUNCTION [stage].[f]() RETURNS int AS BEGIN RETURN 1 END;"]
    );
    let s = Sequence {
        name: "s".into(),
        data_type: "bigint".into(),
        start: "1".into(),
        increment: "1".into(),
        min: "1".into(),
        max: "9".into(),
        cache: "1".into(),
        cycle: false,
    };
    assert_eq!(pg.sequence_lines(&s).last().unwrap(), "    NO CYCLE;");
    assert!(pg.sequence_lines(&s).contains(&"    CACHE 1".to_string()));
    let s0 = Sequence {
        cache: "0".into(),
        cycle: true,
        ..s.clone()
    };
    assert!(ms.sequence_lines(&s0).contains(&"    NO CACHE".to_string()));
    assert_eq!(ms.sequence_lines(&s0).last().unwrap(), "    CYCLE;");
    let sn = Sequence {
        cache: String::new(),
        ..s
    };
    assert_eq!(pg.sequence_lines(&sn).len(), 7);
    let g = Trigger {
        name: "g".into(),
        table: "t".into(),
        definition:
            "CREATE TRIGGER g BEFORE INSERT ON stage.t FOR EACH ROW EXECUTE FUNCTION stage.f()"
                .into(),
    };
    assert_eq!(
        pg.trigger_lines(&g),
        vec!["CREATE TRIGGER g BEFORE INSERT ON t FOR EACH ROW EXECUTE FUNCTION f();"]
    );
    let mg = Trigger {
        name: "g".into(),
        table: "t".into(),
        definition: "CREATE TRIGGER dbo.g ON dbo.t AFTER INSERT AS SET NOCOUNT ON".into(),
    };
    assert_eq!(
        ms.trigger_lines(&mg),
        vec!["CREATE TRIGGER [stage].[g] ON dbo.t AFTER INSERT AS SET NOCOUNT ON;"]
    );
    assert_eq!(
        sq.trigger_lines(&Trigger {
            definition: "CREATE TRIGGER g AFTER INSERT ON t BEGIN SELECT 1; END".into(),
            ..g
        }),
        vec!["CREATE TRIGGER g AFTER INSERT ON t BEGIN SELECT 1; END;"]
    );
}
