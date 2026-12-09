//! v0.24 (board AC): the query history gains normalized-query fingerprints. A `history.db` written by an earlier
//! version (no `fingerprint` column) keeps every row when opened; the rows get fingerprints; runs of one normalized
//! query and slow runs are listed from the app's own database only.

mod common;

use common::*;
use datatrip_core::query_fingerprint::fingerprint;
use datatrip_core::store::Store;
use sqlx::sqlite::{SqliteConnectOptions, SqlitePoolOptions};
use sqlx::Row;

/// The v0.11–v0.23 schema, exactly as those versions created it.
const OLD_SCHEMA: &str = "CREATE TABLE IF NOT EXISTS history (\
    id INTEGER PRIMARY KEY AUTOINCREMENT, \
    connection_id TEXT NOT NULL, \
    \"sql\" TEXT NOT NULL, \
    executed_at TEXT NOT NULL, \
    elapsed_ms INTEGER NOT NULL, \
    \"rows\" INTEGER NULL, \
    ok INTEGER NOT NULL, \
    error TEXT NULL)";

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn old_history_is_kept_and_fingerprinted() {
    let dir = temp_dir();
    let old: Vec<(&str, &str, i64)> = vec![
        ("c1", "SELECT * FROM t WHERE id = 1", 7_600),
        ("c1", "select * from t where id = 2;", 8_400),
        ("c1", "SELECT *\n FROM t WHERE id = 3 -- again", 8_100),
        ("c1", "SELECT 'it''s; DROP TABLE history; --'", 5),
        ("c2", "SELECT * FROM t WHERE id IN (1, 2, 3)", 3_000),
    ];
    {
        let opts = SqliteConnectOptions::new()
            .filename(dir.join("history.db"))
            .create_if_missing(true);
        let pool = SqlitePoolOptions::new()
            .max_connections(1)
            .connect_with(opts)
            .await
            .expect("old db");
        sqlx::query(OLD_SCHEMA)
            .execute(&pool)
            .await
            .expect("schema");
        for (i, (c, sql, ms)) in old.iter().enumerate() {
            sqlx::query(
                "INSERT INTO history (connection_id, \"sql\", executed_at, elapsed_ms, \"rows\", ok, error) \
                 VALUES (?, ?, ?, ?, 1, 1, NULL)",
            )
            .bind(*c)
            .bind(*sql)
            .bind(format!("2026-12-0{}T10:00:00.000Z", i + 1))
            .bind(*ms)
            .execute(&pool)
            .await
            .expect("old row");
        }
        pool.close().await;
    }

    let store = Store::open(&dir, &dir).await.expect("open migrates");
    let all = store.list_history(None, None, 0).await.expect("list");
    assert_eq!(all.len(), old.len(), "every old row is kept");
    for (entry, (c, sql, ms)) in all.iter().rev().zip(&old) {
        assert_eq!(&entry.connection_id, c);
        assert_eq!(&entry.sql, sql);
        assert_eq!(entry.elapsed_ms, *ms);
        assert_eq!(
            entry.fingerprint.as_deref(),
            Some(fingerprint(sql).as_str())
        );
    }

    // New runs carry their fingerprint; runs of one normalized query are matched across literal values.
    store
        .add_history(
            "c1",
            "SELECT * FROM t WHERE id = 99",
            27_400,
            Some(1),
            true,
            None,
        )
        .await
        .expect("add");
    let runs = store
        .history_runs(Some("c1".into()), "select * from T where ID = 5", 50)
        .await
        .expect("runs");
    let ms: Vec<i64> = runs.iter().map(|r| r.elapsed_ms).collect();
    assert_eq!(ms, vec![27_400, 8_100, 8_400, 7_600], "newest first");
    let everywhere = store
        .history_runs(None, "SELECT * FROM t WHERE id IN (7)", 50)
        .await
        .expect("runs");
    assert_eq!(everywhere.len(), 1);
    assert_eq!(everywhere[0].connection_id, "c2");

    // Slow runs: threshold, connection and literal search.
    let slow = store
        .slow_history(None, None, 8_000, 0)
        .await
        .expect("slow");
    assert_eq!(
        slow.iter().map(|r| r.elapsed_ms).collect::<Vec<_>>(),
        vec![27_400, 8_100, 8_400]
    );
    let slow_c2 = store
        .slow_history(Some("c2".into()), Some("IN (".into()), 1, 10)
        .await
        .expect("slow");
    assert_eq!(slow_c2.len(), 1);
    assert!(store
        .slow_history(None, Some("%".into()), 0, 10)
        .await
        .expect("slow")
        .is_empty());

    // Opening again changes nothing (the version is recorded).
    drop(store);
    let store = Store::open(&dir, &dir).await.expect("reopen");
    assert_eq!(store.count_history(None).await.expect("count"), 6);
    let opts = SqliteConnectOptions::new().filename(dir.join("history.db"));
    let pool = SqlitePoolOptions::new()
        .max_connections(1)
        .connect_with(opts)
        .await
        .expect("db");
    let v = sqlx::query("PRAGMA user_version")
        .fetch_one(&pool)
        .await
        .expect("version")
        .try_get::<i64, _>(0)
        .expect("int");
    assert_eq!(v, datatrip_core::store_sql::FINGERPRINT_VERSION);
    let missing = sqlx::query("SELECT COUNT(*) FROM history WHERE fingerprint IS NULL")
        .fetch_one(&pool)
        .await
        .expect("count")
        .try_get::<i64, _>(0)
        .expect("int");
    assert_eq!(missing, 0);
    pool.close().await;
    let _ = std::fs::remove_dir_all(&dir);
}
