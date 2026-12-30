//! Grid edits (`DbConn::apply_edits`, `commands::apply_edits`) against real databases: every UPDATE /
//! DELETE changes exactly the addressed row, ambiguous / missing / NULL keys are refused, a failing batch
//! changes nothing, and the manual-transaction savepoint path keeps the user's transaction intact.

mod common;

use common::*;
use datatrip_core::db::{self, DbConn};
use datatrip_core::model::{EditKind, RowEdit};
use serde_json::{json, Value};
use std::collections::BTreeMap;

fn edit(
    ns: &Ns,
    tables: &[FixtureTable],
    kind: EditKind,
    table: &str,
    key: &[(&str, Value)],
    changes: &[(&str, Value)],
) -> RowEdit {
    let t = tables
        .iter()
        .find(|t| t.name == table)
        .expect("fixture table");
    let mut column_types = BTreeMap::new();
    for (c, _) in key.iter().chain(changes.iter()) {
        column_types.insert(c.to_string(), t.col_type(ns.engine(), c));
    }
    RowEdit {
        kind,
        schema: ns.schema.clone(),
        table: table.to_string(),
        key: key
            .iter()
            .map(|(k, v)| (k.to_string(), v.clone()))
            .collect(),
        changes: changes
            .iter()
            .map(|(k, v)| (k.to_string(), v.clone()))
            .collect(),
        column_types,
        defaults: Vec::new(),
    }
}

/// Rows of `table` whose first column is not `id` (text form).
fn without(rows: &Rows, id: &str) -> Rows {
    rows.iter()
        .filter(|r| r.first().cloned().flatten().as_deref() != Some(id))
        .cloned()
        .collect()
}

fn row_with<'a>(rows: &'a Rows, id: &str) -> &'a Vec<Option<String>> {
    rows.iter()
        .find(|r| r.first().cloned().flatten().as_deref() == Some(id))
        .unwrap_or_else(|| panic!("row {} missing in {:?}", id, rows))
}

async fn apply(conn: &mut DbConn, edits: &[RowEdit], manual: bool) -> Result<u64, String> {
    conn.apply_edits(edits, manual).await.map_err(|e| e.message)
}

async fn scenario(t: &Target) {
    let label = t.label.clone();
    let (ns, mut conn, tables) = fixture_ns(t).await;
    let names = table_names(&tables);
    let before = snapshot(&ns, &mut conn, &names).await;

    // UPDATE one row (hostile value, NULL), by primary key.
    let e = edit(
        &ns,
        &tables,
        EditKind::Update,
        "users",
        &[("id", json!(2))],
        &[
            ("name", json!("O'Brien-Smith \\ \"x\"; --")),
            ("email", json!(null)),
            ("age", json!(77)),
        ],
    );
    assert_eq!(apply(&mut conn, &[e], false).await, Ok(1), "[{}]", label);
    let users = table_rows(&ns, &mut conn, "users").await;
    assert_eq!(
        without(&users, "2"),
        without(&before["users"], "2"),
        "[{}] other users rows changed",
        label
    );
    let r2 = row_with(&users, "2");
    assert_eq!(
        r2[1].as_deref(),
        Some("O'Brien-Smith \\ \"x\"; --"),
        "[{}]",
        label
    );
    assert_eq!(r2[2], None, "[{}]", label);
    assert_eq!(r2[3].as_deref(), Some("77"), "[{}]", label);

    // DELETE by a composite key in a table whose name has a space.
    let e = edit(
        &ns,
        &tables,
        EditKind::Delete,
        "order items",
        &[("order_id", json!(100)), ("line_no", json!(2))],
        &[],
    );
    assert_eq!(apply(&mut conn, &[e], false).await, Ok(1), "[{}]", label);
    let items = table_rows(&ns, &mut conn, "order items").await;
    assert_eq!(items.len(), 2, "[{}] {:?}", label, items);
    assert!(items
        .iter()
        .all(|r| !(r[0].as_deref() == Some("100") && r[1].as_deref() == Some("2"))));

    // INSERT into a table named like a reserved word, with reserved column names.
    let e = edit(
        &ns,
        &tables,
        EditKind::Insert,
        "select",
        &[],
        &[("id", json!(3)), ("from", json!("c")), ("group", json!(30))],
    );
    assert_eq!(apply(&mut conn, &[e], false).await, Ok(1), "[{}]", label);
    assert_eq!(table_rows(&ns, &mut conn, "select").await.len(), 3);

    // Quotes in table and column names; mixed case; Unicode.
    let edits = vec![
        edit(
            &ns,
            &tables,
            EditKind::Update,
            "quo\"te'tbl",
            &[("id", json!(2))],
            &[("va\"l'ue", json!("new 'value'"))],
        ),
        edit(
            &ns,
            &tables,
            EditKind::Update,
            "MixedCase",
            &[("ID", json!(1))],
            &[("MixedCol", json!("Changed"))],
        ),
        edit(
            &ns,
            &tables,
            EditKind::Update,
            "\u{fc}n\u{ef}c\u{f6}d\u{e9}_\u{8868}",
            &[("id", json!(1))],
            &[("\u{540d}\u{524d}", json!("\u{5909}\u{66f4}"))],
        ),
    ];
    assert_eq!(apply(&mut conn, &edits, false).await, Ok(3), "[{}]", label);
    let q = table_rows(&ns, &mut conn, "quo\"te'tbl").await;
    assert_eq!(row_with(&q, "2")[1].as_deref(), Some("new 'value'"));
    assert_eq!(row_with(&q, "1")[1].as_deref(), Some("x"));
    let m = table_rows(&ns, &mut conn, "MixedCase").await;
    assert_eq!(row_with(&m, "1")[1].as_deref(), Some("Changed"));
    assert_eq!(row_with(&m, "2")[1].as_deref(), Some("x"));

    // Every column type, values as the grid sends them (strings for exact numbers).
    let e = edit(
        &ns,
        &tables,
        EditKind::Update,
        "types",
        &[("id", json!(2))],
        &[
            ("i_big", json!("9007199254740995")),
            ("i_small", json!(12)),
            ("d_dec", json!("1.2345")),
            ("b_bool", json!(true)),
            ("t_date", json!("2025-01-02")),
            ("s_text", json!("t\u{e9}xt")),
        ],
    );
    assert_eq!(apply(&mut conn, &[e], false).await, Ok(1), "[{}]", label);
    let ty = table_rows(&ns, &mut conn, "types").await;
    let r = row_with(&ty, "2");
    assert_eq!(
        r[1].as_deref(),
        Some("9007199254740995"),
        "[{}] {:?}",
        label,
        r
    );
    assert!(
        r[3].as_deref().unwrap_or("").starts_with("1.2345"),
        "[{}] {:?}",
        label,
        r
    );
    assert!(
        r[6].as_deref().unwrap_or("").starts_with("2025-01-02"),
        "[{}] {:?}",
        label,
        r
    );
    assert_eq!(
        row_with(&ty, "1"),
        row_with(&before["types"], "1"),
        "[{}]",
        label
    );

    let after_good = snapshot(&ns, &mut conn, &names).await;

    // Refused: ambiguous key (two rows), no matching row, NULL key value, no key at all.
    let ambiguous = edit(
        &ns,
        &tables,
        EditKind::Update,
        "no_key",
        &[("a", json!(1))],
        &[("b", json!("changed"))],
    );
    let err = apply(&mut conn, &[ambiguous.clone()], false)
        .await
        .unwrap_err();
    assert!(err.contains("instead of one"), "[{}] {}", label, err);
    let ambiguous_delete = edit(
        &ns,
        &tables,
        EditKind::Delete,
        "no_key",
        &[("b", json!("dup"))],
        &[],
    );
    assert!(apply(&mut conn, &[ambiguous_delete], false).await.is_err());
    let missing = edit(
        &ns,
        &tables,
        EditKind::Delete,
        "users",
        &[("id", json!(999))],
        &[],
    );
    let err = apply(&mut conn, &[missing], false).await.unwrap_err();
    assert!(err.contains("matched no row"), "[{}] {}", label, err);
    let null_key = edit(
        &ns,
        &tables,
        EditKind::Delete,
        "no_key",
        &[("a", json!(null))],
        &[],
    );
    assert!(apply(&mut conn, &[null_key], false)
        .await
        .unwrap_err()
        .contains("NULL"));
    let no_key = edit(&ns, &tables, EditKind::Delete, "no_key", &[], &[]);
    assert!(apply(&mut conn, &[no_key], false).await.is_err());
    // A batch with one bad edit changes nothing (the good edit before it is rolled back too).
    let good = edit(
        &ns,
        &tables,
        EditKind::Update,
        "users",
        &[("id", json!(1))],
        &[("name", json!("should be rolled back"))],
    );
    assert!(apply(&mut conn, &[good.clone(), ambiguous.clone()], false)
        .await
        .is_err());
    assert_eq!(
        snapshot(&ns, &mut conn, &names).await,
        after_good,
        "[{}] a refused edit changed data",
        label
    );

    // Manual transaction: the savepoint path undoes only the refused batch; the user's ROLLBACK undoes the rest.
    let d = ns.driver();
    conn.run_simple(db::begin_sql(d)).await.expect("begin");
    let inside = edit(
        &ns,
        &tables,
        EditKind::Update,
        "users",
        &[("id", json!(3))],
        &[("age", json!(99))],
    );
    assert_eq!(
        apply(&mut conn, &[inside], true).await,
        Ok(1),
        "[{}]",
        label
    );
    assert!(apply(&mut conn, &[good, ambiguous], true).await.is_err());
    // Still in the transaction, the first edit is visible and the refused one is not.
    let users = table_rows(&ns, &mut conn, "users").await;
    assert_eq!(
        row_with(&users, "3")[3].as_deref(),
        Some("99"),
        "[{}]",
        label
    );
    assert_eq!(row_with(&users, "1"), row_with(&after_good["users"], "1"));
    conn.run_simple(db::rollback_sql(d))
        .await
        .expect("rollback");
    assert_eq!(
        snapshot(&ns, &mut conn, &names).await,
        after_good,
        "[{}] rollback left changes",
        label
    );

    conn.close().await;
    ns.drop().await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn grid_edits_change_exactly_the_addressed_rows() {
    for t in targets() {
        scenario(&t).await;
    }
}

/// "Set Default": `SET c = DEFAULT` writes the column's default into the addressed row only; SQLite refuses it.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn update_to_the_column_default() {
    for t in targets() {
        let ns = Ns::create(&t).await;
        let mut conn = ns.conn().await;
        let table = ns.q("with_default");
        exec(
            &mut conn,
            &format!("CREATE TABLE {table} (id int NOT NULL PRIMARY KEY, n int DEFAULT 5)"),
        )
        .await;
        exec(
            &mut conn,
            &format!("INSERT INTO {table} (id, n) VALUES (1, 10), (2, 20)"),
        )
        .await;
        let e = RowEdit {
            kind: EditKind::Update,
            schema: ns.schema.clone(),
            table: "with_default".into(),
            key: [("id".to_string(), json!(1))].into_iter().collect(),
            changes: BTreeMap::new(),
            column_types: [("id".to_string(), "int".to_string())]
                .into_iter()
                .collect(),
            defaults: vec!["n".into()],
        };
        let done = apply(&mut conn, &[e], false).await;
        let rows = table_rows(&ns, &mut conn, "with_default").await;
        let expected = if ns.driver() == datatrip_core::model::Driver::Sqlite {
            assert!(done.unwrap_err().contains("SQLite"));
            "10"
        } else {
            assert_eq!(done, Ok(1), "[{}]", t.label);
            "5"
        };
        assert_eq!(row_with(&rows, "1")[1].as_deref(), Some(expected));
        assert_eq!(row_with(&rows, "2")[1].as_deref(), Some("20"));
        conn.close().await;
        ns.drop().await;
    }
}

/// The session path (`commands::apply_edits`): auto-commit edits, and read-only sessions refuse edits.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn session_edits_and_read_only_refusal() {
    for t in targets() {
        let (ns, mut conn, tables) = fixture_ns(&t).await;
        let names = table_names(&tables);
        let state = hosted_state(&ns.dir).await;
        let sid = open_session(&state, &ns, &ns.cfg).await;
        let e = edit(
            &ns,
            &tables,
            EditKind::Update,
            "users",
            &[("id", json!(4))],
            &[("notes", json!("via session"))],
        );
        let n = datatrip_core::commands::apply_edits(&state, sid.clone(), vec![e.clone()])
            .await
            .map_err(|e| e.message);
        assert_eq!(n, Ok(1), "[{}]", t.label);
        let users = table_rows(&ns, &mut conn, "users").await;
        assert_eq!(row_with(&users, "4")[7].as_deref(), Some("via session"));
        close_session(&state, &sid).await;

        let before = snapshot(&ns, &mut conn, &names).await;
        let ro = open_session(&state, &ns, &ns.read_only_cfg()).await;
        let mut e2 = e.clone();
        e2.changes
            .insert("notes".into(), json!("read-only must refuse"));
        let err = datatrip_core::commands::apply_edits(&state, ro.clone(), vec![e2])
            .await
            .unwrap_err()
            .message;
        assert!(err.contains("read-only"), "[{}] {}", t.label, err);
        assert_eq!(
            snapshot(&ns, &mut conn, &names).await,
            before,
            "[{}]",
            t.label
        );
        close_session(&state, &ro).await;
        conn.close().await;
        ns.drop().await;
    }
}
