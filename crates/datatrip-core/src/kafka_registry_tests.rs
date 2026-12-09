use super::*;
use std::io::{Read, Write};

/// Canned registry: "segments/joined?query" → (status, body). Unknown paths answer a registry 404.
struct Fake {
    routes: HashMap<String, (u16, String)>,
    calls: Mutex<Vec<String>>,
    down: bool,
}

impl Fake {
    fn new(routes: &[(&str, u16, &str)]) -> Arc<Fake> {
        Arc::new(Fake {
            routes: routes
                .iter()
                .map(|(p, s, b)| (p.to_string(), (*s, b.to_string())))
                .collect(),
            calls: Mutex::new(Vec::new()),
            down: false,
        })
    }
    fn calls(&self) -> Vec<String> {
        lock(&self.calls).clone()
    }
}

impl Transport for Fake {
    fn get<'a>(&'a self, req: Get<'a>) -> BoxFuture<'a, Result<HttpReply, Fail>> {
        Box::pin(async move {
            let key = format!(
                "{}{}{}",
                if req.from_root { "/" } else { "" },
                req.segments.join("/"),
                req.query.map(|q| format!("?{}", q)).unwrap_or_default()
            );
            lock(&self.calls).push(key.clone());
            if self.down {
                return Err(Fail::new(
                    FailKind::Timeout,
                    "Couldn’t reach fake:8081 — connect timeout after 5 s",
                ));
            }
            let (status, body) = self
                .routes
                .get(&key)
                .cloned()
                .unwrap_or((404, r#"{"error_code":40403,"message":"not found"}"#.into()));
            Ok(HttpReply {
                status,
                content_type: "application/vnd.schemaregistry.v1+json".into(),
                body: body.into_bytes(),
            })
        })
    }
    fn target(&self) -> String {
        "fake:8081".into()
    }
}

fn registry(f: &Arc<Fake>) -> Registry {
    Registry::new("confluent", Ok(f.clone() as Arc<dyn Transport>))
}

const MONEY: &str = r#"{\"type\":\"record\",\"name\":\"Money\",\"namespace\":\"pay\",\"fields\":[{\"name\":\"cents\",\"type\":\"long\"}]}"#;
const ORDER: &str = r#"{\"type\":\"record\",\"name\":\"Order\",\"namespace\":\"pay\",\"fields\":[{\"name\":\"id\",\"type\":\"string\"},{\"name\":\"total\",\"type\":\"pay.Money\"}]}"#;

fn routes() -> Vec<(String, u16, String)> {
    vec![
        (
            "schemas/ids/7".into(),
            200,
            format!(
                r#"{{"schema":"{}","references":[{{"name":"pay.Money","subject":"money","version":1}}]}}"#,
                ORDER
            ),
        ),
        (
            "schemas/ids/7/versions".into(),
            200,
            r#"[{"subject":"orders-value","version":3}]"#.into(),
        ),
        (
            "subjects/money/versions/1".into(),
            200,
            format!(
                r#"{{"subject":"money","version":1,"id":5,"schema":"{}"}}"#,
                MONEY
            ),
        ),
        (
            "subjects/orders-value/versions/latest".into(),
            200,
            format!(
                r#"{{"subject":"orders-value","version":3,"id":7,"schema":"{}","references":[{{"name":"pay.Money","subject":"money","version":1}}]}}"#,
                ORDER
            ),
        ),
        ("subjects".into(), 200, r#"["orders-value","money"]"#.into()),
        (
            "config".into(),
            200,
            r#"{"compatibilityLevel":"BACKWARD"}"#.into(),
        ),
        (
            "config/orders-value".into(),
            200,
            r#"{"compatibilityLevel":"FULL"}"#.into(),
        ),
        (
            "subjects/orders-value/versions".into(),
            200,
            "[1,2,3]".into(),
        ),
        (
            "subjects/orders-value/versions/3".into(),
            200,
            format!(
                r#"{{"subject":"orders-value","version":3,"id":7,"schema":"{}"}}"#,
                ORDER
            ),
        ),
        (
            "subjects/orders-value/versions/2".into(),
            200,
            format!(
                r#"{{"subject":"orders-value","version":2,"id":6,"schema":"{}"}}"#,
                ORDER
            ),
        ),
        (
            "subjects/orders-value/versions/1".into(),
            200,
            format!(
                r#"{{"subject":"orders-value","version":1,"id":4,"schema":"{}"}}"#,
                ORDER
            ),
        ),
        (
            "subjects/money/versions/latest".into(),
            200,
            format!(
                r#"{{"subject":"money","version":1,"id":5,"schema":"{}"}}"#,
                MONEY
            ),
        ),
        (
            "v1/metadata/version".into(),
            200,
            r#"{"version":"7.6.0"}"#.into(),
        ),
    ]
}

fn fake() -> Arc<Fake> {
    let r = routes();
    let refs: Vec<(&str, u16, &str)> = r
        .iter()
        .map(|(a, b, c)| (a.as_str(), *b, c.as_str()))
        .collect();
    Fake::new(&refs)
}

fn order_bytes(reg: &Registry) -> Vec<u8> {
    let (bytes, id) = encode_for_produce(
        reg,
        "orders-value",
        None,
        r#"{"id":"o1","total":{"cents":250}}"#,
    )
    .unwrap();
    assert_eq!(id, 7);
    bytes
}

#[tokio::test(flavor = "multi_thread")]
async fn schemas_resolve_references_and_are_cached() {
    let f = fake();
    let reg = registry(&f);
    let r = reg.schema_by_id(7).await.unwrap();
    assert_eq!(r.subject.as_deref(), Some("orders-value"));
    assert_eq!(r.version, Some(3));
    assert_eq!(r.compiled.root_name(), "pay.Order");
    let n = f.calls().len();
    reg.schema_by_id(7).await.unwrap();
    assert_eq!(f.calls().len(), n, "second lookup is served from the cache");
    // Unknown ids are remembered too.
    let e = reg.schema_by_id(2210).await.err().unwrap();
    assert_eq!(e.kind, FailKind::NotFound);
    assert!(e.message.contains("2210"));
    let n = f.calls().len();
    assert!(reg.schema_by_id(2210).await.is_err());
    assert_eq!(f.calls().len(), n);
}

#[tokio::test(flavor = "multi_thread")]
async fn consumed_values_decode_or_say_why_not() {
    let f = fake();
    let reg = Arc::new(registry(&f));
    let r2 = reg.clone();
    let wire = tokio::task::spawn_blocking(move || order_bytes(&r2))
        .await
        .unwrap();
    assert_eq!(&wire[..5], &[0, 0, 0, 0, 7]);
    let r3 = reg.clone();
    let (ok, plain, unknown, bad) = tokio::task::spawn_blocking(move || {
        let mut d = ConsumeDecoder::new(r3);
        let ok = d.decode(&wire, &[], false).unwrap();
        let plain = d.decode(br#"{"id":"x"}"#, &[], false);
        let unknown = d.decode(&[0, 0, 0, 0x08, 0xa2, 1, 2], &[], false).unwrap();
        let mut cut = wire.clone();
        cut.truncate(cut.len() - 2);
        let bad = d.decode(&cut, &[], false).unwrap();
        (ok, plain, unknown, bad)
    })
    .await
    .unwrap();
    assert_eq!(ok.wire, "confluent");
    assert_eq!(ok.format.as_deref(), Some("avro"));
    assert_eq!(ok.subject.as_deref(), Some("orders-value"));
    assert_eq!(ok.json.unwrap()["total"]["cents"], serde_json::json!(250));
    assert!(plain.is_none(), "no magic byte: shown as before");
    assert_eq!(unknown.error.as_deref(), Some("unknownId"));
    assert_eq!(unknown.schema_id, 2210);
    assert_eq!(bad.error.as_deref(), Some("decode"));
    assert!(bad
        .detail
        .unwrap()
        .contains("schema id 7 (orders-value v3)"));
}

#[tokio::test(flavor = "multi_thread")]
async fn an_offline_registry_is_asked_once_per_read() {
    let f = Arc::new(Fake {
        routes: HashMap::new(),
        calls: Mutex::new(Vec::new()),
        down: true,
    });
    let reg = Arc::new(registry(&f));
    let r = reg.clone();
    let (a, b, err) = tokio::task::spawn_blocking(move || {
        let mut d = ConsumeDecoder::new(r);
        let a = d.decode(&[0, 0, 0, 0, 7, 1], &[], false).unwrap();
        let b = d.decode(&[0, 0, 0, 0, 8, 1], &[], false).unwrap();
        (a, b, d.registry_error())
    })
    .await
    .unwrap();
    assert_eq!(a.error.as_deref(), Some("registryDown"));
    assert_eq!(b.error.as_deref(), Some("registryDown"));
    assert_eq!(f.calls().len(), 1);
    assert!(err.unwrap().contains("connect timeout"));
    // Apicurio framing is recognised (8-byte global id; id header).
    let r = reg.clone();
    let (g, h) = tokio::task::spawn_blocking(move || {
        let mut d = ConsumeDecoder::new(r);
        let g = d
            .decode(&[0, 0, 0, 0, 0, 0, 0, 0, 9, 1], &[], false)
            .unwrap();
        let h = d
            .decode(
                b"body",
                &[(
                    "apicurio.value.globalId",
                    Some(&[0, 0, 0, 0, 0, 0, 0, 3][..]),
                )],
                false,
            )
            .unwrap();
        (g, h)
    })
    .await
    .unwrap();
    assert_eq!(
        (g.wire.as_str(), g.schema_id, g.prefix_len),
        ("apicurio", 9, 9)
    );
    assert_eq!(
        (h.wire.as_str(), h.schema_id, h.id_header.as_deref()),
        ("header", 3, Some("apicurio.value.globalId"))
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn browse_and_produce_operations() {
    let f = fake();
    let reg = registry(&f);
    let subjects = list_subjects(&reg).await.unwrap();
    // No /schemas?latestOnly endpoint here: each subject's latest version was looked up.
    assert_eq!(subjects.subjects.len(), 2);
    assert_eq!(subjects.subjects[0].name, "money");
    assert_eq!(subjects.subjects[1].latest_version, Some(3));
    assert_eq!(subjects.subjects[1].format.as_deref(), Some("avro"));
    assert_eq!(subjects.compatibility.as_deref(), Some("BACKWARD"));
    let d = subject_detail(&reg, "orders-value").await.unwrap();
    assert_eq!(
        d.versions
            .iter()
            .map(|v| (v.version, v.id))
            .collect::<Vec<_>>(),
        vec![(3, Some(7)), (2, Some(6)), (1, Some(4))]
    );
    assert_eq!(d.compatibility.as_deref(), Some("FULL"));
    assert_eq!(d.compatibility_source, "subject");
    assert_eq!(d.latest.id, 7);
    let m = subject_detail(&reg, "money").await;
    assert!(m.is_err(), "money has no versions list route");
    let c = produce_check(
        &reg,
        "orders-value",
        None,
        Some(r#"{"id":"o","total":{"cents":"x"}}"#),
        0,
    )
    .await
    .unwrap();
    assert_eq!(c.schema_id, 7);
    assert_eq!(c.prefix_hex, "00 00 00 00 07");
    assert_eq!(c.issues[0].pointer, "/total/cents");
    assert!(c.encoded_bytes.is_none());
    let ok = produce_check(
        &reg,
        "orders-value",
        None,
        Some(r#"{"id":"o","total":{"cents":1}}"#),
        0,
    )
    .await
    .unwrap();
    assert!(ok.issues.is_empty());
    assert_eq!(ok.encoded_bytes, Some(5 + 3));
    let syntax = produce_check(&reg, "orders-value", None, Some("{\n  \"id\": }"), 0)
        .await
        .unwrap();
    assert_eq!(syntax.issues[0].line, Some(2));
    assert!(ok.template.contains("\"cents\": 0"));
    let check = check_registry(&reg).await;
    assert!(check.ok);
    assert_eq!(
        check.message,
        "Confluent Schema Registry 7.6.0 · 2 subjects · BACKWARD"
    );
    let s = schema_version(&reg, "orders-value", Some(2)).await.unwrap();
    assert_eq!((s.version, s.id), (2, 6));
}

#[tokio::test(flavor = "multi_thread")]
async fn test_registry_reports_failure_kinds() {
    let html = Fake::new(&[("subjects", 404, "<html>Not Found</html>")]);
    let c = check_registry(&registry(&html)).await;
    assert_eq!(c.kind, "notRegistry");
    assert!(c.message.ends_with("For Apicurio use …/apis/ccompat/v7."));
    let auth = Fake::new(&[(
        "subjects",
        401,
        r#"{"error_code":401,"message":"Unauthorized"}"#,
    )]);
    assert_eq!(check_registry(&registry(&auth)).await.kind, "auth");
    let broken = Registry::new("confluent", Err(Fail::new(FailKind::Config, "bad url")));
    let c = check_registry(&broken).await;
    assert_eq!((c.kind.as_str(), c.message.as_str()), ("config", "bad url"));
    let apicurio = Fake::new(&[
        ("subjects", 200, "[]"),
        (
            "/apis/registry/v2/system/info",
            200,
            r#"{"name":"Apicurio Registry","version":"2.6.1.Final"}"#,
        ),
    ]);
    let c = check_registry(&Registry::new(
        "apicurio",
        Ok(apicurio as Arc<dyn Transport>),
    ))
    .await;
    assert_eq!(
        c.message,
        "Apicurio Registry 2.6.1.Final (ccompat) · 0 subjects"
    );
}

/// A one-shot HTTP/1.1 server on 127.0.0.1 answering every request with `body`; returns the port and the
/// request heads it saw.
fn http_stub(
    status: &'static str,
    body: &'static str,
    requests: usize,
) -> (u16, std::thread::JoinHandle<Vec<String>>) {
    let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let port = listener.local_addr().unwrap().port();
    let handle = std::thread::spawn(move || {
        let mut seen = Vec::new();
        for _ in 0..requests {
            let (mut sock, _) = listener.accept().unwrap();
            let mut buf = vec![0u8; 8192];
            let mut head = String::new();
            while !head.contains("\r\n\r\n") {
                let n = sock.read(&mut buf).unwrap();
                if n == 0 {
                    break;
                }
                head.push_str(&String::from_utf8_lossy(&buf[..n]));
            }
            seen.push(head);
            let reply = format!(
                "HTTP/1.1 {}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                status,
                body.len(),
                body
            );
            sock.write_all(reply.as_bytes()).unwrap();
        }
        seen
    });
    (port, handle)
}

#[tokio::test(flavor = "multi_thread")]
async fn reqwest_transport_sends_auth_and_encodes_paths() {
    let (port, server) = http_stub("200 OK", r#"["a/b"]"#, 1);
    let e = Endpoint {
        url: format!("http://127.0.0.1:{}/registry/", port),
        api: "confluent".into(),
        basic: Some(("sr-reader".into(), Some("s3cret".into()))),
        bearer: None,
        ca_path: None,
        egress: None,
        hosted: false,
    };
    let t = HttpTransport::new(&e).unwrap();
    assert_eq!(t.target(), format!("127.0.0.1:{}", port));
    let reg = Registry::new("confluent", Ok(Arc::new(t) as Arc<dyn Transport>));
    let v = reg
        .get_json(&["subjects", "a/b c", "versions"], None)
        .await
        .unwrap();
    assert_eq!(v, serde_json::json!(["a/b"]));
    let heads = server.join().unwrap();
    assert!(
        heads[0].starts_with("GET /registry/subjects/a%2Fb%20c/versions HTTP/1.1"),
        "{}",
        heads[0]
    );
    // sr-reader:s3cret
    assert!(
        heads[0].contains("c3ItcmVhZGVyOnMzY3JldA=="),
        "{}",
        heads[0]
    );

    let (port, server) = http_stub(
        "401 Unauthorized",
        r#"{"error_code":401,"message":"Unauthorized"}"#,
        1,
    );
    let e = Endpoint {
        url: format!("http://127.0.0.1:{}", port),
        api: "confluent".into(),
        basic: None,
        bearer: Some("tok".into()),
        ca_path: None,
        egress: None,
        hosted: true,
    };
    let reg = Registry::new(
        "confluent",
        Ok(Arc::new(HttpTransport::new(&e).unwrap()) as Arc<dyn Transport>),
    );
    let f = reg.get_json(&["subjects"], None).await.unwrap_err();
    assert_eq!(f.kind, FailKind::Auth);
    assert!(server.join().unwrap()[0]
        .to_lowercase()
        .contains("authorization: bearer tok"));
}

#[tokio::test(flavor = "multi_thread")]
async fn transport_refuses_bad_urls_and_reports_unreachable() {
    let base = Endpoint {
        url: String::new(),
        api: "confluent".into(),
        basic: None,
        bearer: None,
        ca_path: None,
        egress: None,
        hosted: false,
    };
    for url in ["ftp://x", "registry:8081", "http://user:pw@host/"] {
        let e = Endpoint {
            url: url.into(),
            ..base_clone(&base)
        };
        assert_eq!(
            HttpTransport::new(&e).err().unwrap().kind,
            FailKind::Config,
            "{}",
            url
        );
    }
    let e = Endpoint {
        url: "http://127.0.0.1:1".into(),
        ca_path: Some("/nonexistent/ca.pem".into()),
        ..base_clone(&base)
    };
    assert!(HttpTransport::new(&e)
        .err()
        .unwrap()
        .message
        .contains("CA certificate"));
    // Hosted policy: an internal IP literal is refused before any connection.
    let e = Endpoint {
        url: "http://127.0.0.1:1".into(),
        egress: Some(Arc::new(crate::egress::EgressPolicy::default())),
        hosted: true,
        ..base_clone(&base)
    };
    assert_eq!(HttpTransport::new(&e).err().unwrap().kind, FailKind::Config);
    // Nothing listens on port 1.
    let e = Endpoint {
        url: "http://127.0.0.1:1".into(),
        ..base_clone(&base)
    };
    let reg = Registry::new(
        "confluent",
        Ok(Arc::new(HttpTransport::new(&e).unwrap()) as Arc<dyn Transport>),
    );
    let f = reg.get_json(&["subjects"], None).await.unwrap_err();
    assert!(
        matches!(f.kind, FailKind::Unreachable | FailKind::Timeout),
        "{:?}",
        f
    );
    assert!(
        f.message.starts_with("Couldn’t reach 127.0.0.1:1"),
        "{}",
        f.message
    );
}

fn base_clone(e: &Endpoint) -> Endpoint {
    Endpoint {
        url: e.url.clone(),
        api: e.api.clone(),
        basic: e.basic.clone(),
        bearer: e.bearer.clone(),
        ca_path: e.ca_path.clone(),
        egress: e.egress.clone(),
        hosted: e.hosted,
    }
}

#[test]
fn settings_need_kafka_enabled_and_a_url() {
    let mut cfg: ConnectionConfig = serde_json::from_value(serde_json::json!({
        "name": "k", "driver": "kafka", "kafka": { "schemaRegistry": { "enabled": true, "url": " http://r:8081 " } }
    }))
    .unwrap();
    assert!(settings(&cfg).is_some());
    cfg.kafka
        .as_mut()
        .unwrap()
        .schema_registry
        .as_mut()
        .unwrap()
        .enabled = false;
    assert!(settings(&cfg).is_none());
    // Old configs without the block still load.
    let old: ConnectionConfig = serde_json::from_value(serde_json::json!({
        "name": "k", "driver": "kafka", "kafka": { "securityProtocol": "plaintext" }
    }))
    .unwrap();
    assert!(old.kafka.unwrap().schema_registry.is_none());
}
