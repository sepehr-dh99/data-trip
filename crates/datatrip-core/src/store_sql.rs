//! The app's own query history database (`history.db`, SQLite), the pure part: its schema and every
//! statement `store` runs on it. Values are always bound; see docs/sql-safety.md.

pub const CREATE_HISTORY: &str = "CREATE TABLE IF NOT EXISTS history (\
    id INTEGER PRIMARY KEY AUTOINCREMENT, \
    connection_id TEXT NOT NULL, \
    \"sql\" TEXT NOT NULL, \
    executed_at TEXT NOT NULL, \
    elapsed_ms INTEGER NOT NULL, \
    \"rows\" INTEGER NULL, \
    ok INTEGER NOT NULL, \
    error TEXT NULL)";
pub const CREATE_CONNECTION_INDEX: &str =
    "CREATE INDEX IF NOT EXISTS idx_history_conn ON history (connection_id, id)";
/// Retention pruning deletes by age.
pub const CREATE_TIME_INDEX: &str =
    "CREATE INDEX IF NOT EXISTS idx_history_time ON history (executed_at)";
pub const INSERT: &str =
    "INSERT INTO history (connection_id, \"sql\", executed_at, elapsed_ms, \"rows\", ok, error) \
     VALUES (?, ?, ?, ?, ?, ?, ?)";
/// Keeps the newest N entries (N bound).
pub const TRIM: &str = "DELETE FROM history WHERE id <= \
     (SELECT id FROM history ORDER BY id DESC LIMIT 1 OFFSET ?)";
pub const PRUNE_OLDER_THAN: &str = "DELETE FROM history WHERE executed_at < ?";
pub const CLEAR_CONNECTION: &str = "DELETE FROM history WHERE connection_id = ?";
pub const CLEAR_ALL: &str = "DELETE FROM history";
pub const COUNT_CONNECTION: &str = "SELECT COUNT(*) AS n FROM history WHERE connection_id = ?";
pub const COUNT_ALL: &str = "SELECT COUNT(*) AS n FROM history";

/// The history listing; binds, in order: the connection id (when `by_connection`), the LIKE pattern
/// (when `search`, see [`like_pattern`]) and the limit.
pub fn list_sql(by_connection: bool, search: bool) -> String {
    let mut sql = String::from(
        "SELECT id, connection_id, \"sql\", executed_at, elapsed_ms, \"rows\", ok, error \
         FROM history WHERE 1 = 1",
    );
    if by_connection {
        sql.push_str(" AND connection_id = ?");
    }
    if search {
        sql.push_str(" AND \"sql\" LIKE ? ESCAPE '\\'");
    }
    sql.push_str(" ORDER BY id DESC LIMIT ?");
    sql
}

/// `%text%` with `\`, `%` and `_` escaped, so the search matches the text literally.
pub fn like_pattern(search: &str) -> String {
    let escaped = search
        .replace('\\', "\\\\")
        .replace('%', "\\%")
        .replace('_', "\\_");
    format!("%{}%", escaped)
}

/// Rows a listing returns: 0 → 200, at most 5000.
pub fn list_limit(limit: u32) -> i64 {
    if limit == 0 {
        200
    } else {
        i64::from(limit.min(5000))
    }
}

#[cfg(test)]
#[path = "store_sql_tests.rs"]
mod tests;
