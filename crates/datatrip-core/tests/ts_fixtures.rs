//! Executes the SQL the TypeScript generators produce (`target/sql-fixtures/*.jsonl`, written by
//! `node scripts/emit-sql-fixtures.mjs`) against real databases. Contract: docs/sql-safety.md
//! ("Fixture executor"). The directory is `$DATATRIP_SQL_FIXTURES`, else `../../target/sql-fixtures`
//! relative to this crate. Lines for a dialect without a configured server are skipped (SQLite always runs).
//!
//! Per line: a fresh namespace (PostgreSQL schema on the search_path, MySQL / SQL Server database, SQLite
//! file), the standard fixture when `"fixture": "standard"`, then `setup`, `sql` and `verify` in order on ONE
//! auto-commit connection. `expect: "ok"`: every `sql` statement succeeds; `{"error": s}`: one fails with a
//! message containing `s` (statements after it don't run). After a failing statement a ROLLBACK is sent
//! (its own error ignored) so a transaction the statements opened can't block `verify`. `verify` rows are
//! compared as text (NULL = null, numbers in JSON form, booleans true / false), in order. `unchanged`: the
//! listed tables ("*": every table of the namespace) have the same rows afterwards. `rollback: true`: `sql`
//! runs between BEGIN and ROLLBACK, and every table must be unchanged afterwards. `when: {sql, rows}` (v0.24): the
//! line runs only on servers where that probe returns exactly those rows (others count as "not applicable").
//! 0.7.0: `__datatrip_ns__` in `setup` / `sql` / `verify` is replaced with the namespace's name (PostgreSQL schema,
//! MySQL database), for scripts that name their target (schema-compare migrations: `USE`, `SET search_path`).

mod common;

use common::*;
use datatrip_core::db::{self, DbConn};
use datatrip_core::model::TableKind;
use futures::StreamExt;
use serde_json::Value;
use std::collections::BTreeMap;
use std::path::PathBuf;

struct Case {
    origin: String,
    id: String,
    dialect: String,
    v: Value,
}

fn fixtures_dir() -> PathBuf {
    match std::env::var("DATATRIP_SQL_FIXTURES") {
        Ok(d) if !d.trim().is_empty() => PathBuf::from(d),
        _ => PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../target/sql-fixtures"),
    }
}

fn load() -> Result<Vec<Case>, String> {
    let dir = fixtures_dir();
    let entries = match std::fs::read_dir(&dir) {
        Ok(e) => e,
        Err(_) => return Ok(Vec::new()),
    };
    let mut files: Vec<PathBuf> = entries
        .filter_map(|e| e.ok().map(|e| e.path()))
        .filter(|p| p.extension().is_some_and(|x| x == "jsonl"))
        .collect();
    files.sort();
    let mut out = Vec::new();
    for f in files {
        let text = std::fs::read_to_string(&f).map_err(|e| format!("{}: {}", f.display(), e))?;
        for (i, line) in text.lines().enumerate() {
            if line.trim().is_empty() {
                continue;
            }
            let origin = format!(
                "{}:{}",
                f.file_name().unwrap_or_default().to_string_lossy(),
                i + 1
            );
            let v: Value = serde_json::from_str(line)
                .map_err(|e| format!("{}: invalid JSON: {}", origin, e))?;
            let id = v["id"]
                .as_str()
                .ok_or_else(|| format!("{}: no id", origin))?
                .to_string();
            let dialect = v["dialect"]
                .as_str()
                .ok_or_else(|| format!("{}: no dialect", origin))?
                .to_string();
            if !["postgres", "mysql", "mariadb", "mssql", "sqlite"].contains(&dialect.as_str()) {
                return Err(format!("{}: unknown dialect {}", origin, dialect));
            }
            out.push(Case {
                origin,
                id,
                dialect,
                v,
            });
        }
    }
    Ok(out)
}

fn strings(v: &Value, key: &str) -> Result<Vec<String>, String> {
    match &v[key] {
        Value::Null => Ok(Vec::new()),
        Value::Array(a) => a
            .iter()
            .map(|x| {
                x.as_str()
                    .map(str::to_string)
                    .ok_or_else(|| format!("`{}` must be an array of strings", key))
            })
            .collect(),
        _ => Err(format!("`{}` must be an array of strings", key)),
    }
}

/// A cell as the contract compares it.
fn text(v: &Value) -> Option<String> {
    db::value_to_opt_string(v)
}

async fn rows_of(conn: &mut DbConn, sql: &str) -> Result<Vec<Vec<Option<String>>>, String> {
    let r = conn.execute(sql, 100_000).await.map_err(|e| e.message)?;
    Ok(r.rows
        .iter()
        .map(|row| row.iter().map(text).collect())
        .collect())
}

async fn tables_of(ns: &Ns, conn: &mut DbConn) -> Result<Vec<String>, String> {
    let schemas = conn.introspect().await.map_err(|e| e.message)?;
    Ok(schemas
        .into_iter()
        .find(|s| s.name.eq_ignore_ascii_case(&ns.catalog_schema))
        .map(|s| {
            s.tables
                .into_iter()
                .filter(|t| t.kind == TableKind::Table)
                .map(|t| t.name)
                .collect()
        })
        .unwrap_or_default())
}

async fn snap(
    ns: &Ns,
    conn: &mut DbConn,
    tables: &[String],
) -> Result<BTreeMap<String, Rows>, String> {
    let mut out = BTreeMap::new();
    for t in tables {
        let mut rows = rows_of(conn, &format!("SELECT * FROM {}", ns.q(t)))
            .await
            .map_err(|e| format!("reading {}: {}", t, e))?;
        rows.sort();
        out.insert(t.clone(), rows);
    }
    Ok(out)
}

/// Expected rows of a `verify` / `when` item, as the contract compares them.
fn want_rows(c: &Value) -> Result<Vec<Vec<Option<String>>>, String> {
    Ok(c["rows"]
        .as_array()
        .ok_or("rows must be an array")?
        .iter()
        .map(|r| {
            r.as_array()
                .map(|cells| cells.iter().map(text).collect())
                .unwrap_or_default()
        })
        .collect())
}

/// `when: {sql, rows}` (v0.24): the line only applies to servers where the probe returns exactly these rows
/// (e.g. pg_stat_statements installed or not). Ok(false) = skipped on this server.
async fn applies(ns: &Ns, case: &Case) -> Result<bool, String> {
    let w = &case.v["when"];
    if w.is_null() {
        return Ok(true);
    }
    let sql = w["sql"].as_str().ok_or("when.sql must be a string")?;
    let want = want_rows(w)?;
    let mut conn = ns.conn().await;
    let got = rows_of(&mut conn, sql)
        .await
        .map_err(|e| format!("when failed: {}\n  {}", e, sql));
    conn.close().await;
    Ok(got? == want)
}

/// The namespace placeholder of a line's statements.
const NS_PLACEHOLDER: &str = "__datatrip_ns__";

async fn run_in(ns: &Ns, case: &Case) -> Result<(), String> {
    let v = &case.v;
    let sub = |s: &str| s.replace(NS_PLACEHOLDER, &ns.catalog_schema);
    let mut conn = ns.conn().await;
    match v["fixture"].as_str().unwrap_or("none") {
        "standard" => {
            seed(ns, &mut conn).await;
        }
        "none" => {}
        other => return Err(format!("unknown fixture {}", other)),
    }
    for s in strings(v, "setup")? {
        let s = sub(&s);
        conn.execute(&s, 100_000)
            .await
            .map_err(|e| format!("setup failed: {}\n  {}", e.message, s))?;
    }
    let rollback = v["rollback"].as_bool().unwrap_or(false);
    let watch: Vec<String> = match &v["unchanged"] {
        Value::String(s) if s == "*" => tables_of(ns, &mut conn).await?,
        Value::Array(a) => a
            .iter()
            .filter_map(|x| x.as_str().map(str::to_string))
            .collect(),
        Value::Null if rollback => tables_of(ns, &mut conn).await?,
        Value::Null => Vec::new(),
        _ => return Err("`unchanged` must be \"*\" or an array of table names".into()),
    };
    let before = snap(ns, &mut conn, &watch).await?;
    let d = ns.driver();
    if rollback {
        conn.run_simple(db::begin_sql(d))
            .await
            .map_err(|e| e.message)?;
    }
    let mut failure: Option<(String, String)> = None;
    for s in strings(v, "sql")? {
        let s = sub(&s);
        if let Err(e) = conn.execute(&s, 100_000).await {
            failure = Some((s, e.message));
            break;
        }
    }
    if rollback || failure.is_some() {
        let _ = conn.run_simple(db::rollback_sql(d)).await;
    }
    match &v["expect"] {
        Value::String(s) if s == "ok" => {
            if let Some((s, m)) = &failure {
                return Err(format!("statement failed: {}\n  {}", m, s));
            }
        }
        Value::Object(o) => {
            let want = o
                .get("error")
                .and_then(Value::as_str)
                .ok_or("expect.error must be a string")?;
            match &failure {
                None => {
                    return Err(format!(
                        "expected an error containing {:?}, every statement ran",
                        want
                    ))
                }
                Some((_, m)) if !m.contains(want) => {
                    return Err(format!(
                        "expected an error containing {:?}, got: {}",
                        want, m
                    ))
                }
                _ => {}
            }
        }
        _ => return Err("`expect` must be \"ok\" or {\"error\": …}".into()),
    }
    if let Value::Array(checks) = &v["verify"] {
        for c in checks {
            let sql = &sub(c["sql"].as_str().ok_or("verify.sql must be a string")?);
            let want = want_rows(c).map_err(|e| format!("verify.{}", e))?;
            let got = rows_of(&mut conn, sql)
                .await
                .map_err(|e| format!("verify failed: {}\n  {}", e, sql))?;
            if got != want {
                return Err(format!(
                    "verify mismatch\n  {}\n  want {:?}\n  got  {:?}",
                    sql, want, got
                ));
            }
        }
    }
    let after = snap(ns, &mut conn, &watch).await?;
    if after != before {
        let changed: Vec<&String> = watch
            .iter()
            .filter(|t| after.get(*t) != before.get(*t))
            .collect();
        return Err(format!("tables changed: {:?}", changed));
    }
    conn.close().await;
    Ok(())
}

/// Ok(false): the line's `when` probe didn't match this server (skipped).
async fn run_case(t: &Target, case: &Case) -> Result<bool, String> {
    let ns = Ns::create(t).await;
    let r = match applies(&ns, case).await {
        Ok(true) => run_in(&ns, case).await.map(|_| true),
        other => other,
    };
    ns.drop().await;
    r
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn typescript_generated_sql_runs_as_expected() {
    let cases = match load() {
        Ok(c) => c,
        Err(e) => panic!("SQL fixtures: {}", e),
    };
    if cases.is_empty() {
        eprintln!(
            "no TS SQL fixtures in {} (run `node scripts/emit-sql-fixtures.mjs`)",
            fixtures_dir().display()
        );
        return;
    }
    let all = targets();
    let mut jobs: Vec<(Target, &Case)> = Vec::new();
    let mut skipped = 0usize;
    for c in &cases {
        let matching: Vec<&Target> = all.iter().filter(|t| t.engine.key() == c.dialect).collect();
        if matching.is_empty() {
            skipped += 1;
        }
        for t in matching {
            jobs.push((t.clone(), c));
        }
    }
    let total = jobs.len();
    let results: Vec<(String, Result<bool, String>)> = futures::stream::iter(jobs)
        .map(|(t, c)| async move {
            let label = format!("{} [{}] ({})", c.id, t.label, c.origin);
            (label, run_case(&t, c).await)
        })
        .buffer_unordered(6)
        .collect()
        .await;
    let not_applicable = results
        .iter()
        .filter(|(_, r)| matches!(r, Ok(false)))
        .count();
    let failures: Vec<String> = results
        .into_iter()
        .filter_map(|(label, r)| r.err().map(|e| format!("{}: {}", label, e)))
        .collect();
    eprintln!(
        "TS SQL fixtures: {} run, {} failed, {} lines skipped (no server for their dialect), {} not applicable (`when`)",
        total - not_applicable,
        failures.len(),
        skipped,
        not_applicable
    );
    assert!(
        failures.is_empty(),
        "{} TS SQL fixture(s) failed:\n{}",
        failures.len(),
        failures.join("\n\n")
    );
}
