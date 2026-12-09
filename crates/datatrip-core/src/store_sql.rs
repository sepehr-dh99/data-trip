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

// ----- v0.24 (board AC): normalized-query fingerprints -----
//
// `history.db` files of earlier versions have no `fingerprint` column. Opening adds it (`ADD COLUMN` keeps every
// row), then fills it for the rows that have none, in one transaction, and records [`FINGERPRINT_VERSION`] in
// `PRAGMA user_version` so a later change of the normalization re-fingerprints old rows. Nothing is deleted.

/// Version of `query_fingerprint::fingerprint` the stored fingerprints were made with.
pub const FINGERPRINT_VERSION: i64 = 1;
pub const USER_VERSION: &str = "PRAGMA user_version";
/// `PRAGMA user_version = n` (pragmas take no bound values; `n` is a number by type).
pub fn set_user_version(n: i64) -> String {
    format!("PRAGMA user_version = {}", n)
}
/// 1 when the history table already has the column.
pub const HAS_FINGERPRINT: &str =
    "SELECT COUNT(*) AS n FROM pragma_table_info('history') WHERE name = 'fingerprint'";
pub const ADD_FINGERPRINT: &str = "ALTER TABLE history ADD COLUMN fingerprint TEXT NULL";
pub const CREATE_FINGERPRINT_INDEX: &str =
    "CREATE INDEX IF NOT EXISTS idx_history_fp ON history (connection_id, fingerprint, id)";
/// Before re-fingerprinting with a newer version.
pub const CLEAR_FINGERPRINTS: &str = "UPDATE history SET fingerprint = NULL";
/// Rows still without a fingerprint (batch size bound).
pub const MISSING_FINGERPRINTS: &str =
    "SELECT id, \"sql\" FROM history WHERE fingerprint IS NULL ORDER BY id LIMIT ?";
pub const SET_FINGERPRINT: &str = "UPDATE history SET fingerprint = ? WHERE id = ?";
/// New rows carry their fingerprint.
pub const INSERT_WITH_FINGERPRINT: &str =
    "INSERT INTO history (connection_id, \"sql\", executed_at, elapsed_ms, \"rows\", ok, error, fingerprint) \
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)";

const COLUMNS: &str =
    "id, connection_id, \"sql\", executed_at, elapsed_ms, \"rows\", ok, error, fingerprint";

/// Runs of one normalized query, newest first; binds, in order: the connection id (when `by_connection`), the
/// fingerprint and the limit.
pub fn runs_sql(by_connection: bool) -> String {
    let mut sql = format!("SELECT {} FROM history WHERE fingerprint = ?", COLUMNS);
    if by_connection {
        sql.push_str(" AND connection_id = ?");
    }
    sql.push_str(" ORDER BY id DESC LIMIT ?");
    sql
}

/// Runs that took at least a number of milliseconds (History › Slow only, My slow queries), newest first;
/// binds, in order: the minimum elapsed ms, the connection id (when `by_connection`), the LIKE pattern (when
/// `search`) and the limit.
pub fn slow_sql(by_connection: bool, search: bool) -> String {
    let mut sql = format!("SELECT {} FROM history WHERE elapsed_ms >= ?", COLUMNS);
    if by_connection {
        sql.push_str(" AND connection_id = ?");
    }
    if search {
        sql.push_str(" AND \"sql\" LIKE ? ESCAPE '\\'");
    }
    sql.push_str(" ORDER BY id DESC LIMIT ?");
    sql
}

/// The history listing; binds, in order: the connection id (when `by_connection`), the LIKE pattern
/// (when `search`, see [`like_pattern`]) and the limit.
pub fn list_sql(by_connection: bool, search: bool) -> String {
    let mut sql = String::from(
        "SELECT id, connection_id, \"sql\", executed_at, elapsed_ms, \"rows\", ok, error, fingerprint \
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
