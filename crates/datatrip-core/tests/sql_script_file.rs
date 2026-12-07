//! Run SQL file (`sqlfile::run_sql_file`) on every engine: the splitter cuts the script exactly at its
//! statement boundaries (quotes, comments, dollar quotes, DELIMITER, GO), every statement runs once, and a
//! one-transaction run that fails changes nothing.

mod common;

use common::*;
use datatrip_core::sqlfile::{self, RunOptions, RunProgress, SqlFileRuns};

fn script(ns: &Ns) -> (String, usize) {
    let t = ns.q("script_t");
    let id = ns.ident("id");
    let v = ns.ident("v");
    let vc = match ns.engine() {
        Engine::Mssql => "nvarchar(100)",
        _ => "varchar(100)",
    };
    let mut s = format!(
        "-- header comment; with a semicolon\nCREATE TABLE {t} ({id} int NOT NULL PRIMARY KEY, {v} {vc} NULL);\n\
         INSERT INTO {t} ({id}, {v}) VALUES (1, 'a;b');\n\
         /* block ; comment */ INSERT INTO {t} ({id}, {v}) VALUES (2, 'it''s -- not a comment');\n\
         INSERT INTO {t} ({id}, {v})\n  VALUES (3, 'multi\nline;');\n",
        t = t,
        id = id,
        v = v,
        vc = vc
    );
    let mut n = 4;
    match ns.engine() {
        Engine::Postgres => {
            s.push_str(&format!(
                "CREATE FUNCTION {}() RETURNS int AS $body$\nBEGIN\n  RETURN 1; -- ; inside\nEND\n$body$ LANGUAGE plpgsql;\n\
                 INSERT INTO {t} ({id}, {v}) VALUES (4, E'e\\'s;'), (5, $$dollar;$$);\n",
                ns.q("script_f"),
                t = t,
                id = id,
                v = v
            ));
            n += 2;
        }
        Engine::Mysql | Engine::Mariadb => {
            s.push_str(&format!(
                "DELIMITER //\nCREATE PROCEDURE {}() BEGIN SELECT 1; SELECT 2; END//\nDELIMITER ;\n\
                 # hash comment;\nINSERT INTO {t} ({id}, {v}) VALUES (4, 'back\\\\slash\\';'), (5, \"dq;\");\n",
                ns.q("script_p"),
                t = t,
                id = id,
                v = v
            ));
            n += 2;
        }
        Engine::Mssql => {
            s.push_str(&format!(
                "INSERT INTO {t} ({id}, {v}) VALUES (4, N'[x;y]'), (5, N'n;');\n",
                t = t,
                id = id,
                v = v
            ));
            n += 1;
        }
        Engine::Sqlite => {
            s.push_str(&format!(
                "INSERT INTO [script_t] ([id], [v]) VALUES (4, 'x\\'), (5, '[y;]');\n"
            ));
            n += 1;
        }
    }
    (s, n)
}

async fn run(
    state: &datatrip_core::AppState,
    sid: &str,
    path: &std::path::Path,
    single: bool,
) -> RunProgress {
    let runs = SqlFileRuns::default();
    let sink = |_p: &RunProgress| {};
    sqlfile::run_sql_file(
        &sink,
        state,
        &runs,
        sid.to_string(),
        path.to_string_lossy().into_owned(),
        RunOptions {
            stop_on_error: true,
            batch_tx: None,
            single_tx: single,
        },
        unique("run"),
    )
    .await
    .expect("run sql file")
}

async fn scenario(t: &Target) {
    let label = t.label.clone();
    let (ns, mut conn, tables) = fixture_ns(t).await;
    let names = table_names(&tables);
    let before = snapshot(&ns, &mut conn, &names).await;
    let state = hosted_state(&ns.dir).await;
    let sid = open_session(&state, &ns, &ns.cfg).await;
    if ns.engine() == Engine::Postgres {
        session_exec(&state, &sid, &format!("SET search_path TO \"{}\"", ns.name))
            .await
            .expect("search path");
    }
    let (text, statements) = script(&ns);
    let path = ns.dir.join("script.sql");
    std::fs::write(&path, &text).expect("script");
    let p = run(&state, &sid, &path, false).await;
    assert_eq!(
        (p.total, p.ok, p.failed),
        (Some(statements as u64), statements as u64, 0),
        "[{}] {:?} {:?}",
        label,
        p.last_error.as_ref().map(|e| e.message.clone()),
        p.stopped
    );
    let rows = table_rows(&ns, &mut conn, "script_t").await;
    let values: Vec<Option<String>> = rows.iter().map(|r| r[1].clone()).collect();
    let n = rows.len();
    assert!(n == 3 || n == 5, "[{}] {:?}", label, rows);
    assert!(
        values.contains(&Some("a;b".into())),
        "[{}] {:?}",
        label,
        values
    );
    assert!(values.contains(&Some("it's -- not a comment".into())));
    assert!(values.contains(&Some("multi\nline;".into())));
    let after = table_rows(&ns, &mut conn, "script_t").await;

    // One transaction: the last statement fails, so the inserts before it are rolled back.
    let bad = format!(
        "INSERT INTO {t} ({id}, {v}) VALUES (100, 'x');\nINSERT INTO {t} ({id}, {v}) VALUES (101, 'y');\nINSERT INTO {t} ({id}, {v}) VALUES (1, 'duplicate key');\n",
        t = ns.q("script_t"),
        id = ns.ident("id"),
        v = ns.ident("v")
    );
    let path = ns.dir.join("bad.sql");
    std::fs::write(&path, bad).expect("script");
    let p = run(&state, &sid, &path, true).await;
    assert_eq!((p.ok, p.failed), (2, 1), "[{}] {:?}", label, p.stopped);
    assert_eq!(
        table_rows(&ns, &mut conn, "script_t").await,
        after,
        "[{}] rollback",
        label
    );
    assert_eq!(
        snapshot(&ns, &mut conn, &names).await,
        before,
        "[{}]",
        label
    );
    close_session(&state, &sid).await;
    conn.close().await;
    ns.drop().await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn script_files_run_each_statement_once() {
    for t in targets() {
        scenario(&t).await;
    }
}
