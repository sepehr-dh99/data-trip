//! Schema compare (board AA): the comparison of two snapshots of the same engine — objects only in the source,
//! only in the target, different or equal — with a per-column / per-constraint breakdown and both sides'
//! canonical DDL for the side-by-side view. Pure and coverage-gated (it decides what the migration script
//! changes; see `schema_migrate`).

use crate::schema_canon::{norm, Canon};
use crate::schema_model::*;
use serde::{Deserialize, Serialize};

/// The setup screen's Compare / Ignore options.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct CompareOptions {
    pub tables: bool,
    pub columns: bool,
    pub indexes: bool,
    pub constraints: bool,
    pub views: bool,
    pub routines: bool,
    pub sequences: bool,
    pub triggers: bool,
    /// Whitespace and comments in view / routine / trigger bodies.
    pub ignore_whitespace: bool,
    pub ignore_collation: bool,
    pub ignore_order: bool,
    /// Constraints and indexes are matched by definition instead of name.
    pub ignore_names: bool,
}

impl Default for CompareOptions {
    fn default() -> Self {
        CompareOptions {
            tables: true,
            columns: true,
            indexes: true,
            constraints: true,
            views: true,
            routines: true,
            sequences: true,
            triggers: true,
            ignore_whitespace: true,
            ignore_collation: false,
            ignore_order: true,
            ignore_names: false,
        }
    }
}

/// One line of an object's breakdown: `+` only in the source, `-` only in the target, `~` different.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Detail {
    pub glyph: String,
    pub label: String,
    pub detail: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiffObject {
    /// Stable id (`table:<name>`, `function:<name><signature>`, …).
    pub id: String,
    /// table | view | materialized view | function | procedure | sequence | trigger
    pub kind: String,
    /// Display name (`refund_total(bigint)` for routines).
    pub name: String,
    /// Triggers: their table.
    pub table: Option<String>,
    /// source | target | different | equal
    pub status: String,
    pub source: Vec<String>,
    pub target: Vec<String>,
    pub details: Vec<Detail>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Comparison {
    pub objects: Vec<DiffObject>,
    /// Kinds that couldn't be compared (a side failed to read them, or they weren't asked for).
    pub not_compared: Vec<String>,
}

pub const ONLY_SOURCE: &str = "source";
pub const ONLY_TARGET: &str = "target";
pub const DIFFERENT: &str = "different";
pub const EQUAL: &str = "equal";

// ---------------------------------------------------------------------------
// Matching
// ---------------------------------------------------------------------------

/// Pairs of objects matched by key: (source, target), at least one side present.
pub fn pair<'a, T, K: PartialEq>(
    src: &'a [T],
    tgt: &'a [T],
    key: impl Fn(&T) -> K,
) -> Vec<(Option<&'a T>, Option<&'a T>)> {
    let mut out: Vec<(Option<&T>, Option<&T>)> = Vec::new();
    let mut used = vec![false; tgt.len()];
    for s in src {
        let k = key(s);
        let m = (0..tgt.len()).find(|&i| !used[i] && key(&tgt[i]) == k);
        if let Some(i) = m {
            used[i] = true;
        }
        out.push((Some(s), m.map(|i| &tgt[i])));
    }
    for (i, t) in tgt.iter().enumerate() {
        if !used[i] {
            out.push((None, Some(t)));
        }
    }
    out
}

/// Both sides' canonical writers. Names are qualified in the view only when both schemas are called the same.
pub fn canons<'a>(
    src: &'a SchemaSnapshot,
    tgt: &'a SchemaSnapshot,
    o: &CompareOptions,
) -> (Canon<'a>, Canon<'a>) {
    let same =
        src.schema == tgt.schema && matches!(src.dialect, Dialect::Postgres | Dialect::Mssql);
    let mk = |s: &'a SchemaSnapshot| Canon {
        dialect: src.dialect,
        schema: &s.schema,
        qualify: if same { Some(&s.schema) } else { None },
        ignore_names: o.ignore_names,
        ignore_collation: o.ignore_collation,
    };
    (mk(src), mk(tgt))
}

/// Matching key of a constraint / index: its name, or its definition when names are ignored or the engine
/// named it on either side.
fn by_name_or(name: &str, auto: bool, ignore: bool, def: String) -> String {
    if ignore || auto {
        format!("def:{}", def)
    } else {
        format!("name:{}", name)
    }
}

// ---------------------------------------------------------------------------
// Tables
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct ColumnChange {
    pub type_name: bool,
    pub nullable: bool,
    pub default: bool,
    pub identity: bool,
    pub generated: bool,
    pub collation: bool,
    pub extra: bool,
}

impl ColumnChange {
    pub fn any(&self) -> bool {
        self.type_name
            || self.nullable
            || self.default
            || self.identity
            || self.generated
            || self.collation
            || self.extra
    }
}

/// What differs in one table (only the differing parts; equal ones are left out).
#[derive(Debug, Clone, Default)]
pub struct TableDiff<'a> {
    pub added: Vec<&'a Column>,
    pub removed: Vec<&'a Column>,
    /// (source column, target column, what changed)
    pub changed: Vec<(&'a Column, &'a Column, ColumnChange)>,
    pub order: bool,
    pub primary_key: Option<(Option<&'a Key>, Option<&'a Key>)>,
    pub uniques: Vec<(Option<&'a Key>, Option<&'a Key>)>,
    pub checks: Vec<(Option<&'a Check>, Option<&'a Check>)>,
    pub foreign_keys: Vec<(Option<&'a ForeignKey>, Option<&'a ForeignKey>)>,
    pub indexes: Vec<(Option<&'a Index>, Option<&'a Index>)>,
    /// SQLite table-level constraint items (CHECK, UNIQUE, FOREIGN KEY …): (source, target) not in the other.
    pub items: Vec<(Option<String>, Option<String>)>,
    pub options: bool,
}

impl TableDiff<'_> {
    pub fn is_empty(&self) -> bool {
        self.added.is_empty()
            && self.removed.is_empty()
            && self.changed.is_empty()
            && !self.order
            && self.primary_key.is_none()
            && self.uniques.is_empty()
            && self.checks.is_empty()
            && self.foreign_keys.is_empty()
            && self.indexes.is_empty()
            && self.items.is_empty()
            && !self.options
    }
}

pub fn column_change(sc: &Canon, tc: &Canon, s: &Column, t: &Column) -> ColumnChange {
    let d = sc.dialect;
    let loc = |c: &Canon, v: &Option<String>| v.as_ref().map(|x| norm(d, &c.local(x)));
    if d == Dialect::Sqlite {
        let def = |c: &Column| norm(d, c.definition.as_deref().unwrap_or(&c.type_name));
        let differs = def(s) != def(t);
        return ColumnChange {
            type_name: differs && !s.type_name.eq_ignore_ascii_case(&t.type_name),
            nullable: differs && s.nullable != t.nullable,
            default: differs && s.default != t.default,
            extra: differs,
            ..Default::default()
        };
    }
    ColumnChange {
        type_name: !s.type_name.eq_ignore_ascii_case(&t.type_name),
        nullable: s.nullable != t.nullable,
        default: loc(sc, &s.default) != loc(tc, &t.default),
        identity: s.identity != t.identity,
        generated: loc(sc, &s.generated) != loc(tc, &t.generated)
            || s.generated_stored != t.generated_stored,
        collation: sc.ignore_collation.then_some(()).is_none() && s.collation != t.collation,
        extra: s.on_update != t.on_update,
    }
}

fn key_def(k: &Key) -> String {
    format!("{:?}|{:?}|{:?}", k.columns, k.suffixes, k.clustering)
}

fn check_def(c: &Canon, k: &Check) -> String {
    norm(c.dialect, &c.local(&k.expression))
}

fn fk_def(c: &Canon, f: &ForeignKey) -> String {
    let rs = if f.ref_schema == c.schema {
        ""
    } else {
        &f.ref_schema
    };
    format!(
        "{:?}>{}.{}{:?} {} {} {}",
        f.columns, rs, f.ref_table, f.ref_columns, f.on_delete, f.on_update, f.deferrable
    )
}

fn index_def(c: &Canon, table: &str, x: &Index) -> String {
    let mut n = *c;
    n.ignore_names = true;
    n.qualify = None;
    norm(c.dialect, &n.index(table, x))
}

pub fn diff_table<'a>(
    sc: &Canon,
    tc: &Canon,
    s: &'a Table,
    t: &'a Table,
    o: &CompareOptions,
) -> TableDiff<'a> {
    let d = sc.dialect;
    let mut out = TableDiff::default();
    if o.columns {
        for (a, b) in pair(&s.columns, &t.columns, |c| c.name.clone()) {
            match (a, b) {
                (Some(a), Some(b)) => {
                    let ch = column_change(sc, tc, a, b);
                    if ch.any() {
                        out.changed.push((a, b, ch));
                    }
                }
                (Some(a), None) => out.added.push(a),
                (None, b) => out.removed.extend(b),
            }
        }
        if !o.ignore_order {
            let common = |x: &Table, y: &Table| -> Vec<String> {
                x.columns
                    .iter()
                    .filter(|c| y.column(&c.name).is_some())
                    .map(|c| c.name.clone())
                    .collect()
            };
            out.order = common(s, t) != common(t, s);
        }
        out.options = s
            .options
            .iter()
            .filter(|x| !(o.ignore_collation && x.starts_with("COLLATE=")))
            .map(|x| norm(d, x))
            .collect::<Vec<_>>()
            != t.options
                .iter()
                .filter(|x| !(o.ignore_collation && x.starts_with("COLLATE=")))
                .map(|x| norm(d, x))
                .collect::<Vec<_>>();
    }
    if o.constraints {
        if d == Dialect::Sqlite {
            let key = |x: &String| norm(d, x);
            for (a, b) in pair(&s.items, &t.items, key) {
                if a.is_none() || b.is_none() {
                    out.items.push((a.cloned(), b.cloned()));
                }
            }
        }
        let pk_s = s.primary_key.as_ref().map(key_def);
        let pk_t = t.primary_key.as_ref().map(key_def);
        let pk_names = match (&s.primary_key, &t.primary_key) {
            (Some(a), Some(b)) => o.ignore_names || a.auto_name || b.auto_name || a.name == b.name,
            _ => true,
        };
        if pk_s != pk_t || !pk_names {
            out.primary_key = Some((s.primary_key.as_ref(), t.primary_key.as_ref()));
        }
        let auto_u = s.uniques.iter().chain(&t.uniques).any(|k| k.auto_name);
        for (a, b) in pair(&s.uniques, &t.uniques, |k| {
            by_name_or(&k.name, auto_u, o.ignore_names, key_def(k))
        }) {
            let same = match (a, b) {
                (Some(a), Some(b)) => key_def(a) == key_def(b),
                _ => false,
            };
            if !same {
                out.uniques.push((a, b));
            }
        }
        let auto_c = s.checks.iter().chain(&t.checks).any(|k| k.auto_name);
        let ck =
            |c: &Canon, k: &Check| by_name_or(&k.name, auto_c, o.ignore_names, check_def(c, k));
        let mut checks: Vec<(Option<&Check>, Option<&Check>)> = Vec::new();
        let mut used = vec![false; t.checks.len()];
        for a in &s.checks {
            let m = (0..t.checks.len()).find(|&i| !used[i] && ck(tc, &t.checks[i]) == ck(sc, a));
            if let Some(i) = m {
                used[i] = true;
            }
            checks.push((Some(a), m.map(|i| &t.checks[i])));
        }
        for (i, b) in t.checks.iter().enumerate() {
            if !used[i] {
                checks.push((None, Some(b)));
            }
        }
        for (a, b) in checks {
            let same = matches!((a, b), (Some(a), Some(b)) if check_def(sc, a) == check_def(tc, b));
            if !same {
                out.checks.push((a, b));
            }
        }
        let auto_f = s
            .foreign_keys
            .iter()
            .chain(&t.foreign_keys)
            .any(|k| k.auto_name);
        let mut fks: Vec<(Option<&ForeignKey>, Option<&ForeignKey>)> = Vec::new();
        let mut used = vec![false; t.foreign_keys.len()];
        let fk_key =
            |c: &Canon, f: &ForeignKey| by_name_or(&f.name, auto_f, o.ignore_names, fk_def(c, f));
        for a in &s.foreign_keys {
            let m = (0..t.foreign_keys.len())
                .find(|&i| !used[i] && fk_key(tc, &t.foreign_keys[i]) == fk_key(sc, a));
            if let Some(i) = m {
                used[i] = true;
            }
            fks.push((Some(a), m.map(|i| &t.foreign_keys[i])));
        }
        for (i, b) in t.foreign_keys.iter().enumerate() {
            if !used[i] {
                fks.push((None, Some(b)));
            }
        }
        for (a, b) in fks {
            let same = matches!((a, b), (Some(a), Some(b)) if fk_def(sc, a) == fk_def(tc, b));
            if !same {
                out.foreign_keys.push((a, b));
            }
        }
    }
    if o.indexes {
        let ik = |c: &Canon, x: &Index| {
            by_name_or(&x.name, false, o.ignore_names, index_def(c, &s.name, x))
        };
        let mut used = vec![false; t.indexes.len()];
        let mut ixs: Vec<(Option<&Index>, Option<&Index>)> = Vec::new();
        for a in &s.indexes {
            let m = (0..t.indexes.len()).find(|&i| !used[i] && ik(tc, &t.indexes[i]) == ik(sc, a));
            if let Some(i) = m {
                used[i] = true;
            }
            ixs.push((Some(a), m.map(|i| &t.indexes[i])));
        }
        for (i, b) in t.indexes.iter().enumerate() {
            if !used[i] {
                ixs.push((None, Some(b)));
            }
        }
        for (a, b) in ixs {
            let same = matches!((a, b), (Some(a), Some(b)) if index_def(sc, &s.name, a) == index_def(tc, &t.name, b));
            if !same {
                out.indexes.push((a, b));
            }
        }
    }
    out
}

/// Short text of a column's definition for the breakdown chips.
fn col_text(c: &Canon, col: &Column) -> String {
    c.column_def(col)
}

fn table_details(sc: &Canon, tc: &Canon, td: &TableDiff) -> Vec<Detail> {
    let mut out = Vec::new();
    let det = |g: &str, l: String, d: String| Detail {
        glyph: g.to_string(),
        label: l,
        detail: d,
    };
    for c in &td.added {
        out.push(det("+", format!("column {}", c.name), col_text(sc, c)));
    }
    for (a, b, ch) in &td.changed {
        let mut parts = Vec::new();
        if ch.type_name {
            parts.push(format!("{} → {}", b.type_name, a.type_name));
        }
        if ch.nullable {
            parts.push(if a.nullable {
                "NOT NULL → NULL".to_string()
            } else {
                "NULL → NOT NULL".to_string()
            });
        }
        if ch.default {
            parts.push(format!(
                "default {} → {}",
                b.default
                    .as_deref()
                    .map(|x| tc.local(x))
                    .unwrap_or_else(|| "none".into()),
                a.default
                    .as_deref()
                    .map(|x| sc.local(x))
                    .unwrap_or_else(|| "none".into())
            ));
        }
        if ch.identity {
            parts.push("identity".to_string());
        }
        if ch.generated {
            parts.push("generated expression".to_string());
        }
        if ch.collation {
            parts.push("collation".to_string());
        }
        if parts.is_empty() {
            parts.push(format!("{} → {}", col_text(tc, b), col_text(sc, a)));
        } else if ch.extra && sc.dialect == Dialect::Mysql {
            parts.push("ON UPDATE".to_string());
        }
        out.push(det("~", format!("column {}", a.name), parts.join(", ")));
    }
    for c in &td.removed {
        out.push(det(
            "-",
            format!("column {}", c.name),
            "only in target".to_string(),
        ));
    }
    if td.order {
        out.push(det(
            "~",
            "column order".to_string(),
            "not changed by the script".to_string(),
        ));
    }
    if let Some((a, b)) = &td.primary_key {
        out.push(det(
            if a.is_none() {
                "-"
            } else if b.is_none() {
                "+"
            } else {
                "~"
            },
            "primary key".to_string(),
            a.or(*b).map(|k| k.columns.join(", ")).unwrap_or_default(),
        ));
    }
    let named =
        |g: &str, kind: &str, name: &str| det(g, format!("{} {}", kind, name), String::new());
    let glyph = |a: bool, b: bool| {
        if !a {
            "-"
        } else if !b {
            "+"
        } else {
            "~"
        }
    };
    for (a, b) in &td.uniques {
        out.push(named(
            glyph(a.is_some(), b.is_some()),
            "unique",
            &a.or(*b).map(|k| k.name.clone()).unwrap_or_default(),
        ));
    }
    for (a, b) in &td.checks {
        out.push(named(
            glyph(a.is_some(), b.is_some()),
            "check",
            &a.or(*b).map(|k| k.name.clone()).unwrap_or_default(),
        ));
    }
    for (a, b) in &td.foreign_keys {
        let mut d = named(
            glyph(a.is_some(), b.is_some()),
            "foreign key",
            &a.or(*b).map(|k| k.name.clone()).unwrap_or_default(),
        );
        if let (Some(a), Some(b)) = (a, b) {
            let mut w = Vec::new();
            if a.on_delete != b.on_delete {
                w.push(format!("ON DELETE {} → {}", b.on_delete, a.on_delete));
            }
            if a.on_update != b.on_update {
                w.push(format!("ON UPDATE {} → {}", b.on_update, a.on_update));
            }
            if w.is_empty() {
                w.push("definition".to_string());
            }
            d.detail = w.join(", ");
        }
        out.push(d);
    }
    for (a, b) in &td.indexes {
        out.push(named(
            glyph(a.is_some(), b.is_some()),
            "index",
            &a.or(*b).map(|k| k.name.clone()).unwrap_or_default(),
        ));
    }
    for (a, b) in &td.items {
        out.push(det(
            glyph(a.is_some(), b.is_some()),
            "constraint".to_string(),
            a.clone().or(b.clone()).unwrap_or_default(),
        ));
    }
    if td.options {
        out.push(det("~", "table options".to_string(), String::new()));
    }
    out
}

// ---------------------------------------------------------------------------
// Whole snapshots
// ---------------------------------------------------------------------------

/// Text compared for bodies: whitespace / comments ignored (and case of keywords) or the exact lines.
pub fn body_key(d: Dialect, lines: &[String], ignore_ws: bool) -> String {
    let all = lines.join("\n");
    if ignore_ws {
        norm(d, &all)
    } else {
        all
    }
}

fn status(a: bool, b: bool, equal: bool) -> &'static str {
    match (a, b) {
        (true, false) => ONLY_SOURCE,
        (false, true) => ONLY_TARGET,
        _ if equal => EQUAL,
        _ => DIFFERENT,
    }
}

/// Is the kind compared: asked for and read on both sides?
pub fn compared(src: &SchemaSnapshot, tgt: &SchemaSnapshot, part: &str, on: bool) -> bool {
    on && src.has_part(part) && tgt.has_part(part)
}

pub fn routine_id(r: &Routine) -> String {
    format!("{}{}", r.name, r.signature)
}

/// Every object of both snapshots, compared.
pub fn compare(src: &SchemaSnapshot, tgt: &SchemaSnapshot, o: &CompareOptions) -> Comparison {
    let (sc, tc) = canons(src, tgt, o);
    let d = src.dialect;
    let mut out = Comparison::default();
    let mut skip = |label: &str| out.not_compared.push(label.to_string());
    let tables = compared(src, tgt, PART_TABLES, o.tables);
    let views = compared(src, tgt, PART_VIEWS, o.views);
    let routines = compared(src, tgt, PART_ROUTINES, o.routines);
    let sequences = compared(src, tgt, PART_SEQUENCES, o.sequences);
    let triggers = compared(src, tgt, PART_TRIGGERS, o.triggers);
    let mut o = *o;
    o.constraints = compared(src, tgt, PART_CONSTRAINTS, o.constraints);
    o.indexes = compared(src, tgt, PART_INDEXES, o.indexes);
    for (on, asked, label) in [
        (tables, o_flag(&o, PART_TABLES), "tables"),
        (
            o.constraints,
            o_asked(src, tgt, PART_CONSTRAINTS),
            "constraints",
        ),
        (o.indexes, o_asked(src, tgt, PART_INDEXES), "indexes"),
        (views, o.views, "views"),
        (routines, o.routines, "functions & procedures"),
        (sequences, o.sequences, "sequences"),
        (triggers, o.triggers, "triggers"),
    ] {
        if !on && asked {
            skip(label);
        }
    }
    let mut objs = Vec::new();
    if tables {
        for (a, b) in pair(&src.tables, &tgt.tables, |t| t.name.clone()) {
            let x = a.or(b).expect("one side");
            let order: Vec<String> = a
                .map(|t| t.columns.iter().map(|c| c.name.clone()).collect())
                .unwrap_or_default();
            let (details, equal) = match (a, b) {
                (Some(a), Some(b)) => {
                    let td = diff_table(&sc, &tc, a, b, &o);
                    (table_details(&sc, &tc, &td), td.is_empty())
                }
                _ => (Vec::new(), false),
            };
            objs.push(DiffObject {
                id: format!("table:{}", x.name),
                kind: "table".to_string(),
                name: x.name.clone(),
                table: None,
                status: status(a.is_some(), b.is_some(), equal).to_string(),
                source: a
                    .map(|t| sc.table_lines(&only(t, &o), None))
                    .unwrap_or_default(),
                target: b
                    .map(|t| {
                        tc.table_lines(
                            &only(t, &o),
                            (o.ignore_order && a.is_some()).then_some(order.as_slice()),
                        )
                    })
                    .unwrap_or_default(),
                details,
            });
        }
    }
    if views {
        for (a, b) in pair(&src.views, &tgt.views, |v| v.name.clone()) {
            let x = a.or(b).expect("one side");
            let sl = a.map(|v| sc.view_lines(v)).unwrap_or_default();
            let tl = b.map(|v| tc.view_lines(v)).unwrap_or_default();
            let equal = body_key(d, &sl, o.ignore_whitespace)
                == body_key(d, &tl, o.ignore_whitespace)
                && a.map(|v| v.materialized) == b.map(|v| v.materialized);
            objs.push(simple(
                format!("view:{}", x.name),
                if x.materialized {
                    "materialized view"
                } else {
                    "view"
                },
                &x.name,
                None,
                status(a.is_some(), b.is_some(), equal),
                sl,
                tl,
            ));
        }
    }
    if routines {
        for (a, b) in pair(&src.routines, &tgt.routines, |r| {
            (r.kind.clone(), routine_id(r))
        }) {
            let x = a.or(b).expect("one side");
            let sl = a.map(|r| sc.routine_lines(r)).unwrap_or_default();
            let tl = b.map(|r| tc.routine_lines(r)).unwrap_or_default();
            let equal =
                body_key(d, &sl, o.ignore_whitespace) == body_key(d, &tl, o.ignore_whitespace);
            objs.push(simple(
                format!("{}:{}", x.kind, routine_id(x)),
                &x.kind,
                &routine_id(x),
                None,
                status(a.is_some(), b.is_some(), equal),
                sl,
                tl,
            ));
        }
    }
    if sequences {
        for (a, b) in pair(&src.sequences, &tgt.sequences, |s| s.name.clone()) {
            let x = a.or(b).expect("one side");
            let sl = a.map(|s| sc.sequence_lines(s)).unwrap_or_default();
            let tl = b.map(|s| tc.sequence_lines(s)).unwrap_or_default();
            let equal = sl.iter().skip(1).eq(tl.iter().skip(1));
            objs.push(simple(
                format!("sequence:{}", x.name),
                "sequence",
                &x.name,
                None,
                status(a.is_some(), b.is_some(), equal),
                sl,
                tl,
            ));
        }
    }
    if triggers {
        for (a, b) in pair(&src.triggers, &tgt.triggers, |g| {
            (g.table.clone(), g.name.clone())
        }) {
            let x = a.or(b).expect("one side");
            let sl = a.map(|g| sc.trigger_lines(g)).unwrap_or_default();
            let tl = b.map(|g| tc.trigger_lines(g)).unwrap_or_default();
            let equal =
                body_key(d, &sl, o.ignore_whitespace) == body_key(d, &tl, o.ignore_whitespace);
            objs.push(simple(
                format!("trigger:{}.{}", x.table, x.name),
                "trigger",
                &x.name,
                Some(x.table.clone()),
                status(a.is_some(), b.is_some(), equal),
                sl,
                tl,
            ));
        }
    }
    out.objects = objs;
    out
}

fn o_flag(o: &CompareOptions, part: &str) -> bool {
    part == PART_TABLES && o.tables
}

fn o_asked(src: &SchemaSnapshot, tgt: &SchemaSnapshot, part: &str) -> bool {
    src.has_part(part)
        || tgt.has_part(part)
        || src.errors.iter().chain(&tgt.errors).any(|e| e.part == part)
}

/// The table as compared: columns / constraints / indexes left out when not compared.
pub fn only(t: &Table, o: &CompareOptions) -> Table {
    let mut x = t.clone();
    if !o.columns {
        x.columns.clear();
    }
    if !o.constraints {
        x.primary_key = None;
        x.uniques.clear();
        x.checks.clear();
        x.foreign_keys.clear();
        x.items.clear();
    }
    if !o.indexes {
        x.indexes.clear();
    }
    x
}

fn simple(
    id: String,
    kind: &str,
    name: &str,
    table: Option<String>,
    status: &str,
    source: Vec<String>,
    target: Vec<String>,
) -> DiffObject {
    DiffObject {
        id,
        kind: kind.to_string(),
        name: name.to_string(),
        table,
        status: status.to_string(),
        details: if status == DIFFERENT {
            vec![Detail {
                glyph: "~".to_string(),
                label: "definition".to_string(),
                detail: String::new(),
            }]
        } else {
            Vec::new()
        },
        source,
        target,
    }
}

/// Snapshots read part by part (one call per part) merged into one. Once the tables part is there, the
/// tables are the ones it listed (another part can't add a table).
pub fn merge(parts: Vec<SchemaSnapshot>) -> SchemaSnapshot {
    let mut parts = parts;
    parts.sort_by_key(|p| !p.has_part(PART_TABLES));
    let mut it = parts.into_iter();
    let Some(mut out) = it.next() else {
        return SchemaSnapshot::default();
    };
    let closed = out.has_part(PART_TABLES);
    for p in it {
        for t in p.tables {
            match out.tables.iter_mut().find(|x| x.name == t.name) {
                Some(x) => {
                    if x.primary_key.is_none() {
                        x.primary_key = t.primary_key;
                    }
                    x.uniques.extend(t.uniques);
                    x.checks.extend(t.checks);
                    x.foreign_keys.extend(t.foreign_keys);
                    x.indexes.extend(t.indexes);
                    x.items.extend(t.items);
                }
                None if !closed => out.tables.push(t),
                None => {}
            }
        }
        out.views.extend(p.views);
        out.routines.extend(p.routines);
        out.sequences.extend(p.sequences);
        out.triggers.extend(p.triggers);
        out.parts.extend(p.parts);
        out.errors.extend(p.errors);
    }
    out
}

#[cfg(test)]
#[path = "schema_diff_tests.rs"]
mod tests;
