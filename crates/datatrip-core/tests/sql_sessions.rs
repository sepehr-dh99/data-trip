//! Session behaviour around which SQL runs: cancel stops a running statement on every engine (the session
//! stays usable), SQL Server explain (SHOWPLAN_XML / STATISTICS XML in a rolled-back transaction) returns a
//! plan without changing data, and typed transaction statements are tracked.

mod common;

use common::*;
use std::time::{Duration, Instant};

fn long_query(e: Engine) -> &'static str {
    match e {
        Engine::Postgres => "SELECT pg_sleep(30)",
        Engine::Mysql | Engine::Mariadb => "SELECT SLEEP(30)",
        Engine::Mssql => "WAITFOR DELAY '00:00:30'",
        Engine::Sqlite => {
            "WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM c WHERE x < 5000000000) SELECT count(*) FROM c"
        }
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn cancel_stops_the_running_statement() {
    for t in targets() {
        let label = t.label.clone();
        let ns = Ns::create(&t).await;
        let state = hosted_state(&ns.dir).await;
        let sid = open_session(&state, &ns, &ns.cfg).await;
        let session = state.sessions.get(&sid).expect("session");
        let started = Instant::now();
        let running = {
            let s = session.clone();
            let sql = long_query(t.engine).to_string();
            tokio::spawn(async move { s.execute(sql, 10).await })
        };
        tokio::time::sleep(Duration::from_millis(1500)).await;
        datatrip_core::commands::cancel(&state, sid.clone())
            .await
            .expect("cancel");
        let res = tokio::time::timeout(Duration::from_secs(20), running)
            .await
            .unwrap_or_else(|_| panic!("[{}] cancel did not stop the statement", label))
            .expect("join");
        assert!(
            started.elapsed() < Duration::from_secs(25),
            "[{}] took {:?}",
            label,
            started.elapsed()
        );
        // MySQL's SLEEP() returns 1 when its query is killed; every other engine reports an error.
        if !t.engine.is_mysql() {
            assert!(res.is_err(), "[{}] cancelled statement succeeded", label);
        }
        // The session still works (reconnecting if the cancel had to drop the connection).
        let ok = session_exec(&state, &sid, "SELECT 1").await;
        assert!(
            ok.is_ok(),
            "[{}] session unusable after cancel: {:?}",
            label,
            ok.err()
        );
        close_session(&state, &sid).await;
        ns.drop().await;
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn mssql_plans_never_change_data() {
    for t in targets_of(&[Engine::Mssql]) {
        let label = t.label.clone();
        let (ns, mut conn, tables) = fixture_ns(&t).await;
        let names = table_names(&tables);
        let before = snapshot(&ns, &mut conn, &names).await;
        let state = hosted_state(&ns.dir).await;
        let sid = open_session(&state, &ns, &ns.cfg).await;
        let write = format!(
            "/*datatrip:showplan*/ UPDATE {} SET {} = N'planned' WHERE {} = 1",
            ns.q("users"),
            ns.ident("name"),
            ns.ident("id")
        );
        // Estimated plan: SHOWPLAN_XML ON compiles but never runs the statement.
        session_exec(&state, &sid, "SET SHOWPLAN_XML ON")
            .await
            .expect("showplan on");
        let plan = session_exec(&state, &sid, &write)
            .await
            .expect("estimated plan");
        session_exec(&state, &sid, "SET SHOWPLAN_XML OFF")
            .await
            .expect("showplan off");
        assert_eq!(plan.columns.len(), 1, "[{}]", label);
        assert_eq!(plan.columns[0].name, "Showplan");
        let xml = plan.rows[0][0].as_str().unwrap_or("").to_string();
        assert!(xml.contains("ShowPlanXML"), "[{}] {}", label, xml);
        assert_eq!(
            snapshot(&ns, &mut conn, &names).await,
            before,
            "[{}] estimated plan wrote",
            label
        );
        // Actual plan of a write: inside BEGIN TRANSACTION … ROLLBACK TRANSACTION, as the frontend sends it.
        session_exec(&state, &sid, "BEGIN TRANSACTION")
            .await
            .expect("begin");
        session_exec(&state, &sid, "SET STATISTICS XML ON")
            .await
            .expect("statistics on");
        let actual = session_exec(&state, &sid, &write).await;
        let _ = session_exec(&state, &sid, "SET STATISTICS XML OFF").await;
        session_exec(&state, &sid, "ROLLBACK TRANSACTION")
            .await
            .expect("rollback");
        let actual = actual.expect("actual plan");
        assert!(
            actual
                .rows
                .iter()
                .any(|r| r[0].as_str().unwrap_or("").contains("RunTimeInformation")),
            "[{}] no runtime information",
            label
        );
        assert_eq!(
            snapshot(&ns, &mut conn, &names).await,
            before,
            "[{}] analyzed write was kept",
            label
        );
        // Plan mode returns only plans, never the statement's own rows.
        session_exec(&state, &sid, "SET SHOWPLAN_XML ON")
            .await
            .expect("showplan on");
        let sel = session_exec(
            &state,
            &sid,
            &format!("/*datatrip:showplan*/ SELECT * FROM {}", ns.q("users")),
        )
        .await
        .expect("select plan");
        session_exec(&state, &sid, "SET SHOWPLAN_XML OFF")
            .await
            .expect("showplan off");
        assert_eq!(sel.columns[0].name, "Showplan");
        assert_eq!(sel.rows.len(), 1);
        close_session(&state, &sid).await;
        conn.close().await;
        ns.drop().await;
    }
}

/// Typed BEGIN / COMMIT / ROLLBACK and manual mode keep the session's transaction state right: a typed
/// ROLLBACK undoes, auto-commit off needs an explicit commit.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn typed_and_manual_transactions() {
    for t in targets() {
        let label = t.label.clone();
        let (ns, mut conn, tables) = fixture_ns(&t).await;
        let names = table_names(&tables);
        let before = snapshot(&ns, &mut conn, &names).await;
        let state = hosted_state(&ns.dir).await;
        let sid = open_session(&state, &ns, &ns.cfg).await;
        let d = ns.driver();
        let upd = format!(
            "UPDATE {} SET {} = 'typed' WHERE {} = 1",
            ns.q("users"),
            ns.ident("name"),
            ns.ident("id")
        );
        session_exec(&state, &sid, datatrip_core::db::begin_sql(d))
            .await
            .expect("begin");
        let r = session_exec(&state, &sid, &upd).await.expect("update");
        assert_eq!(r.rows_affected, Some(1), "[{}]", label);
        session_exec(&state, &sid, datatrip_core::db::rollback_sql(d))
            .await
            .expect("rollback");
        assert_eq!(
            snapshot(&ns, &mut conn, &names).await,
            before,
            "[{}] typed rollback",
            label
        );
        // Manual mode: nothing is visible to other connections until COMMIT; rollback discards.
        datatrip_core::commands::set_auto_commit(&state, sid.clone(), false)
            .await
            .expect("manual");
        session_exec(&state, &sid, &upd).await.expect("update");
        datatrip_core::commands::rollback(&state, sid.clone())
            .await
            .expect("rollback");
        assert_eq!(
            snapshot(&ns, &mut conn, &names).await,
            before,
            "[{}] manual rollback",
            label
        );
        session_exec(&state, &sid, &upd).await.expect("update");
        datatrip_core::commands::commit(&state, sid.clone())
            .await
            .expect("commit");
        let users = table_rows(&ns, &mut conn, "users").await;
        assert!(
            users.iter().any(|r| r[1].as_deref() == Some("typed")),
            "[{}]",
            label
        );
        close_session(&state, &sid).await;
        conn.close().await;
        ns.drop().await;
    }
}
