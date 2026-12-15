//! 0.7.0 — compound statements in schema-compare migrations, on real databases. The source namespace holds
//! routines / triggers whose bodies have several statements (MySQL / MariaDB: a procedure with nested blocks,
//! labels, IF / WHILE / CASE … END CASE and a multi-statement trigger; SQLite: a trigger with a BEGIN … END body
//! and a CASE expression; PostgreSQL: a `BEGIN ATOMIC` function (14+; a plpgsql `$$` one on 13) and a plpgsql
//! trigger; SQL Server: a procedure and
//! a trigger whose bodies have two statements without BEGIN … END — the second one, a DELETE / INSERT, must stay in
//! the module and never run while the migration creates it). The generated migration
//! (`script.text`, with MySQL `DELIMITER $$` lines, SQL Server `GO` batches and `BEGIN;` … `COMMIT;`) runs through Run
//! SQL file (`sqlfile::run_sql_file`, the `script_split` splitter): the splitter must give back exactly the
//! script's statements, every one runs once, the objects exist and work, re-comparing finds nothing, and no
//! table's rows changed. The console splitter runs the same kind of script in the TS fixtures (`compound/*`,
//! scripts/emit-sql-fixtures.mjs, golden scripts in scripts/fixtures/migration-compound-*.sql).

mod common;

use common::*;
use datatrip_core::schema_compare;
use datatrip_core::schema_diff::{CompareOptions, EQUAL};
use datatrip_core::schema_migrate::{self, Labels, ScriptOptions};
use datatrip_core::schema_model::{Dialect, Routine, SchemaSnapshot, Trigger, ALL_PARTS};
use datatrip_core::schema_snapshot;
use datatrip_core::sqlfile::{self, RunOptions, SplitConfig, Splitter, SqlFileRuns};

/// Tables of both sides (with rows on the target), then the source's compound objects. `atomic`: PostgreSQL 14+
/// (`BEGIN ATOMIC` bodies; older servers get the same function in plpgsql).
fn ddl(e: Engine, src: bool, atomic: bool) -> Vec<String> {
    let mut out = vec![
        "CREATE TABLE acct (id int NOT NULL PRIMARY KEY, bal int NOT NULL, note varchar(40))"
            .to_string(),
        "CREATE TABLE audit (id int NOT NULL PRIMARY KEY, msg varchar(60))".to_string(),
        "CREATE TABLE keep_rows (id int NOT NULL PRIMARY KEY, v varchar(20))".to_string(),
    ];
    if !src {
        out.push("INSERT INTO acct VALUES (1, 0, NULL), (2, 0, NULL)".to_string());
        out.push("INSERT INTO keep_rows VALUES (1, 'a;b'), (2, 'END')".to_string());
    }
    if !src {
        return out;
    }
    match e {
        Engine::Mysql | Engine::Mariadb => {
            out.push(
                "CREATE PROCEDURE bump(IN n INT)\n\
                 main: BEGIN\n\
                 \x20 DECLARE i INT DEFAULT 0;\n\
                 \x20 DECLARE nid INT;\n\
                 \x20 IF n <= 0 THEN LEAVE main; END IF;\n\
                 \x20 w: WHILE i < n DO\n\
                 \x20   SET i = i + 1;\n\
                 \x20   UPDATE acct SET bal = bal + 1 WHERE id = 1;\n\
                 \x20 END WHILE w;\n\
                 \x20 SELECT COALESCE(MAX(id), 0) + 1 INTO nid FROM audit;\n\
                 \x20 CASE WHEN n > 2 THEN\n\
                 \x20   INSERT INTO audit VALUES (nid, 'big;');\n\
                 \x20 ELSE\n\
                 \x20   BEGIN\n\
                 \x20     INSERT INTO audit VALUES (nid, 'small');\n\
                 \x20   END;\n\
                 \x20 END CASE;\n\
                 END"
                .to_string(),
            );
            out.push(
                "CREATE TRIGGER acct_bu BEFORE UPDATE ON acct FOR EACH ROW\n\
                 BEGIN\n\
                 \x20 IF NEW.bal > 2 THEN\n\
                 \x20   SET NEW.note = 'big';\n\
                 \x20 ELSE\n\
                 \x20   SET NEW.note = CASE WHEN NEW.bal > 0 THEN 'some' ELSE 'none' END;\n\
                 \x20 END IF;\n\
                 END"
                .to_string(),
            );
        }
        Engine::Sqlite => {
            out.push(
                "CREATE TRIGGER acct_au AFTER UPDATE OF bal ON acct\n\
                 BEGIN\n\
                 \x20 INSERT INTO audit VALUES ((SELECT COALESCE(MAX(id), 0) + 1 FROM audit), CASE WHEN NEW.bal > 2 THEN 'big;' ELSE 'small' END);\n\
                 \x20 UPDATE acct SET note = 'seen' WHERE id = NEW.id;\n\
                 END"
                .to_string(),
            );
        }
        Engine::Postgres => {
            out.push(if atomic {
                "CREATE FUNCTION bump_sql(n integer) RETURNS integer LANGUAGE sql\n\
                 BEGIN ATOMIC\n\
                 \x20 SELECT 1;\n\
                 \x20 SELECT CASE WHEN n > 2 THEN n * 10 ELSE n END;\n\
                 END"
                .to_string()
            } else {
                "CREATE FUNCTION bump_sql(n integer) RETURNS integer LANGUAGE plpgsql AS $$\n\
                 BEGIN\n\
                 \x20 PERFORM 1;\n\
                 \x20 RETURN CASE WHEN n > 2 THEN n * 10 ELSE n END;\n\
                 END $$"
                    .to_string()
            });
            out.push(
                "CREATE FUNCTION acct_fn() RETURNS trigger LANGUAGE plpgsql AS $$\n\
                 BEGIN\n\
                 \x20 NEW.note := CASE WHEN NEW.bal > 2 THEN 'big;' ELSE 'small' END;\n\
                 \x20 RETURN NEW;\n\
                 END $$"
                    .to_string(),
            );
            out.push(
                "CREATE TRIGGER acct_bu BEFORE UPDATE ON acct FOR EACH ROW EXECUTE FUNCTION acct_fn()"
                    .to_string(),
            );
        }
        Engine::Mssql => {
            out.push(
                "CREATE PROCEDURE dbo.bump @n int AS\n\
                 UPDATE acct SET bal = bal + @n WHERE id = 1;\n\
                 DELETE FROM keep_rows WHERE id = 2;"
                    .to_string(),
            );
            out.push(
                "CREATE TRIGGER dbo.acct_au ON dbo.acct AFTER UPDATE AS\n\
                 SET NOCOUNT ON;\n\
                 INSERT INTO audit (id, msg) SELECT i.id, 'trg;' FROM inserted i;"
                    .to_string(),
            );
        }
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
        assert!(s.errors.is_empty(), "[{}] {} {:?}", label, part, s.errors);
        out.push(s);
    }
    out
}

fn differences(r: &schema_compare::CompareResult) -> Vec<String> {
    r.comparison
        .objects
        .iter()
        .filter(|o| o.status != EQUAL)
        .map(|o| format!("{} {}", o.status, o.id))
        .collect()
}

/// A statement as the splitter returns it (trimmed, without its `;`).
fn bare(s: &str) -> String {
    s.trim().trim_end_matches(';').trim_end().to_string()
}

async fn one(conn: &mut datatrip_core::db::DbConn, sql: &str) -> Vec<Option<String>> {
    let r = conn
        .execute(sql, 100)
        .await
        .unwrap_or_else(|e| panic!("{}: {}", sql, e.message));
    r.rows
        .iter()
        .map(|row| datatrip_core::db::value_to_opt_string(&row[0]))
        .collect()
}

async fn scenario(t: &Target) {
    let e = t.engine;
    let label = t.label.clone();
    let src = Ns::create(t).await;
    let tgt = Ns::create(t).await;
    let mut sconn = src.conn().await;
    let mut tconn = tgt.conn().await;
    // BEGIN ATOMIC needs PostgreSQL 14+
    let atomic = e == Engine::Postgres
        && one(&mut tconn, "SHOW server_version_num").await[0]
            .as_deref()
            .and_then(|v| v.parse::<u32>().ok())
            .is_some_and(|v| v >= 140000);
    for sql in ddl(e, true, atomic) {
        exec(&mut sconn, &sql).await;
    }
    for sql in ddl(e, false, atomic) {
        exec(&mut tconn, &sql).await;
    }
    let tables: Vec<String> = ["acct", "audit", "keep_rows"].map(String::from).to_vec();
    let rows_before = snapshot_rows(&tgt, &mut tconn, &tables).await;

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
    let all: Vec<String> = r.changes.iter().map(|c| c.id.clone()).collect();
    assert!(!all.is_empty(), "[{}] no changes", label);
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
    match e {
        Engine::Mysql | Engine::Mariadb => assert!(script.text.contains("DELIMITER $$")),
        Engine::Sqlite => assert!(script.text.contains("BEGIN;")),
        Engine::Mssql => assert!(script.text.contains("\nGO\nCREATE OR ALTER PROCEDURE")),
        _ if atomic => assert!(script.text.contains("\nBEGIN ATOMIC\n")),
        _ => assert!(script.text.contains("PERFORM 1;") && !script.text.contains("ATOMIC")),
    }

    // The Run SQL file splitter gives back exactly the script's statements (DELIMITER / GO lines are no statements;
    // a script with GO lines then runs batch by batch).
    let mut sp = Splitter::new(SplitConfig::for_driver(e.driver()));
    for (i, line) in script.text.split_inclusive('\n').enumerate() {
        sp.feed_line(line, i as u64 + 1);
    }
    sp.finish();
    let got: Vec<String> = sp.out.iter().map(|s| s.sql.clone()).collect();
    let want: Vec<String> = script.statements.iter().map(|s| bare(s)).collect();
    assert_eq!(got, want, "[{}] split of\n{}", label, script.text);

    // Run SQL file: every statement once, none fails.
    let path = tgt.dir.join("migration.sql");
    std::fs::write(&path, &script.text).expect("script file");
    let runs = SqlFileRuns::default();
    let sink = |_p: &sqlfile::RunProgress| {};
    let p = sqlfile::run_sql_file(
        &sink,
        &state,
        &runs,
        t_sid.clone(),
        path.to_string_lossy().into_owned(),
        RunOptions {
            stop_on_error: true,
            batch_tx: None,
            single_tx: false,
        },
        unique("run"),
    )
    .await
    .expect("run sql file");
    let n = if e == Engine::Mssql {
        // GO batches: BEGIN TRANSACTION, each module, COMMIT TRANSACTION
        script.text.lines().filter(|l| *l == "GO").count() as u64 / 2 + 2
    } else {
        want.len() as u64
    };
    assert_eq!(
        (p.total, p.ok, p.failed),
        (Some(n), n, 0),
        "[{}] {:?} {:?}\n{}",
        label,
        p.last_error.as_ref().map(|e| e.message.clone()),
        p.stopped,
        script.text
    );
    close_session(&state, &t_sid).await;

    // Nothing else changed: same rows everywhere; re-comparing finds no difference; the source is unchanged.
    assert_eq!(
        snapshot_rows(&tgt, &mut tconn, &tables).await,
        rows_before,
        "[{}] rows changed by the migration",
        label
    );
    let t_sid = open_session(&state, &tgt, &tgt.cfg).await;
    let t_after = snapshot(&label, &state, &t_sid, &tgt).await;
    let r2 = schema_compare::schema_compare(s_before.clone(), t_after, opts, so, labels)
        .unwrap_or_else(|e| panic!("[{}] re-compare: {}", label, e.message));
    assert!(
        differences(&r2).is_empty(),
        "[{}] still different: {:?}",
        label,
        differences(&r2)
    );
    let s_after = snapshot(&label, &state, &s_sid, &src).await;
    assert_eq!(s_after, s_before, "[{}] source changed", label);
    close_session(&state, &s_sid).await;
    close_session(&state, &t_sid).await;

    // The objects work.
    let mut c = tgt.conn().await;
    match e {
        Engine::Mysql | Engine::Mariadb => {
            exec(&mut c, "CALL bump(3)").await;
            exec(&mut c, "CALL bump(0)").await;
            exec(&mut c, "CALL bump(1)").await;
            assert_eq!(
                one(
                    &mut c,
                    "SELECT CONCAT(bal, ':', note) FROM acct ORDER BY id"
                )
                .await,
                vec![Some("4:big".into()), None],
                "[{}]",
                label
            );
            assert_eq!(
                one(&mut c, "SELECT msg FROM audit ORDER BY id").await,
                vec![Some("big;".into()), Some("small".into())],
                "[{}]",
                label
            );
        }
        Engine::Sqlite => {
            exec(&mut c, "UPDATE acct SET bal = 5 WHERE id = 1").await;
            exec(&mut c, "UPDATE acct SET bal = 1 WHERE id = 2").await;
            assert_eq!(
                one(&mut c, "SELECT note FROM acct ORDER BY id").await,
                vec![Some("seen".into()), Some("seen".into())],
                "[{}]",
                label
            );
            assert_eq!(
                one(&mut c, "SELECT msg FROM audit ORDER BY id").await,
                vec![Some("big;".into()), Some("small".into())],
                "[{}]",
                label
            );
        }
        Engine::Mssql => {
            exec(&mut c, "EXEC dbo.bump 3").await;
            assert_eq!(
                one(&mut c, "SELECT CONCAT(id, ':', msg) FROM audit ORDER BY id").await,
                vec![Some("1:trg;".into())],
                "[{}]",
                label
            );
            assert_eq!(
                one(&mut c, "SELECT bal FROM acct ORDER BY id").await,
                vec![Some("3".into()), Some("0".into())],
                "[{}]",
                label
            );
            // the procedure's second statement ran now, not while the migration created it
            assert_eq!(
                one(&mut c, "SELECT v FROM keep_rows ORDER BY id").await,
                vec![Some("a;b".into())],
                "[{}]",
                label
            );
            exec(&mut c, "INSERT INTO keep_rows VALUES (2, 'END')").await;
        }
        _ => {
            assert_eq!(
                one(&mut c, "SELECT bump_sql(3)").await,
                vec![Some("30".into())],
                "[{}]",
                label
            );
            exec(&mut c, "UPDATE acct SET bal = 5 WHERE id = 1").await;
            assert_eq!(
                one(&mut c, "SELECT note FROM acct ORDER BY id").await,
                vec![Some("big;".into()), None],
                "[{}]",
                label
            );
        }
    }
    assert_eq!(
        one(&mut c, "SELECT v FROM keep_rows ORDER BY id").await,
        vec![Some("a;b".into()), Some("END".into())],
        "[{}]",
        label
    );
    c.close().await;
    sconn.close().await;
    tconn.close().await;
    src.drop().await;
    tgt.drop().await;
}

async fn snapshot_rows(
    ns: &Ns,
    conn: &mut datatrip_core::db::DbConn,
    tables: &[String],
) -> std::collections::BTreeMap<String, Rows> {
    common::snapshot(ns, conn, tables).await
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn compound_migrations_run_through_run_sql_file() {
    for t in targets_of(&[
        Engine::Mysql,
        Engine::Mariadb,
        Engine::Sqlite,
        Engine::Postgres,
        Engine::Mssql,
    ]) {
        scenario(&t).await;
    }
}

// ---------------------------------------------------------------------------
// Golden migrations for the console path (TS fixtures `compound/*`)
// ---------------------------------------------------------------------------

/// The target namespace in the golden scripts; the TS fixture executor (`ts_fixtures.rs`) replaces it with the
/// test case's namespace.
const NS: &str = "__datatrip_ns__";

/// Source / target snapshots (routines and triggers only; the tables are equal) shaped like the real snapshots of
/// `ddl` above (the definitions the catalog returns).
/// `plpgsql`: the PostgreSQL 13 variant (no BEGIN ATOMIC).
fn golden_sides(d: Dialect, plpgsql: bool) -> (SchemaSnapshot, SchemaSnapshot) {
    let (routines, triggers) = match d {
        Dialect::Mysql => (
            vec![Routine {
                name: "bump".into(),
                kind: "procedure".into(),
                signature: "(int)".into(),
                definition: "CREATE PROCEDURE `bump`(IN `n` int)\n\
                    main: BEGIN\n\
                    \x20 DECLARE i INT DEFAULT 0;\n\
                    \x20 DECLARE nid INT;\n\
                    \x20 IF n <= 0 THEN LEAVE main; END IF;\n\
                    \x20 w: WHILE i < n DO\n\
                    \x20   SET i = i + 1;\n\
                    \x20   UPDATE acct SET bal = bal + 1 WHERE id = 1;\n\
                    \x20 END WHILE w;\n\
                    \x20 SELECT COALESCE(MAX(id), 0) + 1 INTO nid FROM audit;\n\
                    \x20 CASE WHEN n > 2 THEN\n\
                    \x20   INSERT INTO audit VALUES (nid, 'big;');\n\
                    \x20 ELSE\n\
                    \x20   BEGIN\n\
                    \x20     INSERT INTO audit VALUES (nid, 'small');\n\
                    \x20   END;\n\
                    \x20 END CASE;\n\
                    END"
                .into(),
                result: String::new(),
            }],
            vec![Trigger {
                name: "acct_bu".into(),
                table: "acct".into(),
                definition: "CREATE TRIGGER `acct_bu` BEFORE UPDATE ON `acct` FOR EACH ROW\n\
                    BEGIN\n\
                    \x20 IF NEW.bal > 2 THEN\n\
                    \x20   SET NEW.note = 'big';\n\
                    \x20 ELSE\n\
                    \x20   SET NEW.note = CASE WHEN NEW.bal > 0 THEN 'some' ELSE 'none' END;\n\
                    \x20 END IF;\n\
                    END"
                .into(),
            }],
        ),
        Dialect::Sqlite => (
            Vec::new(),
            vec![Trigger {
                name: "acct_au".into(),
                table: "acct".into(),
                definition: "CREATE TRIGGER acct_au AFTER UPDATE OF bal ON acct\n\
                    BEGIN\n\
                    \x20 INSERT INTO audit VALUES ((SELECT COALESCE(MAX(id), 0) + 1 FROM audit), CASE WHEN NEW.bal > 2 THEN 'big;' ELSE 'small' END);\n\
                    \x20 UPDATE acct SET note = 'seen' WHERE id = NEW.id;\n\
                    END"
                .into(),
            }],
        ),
        Dialect::Mssql => (
            vec![Routine {
                name: "bump".into(),
                kind: "procedure".into(),
                signature: "(@n int)".into(),
                definition: "CREATE PROCEDURE dbo.bump @n int AS\n\
                    UPDATE acct SET bal = bal + @n WHERE id = 1;\n\
                    DELETE FROM keep_rows WHERE id = 2;"
                    .into(),
                result: String::new(),
            }],
            vec![Trigger {
                name: "acct_au".into(),
                table: "acct".into(),
                definition: "CREATE TRIGGER dbo.acct_au ON dbo.acct AFTER UPDATE AS\n\
                    SET NOCOUNT ON;\n\
                    INSERT INTO audit (id, msg) SELECT i.id, 'trg;' FROM inserted i;"
                    .into(),
            }],
        ),
        _ if plpgsql => (
            vec![Routine {
                name: "bump_sql".into(),
                kind: "function".into(),
                signature: "(n integer)".into(),
                definition: "CREATE OR REPLACE FUNCTION src.bump_sql(n integer)\n RETURNS integer\n LANGUAGE plpgsql\n\
                    AS $function$\nBEGIN\n  PERFORM 1;\n  RETURN CASE WHEN n > 2 THEN n * 10 ELSE n END;\nEND $function$\n"
                    .into(),
                result: "integer".into(),
            }],
            Vec::new(),
        ),
        _ => (
            vec![Routine {
                name: "bump_sql".into(),
                kind: "function".into(),
                signature: "(n integer)".into(),
                definition: "CREATE OR REPLACE FUNCTION src.bump_sql(n integer)\n RETURNS integer\n LANGUAGE sql\n\
                    BEGIN ATOMIC\n SELECT 1;\n SELECT\n         CASE\n             WHEN (n > 2) THEN (n * 10)\n             \
                    ELSE n\n         END AS n;\nEND"
                    .into(),
                result: "integer".into(),
            }],
            Vec::new(),
        ),
    };
    let side = |schema: &str, src: bool| SchemaSnapshot {
        dialect: d,
        mariadb: false,
        version: String::new(),
        schema: schema.into(),
        parts: vec!["routines".into(), "triggers".into()],
        tables: Vec::new(),
        views: Vec::new(),
        routines: if src { routines.clone() } else { Vec::new() },
        sequences: Vec::new(),
        triggers: if src { triggers.clone() } else { Vec::new() },
        errors: Vec::new(),
    };
    let (src_schema, tgt_schema) = match d {
        Dialect::Sqlite => ("main", "main"),
        // SQL Server namespaces are databases, their objects in dbo
        Dialect::Mssql => ("dbo", "dbo"),
        _ => ("src", NS),
    };
    (side(src_schema, true), side(tgt_schema, false))
}

/// scripts/fixtures/migration-compound-<dialect>.sql is the schema-compare migration of `golden_sides` (every
/// change ticked). `DATATRIP_BLESS=1` rewrites the files.
#[test]
fn golden_compound_migrations_are_current() {
    let dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../scripts/fixtures");
    let labels = Labels {
        source: "source".into(),
        target: "target".into(),
        target_name: "target".into(),
        source_name: "source".into(),
        generated_at: "now".into(),
    };
    let so = ScriptOptions::default();
    for (d, name) in [
        (Dialect::Mysql, "mysql"),
        (Dialect::Sqlite, "sqlite"),
        (Dialect::Postgres, "postgres"),
        (Dialect::Postgres, "postgres-plpgsql"),
        (Dialect::Mssql, "mssql"),
    ] {
        let (s, t) = golden_sides(d, name == "postgres-plpgsql");
        let p = schema_migrate::plan(&s, &t, &CompareOptions::default(), &so, &labels);
        let all: Vec<String> = p.changes.iter().map(|c| c.id.clone()).collect();
        let sc = schema_migrate::script(&p, &all, &so, &labels);
        assert!(sc.skipped.is_empty() && !all.is_empty(), "{}", name);
        let path = dir.join(format!("migration-compound-{}.sql", name));
        let text = format!("{}\n", sc.text);
        if std::env::var("DATATRIP_BLESS").is_ok() {
            std::fs::write(&path, &text).expect("write golden");
        }
        let golden = std::fs::read_to_string(&path).unwrap_or_default();
        assert_eq!(
            golden,
            text,
            "{} is out of date (DATATRIP_BLESS=1 cargo test --test sql_compound_migration)",
            path.display()
        );
        // the Run SQL file splitter gives back the script's statements
        let mut sp = Splitter::new(SplitConfig::for_driver(match d {
            Dialect::Mysql => datatrip_core::model::Driver::Mysql,
            Dialect::Sqlite => datatrip_core::model::Driver::Sqlite,
            Dialect::Mssql => datatrip_core::model::Driver::Mssql,
            _ => datatrip_core::model::Driver::Postgres,
        }));
        for (i, line) in text.split_inclusive('\n').enumerate() {
            sp.feed_line(line, i as u64 + 1);
        }
        sp.finish();
        let got: Vec<String> = sp.out.iter().map(|s| s.sql.clone()).collect();
        let want: Vec<String> = sc.statements.iter().map(|s| bare(s)).collect();
        assert_eq!(got, want, "{}", name);
    }
}
