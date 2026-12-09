use super::*;

#[test]
fn listing_sql() {
    assert_eq!(
        list_sql(false, false),
        "SELECT id, connection_id, \"sql\", executed_at, elapsed_ms, \"rows\", ok, error, fingerprint FROM history WHERE 1 = 1 ORDER BY id DESC LIMIT ?"
    );
    assert!(list_sql(true, false)
        .ends_with("WHERE 1 = 1 AND connection_id = ? ORDER BY id DESC LIMIT ?"));
    assert!(list_sql(true, true).ends_with(
        "AND connection_id = ? AND \"sql\" LIKE ? ESCAPE '\\' ORDER BY id DESC LIMIT ?"
    ));
    assert!(list_sql(false, true).contains("WHERE 1 = 1 AND \"sql\" LIKE ?"));
    for (c, s, n) in [
        (false, false, 1),
        (true, false, 2),
        (false, true, 2),
        (true, true, 3),
    ] {
        assert_eq!(list_sql(c, s).matches('?').count(), n);
    }
}

#[test]
fn search_patterns_are_literal() {
    assert_eq!(like_pattern("abc"), "%abc%");
    assert_eq!(like_pattern("50%_off\\"), "%50\\%\\_off\\\\%");
    assert_eq!(
        like_pattern("'; DROP TABLE history; --"),
        "%'; DROP TABLE history; --%"
    );
    assert_eq!(like_pattern(""), "%%");
}

#[test]
fn limits() {
    assert_eq!(list_limit(0), 200);
    assert_eq!(list_limit(10), 10);
    assert_eq!(list_limit(5000), 5000);
    assert_eq!(list_limit(u32::MAX), 5000);
}

#[test]
fn statements_bind_every_value() {
    for q in [
        INSERT,
        TRIM,
        PRUNE_OLDER_THAN,
        CLEAR_CONNECTION,
        COUNT_CONNECTION,
    ] {
        assert!(q.contains('?'), "{}", q);
        assert!(!q.contains('\''), "{}", q);
    }
    assert_eq!(INSERT.matches('?').count(), 7);
    assert!(CREATE_HISTORY.starts_with("CREATE TABLE IF NOT EXISTS history ("));
    assert!(CREATE_CONNECTION_INDEX.contains("(connection_id, id)"));
    assert!(CREATE_TIME_INDEX.contains("(executed_at)"));
    assert_eq!(CLEAR_ALL, "DELETE FROM history");
    assert_eq!(COUNT_ALL, "SELECT COUNT(*) AS n FROM history");
}

#[test]
fn fingerprint_statements() {
    assert_eq!(FINGERPRINT_VERSION, 1);
    assert_eq!(
        set_user_version(FINGERPRINT_VERSION),
        "PRAGMA user_version = 1"
    );
    assert_eq!(USER_VERSION, "PRAGMA user_version");
    assert!(HAS_FINGERPRINT.contains("pragma_table_info('history')"));
    assert_eq!(
        ADD_FINGERPRINT,
        "ALTER TABLE history ADD COLUMN fingerprint TEXT NULL"
    );
    assert!(CREATE_FINGERPRINT_INDEX.contains("(connection_id, fingerprint, id)"));
    assert!(CLEAR_FINGERPRINTS.starts_with("UPDATE history SET fingerprint = NULL"));
    assert_eq!(MISSING_FINGERPRINTS.matches('?').count(), 1);
    assert_eq!(SET_FINGERPRINT.matches('?').count(), 2);
    assert_eq!(INSERT_WITH_FINGERPRINT.matches('?').count(), 8);
    for q in [
        MISSING_FINGERPRINTS,
        SET_FINGERPRINT,
        INSERT_WITH_FINGERPRINT,
    ] {
        assert!(!q.contains('\''), "{}", q);
    }
    assert_eq!(
        runs_sql(false),
        "SELECT id, connection_id, \"sql\", executed_at, elapsed_ms, \"rows\", ok, error, fingerprint FROM history WHERE fingerprint = ? ORDER BY id DESC LIMIT ?"
    );
    assert!(runs_sql(true)
        .ends_with("WHERE fingerprint = ? AND connection_id = ? ORDER BY id DESC LIMIT ?"));
    assert!(slow_sql(false, false)
        .ends_with("FROM history WHERE elapsed_ms >= ? ORDER BY id DESC LIMIT ?"));
    assert!(slow_sql(true, true).ends_with(
        "WHERE elapsed_ms >= ? AND connection_id = ? AND \"sql\" LIKE ? ESCAPE '\\' ORDER BY id DESC LIMIT ?"
    ));
    for (c, s, n) in [
        (false, false, 2),
        (true, false, 3),
        (false, true, 3),
        (true, true, 4),
    ] {
        assert_eq!(slow_sql(c, s).matches('?').count(), n);
    }
}
