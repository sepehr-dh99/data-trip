use super::*;

fn json(text: &str) -> Value {
    serde_json::from_str::<Value>(text).unwrap()
}

const CHECKOUT: &str = r#"{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "title": "CheckoutCreated",
  "type": "object",
  "required": ["checkout_id", "cart_total", "currency"],
  "properties": {
    "checkout_id": { "type": "string", "format": "uuid" },
    "customer_id": { "type": ["string", "null"] },
    "cart_total": { "type": "number", "minimum": 0 },
    "currency": { "enum": ["EUR", "USD", "GBP"] },
    "items": { "type": "integer", "minimum": 1 },
    "channel": { "enum": ["web", "ios", "android"] }
  },
  "additionalProperties": false
}"#;

#[test]
fn board_checkout_schema() {
    let s = JsonSchema::parse(CHECKOUT).unwrap();
    assert_eq!(s.title().unwrap(), "CheckoutCreated");
    let ok = s.validate(&json(
        r#"{"checkout_id":"c1","customer_id":null,"cart_total":12.5,"currency":"EUR","items":2}"#,
    ));
    assert!(ok.issues.is_empty(), "{:?}", ok.issues);
    assert_eq!(ok.notes, vec!["format is not checked here".to_string()]);
    let bad = s.validate(&json(
        r#"{"checkout_id":7,"cart_total":-1,"currency":"EURO","items":1.5,"coupon":"x"}"#,
    ));
    let find = |p: &str| {
        bad.issues
            .iter()
            .find(|i| i.pointer == p)
            .map(|i| i.message.clone())
            .unwrap_or_default()
    };
    assert_eq!(
        find("/checkout_id"),
        "checkout_id: expected string, got integer"
    );
    assert_eq!(find("/cart_total"), "cart_total: must be at least 0");
    assert_eq!(
        find("/currency"),
        "currency: \"EURO\" is not one of \"EUR\", \"USD\", \"GBP\""
    );
    assert_eq!(find("/items"), "items: expected integer, got number");
    assert_eq!(find("/coupon"), "coupon is not an allowed property");
    let missing = s.validate(&json("{}"));
    assert_eq!(missing.issues.len(), 3);
    assert_eq!(
        missing.issues[0].message,
        "checkout_id is required (string)"
    );
    let t = s.template();
    assert_eq!(t["currency"], json(r#""EUR""#));
    assert_eq!(t["items"], json("1"));
    assert_eq!(t["customer_id"], json(r#""""#));
    assert!(s.validate(&t).issues.is_empty());
}

#[test]
fn keywords_of_the_subset() {
    let s = JsonSchema::parse(
        r##"{"$defs":{"pos":{"type":"integer","exclusiveMinimum":0}},
        "type":"object","properties":{
          "a":{"$ref":"#/$defs/pos"},
          "b":{"type":"string","minLength":2,"maxLength":3,"pattern":"^[A-Z]{2}\\d?$"},
          "c":{"type":"array","items":{"type":"boolean"},"minItems":1,"maxItems":2,"uniqueItems":true},
          "d":{"type":"array","prefixItems":[{"type":"string"},{"type":"integer"}],"items":false},
          "e":{"const":{"x":1}},
          "f":{"anyOf":[{"type":"string"},{"type":"integer"}]},
          "g":{"oneOf":[{"type":"integer"},{"minimum":5}]},
          "h":{"not":{"type":"null"}},
          "i":{"allOf":[{"minimum":1},{"maximum":3}],"multipleOf":0.5},
          "j":{"type":"object","minProperties":1,"maxProperties":1,"additionalProperties":{"type":"integer"}},
          "k":{"type":"number","minimum":0,"exclusiveMinimum":true,"maximum":10,"exclusiveMaximum":true},
          "l":{"type":"array","items":[{"type":"string"}],"additionalItems":{"type":"integer"}},
          "m":false,
          "n":{"$ref":"#/definitions/missing"}
        }}"##,
    )
    .unwrap();
    let good = s.validate(&json(r#"{"a":1,"b":"AB7","c":[true],"d":["x",1],"e":{"x":1.0},"f":3,"g":7.5,"h":0,"i":2.5,"j":{"q":1},"k":5,"l":["s",1,2]}"#));
    assert!(good.issues.is_empty(), "{:?}", good.issues);
    let bad = s.validate(&json(r#"{"a":0,"b":"abcd","c":[true,true,false],"d":["x",1,2],"e":{"x":2},"f":1.5,"g":7,"h":null,"i":2.25,"j":{"q":"1","r":2},"k":0,"l":["s","t"],"m":1,"n":1}"#));
    let ptrs: Vec<&str> = bad.issues.iter().map(|i| i.pointer.as_str()).collect();
    for p in [
        "/a", "/b", "/c", "/c/1", "/d/2", "/e", "/f", "/g", "/h", "/i", "/j", "/j/q", "/k", "/l/1",
        "/m",
    ] {
        assert!(ptrs.contains(&p), "{} missing: {:?}", p, bad.issues);
    }
    assert!(bad
        .notes
        .iter()
        .any(|n| n.contains("#/definitions/missing")));
    assert!(JsonSchema::parse("[1]").is_err());
    assert!(JsonSchema::parse("nope").is_err());
    assert!(JsonSchema::parse("true")
        .unwrap()
        .validate(&json("1"))
        .issues
        .is_empty());
    assert_eq!(
        JsonSchema::parse("false")
            .unwrap()
            .validate(&json("1"))
            .issues
            .len(),
        1
    );
    // A self-referencing schema stops at the depth limit with a note.
    let r = JsonSchema::parse(r##"{"$ref":"#"}"##)
        .unwrap()
        .validate(&json("1"));
    assert!(r.notes.iter().any(|n| n.contains("too deeply")));
}

#[test]
fn unsupported_keywords_become_notes() {
    let s = JsonSchema::parse(r#"{"type":"object","patternProperties":{"^x":{}},"if":{},"then":{},"properties":{"p":{"type":"string","pattern":"(?=a)b"}}}"#).unwrap();
    let r = s.validate(&json(r#"{"xy":1,"p":"b"}"#));
    assert!(r.issues.is_empty());
    assert!(r
        .notes
        .contains(&"patternProperties is not checked here".to_string()));
    assert!(r.notes.contains(&"if is not checked here".to_string()));
    assert!(r
        .notes
        .iter()
        .any(|n| n.starts_with("pattern (?=a)b is not checked")));
}

#[test]
fn regex_subset() {
    let m = |p: &str, t: &str| {
        Regex::compile(p)
            .unwrap_or_else(|| panic!("{}", p))
            .find(t)
            .unwrap()
    };
    assert!(m("abc", "xxabcxx"));
    assert!(!m("^abc$", "xabc"));
    assert!(m("^a.c$", "abc"));
    assert!(!m("^a.c$", "a\nc"));
    assert!(m("^[a-z0-9_-]+$", "ab_9-"));
    assert!(!m("^[^0-9]+$", "ab1"));
    assert!(m(r"^\d{3}-\d{2,4}$", "123-4567"));
    assert!(!m(r"^\d{3}-\d{2,4}$", "123-45678"));
    assert!(m(r"^\w+@\w+\.com$", "me@ex.com"));
    assert!(m("^(ab|cd)+$", "abcdab"));
    assert!(!m("^(ab|cd)+$", "abc"));
    assert!(m("^(?:x)?y*$", ""));
    assert!(m(r"^\S\s\S$", "a b"));
    assert!(m(r"^[\d.]+$", "1.5"));
    assert!(m(r"^\$\(\)$", "$()"));
    assert!(m("^a{2}$", "aa"));
    assert!(m("^(a*)*$", "aaa"));
    for unsupported in [
        "(?=a)", "(?<n>a)", r"\1", "a*?", "a++", r"\b", "(", "[a", "a{2,1}", "*a", "^*", "[z-a]",
        r"[\D]", r"\p{L}",
    ] {
        assert!(Regex::compile(unsupported).is_none(), "{}", unsupported);
    }
    // Catastrophic backtracking stops at the budget instead of hanging.
    let re = Regex::compile("^(a|a)*b$").unwrap();
    assert_eq!(re.find(&"a".repeat(40)), None);
}

#[test]
fn random_values_and_schemas_never_panic() {
    let mut x: u64 = 0x5555_aaaa_1234_9876;
    let mut next = || {
        x ^= x << 13;
        x ^= x >> 7;
        x ^= x << 17;
        x
    };
    let s = JsonSchema::parse(CHECKOUT).unwrap();
    let atoms = [
        "1",
        "-2.5",
        "\"EUR\"",
        "null",
        "true",
        "[]",
        "{}",
        "\"\"",
        "[1,\"a\"]",
        "{\"a\":{}}",
    ];
    let keys = [
        "checkout_id",
        "cart_total",
        "currency",
        "items",
        "channel",
        "zz",
    ];
    for _ in 0..2000 {
        let mut o = Map::new();
        for _ in 0..next() % 6 {
            o.insert(
                keys[(next() % 6) as usize].to_string(),
                json(atoms[(next() % 10) as usize]),
            );
        }
        let _ = s.validate(&Value::Object(o));
    }
    let pieces = [
        "a", "(", ")", "|", "*", "+", "?", "[", "]", "^", "$", "\\d", "{2}", "{1,}", ".", "-", "\\",
    ];
    for _ in 0..3000 {
        let p: String = (0..next() % 12)
            .map(|_| pieces[(next() % pieces.len() as u64) as usize])
            .collect();
        if let Some(re) = Regex::compile(&p) {
            let _ = re.find("aa-1b");
        }
    }
}
