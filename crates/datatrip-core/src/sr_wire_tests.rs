use super::*;

#[test]
fn zigzag_round_trips_and_matches_the_spec_table() {
    // Avro spec: 0 → 0, -1 → 1, 1 → 2, -2 → 3, 2 → 4, -64 → 127, 64 → 128 (0x80 0x01)
    let table: [(i64, &[u8]); 7] = [
        (0, &[0x00]),
        (-1, &[0x01]),
        (1, &[0x02]),
        (-2, &[0x03]),
        (2, &[0x04]),
        (-64, &[0x7f]),
        (64, &[0x80, 0x01]),
    ];
    for (v, bytes) in table {
        let mut out = Vec::new();
        write_zigzag(&mut out, v);
        assert_eq!(out, bytes, "{}", v);
        assert_eq!(Reader::new(bytes).zigzag().unwrap(), v);
    }
    for v in [
        i64::MIN,
        i64::MAX,
        i64::MIN + 1,
        123_456_789_012,
        -987_654_321,
    ] {
        let mut out = Vec::new();
        write_zigzag(&mut out, v);
        let mut r = Reader::new(&out);
        assert_eq!(r.zigzag().unwrap(), v);
        assert!(r.at_end());
    }
}

#[test]
fn varints_refuse_truncation_and_overflow() {
    assert!(Reader::new(&[0x80]).varint().is_err());
    assert!(Reader::new(&[]).varint().is_err());
    assert!(Reader::new(&[0xff; 11]).varint().is_err());
    // 10th byte may only carry the top bit.
    assert!(
        Reader::new(&[0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0x02])
            .varint()
            .is_err()
    );
    assert_eq!(
        Reader::new(&[0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0x01])
            .varint()
            .unwrap(),
        u64::MAX
    );
    let mut r = Reader::new(&[1, 2]);
    assert!(r.take(3).is_err());
    assert_eq!(r.take(2).unwrap(), &[1, 2]);
    assert!(r.byte().is_err());
}

#[test]
fn item_budget_is_enforced() {
    let mut r = Reader::new(&[]);
    assert!(r.count_items(MAX_ITEMS as u64).is_ok());
    assert!(r.count_items(1).is_err());
    let mut r = Reader::new(&[]);
    assert!(r.count_items(u64::MAX).is_err());
}

#[test]
fn base64_matches_rfc4648_vectors() {
    let vectors = [
        ("", ""),
        ("f", "Zg=="),
        ("fo", "Zm8="),
        ("foo", "Zm9v"),
        ("foob", "Zm9vYg=="),
        ("fooba", "Zm9vYmE="),
        ("foobar", "Zm9vYmFy"),
    ];
    for (plain, enc) in vectors {
        assert_eq!(base64_encode(plain.as_bytes()), enc);
        assert_eq!(base64_decode(enc).unwrap(), plain.as_bytes());
        assert_eq!(
            base64_decode(enc.trim_end_matches('=')).unwrap(),
            plain.as_bytes()
        );
    }
    assert_eq!(base64_decode("-_8").unwrap(), vec![0xfb, 0xff]);
    assert!(base64_decode("Zg=").is_some());
    assert!(base64_decode("Z").is_none());
    assert!(
        base64_decode("Zh==").is_none(),
        "non-canonical trailing bits"
    );
    assert!(base64_decode("Zm9v!").is_none());
    assert!(base64_decode("Zg===").is_none());
    let all: Vec<u8> = (0..=255).collect();
    assert_eq!(base64_decode(&base64_encode(&all)).unwrap(), all);
}

#[test]
fn dates_and_timestamps_format_and_parse() {
    assert_eq!(format_date(0).unwrap(), "1970-01-01");
    assert_eq!(format_date(-1).unwrap(), "1969-12-31");
    assert_eq!(format_date(20_430).unwrap(), "2025-12-08");
    assert_eq!(parse_date("2026-12-08"), Some(20_795));
    assert_eq!(format_date(20_795).unwrap(), "2026-12-08");
    assert_eq!(parse_date("2024-02-29"), Some(19_782));
    assert_eq!(parse_date("2023-02-29"), None);
    assert_eq!(parse_date("2023-13-01"), None);
    assert_eq!(parse_date("20230101"), None);
    assert!(format_date(10_000_000).is_none());
    for d in [-719_162i64, -1, 0, 1, 11_016, 2_932_896] {
        assert_eq!(parse_date(&format_date(d).unwrap()), Some(d));
    }

    let ms = 1_796_738_531_198i64; // 2026-12-08T14:02:11.198Z
    assert_eq!(
        format_timestamp(ms, TimeUnit::Millis, true).unwrap(),
        "2026-12-08T14:02:11.198Z"
    );
    assert_eq!(
        parse_timestamp("2026-12-08T14:02:11.198Z", TimeUnit::Millis, false),
        Ok(ms)
    );
    assert_eq!(
        parse_timestamp("2026-12-08T15:02:11.198+01:00", TimeUnit::Millis, false),
        Ok(ms)
    );
    assert_eq!(
        parse_timestamp("2026-12-08 09:02:11.198-0500", TimeUnit::Millis, false),
        Ok(ms)
    );
    assert_eq!(
        parse_timestamp("2026-12-08T14:02:11.198", TimeUnit::Millis, false),
        Ok(ms)
    );
    assert_eq!(
        parse_timestamp("2026-12-08T14:02:11.198000Z", TimeUnit::Millis, false),
        Ok(ms)
    );
    assert_eq!(
        parse_timestamp("2026-12-08T14:02:11.1981Z", TimeUnit::Millis, false),
        Err(TimeError::TooPrecise(4))
    );
    assert_eq!(
        parse_timestamp("2026-12-08T14:02Z", TimeUnit::Millis, false),
        Ok(ms - 11_198)
    );
    assert_eq!(
        parse_timestamp("2026-12-08T14:02:11+01:00", TimeUnit::Millis, true),
        Err(TimeError::Zone)
    );
    assert_eq!(
        parse_timestamp("yesterday", TimeUnit::Millis, false),
        Err(TimeError::Format)
    );
    assert_eq!(
        parse_timestamp("2026-12-08T25:00:00Z", TimeUnit::Millis, false),
        Err(TimeError::Format)
    );
    assert_eq!(
        format_timestamp(-1, TimeUnit::Millis, true).unwrap(),
        "1969-12-31T23:59:59.999Z"
    );
    assert_eq!(
        format_timestamp(1, TimeUnit::Micros, false).unwrap(),
        "1970-01-01T00:00:00.000001"
    );
    assert_eq!(
        format_timestamp(5, TimeUnit::Nanos, true).unwrap(),
        "1970-01-01T00:00:00.000000005Z"
    );
    assert_eq!(
        format_time(3_723_004, TimeUnit::Millis).unwrap(),
        "01:02:03.004"
    );
    assert_eq!(parse_time("01:02:03.004", TimeUnit::Millis), Ok(3_723_004));
    assert_eq!(parse_time("01:02", TimeUnit::Micros), Ok(3_720_000_000));
    assert!(format_time(86_400_000, TimeUnit::Millis).is_none());
    assert!(format_time(-1, TimeUnit::Millis).is_none());
    assert!(parse_time("1:02", TimeUnit::Millis).is_err());
    assert!(format_timestamp(i64::MAX, TimeUnit::Millis, true).is_none());
}

#[test]
fn decimals_convert_both_ways() {
    // Avro spec style: unscaled two's complement, big-endian.
    assert_eq!(decimal_text(&[0x00], 2), "0.00");
    assert_eq!(decimal_text(&[], 0), "0");
    assert_eq!(decimal_text(&[0x32, 0xda], 2), "130.18");
    assert_eq!(decimal_text(&[0xff], 2), "-0.01");
    assert_eq!(decimal_text(&[0x80], 0), "-128");
    assert_eq!(decimal_text(&[0x80, 0x00], 1), "-3276.8");
    assert_eq!(
        decimal_text(&[0x7f, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff], 0),
        "2361183241434822606847"
    );

    assert_eq!(decimal_bytes("130.18", 12, 2).unwrap(), vec![0x32, 0xda]);
    assert_eq!(decimal_bytes("-0.01", 12, 2).unwrap(), vec![0xff]);
    assert_eq!(decimal_bytes("-128", 3, 0).unwrap(), vec![0x80]);
    assert_eq!(decimal_bytes("-129", 3, 0).unwrap(), vec![0xff, 0x7f]);
    assert_eq!(decimal_bytes("128", 3, 0).unwrap(), vec![0x00, 0x80]);
    assert_eq!(decimal_bytes("0", 3, 0).unwrap(), vec![0x00]);
    assert_eq!(decimal_bytes("-0.00", 3, 2).unwrap(), vec![0x00]);
    assert_eq!(
        decimal_bytes("54.1", 12, 2).unwrap(),
        decimal_bytes("54.10", 12, 2).unwrap()
    );
    assert_eq!(
        decimal_bytes("54.100", 12, 2).unwrap(),
        decimal_bytes("54.10", 12, 2).unwrap()
    );
    assert_eq!(
        decimal_bytes("1.5e2", 12, 2).unwrap(),
        decimal_bytes("150", 12, 2).unwrap()
    );
    assert_eq!(decimal_bytes("54.105", 12, 2), Err(DecimalError::Scale(3)));
    assert_eq!(
        decimal_bytes("12345678901.5", 12, 2),
        Err(DecimalError::Precision(11))
    );
    assert_eq!(decimal_bytes("abc", 12, 2), Err(DecimalError::Syntax));
    assert_eq!(decimal_bytes("", 12, 2), Err(DecimalError::Syntax));
    assert_eq!(decimal_bytes("1e99999", 12, 2), Err(DecimalError::Syntax));
    for text in [
        "0.00",
        "1.00",
        "-1.00",
        "99999.99",
        "-99999.99",
        "0.01",
        "-327.68",
        "327.67",
        "1234567890.12",
    ] {
        let b = decimal_bytes(text, 12, 2).unwrap();
        assert_eq!(decimal_text(&b, 2), text);
        let fixed = sign_extend(&b, 8).unwrap();
        assert_eq!(decimal_text(&fixed, 2), text);
    }
    assert!(sign_extend(&[1, 2, 3], 2).is_none());
    assert_eq!(fixed_decimal_max_precision(1), 2);
    assert_eq!(fixed_decimal_max_precision(4), 9);
    assert_eq!(fixed_decimal_max_precision(16), 38);
}

#[test]
fn pointers_escape_tokens() {
    assert_eq!(ptr_push("", "a/b~c"), "/a~1b~0c");
    assert_eq!(ptr_index("/items", 3), "/items/3");
    assert_eq!(ptr_leaf("/x/a~1b~0c"), "a/b~c");
    assert_eq!(ptr_leaf(""), "");
}

#[test]
fn framing_is_detected() {
    let confluent = [0u8, 0, 0, 4, 0x13, 0x10, 0x70];
    let f = detect(&confluent, None).unwrap();
    assert_eq!(f.framing, Framing::Confluent);
    assert_eq!(f.id, 1043);
    assert_eq!(f.prefix_len, 5);
    assert_eq!(f.body, &[0x10, 0x70]);

    let apicurio = [0u8, 0, 0, 0, 0, 0, 0, 0x05, 0x2c, 0xaa];
    let f = detect(&apicurio, None).unwrap();
    assert_eq!(f.framing, Framing::Apicurio);
    assert_eq!(f.id, 1324);
    assert_eq!(f.body, &[0xaa]);

    // Not framed: JSON text, too short, zero id.
    assert!(detect(b"{\"a\":1}", None).is_none());
    assert!(detect(&[0, 0, 0, 1], None).is_none());
    assert!(detect(&[0, 0, 0, 0, 0, 0, 0, 0], None).is_none());
    assert!(detect(&[0, 0, 0, 0, 0, 0, 0, 0, 0, 1], None).is_none());
    assert!(detect(&[], None).is_none());

    let hdrs: Vec<(&str, Option<&[u8]>)> = vec![
        ("trace", Some(b"x".as_slice())),
        ("apicurio.value.contentId", Some(&[0, 0, 0, 0, 0, 0, 0, 7])),
        ("apicurio.value.globalId", Some(&[0, 0, 0, 0, 0, 0, 0, 9])),
        ("apicurio.key.globalId", Some(b"12".as_slice())),
    ];
    assert_eq!(
        header_id(hdrs.clone(), false),
        Some(("apicurio.value.globalId".to_string(), 9))
    );
    assert_eq!(
        header_id(hdrs.clone(), true),
        Some(("apicurio.key.globalId".to_string(), 12))
    );
    assert_eq!(
        header_id(
            vec![("apicurio.value.contentId", Some(&[0u8, 0, 0, 3][..]))],
            false
        ),
        Some(("apicurio.value.contentId".to_string(), 3))
    );
    assert_eq!(
        header_id(vec![("apicurio.value.globalId", None)], false),
        None
    );
    let id = header_id(hdrs, false);
    let f = detect(b"raw body", id).unwrap();
    assert_eq!(f.framing, Framing::Header);
    assert_eq!(f.prefix_len, 0);
    assert_eq!(f.body, b"raw body");
    assert_eq!(confluent_prefix(1043).unwrap(), vec![0, 0, 0, 4, 0x13]);
    assert!(confluent_prefix(-1).is_none());
}

#[test]
fn message_indexes_follow_the_confluent_encoding() {
    let mut out = Vec::new();
    write_message_indexes(&mut out, &[0]);
    assert_eq!(out, vec![0]);
    assert_eq!(
        read_message_indexes(&mut Reader::new(&out)).unwrap(),
        vec![0]
    );
    let mut out = Vec::new();
    write_message_indexes(&mut out, &[1, 0, 2]);
    assert_eq!(out, vec![6, 2, 0, 4]);
    assert_eq!(
        read_message_indexes(&mut Reader::new(&out)).unwrap(),
        vec![1, 0, 2]
    );
    assert!(
        read_message_indexes(&mut Reader::new(&[1])).is_err(),
        "negative count"
    );
    assert!(
        read_message_indexes(&mut Reader::new(&[2, 1])).is_err(),
        "negative index"
    );
    assert!(
        read_message_indexes(&mut Reader::new(&[4, 2])).is_err(),
        "truncated"
    );
}
