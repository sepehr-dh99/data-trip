use super::*;

fn base() -> SplitConfig {
    SplitConfig {
        brackets: false,
        dollar: false,
        backslash: false,
        mysql: false,
        go: false,
        go_only: false,
        nested: false,
        bracket_escapes: false,
        blocks: Blocks::Off,
    }
}

fn pg() -> SplitConfig {
    SplitConfig {
        dollar: true,
        nested: true,
        blocks: Blocks::Postgres,
        ..base()
    }
}

fn my() -> SplitConfig {
    SplitConfig {
        backslash: true,
        mysql: true,
        blocks: Blocks::Mysql,
        ..base()
    }
}

fn lite() -> SplitConfig {
    SplitConfig {
        brackets: true,
        blocks: Blocks::Sqlite,
        ..base()
    }
}

fn ms() -> SplitConfig {
    SplitConfig {
        brackets: true,
        go: true,
        nested: true,
        bracket_escapes: true,
        blocks: Blocks::Mssql,
        ..base()
    }
}

fn ms_go_only() -> SplitConfig {
    SplitConfig {
        go_only: true,
        ..ms()
    }
}

/// (start line, statement) of a script fed line by line.
fn split(cfg: SplitConfig, text: &str) -> Vec<(u64, String)> {
    let mut sp = Splitter::new(cfg);
    for (i, line) in text.split_inclusive('\n').enumerate() {
        sp.feed_line(line, i as u64 + 1);
    }
    sp.finish();
    sp.out.into_iter().map(|s| (s.line, s.sql)).collect()
}

fn texts(cfg: SplitConfig, text: &str) -> Vec<String> {
    split(cfg, text).into_iter().map(|(_, s)| s).collect()
}

#[test]
fn empty_and_comment_only_scripts_have_no_statements() {
    for cfg in [pg(), my(), lite(), ms(), ms_go_only()] {
        assert!(split(cfg, "").is_empty());
        assert!(split(cfg, "   \n\n\t").is_empty());
        if !cfg.go_only {
            assert!(split(cfg, ";;;\n;").is_empty());
        }
        assert!(split(cfg, "-- a comment\n/* another ; */\n").is_empty());
    }
}

#[test]
fn postgres_corpus() {
    let r = split(
        pg(),
        "-- header; ignored\nSELECT 1;\n\nSELECT 'a;b', 'it''s;', \"x;y\";\n\
         CREATE FUNCTION f() RETURNS int AS $body$\nBEGIN; RETURN 1; END\n$body$ LANGUAGE plpgsql;\n\
         /* c; */ SELECT E'it\\'s;';\nSELECT $1, a$b$ FROM t;\n\
         SELECT $q$ $$ ; $$ $q$;\nSELECT 1 /* a /* nested; */ still; */ + 2;\nSELECT 'trailing'",
    );
    assert_eq!(r.len(), 8, "{:?}", r);
    assert_eq!(r[0], (2, "SELECT 1".to_string()));
    assert_eq!(r[1], (4, "SELECT 'a;b', 'it''s;', \"x;y\"".to_string()));
    assert_eq!(r[2].0, 5);
    assert!(r[2].1.starts_with("CREATE FUNCTION f()"));
    assert!(r[2].1.ends_with("$body$ LANGUAGE plpgsql"));
    assert!(r[2].1.contains("BEGIN; RETURN 1; END"));
    assert_eq!(r[3], (8, "SELECT E'it\\'s;'".to_string()));
    assert_eq!(r[4], (9, "SELECT $1, a$b$ FROM t".to_string()));
    assert_eq!(r[5], (10, "SELECT $q$ $$ ; $$ $q$".to_string()));
    assert_eq!(
        r[6],
        (11, "SELECT 1 /* a /* nested; */ still; */ + 2".to_string())
    );
    assert_eq!(r[7], (12, "SELECT 'trailing'".to_string()));
}

#[test]
fn postgres_backslash_is_literal_outside_e_strings() {
    // standard_conforming_strings: 'a\' is the string a\, so the `;` after it ends the statement.
    assert_eq!(
        texts(pg(), "SELECT 'a\\'; SELECT 2"),
        vec!["SELECT 'a\\'", "SELECT 2"]
    );
    // An identifier ending in e is not an E'' prefix.
    assert_eq!(
        texts(pg(), "SELECT name'x\\'; SELECT 2"),
        vec!["SELECT name'x\\'", "SELECT 2"]
    );
}

#[test]
fn postgres_dollar_signs_that_open_nothing() {
    let long_tag = format!("SELECT ${}$ x; y ${}$", "t".repeat(100), "t".repeat(100));
    assert_eq!(
        texts(pg(), &format!("SELECT $abc\n;SELECT $1x$;{}", long_tag)),
        vec![
            "SELECT $abc".to_string(),
            "SELECT $1x$".to_string(),
            format!("SELECT ${}$ x", "t".repeat(100)),
            format!("y ${}$", "t".repeat(100)),
        ]
    );
}

#[test]
fn mysql_corpus() {
    let r = split(
        my(),
        "/*!40101 SET NAMES utf8 */;\n# comment ; here\nDELIMITER //\n\
         CREATE PROCEDURE p() BEGIN SELECT 1; END//\nDELIMITER ;\n\
         INSERT INTO t VALUES ('a\\';b', \"c\\\";d\", `e;f`);\nSELECT 1--1;\nSELECT 2 -- trailing ; comment\n;\n\
         SELECT 3 /* a /* b */ ;\nDELIMITER $$\nSELECT 4$$\nDELIMITER ;\nSELECT 5 #x;\n;",
    );
    let t: Vec<&str> = r.iter().map(|(_, s)| s.as_str()).collect();
    assert_eq!(
        t,
        vec![
            "/*!40101 SET NAMES utf8 */",
            "CREATE PROCEDURE p() BEGIN SELECT 1; END",
            "INSERT INTO t VALUES ('a\\';b', \"c\\\";d\", `e;f`)",
            "SELECT 1--1",
            "SELECT 2 -- trailing ; comment",
            // MySQL comments do not nest: the first */ ends it.
            "SELECT 3 /* a /* b */",
            "SELECT 4",
            "SELECT 5 #x;",
        ]
    );
    assert_eq!(r[1].0, 4);
    assert_eq!(r[2].0, 6);
}

#[test]
fn mysql_delimiter_needs_an_argument_and_a_fresh_statement() {
    assert_eq!(
        texts(my(), "DELIMITER\nSELECT 1;\nSELECT 2\nDELIMITER //\n;"),
        vec!["DELIMITER\nSELECT 1", "SELECT 2\nDELIMITER //"]
    );
}

#[test]
fn sqlite_corpus() {
    assert_eq!(
        texts(
            lite(),
            "CREATE TABLE [a;b] (`c;d` TEXT, \"e;f\" TEXT);\nINSERT INTO [a;b] VALUES ('x\\');\n\
             SELECT 1 /* a /* b */;\nSELECT [x]]y];"
        ),
        vec![
            "CREATE TABLE [a;b] (`c;d` TEXT, \"e;f\" TEXT)",
            "INSERT INTO [a;b] VALUES ('x\\')",
            "SELECT 1 /* a /* b */",
            "SELECT [x]]y]",
        ]
    );
}

#[test]
fn sqlite_brackets_have_no_escape() {
    // SQLite: `[a]]` is the name `a` followed by `]`, so the `;` after it ends the statement.
    assert_eq!(
        texts(lite(), "SELECT [a]];SELECT 2"),
        vec!["SELECT [a]]", "SELECT 2"]
    );
    // SQL Server: `]]` is an escaped `]`.
    assert_eq!(
        texts(ms(), "SELECT [a]];x];SELECT 2"),
        vec!["SELECT [a]];x]", "SELECT 2"]
    );
}

#[test]
fn mssql_corpus() {
    let r = split(
        ms(),
        "SELECT [a;b], N'c;d' FROM t;\nGO\nSELECT 1 /* x /* y; */ z; */ + 1\n  go  \nSELECT 2\nGO 5\n\
         SELECT 'a\nGO\nb'\ngoto_label:\nSELECT 3",
    );
    let t: Vec<&str> = r.iter().map(|(_, s)| s.as_str()).collect();
    assert_eq!(
        t,
        vec![
            "SELECT [a;b], N'c;d' FROM t",
            "SELECT 1 /* x /* y; */ z; */ + 1",
            "SELECT 2",
            "SELECT 'a\nGO\nb'\ngoto_label:\nSELECT 3",
        ]
    );
    assert_eq!(r[3].0, 7);
    let mut sp = Splitter::new(ms());
    sp.feed_line("SELECT 1\n", 1);
    assert!(!sp.saw_go);
    sp.feed_line("GO\n", 2);
    assert!(sp.saw_go);
}

#[test]
fn mssql_go_only_keeps_semicolons_inside_batches() {
    let r = split(
        ms_go_only(),
        "CREATE PROCEDURE p AS\nBEGIN\n  SELECT 1;\n  SELECT [a;b];\nEND\nGO\nSELECT 2;\nSELECT 3\ngo 3\n",
    );
    assert_eq!(r.len(), 2);
    assert_eq!(r[0].0, 1);
    assert!(r[0].1.contains("SELECT 1;\n  SELECT [a;b];"));
    assert_eq!(r[1], (7, "SELECT 2;\nSELECT 3".to_string()));
}

#[test]
fn crlf_unicode_nul_and_long_lines() {
    assert_eq!(
        texts(
            pg(),
            "SELECT 'é;ü'\r\n;\r\nSELECT '\u{0}';\r\nSELECT \"表;\""
        ),
        vec!["SELECT 'é;ü'", "SELECT '\u{0}'", "SELECT \"表;\""]
    );
    let long = format!("SELECT '{}';SELECT 2", "x;".repeat(100_000));
    let r = texts(my(), &long);
    assert_eq!(r.len(), 2);
    assert_eq!(r[0].len(), 200_000 + 9);
}

#[test]
fn unterminated_text_is_emitted_at_the_end() {
    assert_eq!(
        texts(pg(), "SELECT 1;\nSELECT 'oops;\n"),
        vec!["SELECT 1", "SELECT 'oops;"]
    );
    assert_eq!(
        texts(pg(), "SELECT $$ never closed;"),
        vec!["SELECT $$ never closed;"]
    );
    assert_eq!(texts(ms(), "SELECT [never;"), vec!["SELECT [never;"]);
    // A backslash at the very end of the input.
    assert_eq!(texts(my(), "SELECT 'a\\"), vec!["SELECT 'a\\"]);
    // An unterminated comment after content keeps the content.
    assert_eq!(
        texts(pg(), "SELECT 1 /* open ;"),
        vec!["SELECT 1 /* open ;"]
    );
}

/// Deterministic fuzz: statements built from self-contained fragments (each fragment may contain `;`,
/// but only inside quotes / comments) and joined with `;` must split back into exactly those statements.
#[test]
fn fuzz_split_round_trips() {
    let common: &[&str] = &[
        " ",
        "a",
        "t1",
        "(1, 2)",
        "'x;y'",
        "'it''s;'",
        "/* c; */",
        "\n",
        "\"q;id\"",
        "`b;t`",
        "+",
        "\u{e9}t\u{e9}",
        "-- c;\n",
        "/* multi\nline; */",
    ];
    let dialects: Vec<(SplitConfig, Vec<&str>)> = vec![
        (
            pg(),
            vec!["$$a;b$$", "$t$ ; $$ $t$", "E'\\';'", "/* /* n; */ */", "$1"],
        ),
        (
            my(),
            vec!["'a\\';b'", "# h;\n", "\"d\\\";q\"", "-- \n", "1--1"],
        ),
        (lite(), vec!["[x;y]", "[a]"]),
        (ms(), vec!["[x;y]", "N'n;'", "/* /* n; */ */"]),
    ];
    let mut seed: u64 = 0x0dd_ba11_c0ff_ee42;
    let mut next = move || {
        seed ^= seed << 13;
        seed ^= seed >> 7;
        seed ^= seed << 17;
        seed
    };
    for (cfg, extra) in &dialects {
        let frags: Vec<&str> = common.iter().chain(extra.iter()).copied().collect();
        for _ in 0..3000 {
            let n = (next() % 6) as usize + 1;
            let mut stmts: Vec<String> = Vec::new();
            for _ in 0..n {
                let mut s = String::from("SELECT ");
                for _ in 0..(next() % 8) {
                    // Fragments are space-separated: `a$1`, `xE'…'` would be different tokens.
                    s.push_str(frags[(next() % frags.len() as u64) as usize]);
                    s.push(' ');
                }
                stmts.push(s);
            }
            let mut script = String::new();
            for (i, s) in stmts.iter().enumerate() {
                if i > 0 {
                    script.push_str(["\n", " ", "", "\r\n\n"][(next() % 4) as usize]);
                }
                script.push_str(s);
                script.push(';');
            }
            let got = texts(*cfg, &script);
            let want: Vec<String> = stmts.iter().map(|s| s.trim().to_string()).collect();
            assert_eq!(got, want, "script: {:?}", script);
        }
    }
}

#[test]
fn nested_comment_before_a_statement_is_dropped() {
    // PostgreSQL / SQL Server nest block comments; one before any statement text is not kept.
    for cfg in [pg(), ms()] {
        assert_eq!(
            texts(cfg, "/* a /* b */ c */ SELECT 1;\n"),
            vec!["SELECT 1".to_string()]
        );
    }
}

/// `scripts/fixtures/split-corpus.txt`: the golden corpus shared with the console splitter (`src/sqlsplit.ts`,
/// `scripts/test-sqlsplit.mjs`). Each case: (name, dialects, script, statements).
fn shared_corpus() -> Vec<(String, Vec<String>, String, Vec<String>)> {
    let text = include_str!("../../../scripts/fixtures/split-corpus.txt");
    let mut out = Vec::new();
    let mut cur: Option<(String, Vec<String>, Vec<&str>, Vec<Vec<&str>>)> = None;
    for line in text.split('\n') {
        if let Some(rest) = line.strip_prefix("@@ case ") {
            let (name, ds) = rest.rsplit_once(" | ").expect("case line");
            let ds = ds.split_whitespace().map(str::to_string).collect();
            cur = Some((name.to_string(), ds, Vec::new(), Vec::new()));
        } else if let Some((name, ds, sql, stmts)) = cur.as_mut() {
            if line == "@@ stmt" {
                stmts.push(Vec::new());
            } else if line == "@@ end" {
                out.push((
                    name.clone(),
                    ds.clone(),
                    sql.join("\n"),
                    stmts.iter().map(|s| s.join("\n")).collect(),
                ));
                cur = None;
            } else if let Some(last) = stmts.last_mut() {
                last.push(line);
            } else {
                sql.push(line);
            }
        }
    }
    out
}

#[test]
fn shared_corpus_with_the_console_splitter() {
    let cases = shared_corpus();
    assert!(cases.len() >= 10);
    for (name, dialects, sql, want) in cases {
        for d in dialects {
            let cfg = match d.as_str() {
                "postgres" => pg(),
                "mysql" => my(),
                "sqlite" => lite(),
                "mssql" => ms(),
                other => panic!("unknown dialect {}", other),
            };
            assert_eq!(texts(cfg, &sql), want, "{} ({})", name, d);
        }
    }
}

#[test]
fn compound_bodies_keep_their_semicolons() {
    // fed line by line: the END and its label / terminator may be on later lines
    assert_eq!(
        texts(
            my(),
            "CREATE PROCEDURE p()\nb: BEGIN\n  SELECT 1;\nEND\nb\n;\nSELECT 2;"
        ),
        vec![
            "CREATE PROCEDURE p()\nb: BEGIN\n  SELECT 1;\nEND\nb",
            "SELECT 2"
        ]
    );
    // MySQL: END before anything but the terminator / a label + terminator is a name
    assert_eq!(
        texts(
            my(),
            "CREATE PROCEDURE p() BEGIN SELECT end FROM t; SELECT `end` x; END lbl , 1; END; SELECT 2;"
        ),
        vec![
            "CREATE PROCEDURE p() BEGIN SELECT end FROM t; SELECT `end` x; END lbl , 1; END",
            "SELECT 2"
        ]
    );
    // MySQL: a quoted label; the END before END is no label (the second END closes the block)
    assert_eq!(
        texts(
            my(),
            "CREATE PROCEDURE p() BEGIN SELECT 1; END `l`; SELECT 2; CREATE PROCEDURE q() BEGIN END END; SELECT 3;"
        ),
        vec![
            "CREATE PROCEDURE p() BEGIN SELECT 1; END `l`",
            "SELECT 2",
            "CREATE PROCEDURE q() BEGIN END END",
            "SELECT 3"
        ]
    );
    // SQLite: END closes the trigger's block only right before the terminator
    assert_eq!(
        texts(
            lite(),
            "CREATE TRIGGER g AFTER INSERT ON t BEGIN SELECT end FROM t; END\n;\nSELECT 2"
        ),
        vec![
            "CREATE TRIGGER g AFTER INSERT ON t BEGIN SELECT end FROM t; END",
            "SELECT 2"
        ]
    );
    // a statement head that isn't a routine: BEGIN inside it starts nothing (MySQL / SQLite)
    for cfg in [my(), lite()] {
        assert_eq!(
            texts(
                cfg,
                "CREATE TABLE t (a int, b int) AS SELECT begin FROM x; CREATE INDEX i ON t (a); SELECT 1;"
            ),
            vec![
                "CREATE TABLE t (a int, b int) AS SELECT begin FROM x",
                "CREATE INDEX i ON t (a)",
                "SELECT 1"
            ]
        );
    }
    // a routine kind after AS WITH / inside parentheses doesn't make a routine
    assert_eq!(
        texts(
            lite(),
            "CREATE x AS WITH trigger AS (SELECT 1) SELECT 1; SELECT 2; CREATE y (trigger) BEGIN x; SELECT 3;"
        ),
        vec![
            "CREATE x AS WITH trigger AS (SELECT 1) SELECT 1",
            "SELECT 2",
            "CREATE y (trigger) BEGIN x",
            "SELECT 3"
        ]
    );
    // numbers and names after `.` are never keywords; strings / numbers after a pending BEGIN / END
    assert_eq!(
        texts(
            ms(),
            "SELECT 1.5, x.begin, 2e3; BEGIN SELECT 1; END; BEGIN 'x'; END 5; SELECT 2;"
        ),
        vec![
            "SELECT 1.5, x.begin, 2e3",
            "BEGIN SELECT 1; END",
            "BEGIN 'x'; END 5",
            "SELECT 2"
        ]
    );
    // PostgreSQL: BEGIN ATOMIC with CASE … END; a dollar body after a pending BEGIN
    assert_eq!(
        texts(
            pg(),
            "CREATE FUNCTION f() RETURNS int LANGUAGE sql BEGIN ATOMIC SELECT CASE WHEN true THEN 1 END; END;\nBEGIN $$x$$; SELECT $1;"
        ),
        vec![
            "CREATE FUNCTION f() RETURNS int LANGUAGE sql BEGIN ATOMIC SELECT CASE WHEN true THEN 1 END; END",
            "BEGIN $$x$$",
            "SELECT $1"
        ]
    );
    // SQL Server: a module without BEGIN … END keeps its `;` up to the next GO line (or the end)
    assert_eq!(
        texts(
            ms(),
            "CREATE PROCEDURE p AS UPDATE t SET a=1; DELETE FROM t2;\nGO\nEXEC p;\nALTER TRIGGER g ON t AFTER INSERT AS SELECT 1; SELECT 2;"
        ),
        vec![
            "CREATE PROCEDURE p AS UPDATE t SET a=1; DELETE FROM t2;",
            "EXEC p",
            "ALTER TRIGGER g ON t AFTER INSERT AS SELECT 1; SELECT 2;"
        ]
    );
    // a view is no module: `;` ends it as before
    assert_eq!(
        texts(ms(), "CREATE VIEW v AS SELECT 1; SELECT 2;"),
        vec!["CREATE VIEW v AS SELECT 1", "SELECT 2"]
    );
    // SQL Server: GO still ends everything, open block or not
    assert_eq!(
        texts(ms(), "BEGIN\n  SELECT 1;\nGO\nSELECT 2;"),
        vec!["BEGIN\n  SELECT 1;", "SELECT 2"]
    );
    // no block rules: `;` only
    assert_eq!(
        texts(base(), "CREATE TRIGGER g BEGIN SELECT 1; END;"),
        vec!["CREATE TRIGGER g BEGIN SELECT 1", "END"]
    );
}

#[test]
fn mysql_delimiter_takes_its_first_token() {
    assert_eq!(
        texts(
            my(),
            "DELIMITER // ignored\nSELECT 1; SELECT 2//\nDELIMITER\t;\nSELECT 3;"
        ),
        vec!["SELECT 1; SELECT 2", "SELECT 3"]
    );
    // a word ends at the delimiter
    assert_eq!(
        texts(my(), "DELIMITER $$\nSELECT abc$$SELECT 2$$"),
        vec!["SELECT abc", "SELECT 2"]
    );
}
