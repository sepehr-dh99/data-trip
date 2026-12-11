use super::*;

#[path = "schema_fixture_tests.rs"]
mod fixture;

use fixture::*;

const ALL: [Dialect; 4] = [
    Dialect::Postgres,
    Dialect::Mysql,
    Dialect::Mssql,
    Dialect::Sqlite,
];

fn obj<'a>(c: &'a Comparison, id: &str) -> &'a DiffObject {
    c.objects.iter().find(|o| o.id == id).unwrap_or_else(|| {
        panic!(
            "no {} in {:?}",
            id,
            c.objects.iter().map(|o| &o.id).collect::<Vec<_>>()
        )
    })
}

#[test]
fn statuses_and_breakdowns() {
    for d in ALL {
        let (s, t) = snapshots(d);
        let c = compare(&s, &t, &CompareOptions::default());
        assert!(c.not_compared.is_empty(), "{:?} {:?}", d, c.not_compared);
        assert_eq!(obj(&c, "table:merchants").status, EQUAL, "{:?}", d);
        assert_eq!(obj(&c, "table:refunds").status, ONLY_SOURCE);
        assert_eq!(obj(&c, "table:old_log").status, ONLY_TARGET);
        assert!(obj(&c, "table:refunds").target.is_empty());
        let p = obj(&c, "table:payments");
        assert_eq!(p.status, DIFFERENT);
        assert!(
            p.details
                .iter()
                .any(|x| x.glyph == "+" && x.label == "column ref_code"),
            "{:?}",
            p.details
        );
        assert!(p
            .details
            .iter()
            .any(|x| x.glyph == "-" && x.label == "column legacy"));
        assert!(p
            .details
            .iter()
            .any(|x| x.label == "column amount" && x.detail.contains("→")));
        assert_eq!(obj(&c, "view:v_new").status, ONLY_SOURCE);
        assert_eq!(obj(&c, "view:v_legacy").status, ONLY_TARGET);
        assert_eq!(obj(&c, "view:v_amount").status, EQUAL);
        assert_eq!(obj(&c, "view:v_pay").status, DIFFERENT);
        assert_eq!(obj(&c, "view:v_pay").details[0].label, "definition");
        assert_eq!(obj(&c, "trigger:merchants.trg_old").status, ONLY_TARGET);
        assert_eq!(
            obj(&c, "trigger:merchants.trg_old").table.as_deref(),
            Some("merchants")
        );
        // column order is ignored by default; the target is shown in the source's order
        assert_eq!(obj(&c, "table:ordered").status, EQUAL);
        assert_eq!(
            obj(&c, "table:ordered").source,
            obj(&c, "table:ordered").target
        );
    }
    let (s, t) = snapshots(Dialect::Postgres);
    let c = compare(&s, &t, &CompareOptions::default());
    assert_eq!(obj(&c, "function:f_total(p integer)").status, DIFFERENT);
    assert_eq!(obj(&c, "procedure:p_old()").status, ONLY_TARGET);
    assert_eq!(obj(&c, "sequence:seq_same").status, EQUAL);
    assert_eq!(obj(&c, "sequence:seq_alter").status, DIFFERENT);
    assert_eq!(obj(&c, "view:mv").kind, "materialized view");
    let k = obj(&c, "table:keys");
    for label in [
        "primary key",
        "unique keys_c_key",
        "unique keys_new_key",
        "unique keys_old_key",
        "check keys_c_check",
        "foreign key keys_fk",
        "index ix_keys",
    ] {
        assert!(
            k.details.iter().any(|x| x.label == label),
            "{} {:?}",
            label,
            k.details
        );
    }
    let kfk = k
        .details
        .iter()
        .find(|x| x.label == "foreign key keys_fk")
        .unwrap();
    assert_eq!(
        kfk.detail,
        "ON DELETE NO ACTION → SET NULL, ON UPDATE CASCADE → NO ACTION"
    );
    let ty = obj(&c, "table:types");
    for label in [
        "column idn",
        "column gen",
        "column coll",
        "column dflt",
        "column both",
    ] {
        assert!(
            ty.details.iter().any(|x| x.label == label),
            "{} {:?}",
            label,
            ty.details
        );
    }
    assert!(ty.details.iter().any(|x| x.detail.contains("identity")));
    assert!(ty
        .details
        .iter()
        .any(|x| x.detail.contains("generated expression")));
    assert!(ty.details.iter().any(|x| x.detail.contains("collation")));
    assert!(ty
        .details
        .iter()
        .any(|x| x.detail.contains("default 0 → 1")));
    assert!(obj(&c, "table:payments")
        .details
        .iter()
        .any(|x| x.label == "table options"));
    assert!(obj(&c, "table:nopk")
        .details
        .iter()
        .any(|x| x.glyph == "+" && x.label == "primary key"));
    assert!(obj(&c, "table:lostpk")
        .details
        .iter()
        .any(|x| x.glyph == "-" && x.label == "primary key"));
    // MySQL: ON UPDATE changes are named
    let (s, t) = snapshots(Dialect::Mysql);
    let c = compare(&s, &t, &CompareOptions::default());
    assert!(obj(&c, "table:types")
        .details
        .iter()
        .any(|x| x.detail.contains("ON UPDATE")));
    // SQLite: constraint items
    let (s, t) = snapshots(Dialect::Sqlite);
    let c = compare(&s, &t, &CompareOptions::default());
    assert!(obj(&c, "table:keys")
        .details
        .iter()
        .any(|x| x.label == "constraint"));
    assert!(obj(&c, "table:hardadd")
        .details
        .iter()
        .any(|x| x.label == "table options"));
    let ch = obj(&c, "table:types");
    assert!(
        ch.details.iter().any(|x| x.label == "column ch"),
        "{:?}",
        ch.details
    );
}

#[test]
fn options_change_what_is_compared() {
    let (s, t) = snapshots(Dialect::Postgres);
    // column order
    let c = compare(
        &s,
        &t,
        &CompareOptions {
            ignore_order: false,
            ..Default::default()
        },
    );
    assert_eq!(obj(&c, "table:ordered").status, DIFFERENT);
    assert_eq!(obj(&c, "table:ordered").details[0].label, "column order");
    // columns / constraints / indexes off
    let c = compare(
        &s,
        &t,
        &CompareOptions {
            columns: false,
            constraints: false,
            indexes: false,
            ..Default::default()
        },
    );
    assert_eq!(obj(&c, "table:payments").status, EQUAL);
    // whitespace counts when not ignored
    let mut s2 = s.clone();
    s2.views[1].definition = "SELECT id,  amount FROM payments".into();
    let c = compare(&s2, &t, &CompareOptions::default());
    assert_eq!(obj(&c, "view:v_amount").status, EQUAL);
    let c = compare(
        &s2,
        &t,
        &CompareOptions {
            ignore_whitespace: false,
            ..Default::default()
        },
    );
    assert_eq!(obj(&c, "view:v_amount").status, DIFFERENT);
    // collation ignored
    let c = compare(
        &s,
        &t,
        &CompareOptions {
            ignore_collation: true,
            ..Default::default()
        },
    );
    assert!(!obj(&c, "table:types")
        .details
        .iter()
        .any(|x| x.label == "column coll"));
    // names: a renamed constraint is equal when matched by definition
    let mut s3 = t.clone();
    s3.tables[1].foreign_keys[0].name = "renamed_fk".into();
    let byname = compare(&s3, &t, &CompareOptions::default());
    assert_eq!(obj(&byname, "table:payments").status, DIFFERENT);
    let bydef = compare(
        &s3,
        &t,
        &CompareOptions {
            ignore_names: true,
            ..Default::default()
        },
    );
    assert_eq!(obj(&bydef, "table:payments").status, EQUAL);
    // engine-named constraints never match by name
    let mut a = t.clone();
    let mut b = t.clone();
    for (x, n) in [(&mut a, "PK__1"), (&mut b, "PK__2")] {
        let k = x.tables[0].primary_key.as_mut().unwrap();
        k.name = n.into();
        k.auto_name = true;
        x.tables[0].uniques.push(Key {
            name: n.into(),
            columns: vec!["name".into()],
            auto_name: true,
            ..Default::default()
        });
        x.tables[0].checks.push(Check {
            name: n.into(),
            expression: "x".into(),
            auto_name: true,
        });
        x.tables[0].foreign_keys.push(ForeignKey {
            name: n.into(),
            auto_name: true,
            ..Default::default()
        });
    }
    assert_eq!(
        obj(
            &compare(&a, &b, &CompareOptions::default()),
            "table:merchants"
        )
        .status,
        EQUAL
    );
    // a primary key renamed (both named)
    b.tables[0].primary_key.as_mut().unwrap().auto_name = false;
    a.tables[0].primary_key.as_mut().unwrap().auto_name = false;
    assert_eq!(
        obj(
            &compare(&a, &b, &CompareOptions::default()),
            "table:merchants"
        )
        .status,
        DIFFERENT
    );
}

#[test]
fn parts_missing_on_a_side_are_not_compared() {
    let (mut s, t) = snapshots(Dialect::Postgres);
    s.parts.retain(|p| p != PART_VIEWS && p != PART_INDEXES);
    s.errors.push(PartError {
        part: PART_INDEXES.into(),
        message: "timeout".into(),
    });
    let c = compare(&s, &t, &CompareOptions::default());
    assert_eq!(c.not_compared, vec!["indexes", "views"]);
    assert!(!c.objects.iter().any(|o| o.kind == "view"));
    let mut s2 = s.clone();
    s2.parts.clear();
    s2.errors.clear();
    let mut t2 = t.clone();
    t2.parts.clear();
    t2.errors.push(PartError {
        part: PART_INDEXES.into(),
        message: "x".into(),
    });
    let c = compare(
        &s2,
        &t2,
        &CompareOptions {
            views: false,
            ..Default::default()
        },
    );
    assert_eq!(
        c.not_compared,
        vec![
            "tables",
            "indexes",
            "functions & procedures",
            "sequences",
            "triggers"
        ]
    );
}

#[test]
fn snapshots_read_part_by_part_are_merged() {
    let (s, _) = snapshots(Dialect::Postgres);
    let mut tables = s.clone();
    tables.parts = vec![PART_TABLES.into()];
    for t in tables.tables.iter_mut() {
        t.primary_key = None;
        t.uniques.clear();
        t.checks.clear();
        t.foreign_keys.clear();
        t.indexes.clear();
        t.items.clear();
    }
    tables.views.clear();
    let mut cons = SchemaSnapshot {
        dialect: Dialect::Postgres,
        schema: "stage".into(),
        parts: vec![PART_CONSTRAINTS.into()],
        ..Default::default()
    };
    for t in &s.tables {
        let mut x = Table {
            name: t.name.clone(),
            ..Default::default()
        };
        x.primary_key = t.primary_key.clone();
        x.uniques = t.uniques.clone();
        x.checks = t.checks.clone();
        x.foreign_keys = t.foreign_keys.clone();
        x.items = t.items.clone();
        x.indexes = t.indexes.clone();
        cons.tables.push(x);
    }
    cons.tables.push(Table {
        name: "ghost".into(),
        ..Default::default()
    });
    let views = SchemaSnapshot {
        views: s.views.clone(),
        parts: vec![PART_VIEWS.into()],
        errors: vec![PartError {
            part: "triggers".into(),
            message: "x".into(),
        }],
        ..Default::default()
    };
    let merged = merge(vec![cons.clone(), views, tables]);
    assert!(merged.table("ghost").is_none());
    assert_eq!(
        merged.table("payments").unwrap().primary_key,
        s.table("payments").unwrap().primary_key
    );
    assert_eq!(
        merged.table("payments").unwrap().indexes.len(),
        s.table("payments").unwrap().indexes.len()
    );
    assert_eq!(merged.views.len(), s.views.len());
    assert_eq!(merged.errors.len(), 1);
    assert!(merged.has_part(PART_VIEWS) && merged.has_part(PART_TABLES));
    // without the tables part another part may add tables
    let open = merge(vec![cons.clone(), cons]);
    assert!(open.table("ghost").is_some());
    assert_eq!(merge(Vec::new()), SchemaSnapshot::default());
    // pairing helper
    let a = [1, 2, 3];
    let b = [3, 4];
    let p = pair(&a, &b, |x| *x);
    assert_eq!(p.len(), 4);
    assert_eq!(p[2], (Some(&3), Some(&3)));
    assert_eq!(p[3], (None, Some(&4)));
    assert!(TableDiff::default().is_empty());
    assert!(!ColumnChange::default().any());
    assert_eq!(body_key(Dialect::Postgres, &["a  b".into()], false), "a  b");
}
