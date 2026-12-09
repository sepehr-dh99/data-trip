//! ERD relations catalog (v0.24, board Z) on real databases: in a namespace holding the standard fixture plus
//! two extra tables — a parent with a unique column, a child with an ON DELETE CASCADE key, a unique
//! (one-to-one) nullable key, a self-reference and a composite key onto the fixture's `order items` — every
//! foreign key comes back with its columns in key order, the referenced table / columns and its ON DELETE /
//! ON UPDATE rules, and the indexes carry the unique / primary flags the diagram's markers and its
//! "is the FK column indexed?" check use. A read-only session reads the same (every statement passes the
//! read-only guard), a single part can be asked for, and nothing in the database changes.

mod common;

use common::*;
use datatrip_core::relations::{self, RelationFk, RelationIndex, Relations};

const PARENT: &str = "erd parent";
const CHILD: &str = "erd child";
/// A column name with both quote characters.
const TWIN: &str = "twin\"id";

fn create_sql(ns: &Ns) -> Vec<String> {
    let e = ns.engine();
    let int = match e {
        Engine::Sqlite => "INTEGER",
        Engine::Postgres => "integer",
        _ => "int",
    };
    let vc = match e {
        Engine::Mssql => "nvarchar(40)",
        Engine::Sqlite => "VARCHAR(40)",
        _ => "varchar(40)",
    };
    let i = |n: &str| ns.ident(n);
    // SQL Server allows only one cascading path between two tables and has no RESTRICT.
    let twin_rule = if e == Engine::Mssql {
        ""
    } else {
        " ON DELETE SET NULL"
    };
    let self_rule = if e == Engine::Mssql {
        ""
    } else {
        " ON DELETE RESTRICT"
    };
    vec![
        format!(
            "CREATE TABLE {t} ({id} {int} NOT NULL, {code} {vc} NOT NULL, PRIMARY KEY ({id}), \
             CONSTRAINT {uq} UNIQUE ({code}))",
            t = ns.q(PARENT),
            id = i("id"),
            code = i("code"),
            uq = i("erd_parent_code"),
            int = int,
            vc = vc
        ),
        format!(
            "CREATE TABLE {t} ({id} {int} NOT NULL, {pid} {int} NOT NULL, {twin} {int} NULL, {up} {int} NULL, \
             {oid} {int} NULL, {line} {int} NULL, PRIMARY KEY ({id}), \
             CONSTRAINT {uq} UNIQUE ({twin}), \
             CONSTRAINT {f1} FOREIGN KEY ({pid}) REFERENCES {parent} ({id}) ON DELETE CASCADE, \
             CONSTRAINT {f2} FOREIGN KEY ({twin}) REFERENCES {parent} ({id}){twin_rule}, \
             CONSTRAINT {f3} FOREIGN KEY ({up}) REFERENCES {t} ({id}){self_rule}, \
             CONSTRAINT {f4} FOREIGN KEY ({oid}, {line}) REFERENCES {items} ({oid}, {line}) \
             ON DELETE SET NULL ON UPDATE CASCADE)",
            t = ns.q(CHILD),
            id = i("id"),
            pid = i("parent_id"),
            twin = i(TWIN),
            up = i("up_id"),
            oid = i("order_id"),
            line = i("line_no"),
            uq = i("erd_child_twin"),
            f1 = i("fk_child_parent"),
            f2 = i("fk_child_twin"),
            f3 = i("fk_child_up"),
            f4 = i("fk_child_line"),
            parent = ns.q(PARENT),
            items = ns.q("order items"),
            int = int,
            twin_rule = twin_rule,
            self_rule = self_rule
        ),
        format!(
            "CREATE INDEX {} ON {} ({})",
            i("ix_erd_child_parent"),
            ns.q(CHILD),
            i("parent_id")
        ),
    ]
}

fn in_ns(ns: &Ns, schema: &str) -> bool {
    schema.eq_ignore_ascii_case(&ns.catalog_schema)
}

fn fk<'a>(label: &str, fks: &'a [RelationFk], cols: &[&str]) -> &'a RelationFk {
    fks.iter()
        .find(|f| f.table == CHILD && f.columns == cols)
        .unwrap_or_else(|| panic!("[{}] no foreign key on {:?}: {:?}", label, cols, fks))
}

fn index_on<'a>(ixs: &'a [RelationIndex], table: &str, cols: &[&str]) -> Option<&'a RelationIndex> {
    ixs.iter().find(|x| x.table == table && x.columns == cols)
}

/// MySQL reports an unspecified rule as NO ACTION, MariaDB as RESTRICT (both mean "refuse").
fn is_default_rule(e: Engine, rule: &str) -> bool {
    rule == "NO ACTION" || (e.is_mysql() && rule == "RESTRICT")
}

fn check(ns: &Ns, label: &str, rel: &Relations) {
    let e = ns.engine();
    assert!(rel.errors.is_empty(), "[{}] {:?}", label, rel.errors);
    let all = rel.foreign_keys.as_ref().expect("foreign keys");
    let fks: Vec<RelationFk> = all
        .iter()
        .filter(|f| in_ns(ns, &f.schema))
        .cloned()
        .collect();
    // Only the child has foreign keys; every one points into the namespace.
    assert_eq!(fks.len(), 4, "[{}] {:?}", label, fks);
    for f in &fks {
        assert_eq!(f.table, CHILD, "[{}] {:?}", label, f);
        assert!(in_ns(ns, &f.ref_schema), "[{}] {:?}", label, f);
    }

    let parent = fk(label, &fks, &["parent_id"]);
    assert_eq!(parent.ref_table, PARENT, "[{}]", label);
    assert_eq!(parent.ref_columns, vec!["id"], "[{}]", label);
    assert_eq!(parent.on_delete, "CASCADE", "[{}]", label);
    assert!(
        is_default_rule(e, &parent.on_update),
        "[{}] {:?}",
        label,
        parent
    );

    let twin = fk(label, &fks, &[TWIN]);
    assert_eq!(twin.ref_table, PARENT, "[{}]", label);
    assert_eq!(twin.ref_columns, vec!["id"], "[{}]", label);
    if e == Engine::Mssql {
        assert_eq!(twin.on_delete, "NO ACTION", "[{}]", label);
    } else {
        assert_eq!(twin.on_delete, "SET NULL", "[{}]", label);
    }

    let up = fk(label, &fks, &["up_id"]);
    assert_eq!(up.ref_table, CHILD, "[{}] self-reference", label);
    assert_eq!(up.ref_columns, vec!["id"], "[{}]", label);
    if e == Engine::Mssql {
        assert_eq!(up.on_delete, "NO ACTION", "[{}]", label);
    } else {
        assert_eq!(up.on_delete, "RESTRICT", "[{}]", label);
    }

    let line = fk(label, &fks, &["order_id", "line_no"]);
    assert_eq!(line.ref_table, "order items", "[{}]", label);
    assert_eq!(line.ref_columns, vec!["order_id", "line_no"], "[{}]", label);
    assert_eq!(line.on_delete, "SET NULL", "[{}]", label);
    assert_eq!(line.on_update, "CASCADE", "[{}]", label);

    // Constraint names: the declared ones (SQLite has none: "<table>_fk_<id>", unique per table).
    let mut names: Vec<&str> = fks.iter().map(|f| f.name.as_str()).collect();
    names.sort();
    if e == Engine::Sqlite {
        assert!(
            names.iter().all(|n| n.starts_with("erd child_fk_")),
            "[{}] {:?}",
            label,
            names
        );
        names.dedup();
        assert_eq!(names.len(), 4, "[{}]", label);
    } else {
        assert_eq!(
            names,
            vec![
                "fk_child_line",
                "fk_child_parent",
                "fk_child_twin",
                "fk_child_up"
            ],
            "[{}]",
            label
        );
    }

    let ixs: Vec<RelationIndex> = rel
        .indexes
        .as_ref()
        .expect("indexes")
        .iter()
        .filter(|x| in_ns(ns, &x.schema))
        .cloned()
        .collect();
    // MySQL may keep its own index for a key next to ours: look ours up by name.
    let ix = ixs
        .iter()
        .find(|x| x.table == CHILD && x.name == "ix_erd_child_parent")
        .unwrap_or_else(|| panic!("[{}] no ix_erd_child_parent: {:?}", label, ixs));
    assert_eq!(ix.columns, vec!["parent_id"], "[{}]", label);
    assert!(!ix.unique && !ix.primary, "[{}] {:?}", label, ix);
    assert!(
        ixs.iter()
            .any(|x| x.table == CHILD && x.columns == [TWIN] && x.unique && !x.primary),
        "[{}] no unique index on {}: {:?}",
        label,
        TWIN,
        ixs
    );
    let code = index_on(&ixs, PARENT, &["code"])
        .unwrap_or_else(|| panic!("[{}] no unique index on code: {:?}", label, ixs));
    assert!(code.unique, "[{}] {:?}", label, code);
    // SQLite: an INTEGER primary key is the rowid (no index); elsewhere the key is an index.
    if e != Engine::Sqlite {
        let pk = index_on(&ixs, PARENT, &["id"])
            .unwrap_or_else(|| panic!("[{}] no primary key index: {:?}", label, ixs));
        assert!(pk.primary && pk.unique, "[{}] {:?}", label, pk);
        let items = index_on(&ixs, "order items", &["order_id", "line_no"])
            .unwrap_or_else(|| panic!("[{}] no composite key index: {:?}", label, ixs));
        assert!(items.primary, "[{}] {:?}", label, items);
    }
}

async fn scenario(t: &Target) {
    let label = t.label.clone();
    let (ns, mut conn, tables) = fixture_ns(t).await;
    for sql in create_sql(&ns) {
        exec(&mut conn, &sql).await;
    }
    let mut names = table_names(&tables);
    names.push(PARENT.to_string());
    names.push(CHILD.to_string());
    let before = snapshot(&ns, &mut conn, &names).await;
    let cat = catalog(&ns, &mut conn).await;

    let state = hosted_state(&ns.dir).await;
    let sid = open_session(&state, &ns, &ns.cfg).await;
    let rel = match relations::schema_relations(&state, sid.clone(), None).await {
        Ok(r) => r,
        Err(e) => panic!("[{}] relations: {}", label, e.message),
    };
    check(&ns, &label, &rel);

    // One part only.
    let only = relations::schema_relations(&state, sid.clone(), Some(vec!["indexes".into()]))
        .await
        .unwrap_or_else(|e| panic!("[{}] indexes only: {}", label, e.message));
    assert!(only.foreign_keys.is_none(), "[{}]", label);
    assert!(
        only.indexes.is_some() && only.errors.is_empty(),
        "[{}]",
        label
    );
    close_session(&state, &sid).await;

    // A read-only session reads the same.
    let ro = open_session(&state, &ns, &ns.read_only_cfg()).await;
    let rel_ro = match relations::schema_relations(&state, ro.clone(), None).await {
        Ok(r) => r,
        Err(e) => panic!("[{}] read-only relations: {}", label, e.message),
    };
    check(&ns, &format!("{} read-only", label), &rel_ro);
    close_session(&state, &ro).await;

    // Nothing changed.
    assert_eq!(
        snapshot(&ns, &mut conn, &names).await,
        before,
        "[{}]",
        label
    );
    assert_eq!(
        catalog_json(&catalog(&ns, &mut conn).await),
        catalog_json(&cat),
        "[{}]",
        label
    );
    conn.close().await;
    ns.drop().await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn relations_catalog_on_every_engine() {
    for t in targets() {
        scenario(&t).await;
    }
}
