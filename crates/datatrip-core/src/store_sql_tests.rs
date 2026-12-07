use super::*;

#[test]
fn listing_sql() {
    assert_eq!(
        list_sql(false, false),
        "SELECT id, connection_id, \"sql\", executed_at, elapsed_ms, \"rows\", ok, error FROM history WHERE 1 = 1 ORDER BY id DESC LIMIT ?"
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
