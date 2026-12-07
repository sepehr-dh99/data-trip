//! Import (`import::import_run`) of CSV / JSON files into real tables: exactly the expected rows, conflict
//! modes (fail / skip / update), TRUNCATE only when chosen, one-transaction mode rolls everything back,
//! NULLs / dates / numbers / quotes, very wide rows near the bound-parameter limits; other tables untouched.

mod common;

use common::*;
use datatrip_core::import::{
    self, ColumnMap, ImportFormat, ImportOptions, ImportProgress, ImportRequest, ImportRuns,
    ImportTarget,
};
use datatrip_core::AppState;

struct Run<'a> {
    state: &'a AppState,
    sid: &'a str,
    ns: &'a Ns,
}

impl Run<'_> {
    #[allow(clippy::too_many_arguments)]
    async fn import(
        &self,
        file: &str,
        kind: &str,
        table: &str,
        columns: &[&str],
        types: &[String],
        keys: &[&str],
        on_conflict: &str,
        truncate: bool,
        transaction: &str,
        batch_size: u32,
    ) -> ImportProgress {
        let path = self.ns.dir.join(file);
        let request = ImportRequest {
            format: ImportFormat {
                kind: Some(kind.to_string()),
                header: Some(true),
                ..Default::default()
            },
            source_columns: columns.iter().map(|c| c.to_string()).collect(),
            target: ImportTarget {
                schema: self.ns.schema.clone(),
                table: table.to_string(),
                create_sql: Vec::new(),
            },
            mapping: columns
                .iter()
                .enumerate()
                .map(|(i, c)| ColumnMap {
                    source: i,
                    column: c.to_string(),
                    type_name: types[i].clone(),
                })
                .collect(),
            key_columns: keys.iter().map(|k| k.to_string()).collect(),
            options: ImportOptions {
                truncate,
                on_conflict: on_conflict.to_string(),
                batch_size,
                transaction: transaction.to_string(),
                stop_after: 0,
            },
        };
        let runs = ImportRuns::default();
        let sink = |_p: &ImportProgress| {};
        match import::import_run(
            &sink,
            self.state,
            &runs,
            self.sid.to_string(),
            path.to_string_lossy().into_owned(),
            request,
            unique("run"),
        )
        .await
        {
            Ok(p) => p,
            Err(e) => panic!(
                "[{}] import of {}: {}",
                self.ns.target.label, file, e.message
            ),
        }
    }
}

/// Column types as the import wizard sends them: the introspected data types.
async fn types_of(
    ns: &Ns,
    conn: &mut datatrip_core::db::DbConn,
    table: &str,
    cols: &[&str],
) -> Vec<String> {
    let cat = catalog(ns, conn).await;
    let t = cat
        .tables
        .iter()
        .find(|t| t.name == table)
        .expect("introspected table");
    cols.iter()
        .map(|c| {
            t.columns
                .iter()
                .find(|x| x.name == *c)
                .map(|x| x.data_type.clone())
                .unwrap_or_default()
        })
        .collect()
}

fn ids(rows: &Rows) -> Vec<String> {
    let mut v: Vec<String> = rows.iter().filter_map(|r| r[0].clone()).collect();
    v.sort_by_key(|x| x.parse::<i64>().unwrap_or(0));
    v
}

fn by_id<'a>(rows: &'a Rows, id: &str) -> &'a Vec<Option<String>> {
    rows.iter()
        .find(|r| r[0].as_deref() == Some(id))
        .unwrap_or_else(|| panic!("row {} missing: {:?}", id, rows))
}

async fn scenario(t: &Target) {
    let label = t.label.clone();
    let (ns, mut conn, tables) = fixture_ns(t).await;
    let e = ns.engine();
    let (int, dec, date, vc, boolean) = match e {
        Engine::Postgres => ("integer", "numeric(10,2)", "date", "varchar(50)", "boolean"),
        Engine::Mssql => ("int", "decimal(10,2)", "date", "nvarchar(50)", "bit"),
        Engine::Sqlite => ("INTEGER", "NUMERIC(10,2)", "DATE", "VARCHAR(50)", "BOOLEAN"),
        _ => ("int", "decimal(10,2)", "date", "varchar(50)", "boolean"),
    };
    exec(
        &mut conn,
        &format!(
            "CREATE TABLE {} ({} {} NOT NULL PRIMARY KEY, {} {} NULL, {} {} NULL, {} {} NULL, {} {} NULL)",
            ns.q("imp"),
            ns.ident("id"),
            int,
            ns.ident("name"),
            vc,
            ns.ident("amount"),
            dec,
            ns.ident("happened"),
            date,
            ns.ident("flag"),
            boolean
        ),
    )
    .await;
    let cols = ["id", "name", "amount", "happened", "flag"];
    let types = types_of(&ns, &mut conn, "imp", &cols).await;
    let names = table_names(&tables);
    let fixture_before = snapshot(&ns, &mut conn, &names).await;

    std::fs::write(
        ns.dir.join("a.csv"),
        "id,name,amount,happened,flag\n\
         1,\"O'Brien, Jr.\",12.50,2024-02-29,true\n\
         2,\"say \"\"hi\"\"\",-3,2023-01-01,0\n\
         3,,,,\n\
         4,\u{65e5}\u{672c} back\\slash,100,1999-12-31,yes\n",
    )
    .expect("csv");
    let state = hosted_state(&ns.dir).await;
    let sid = open_session(&state, &ns, &ns.cfg).await;
    let run = Run {
        state: &state,
        sid: &sid,
        ns: &ns,
    };
    let p = run
        .import(
            "a.csv",
            "csv",
            "imp",
            &cols,
            &types,
            &[],
            "fail",
            false,
            "batch",
            2,
        )
        .await;
    assert_eq!(
        (p.inserted, p.failed, p.rolled_back),
        (4, 0, false),
        "[{}] {:?}",
        label,
        p.stopped
    );
    let rows = table_rows(&ns, &mut conn, "imp").await;
    assert_eq!(ids(&rows), vec!["1", "2", "3", "4"], "[{}]", label);
    assert_eq!(by_id(&rows, "1")[1].as_deref(), Some("O'Brien, Jr."));
    assert_eq!(by_id(&rows, "2")[1].as_deref(), Some("say \"hi\""));
    assert_eq!(
        by_id(&rows, "3")[1..].to_vec(),
        vec![None, None, None, None],
        "[{}] NULLs",
        label
    );
    assert_eq!(
        by_id(&rows, "4")[1].as_deref(),
        Some("\u{65e5}\u{672c} back\\slash")
    );
    assert!(
        by_id(&rows, "1")[2]
            .as_deref()
            .unwrap_or("")
            .starts_with("12.5"),
        "[{}] {:?}",
        label,
        rows
    );
    assert!(
        by_id(&rows, "1")[3]
            .as_deref()
            .unwrap_or("")
            .starts_with("2024-02-29"),
        "[{}] {:?}",
        label,
        rows
    );
    let after_first = rows.clone();

    // Skip: existing keys keep their values, new keys are inserted.
    std::fs::write(
        ns.dir.join("b.csv"),
        "id,name,amount,happened,flag\n1,CHANGED,0,2000-01-01,false\n5,new,5,2020-05-05,true\n",
    )
    .expect("csv");
    let p = run
        .import(
            "b.csv",
            "csv",
            "imp",
            &cols,
            &types,
            &["id"],
            "skip",
            false,
            "batch",
            100,
        )
        .await;
    assert_eq!(
        (p.inserted, p.skipped, p.failed),
        (1, 1, 0),
        "[{}] {:?}",
        label,
        p.stopped
    );
    let rows = table_rows(&ns, &mut conn, "imp").await;
    assert_eq!(
        by_id(&rows, "1"),
        by_id(&after_first, "1"),
        "[{}] skip overwrote",
        label
    );
    assert_eq!(ids(&rows), vec!["1", "2", "3", "4", "5"]);

    // Fail: a duplicate key fails that row only (batch mode), nothing else changes.
    let p = run
        .import(
            "b.csv",
            "csv",
            "imp",
            &cols,
            &types,
            &[],
            "fail",
            false,
            "batch",
            100,
        )
        .await;
    assert_eq!(
        (p.inserted, p.failed),
        (0, 2),
        "[{}] {:?}",
        label,
        p.stopped
    );
    assert_eq!(table_rows(&ns, &mut conn, "imp").await, rows, "[{}]", label);

    // Update: existing keys get the file's values.
    let p = run
        .import(
            "b.csv",
            "csv",
            "imp",
            &cols,
            &types,
            &["id"],
            "update",
            false,
            "batch",
            100,
        )
        .await;
    assert_eq!(p.failed, 0, "[{}] {:?}", label, p.stopped);
    let rows = table_rows(&ns, &mut conn, "imp").await;
    assert_eq!(
        by_id(&rows, "1")[1].as_deref(),
        Some("CHANGED"),
        "[{}]",
        label
    );
    assert_eq!(by_id(&rows, "2"), by_id(&after_first, "2"));
    let before_single = rows.clone();

    // One transaction: a row that can't be converted rolls everything back.
    std::fs::write(
        ns.dir.join("c.json"),
        "[{\"id\": 10, \"name\": \"ok\"}, {\"id\": \"not a number\", \"name\": \"bad\"}]",
    )
    .expect("json");
    let p = run
        .import(
            "c.json",
            "json",
            "imp",
            &["id", "name"],
            &types[..2],
            &[],
            "fail",
            false,
            "single",
            100,
        )
        .await;
    assert!(
        p.rolled_back && p.failed == 1 && p.inserted == 0,
        "[{}] {:?}",
        label,
        p.note
    );
    assert_eq!(
        table_rows(&ns, &mut conn, "imp").await,
        before_single,
        "[{}]",
        label
    );

    // JSON + truncate: the table is emptied only because truncate was chosen.
    std::fs::write(
        ns.dir.join("d.json"),
        "[{\"id\": 20, \"name\": null}, {\"id\": 21, \"name\": \"x\"}]",
    )
    .expect("json");
    let p = run
        .import(
            "d.json",
            "json",
            "imp",
            &["id", "name"],
            &types[..2],
            &[],
            "fail",
            true,
            "batch",
            100,
        )
        .await;
    assert_eq!(p.inserted, 2, "[{}] {:?}", label, p.stopped);
    let rows = table_rows(&ns, &mut conn, "imp").await;
    assert_eq!(ids(&rows), vec!["20", "21"], "[{}]", label);
    assert_eq!(by_id(&rows, "20")[1], None);

    // Very wide rows: 60 columns, many rows per statement, near each server's parameter limit.
    let wide_cols: Vec<String> = (0..60).map(|i| format!("c{}", i)).collect();
    let defs: Vec<String> = wide_cols
        .iter()
        .map(|c| format!("{} {} NULL", ns.ident(c), int))
        .collect();
    exec(
        &mut conn,
        &format!(
            "CREATE TABLE {} ({} {} NOT NULL PRIMARY KEY, {})",
            ns.q("wide"),
            ns.ident("id"),
            int,
            defs.join(", ")
        ),
    )
    .await;
    let mut csv = String::from("id,");
    csv.push_str(&wide_cols.join(","));
    csv.push('\n');
    for r in 0..1200 {
        csv.push_str(&r.to_string());
        for c in 0..60 {
            csv.push_str(&format!(",{}", r * 100 + c));
        }
        csv.push('\n');
    }
    std::fs::write(ns.dir.join("wide.csv"), csv).expect("csv");
    let mut all_cols: Vec<&str> = vec!["id"];
    all_cols.extend(wide_cols.iter().map(String::as_str));
    let wide_types = types_of(&ns, &mut conn, "wide", &all_cols).await;
    let p = run
        .import(
            "wide.csv",
            "csv",
            "wide",
            &all_cols,
            &wide_types,
            &[],
            "fail",
            false,
            "single",
            100_000,
        )
        .await;
    assert_eq!(
        (p.inserted, p.failed),
        (1200, 0),
        "[{}] {:?}",
        label,
        p.stopped
    );
    let r = conn
        .execute(
            &format!(
                "SELECT COUNT(*), SUM({}) FROM {}",
                ns.ident("c59"),
                ns.q("wide")
            ),
            1,
        )
        .await
        .expect("count");
    let cells: Vec<Option<String>> = r.rows[0]
        .iter()
        .map(datatrip_core::db::value_to_opt_string)
        .collect();
    assert_eq!(cells[0].as_deref(), Some("1200"), "[{}]", label);
    // Σ (r*100 + 59) for r in 0..1200
    assert_eq!(
        cells[1].as_deref(),
        Some("72010800"),
        "[{}] {:?}",
        label,
        cells
    );

    // The fixture tables were never touched.
    assert_eq!(
        snapshot(&ns, &mut conn, &names).await,
        fixture_before,
        "[{}]",
        label
    );
    close_session(&state, &sid).await;
    conn.close().await;
    ns.drop().await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn imports_write_exactly_the_expected_rows() {
    for t in targets() {
        scenario(&t).await;
    }
}
