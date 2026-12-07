//! MySQL / MariaDB driver (sqlx, text protocol for ad-hoc SQL).

use super::{
    catalog, first_keyword, hex_value, is_query_like, make_group, text_to_value, CatRow,
    CatalogExtras, Connected, DbConn, RowSink, StreamEnd, TextRows,
};
use crate::error::AppResult;
use crate::model::{
    ColumnMeta, ConnectionConfig, DatabaseNode, Driver, ObjectGroup, ObjectItem, SchemaNode,
};
use futures::StreamExt;
use serde_json::Value;
use sqlx::mysql::{MySqlConnectOptions, MySqlRow, MySqlSslMode};
use sqlx::{Column, Connection, Either, Executor, MySqlConnection, Row, TypeInfo};

fn options(cfg: &ConnectionConfig, password: Option<&str>) -> MySqlConnectOptions {
    let host = cfg
        .host
        .as_deref()
        .filter(|h| !h.trim().is_empty())
        .unwrap_or("localhost");
    let mut o = MySqlConnectOptions::new()
        .host(host)
        .port(cfg.port.unwrap_or(3306));
    if let Some(u) = cfg.username.as_deref().filter(|u| !u.is_empty()) {
        o = o.username(u);
    }
    if let Some(p) = password.filter(|p| !p.is_empty()) {
        o = o.password(p);
    }
    if let Some(db) = cfg.database.as_deref().filter(|d| !d.is_empty()) {
        o = o.database(db);
    }
    let mode = match cfg.ssl_mode.as_deref() {
        Some("disable") => MySqlSslMode::Disabled,
        Some("require") => MySqlSslMode::Required,
        Some("verify-ca") => MySqlSslMode::VerifyCa,
        Some("verify-full") | Some("verify-identity") => MySqlSslMode::VerifyIdentity,
        _ => MySqlSslMode::Preferred,
    };
    o = o.ssl_mode(mode);
    // VERIFY: sqlx 0.8 MySqlConnectOptions::{ssl_ca, ssl_client_cert, ssl_client_key} take impl AsRef<Path>.
    if let Some(p) = path_opt(&cfg.ssl_ca_path) {
        o = o.ssl_ca(p);
    }
    if let Some(p) = path_opt(&cfg.ssl_cert_path) {
        o = o.ssl_client_cert(p);
    }
    if let Some(p) = path_opt(&cfg.ssl_key_path) {
        o = o.ssl_client_key(p);
    }
    o
}

/// Non-empty path with a leading `~` expanded.
fn path_opt(p: &Option<String>) -> Option<String> {
    p.as_deref()
        .map(str::trim)
        .filter(|p| !p.is_empty())
        .map(crate::vault::expand_tilde)
}

pub fn connect<'a>(
    cfg: &'a ConnectionConfig,
    password: Option<&'a str>,
) -> futures::future::BoxFuture<'a, AppResult<Connected>> {
    Box::pin(async move {
        let opts = options(cfg, password);
        let mut conn = MySqlConnection::connect_with(&opts).await?;
        if cfg.read_only {
            run_simple(&mut conn, catalog::MYSQL_READ_ONLY_SESSION).await?;
        }
        let server_version = scalar(&mut conn, catalog::MYSQL_VERSION)
            .await?
            .unwrap_or_default();
        let default_schema = scalar(&mut conn, catalog::MYSQL_DATABASE).await?;
        let backend_id = scalar(&mut conn, catalog::MYSQL_CONNECTION_ID)
            .await?
            .and_then(|s| s.trim().parse::<i64>().ok());
        Ok(Connected {
            conn: DbConn::Mysql(conn),
            server_version,
            database: default_schema.clone(),
            default_schema,
            backend_id,
            tunnel: None,
        })
    })
}

pub fn close(conn: MySqlConnection) -> futures::future::BoxFuture<'static, ()> {
    Box::pin(async move {
        let _ = conn.close().await;
    })
}

pub fn cancel<'a>(
    cfg: &'a ConnectionConfig,
    password: Option<&'a str>,
    backend_id: i64,
) -> futures::future::BoxFuture<'a, AppResult<()>> {
    Box::pin(async move {
        let opts = options(cfg, password);
        let mut conn = MySqlConnection::connect_with(&opts).await?;
        let sql = super::sqlgen::mysql_kill_query_sql(backend_id);
        let res = run_simple(&mut conn, &sql).await;
        let _ = conn.close().await;
        res
    })
}

pub fn run_simple<'a>(
    conn: &'a mut MySqlConnection,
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
    conn: &'a mut MySqlConnection,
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

fn is_binary_type(type_name: &str) -> bool {
    let u = type_name.to_uppercase();
    u.contains("BLOB") || u.contains("BINARY") || u == "BIT" || u == "GEOMETRY"
}

/// MySQL sets the column's BINARY flag for text columns with a `_bin` collation too (e.g. `utf8mb4_bin`), and
/// sqlx reports those as VARBINARY / BLOB without exposing the character set. So a BINARY/BLOB-named value is
/// shown as text when its bytes are valid UTF-8 with no control characters other than tab / CR / LF; anything
/// else (real binary data) stays hex. BIT and GEOMETRY are always hex. Editing is unaffected: the same bytes go
/// back either way.
fn binary_as_text(type_name: &str, bytes: &[u8]) -> Option<String> {
    let u = type_name.to_uppercase();
    if !(u.contains("BLOB") || u.contains("BINARY")) {
        return None;
    }
    let text = std::str::from_utf8(bytes).ok()?;
    if text
        .chars()
        .any(|c| c.is_control() && !matches!(c, '\t' | '\r' | '\n'))
    {
        return None;
    }
    Some(text.to_string())
}

fn columns_of(row: &MySqlRow) -> Vec<ColumnMeta> {
    row.columns()
        .iter()
        .map(|c| ColumnMeta {
            name: c.name().to_string(),
            type_name: c.type_info().name().to_string(),
        })
        .collect()
}

fn cells_of(row: &MySqlRow) -> Vec<Value> {
    let mut out: Vec<Value> = Vec::with_capacity(row.columns().len());
    for (i, col) in row.columns().iter().enumerate() {
        let tn = col.type_info().name().to_string();
        if is_binary_type(&tn) {
            match row.try_get_unchecked::<Option<Vec<u8>>, _>(i) {
                Ok(Some(bytes)) => match binary_as_text(&tn, &bytes) {
                    Some(text) => out.push(Value::String(text)),
                    None => out.push(hex_value(&bytes)),
                },
                Ok(None) => out.push(Value::Null),
                Err(_) => out.push(Value::String(format!("<{}>", tn))),
            }
            continue;
        }
        match row.try_get_unchecked::<Option<String>, _>(i) {
            Ok(text) => out.push(text_to_value(Driver::Mysql, &tn, text)),
            Err(_) => match row.try_get_unchecked::<Option<Vec<u8>>, _>(i) {
                Ok(Some(bytes)) => out.push(hex_value(&bytes)),
                Ok(None) => out.push(Value::Null),
                Err(_) => out.push(Value::String(format!("<{}>", tn))),
            },
        }
    }
    out
}

pub fn stream<'a>(
    conn: &'a mut MySqlConnection,
    sql: &'a str,
    sink: &'a mut dyn RowSink,
) -> futures::future::BoxFuture<'a, AppResult<StreamEnd>> {
    // Boxed with an explicit Send bound: works around rustc's "Executor is not general
    // enough" higher-ranked lifetime error when this future is spawned.
    Box::pin(async move {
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
                        if !sent_cols {
                            sink.columns(&columns_of(&row))?;
                            sent_cols = true;
                        }
                        got_rows = true;
                        if !sink.row(cells_of(&row))? {
                            stopped = true;
                            break;
                        }
                    }
                }
            }
        }

        // A SELECT with zero rows yields no row items; recover column headers by describing it.
        if !sent_cols && !stopped && is_query_like(&first_keyword(sql)) {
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

        Ok(StreamEnd {
            rows_affected: if sent_cols { None } else { Some(affected) },
            stopped_early: stopped,
        })
    })
}

pub fn exec_params<'a>(
    conn: &'a mut MySqlConnection,
    sql: &'a str,
    params: &'a [Value],
) -> futures::future::BoxFuture<'a, AppResult<u64>> {
    Box::pin(async move {
        let mut q = sqlx::query::<sqlx::MySql>(sql);
        for p in params {
            q = match p {
                Value::Null => q.bind(Option::<String>::None),
                Value::Bool(b) => q.bind(*b),
                Value::Number(n) => {
                    if let Some(i) = n.as_i64() {
                        q.bind(i)
                    } else if let Some(u) = n.as_u64() {
                        q.bind(u)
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

fn rows_of<'a>(
    conn: &'a mut MySqlConnection,
    sql: &'a str,
) -> futures::future::BoxFuture<'a, AppResult<Vec<CatRow>>> {
    Box::pin(async move {
        let mut sink = TextRows::new();
        stream(conn, sql, &mut sink).await?;
        Ok(sink.rows)
    })
}

pub fn introspect<'a>(
    conn: &'a mut MySqlConnection,
) -> futures::future::BoxFuture<'a, AppResult<Vec<SchemaNode>>> {
    Box::pin(async move {
        let current = scalar(conn, catalog::MYSQL_DATABASE).await?;
        let has_db = current.is_some();
        // Everything is cast to CHAR: some MySQL 8 information_schema columns are reported as binary.
        let cols_sql = catalog::mysql_columns(has_db);
        let pk_sql = catalog::mysql_primary_keys(has_db);
        let idx_sql = catalog::mysql_indexes(has_db);
        let fk_sql = catalog::mysql_foreign_keys(has_db);
        let comment_sql = catalog::mysql_comments(has_db);
        let routine_sql = catalog::mysql_routines(has_db);

        let cols = rows_of(conn, &cols_sql).await?;
        let pks = rows_of(conn, &pk_sql).await?;
        let extras = CatalogExtras {
            // Exactly one schema for the current database, even when it is empty.
            schemas: current.into_iter().collect(),
            indexes: rows_of(conn, &idx_sql).await.unwrap_or_default(),
            fks: rows_of(conn, &fk_sql).await.unwrap_or_default(),
            comments: rows_of(conn, &comment_sql).await.unwrap_or_default(),
            routines: rows_of(conn, &routine_sql).await.unwrap_or_default(),
            sequences: Vec::new(),
        };
        Ok(super::assemble(&cols, &pks, &extras))
    })
}

pub fn list_databases<'a>(
    conn: &'a mut MySqlConnection,
) -> futures::future::BoxFuture<'a, AppResult<Vec<DatabaseNode>>> {
    Box::pin(async move {
        let sql = catalog::MYSQL_LIST_DATABASES;
        let rows = rows_of(conn, sql).await?;
        Ok(rows
            .iter()
            .filter_map(|r| {
                let name = r.first().cloned().flatten()?;
                let current = r.get(1).cloned().flatten();
                let is_system = matches!(
                    name.to_lowercase().as_str(),
                    "information_schema" | "mysql" | "performance_schema" | "sys"
                );
                Some(DatabaseNode {
                    is_current: current.as_deref() == Some(name.as_str()),
                    name,
                    is_system,
                    size_bytes: None,
                    comment: None,
                })
            })
            .collect())
    })
}

pub fn list_server_objects<'a>(
    conn: &'a mut MySqlConnection,
) -> futures::future::BoxFuture<'a, AppResult<Vec<ObjectGroup>>> {
    Box::pin(async move {
        let sql = catalog::MYSQL_USERS;
        let users = rows_of(conn, sql).await;
        Ok(vec![make_group("Users", users, |r| {
            Some(ObjectItem {
                name: r.first().cloned().flatten()?,
                detail: r.get(1).cloned().flatten(),
            })
        })])
    })
}

#[cfg(test)]
mod tests {
    use super::binary_as_text;

    #[test]
    fn bin_collation_text_shows_as_text_real_binary_stays_hex() {
        // utf8mb4_bin VARCHAR / TEXT arrive as VARBINARY / BLOB.
        assert_eq!(
            binary_as_text("VARBINARY", b"O'Brien \\ \"x\"; --").as_deref(),
            Some("O'Brien \\ \"x\"; --")
        );
        assert_eq!(
            binary_as_text("BLOB", "سارا\nline 2\ttab".as_bytes()).as_deref(),
            Some("سارا\nline 2\ttab")
        );
        assert_eq!(binary_as_text("binary", b"").as_deref(), Some(""));
        // Real binary data: invalid UTF-8 or control bytes.
        assert_eq!(binary_as_text("VARBINARY", &[0xff, 0x00, 0x10]), None);
        assert_eq!(binary_as_text("BLOB", b"ab\x00cd"), None);
        assert_eq!(binary_as_text("LONGBLOB", b"\x1b[0m"), None);
        // BIT and GEOMETRY always stay hex.
        assert_eq!(binary_as_text("BIT", b"A"), None);
        assert_eq!(binary_as_text("GEOMETRY", b"abc"), None);
    }
}
