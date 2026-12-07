//! SQL INSERT export (`Session::export_with`, format "sql") re-imports to identical data: every exported
//! statement runs on a copy of the table and the copy equals the original (quotes, backslashes, NULLs,
//! Unicode, newlines, numbers, dates). The export itself changes nothing.

mod common;

use common::*;
use datatrip_core::model::ExportOptions;
use datatrip_core::sqlfile::{SplitConfig, Splitter};

fn split(engine: Engine, text: &str) -> Vec<String> {
    let mut sp = Splitter::new(SplitConfig::for_driver(engine.driver()));
    for (i, line) in text.split_inclusive('\n').enumerate() {
        sp.feed_line(line, i as u64 + 1);
    }
    sp.finish();
    sp.out.into_iter().map(|s| s.sql).collect()
}

async fn scenario(t: &Target) {
    let label = t.label.clone();
    let (ns, mut conn, tables) = fixture_ns(t).await;
    let names = table_names(&tables);
    let before = snapshot(&ns, &mut conn, &names).await;
    let state = hosted_state(&ns.dir).await;
    let sid = open_session(&state, &ns, &ns.cfg).await;
    let session = state.sessions.get(&sid).expect("session");
    for ft in &tables {
        // Binary values are exported as their "0x…" display text; they don't round-trip by design.
        let cols: Vec<&common::FixtureColumn> =
            ft.columns.iter().filter(|c| c.kind != "binary").collect();
        let copy = format!("{} copy", ft.name);
        let copy_table = FixtureTable {
            name: copy.clone(),
            primary_key: ft.primary_key.clone(),
            columns: cols
                .iter()
                .map(|c| common::FixtureColumn {
                    name: c.name.clone(),
                    kind: c.kind.clone(),
                    nullable: c.nullable,
                    types: c.types.clone(),
                })
                .collect(),
            rows: Vec::new(),
        };
        exec(&mut conn, &create_table_sql(&ns, &copy_table)).await;
        let list: Vec<String> = cols.iter().map(|c| ns.ident(&c.name)).collect();
        let select = format!("SELECT {} FROM {}", list.join(", "), ns.q(&ft.name));
        let path = ns.dir.join(format!(
            "export_{}.sql",
            tables.iter().position(|x| x.name == ft.name).unwrap_or(0)
        ));
        let options = ExportOptions {
            format: "sql".into(),
            include_header: true,
            delimiter: None,
            quote: None,
            null_text: None,
            line_ending: None,
            table_name: Some(ns.q(&copy)),
        };
        let n = match session
            .export_with(select.clone(), options, path.to_string_lossy().into_owned())
            .await
        {
            Ok(n) => n,
            Err(e) => panic!("[{}] export of {}: {}", label, ft.name, e.message),
        };
        assert_eq!(n as usize, ft.rows.len(), "[{}] {}", label, ft.name);
        let text = std::fs::read_to_string(&path).expect("export file");
        let stmts = split(ns.engine(), &text);
        assert_eq!(
            stmts.len(),
            ft.rows.len(),
            "[{}] {}\n{}",
            label,
            ft.name,
            text
        );
        for s in &stmts {
            if let Err(e) = conn.execute(s, 1).await {
                panic!(
                    "[{}] re-import of {} failed: {}\n{}",
                    label, ft.name, e.message, s
                );
            }
        }
        let original = conn.execute(&select, 100_000).await.expect("original");
        let again = conn
            .execute(
                &format!("SELECT {} FROM {}", list.join(", "), ns.q(&copy)),
                100_000,
            )
            .await
            .expect("copy");
        let norm = |r: &datatrip_core::model::QueryResult| -> Rows {
            let mut v: Rows = r
                .rows
                .iter()
                .map(|row| {
                    row.iter()
                        .map(datatrip_core::db::value_to_opt_string)
                        .collect()
                })
                .collect();
            v.sort();
            v
        };
        assert_eq!(
            norm(&again),
            norm(&original),
            "[{}] round trip of {}",
            label,
            ft.name
        );
    }
    assert_eq!(
        snapshot(&ns, &mut conn, &names).await,
        before,
        "[{}]",
        label
    );
    close_session(&state, &sid).await;
    conn.close().await;
    ns.drop().await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn sql_export_round_trips() {
    for t in targets() {
        scenario(&t).await;
    }
}
