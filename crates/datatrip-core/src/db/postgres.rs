//! PostgreSQL driver (sqlx, simple-query/text protocol for ad-hoc SQL).

use super::{
    catalog, first_keyword, is_query_like, make_group, text_to_value, truthy, value_to_text,
    CatRow, CatalogExtras, Connected, DbConn, RowSink, StreamEnd, TextRows,
};
use crate::error::AppResult;
use crate::model::{
    ColumnMeta, ConnectionConfig, DatabaseNode, Driver, ObjectGroup, ObjectItem, SchemaNode,
};
use futures::StreamExt;
use serde_json::Value;
use sqlx::postgres::{PgConnectOptions, PgRow, PgSslMode};
use sqlx::{Column, Connection, Either, Executor, PgConnection, Row, TypeInfo};

fn options(cfg: &ConnectionConfig, password: Option<&str>, hosted: bool) -> PgConnectOptions {
    let host = cfg
        .host
        .as_deref()
        .filter(|h| !h.trim().is_empty())
        .unwrap_or("localhost");
    let base = if hosted {
        PgConnectOptions::new_without_pgpass()
    } else {
        PgConnectOptions::new()
    };
    let mut o = base
        .host(host)
        .port(cfg.port.unwrap_or(5432))
        .application_name("DataTrip");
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
        Some("disable") => PgSslMode::Disable,
        Some("require") => PgSslMode::Require,
        Some("verify-ca") => PgSslMode::VerifyCa,
        Some("verify-full") => PgSslMode::VerifyFull,
        _ => PgSslMode::Prefer,
    };
    o = o.ssl_mode(mode);
    // VERIFY: sqlx 0.8 PgConnectOptions::{ssl_root_cert, ssl_client_cert, ssl_client_key} take impl AsRef<Path>.
    if let Some(p) = path_opt(&cfg.ssl_ca_path) {
        o = o.ssl_root_cert(p);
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
    hosted: bool,
) -> futures::future::BoxFuture<'a, AppResult<Connected>> {
    Box::pin(async move {
        let opts = options(cfg, password, hosted);
        let mut conn = PgConnection::connect_with(&opts).await?;
        if cfg.read_only {
            run_simple(&mut conn, catalog::PG_READ_ONLY_SESSION).await?;
        }
        let server_version = scalar(&mut conn, catalog::PG_SERVER_VERSION)
            .await?
            .unwrap_or_default();
        let default_schema = scalar(&mut conn, catalog::PG_CURRENT_SCHEMA).await?;
        let database = scalar(&mut conn, catalog::PG_CURRENT_DATABASE).await?;
        let backend_id = scalar(&mut conn, catalog::PG_BACKEND_PID)
            .await?
            .and_then(|s| s.trim().parse::<i64>().ok());
        Ok(Connected {
            conn: DbConn::Postgres(conn),
            server_version,
            default_schema,
            database,
            backend_id,
            tunnel: None,
        })
    })
}

pub fn close(conn: PgConnection) -> futures::future::BoxFuture<'static, ()> {
    Box::pin(async move {
        let _ = conn.close().await;
    })
}

pub fn cancel<'a>(
    cfg: &'a ConnectionConfig,
    password: Option<&'a str>,
    backend_id: i64,
    hosted: bool,
) -> futures::future::BoxFuture<'a, AppResult<()>> {
    Box::pin(async move {
        let opts = options(cfg, password, hosted);
        let mut conn = PgConnection::connect_with(&opts).await?;
        let sql = super::sqlgen::pg_cancel_sql(backend_id);
        let res = run_simple(&mut conn, &sql).await;
        let _ = conn.close().await;
        res
    })
}

pub fn run_simple<'a>(
    conn: &'a mut PgConnection,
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
    conn: &'a mut PgConnection,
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

fn columns_of(row: &PgRow) -> Vec<ColumnMeta> {
    row.columns()
        .iter()
        .map(|c| ColumnMeta {
            name: c.name().to_string(),
            type_name: c.type_info().name().to_string(),
        })
        .collect()
}

fn cells_of(row: &PgRow) -> Vec<Value> {
    let mut out: Vec<Value> = Vec::with_capacity(row.columns().len());
    for (i, col) in row.columns().iter().enumerate() {
        let tn = col.type_info().name().to_string();
        match row.try_get_unchecked::<Option<String>, _>(i) {
            Ok(text) => out.push(text_to_value(Driver::Postgres, &tn, text)),
            Err(_) => match row.try_get_unchecked::<Option<Vec<u8>>, _>(i) {
                Ok(Some(bytes)) => out.push(super::hex_value(&bytes)),
                Ok(None) => out.push(Value::Null),
                Err(_) => out.push(Value::String(format!("<{}>", tn))),
            },
        }
    }
    out
}

pub fn stream<'a>(
    conn: &'a mut PgConnection,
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
    conn: &'a mut PgConnection,
    sql: &'a str,
    params: &'a [Value],
) -> futures::future::BoxFuture<'a, AppResult<u64>> {
    Box::pin(async move {
        let mut q = sqlx::query::<sqlx::Postgres>(sql);
        for p in params {
            q = q.bind(value_to_text(p));
        }
        let res = q.execute(&mut *conn).await?;
        Ok(res.rows_affected())
    })
}

fn rows_of<'a>(
    conn: &'a mut PgConnection,
    sql: &'a str,
) -> futures::future::BoxFuture<'a, AppResult<Vec<CatRow>>> {
    Box::pin(async move {
        let mut sink = TextRows::new();
        stream(conn, sql, &mut sink).await?;
        Ok(sink.rows)
    })
}

pub fn introspect<'a>(
    conn: &'a mut PgConnection,
) -> futures::future::BoxFuture<'a, AppResult<Vec<SchemaNode>>> {
    Box::pin(async move {
        let cols_sql = catalog::pg_columns();
        let pk_sql = catalog::pg_primary_keys();
        let schemas_sql = catalog::pg_schemas();
        let idx_sql = catalog::pg_indexes();
        let fk_sql = catalog::pg_foreign_keys();
        let comment_sql = catalog::pg_comments();
        let seq_sql = catalog::pg_sequences();
        let version_num: i64 = rows_of(conn, catalog::PG_SERVER_VERSION_NUM)
            .await
            .ok()
            .and_then(|rows| rows.into_iter().next())
            .and_then(|row| row.into_iter().next().flatten())
            .and_then(|v| v.trim().parse().ok())
            .unwrap_or(110_000);
        let routine_sql = catalog::pg_routines(version_num);

        let cols = rows_of(conn, &cols_sql).await?;
        let pks = rows_of(conn, &pk_sql).await?;
        // Optional parts: on failure leave them empty.
        let extras = CatalogExtras {
            schemas: rows_of(conn, &schemas_sql)
                .await
                .unwrap_or_default()
                .into_iter()
                .filter_map(|r| r.into_iter().next().flatten())
                .collect(),
            indexes: rows_of(conn, &idx_sql).await.unwrap_or_default(),
            fks: rows_of(conn, &fk_sql).await.unwrap_or_default(),
            comments: rows_of(conn, &comment_sql).await.unwrap_or_default(),
            routines: rows_of(conn, &routine_sql).await.unwrap_or_default(),
            sequences: rows_of(conn, &seq_sql).await.unwrap_or_default(),
        };
        Ok(super::assemble(&cols, &pks, &extras))
    })
}

pub fn list_databases<'a>(
    conn: &'a mut PgConnection,
) -> futures::future::BoxFuture<'a, AppResult<Vec<DatabaseNode>>> {
    Box::pin(async move {
        let sql = catalog::PG_LIST_DATABASES;
        let rows = rows_of(conn, sql).await?;
        Ok(rows
            .iter()
            .filter_map(|r| {
                Some(DatabaseNode {
                    name: r.first().cloned().flatten()?,
                    is_current: truthy(r.get(1).and_then(|v| v.as_ref())),
                    is_system: false,
                    size_bytes: r
                        .get(2)
                        .cloned()
                        .flatten()
                        .and_then(|s| s.trim().parse::<i64>().ok()),
                    comment: r.get(3).cloned().flatten().filter(|c| !c.is_empty()),
                })
            })
            .collect())
    })
}

pub fn list_server_objects<'a>(
    conn: &'a mut PgConnection,
) -> futures::future::BoxFuture<'a, AppResult<Vec<ObjectGroup>>> {
    Box::pin(async move {
        let roles_sql = catalog::PG_ROLES;
        let roles = rows_of(conn, roles_sql).await;
        let ts_sql = catalog::PG_TABLESPACES;
        let spaces = rows_of(conn, ts_sql).await;
        Ok(vec![
            make_group("Roles", roles, |r| {
                let name = r.first().cloned().flatten()?;
                let superuser = truthy(r.get(1).and_then(|v| v.as_ref()));
                let login = truthy(r.get(2).and_then(|v| v.as_ref()));
                let detail = match (superuser, login) {
                    (true, true) => "superuser \u{b7} login",
                    (true, false) => "superuser \u{b7} no login",
                    (false, true) => "login",
                    (false, false) => "no login",
                };
                Some(ObjectItem {
                    name,
                    detail: Some(detail.to_string()),
                })
            }),
            make_group("Tablespaces", spaces, |r| {
                let name = r.first().cloned().flatten()?;
                let detail = r.get(1).cloned().flatten().map(|o| format!("owner {}", o));
                Some(ObjectItem { name, detail })
            }),
        ])
    })
}
