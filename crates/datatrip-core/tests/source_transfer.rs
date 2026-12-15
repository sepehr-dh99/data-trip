//! Data source Duplicate / Export / Import (board AF) through the hosted encrypted store, which keeps secrets in
//! tests (the desktop store would use the OS keychain). Nothing here connects to a database.

mod common;

use common::*;
use datatrip_core::model::{ConnectionConfig, ProductionOptions};
use datatrip_core::source_ops as ops;
use datatrip_core::source_transfer::{
    FolderMode, ImportChoice, RowAction, RowStatus, SourceExportOptions,
};

fn pg(name: &str, host: &str) -> ConnectionConfig {
    serde_json::from_value(serde_json::json!({
        "name": name, "driver": "postgres", "host": host, "port": 5432, "database": "payments", "username": "readonly",
        "production": { "enabled": true, "confirmWrites": true, "typeNameForDrop": true }
    }))
    .expect("config")
}

fn kafka(name: &str) -> ConnectionConfig {
    serde_json::from_value(serde_json::json!({
        "name": name, "driver": "kafka", "host": "kb-1:9093", "username": "svc",
        "kafka": { "securityProtocol": "sasl_ssl", "saslMechanism": "SCRAM-SHA-512",
                   "schemaRegistry": { "enabled": true, "url": "https://registry.example", "auth": "basic", "username": "sr" } }
    }))
    .expect("config")
}

fn is_prod(c: &ConnectionConfig) -> bool {
    c.production
        .as_ref()
        .is_some_and(|p: &ProductionOptions| p.enabled && p.confirm_writes && p.type_name_for_drop)
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn duplicate_asks_by_default_and_copies_into_a_separate_entry() {
    let dir = temp_dir();
    let state = hosted_state(&dir).await;
    let orig = state
        .store
        .save_connection(
            pg("Payment Production", "pay-prod"),
            Some("pw-1".into()),
            None,
        )
        .await
        .unwrap();

    // Default: no secret travels; PROD stays.
    let ask = ops::duplicate_connection(
        &state,
        orig.id.clone(),
        "Payment Production copy".into(),
        Some("Production".into()),
        false,
    )
    .await
    .unwrap();
    assert_eq!(ask.secrets_copied, 0);
    assert!(
        !ask.no_saved_password && ask.unreadable_reason.is_none(),
        "nothing read when not asked"
    );
    let ask = ask.config;
    assert_ne!(ask.id, orig.id);
    assert!(is_prod(&ask));
    assert_eq!(state.store.connection_password(&ask), None);

    // Explicit copy: an independent entry.
    let copy = ops::duplicate_connection(
        &state,
        orig.id.clone(),
        "  Payment Production copy 2 ".into(),
        None,
        true,
    )
    .await
    .unwrap();
    assert_eq!(copy.secrets_copied, 1);
    let copy = copy.config;
    assert_eq!(copy.name, "Payment Production copy 2");
    assert_eq!(copy.folder, None);
    assert_eq!(
        state.store.connection_password(&copy).as_deref(),
        Some("pw-1")
    );
    // changing the original does not change the copy, deleting it neither
    state
        .store
        .save_connection(orig.clone(), Some("pw-changed".into()), None)
        .await
        .unwrap();
    assert_eq!(
        state.store.connection_password(&copy).as_deref(),
        Some("pw-1")
    );
    state.store.delete_connection(&orig.id).await.unwrap();
    assert_eq!(
        state.store.connection_password(&copy).as_deref(),
        Some("pw-1")
    );

    // Kafka: SASL and registry secrets both copied, separately.
    let k = state
        .store
        .save_connection(kafka("Events"), Some("sasl".into()), None)
        .await
        .unwrap();
    state
        .store
        .set_registry_secret(&k.id, "registry-pw")
        .unwrap();
    let kc = ops::duplicate_connection(&state, k.id.clone(), "Events copy".into(), None, true)
        .await
        .unwrap();
    assert_eq!(kc.secrets_copied, 2, "SASL and registry");
    let kc = kc.config;
    // Copy asked for, but nothing saved: reported, nothing copied.
    let bare = state
        .store
        .save_connection(pg("No password", "h"), None, None)
        .await
        .unwrap();
    let r = ops::duplicate_connection(&state, bare.id, "No password copy".into(), None, true)
        .await
        .unwrap();
    assert_eq!(r.secrets_copied, 0);
    assert!(r.no_saved_password);
    assert_eq!(
        state.store.connection_password(&kc).as_deref(),
        Some("sasl")
    );
    assert_eq!(
        state.store.get_registry_secret(&kc).as_deref(),
        Some("registry-pw")
    );
    state.store.set_registry_secret(&k.id, "").unwrap();
    assert_eq!(
        state.store.get_registry_secret(&kc).as_deref(),
        Some("registry-pw")
    );

    // Invalid names are refused.
    assert!(
        ops::duplicate_connection(&state, k.id.clone(), " ".into(), None, false)
            .await
            .is_err()
    );
    assert!(
        ops::duplicate_connection(&state, k.id, "a\nb".into(), None, false)
            .await
            .is_err()
    );
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn export_import_round_trip_between_workspaces() {
    let src_dir = temp_dir();
    let src = hosted_state(&src_dir).await;
    let a = src
        .store
        .save_connection(
            pg("Payment Production", "pay-prod"),
            Some("prod-pw".into()),
            None,
        )
        .await
        .unwrap();
    let b = src
        .store
        .save_connection(kafka("Events"), Some("sasl".into()), None)
        .await
        .unwrap();
    src.store.set_registry_secret(&b.id, "reg").unwrap();
    let ids = vec![a.id.clone(), b.id.clone()];

    // Without passwords: nothing secret in the file.
    let plain = ops::export_data_sources(
        &src,
        ids.clone(),
        SourceExportOptions::default(),
        None,
        "DataTrip".into(),
    )
    .await
    .unwrap();
    assert!(!plain.encrypted && plain.passwords_included == 0);
    let plain = plain.text;
    assert!(!plain.contains("prod-pw") && !plain.contains("sasl\"") && !plain.contains("\"reg\""));
    // Too short a passphrase is refused.
    assert!(ops::export_data_sources(
        &src,
        ids.clone(),
        SourceExportOptions::default(),
        Some("short".into()),
        "DataTrip".into()
    )
    .await
    .is_err());
    let enc = ops::export_data_sources(
        &src,
        ids,
        SourceExportOptions::default(),
        Some("long passphrase".into()),
        "DataTrip".into(),
    )
    .await
    .unwrap();
    assert!(enc.encrypted);
    assert_eq!(enc.passwords_included, 3);
    assert_eq!(
        (
            enc.sources_with_passwords,
            enc.no_saved_password,
            enc.unreadable
        ),
        (2, 0, 0)
    );
    let enc = enc.text;
    assert!(!enc.contains("prod-pw"));

    let dst_dir = temp_dir();
    let dst = hosted_state(&dst_dir).await;
    let existing = dst
        .store
        .save_connection(pg("Events", "elsewhere"), None, None)
        .await
        .unwrap();

    // Wrong passphrase: clear error, nothing written.
    let e = ops::import_sources_preview(&dst, enc.clone(), Some("wrong passphrase".into()), true)
        .await
        .unwrap_err();
    assert!(e.message.contains("passphrase"));
    assert!(ops::import_plan(
        &dst,
        enc.clone(),
        Some("wrong passphrase".into()),
        true,
        vec![],
        FolderMode::Keep
    )
    .await
    .is_err());
    // Without its passphrase (the dialog's explicit “Import without passwords”) nothing secret is planned.
    let bare = ops::import_plan(&dst, enc.clone(), None, true, vec![], FolderMode::Keep)
        .await
        .unwrap();
    assert!(bare.writes.iter().all(|w| w.secrets.count() == 0));
    assert_eq!(dst.store.list_connections().await.unwrap().len(), 1);

    let preview =
        ops::import_sources_preview(&dst, enc.clone(), Some("long passphrase".into()), true)
            .await
            .unwrap();
    assert!(preview.encrypted && preview.unlocked);
    assert_eq!(preview.sealed, 3);
    assert_eq!(preview.rows[0].status, RowStatus::New);
    assert_eq!(preview.rows[1].status, RowStatus::Diff);
    assert_eq!(preview.rows[1].both_name, "Events (imported)");

    let plan = ops::import_plan(
        &dst,
        enc.clone(),
        Some("long passphrase".into()),
        true,
        vec![],
        FolderMode::Keep,
    )
    .await
    .unwrap();
    let out = ops::import_commit(&dst, plan).await.unwrap();
    assert_eq!(
        (
            out.added,
            out.kept_both,
            out.replaced,
            out.skipped,
            out.secrets_saved
        ),
        (1, 1, 0, 0, 3)
    );
    let list = dst.store.list_connections().await.unwrap();
    assert_eq!(list.len(), 3);
    let prod = list
        .iter()
        .find(|c| c.name == "Payment Production")
        .unwrap();
    assert!(is_prod(prod), "production markers preserved");
    assert_ne!(prod.id, a.id, "imported sources get new ids");
    assert_eq!(
        dst.store.connection_password(prod).as_deref(),
        Some("prod-pw")
    );
    let ev = list.iter().find(|c| c.name == "Events (imported)").unwrap();
    assert_eq!(dst.store.connection_password(ev).as_deref(), Some("sasl"));
    assert_eq!(dst.store.get_registry_secret(ev).as_deref(), Some("reg"));
    assert_eq!(
        dst.store.connection_password(&existing),
        None,
        "the existing source is untouched"
    );
    assert!(dst.sessions.count() == 0, "import never connects");

    // Importing again: identical rows are skipped by default.
    let again = ops::import_plan(&dst, plain.clone(), None, true, vec![], FolderMode::Keep)
        .await
        .unwrap();
    assert_eq!(again.skipped, 1);
    // Hosted policy off: secrets are ignored, rows still import.
    let blocked =
        ops::import_sources_preview(&dst, enc.clone(), Some("long passphrase".into()), false)
            .await
            .unwrap();
    assert!(blocked.secrets_blocked && !blocked.unlocked);

    // Replace keeps the target id and its PROD flag; a secret does not follow to a new host.
    let mut moved: serde_json::Value = serde_json::from_str(&plain).unwrap();
    moved["dataSources"][0]["host"] = "pay-prod-2".into();
    moved["dataSources"][0]["production"] = serde_json::Value::Null;
    let plan = ops::import_plan(
        &dst,
        moved.to_string(),
        None,
        true,
        vec![
            ImportChoice {
                index: 0,
                action: RowAction::Replace,
            },
            ImportChoice {
                index: 1,
                action: RowAction::Skip,
            },
        ],
        FolderMode::Keep,
    )
    .await
    .unwrap();
    let out = ops::import_commit(&dst, plan).await.unwrap();
    assert_eq!(out.replaced, 1);
    let replaced = dst.store.get_connection(&prod.id).await.unwrap();
    assert_eq!(replaced.host.as_deref(), Some("pay-prod-2"));
    assert!(is_prod(&replaced));
    assert_eq!(dst.store.connection_password(&replaced), None);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn passwords_on_but_none_saved_exports_a_plain_file_and_says_so() {
    let dir = temp_dir();
    let state = hosted_state(&dir).await;
    let a = state
        .store
        .save_connection(pg("A", "h1"), None, None)
        .await
        .unwrap();
    let b = state
        .store
        .save_connection(pg("B", "h2"), None, None)
        .await
        .unwrap();
    let r = ops::export_data_sources(
        &state,
        vec![a.id, b.id],
        SourceExportOptions::default(),
        Some("long passphrase".into()),
        "DataTrip".into(),
    )
    .await
    .unwrap();
    assert!(!r.encrypted);
    assert_eq!(r.passwords_included, 0);
    assert_eq!(r.no_saved_password, 2);
    assert!(!r.text.contains("encryption"));
    // and it imports without a passphrase
    let dst_dir = temp_dir();
    let dst = hosted_state(&dst_dir).await;
    let preview = ops::import_sources_preview(&dst, r.text, None, true)
        .await
        .unwrap();
    assert!(!preview.encrypted);
    assert_eq!(preview.rows.len(), 2);
}
