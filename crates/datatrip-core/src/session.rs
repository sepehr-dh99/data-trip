//! Open sessions: one dedicated physical connection each, with cancel and manual-transaction support.

use crate::credentials::CredentialSource;
use crate::db::{self, DbConn};
use crate::error::{AppError, AppResult};
use crate::export;
use crate::model::{
    AuthMethod, ConnectionConfig, DatabaseNode, Driver, ExportFormat, ExportOptions, ObjectGroup,
    QueryResult, RedisScanResult, RedisValue, RowEdit, SchemaNode, SessionInfo,
};
use crate::model::{
    KafkaConsumeRequest, KafkaConsumeResult, KafkaGroupDetail, KafkaOverview, KafkaProduceRequest,
    KafkaProduceResult, KafkaTopicDetail,
};
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tokio::task::AbortHandle;

pub enum Job {
    Execute {
        sql: String,
        max_rows: usize,
    },
    Export {
        sql: String,
        format: ExportFormat,
        path: String,
    },
    ExportWith {
        sql: String,
        options: ExportOptions,
        path: String,
    },
    Introspect,
    ListDatabases,
    ServerObjects,
    Edits(Vec<RowEdit>),
    /// v0.16 import: one parameterized statement (multi-row INSERT); returns rows affected.
    Params {
        sql: String,
        params: Vec<serde_json::Value>,
    },
    Simple(String),
    RedisScan {
        pattern: String,
        cursor: String,
        count: u32,
        key_type: Option<String>,
    },
    RedisGet {
        key: String,
        limit: usize,
    },
    RedisDelete(Vec<String>),
    RedisSetTtl {
        key: String,
        ttl: Option<i64>,
    },
    KafkaOverview,
    KafkaTopic(String),
    KafkaConsume(KafkaConsumeRequest),
    KafkaProduce(KafkaProduceRequest),
    KafkaGroup(String),
    KafkaResetOffsets {
        group: String,
        topic: String,
        to: String,
        value: Option<i64>,
    },
    KafkaCreateTopic {
        topic: String,
        partitions: i32,
        replication: i32,
    },
    KafkaDeleteTopic(String),
    /// Drop the physical connection (and its SSH forward) and connect again right away.
    /// Skipped (JobOut::Count(0)) while a transaction is open.
    Reconnect,
}

impl Job {
    /// A copy for one retry after reconnecting; only read-mostly jobs whose failed attempt
    /// cannot have taken effect (a denied statement did not run).
    fn retry_copy(&self) -> Option<Job> {
        match self {
            Job::Execute { sql, max_rows } => Some(Job::Execute {
                sql: sql.clone(),
                max_rows: *max_rows,
            }),
            Job::Introspect => Some(Job::Introspect),
            Job::ListDatabases => Some(Job::ListDatabases),
            Job::ServerObjects => Some(Job::ServerObjects),
            _ => None,
        }
    }
}

pub enum JobOut {
    Query(QueryResult),
    Count(u64),
    Schema(Vec<SchemaNode>),
    Databases(Vec<DatabaseNode>),
    Groups(Vec<ObjectGroup>),
    RedisScan(RedisScanResult),
    RedisValue(RedisValue),
    KafkaOverview(KafkaOverview),
    KafkaTopic(KafkaTopicDetail),
    KafkaConsume(KafkaConsumeResult),
    KafkaProduce(KafkaProduceResult),
    KafkaGroup(KafkaGroupDetail),
    Unit,
}

pub struct Session {
    pub id: String,
    pub config: ConnectionConfig,
    /// Re-resolves credentials (keychain password or Vault secret) on every (re)connect.
    creds: CredentialSource,
    conn: tokio::sync::Mutex<Option<DbConn>>,
    auto_commit: AtomicBool,
    in_tx: AtomicBool,
    broken: AtomicBool,
    /// Abort handles of spawned jobs (running or waiting for the connection), by job number.
    running: Mutex<HashMap<u64, AbortHandle>>,
    next_job: AtomicU64,
    /// Job number that most recently acquired the connection.
    active_job: AtomicU64,
    /// Job number the last `cancel` acted on (0 = none). The job stays in `running` (so `close` can still
    /// abort it after a server-side cancel); this makes a repeated cancel of the same job a no-op.
    cancelled_job: AtomicU64,
    backend_id: Mutex<Option<i64>>,
    /// SSH forward the current connection runs through (None without a tunnel); replaced on reconnect.
    tunnel: Mutex<Option<crate::ssh::ForwardLease>>,
    /// When the dynamic Vault credentials of the current connection expire (None otherwise).
    creds_expire_at: Mutex<Option<Instant>>,
    /// When the current physical connection was opened.
    connected_at: Mutex<Instant>,
    last_used: Mutex<Instant>,
    closed: AtomicBool,
    /// Hosted SQLite only: stops the running statement on cancel and close.
    sqlite_interrupt: Mutex<Option<db::sqlite::Interrupter>>,
    /// v0.24: Kafka schema registry of this session (schema cache shared by every read), when set up.
    registry: Option<Arc<crate::kafka_registry::Registry>>,
}

/// v0.24: hands the session's schema registry to a Kafka connection (consume decodes, produce encodes with it).
fn attach_registry(conn: &mut DbConn, registry: &Option<Arc<crate::kafka_registry::Registry>>) {
    if let DbConn::Kafka(k) = conn {
        k.set_registry(registry.clone());
    }
}

/// Hosted SQLite connections expose an interrupter (see `db::sqlite::isolate`).
async fn sqlite_interrupter(
    creds: &CredentialSource,
    conn: &mut DbConn,
) -> Option<db::sqlite::Interrupter> {
    match conn {
        DbConn::Sqlite(c) if creds.is_hosted() => db::sqlite::interrupter(c).await,
        _ => None,
    }
}

/// Marks the session's connection broken if dropped while armed, i.e. when the job that owns
/// the connection is aborted (cancel/close) or panics mid-protocol. Runs before the connection
/// lock is released, so the next job always sees the flag.
struct BrokenOnAbort<'a> {
    session: &'a Session,
    armed: bool,
}

impl Drop for BrokenOnAbort<'_> {
    fn drop(&mut self) {
        if self.armed {
            self.session.broken.store(true, Ordering::SeqCst);
        }
    }
}

/// Drivers without transactions: BEGIN/COMMIT/ROLLBACK are never issued.
fn has_no_transactions(d: Driver) -> bool {
    matches!(d, Driver::Redis | Driver::Kafka)
}

/// Dialect of the read-only statement guard (`sqlguard`).
fn guard_dialect(d: Driver) -> Option<crate::sqlguard::GuardDialect> {
    use crate::sqlguard::GuardDialect;
    match d {
        Driver::Postgres => Some(GuardDialect::Postgres),
        Driver::Mysql => Some(GuardDialect::Mysql),
        Driver::Mssql => Some(GuardDialect::Mssql),
        Driver::Sqlite => Some(GuardDialect::Sqlite),
        Driver::Redis | Driver::Kafka => None,
    }
}

fn lock<T>(m: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

impl Session {
    /// Connects and registers nothing; the caller inserts the session into the registry.
    pub async fn open(
        mut config: ConnectionConfig,
        creds: CredentialSource,
    ) -> AppResult<(Arc<Session>, SessionInfo)> {
        creds.enforce_read_only(&mut config);
        let (mut connected, expires) = creds.connect_with_expiry(&config, None, None, true).await?;
        let sqlite_interrupt = sqlite_interrupter(&creds, &mut connected.conn).await;
        let registry = crate::kafka_registry::for_connection(&creds, &config).await;
        attach_registry(&mut connected.conn, &registry);
        let info = SessionInfo {
            session_id: uuid::Uuid::new_v4().to_string(),
            connection_id: config.id.clone(),
            driver: config.driver,
            server_version: connected.server_version.clone(),
            default_schema: connected.default_schema.clone(),
            database: connected.database.clone(),
        };
        let session = Arc::new(Session {
            id: info.session_id.clone(),
            config,
            creds,
            conn: tokio::sync::Mutex::new(Some(connected.conn)),
            auto_commit: AtomicBool::new(true),
            in_tx: AtomicBool::new(false),
            broken: AtomicBool::new(false),
            running: Mutex::new(HashMap::new()),
            next_job: AtomicU64::new(0),
            active_job: AtomicU64::new(0),
            cancelled_job: AtomicU64::new(0),
            backend_id: Mutex::new(connected.backend_id),
            tunnel: Mutex::new(connected.tunnel),
            creds_expire_at: Mutex::new(expires),
            connected_at: Mutex::new(Instant::now()),
            last_used: Mutex::new(Instant::now()),
            closed: AtomicBool::new(false),
            sqlite_interrupt: Mutex::new(sqlite_interrupt),
            registry,
        });
        Ok((session, info))
    }

    /// Reconnects when the connection is missing or was marked broken.
    fn ensure_connected<'a>(
        &'a self,
        slot: &'a mut Option<DbConn>,
    ) -> futures::future::BoxFuture<'a, AppResult<()>> {
        Box::pin(async move {
            if slot.is_some() && !self.broken.load(Ordering::SeqCst) {
                // Dynamic Vault credentials past their lease: the server may already have revoked
                // them (queries then fail with "permission denied"), so reconnect with fresh ones.
                // Never while a transaction is open: that would silently drop its work.
                let expired =
                    matches!(*lock(&self.creds_expire_at), Some(t) if Instant::now() >= t);
                if !expired || self.in_tx.load(Ordering::SeqCst) {
                    return Ok(());
                }
            }
            // Drop the old connection without a graceful close (it may be mid-protocol).
            drop(slot.take());
            let lost_tx = self.in_tx.swap(false, Ordering::SeqCst);
            let (mut connected, expires) = self
                .creds
                .connect_with_expiry(&self.config, None, None, true)
                .await?;
            let interrupt = sqlite_interrupter(&self.creds, &mut connected.conn).await;
            *lock(&self.sqlite_interrupt) = interrupt;
            attach_registry(&mut connected.conn, &self.registry);
            *lock(&self.backend_id) = connected.backend_id;
            *lock(&self.tunnel) = connected.tunnel;
            *lock(&self.creds_expire_at) = expires;
            *lock(&self.connected_at) = Instant::now();
            *slot = Some(connected.conn);
            self.broken.store(false, Ordering::SeqCst);
            if lost_tx {
                return Err(AppError::new(
                    "The connection was reset and the open transaction was rolled back. \
                     Run your statements again.",
                ));
            }
            Ok(())
        })
    }

    /// True when a failure looks like revoked Vault credentials and a reconnect-and-retry is safe:
    /// Vault auth, no open transaction, and the connection is not brand new (a fresh connection
    /// that is denied is a real permission problem, not an expired lease).
    fn should_refresh_credentials(&self, message: &str) -> bool {
        if self.config.auth_method != AuthMethod::Vault || self.in_tx.load(Ordering::SeqCst) {
            return false;
        }
        if lock(&self.connected_at).elapsed() < Duration::from_secs(20) {
            return false;
        }
        let m = message.to_lowercase();
        m.contains("permission denied")
            || m.contains("password authentication failed")
            || m.contains("authentication failed")
            || m.contains("access denied")
            || m.contains("login failed")
            || (m.contains("role") && m.contains("does not exist"))
            || m.contains("terminating connection")
            || m.contains("command denied")
    }

    fn begin_if_needed<'a>(
        &'a self,
        conn: &'a mut DbConn,
    ) -> futures::future::BoxFuture<'a, AppResult<()>> {
        Box::pin(async move {
            if !self.auto_commit.load(Ordering::SeqCst) && !self.in_tx.load(Ordering::SeqCst) {
                conn.run_simple(db::begin_sql(self.config.driver)).await?;
                self.in_tx.store(true, Ordering::SeqCst);
            }
            Ok(())
        })
    }

    fn run_locked(
        self: Arc<Self>,
        seq: u64,
        job: Job,
    ) -> futures::future::BoxFuture<'static, AppResult<JobOut>> {
        Box::pin(async move {
            let mut guard = self.conn.lock().await;
            self.active_job.store(seq, Ordering::SeqCst);
            // Declared after `guard`, so it is dropped (and flags the connection) first.
            let mut tripwire = BrokenOnAbort {
                session: &self,
                armed: true,
            };
            let again = if self.creds.is_hosted() && matches!(job, Job::Execute { .. }) {
                // Error strings do not prove that arbitrary SQL had no side effects.
                None
            } else {
                job.retry_copy()
            };
            let mut res = self.run_job(&mut guard, job).await;
            let refresh = match &res {
                Err(e) => self.should_refresh_credentials(&e.message),
                Ok(_) => false,
            };
            if let (true, Some(job)) = (refresh, again) {
                // The Vault credentials were probably revoked (lease or token expired while
                // idle): fetch fresh ones, reconnect and run the job once more.
                self.creds.invalidate(&self.config.id);
                self.broken.store(true, Ordering::SeqCst);
                res = self.run_job(&mut guard, job).await;
            }
            tripwire.armed = false;
            res
        })
    }

    fn run_job<'a>(
        &'a self,
        slot: &'a mut Option<DbConn>,
        job: Job,
    ) -> futures::future::BoxFuture<'a, AppResult<JobOut>> {
        Box::pin(async move {
            // Read-only sessions: hosted PostgreSQL / MySQL (on top of the server's read-only session) and
            // every SQL Server session (which has no read-only setting) only run statements that read.
            let guard = guard_dialect(self.config.driver).filter(|d| {
                crate::sqlguard::statement_guard_applies(
                    self.creds.is_hosted(),
                    self.config.read_only,
                    *d,
                )
            });
            if let Some(dialect) = guard {
                let sql = match &job {
                    Job::Execute { sql, .. }
                    | Job::Export { sql, .. }
                    | Job::ExportWith { sql, .. }
                    | Job::Simple(sql) => Some(sql.as_str()),
                    _ => None,
                };
                if sql.is_some_and(|sql| !crate::sqlguard::read_only_statement(dialect, sql)) {
                    return Err(AppError::new(
                        "This connection is read-only; this statement is not allowed",
                    ));
                }
            }
            if matches!(job, Job::Reconnect) {
                if self.in_tx.load(Ordering::SeqCst) {
                    return Ok(JobOut::Count(0));
                }
                if let Some(c) = slot.take() {
                    if self.broken.load(Ordering::SeqCst) {
                        drop(c);
                    } else {
                        // The server or tunnel may be gone: never wait long for a graceful close.
                        let _ = tokio::time::timeout(Duration::from_secs(2), c.close()).await;
                    }
                }
                // Release the old SSH forward so the reconnect gets a fresh one.
                drop(lock(&self.tunnel).take());
            }
            self.ensure_connected(slot).await?;
            let conn = match slot.as_mut() {
                Some(c) => c,
                None => return Err(AppError::new("Not connected")),
            };
            let result_limit = self.creds.is_hosted().then_some(8 * 1024 * 1024);
            match job {
                Job::Execute { sql, max_rows } if has_no_transactions(self.config.driver) => {
                    // Redis and Kafka have no transactions in DataTrip: skip transaction tracking.
                    Ok(JobOut::Query(
                        conn.execute_limited(&sql, max_rows, result_limit).await?,
                    ))
                }
                Job::Execute { sql, max_rows } => {
                    // Track transactions the user opens or ends with typed statements, so that
                    // manual mode re-issues BEGIN after a typed COMMIT/ROLLBACK (instead of
                    // silently auto-committing everything that follows).
                    let ctl = db::tx_control(self.config.driver, &sql);
                    if ctl != Some(db::TxControl::Begin) {
                        self.begin_if_needed(conn).await?;
                    }
                    let r = conn.execute_limited(&sql, max_rows, result_limit).await?;
                    match ctl {
                        Some(db::TxControl::Begin) => self.in_tx.store(true, Ordering::SeqCst),
                        Some(db::TxControl::End) | Some(db::TxControl::ImplicitCommit) => {
                            self.in_tx.store(false, Ordering::SeqCst)
                        }
                        None => {}
                    }
                    Ok(JobOut::Query(r))
                }
                Job::Export { sql, format, path } => {
                    if !has_no_transactions(self.config.driver) {
                        self.begin_if_needed(conn).await?;
                    }
                    let n =
                        export::export(conn, &sql, format, &path, self.creds.is_hosted()).await?;
                    Ok(JobOut::Count(n))
                }
                Job::ExportWith { sql, options, path } => {
                    if !has_no_transactions(self.config.driver) {
                        self.begin_if_needed(conn).await?;
                    }
                    let n =
                        export::export_with(conn, &sql, &options, &path, self.creds.is_hosted())
                            .await?;
                    Ok(JobOut::Count(n))
                }
                Job::Introspect => Ok(JobOut::Schema(conn.introspect().await?)),
                Job::ListDatabases => Ok(JobOut::Databases(conn.list_databases().await?)),
                Job::ServerObjects => Ok(JobOut::Groups(conn.list_server_objects().await?)),
                Job::Edits(edits) => {
                    if self.config.read_only {
                        return Err(AppError::new(
                            "This connection is read-only; edits are not allowed",
                        ));
                    }
                    self.begin_if_needed(conn).await?;
                    let manual = self.in_tx.load(Ordering::SeqCst);
                    let n = conn.apply_edits(&edits, manual).await?;
                    Ok(JobOut::Count(n))
                }
                Job::Params { sql, params } => {
                    if self.config.read_only {
                        return Err(AppError::new(
                            "This connection is read-only; writes are not allowed",
                        ));
                    }
                    self.begin_if_needed(conn).await?;
                    Ok(JobOut::Count(conn.exec_edit(&sql, &params).await?))
                }
                Job::Simple(sql) => {
                    conn.run_simple(&sql).await?;
                    Ok(JobOut::Unit)
                }
                Job::RedisScan {
                    pattern,
                    cursor,
                    count,
                    key_type,
                } => Ok(JobOut::RedisScan(
                    conn.redis_scan(&pattern, &cursor, count, key_type.as_deref())
                        .await?,
                )),
                Job::RedisGet { key, limit } => {
                    Ok(JobOut::RedisValue(conn.redis_get(&key, limit).await?))
                }
                Job::RedisDelete(keys) => Ok(JobOut::Count(conn.redis_delete(&keys).await?)),
                Job::RedisSetTtl { key, ttl } => {
                    conn.redis_set_ttl(&key, ttl).await?;
                    Ok(JobOut::Unit)
                }
                Job::KafkaOverview => Ok(JobOut::KafkaOverview(conn.kafka_overview().await?)),
                Job::KafkaTopic(t) => Ok(JobOut::KafkaTopic(conn.kafka_topic(&t).await?)),
                Job::KafkaConsume(r) => Ok(JobOut::KafkaConsume(conn.kafka_consume(r).await?)),
                Job::KafkaProduce(r) => Ok(JobOut::KafkaProduce(conn.kafka_produce(r).await?)),
                Job::KafkaGroup(g) => Ok(JobOut::KafkaGroup(conn.kafka_group(&g).await?)),
                Job::KafkaResetOffsets {
                    group,
                    topic,
                    to,
                    value,
                } => Ok(JobOut::Count(
                    conn.kafka_reset_offsets(&group, &topic, &to, value).await?,
                )),
                Job::KafkaCreateTopic {
                    topic,
                    partitions,
                    replication,
                } => {
                    conn.kafka_create_topic(&topic, partitions, replication)
                        .await?;
                    Ok(JobOut::Unit)
                }
                Job::KafkaDeleteTopic(t) => {
                    conn.kafka_delete_topic(&t).await?;
                    Ok(JobOut::Unit)
                }
                Job::Reconnect => Ok(JobOut::Count(1)),
            }
        })
    }

    /// Runs a job on a spawned task so that it can be aborted by `cancel`.
    async fn run(self: &Arc<Self>, job: Job) -> AppResult<JobOut> {
        let seq = self.next_job.fetch_add(1, Ordering::SeqCst) + 1;
        let me = Arc::clone(self);
        let handle = {
            let mut running = lock(&self.running);
            if self.closed.load(Ordering::Acquire) {
                return Err(AppError::new("Session not found (it may have been closed)"));
            }
            *lock(&self.last_used) = Instant::now();
            let handle = tokio::spawn(async move {
                let result = me.clone().run_locked(seq, job).await;
                let mut running = lock(&me.running);
                *lock(&me.last_used) = Instant::now();
                running.remove(&seq);
                result
            });
            running.insert(seq, handle.abort_handle());
            handle
        };
        let joined = handle.await;
        if joined.is_err() {
            let mut running = lock(&self.running);
            *lock(&self.last_used) = Instant::now();
            running.remove(&seq);
        }
        // A job aborted while owning the connection has already marked it broken
        // (BrokenOnAbort); one aborted while still waiting for the lock left it intact.
        match joined {
            Ok(r) => r,
            Err(e) => {
                if e.is_cancelled() {
                    Err(AppError::new("Query cancelled"))
                } else {
                    Err(AppError::new(format!("Internal error: {}", e)))
                }
            }
        }
    }

    pub async fn execute(self: &Arc<Self>, sql: String, max_rows: usize) -> AppResult<QueryResult> {
        match self.run(Job::Execute { sql, max_rows }).await? {
            JobOut::Query(r) => Ok(r),
            _ => Err(AppError::new("Unexpected result")),
        }
    }

    pub async fn export(
        self: &Arc<Self>,
        sql: String,
        format: ExportFormat,
        path: String,
    ) -> AppResult<u64> {
        match self.run(Job::Export { sql, format, path }).await? {
            JobOut::Count(n) => Ok(n),
            _ => Err(AppError::new("Unexpected result")),
        }
    }

    pub async fn export_with(
        self: &Arc<Self>,
        sql: String,
        options: ExportOptions,
        path: String,
    ) -> AppResult<u64> {
        match self.run(Job::ExportWith { sql, options, path }).await? {
            JobOut::Count(n) => Ok(n),
            _ => Err(AppError::new("Unexpected result")),
        }
    }

    pub async fn introspect(self: &Arc<Self>) -> AppResult<Vec<SchemaNode>> {
        match self.run(Job::Introspect).await? {
            JobOut::Schema(s) => Ok(s),
            _ => Err(AppError::new("Unexpected result")),
        }
    }

    pub async fn list_databases(self: &Arc<Self>) -> AppResult<Vec<DatabaseNode>> {
        match self.run(Job::ListDatabases).await? {
            JobOut::Databases(d) => Ok(d),
            _ => Err(AppError::new("Unexpected result")),
        }
    }

    pub async fn list_server_objects(self: &Arc<Self>) -> AppResult<Vec<ObjectGroup>> {
        match self.run(Job::ServerObjects).await? {
            JobOut::Groups(g) => Ok(g),
            _ => Err(AppError::new("Unexpected result")),
        }
    }

    pub async fn apply_edits(self: &Arc<Self>, edits: Vec<RowEdit>) -> AppResult<u64> {
        match self.run(Job::Edits(edits)).await? {
            JobOut::Count(n) => Ok(n),
            _ => Err(AppError::new("Unexpected result")),
        }
    }

    /// Runs one parameterized statement (v0.16 import); returns rows affected. No history.
    pub async fn exec_params(
        self: &Arc<Self>,
        sql: String,
        params: Vec<serde_json::Value>,
    ) -> AppResult<u64> {
        match self.run(Job::Params { sql, params }).await? {
            JobOut::Count(n) => Ok(n),
            _ => Err(AppError::new("Unexpected result")),
        }
    }

    pub async fn redis_scan(
        self: &Arc<Self>,
        pattern: String,
        cursor: String,
        count: u32,
        key_type: Option<String>,
    ) -> AppResult<RedisScanResult> {
        let job = Job::RedisScan {
            pattern,
            cursor,
            count,
            key_type,
        };
        match self.run(job).await? {
            JobOut::RedisScan(r) => Ok(r),
            _ => Err(AppError::new("Unexpected result")),
        }
    }

    pub async fn redis_get(self: &Arc<Self>, key: String, limit: usize) -> AppResult<RedisValue> {
        match self.run(Job::RedisGet { key, limit }).await? {
            JobOut::RedisValue(v) => Ok(v),
            _ => Err(AppError::new("Unexpected result")),
        }
    }

    pub async fn redis_delete(self: &Arc<Self>, keys: Vec<String>) -> AppResult<u64> {
        match self.run(Job::RedisDelete(keys)).await? {
            JobOut::Count(n) => Ok(n),
            _ => Err(AppError::new("Unexpected result")),
        }
    }

    pub async fn redis_set_ttl(self: &Arc<Self>, key: String, ttl: Option<i64>) -> AppResult<()> {
        self.run(Job::RedisSetTtl { key, ttl }).await.map(|_| ())
    }

    /// v0.24: the schema registry (registry calls do not wait for the connection: no Kafka I/O involved).
    pub fn kafka_registry(&self) -> AppResult<Arc<crate::kafka_registry::Registry>> {
        if self.closed.load(Ordering::Acquire) {
            return Err(AppError::new("Session not found (it may have been closed)"));
        }
        *lock(&self.last_used) = Instant::now();
        self.registry
            .clone()
            .ok_or_else(|| AppError::new("No schema registry is set up for this connection"))
    }

    pub async fn kafka_overview(self: &Arc<Self>) -> AppResult<KafkaOverview> {
        match self.run(Job::KafkaOverview).await? {
            JobOut::KafkaOverview(o) => Ok(o),
            _ => Err(AppError::new("Unexpected result")),
        }
    }

    pub async fn kafka_topic(self: &Arc<Self>, topic: String) -> AppResult<KafkaTopicDetail> {
        match self.run(Job::KafkaTopic(topic)).await? {
            JobOut::KafkaTopic(t) => Ok(t),
            _ => Err(AppError::new("Unexpected result")),
        }
    }

    pub async fn kafka_consume(
        self: &Arc<Self>,
        request: KafkaConsumeRequest,
    ) -> AppResult<KafkaConsumeResult> {
        match self.run(Job::KafkaConsume(request)).await? {
            JobOut::KafkaConsume(r) => Ok(r),
            _ => Err(AppError::new("Unexpected result")),
        }
    }

    pub async fn kafka_produce(
        self: &Arc<Self>,
        request: KafkaProduceRequest,
    ) -> AppResult<KafkaProduceResult> {
        if self.config.read_only {
            return Err(AppError::new(
                "This connection is read-only; producing messages is not allowed",
            ));
        }
        match self.run(Job::KafkaProduce(request)).await? {
            JobOut::KafkaProduce(r) => Ok(r),
            _ => Err(AppError::new("Unexpected result")),
        }
    }

    pub async fn kafka_group(self: &Arc<Self>, group_id: String) -> AppResult<KafkaGroupDetail> {
        match self.run(Job::KafkaGroup(group_id)).await? {
            JobOut::KafkaGroup(g) => Ok(g),
            _ => Err(AppError::new("Unexpected result")),
        }
    }

    pub async fn kafka_reset_offsets(
        self: &Arc<Self>,
        group: String,
        topic: String,
        to: String,
        value: Option<i64>,
    ) -> AppResult<u64> {
        if self.config.read_only {
            return Err(AppError::new(
                "This connection is read-only; resetting offsets is not allowed",
            ));
        }
        let job = Job::KafkaResetOffsets {
            group,
            topic,
            to,
            value,
        };
        match self.run(job).await? {
            JobOut::Count(n) => Ok(n),
            _ => Err(AppError::new("Unexpected result")),
        }
    }

    pub async fn kafka_create_topic(
        self: &Arc<Self>,
        topic: String,
        partitions: i32,
        replication: i32,
    ) -> AppResult<()> {
        if self.config.read_only {
            return Err(AppError::new(
                "This connection is read-only; creating topics is not allowed",
            ));
        }
        let job = Job::KafkaCreateTopic {
            topic,
            partitions,
            replication,
        };
        self.run(job).await.map(|_| ())
    }

    pub async fn kafka_delete_topic(self: &Arc<Self>, topic: String) -> AppResult<()> {
        if self.config.read_only {
            return Err(AppError::new(
                "This connection is read-only; deleting topics is not allowed",
            ));
        }
        self.run(Job::KafkaDeleteTopic(topic)).await.map(|_| ())
    }

    /// Drops the physical connection and reconnects now (fresh credentials and SSH forward),
    /// keeping the session id. Ok(false): skipped because a transaction is open.
    /// The caller invalidates the connection's credential cache first.
    /// v0.24: the server's id of this session's connection (PostgreSQL pid, MySQL connection id, SQL Server
    /// session id), None when unknown. Read without the connection lock, so it works while a statement runs.
    pub fn backend_id(&self) -> Option<i64> {
        *lock(&self.backend_id)
    }

    pub async fn reconnect(self: &Arc<Self>) -> AppResult<bool> {
        if self.in_tx.load(Ordering::SeqCst) {
            return Ok(false);
        }
        match self.run(Job::Reconnect).await? {
            JobOut::Count(n) => Ok(n > 0),
            _ => Err(AppError::new("Unexpected result")),
        }
    }

    pub async fn set_auto_commit(self: &Arc<Self>, on: bool) -> AppResult<()> {
        if has_no_transactions(self.config.driver) {
            return Ok(());
        }
        if on && self.in_tx.load(Ordering::SeqCst) {
            self.run(Job::Simple(db::commit_sql(self.config.driver).to_string()))
                .await?;
            self.in_tx.store(false, Ordering::SeqCst);
        }
        self.auto_commit.store(on, Ordering::SeqCst);
        Ok(())
    }

    pub async fn commit(self: &Arc<Self>) -> AppResult<()> {
        if has_no_transactions(self.config.driver) {
            return Ok(());
        }
        if !self.in_tx.load(Ordering::SeqCst) {
            return Ok(());
        }
        let res = self
            .run(Job::Simple(db::commit_sql(self.config.driver).to_string()))
            .await;
        // COMMIT ends the transaction even when it fails (the server rolls back).
        self.in_tx.store(false, Ordering::SeqCst);
        res.map(|_| ())
    }

    pub async fn rollback(self: &Arc<Self>) -> AppResult<()> {
        if has_no_transactions(self.config.driver) {
            return Ok(());
        }
        if !self.in_tx.load(Ordering::SeqCst) {
            return Ok(());
        }
        let res = self
            .run(Job::Simple(
                db::rollback_sql(self.config.driver).to_string(),
            ))
            .await;
        self.in_tx.store(false, Ordering::SeqCst);
        res.map(|_| ())
    }

    /// Cancels the running statement. Postgres/MySQL: server-side cancel on a fresh connection
    /// (the session stays usable). Otherwise, or if that fails: abort the task and reconnect later.
    pub async fn cancel(&self) -> AppResult<()> {
        // Target the job that owns the connection, not merely the most recently queued one.
        let active = self.active_job.load(Ordering::SeqCst);
        let handle = lock(&self.running).get(&active).cloned();
        let handle = match handle {
            Some(h) => h,
            None => return Ok(()),
        };
        // A second Cancel for the same job does nothing (as when the job was removed from `running`).
        if self.cancelled_job.swap(active, Ordering::SeqCst) == active {
            return Ok(());
        }
        let mut server_cancelled = false;
        if matches!(self.config.driver, Driver::Postgres | Driver::Mysql) {
            let id = *lock(&self.backend_id);
            if let Some(id) = id {
                server_cancelled = self.creds.cancel_backend(&self.config, id).await.is_ok();
            }
        }
        if !server_cancelled {
            // A hosted SQLite statement keeps running in sqlx's worker after the task is aborted.
            self.interrupt_sqlite();
            // BrokenOnAbort marks the connection broken if the job is actually interrupted.
            handle.abort();
        }
        Ok(())
    }

    fn interrupt_sqlite(&self) {
        if let Some(interrupter) = lock(&self.sqlite_interrupt).as_ref() {
            interrupter.interrupt();
        }
    }

    pub async fn close(&self) {
        let handles: Vec<AbortHandle> = {
            let mut running = lock(&self.running);
            self.closed.store(true, Ordering::Release);
            running.drain().map(|(_, h)| h).collect()
        };
        if !handles.is_empty() {
            self.interrupt_sqlite();
        }
        for h in handles {
            h.abort();
        }
        let mut guard = self.conn.lock().await;
        if let Some(c) = guard.take() {
            if self.broken.load(Ordering::SeqCst) {
                // Interrupted mid-protocol: a graceful close could block; just drop it.
                drop(c);
            } else {
                c.close().await;
            }
        }
        // Release the SSH forward (the listener closes when no session uses it any more).
        drop(lock(&self.tunnel).take());
    }
}

pub struct SessionRegistry {
    map: Mutex<HashMap<String, Arc<Session>>>,
}

impl Default for SessionRegistry {
    fn default() -> Self {
        Self::new()
    }
}

impl SessionRegistry {
    pub fn new() -> Self {
        SessionRegistry {
            map: Mutex::new(HashMap::new()),
        }
    }

    pub fn insert(&self, s: Arc<Session>) {
        lock(&self.map).insert(s.id.clone(), s);
    }

    pub fn get(&self, id: &str) -> AppResult<Arc<Session>> {
        lock(&self.map)
            .get(id)
            .cloned()
            .ok_or_else(|| AppError::new("Session not found (it may have been closed)"))
    }

    pub fn remove(&self, id: &str) -> Option<Arc<Session>> {
        lock(&self.map).remove(id)
    }

    pub fn count(&self) -> usize {
        lock(&self.map).len()
    }

    pub fn take_all(&self) -> Vec<Arc<Session>> {
        lock(&self.map)
            .drain()
            .map(|(_, session)| session)
            .collect()
    }

    pub fn take_idle(&self, limit: Duration) -> Vec<Arc<Session>> {
        let mut map = lock(&self.map);
        let mut idle = Vec::new();
        map.retain(|_, session| {
            let running = lock(&session.running);
            if running.is_empty() && lock(&session.last_used).elapsed() >= limit {
                session.closed.store(true, Ordering::Release);
                idle.push(session.clone());
                false
            } else {
                true
            }
        });
        idle
    }

    /// Open sessions of one connection.
    pub fn for_connection(&self, connection_id: &str) -> Vec<Arc<Session>> {
        lock(&self.map)
            .values()
            .filter(|s| s.config.id == connection_id)
            .cloned()
            .collect()
    }
}
