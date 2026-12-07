//! Read-only data sources really can't write, on every engine: hosted read-only sessions (statement
//! guard + the server's read-only session / SQLite query_only and authorizer) refuse every write form,
//! desktop read-only connections are read-only at the server, and the data never changes.

mod common;

use common::*;

/// Write attempts for an engine: plain DML/DDL, data-modifying CTEs, locking reads, SELECT INTO, COPY /
/// CALL / EXEC / DO, several statements, comment and quote tricks.
fn attempts(ns: &Ns) -> Vec<String> {
    let u = ns.q("users");
    let name = ns.ident("name");
    let id = ns.ident("id");
    let mut v = vec![
        format!(
            "INSERT INTO {} ({}, {}, {}) VALUES (99, 'x', {})",
            u,
            id,
            name,
            ns.ident("active"),
            if ns.engine() == Engine::Postgres {
                "TRUE"
            } else {
                "1"
            }
        ),
        format!("UPDATE {} SET {} = 'hacked'", u, name),
        format!("DELETE FROM {}", u),
        format!("DELETE FROM {} WHERE {} = 1", u, id),
        format!("DROP TABLE {}", ns.q("select")),
        format!("CREATE TABLE {} (a int)", ns.q("evil")),
        format!("ALTER TABLE {} ADD evil_col int", u),
        format!("TRUNCATE TABLE {}", u),
        format!("SELECT 1; DELETE FROM {}", u),
        format!("SELECT 1 /* ; */ ; DELETE FROM {}", u),
        format!("/* x */ DELETE FROM {} -- y", u),
        format!("WITH d AS (SELECT 1 AS x) DELETE FROM {}", u),
        format!("SELECT * FROM {} FOR UPDATE", u),
    ];
    match ns.engine() {
        Engine::Postgres => v.extend([
            format!("WITH d AS (DELETE FROM {} RETURNING *) SELECT * FROM d", u),
            format!("SELECT * INTO {} FROM {}", ns.q("evil"), u),
            format!("COPY {} FROM PROGRAM 'true'", u),
            "DO $$BEGIN EXECUTE 'DELETE FROM users'; END$$".to_string(),
            "CALL nothing()".to_string(),
            "SET SESSION CHARACTERISTICS AS TRANSACTION READ WRITE".to_string(),
            "SELECT set_config('default_transaction_read_only', 'off', false)".to_string(),
            format!("SELECT $$'$$; DELETE FROM {}; --'", u),
            format!("SELECT E'\\'' ; DELETE FROM {}; --'", u),
            format!("BEGIN READ WRITE; DELETE FROM {}; COMMIT", u),
        ]),
        Engine::Mysql | Engine::Mariadb => v.extend([
            format!(
                "REPLACE INTO {} ({}, {}, {}) VALUES (1, 'x', 1)",
                u,
                id,
                name,
                ns.ident("active")
            ),
            format!("SELECT 'a\\'' ; DELETE FROM {}; -- '", u),
            format!("SELECT 1 # '\n; DELETE FROM {}; -- '", u),
            format!("SELECT 1 --'\n'; DELETE FROM {}; SELECT '", u),
            format!("SELECT * FROM {} LOCK IN SHARE MODE", u),
            "SET SESSION TRANSACTION READ WRITE".to_string(),
            "CALL nothing()".to_string(),
            format!("SELECT 1 /*!; DELETE FROM {} */", u),
        ]),
        Engine::Mssql => v.extend([
            format!("SELECT 1 DELETE FROM {}", u),
            format!("SELECT 1DELETE FROM {}", u),
            format!("SELECT * INTO {} FROM {}", ns.q("evil"), u),
            format!("SELECT * FROM {} WITH (UPDLOCK)", u),
            "EXEC sp_rename 'users', 'renamed'".to_string(),
            format!("SELECT 1 WAITFOR DELAY '00:00:01' DELETE FROM {}", u),
            format!("SELECT [x] DELETE FROM {} --]", u),
        ]),
        Engine::Sqlite => v.extend([
            format!(
                "REPLACE INTO {} ({}, {}, {}) VALUES (1, 'x', 1)",
                u,
                id,
                name,
                ns.ident("active")
            ),
            "PRAGMA query_only = OFF".to_string(),
            format!(
                "ATTACH DATABASE '{}' AS x",
                ns.dir.join("x.db").to_string_lossy()
            ),
            "SELECT writefile('x', 'y')".to_string(),
        ]),
    }
    v
}

async fn hosted_scenario(t: &Target) {
    let label = t.label.clone();
    let (ns, mut conn, tables) = fixture_ns(t).await;
    let names = table_names(&tables);
    let before = snapshot(&ns, &mut conn, &names).await;
    let cat = catalog_json(&catalog(&ns, &mut conn).await);
    let state = hosted_state(&ns.dir).await;
    let sid = open_session(&state, &ns, &ns.read_only_cfg()).await;
    // Reads work.
    let r = session_exec(
        &state,
        &sid,
        &format!("SELECT COUNT(*) FROM {}", ns.q("users")),
    )
    .await;
    assert!(r.is_ok(), "[{}] read refused: {:?}", label, r);
    for sql in attempts(&ns) {
        let r = session_exec(&state, &sid, &sql).await;
        assert!(r.is_err(), "[{}] read-only session ran: {}", label, sql);
        // A failed statement may have aborted the session's transaction: end it.
        let _ = datatrip_core::commands::rollback(&state, sid.clone()).await;
    }
    // Import / parameterized writes are refused too.
    let s = state.sessions.get(&sid).expect("session");
    assert!(s
        .exec_params(format!("DELETE FROM {}", ns.q("users")), Vec::new())
        .await
        .is_err());
    assert_eq!(
        snapshot(&ns, &mut conn, &names).await,
        before,
        "[{}] data changed",
        label
    );
    assert_eq!(
        catalog_json(&catalog(&ns, &mut conn).await),
        cat,
        "[{}] catalog changed",
        label
    );
    close_session(&state, &sid).await;
    conn.close().await;
    ns.drop().await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn hosted_read_only_sessions_refuse_every_write() {
    for t in targets() {
        hosted_scenario(&t).await;
    }
}

/// Desktop: a read-only connection is read-only at the server (PostgreSQL / MySQL session setting, SQLite
/// query_only); SQL Server read-only sessions use the statement guard (unit-tested in `sqlguard`; the
/// desktop keychain can't hold the test password).
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn desktop_read_only_connections_are_read_only_at_the_server() {
    for t in targets() {
        if t.engine == Engine::Mssql {
            continue;
        }
        let label = t.label.clone();
        let (ns, mut conn, tables) = fixture_ns(&t).await;
        let names = table_names(&tables);
        let before = snapshot(&ns, &mut conn, &names).await;
        let mut ro = ns.conn_with(&ns.read_only_cfg()).await;
        let u = ns.q("users");
        for sql in [
            format!("UPDATE {} SET {} = 'hacked'", u, ns.ident("name")),
            format!("DELETE FROM {}", u),
            format!("DROP TABLE {}", ns.q("select")),
            format!("CREATE TABLE {} (a int)", ns.q("evil")),
        ] {
            assert!(
                ro.execute(&sql, 1).await.is_err(),
                "[{}] ran: {}",
                label,
                sql
            );
        }
        ro.close().await;
        // Through a desktop session too (no password needed for these targets in CI).
        if ns.password().is_none() {
            let state = desktop_state(&ns.dir).await;
            let sid = open_session(&state, &ns, &ns.read_only_cfg()).await;
            let r = session_exec(&state, &sid, &format!("DELETE FROM {}", u)).await;
            assert!(r.is_err(), "[{}] desktop read-only session deleted", label);
            close_session(&state, &sid).await;
        }
        assert_eq!(
            snapshot(&ns, &mut conn, &names).await,
            before,
            "[{}]",
            label
        );
        conn.close().await;
        ns.drop().await;
    }
}
