//! SQL Server driver (tiberius over tokio TcpStream).

use super::sqlgen::{is_showplan_column, mssql_batch, MssqlBatch};
use super::{
    catalog, float_value, hex_value, int_value, make_group, truthy, CatRow, CatalogExtras,
    Connected, DbConn, RowSink, StreamEnd, TextRows,
};
use crate::error::AppResult;
use crate::model::{
    ColumnMeta, ConnectionConfig, DatabaseNode, ObjectGroup, ObjectItem, SchemaNode,
};
use futures::TryStreamExt;
use serde_json::Value;
use tiberius::{AuthMethod, Client, ColumnData, Config, EncryptionLevel, QueryItem};
use tokio::net::TcpStream;
use tokio_util::compat::{Compat, TokioAsyncWriteCompatExt};

pub type MssqlClient = Client<Compat<TcpStream>>;

pub fn connect<'a>(
    cfg: &'a ConnectionConfig,
    password: Option<&'a str>,
) -> futures::future::BoxFuture<'a, AppResult<Connected>> {
    Box::pin(async move {
        let host = cfg
            .host
            .as_deref()
            .filter(|h| !h.trim().is_empty())
            .unwrap_or("localhost");
        let mut config = Config::new();
        config.host(host);
        config.port(cfg.port.unwrap_or(1433));
        config.application_name("DataTrip");
        config.authentication(AuthMethod::sql_server(
            cfg.username.clone().unwrap_or_default(),
            password.unwrap_or("").to_string(),
        ));
        if let Some(db) = cfg.database.as_deref().filter(|d| !d.is_empty()) {
            config.database(db);
        }
        if cfg.trust_server_certificate {
            config.trust_cert();
        }
        // VERIFY: tiberius 0.12 `EncryptionLevel::{Required, Off}` with the `rustls` feature.
        if cfg.ssl_mode.as_deref() == Some("require") {
            config.encryption(EncryptionLevel::Required);
        } else {
            config.encryption(EncryptionLevel::Off);
        }

        let tcp = TcpStream::connect(config.get_addr()).await?;
        tcp.set_nodelay(true)?;
        let mut client = Client::connect(config, tcp.compat_write()).await?;

        let version = scalar(&mut client, catalog::MSSQL_VERSION)
            .await?
            .unwrap_or_default();
        let server_version = version.lines().next().unwrap_or("").trim().to_string();
        let default_schema = scalar(&mut client, catalog::MSSQL_SCHEMA_NAME).await?;
        let database = scalar(&mut client, catalog::MSSQL_DB_NAME).await?;
        // v0.24: Still running looks this session up in sys.dm_exec_requests (never used to cancel on SQL Server).
        let backend_id = scalar(&mut client, catalog::MSSQL_SPID)
            .await
            .ok()
            .flatten()
            .and_then(|s| s.trim().parse::<i64>().ok());
        Ok(Connected {
            conn: DbConn::Mssql(client),
            server_version,
            default_schema,
            database,
            backend_id,
            tunnel: None,
        })
    })
}

pub fn run_simple<'a>(
    client: &'a mut MssqlClient,
    sql: &'a str,
) -> futures::future::BoxFuture<'a, AppResult<()>> {
    Box::pin(async move {
        let stream = client.simple_query(sql.to_string()).await?;
        stream.into_results().await?;
        Ok(())
    })
}

fn scalar<'a>(
    client: &'a mut MssqlClient,
    sql: &'a str,
) -> futures::future::BoxFuture<'a, AppResult<Option<String>>> {
    Box::pin(async move {
        let mut sink = TextRows::new();
        stream(client, sql, &mut sink).await?;
        Ok(sink
            .rows
            .into_iter()
            .next()
            .and_then(|r| r.into_iter().next())
            .flatten())
    })
}

fn cell_to_value(row: &tiberius::Row, idx: usize, data: &ColumnData<'static>) -> Value {
    #[allow(unreachable_patterns)]
    match data {
        ColumnData::U8(v) => v.map(Value::from).unwrap_or(Value::Null),
        ColumnData::I16(v) => v.map(Value::from).unwrap_or(Value::Null),
        ColumnData::I32(v) => v.map(Value::from).unwrap_or(Value::Null),
        ColumnData::I64(v) => v.map(int_value).unwrap_or(Value::Null),
        ColumnData::F32(v) => match v {
            // Go through the shortest decimal form so 0.1f32 shows as 0.1.
            Some(x) => float_value(x.to_string().parse::<f64>().unwrap_or(f64::NAN)),
            None => Value::Null,
        },
        ColumnData::F64(v) => v.map(float_value).unwrap_or(Value::Null),
        ColumnData::Bit(v) => v.map(Value::Bool).unwrap_or(Value::Null),
        ColumnData::String(v) => match v {
            Some(s) => Value::String(s.to_string()),
            None => Value::Null,
        },
        ColumnData::Guid(v) => match v {
            Some(g) => Value::String(g.to_string()),
            None => Value::Null,
        },
        ColumnData::Binary(v) => match v {
            Some(b) => hex_value(&b[..]),
            None => Value::Null,
        },
        ColumnData::Numeric(v) => match v {
            Some(n) => Value::String(numeric_text(n.value(), n.scale())),
            None => Value::Null,
        },
        // VERIFY: `XmlData` implements Display in tiberius 0.12.
        ColumnData::Xml(v) => match v {
            Some(x) => Value::String(x.to_string()),
            None => Value::Null,
        },
        ColumnData::DateTime(_) | ColumnData::SmallDateTime(_) | ColumnData::DateTime2(_) => {
            match row.try_get::<chrono::NaiveDateTime, _>(idx) {
                Ok(Some(d)) => Value::String(d.format("%Y-%m-%dT%H:%M:%S%.f").to_string()),
                Ok(None) => Value::Null,
                Err(_) => Value::String("<datetime>".to_string()),
            }
        }
        ColumnData::Date(_) => match row.try_get::<chrono::NaiveDate, _>(idx) {
            Ok(Some(d)) => Value::String(d.format("%Y-%m-%d").to_string()),
            Ok(None) => Value::Null,
            Err(_) => Value::String("<date>".to_string()),
        },
        ColumnData::Time(_) => match row.try_get::<chrono::NaiveTime, _>(idx) {
            Ok(Some(d)) => Value::String(d.format("%H:%M:%S%.f").to_string()),
            Ok(None) => Value::Null,
            Err(_) => Value::String("<time>".to_string()),
        },
        // VERIFY: FromSql for chrono::DateTime<FixedOffset> exists with the `chrono` feature.
        ColumnData::DateTimeOffset(_) => {
            match row.try_get::<chrono::DateTime<chrono::FixedOffset>, _>(idx) {
                Ok(Some(d)) => Value::String(d.format("%Y-%m-%dT%H:%M:%S%.f%:z").to_string()),
                Ok(None) => Value::Null,
                Err(_) => Value::String("<datetimeoffset>".to_string()),
            }
        }
        _ => Value::String("<unsupported>".to_string()),
    }
}

/// A SQL Server DECIMAL / NUMERIC as text, from its unscaled value and scale. tiberius' own `Display` prints
/// negative values with a sign on both parts (`-5.25` as `-5.-25`), which showed wrong in the grid and broke SQL
/// export / Copy as of negative decimals (found by the real-database export round-trip test).
pub(crate) fn numeric_text(value: i128, scale: u8) -> String {
    let digits = value.unsigned_abs().to_string();
    let sign = if value < 0 { "-" } else { "" };
    let scale = scale as usize;
    if scale == 0 {
        return format!("{sign}{digits}");
    }
    let padded = format!("{:0>width$}", digits, width = scale + 1);
    let (int_part, frac) = padded.split_at(padded.len() - scale);
    format!("{sign}{int_part}.{frac}")
}

pub fn stream<'a>(
    client: &'a mut MssqlClient,
    sql: &'a str,
    sink: &'a mut dyn RowSink,
) -> futures::future::BoxFuture<'a, AppResult<StreamEnd>> {
    Box::pin(async move {
        // Explain: the statement's own results (rows of an analyzed SELECT) are skipped, the plans are the result.
        // Plain DML gets `SELECT @@ROWCOUNT` appended to learn the affected row count.
        let MssqlBatch {
            batch,
            plan_mode,
            dml,
        } = mssql_batch(sql);
        let mut qs = client.simple_query(batch).await?;
        let mut sets: usize = 0;
        let mut count: Option<u64> = None;
        let mut stopped = false;
        let mut sent_cols = false;
        let mut in_plan = false;

        while let Some(item) = qs.try_next().await? {
            match item {
                QueryItem::Metadata(meta) if plan_mode => {
                    in_plan =
                        matches!(meta.columns().first(), Some(c) if is_showplan_column(c.name()));
                    if in_plan && !sent_cols {
                        sink.columns(&[ColumnMeta {
                            name: "Showplan".to_string(),
                            type_name: "Xml".to_string(),
                        }])?;
                        sent_cols = true;
                    }
                }
                QueryItem::Row(row) if plan_mode => {
                    if !in_plan {
                        continue;
                    }
                    let cells: Vec<Value> = row
                        .cells()
                        .take(1)
                        .enumerate()
                        .map(|(i, (_, d))| cell_to_value(&row, i, d))
                        .collect();
                    if !sink.row(cells)? {
                        stopped = true;
                        break;
                    }
                }
                QueryItem::Metadata(meta) => {
                    sets += 1;
                    if !dml && sets == 1 {
                        let cols: Vec<ColumnMeta> = meta
                            .columns()
                            .iter()
                            .map(|c| ColumnMeta {
                                name: c.name().to_string(),
                                type_name: format!("{:?}", c.column_type()),
                            })
                            .collect();
                        sink.columns(&cols)?;
                        sent_cols = true;
                    }
                }
                QueryItem::Row(row) => {
                    if dml {
                        if let Ok(Some(n)) = row.try_get::<i32, _>(0) {
                            if n >= 0 {
                                count = Some(n as u64);
                            }
                        }
                        continue;
                    }
                    if sets != 1 {
                        continue;
                    }
                    let cells: Vec<Value> = row
                        .cells()
                        .enumerate()
                        .map(|(i, (_, d))| cell_to_value(&row, i, d))
                        .collect();
                    if !sink.row(cells)? {
                        stopped = true;
                        break;
                    }
                }
            }
        }
        if stopped {
            // The TDS response must be fully consumed before the connection can be reused.
            while let Some(_item) = qs.try_next().await? {}
        }

        Ok(StreamEnd {
            rows_affected: if sent_cols { None } else { count },
            stopped_early: stopped,
        })
    })
}

pub fn exec_params<'a>(
    client: &'a mut MssqlClient,
    sql: &'a str,
    params: &'a [Value],
) -> futures::future::BoxFuture<'a, AppResult<u64>> {
    Box::pin(async move {
        let q = query_with(sql, params);
        let res = q.execute(&mut *client).await?;
        Ok(res.total())
    })
}

/// A parameterized query with `params` bound in order (`@P1`, `@P2`, …).
fn query_with<'a>(sql: &str, params: &[Value]) -> tiberius::Query<'a> {
    let mut q = tiberius::Query::new(sql.to_string());
    // VERIFY: IntoSql is implemented for bool, i64, f64, String and Option<String>.
    for p in params {
        match p {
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
    q
}

/// Like `exec_params`, but the rows affected by the statement itself: its own count comes last, after
/// the counts of statements its triggers ran (grid edits check it is exactly one).
pub fn exec_params_last<'a>(
    client: &'a mut MssqlClient,
    sql: &'a str,
    params: &'a [Value],
) -> futures::future::BoxFuture<'a, AppResult<u64>> {
    Box::pin(async move {
        let q = query_with(sql, params);
        let res = q.execute(&mut *client).await?;
        Ok(res.rows_affected().last().copied().unwrap_or(0))
    })
}

fn rows_of<'a>(
    client: &'a mut MssqlClient,
    sql: &'a str,
) -> futures::future::BoxFuture<'a, AppResult<Vec<CatRow>>> {
    Box::pin(async move {
        let mut sink = TextRows::new();
        stream(client, sql, &mut sink).await?;
        Ok(sink.rows)
    })
}

pub fn introspect<'a>(
    client: &'a mut MssqlClient,
) -> futures::future::BoxFuture<'a, AppResult<Vec<SchemaNode>>> {
    Box::pin(async move {
        let cols_sql = catalog::MSSQL_COLUMNS;
        let pk_sql = catalog::MSSQL_PRIMARY_KEYS;
        let schemas_sql = catalog::mssql_schemas();
        let idx_sql = catalog::mssql_indexes();
        let fk_sql = catalog::mssql_foreign_keys();
        let routine_sql = catalog::mssql_routines();
        let seq_sql = catalog::mssql_sequences();

        let cols = rows_of(client, cols_sql).await?;
        let pks = rows_of(client, pk_sql).await?;
        let extras = CatalogExtras {
            schemas: rows_of(client, &schemas_sql)
                .await
                .unwrap_or_default()
                .into_iter()
                .filter_map(|r| r.into_iter().next().flatten())
                .collect(),
            indexes: rows_of(client, &idx_sql).await.unwrap_or_default(),
            fks: rows_of(client, &fk_sql).await.unwrap_or_default(),
            comments: Vec::new(),
            routines: rows_of(client, &routine_sql).await.unwrap_or_default(),
            sequences: rows_of(client, &seq_sql).await.unwrap_or_default(),
        };
        Ok(super::assemble(&cols, &pks, &extras))
    })
}

pub fn list_databases<'a>(
    client: &'a mut MssqlClient,
) -> futures::future::BoxFuture<'a, AppResult<Vec<DatabaseNode>>> {
    Box::pin(async move {
        let sql = catalog::MSSQL_LIST_DATABASES;
        let rows = rows_of(client, sql).await?;
        Ok(rows
            .iter()
            .filter_map(|r| {
                let name = r.first().cloned().flatten()?;
                let id = r
                    .get(2)
                    .cloned()
                    .flatten()
                    .and_then(|s| s.trim().parse::<i64>().ok())
                    .unwrap_or(i64::MAX);
                Some(DatabaseNode {
                    name,
                    is_current: truthy(r.get(1).and_then(|v| v.as_ref())),
                    is_system: id <= 4,
                    size_bytes: None,
                    comment: None,
                })
            })
            .collect())
    })
}

pub fn list_server_objects<'a>(
    client: &'a mut MssqlClient,
) -> futures::future::BoxFuture<'a, AppResult<Vec<ObjectGroup>>> {
    Box::pin(async move {
        let sql = catalog::MSSQL_LOGINS;
        let logins = rows_of(client, sql).await;
        Ok(vec![make_group("Logins", logins, |r| {
            Some(ObjectItem {
                name: r.first().cloned().flatten()?,
                detail: r.get(1).cloned().flatten(),
            })
        })])
    })
}

#[cfg(test)]
mod numeric_tests {
    use super::numeric_text;

    #[test]
    fn decimals_print_with_one_sign_and_leading_zeros() {
        assert_eq!(numeric_text(-525, 2), "-5.25");
        assert_eq!(numeric_text(123450, 2), "1234.50");
        assert_eq!(numeric_text(0, 2), "0.00");
        assert_eq!(numeric_text(-5, 2), "-0.05");
        assert_eq!(numeric_text(5, 3), "0.005");
        assert_eq!(numeric_text(-42, 0), "-42");
        assert_eq!(numeric_text(7, 0), "7");
        // 36 digits at scale 10: 26 before the point, 10 after.
        let big = (i128::MAX / 1000).to_string();
        assert_eq!(
            numeric_text(i128::MAX / 1000, 10),
            format!("{}.{}", &big[..26], &big[26..])
        );
        assert_eq!(
            numeric_text(-99_999_999_999_999_999_999_999_999_999_999_999_999, 38),
            "-0.99999999999999999999999999999999999999"
        );
    }
}
