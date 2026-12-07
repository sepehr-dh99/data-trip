//! Show DDL and table extras (v0.16). Catalog queries run on an existing session through
//! `Session::execute` (one statement each, no history), so nothing here is reachable from inside a
//! session job; the text assembly lives in the std-only `ddlgen` module.

use crate::db;
use crate::ddl_sql::{self, MysqlObject};
use crate::ddlgen::{self, DdlOpts};
use crate::error::{AppError, AppResult};
use crate::model::Driver;
use crate::session::Session;
use crate::AppState;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::Arc;

fn yes() -> bool {
    true
}

#[derive(Deserialize, Clone, Copy)]
#[serde(rename_all = "camelCase")]
pub struct DdlOptions {
    #[serde(default = "yes")]
    pub indexes: bool,
    #[serde(default = "yes")]
    pub comments: bool,
    #[serde(default = "yes")]
    pub qualified: bool,
}

impl Default for DdlOptions {
    fn default() -> Self {
        DdlOptions {
            indexes: true,
            comments: true,
            qualified: true,
        }
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DdlRequest {
    /// "table" | "view" | "materialized" | "function" | "procedure" | "sequence" | "index"
    pub kind: String,
    #[serde(default)]
    pub schema: Option<String>,
    pub name: String,
    /// Routines: the argument list as the explorer shows it (picks one overload).
    #[serde(default)]
    pub arguments: Option<String>,
    /// Indexes: the table the index belongs to.
    #[serde(default)]
    pub table: Option<String>,
    #[serde(default)]
    pub options: DdlOptions,
}

type Rows = Vec<Vec<Option<String>>>;

async fn rows(session: &Arc<Session>, sql: String) -> AppResult<Rows> {
    let r = session.execute(sql, 100_000).await?;
    Ok(r.rows
        .iter()
        .map(|row| row.iter().map(db::value_to_opt_string).collect())
        .collect())
}

fn cell(r: &[Option<String>], i: usize) -> Option<String> {
    r.get(i).cloned().flatten()
}

fn text(r: &[Option<String>], i: usize) -> String {
    cell(r, i).unwrap_or_default()
}

fn flag(r: &[Option<String>], i: usize) -> bool {
    matches!(
        cell(r, i).as_deref(),
        Some("1") | Some("t") | Some("true") | Some("TRUE") | Some("True")
    )
}

fn not_found(kind: &str, name: &str) -> AppError {
    AppError::new(format!(
        "{} {} was not found (it may have been dropped or renamed). Refresh the explorer.",
        kind, name
    ))
}

/// The CREATE statement(s) of one database object, per driver (see CONTRACT.md v0.16).
pub async fn get_ddl(
    state: &AppState,
    session_id: String,
    request: DdlRequest,
) -> AppResult<String> {
    let session = state.sessions.get(&session_id)?;
    let o = DdlOpts {
        indexes: request.options.indexes,
        comments: request.options.comments,
        qualified: request.options.qualified,
    };
    let out = match session.config.driver {
        Driver::Postgres => pg_ddl(&session, &request, o).await?,
        Driver::Mysql => mysql_ddl(&session, &request, o).await?,
        Driver::Sqlite => sqlite_ddl(&session, &request).await?,
        Driver::Mssql => ms_ddl(&session, &request, o).await?,
        Driver::Redis | Driver::Kafka => {
            return Err(AppError::new(
                "Show DDL works with PostgreSQL, MySQL, SQLite and SQL Server data sources.",
            ))
        }
    };
    Ok(out.trim_end().to_string() + "\n")
}

// ---------------------------------------------------------------------------
// PostgreSQL
// ---------------------------------------------------------------------------

async fn pg_version(session: &Arc<Session>) -> i64 {
    rows(session, db::catalog::PG_SERVER_VERSION_NUM.into())
        .await
        .ok()
        .and_then(|r| r.first().and_then(|x| cell(x, 0)))
        .and_then(|v| v.trim().parse().ok())
        .unwrap_or(120_000)
}

fn norm_args(s: &str) -> String {
    let t = s.trim();
    let t = t
        .strip_prefix('(')
        .and_then(|x| x.strip_suffix(')'))
        .unwrap_or(t);
    t.split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .to_lowercase()
}

async fn pg_ddl(session: &Arc<Session>, req: &DdlRequest, o: DdlOpts) -> AppResult<String> {
    let schema = req.schema.clone().unwrap_or_else(|| "public".into());
    match req.kind.as_str() {
        "function" | "procedure" => return pg_routine(session, &schema, req, o).await,
        "index" => {
            let r = rows(session, ddl_sql::pg_index_def(&schema, &req.name)).await?;
            let def = r
                .first()
                .and_then(|x| cell(x, 0))
                .ok_or_else(|| not_found("Index", &req.name))?;
            let def = if o.qualified {
                def
            } else {
                ddlgen::pg_unqualify_index(&def, &schema)
            };
            return Ok(ddlgen::finish_statement(&def));
        }
        _ => {}
    }
    let head = rows(session, ddl_sql::pg_object_head(&schema, &req.name)).await?;
    let h = head.first().ok_or_else(|| not_found("Object", &req.name))?;
    let oid = match ddl_sql::parse_oid(&text(h, 0)) {
        Some(o) => o,
        None => return Err(not_found("Object", &req.name)),
    };
    let relkind = text(h, 1);
    let comment = cell(h, 2);
    match relkind.as_str() {
        "v" | "m" => {
            let body = rows(session, ddl_sql::pg_view_def(oid)).await?;
            let body = body.first().and_then(|x| cell(x, 0)).unwrap_or_default();
            let mat = relkind == "m";
            let mut out =
                ddlgen::pg_view_ddl(&schema, &req.name, mat, &body, comment.as_deref(), o);
            if mat && o.indexes {
                let idx = pg_indexes(session, oid).await.unwrap_or_default();
                if !idx.is_empty() {
                    out.push('\n');
                    for i in idx {
                        let def = if o.qualified {
                            i
                        } else {
                            ddlgen::pg_unqualify_index(&i, &schema)
                        };
                        out.push_str(ddlgen::strip_semicolon(&def));
                        out.push_str(";\n");
                    }
                }
            }
            Ok(out)
        }
        "S" => pg_sequence(session, &schema, &req.name, oid, comment.as_deref(), o).await,
        "r" | "p" | "f" => {
            let version = pg_version(session).await;
            let cols = rows(session, ddl_sql::pg_table_columns(oid, version)).await?;
            let columns: Vec<ddlgen::PgColumn> = cols
                .iter()
                .map(|r| {
                    let ident = text(r, 4).chars().next().filter(|c| *c == 'a' || *c == 'd');
                    ddlgen::PgColumn {
                        name: text(r, 0),
                        type_name: text(r, 1),
                        not_null: flag(r, 2),
                        default: cell(r, 3),
                        identity: ident,
                        generated: text(r, 5) == "s",
                        collation: cell(r, 6).filter(|c| c != "default"),
                        comment: cell(r, 7),
                    }
                })
                .collect();
            let cons = rows(session, ddl_sql::pg_table_constraints(oid)).await?;
            let constraints: Vec<ddlgen::PgConstraint> = cons
                .iter()
                .map(|r| ddlgen::PgConstraint {
                    name: text(r, 0),
                    def: text(r, 1),
                })
                .collect();
            let indexes = if o.indexes {
                pg_indexes(session, oid).await.unwrap_or_default()
            } else {
                Vec::new()
            };
            let partition_by = if relkind == "p" {
                rows(session, ddl_sql::pg_partition_key(oid))
                    .await
                    .ok()
                    .and_then(|r| r.first().and_then(|x| cell(x, 0)))
            } else {
                None
            };
            let t = ddlgen::PgTable {
                schema: &schema,
                name: &req.name,
                unlogged: text(h, 3) == "u",
                partition_by,
                columns: &columns,
                constraints: &constraints,
                indexes: &indexes,
                comment,
            };
            let mut out = ddlgen::pg_table_ddl(&t, o);
            if relkind == "f" {
                out = ddlgen::pg_foreign_table(&out);
            }
            Ok(out)
        }
        other => Err(AppError::new(format!(
            "Show DDL doesn't support this kind of object (relkind '{}').",
            other
        ))),
    }
}

async fn pg_indexes(session: &Arc<Session>, oid: u32) -> AppResult<Vec<String>> {
    let r = rows(session, ddl_sql::pg_table_indexes(oid)).await?;
    Ok(r.iter().filter_map(|x| cell(x, 0)).collect())
}

async fn pg_sequence(
    session: &Arc<Session>,
    schema: &str,
    name: &str,
    oid: u32,
    comment: Option<&str>,
    o: DdlOpts,
) -> AppResult<String> {
    let r = rows(session, ddl_sql::pg_sequence(oid))
        .await
        .map_err(|e| {
            AppError::new(format!(
                "Couldn't read the sequence (PostgreSQL 10 or newer is needed): {}",
                e.message
            ))
        })?;
    let s = r.first().ok_or_else(|| not_found("Sequence", name))?;
    let owner = rows(session, ddl_sql::pg_sequence_owner(oid))
        .await
        .unwrap_or_default();
    let owned_by = owner.first().map(|x| {
        format!(
            "{}.{}",
            ddlgen::pg_qname(&text(x, 0), &text(x, 1), o.qualified),
            ddlgen::pg_ident(&text(x, 2))
        )
    });
    let seq = ddlgen::PgSequence {
        type_name: text(s, 0),
        start: text(s, 1),
        increment: text(s, 2),
        min: text(s, 3),
        max: text(s, 4),
        cache: text(s, 5),
        cycle: flag(s, 6),
        owned_by,
    };
    Ok(ddlgen::pg_sequence_ddl(schema, name, &seq, comment, o))
}

async fn pg_routine(
    session: &Arc<Session>,
    schema: &str,
    req: &DdlRequest,
    o: DdlOpts,
) -> AppResult<String> {
    let list = rows(session, ddl_sql::pg_routines(schema, &req.name)).await?;
    if list.is_empty() {
        return Err(not_found("Routine", &req.name));
    }
    let wanted = req.arguments.as_deref().map(norm_args);
    let mut pick: Vec<&Vec<Option<String>>> = list
        .iter()
        .filter(|r| match &wanted {
            Some(w) => norm_args(&text(r, 1)) == *w,
            None => true,
        })
        .collect();
    if pick.is_empty() {
        pick = list.iter().collect();
    }
    let word = if req.kind == "procedure" {
        "PROCEDURE"
    } else {
        "FUNCTION"
    };
    let mut parts: Vec<String> = Vec::new();
    for r in pick {
        let oid = match ddl_sql::parse_oid(&text(r, 0)) {
            Some(o) => o,
            None => continue,
        };
        let def = match rows(session, ddl_sql::pg_function_def(oid)).await {
            Ok(x) => x.first().and_then(|y| cell(y, 0)).unwrap_or_default(),
            Err(e) => format!("-- {}({}): {}\n", req.name, text(r, 1), e.message),
        };
        let def = if o.qualified {
            def
        } else {
            ddlgen::pg_unqualify_routine(&def, schema)
        };
        let mut s = ddlgen::finish_statement(&def);
        if o.comments {
            if let Some(c) = cell(r, 2) {
                s.push_str(&ddlgen::pg_routine_comment(
                    word,
                    &ddlgen::pg_qname(schema, &req.name, o.qualified),
                    &text(r, 1),
                    &c,
                ));
            }
        }
        parts.push(s);
    }
    Ok(parts.join("\n"))
}

// ---------------------------------------------------------------------------
// MySQL
// ---------------------------------------------------------------------------

async fn mysql_ddl(session: &Arc<Session>, req: &DdlRequest, o: DdlOpts) -> AppResult<String> {
    let db_name = match req.schema.clone().filter(|s| !s.is_empty()) {
        Some(s) => s,
        None => {
            let r = rows(session, db::catalog::MYSQL_DATABASE.into()).await?;
            r.first().and_then(|x| cell(x, 0)).unwrap_or_default()
        }
    };
    let show = |k: MysqlObject| ddl_sql::mysql_show_create(k, &db_name, &req.name);
    match req.kind.as_str() {
        "table" => {
            let r = rows(session, show(MysqlObject::Table)).await?;
            let mut s = r
                .first()
                .and_then(|x| cell(x, 1))
                .ok_or_else(|| not_found("Table", &req.name))?;
            if !o.indexes {
                s = ddlgen::strip_mysql_indexes(&s);
            }
            if !o.comments {
                s = ddlgen::strip_mysql_comments(&s);
            }
            if o.qualified {
                s = ddlgen::mysql_qualify(&s, "TABLE", &req.name, &db_name);
            }
            Ok(ddlgen::finish_statement(&s))
        }
        "view" | "materialized" => {
            let r = rows(session, show(MysqlObject::View)).await?;
            let mut s = r
                .first()
                .and_then(|x| cell(x, 1))
                .ok_or_else(|| not_found("View", &req.name))?;
            if o.qualified {
                s = ddlgen::mysql_qualify(&s, "VIEW", &req.name, &db_name);
            }
            Ok(ddlgen::finish_statement(&s))
        }
        "function" | "procedure" => {
            let (word, kind) = if req.kind == "procedure" {
                ("PROCEDURE", MysqlObject::Procedure)
            } else {
                ("FUNCTION", MysqlObject::Function)
            };
            let r = rows(session, show(kind)).await?;
            let s = r.first().and_then(|x| cell(x, 2)).ok_or_else(|| {
                AppError::new(format!(
                    "MySQL didn't return the body of {} — you may lack the privilege to see it (SHOW_ROUTINE or being its definer).",
                    req.name
                ))
            })?;
            let mut s = s;
            if !o.comments {
                s = ddlgen::strip_mysql_comments(&s);
            }
            if o.qualified {
                s = ddlgen::mysql_qualify(&s, word, &req.name, &db_name);
            }
            Ok(ddlgen::mysql_routine_ddl(&s))
        }
        "index" => {
            let table = req
                .table
                .clone()
                .ok_or_else(|| AppError::new("Show DDL of an index needs its table"))?;
            let r = match rows(
                session,
                ddl_sql::mysql_index_columns(&db_name, &table, &req.name, true),
            )
            .await
            {
                Ok(r) => r,
                // MySQL < 8.0.13 / MariaDB: no EXPRESSION column.
                Err(_) => {
                    rows(
                        session,
                        ddl_sql::mysql_index_columns(&db_name, &table, &req.name, false),
                    )
                    .await?
                }
            };
            let first = r.first().ok_or_else(|| not_found("Index", &req.name))?;
            let tq = if o.qualified {
                ddl_sql::mysql_qualified(&db_name, &table)
            } else {
                ddl_sql::my_ident(&table)
            };
            let cols: Vec<String> = r
                .iter()
                .map(|x| {
                    ddlgen::mysql_index_column(
                        cell(x, 1).as_deref(),
                        cell(x, 3).as_deref(),
                        cell(x, 4).as_deref(),
                    )
                })
                .collect();
            Ok(ddlgen::mysql_index_ddl(
                &tq,
                &req.name,
                &text(first, 0),
                &text(first, 2),
                &cols,
            ))
        }
        "sequence" => {
            // MariaDB sequences.
            let r = rows(session, show(MysqlObject::Sequence)).await?;
            let s = r
                .first()
                .and_then(|x| cell(x, 1))
                .ok_or_else(|| not_found("Sequence", &req.name))?;
            Ok(ddlgen::finish_statement(&s))
        }
        other => Err(AppError::new(format!(
            "Show DDL doesn't support '{}' objects on MySQL.",
            other
        ))),
    }
}

// ---------------------------------------------------------------------------
// SQLite
// ---------------------------------------------------------------------------

async fn sqlite_ddl(session: &Arc<Session>, req: &DdlRequest) -> AppResult<String> {
    let schema = req
        .schema
        .clone()
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "main".into());
    if req.kind == "index" {
        let r = rows(session, ddl_sql::sqlite_index_sql(&schema, &req.name)).await?;
        let row = r.first().ok_or_else(|| not_found("Index", &req.name))?;
        return Ok(match cell(row, 0) {
            Some(s) => ddlgen::finish_statement(&s),
            None => format!("-- {} is created automatically for a PRIMARY KEY or UNIQUE constraint of the table.\n", req.name),
        });
    }
    let r = rows(session, ddl_sql::sqlite_object_sql(&schema, &req.name)).await?;
    let main = r
        .first()
        .and_then(|x| cell(x, 0))
        .ok_or_else(|| not_found("Object", &req.name))?;
    let mut out = ddlgen::finish_statement(&main);
    let extra = rows(
        session,
        ddl_sql::sqlite_table_extras_sql(&schema, &req.name),
    )
    .await
    .unwrap_or_default();
    let ix: Vec<String> = extra
        .iter()
        .filter_map(|x| cell(x, 0))
        .filter(|s| {
            let up = s.trim_start().to_uppercase();
            let is_index = up.starts_with("CREATE INDEX") || up.starts_with("CREATE UNIQUE INDEX");
            req.options.indexes || !is_index
        })
        .map(|s| ddlgen::finish_statement(&s))
        .collect();
    if !ix.is_empty() {
        out.push('\n');
        out.push_str(&ix.join(""));
    }
    Ok(out)
}

// ---------------------------------------------------------------------------
// SQL Server
// ---------------------------------------------------------------------------

async fn ms_object(session: &Arc<Session>, schema: &str, name: &str) -> AppResult<(i64, String)> {
    let r = rows(session, ddl_sql::ms_object(schema, name)).await?;
    let row = r.first().ok_or_else(|| not_found("Object", name))?;
    let id = ddl_sql::parse_object_id(&text(row, 0)).ok_or_else(|| not_found("Object", name))?;
    Ok((id, text(row, 1)))
}

fn num(r: &[Option<String>], i: usize) -> i64 {
    text(r, i)
        .trim()
        .parse::<f64>()
        .map(|f| f as i64)
        .unwrap_or(0)
}

async fn ms_index_list(
    session: &Arc<Session>,
    id: i64,
    only: Option<&str>,
    constraints: bool,
) -> AppResult<Vec<(ddlgen::MsIndex, bool, bool)>> {
    let r = rows(session, ddl_sql::ms_index_list(id, only, constraints)).await?;
    let mut out: Vec<(ddlgen::MsIndex, bool, bool)> = Vec::new();
    for x in &r {
        let name = text(x, 0);
        if out.last().map(|(i, _, _)| i.name != name).unwrap_or(true) {
            out.push((
                ddlgen::MsIndex {
                    name: name.clone(),
                    unique: flag(x, 1),
                    type_desc: text(x, 2),
                    keys: Vec::new(),
                    included: Vec::new(),
                    filter: cell(x, 8),
                },
                flag(x, 3),
                flag(x, 4),
            ));
        }
        if let Some((ix, _, _)) = out.last_mut() {
            if flag(x, 5) {
                ix.included.push(text(x, 6));
            } else {
                ix.keys.push((text(x, 6), flag(x, 7)));
            }
        }
    }
    Ok(out)
}

async fn ms_ddl(session: &Arc<Session>, req: &DdlRequest, o: DdlOpts) -> AppResult<String> {
    let schema = req
        .schema
        .clone()
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "dbo".into());
    if req.kind == "index" {
        let table = req
            .table
            .clone()
            .ok_or_else(|| AppError::new("Show DDL of an index needs its table"))?;
        let (tid, _) = ms_object(session, &schema, &table).await?;
        let list = ms_index_list(session, tid, Some(&req.name), true).await?;
        let (ix, pk, uq) = list
            .into_iter()
            .next()
            .ok_or_else(|| not_found("Index", &req.name))?;
        let tq = ddlgen::ms_qname(&schema, &table, o.qualified);
        if pk || uq {
            return Ok(ddlgen::ms_key_constraint_ddl(&tq, &ix, pk));
        }
        return Ok(ddlgen::ms_index_ddl(&tq, &ix) + "\n");
    }
    let (id, otype) = ms_object(session, &schema, &req.name).await?;
    match otype.as_str() {
        "U" => ms_table(session, &schema, &req.name, id, o).await,
        "SO" => {
            let r = rows(session, ddl_sql::ms_sequence(id)).await?;
            let s = r.first().ok_or_else(|| not_found("Sequence", &req.name))?;
            let cache = if flag(s, 6) {
                Some(cell(s, 7).unwrap_or_default())
            } else {
                None
            };
            Ok(ddlgen::ms_sequence_ddl(
                &ddlgen::ms_qname(&schema, &req.name, o.qualified),
                &text(s, 0),
                &text(s, 1),
                &text(s, 2),
                &text(s, 3),
                &text(s, 4),
                flag(s, 5),
                cache.as_deref(),
            ))
        }
        _ => {
            let r = rows(session, ddl_sql::ms_definition(id)).await?;
            match r.first().and_then(|x| cell(x, 0)) {
                Some(def) => {
                    let mut s = def.trim().to_string();
                    s.push('\n');
                    let comments = if o.comments {
                        ms_comments(session, id).await
                    } else {
                        HashMap::new()
                    };
                    if let Some(c) = comments.get(&0) {
                        s.push_str(&ddlgen::ms_object_comment(&otype, c, &schema, &req.name));
                    }
                    Ok(s)
                }
                None => Ok(format!(
                    "-- The definition of {} isn't available: it is encrypted, or you lack the VIEW DEFINITION permission.\n",
                    req.name
                )),
            }
        }
    }
}

/// MS_Description values by minor_id (0 = the object, else the column id).
async fn ms_comments(session: &Arc<Session>, id: i64) -> HashMap<i64, String> {
    let r = rows(session, ddl_sql::ms_comments(id))
        .await
        .unwrap_or_default();
    r.iter()
        .filter_map(|x| Some((text(x, 0).parse::<i64>().ok()?, cell(x, 1)?)))
        .collect()
}

async fn ms_table(
    session: &Arc<Session>,
    schema: &str,
    name: &str,
    id: i64,
    o: DdlOpts,
) -> AppResult<String> {
    let cols = rows(session, ddl_sql::ms_table_columns(id)).await?;
    let comments = if o.comments {
        ms_comments(session, id).await
    } else {
        HashMap::new()
    };
    let columns: Vec<ddlgen::MsColumn> = cols
        .iter()
        .map(|r| {
            let col_id = text(r, 14).parse::<i64>().unwrap_or(-1);
            let coll = cell(r, 13);
            let db_coll = cell(r, 15);
            ddlgen::MsColumn {
                name: text(r, 0),
                type_text: ddlgen::ms_type(&text(r, 1), num(r, 2), num(r, 3), num(r, 4)),
                nullable: flag(r, 5),
                identity: if flag(r, 6) {
                    Some((text(r, 7), text(r, 8)))
                } else {
                    None
                },
                default_name: cell(r, 9),
                default_def: cell(r, 10),
                computed: cell(r, 11).map(|e| (e, flag(r, 12))),
                collation: coll.filter(|c| Some(c) != db_coll.as_ref()),
                comment: comments.get(&col_id).cloned(),
            }
        })
        .collect();
    let keys_rows = rows(session, ddl_sql::ms_table_keys(id))
        .await
        .unwrap_or_default();
    let mut keys: Vec<ddlgen::MsKey> = Vec::new();
    for x in &keys_rows {
        let n = text(x, 0);
        if keys.last().map(|k| k.name != n).unwrap_or(true) {
            keys.push(ddlgen::MsKey {
                name: n,
                kind: text(x, 1),
                type_desc: text(x, 2),
                cols: Vec::new(),
            });
        }
        if let Some(k) = keys.last_mut() {
            k.cols.push((text(x, 3), flag(x, 4)));
        }
    }
    let fk_rows = rows(session, ddl_sql::ms_table_fks(id))
        .await
        .unwrap_or_default();
    let mut fks: Vec<ddlgen::MsFk> = Vec::new();
    for x in &fk_rows {
        let n = text(x, 0);
        if fks.last().map(|f| f.name != n).unwrap_or(true) {
            fks.push(ddlgen::MsFk {
                name: n,
                ref_schema: text(x, 2),
                ref_table: text(x, 3),
                on_delete: text(x, 5),
                on_update: text(x, 6),
                ..Default::default()
            });
        }
        if let Some(f) = fks.last_mut() {
            f.cols.push(text(x, 1));
            f.ref_cols.push(text(x, 4));
        }
    }
    let checks: Vec<(String, String)> = rows(session, ddl_sql::ms_table_checks(id))
        .await
        .unwrap_or_default()
        .iter()
        .map(|x| (text(x, 0), text(x, 1)))
        .collect();
    let indexes: Vec<ddlgen::MsIndex> = if o.indexes {
        ms_index_list(session, id, None, false)
            .await
            .unwrap_or_default()
            .into_iter()
            .map(|(i, _, _)| i)
            .collect()
    } else {
        Vec::new()
    };
    let t = ddlgen::MsTable {
        schema,
        name,
        columns: &columns,
        keys: &keys,
        fks: &fks,
        checks: &checks,
        indexes: &indexes,
        comment: comments.get(&0).cloned(),
    };
    Ok(ddlgen::ms_table_ddl(&t, o))
}

// ---------------------------------------------------------------------------
// Table extras for the table designer
// ---------------------------------------------------------------------------

/// What the table designer needs beyond the explorer's introspection.
#[derive(Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct TableExtras {
    /// Column comments by column name.
    pub comments: HashMap<String, String>,
    /// SQL Server: default constraint name by column name.
    pub default_constraints: HashMap<String, String>,
    /// MySQL AUTO_INCREMENT columns; PostgreSQL / SQL Server identity columns.
    pub auto_increment: Vec<String>,
    /// Foreign key name → ON DELETE action ("CASCADE", "SET NULL", … ; "NO ACTION" omitted).
    pub fk_on_delete: HashMap<String, String>,
    /// SQLite: the table's CREATE statement (kept for the copy-table rebuild).
    pub create_sql: Option<String>,
    /// Table comment.
    pub table_comment: Option<String>,
}

pub async fn table_extras(
    state: &AppState,
    session_id: String,
    schema: Option<String>,
    table: String,
) -> AppResult<TableExtras> {
    let session = state.sessions.get(&session_id)?;
    let d = session.config.driver;
    let mut x = TableExtras::default();
    match d {
        Driver::Postgres => {
            let s = schema.unwrap_or_else(|| "public".into());
            let version = pg_version(&session).await;
            if let Ok(r) = rows(&session, ddl_sql::pg_extras_columns(&s, &table, version)).await {
                for r in &r {
                    if let Some(c) = cell(r, 1) {
                        x.comments.insert(text(r, 0), c);
                    }
                    if matches!(text(r, 2).as_str(), "a" | "d") {
                        x.auto_increment.push(text(r, 0));
                    }
                }
            }
            if let Ok(r) = rows(&session, ddl_sql::pg_extras_fk_actions(&s, &table)).await {
                for r in &r {
                    let a = match text(r, 1).as_str() {
                        "r" => "RESTRICT",
                        "c" => "CASCADE",
                        "n" => "SET NULL",
                        "d" => "SET DEFAULT",
                        _ => continue,
                    };
                    x.fk_on_delete.insert(text(r, 0), a.into());
                }
            }
            if let Ok(r) = rows(&session, ddl_sql::pg_extras_table_comment(&s, &table)).await {
                x.table_comment = r.first().and_then(|y| cell(y, 0));
            }
        }
        Driver::Mysql => {
            let db_name = match schema.filter(|s| !s.is_empty()) {
                Some(s) => s,
                None => rows(&session, db::catalog::MYSQL_DATABASE.into())
                    .await?
                    .first()
                    .and_then(|y| cell(y, 0))
                    .unwrap_or_default(),
            };
            if let Ok(r) = rows(&session, ddl_sql::mysql_extras_columns(&db_name, &table)).await {
                for r in &r {
                    if let Some(c) = cell(r, 1).filter(|c| !c.is_empty()) {
                        x.comments.insert(text(r, 0), c);
                    }
                    if text(r, 2).to_lowercase().contains("auto_increment") {
                        x.auto_increment.push(text(r, 0));
                    }
                }
            }
            if let Ok(r) = rows(&session, ddl_sql::mysql_extras_fk_rules(&db_name, &table)).await {
                for r in &r {
                    let a = text(r, 1).to_uppercase();
                    if !a.is_empty() && a != "NO ACTION" {
                        x.fk_on_delete.insert(text(r, 0), a);
                    }
                }
            }
            if let Ok(r) = rows(
                &session,
                ddl_sql::mysql_extras_table_comment(&db_name, &table),
            )
            .await
            {
                x.table_comment = r.first().and_then(|y| cell(y, 0)).filter(|c| !c.is_empty());
            }
        }
        Driver::Mssql => {
            let s = schema.unwrap_or_else(|| "dbo".into());
            if let Ok((id, _)) = ms_object(&session, &s, &table).await {
                let names = rows(&session, ddl_sql::ms_extras_columns(id))
                    .await
                    .unwrap_or_default();
                let comments = ms_comments(&session, id).await;
                for r in &names {
                    let cid = text(r, 0).parse::<i64>().unwrap_or(-1);
                    if let Some(c) = comments.get(&cid) {
                        x.comments.insert(text(r, 1), c.clone());
                    }
                    if let Some(dc) = cell(r, 2) {
                        x.default_constraints.insert(text(r, 1), dc);
                    }
                    if flag(r, 3) {
                        x.auto_increment.push(text(r, 1));
                    }
                }
                x.table_comment = comments.get(&0).cloned();
                if let Ok(r) = rows(&session, ddl_sql::ms_extras_fk_actions(id)).await {
                    for r in &r {
                        let a = text(r, 1).replace('_', " ").to_uppercase();
                        if !a.is_empty() && a != "NO ACTION" {
                            x.fk_on_delete.insert(text(r, 0), a);
                        }
                    }
                }
            }
        }
        Driver::Sqlite => {
            let s = schema
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| "main".into());
            if let Ok(r) = rows(&session, ddl_sql::sqlite_create_table_sql(&s, &table)).await {
                x.create_sql = r.first().and_then(|y| cell(y, 0));
                if let Some(sql) = &x.create_sql {
                    if sql.to_uppercase().contains("AUTOINCREMENT") {
                        // The INTEGER PRIMARY KEY column is the AUTOINCREMENT one; the frontend knows the PK.
                        x.auto_increment.push("*".into());
                    }
                }
            }
        }
        Driver::Redis | Driver::Kafka => {}
    }
    Ok(x)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn args_normalize() {
        assert_eq!(norm_args("(p_order_id bigint)"), "p_order_id bigint");
        assert_eq!(norm_args("a  integer, b text"), "a integer, b text");
    }
}
