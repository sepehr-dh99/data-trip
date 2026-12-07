//! Introspection returns the fixture's objects; Show DDL output re-creates an equivalent table in a fresh
//! namespace (columns, types, nullability, primary key, indexes, foreign keys); catalog queries change
//! nothing.

mod common;

use common::*;
use datatrip_core::ddl::{self, DdlOptions, DdlRequest};
use datatrip_core::model::TableNode;
use datatrip_core::sqlfile::{SplitConfig, Splitter};

fn find<'a>(schema: &'a datatrip_core::model::SchemaNode, name: &str) -> &'a TableNode {
    schema
        .tables
        .iter()
        .find(|t| t.name == name)
        .unwrap_or_else(|| panic!("table {} not introspected", name))
}

/// Columns as (name, type, nullable) and the primary key.
fn shape(t: &TableNode) -> (Vec<(String, String, bool)>, Vec<String>) {
    (
        t.columns
            .iter()
            .map(|c| (c.name.clone(), c.data_type.to_lowercase(), c.nullable))
            .collect(),
        t.primary_key.clone(),
    )
}

fn split(engine: Engine, text: &str) -> Vec<String> {
    let mut sp = Splitter::new(SplitConfig::for_driver(engine.driver()));
    for (i, line) in text.split_inclusive('\n').enumerate() {
        sp.feed_line(line, i as u64 + 1);
    }
    sp.finish();
    sp.out.into_iter().map(|s| s.sql).collect()
}

/// An extra table with an index, a foreign key and a comment.
fn extra_sql(ns: &Ns) -> Vec<String> {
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
    let mut v = vec![
        format!(
            "CREATE TABLE {t} ({id} {int} NOT NULL, {uid} {int} NOT NULL, {label} {vc} NULL, PRIMARY KEY ({id}), \
             CONSTRAINT {fk} FOREIGN KEY ({uid}) REFERENCES {users} ({id}))",
            t = ns.q("ddl extra"),
            id = ns.ident("id"),
            uid = ns.ident("user_id"),
            label = ns.ident("Label"),
            fk = ns.ident("fk_extra_user"),
            users = ns.q("users"),
            int = int,
            vc = vc
        ),
        format!(
            "CREATE INDEX {} ON {} ({})",
            ns.ident("ix_extra_label"),
            ns.q("ddl extra"),
            ns.ident("Label")
        ),
    ];
    match e {
        Engine::Postgres => v.push(format!(
            "COMMENT ON TABLE {} IS 'it''s extra'",
            ns.q("ddl extra")
        )),
        Engine::Mysql | Engine::Mariadb => v.push(format!(
            "ALTER TABLE {} COMMENT = 'it''s extra'",
            ns.q("ddl extra")
        )),
        _ => {}
    }
    v
}

async fn scenario(t: &Target) {
    let label = t.label.clone();
    let (ns, mut conn, tables) = fixture_ns(t).await;
    for sql in extra_sql(&ns) {
        exec(&mut conn, &sql).await;
    }
    let mut names = table_names(&tables);
    names.push("ddl extra".to_string());
    let before = snapshot(&ns, &mut conn, &names).await;
    let cat = catalog(&ns, &mut conn).await;

    // Introspection: every table, its columns in order and its primary key.
    for ft in &tables {
        let node = find(&cat, &ft.name);
        let cols: Vec<&str> = node.columns.iter().map(|c| c.name.as_str()).collect();
        let want: Vec<&str> = ft.columns.iter().map(|c| c.name.as_str()).collect();
        assert_eq!(cols, want, "[{}] columns of {}", label, ft.name);
        assert_eq!(
            node.primary_key, ft.primary_key,
            "[{}] key of {}",
            label, ft.name
        );
        for (c, fc) in node.columns.iter().zip(&ft.columns) {
            assert_eq!(
                c.nullable, fc.nullable,
                "[{}] {}.{}",
                label, ft.name, c.name
            );
        }
    }
    let extra = find(&cat, "ddl extra");
    assert!(
        extra
            .indexes
            .iter()
            .any(|i| i.name == "ix_extra_label" && i.columns == vec!["Label".to_string()]),
        "[{}] {:?}",
        label,
        extra.indexes
    );
    assert!(
        extra
            .foreign_keys
            .iter()
            .any(|f| f.ref_table == "users" && f.columns == vec!["user_id".to_string()]),
        "[{}] {:?}",
        label,
        extra.foreign_keys
    );
    let dbs = conn.list_databases().await.expect("list databases");
    assert!(dbs.iter().any(|d| d.is_current), "[{}] {:?}", label, dbs);
    conn.list_server_objects().await.expect("server objects");

    // Show DDL through a session, then run it in a fresh namespace.
    let state = hosted_state(&ns.dir).await;
    let sid = open_session(&state, &ns, &ns.cfg).await;
    let ns2 = Ns::create(t).await;
    let mut conn2 = ns2.conn().await;
    let mut order: Vec<String> = names.clone();
    // Referenced table first.
    order.retain(|n| n != "ddl extra");
    order.push("ddl extra".to_string());
    for name in &order {
        let req = DdlRequest {
            kind: "table".into(),
            schema: ns.schema.clone().or_else(|| Some("main".into())),
            name: name.clone(),
            arguments: None,
            table: None,
            options: DdlOptions {
                indexes: true,
                comments: true,
                qualified: false,
            },
        };
        let text = match ddl::get_ddl(&state, sid.clone(), req).await {
            Ok(x) => x,
            Err(e) => panic!("[{}] Show DDL of {}: {}", label, name, e.message),
        };
        let mut text = text;
        if ns.engine() == Engine::Postgres {
            // The foreign key names the original schema's table when it isn't on the search path.
            text = text.replace(&format!("{}.", ns.name), "");
        }
        for stmt in split(ns.engine(), &text) {
            if let Err(e) = conn2.execute(&stmt, 10).await {
                panic!(
                    "[{}] DDL of {} failed: {}\n{}",
                    label, name, e.message, stmt
                );
            }
        }
    }
    let cat2 = catalog(&ns2, &mut conn2).await;
    for name in &names {
        let a = find(&cat, name);
        let b = find(&cat2, name);
        assert_eq!(shape(a), shape(b), "[{}] round trip of {}", label, name);
    }
    let extra2 = find(&cat2, "ddl extra");
    let ix = |t: &TableNode| -> Vec<(String, Vec<String>, bool)> {
        let mut v: Vec<_> = t
            .indexes
            .iter()
            .filter(|i| !i.primary)
            .map(|i| (i.name.clone(), i.columns.clone(), i.unique))
            .collect();
        v.sort();
        v
    };
    assert_eq!(ix(extra), ix(extra2), "[{}] indexes", label);
    let fk = |t: &TableNode| -> Vec<(Vec<String>, String, Vec<String>)> {
        t.foreign_keys
            .iter()
            .map(|f| {
                (
                    f.columns.clone(),
                    f.ref_table.clone(),
                    f.ref_columns.clone(),
                )
            })
            .collect()
    };
    assert_eq!(fk(extra), fk(extra2), "[{}] foreign keys", label);
    if matches!(
        ns.engine(),
        Engine::Postgres | Engine::Mysql | Engine::Mariadb
    ) {
        assert_eq!(extra.comment, extra2.comment, "[{}] comment", label);
    }

    // Catalog and DDL queries changed nothing.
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

    close_session(&state, &sid).await;
    conn2.close().await;
    ns2.drop().await;
    conn.close().await;
    ns.drop().await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn introspection_and_ddl_round_trip() {
    for t in targets() {
        scenario(&t).await;
    }
}
