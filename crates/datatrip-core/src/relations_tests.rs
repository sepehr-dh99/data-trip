use super::*;

fn row(cells: &[Option<&str>]) -> Row {
    cells.iter().map(|c| c.map(str::to_string)).collect()
}

fn s(v: &str) -> Option<&str> {
    Some(v)
}

#[test]
fn foreign_keys_are_grouped_in_key_order() {
    let rows = vec![
        // composite key, two rows in key order
        row(&[
            s("billing"),
            s("credit_notes"),
            s("cn_line_fk"),
            s("billing"),
            s("invoice_lines"),
            s("c"),
            s("c"),
            s("invoice_id"),
            s("invoice_id"),
        ]),
        row(&[
            s("billing"),
            s("credit_notes"),
            s("cn_line_fk"),
            s("billing"),
            s("invoice_lines"),
            s("c"),
            s("c"),
            s("line_no"),
            s("line_no"),
        ]),
        // same name on another table starts a new key
        row(&[
            s("public"),
            s("refunds"),
            s("cn_line_fk"),
            s("public"),
            s("refunds"),
            s("NO_ACTION"),
            s("SET NULL"),
            s("parent_id"),
            s("id"),
        ]),
    ];
    let fks = fks_from_rows(&rows);
    assert_eq!(fks.len(), 2);
    assert_eq!(fks[0].columns, vec!["invoice_id", "line_no"]);
    assert_eq!(fks[0].ref_columns, vec!["invoice_id", "line_no"]);
    assert_eq!(fks[0].ref_schema, "billing");
    assert_eq!(fks[0].ref_table, "invoice_lines");
    assert_eq!(fks[0].on_delete, "CASCADE");
    assert_eq!(fks[0].on_update, "CASCADE");
    assert_eq!(fks[1].table, "refunds");
    assert_eq!(fks[1].on_delete, "NO ACTION");
    assert_eq!(fks[1].on_update, "SET NULL");
    assert!(fks_from_rows(&[]).is_empty());
}

#[test]
fn sqlite_rows_are_reshaped_and_implicit_references_left_empty() {
    let raw = vec![
        row(&[
            s("child"),
            s("0"),
            s("parent"),
            s("parent_id"),
            None,
            s("CASCADE"),
            s("NO ACTION"),
        ]),
        row(&[
            s("child"),
            s("1"),
            s("other"),
            s("a"),
            s("x"),
            s("SET NULL"),
            s("RESTRICT"),
        ]),
        row(&[
            s("child"),
            s("1"),
            s("other"),
            s("b"),
            s("y"),
            s("SET NULL"),
            s("RESTRICT"),
        ]),
    ];
    let shaped = sqlite_fk_rows(&raw);
    assert_eq!(
        shaped[0],
        row(&[
            s("main"),
            s("child"),
            s("child_fk_0"),
            s("main"),
            s("parent"),
            s("CASCADE"),
            s("NO ACTION"),
            s("parent_id"),
            None
        ])
    );
    let fks = fks_from_rows(&shaped);
    assert_eq!(fks.len(), 2);
    assert_eq!(fks[0].name, "child_fk_0");
    assert_eq!(fks[0].columns, vec!["parent_id"]);
    assert!(fks[0].ref_columns.is_empty());
    assert_eq!(fks[0].on_delete, "CASCADE");
    assert_eq!(fks[1].name, "child_fk_1");
    assert_eq!(fks[1].columns, vec!["a", "b"]);
    assert_eq!(fks[1].ref_columns, vec!["x", "y"]);
    assert_eq!(fks[1].on_update, "RESTRICT");
}

#[test]
fn indexes_are_grouped_with_flags() {
    let rows = vec![
        row(&[s("public"), s("t"), s("t_pkey"), s("1"), s("1"), s("id")]),
        row(&[s("public"), s("t"), s("t_a_b"), s("0"), s("0"), s("a")]),
        row(&[s("public"), s("t"), s("t_a_b"), s("0"), s("0"), None]),
        row(&[s("public"), s("u"), s("t_a_b"), s("1"), s("0"), s("c")]),
    ];
    let ix = indexes_from_rows(&rows);
    assert_eq!(ix.len(), 3);
    assert!(ix[0].primary && ix[0].unique);
    assert_eq!(ix[1].columns, vec!["a", "(expression)"]);
    assert!(!ix[1].unique && !ix[1].primary);
    assert_eq!(ix[2].table, "u");
    assert!(ix[2].unique);
    let lite = sqlite_index_rows(&[
        row(&[s("t"), s("sqlite_autoindex_t_1"), s("1"), s("1"), s("code")]),
        row(&[s("t"), s("ix_t_a"), s("0"), s("0"), s("a")]),
    ]);
    assert_eq!(
        lite[0],
        row(&[
            s("main"),
            s("t"),
            s("sqlite_autoindex_t_1"),
            s("1"),
            s("1"),
            s("code")
        ])
    );
    assert_eq!(lite[1][3], Some("0".to_string()));
    let ix = indexes_from_rows(&lite);
    assert_eq!(ix.len(), 2);
    assert!(ix[0].unique && ix[0].primary);
}
