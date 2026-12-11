//! Test fixtures of schema compare: a source and a target snapshot (per dialect) that differ in every way the
//! comparison and the migration script know. Shared by `schema_diff_tests.rs` and `schema_migrate_tests.rs`.
#![allow(dead_code)]

use crate::schema_model::*;

pub fn col(name: &str, ty: &str, nullable: bool) -> Column {
    Column {
        name: name.into(),
        type_name: ty.into(),
        nullable,
        ..Default::default()
    }
}

pub fn key(name: &str, cols: &[&str]) -> Key {
    Key {
        name: name.into(),
        columns: cols.iter().map(|c| c.to_string()).collect(),
        suffixes: vec![String::new(); cols.len()],
        ..Default::default()
    }
}

pub fn fk(
    name: &str,
    cols: &[&str],
    schema: &str,
    table: &str,
    rcols: &[&str],
    del: &str,
) -> ForeignKey {
    ForeignKey {
        name: name.into(),
        columns: cols.iter().map(|c| c.to_string()).collect(),
        ref_schema: schema.into(),
        ref_table: table.into(),
        ref_columns: rcols.iter().map(|c| c.to_string()).collect(),
        on_delete: del.into(),
        on_update: "NO ACTION".into(),
        ..Default::default()
    }
}

pub fn check(name: &str, e: &str) -> Check {
    Check {
        name: name.into(),
        expression: e.into(),
        auto_name: false,
    }
}

pub fn table(name: &str, cols: Vec<Column>) -> Table {
    Table {
        name: name.into(),
        columns: cols,
        ..Default::default()
    }
}

pub fn ty(d: Dialect, t: &str) -> String {
    match (d, t) {
        (Dialect::Mssql, "text") => "nvarchar(max)".into(),
        (Dialect::Mssql, x) if x.starts_with("varchar") => format!("n{}", x),
        (Dialect::Mysql | Dialect::Mssql, x) if x.starts_with("numeric") => {
            x.replace("numeric", "decimal")
        }
        (Dialect::Mysql | Dialect::Mssql, "integer") => "int".into(),
        _ => t.into(),
    }
}

fn index(d: Dialect, schema: &str, table: &str, name: &str, cols: &[&str], unique: bool) -> Index {
    let definition = match d {
        Dialect::Postgres => format!(
            "CREATE {}INDEX {} ON {}.{} USING btree ({})",
            if unique { "UNIQUE " } else { "" },
            name,
            schema,
            table,
            cols.join(", ")
        ),
        Dialect::Sqlite => format!(
            "CREATE {}INDEX {} ON {} ({})",
            if unique { "UNIQUE " } else { "" },
            name,
            table,
            cols.join(", ")
        ),
        _ => String::new(),
    };
    Index {
        name: name.into(),
        unique,
        columns: cols.iter().map(|c| c.to_string()).collect(),
        suffixes: vec![String::new(); cols.len()],
        definition,
        method: (d == Dialect::Mssql).then(|| "NONCLUSTERED".to_string()),
        ..Default::default()
    }
}

fn sqlite_sql(t: &Table, extra: &[&str]) -> String {
    let mut items: Vec<String> = t
        .columns
        .iter()
        .map(|c| {
            format!(
                "{} {}",
                crate::schema_canon::ident(Dialect::Sqlite, &c.name),
                c.definition.clone().unwrap_or_else(|| c.type_name.clone())
            )
        })
        .collect();
    items.extend(extra.iter().map(|x| x.to_string()));
    format!(
        "CREATE TABLE {} ({})",
        crate::schema_canon::ident(Dialect::Sqlite, &t.name),
        items.join(", ")
    )
}

/// (source, target): how it should be / what changes.
pub fn snapshots(d: Dialect) -> (SchemaSnapshot, SchemaSnapshot) {
    let s = side(d, true, "stage");
    let t = side(d, false, if d == Dialect::Sqlite { "main" } else { "prod" });
    (s, t)
}

pub fn side(d: Dialect, src: bool, schema: &str) -> SchemaSnapshot {
    let t = |x: &str| ty(d, x);
    let sq = d == Dialect::Sqlite;
    let mut tables = Vec::new();
    // merchants (equal)
    let mut m = table(
        "merchants",
        vec![
            col("id", &t("integer"), false),
            col("name", &t("varchar(40)"), false),
        ],
    );
    m.primary_key = Some(key("merchants_pkey", &["id"]));
    tables.push(m);
    // payments
    let mut p = table(
        "payments",
        vec![
            col("id", &t("integer"), false),
            col("merchant_id", &t("integer"), false),
            col(
                "amount",
                &t(if src {
                    "numeric(14,2)"
                } else {
                    "numeric(12,2)"
                }),
                false,
            ),
        ],
    );
    let mut status = col("status", &t("varchar(20)"), !src);
    if src {
        status.default = Some(if d == Dialect::Mssql {
            "(N'open')".into()
        } else {
            "'open'".into()
        });
        status.default_name = (d == Dialect::Mssql).then(|| "df_status".to_string());
    } else if d == Dialect::Mssql {
        status.default = Some("(N'old')".into());
        status.default_name = Some("DF__payments__status__1".into());
        status.default_auto_name = true;
    }
    p.columns.push(status);
    let mut note = col(
        "note",
        &t(if src { "varchar(100)" } else { "varchar(50)" }),
        true,
    );
    note.comment = (!src).then(|| "kept".to_string());
    p.columns.push(note);
    if src {
        let mut rc = col("ref_code", &t("varchar(10)"), false);
        rc.default = Some("'x'".into());
        rc.default_name = Some("df_ref".into());
        p.columns.push(rc);
        let mut extra = col("extra", &t("integer"), true);
        extra.default = Some("((1))".into());
        extra.default_name = Some("DF__payments__extra__9".into());
        extra.default_auto_name = true;
        p.columns.push(extra);
        let mut need = col("need", &t("integer"), false);
        need.comment = Some("c".into());
        p.columns.push(need);
    } else {
        let mut legacy = col("legacy", &t("varchar(30)"), true);
        legacy.default_name = (d == Dialect::Mssql).then(|| "DF_legacy".to_string());
        legacy.comment = Some("old".into());
        p.columns.push(legacy);
    }
    p.primary_key = Some(key("payments_pkey", &["id"]));
    if src {
        p.foreign_keys.push(fk(
            "payments_batch_fk",
            &["extra"],
            schema,
            "batches",
            &["id"],
            "NO ACTION",
        ));
    }
    p.foreign_keys.push(fk(
        "payments_merchant_fk",
        &["merchant_id"],
        schema,
        "merchants",
        &["id"],
        if src { "CASCADE" } else { "NO ACTION" },
    ));
    if src {
        p.checks.push(check(
            "ck_amount",
            if d == Dialect::Postgres {
                "CHECK (amount >= 0)"
            } else {
                "amount >= 0"
            },
        ));
        p.indexes.push(index(
            d,
            schema,
            "payments",
            "ix_status",
            &["status"],
            false,
        ));
    } else {
        p.indexes
            .push(index(d, schema, "payments", "ix_note", &["note"], false));
        p.indexes.push(index(
            d,
            schema,
            "payments",
            "ix_legacy",
            &["legacy"],
            false,
        ));
        p.foreign_keys.push(fk(
            "payments_legacy_fk",
            &["legacy"],
            schema,
            "merchants",
            &["name"],
            "NO ACTION",
        ));
    }
    if d == Dialect::Mssql && !src {
        p.checks.push(check("ck_status", "([status]<>'')"));
        p.checks.push(check("ck_legacy", "([legacy]<>'')"));
    }
    if d == Dialect::Mssql && src {
        p.checks.push(check("ck_status", "([status]<>'')"));
    }
    if d == Dialect::Mysql {
        p.options = vec![
            "ENGINE=InnoDB".into(),
            if src {
                "COLLATE=utf8mb4_bin".into()
            } else {
                "COLLATE=utf8mb4_general_ci".into()
            },
        ];
    }
    if d == Dialect::Postgres && !src {
        p.options = vec!["PARTITION BY RANGE (id)".into()];
    }
    tables.push(p);
    // refunds / batches: only in the source; old_log, child_log: only in the target
    if src {
        let mut b = table("batches", vec![col("id", &t("integer"), false)]);
        b.primary_key = Some(key("batches_pkey", &["id"]));
        let mut r = table(
            "refunds",
            vec![
                col("id", &t("integer"), false),
                col("payment_id", &t("integer"), false),
                col("batch_id", &t("integer"), true),
            ],
        );
        r.primary_key = Some(key("refunds_pkey", &["id"]));
        r.foreign_keys.push(fk(
            "refunds_payment_fk",
            &["payment_id"],
            schema,
            "payments",
            &["id"],
            "NO ACTION",
        ));
        r.foreign_keys.push(fk(
            "refunds_batch_fk",
            &["batch_id"],
            schema,
            "batches",
            &["id"],
            "NO ACTION",
        ));
        r.foreign_keys.push(fk(
            "refunds_self_fk",
            &["id"],
            schema,
            "refunds",
            &["id"],
            "NO ACTION",
        ));
        r.indexes.push(index(
            d,
            schema,
            "refunds",
            "ix_refunds_payment",
            &["payment_id"],
            false,
        ));
        tables.push(b);
        tables.push(r);
    } else {
        let mut o = table("old_log", vec![col("id", &t("integer"), false)]);
        o.primary_key = Some(key("old_log_pkey", &["id"]));
        o.foreign_keys.push(fk(
            "old_log_m_fk",
            &["id"],
            schema,
            "merchants",
            &["id"],
            "NO ACTION",
        ));
        let mut c = table("child_log", vec![col("log_id", &t("integer"), true)]);
        c.foreign_keys.push(fk(
            "child_log_fk",
            &["log_id"],
            schema,
            "old_log",
            &["id"],
            "NO ACTION",
        ));
        c.foreign_keys.push(fk(
            "child_log_fk2",
            &["log_id"],
            schema,
            "old_log",
            &["id"],
            "NO ACTION",
        ));
        let mut g = table("gone_ref", vec![col("a", &t("integer"), true)]);
        g.foreign_keys.push(fk(
            "gone_ref_fk",
            &["a"],
            schema,
            "keys",
            &["a"],
            "NO ACTION",
        ));
        tables.push(g);
        let mut k = table("keeper", vec![col("log_id", &t("integer"), true)]);
        k.foreign_keys.push(fk(
            "keeper_log_fk",
            &["log_id"],
            schema,
            "old_log",
            &["id"],
            "NO ACTION",
        ));
        tables.push(o);
        tables.push(c);
        tables.push(k);
    }
    if src {
        tables.push(table(
            "keeper",
            vec![
                col("first_col", &t("integer"), true),
                col("log_id", &t("integer"), true),
            ],
        ));
    }
    // keys: primary key, unique, check and foreign keys that change / go away
    let wide = if src { "bigint" } else { "integer" };
    let mut k = table(
        "keys",
        vec![
            col("a", &t(wide), false),
            col("b", &t("integer"), false),
            col("c", &t(wide), true),
        ],
    );
    if src {
        k.primary_key = Some(key("keys_pkey", &["a", "b"]));
        k.uniques.push(key("keys_c_key", &["c"]));
        k.uniques.push(key("keys_new_key", &["b", "c"]));
        k.checks.push(check("keys_c_check", "c > 1"));
        k.foreign_keys.push(fk(
            "keys_fk",
            &["a"],
            schema,
            "merchants",
            &["id"],
            "SET NULL",
        ));
        k.foreign_keys.push(fk(
            "keys_other_fk",
            &["c"],
            "billing",
            "x",
            &["id"],
            "NO ACTION",
        ));
        k.indexes
            .push(index(d, schema, "keys", "ix_keys", &["b", "a"], false));
    } else {
        k.primary_key = Some(key("keys_pkey", &["a"]));
        k.uniques.push(key("keys_c_key", &["c", "a"]));
        k.uniques.push(key("keys_old_key", &["a", "b"]));
        k.checks.push(check("keys_c_check", "c > 0"));
        k.checks.push(check("keys_old_check", "b > 0"));
        let mut changed = fk("keys_fk", &["a"], schema, "merchants", &["id"], "NO ACTION");
        changed.on_update = "CASCADE".into();
        k.foreign_keys.push(changed);
        k.foreign_keys.push(fk(
            "keys_gone_fk",
            &["b"],
            schema,
            "merchants",
            &["id"],
            "NO ACTION",
        ));
        k.indexes
            .push(index(d, schema, "keys", "ix_keys", &["b"], false));
    }
    tables.push(k);
    // nopk: a primary key only on one side; refs: a foreign key onto the changing primary key
    let mut np = table("nopk", vec![col("id", &t("integer"), false)]);
    if !src {
        np.columns.push(col("solo", &t("integer"), true));
    }
    if src {
        np.primary_key = Some(key("nopk_pkey", &["id"]));
    }
    tables.push(np);
    let mut lost = table("lostpk", vec![col("id", &t("integer"), false)]);
    if !src {
        lost.primary_key = Some(key("lostpk_pkey", &["id"]));
    }
    tables.push(lost);
    let mut refs = table("refs", vec![col("a", &t("integer"), true)]);
    refs.foreign_keys.push(fk(
        "refs_keys_fk",
        &["a"],
        schema,
        "keys",
        &["a"],
        "NO ACTION",
    ));
    refs.foreign_keys.push(fk(
        "refs_keys_fk2",
        &["a"],
        schema,
        "keys",
        &["a"],
        if src { "CASCADE" } else { "NO ACTION" },
    ));
    tables.push(refs);
    // types: every kind of column change
    let pg = d == Dialect::Postgres;
    let mut ty_cols = vec![
        col(
            "narrow_s",
            &t(if src { "varchar(10)" } else { "varchar(50)" }),
            true,
        ),
        col(
            "narrow_n",
            &t(if src { "numeric(8,2)" } else { "numeric(10,2)" }),
            true,
        ),
        col(
            "round_n",
            &t(if src {
                "numeric(10,2)"
            } else {
                "numeric(10,4)"
            }),
            true,
        ),
        col("narrow_i", &t(if src { "integer" } else { "bigint" }), true),
        col("other", &t(if src { "text" } else { "integer" }), true),
        col("tiny", if src { "tinyint" } else { "smallint" }, true),
        col("free", if src { "numeric" } else { "numeric(5,1)" }, true),
        col("to_text", &t(if src { "text" } else { "varchar(5)" }), true),
        col("ch", if src { "char(3)" } else { "char" }, true),
        col("dflt", &t("integer"), true),
        col("both", &t(if src { "bigint" } else { "integer" }), src),
    ];
    ty_cols[9].default = Some(if src { "1".into() } else { "0".into() });
    ty_cols[10].default = (!src).then(|| "0".to_string());
    if d == Dialect::Mysql {
        ty_cols[9].on_update = src.then(|| "CURRENT_TIMESTAMP".to_string());
    }
    let mut nodef = col("nodef", &t("integer"), true);
    nodef.default = (!src).then(|| "5".to_string());
    ty_cols.push(nodef);
    let mut coll = col("coll", &t("text"), true);
    coll.collation = src.then(|| "C".to_string());
    ty_cols.push(coll);
    let mut idn = col("idn", &t("integer"), false);
    idn.identity = if pg {
        Some(if src {
            "ALWAYS".into()
        } else {
            "BY DEFAULT".into()
        })
    } else if src {
        Some("1,1".into())
    } else {
        None
    };
    ty_cols.push(idn);
    let mut idn2 = col("idn2", &t("integer"), false);
    idn2.identity = (pg && src).then(|| "BY DEFAULT".to_string());
    idn2.default = (pg && !src).then(|| "0".to_string());
    ty_cols.push(idn2);
    let mut gen = col("gen", &t("integer"), true);
    gen.generated = Some(if src { "a + 1".into() } else { "a + 2".into() });
    gen.generated_stored = true;
    ty_cols.push(gen);
    let mut gen2 = col("gen2", &t("integer"), true);
    gen2.generated = src.then(|| "a".to_string());
    ty_cols.push(gen2);
    if pg {
        ty_cols.push(col("ser", if src { "bigserial" } else { "serial" }, false));
    }
    let mut types = table("types", ty_cols);
    if d == Dialect::Mssql {
        types.columns[1].default_name = Some("DF_n".into());
        types.columns[1].default = Some("((0))".into());
        types.indexes.push(index(
            d,
            schema,
            "types",
            "ix_types_s",
            &["narrow_s"],
            false,
        ));
        types.indexes.push(index(
            d,
            schema,
            "types",
            "ix_types_n",
            &["narrow_n"],
            false,
        ));
        types.uniques.push(key("uq_types_i", &["narrow_i"]));
        types.checks.push(check("ck_types", "([other]>(0))"));
        types.primary_key = Some(key("pk_types", &["narrow_s"]));
        if !src {
            types
                .indexes
                .push(index(d, schema, "types", "ix_types_o", &["other"], false));
            let g = types
                .columns
                .iter_mut()
                .find(|c| c.name == "gen")
                .expect("gen");
            g.default_name = Some("DF_gen".into());
        }
    }
    tables.push(types);
    if !src {
        // a table that only changed in column order
        tables.push(table(
            "ordered",
            vec![col("b", "int", true), col("a", "int", true)],
        ));
    } else {
        tables.push(table(
            "ordered",
            vec![col("a", "int", true), col("b", "int", true)],
        ));
    }
    // a hostile name, unique added
    let mut odd = table(
        "we\"ird]tab",
        vec![
            col("id", &t("integer"), false),
            col("co\"l]", &t("varchar(10)"), true),
        ],
    );
    if src {
        odd.uniques.push(key("uq_odd", &["co\"l]"]));
    }
    tables.push(odd);
    if sq {
        for tb in tables.iter_mut() {
            for c in tb.columns.iter_mut() {
                let mut def = c.type_name.clone();
                if !c.nullable {
                    def.push_str(" NOT NULL");
                }
                if let Some(df) = &c.default {
                    def.push_str(&format!(" DEFAULT {}", df));
                }
                if let Some(g) = &c.generated {
                    def.push_str(&format!(" GENERATED ALWAYS AS ({})", g));
                }
                c.definition = Some(def);
            }
            let mut extra: Vec<String> = Vec::new();
            if let Some(pk) = &tb.primary_key {
                extra.push(format!("PRIMARY KEY ({})", pk.columns.join(", ")));
            }
            for f in &tb.foreign_keys {
                extra.push(format!(
                    "FOREIGN KEY ({}) REFERENCES {} ({})",
                    f.columns.join(", "),
                    f.ref_table,
                    f.ref_columns.join(", ")
                ));
            }
            for c in &tb.checks {
                extra.push(format!("CHECK ({})", c.expression));
            }
            for u in &tb.uniques {
                let cols: Vec<String> = u
                    .columns
                    .iter()
                    .map(|c| crate::schema_canon::ident(Dialect::Sqlite, c))
                    .collect();
                extra.push(format!("UNIQUE ({})", cols.join(", ")));
            }
            tb.items = extra.clone();
            let ex: Vec<&str> = extra.iter().map(String::as_str).collect();
            tb.sql = Some(sqlite_sql(tb, &ex));
            tb.primary_key = None;
            tb.uniques.clear();
            tb.checks.clear();
            tb.foreign_keys.clear();
        }
        // a table that only gains simple columns
        let mut add = table("addonly", vec![col("id", "INTEGER", false)]);
        if src {
            add.columns.push(col("plain", "TEXT", true));
            add.columns.push(col("dflt", "TEXT", false));
            add.indexes
                .push(index(d, schema, "addonly", "ix_add", &["id"], false));
        } else {
            add.indexes
                .push(index(d, schema, "addonly", "ix_old", &["id"], false));
            add.indexes
                .push(index(d, schema, "addonly", "ix_both", &["id"], true));
        }
        if src {
            add.indexes
                .push(index(d, schema, "addonly", "ix_both", &["id"], false));
        }
        for c in add.columns.iter_mut() {
            c.definition = Some(match c.name.as_str() {
                "dflt" => "TEXT NOT NULL DEFAULT 'x'".to_string(),
                _ => c.type_name.clone(),
            });
        }
        add.sql = Some(sqlite_sql(&add, &[]));
        tables.push(add);
        let mut refadd = table("refadd", vec![col("id", "INTEGER", false)]);
        if src {
            let mut c = col("r", "INTEGER", true);
            c.definition = Some("INTEGER REFERENCES merchants (id) DEFAULT 1".into());
            refadd.columns.push(c);
        }
        refadd.columns[0].definition = Some("INTEGER NOT NULL".into());
        refadd.sql = Some(sqlite_sql(&refadd, &[]));
        tables.push(refadd);
        let mut two = table("twodrop", vec![col("id", "INTEGER", true)]);
        if !src {
            two.columns.push(col("x1", "TEXT", true));
            two.columns.push(col("x2", "TEXT", true));
        }
        for c in two.columns.iter_mut() {
            c.definition = Some(c.type_name.clone());
        }
        two.sql = Some(sqlite_sql(&two, &[]));
        tables.push(two);
        let mut nc = table(
            "nocommon",
            vec![col(if src { "b" } else { "a" }, "TEXT", true)],
        );
        nc.columns[0].definition = Some("TEXT".into());
        nc.sql = Some(sqlite_sql(&nc, &[]));
        tables.push(nc);
        let mut hard = table("hardadd", vec![col("id", "INTEGER", false)]);
        if src {
            let mut c = col("k", "INTEGER", true);
            c.definition = Some("INTEGER UNIQUE".into());
            hard.columns.push(c);
            hard.options = vec!["WITHOUT ROWID".into()];
        }
        hard.columns[0].definition = Some("INTEGER NOT NULL".into());
        hard.sql = Some(sqlite_sql(&hard, &[]));
        tables.push(hard);
    }
    // views
    let q = |x: &str| match d {
        Dialect::Mssql => format!("CREATE VIEW {}.{} AS ", schema, x),
        Dialect::Sqlite => format!("CREATE VIEW {} AS ", x),
        _ => String::new(),
    };
    let dep = |t: &str, c: Option<&str>| Dependency {
        schema: schema.into(),
        name: t.into(),
        column: c.map(str::to_string),
    };
    let mut views = vec![
        View {
            name: "v_pay".into(),
            definition: format!(
                "{}SELECT id, amount{} FROM {}.payments",
                q("v_pay"),
                if src { ", status" } else { "" },
                schema
            ),
            columns: if src {
                vec![
                    "id integer".into(),
                    "amount numeric".into(),
                    "status text".into(),
                ]
            } else {
                vec!["id integer".into(), "amount numeric".into()]
            },
            depends_on: vec![dep("payments", Some("id"))],
            ..Default::default()
        },
        View {
            name: "v_amount".into(),
            definition: format!("{}SELECT id, amount FROM payments", q("v_amount")),
            columns: vec!["id integer".into()],
            depends_on: vec![dep("payments", Some("amount"))],
            ..Default::default()
        },
        View {
            name: "v_dep".into(),
            definition: format!("{}SELECT * FROM v_amount", q("v_dep")),
            depends_on: vec![dep("v_amount", None)],
            ..Default::default()
        },
        View {
            name: "v_shape".into(),
            definition: format!(
                "{}SELECT {} FROM merchants",
                q("v_shape"),
                if src { "name" } else { "id" }
            ),
            columns: vec![if src {
                "name text".into()
            } else {
                "id integer".into()
            }],
            ..Default::default()
        },
        View {
            name: "mv".into(),
            materialized: pg,
            definition: format!(
                "{}SELECT {} FROM merchants",
                q("mv"),
                if src { 1 } else { 2 }
            ),
            columns: vec!["x integer".into()],
            ..Default::default()
        },
        View {
            name: "v_reads_shape".into(),
            definition: format!("{}SELECT * FROM v_shape", q("v_reads_shape")),
            depends_on: vec![dep("v_shape", None)],
            ..Default::default()
        },
    ];
    if d == Dialect::Mysql && src {
        views[0].options = vec!["WITH CASCADED CHECK OPTION".into()];
    }
    for (a, b) in [("v_cyc1", "v_cyc2"), ("v_cyc2", "v_cyc1")] {
        views.push(View {
            name: a.into(),
            definition: format!("{}SELECT * FROM {}", q(a), b),
            ..Default::default()
        });
    }
    if !src {
        views.push(View {
            name: "v_solo".into(),
            definition: format!("{}SELECT solo FROM nopk", q("v_solo")),
            depends_on: vec![dep("nopk", Some("solo"))],
            ..Default::default()
        });
    }
    if src {
        views.push(View {
            name: "v_new".into(),
            definition: format!(
                "{}SELECT r.id FROM refunds r JOIN v_new2 x ON x.id = r.id",
                q("v_new")
            ),
            ..Default::default()
        });
        views.push(View {
            name: "v_new2".into(),
            definition: format!("{}SELECT id FROM merchants", q("v_new2")),
            ..Default::default()
        });
    } else {
        views.push(View {
            name: "v_legacy".into(),
            definition: format!("{}SELECT legacy FROM payments", q("v_legacy")),
            depends_on: vec![dep("payments", Some("legacy"))],
            ..Default::default()
        });
        views.push(View {
            name: "v_old_log".into(),
            definition: format!("{}SELECT id FROM old_log", q("v_old_log")),
            depends_on: vec![dep("old_log", None)],
            ..Default::default()
        });
        views.push(View {
            name: "v_reads_legacy".into(),
            definition: format!("{}SELECT * FROM v_legacy", q("v_reads_legacy")),
            depends_on: vec![dep("v_legacy", None)],
            ..Default::default()
        });
    }
    // routines
    let routine = |name: &str, sig: &str, body: &str, result: &str, kind: &str| {
        Routine {
        name: name.into(),
        kind: kind.into(),
        signature: sig.into(),
        definition: match d {
            Dialect::Postgres => format!("CREATE OR REPLACE FUNCTION {}.{}{}\n RETURNS {}\n LANGUAGE sql\nAS $function$ {} $function$", schema, name, sig, result, body),
            Dialect::Mysql => format!("CREATE FUNCTION `{}`(p int) RETURNS int\nDETERMINISTIC\n{}", name, body),
            _ => format!("CREATE FUNCTION {}.{}(@p int) RETURNS int AS BEGIN {} END", schema, name, body),
        },
        result: result.into(),
    }
    };
    let mut routines = Vec::new();
    if !sq {
        routines.push(routine(
            "f_total",
            "(p integer)",
            if src { "SELECT p * 2" } else { "SELECT p * 3" },
            "integer",
            "function",
        ));
        routines.push(routine(
            "f_retype",
            "()",
            "SELECT 1",
            if src { "bigint" } else { "integer" },
            "function",
        ));
        if src {
            routines.push(routine(
                "trg_fn",
                "()",
                "BEGIN RETURN NEW; END",
                "trigger",
                "function",
            ));
            routines.push(routine("p_new", "()", "SELECT 1", "", "procedure"));
        } else {
            routines.push(routine("f_old", "()", "SELECT 1", "trigger", "function"));
            routines.push(routine("p_old", "()", "SELECT 1", "", "procedure"));
        }
    }
    // sequences
    let seq = |name: &str, typ: &str, start: &str, cache: &str| Sequence {
        name: name.into(),
        data_type: typ.into(),
        start: start.into(),
        increment: "1".into(),
        min: "1".into(),
        max: "1000".into(),
        cache: cache.into(),
        cycle: false,
    };
    let mut sequences = Vec::new();
    if matches!(d, Dialect::Postgres | Dialect::Mssql) {
        sequences.push(seq(
            "seq_alter",
            "bigint",
            "1",
            if src { "10" } else { "1" },
        ));
        sequences.push(seq(
            "seq_retype",
            if src { "bigint" } else { "int" },
            "1",
            "",
        ));
        sequences.push(seq(
            "seq_restart",
            "bigint",
            if src { "100" } else { "1" },
            "0",
        ));
        sequences.push(seq("seq_same", "bigint", "1", "1"));
        if src {
            sequences.push(seq("seq_new", "bigint", "100", "1"));
        } else {
            sequences.push(seq("seq_old", "int", "1", ""));
        }
    }
    // triggers
    let trig = |name: &str, table: &str, body: &str| Trigger {
        name: name.into(),
        table: table.into(),
        definition: match d {
            Dialect::Postgres => format!(
                "CREATE TRIGGER {} BEFORE INSERT ON {}.{} FOR EACH ROW EXECUTE FUNCTION {}.{}()",
                name, schema, table, schema, body
            ),
            Dialect::Mysql => format!(
                "CREATE TRIGGER `{}` BEFORE INSERT ON `{}` FOR EACH ROW\n{}",
                name, table, body
            ),
            Dialect::Mssql => format!(
                "CREATE TRIGGER {}.{} ON {}.{} AFTER INSERT AS {}",
                schema, name, schema, table, body
            ),
            Dialect::Sqlite => format!(
                "CREATE TRIGGER {} AFTER INSERT ON {} BEGIN {}; END",
                name, table, body
            ),
        },
    };
    let body = |x: &str| match d {
        Dialect::Postgres => x.to_string(),
        Dialect::Mysql => format!("BEGIN SET NEW.note = '{}'; SET NEW.id = NEW.id; END", x),
        Dialect::Mssql => format!("SELECT '{}'", x),
        Dialect::Sqlite => format!("UPDATE payments SET note = '{}'", x),
    };
    let mut triggers = vec![trig(
        "trg_change",
        "merchants",
        &body(if src { "trg_fn" } else { "f_old" }),
    )];
    if src {
        triggers.push(trig("trg_new", "refunds", &body("trg_fn")));
        triggers.push(trig("trg_simple", "merchants", "SET NEW.name = 'x'"));
    } else {
        triggers.push(trig("trg_old", "merchants", &body("f_old")));
        triggers.push(trig("trg_logged", "old_log", &body("f_old")));
        triggers.push(trig("trg_payments", "payments", &body("f_old")));
    }
    if src {
        triggers.push(trig("trg_payments", "payments", &body("trg_fn")));
    }
    SchemaSnapshot {
        dialect: d,
        mariadb: false,
        version: String::new(),
        schema: schema.into(),
        parts: ALL_PARTS.iter().map(|p| p.to_string()).collect(),
        tables,
        views,
        routines,
        sequences,
        triggers,
        errors: Vec::new(),
    }
}
