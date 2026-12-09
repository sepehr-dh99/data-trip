use super::*;

fn json(text: &str) -> Value {
    serde_json::from_str::<Value>(text).unwrap()
}

fn schema(text: &str) -> AvroSchema {
    AvroSchema::parse(text, &[]).unwrap()
}

fn enc(s: &AvroSchema, v: &str) -> Vec<u8> {
    s.encode(&json(v)).unwrap()
}

const PAYMENT: &str = r#"{
  "type": "record",
  "name": "PaymentConfirmed",
  "namespace": "pay.events",
  "doc": "Emitted once a payment is captured.",
  "fields": [
    { "name": "payment_id", "type": "string" },
    { "name": "order_id", "type": "string" },
    { "name": "amount",
      "type": { "type": "bytes", "logicalType": "decimal", "precision": 12, "scale": 2 } },
    { "name": "currency",
      "type": { "type": "enum", "name": "Currency", "symbols": ["EUR", "USD", "GBP"] } },
    { "name": "method", "type": "string" },
    { "name": "confirmed_at",
      "type": { "type": "long", "logicalType": "timestamp-millis" } },
    { "name": "risk_score", "type": ["null", "double"], "default": null }
  ]
}"#;

#[test]
fn primitives_follow_the_spec_encodings() {
    assert_eq!(enc(&schema(r#""long""#), "64"), vec![0x80, 0x01]);
    assert_eq!(enc(&schema(r#""int""#), "-64"), vec![0x7f]);
    assert_eq!(
        enc(&schema(r#""string""#), r#""foo""#),
        vec![0x06, 0x66, 0x6f, 0x6f]
    );
    assert_eq!(enc(&schema(r#""boolean""#), "true"), vec![1]);
    assert_eq!(enc(&schema(r#""null""#), "null"), Vec::<u8>::new());
    assert_eq!(
        enc(&schema(r#""float""#), "1.5"),
        1.5f32.to_bits().to_le_bytes().to_vec()
    );
    assert_eq!(
        enc(&schema(r#""double""#), "-2.25"),
        (-2.25f64).to_bits().to_le_bytes().to_vec()
    );
    assert_eq!(enc(&schema(r#""bytes""#), r#""AQI=""#), vec![0x04, 1, 2]);
    // Spec: array of longs [3, 27] → 04 06 36 00
    assert_eq!(
        enc(&schema(r#"{"type":"array","items":"long"}"#), "[3,27]"),
        vec![0x04, 0x06, 0x36, 0x00]
    );
    assert_eq!(
        enc(&schema(r#"{"type":"array","items":"long"}"#), "[]"),
        vec![0x00]
    );
    // Spec: union ["null","string"]: null → 00, "a" → 02 02 61
    let u = schema(r#"["null","string"]"#);
    assert_eq!(enc(&u, "null"), vec![0x00]);
    assert_eq!(enc(&u, r#""a""#), vec![0x02, 0x02, 0x61]);
    assert_eq!(u.decode(&[0x02, 0x02, 0x61]).unwrap(), json(r#""a""#));
    let m = schema(r#"{"type":"map","values":"int"}"#);
    assert_eq!(enc(&m, r#"{"a":1}"#), vec![0x02, 0x02, b'a', 0x02, 0x00]);
    assert_eq!(
        m.decode(&[0x02, 0x02, b'a', 0x02, 0x00]).unwrap(),
        json(r#"{"a":1}"#)
    );
}

#[test]
fn negative_block_counts_carry_a_byte_size() {
    let s = schema(r#"{"type":"array","items":"long"}"#);
    // Two blocks: (-2 items, 2 bytes) [3, 27], then 1 item [5], then end.
    let bytes = [0x03, 0x04, 0x06, 0x36, 0x02, 0x0a, 0x00];
    assert_eq!(s.decode(&bytes).unwrap(), json("[3,27,5]"));
    let m = schema(r#"{"type":"map","values":"string"}"#);
    let bytes = [0x01, 0x08, 0x02, b'k', 0x02, b'v', 0x00];
    assert_eq!(m.decode(&bytes).unwrap(), json(r#"{"k":"v"}"#));
    // A block size larger than what is left is refused.
    assert!(s.decode(&[0x03, 0x7e, 0x06, 0x36, 0x00]).is_err());
    assert!(s.decode(&[0x01]).is_err(), "count with no size");
}

#[test]
fn board_payment_message_round_trips() {
    let s = schema(PAYMENT);
    assert_eq!(s.root_name(), "pay.events.PaymentConfirmed");
    let v = json(
        r#"{"payment_id":"pay_92a0","order_id":"ord_88240","amount":"54.10","currency":"EUR",
            "method":"card","confirmed_at":"2026-12-08T14:20:00Z","risk_score":null}"#,
    );
    let bytes = s.encode(&v).unwrap();
    let back = s.decode(&bytes).unwrap();
    assert_eq!(back["payment_id"], json(r#""pay_92a0""#));
    assert_eq!(back["amount"], json(r#""54.10""#));
    assert_eq!(back["currency"], json(r#""EUR""#));
    assert_eq!(back["confirmed_at"], json(r#""2026-12-08T14:20:00.000Z""#));
    assert_eq!(back["risk_score"], Value::Null);
    // Natural input also takes numbers for decimals and epoch millis for timestamps.
    let v2 = json(
        r#"{"payment_id":"pay_92a0","order_id":"ord_88240","amount":54.1,"currency":"EUR",
            "method":"card","confirmed_at":1796738400000,"risk_score":0.12}"#,
    );
    let back2 = s.decode(&s.encode(&v2).unwrap()).unwrap();
    assert_eq!(back2["amount"], json(r#""54.10""#));
    assert_eq!(back2["confirmed_at"], json(r#""2026-12-08T14:00:00.000Z""#));
    assert_eq!(back2["risk_score"], json("0.12"));
    // A missing field with a default takes the default.
    let mut v3 = v.as_object().unwrap().clone();
    v3.remove("risk_score");
    assert_eq!(s.encode(&Value::Object(v3)).unwrap(), bytes);
    let notes = s.encoding_notes(&v);
    assert!(
        notes.contains(&"“amount” is encoded as decimal(12,2)".to_string()),
        "{:?}",
        notes
    );
    assert!(notes.contains(&"“confirmed_at” is encoded as timestamp-millis".to_string()));
    assert!(notes.contains(&"null picks the null branch of risk_score".to_string()));
}

#[test]
fn board_validation_errors_carry_pointers() {
    let s = schema(PAYMENT);
    let v = json(
        r#"{"payment_id":"pay_92a0","amount":"54.105","currency":"EURO","method":"card",
            "confirmed_at":"2026-12-08T14:20:00Z","risk_score":null}"#,
    );
    let issues = s.encode(&v).unwrap_err();
    let find = |p: &str| {
        issues
            .iter()
            .find(|i| i.pointer == p)
            .map(|i| i.message.clone())
    };
    assert_eq!(
        find("").unwrap(),
        "order_id is required (string, no default)"
    );
    assert_eq!(
        find("/amount").unwrap(),
        "amount: decimal(12,2) allows 2 decimal places — got 3"
    );
    assert_eq!(
        find("/currency").unwrap(),
        "currency: \"EURO\" is not one of EUR, USD, GBP"
    );
    assert_eq!(issues.len(), 3, "{:?}", issues);

    let wrong = s
        .encode(&json(r#"{"payment_id":1,"order_id":"o","amount":"1","currency":"EUR","method":"m","confirmed_at":"soon","extra":1}"#))
        .unwrap_err();
    assert!(wrong.iter().any(|i| i.pointer == "/payment_id"
        && i.message == "payment_id: expected a string, got a number"));
    assert!(wrong
        .iter()
        .any(|i| i.pointer == "/confirmed_at" && i.message.contains("timestamp-millis")));
    assert!(wrong
        .iter()
        .any(|i| i.pointer == "/extra" && i.message == "extra is not a field of PaymentConfirmed"));
    let root = s.encode(&json("[1]")).unwrap_err();
    assert_eq!(root[0].pointer, "");
    assert!(root[0].message.contains("PaymentConfirmed"));
    let risky = s
        .encode(&json(r#"{"payment_id":"p","order_id":"o","amount":"1","currency":"EUR","method":"m","confirmed_at":0,"risk_score":"high"}"#))
        .unwrap_err();
    assert_eq!(risky[0].pointer, "/risk_score");
    assert_eq!(
        risky[0].message,
        "risk_score: expected a number, got a string"
    );
}

#[test]
fn template_fills_every_field() {
    let s = schema(PAYMENT);
    let now = 1_796_738_531_198; // 2026-12-08T14:02:11.198Z
    let t = s.template(now);
    assert_eq!(t["payment_id"], json(r#""""#));
    assert_eq!(t["amount"], json(r#""0.00""#));
    assert_eq!(t["currency"], json(r#""EUR""#));
    assert_eq!(t["confirmed_at"], json(r#""2026-12-08T14:02:11Z""#));
    assert_eq!(t["risk_score"], Value::Null);
    assert!(s.encode(&t).is_ok(), "the template itself is valid");
}

#[test]
fn named_types_namespaces_and_references() {
    let money = r#"{"type":"record","name":"Money","namespace":"pay.common","fields":[
        {"name":"amount","type":{"type":"bytes","logicalType":"decimal","precision":10,"scale":2}},
        {"name":"currency","type":{"type":"enum","name":"Currency","symbols":["EUR","USD"]}}]}"#;
    let main = r#"{"type":"record","name":"Refund","namespace":"pay.events","fields":[
        {"name":"total","type":"pay.common.Money"},
        {"name":"fee","type":["null","pay.common.Money"]},
        {"name":"inner","type":{"type":"record","name":"Inner","fields":[{"name":"x","type":"int"}]}},
        {"name":"again","type":"Inner"},
        {"name":"cur","type":"pay.common.Currency"}]}"#;
    let s = AvroSchema::parse(main, &[money.to_string()]).unwrap();
    assert!(s.named.iter().any(|n| n.fullname == "pay.events.Inner"));
    let v = json(
        r#"{"total":{"amount":"1.50","currency":"USD"},"fee":{"amount":"0.10","currency":"EUR"},"inner":{"x":1},"again":{"x":-2},"cur":"EUR"}"#,
    );
    assert_eq!(s.decode(&s.encode(&v).unwrap()).unwrap(), v);
    // Without the reference the type is unknown.
    let err = AvroSchema::parse(main, &[]).unwrap_err();
    assert!(err.contains("unknown type \"pay.common.Money\""), "{}", err);
    // A short reference resolves in the enclosing namespace only.
    assert!(AvroSchema::parse(
        r#"{"type":"record","name":"A","namespace":"x","fields":[{"name":"b","type":"Money"}]}"#,
        &[money.to_string()]
    )
    .is_err());
}

#[test]
fn recursive_records_decode_and_encode() {
    let s = schema(
        r#"{"type":"record","name":"Node","fields":[{"name":"v","type":"int"},{"name":"next","type":["null","Node"]}]}"#,
    );
    let v = json(r#"{"v":1,"next":{"v":2,"next":{"v":3,"next":null}}}"#);
    let b = s.encode(&v).unwrap();
    assert_eq!(b, vec![0x02, 0x02, 0x04, 0x02, 0x06, 0x00]);
    assert_eq!(s.decode(&b).unwrap(), v);
    // Infinite self-nesting in data stops at the depth limit instead of overflowing the stack.
    let mut deep = Vec::new();
    for _ in 0..10_000 {
        deep.extend_from_slice(&[0x02, 0x02]);
    }
    assert!(s.decode(&deep).is_err());
}

#[test]
fn logical_types_decode_to_text() {
    let s = schema(
        r#"{"type":"record","name":"L","fields":[
        {"name":"d","type":{"type":"int","logicalType":"date"}},
        {"name":"tm","type":{"type":"int","logicalType":"time-millis"}},
        {"name":"tu","type":{"type":"long","logicalType":"time-micros"}},
        {"name":"ts","type":{"type":"long","logicalType":"timestamp-micros"}},
        {"name":"lt","type":{"type":"long","logicalType":"local-timestamp-millis"}},
        {"name":"u","type":{"type":"string","logicalType":"uuid"}},
        {"name":"fd","type":{"type":"fixed","name":"F8","size":8,"logicalType":"decimal","precision":18,"scale":4}},
        {"name":"dur","type":{"type":"fixed","name":"Dur","size":12,"logicalType":"duration"}},
        {"name":"fx","type":{"type":"fixed","name":"F2","size":2}},
        {"name":"bad","type":{"type":"bytes","logicalType":"decimal","precision":2,"scale":5}},
        {"name":"f","type":"float"},
        {"name":"n","type":"double"}]}"#,
    );
    let v = json(
        r#"{"d":"2026-12-08","tm":"14:02:11.198","tu":"00:00:01.000002","ts":"2026-12-08T14:02:11.198123Z",
        "lt":"2026-12-08T14:02:11.198","u":"0b7c4f0e-2f8a-4c1e-9a61-3c2b1d0e9f77","fd":"-12.3400",
        "dur":{"months":1,"days":2,"milliseconds":3},"fx":"AQI=","bad":"AQI=","f":0.1,"n":"NaN"}"#,
    );
    let b = s.encode(&v).unwrap();
    assert_eq!(s.decode(&b).unwrap(), v);
    // Numbers are accepted for temporal types too.
    let w = s.encode(&json(r#"{"d":0,"tm":0,"tu":0,"ts":0,"lt":0,"u":"0b7c4f0e-2f8a-4c1e-9a61-3c2b1d0e9f77","fd":1,"dur":{"months":0,"days":0,"milliseconds":0},"fx":"AAA=","bad":"","f":1,"n":"-Infinity"}"#)).unwrap();
    let back = s.decode(&w).unwrap();
    assert_eq!(back["d"], json(r#""1970-01-01""#));
    assert_eq!(back["fd"], json(r#""1.0000""#));
    assert_eq!(back["n"], json(r#""-Infinity""#));
    let bad = s.encode(&json(r#"{"d":"2026-02-30","tm":0,"tu":0,"ts":0,"lt":"2026-12-08T14:02:11+01:00","u":"nope","fd":"1","dur":{"months":-1},"fx":"AAAA","bad":"","f":"x","n":0}"#)).unwrap_err();
    let ptrs: Vec<&str> = bad.iter().map(|i| i.pointer.as_str()).collect();
    for p in ["/d", "/lt", "/u", "/dur", "/fx", "/f"] {
        assert!(ptrs.contains(&p), "{} missing in {:?}", p, bad);
    }
}

#[test]
fn union_wrappers_and_ambiguity() {
    let s = schema(
        r#"["null","string",{"type":"record","name":"R","fields":[{"name":"a","type":"int"}]}]"#,
    );
    assert_eq!(s.encode(&json(r#"{"a":1}"#)).unwrap(), vec![0x04, 0x02]);
    // Avro JSON-encoding wrappers are understood.
    assert_eq!(
        s.encode(&json(r#"{"string":"x"}"#)).unwrap(),
        vec![0x02, 0x02, b'x']
    );
    assert_eq!(
        s.encode(&json(r#"{"R":{"a":1}}"#)).unwrap(),
        vec![0x04, 0x02]
    );
    let e = s.encode(&json("5")).unwrap_err();
    assert_eq!(
        e[0].message,
        "expected null or string or R record, got a number"
    );
    // Out-of-range union index on decode.
    assert!(s.decode(&[0x06]).is_err());
}

#[test]
fn schema_errors_are_reported() {
    for bad in [
        r#""nope""#,
        r#"{"type":"record","name":"A"}"#,
        r#"{"type":"record","name":"A","fields":[{"name":"x","type":"int"},{"name":"x","type":"int"}]}"#,
        r#"{"type":"enum","name":"E","symbols":["A","A"]}"#,
        r#"{"type":"enum","name":"E","symbols":["1A"]}"#,
        r#"["int","int"]"#,
        r#"["null",["int"]]"#,
        r#"[]"#,
        r#"{"type":"fixed","name":"F"}"#,
        r#"{"type":"array"}"#,
        r#"{"type":"map"}"#,
        r#"[{"type":"record","name":"A","fields":[]},{"type":"record","name":"A","fields":[]}]"#,
        r#"{"type":"record","name":"a-b","fields":[]}"#,
        r#"42"#,
        r#"not json"#,
    ] {
        assert!(AvroSchema::parse(bad, &[]).is_err(), "{}", bad);
    }
    // Invalid logical types are ignored (the underlying type stays).
    let s = schema(r#"{"type":"bytes","logicalType":"decimal","precision":0}"#);
    assert_eq!(s.root, Schema::Bytes(None));
    let s = schema(r#"{"type":"fixed","name":"F","size":1,"logicalType":"decimal","precision":5}"#);
    assert!(matches!(
        &s.named[0].kind,
        NamedKind::Fixed { logical: None, .. }
    ));
    let s = schema(r#"{"type":"string","logicalType":"made-up"}"#);
    assert_eq!(s.root, Schema::String(None));
    assert_eq!(schema(r#"{"type":"int"}"#).root, Schema::Int(None));
}

#[test]
fn decoding_refuses_malformed_bodies() {
    let s = schema(PAYMENT);
    let good = s
        .encode(&json(r#"{"payment_id":"p","order_id":"o","amount":"1.00","currency":"GBP","method":"m","confirmed_at":0}"#))
        .unwrap();
    assert!(s.decode(&good).is_ok());
    // Every truncation fails cleanly.
    for n in 0..good.len() {
        assert!(s.decode(&good[..n]).is_err(), "prefix {}", n);
    }
    let mut extra = good.clone();
    extra.push(0);
    let e = s.decode(&extra).unwrap_err();
    assert!(e.message.contains("unused bytes"));
    assert!(schema(r#""boolean""#).decode(&[2]).is_err());
    assert!(schema(r#""string""#).decode(&[0x02, 0xff]).is_err());
    assert!(schema(r#""string""#).decode(&[0x01]).is_err());
    assert!(schema(r#""int""#)
        .decode(&[0xff, 0xff, 0xff, 0xff, 0x7f])
        .is_err());
    assert!(schema(r#"{"type":"enum","name":"E","symbols":["A"]}"#)
        .decode(&[0x02])
        .is_err());
    // A billion nulls claimed by a few bytes stop at the item budget.
    let nulls = schema(r#"{"type":"array","items":"null"}"#);
    let mut claim = Vec::new();
    sr_wire::write_zigzag(&mut claim, 1_000_000_000);
    claim.push(0);
    assert!(nulls.decode(&claim).is_err());
    let mut ok = Vec::new();
    sr_wire::write_zigzag(&mut ok, 1000);
    ok.push(0);
    assert_eq!(nulls.decode(&ok).unwrap().as_array().unwrap().len(), 1000);
}

// -------------------------------------------------------------------------------------------------------
// Property tests: decode(encode(x)) == x for random values; random / mutated bytes never panic.
// -------------------------------------------------------------------------------------------------------

struct Rng(u64);

impl Rng {
    fn next(&mut self) -> u64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        self.0
    }
    fn below(&mut self, n: u64) -> u64 {
        self.next() % n.max(1)
    }
    fn i64(&mut self) -> i64 {
        match self.below(4) {
            0 => self.below(200) as i64 - 100,
            1 => self.next() as i64,
            2 => [i64::MIN, i64::MAX, 0, -1][self.below(4) as usize],
            _ => (self.next() >> self.below(64)) as i64,
        }
    }
    fn text(&mut self) -> String {
        let pool = [
            "",
            "a",
            "héllo",
            "日本",
            "\u{1F600}",
            "quote\"back\\slash",
            "new\nline",
            "x y",
        ];
        let mut s = String::new();
        for _ in 0..self.below(4) {
            s.push_str(pool[self.below(pool.len() as u64) as usize]);
        }
        s
    }
    fn bytes(&mut self) -> Vec<u8> {
        (0..self.below(12)).map(|_| self.next() as u8).collect()
    }
}

fn gen(s: &AvroSchema, sc: &Schema, rng: &mut Rng, depth: usize) -> Value {
    match sc {
        Schema::Null => Value::Null,
        Schema::Boolean => Value::Bool(rng.below(2) == 1),
        Schema::Int(Some(Logical::Date)) => {
            Value::String(sr_wire::format_date(rng.below(80_000) as i64 - 30_000).unwrap())
        }
        Schema::Int(Some(Logical::TimeMillis)) => Value::String(
            sr_wire::format_time(rng.below(86_400_000) as i64, TimeUnit::Millis).unwrap(),
        ),
        Schema::Int(_) => Value::from(rng.i64() as i32 as i64),
        Schema::Long(Some(Logical::Timestamp(u))) => {
            let v =
                (rng.below(4_000_000_000_000) as i64 - 1_000_000_000_000) * (u.per_second() / 1000);
            Value::String(sr_wire::format_timestamp(v, *u, true).unwrap())
        }
        Schema::Long(Some(Logical::LocalTimestamp(u))) => {
            Value::String(sr_wire::format_timestamp(rng.below(1 << 40) as i64, *u, false).unwrap())
        }
        Schema::Long(Some(Logical::TimeMicros)) => Value::String(
            sr_wire::format_time(rng.below(86_400_000_000) as i64, TimeUnit::Micros).unwrap(),
        ),
        Schema::Long(_) => Value::from(rng.i64()),
        Schema::Float => Value::Number(
            Number::from_f64(f64::from(
                (rng.below(1 << 20) as i32 - (1 << 19)) as f32 / 8.0,
            ))
            .unwrap(),
        ),
        Schema::Double => {
            Value::Number(Number::from_f64((rng.i64() >> 11) as f64 / 1024.0).unwrap())
        }
        Schema::Bytes(Some(Logical::Decimal { precision, scale })) => {
            let digits = rng.below(u64::from(*precision)) as usize + 1;
            let mut t: String = (0..digits)
                .map(|_| char::from(b'0' + rng.below(10) as u8))
                .collect();
            t = t.trim_start_matches('0').to_string();
            let b = sr_wire::decimal_bytes(if t.is_empty() { "0" } else { &t }, 1000, 0).unwrap();
            let neg = rng.below(2) == 1 && !t.is_empty();
            let b = if neg {
                sr_wire::decimal_bytes(&format!("-{}", t), 1000, 0).unwrap()
            } else {
                b
            };
            Value::String(sr_wire::decimal_text(&b, *scale))
        }
        Schema::Bytes(_) => Value::String(base64_encode(&rng.bytes())),
        Schema::String(Some(Logical::Uuid)) => Value::String(uuid_text(
            &(0..16).map(|_| rng.next() as u8).collect::<Vec<_>>(),
        )),
        Schema::String(_) => Value::String(rng.text()),
        Schema::Array(i) => Value::Array(
            (0..if depth > 3 { 0 } else { rng.below(4) })
                .map(|_| gen(s, i, rng, depth + 1))
                .collect(),
        ),
        Schema::Map(v) => {
            let mut m = Map::new();
            for k in 0..if depth > 3 { 0 } else { rng.below(4) } {
                m.insert(format!("k{}{}", k, rng.text()), gen(s, v, rng, depth + 1));
            }
            Value::Object(m)
        }
        Schema::Union(b) => {
            // Unions in the test schemas are unambiguous: null plus one other branch.
            let pick = if depth > 3 {
                0
            } else {
                rng.below(b.len() as u64) as usize
            };
            gen(s, &b[pick], rng, depth + 1)
        }
        Schema::Named(i) => match &s.named[*i].kind {
            NamedKind::Record { fields } => {
                let mut m = Map::new();
                for f in fields {
                    m.insert(f.name.clone(), gen(s, &f.schema, rng, depth + 1));
                }
                Value::Object(m)
            }
            NamedKind::Enum { symbols, .. } => {
                Value::String(symbols[rng.below(symbols.len() as u64) as usize].clone())
            }
            NamedKind::Fixed {
                size,
                logical: Some(Logical::Decimal { scale, .. }),
            } => {
                let b: Vec<u8> = (0..*size).map(|_| rng.next() as u8).collect();
                let text = sr_wire::decimal_text(&b, *scale);
                // Stay within the declared precision.
                let digits = text.bytes().filter(u8::is_ascii_digit).count();
                if digits > 18 {
                    Value::String(sr_wire::decimal_text(&[1], *scale))
                } else {
                    Value::String(text)
                }
            }
            NamedKind::Fixed { size, .. } => Value::String(base64_encode(
                &(0..*size).map(|_| rng.next() as u8).collect::<Vec<_>>(),
            )),
        },
    }
}

const RANDOM_SCHEMA: &str = r#"{"type":"record","name":"Everything","namespace":"t","fields":[
  {"name":"n","type":"null"},{"name":"b","type":"boolean"},{"name":"i","type":"int"},{"name":"l","type":"long"},
  {"name":"f","type":"float"},{"name":"d","type":"double"},{"name":"by","type":"bytes"},{"name":"s","type":"string"},
  {"name":"dec","type":{"type":"bytes","logicalType":"decimal","precision":20,"scale":3}},
  {"name":"fdec","type":{"type":"fixed","name":"FD","size":8,"logicalType":"decimal","precision":18,"scale":2}},
  {"name":"date","type":{"type":"int","logicalType":"date"}},
  {"name":"tm","type":{"type":"int","logicalType":"time-millis"}},
  {"name":"tu","type":{"type":"long","logicalType":"time-micros"}},
  {"name":"tsm","type":{"type":"long","logicalType":"timestamp-millis"}},
  {"name":"tsu","type":{"type":"long","logicalType":"timestamp-micros"}},
  {"name":"tsn","type":{"type":"long","logicalType":"timestamp-nanos"}},
  {"name":"lts","type":{"type":"long","logicalType":"local-timestamp-micros"}},
  {"name":"uuid","type":{"type":"string","logicalType":"uuid"}},
  {"name":"e","type":{"type":"enum","name":"E","symbols":["A","B","C"]}},
  {"name":"fx","type":{"type":"fixed","name":"F3","size":3}},
  {"name":"arr","type":{"type":"array","items":{"type":"map","values":["null","long"]}}},
  {"name":"opt","type":["null",{"type":"record","name":"Sub","fields":[{"name":"x","type":"string"},{"name":"tags","type":{"type":"array","items":"E"}}]}]},
  {"name":"subs","type":{"type":"map","values":"Sub"}},
  {"name":"node","type":["null",{"type":"record","name":"Node","fields":[{"name":"v","type":"int"},{"name":"next","type":["null","Node"]}]}]}
]}"#;

#[test]
fn random_values_round_trip() {
    let s = schema(RANDOM_SCHEMA);
    let mut rng = Rng(0x9e37_79b9_7f4a_7c15);
    for case in 0..2000 {
        let v = gen(&s, &s.root, &mut rng, 0);
        let bytes = match s.encode(&v) {
            Ok(b) => b,
            Err(e) => panic!("case {}: {:?}\n{}", case, e, v),
        };
        let back = s
            .decode(&bytes)
            .unwrap_or_else(|e| panic!("case {}: {}", case, e));
        assert_eq!(back, v, "case {}", case);
    }
}

#[test]
fn random_and_mutated_bytes_never_panic() {
    let schemas = [
        schema(RANDOM_SCHEMA),
        schema(PAYMENT),
        schema(r#"{"type":"array","items":{"type":"map","values":"bytes"}}"#),
    ];
    let mut rng = Rng(0x1234_5678_9abc_def1);
    for s in &schemas {
        for _ in 0..3000 {
            let len = rng.below(64) as usize;
            let bytes: Vec<u8> = (0..len).map(|_| rng.next() as u8).collect();
            let _ = s.decode(&bytes);
        }
        let good = s.encode(&gen(s, &s.root, &mut rng, 0)).unwrap();
        for _ in 0..3000 {
            let mut b = good.clone();
            for _ in 0..=rng.below(3) {
                if b.is_empty() {
                    break;
                }
                let i = rng.below(b.len() as u64) as usize;
                b[i] = rng.next() as u8;
            }
            if rng.below(4) == 0 {
                b.truncate(rng.below(b.len() as u64 + 1) as usize);
            }
            let _ = s.decode(&b);
        }
    }
}
