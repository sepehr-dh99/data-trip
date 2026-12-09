use super::*;

fn json(text: &str) -> Value {
    serde_json::from_str::<Value>(text).unwrap()
}

const AVRO: &str = r#"{"type":"record","name":"R","fields":[{"name":"a","type":"string"}]}"#;

#[test]
fn formats_from_schema_types() {
    assert_eq!(Format::from_schema_type(None), Some(Format::Avro));
    assert_eq!(
        Format::from_schema_type(Some("PROTOBUF")),
        Some(Format::Protobuf)
    );
    assert_eq!(Format::from_schema_type(Some("json")), Some(Format::Json));
    assert_eq!(Format::from_schema_type(Some("XML")), None);
    assert_eq!(Format::Json.label(), "JSON Schema");
    assert_eq!(Format::Protobuf.key(), "protobuf");
}

#[test]
fn confluent_avro_end_to_end() {
    let c = Compiled::compile(Format::Avro, AVRO, &[]).unwrap();
    let wire = c.encode_confluent(1043, &json(r#"{"a":"x"}"#)).unwrap();
    assert_eq!(wire, vec![0, 0, 0, 4, 0x13, 0x02, b'x']);
    let f = sr_wire::detect(&wire, None).unwrap();
    assert_eq!(f.id, 1043);
    let d = c.decode(f.framing, f.body).unwrap();
    assert_eq!(d.json, json(r#"{"a":"x"}"#));
    assert!(c.encode_confluent(1, &json("{}")).is_err());
    assert!(c.encode_confluent(-1, &json(r#"{"a":"x"}"#)).is_err());
    assert_eq!(c.root_name(), "R");
    assert_eq!(c.template(0), json(r#"{"a":""}"#));
}

#[test]
fn protobuf_message_indexes_and_apicurio_refs() {
    let text = "syntax = \"proto3\"; package p; message A { string x = 1; } message B { int32 y = 1; message C { bool z = 1; } }";
    let c = Compiled::compile(Format::Protobuf, text, &[]).unwrap();
    let wire = c.encode_confluent(7, &json(r#"{"x":"hi"}"#)).unwrap();
    assert_eq!(wire, vec![0, 0, 0, 0, 7, 0x00, 0x0a, 0x02, b'h', b'i']);
    let f = sr_wire::detect(&wire, None).unwrap();
    let d = c.decode(f.framing, f.body).unwrap();
    assert_eq!(d.json, json(r#"{"x":"hi"}"#));
    assert_eq!(d.message_type.as_deref(), Some("p.A"));
    // Indexes [1, 0] → B.C
    let body = [0x04, 0x02, 0x00, 0x08, 0x01];
    let d = c.decode(Framing::Confluent, &body).unwrap();
    assert_eq!(d.message_type.as_deref(), Some("p.B.C"));
    assert_eq!(d.json, json(r#"{"z":true}"#));
    assert!(
        c.decode(Framing::Confluent, &[0x02, 0x08]).is_err(),
        "index 4 missing"
    );
    // Apicurio: Ref { name: "B" } then the message.
    let body = [0x03, 0x0a, 0x01, b'B', 0x08, 0x05];
    let d = c.decode(Framing::Apicurio, &body).unwrap();
    assert_eq!(d.message_type.as_deref(), Some("p.B"));
    assert_eq!(d.json, json(r#"{"y":5}"#));
    let checked = c.check(&json(r#"{"x":1}"#));
    assert_eq!(checked.issues[0].pointer, "/x");
    assert!(checked.encoded.is_none());
    assert_eq!(c.root_name(), "p.A");
}

#[test]
fn json_schema_bodies() {
    let c = Compiled::compile(
        Format::Json,
        r#"{"title":"T","type":"object","required":["a"]}"#,
        &[],
    )
    .unwrap();
    let wire = c.encode_confluent(9, &json(r#"{"a":1}"#)).unwrap();
    assert_eq!(&wire[5..], br#"{"a":1}"#);
    assert_eq!(
        c.decode(Framing::Confluent, &wire[5..]).unwrap().json,
        json(r#"{"a":1}"#)
    );
    assert!(c.decode(Framing::Confluent, b"{oops").is_err());
    assert!(c.decode(Framing::Confluent, &[0xff]).is_err());
    assert!(c.encode_confluent(9, &json("{}")).is_err());
    assert_eq!(c.root_name(), "T");
}

#[test]
fn registry_replies_parse() {
    let s = parse_schema(&json(r#"{"subject":"orders-value","version":3,"id":12,"schemaType":"PROTOBUF","schema":"syntax = \"proto3\";",
        "references":[{"name":"common.proto","subject":"common","version":1}]}"#))
    .unwrap();
    assert_eq!(s.format, Format::Protobuf);
    assert_eq!(s.id, Some(12));
    assert_eq!(s.references[0].name, "common.proto");
    assert_eq!(
        parse_schema(&json(r#"{"schema":"\"string\""}"#))
            .unwrap()
            .format,
        Format::Avro
    );
    assert!(parse_schema(&json(r#"{"id":1}"#)).is_err());
    assert!(parse_schema(&json(r#"{"schema":"x","schemaType":"XML"}"#)).is_err());
    assert!(parse_schema(&json(r#"{"schema":"x","references":[{"name":"a"}]}"#)).is_err());
    assert_eq!(
        parse_strings(&json(r#"["a","b"]"#)).unwrap(),
        vec!["a", "b"]
    );
    assert!(parse_strings(&json("{}")).is_err());
    assert_eq!(parse_ints(&json("[1,2,3]")).unwrap(), vec![1, 2, 3]);
    assert!(parse_ints(&json("1")).is_err());
    assert_eq!(
        parse_compatibility(&json(r#"{"compatibilityLevel":"FULL"}"#)).as_deref(),
        Some("FULL")
    );
    assert_eq!(
        parse_compatibility(&json(r#"{"compatibility":"NONE"}"#)).as_deref(),
        Some("NONE")
    );
    assert_eq!(parse_compatibility(&json("{}")), None);
    assert_eq!(
        parse_subject_versions(&json(r#"[{"subject":"s","version":7}]"#)),
        vec![("s".to_string(), 7)]
    );
    assert_eq!(
        subject_topic("payment-confirmed-value"),
        Some(("payment-confirmed", "value"))
    );
    assert_eq!(
        subject_topic("payment-confirmed-key"),
        Some(("payment-confirmed", "key"))
    );
    assert_eq!(subject_topic("pay.events.Money"), None);
}

#[test]
fn http_replies_are_classified() {
    assert_eq!(
        classify(200, "application/json", b"[]").unwrap(),
        json("[]")
    );
    let (k, m) = classify(200, "text/html", b"<html></html>").unwrap_err();
    assert_eq!(k, FailKind::NotRegistry);
    assert!(m.contains("HTML page"));
    assert_eq!(
        classify(200, "", b"  <!doctype html>").unwrap_err().0,
        FailKind::NotRegistry
    );
    assert_eq!(
        classify(200, "", b"plain").unwrap_err().0,
        FailKind::NotRegistry
    );
    let (k, m) = classify(
        401,
        "application/json",
        br#"{"error_code":401,"message":"Unauthorized"}"#,
    )
    .unwrap_err();
    assert_eq!(k, FailKind::Auth);
    assert!(m.starts_with("401 Unauthorized"), "{}", m);
    assert_eq!(classify(403, "", b"").unwrap_err().0, FailKind::Auth);
    let (k, m) = classify(
        404,
        "application/json",
        br#"{"error_code":40403,"message":"Schema 2210 not found"}"#,
    )
    .unwrap_err();
    assert_eq!(
        (k, m.as_str()),
        (FailKind::NotFound, "Schema 2210 not found")
    );
    let (k, m) = classify(404, "text/html", b"<h1>Not Found</h1>").unwrap_err();
    assert_eq!(k, FailKind::NotRegistry);
    assert!(m.contains("HTML page (404)"));
    let (k, m) = classify(
        500,
        "application/json",
        br#"{"error_code":50001,"message":"boom"}"#,
    )
    .unwrap_err();
    assert_eq!(k, FailKind::Server);
    assert!(m.contains("50001"));
    assert_eq!(classify(502, "", b"").unwrap_err().0, FailKind::Server);
    assert_eq!(FailKind::NotRegistry.key(), "notRegistry");
}
