use super::*;

fn row(cells: &[Option<&str>]) -> Row {
    cells.iter().map(|c| c.map(str::to_string)).collect()
}

fn s(v: &str) -> Option<&str> {
    Some(v)
}

#[test]
fn postgres_rows() {
    let tables = pg_tables(&[
        row(&[
            s("t"),
            s("id"),
            s("integer"),
            s("0"),
            s("nextval('stage.t_id_seq'::regclass)"),
            s(""),
            s(""),
            None,
            s("t_id_seq"),
            None,
        ]),
        row(&[
            s("t"),
            s("n"),
            s("bigint"),
            s("1"),
            s("nextval('other_seq'::regclass)"),
            s(""),
            s(""),
            s("C"),
            s("t_n_seq"),
            None,
        ]),
        row(&[
            s("t"),
            s("g"),
            s("integer"),
            s("1"),
            s("a + 1"),
            s(""),
            s("s"),
            None,
            None,
            None,
        ]),
        row(&[
            s("t"),
            s("i"),
            s("bigint"),
            s("0"),
            None,
            s("a"),
            s(""),
            None,
            None,
            None,
        ]),
        row(&[
            s("t"),
            s("d"),
            s("smallint"),
            s("0"),
            None,
            s("d"),
            s(""),
            None,
            None,
            None,
        ]),
        row(&[
            s("p"),
            None,
            None,
            None,
            None,
            None,
            None,
            None,
            None,
            s("RANGE (id)"),
        ]),
        row(&[
            s("p"),
            s("x"),
            s("text"),
            s("1"),
            s("nextval('s'::regclass)"),
            s(""),
            s(""),
            None,
            s("s"),
            s("RANGE (id)"),
        ]),
    ]);
    let t = &tables[0];
    assert_eq!(t.columns[0].type_name, "serial");
    assert!(t.columns[0].default.is_none());
    assert_eq!(t.columns[1].type_name, "bigint");
    assert_eq!(t.columns[1].collation.as_deref(), Some("C"));
    assert_eq!(t.columns[2].generated.as_deref(), Some("a + 1"));
    assert!(t.columns[2].generated_stored && t.columns[2].default.is_none());
    assert_eq!(t.columns[3].identity.as_deref(), Some("ALWAYS"));
    assert_eq!(t.columns[4].identity.as_deref(), Some("BY DEFAULT"));
    assert_eq!(tables[1].options, vec!["PARTITION BY RANGE (id)"]);
    assert_eq!(tables[1].columns[0].type_name, "text");
    assert_eq!(
        pg_serial("smallint", Some("nextval('s'::regclass)"), Some("s")),
        Some("smallserial")
    );
    assert_eq!(pg_serial("integer", Some("nextval('x"), Some("s")), None);

    let mut tables = tables;
    pg_constraints(
        &mut tables,
        &[
            row(&[
                s("t"),
                s("t_pkey"),
                s("p"),
                None,
                None,
                None,
                None,
                None,
                s(""),
                s("id"),
                None,
            ]),
            row(&[
                s("t"),
                s("t_u"),
                s("u"),
                None,
                None,
                None,
                None,
                None,
                s(""),
                s("n"),
                None,
            ]),
            row(&[
                s("t"),
                s("t_c"),
                s("c"),
                s("CHECK (n > 0)"),
                None,
                None,
                None,
                None,
                s(""),
                None,
                None,
            ]),
            row(&[
                s("t"),
                s("t_fk"),
                s("f"),
                None,
                s("stage"),
                s("p"),
                s("c"),
                s("a"),
                s("DEFERRABLE"),
                s("n"),
                s("x"),
            ]),
            row(&[
                s("new"),
                s("new_pkey"),
                s("p"),
                None,
                None,
                None,
                None,
                None,
                s(""),
                s("id"),
                None,
            ]),
        ],
    );
    let t = &tables[0];
    assert_eq!(t.primary_key.as_ref().unwrap().columns, vec!["id"]);
    assert_eq!(t.uniques[0].name, "t_u");
    assert_eq!(t.checks[0].expression, "CHECK (n > 0)");
    let f = &t.foreign_keys[0];
    assert_eq!(
        (
            f.on_delete.as_str(),
            f.on_update.as_str(),
            f.deferrable.as_str()
        ),
        ("CASCADE", "NO ACTION", "DEFERRABLE")
    );
    assert_eq!(tables.last().unwrap().name, "new");
    pg_indexes(
        &mut tables,
        &[
            row(&[
                s("t"),
                s("ix"),
                s("1"),
                s("CREATE UNIQUE INDEX ix ON stage.t USING btree (n, lower(x))"),
                s("n"),
            ]),
            row(&[s("t"), s("ix"), s("1"), s("…"), None]),
        ],
    );
    assert_eq!(tables[0].indexes[0].columns, vec!["n", "(expression)"]);
    assert!(tables[0].indexes[0].unique);

    let views = pg_views(
        &[
            row(&[s("v"), s("v"), s(" SELECT 1;")]),
            row(&[s("m"), s("m"), s(" SELECT 2;")]),
        ],
        &[row(&[s("v"), s("a"), s("integer")])],
        &[
            row(&[s("v"), s("stage"), s("t"), s("n")]),
            row(&[s("m"), s("stage"), s("v"), None]),
        ],
    );
    assert_eq!(views[0].columns, vec!["a integer"]);
    assert!(views[1].materialized);
    assert_eq!(views[1].depends_on[0].column, None);
    let r = pg_routines(&[row(&[
        s("f"),
        s("(a integer)"),
        s("function"),
        s("CREATE …"),
        s("integer"),
    ])]);
    assert_eq!(r[0].signature, "(a integer)");
    let q = sequences(&[row(&[
        s("q"),
        s("bigint"),
        s("1"),
        s("1"),
        s("1"),
        s("9"),
        s("1"),
        s("1"),
    ])]);
    assert!(q[0].cycle);
    let g = triggers(&[row(&[s("g"), s("t"), s("CREATE TRIGGER …")])]);
    assert_eq!(g[0].table, "t");
}

#[test]
fn mysql_rows() {
    let my = |name: &str,
              ty: &str,
              null: &str,
              def: Option<&str>,
              extra: &str,
              gen: Option<&str>,
              data: &str| {
        row(&[
            s("t"),
            s(name),
            s(ty),
            s(null),
            def,
            s(extra),
            gen,
            s("utf8mb4_bin"),
            s(""),
            s("InnoDB"),
            s("utf8mb4_bin"),
            s(data),
        ])
    };
    let rows = vec![
        my("id", "int(11)", "0", None, "auto_increment", None, "int"),
        my("flag", "tinyint(1)", "1", s("0"), "", None, "tinyint"),
        my("name", "varchar(20)", "1", s("o'n\\"), "", None, "varchar"),
        my(
            "ts",
            "datetime",
            "0",
            s("CURRENT_TIMESTAMP"),
            "DEFAULT_GENERATED on update CURRENT_TIMESTAMP",
            None,
            "datetime",
        ),
        my(
            "e",
            "int",
            "1",
            s("(1 + 1)"),
            "DEFAULT_GENERATED",
            None,
            "int",
        ),
        my(
            "e2",
            "varchar(9)",
            "1",
            s("uuid()"),
            "DEFAULT_GENERATED",
            None,
            "varchar",
        ),
        my(
            "g",
            "int",
            "1",
            None,
            "STORED GENERATED",
            s("id + 1"),
            "int",
        ),
        row(&[
            s("t"),
            s("c"),
            s("text"),
            s("1"),
            None,
            s(""),
            None,
            s("utf8mb4_general_ci"),
            s("note"),
            s("InnoDB"),
            s("utf8mb4_bin"),
            s("text"),
        ]),
        row(&[
            s("empty"),
            None,
            None,
            None,
            None,
            None,
            None,
            None,
            None,
            None,
            None,
            None,
        ]),
    ];
    let t = mysql_tables(&rows, false);
    let c = &t[0].columns;
    assert_eq!(c[0].type_name, "int");
    assert_eq!(c[0].identity.as_deref(), Some("AUTO_INCREMENT"));
    assert_eq!(c[1].type_name, "tinyint(1)");
    assert_eq!(c[1].default.as_deref(), Some("0"));
    assert_eq!(c[2].default.as_deref(), Some("'o''n\\\\'"));
    assert_eq!(c[3].default.as_deref(), Some("CURRENT_TIMESTAMP"));
    assert_eq!(c[3].on_update.as_deref(), Some("CURRENT_TIMESTAMP"));
    assert_eq!(c[4].default.as_deref(), Some("((1 + 1))"));
    assert_eq!(c[5].default.as_deref(), Some("(uuid())"));
    assert_eq!(c[6].generated.as_deref(), Some("id + 1"));
    assert!(c[6].generated_stored && c[6].default.is_none());
    assert_eq!(c[7].collation.as_deref(), Some("utf8mb4_general_ci"));
    assert_eq!(c[7].comment.as_deref(), Some("note"));
    assert!(c[0].collation.is_none());
    assert_eq!(t[0].options, vec!["ENGINE=InnoDB", "COLLATE=utf8mb4_bin"]);
    assert!(t[1].columns.is_empty() && t[1].options.is_empty());
    // MariaDB writes SQL defaults already
    let m = mysql_tables(
        &[
            my("a", "int(11)", "1", s("NULL"), "", None, "int"),
            my("b", "varchar(3)", "1", s("'x'"), "", None, "varchar"),
        ],
        true,
    );
    assert!(m[0].columns[0].default.is_none());
    assert_eq!(m[0].columns[1].default.as_deref(), Some("'x'"));
    assert_eq!(
        mysql_type("bigint(20) unsigned", "bigint"),
        "bigint unsigned"
    );
    assert_eq!(mysql_type("decimal(10,2)", "decimal"), "decimal(10,2)");

    let mut t = t;
    mysql_constraints(
        &mut t,
        &[
            row(&[s("t"), s("PRIMARY"), s("id"), None, s("A"), s("BTREE")]),
            row(&[s("t"), s("u"), s("name"), s("10"), s("D"), s("BTREE")]),
            row(&[s("t"), s("u"), None, None, s("A"), s("BTREE")]),
        ],
        &[row(&[
            s("t"),
            s("fk"),
            s("db"),
            s("p"),
            s("RESTRICT"),
            s("CASCADE"),
            s("id"),
            s("x"),
        ])],
        &[row(&[s("t"), s("ck"), s("(`id` > 0)")])],
    );
    assert_eq!(t[0].primary_key.as_ref().unwrap().columns, vec!["id"]);
    assert_eq!(t[0].uniques[0].suffixes, vec!["(10) DESC", ""]);
    assert_eq!(t[0].uniques[0].columns[1], "(expression)");
    assert_eq!(t[0].foreign_keys[0].on_delete, "NO ACTION");
    assert_eq!(t[0].foreign_keys[0].on_update, "CASCADE");
    assert_eq!(t[0].checks[0].expression, "(`id` > 0)");
    mysql_indexes(
        &mut t,
        &[
            row(&[s("t"), s("ft"), s("name"), None, None, s("FULLTEXT")]),
            row(&[s("t"), s("ix"), s("id"), None, s("A"), s("BTREE")]),
        ],
    );
    assert_eq!(t[0].indexes[0].method.as_deref(), Some("FULLTEXT"));
    assert!(t[0].indexes[1].method.is_none());
    let v = mysql_views(&[
        row(&[s("v"), s("select 1"), s("CASCADED"), s("INVOKER")]),
        row(&[s("w"), s("select 2"), s("NONE"), s("DEFINER")]),
    ]);
    assert_eq!(v[0].options, vec!["WITH CASCADED CHECK OPTION"]);
    assert!(v[1].options.is_empty());
    let r = mysql_routines(&[
        row(&[
            s("f"),
            s("function"),
            s("int"),
            s("RETURN p + 1"),
            s("YES"),
            s("READS SQL DATA"),
            s("INVOKER"),
            None,
            s("p"),
            s("int"),
        ]),
        row(&[
            s("p"),
            s("procedure"),
            None,
            s("BEGIN SELECT 1; END"),
            s("NO"),
            s("CONTAINS SQL"),
            s("DEFINER"),
            s("IN"),
            s("a`b"),
            s("varchar(5)"),
        ]),
        row(&[
            s("p"),
            s("procedure"),
            None,
            s("BEGIN SELECT 1; END"),
            s("NO"),
            s("CONTAINS SQL"),
            s("DEFINER"),
            s("OUT"),
            s("c"),
            s("int"),
        ]),
        row(&[
            s("q"),
            s("procedure"),
            None,
            s("SELECT 1"),
            s("NO"),
            s(""),
            s("DEFINER"),
            None,
            None,
            None,
        ]),
    ]);
    assert_eq!(r[0].definition, "CREATE FUNCTION `f`(`p` int) RETURNS int\nDETERMINISTIC\nREADS SQL DATA\nSQL SECURITY INVOKER\nRETURN p + 1");
    assert_eq!(r[0].signature, "(int)");
    assert_eq!(
        r[1].definition,
        "CREATE PROCEDURE `p`(IN `a``b` varchar(5), OUT `c` int)\nBEGIN SELECT 1; END"
    );
    assert_eq!(r[2].definition, "CREATE PROCEDURE `q`()\nSELECT 1");
    let g = mysql_triggers(&[row(&[
        s("g"),
        s("t"),
        s("BEFORE"),
        s("INSERT"),
        s("SET NEW.a = 1"),
    ])]);
    assert_eq!(
        g[0].definition,
        "CREATE TRIGGER `g` BEFORE INSERT ON `t` FOR EACH ROW\nSET NEW.a = 1"
    );
}

#[test]
fn mssql_rows() {
    let t = mssql_tables(&[
        row(&[
            s("t"),
            s("id"),
            s("int"),
            s("4"),
            s("10"),
            s("0"),
            s("0"),
            None,
            None,
            s("0"),
            s("1,1"),
            None,
            s("0"),
            None,
            None,
        ]),
        row(&[
            s("t"),
            s("n"),
            s("nvarchar"),
            s("40"),
            s("0"),
            s("0"),
            s("1"),
            s("(N'x')"),
            s("DF__t__n__1"),
            s("1"),
            None,
            None,
            s("0"),
            s("Latin1_General_BIN"),
            None,
        ]),
        row(&[
            s("t"),
            s("d"),
            s("decimal"),
            s("9"),
            s("14"),
            s("2"),
            s("1"),
            None,
            None,
            s("0"),
            None,
            None,
            s("0"),
            None,
            None,
        ]),
        row(&[
            s("t"),
            s("c"),
            s("int"),
            s("4"),
            s("10"),
            s("0"),
            s("1"),
            None,
            None,
            s("0"),
            None,
            s("([id]*(2))"),
            s("1"),
            None,
            None,
        ]),
        row(&[
            s("t"),
            s("u"),
            s("Money]"),
            s("8"),
            s("19"),
            s("4"),
            s("1"),
            None,
            None,
            s("0"),
            None,
            None,
            s("0"),
            None,
            s("dbo"),
        ]),
        row(&[
            s("e"),
            None,
            None,
            None,
            None,
            None,
            None,
            None,
            None,
            None,
            None,
            None,
            None,
            None,
            None,
        ]),
    ]);
    let c = &t[0].columns;
    assert_eq!(c[0].identity.as_deref(), Some("1,1"));
    assert_eq!(c[1].type_name, "nvarchar(20)");
    assert!(c[1].default_auto_name);
    assert_eq!(c[1].collation.as_deref(), Some("Latin1_General_BIN"));
    assert_eq!(c[2].type_name, "decimal(14,2)");
    assert!(c[3].generated_stored);
    assert_eq!(c[4].type_name, "[dbo].[Money]]]");
    let mut t = t;
    mssql_constraints(
        &mut t,
        &[
            row(&[
                s("t"),
                s("PK__t"),
                s("PK"),
                s("1"),
                s("CLUSTERED"),
                s("id"),
                s("0"),
            ]),
            row(&[
                s("t"),
                s("uq"),
                s("UQ"),
                s("0"),
                s("NONCLUSTERED"),
                s("n"),
                s("1"),
            ]),
        ],
        &[row(&[
            s("t"),
            s("fk"),
            s("dbo"),
            s("p"),
            s("SET_NULL"),
            s("NO_ACTION"),
            s("id"),
            s("x"),
            s("1"),
        ])],
        &[row(&[s("t"), s("ck"), s("([id]>(0))"), s("0")])],
    );
    assert!(t[0].primary_key.as_ref().unwrap().auto_name);
    assert_eq!(t[0].uniques[0].suffixes, vec![" DESC"]);
    assert_eq!(t[0].foreign_keys[0].on_delete, "SET NULL");
    assert!(t[0].foreign_keys[0].auto_name);
    mssql_indexes(
        &mut t,
        &[
            row(&[
                s("t"),
                s("ix"),
                s("0"),
                s("NONCLUSTERED"),
                s("([n] IS NOT NULL)"),
                s("n"),
                s("0"),
                s("0"),
            ]),
            row(&[
                s("t"),
                s("ix"),
                s("0"),
                s("NONCLUSTERED"),
                None,
                s("d"),
                s("0"),
                s("1"),
            ]),
        ],
    );
    assert_eq!(t[0].indexes[0].include, vec!["d"]);
    assert_eq!(t[0].indexes[0].columns, vec!["n"]);
    let v = mssql_views(
        &[row(&[s("v"), s("CREATE VIEW v AS SELECT 1")])],
        &[row(&[s("v"), s("dbo"), s("t"), None])],
    );
    assert_eq!(v[0].depends_on.len(), 1);
    assert_eq!(
        mssql_routines(&[row(&[
            s("p"),
            s("procedure"),
            s("CREATE PROC p AS SELECT 1")
        ])])[0]
            .kind,
        "procedure"
    );
}

#[test]
fn sqlite_rows_and_merging() {
    let master = vec![
        row(&[s("table"), s("t"), s("t"), s("CREATE TABLE t (id INTEGER PRIMARY KEY, \"a b\" TEXT NOT NULL DEFAULT 'x', g INT AS (id * 2), CHECK (id > 0)) STRICT")]),
        row(&[s("table"), s("bad"), s("bad"), s("CREATE VIRTUAL TABLE bad USING fts5(x)")]),
        row(&[s("index"), s("ix"), s("t"), s("CREATE UNIQUE INDEX ix ON t(id)")]),
        row(&[s("view"), s("v"), s("v"), s("CREATE VIEW v AS SELECT 1")]),
        row(&[s("trigger"), s("g"), s("t"), s("CREATE TRIGGER g AFTER INSERT ON t BEGIN SELECT 1; END")]),
    ];
    let cols = vec![
        row(&[s("t"), s("id"), s("INTEGER"), s("0"), None, s("1"), s("0")]),
        row(&[
            s("t"),
            s("a b"),
            s("TEXT"),
            s("1"),
            s("'x'"),
            s("0"),
            s("0"),
        ]),
        row(&[s("t"), s("g"), s("INT"), s("0"), None, s("0"), s("2")]),
        row(&[s("t"), s("h"), s("INT"), s("0"), None, s("0"), s("1")]),
    ];
    let mut snap = SchemaSnapshot {
        dialect: Dialect::Sqlite,
        schema: "main".into(),
        ..Default::default()
    };
    merge_part(&mut snap, PART_TABLES, &[master.clone(), cols]);
    merge_part(&mut snap, PART_CONSTRAINTS, &[master.clone()]);
    merge_part(&mut snap, PART_INDEXES, &[master.clone()]);
    merge_part(&mut snap, PART_VIEWS, &[master.clone()]);
    merge_part(&mut snap, PART_TRIGGERS, &[master]);
    let t = snap.table("t").unwrap();
    assert_eq!(t.columns.len(), 3);
    assert_eq!(
        t.columns[1].definition.as_deref(),
        Some("TEXT NOT NULL DEFAULT 'x'")
    );
    assert!(!t.columns[1].nullable);
    assert!(t.columns[2].generated.is_some());
    assert_eq!(t.items, vec!["CHECK (id > 0)"]);
    assert_eq!(t.options, vec!["STRICT"]);
    assert!(t.indexes[0].unique);
    assert_eq!(snap.views.len(), 1);
    assert_eq!(snap.triggers.len(), 1);
    assert!(snap.table("bad").unwrap().columns.is_empty());
}

#[test]
fn parts_are_dispatched_per_engine() {
    for d in [Dialect::Postgres, Dialect::Mysql, Dialect::Mssql] {
        for p in ALL_PARTS {
            let mut snap = SchemaSnapshot {
                dialect: d,
                ..Default::default()
            };
            merge_part(&mut snap, p, &[]);
            merge_part(&mut snap, "nope", &[]);
        }
    }
    assert_eq!(ordered_parts(None).len(), 7);
    assert_eq!(
        ordered_parts(Some(vec!["views".into(), "tables".into()])),
        vec!["tables", "views"]
    );
    assert_eq!(dialect_of(Driver::Mssql), Some(Dialect::Mssql));
    assert_eq!(dialect_of(Driver::Redis), None);
    assert!(unsupported_part(Dialect::Sqlite, PART_ROUTINES).is_some());
    assert!(unsupported_part(Dialect::Sqlite, PART_SEQUENCES).is_some());
    assert!(unsupported_part(Dialect::Mysql, PART_SEQUENCES).is_some());
    assert!(unsupported_part(Dialect::Postgres, PART_SEQUENCES).is_none());
    assert_eq!(rule(Dialect::Postgres, Some("r")), "RESTRICT");
}
