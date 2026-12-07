use super::*;

const ALL: [GuardDialect; 4] = [
    GuardDialect::Postgres,
    GuardDialect::Mysql,
    GuardDialect::Mssql,
    GuardDialect::Sqlite,
];
const SERVERS: [GuardDialect; 3] = [
    GuardDialect::Postgres,
    GuardDialect::Mysql,
    GuardDialect::Mssql,
];

fn ok(d: GuardDialect, sql: &str) {
    assert!(
        read_only_statement(d, sql),
        "{:?} should accept: {}",
        d,
        sql
    );
}

fn refused(d: GuardDialect, sql: &str) {
    assert!(
        !read_only_statement(d, sql),
        "{:?} should refuse: {}",
        d,
        sql
    );
}

#[test]
fn guard_applies_only_where_needed() {
    use GuardDialect::*;
    assert!(statement_guard_applies(true, true, Postgres));
    assert!(statement_guard_applies(true, true, Mysql));
    assert!(statement_guard_applies(true, true, Mssql));
    assert!(!statement_guard_applies(true, true, Sqlite));
    // Desktop: the server's read-only session setting protects PostgreSQL / MySQL; SQL Server has none.
    assert!(!statement_guard_applies(false, true, Postgres));
    assert!(!statement_guard_applies(false, true, Mysql));
    assert!(statement_guard_applies(false, true, Mssql));
    assert!(!statement_guard_applies(false, true, Sqlite));
    for d in ALL {
        assert!(!statement_guard_applies(true, false, d));
        assert!(!statement_guard_applies(false, false, d));
    }
}

#[test]
fn plain_reads_are_accepted_everywhere() {
    for d in ALL {
        ok(d, "SELECT 1");
        ok(d, "select * from users where id = 1;");
        ok(d, "  \n\tSELECT a, b FROM t ORDER BY a  ");
        ok(d, "WITH x AS (SELECT 1 AS a) SELECT a FROM x");
        ok(d, "WITH RECURSIVE r(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM r WHERE n < 3) SELECT n FROM r");
        ok(d, "-- leading comment\nSELECT 1 -- trailing comment");
        ok(d, "/* block */ SELECT /* inside */ 1 /* end */");
        ok(d, "SELECT 'DELETE FROM t; DROP TABLE x' AS s");
        ok(d, "SELECT 'it''s' AS s");
        ok(d, "SELECT count(*) FROM t WHERE name LIKE '%;%'");
        ok(d, "EXPLAIN SELECT * FROM t");
        ok(d, "DESCRIBE t");
        ok(d, "DESC t");
        ok(d, "BEGIN");
        ok(d, "COMMIT");
        ok(d, "ROLLBACK");
        ok(d, "SAVEPOINT a");
        ok(d, "RELEASE SAVEPOINT a");
        ok(d, "START TRANSACTION READ ONLY");
        ok(d, "SELECT 1.5, .5, 1e5, 0x1F");
        ok(d, "SELECT u & 1 FROM t");
        ok(d, "SELECT \u{65e5}\u{672c} FROM t");
        ok(d, "SELECT 1;");
        ok(d, "SELECT \"Update Log\".x FROM \"Update Log\"");
        ok(d, "SELECT `weird``name` FROM t");
    }
}

#[test]
fn dialect_specific_reads_are_accepted() {
    use GuardDialect::*;
    ok(Postgres, "SET search_path TO app, public");
    ok(Postgres, "SET SEARCH_PATH = 'x'");
    ok(Postgres, "SELECT $$ DELETE FROM t; $$ AS body");
    ok(Postgres, "SELECT $tag$ it's ; $tag$, $1, a$b FROM t");
    ok(Postgres, "SELECT E'it\\'s ; fine' AS s");
    ok(Postgres, "SELECT arr[1] FROM t");
    ok(
        Postgres,
        "SELECT 1 /* outer /* nested ; */ still comment ; */",
    );
    ok(Postgres, "EXPLAIN (ANALYZE, FORMAT JSON) SELECT * FROM t");
    ok(Postgres, "SHOW server_version");
    ok(Mysql, "SHOW CREATE TABLE `db`.`t`");
    ok(Mysql, "SHOW CREATE PROCEDURE `db`.`p`");
    ok(Mysql, "SELECT 'a''b' -- comment\n");
    // Backslash-escaped quotes read differently with NO_BACKSLASH_ESCAPES: refused (write 'a''b').
    refused(Mysql, "SELECT 'a\\'b' -- comment\n");
    ok(Mysql, "SELECT 1 # comment ; DELETE\n");
    ok(Mysql, "SELECT \"double quoted\" FROM t");
    ok(Mysql, "EXPLAIN FORMAT=JSON SELECT * FROM t");
    ok(Mssql, "SET SHOWPLAN_XML ON");
    ok(Mssql, "SET STATISTICS XML OFF");
    ok(Mssql, "/*datatrip:showplan*/ SELECT * FROM [dbo].[t]");
    ok(Mssql, "SELECT TOP 10 [a;b], @@ROWCOUNT, N'x' FROM #tmp");
    ok(Mssql, "BEGIN TRANSACTION");
    ok(Mssql, "SELECT 1 /* a /* b */ c */");
    ok(Sqlite, "SELECT [a b] FROM t");
}

#[test]
fn writes_and_other_statements_are_refused() {
    for d in ALL {
        for sql in [
            "INSERT INTO t VALUES (1)",
            "UPDATE t SET a = 1",
            "DELETE FROM t",
            "MERGE INTO t USING s ON t.id = s.id WHEN MATCHED THEN DELETE",
            "TRUNCATE TABLE t",
            "DROP TABLE t",
            "CREATE TABLE t (a int)",
            "ALTER TABLE t ADD b int",
            "GRANT SELECT ON t TO x",
            "REPLACE INTO t VALUES (1)",
            "COPY t TO STDOUT",
            "COPY t FROM '/tmp/x'",
            "CALL p()",
            "EXEC sp_who",
            "EXECUTE p",
            "DO $$BEGIN DELETE FROM t; END$$",
            "LOCK TABLE t",
            "VACUUM t",
            "PRAGMA query_only = OFF",
            "SET x = 1",
            "SET TRANSACTION READ WRITE",
            "SET SESSION CHARACTERISTICS AS TRANSACTION READ WRITE",
            "SET search_path TO a; DELETE FROM t",
            "SELECT 1; SELECT 2",
            "SELECT 1;;",
            "SELECT 1; DELETE FROM t",
            "(SELECT 1)",
            "",
            "   ",
            "-- only a comment",
            "/* only a comment */",
            ";",
            "WITH d AS (DELETE FROM t RETURNING *) SELECT * FROM d",
            "WITH u AS (UPDATE t SET a = 1 RETURNING a) SELECT a FROM u",
            "WITH i AS (INSERT INTO t VALUES (1) RETURNING *) SELECT 1",
            "SELECT * INTO new_t FROM t",
            "SELECT * FROM t INTO OUTFILE '/tmp/x'",
            "SELECT * FROM t INTO DUMPFILE '/tmp/x'",
            "SELECT a INTO @v FROM t",
            "SELECT * FROM t FOR UPDATE",
            "SELECT * FROM t FOR NO KEY UPDATE",
            "SELECT * FROM t FOR SHARE",
            "SELECT * FROM t FOR KEY SHARE",
            "SELECT * FROM t LOCK IN SHARE MODE",
            "EXPLAIN ANALYZE DELETE FROM t",
            "EXPLAIN UPDATE t SET a = 1",
            "BEGIN READ WRITE",
            "START TRANSACTION READ WRITE",
            "SELECT nextval('s')",
            "SELECT setval('s', 1)",
            "SELECT set_config('default_transaction_read_only', 'off', false)",
            "SELECT pg_catalog.set_config('a', 'b', false)",
            "SELECT \"set_config\"('default_transaction_read_only', 'off', false)",
            "SELECT pg_terminate_backend(1)",
            "SELECT pg_cancel_backend(1)",
            "SELECT * FROM dblink_exec('dbname=x', 'DELETE FROM t')",
            "SELECT lo_unlink(1)",
            "SELECT query_to_xml('DELETE FROM t', true, true, '')",
            "SELECT GET_LOCK('x', 1)",
            "SELECT LOAD_FILE('/etc/passwd')",
            "SELECT pg_advisory_lock(1)",
            "SELECT 'unterminated",
            "SELECT /* unterminated",
            "SELECT \"unterminated",
            "SELECT `unterminated",
            "SELECT 1 /*! ; DELETE FROM t */",
            "SELECT 1 /*!50000 DELETE FROM t */",
            "SELECT 1 /*M! DELETE FROM t */",
            "SELECT 1 /*m!100000 DELETE FROM t */",
            "/*!*/ SELECT 1",
            "SELECT \"delete\" FROM t",
            "SELECT `insert` FROM t",
            "SELECT 1 FROM t WHERE x IN (SELECT y FROM u FOR UPDATE)",
        ] {
            refused(d, sql);
        }
    }
}

#[test]
fn comment_and_quote_tricks_are_refused() {
    use GuardDialect::*;
    // MySQL: backslash escapes hide a quote from a standard lexer.
    refused(Mysql, "SELECT 'a\\'' ; DELETE FROM t; -- '");
    refused(Mysql, "SELECT 'a\\'', 1 INTO @v -- '");
    // MySQL: # comments.
    refused(Mysql, "SELECT 1 # '\n; DELETE FROM t; -- '");
    // MySQL: `--` without a space is not a comment.
    refused(Mysql, "SELECT 1 --'\n'; DELETE FROM t; SELECT '");
    // MySQL: "…" is a string with backslash escapes (unless ANSI_QUOTES).
    refused(Mysql, "SELECT \"a\\\"\" ; DELETE FROM t; -- \"");
    // Comments do not nest on current MySQL.
    refused(Mysql, "SELECT 1 /* /* */ ; DELETE FROM t; /* */");
    // But they did on old servers / do on PostgreSQL.
    refused(Mysql, "SELECT 1 /* /* */ DELETE FROM t /* */ */");
    refused(Postgres, "SELECT 1 /* /* */ ; DELETE FROM t; /* */");
    // PostgreSQL: dollar quotes and E'' strings.
    refused(Postgres, "SELECT $$'$$; DELETE FROM t; --'");
    refused(Postgres, "SELECT E'\\'' ; DELETE FROM t; --'");
    refused(Postgres, "SELECT e'\\'' ; DELETE FROM t; --'");
    // standard_conforming_strings = off.
    refused(Postgres, "SELECT 'a\\'' ; DELETE FROM t; -- '");
    // Unicode escapes can spell any name.
    refused(Postgres, "SELECT U&\"\\0073et_config\"('a', 'b', false)");
    refused(Postgres, "SELECT u&'\\0041'");
    refused(Postgres, "SELECT $$ unterminated");
    refused(Postgres, "SELECT $a$ unterminated $b$");
    // SQL Server: no `;` needed between statements.
    refused(Mssql, "SELECT 1 DELETE FROM t");
    refused(Mssql, "SELECT 1DELETE FROM t");
    refused(Mssql, "SELECT 1 WAITFOR DELAY '00:01'");
    refused(Mssql, "SELECT 1 DBCC FREEPROCCACHE");
    refused(Mssql, "SELECT 1 BACKUP DATABASE x TO DISK = 'y'");
    refused(Mssql, "SELECT 1 DISABLE TRIGGER tr ON t");
    refused(Mssql, "SELECT 1 KILL 52");
    refused(Mssql, "SELECT * FROM t WITH (UPDLOCK)");
    refused(Mssql, "SELECT * FROM t WITH (TABLOCKX, HOLDLOCK)");
    refused(Mssql, "SELECT * FROM OPENQUERY(srv, 'UPDATE x SET a = 1')");
    refused(
        Mssql,
        "SELECT * FROM OPENROWSET('SQLNCLI', 'x', 'DELETE FROM t')",
    );
    refused(Mssql, "SELECT 1 RECEIVE TOP (1) * FROM q");
    refused(Mssql, "SELECT 1 END CONVERSATION @h");
    refused(Mssql, "SELECT [x] DELETE FROM t --]");
    refused(Mssql, "SELECT \"x\" DELETE FROM t");
    refused(Mssql, "SELECT [unterminated");
    refused(Mssql, "SHOW x DELETE FROM t");
    refused(Mssql, "SET STATISTICS XML ON DELETE FROM t");
    // A SHOW on SQL Server is no exemption.
    refused(Mssql, "SHOW CREATE TABLE t");
}

#[test]
fn deny_words_in_strings_comments_and_names_do_not_matter() {
    for d in SERVERS {
        ok(d, "SELECT 'INSERT', 'UPDATE', 'DELETE', 'SET' FROM t");
        ok(
            d,
            "SELECT delete_rule, updated_at, inserted, settings FROM t",
        );
        ok(d, "SELECT 1 -- DELETE\n");
        ok(d, "SELECT 1 /* UPDATE t SET a = 1 */");
        ok(d, "SELECT REPLACE(name, 'a', 'b'), comment, owner FROM t");
    }
}

#[test]
fn sqlite_authorizer() {
    use SqliteAction::*;
    for ro in [false, true] {
        assert!(!sqlite_authorize(Attach, Some(b"x.db"), None, ro));
        assert!(!sqlite_authorize(Detach, Some(b"x"), None, ro));
        assert!(!sqlite_authorize(
            CreateVtable,
            Some(b"t"),
            Some(b"fts5"),
            ro
        ));
        assert!(!sqlite_authorize(DropVtable, Some(b"t"), Some(b"fts5"), ro));
        assert!(sqlite_authorize(Other, None, None, ro));
        assert!(sqlite_authorize(Function, None, Some(b"lower"), ro));
        assert!(sqlite_authorize(Function, None, None, ro));
        assert!(!sqlite_authorize(
            Function,
            None,
            Some(b"load_extension"),
            ro
        ));
        assert!(!sqlite_authorize(
            Function,
            None,
            Some(b"LOAD_EXTENSION"),
            ro
        ));
        assert!(!sqlite_authorize(Function, None, Some(b"readfile"), ro));
        assert!(!sqlite_authorize(Function, None, Some(b"WriteFile"), ro));
        for p in [
            "table_info",
            "TABLE_XINFO",
            "index_list",
            "index_info",
            "index_xinfo",
            "foreign_key_list",
            "integrity_check",
            "quick_check",
            "foreign_key_check",
            "database_list",
            "schema_version",
            "table_list",
        ] {
            assert!(
                sqlite_authorize(Pragma, Some(p.as_bytes()), None, ro),
                "{}",
                p
            );
        }
        assert!(!sqlite_authorize(
            Pragma,
            Some(b"schema_version"),
            Some(b"5"),
            ro
        ));
        assert!(!sqlite_authorize(
            Pragma,
            Some(b"query_only"),
            Some(b"OFF"),
            ro
        ));
        assert!(!sqlite_authorize(
            Pragma,
            Some(b"writable_schema"),
            Some(b"1"),
            ro
        ));
        assert!(!sqlite_authorize(Pragma, Some(b"journal_mode"), None, ro));
        assert!(!sqlite_authorize(Pragma, None, None, ro));
    }
    assert!(sqlite_authorize(
        Pragma,
        Some(b"foreign_keys"),
        Some(b"ON"),
        false
    ));
    assert!(!sqlite_authorize(
        Pragma,
        Some(b"foreign_keys"),
        Some(b"OFF"),
        true
    ));
}

/// Deterministic fuzz: random mixes of tricky fragments never get a statement with a write keyword outside
/// literals accepted, and never panic.
#[test]
fn fuzz_never_accepts_hidden_writes() {
    let frags = [
        "SELECT ",
        "1",
        " ",
        "'",
        "\"",
        "`",
        "\\",
        "#",
        "--",
        "-",
        "/*",
        "*/",
        "/*!",
        "$$",
        "$a$",
        "E",
        "U&",
        ";",
        "\n",
        "[",
        "]",
        "(",
        ")",
        "DELETE FROM t",
        "x",
        ",",
        ".",
        "@",
        "N",
        "\u{e9}",
        "\u{1F600}",
    ];
    let mut seed: u64 = 0x5eed_1234_abcd_ef01;
    let mut next = || {
        seed ^= seed << 13;
        seed ^= seed >> 7;
        seed ^= seed << 17;
        seed
    };
    for _ in 0..20_000 {
        let n = (next() % 12) as usize + 1;
        let mut sql = String::from("SELECT ");
        for _ in 0..n {
            sql.push_str(frags[(next() % frags.len() as u64) as usize]);
        }
        for d in ALL {
            if read_only_statement(d, &sql) {
                // Accepted: then no lexing mode may see DELETE outside a literal / comment, which the
                // DELETE fragment always is when accepted. Re-check with every mode explicitly.
                for l in modes(d) {
                    let toks = lex(&sql, &l).expect("accepted text lexes");
                    assert!(
                        !toks
                            .iter()
                            .any(|t| t.kind == Kind::Word && t.text == "DELETE"),
                        "{:?} accepted a visible DELETE: {:?}",
                        d,
                        sql
                    );
                }
            }
        }
    }
}

#[test]
fn brackets_escape_only_on_sql_server() {
    // SQL Server: `]]` is an escaped `]`, the `;` stays inside the name.
    ok(GuardDialect::Mssql, "SELECT [a]];b] FROM t");
    // SQLite: the name ends at the first `]`, so the `;` separates statements.
    refused(GuardDialect::Sqlite, "SELECT [a]];b] FROM t");
}
