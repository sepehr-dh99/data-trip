//! `table_stats` (v0.24, board AC) on every engine: through a read-only session (the read-only guard accepts every
//! statistics query), every fixture table is listed with a row estimate once the engine has statistics, a size where
//! the engine reports one, and nothing changes (rows, catalog).

mod common;

use common::*;
use datatrip_core::perf::{table_stats, TableStat};

fn find<'a>(stats: &'a [TableStat], name: &str) -> &'a TableStat {
    stats
        .iter()
        .find(|s| s.name == name)
        .unwrap_or_else(|| panic!("{} missing from {:?}", name, stats))
}

/// Statements that make the engine compute statistics (test setup, not app SQL).
fn analyze_sql(ns: &Ns, tables: &[String]) -> Vec<String> {
    match ns.engine() {
        Engine::Postgres => tables
            .iter()
            .map(|t| format!("ANALYZE {}", ns.q(t)))
            .collect(),
        Engine::Mysql | Engine::Mariadb => tables
            .iter()
            .map(|t| format!("ANALYZE TABLE {}", ns.q(t)))
            .collect(),
        Engine::Sqlite => vec!["ANALYZE".into()],
        // Partition row counts are maintained by the engine.
        Engine::Mssql => vec![],
    }
}

async fn scenario(t: &Target) {
    let label = t.label.clone();
    let (ns, mut conn, tables) = fixture_ns(t).await;
    let names = table_names(&tables);
    let state = hosted_state(&ns.dir).await;
    let sid = open_session(&state, &ns, &ns.read_only_cfg()).await;
    let schema = ns.schema.clone();

    // Before ANALYZE: SQLite has no sqlite_stat1 (unknown); PostgreSQL has never analyzed (unknown).
    let first = match table_stats(&state, sid.clone(), schema.clone()).await {
        Ok(s) => s,
        Err(e) => panic!("[{}] table_stats: {}", label, e.message),
    };
    for ft in &tables {
        let s = find(&first, &ft.name);
        assert_eq!(
            s.schema, ns.catalog_schema,
            "[{}] schema of {}",
            label, ft.name
        );
        match ns.engine() {
            Engine::Sqlite => assert_eq!(s.rows, None, "[{}] {} before ANALYZE", label, ft.name),
            // Never analyzed: unknown (reltuples -1 on 14+, 0 rows in 0 pages with data on older versions).
            Engine::Postgres => assert!(
                s.rows.is_none() || s.rows == Some(ft.rows.len() as i64),
                "[{}] {} before ANALYZE: {:?}",
                label,
                ft.name,
                s
            ),
            Engine::Mssql => assert_eq!(
                s.rows,
                Some(ft.rows.len() as i64),
                "[{}] rows of {}",
                label,
                ft.name
            ),
            Engine::Mysql | Engine::Mariadb => {}
        }
    }

    for sql in analyze_sql(&ns, &names) {
        exec(&mut conn, &sql).await;
    }
    let before = snapshot(&ns, &mut conn, &names).await;
    let cat = catalog(&ns, &mut conn).await;

    let stats = match table_stats(&state, sid.clone(), schema.clone()).await {
        Ok(s) => s,
        Err(e) => panic!("[{}] table_stats: {}", label, e.message),
    };
    for ft in &tables {
        let s = find(&stats, &ft.name);
        let want = ft.rows.len() as i64;
        match ns.engine() {
            // Small tables are read completely by ANALYZE: exact.
            Engine::Postgres | Engine::Sqlite | Engine::Mssql => {
                assert_eq!(s.rows, Some(want), "[{}] rows of {}", label, ft.name)
            }
            // InnoDB samples pages: an estimate, but known.
            Engine::Mysql | Engine::Mariadb => {
                assert!(s.rows.is_some(), "[{}] rows of {}: {:?}", label, ft.name, s)
            }
        }
        match ns.engine() {
            Engine::Sqlite => assert_eq!(s.total_bytes, None, "[{}]", label),
            _ => assert!(
                s.total_bytes.is_some_and(|b| b > 0),
                "[{}] size of {}: {:?}",
                label,
                ft.name,
                s
            ),
        }
        // The statistics views may report the ANALYZE a moment later (PostgreSQL 13's collector): format only.
        if let Some(at) = s.last_analyze.as_deref() {
            assert!(
                at.len() == 20 && at.ends_with('Z') && at.contains('T'),
                "[{}] last analyze of {}: {:?}",
                label,
                ft.name,
                s
            );
        }
    }
    // Without a schema: the session's database (PostgreSQL: every non-system schema, ours included).
    let all = match table_stats(&state, sid.clone(), None).await {
        Ok(s) => s,
        Err(e) => panic!("[{}] table_stats(None): {}", label, e.message),
    };
    for n in &names {
        assert!(
            all.iter()
                .any(|s| &s.name == n && s.schema == ns.catalog_schema),
            "[{}] {} missing without a schema filter",
            label,
            n
        );
    }
    // A schema that doesn't exist (hostile name): nothing, and no error.
    let none = table_stats(&state, sid.clone(), Some("x'; DROP TABLE users; --".into()))
        .await
        .unwrap_or_else(|e| panic!("[{}] hostile schema: {}", label, e.message));
    if ns.engine() != Engine::Sqlite {
        assert!(none.is_empty(), "[{}] {:?}", label, none);
    }

    // Statistics queries changed nothing.
    assert_eq!(
        snapshot(&ns, &mut conn, &names).await,
        before,
        "[{}]",
        label
    );
    assert_eq!(
        catalog_json(&catalog(&ns, &mut conn).await),
        catalog_json(&cat),
        "[{}]",
        label
    );
    close_session(&state, &sid).await;
    conn.close().await;
    ns.drop().await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn table_statistics_on_every_engine() {
    for t in targets() {
        scenario(&t).await;
    }
}
