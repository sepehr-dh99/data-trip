//! Schema compare (board AA): the migration script that makes the target like the source. Pure and
//! coverage-gated (docs/sql-safety.md). Nothing here runs anything: the script only ever opens in a console.
//!
//! The plan is a list of changes (what the Migration script list shows, each with a risk: 0 safe, 1 needs
//! review, 2 loses data or can fail on existing rows — risky ones are unticked by default in the UI) whose
//! statements are placed in phases so dependencies hold whatever subset is ticked: triggers, views and
//! foreign keys are dropped before the tables / columns / keys they use change, tables are created before the
//! foreign keys between them, routines (PostgreSQL) before tables, views after their tables in dependency order,
//! triggers last. A change that needs another (dropping a column a view reads needs the view rebuilt) lists it
//! in `requires`; the script leaves out a change whose requirements aren't ticked. Objects that are equal on both
//! sides but in the way (a foreign key on a column whose type changes) are dropped and re-created around it.

use crate::schema_canon::{
    collapse, ident, lex, ms_module, ms_module_head, qname, sqlite_rename_create, string_lit,
    strip_semicolon, terminated, Canon, Kind,
};
use crate::schema_diff::{
    canons, compare, compared, diff_table, only, pair, routine_id, CompareOptions, Comparison,
    TableDiff, DIFFERENT,
};
use crate::schema_model::*;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeSet, HashMap};

/// The Migration script tab's options.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ScriptOptions {
    /// One transaction (not possible on MySQL: every DDL statement commits).
    pub transaction: bool,
    /// Online index builds: PostgreSQL CONCURRENTLY (after the transaction) and foreign keys NOT VALID +
    /// VALIDATE, MySQL ALGORITHM=INPLACE LOCK=NONE, SQL Server ONLINE = ON.
    pub online: bool,
    /// Read-only counts that tell whether a risky step would fail.
    pub prechecks: bool,
}

impl Default for ScriptOptions {
    fn default() -> Self {
        ScriptOptions {
            transaction: true,
            online: false,
            prechecks: true,
        }
    }
}

/// Names for the script's header and notes.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Labels {
    /// e.g. "Payment Stage · payments.public"
    pub source: String,
    pub target: String,
    /// The target data source's name alone (notes: "Only in Payment Production").
    pub target_name: String,
    pub source_name: String,
    /// e.g. "2026-12-08 14:36" (the UI's clock).
    pub generated_at: String,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Change {
    pub id: String,
    /// The compared object it belongs to (`DiffObject.id`).
    pub object: String,
    /// `+` creates, `-` drops, `~` changes.
    pub glyph: String,
    pub label: String,
    /// 0 safe, 1 needs review, 2 loses data or can fail on existing rows.
    pub risk: u8,
    pub note: Option<String>,
    /// Changes that must be ticked with this one.
    pub requires: Vec<String>,
    /// Why the script can't do it (never in the script).
    pub unsupported: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct Stmt {
    phase: u16,
    rank: i64,
    change: usize,
    sql: String,
}

/// The changes and their statements.
#[derive(Debug, Clone, Default)]
pub struct Plan {
    pub dialect: Dialect,
    pub changes: Vec<Change>,
    stmts: Vec<Stmt>,
    prechecks: Vec<(usize, String)>,
    /// SQLite: changes that rebuild or drop tables (foreign key checks pause around the script).
    fk_off: BTreeSet<usize>,
    /// PostgreSQL: changes that create routines (function bodies aren't checked while creating them).
    routines: BTreeSet<usize>,
    target_schema: String,
}

const P_DROP_TRIGGER: u16 = 10;
const P_DROP_VIEW: u16 = 20;
const P_DROP_FK: u16 = 30;
const P_DROP_INDEX: u16 = 40;
const P_DROP_KEY: u16 = 50;
const P_DROP_ROUTINE_EARLY: u16 = 55;
const P_DROP_TABLE: u16 = 60;
const P_SEQUENCE: u16 = 70;
const P_ROUTINE_PG: u16 = 80;
const P_CREATE_TABLE: u16 = 90;
const P_ALTER_TABLE: u16 = 100;
const P_ADD_KEY: u16 = 110;
const P_CREATE_INDEX: u16 = 120;
const P_ADD_FK: u16 = 130;
const P_ROUTINE: u16 = 140;
const P_CREATE_VIEW: u16 = 150;
const P_CREATE_TRIGGER: u16 = 160;
const P_DROP_ROUTINE: u16 = 170;
const P_DROP_SEQUENCE: u16 = 180;
const P_AFTER_TX: u16 = 200;

fn esc(s: &str) -> String {
    s.replace('\\', "\\\\").replace('|', "\\|")
}

// ---------------------------------------------------------------------------
// Types: widening, narrowing, pre-checks
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, PartialEq)]
enum Shape {
    /// Character string with a length (None: unbounded).
    Str(Option<i64>),
    /// Exact numeric (precision, scale); None: unconstrained.
    Num(Option<(i64, i64)>),
    /// Integer of a rank (tinyint 0 … bigint 4).
    Int(u8),
    Other,
}

fn params(ty: &str) -> Vec<i64> {
    match (ty.find('('), ty.rfind(')')) {
        (Some(a), Some(b)) if b > a => ty[a + 1..b]
            .split(',')
            .map(|x| {
                let x = x.trim();
                if x.eq_ignore_ascii_case("max") {
                    i64::MAX
                } else {
                    x.parse().unwrap_or(-1)
                }
            })
            .collect(),
        _ => Vec::new(),
    }
}

fn shape(ty: &str) -> Shape {
    let t = ty.trim().to_ascii_lowercase();
    let base = t.split('(').next().unwrap_or("").trim().to_string();
    let p = params(&t);
    let len = p.first().copied().filter(|&n| n != i64::MAX);
    match base.as_str() {
        "varchar" | "character varying" | "nvarchar" | "char" | "character" | "nchar"
        | "bpchar" => Shape::Str(
            if p.is_empty() && base.contains("char") && !base.contains("var") {
                Some(1)
            } else {
                len
            },
        ),
        "text" | "citext" | "mediumtext" | "longtext" | "ntext" | "clob" => Shape::Str(None),
        "tinytext" => Shape::Str(Some(255)),
        "numeric" | "decimal" => Shape::Num(match p.as_slice() {
            [a, b] => Some((*a, *b)),
            [a] => Some((*a, 0)),
            _ => None,
        }),
        "tinyint" => Shape::Int(0),
        "smallint" | "int2" => Shape::Int(1),
        "mediumint" => Shape::Int(2),
        "int" | "integer" | "int4" => Shape::Int(3),
        "bigint" | "int8" => Shape::Int(4),
        _ => Shape::Other,
    }
}

#[derive(Debug, Clone, PartialEq)]
enum TypeMove {
    Widen,
    /// Narrower: the condition (on the quoted column) that finds values that don't fit, and a note.
    Narrow(Option<String>, String),
    Other,
}

const INT_RANGE: [(&str, &str); 5] = [
    ("-128", "127"),
    ("-32768", "32767"),
    ("-8388608", "8388607"),
    ("-2147483648", "2147483647"),
    ("", ""),
];

fn type_move(d: Dialect, from: &str, to: &str, col: &str) -> TypeMove {
    let len_fn = match d {
        Dialect::Mysql => "CHAR_LENGTH",
        Dialect::Mssql => "LEN",
        _ => "length",
    };
    match (shape(from), shape(to)) {
        (Shape::Str(a), Shape::Str(b)) => match (a, b) {
            (_, None) => TypeMove::Widen,
            (Some(x), Some(y)) if y >= x => TypeMove::Widen,
            (_, Some(y)) => TypeMove::Narrow(
                Some(format!("{}({}) > {}", len_fn, col, y)),
                format!(
                    "Fails if a value is longer than {} characters (pre-check below).",
                    y
                ),
            ),
        },
        (Shape::Num(a), Shape::Num(b)) => match (a, b) {
            (_, None) => TypeMove::Widen,
            (Some((p, s)), Some((p2, s2))) if p2 - s2 >= p - s && s2 >= s => TypeMove::Widen,
            (Some((p, s)), Some((p2, s2))) if p2 - s2 >= p - s => {
                let _ = (p, s);
                TypeMove::Narrow(None, format!("Rounds values to {} decimal places.", s2))
            }
            (_, Some((p2, s2))) => TypeMove::Narrow(
                Some(format!(
                    "abs({}) >= 1{}",
                    col,
                    "0".repeat((p2 - s2).max(0) as usize)
                )),
                format!(
                    "Fails if a value has more than {} digits before the point (pre-check below).",
                    p2 - s2
                ),
            ),
        },
        (Shape::Int(a), Shape::Int(b)) if b >= a => TypeMove::Widen,
        (Shape::Int(_), Shape::Int(b)) => {
            let (lo, hi) = INT_RANGE[b as usize];
            let (lo, hi) = if d == Dialect::Mssql && b == 0 {
                ("0", "255")
            } else {
                (lo, hi)
            };
            TypeMove::Narrow(
                Some(format!("{} < {} OR {} > {}", col, lo, col, hi)),
                "Fails if a value is out of range (pre-check below).".to_string(),
            )
        }
        _ => TypeMove::Other,
    }
}

// ---------------------------------------------------------------------------
// Planner
// ---------------------------------------------------------------------------

struct Planner<'a> {
    d: Dialect,
    src: &'a SchemaSnapshot,
    tgt: &'a SchemaSnapshot,
    o: CompareOptions,
    so: ScriptOptions,
    labels: &'a Labels,
    /// Writes source objects into the target (source qualifiers dropped, target-qualified names).
    ws: Canon<'a>,
    /// Writes target objects (drops, re-creating what is in the way).
    wt: Canon<'a>,
    /// Compares (source / target canonical writers).
    sc: Canon<'a>,
    tc: Canon<'a>,
    plan: Plan,
    /// Registry: object key → change index.
    reg: HashMap<String, usize>,
    /// Deferred requirements: (change, object key).
    reqs: Vec<(usize, String)>,
    /// PostgreSQL views (target names) dropped before something they read changes.
    forced: BTreeSet<String>,
    /// SQLite tables rebuilt (their indexes and triggers come back with them).
    rebuilt: BTreeSet<String>,
    /// SQLite: triggers (table, name) that name a rebuilt table, dropped and created again around it.
    forced_triggers: BTreeSet<(String, String)>,
    comparison: Comparison,
}

impl<'a> Planner<'a> {
    fn new(
        src: &'a SchemaSnapshot,
        tgt: &'a SchemaSnapshot,
        o: &CompareOptions,
        so: &ScriptOptions,
        labels: &'a Labels,
    ) -> Self {
        let d = src.dialect;
        let (sc, tc) = canons(src, tgt, o);
        let qualify = if d == Dialect::Sqlite && tgt.schema.eq_ignore_ascii_case("main") {
            None
        } else {
            Some(tgt.schema.as_str())
        };
        let writer = |schema: &'a str| Canon {
            dialect: d,
            schema,
            qualify,
            ignore_names: false,
            ignore_collation: false,
        };
        Planner {
            d,
            src,
            tgt,
            o: *o,
            so: *so,
            labels,
            ws: writer(&src.schema),
            wt: writer(&tgt.schema),
            sc,
            tc,
            plan: Plan {
                dialect: d,
                target_schema: tgt.schema.clone(),
                ..Default::default()
            },
            reg: HashMap::new(),
            reqs: Vec::new(),
            forced: BTreeSet::new(),
            rebuilt: BTreeSet::new(),
            forced_triggers: BTreeSet::new(),
            comparison: compare(src, tgt, o),
        }
    }

    fn tq(&self, name: &str) -> String {
        qname(self.d, self.ws.qualify, name)
    }

    fn id(&self, name: &str) -> String {
        ident(self.d, name)
    }

    #[allow(clippy::too_many_arguments)]
    fn change(
        &mut self,
        id: String,
        object: String,
        glyph: &str,
        label: String,
        risk: u8,
        note: Option<String>,
        keys: &[String],
    ) -> usize {
        let i = self.plan.changes.len();
        self.plan.changes.push(Change {
            id,
            object,
            glyph: glyph.to_string(),
            label,
            risk,
            note,
            requires: Vec::new(),
            unsupported: None,
        });
        for k in keys {
            self.reg.entry(k.clone()).or_insert(i);
        }
        i
    }

    fn stmt(&mut self, change: usize, phase: u16, rank: i64, sql: String) {
        self.plan.stmts.push(Stmt {
            phase,
            rank,
            change,
            sql,
        });
    }

    fn require(&mut self, change: usize, key: String) {
        self.reqs.push((change, key));
    }

    fn unsupported(&mut self, change: usize, why: &str) {
        self.plan.changes[change].unsupported = Some(why.to_string());
    }

    fn precheck(&mut self, change: usize, table: &str, alias: &str, cond: &str) {
        let sql = format!(
            "SELECT count(*) AS {} FROM {} WHERE {};",
            alias,
            self.tq(table),
            cond
        );
        self.plan.prechecks.push((change, sql));
    }

    // ------------------------------------------------------------------ SQL pieces

    fn alter(&self, table: &str) -> String {
        format!("ALTER TABLE {}", self.tq(table))
    }

    fn drop_fk_sql(&self, table: &str, f: &ForeignKey) -> String {
        let how = if self.d == Dialect::Mysql {
            "DROP FOREIGN KEY"
        } else {
            "DROP CONSTRAINT"
        };
        format!("{} {} {};", self.alter(table), how, self.id(&f.name))
    }

    /// ADD … FOREIGN KEY (w writes the object's side). PostgreSQL online: NOT VALID, then VALIDATE.
    fn add_fk_sql(&self, w: &Canon, table: &str, f: &ForeignKey) -> Vec<String> {
        let mut lines = w.foreign_key(f);
        let first = lines.remove(0);
        let mut sql = format!("{} ADD {}", self.alter(table), first);
        for l in lines {
            sql.push(' ');
            sql.push_str(l.trim());
        }
        let pg_online = self.so.online && self.d == Dialect::Postgres && !f.auto_name;
        if pg_online {
            vec![
                format!("{} NOT VALID;", sql),
                format!(
                    "{} VALIDATE CONSTRAINT {};",
                    self.alter(table),
                    self.id(&f.name)
                ),
            ]
        } else {
            vec![format!("{};", sql)]
        }
    }

    fn drop_key_sql(&self, table: &str, k: &Key, primary: bool) -> String {
        match self.d {
            Dialect::Mysql if primary => format!("{} DROP PRIMARY KEY;", self.alter(table)),
            Dialect::Mysql => format!("{} DROP INDEX {};", self.alter(table), self.id(&k.name)),
            _ => format!(
                "{} DROP CONSTRAINT {};",
                self.alter(table),
                self.id(&k.name)
            ),
        }
    }

    fn add_key_sql(&self, w: &Canon, table: &str, k: &Key, primary: bool) -> String {
        let def = if primary {
            w.primary_key(k)
        } else {
            w.unique(k)
        };
        format!("{} ADD {};", self.alter(table), def)
    }

    fn drop_check_sql(&self, table: &str, c: &Check) -> String {
        let how = match self.d {
            Dialect::Mysql if !self.tgt.mariadb => "DROP CHECK",
            _ => "DROP CONSTRAINT",
        };
        format!("{} {} {};", self.alter(table), how, self.id(&c.name))
    }

    fn add_check_sql(&self, w: &Canon, table: &str, c: &Check) -> String {
        format!("{} ADD {};", self.alter(table), w.check(c))
    }

    fn create_index_sql(&self, w: &Canon, table: &str, x: &Index, existing: bool) -> (u16, String) {
        let online = self.so.online && existing;
        let mut sql = w.index(table, x);
        match self.d {
            Dialect::Postgres if online => {
                sql = insert_after_index(&sql, "CONCURRENTLY");
                return (P_AFTER_TX, terminated(&sql));
            }
            Dialect::Mysql if online => sql.push_str(" ALGORITHM=INPLACE LOCK=NONE"),
            Dialect::Mssql if online => sql.push_str(" WITH (ONLINE = ON)"),
            Dialect::Sqlite => {
                // the server's own text; another schema than main: qualify the index name
                sql = strip_semicolon(&x.definition).to_string();
            }
            _ => {}
        }
        (P_CREATE_INDEX, terminated(&sql))
    }

    fn drop_index_sql(&self, table: &str, x: &Index) -> (u16, String) {
        match self.d {
            Dialect::Postgres if self.so.online => (
                P_AFTER_TX,
                format!("DROP INDEX CONCURRENTLY {};", self.tq(&x.name)),
            ),
            Dialect::Postgres | Dialect::Sqlite => {
                (P_DROP_INDEX, format!("DROP INDEX {};", self.tq(&x.name)))
            }
            _ => (
                P_DROP_INDEX,
                format!("DROP INDEX {} ON {};", self.id(&x.name), self.tq(table)),
            ),
        }
    }

    /// CREATE TABLE of a source table without its foreign keys (added once every table exists).
    fn create_table_sql(&self, t: &Table) -> String {
        if self.d == Dialect::Sqlite {
            let sql = t.sql.clone().unwrap_or_default();
            return terminated(&match self.ws.qualify {
                Some(_) => sqlite_rename_create(&sql, &self.tq(&t.name)).unwrap_or(sql),
                None => sql,
            });
        }
        let mut x = t.clone();
        x.foreign_keys.clear();
        x.indexes.clear();
        let body = self.ws.table_body(&x, None);
        format!(
            "CREATE TABLE {} (\n{}\n){};",
            self.tq(&t.name),
            body.join("\n"),
            self.ws.table_options(&x)
        )
    }

    /// A routine / trigger / view body that has `;` inside: MySQL needs a client DELIMITER around it; SQL Server
    /// (0.7.0) a batch of its own (`GO` lines around it in the script, as SSMS scripts modules: a module's body runs
    /// to the end of its batch).
    fn module(&self, w: &Canon, def: &str, name: &str) -> String {
        match self.d {
            Dialect::Mssql => strip_semicolon(&ms_module(
                def,
                "CREATE OR ALTER",
                w.qualify,
                name,
                w.schema,
                Some(&self.tgt.schema),
            ))
            .to_string(),
            Dialect::Sqlite => terminated(def),
            _ => terminated(&w.local(def)),
        }
    }

    // ------------------------------------------------------------------ plan

    fn run(mut self) -> Plan {
        let o = self.o;
        let tables_on = compared(self.src, self.tgt, PART_TABLES, o.tables);
        self.o.constraints = compared(self.src, self.tgt, PART_CONSTRAINTS, o.constraints);
        self.o.indexes = compared(self.src, self.tgt, PART_INDEXES, o.indexes);
        let views_on = compared(self.src, self.tgt, PART_VIEWS, o.views);
        let routines_on = compared(self.src, self.tgt, PART_ROUTINES, o.routines);
        let seq_on = compared(self.src, self.tgt, PART_SEQUENCES, o.sequences);
        let trig_on = compared(self.src, self.tgt, PART_TRIGGERS, o.triggers);
        if seq_on {
            self.sequences();
        }
        if routines_on {
            self.routines();
        }
        if tables_on {
            self.tables();
        }
        if views_on {
            self.views();
        }
        if trig_on {
            self.triggers();
        }
        // requirements → change ids
        let reqs = std::mem::take(&mut self.reqs);
        for (c, key) in reqs {
            let Some(&r) = self.reg.get(&key) else {
                continue;
            };
            let id = self.plan.changes[r].id.clone();
            let list = &mut self.plan.changes[c].requires;
            if r != c && !list.contains(&id) {
                list.push(id);
            }
        }
        self.plan
    }

    // ------------------------------------------------------------------ sequences

    fn sequences(&mut self) {
        let d = self.d;
        for (a, b) in pair(&self.src.sequences, &self.tgt.sequences, |s| s.name.clone()) {
            let obj = format!(
                "sequence:{}",
                a.or(b).map(|s| s.name.clone()).unwrap_or_default()
            );
            match (a, b) {
                (Some(s), None) => {
                    let c = self.change(
                        format!("sequence.create|{}", esc(&s.name)),
                        obj,
                        "+",
                        format!("Create sequence {}", s.name),
                        0,
                        None,
                        &[format!("sequence:{}", s.name)],
                    );
                    let sql = self.create_sequence_sql(s);
                    self.stmt(c, P_SEQUENCE, 0, sql);
                }
                (None, Some(t)) => {
                    let c = self.change(
                        format!("sequence.drop|{}", esc(&t.name)),
                        obj,
                        "-",
                        format!("Drop sequence {}", t.name),
                        1,
                        None,
                        &[format!("sequence:{}", t.name)],
                    );
                    let sql = format!("DROP SEQUENCE {};", self.tq(&t.name));
                    self.stmt(c, P_DROP_SEQUENCE, 0, sql);
                }
                (s, t) => {
                    let (Some(s), Some(t)) = (s, t) else { continue };
                    let same = self.sc.sequence_lines(s)[1..] == self.tc.sequence_lines(t)[1..];
                    if same {
                        continue;
                    }
                    let retype = d == Dialect::Mssql && s.data_type != t.data_type;
                    let restart = d == Dialect::Mssql && s.start != t.start;
                    let (risk, note) = if retype {
                        (1, Some("Dropped and created again: the numbering restarts at the start value.".to_string()))
                    } else if restart {
                        (2, Some(format!("Restarts the numbering at {}: new values may collide with existing ones.", s.start)))
                    } else {
                        (0, None)
                    };
                    let c = self.change(
                        format!("sequence.alter|{}", esc(&s.name)),
                        obj,
                        "~",
                        format!("Alter sequence {}", s.name),
                        risk,
                        note,
                        &[format!("sequence:{}", s.name)],
                    );
                    if retype {
                        let drop = format!("DROP SEQUENCE {};", self.tq(&t.name));
                        self.stmt(c, P_DROP_TABLE, 0, drop);
                        let sql = self.create_sequence_sql(s);
                        self.stmt(c, P_SEQUENCE, 0, sql);
                        continue;
                    }
                    let mut parts = Vec::new();
                    if d == Dialect::Postgres {
                        parts.push(format!("AS {}", s.data_type));
                    }
                    parts.push(format!("INCREMENT BY {}", s.increment));
                    parts.push(format!("MINVALUE {}", s.min));
                    parts.push(format!("MAXVALUE {}", s.max));
                    if d == Dialect::Postgres {
                        parts.push(format!("START WITH {}", s.start));
                    } else if restart {
                        parts.push(format!("RESTART WITH {}", s.start));
                    }
                    parts.push(cache_clause(&s.cache));
                    parts.push(format!("{}CYCLE", if s.cycle { "" } else { "NO " }));
                    let sql = format!(
                        "ALTER SEQUENCE {} {};",
                        self.tq(&s.name),
                        parts
                            .into_iter()
                            .filter(|p| !p.is_empty())
                            .collect::<Vec<_>>()
                            .join(" ")
                    );
                    self.stmt(c, P_SEQUENCE, 0, sql);
                }
            }
        }
    }

    fn create_sequence_sql(&self, s: &Sequence) -> String {
        let parts = [
            format!("AS {}", s.data_type),
            format!("START WITH {}", s.start),
            format!("INCREMENT BY {}", s.increment),
            format!("MINVALUE {}", s.min),
            format!("MAXVALUE {}", s.max),
            cache_clause(&s.cache),
            format!("{}CYCLE", if s.cycle { "" } else { "NO " }),
        ];
        format!(
            "CREATE SEQUENCE {} {};",
            self.tq(&s.name),
            parts
                .into_iter()
                .filter(|p| !p.is_empty())
                .collect::<Vec<_>>()
                .join(" ")
        )
    }

    // ------------------------------------------------------------------ routines

    fn routines(&mut self) {
        let d = self.d;
        let src = self.src;
        let tgt = self.tgt;
        let create_phase = if d == Dialect::Postgres {
            P_ROUTINE_PG
        } else {
            P_ROUTINE
        };
        for (a, b) in pair(&src.routines, &tgt.routines, |r| {
            (r.kind.clone(), routine_id(r))
        }) {
            let x = a.or(b).expect("one side");
            let obj = format!("{}:{}", x.kind, routine_id(x));
            let key = format!("routine:{}", routine_id(x));
            let what = format!("{} {}", x.kind, routine_id(x));
            match (a, b) {
                (Some(s), None) => {
                    let c = self.change(
                        format!("routine.create|{}|{}", x.kind, esc(&routine_id(x))),
                        obj,
                        "+",
                        format!("Create {}", what),
                        0,
                        None,
                        &[key],
                    );
                    let w = self.ws;
                    let sql = self.module(&w, &s.definition, &s.name);
                    self.stmt(c, create_phase, 0, sql);
                    self.plan.routines.insert(c);
                }
                (None, Some(t)) => {
                    let c = self.change(
                        format!("routine.drop|{}|{}", x.kind, esc(&routine_id(x))),
                        obj,
                        "-",
                        format!("Drop {}", what),
                        1,
                        Some("Code that calls it will fail.".to_string()),
                        &[key],
                    );
                    let sql = self.drop_routine_sql(t);
                    self.stmt(c, P_DROP_ROUTINE, 0, sql);
                    // triggers that call it go first (PostgreSQL)
                    for g in &tgt.triggers {
                        if trigger_function(d, &g.definition).as_deref() == Some(t.name.as_str()) {
                            self.require(c, format!("trigger:{}|{}", g.table, g.name));
                        }
                    }
                }
                (s, t) => {
                    let (Some(s), Some(t)) = (s, t) else { continue };
                    let sl = self.sc.routine_lines(s);
                    let tl = self.tc.routine_lines(t);
                    if crate::schema_diff::body_key(d, &sl, self.o.ignore_whitespace)
                        == crate::schema_diff::body_key(d, &tl, self.o.ignore_whitespace)
                    {
                        continue;
                    }
                    let recreate =
                        d == Dialect::Mysql || (d == Dialect::Postgres && s.result != t.result);
                    let c = self.change(
                        format!("routine.replace|{}|{}", x.kind, esc(&routine_id(x))),
                        obj,
                        "~",
                        format!("Replace {}", what),
                        if recreate && d == Dialect::Postgres {
                            1
                        } else {
                            0
                        },
                        (recreate && d == Dialect::Postgres).then(|| {
                            "Its result type changed: dropped and created again.".to_string()
                        }),
                        &[key],
                    );
                    if recreate {
                        let drop = self.drop_routine_sql(t);
                        self.stmt(c, P_DROP_ROUTINE_EARLY, 0, drop);
                    }
                    let w = self.ws;
                    let sql = self.module(&w, &s.definition, &s.name);
                    self.stmt(c, create_phase, 0, sql);
                    self.plan.routines.insert(c);
                }
            }
        }
    }

    fn drop_routine_sql(&self, r: &Routine) -> String {
        let word = if r.kind == "procedure" {
            "PROCEDURE"
        } else {
            "FUNCTION"
        };
        let args = if self.d == Dialect::Postgres {
            r.signature.clone()
        } else {
            String::new()
        };
        format!("DROP {} {}{};", word, self.tq(&r.name), args)
    }

    // ------------------------------------------------------------------ tables

    fn tables(&mut self) {
        let src = self.src;
        let tgt = self.tgt;
        let o = self.o;
        let (sc, tc) = (self.sc, self.tc);
        let pairs = pair(&src.tables, &tgt.tables, |t| t.name.clone());
        let mut diffs: HashMap<String, TableDiff> = HashMap::new();
        for (a, b) in &pairs {
            if let (Some(a), Some(b)) = (a, b) {
                diffs.insert(a.name.clone(), diff_table(&sc, &tc, a, b, &o));
            }
        }
        let dropped: BTreeSet<String> = pairs
            .iter()
            .filter(|(a, _)| a.is_none())
            .filter_map(|(_, b)| b.map(|t| t.name.clone()))
            .collect();
        let created: BTreeSet<String> = pairs
            .iter()
            .filter(|(_, b)| b.is_none())
            .filter_map(|(a, _)| a.map(|t| t.name.clone()))
            .collect();
        for (a, b) in &pairs {
            match (a, b) {
                (Some(s), None) => self.create_table(s, &created),
                (None, Some(t)) => self.drop_table(t, &dropped),
                (s, t) => {
                    let (Some(s), Some(t)) = (s, t) else { continue };
                    let td = diffs.get(&s.name).expect("diffed");
                    if !td.is_empty() {
                        self.change_table(s, t, td, &diffs, &dropped, &created);
                    }
                }
            }
        }
    }

    fn create_table(&mut self, s: &Table, created: &BTreeSet<String>) {
        let t = only(s, &self.o);
        let c = self.change(
            format!("table.create|{}", esc(&t.name)),
            format!("table:{}", t.name),
            "+",
            format!("Create table {}", t.name),
            0,
            None,
            &[
                format!("table.create:{}", t.name),
                format!("table:{}", t.name),
            ],
        );
        let sql = self.create_table_sql(&t);
        self.stmt(c, P_CREATE_TABLE, 0, sql);
        let w = self.ws;
        for x in &t.indexes {
            let (_, sql) = self.create_index_sql(&w, &t.name, x, false);
            self.stmt(c, P_CREATE_INDEX, 0, sql);
        }
        if self.d != Dialect::Sqlite {
            for f in &t.foreign_keys {
                for sql in self.add_fk_sql(&w, &t.name, f) {
                    self.stmt(c, P_ADD_FK, 0, sql);
                }
                if f.ref_schema == self.src.schema
                    && created.contains(&f.ref_table)
                    && f.ref_table != t.name
                {
                    self.require(c, format!("table.create:{}", f.ref_table));
                }
            }
        }
    }

    fn drop_table(&mut self, t: &Table, dropped: &BTreeSet<String>) {
        let c = self.change(
            format!("table.drop|{}", esc(&t.name)),
            format!("table:{}", t.name),
            "-",
            format!("Drop table {}", t.name),
            2,
            Some(format!(
                "Deletes the table and its rows{}.",
                if self.labels.target_name.is_empty() {
                    String::new()
                } else {
                    format!(" in {}", self.labels.target_name)
                }
            )),
            &[
                format!("table.drop:{}", t.name),
                format!("table:{}", t.name),
            ],
        );
        if self.d == Dialect::Sqlite {
            self.plan.fk_off.insert(c);
        } else {
            for f in &t.foreign_keys {
                let sql = self.drop_fk_sql(&t.name, f);
                self.stmt(c, P_DROP_FK, 0, sql);
            }
            // foreign keys of other tables that point here
            for x in &self.tgt.tables {
                if x.name == t.name {
                    continue;
                }
                for f in &x.foreign_keys {
                    if f.ref_table == t.name && f.ref_schema == self.tgt.schema {
                        let key = if dropped.contains(&x.name) {
                            format!("table.drop:{}", x.name)
                        } else {
                            format!("fk:{}|{}", x.name, f.name)
                        };
                        self.require(c, key);
                    }
                }
            }
        }
        let sql = format!("DROP TABLE {};", self.tq(&t.name));
        self.stmt(c, P_DROP_TABLE, 0, sql);
        let views = self.views_reading(&t.name, None);
        for v in views {
            self.require(c, format!("view:{}", v));
        }
    }

    /// PostgreSQL: target views that read `table` (`column`, or any of it) and the views that read those.
    fn views_reading(&mut self, table: &str, column: Option<&str>) -> Vec<String> {
        let tgt = self.tgt;
        if self.d == Dialect::Sqlite {
            // SQLite (before 3.35) refuses to rename a table while a view names a missing one: every view
            // that names the table is dropped around its rebuild
            let out: Vec<String> = tgt
                .views
                .iter()
                .filter(|v| names_object(self.d, &v.definition, table))
                .map(|v| v.name.clone())
                .collect();
            for v in &out {
                self.forced.insert(v.clone());
            }
            return out;
        }
        if self.d != Dialect::Postgres {
            return Vec::new();
        }
        let mut out: Vec<String> = tgt
            .views
            .iter()
            .filter(|v| {
                v.depends_on.iter().any(|dep| {
                    dep.schema == tgt.schema
                        && dep.name == table
                        && match (column, &dep.column) {
                            (Some(c), Some(dc)) => dc == c,
                            _ => true,
                        }
                })
            })
            .map(|v| v.name.clone())
            .collect();
        let mut i = 0;
        while i < out.len() {
            let name = out[i].clone();
            for v in &tgt.views {
                let reads = v
                    .depends_on
                    .iter()
                    .any(|dep| dep.schema == tgt.schema && dep.name == name);
                if reads && !out.contains(&v.name) {
                    out.push(v.name.clone());
                }
            }
            i += 1;
        }
        for v in &out {
            self.forced.insert(v.clone());
        }
        out
    }

    #[allow(clippy::too_many_arguments)]
    fn change_table(
        &mut self,
        s: &Table,
        t: &Table,
        td: &TableDiff,
        diffs: &HashMap<String, TableDiff>,
        dropped: &BTreeSet<String>,
        created: &BTreeSet<String>,
    ) {
        if self.d == Dialect::Sqlite {
            self.change_sqlite_table(s, t, td);
            return;
        }
        let name = s.name.clone();
        let obj = format!("table:{}", name);
        // columns
        for c in &td.added {
            self.add_column(s, c, &obj);
        }
        for (a, b, ch) in &td.changed {
            self.alter_column(s, t, a, b, ch, &obj, diffs, dropped);
        }
        for c in &td.removed {
            self.drop_column(t, c, &obj, diffs, dropped);
        }
        if td.options {
            let changed: Vec<&String> = s
                .options
                .iter()
                .filter(|x| !t.options.contains(x))
                .filter(|x| !(self.o.ignore_collation && x.starts_with("COLLATE=")))
                .collect();
            let c = self.change(
                format!("table.options|{}", esc(&name)),
                obj.clone(),
                "~",
                format!("Change table options of {}", name),
                1,
                Some("A storage engine change rebuilds the table.".to_string()),
                &[],
            );
            if self.d == Dialect::Mysql && !changed.is_empty() {
                let sql = format!(
                    "{} {};",
                    self.alter(&name),
                    changed
                        .iter()
                        .map(|x| x.as_str())
                        .collect::<Vec<_>>()
                        .join(" ")
                );
                self.stmt(c, P_ALTER_TABLE, 0, sql);
            } else {
                self.unsupported(
                    c,
                    "The table's options (partitioning) can't be changed in place",
                );
            }
        }
        let ws = self.ws;
        // primary key
        if let Some((a, b)) = td.primary_key {
            let (glyph, label, risk, note) = match (a, b) {
                (Some(_), None) => (
                    "+",
                    format!("Add primary key to {}", name),
                    0,
                    Some("Fails if key values repeat or are NULL.".to_string()),
                ),
                (None, Some(_)) => ("-", format!("Drop primary key of {}", name), 1, None),
                _ => (
                    "~",
                    format!("Change primary key of {}", name),
                    0,
                    Some("Dropped and re-added; existing rows re-checked.".to_string()),
                ),
            };
            let c = self.change(
                format!("pk|{}", esc(&name)),
                obj.clone(),
                glyph,
                label,
                risk,
                note,
                &[format!("pk:{}", name)],
            );
            if let Some(k) = b {
                let sql = self.drop_key_sql(&name, k, true);
                self.stmt(c, P_DROP_KEY, 0, sql);
                self.key_dependents(c, t, &k.columns, diffs, dropped);
            }
            if let Some(k) = a {
                let sql = self.add_key_sql(&ws, &name, k, true);
                self.stmt(c, P_ADD_KEY, 0, sql);
            }
        }
        for (a, b) in &td.uniques {
            let n = a.or(*b).map(|k| k.name.clone()).unwrap_or_default();
            let (glyph, label, risk, note) = match (a, b) {
                (Some(_), None) => (
                    "+",
                    format!("Add unique constraint {}", n),
                    0,
                    Some("Fails if existing values repeat.".to_string()),
                ),
                (None, Some(_)) => ("-", format!("Drop unique constraint {}", n), 1, None),
                _ => (
                    "~",
                    format!("Change unique constraint {}", n),
                    0,
                    Some("Dropped and re-added; existing rows re-checked.".to_string()),
                ),
            };
            let c = self.change(
                format!(
                    "unique|{}|{}|{}",
                    esc(&name),
                    esc(&n),
                    side_tag(a.is_some(), b.is_some())
                ),
                obj.clone(),
                glyph,
                label,
                risk,
                note,
                &b.map(|k| vec![format!("key:{}|{}", name, k.name)])
                    .unwrap_or_default(),
            );
            if let Some(k) = b {
                let sql = self.drop_key_sql(&name, k, false);
                self.stmt(c, P_DROP_KEY, 0, sql);
                self.key_dependents(c, t, &k.columns, diffs, dropped);
            }
            if let Some(k) = a {
                let sql = self.add_key_sql(&ws, &name, k, false);
                self.stmt(c, P_ADD_KEY, 0, sql);
            }
        }
        for (a, b) in &td.checks {
            let n = a.or(*b).map(|k| k.name.clone()).unwrap_or_default();
            let (glyph, label, risk, note) = match (a, b) {
                (Some(_), None) => (
                    "+",
                    format!("Add check {}", n),
                    0,
                    Some("Fails if existing rows don't satisfy it.".to_string()),
                ),
                (None, Some(_)) => ("-", format!("Drop check {}", n), 1, None),
                _ => (
                    "~",
                    format!("Change check {}", n),
                    0,
                    Some("Dropped and re-added; existing rows re-checked.".to_string()),
                ),
            };
            let c = self.change(
                format!(
                    "check|{}|{}|{}",
                    esc(&name),
                    esc(&n),
                    side_tag(a.is_some(), b.is_some())
                ),
                obj.clone(),
                glyph,
                label,
                risk,
                note,
                &b.map(|k| vec![format!("check:{}|{}", name, k.name)])
                    .unwrap_or_default(),
            );
            if let Some(k) = b {
                let sql = self.drop_check_sql(&name, k);
                self.stmt(c, P_DROP_KEY, 0, sql);
            }
            if let Some(k) = a {
                let sql = self.add_check_sql(&ws, &name, k);
                self.stmt(c, P_ADD_KEY, 0, sql);
            }
        }
        for (a, b) in &td.foreign_keys {
            let n = a.or(*b).map(|k| k.name.clone()).unwrap_or_default();
            let (glyph, label, risk, note) = match (a, b) {
                (Some(_), None) => (
                    "+",
                    format!("Add foreign key {}", n),
                    0,
                    Some("Existing rows are checked.".to_string()),
                ),
                (None, Some(_)) => ("-", format!("Drop foreign key {}", n), 1, None),
                (x, y) => {
                    let (Some(x), Some(y)) = (x, y) else { continue };
                    let mut what = Vec::new();
                    if x.on_delete != y.on_delete {
                        what.push(format!("ON DELETE {}", x.on_delete));
                    }
                    if x.on_update != y.on_update {
                        what.push(format!("ON UPDATE {}", x.on_update));
                    }
                    if what.is_empty() {
                        what.push("new definition".to_string());
                    }
                    (
                        "~",
                        format!("{}: {}", n, what.join(", ")),
                        0,
                        Some("Dropped and re-added; existing rows re-checked.".to_string()),
                    )
                }
            };
            let c = self.change(
                format!(
                    "fk|{}|{}|{}",
                    esc(&name),
                    esc(&n),
                    side_tag(a.is_some(), b.is_some())
                ),
                obj.clone(),
                glyph,
                label,
                risk,
                note,
                &b.map(|k| vec![format!("fk:{}|{}", name, k.name)])
                    .unwrap_or_default(),
            );
            if let Some(k) = b {
                let sql = self.drop_fk_sql(&name, k);
                self.stmt(c, P_DROP_FK, 0, sql);
            }
            if let Some(k) = a {
                for sql in self.add_fk_sql(&ws, &name, k) {
                    self.stmt(c, P_ADD_FK, 0, sql);
                }
                if k.ref_schema == self.src.schema && created.contains(&k.ref_table) {
                    self.require(c, format!("table.create:{}", k.ref_table));
                }
            }
        }
        for (a, b) in &td.indexes {
            let n = a.or(*b).map(|k| k.name.clone()).unwrap_or_default();
            let (glyph, label, risk, note) = match (a, b) {
                (Some(_), None) => (
                    "+",
                    format!("Create index {}", n),
                    0,
                    (!self.so.online).then(|| {
                        format!("Blocks writes to {} while building, unless online.", name)
                    }),
                ),
                (None, Some(_)) => (
                    "-",
                    format!("Drop index {}", n),
                    1,
                    Some(format!(
                        "Queries filtering {} by its columns may get slower.",
                        name
                    )),
                ),
                _ => ("~", format!("Rebuild index {}", n), 0, None),
            };
            let c = self.change(
                format!(
                    "index|{}|{}|{}",
                    esc(&name),
                    esc(&n),
                    side_tag(a.is_some(), b.is_some())
                ),
                obj.clone(),
                glyph,
                label,
                risk,
                note,
                &b.map(|k| vec![format!("index:{}|{}", name, k.name)])
                    .unwrap_or_default(),
            );
            if let Some(k) = b {
                let (p, sql) = self.drop_index_sql(&name, k);
                self.stmt(c, p, 0, sql);
            }
            if let Some(k) = a {
                let (p, sql) = self.create_index_sql(&ws, &name, k, true);
                // a rebuilt index: CONCURRENTLY drop and create both after the transaction, drop first
                self.stmt(c, p, 1, sql);
            }
        }
    }

    fn add_column(&mut self, s: &Table, col: &Column, obj: &str) {
        let name = &s.name;
        let w = self.ws;
        let needs_value = !col.nullable
            && col.default.is_none()
            && col.identity.is_none()
            && col.generated.is_none();
        let (risk, note) = if needs_value {
            (
                1,
                Some(format!(
                    "NOT NULL without a default: fails if {} has rows.",
                    name
                )),
            )
        } else if !col.nullable && col.default.is_some() {
            (
                0,
                Some(format!(
                    "NOT NULL with a default — existing rows get {}.",
                    w.local(col.default.as_deref().unwrap_or(""))
                )),
            )
        } else {
            (0, None)
        };
        let c = self.change(
            format!("column.add|{}|{}", esc(name), esc(&col.name)),
            obj.to_string(),
            "+",
            format!("Add column {}.{}", name, col.name),
            risk,
            note,
            &[],
        );
        let mut def = w.column_def(col);
        let add = match self.d {
            Dialect::Mssql => "ADD",
            _ => "ADD COLUMN",
        };
        if self.d == Dialect::Mssql {
            if let (Some(df), Some(n)) = (&col.default, &col.default_name) {
                if !col.default_auto_name {
                    def = w.column_def(&Column {
                        default: None,
                        ..col.clone()
                    });
                    def.push_str(&format!(
                        " CONSTRAINT {} DEFAULT {}",
                        self.id(n),
                        w.local(df)
                    ));
                }
            }
        }
        if self.d == Dialect::Mysql {
            let pos = s
                .columns
                .iter()
                .position(|x| x.name == col.name)
                .unwrap_or(0);
            def.push_str(&match pos {
                0 => " FIRST".to_string(),
                p => format!(" AFTER {}", self.id(&s.columns[p - 1].name)),
            });
        }
        let sql = format!(
            "{} {} {} {};",
            self.alter(name),
            add,
            self.id(&col.name),
            def
        );
        self.stmt(c, P_ALTER_TABLE, 0, sql);
    }

    /// Foreign keys (anywhere) that use these columns of `t` as their key or reference: unchanged ones are
    /// dropped and re-added around the change, the others' own changes are required.
    fn fk_dependents(
        &mut self,
        c: usize,
        t: &Table,
        cols: &[String],
        diffs: &HashMap<String, TableDiff>,
        dropped: &BTreeSet<String>,
        readd: bool,
    ) {
        let tgt = self.tgt;
        let wt = self.wt;
        for x in &tgt.tables {
            for f in &x.foreign_keys {
                let mine = x.name == t.name && f.columns.iter().any(|k| cols.contains(k));
                let refs = f.ref_table == t.name
                    && f.ref_schema == tgt.schema
                    && f.ref_columns.iter().any(|k| cols.contains(k));
                if !(mine || refs) {
                    continue;
                }
                if dropped.contains(&x.name) {
                    self.require(c, format!("table.drop:{}", x.name));
                    continue;
                }
                let changing = diffs.get(&x.name).is_some_and(|td| {
                    td.foreign_keys
                        .iter()
                        .any(|(_, b)| b.is_some_and(|b| b.name == f.name))
                });
                if changing || !readd {
                    self.require(c, format!("fk:{}|{}", x.name, f.name));
                    continue;
                }
                let drop = self.drop_fk_sql(&x.name, f);
                self.stmt(c, P_DROP_FK, 0, drop);
                for sql in self.add_fk_sql(&wt, &x.name, f) {
                    self.stmt(c, P_ADD_FK, 0, sql);
                }
            }
        }
    }

    /// A key of `t` is dropped: foreign keys referencing its columns go first.
    fn key_dependents(
        &mut self,
        c: usize,
        t: &Table,
        cols: &[String],
        diffs: &HashMap<String, TableDiff>,
        dropped: &BTreeSet<String>,
    ) {
        let tgt = self.tgt;
        let wt = self.wt;
        for x in &tgt.tables {
            for f in &x.foreign_keys {
                let refs = f.ref_table == t.name
                    && f.ref_schema == tgt.schema
                    && !f.ref_columns.is_empty()
                    && f.ref_columns.iter().all(|k| cols.contains(k));
                if !refs {
                    continue;
                }
                if dropped.contains(&x.name) {
                    self.require(c, format!("table.drop:{}", x.name));
                    continue;
                }
                let changing = diffs.get(&x.name).is_some_and(|td| {
                    td.foreign_keys
                        .iter()
                        .any(|(_, b)| b.is_some_and(|b| b.name == f.name))
                });
                if changing {
                    self.require(c, format!("fk:{}|{}", x.name, f.name));
                    continue;
                }
                let drop = self.drop_fk_sql(&x.name, f);
                self.stmt(c, P_DROP_FK, 0, drop);
                for sql in self.add_fk_sql(&wt, &x.name, f) {
                    self.stmt(c, P_ADD_FK, 0, sql);
                }
            }
        }
    }

    /// SQL Server: indexes, keys and checks of `t` on the column are in the way of ALTER / DROP COLUMN.
    #[allow(clippy::too_many_arguments)]
    fn mssql_dependents(
        &mut self,
        c: usize,
        t: &Table,
        col: &str,
        td: &TableDiff,
        readd: bool,
        diffs: &HashMap<String, TableDiff>,
        dropped: &BTreeSet<String>,
    ) {
        let wt = self.wt;
        let on = |cols: &[String]| cols.iter().any(|k| k == col);
        for x in &t.indexes {
            if !(on(&x.columns) || on(&x.include)) {
                continue;
            }
            let changing = td
                .indexes
                .iter()
                .any(|(_, b)| b.is_some_and(|b| b.name == x.name));
            if changing || !readd {
                self.require(c, format!("index:{}|{}", t.name, x.name));
                continue;
            }
            let (p, drop) = self.drop_index_sql(&t.name, x);
            self.stmt(c, p, 0, drop);
            let (p, sql) = self.create_index_sql(&wt, &t.name, x, false);
            self.stmt(c, p, 0, sql);
        }
        if let Some(k) = t.primary_key.as_ref().filter(|k| on(&k.columns)) {
            if td.primary_key.is_some() || !readd {
                self.require(c, format!("pk:{}", t.name));
            } else {
                let drop = self.drop_key_sql(&t.name, k, true);
                self.stmt(c, P_DROP_KEY, 0, drop);
                let add = self.add_key_sql(&wt, &t.name, k, true);
                self.stmt(c, P_ADD_KEY, 0, add);
                self.key_dependents(c, t, &k.columns, diffs, dropped);
            }
        }
        for k in t.uniques.iter().filter(|k| on(&k.columns)) {
            let changing = td
                .uniques
                .iter()
                .any(|(_, b)| b.is_some_and(|b| b.name == k.name));
            if changing || !readd {
                self.require(c, format!("key:{}|{}", t.name, k.name));
                continue;
            }
            let drop = self.drop_key_sql(&t.name, k, false);
            self.stmt(c, P_DROP_KEY, 0, drop);
            let add = self.add_key_sql(&wt, &t.name, k, false);
            self.stmt(c, P_ADD_KEY, 0, add);
            self.key_dependents(c, t, &k.columns, diffs, dropped);
        }
        for k in &t.checks {
            let uses = lex(Dialect::Mssql, &k.expression).iter().any(|tok| {
                matches!(tok.kind, Kind::Word | Kind::Ident)
                    && crate::schema_canon::ident_value(tok).eq_ignore_ascii_case(col)
            });
            if !uses {
                continue;
            }
            let changing = td
                .checks
                .iter()
                .any(|(_, b)| b.is_some_and(|b| b.name == k.name));
            if changing || !readd {
                self.require(c, format!("check:{}|{}", t.name, k.name));
                continue;
            }
            let drop = self.drop_check_sql(&t.name, k);
            self.stmt(c, P_DROP_KEY, 0, drop);
            let add = self.add_check_sql(&wt, &t.name, k);
            self.stmt(c, P_ADD_KEY, 0, add);
        }
    }

    fn drop_column(
        &mut self,
        t: &Table,
        col: &Column,
        obj: &str,
        diffs: &HashMap<String, TableDiff>,
        dropped: &BTreeSet<String>,
    ) {
        let name = t.name.clone();
        let views = self.views_reading(&name, Some(&col.name));
        let mut note = format!(
            "Deletes the column and its data{}.",
            if self.labels.target_name.is_empty() {
                String::new()
            } else {
                format!(" in {}", self.labels.target_name)
            }
        );
        if !views.is_empty() {
            note.push_str(&format!(
                " {} {} it, so {} dropped too.",
                views.join(", "),
                if views.len() == 1 { "uses" } else { "use" },
                if views.len() == 1 {
                    "the view is"
                } else {
                    "the views are"
                }
            ));
        }
        let c = self.change(
            format!("column.drop|{}|{}", esc(&name), esc(&col.name)),
            obj.to_string(),
            "-",
            format!("Drop column {}.{}", name, col.name),
            2,
            Some(note),
            &[],
        );
        for v in views {
            self.require(c, format!("view:{}", v));
        }
        let cols = vec![col.name.clone()];
        self.fk_dependents(c, t, &cols, diffs, dropped, false);
        if self.d == Dialect::Mssql {
            let td = diffs.get(&name).expect("diffed");
            self.mssql_dependents(c, t, &col.name, td, false, diffs, dropped);
            if let Some(n) = &col.default_name {
                let sql = format!("{} DROP CONSTRAINT {};", self.alter(&name), self.id(n));
                self.stmt(c, P_ALTER_TABLE, 0, sql);
            }
        }
        let sql = format!("{} DROP COLUMN {};", self.alter(&name), self.id(&col.name));
        self.stmt(c, P_ALTER_TABLE, 1, sql);
    }

    #[allow(clippy::too_many_arguments)]
    fn alter_column(
        &mut self,
        s: &Table,
        t: &Table,
        a: &Column,
        b: &Column,
        ch: &crate::schema_diff::ColumnChange,
        obj: &str,
        diffs: &HashMap<String, TableDiff>,
        dropped: &BTreeSet<String>,
    ) {
        let d = self.d;
        let name = s.name.clone();
        let w = self.ws;
        let col_q = self.id(&a.name);
        let path = format!("{}.{}", name, a.name);
        // what it does, how risky
        let mut risk = 0u8;
        let mut notes: Vec<String> = Vec::new();
        let mut checks: Vec<(String, String)> = Vec::new();
        let mut verb = String::new();
        let mut aspects = 0;
        if ch.type_name {
            aspects += 1;
            match type_move(d, &b.type_name, &a.type_name, &col_q) {
                TypeMove::Widen => verb = format!("Widen {} to {}", path, a.type_name),
                TypeMove::Narrow(cond, note) => {
                    verb = format!("Narrow {} to {}", path, a.type_name);
                    risk = 2;
                    if let Some(cnd) = cond {
                        checks.push(("too_big".to_string(), cnd));
                    }
                    notes.push(note);
                }
                TypeMove::Other => {
                    verb = format!("Change {} to {}", path, a.type_name);
                    risk = 2;
                    notes.push("Converts every value; fails if one doesn't convert.".to_string());
                }
            }
        }
        if ch.nullable {
            aspects += 1;
            if a.nullable {
                verb = format!("Allow NULL in {}", path);
            } else {
                verb = format!("Set {} NOT NULL", path);
                risk = 2;
                checks.push(("null_rows".to_string(), format!("{} IS NULL", col_q)));
                notes.push(format!(
                    "Fails if any {} is NULL (pre-check below).{}",
                    a.name,
                    if d == Dialect::Postgres {
                        format!(" Scans {} under an exclusive lock.", name)
                    } else {
                        String::new()
                    }
                ));
            }
        }
        if ch.default || ch.extra {
            aspects += 1;
            verb = format!("Change default of {}", path);
        }
        if ch.collation {
            aspects += 1;
            verb = format!("Change collation of {}", path);
        }
        if ch.identity || ch.generated {
            aspects += 1;
            verb = format!(
                "Change {} of {}",
                if ch.identity {
                    "identity"
                } else {
                    "generated expression"
                },
                path
            );
        }
        if aspects > 1 {
            let mut what = vec![a.type_name.clone()];
            if !a.nullable {
                what.push("NOT NULL".to_string());
            }
            verb = format!("Change {}: {}", path, what.join(" "));
        }
        let c = self.change(
            format!("column.alter|{}|{}", esc(&name), esc(&a.name)),
            obj.to_string(),
            "~",
            verb,
            risk,
            (!notes.is_empty()).then(|| notes.join(" ")),
            &[],
        );
        for (alias, cond) in checks {
            self.precheck(c, &name, &alias, &cond);
        }
        // in the way: foreign keys on a column whose type changes, views (PostgreSQL), SQL Server's
        // indexes / keys / checks / default
        let retype = ch.type_name || ch.collation || ch.generated;
        if retype || (d == Dialect::Mssql && ch.nullable) {
            self.fk_dependents(c, t, std::slice::from_ref(&a.name), diffs, dropped, true);
        }
        if retype {
            let views = self.views_reading(&name, Some(&a.name));
            for v in views {
                self.require(c, format!("view:{}", v));
            }
        }
        let alter = self.alter(&name);
        match d {
            Dialect::Postgres => {
                if ch.generated && (a.generated.is_none() || b.generated.is_none()) {
                    self.unsupported(
                        c,
                        "A column can't become (or stop being) generated in place",
                    );
                    return;
                }
                if ch.generated {
                    self.stmt(
                        c,
                        P_ALTER_TABLE,
                        0,
                        format!("{} DROP COLUMN {};", alter, col_q),
                    );
                    self.stmt(
                        c,
                        P_ALTER_TABLE,
                        0,
                        format!("{} ADD COLUMN {} {};", alter, col_q, w.column_def(a)),
                    );
                    return;
                }
                let serial = |x: &Column| x.type_name.ends_with("serial");
                if ch.type_name && (serial(a) || serial(b)) {
                    self.unsupported(c, "A serial column's type can't be changed in place");
                    return;
                }
                let mut out = Vec::new();
                let drop_default = (ch.type_name || ch.identity) && b.default.is_some();
                if drop_default {
                    out.push(format!("{} ALTER COLUMN {} DROP DEFAULT;", alter, col_q));
                }
                if ch.identity && b.identity.is_some() {
                    out.push(format!("{} ALTER COLUMN {} DROP IDENTITY;", alter, col_q));
                }
                if ch.type_name || ch.collation {
                    let coll = a
                        .collation
                        .as_ref()
                        .map(|x| format!(" COLLATE {}", crate::ddlgen::pg_ident(x)))
                        .unwrap_or_default();
                    out.push(format!(
                        "{} ALTER COLUMN {} TYPE {}{} USING {}::{};",
                        alter, col_q, a.type_name, coll, col_q, a.type_name
                    ));
                }
                if ch.nullable {
                    out.push(format!(
                        "{} ALTER COLUMN {} {} NOT NULL;",
                        alter,
                        col_q,
                        if a.nullable { "DROP" } else { "SET" }
                    ));
                }
                if let Some(idn) = a.identity.as_ref().filter(|_| ch.identity) {
                    out.push(format!(
                        "{} ALTER COLUMN {} ADD GENERATED {} AS IDENTITY;",
                        alter, col_q, idn
                    ));
                }
                if ch.default || drop_default {
                    match &a.default {
                        Some(df) => out.push(format!(
                            "{} ALTER COLUMN {} SET DEFAULT {};",
                            alter,
                            col_q,
                            w.local(df)
                        )),
                        None if !drop_default && a.identity.is_none() => {
                            out.push(format!("{} ALTER COLUMN {} DROP DEFAULT;", alter, col_q))
                        }
                        None => {}
                    }
                }
                for sql in out {
                    self.stmt(c, P_ALTER_TABLE, 0, sql);
                }
            }
            Dialect::Mysql => {
                let mut x = a.clone();
                x.comment = b.comment.clone();
                let mut def = w.column_def(&x);
                if let Some(cm) = &x.comment {
                    def.push_str(&format!(" COMMENT {}", string_lit(d, cm)));
                }
                let mut sql = format!("{} MODIFY COLUMN {} {}", alter, col_q, def);
                if self.so.online && !ch.type_name {
                    sql.push_str(", ALGORITHM=INPLACE, LOCK=NONE");
                }
                self.stmt(c, P_ALTER_TABLE, 0, format!("{};", sql));
            }
            _ => {
                // SQL Server
                if ch.identity {
                    self.unsupported(c, "SQL Server can't change IDENTITY in place");
                    return;
                }
                if ch.generated {
                    if b.default_name.is_some() {
                        self.unsupported(c, "A computed column can't be changed in place here");
                        return;
                    }
                    self.stmt(
                        c,
                        P_ALTER_TABLE,
                        0,
                        format!("{} DROP COLUMN {};", alter, col_q),
                    );
                    self.stmt(
                        c,
                        P_ALTER_TABLE,
                        0,
                        format!("{} ADD {} {};", alter, col_q, w.column_def(a)),
                    );
                    return;
                }
                let td = diffs.get(&name).expect("diffed");
                let retyped = ch.type_name || ch.nullable || ch.collation;
                if retyped {
                    self.mssql_dependents(c, t, &a.name, td, true, diffs, dropped);
                }
                let redo_default = b.default_name.is_some() && (ch.default || retyped);
                if let Some(n) = b.default_name.as_ref().filter(|_| redo_default) {
                    self.stmt(
                        c,
                        P_DROP_KEY,
                        0,
                        format!("{} DROP CONSTRAINT {};", alter, self.id(n)),
                    );
                }
                if retyped {
                    let coll = a
                        .collation
                        .as_ref()
                        .map(|x| format!(" COLLATE {}", x))
                        .unwrap_or_default();
                    self.stmt(
                        c,
                        P_ALTER_TABLE,
                        0,
                        format!(
                            "{} ALTER COLUMN {} {}{} {};",
                            alter,
                            col_q,
                            a.type_name,
                            coll,
                            if a.nullable { "NULL" } else { "NOT NULL" }
                        ),
                    );
                }
                if let Some(df) = a.default.as_ref().filter(|_| ch.default || redo_default) {
                    let named = match (&a.default_name, a.default_auto_name) {
                        (Some(n), false) => format!("CONSTRAINT {} ", self.id(n)),
                        _ => String::new(),
                    };
                    self.stmt(
                        c,
                        P_ADD_KEY,
                        0,
                        format!(
                            "{} ADD {}DEFAULT {} FOR {};",
                            alter,
                            named,
                            w.local(df),
                            col_q
                        ),
                    );
                }
            }
        }
    }

    // ------------------------------------------------------------------ SQLite tables

    fn change_sqlite_table(&mut self, s: &Table, t: &Table, td: &TableDiff) {
        let name = s.name.clone();
        let obj = format!("table:{}", name);
        let simple_add = |c: &Column| {
            let def = collapse(Dialect::Sqlite, c.definition.as_deref().unwrap_or(""))
                .to_ascii_uppercase();
            let blocked = [
                "PRIMARY",
                "UNIQUE",
                "GENERATED",
                " AS (",
                "CURRENT_",
                "DEFAULT (",
            ]
            .iter()
            .any(|w| def.contains(w))
                || def.starts_with("AS ")
                || (def.contains("NOT NULL") && !def.contains("DEFAULT"))
                || (def.contains("REFERENCES")
                    && def.contains("DEFAULT")
                    && !def.contains("DEFAULT NULL"));
            !blocked
        };
        let rebuild = !td.removed.is_empty()
            || !td.changed.is_empty()
            || !td.items.is_empty()
            || td.options
            || td.added.iter().any(|c| !simple_add(c));
        if !rebuild {
            for c in &td.added {
                let ch = self.change(
                    format!("column.add|{}|{}", esc(&name), esc(&c.name)),
                    obj.clone(),
                    "+",
                    format!("Add column {}.{}", name, c.name),
                    0,
                    None,
                    &[],
                );
                let sql = format!(
                    "{} ADD COLUMN {} {};",
                    self.alter(&name),
                    self.id(&c.name),
                    collapse(Dialect::Sqlite, c.definition.as_deref().unwrap_or(""))
                );
                self.stmt(ch, P_ALTER_TABLE, 0, sql);
            }
            self.sqlite_indexes(s, td);
            return;
        }
        self.rebuilt.insert(name.clone());
        let views = self.views_reading(&name, None);
        for g in &self.tgt.triggers {
            if g.table != name && names_object(self.d, &g.definition, &name) {
                self.forced_triggers
                    .insert((g.table.clone(), g.name.clone()));
            }
        }
        let mut what = Vec::new();
        let mut risk = 0u8;
        let mut notes = Vec::new();
        let mut checks = Vec::new();
        for c in &td.added {
            what.push(format!("add {}", c.name));
        }
        for (a, b, ch) in &td.changed {
            what.push(format!(
                "{} {}",
                a.name,
                collapse(
                    Dialect::Sqlite,
                    a.definition.as_deref().unwrap_or(&a.type_name)
                )
            ));
            if !a.nullable && b.nullable {
                risk = 2;
                checks.push(format!("{} IS NULL", self.id(&a.name)));
                notes.push(format!(
                    "Fails if any {} is NULL (pre-check below).",
                    a.name
                ));
            }
            let _ = ch;
        }
        if !td.removed.is_empty() {
            risk = 2;
            notes.push(format!(
                "Deletes {} and {} data.",
                td.removed
                    .iter()
                    .map(|c| c.name.clone())
                    .collect::<Vec<_>>()
                    .join(", "),
                if td.removed.len() == 1 {
                    "its"
                } else {
                    "their"
                }
            ));
        }
        for c in &td.removed {
            what.push(format!("drop {}", c.name));
        }
        if !td.items.is_empty() || td.options {
            what.push("constraints".to_string());
            if td.items.iter().any(|(a, _)| a.is_some()) {
                risk = risk.max(1);
                notes.push("Fails if existing rows don't satisfy the new constraints.".to_string());
            }
        }
        notes.insert(0, "SQLite can’t alter a table in place: it is rebuilt (create new → copy rows → drop → rename), as Table designer › Apply does.".to_string());
        let c = self.change(
            format!("table.rebuild|{}", esc(&name)),
            obj,
            "~",
            format!("Rebuild {}: {}", name, what.join(" · ")),
            risk,
            Some(notes.join(" ")),
            &[format!("table:{}", name)],
        );
        self.plan.fk_off.insert(c);
        for v in views {
            self.require(c, format!("view:{}", v));
        }
        let forced: Vec<String> = self
            .forced_triggers
            .iter()
            .filter(|(t, _)| t != &name)
            .map(|(t, n)| format!("trigger:{}|{}", t, n))
            .collect();
        for k in forced {
            self.require(c, k);
        }
        for cond in checks {
            self.precheck(c, &name, "null_rows", &cond);
        }
        let mut tmp = format!("{}_new", name);
        while self.src.table(&tmp).is_some() || self.tgt.table(&tmp).is_some() {
            tmp.push('_');
        }
        let sql = s.sql.clone().unwrap_or_default();
        let create = sqlite_rename_create(&sql, &self.tq(&tmp)).unwrap_or(sql);
        self.stmt(c, P_ALTER_TABLE, 0, terminated(&create));
        let copy: Vec<String> = s
            .columns
            .iter()
            .filter(|x| x.generated.is_none())
            .filter(|x| t.column(&x.name).is_some_and(|y| y.generated.is_none()))
            .map(|x| self.id(&x.name))
            .collect();
        if !copy.is_empty() {
            let cols = copy.join(", ");
            self.stmt(
                c,
                P_ALTER_TABLE,
                0,
                format!(
                    "INSERT INTO {} ({})\n    SELECT {} FROM {};",
                    self.tq(&tmp),
                    cols,
                    cols,
                    self.tq(&name)
                ),
            );
        }
        self.stmt(
            c,
            P_ALTER_TABLE,
            0,
            format!("DROP TABLE {};", self.tq(&name)),
        );
        self.stmt(
            c,
            P_ALTER_TABLE,
            0,
            format!(
                "ALTER TABLE {} RENAME TO {};",
                self.tq(&tmp),
                self.id(&name)
            ),
        );
        if self.src.has_part(PART_INDEXES) {
            for x in &s.indexes {
                self.stmt(c, P_ALTER_TABLE, 0, terminated(&x.definition));
            }
        }
        if self.src.has_part(PART_TRIGGERS) && self.o.triggers {
            for g in self.src.triggers.iter().filter(|g| g.table == name) {
                self.stmt(c, P_ALTER_TABLE, 0, terminated(&g.definition));
            }
        }
    }

    fn sqlite_indexes(&mut self, s: &Table, td: &TableDiff) {
        let name = s.name.clone();
        for (a, b) in &td.indexes {
            let n = a.or(*b).map(|k| k.name.clone()).unwrap_or_default();
            let (glyph, label, risk) = match (a, b) {
                (Some(_), None) => ("+", format!("Create index {}", n), 0),
                (None, Some(_)) => ("-", format!("Drop index {}", n), 1),
                _ => ("~", format!("Rebuild index {}", n), 0),
            };
            let c = self.change(
                format!(
                    "index|{}|{}|{}",
                    esc(&name),
                    esc(&n),
                    side_tag(a.is_some(), b.is_some())
                ),
                format!("table:{}", name),
                glyph,
                label,
                risk,
                None,
                &[],
            );
            if let Some(k) = b {
                let (p, sql) = self.drop_index_sql(&name, k);
                self.stmt(c, p, 0, sql);
            }
            if let Some(k) = a {
                self.stmt(c, P_CREATE_INDEX, 0, terminated(&k.definition));
            }
        }
    }

    // ------------------------------------------------------------------ views

    /// Views (of a snapshot) in creation order: a view after the views it reads (catalog dependencies, else
    /// names in its text). Cycles are broken by name order.
    fn view_order(&self, snap: &SchemaSnapshot) -> Vec<String> {
        let names: Vec<String> = snap.views.iter().map(|v| v.name.clone()).collect();
        let reads = |v: &View| -> Vec<String> {
            let mut out: Vec<String> = v
                .depends_on
                .iter()
                .filter(|dep| dep.schema == snap.schema && names.contains(&dep.name))
                .map(|dep| dep.name.clone())
                .collect();
            for t in lex(self.d, &v.definition) {
                if matches!(t.kind, Kind::Word | Kind::Ident) {
                    let n = crate::schema_canon::ident_value(&t);
                    if let Some(m) = names.iter().find(|x| x.eq_ignore_ascii_case(&n)) {
                        if m != &v.name && !out.contains(m) {
                            out.push(m.clone());
                        }
                    }
                }
            }
            out
        };
        let mut order: Vec<String> = Vec::new();
        let mut visiting: BTreeSet<String> = BTreeSet::new();
        fn visit(
            n: &str,
            snap: &SchemaSnapshot,
            reads: &dyn Fn(&View) -> Vec<String>,
            order: &mut Vec<String>,
            visiting: &mut BTreeSet<String>,
        ) {
            if order.iter().any(|x| x == n) || !visiting.insert(n.to_string()) {
                return;
            }
            for v in snap.views.iter().filter(|v| v.name == n) {
                for r in reads(v) {
                    visit(&r, snap, reads, order, visiting);
                }
            }
            order.push(n.to_string());
        }
        let mut sorted = names.clone();
        sorted.sort();
        for n in &sorted {
            visit(n, snap, &reads, &mut order, &mut visiting);
        }
        order
    }

    fn views(&mut self) {
        let d = self.d;
        let src = self.src;
        let tgt = self.tgt;
        let src_order = self.view_order(src);
        let tgt_order = self.view_order(tgt);
        let rank =
            |order: &[String], n: &str| order.iter().position(|x| x == n).unwrap_or(0) as i64;
        let pairs = pair(&src.views, &tgt.views, |v| v.name.clone());
        let status: HashMap<String, String> = self
            .comparison
            .objects
            .iter()
            .filter(|o| o.kind.contains("view"))
            .map(|o| (o.name.clone(), o.status.clone()))
            .collect();
        // PostgreSQL: a changed view that CREATE OR REPLACE can't change, and the views reading a view that is
        // dropped, are dropped and created again (repeat until nothing new)
        if d == Dialect::Postgres {
            loop {
                let before = self.forced.len();
                for (a, b) in &pairs {
                    let Some(t) = b else { continue };
                    let changed = status.get(&t.name).map(String::as_str) == Some(DIFFERENT);
                    let rebuild = match a {
                        None => true,
                        Some(s) => changed && (self.forced.contains(&t.name) || !replaceable(s, t)),
                    };
                    if rebuild {
                        for v in &tgt.views {
                            if v.depends_on
                                .iter()
                                .any(|dep| dep.schema == tgt.schema && dep.name == t.name)
                            {
                                self.forced.insert(v.name.clone());
                            }
                        }
                        if a.is_some() {
                            self.forced.insert(t.name.clone());
                        }
                    }
                }
                if self.forced.len() == before {
                    break;
                }
            }
        }
        let src_tables: BTreeSet<String> = src.tables.iter().map(|t| t.name.clone()).collect();
        let tgt_tables: BTreeSet<String> = tgt.tables.iter().map(|t| t.name.clone()).collect();
        let tgt_views: BTreeSet<String> = tgt.views.iter().map(|v| v.name.clone()).collect();
        for (a, b) in &pairs {
            let x = a.or(*b).expect("one side");
            let kind = if x.materialized {
                "materialized view"
            } else {
                "view"
            };
            let obj = format!("view:{}", x.name);
            let key = format!("view:{}", x.name);
            let st = status.get(&x.name).cloned().unwrap_or_default();
            let forced = self.forced.contains(&x.name);
            let (glyph, label, risk, note, drop, create, replace) = match (a, b) {
                (Some(_), None) => (
                    "+",
                    format!("Create {} {}", kind, x.name),
                    0,
                    None,
                    false,
                    true,
                    false,
                ),
                (None, Some(_)) => (
                    "-",
                    format!("Drop {} {}", kind, x.name),
                    1,
                    Some(format!(
                        "Only in {}. Queries that use it will fail.",
                        if self.labels.target_name.is_empty() {
                            "the target"
                        } else {
                            &self.labels.target_name
                        }
                    )),
                    true,
                    false,
                    false,
                ),
                (Some(s), Some(t)) if st == DIFFERENT => {
                    let rebuild = match d {
                        Dialect::Postgres => forced || !replaceable(s, t),
                        Dialect::Sqlite => true,
                        _ => false,
                    };
                    if rebuild && d == Dialect::Postgres {
                        ("~", format!("Rebuild {} {}", kind, x.name), 1, Some("Dropped and created again: CREATE OR REPLACE can’t remove or change its columns. Grants on it are lost.".to_string()), true, true, false)
                    } else if rebuild {
                        (
                            "~",
                            format!("Replace {} {}", kind, x.name),
                            0,
                            None,
                            true,
                            true,
                            false,
                        )
                    } else {
                        (
                            "~",
                            format!("Replace {} {}", kind, x.name),
                            0,
                            None,
                            false,
                            true,
                            true,
                        )
                    }
                }
                (Some(_), Some(_)) if forced => (
                    "~",
                    format!("Recreate {} {}", kind, x.name),
                    0,
                    Some(
                        "It reads something that changes: dropped before and created again after."
                            .to_string(),
                    ),
                    true,
                    true,
                    false,
                ),
                _ => continue,
            };
            let c = self.change(
                format!("view|{}", esc(&x.name)),
                obj,
                glyph,
                label,
                risk,
                note,
                &[key],
            );
            if drop {
                let t = b.expect("target view");
                let sql = format!(
                    "DROP {}VIEW {};",
                    if t.materialized { "MATERIALIZED " } else { "" },
                    self.tq(&t.name)
                );
                let r = -rank(&tgt_order, &t.name);
                self.stmt(c, P_DROP_VIEW, r, sql);
                // views reading this one go first
                for v in &tgt.views {
                    if v.name != t.name
                        && v.depends_on
                            .iter()
                            .any(|dep| dep.schema == tgt.schema && dep.name == t.name)
                    {
                        self.require(c, format!("view:{}", v.name));
                    }
                }
            }
            if create {
                let s = a.expect("source view");
                let sql = self.create_view_sql(s, replace);
                let r = rank(&src_order, &s.name);
                self.stmt(c, P_CREATE_VIEW, r, sql);
                // what it reads that is new
                for t in lex(d, &s.definition) {
                    if matches!(t.kind, Kind::Word | Kind::Ident) {
                        let n = crate::schema_canon::ident_value(&t);
                        if n == s.name {
                            continue;
                        }
                        if src_tables.contains(&n) && !tgt_tables.contains(&n) {
                            self.require(c, format!("table.create:{}", n));
                        }
                        if src.views.iter().any(|v| v.name == n) && !tgt_views.contains(&n) {
                            self.require(c, format!("view:{}", n));
                        }
                    }
                }
            }
        }
    }

    fn create_view_sql(&self, v: &View, replace: bool) -> String {
        match self.d {
            Dialect::Postgres | Dialect::Mysql => {
                let opts: String = v.options.iter().map(|o| format!(" {}", o)).collect();
                format!(
                    "CREATE {}{}VIEW {} AS\n{}{};",
                    if replace { "OR REPLACE " } else { "" },
                    if v.materialized { "MATERIALIZED " } else { "" },
                    self.tq(&v.name),
                    self.ws.local(strip_semicolon(&v.definition)),
                    opts
                )
            }
            _ => {
                let w = self.ws;
                self.module(&w, &v.definition, &v.name)
            }
        }
    }

    // ------------------------------------------------------------------ triggers

    fn triggers(&mut self) {
        let d = self.d;
        let src = self.src;
        let tgt = self.tgt;
        let dropped_tables: BTreeSet<String> = tgt
            .tables
            .iter()
            .filter(|t| src.table(&t.name).is_none())
            .map(|t| t.name.clone())
            .collect();
        let new_tables: BTreeSet<String> = src
            .tables
            .iter()
            .filter(|t| tgt.table(&t.name).is_none())
            .map(|t| t.name.clone())
            .collect();
        for (a, b) in pair(&src.triggers, &tgt.triggers, |g| {
            (g.table.clone(), g.name.clone())
        }) {
            let x = a.or(b).expect("one side");
            if self.rebuilt.contains(&x.table) {
                continue;
            }
            let obj = format!("trigger:{}.{}", x.table, x.name);
            let key = format!("trigger:{}|{}", x.table, x.name);
            match (a, b) {
                (None, Some(_)) if dropped_tables.contains(&x.table) => continue,
                (Some(s), Some(t)) => {
                    let sl = self.sc.trigger_lines(s);
                    let tl = self.tc.trigger_lines(t);
                    let forced = self
                        .forced_triggers
                        .contains(&(t.table.clone(), t.name.clone()));
                    if !forced
                        && crate::schema_diff::body_key(d, &sl, self.o.ignore_whitespace)
                            == crate::schema_diff::body_key(d, &tl, self.o.ignore_whitespace)
                    {
                        continue;
                    }
                }
                _ => {}
            }
            let (glyph, label, risk, note) = match (a, b) {
                (Some(_), None) => ("+", format!("Create trigger {}", x.name), 0, None),
                (None, Some(_)) => (
                    "-",
                    format!("Drop trigger {}", x.name),
                    1,
                    Some(format!("{} no longer runs it.", x.table)),
                ),
                _ => ("~", format!("Replace trigger {}", x.name), 0, None),
            };
            let c = self.change(
                format!("trigger|{}|{}", esc(&x.table), esc(&x.name)),
                obj,
                glyph,
                label,
                risk,
                note,
                &[key],
            );
            if let Some(t) = b.filter(|_| d != Dialect::Mssql || a.is_none()) {
                let sql = match d {
                    Dialect::Postgres => format!(
                        "DROP TRIGGER {} ON {};",
                        self.id(&t.name),
                        self.tq(&t.table)
                    ),
                    _ => format!("DROP TRIGGER {};", self.tq(&t.name)),
                };
                self.stmt(c, P_DROP_TRIGGER, 0, sql);
            }
            if let Some(s) = a {
                let w = self.ws;
                let sql = self.module(&w, &s.definition, &s.name);
                self.stmt(c, P_CREATE_TRIGGER, 0, sql);
                if new_tables.contains(&s.table) {
                    self.require(c, format!("table.create:{}", s.table));
                }
                if let Some(f) = trigger_function(d, &s.definition) {
                    for r in &src.routines {
                        if r.name == f {
                            self.require(c, format!("routine:{}", routine_id(r)));
                        }
                    }
                }
            }
        }
    }
}

/// Does the SQL text name `object` (a name token outside strings / comments)?
fn names_object(d: Dialect, sql: &str, object: &str) -> bool {
    lex(d, sql).iter().any(|t| {
        matches!(t.kind, Kind::Word | Kind::Ident)
            && crate::schema_canon::ident_value(t).eq_ignore_ascii_case(object)
    })
}

/// Change id suffix: added, dropped or changed (names may repeat when constraints match by definition).
fn side_tag(source: bool, target: bool) -> &'static str {
    match (source, target) {
        (true, false) => "add",
        (false, true) => "drop",
        _ => "change",
    }
}

fn cache_clause(cache: &str) -> String {
    match cache {
        "" => String::new(),
        "0" => "NO CACHE".to_string(),
        n => format!("CACHE {}", n),
    }
}

/// PostgreSQL: may CREATE OR REPLACE VIEW turn the target view into the source one (same kind, the old
/// columns first with the same names and types)?
fn replaceable(s: &View, t: &View) -> bool {
    !s.materialized
        && !t.materialized
        && !t.columns.is_empty()
        && s.columns.len() >= t.columns.len()
        && s.columns[..t.columns.len()] == t.columns[..]
}

/// The function a PostgreSQL trigger runs (`EXECUTE FUNCTION f(…)` / `EXECUTE PROCEDURE f(…)`).
pub fn trigger_function(d: Dialect, def: &str) -> Option<String> {
    if d != Dialect::Postgres {
        return None;
    }
    let toks: Vec<_> = lex(d, def)
        .into_iter()
        .filter(|t| !matches!(t.kind, Kind::Space | Kind::Comment))
        .collect();
    let at = toks
        .iter()
        .position(|t| t.kind == Kind::Word && t.text.eq_ignore_ascii_case("EXECUTE"))?;
    let mut i = at + 2;
    // schema-qualified: the last name before "("
    let mut name = None;
    while let Some(t) = toks.get(i) {
        if matches!(t.kind, Kind::Word | Kind::Ident) {
            name = Some(crate::schema_canon::ident_value(t));
            i += 1;
        } else if t.text == "." {
            i += 1;
        } else {
            break;
        }
    }
    name
}

/// `CREATE [UNIQUE] INDEX …` with a word after INDEX (CONCURRENTLY).
fn insert_after_index(sql: &str, word: &str) -> String {
    let up = sql.to_ascii_uppercase();
    match up.find(" INDEX ") {
        Some(p) => format!("{} {}{}", &sql[..p + 6], word, &sql[p + 6..]),
        None => sql.to_string(),
    }
}

/// The plan of changes that make `tgt` like `src`.
pub fn plan(
    src: &SchemaSnapshot,
    tgt: &SchemaSnapshot,
    o: &CompareOptions,
    so: &ScriptOptions,
    labels: &Labels,
) -> Plan {
    Planner::new(src, tgt, o, so, labels).run()
}

// ---------------------------------------------------------------------------
// The script
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScriptLine {
    pub text: String,
    /// c (comment) | b (blank) | k (transaction / setting) | check (pre-check) | c0 c1 c2 (a change's label by
    /// risk) | r0 r1 r2 (its statements)
    pub kind: String,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Script {
    pub text: String,
    pub lines: Vec<ScriptLine>,
    /// What runs, in order (pre-checks and settings included; MySQL bodies without DELIMITER lines).
    pub statements: Vec<String>,
    /// Statements that change something (not the pre-checks, settings or BEGIN / COMMIT).
    pub statement_count: usize,
    pub precheck_count: usize,
    /// Changes in the script / all the script could do.
    pub selected: usize,
    pub total: usize,
    /// Ticked changes with risk 2.
    pub risky: usize,
    /// Ticked changes left out because a change they need isn't ticked (ids).
    pub skipped: Vec<String>,
    /// The ids in the script.
    pub included: Vec<String>,
}

struct Out {
    lines: Vec<ScriptLine>,
    statements: Vec<String>,
}

impl Out {
    fn push(&mut self, text: &str, kind: &str) {
        for l in text.split('\n') {
            self.lines.push(ScriptLine {
                text: l.to_string(),
                kind: kind.to_string(),
            });
        }
    }

    fn run(&mut self, sql: &str, kind: &str) {
        self.push(sql, kind);
        self.statements.push(sql.to_string());
    }
}

/// The script of the ticked changes (`selected` ids).
pub fn script(p: &Plan, selected: &[String], so: &ScriptOptions, labels: &Labels) -> Script {
    let d = p.dialect;
    let usable: Vec<bool> = p.changes.iter().map(|c| c.unsupported.is_none()).collect();
    let mut on: Vec<bool> = p
        .changes
        .iter()
        .enumerate()
        .map(|(i, c)| usable[i] && selected.contains(&c.id))
        .collect();
    let mut skipped = Vec::new();
    loop {
        let mut changed = false;
        for (i, c) in p.changes.iter().enumerate() {
            if on[i]
                && !c.requires.iter().all(|r| {
                    p.changes
                        .iter()
                        .position(|x| &x.id == r)
                        .is_some_and(|j| on[j])
                })
            {
                on[i] = false;
                skipped.push(c.id.clone());
                changed = true;
            }
        }
        if !changed {
            break;
        }
    }
    let chosen: Vec<usize> = (0..p.changes.len()).filter(|&i| on[i]).collect();
    let total = usable.iter().filter(|x| **x).count();
    let mut out = Out {
        lines: Vec::new(),
        statements: Vec::new(),
    };
    out.push(
        &format!(
            "-- Generated by DataTrip schema compare · {}",
            labels.generated_at
        ),
        "c",
    );
    out.push(
        &format!("-- Make {} like {}", labels.target, labels.source),
        "c",
    );
    out.push(
        &format!(
            "-- {} of {} changes · nothing has run yet",
            chosen.len(),
            total
        ),
        "c",
    );
    let pre: Vec<&String> = if so.prechecks {
        p.prechecks
            .iter()
            .filter(|(c, _)| on[*c])
            .map(|(_, s)| s)
            .collect()
    } else {
        Vec::new()
    };
    if !pre.is_empty() {
        out.push("", "b");
        out.push(
            "-- Pre-checks (read-only): each should return 0 before you run the rest.",
            "c",
        );
        for s in &pre {
            out.run(s, "check");
        }
    }
    // statements in phase order, each once
    let mut stmts: Vec<(usize, &Stmt)> = p
        .stmts
        .iter()
        .enumerate()
        .filter(|(_, s)| on[s.change])
        .collect();
    stmts.sort_by_key(|(i, s)| (s.phase, s.rank, *i));
    let mut seen: BTreeSet<(u16, String)> = BTreeSet::new();
    stmts.retain(|(_, s)| seen.insert((s.phase, s.sql.clone())));
    let (main, after): (Vec<_>, Vec<_>) =
        stmts.into_iter().partition(|(_, s)| s.phase < P_AFTER_TX);
    let count = main.len() + after.len();
    let fk_off = d == Dialect::Sqlite && chosen.iter().any(|c| p.fk_off.contains(c));
    if count > 0 {
        if matches!(d, Dialect::Postgres | Dialect::Mysql) || fk_off {
            out.push("", "b");
        }
        match d {
            Dialect::Postgres => {
                let path = if p.target_schema == "public" {
                    "public".to_string()
                } else {
                    format!("{}, public", crate::ddlgen::pg_ident(&p.target_schema))
                };
                out.run(&format!("SET search_path TO {};", path), "k");
                if chosen.iter().any(|c| p.routines.contains(c)) {
                    out.run("SET check_function_bodies = false;", "k");
                }
            }
            Dialect::Mysql => {
                out.run(&format!("USE {};", ident(d, &p.target_schema)), "k");
                out.push(
                    "-- MySQL commits every DDL statement on its own: if one fails, the ones before it stay applied.",
                    "c",
                );
            }
            Dialect::Sqlite if fk_off => {
                out.push(
                    "-- Foreign key checks pause around the rebuilds (PRAGMA has no effect inside a transaction).",
                    "c",
                );
                out.run("PRAGMA foreign_keys = OFF;", "k");
            }
            _ => {}
        }
    }
    let tx = so.transaction && d != Dialect::Mysql && !main.is_empty();
    if tx {
        out.push("", "b");
        out.run(
            if d == Dialect::Mssql {
                "BEGIN TRANSACTION;"
            } else {
                "BEGIN;"
            },
            "k",
        );
    }
    let mut last: Option<usize> = None;
    for (_, s) in &main {
        let ch = &p.changes[s.change];
        if last != Some(s.change) {
            out.push("", "b");
            out.push(&format!("-- {}", ch.label), &format!("c{}", ch.risk));
            last = Some(s.change);
        }
        let kind = format!("r{}", ch.risk);
        let block = d == Dialect::Mysql && body_has_semicolon(&s.sql);
        if block {
            out.push("DELIMITER $$", &kind);
            out.push(&format!("{}$$", strip_semicolon(&s.sql)), &kind);
            out.push("DELIMITER ;", &kind);
            out.statements.push(strip_semicolon(&s.sql).to_string());
        } else if d == Dialect::Mssql && ms_module_head(&s.sql).is_some() {
            // a module is alone in its batch: GO before and after it (its body runs to the end of the batch). Never
            // a double GO: a change has at most one module statement and its label line comes first, so the line
            // before is a label or another statement (and an empty batch would be harmless anyway).
            out.push("GO", &kind);
            out.run(&s.sql, &kind);
            out.push("GO", &kind);
        } else {
            out.run(&s.sql, &kind);
        }
    }
    if tx {
        out.push("", "b");
        out.run(
            if d == Dialect::Mssql {
                "COMMIT TRANSACTION;"
            } else {
                "COMMIT;"
            },
            "k",
        );
    }
    if fk_off {
        out.push("", "b");
        out.run("PRAGMA foreign_keys = ON;", "k");
        out.run("PRAGMA foreign_key_check;", "check");
    }
    if !after.is_empty() {
        out.push("", "b");
        out.push(
            "-- Outside the transaction: CONCURRENTLY can’t run inside one.",
            "c",
        );
        for (_, s) in &after {
            let ch = &p.changes[s.change];
            out.push(&format!("-- {}", ch.label), &format!("c{}", ch.risk));
            out.run(&s.sql, &format!("r{}", ch.risk));
        }
    }
    let text = out
        .lines
        .iter()
        .map(|l| l.text.as_str())
        .collect::<Vec<_>>()
        .join("\n");
    Script {
        text,
        statement_count: count,
        precheck_count: pre.len(),
        selected: chosen.len(),
        total,
        risky: chosen.iter().filter(|&&c| p.changes[c].risk >= 2).count(),
        skipped,
        included: chosen.iter().map(|&c| p.changes[c].id.clone()).collect(),
        lines: out.lines,
        statements: out.statements,
    }
}

/// A `;` that isn't the last character (outside strings / comments): MySQL needs DELIMITER around it.
fn body_has_semicolon(sql: &str) -> bool {
    let body = strip_semicolon(sql);
    lex(Dialect::Mysql, body)
        .iter()
        .any(|t| t.kind == Kind::Punct && t.text == ";")
}

/// The default selection: every usable change that is safe (risk 0).
pub fn default_selection(p: &Plan) -> Vec<String> {
    p.changes
        .iter()
        .filter(|c| c.risk == 0 && c.unsupported.is_none())
        .map(|c| c.id.clone())
        .collect()
}

/// Used by tests and the real-database harness: the plan of every difference with all changes ticked.
pub fn script_all(
    src: &SchemaSnapshot,
    tgt: &SchemaSnapshot,
    o: &CompareOptions,
    so: &ScriptOptions,
    labels: &Labels,
) -> Script {
    let p = plan(src, tgt, o, so, labels);
    let all: Vec<String> = p.changes.iter().map(|c| c.id.clone()).collect();
    script(&p, &all, so, labels)
}

#[cfg(test)]
#[path = "schema_migrate_tests.rs"]
mod tests;
