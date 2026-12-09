use super::*;

fn same(a: &str, b: &str) {
    assert_eq!(fingerprint(a), fingerprint(b), "\n  {}\n  {}", a, b);
}

fn differ(a: &str, b: &str) {
    assert_ne!(fingerprint(a), fingerprint(b), "\n  {}\n  {}", a, b);
}

#[test]
fn literals_case_and_whitespace() {
    assert_eq!(
        fingerprint("SELECT p.id, p.amount FROM payments p WHERE p.psp_reference LIKE '%4417%' ORDER BY p.created_at DESC;"),
        "select p.id, p.amount from payments p where p.psp_reference like ? order by p.created_at desc"
    );
    same(
        "select * from t where a = 1 and b = 'x'",
        "SELECT *\n  FROM t -- comment\n WHERE a = 42 /* x /* nested */ y */ AND b = 'it''s';",
    );
    same("SELECT 1.5e+3, .5, 0xFF, 7", "select 2, 3, 4, 5");
    same(
        "SELECT E'a\\'', N'x', X'ff', B'01', U&'d', e'\\\\'",
        "select ?, ?, ?, ?, ?, ?",
    );
    same("SELECT $$body$$, $q$ x $q$", "SELECT 'a', 'b'");
    same("SELECT $1, ?, ?2, :name, @p0", "SELECT 1, 2, 3, 4, 5");
    same("WHERE active = TRUE", "where active = false");
    differ("SELECT a FROM t", "SELECT b FROM t");
    differ("SELECT a FROM \"T\"", "SELECT a FROM \"t\"");
    same("SELECT a FROM \"T\"", "select A from \"T\"");
    same("SELECT `a` FROM [b]", "select `a` from [b]");
    differ("SELECT `a`", "SELECT `A`");
    assert_eq!(fingerprint("-- only a comment"), "");
    assert_eq!(fingerprint(""), "");
    assert_eq!(fingerprint("SELECT 1;;"), "select ?");
    assert_eq!(fingerprint("/* unterminated"), "");
    assert_eq!(fingerprint("SELECT 'unterminated"), "select ?");
}

#[test]
fn signs() {
    same("WHERE a = -1", "WHERE a = 5");
    same("WHERE a IN (-1, +2)", "WHERE a IN (3)");
    same("SELECT f(-1), x - 1, y + 2", "SELECT f(3), x - 4, y + 5");
    assert_eq!(
        fingerprint("SELECT x - 1, (a) - 2, 'a' - 3, \"q\" + 4, 1 - 2"),
        "select x - ?, (a) - ?, ? - ?, \"q\" + ?, ? - ?"
    );
    assert_eq!(fingerprint("SELECT - 1"), "select - ?");
}

#[test]
fn lists() {
    same(
        "SELECT * FROM t WHERE id IN (1, 2, 3)",
        "select * from t where id in (7)",
    );
    differ(
        "SELECT * FROM t WHERE id IN (1, a)",
        "select * from t where id in (1)",
    );
    assert_eq!(
        fingerprint("WHERE x IN (SELECT y FROM z)"),
        "where x in (select y from z)"
    );
    assert_eq!(fingerprint("WHERE x IN ()"), "where x in ()");
    assert_eq!(fingerprint("WHERE x IN (1,"), "where x in (?,");
    assert_eq!(fingerprint("WHERE x IN (1, 2"), "where x in (?, ?");
    same(
        "INSERT INTO t (a, b) VALUES (1, 'x'), (2, 'y'), (3, 'z')",
        "insert into t (a, b) values (9, 'q')",
    );
    assert_eq!(
        fingerprint("INSERT INTO t VALUES (1, 2), (3, now())"),
        "insert into t values (?, ?), (?, now ())"
    );
    assert_eq!(fingerprint("VALUES (1"), "values (?");
    assert_eq!(
        fingerprint("SELECT count(*) FROM t"),
        "select count (*) from t"
    );
}

#[test]
fn operators_and_casts() {
    assert_eq!(
        fingerprint(
            "SELECT a::int, b <= 2, c <> 3, d != 4, e || 'x', f -> 'k', g => 1, h := 2, $ x"
        ),
        "select a::int, b <= ?, c <> ?, d != ?, e || ?, f -> ?, g => ?, h := ?, $ x"
    );
    assert_eq!(
        fingerprint("SELECT x::text, y : z, @@version"),
        "select x::text, y : z, @ ?"
    );
    assert_eq!(fingerprint("SELECT 'a'::date"), "select ?::date");
    assert_eq!(fingerprint("SELECT $1a"), "select ? a");
    assert_eq!(fingerprint("SELECT $_x$ y"), "select ?");
}

#[test]
fn paging_wrapper() {
    same(
        "SELECT * FROM (SELECT a FROM t WHERE b = 1) AS _dt_page LIMIT 501 OFFSET 0",
        "SELECT a FROM t WHERE b = 2;",
    );
    same(
        "SELECT * FROM (SELECT a FROM t) AS _dt_page ORDER BY (SELECT NULL) OFFSET 0 ROWS FETCH NEXT 501 ROWS ONLY",
        "select a from t",
    );
    differ(
        "SELECT * FROM (SELECT a FROM t) AS x LIMIT 5",
        "SELECT a FROM t",
    );
    differ(
        "SELECT COUNT(*) FROM (SELECT a FROM t) AS _dt_count",
        "SELECT a FROM t",
    );
    assert_eq!(
        fingerprint("SELECT * FROM (SELECT 1"),
        "select * from (select ?"
    );
}

#[test]
fn nested_parentheses_inside_folded_groups() {
    same(
        "SELECT * FROM (SELECT COUNT(a) FROM t WHERE b IN (1, 2)) AS _dt_page LIMIT 501 OFFSET 0",
        "SELECT COUNT(a) FROM t WHERE b IN (3)",
    );
    same(
        "INSERT INTO t VALUES (LOWER('a'), 1), (LOWER('b'), 2)",
        "INSERT INTO t VALUES (LOWER('c'), 3)",
    );
    differ(
        "INSERT INTO t VALUES (LOWER('a'), 1), (UPPER('b'), 2)",
        "INSERT INTO t VALUES (LOWER('c'), 3)",
    );
}
