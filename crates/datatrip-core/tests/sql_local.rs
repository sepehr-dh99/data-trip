//! SQLite-only paths that always run: the app's own history database (`store`), and the hosted SQLite
//! connection limits (authorizer, query_only, no ATTACH).

mod common;

use common::*;
use datatrip_core::db::{self, DbConn};
use datatrip_core::store::Store;

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn history_database_statements() {
    let dir = temp_dir();
    let store = Store::open(&dir, &dir).await.expect("store");
    let hostile = [
        "SELECT '%' AS pct",
        "SELECT 'a_b' AS under",
        "SELECT 'back\\slash'",
        "DROP TABLE history; -- '",
        "SELECT 1",
    ];
    for (i, sql) in hostile.iter().enumerate() {
        store
            .add_history("c1", sql, i as i64, Some(1), i % 2 == 0, None)
            .await
            .expect("add");
    }
    store
        .add_history("c2", "SELECT 2", 1, None, false, Some("boom"))
        .await
        .expect("add");
    assert_eq!(store.count_history(None).await.expect("count"), 6);
    assert_eq!(
        store.count_history(Some("c1".into())).await.expect("count"),
        5
    );
    // LIKE wildcards in the search are literal.
    let pct = store
        .list_history(Some("c1".into()), Some("%".into()), 0)
        .await
        .expect("list");
    assert_eq!(pct.len(), 1);
    assert_eq!(pct[0].sql, "SELECT '%' AS pct");
    let under = store
        .list_history(None, Some("a_b".into()), 0)
        .await
        .expect("list");
    assert_eq!(under.len(), 1);
    let bs = store
        .list_history(None, Some("k\\s".into()), 10)
        .await
        .expect("list");
    assert_eq!(
        bs.len(),
        1,
        "{:?}",
        bs.iter().map(|h| &h.sql).collect::<Vec<_>>()
    );
    let drop = store
        .list_history(None, Some("DROP TABLE history".into()), 10)
        .await
        .expect("list");
    assert_eq!(drop.len(), 1);
    let limited = store.list_history(None, None, 2).await.expect("list");
    assert_eq!(limited.len(), 2);
    assert_eq!(limited[0].sql, "SELECT 2", "newest first");
    // Pruning by age keeps recent entries; clearing is per connection.
    assert_eq!(store.prune_history(30).await.expect("prune"), 0);
    assert_eq!(store.prune_history(0).await.expect("prune"), 0);
    assert_eq!(
        store.clear_history(Some("c2".into())).await.expect("clear"),
        1
    );
    assert_eq!(store.count_history(None).await.expect("count"), 5);
    assert_eq!(store.clear_history(None).await.expect("clear"), 5);
    assert_eq!(store.count_history(None).await.expect("count"), 0);
    let _ = std::fs::remove_dir_all(&dir);
}

async fn hosted(ns: &Ns, read_only: bool) -> DbConn {
    let mut cfg = ns.cfg.clone();
    cfg.read_only = read_only;
    match db::sqlite::connect_hosted(&cfg, None).await {
        Ok(c) => c.conn,
        Err(e) => panic!("hosted sqlite: {}", e.message),
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn hosted_sqlite_limits() {
    let t = targets_of(&[Engine::Sqlite]).remove(0);
    let (ns, mut conn, tables) = fixture_ns(&t).await;
    let names = table_names(&tables);
    let before = snapshot(&ns, &mut conn, &names).await;
    let other = ns.dir.join("other.db");
    std::fs::File::create(&other).expect("file");
    let attach = format!("ATTACH DATABASE '{}' AS other", other.to_string_lossy());

    let mut rw = hosted(&ns, false).await;
    for sql in [
        attach.as_str(),
        "PRAGMA query_only = OFF",
        "PRAGMA writable_schema = ON",
        "PRAGMA journal_mode = DELETE",
        "SELECT load_extension('x')",
        "PRAGMA schema_version = 1",
    ] {
        assert!(
            rw.execute(sql, 1).await.is_err(),
            "hosted SQLite ran: {}",
            sql
        );
    }
    for sql in [
        "PRAGMA table_info(users)",
        "SELECT * FROM pragma_table_info('users')",
        "PRAGMA foreign_keys = ON",
        "PRAGMA schema_version",
    ] {
        assert!(
            rw.execute(sql, 10).await.is_ok(),
            "hosted SQLite refused: {}",
            sql
        );
    }
    // Writable hosted connections can write.
    exec(
        &mut rw,
        "UPDATE \"users\" SET \"age\" = 37 WHERE \"id\" = 1",
    )
    .await;
    exec(
        &mut rw,
        "UPDATE \"users\" SET \"age\" = 36 WHERE \"id\" = 1",
    )
    .await;
    rw.close().await;

    let mut ro = hosted(&ns, true).await;
    for sql in [
        "UPDATE \"users\" SET \"age\" = 1",
        "DELETE FROM \"users\"",
        "CREATE TABLE evil (a)",
        "DROP TABLE \"select\"",
        "PRAGMA query_only = OFF",
        "PRAGMA foreign_keys = OFF",
        attach.as_str(),
    ] {
        assert!(
            ro.execute(sql, 1).await.is_err(),
            "read-only hosted SQLite ran: {}",
            sql
        );
    }
    assert!(ro
        .execute("SELECT COUNT(*) FROM \"users\"", 1)
        .await
        .is_ok());
    ro.close().await;
    assert_eq!(snapshot(&ns, &mut conn, &names).await, before);
    conn.close().await;
    ns.drop().await;
}
