use super::*;
use crate::model::Driver;
use serde_json::json;

#[test]
fn values_per_driver() {
    assert_eq!(sql_value(&json!(null), Driver::Postgres), "NULL");
    assert_eq!(sql_value(&json!(true), Driver::Mssql), "1");
    assert_eq!(sql_value(&json!(false), Driver::Mssql), "0");
    assert_eq!(sql_value(&json!(true), Driver::Mysql), "TRUE");
    assert_eq!(sql_value(&json!(false), Driver::Sqlite), "FALSE");
    assert_eq!(sql_value(&json!(-12), Driver::Postgres), "-12");
    assert_eq!(sql_value(&json!(2.5), Driver::Mysql), "2.5");
    assert_eq!(sql_value(&json!("O'Neil"), Driver::Postgres), "'O''Neil'");
    assert_eq!(sql_value(&json!([1, 2]), Driver::Sqlite), "'[1,2]'");
}

#[test]
fn strings_never_end_early() {
    // MySQL: a trailing backslash must not escape the closing quote.
    assert_eq!(sql_string("a\\", Driver::Mysql), "'a\\\\'");
    assert_eq!(
        sql_string("x\\'); DROP TABLE t; --", Driver::Mysql),
        "'x\\\\''); DROP TABLE t; --'"
    );
    // Other drivers read backslashes literally.
    assert_eq!(sql_string("a\\", Driver::Postgres), "'a\\'");
    assert_eq!(sql_string("a\\", Driver::Sqlite), "'a\\'");
    assert_eq!(sql_string("a\\", Driver::Mssql), "'a\\'");
    // SQL Server: Unicode text keeps its characters.
    assert_eq!(sql_string("\u{65e5}'s", Driver::Mssql), "N'\u{65e5}''s'");
    assert_eq!(sql_string("plain", Driver::Mssql), "'plain'");
}

#[test]
fn insert_lines() {
    let names = vec!["id".to_string(), "na\"me".to_string()];
    let row = vec![json!(1), json!("x")];
    assert_eq!(
        insert_line(&row, &names, true, "public.t", "\n", Driver::Postgres),
        "INSERT INTO public.t (\"id\", \"na\"\"me\") VALUES (1, 'x');\n"
    );
    assert_eq!(
        insert_line(&row, &names, true, "t", "\r\n", Driver::Mysql),
        "INSERT INTO t (`id`, `na\"me`) VALUES (1, 'x');\r\n"
    );
    assert_eq!(
        insert_line(&row, &names, false, "[t]", "\n", Driver::Mssql),
        "INSERT INTO [t] VALUES (1, 'x');\n"
    );
}
