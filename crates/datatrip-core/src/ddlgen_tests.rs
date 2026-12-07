use super::*;

const ALL: DdlOpts = DdlOpts {
    indexes: true,
    comments: true,
    qualified: true,
};

#[test]
fn idents() {
    assert_eq!(pg_ident("orders"), "orders");
    assert_eq!(pg_ident("Orders"), "\"Orders\"");
    assert_eq!(pg_ident("user"), "\"user\"");
    assert_eq!(pg_ident("a\"b"), "\"a\"\"b\"");
    assert_eq!(ms_ident("a]b"), "[a]]b]");
    assert_eq!(sql_string("it's"), "'it''s'");
}

#[test]
fn pg_table() {
    let cols = vec![
        PgColumn {
            name: "id".into(),
            type_name: "bigint".into(),
            not_null: true,
            identity: Some('a'),
            ..Default::default()
        },
        PgColumn {
            name: "status".into(),
            type_name: "text".into(),
            not_null: true,
            default: Some("'pending'::text".into()),
            comment: Some("It's the state".into()),
            ..Default::default()
        },
        PgColumn {
            name: "paid_at".into(),
            type_name: "timestamp with time zone".into(),
            ..Default::default()
        },
    ];
    let cons = vec![PgConstraint {
        name: "orders_pkey".into(),
        def: "PRIMARY KEY (id)".into(),
    }];
    let idx =
        vec!["CREATE INDEX orders_status_idx ON public.orders USING btree (status)".to_string()];
    let t = PgTable {
        schema: "public",
        name: "orders",
        unlogged: false,
        partition_by: None,
        columns: &cols,
        constraints: &cons,
        indexes: &idx,
        comment: Some("One row per checkout".into()),
    };
    let s = pg_table_ddl(&t, ALL);
    assert!(
        s.starts_with("CREATE TABLE public.orders (\n    id      bigint"),
        "{}",
        s
    );
    assert!(s.contains("GENERATED ALWAYS AS IDENTITY,\n"));
    assert!(s.contains("NOT NULL DEFAULT 'pending'::text,\n"));
    assert!(s.contains("    CONSTRAINT orders_pkey PRIMARY KEY (id)\n);\n"));
    assert!(s.contains("CREATE INDEX orders_status_idx ON public.orders USING btree (status);"));
    assert!(s.contains("COMMENT ON COLUMN public.orders.status IS 'It''s the state';"));
    let s2 = pg_table_ddl(
        &t,
        DdlOpts {
            indexes: false,
            comments: false,
            qualified: false,
        },
    );
    assert!(s2.starts_with("CREATE TABLE orders ("));
    assert!(!s2.contains("INDEX") && !s2.contains("COMMENT"));
    assert_eq!(
        pg_unqualify_index(
            "CREATE UNIQUE INDEX x ON public.orders USING btree (a)",
            "public"
        ),
        "CREATE UNIQUE INDEX x ON orders USING btree (a)"
    );
    assert_eq!(
        pg_unqualify_routine(
            "CREATE OR REPLACE FUNCTION public.f(a integer)\n RETURNS int",
            "public"
        ),
        "CREATE OR REPLACE FUNCTION f(a integer)\n RETURNS int"
    );
}

#[test]
fn pg_view_and_sequence() {
    let v = pg_view_ddl("public", "v", false, " SELECT 1;", Some("x"), ALL);
    assert_eq!(
        v,
        "CREATE OR REPLACE VIEW public.v AS\nSELECT 1;\n\nCOMMENT ON VIEW public.v IS 'x';\n"
    );
    let s = PgSequence {
        type_name: "bigint".into(),
        start: "1".into(),
        increment: "1".into(),
        min: "1".into(),
        max: "9223372036854775807".into(),
        cache: "1".into(),
        cycle: false,
        owned_by: Some("public.orders.id".into()),
    };
    let d = pg_sequence_ddl("public", "orders_id_seq", &s, None, ALL);
    assert!(d.starts_with("CREATE SEQUENCE public.orders_id_seq\n    START WITH 1"));
    assert!(d.contains("OWNED BY public.orders.id;"));
}

#[test]
fn ms_table() {
    assert_eq!(ms_type("nvarchar", 510, 0, 0), "nvarchar(255)");
    assert_eq!(ms_type("varbinary", -1, 0, 0), "varbinary(max)");
    assert_eq!(ms_type("decimal", 9, 12, 2), "decimal(12,2)");
    assert_eq!(ms_type("datetime2", 8, 27, 7), "datetime2");
    assert_eq!(ms_type("int", 4, 10, 0), "int");
    let cols = vec![
        MsColumn {
            name: "id".into(),
            type_text: "bigint".into(),
            identity: Some(("1".into(), "1".into())),
            ..Default::default()
        },
        MsColumn {
            name: "name".into(),
            type_text: "nvarchar(255)".into(),
            nullable: true,
            default_name: Some("DF_t_name".into()),
            default_def: Some("(N'x')".into()),
            comment: Some("Name".into()),
            ..Default::default()
        },
    ];
    let keys = vec![MsKey {
        name: "PK_t".into(),
        kind: "PK".into(),
        type_desc: "CLUSTERED".into(),
        cols: vec![("id".into(), false)],
    }];
    let fks = vec![MsFk {
        name: "FK_t_o".into(),
        cols: vec!["id".into()],
        ref_schema: "dbo".into(),
        ref_table: "o".into(),
        ref_cols: vec!["id".into()],
        on_delete: "CASCADE".into(),
        on_update: "NO_ACTION".into(),
    }];
    let idx = vec![MsIndex {
        name: "IX_t_name".into(),
        unique: false,
        type_desc: "NONCLUSTERED".into(),
        keys: vec![("name".into(), true)],
        included: vec!["id".into()],
        filter: Some("([name] IS NOT NULL)".into()),
    }];
    let checks = vec![("CK_t".to_string(), "([id]>(0))".to_string())];
    let t = MsTable {
        schema: "dbo",
        name: "t",
        columns: &cols,
        keys: &keys,
        fks: &fks,
        checks: &checks,
        indexes: &idx,
        comment: None,
    };
    let s = ms_table_ddl(&t, ALL);
    assert!(
        s.contains("    [id]   bigint IDENTITY(1,1) NOT NULL,\n"),
        "{}",
        s
    );
    assert!(s.contains("[name] nvarchar(255) NULL CONSTRAINT [DF_t_name] DEFAULT (N'x'),"));
    assert!(s.contains("CONSTRAINT [PK_t] PRIMARY KEY CLUSTERED ([id] ASC),"));
    assert!(s.contains("REFERENCES [dbo].[o] ([id]) ON DELETE CASCADE,"));
    assert!(s.contains("CONSTRAINT [CK_t] CHECK ([id]>(0))\n);"));
    assert!(s.contains("CREATE NONCLUSTERED INDEX [IX_t_name] ON [dbo].[t] ([name] DESC) INCLUDE ([id]) WHERE ([name] IS NOT NULL);"));
    assert!(s.contains("N'COLUMN', N'name';"));
}

#[test]
fn mysql_post() {
    let s = "CREATE TABLE `t` (\n  `id` int NOT NULL COMMENT 'the ''id''',\n  `a` varchar(3) DEFAULT ' COMMENT ''x''',\n  PRIMARY KEY (`id`),\n  UNIQUE KEY `u` (`a`),\n  KEY `k` (`a`)\n) ENGINE=InnoDB COMMENT='tbl'";
    let c = strip_mysql_comments(s);
    assert!(c.contains("`id` int NOT NULL,"));
    assert!(c.contains("DEFAULT ' COMMENT ''x''',"));
    assert!(c.ends_with(") ENGINE=InnoDB"));
    let i = strip_mysql_indexes(s);
    assert!(i.contains("UNIQUE KEY `u` (`a`)\n) ENGINE"), "{}", i);
    assert!(!i.contains("KEY `k`"));
    assert_eq!(
        mysql_qualify("CREATE TABLE `t` (", "TABLE", "t", "shop"),
        "CREATE TABLE `shop`.`t` ("
    );
    assert_eq!(finish_statement("SELECT 1\n\n"), "SELECT 1;\n");
}

const NONE: DdlOpts = DdlOpts {
    indexes: false,
    comments: false,
    qualified: false,
};

#[test]
fn qualified_names_and_literals() {
    assert_eq!(ms_qname("dbo", "t", true), "[dbo].[t]");
    assert_eq!(ms_qname("dbo", "t", false), "[t]");
    assert_eq!(ms_qname("", "t", true), "[t]");
    assert_eq!(pg_qname("", "t", true), "t");
    assert_eq!(pg_qname("Sales", "order", true), "\"Sales\".\"order\"");
    assert_eq!(ms_string("o'k"), "N'o''k'");
    assert_eq!(pg_ident(""), "\"\"");
    assert_eq!(pg_ident("_x$1"), "_x$1");
    assert_eq!(pg_ident("1x"), "\"1x\"");
    assert_eq!(pg_ident("caf\u{e9}"), "\"caf\u{e9}\"");
    assert_eq!(strip_semicolon("SELECT 1 ;  "), "SELECT 1");
    assert_eq!(strip_semicolon("SELECT 1"), "SELECT 1");
}

#[test]
fn pg_table_every_column_form() {
    let cols = vec![
        PgColumn {
            name: "a".into(),
            type_name: "text".into(),
            collation: Some("C".into()),
            ..Default::default()
        },
        PgColumn {
            name: "b".into(),
            type_name: "integer".into(),
            identity: Some('d'),
            ..Default::default()
        },
        PgColumn {
            name: "c".into(),
            type_name: "integer".into(),
            generated: true,
            default: Some("(b * 2)".into()),
            ..Default::default()
        },
        PgColumn {
            name: "d".into(),
            type_name: "integer".into(),
            generated: true,
            ..Default::default()
        },
        PgColumn {
            name: "a_very_long_column_name_over_twenty_eight_chars".into(),
            type_name: "character varying(200) with a long type name".into(),
            not_null: true,
            ..Default::default()
        },
    ];
    let idx = vec!["CREATE INDEX i ON s.t USING btree (a);".to_string()];
    let t = PgTable {
        schema: "s",
        name: "t",
        unlogged: true,
        partition_by: Some("RANGE (b)".into()),
        columns: &cols,
        constraints: &[],
        indexes: &idx,
        comment: None,
    };
    let s = pg_table_ddl(
        &t,
        DdlOpts {
            indexes: true,
            comments: true,
            qualified: false,
        },
    );
    assert!(s.starts_with("CREATE UNLOGGED TABLE t (\n"), "{}", s);
    assert!(s.contains(" COLLATE \"C\""), "{}", s);
    assert!(s.contains(" GENERATED BY DEFAULT AS IDENTITY"));
    assert!(s.contains(" GENERATED ALWAYS AS ((b * 2)) STORED"));
    assert!(s.contains(") PARTITION BY RANGE (b);\n"));
    assert!(
        s.contains("CREATE INDEX i ON t USING btree (a);\n"),
        "{}",
        s
    );
    assert!(!s.contains("COMMENT ON"));
    assert_eq!(
        pg_unqualify_index("CREATE INDEX i ON ONLY s.t USING btree (a)", "s"),
        "CREATE INDEX i ON ONLY t USING btree (a)"
    );
}

#[test]
fn pg_sequence_and_views_every_option() {
    let s = PgSequence {
        type_name: "integer".into(),
        start: "10".into(),
        increment: "5".into(),
        min: "1".into(),
        max: "1000".into(),
        cache: "20".into(),
        cycle: true,
        owned_by: None,
    };
    let d = pg_sequence_ddl("public", "s", &s, Some("it's"), ALL);
    assert_eq!(
        d,
        "CREATE SEQUENCE public.s\n    AS integer\n    START WITH 10\n    INCREMENT BY 5\n    MINVALUE 1\n    MAXVALUE 1000\n    CACHE 20\n    CYCLE;\n\nCOMMENT ON SEQUENCE public.s IS 'it''s';\n"
    );
    assert!(!pg_sequence_ddl("public", "s", &s, Some("x"), NONE).contains("COMMENT"));
    let m = pg_view_ddl("public", "mv", true, "\n SELECT 1", Some("m"), ALL);
    assert_eq!(
        m,
        "CREATE MATERIALIZED VIEW public.mv AS\nSELECT 1;\n\nCOMMENT ON MATERIALIZED VIEW public.mv IS 'm';\n"
    );
    assert_eq!(
        pg_view_ddl("public", "v", false, "SELECT 1", Some("x"), NONE),
        "CREATE OR REPLACE VIEW v AS\nSELECT 1;\n"
    );
    assert_eq!(
        pg_unqualify_routine("CREATE OR REPLACE PROCEDURE app.p()\nLANGUAGE sql", "app"),
        "CREATE OR REPLACE PROCEDURE p()\nLANGUAGE sql"
    );
    assert_eq!(pg_unqualify_routine("", "app"), "");
    assert_eq!(
        pg_routine_comment("FUNCTION", "public.f", "a integer", "it's"),
        "\nCOMMENT ON FUNCTION public.f(a integer) IS 'it''s';\n"
    );
    assert_eq!(
        pg_foreign_table("CREATE TABLE x (a int);\n"),
        "-- Foreign table: the server and options are not shown\nCREATE FOREIGN TABLE x (a int);\n"
    );
}

#[test]
fn ms_types_every_branch() {
    assert_eq!(ms_type("VARCHAR", 20, 0, 0), "varchar(20)");
    assert_eq!(ms_type("nchar", -1, 0, 0), "nchar(max)");
    assert_eq!(ms_type("binary", 16, 0, 0), "binary(16)");
    assert_eq!(ms_type("time", 5, 16, 3), "time(3)");
    assert_eq!(ms_type("datetimeoffset", 10, 34, 7), "datetimeoffset");
    assert_eq!(ms_type("numeric", 9, 18, 4), "numeric(18,4)");
    assert_eq!(ms_type("MyUdt", 8, 0, 0), "MyUdt");
}

#[test]
fn ms_index_every_kind() {
    let mut x = MsIndex {
        name: "IX".into(),
        unique: true,
        type_desc: "nonclustered".into(),
        keys: vec![("a".into(), false), ("b".into(), true)],
        included: vec![],
        filter: None,
    };
    assert_eq!(
        ms_index_ddl("[dbo].[t]", &x),
        "CREATE UNIQUE NONCLUSTERED INDEX [IX] ON [dbo].[t] ([a] ASC, [b] DESC);"
    );
    x.type_desc = "XML".into();
    assert_eq!(ms_index_ddl("[t]", &x), "-- XML index [IX] is not scripted");
    x.type_desc = "SPATIAL".into();
    assert!(ms_index_ddl("[t]", &x).starts_with("-- SPATIAL"));
    x.type_desc = "CLUSTERED COLUMNSTORE".into();
    assert_eq!(
        ms_index_ddl("[t]", &x),
        "CREATE CLUSTERED COLUMNSTORE INDEX [IX] ON [t];"
    );
    x.type_desc = "NONCLUSTERED COLUMNSTORE".into();
    x.included = vec!["c".into()];
    assert_eq!(
        ms_index_ddl("[t]", &x),
        "CREATE NONCLUSTERED COLUMNSTORE INDEX [IX] ON [t] ([a], [b], [c]);"
    );
    x.type_desc = "CLUSTERED".into();
    assert_eq!(
        ms_key_constraint_ddl("[dbo].[t]", &x, true),
        "ALTER TABLE [dbo].[t] ADD CONSTRAINT [IX] PRIMARY KEY CLUSTERED ([a] ASC, [b] DESC);\n"
    );
    assert!(ms_key_constraint_ddl("[t]", &x, false).contains(" UNIQUE CLUSTERED "));
}

#[test]
fn ms_table_every_column_form() {
    let cols = vec![
        MsColumn {
            name: "total".into(),
            computed: Some(("([a]*(2))".into(), true)),
            ..Default::default()
        },
        MsColumn {
            name: "v".into(),
            computed: Some(("([a]+(1))".into(), false)),
            ..Default::default()
        },
        MsColumn {
            name: "n".into(),
            type_text: "nvarchar(10)".into(),
            nullable: false,
            collation: Some("Latin1_General_BIN".into()),
            default_def: Some("(N'')".into()),
            ..Default::default()
        },
    ];
    let keys = vec![MsKey {
        name: "UQ_n".into(),
        kind: "UQ".into(),
        type_desc: "nonclustered".into(),
        cols: vec![("n".into(), true)],
    }];
    let fks = vec![MsFk {
        name: "FK".into(),
        cols: vec!["n".into()],
        ref_schema: "other".into(),
        ref_table: "r".into(),
        ref_cols: vec!["n".into()],
        on_delete: "NO_ACTION".into(),
        on_update: "SET_NULL".into(),
    }];
    let t = MsTable {
        schema: "dbo",
        name: "t",
        columns: &cols,
        keys: &keys,
        fks: &fks,
        checks: &[],
        indexes: &[],
        comment: Some("Table it's".into()),
    };
    let s = ms_table_ddl(&t, NONE);
    assert!(s.starts_with("CREATE TABLE [t] (\n"), "{}", s);
    assert!(s.contains("[total] AS ([a]*(2)) PERSISTED,\n"), "{}", s);
    assert!(s.contains("[v]     AS ([a]+(1)),\n"), "{}", s);
    assert!(
        s.contains(" COLLATE Latin1_General_BIN NOT NULL DEFAULT (N''),"),
        "{}",
        s
    );
    assert!(s.contains("CONSTRAINT [UQ_n] UNIQUE NONCLUSTERED ([n] DESC)"));
    // Another schema is always qualified; NO ACTION is omitted.
    assert!(
        s.contains("REFERENCES [other].[r] ([n]) ON UPDATE SET NULL\n"),
        "{}",
        s
    );
    assert!(!s.contains("sp_addextendedproperty"));
    let s = ms_table_ddl(&t, ALL);
    assert!(s.contains(
        "EXEC sp_addextendedproperty N'MS_Description', N'Table it''s', N'SCHEMA', N'dbo', N'TABLE', N't';"
    ));
}

#[test]
fn ms_sequences_and_object_comments() {
    assert_eq!(
        ms_sequence_ddl("[dbo].[s]", "bigint", "1", "1", "1", "100", true, Some("50")),
        "CREATE SEQUENCE [dbo].[s]\n    AS bigint\n    START WITH 1\n    INCREMENT BY 1\n    MINVALUE 1\n    MAXVALUE 100\n    CYCLE\n    CACHE 50;\n"
    );
    assert!(
        ms_sequence_ddl("[s]", "int", "1", "1", "1", "9", false, Some(""))
            .ends_with("\n    NO CYCLE\n    CACHE;\n")
    );
    assert!(
        ms_sequence_ddl("[s]", "int", "1", "1", "1", "9", false, None)
            .ends_with("\n    NO CACHE;\n")
    );
    assert_eq!(
        ms_object_comment("V", "it's", "dbo", "v"),
        "GO\nEXEC sp_addextendedproperty N'MS_Description', N'it''s', N'SCHEMA', N'dbo', N'VIEW', N'v';\n"
    );
    assert!(ms_object_comment("P", "c", "dbo", "p").contains("N'PROCEDURE'"));
    assert!(ms_object_comment("FN", "c", "dbo", "f").contains("N'FUNCTION'"));
}

#[test]
fn mysql_post_processing_edge_cases() {
    // Doubled backticks and backslash escapes are copied through; a COMMENT with escapes is removed whole.
    let s = "CREATE TABLE `a``b` (\n  `c` text DEFAULT 'x\\' COMMENT ''' COMMENT 'it\\'s ''x''',\n  KEY `k` (`c`)\n)";
    let c = strip_mysql_comments(s);
    assert_eq!(
        c,
        "CREATE TABLE `a``b` (\n  `c` text DEFAULT 'x\\' COMMENT ''',\n  KEY `k` (`c`)\n)"
    );
    assert_eq!(strip_mysql_comments("x COMMENT 'unterminated"), "x");
    assert_eq!(strip_mysql_comments("`open"), "`open");
    assert_eq!(strip_mysql_comments("'open\\"), "'open\\");
    assert_eq!(
        strip_mysql_indexes(
            "CREATE TABLE t (\n  a int,\n  FULLTEXT KEY `f` (`b`),\n  SPATIAL KEY `s` (`g`)\n)"
        ),
        "CREATE TABLE t (\n  a int\n)"
    );
    assert_eq!(strip_mysql_indexes(")"), ")");
    assert_eq!(mysql_qualify("SELECT 1", "TABLE", "t", "db"), "SELECT 1");
    assert_eq!(
        mysql_qualify("CREATE VIEW `v``x` AS", "VIEW", "v`x", "d`b"),
        "CREATE VIEW `d``b`.`v``x` AS"
    );
    assert_eq!(
        mysql_routine_ddl("CREATE PROCEDURE p() BEGIN SELECT 1; END\n"),
        "DELIMITER ;;\nCREATE PROCEDURE p() BEGIN SELECT 1; END\n;;\nDELIMITER ;\n"
    );
    assert_eq!(
        mysql_index_column(Some("a`b"), Some("10"), None),
        "`a``b`(10)"
    );
    assert_eq!(mysql_index_column(Some("a"), Some(""), None), "`a`");
    assert_eq!(mysql_index_column(Some("a"), None, Some("x")), "`a`");
    assert_eq!(
        mysql_index_column(None, None, Some("lower(`a`)")),
        "(lower(`a`))"
    );
    assert_eq!(mysql_index_column(None, None, None), "?");
    let cols = vec!["`a`".to_string(), "`b`(5)".to_string()];
    assert_eq!(
        mysql_index_ddl("`d`.`t`", "PRIMARY", "0", "BTREE", &cols),
        "ALTER TABLE `d`.`t` ADD PRIMARY KEY (`a`, `b`(5));\n"
    );
    assert_eq!(
        mysql_index_ddl("`t`", "u`x", "0", "BTREE", &cols),
        "CREATE UNIQUE INDEX `u``x` ON `t` (`a`, `b`(5));\n"
    );
    assert!(
        mysql_index_ddl("`t`", "f", "1", "fulltext", &cols).starts_with("CREATE FULLTEXT INDEX")
    );
    assert!(mysql_index_ddl("`t`", "s", "1", "SPATIAL", &cols).starts_with("CREATE SPATIAL INDEX"));
    assert!(mysql_index_ddl("`t`", "k", "1", "BTREE", &cols).starts_with("CREATE INDEX `k`"));
}

#[test]
fn finishing_statements() {
    assert_eq!(finish_statement("   \n"), "");
    assert_eq!(finish_statement("SELECT 1;\n\n"), "SELECT 1;\n");
    assert_eq!(
        finish_statement("BEGIN SELECT 1 END"),
        "BEGIN SELECT 1 END\n"
    );
    assert_eq!(finish_statement("begin null; end"), "begin null; end\n");
    assert_eq!(
        finish_statement("CREATE VIEW v AS SELECT 1\nGO"),
        "CREATE VIEW v AS SELECT 1\nGO\n"
    );
}

#[test]
fn pg_view_with_comments_on_but_no_comment() {
    // Comments are wanted but the view has none: no COMMENT ON line.
    assert_eq!(
        pg_view_ddl("public", "v", false, "SELECT 1", None, ALL),
        "CREATE OR REPLACE VIEW public.v AS\nSELECT 1;\n"
    );
}

#[test]
fn mysql_index_strip_edge_cases() {
    // Nothing removed and the line before ")" already has no comma: unchanged.
    let plain = "CREATE TABLE `t` (\n  `id` int NOT NULL\n) ENGINE=InnoDB";
    assert_eq!(strip_mysql_indexes(plain), plain);
    // No closing ")" line at all (e.g. a view or a truncated text): lines kept as they are.
    assert_eq!(
        strip_mysql_indexes("CREATE VIEW `v` AS select 1"),
        "CREATE VIEW `v` AS select 1"
    );
    // ")" on the first line: nothing before it to fix.
    assert_eq!(strip_mysql_indexes(") x"), ") x");
}
