use super::*;
use crate::model::{ProductionOptions, RedisMode, VaultConfig};
use serde_json::json;

fn cfg(name: &str, driver: &str, host: Option<&str>) -> ConnectionConfig {
    let mut v = json!({ "name": name, "driver": driver, "host": host, "port": 5432, "database": "payments", "username": "readonly" });
    if driver == "sqlite" {
        v = json!({ "name": name, "driver": "sqlite", "filePath": "/Users/ada/data/local.sqlite" });
    }
    let mut c: ConnectionConfig = serde_json::from_value(v).expect("config");
    c.id = uuid::Uuid::new_v4().to_string();
    c
}

fn prod(mut c: ConnectionConfig) -> ConnectionConfig {
    c.production = Some(ProductionOptions {
        enabled: true,
        color: Some("#FF1A3C".into()),
        confirm_writes: true,
        type_name_for_drop: true,
    });
    c
}

fn hostile_names() -> Vec<&'static str> {
    vec![
        "Payment Production",
        "it's \"quoted\" `x`",
        "x'; DROP TABLE users; --",
        "</script><img src=x onerror=alert(1)>",
        "{{template}} ${env} $(rm -rf /)",
        "\u{65e5}\u{672c}\u{8a9e} \u{1F600}",
        "back\\slash / slash",
        "tab\tinside",
        "(imported)",
    ]
}

fn export(
    sources: &[(ConnectionConfig, Secrets)],
    options: SourceExportOptions,
    pass: Option<&str>,
) -> String {
    export_built(sources, options, pass).text
}

fn export_built(
    sources: &[(ConnectionConfig, Secrets)],
    options: SourceExportOptions,
    pass: Option<&str>,
) -> ExportBuilt {
    let ssh = vec![SshProfile {
        id: "ssh-1".into(),
        name: "bastion-eu".into(),
        host: "bastion.eu.example.net".into(),
        port: Some(22),
        user: "dt".into(),
        auth_method: Some("key".into()),
        private_key_path: Some("~/.ssh/id_ed25519".into()),
        keepalive_secs: None,
    }];
    let key = pass.map(|p| {
        let salt = sc::random_salt();
        let key = sc::derive(p, &salt, sc::EXPORT_LOG_N, sc::KDF_R, sc::KDF_P).expect("derive");
        let enc = Encryption {
            kdf: "scrypt".into(),
            log_n: sc::EXPORT_LOG_N,
            r: sc::KDF_R,
            p: sc::KDF_P,
            salt: hex::encode(salt),
            cipher: "aes-256-gcm".into(),
            check: sc::make_check(&key).expect("check"),
        };
        (key, enc)
    });
    build_export(
        &ExportInput {
            sources,
            folders: &[FolderMeta {
                name: "Production".into(),
                color: Some("#ff453a".into()),
                icon: None,
            }],
            ssh: &ssh,
            vault: &[],
            options,
            exported_by: "DataTrip test",
            exported_at: "2026-12-15T10:00:00Z",
        },
        key.as_ref().map(|(k, e)| (k, e.clone())),
    )
    .expect("export")
}

fn pw(p: &str) -> Secrets {
    Secrets {
        password: Some(p.into()),
        ..Secrets::default()
    }
}

#[test]
fn export_without_passwords_has_no_secret_and_round_trips() {
    let mut a = prod(cfg(
        "Payment Production",
        "postgres",
        Some("pay-prod.eu-west.internal"),
    ));
    a.folder = Some("Production".into());
    a.ssh_profile_id = Some("ssh-1".into());
    let b = cfg("local", "sqlite", None);
    // Secrets handed in are ignored without a key.
    let text = export(
        &[(a.clone(), pw("hunter2-secret")), (b, Secrets::default())],
        SourceExportOptions::default(),
        None,
    );
    assert!(!text.contains("hunter2"));
    assert!(!text.contains("passwordEnc"));
    assert!(!text.contains("encryption"));
    assert!(!text.contains(&a.id), "ids are not exported");
    assert!(text.contains("\"password\": null"));
    let f = parse(&text).expect("parse");
    assert_eq!(f.sources.len(), 2);
    assert_eq!(f.sealed_count(), 0);
    let back = &f.sources[0].config;
    assert_eq!(back.name, "Payment Production");
    assert!(back
        .production
        .as_ref()
        .is_some_and(|p| p.enabled && p.confirm_writes && p.type_name_for_drop));
    assert_eq!(back.folder.as_deref(), Some("Production"));
    assert_eq!(f.ssh.len(), 1);
    assert_eq!(f.folders[0].color.as_deref(), Some("#ff453a"));
    assert!(back.id.is_empty());
}

#[test]
fn export_options_strip_what_was_unticked() {
    let mut a = prod(cfg("A", "postgres", Some("h")));
    a.folder = Some("Production".into());
    a.color = Some("#123456".into());
    a.ssh_profile_id = Some("ssh-1".into());
    let text = export(
        &[(a, Secrets::default())],
        SourceExportOptions {
            folders: false,
            scope: false,
            production: false,
            profiles: false,
        },
        None,
    );
    let f = parse(&text).expect("parse");
    let c = &f.sources[0].config;
    assert!(c.folder.is_none() && c.color.is_none() && c.production.is_none());
    assert!(f.ssh.is_empty() && f.folders.is_empty());
    // the reference stays; import resolves or drops it
    assert_eq!(c.ssh_profile_id.as_deref(), Some("ssh-1"));
}

#[test]
fn encrypted_round_trip_with_hostile_names() {
    let sources: Vec<(ConnectionConfig, Secrets)> = hostile_names()
        .into_iter()
        .map(|n| {
            (
                prod(cfg(n, "postgres", Some("db.example"))),
                Secrets {
                    password: Some(format!("pw of {n} ' \" \\ \u{1F600}")),
                    sentinel: None,
                    registry: Some("token".into()),
                },
            )
        })
        .collect();
    let text = export(
        &sources,
        SourceExportOptions::default(),
        Some("correct horse battery"),
    );
    for (_, s) in &sources {
        assert!(
            !text.contains(s.password.as_deref().unwrap()),
            "no plain-text password"
        );
    }
    let f = parse(&text).expect("parse");
    assert_eq!(f.sealed_count(), sources.len() * 2);
    let opened = decrypt(&f, "correct horse battery").expect("decrypt");
    for (i, (c, s)) in sources.iter().enumerate() {
        assert_eq!(f.sources[i].config.name, c.name);
        assert!(f.sources[i]
            .config
            .production
            .as_ref()
            .is_some_and(|p| p.enabled));
        assert_eq!(opened[i].password, s.password);
        assert_eq!(opened[i].registry.as_deref(), Some("token"));
        assert_eq!(opened[i].sentinel, None);
    }
}

#[test]
fn wrong_passphrase_is_an_error() {
    let text = export(
        &[(cfg("A", "postgres", Some("h")), pw("s3cret"))],
        SourceExportOptions::default(),
        Some("right passphrase"),
    );
    let f = parse(&text).expect("parse");
    let e = decrypt(&f, "wrong passphrase").unwrap_err();
    assert!(e.message.contains("passphrase is not correct"));
    assert!(!e.message.contains("s3cret"));
}

#[test]
fn swapped_secrets_do_not_open() {
    let text = export(
        &[
            (cfg("A", "postgres", Some("h")), pw("for A")),
            (cfg("B", "postgres", Some("h")), pw("for B")),
        ],
        SourceExportOptions::default(),
        Some("passphrase!"),
    );
    let mut v: Value = serde_json::from_str(&text).unwrap();
    let a = v["dataSources"][0]["passwordEnc"].clone();
    let b = v["dataSources"][1]["passwordEnc"].clone();
    v["dataSources"][0]["passwordEnc"] = b;
    v["dataSources"][1]["passwordEnc"] = a;
    let f = parse(&v.to_string()).expect("shape is fine");
    assert!(decrypt(&f, "passphrase!").is_err());
    // tampered ciphertext
    let mut v: Value = serde_json::from_str(&text).unwrap();
    let s = v["dataSources"][0]["passwordEnc"]
        .as_str()
        .unwrap()
        .to_owned();
    let last = if s.ends_with('0') { '1' } else { '0' };
    v["dataSources"][0]["passwordEnc"] = Value::String(format!("{}{last}", &s[..s.len() - 1]));
    let f = parse(&v.to_string()).expect("shape is fine");
    assert!(decrypt(&f, "passphrase!").is_err());
}

fn minimal(sources: Value) -> String {
    json!({ "format": FORMAT, "version": 1, "dataSources": sources }).to_string()
}

#[test]
fn malformed_files_are_refused() {
    let ok = json!([{ "name": "A", "driver": "postgres", "host": "h" }]);
    assert!(parse(&minimal(ok.clone())).is_ok());
    let cases: Vec<(String, &str)> = vec![
        ("not json".into(), "not valid JSON"),
        ("[]".into(), "not a DataTrip"),
        (json!({ "format": "other", "version": 1, "dataSources": [] }).to_string(), "not a DataTrip"),
        (json!({ "format": FORMAT, "version": 2, "dataSources": [] }).to_string(), "newer DataTrip"),
        (json!({ "format": FORMAT, "version": 0, "dataSources": [] }).to_string(), "Unsupported"),
        (json!({ "format": FORMAT, "dataSources": [] }).to_string(), "no format version"),
        (json!({ "format": FORMAT, "version": 1 }).to_string(), "no “dataSources”"),
        (json!({ "format": FORMAT, "version": 1, "dataSources": [], "extra": 1 }).to_string(), "Unknown field “extra”"),
        (minimal(json!([{ "name": "A", "driver": "oracle", "host": "h" }])), "Data source 1"),
        (minimal(json!([{ "name": "A", "driver": "postgres", "host": "h", "evil": true }])), "unknown field “evil”"),
        (minimal(json!([{ "name": "A", "driver": "kafka", "host": "h", "kafka": { "saslPassword": "x" } }])), "unknown field “kafka.saslPassword”"),
        (minimal(json!([{ "name": "A", "driver": "postgres", "host": "h", "vault": { "hosted": true } }])), "unknown field “vault.hosted”"),
        (minimal(json!([{ "name": "A", "driver": "postgres", "host": "h", "authMethod": "magic" }])), "Data source 1"),
        (minimal(json!([{ "name": "A", "driver": "postgres", "host": "h", "port": 70000 }])), "Data source 1"),
        (minimal(json!([{ "name": "A", "driver": "postgres", "host": "h", "password": "plain" }])), "plain-text password"),
        (minimal(json!([{ "name": "A", "driver": "postgres", "host": "h", "passwordEnc": "dt1:00:00" }])), "“passwordEnc” is not valid"),
        (minimal(json!([{ "name": "A", "driver": "postgres", "host": "h", "passwordEnc": format!("dt1:{}:{}", "0".repeat(24), "0".repeat(40)) }])), "no encryption settings"),
        (minimal(json!([{ "name": "", "driver": "postgres", "host": "h" }])), "invalid name"),
        (minimal(json!([{ "name": "line\nbreak", "driver": "postgres", "host": "h" }])), "invalid name"),
        (minimal(json!([{ "name": "rtl\u{202e}gnp.exe", "driver": "postgres", "host": "h" }])), "invalid name"),
        (minimal(json!([{ "name": "x".repeat(600), "driver": "postgres", "host": "h" }])), "invalid name"),
        (minimal(json!([{ "name": "A", "driver": "sqlite" }])), "needs a file"),
        (minimal(json!([{ "name": "A", "driver": "postgres", "host": "h", "filePath": "/etc/passwd" }])), "needs a file"),
        (minimal(json!([{ "name": "A", "driver": "postgres", "host": "h", "folder": "a\u{0}b" }])), "invalid folder"),
        (minimal(json!(["string"])), "not an object"),
        (minimal(json!({})), "no “dataSources”"),
        (json!({ "format": FORMAT, "version": 1, "dataSources": [], "folders": "x" }).to_string(), "not a list"),
        (json!({ "format": FORMAT, "version": 1, "dataSources": [], "sshProfiles": [{ "id": "1", "name": "s", "host": "h", "user": "u", "secret": "x" }] }).to_string(), "unknown field “secret”"),
        (json!({ "format": FORMAT, "version": 1, "dataSources": [], "sshProfiles": [{ "id": "1", "name": "s", "host": "h", "user": "u" }, { "id": "1", "name": "t", "host": "h", "user": "u" }] }).to_string(), "same id"),
        (json!({ "format": FORMAT, "version": 1, "dataSources": [], "vaultProfiles": [{ "id": "v", "name": "v", "token": "hvs.x" }] }).to_string(), "unknown field “token”"),
        (json!({ "format": FORMAT, "version": 1, "dataSources": [], "encryption": { "kdf": "pbkdf2", "logN": 17, "r": 8, "p": 1, "salt": "00".repeat(16), "cipher": "aes-256-gcm", "check": "x" } }).to_string(), "does not support"),
        (json!({ "format": FORMAT, "version": 1, "dataSources": [], "encryption": { "kdf": "scrypt", "logN": 30, "r": 8, "p": 1, "salt": "00".repeat(16), "cipher": "aes-256-gcm", "check": format!("dt1:{}:{}", "0".repeat(24), "0".repeat(40)) } }).to_string(), "not valid"),
        (json!({ "format": FORMAT, "version": 1, "dataSources": [], "encryption": { "kdf": "scrypt", "logN": 17, "r": 8, "p": 1, "salt": "00", "cipher": "aes-256-gcm", "check": "x", "more": 1 } }).to_string(), "not valid"),
        (json!({ "format": FORMAT, "version": 1, "exportedBy": 5, "dataSources": [] }).to_string(), "“exportedBy” is not valid"),
    ];
    for (text, want) in cases {
        match parse(&text) {
            Ok(_) => panic!("accepted: {text}"),
            Err(e) => assert!(
                e.message.contains(want),
                "{text}\n→ {}\n  wanted {want}",
                e.message
            ),
        }
    }
    // size limits
    let big = format!(
        "{{\"format\":\"{FORMAT}\",\"version\":1,\"dataSources\":[],\"exportedBy\":\"{}\"}}",
        "x".repeat(MAX_FILE_BYTES)
    );
    assert!(parse(&big)
        .unwrap_err()
        .message
        .contains("larger than 4 MiB"));
    let many: Vec<Value> = (0..=MAX_SOURCES)
        .map(|i| json!({ "name": format!("s{i}"), "driver": "postgres", "host": "h" }))
        .collect();
    assert!(parse(&minimal(Value::Array(many)))
        .unwrap_err()
        .message
        .contains("more than 500"));
    let huge =
        minimal(json!([{ "name": "A", "driver": "postgres", "host": "h".repeat(70 * 1024) }]));
    assert!(parse(&huge).unwrap_err().message.contains("too large"));
    // A UTF-8 BOM is fine.
    assert!(parse(&format!("\u{feff}{}", minimal(ok))).is_ok());
}

#[test]
fn unknown_key_walks_nested_objects_and_arrays() {
    let a = json!({ "x": { "y": [ { "z": 1, "w": 2 } ] } });
    let b = json!({ "x": { "y": [ { "z": 1 } ] } });
    assert_eq!(unknown_key(&a, &b, "").as_deref(), Some("x.y[0].w"));
    assert_eq!(unknown_key(&b, &a, ""), None);
}

#[test]
fn classify_identical_same_name_and_new() {
    let here = vec![
        cfg("Beta Payments", "postgres", Some("beta-db")),
        cfg("Payment Stage", "postgres", Some("pay-stage")),
        cfg("Payment Stage (imported)", "postgres", Some("other")),
    ];
    let mut stage = cfg("Payment Stage", "postgres", Some("pay-stage-2"));
    stage.id = String::new();
    let text = export(
        &[
            (
                prod(cfg("Payment Production", "postgres", Some("pay-prod"))),
                Secrets::default(),
            ),
            (
                cfg("Beta Payments", "postgres", Some("beta-db")),
                Secrets::default(),
            ),
            (stage, Secrets::default()),
        ],
        SourceExportOptions::default(),
        None,
    );
    let f = parse(&text).unwrap();
    let rows = classify(&f, &here, &[], &[]);
    assert_eq!(rows[0].status, RowStatus::New);
    assert_eq!(rows[0].action, RowAction::Add);
    assert!(rows[0].production);
    assert_eq!(rows[1].status, RowStatus::Same);
    assert_eq!(rows[1].action, RowAction::Skip);
    assert_eq!(rows[2].status, RowStatus::Diff);
    assert_eq!(rows[2].differs.as_deref(), Some("host"));
    assert_eq!(rows[2].action, RowAction::Both);
    assert_eq!(rows[2].both_name, "Payment Stage (imported 2)");
    assert_eq!(rows[2].target, "pay-stage-2:5432");

    let p = plan(
        &f,
        &vec![Secrets::default(); 3],
        &here,
        &[],
        &[],
        &[],
        &[],
        FolderMode::Keep,
    )
    .unwrap();
    assert_eq!(p.skipped, 1);
    let names: Vec<&str> = p.writes.iter().map(|w| w.config.name.as_str()).collect();
    assert_eq!(names, ["Payment Production", "Payment Stage (imported 2)"]);
    assert!(p.writes.iter().all(|w| w.config.id.is_empty()));
    assert!(
        p.writes[0]
            .config
            .production
            .as_ref()
            .is_some_and(|x| x.enabled),
        "PROD survives import"
    );
    // importing the same file twice: everything identical is skipped
    let mut after = here.clone();
    for w in &p.writes {
        let mut c = w.config.clone();
        c.id = uuid::Uuid::new_v4().to_string();
        after.push(c);
    }
    let again = plan(
        &f,
        &vec![Secrets::default(); 3],
        &after,
        &[],
        &[],
        &[],
        &[],
        FolderMode::Keep,
    )
    .unwrap();
    assert_eq!(
        again.writes.len(),
        1,
        "only the different “Payment Stage” is offered again (kept as both)"
    );
}

#[test]
fn plan_choices_replace_and_folders() {
    let target = prod(cfg("Reporting", "mssql", Some("old-host")));
    let here = vec![target.clone()];
    let mut incoming = cfg("Reporting", "mssql", Some("new-host"));
    incoming.folder = Some("Staging".into());
    let text = export(
        &[(incoming, Secrets::default())],
        SourceExportOptions {
            production: false,
            ..Default::default()
        },
        None,
    );
    let f = parse(&text).unwrap();
    // Add is not a choice for an existing name; out-of-range index refused.
    assert!(plan(
        &f,
        &[Secrets::default()],
        &here,
        &[],
        &[],
        &[],
        &[ImportChoice {
            index: 0,
            action: RowAction::Add
        }],
        FolderMode::Keep
    )
    .is_err());
    assert!(plan(
        &f,
        &[Secrets::default()],
        &here,
        &[],
        &[],
        &[],
        &[ImportChoice {
            index: 3,
            action: RowAction::Skip
        }],
        FolderMode::Keep
    )
    .is_err());
    let p = plan(
        &f,
        &[Secrets::default()],
        &here,
        &[],
        &[],
        &[],
        &[ImportChoice {
            index: 0,
            action: RowAction::Replace,
        }],
        FolderMode::One,
    )
    .unwrap();
    let w = &p.writes[0];
    assert_eq!(w.config.id, target.id);
    assert_eq!(w.config.host.as_deref(), Some("new-host"));
    assert!(
        w.config.production.as_ref().is_some_and(|x| x.enabled),
        "a replaced PROD source stays PROD"
    );
    assert_eq!(w.config.folder.as_deref(), Some(IMPORTED_FOLDER));
    assert!(w.replaces.is_some());
    let keep = plan(
        &f,
        &[Secrets::default()],
        &here,
        &[],
        &[],
        &[],
        &[ImportChoice {
            index: 0,
            action: RowAction::Both,
        }],
        FolderMode::Keep,
    )
    .unwrap();
    assert_eq!(keep.writes[0].config.folder.as_deref(), Some("Staging"));
    assert_eq!(keep.writes[0].config.name, "Reporting (imported)");
}

#[test]
fn duplicate_names_inside_one_file_stay_unique() {
    let text = minimal(json!([
        { "name": "Same", "driver": "postgres", "host": "a" },
        { "name": "Same", "driver": "postgres", "host": "b" }
    ]));
    let f = parse(&text).unwrap();
    let p = plan(
        &f,
        &[Secrets::default(), Secrets::default()],
        &[],
        &[],
        &[],
        &[],
        &[],
        FolderMode::Keep,
    )
    .unwrap();
    let names: Vec<&str> = p.writes.iter().map(|w| w.config.name.as_str()).collect();
    assert_eq!(names, ["Same", "Same (imported)"]);
}

#[test]
fn ssh_and_vault_configurations_resolve_by_name() {
    let mut a = cfg("A", "postgres", Some("h"));
    a.ssh_profile_id = Some("ssh-1".into());
    let mut b = cfg("B", "postgres", Some("h2"));
    b.ssh_profile_id = Some("ssh-1".into());
    b.vault = Some(VaultConfig {
        profile_id: Some("gone".into()),
        secret_path: "database/creds/ro".into(),
        ..VaultConfig::default()
    });
    let text = export(
        &[(a, Secrets::default()), (b, Secrets::default())],
        SourceExportOptions::default(),
        None,
    );
    let f = parse(&text).unwrap();
    // nothing here: one new SSH configuration, shared by both rows; the Vault reference is missing and dropped
    let rows = classify(&f, &[], &[], &[]);
    assert_eq!(
        rows[0].ssh,
        Some(ProfileUse {
            name: "bastion-eu".into(),
            kind: "adds".into()
        })
    );
    assert_eq!(
        rows[1].vault.as_ref().map(|v| v.kind.as_str()),
        Some("missing")
    );
    let p = plan(
        &f,
        &[Secrets::default(), Secrets::default()],
        &[],
        &[],
        &[],
        &[],
        &[],
        FolderMode::Keep,
    )
    .unwrap();
    assert_eq!(p.new_ssh.len(), 1);
    assert_ne!(p.new_ssh[0].id, "ssh-1");
    assert!(p
        .writes
        .iter()
        .all(|w| w.config.ssh_profile_id.as_deref() == Some(p.new_ssh[0].id.as_str())));
    assert_eq!(p.writes[1].config.vault.as_ref().unwrap().profile_id, None);
    // a local configuration of that name (different host) is used, never overwritten
    let mine = SshProfile {
        id: "mine".into(),
        name: "bastion-eu".into(),
        host: "other".into(),
        user: "me".into(),
        ..SshProfile::default()
    };
    let rows = classify(&f, &[], std::slice::from_ref(&mine), &[]);
    assert_eq!(
        rows[0].ssh.as_ref().map(|s| s.kind.as_str()),
        Some("differs")
    );
    let p = plan(
        &f,
        &[Secrets::default(), Secrets::default()],
        &[],
        &[mine],
        &[],
        &[],
        &[],
        FolderMode::Keep,
    )
    .unwrap();
    assert!(p.new_ssh.is_empty());
    assert_eq!(p.writes[0].config.ssh_profile_id.as_deref(), Some("mine"));
}

#[test]
fn folder_meta_only_for_new_folders() {
    let mut a = cfg("A", "postgres", Some("h"));
    a.folder = Some("Production".into());
    let text = export(
        &[(a, Secrets::default())],
        SourceExportOptions::default(),
        None,
    );
    let f = parse(&text).unwrap();
    let p = plan(
        &f,
        &[Secrets::default()],
        &[],
        &[],
        &[],
        &[],
        &[],
        FolderMode::Keep,
    )
    .unwrap();
    assert_eq!(p.new_folders.len(), 1);
    let p = plan(
        &f,
        &[Secrets::default()],
        &[],
        &[],
        &[],
        &["Production".into()],
        &[],
        FolderMode::Keep,
    )
    .unwrap();
    assert!(p.new_folders.is_empty());
}

#[test]
fn names_and_targets() {
    let taken: HashSet<String> = ["X (imported)".to_string()].into_iter().collect();
    assert_eq!(imported_name("X", &taken), "X (imported 2)");
    assert_eq!(imported_name("Y", &taken), "Y (imported)");
    for n in hostile_names() {
        assert!(valid_name(n), "{n}");
    }
    assert!(!valid_name("  "));
    let mut r = cfg("R", "redis", Some("h"));
    r.redis = Some(crate::model::RedisOptions {
        mode: RedisMode::Sentinel,
        sentinels: vec!["a:1".into(), "b:2".into()],
        ..Default::default()
    });
    assert_eq!(target_of(&r), "a:1, b:2");
    assert_eq!(
        target_of(&cfg("L", "sqlite", None)),
        "/Users/ada/data/local.sqlite"
    );
}

#[test]
fn passphrase_rules() {
    assert!(sc::check_passphrase("short").is_err());
    assert!(sc::check_passphrase("long enough").is_ok());
    assert!(sc::check_passphrase(&"x".repeat(2000)).is_err());
    let s = format!("{:?}", pw("visible?"));
    assert!(!s.contains("visible"), "Debug never prints a secret");
}

// ---- 0.7.0 bug: "Include passwords" on, but nothing sealed (owner's file) ----

#[test]
fn passphrase_without_any_secret_writes_a_plain_file() {
    let built = export_built(
        &[
            (cfg("A", "postgres", Some("h")), Secrets::default()),
            (cfg("B", "mysql", Some("h2")), Secrets::default()),
        ],
        SourceExportOptions::default(),
        Some("a long passphrase"),
    );
    assert_eq!(built.sealed, 0);
    assert!(
        !built.text.contains("encryption"),
        "no header without a sealed secret"
    );
    let f = parse(&built.text).expect("a valid plain file");
    assert!(f.encryption.is_none());
    // with one secret the header is written and the count reported
    let built = export_built(
        &[
            (cfg("A", "postgres", Some("h")), pw("s1")),
            (cfg("B", "mysql", Some("h2")), Secrets::default()),
        ],
        SourceExportOptions::default(),
        Some("a long passphrase"),
    );
    assert_eq!(built.sealed, 1);
    assert!(built.text.contains("\"encryption\""));
}

/// Shaped like the owner's 0.7.0 export: an `encryption` header, 8 data sources (3 with password auth), no sealed value.
fn owner_file() -> String {
    let mut sources = Vec::new();
    for (i, (driver, auth)) in [
        ("postgres", "password"),
        ("postgres", "password"),
        ("mysql", "password"),
        ("postgres", "vault"),
        ("sqlite", "password"),
        ("kafka", "password"),
        ("redis", "password"),
        ("mssql", "vault"),
    ]
    .iter()
    .enumerate()
    {
        let mut v = if *driver == "sqlite" {
            json!({ "name": format!("Source {i}"), "driver": "sqlite", "filePath": "/tmp/x.sqlite", "password": null })
        } else {
            json!({ "name": format!("Source {i}"), "driver": driver, "host": format!("h{i}.example"), "port": 5432, "username": "u", "authMethod": auth, "password": null })
        };
        if *auth == "vault" {
            v["vault"] = json!({ "secretPath": "database/creds/ro" });
        }
        if i == 0 {
            v["production"] =
                json!({ "enabled": true, "confirmWrites": true, "typeNameForDrop": true });
        }
        sources.push(v);
    }
    json!({
        "format": FORMAT, "version": 1, "exportedBy": "DataTrip 0.7.0", "exportedAt": "2026-12-14T09:00:00Z",
        "encryption": { "kdf": "scrypt", "logN": 17, "r": 8, "p": 1, "salt": "ab".repeat(16), "cipher": "aes-256-gcm",
                        "check": format!("dt1:{}:{}", "1".repeat(24), "2".repeat(48)) },
        "dataSources": sources
    })
    .to_string()
}

#[test]
fn owner_file_with_header_and_no_secrets_imports_without_passwords() {
    let f = parse(&owner_file()).expect("the owner's file imports");
    assert!(
        f.encryption.is_none(),
        "an empty header is ignored: no passphrase is asked"
    );
    assert_eq!(f.sources.len(), 8);
    assert_eq!(f.sealed_count(), 0);
    assert!(f.sources[0]
        .config
        .production
        .as_ref()
        .is_some_and(|p| p.enabled));
    let secrets = decrypt(&f, "anything").expect("nothing to open");
    assert!(secrets.iter().all(|s| s.count() == 0));
    let p = plan(&f, &secrets, &[], &[], &[], &[], &[], FolderMode::Keep).expect("plan");
    assert_eq!(p.writes.len(), 8);
    // still strict: a malformed header, or a sealed value with a broken header, is refused
    let mut v: Value = serde_json::from_str(&owner_file()).unwrap();
    v["encryption"]["logN"] = json!(40);
    assert!(parse(&v.to_string()).is_err());
    let mut v: Value = serde_json::from_str(&owner_file()).unwrap();
    v["encryption"]["extra"] = json!(1);
    assert!(parse(&v.to_string()).is_err());
}

#[test]
fn expected_secrets_by_kind() {
    let pg = cfg("A", "postgres", Some("h"));
    assert_eq!(expected_secrets(&pg), (true, false, false));
    assert_eq!(
        expected_secrets(&cfg("L", "sqlite", None)),
        (false, false, false)
    );
    let mut v = cfg("V", "postgres", Some("h"));
    v.auth_method = crate::model::AuthMethod::Vault;
    assert_eq!(expected_secrets(&v), (false, false, false));
    let k: ConnectionConfig = serde_json::from_value(json!({ "name": "K", "driver": "kafka", "host": "b:9092",
        "kafka": { "securityProtocol": "sasl_ssl", "schemaRegistry": { "enabled": true, "url": "https://r", "auth": "basic" } } })).unwrap();
    assert_eq!(expected_secrets(&k), (true, false, true));
    let plain: ConnectionConfig = serde_json::from_value(json!({ "name": "K", "driver": "kafka", "host": "b:9092",
        "kafka": { "securityProtocol": "plaintext", "schemaRegistry": { "enabled": true, "url": "https://r", "auth": "basic", "sameAsSasl": true } } })).unwrap();
    assert_eq!(expected_secrets(&plain), (false, false, false));
    let mut r = cfg("R", "redis", Some("h"));
    r.redis = Some(crate::model::RedisOptions {
        mode: RedisMode::Sentinel,
        sentinel_auth: true,
        ..Default::default()
    });
    assert_eq!(expected_secrets(&r), (true, true, false));
}

#[test]
fn read_summary_tells_missing_from_unreadable() {
    use crate::secret_read::{SecretRead, SecretReads};
    let pg = cfg("A", "postgres", Some("h"));
    let s = summarize_reads(
        &pg,
        SecretReads {
            password: SecretRead::Found("pw".into()),
            ..SecretReads::default()
        },
    );
    assert_eq!(s.secrets.password.as_deref(), Some("pw"));
    assert!(!s.no_saved_password && s.unreadable.is_empty());
    let s = summarize_reads(&pg, SecretReads::default());
    assert!(s.no_saved_password && s.unreadable.is_empty() && s.secrets.count() == 0);
    let s = summarize_reads(
        &pg,
        SecretReads {
            password: SecretRead::Unreadable("NoStorageAccess: denied".into()),
            ..SecretReads::default()
        },
    );
    assert!(!s.no_saved_password);
    assert_eq!(s.unreadable, vec!["NoStorageAccess: denied".to_string()]);
    let report = ExportReport::from_summaries(&[
        summarize_reads(
            &pg,
            SecretReads {
                password: SecretRead::Found("pw".into()),
                ..SecretReads::default()
            },
        ),
        summarize_reads(&pg, SecretReads::default()),
        summarize_reads(
            &pg,
            SecretReads {
                password: SecretRead::Unreadable("NoStorageAccess: denied".into()),
                ..SecretReads::default()
            },
        ),
        summarize_reads(
            &pg,
            SecretReads {
                password: SecretRead::Unreadable("NoStorageAccess: denied".into()),
                ..SecretReads::default()
            },
        ),
    ]);
    assert_eq!(
        (
            report.sources_with_passwords,
            report.no_saved_password,
            report.unreadable
        ),
        (1, 1, 2)
    );
    assert_eq!(
        report.unreadable_reason.as_deref(),
        Some("NoStorageAccess: denied")
    );
    assert!(!format!("{:?}", SecretRead::Found("visible".into())).contains("visible"));
}
