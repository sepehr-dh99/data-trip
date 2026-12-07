//! Shared harness of the SQL safety integration tests (see docs/sql-safety.md).
//!
//! Targets: SQLite always (a temporary file); PostgreSQL / MySQL / MariaDB / SQL Server when
//! `DATATRIP_TEST_PG_URL`, `DATATRIP_TEST_MYSQL_URL`, `DATATRIP_TEST_MARIADB_URL`, `DATATRIP_TEST_MSSQL_URL`
//! are set (`scheme://user[:password]@host[:port]/database`, several URLs separated by spaces). Every
//! test case works in a fresh namespace (PostgreSQL schema, MySQL / SQL Server database, SQLite file)
//! holding the standard fixture of docs/sql-fixture-schema.json, and checks what changed through snapshots
//! of every table and the catalog.
#![allow(dead_code)]

use datatrip_core::db::{self, DbConn};
use datatrip_core::model::{ConnectionConfig, Driver, SchemaNode};
use datatrip_core::store::Store;
use datatrip_core::AppState;
use serde_json::{json, Value};
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Engine {
    Postgres,
    Mysql,
    Mariadb,
    Mssql,
    Sqlite,
}

impl Engine {
    pub fn driver(self) -> Driver {
        match self {
            Engine::Postgres => Driver::Postgres,
            Engine::Mysql | Engine::Mariadb => Driver::Mysql,
            Engine::Mssql => Driver::Mssql,
            Engine::Sqlite => Driver::Sqlite,
        }
    }

    /// Dialect name of docs/sql-fixture-schema.json and the TS fixtures.
    pub fn key(self) -> &'static str {
        match self {
            Engine::Postgres => "postgres",
            Engine::Mysql => "mysql",
            Engine::Mariadb => "mariadb",
            Engine::Mssql => "mssql",
            Engine::Sqlite => "sqlite",
        }
    }

    pub fn is_mysql(self) -> bool {
        matches!(self, Engine::Mysql | Engine::Mariadb)
    }
}

/// A database server (or SQLite) the tests run against.
#[derive(Clone, Debug)]
pub struct Target {
    pub engine: Engine,
    /// Shown in failures, e.g. `postgres@127.0.0.1:55432`.
    pub label: String,
    pub host: String,
    pub port: u16,
    pub user: String,
    pub password: Option<String>,
    pub database: Option<String>,
}

fn percent_decode(s: &str) -> String {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'%' && i + 2 < b.len() {
            let hex = std::str::from_utf8(&b[i + 1..i + 3]).ok();
            if let Some(v) = hex.and_then(|h| u8::from_str_radix(h, 16).ok()) {
                out.push(v);
                i += 3;
                continue;
            }
        }
        out.push(b[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// `scheme://user[:password]@host[:port][/database]`
pub fn parse_url(engine: Engine, url: &str) -> Target {
    let rest = url.split_once("://").map(|(_, r)| r).unwrap_or(url);
    let (auth, hostpart) = match rest.rsplit_once('@') {
        Some((a, h)) => (Some(a), h),
        None => (None, rest),
    };
    let (user, password) = match auth {
        Some(a) => match a.split_once(':') {
            Some((u, p)) => (percent_decode(u), Some(percent_decode(p))),
            None => (percent_decode(a), None),
        },
        None => (String::new(), None),
    };
    let (hostport, database) = match hostpart.split_once('/') {
        Some((h, d)) if !d.is_empty() => (h, Some(percent_decode(d))),
        Some((h, _)) => (h, None),
        None => (hostpart, None),
    };
    let default_port = match engine {
        Engine::Postgres => 5432,
        Engine::Mysql | Engine::Mariadb => 3306,
        Engine::Mssql => 1433,
        Engine::Sqlite => 0,
    };
    let (host, port) = match hostport.rsplit_once(':') {
        Some((h, p)) => (h.to_string(), p.parse().unwrap_or(default_port)),
        None => (hostport.to_string(), default_port),
    };
    Target {
        engine,
        label: format!("{}@{}:{}", engine.key(), host, port),
        host,
        port,
        user,
        password: password.filter(|p| !p.is_empty()),
        database,
    }
}

/// SQLite plus every server named by the environment.
pub fn targets() -> Vec<Target> {
    let mut out = vec![Target {
        engine: Engine::Sqlite,
        label: "sqlite".into(),
        host: String::new(),
        port: 0,
        user: String::new(),
        password: None,
        database: None,
    }];
    for (engine, var) in [
        (Engine::Postgres, "DATATRIP_TEST_PG_URL"),
        (Engine::Mysql, "DATATRIP_TEST_MYSQL_URL"),
        (Engine::Mariadb, "DATATRIP_TEST_MARIADB_URL"),
        (Engine::Mssql, "DATATRIP_TEST_MSSQL_URL"),
    ] {
        if let Ok(v) = std::env::var(var) {
            for url in v.split_whitespace() {
                out.push(parse_url(engine, url));
            }
        }
    }
    out
}

pub fn targets_of(engines: &[Engine]) -> Vec<Target> {
    targets()
        .into_iter()
        .filter(|t| engines.contains(&t.engine))
        .collect()
}

/// A unique lower-case name.
pub fn unique(prefix: &str) -> String {
    format!(
        "{}_{}",
        prefix,
        &uuid::Uuid::new_v4().simple().to_string()[..12]
    )
}

pub fn temp_dir() -> PathBuf {
    let d = std::env::temp_dir().join(unique("datatrip_sql_test"));
    std::fs::create_dir_all(&d).expect("temp dir");
    d
}

/// A connection configuration (camelCase wire form) for the target.
pub fn config(
    t: &Target,
    database: Option<&str>,
    file: Option<&Path>,
    read_only: bool,
) -> ConnectionConfig {
    let mut v = json!({
        "id": unique("conn"),
        "name": format!("test {}", t.label),
        "driver": t.engine.driver(),
        "readOnly": read_only,
    });
    if t.engine == Engine::Sqlite {
        v["filePath"] = json!(file.map(|f| f.to_string_lossy().into_owned()));
    } else {
        v["host"] = json!(t.host);
        v["port"] = json!(t.port);
        v["username"] = json!(t.user);
        v["database"] = json!(database.map(str::to_string).or_else(|| t.database.clone()));
        if t.engine == Engine::Mssql {
            v["trustServerCertificate"] = json!(true);
        }
    }
    serde_json::from_value(v).expect("connection config")
}

pub async fn connect(cfg: &ConnectionConfig, password: Option<&str>) -> DbConn {
    match db::connect(cfg, password, false).await {
        Ok(c) => c.conn,
        Err(e) => panic!("connect {}: {}", cfg.name, e.message),
    }
}

pub async fn exec(conn: &mut DbConn, sql: &str) {
    if let Err(e) = conn.execute(sql, 100_000).await {
        panic!("{} failed: {}", sql, e.message);
    }
}

// ---------------------------------------------------------------------------
// Namespaces
// ---------------------------------------------------------------------------

/// A fresh schema (PostgreSQL), database (MySQL / SQL Server) or file (SQLite) for one test case.
pub struct Ns {
    pub target: Target,
    pub name: String,
    /// Schema to qualify table names with (PostgreSQL: the namespace; MySQL: its database; SQL Server: dbo;
    /// SQLite: none).
    pub schema: Option<String>,
    /// Schema name introspection reports for the namespace.
    pub catalog_schema: String,
    pub cfg: ConnectionConfig,
    pub dir: PathBuf,
}

impl Ns {
    pub fn driver(&self) -> Driver {
        self.target.engine.driver()
    }

    pub fn engine(&self) -> Engine {
        self.target.engine
    }

    pub fn password(&self) -> Option<&str> {
        self.target.password.as_deref()
    }

    /// Admin connection to the target's own database.
    pub async fn admin(&self) -> DbConn {
        let admin_file = self.dir.join("admin.db");
        let cfg = config(&self.target, None, Some(admin_file.as_path()), false);
        connect(&cfg, self.password()).await
    }

    pub async fn create(t: &Target) -> Ns {
        let name = unique("dt");
        let dir = temp_dir();
        let (schema, catalog_schema, cfg) = match t.engine {
            Engine::Sqlite => {
                let file = dir.join(format!("{}.db", name));
                std::fs::File::create(&file).expect("sqlite file");
                std::fs::File::create(dir.join("admin.db")).expect("sqlite admin file");
                (
                    None,
                    "main".to_string(),
                    config(t, None, Some(file.as_path()), false),
                )
            }
            Engine::Postgres => (
                Some(name.clone()),
                name.clone(),
                config(t, None, None, false),
            ),
            Engine::Mysql | Engine::Mariadb => (
                Some(name.clone()),
                name.clone(),
                config(t, Some(name.as_str()), None, false),
            ),
            Engine::Mssql => (
                Some("dbo".to_string()),
                "dbo".to_string(),
                config(t, Some(name.as_str()), None, false),
            ),
        };
        let ns = Ns {
            target: t.clone(),
            name: name.clone(),
            schema,
            catalog_schema,
            cfg,
            dir,
        };
        if t.engine != Engine::Sqlite {
            let mut admin = ns.admin().await;
            let sql = match t.engine {
                Engine::Postgres => format!("CREATE SCHEMA \"{}\"", name),
                Engine::Mysql | Engine::Mariadb => format!(
                    "CREATE DATABASE `{}` CHARACTER SET utf8mb4 COLLATE utf8mb4_bin",
                    name
                ),
                _ => format!("CREATE DATABASE [{}]", name),
            };
            exec(&mut admin, &sql).await;
            admin.close().await;
        }
        ns
    }

    /// A connection into the namespace (PostgreSQL: search_path set to it).
    pub async fn conn(&self) -> DbConn {
        self.conn_with(&self.cfg).await
    }

    pub async fn conn_with(&self, cfg: &ConnectionConfig) -> DbConn {
        let mut c = connect(cfg, self.password()).await;
        if self.engine() == Engine::Postgres {
            exec(&mut c, &format!("SET search_path TO \"{}\"", self.name)).await;
        }
        c
    }

    /// `cfg` with read-only set.
    pub fn read_only_cfg(&self) -> ConnectionConfig {
        let mut c = self.cfg.clone();
        c.read_only = true;
        c
    }

    pub fn q(&self, table: &str) -> String {
        db::qualified_name(self.driver(), self.schema.as_deref(), table)
    }

    pub fn ident(&self, name: &str) -> String {
        db::quote_ident(self.driver(), name)
    }

    pub async fn drop(self) {
        if self.engine() != Engine::Sqlite {
            let mut admin = self.admin().await;
            let sql = match self.engine() {
                Engine::Postgres => format!("DROP SCHEMA \"{}\" CASCADE", self.name),
                Engine::Mysql | Engine::Mariadb => format!("DROP DATABASE `{}`", self.name),
                _ => format!(
                    "ALTER DATABASE [{0}] SET SINGLE_USER WITH ROLLBACK IMMEDIATE; DROP DATABASE [{0}]",
                    self.name
                ),
            };
            let _ = admin.execute(&sql, 1).await;
            admin.close().await;
        }
        let _ = std::fs::remove_dir_all(&self.dir);
    }
}

// ---------------------------------------------------------------------------
// The standard fixture (docs/sql-fixture-schema.json)
// ---------------------------------------------------------------------------

pub struct FixtureColumn {
    pub name: String,
    pub kind: String,
    pub nullable: bool,
    pub types: BTreeMap<String, String>,
}

pub struct FixtureTable {
    pub name: String,
    pub primary_key: Vec<String>,
    pub columns: Vec<FixtureColumn>,
    pub rows: Vec<Vec<Value>>,
}

impl FixtureTable {
    pub fn col_type(&self, engine: Engine, col: &str) -> String {
        self.columns
            .iter()
            .find(|c| c.name == col)
            .and_then(|c| c.types.get(engine.key()).cloned())
            .unwrap_or_default()
    }
}

pub fn fixture_schema_path() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../../docs/sql-fixture-schema.json")
}

pub fn fixture() -> Vec<FixtureTable> {
    let text =
        std::fs::read_to_string(fixture_schema_path()).expect("docs/sql-fixture-schema.json");
    let v: Value = serde_json::from_str(&text).expect("fixture JSON");
    let tables = v["tables"].as_array().expect("tables");
    tables
        .iter()
        .map(|t| FixtureTable {
            name: t["name"].as_str().expect("name").to_string(),
            primary_key: t["primaryKey"]
                .as_array()
                .expect("primaryKey")
                .iter()
                .map(|k| k.as_str().expect("key").to_string())
                .collect(),
            columns: t["columns"]
                .as_array()
                .expect("columns")
                .iter()
                .map(|c| FixtureColumn {
                    name: c["name"].as_str().expect("column name").to_string(),
                    kind: c["kind"].as_str().expect("kind").to_string(),
                    nullable: c["nullable"].as_bool().unwrap_or(true),
                    types: c["types"]
                        .as_object()
                        .expect("types")
                        .iter()
                        .map(|(k, v)| (k.clone(), v.as_str().expect("type").to_string()))
                        .collect(),
                })
                .collect(),
            rows: t["rows"]
                .as_array()
                .expect("rows")
                .iter()
                .map(|r| r.as_array().expect("row").clone())
                .collect(),
        })
        .collect()
}

/// A string literal for the engine (only used for fixture seeding and test statements).
pub fn str_lit(engine: Engine, s: &str) -> String {
    match engine {
        Engine::Postgres if s.contains('\\') => {
            format!("E'{}'", s.replace('\\', "\\\\").replace('\'', "''"))
        }
        Engine::Mysql | Engine::Mariadb => {
            format!("'{}'", s.replace('\\', "\\\\").replace('\'', "''"))
        }
        Engine::Mssql => format!("N'{}'", s.replace('\'', "''")),
        _ => format!("'{}'", s.replace('\'', "''")),
    }
}

/// A literal of a fixture value for a column kind.
pub fn literal(engine: Engine, kind: &str, v: &Value) -> String {
    match v {
        Value::Null => "NULL".into(),
        Value::Bool(b) => {
            let (t, f) = if engine == Engine::Postgres {
                ("TRUE", "FALSE")
            } else {
                ("1", "0")
            };
            (if *b { t } else { f }).to_string()
        }
        Value::Number(n) => n.to_string(),
        Value::String(s) => match kind {
            "decimal" => s.clone(),
            "binary" => match engine {
                Engine::Postgres => format!("decode('{}', 'hex')", s),
                Engine::Mssql => format!("0x{}", s),
                _ => format!("X'{}'", s),
            },
            _ => str_lit(engine, s),
        },
        other => str_lit(engine, &other.to_string()),
    }
}

pub fn create_table_sql(ns: &Ns, t: &FixtureTable) -> String {
    let e = ns.engine();
    let mut defs: Vec<String> = t
        .columns
        .iter()
        .map(|c| {
            format!(
                "{} {}{}",
                ns.ident(&c.name),
                c.types.get(e.key()).expect("type for dialect"),
                if c.nullable { "" } else { " NOT NULL" }
            )
        })
        .collect();
    if !t.primary_key.is_empty() {
        let k: Vec<String> = t.primary_key.iter().map(|k| ns.ident(k)).collect();
        defs.push(format!("PRIMARY KEY ({})", k.join(", ")));
    }
    format!("CREATE TABLE {} ({})", ns.q(&t.name), defs.join(", "))
}

pub fn insert_row_sql(ns: &Ns, t: &FixtureTable, row: &[Value]) -> String {
    let e = ns.engine();
    let cols: Vec<String> = t.columns.iter().map(|c| ns.ident(&c.name)).collect();
    let vals: Vec<String> = t
        .columns
        .iter()
        .zip(row)
        .map(|(c, v)| literal(e, &c.kind, v))
        .collect();
    format!(
        "INSERT INTO {} ({}) VALUES ({})",
        ns.q(&t.name),
        cols.join(", "),
        vals.join(", ")
    )
}

/// Creates and fills every fixture table in the namespace.
pub async fn seed(ns: &Ns, conn: &mut DbConn) -> Vec<FixtureTable> {
    let tables = fixture();
    for t in &tables {
        exec(conn, &create_table_sql(ns, t)).await;
        for r in &t.rows {
            exec(conn, &insert_row_sql(ns, t, r)).await;
        }
    }
    tables
}

/// A fresh namespace with the standard fixture, and a connection into it.
pub async fn fixture_ns(t: &Target) -> (Ns, DbConn, Vec<FixtureTable>) {
    let ns = Ns::create(t).await;
    let mut conn = ns.conn().await;
    let tables = seed(&ns, &mut conn).await;
    (ns, conn, tables)
}

// ---------------------------------------------------------------------------
// Snapshots
// ---------------------------------------------------------------------------

pub type Rows = Vec<Vec<Option<String>>>;

/// Every row of a table as text, sorted (independent of the server's row order).
pub async fn table_rows(ns: &Ns, conn: &mut DbConn, table: &str) -> Rows {
    let r = match conn
        .execute(&format!("SELECT * FROM {}", ns.q(table)), 1_000_000)
        .await
    {
        Ok(r) => r,
        Err(e) => panic!("[{}] reading {}: {}", ns.target.label, table, e.message),
    };
    let mut rows: Rows = r
        .rows
        .iter()
        .map(|row| row.iter().map(db::value_to_opt_string).collect())
        .collect();
    rows.sort();
    rows
}

/// The rows of every listed table.
pub async fn snapshot(ns: &Ns, conn: &mut DbConn, tables: &[String]) -> BTreeMap<String, Rows> {
    let mut out = BTreeMap::new();
    for t in tables {
        out.insert(t.clone(), table_rows(ns, conn, t).await);
    }
    out
}

pub fn table_names(tables: &[FixtureTable]) -> Vec<String> {
    tables.iter().map(|t| t.name.clone()).collect()
}

/// The namespace's schema node from introspection (tables, columns, keys, indexes).
pub async fn catalog(ns: &Ns, conn: &mut DbConn) -> SchemaNode {
    let schemas = match conn.introspect().await {
        Ok(s) => s,
        Err(e) => panic!("[{}] introspect: {}", ns.target.label, e.message),
    };
    schemas
        .into_iter()
        .find(|s| s.name.eq_ignore_ascii_case(&ns.catalog_schema))
        .unwrap_or_else(|| {
            panic!(
                "[{}] schema {} not introspected",
                ns.target.label, ns.catalog_schema
            )
        })
}

pub fn catalog_json(s: &SchemaNode) -> Value {
    serde_json::to_value(s).expect("schema JSON")
}

// ---------------------------------------------------------------------------
// Sessions (the app's own execution path)
// ---------------------------------------------------------------------------

/// An `AppState` with a hosted (encrypted, in-file) connection store, which keeps passwords in tests;
/// the desktop store needs the OS keychain for them.
pub async fn hosted_state(dir: &Path) -> AppState {
    let store = Store::open_hosted(dir, &[7u8; 32], "sql-safety-tests".to_string())
        .await
        .expect("hosted store");
    let store = Arc::new(store);
    let profiles = Arc::new(datatrip_core::profiles::Profiles::new(dir, store.clone()));
    AppState::with_store(store, profiles, dir)
}

/// A desktop `AppState` (passwords would go to the keychain: only for targets without one).
pub async fn desktop_state(dir: &Path) -> AppState {
    AppState::open(dir, dir).await.expect("desktop state")
}

/// Saves `cfg` (with the target's password) and opens a session; returns the session id.
pub async fn open_session(state: &AppState, ns: &Ns, cfg: &ConnectionConfig) -> String {
    let saved = state
        .store
        .save_connection(cfg.clone(), ns.target.password.clone(), None)
        .await
        .expect("save connection");
    match datatrip_core::commands::open_session(state, saved.id.clone(), None).await {
        Ok(info) => info.session_id,
        Err(e) => panic!("[{}] open session: {}", ns.target.label, e.message),
    }
}

/// Runs one statement through the session (as the console does).
pub async fn session_exec(
    state: &AppState,
    session_id: &str,
    sql: &str,
) -> Result<datatrip_core::model::QueryResult, String> {
    datatrip_core::commands::execute(state, session_id.to_string(), sql.to_string(), 1000, None)
        .await
        .map_err(|e| e.message)
}

pub async fn close_session(state: &AppState, session_id: &str) {
    let _ = datatrip_core::commands::close_session(state, session_id.to_string()).await;
}
