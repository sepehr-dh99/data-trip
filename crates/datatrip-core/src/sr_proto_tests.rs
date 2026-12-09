use super::*;

fn json(text: &str) -> Value {
    serde_json::from_str::<Value>(text).unwrap()
}

fn proto(text: &str) -> ProtoSchema {
    ProtoSchema::parse(text, &[]).unwrap_or_else(|e| panic!("{}", e))
}

const REFUND: &str = r#"syntax = "proto3";
package pay.events;

import "google/protobuf/timestamp.proto";

message RefundEvent {
  string refund_id = 1;
  string payment_id = 2;
  int64 amount_minor = 3;   // cents
  string currency = 4;
  Reason reason = 5;
  google.protobuf.Timestamp created_at = 6;
  string requested_by = 7;

  enum Reason {
    REASON_UNSPECIFIED = 0;
    CUSTOMER_REQUEST = 1;
    DUPLICATE = 2;
    FRAUD = 3;
    CHARGEBACK = 4;
  }
}
"#;

#[test]
fn spec_encodings() {
    // https://protobuf.dev/programming-guides/encoding/ — Test1.a = 150 → 08 96 01
    let p = proto("syntax = \"proto3\"; message Test1 { int32 a = 1; }");
    assert_eq!(
        p.encode(0, &json(r#"{"a":150}"#)).unwrap(),
        vec![0x08, 0x96, 0x01]
    );
    assert_eq!(
        p.decode(0, &[0x08, 0x96, 0x01]).unwrap(),
        json(r#"{"a":150}"#)
    );
    // Test2.b = "testing" → 12 07 74 65 73 74 69 6e 67
    let p = proto("syntax = \"proto3\"; message Test2 { string b = 2; }");
    assert_eq!(
        p.encode(0, &json(r#"{"b":"testing"}"#)).unwrap(),
        b"\x12\x07testing".to_vec()
    );
    // packed repeated: [3, 270, 86942] → 22 06 03 8e 02 9e a7 05
    let p = proto("syntax = \"proto3\"; message Test5 { repeated int32 f = 4; }");
    let packed = vec![0x22, 0x06, 0x03, 0x8e, 0x02, 0x9e, 0xa7, 0x05];
    assert_eq!(
        p.encode(0, &json(r#"{"f":[3,270,86942]}"#)).unwrap(),
        packed
    );
    assert_eq!(
        p.decode(0, &packed).unwrap(),
        json(r#"{"f":[3,270,86942]}"#)
    );
    // The same values unpacked decode too.
    assert_eq!(
        p.decode(0, &[0x20, 0x03, 0x20, 0x8e, 0x02, 0x20, 0x9e, 0xa7, 0x05])
            .unwrap(),
        json(r#"{"f":[3,270,86942]}"#)
    );
    // Negative int32 is a 10-byte varint.
    let p = proto("syntax = \"proto3\"; message N { int32 a = 1; sint32 b = 2; }");
    let b = p.encode(0, &json(r#"{"a":-1,"b":-1}"#)).unwrap();
    assert_eq!(
        b,
        vec![0x08, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0x01, 0x10, 0x01]
    );
    assert_eq!(p.decode(0, &b).unwrap(), json(r#"{"a":-1,"b":-1}"#));
}

#[test]
fn board_refund_event_round_trips() {
    let p = proto(REFUND);
    assert_eq!(p.package, "pay.events");
    let m = p.default_message().unwrap();
    assert_eq!(p.messages[m].full_name, "pay.events.RefundEvent");
    let v = json(
        r#"{"refundId":"rf_1","paymentId":"pay_9","amountMinor":"5410","currency":"EUR","reason":"DUPLICATE",
            "createdAt":"2026-12-08T14:20:00Z","requestedBy":"ops"}"#,
    );
    let b = p.encode(m, &v).unwrap();
    assert_eq!(p.decode(m, &b).unwrap(), v);
    // Field names are accepted as well as JSON names; numbers for int64 and enums too.
    let w = json(r#"{"refund_id":"rf_1","amount_minor":5410,"reason":2}"#);
    let back = p.decode(m, &p.encode(m, &w).unwrap()).unwrap();
    assert_eq!(back["amountMinor"], json(r#""5410""#));
    assert_eq!(back["reason"], json(r#""DUPLICATE""#));
    // proto3 implicit fields show their defaults; an absent message field is left out.
    assert_eq!(back["currency"], json(r#""""#));
    assert!(back.get("createdAt").is_none());
    // Problems carry pointers.
    let bad = p
        .encode(
            m,
            &json(r#"{"amountMinor":"12.5","reason":"LOST","createdAt":"noon","extra":true}"#),
        )
        .unwrap_err();
    let find = |ptr: &str| {
        bad.iter()
            .find(|i| i.pointer == ptr)
            .map(|i| i.message.clone())
            .unwrap_or_default()
    };
    assert_eq!(
        find("/amountMinor"),
        "amountMinor: expected a whole number, got a string"
    );
    assert_eq!(find("/reason"), "reason: \"LOST\" is not one of REASON_UNSPECIFIED, CUSTOMER_REQUEST, DUPLICATE, FRAUD, CHARGEBACK");
    assert_eq!(
        find("/createdAt"),
        "createdAt: \"noon\" is not an RFC 3339 timestamp"
    );
    assert_eq!(find("/extra"), "extra is not a field of RefundEvent");
    let t = p.template(m, 1_796_738_400_000);
    assert_eq!(t["createdAt"], json(r#""2026-12-08T14:00:00Z""#));
    assert_eq!(t["reason"], json(r#""REASON_UNSPECIFIED""#));
    assert_eq!(t["amountMinor"], json(r#""0""#));
    assert!(p.encode(m, &t).is_ok());
}

#[test]
fn nested_messages_maps_oneofs_and_indexes() {
    let text = r#"
syntax = "proto3";
package shop;
message Order {
  message Line { string sku = 1; uint32 qty = 2; map<string, int64> attrs = 3; }
  enum Status { NEW = 0; PAID = 1; }
  repeated Line lines = 1;
  map<string, Line> by_sku = 2;
  map<int32, string> notes = 3;
  map<bool, bool> flags = 9;
  oneof payment { string card = 4; string iban = 5; }
  optional Status status = 6;
  bytes blob = 7;
  repeated Status history = 8;
}
message Other { Order.Line line = 1; .shop.Order.Status s = 2; }
"#;
    let p = proto(text);
    let order = p.find_message("shop.Order").unwrap();
    let other = p.find_message("Other").unwrap();
    let line = p.find_message("shop.Order.Line").unwrap();
    assert_eq!(p.message_at(&[0]), Some(order));
    assert_eq!(p.message_at(&[1]), Some(other));
    assert_eq!(p.message_at(&[0, 0]), Some(line));
    assert_eq!(p.index_path(line), Some(vec![0, 0]));
    assert_eq!(p.index_path(other), Some(vec![1]));
    assert_eq!(p.message_at(&[5]), None);
    assert_eq!(p.message_at(&[0, 9]), None);
    let v = json(
        r#"{"lines":[{"sku":"a","qty":2,"attrs":{"w":"5"}}],"bySku":{"a":{"sku":"a","qty":1,"attrs":{}}},
            "notes":{"-3":"neg","7":"seven"},"flags":{"true":false},"card":"4111","status":"PAID","blob":"AAEC","history":["NEW","PAID"]}"#,
    );
    let b = p.encode(order, &v).unwrap();
    assert_eq!(p.decode(order, &b).unwrap(), v);
    let both = p
        .encode(order, &json(r#"{"card":"1","iban":"2"}"#))
        .unwrap_err();
    assert!(
        both[0]
            .message
            .starts_with("only one of card, iban may be set"),
        "{:?}",
        both
    );
    let w = json(r#"{"line":{"sku":"x","qty":0,"attrs":{}},"s":"PAID"}"#);
    assert_eq!(p.decode(other, &p.encode(other, &w).unwrap()).unwrap(), w);
    // Last oneof member on the wire wins.
    let mut b = Vec::new();
    for (n, s) in [(4u8, "c"), (5u8, "i")] {
        b.push(n << 3 | 2);
        b.push(1);
        b.extend_from_slice(s.as_bytes());
    }
    let d = p.decode(order, &b).unwrap();
    assert_eq!(d.get("iban"), Some(&json(r#""i""#)));
    assert!(d.get("card").is_none());
    assert!(p.encode(order, &json(r#"{"flags":{"yes":true}}"#)).is_err());
}

#[test]
fn well_known_types_use_their_json_forms() {
    let text = r#"syntax = "proto3";
import "google/protobuf/timestamp.proto";
import "google/protobuf/duration.proto";
import "google/protobuf/wrappers.proto";
import "google/protobuf/struct.proto";
import "google/protobuf/empty.proto";
import "google/protobuf/field_mask.proto";
import "google/protobuf/any.proto";
message W {
  google.protobuf.Timestamp ts = 1;
  google.protobuf.Duration d = 2;
  google.protobuf.Int64Value big = 3;
  google.protobuf.StringValue name = 4;
  google.protobuf.Struct attrs = 5;
  google.protobuf.Value any_json = 6;
  google.protobuf.ListValue list = 7;
  google.protobuf.Empty nothing = 8;
  google.protobuf.FieldMask mask = 9;
  google.protobuf.Any packed = 10;
  google.protobuf.BoolValue flag = 11;
}"#;
    let p = proto(text);
    let v = json(
        r#"{"ts":"2026-12-08T14:02:11.198Z","d":"-1.500s","big":"9007199254740993","name":"x",
            "attrs":{"a":1.5,"b":[true,null,"s"],"c":{"d":null}},"anyJson":"text","list":[2.5,"two"],"nothing":{},
            "mask":"user.displayName,id","packed":{"@type":"type.googleapis.com/x.Y","value":"AQI="},"flag":false}"#,
    );
    let b = p.encode(0, &v).unwrap();
    assert_eq!(p.decode(0, &b).unwrap(), v);
    for (field, bad) in [
        ("ts", "\"yesterday\""),
        ("d", "\"5 minutes\""),
        ("attrs", "[1]"),
        ("list", "{}"),
        ("nothing", "{\"a\":1}"),
        ("mask", "1"),
        ("packed", "1"),
    ] {
        let e = p
            .encode(0, &json(&format!("{{\"{}\":{}}}", field, bad)))
            .unwrap_err();
        assert_eq!(e[0].pointer, format!("/{}", field), "{}", field);
    }
    assert_eq!(
        timestamp_text(0, 5_000).unwrap(),
        "1970-01-01T00:00:00.000005Z"
    );
    assert_eq!(
        timestamp_text(0, 5).unwrap(),
        "1970-01-01T00:00:00.000000005Z"
    );
    assert!(timestamp_text(i64::MAX, 0).is_err());
    assert!(timestamp_text(0, -1).is_err());
    assert_eq!(duration_text(3, 0).unwrap(), "3s");
    assert!(duration_text(1, -1).is_err());
    assert_eq!(parse_duration("0.000000001s"), Some((0, 1)));
    assert_eq!(parse_duration("1.0000000001s"), None);
    assert_eq!(parse_duration("s"), None);
}

#[test]
fn proto2_presence_required_and_defaults() {
    let p = proto(
        r#"syntax = "proto2";
package legacy;
message M {
  required int32 id = 1;
  optional string name = 2 [default = "x"];
  repeated int32 nums = 3;
  repeated int32 packed_nums = 4 [packed = true];
  optional fixed64 f64 = 5;
  optional sfixed32 sf = 6;
  optional double d = 7;
  optional float fl = 8;
  optional uint64 u = 9;
  optional sint64 s64 = 10;
  optional fixed32 f32 = 11;
  optional sfixed64 sf64 = 12;
  optional bool b = 13;
}"#,
    );
    let e = p.encode(0, &json(r#"{"name":"n"}"#)).unwrap_err();
    assert_eq!(e[0].message, "id is required (int32)");
    let b = p.encode(0, &json(r#"{"id":1,"nums":[1,2]}"#)).unwrap();
    // proto2 repeated scalars are unpacked unless [packed = true].
    assert_eq!(b, vec![0x08, 0x01, 0x18, 0x01, 0x18, 0x02]);
    assert_eq!(
        p.decode(0, &b).unwrap(),
        json(r#"{"id":1,"nums":[1,2],"packedNums":[]}"#)
    );
    let all = json(
        r#"{"id":-5,"name":"n","nums":[],"packedNums":[7,8],"f64":"18446744073709551615","sf":-2,"d":"NaN",
            "fl":0.1,"u":"18446744073709551615","s64":"-9223372036854775808","f32":4294967295,"sf64":"-1","b":true}"#,
    );
    let b = p.encode(0, &all).unwrap();
    assert_eq!(p.decode(0, &b).unwrap(), all);
    for (f, v) in [
        ("sf", "2147483648"),
        ("f32", "-1"),
        ("u", "-1"),
        ("id", "1.5"),
        ("b", "1"),
        ("d", "true"),
        ("name", "1"),
    ] {
        assert!(
            p.encode(0, &json(&format!("{{\"id\":1,\"{}\":{}}}", f, v)))
                .is_err(),
            "{}",
            f
        );
    }
}

#[test]
fn imports_from_registry_references() {
    let common = r#"syntax = "proto3"; package pay.common; message Money { int64 units = 1; string currency = 2; }"#;
    let main = r#"syntax = "proto3"; package pay.events; import "pay/common/money.proto";
        message Charge { pay.common.Money amount = 1; }"#;
    let p = ProtoSchema::parse(main, &[("pay/common/money.proto".into(), common.into())]).unwrap();
    let v = json(r#"{"amount":{"units":"12","currency":"EUR"}}"#);
    assert_eq!(p.decode(0, &p.encode(0, &v).unwrap()).unwrap(), v);
    let e = ProtoSchema::parse(main, &[]).unwrap_err();
    assert!(e.contains("unknown type \"pay.common.Money\""), "{}", e);
}

#[test]
fn parser_skips_options_services_and_reports_errors() {
    let p = proto(
        r#"// leading comment
syntax = "proto3";
/* block
   comment */
package a.b;
option java_package = "com.example";
option (my.opt) = { name: "x" nested { y: 1 } };
import public "google/protobuf/empty.proto";
service S { rpc Do (Req) returns (Res) { option (x) = true; } }
message Req {
  option deprecated = true;
  reserved 2, 15, 9 to 11;
  reserved "foo", "bar";
  string q = 1 [deprecated = true, json_name = "query", (custom.thing).x = 5];
  enum E { option allow_alias = true; A = 0; B = 1 [deprecated = true]; C = 1; reserved 7; }
  E e = 3;
  double neg = 4 [default = -1.5];
}
message Res {}
extend Req { string ext = 100; }
"#,
    );
    let req = p.find_message("a.b.Req").unwrap();
    assert_eq!(p.messages[req].fields[0].json_name, "query");
    for bad in [
        "syntax = \"proto4\";",
        "message M { int32 a = 0; }",
        "message M { int32 a = 1; string b = 1; }",
        "message M { Unknown u = 1; }",
        "message M { int32 a = 1 }",
        "message M { optional group G = 1 { } }",
        "message M { map<double, string> m = 1; }",
        "message M { oneof o { map<string, string> m = 1; } }",
        "message M { string s = 1; } message M { }",
        "enum E { }",
        "message M { string s = 1; \"unterminated",
        "/* never closed",
        "message M { int32 a = 0x2000_0000; }",
        "@",
    ] {
        assert!(ProtoSchema::parse(bad, &[]).is_err(), "{}", bad);
    }
}

#[test]
fn decoding_refuses_malformed_bodies_and_skips_unknown_fields() {
    let p = proto(REFUND);
    let m = p.default_message().unwrap();
    // Unknown field 99 (varint), 98 (fixed64), 97 (group with a nested varint), 96 (fixed32) are skipped.
    let mut b = vec![0x0a, 0x01, b'r'];
    b.extend_from_slice(&[0x98, 0x06, 0x05]);
    b.extend_from_slice(&[0x91, 0x06, 1, 2, 3, 4, 5, 6, 7, 8]);
    b.extend_from_slice(&[0x8b, 0x06, 0x08, 0x01, 0x8c, 0x06]);
    b.extend_from_slice(&[0x85, 0x06, 1, 2, 3, 4]);
    assert_eq!(p.decode(m, &b).unwrap()["refundId"], json(r#""r""#));
    assert!(
        p.decode(m, &[0x8b, 0x06, 0x08, 0x01]).is_err(),
        "unterminated group"
    );
    assert!(
        p.decode(m, &[0x8b, 0x06, 0x8c, 0x07]).is_err(),
        "mismatched group end"
    );
    assert!(p.decode(m, &[0x0f]).is_err(), "wire type 7");
    assert!(p.decode(m, &[0x00]).is_err(), "field number 0");
    assert!(
        p.decode(m, &[0x08, 0x01]).is_err(),
        "string field sent as varint"
    );
    assert!(
        p.decode(m, &[0x0a, 0x05, b'a']).is_err(),
        "length past the end"
    );
    assert!(p.decode(m, &[0x0a, 0x01, 0xff]).is_err(), "invalid UTF-8");
    assert!(
        p.decode(m, &[0x32, 0x02, 0x10, 0x80]).is_err(),
        "truncated nested message"
    );
    // Timestamp nanos out of range.
    assert!(p
        .decode(m, &[0x32, 0x06, 0x10, 0xff, 0xff, 0xff, 0xff, 0x0f])
        .is_err());
}

// -------------------------------------------------------------------------------------------------------
// Property tests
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
        match self.below(3) {
            0 => self.below(200) as i64 - 100,
            1 => self.next() as i64,
            _ => [i64::MIN, i64::MAX, 0, -1][self.below(4) as usize],
        }
    }
    fn text(&mut self) -> String {
        let pool = ["", "a", "héllo", "日本", "\u{1F600}", "q\"b\\s", "x y"];
        (0..self.below(3))
            .map(|_| pool[self.below(pool.len() as u64) as usize])
            .collect()
    }
}

const RANDOM: &str = r#"syntax = "proto3";
package r;
import "google/protobuf/timestamp.proto";
message All {
  double d = 1; float f = 2; int64 i64 = 3; uint64 u64 = 4; int32 i32 = 5; fixed64 fx64 = 6; fixed32 fx32 = 7;
  bool b = 8; string s = 9; bytes by = 10; uint32 u32 = 11; sfixed32 sf32 = 12; sfixed64 sf64 = 13;
  sint32 si32 = 14; sint64 si64 = 15; Kind k = 16;
  repeated int64 ri = 17; repeated string rs = 18; repeated Kind rk = 19;
  map<string, Sub> subs = 20; map<uint64, double> um = 21;
  Sub one = 22; repeated Sub many = 23;
  google.protobuf.Timestamp at = 24;
  oneof choice { string c1 = 25; Sub c2 = 26; }
  optional int32 maybe = 27;
  enum Kind { K0 = 0; K1 = 1; K2 = 2; }
}
message Sub { string name = 1; repeated sint32 xs = 2; Sub child = 3; }
"#;

fn gen(p: &ProtoSchema, msg: usize, rng: &mut Rng, depth: usize) -> Value {
    let m = &p.messages[msg];
    if m.full_name == WKT_TIMESTAMP {
        let secs = rng.below(4_000_000_000) as i64;
        let nanos = [
            0,
            1_000_000 * rng.below(1000) as i64,
            1000 * rng.below(1_000_000) as i64,
            rng.below(1_000_000_000) as i64,
        ][rng.below(4) as usize];
        return Value::String(timestamp_text(secs, nanos).unwrap());
    }
    let mut out = Map::new();
    let mut chosen_oneof: Option<usize> = None;
    let oneof_pick = rng.below(3);
    for f in &m.fields {
        if let Some(o) = f.oneof {
            if oneof_pick == 0
                || chosen_oneof == Some(o)
                || (oneof_pick == 1 && f.number != 25)
                || (oneof_pick == 2 && f.number != 26)
            {
                continue;
            }
            chosen_oneof = Some(o);
        }
        if f.label == Label::Optional && f.oneof.is_none() && rng.below(2) == 0 {
            continue;
        }
        let v = if f.label == Label::Repeated {
            if let Some(entry) = p.map_entry_of(f) {
                let e = &p.messages[entry];
                let mut mm = Map::new();
                for _ in 0..if depth > 2 { 0 } else { rng.below(3) } {
                    let k = match e.fields[0].ty {
                        FieldType::Scalar(Scalar::Uint64) => rng.next().to_string(),
                        _ => rng.text(),
                    };
                    let vf = &e.fields[1];
                    mm.insert(k, gen_value(p, vf.ty, rng, depth + 1));
                }
                Value::Object(mm)
            } else {
                Value::Array(
                    (0..if depth > 2 { 0 } else { rng.below(3) })
                        .map(|_| gen_value(p, f.ty, rng, depth + 1))
                        .collect(),
                )
            }
        } else {
            match f.ty {
                FieldType::Message(_) if depth > 2 || rng.below(2) == 0 => continue,
                t => gen_value(p, t, rng, depth + 1),
            }
        };
        out.insert(f.json_name.clone(), v);
    }
    Value::Object(out)
}

fn gen_value(p: &ProtoSchema, t: FieldType, rng: &mut Rng, depth: usize) -> Value {
    match t {
        FieldType::Scalar(s) => match s {
            Scalar::Double => {
                Value::Number(Number::from_f64((rng.i64() >> 12) as f64 / 64.0).unwrap())
            }
            Scalar::Float => Value::Number(
                Number::from_f64(f64::from(
                    (rng.below(1 << 20) as i32 - (1 << 19)) as f32 / 4.0,
                ))
                .unwrap(),
            ),
            Scalar::Int64 | Scalar::Sint64 | Scalar::Sfixed64 => {
                Value::String(rng.i64().to_string())
            }
            Scalar::Uint64 | Scalar::Fixed64 => Value::String(rng.next().to_string()),
            Scalar::Int32 | Scalar::Sint32 | Scalar::Sfixed32 => {
                Value::from(i64::from(rng.i64() as i32))
            }
            Scalar::Uint32 | Scalar::Fixed32 => Value::from(i64::from(rng.next() as u32)),
            Scalar::Bool => Value::Bool(rng.below(2) == 1),
            Scalar::String => Value::String(rng.text()),
            Scalar::Bytes => Value::String(base64_encode(
                &(0..rng.below(6))
                    .map(|_| rng.next() as u8)
                    .collect::<Vec<_>>(),
            )),
        },
        FieldType::Enum(e) => {
            let vals = &p.enums[e].values;
            Value::String(vals[rng.below(vals.len() as u64) as usize].0.clone())
        }
        FieldType::Message(mi) => gen(p, mi, rng, depth),
    }
}

/// What decoding shows for a generated value: proto3 defaults filled in for fields left out.
fn normalized(p: &ProtoSchema, msg: usize, v: &Value) -> Value {
    let m = &p.messages[msg];
    if m.full_name == WKT_TIMESTAMP {
        return v.clone();
    }
    let obj = v.as_object().unwrap();
    let mut out = Map::new();
    for f in &m.fields {
        match obj.get(&f.json_name) {
            Some(x) => {
                let x = match (f.ty, x) {
                    (FieldType::Message(mi), Value::Object(_)) if p.map_entry_of(f).is_none() => {
                        normalized(p, mi, x)
                    }
                    (FieldType::Message(mi), Value::Array(a)) => {
                        Value::Array(a.iter().map(|y| normalized(p, mi, y)).collect())
                    }
                    (FieldType::Message(entry), Value::Object(mm)) => {
                        let vt = p.messages[entry].fields[1].ty;
                        let mut o = Map::new();
                        for (k, y) in mm.iter() {
                            o.insert(
                                k.clone(),
                                match vt {
                                    FieldType::Message(mi) => normalized(p, mi, y),
                                    _ => y.clone(),
                                },
                            );
                        }
                        Value::Object(o)
                    }
                    _ => x.clone(),
                };
                out.insert(f.json_name.clone(), x);
            }
            None if f.label == Label::Implicit
                && f.oneof.is_none()
                && !matches!(f.ty, FieldType::Message(_)) =>
            {
                out.insert(f.json_name.clone(), p.default_of(f.ty));
            }
            None => {}
        }
    }
    Value::Object(out)
}

#[test]
fn random_values_round_trip() {
    let p = proto(RANDOM);
    let all = p.find_message("r.All").unwrap();
    let mut rng = Rng(0xdead_beef_cafe_f00d);
    for case in 0..1500 {
        let v = gen(&p, all, &mut rng, 0);
        let b = p
            .encode(all, &v)
            .unwrap_or_else(|e| panic!("case {}: {:?}\n{}", case, e, v));
        let back = p
            .decode(all, &b)
            .unwrap_or_else(|e| panic!("case {}: {}", case, e));
        assert_eq!(back, normalized(&p, all, &v), "case {}", case);
    }
}

#[test]
fn random_and_mutated_bytes_never_panic() {
    let p = proto(RANDOM);
    let all = p.find_message("r.All").unwrap();
    let mut rng = Rng(0x0123_4567_89ab_cdef);
    for _ in 0..4000 {
        let len = rng.below(80) as usize;
        let bytes: Vec<u8> = (0..len).map(|_| rng.next() as u8).collect();
        let _ = p.decode(all, &bytes);
    }
    for _ in 0..300 {
        let good = p.encode(all, &gen(&p, all, &mut rng, 0)).unwrap();
        for _ in 0..10 {
            let mut b = good.clone();
            if !b.is_empty() {
                let i = rng.below(b.len() as u64) as usize;
                b[i] = rng.next() as u8;
            }
            if rng.below(3) == 0 {
                b.truncate(rng.below(b.len() as u64 + 1) as usize);
            }
            let _ = p.decode(all, &b);
        }
    }
    // Hostile .proto texts never panic either.
    for _ in 0..2000 {
        let pieces = [
            "message", "M", "{", "}", "int32", "a", "=", "1", ";", "map", "<", ">", ",", "oneof",
            "enum", "\"", "/*", "//", "\n", "-", "0x", "repeated", "option", "(", ")", "[", "]",
            ".",
        ];
        let text: String = (0..rng.below(40))
            .map(|_| pieces[rng.below(pieces.len() as u64) as usize])
            .collect::<Vec<_>>()
            .join(" ");
        let _ = ProtoSchema::parse(&text, &[]);
    }
}
