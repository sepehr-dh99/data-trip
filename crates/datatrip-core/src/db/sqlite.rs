//! SQLite driver (sqlx). Values are typed, so cells are decoded by their runtime storage class.

use super::{
    first_keyword, float_value, hex_value, int_value, is_query_like, CatRow, CatalogExtras,
    Connected, DbConn, RowSink, StreamEnd, TextRows,
};
use crate::error::{AppError, AppResult};
use crate::model::{ColumnMeta, ConnectionConfig, DatabaseNode, SchemaNode};
use futures::StreamExt;
use serde_json::Value;
use sqlx::sqlite::{SqliteConnectOptions, SqliteRow};
use sqlx::{Column, Connection, Either, Executor, Row, SqliteConnection, TypeInfo, ValueRef};
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, OnceLock, Weak};

pub fn connect<'a>(
    cfg: &'a ConnectionConfig,
) -> futures::future::BoxFuture<'a, AppResult<Connected>> {
    connect_file(cfg, None)
}

/// Upper bound for a workspace database file (the web adapter lowers it to the remaining quota).
pub const HOSTED_MAX_BYTES: u64 = 128 * 1024 * 1024;
/// Upper bound for a hosted connection's temp database (held in memory).
const HOSTED_TEMP_BYTES: u64 = 64 * 1024 * 1024;
/// A hosted statement is interrupted after this long (the web adapter's operation timeout).
pub const HOSTED_STATEMENT_LIMIT: std::time::Duration = std::time::Duration::from_secs(60);

/// `max_bytes`: how large the database may grow (None: `HOSTED_MAX_BYTES`).
pub fn connect_hosted(
    cfg: &ConnectionConfig,
    max_bytes: Option<u64>,
) -> futures::future::BoxFuture<'_, AppResult<Connected>> {
    connect_file(
        cfg,
        Some(max_bytes.unwrap_or(HOSTED_MAX_BYTES).min(HOSTED_MAX_BYTES)),
    )
}

/// Hosted: caps the memory every SQLite connection of the process may allocate together
/// (`sqlite3_hard_heap_limit64`). Allocations beyond it fail with SQLITE_NOMEM. Call once at startup.
pub fn set_process_memory_limit(bytes: u64) {
    let limit = i64::try_from(bytes).unwrap_or(i64::MAX);
    // SAFETY: a process-wide setting; SQLite synchronizes it internally and initializes itself first.
    unsafe {
        libsqlite3_sys::sqlite3_hard_heap_limit64(limit);
    }
}

/// Writes a consistent snapshot to a path selected by the web adapter.
pub async fn snapshot(source: &std::path::Path, destination: &str) -> AppResult<()> {
    let options = SqliteConnectOptions::new().filename(source).read_only(true);
    let mut connection = SqliteConnection::connect_with(&options).await?;
    run_simple(
        &mut connection,
        "PRAGMA trusted_schema = OFF; PRAGMA temp_store = MEMORY;",
    )
    .await?;
    sqlx::query("VACUUM INTO ?")
        .bind(destination)
        .execute(&mut connection)
        .await?;
    connection.close().await?;
    Ok(())
}

fn connect_file(
    cfg: &ConnectionConfig,
    hosted_max_bytes: Option<u64>,
) -> futures::future::BoxFuture<'_, AppResult<Connected>> {
    Box::pin(async move {
        let hosted = hosted_max_bytes.is_some();
        let path = match cfg.file_path.as_deref() {
            Some(p) if !p.trim().is_empty() => p.trim().to_string(),
            _ => {
                return Err(AppError::new(
                    "SQLite connections need a database file path",
                ))
            }
        };
        if !std::path::Path::new(&path).exists() {
            if hosted {
                // Never reveal server paths to hosted users.
                return Err(AppError::new("SQLite database file not found"));
            }
            return Err(AppError::new(format!(
                "SQLite database file not found: {}",
                path
            )));
        }
        let opts = SqliteConnectOptions::new()
            .filename(&path)
            .create_if_missing(false);
        let mut conn = SqliteConnection::connect_with(&opts).await?;
        if let Some(max_bytes) = hosted_max_bytes {
            isolate(&mut conn, cfg.read_only, max_bytes).await?;
        }
        if cfg.read_only && !hosted {
            run_simple(&mut conn, "PRAGMA query_only = ON").await?;
        }
        let server_version = scalar(&mut conn, "select sqlite_version()")
            .await?
            .unwrap_or_default();
        Ok(Connected {
            conn: DbConn::Sqlite(conn),
            server_version,
            default_schema: Some("main".to_string()),
            database: Some("main".to_string()),
            backend_id: None,
            tunnel: None,
        })
    })
}

async fn page_size(conn: &mut SqliteConnection, pragma: &str) -> AppResult<u64> {
    scalar(conn, pragma)
        .await?
        .and_then(|size| size.parse::<u64>().ok())
        .filter(|size| *size > 0)
        .ok_or_else(|| AppError::new("Could not determine workspace SQLite page size"))
}

/// Hosted limits for one connection: the database may grow to `max_bytes`, the in-memory temp
/// database to `HOSTED_TEMP_BYTES`; no ATTACH; each statement stops after `HOSTED_STATEMENT_LIMIT`
/// or when `Interrupter::interrupt` is called.
///
/// The raw handle is only accessed while sqlx has stopped its worker. The authorizer has static code
/// and either a null pointer or a marker; it never dereferences user data. The progress and trace
/// callbacks only read the `StatementGuard` that SQLite owns until the connection closes.
pub async fn isolate(
    conn: &mut SqliteConnection,
    read_only: bool,
    max_bytes: u64,
) -> AppResult<()> {
    use libsqlite3_sys::*;
    run_simple(
        conn,
        "PRAGMA trusted_schema = OFF; PRAGMA temp_store = MEMORY;",
    )
    .await?;
    let main_page = page_size(conn, "PRAGMA page_size").await?;
    let temp_page = page_size(conn, "PRAGMA temp.page_size").await?;
    run_simple(
        conn,
        &format!(
            "PRAGMA max_page_count = {}; PRAGMA temp.max_page_count = {}",
            (max_bytes / main_page).max(1),
            (HOSTED_TEMP_BYTES / temp_page).max(1)
        ),
    )
    .await?;
    if read_only {
        run_simple(conn, "PRAGMA query_only = ON").await?;
    }
    let mut handle = conn.lock_handle().await?;
    let raw = handle.as_raw_handle().as_ptr();
    let marker = if read_only {
        std::ptr::NonNull::<std::ffi::c_void>::dangling().as_ptr()
    } else {
        std::ptr::null_mut()
    };
    let guard = Arc::new(StatementGuard::new(raw as usize, HOSTED_STATEMENT_LIMIT));
    register_guard(&guard);
    let context = Arc::into_raw(guard).cast_mut().cast::<std::ffi::c_void>();
    // SAFETY: `raw` is the open connection, exclusively locked from sqlx's worker. The function
    // registration takes ownership of `context` (one strong count): SQLite passes it to
    // `release_guard` when the connection closes, or immediately if the registration fails. The
    // progress and trace callbacks are only registered once SQLite owns `context`, and SQLite never
    // invokes them after closing the connection.
    let rc = unsafe {
        sqlite3_limit(raw, SQLITE_LIMIT_LENGTH, 16 * 1024 * 1024);
        sqlite3_limit(raw, SQLITE_LIMIT_ATTACHED, 0);
        let owned = sqlite3_create_function_v2(
            raw,
            GUARD_FUNCTION.as_ptr().cast::<std::ffi::c_char>(),
            0,
            SQLITE_UTF8 | SQLITE_DIRECTONLY,
            context,
            Some(guard_function),
            None,
            None,
            Some(release_guard),
        );
        if owned == SQLITE_OK {
            sqlite3_progress_handler(raw, PROGRESS_STEPS, Some(progress), context);
            sqlite3_trace_v2(raw, TRACE_STMT, Some(trace_statement), context);
            sqlite3_set_authorizer(raw, Some(authorize), marker)
        } else {
            owned
        }
    };
    if rc != SQLITE_OK {
        return Err(AppError::new(
            "Could not authorize workspace SQLite connection",
        ));
    }
    Ok(())
}

/// Name of the no-op SQL function whose destructor frees the connection's `StatementGuard`.
const GUARD_FUNCTION: &[u8] = b"datatrip_statement_guard\0";
/// SQLite virtual machine steps between progress callbacks.
const PROGRESS_STEPS: std::ffi::c_int = 10_000;
/// `SQLITE_TRACE_STMT` (sqlite3.h): a prepared statement starts running.
const TRACE_STMT: std::ffi::c_uint = 0x01;

/// Per-connection statement deadline and cancel flag, read by the progress callback.
///
/// A statement's run starts when SQLite reports it (`TRACE_STMT`) or, for work SQLite does without
/// that report (such as preparing the next statement), at the first progress callback after the
/// connection was idle: progress callbacks arrive continuously while SQLite executes.
struct StatementGuard {
    /// Raw connection handle (registry key only; never dereferenced).
    connection: usize,
    limit_ms: u64,
    /// Milliseconds since `clock_ms`'s origin.
    run_start_ms: AtomicU64,
    last_tick_ms: AtomicU64,
    cancelled: AtomicBool,
}

/// Longer than this between progress callbacks means the connection was idle in between.
const IDLE_GAP_MS: u64 = 2_000;

fn clock_ms() -> u64 {
    static ORIGIN: OnceLock<std::time::Instant> = OnceLock::new();
    let elapsed = ORIGIN.get_or_init(std::time::Instant::now).elapsed();
    u64::try_from(elapsed.as_millis()).unwrap_or(u64::MAX)
}

impl StatementGuard {
    fn new(connection: usize, limit: std::time::Duration) -> Self {
        let now = clock_ms();
        StatementGuard {
            connection,
            limit_ms: u64::try_from(limit.as_millis()).unwrap_or(u64::MAX),
            run_start_ms: AtomicU64::new(now),
            last_tick_ms: AtomicU64::new(now),
            cancelled: AtomicBool::new(false),
        }
    }

    /// A new top-level statement starts running.
    fn start(&self, now_ms: u64) {
        self.cancelled.store(false, Ordering::SeqCst);
        self.run_start_ms.store(now_ms, Ordering::SeqCst);
        self.last_tick_ms.store(now_ms, Ordering::SeqCst);
    }

    /// Progress callback: true interrupts the running statement.
    fn should_stop(&self, now_ms: u64) -> bool {
        let last = self.last_tick_ms.swap(now_ms, Ordering::SeqCst);
        if now_ms.saturating_sub(last) > IDLE_GAP_MS {
            self.run_start_ms.store(now_ms, Ordering::SeqCst);
        }
        self.cancelled.load(Ordering::SeqCst)
            || now_ms.saturating_sub(self.run_start_ms.load(Ordering::SeqCst)) > self.limit_ms
    }
}

type GuardRegistry = Mutex<HashMap<usize, Weak<StatementGuard>>>;

fn guards() -> &'static GuardRegistry {
    static GUARDS: OnceLock<GuardRegistry> = OnceLock::new();
    GUARDS.get_or_init(Default::default)
}

fn register_guard(guard: &Arc<StatementGuard>) {
    let mut map = guards().lock().unwrap_or_else(|e| e.into_inner());
    map.retain(|_, weak| weak.strong_count() > 0);
    map.insert(guard.connection, Arc::downgrade(guard));
}

/// Stops the running statement of a hosted SQLite connection (Cancel, timeouts, session close).
#[derive(Clone)]
pub struct Interrupter(Arc<StatementGuard>);

impl Interrupter {
    pub fn interrupt(&self) {
        self.0.cancelled.store(true, Ordering::SeqCst);
    }
}

/// The interrupter of a connection configured by `isolate` (None otherwise).
pub async fn interrupter(conn: &mut SqliteConnection) -> Option<Interrupter> {
    let mut handle = conn.lock_handle().await.ok()?;
    let raw = handle.as_raw_handle().as_ptr() as usize;
    let map = guards().lock().unwrap_or_else(|e| e.into_inner());
    map.get(&raw).and_then(Weak::upgrade).map(Interrupter)
}

unsafe extern "C" fn guard_function(
    context: *mut libsqlite3_sys::sqlite3_context,
    _argc: std::ffi::c_int,
    _argv: *mut *mut libsqlite3_sys::sqlite3_value,
) {
    libsqlite3_sys::sqlite3_result_null(context);
}

unsafe extern "C" fn release_guard(context: *mut std::ffi::c_void) {
    if context.is_null() {
        return;
    }
    // Reclaims the strong count handed to SQLite in `isolate`.
    let guard = Arc::from_raw(context.cast_const().cast::<StatementGuard>());
    let mut map = guards().lock().unwrap_or_else(|e| e.into_inner());
    if map
        .get(&guard.connection)
        .is_some_and(|weak| std::ptr::eq(weak.as_ptr(), Arc::as_ptr(&guard)))
    {
        map.remove(&guard.connection);
    }
}

unsafe extern "C" fn progress(context: *mut std::ffi::c_void) -> std::ffi::c_int {
    // `context` stays valid until `release_guard`, which SQLite calls only after the last callback.
    let guard = &*context.cast_const().cast::<StatementGuard>();
    std::ffi::c_int::from(guard.should_stop(clock_ms()))
}

unsafe extern "C" fn trace_statement(
    mask: std::ffi::c_uint,
    context: *mut std::ffi::c_void,
    _statement: *mut std::ffi::c_void,
    sql: *mut std::ffi::c_void,
) -> std::ffi::c_int {
    if mask != TRACE_STMT || context.is_null() {
        return 0;
    }
    // Trigger programs report "-- TRIGGER <name>"; they belong to the running statement.
    let trigger = !sql.is_null()
        && std::ffi::CStr::from_ptr(sql.cast_const().cast::<std::ffi::c_char>())
            .to_bytes()
            .starts_with(b"-- TRIGGER ");
    if !trigger {
        (*context.cast_const().cast::<StatementGuard>()).start(clock_ms());
    }
    0
}

unsafe extern "C" fn authorize(
    marker: *mut std::ffi::c_void,
    action: std::ffi::c_int,
    first: *const std::ffi::c_char,
    second: *const std::ffi::c_char,
    _database: *const std::ffi::c_char,
    _trigger: *const std::ffi::c_char,
) -> std::ffi::c_int {
    use libsqlite3_sys::*;
    // SQLite guarantees null or NUL-terminated strings for the callback lifetime.
    let arg = |ptr: *const std::ffi::c_char| {
        (!ptr.is_null()).then(|| unsafe { std::ffi::CStr::from_ptr(ptr).to_bytes() })
    };
    let allowed = match action {
        SQLITE_ATTACH | SQLITE_DETACH | SQLITE_CREATE_VTABLE | SQLITE_DROP_VTABLE => false,
        SQLITE_FUNCTION => !arg(second).is_some_and(|func| {
            func.eq_ignore_ascii_case(b"load_extension")
                || func.eq_ignore_ascii_case(b"readfile")
                || func.eq_ignore_ascii_case(b"writefile")
        }),
        SQLITE_PRAGMA => arg(first).is_some_and(|pragma| {
            [
                b"table_info".as_slice(),
                b"table_xinfo",
                b"index_list",
                b"index_info",
                b"index_xinfo",
                b"foreign_key_list",
                b"integrity_check",
                b"quick_check",
                b"foreign_key_check",
                b"database_list",
                b"schema_version",
                b"table_list",
            ]
            .iter()
            .any(|name| {
                pragma.eq_ignore_ascii_case(name)
                    && (!pragma.eq_ignore_ascii_case(b"schema_version") || second.is_null())
            }) || (marker.is_null() && pragma.eq_ignore_ascii_case(b"foreign_keys"))
        }),
        _ => true,
    };
    if allowed {
        SQLITE_OK
    } else {
        SQLITE_DENY
    }
}

pub fn close(conn: SqliteConnection) -> futures::future::BoxFuture<'static, ()> {
    Box::pin(async move {
        let _ = conn.close().await;
    })
}

pub fn run_simple<'a>(
    conn: &'a mut SqliteConnection,
    sql: &'a str,
) -> futures::future::BoxFuture<'a, AppResult<()>> {
    Box::pin(async move {
        // Drain via fetch_many: RawSql::execute trips rustc's higher-ranked Send check.
        let mut s = sqlx::raw_sql(sql).fetch_many(&mut *conn);
        while let Some(item) = s.next().await {
            item?;
        }
        Ok(())
    })
}

fn scalar<'a>(
    conn: &'a mut SqliteConnection,
    sql: &'a str,
) -> futures::future::BoxFuture<'a, AppResult<Option<String>>> {
    Box::pin(async move {
        let mut sink = TextRows::new();
        stream(conn, sql, &mut sink).await?;
        Ok(sink
            .rows
            .into_iter()
            .next()
            .and_then(|r| r.into_iter().next())
            .flatten())
    })
}

/// Decodes every cell by its runtime storage class. Returns (runtime type names, values).
fn cells_of(row: &SqliteRow) -> (Vec<String>, Vec<Value>) {
    let n = row.columns().len();
    let mut types: Vec<String> = Vec::with_capacity(n);
    let mut vals: Vec<Value> = Vec::with_capacity(n);
    for i in 0..n {
        let (is_null, rt) = match row.try_get_raw(i) {
            Ok(raw) => (raw.is_null(), raw.type_info().name().to_uppercase()),
            Err(_) => (true, "NULL".to_string()),
        };
        if is_null {
            types.push("NULL".to_string());
            vals.push(Value::Null);
            continue;
        }
        let v = if rt.contains("INT") {
            match row.try_get_unchecked::<i64, _>(i) {
                Ok(x) => int_value(x),
                Err(_) => Value::String(format!("<{}>", rt)),
            }
        } else if rt.contains("REAL") || rt.contains("FLOAT") || rt.contains("DOUBLE") {
            match row.try_get_unchecked::<f64, _>(i) {
                Ok(x) => float_value(x),
                Err(_) => Value::String(format!("<{}>", rt)),
            }
        } else if rt.contains("BLOB") {
            match row.try_get_unchecked::<Vec<u8>, _>(i) {
                Ok(b) => hex_value(&b),
                Err(_) => Value::String(format!("<{}>", rt)),
            }
        } else {
            match row.try_get_unchecked::<String, _>(i) {
                Ok(s) => Value::String(s),
                Err(_) => match row.try_get_unchecked::<Vec<u8>, _>(i) {
                    Ok(b) => hex_value(&b),
                    Err(_) => Value::String(format!("<{}>", rt)),
                },
            }
        };
        types.push(rt);
        vals.push(v);
    }
    (types, vals)
}

fn columns_of(row: &SqliteRow, runtime: &[String]) -> Vec<ColumnMeta> {
    row.columns()
        .iter()
        .enumerate()
        .map(|(i, c)| {
            let declared = c.type_info().name().to_string();
            let type_name = if declared.eq_ignore_ascii_case("NULL") || declared.is_empty() {
                runtime.get(i).cloned().unwrap_or(declared)
            } else {
                declared
            };
            ColumnMeta {
                name: c.name().to_string(),
                type_name,
            }
        })
        .collect()
}

pub fn stream<'a>(
    conn: &'a mut SqliteConnection,
    sql: &'a str,
    sink: &'a mut dyn RowSink,
) -> futures::future::BoxFuture<'a, AppResult<StreamEnd>> {
    // Boxed with an explicit Send bound: works around rustc's "Executor is not general
    // enough" higher-ranked lifetime error when this future is spawned.
    Box::pin(async move {
        let kw = first_keyword(sql);
        let mut affected: u64 = 0;
        let mut sent_cols = false;
        let mut got_rows = false;
        let mut set_done = false;
        let mut stopped = false;
        {
            let mut s = sqlx::raw_sql(sql).fetch_many(&mut *conn);
            while let Some(item) = s.next().await {
                match item? {
                    Either::Left(res) => {
                        affected += res.rows_affected();
                        if got_rows {
                            set_done = true;
                        }
                    }
                    Either::Right(row) => {
                        if set_done {
                            continue;
                        }
                        let (types, vals) = cells_of(&row);
                        if !sent_cols {
                            sink.columns(&columns_of(&row, &types))?;
                            sent_cols = true;
                        }
                        got_rows = true;
                        if !sink.row(vals)? {
                            stopped = true;
                            break;
                        }
                    }
                }
            }
        }

        // A SELECT with zero rows yields no row items; recover column headers by describing it.
        if !sent_cols && !stopped && is_query_like(&kw) {
            // VERIFY: sqlx 0.8 `Executor::describe` and `Describe::columns()`.
            if let Ok(d) = (&mut *conn).describe(sql).await {
                let cols: Vec<ColumnMeta> = d
                    .columns()
                    .iter()
                    .map(|c| ColumnMeta {
                        name: c.name().to_string(),
                        type_name: c.type_info().name().to_string(),
                    })
                    .collect();
                if !cols.is_empty() {
                    sink.columns(&cols)?;
                    sent_cols = true;
                }
            }
        }

        // sqlite3_changes() is stale after a SELECT, so only trust it for DML.
        let rows_affected = if sent_cols {
            None
        } else if matches!(kw.as_str(), "INSERT" | "UPDATE" | "DELETE" | "REPLACE") {
            Some(affected)
        } else if is_query_like(&kw) {
            None
        } else {
            Some(0)
        };
        Ok(StreamEnd {
            rows_affected,
            stopped_early: stopped,
        })
    })
}

pub fn exec_params<'a>(
    conn: &'a mut SqliteConnection,
    sql: &'a str,
    params: &'a [Value],
) -> futures::future::BoxFuture<'a, AppResult<u64>> {
    Box::pin(async move {
        let mut q = sqlx::query::<sqlx::Sqlite>(sql);
        for p in params {
            q = match p {
                Value::Null => q.bind(Option::<String>::None),
                Value::Bool(b) => q.bind(*b),
                Value::Number(n) => {
                    if let Some(i) = n.as_i64() {
                        q.bind(i)
                    } else if let Some(f) = n.as_f64() {
                        q.bind(f)
                    } else {
                        q.bind(n.to_string())
                    }
                }
                Value::String(s) => q.bind(s.clone()),
                other => q.bind(other.to_string()),
            };
        }
        let res = q.execute(&mut *conn).await?;
        Ok(res.rows_affected())
    })
}

pub fn introspect<'a>(
    conn: &'a mut SqliteConnection,
) -> futures::future::BoxFuture<'a, AppResult<Vec<SchemaNode>>> {
    Box::pin(async move {
        // One query: every table/view joined with its PRAGMA table_info rows.
        let sql = "SELECT m.name, m.type, p.name, p.type, p.\"notnull\", p.dflt_value, p.pk \
                   FROM sqlite_master m, pragma_table_info(m.name) p \
                   WHERE m.type IN ('table', 'view') AND m.name NOT LIKE 'sqlite\\_%' ESCAPE '\\' \
                   ORDER BY m.name, p.cid";
        let mut sink = TextRows::new();
        stream(conn, sql, &mut sink).await?;

        let mut col_rows: Vec<Vec<Option<String>>> = Vec::new();
        // (table, pk position, column)
        let mut pk_entries: Vec<(String, i64, String)> = Vec::new();
        for r in &sink.rows {
            let get = |i: usize| -> Option<String> { r.get(i).cloned().flatten() };
            let table = get(0).unwrap_or_default();
            let kind = if get(1).as_deref() == Some("view") {
                "view"
            } else {
                "table"
            };
            let col = get(2).unwrap_or_default();
            let notnull = get(4).unwrap_or_default();
            let pk = get(6)
                .and_then(|s| s.trim().parse::<i64>().ok())
                .unwrap_or(0);
            if pk > 0 {
                pk_entries.push((table.clone(), pk, col.clone()));
            }
            col_rows.push(vec![
                Some("main".to_string()),
                Some(table),
                Some(kind.to_string()),
                Some(col),
                Some(get(3).unwrap_or_default()),
                Some(if notnull == "1" { "0" } else { "1" }.to_string()),
                get(5),
                None,
            ]);
        }
        pk_entries.sort_by(|a, b| a.0.cmp(&b.0).then(a.1.cmp(&b.1)));
        let pk_rows: Vec<Vec<Option<String>>> = pk_entries
            .into_iter()
            .map(|(t, _, c)| vec![Some("main".to_string()), Some(t), Some(c)])
            .collect();

        let idx_sql = "SELECT m.name, il.name, CAST(il.\"unique\" AS TEXT), \
                              CASE WHEN il.origin = 'pk' THEN '1' ELSE '0' END, ii.name \
                       FROM sqlite_master m, pragma_index_list(m.name) il, pragma_index_info(il.name) ii \
                       WHERE m.type = 'table' AND m.name NOT LIKE 'sqlite\\_%' ESCAPE '\\' \
                       ORDER BY m.name, il.name, ii.seqno";
        let fk_sql = "SELECT m.name, fk.id, fk.\"from\", fk.\"table\", fk.\"to\" \
                      FROM sqlite_master m, pragma_foreign_key_list(m.name) fk \
                      WHERE m.type = 'table' AND m.name NOT LIKE 'sqlite\\_%' ESCAPE '\\' \
                      ORDER BY m.name, fk.id, fk.seq";
        // Reshape into the shared row formats.
        let mut indexes: Vec<CatRow> = Vec::new();
        let mut idx = TextRows::new();
        if stream(conn, idx_sql, &mut idx).await.is_ok() {
            for r in idx.rows {
                let g = |i: usize| -> Option<String> { r.get(i).cloned().flatten() };
                let unique = if g(2).as_deref() == Some("1") {
                    "1"
                } else {
                    "0"
                };
                indexes.push(vec![
                    Some("main".to_string()),
                    g(0),
                    g(1),
                    Some(unique.to_string()),
                    g(3),
                    g(4),
                ]);
            }
        }
        let mut fks: Vec<CatRow> = Vec::new();
        let mut fk = TextRows::new();
        if stream(conn, fk_sql, &mut fk).await.is_ok() {
            for r in fk.rows {
                let g = |i: usize| -> Option<String> { r.get(i).cloned().flatten() };
                let table = g(0).unwrap_or_default();
                let name = format!("{}_fk_{}", table, g(1).unwrap_or_default());
                fks.push(vec![
                    Some("main".to_string()),
                    Some(table),
                    Some(name),
                    g(2),
                    Some("main".to_string()),
                    g(3),
                    g(4),
                ]);
            }
        }
        let extras = CatalogExtras {
            schemas: vec!["main".to_string()],
            indexes,
            fks,
            ..Default::default()
        };
        Ok(super::assemble(&col_rows, &pk_rows, &extras))
    })
}

pub fn list_databases<'a>(
    conn: &'a mut SqliteConnection,
) -> futures::future::BoxFuture<'a, AppResult<Vec<DatabaseNode>>> {
    Box::pin(async move {
        let mut out = vec![DatabaseNode {
            name: "main".to_string(),
            is_current: true,
            is_system: false,
            size_bytes: None,
            comment: None,
        }];
        // Attached databases (best effort); "main" and "temp" are skipped.
        let mut sink = TextRows::new();
        if stream(conn, "PRAGMA database_list", &mut sink)
            .await
            .is_ok()
        {
            for r in &sink.rows {
                if let Some(name) = r.get(1).cloned().flatten() {
                    if name != "main" && name != "temp" {
                        out.push(DatabaseNode {
                            name,
                            is_current: false,
                            is_system: false,
                            size_bytes: None,
                            comment: None,
                        });
                    }
                }
            }
        }
        Ok(out)
    })
}

#[cfg(test)]
mod hosted_guard_tests {
    use super::StatementGuard;
    use std::time::Duration;

    #[test]
    fn statements_stop_after_the_limit_or_on_cancel() {
        let guard = std::sync::Arc::new(StatementGuard::new(1, Duration::from_secs(60)));
        guard.start(1_000);
        assert!(!guard.should_stop(1_500));
        // Continuous progress for longer than the limit interrupts the statement.
        let mut now = 1_500;
        while now < 61_500 {
            now += 500;
            if guard.should_stop(now) {
                break;
            }
        }
        assert!(now > 61_000 && now <= 61_500, "{now}");
        // A new statement gets its own budget.
        guard.start(70_000);
        assert!(!guard.should_stop(70_100));
        super::Interrupter(guard.clone()).interrupt();
        assert!(guard.should_stop(70_200));
        guard.start(80_000);
        assert!(!guard.should_stop(80_100));
    }

    #[test]
    fn idle_connections_start_a_new_run() {
        let guard = StatementGuard::new(1, Duration::from_secs(60));
        guard.start(0);
        assert!(!guard.should_stop(10));
        // Idle for ten minutes, then work without a statement report (e.g. a prepare).
        assert!(!guard.should_stop(600_000));
        assert!(!guard.should_stop(600_500));
    }
}
