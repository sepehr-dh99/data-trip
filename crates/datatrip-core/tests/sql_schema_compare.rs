//! Schema compare (board AA) on real databases: two namespaces of the same engine hold schemas that differ in
//! every way the comparison knows (tables only on one side, added / dropped / widened / NOT NULL columns,
//! defaults, foreign key rules, unique / check constraints, indexes, views — one that reads a dropped column and
//! one that reads a column whose type changes —, routines, triggers, sequences, hostile names). Both are read with
//! `schema_snapshot` (the source through a read-only session: every catalog statement passes the read-only
//! guard), compared, and the generated migration — every change ticked — runs on the target. Re-comparing then
//! finds no difference, the target's rows are still there, and the source namespace didn't change.

mod common;

use common::*;
use datatrip_core::schema_compare;
use datatrip_core::schema_diff::{CompareOptions, EQUAL};
use datatrip_core::schema_migrate::{self, Labels, ScriptOptions};
use datatrip_core::schema_model::{SchemaSnapshot, ALL_PARTS};
use datatrip_core::schema_snapshot;

const ODD: &str = "we\"ird]tab";
const ODD_COL: &str = "co\"l]";

struct Types {
    int: &'static str,
    vc: fn(u32) -> String,
    dec: fn(u32, u32) -> String,
}

fn types(e: Engine) -> Types {
    match e {
        Engine::Mssql => Types {
            int: "int",
            vc: |n| format!("nvarchar({})", n),
            dec: |p, s| format!("decimal({},{})", p, s),
        },
        Engine::Postgres => Types {
            int: "integer",
            vc: |n| format!("varchar({})", n),
            dec: |p, s| format!("numeric({},{})", p, s),
        },
        Engine::Sqlite => Types {
            int: "INTEGER",
            vc: |n| format!("VARCHAR({})", n),
            dec: |p, s| format!("NUMERIC({},{})", p, s),
        },
        _ => Types {
            int: "int",
            vc: |n| format!("varchar({})", n),
            dec: |p, s| format!("decimal({},{})", p, s),
        },
    }
}

/// The schema of one side (`src`: how it should be).
fn ddl(ns: &Ns, src: bool) -> Vec<String> {
    let e = ns.engine();
    let ty = types(e);
    let i = |n: &str| ns.ident(n);
    let lit = |s: &str| str_lit(e, s);
    let int = ty.int;
    let mut out = vec![format!(
        "CREATE TABLE {} ({} {int} NOT NULL PRIMARY KEY, {} {} NOT NULL)",
        i("merchants"),
        i("id"),
        i("name"),
        (ty.vc)(40)
    )];
    // payments
    let fk_rule = if src { " ON DELETE CASCADE" } else { "" };
    let mut cols = vec![
        format!("{} {int} NOT NULL", i("id")),
        format!("{} {int} NOT NULL", i("merchant_id")),
        format!(
            "{} {} NOT NULL",
            i("amount"),
            (ty.dec)(if src { 14 } else { 12 }, 2)
        ),
    ];
    if src {
        let df = if e == Engine::Mssql {
            format!(
                "CONSTRAINT {} DEFAULT {}",
                i("df_payments_status"),
                lit("open")
            )
        } else {
            format!("DEFAULT {}", lit("open"))
        };
        cols.push(format!("{} {} NOT NULL {}", i("status"), (ty.vc)(20), df));
        cols.push(format!("{} {}", i("note"), (ty.vc)(100)));
        cols.push(format!(
            "{} {} NOT NULL DEFAULT {}",
            i("ref_code"),
            (ty.vc)(10),
            lit("x")
        ));
    } else {
        cols.push(format!("{} {} NULL", i("status"), (ty.vc)(20)));
        cols.push(format!("{} {}", i("note"), (ty.vc)(50)));
        cols.push(format!("{} {}", i("legacy"), (ty.vc)(30)));
    }
    cols.push(format!(
        "CONSTRAINT {} PRIMARY KEY ({})",
        i("payments_pkey"),
        i("id")
    ));
    cols.push(format!(
        "CONSTRAINT {} FOREIGN KEY ({}) REFERENCES {} ({}){}",
        i("payments_merchant_fk"),
        i("merchant_id"),
        i("merchants"),
        i("id"),
        fk_rule
    ));
    if src {
        cols.push(format!(
            "CONSTRAINT {} CHECK ({} >= 0)",
            i("ck_amount"),
            i("amount")
        ));
    }
    out.push(format!(
        "CREATE TABLE {} ({})",
        i("payments"),
        cols.join(", ")
    ));
    out.push(if src {
        format!(
            "CREATE INDEX {} ON {} ({})",
            i("ix_payments_status"),
            i("payments"),
            i("status")
        )
    } else {
        format!(
            "CREATE INDEX {} ON {} ({})",
            i("ix_payments_note"),
            i("payments"),
            i("note")
        )
    });
    if src {
        out.push(format!(
            "CREATE TABLE {} ({} {int} NOT NULL PRIMARY KEY, {} {int} NOT NULL, {} {}, \
             CONSTRAINT {} FOREIGN KEY ({}) REFERENCES {} ({}))",
            i("refunds"),
            i("id"),
            i("payment_id"),
            i("amount"),
            (ty.dec)(12, 2),
            i("refunds_payment_fk"),
            i("payment_id"),
            i("payments"),
            i("id")
        ));
    } else {
        out.push(format!(
            "CREATE TABLE {} ({} {int} NOT NULL PRIMARY KEY, {} {})",
            i("old_log"),
            i("id"),
            i("msg"),
            (ty.vc)(10)
        ));
    }
    // hostile names
    let uq = if src {
        format!(", CONSTRAINT {} UNIQUE ({})", i("uq_odd"), i(ODD_COL))
    } else {
        String::new()
    };
    out.push(format!(
        "CREATE TABLE {} ({} {int} NOT NULL PRIMARY KEY, {} {}{})",
        i(ODD),
        i("id"),
        i(ODD_COL),
        (ty.vc)(10),
        uq
    ));
    // views
    let v_pay = if src {
        format!(
            "SELECT {}, {}, {} FROM {}",
            i("id"),
            i("amount"),
            i("status"),
            i("payments")
        )
    } else {
        format!("SELECT {}, {} FROM {}", i("id"), i("amount"), i("payments"))
    };
    out.push(format!("CREATE VIEW {} AS {}", i("v_pay"), v_pay));
    out.push(format!(
        "CREATE VIEW {} AS SELECT {}, {} FROM {}",
        i("v_amount"),
        i("id"),
        i("amount"),
        i("payments")
    ));
    if src {
        out.push(format!(
            "CREATE VIEW {} AS SELECT p.{}, m.{} FROM {} p JOIN {} m ON m.{} = p.{}",
            i("v_new"),
            i("id"),
            i("name"),
            i("payments"),
            i("merchants"),
            i("id"),
            i("merchant_id")
        ));
    } else {
        out.push(format!(
            "CREATE VIEW {} AS SELECT {}, {} FROM {}",
            i("v_legacy"),
            i("id"),
            i("legacy"),
            i("payments")
        ));
    }
    // routines, triggers, sequences
    let factor = if src { 2 } else { 3 };
    match e {
        Engine::Postgres => {
            out.push(format!(
                "CREATE FUNCTION f_total(p integer) RETURNS numeric LANGUAGE sql STABLE AS $$ SELECT p * {} $$",
                factor
            ));
            if src {
                out.push("CREATE FUNCTION trg_fn() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN NEW.note := 'x'; RETURN NEW; END $$".to_string());
                out.push("CREATE TRIGGER trg_pay BEFORE INSERT ON payments FOR EACH ROW EXECUTE FUNCTION trg_fn()".to_string());
                out.push("CREATE SEQUENCE seq_num AS bigint START WITH 100".to_string());
            } else {
                out.push("CREATE SEQUENCE old_seq".to_string());
            }
        }
        Engine::Mysql | Engine::Mariadb => {
            out.push(format!(
                "CREATE FUNCTION f_total(p int) RETURNS decimal(14,2) DETERMINISTIC RETURN p * {}",
                factor
            ));
            if src {
                out.push("CREATE TRIGGER trg_pay BEFORE INSERT ON payments FOR EACH ROW SET NEW.note = 'x'".to_string());
            }
        }
        Engine::Mssql => {
            out.push(format!(
                "CREATE FUNCTION dbo.f_total(@p int) RETURNS decimal(14,2) AS BEGIN RETURN @p * {} END",
                factor
            ));
            if src {
                out.push(
                    "CREATE TRIGGER dbo.trg_pay ON dbo.payments AFTER INSERT AS SET NOCOUNT ON"
                        .to_string(),
                );
                out.push("CREATE SEQUENCE dbo.seq_num AS bigint START WITH 100".to_string());
            } else {
                out.push("CREATE SEQUENCE dbo.old_seq AS int START WITH 1".to_string());
            }
        }
        Engine::Sqlite => {
            if src {
                out.push("CREATE TRIGGER trg_pay AFTER INSERT ON payments BEGIN UPDATE payments SET note = 'x' WHERE id = NEW.id; END".to_string());
            }
        }
    }
    if !src {
        out.push(format!(
            "INSERT INTO {} VALUES (1, {})",
            i("merchants"),
            lit("m")
        ));
        out.push(format!(
            "INSERT INTO {} ({}, {}, {}, {}, {}, {}) VALUES (1, 1, 10.5, {}, {}, {})",
            i("payments"),
            i("id"),
            i("merchant_id"),
            i("amount"),
            i("status"),
            i("note"),
            i("legacy"),
            lit("paid"),
            lit("n"),
            lit("L")
        ));
        out.push(format!("INSERT INTO {} VALUES (1, {})", i(ODD), lit("a")));
    }
    out
}

async fn snapshot(
    label: &str,
    state: &datatrip_core::AppState,
    sid: &str,
    ns: &Ns,
) -> Vec<SchemaSnapshot> {
    let mut out = Vec::new();
    for part in ALL_PARTS {
        let s = schema_snapshot::schema_snapshot(
            state,
            sid.to_string(),
            ns.catalog_schema.clone(),
            Some(vec![part.to_string()]),
        )
        .await
        .unwrap_or_else(|e| panic!("[{}] snapshot {}: {}", label, part, e.message));
        assert!(
            s.errors.is_empty(),
            "[{}] {} errors: {:?}",
            label,
            part,
            s.errors
        );
        out.push(s);
    }
    out
}

fn differences(r: &schema_compare::CompareResult) -> Vec<String> {
    r.comparison
        .objects
        .iter()
        .filter(|o| o.status != EQUAL)
        .map(|o| {
            format!(
                "{} {}: {:?}\n  source {:?}\n  target {:?}",
                o.status, o.id, o.details, o.source, o.target
            )
        })
        .collect()
}

async fn scenario(t: &Target) {
    let label = t.label.clone();
    let src = Ns::create(t).await;
    let tgt = Ns::create(t).await;
    let mut sconn = src.conn().await;
    let mut tconn = tgt.conn().await;
    for sql in ddl(&src, true) {
        exec(&mut sconn, &sql).await;
    }
    for sql in ddl(&tgt, false) {
        exec(&mut tconn, &sql).await;
    }

    let state = hosted_state(&src.dir).await;
    let s_sid = open_session(&state, &src, &src.read_only_cfg()).await;
    let t_sid = open_session(&state, &tgt, &tgt.cfg).await;
    let s_before = snapshot(&label, &state, &s_sid, &src).await;
    let t_before = snapshot(&label, &state, &t_sid, &tgt).await;
    let opts = CompareOptions::default();
    let so = ScriptOptions::default();
    let labels = Labels {
        source: "source".into(),
        target: "target".into(),
        target_name: "target".into(),
        source_name: "source".into(),
        generated_at: "now".into(),
    };
    let r = schema_compare::schema_compare(
        s_before.clone(),
        t_before.clone(),
        opts,
        so,
        labels.clone(),
    )
    .unwrap_or_else(|e| panic!("[{}] compare: {}", label, e.message));
    let diffs = differences(&r);
    assert!(
        diffs.len() >= 6,
        "[{}] expected differences, got {:#?}",
        label,
        diffs
    );
    assert!(
        r.changes.iter().all(|c| c.unsupported.is_none()),
        "[{}] unsupported: {:#?}",
        label,
        r.changes
    );
    // risky steps are not ticked by default
    for c in &r.changes {
        assert_eq!(
            r.selection.contains(&c.id),
            c.risk == 0,
            "[{}] {:?}",
            label,
            c
        );
    }

    let all: Vec<String> = r.changes.iter().map(|c| c.id.clone()).collect();
    let script = schema_compare::schema_migration(
        s_before.clone(),
        t_before.clone(),
        opts,
        so,
        labels.clone(),
        all,
    )
    .unwrap_or_else(|e| panic!("[{}] script: {}", label, e.message));
    if std::env::var("DATATRIP_SHOW_SCRIPT").is_ok() {
        eprintln!("[{}]\n{}", label, script.text);
    }
    assert!(
        script.skipped.is_empty(),
        "[{}] skipped {:?}",
        label,
        script.skipped
    );
    let mut aconn = tgt.conn().await;
    for sql in &script.statements {
        if let Err(e) = aconn.execute(sql, 1000).await {
            panic!(
                "[{}] {}\nfailed: {}\n--- script ---\n{}",
                label, sql, e.message, script.text
            );
        }
    }
    aconn.close().await;
    close_session(&state, &t_sid).await;

    // re-compare: nothing left
    let t_sid = open_session(&state, &tgt, &tgt.cfg).await;
    let t_after = snapshot(&label, &state, &t_sid, &tgt).await;
    let r2 = schema_compare::schema_compare(s_before.clone(), t_after, opts, so, labels.clone())
        .unwrap_or_else(|e| panic!("[{}] re-compare: {}", label, e.message));
    let left = differences(&r2);
    assert!(
        left.is_empty(),
        "[{}] still different after the migration:\n{}\n--- script ---\n{}",
        label,
        left.join("\n"),
        script.text
    );
    assert!(r2.changes.is_empty(), "[{}] {:#?}", label, r2.changes);
    let again = schema_migrate::script(
        &schema_migrate::plan(
            &datatrip_core::schema_diff::merge(s_before.clone()),
            &datatrip_core::schema_diff::merge(t_before),
            &opts,
            &so,
            &labels,
        ),
        &[],
        &so,
        &labels,
    );
    assert_eq!(again.statement_count, 0, "[{}]", label);

    // the target's rows are still there
    let rows = tgt_rows(&tgt, &mut tconn).await;
    assert_eq!(
        rows,
        vec!["1".to_string(), "1".to_string(), "1".to_string()],
        "[{}]",
        label
    );

    // the source didn't change
    let s_after = snapshot(&label, &state, &s_sid, &src).await;
    assert_eq!(s_after, s_before, "[{}] source changed", label);
    close_session(&state, &s_sid).await;
    close_session(&state, &t_sid).await;
    sconn.close().await;
    tconn.close().await;
    src.drop().await;
    tgt.drop().await;
}

async fn tgt_rows(ns: &Ns, conn: &mut datatrip_core::db::DbConn) -> Vec<String> {
    let mut out = Vec::new();
    for t in ["merchants", "payments", ODD] {
        let r = conn
            .execute(&format!("SELECT count(*) FROM {}", ns.ident(t)), 10)
            .await
            .unwrap_or_else(|e| panic!("count {}: {}", t, e.message));
        out.push(datatrip_core::db::value_to_opt_string(&r.rows[0][0]).unwrap_or_default());
    }
    out
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn schema_compare_migrates_every_engine() {
    for t in targets() {
        scenario(&t).await;
    }
}
