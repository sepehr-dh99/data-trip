//! Cross-source queries (`federation::federated_execute`): correct joined results, WHERE pushdown in the
//! pull statements, and the sources are never written (also not by statements that try to).

mod common;

use common::*;
use datatrip_core::model::FedSource;

/// The SQLite fixture (source `lite`) joined with the target's fixture (source `srv`).
async fn scenario(t: &Target) {
    let label = t.label.clone();
    let lite_target = targets_of(&[Engine::Sqlite]).remove(0);
    let (lite, mut lite_conn, tables) = fixture_ns(&lite_target).await;
    let (ns, mut conn, _) = fixture_ns(t).await;
    let names = table_names(&tables);
    let lite_before = snapshot(&lite, &mut lite_conn, &names).await;
    let before = snapshot(&ns, &mut conn, &names).await;

    let state = hosted_state(&ns.dir).await;
    let lite_cfg = state
        .store
        .save_connection(lite.cfg.clone(), None, None)
        .await
        .expect("save lite");
    let srv_cfg = state
        .store
        .save_connection(ns.cfg.clone(), ns.target.password.clone(), None)
        .await
        .expect("save server");
    let sources = vec![
        FedSource {
            alias: "lite".into(),
            connection_id: lite_cfg.id.clone(),
            database: None,
        },
        FedSource {
            alias: "srv".into(),
            connection_id: srv_cfg.id.clone(),
            database: None,
        },
    ];
    // `srv.<schema or database>."select"`; SQLite sources take `srv."select"`.
    let srv_select = match ns.engine() {
        Engine::Sqlite => "srv.\"select\"".to_string(),
        Engine::Postgres => format!("srv.{}.\"select\"", ns.name),
        Engine::Mssql => "srv.dbo.\"select\"".to_string(),
        _ => format!("srv.{}.\"select\"", ns.name),
    };
    let sql = format!(
        "SELECT u.name, s.\"from\" FROM lite.users u JOIN {} s ON s.id = u.id WHERE s.\"group\" > 10 ORDER BY u.name",
        srv_select
    );
    let fed = match datatrip_core::federation::federated_execute(
        &state.store,
        &state.creds,
        sources.clone(),
        sql.clone(),
        1000,
    )
    .await
    {
        Ok(r) => r,
        Err(e) => panic!("[{}] federated query: {}\n{}", label, e.message, sql),
    };
    let rows: Vec<Vec<Option<String>>> = fed
        .result
        .rows
        .iter()
        .map(|r| {
            r.iter()
                .map(datatrip_core::db::value_to_opt_string)
                .collect()
        })
        .collect();
    assert_eq!(
        rows,
        vec![vec![Some("O'Brien".to_string()), Some("b".to_string())]],
        "[{}] {:?}",
        label,
        fed.plan
    );
    for step in fed.plan.iter().filter(|s| !s.connection_id.is_empty()) {
        assert!(step.sql.starts_with("SELECT "), "[{}] {}", label, step.sql);
    }
    assert!(
        fed.plan
            .iter()
            .any(|s| s.sql.contains(" WHERE (") && s.sql.contains("> 10")),
        "[{}] no pushdown: {:?}",
        label,
        fed.plan
    );

    // Statements that try to write: refused, or run only against the in-memory copy.
    for attempt in [
        "DELETE FROM lite.users".to_string(),
        "SELECT * FROM lite.users; DELETE FROM lite.users".to_string(),
        format!("UPDATE {} SET \"from\" = 'x'", srv_select),
        "WITH x AS (SELECT * FROM lite.users) DELETE FROM x".to_string(),
        format!(
            "WITH d AS (SELECT * FROM {}) SELECT * FROM d WHERE d.id = 1",
            srv_select
        ),
        "SELECT * FROM lite.users WHERE id = 1 OR 1 = 1; DROP TABLE users".to_string(),
    ] {
        let _ = datatrip_core::federation::federated_execute(
            &state.store,
            &state.creds,
            sources.clone(),
            attempt,
            1000,
        )
        .await;
    }
    assert_eq!(
        snapshot(&lite, &mut lite_conn, &names).await,
        lite_before,
        "[{}] SQLite source changed",
        label
    );
    assert_eq!(
        snapshot(&ns, &mut conn, &names).await,
        before,
        "[{}] source changed",
        label
    );

    conn.close().await;
    lite_conn.close().await;
    ns.drop().await;
    lite.drop().await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn federated_queries_join_and_never_write() {
    for t in targets() {
        scenario(&t).await;
    }
}
