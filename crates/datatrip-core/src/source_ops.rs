//! Data source Duplicate / Export / Import (board AF · Explorer tree). The file format, validation and import
//! planning are pure (`source_transfer.rs`, `source_crypto.rs`); this module reads the store and writes the result.
//!
//! Secrets: a duplicate copies a saved secret only when asked, and always into a NEW entry of its own (OS keychain
//! user "<new id>" / "<new id>:sentinel" / "<new id>:registry" on desktop, the copy's own record in the hosted
//! encrypted store), so deleting or changing one never affects the other. SSH and Vault configurations are shared
//! references and are reused, never copied; a per-connection Vault token is never copied. Nothing here logs a secret.
//! Import only writes configuration: it never connects and never runs anything.

use crate::error::{AppError, AppResult};
use crate::model::ConnectionConfig;
use crate::source_crypto as sc;
use crate::source_transfer::{
    self as st, ExportInput, ImportChoice, ImportOutcome, ImportPreview, ParsedFile, RowAction,
    Secrets, SourceExportOptions,
};
use crate::AppState;

pub use st::{FolderMode, TransferPolicy};

/// The data source's saved secrets (password / SASL password, sentinel password, registry secret), reading only the
/// kinds it can have, and telling "nothing saved" from "saved but the keychain refused" (0.7.1).
fn read_secrets(state: &AppState, config: &ConnectionConfig) -> st::ReadSummary {
    let reads = state
        .store
        .read_secrets(config, st::expected_secrets(config));
    st::summarize_reads(config, reads)
}

fn clean_name(name: &str) -> AppResult<String> {
    let name = name.trim();
    if !st::valid_name(name) {
        return Err(AppError::new(
            "Enter a name (no line breaks, at most 512 bytes).",
        ));
    }
    Ok(name.to_owned())
}

/// Duplicate…: a copy with a new id, name and folder. Production safeguards, SSH / Vault references and every other
/// setting are kept. `copy_secrets`: also copy the saved secrets into separate entries for the copy (default off:
/// the copy asks for its password on the first connect).
pub async fn duplicate_connection(
    state: &AppState,
    id: String,
    name: String,
    folder: Option<String>,
    copy_secrets: bool,
) -> AppResult<st::DuplicateResult> {
    let original = state.store.get_connection(&id).await?;
    let mut copy = original.clone();
    copy.id = String::new();
    copy.name = clean_name(&name)?;
    copy.folder = match folder.as_deref().map(str::trim) {
        None | Some("") => None,
        Some(f) if st::valid_name(f) => Some(f.to_owned()),
        Some(_) => return Err(AppError::new("The folder name is not valid.")),
    };
    let read = if copy_secrets {
        read_secrets(state, &original)
    } else {
        st::ReadSummary::default()
    };
    let secrets = read.secrets;
    let saved = crate::commands::save_connection(
        state,
        copy,
        st::nonempty(&secrets.password),
        st::nonempty(&secrets.sentinel),
    )
    .await?;
    if let Some(registry) = st::nonempty(&secrets.registry) {
        state.store.set_registry_secret(&saved.id, &registry)?;
    }
    let report = st::ExportReport::from_summaries(&[st::ReadSummary {
        secrets: secrets.clone(),
        no_saved_password: read.no_saved_password,
        unreadable: read.unreadable,
    }]);
    Ok(st::DuplicateResult {
        config: saved,
        secrets_copied: secrets.count(),
        no_saved_password: report.no_saved_password > 0,
        unreadable_reason: report.unreadable_reason,
    })
}

/// Export…: the file text (the frontend saves or downloads it). `passphrase`: Some = include the saved passwords,
/// sealed with it; None = no secrets at all.
pub async fn export_data_sources(
    state: &AppState,
    ids: Vec<String>,
    options: SourceExportOptions,
    passphrase: Option<String>,
    exported_by: String,
) -> AppResult<st::ExportResult> {
    if ids.len() > st::MAX_SOURCES {
        return Err(AppError::new("Too many data sources selected."));
    }
    if let Some(p) = &passphrase {
        sc::check_passphrase(p)?;
    }
    let all = state.store.list_connections().await?;
    let mut sources = Vec::with_capacity(ids.len());
    let mut summaries = Vec::new();
    for id in &ids {
        let config = all
            .iter()
            .find(|c| &c.id == id)
            .ok_or_else(|| AppError::new("A selected data source no longer exists."))?
            .clone();
        let secrets = if passphrase.is_some() {
            let read = read_secrets(state, &config);
            let secrets = read.secrets.clone();
            summaries.push(read);
            secrets
        } else {
            Secrets::default()
        };
        sources.push((config, secrets));
    }
    let layout = state.profiles.get_layout().await?;
    let ssh = state.profiles.list_ssh().await?;
    let vault = state.profiles.list_vault().await?;
    let exported_by = exported_by
        .chars()
        .filter(|c| !c.is_control())
        .take(80)
        .collect::<String>();
    let exported_at = chrono::Utc::now().format("%Y-%m-%dT%H:%M:%SZ").to_string();
    let report = st::ExportReport::from_summaries(&summaries);
    let built = tokio::task::spawn_blocking(move || {
        let key = match passphrase {
            None => None,
            Some(p) => {
                let salt = sc::random_salt();
                let key = sc::derive(&p, &salt, sc::EXPORT_LOG_N, sc::KDF_R, sc::KDF_P)?;
                let enc = st::Encryption {
                    kdf: "scrypt".into(),
                    log_n: sc::EXPORT_LOG_N,
                    r: sc::KDF_R,
                    p: sc::KDF_P,
                    salt: hex::encode(salt),
                    cipher: "aes-256-gcm".into(),
                    check: sc::make_check(&key)?,
                };
                Some((key, enc))
            }
        };
        st::build_export(
            &ExportInput {
                sources: &sources,
                folders: &layout.folders,
                ssh: &ssh,
                vault: &vault,
                options,
                exported_by: if exported_by.is_empty() {
                    "DataTrip"
                } else {
                    &exported_by
                },
                exported_at: &exported_at,
            },
            key.as_ref().map(|(k, e)| (k, e.clone())),
        )
    })
    .await
    .map_err(|_| AppError::new("Export failed."))??;
    Ok(st::ExportResult {
        encrypted: built.sealed > 0,
        passwords_included: built.sealed,
        text: built.text,
        sources_with_passwords: report.sources_with_passwords,
        no_saved_password: report.no_saved_password,
        unreadable: report.unreadable,
        unreadable_reason: report.unreadable_reason,
    })
}

/// Parses the file and opens its secrets (when a passphrase is given and `allow_secrets`).
async fn read_file(
    text: String,
    passphrase: Option<String>,
    allow_secrets: bool,
) -> AppResult<(ParsedFile, Vec<Secrets>, bool)> {
    tokio::task::spawn_blocking(move || {
        let file = st::parse(&text)?;
        let n = file.sources.len();
        let use_secrets = allow_secrets && file.encryption.is_some();
        match passphrase.filter(|p| !p.is_empty()) {
            Some(p) if use_secrets => {
                let secrets = st::decrypt(&file, &p)?;
                Ok((file, secrets, true))
            }
            _ => Ok((file, vec![Secrets::default(); n], false)),
        }
    })
    .await
    .map_err(|_| AppError::new("Could not read the file."))?
}

/// Import, step 1: reads and validates the file and sorts every data source (new / identical / same name with
/// other settings). Writes nothing. A wrong passphrase is an error.
pub async fn import_sources_preview(
    state: &AppState,
    text: String,
    passphrase: Option<String>,
    allow_secrets: bool,
) -> AppResult<ImportPreview> {
    let (file, _, unlocked) = read_file(text, passphrase, allow_secrets).await?;
    let existing = state.store.list_connections().await?;
    let ssh = state.profiles.list_ssh().await?;
    let vault = state.profiles.list_vault().await?;
    Ok(ImportPreview {
        version: file.version,
        exported_by: file.exported_by.clone(),
        exported_at: file.exported_at.clone(),
        encrypted: file.encryption.is_some(),
        sealed: file.sealed_count(),
        unlocked,
        secrets_blocked: !allow_secrets && file.encryption.is_some(),
        rows: st::classify(&file, &existing, &ssh, &vault),
    })
}

/// Import, step 2 (planning): re-reads the file against the current state. Hosted callers validate the planned
/// configurations (`plan.writes`, `plan.new_ssh`) before `import_commit`.
pub async fn import_plan(
    state: &AppState,
    text: String,
    passphrase: Option<String>,
    allow_secrets: bool,
    choices: Vec<ImportChoice>,
    folder_mode: FolderMode,
) -> AppResult<st::ImportPlan> {
    // No passphrase = import without passwords (the dialog asks for it, or for an explicit “without passwords”).
    let (file, secrets, _) = read_file(text, passphrase, allow_secrets).await?;
    let existing = state.store.list_connections().await?;
    let ssh = state.profiles.list_ssh().await?;
    let vault = state.profiles.list_vault().await?;
    let layout = state.profiles.get_layout().await?;
    let mut folders: Vec<String> = existing.iter().filter_map(|c| c.folder.clone()).collect();
    folders.extend(layout.folders.iter().map(|f| f.name.clone()));
    st::plan(
        &file,
        &secrets,
        &existing,
        &ssh,
        &vault,
        &folders,
        &choices,
        folder_mode,
    )
}

/// Import, step 3: writes the planned data sources (and the SSH / Vault configurations they need). Never connects.
pub async fn import_commit(state: &AppState, plan: st::ImportPlan) -> AppResult<ImportOutcome> {
    if state.store.is_hosted() {
        let have = state.store.list_connections().await?.len();
        let adding = plan
            .writes
            .iter()
            .filter(|w| w.action != RowAction::Replace)
            .count();
        if have + adding > 100 {
            return Err(AppError::new(format!(
                "This workspace can hold 100 data sources; importing {adding} would exceed that. Nothing was imported."
            )));
        }
    }
    let mut out = ImportOutcome {
        skipped: plan.skipped,
        folders: plan.new_folders,
        ..ImportOutcome::default()
    };
    for p in plan.new_ssh {
        state.profiles.save_ssh(p, None).await?;
        out.ssh_added += 1;
    }
    for p in plan.new_vault {
        state.profiles.save_vault(p, None).await?;
        out.vault_added += 1;
    }
    for w in plan.writes {
        let given = |s: &Option<String>| st::nonempty(s);
        // Replace: a secret saved for the old destination never follows the data source to a new one.
        let (password, sentinel) = match &w.replaces {
            Some(old) if !crate::store::same_destination(old, &w.config) => (
                Some(given(&w.secrets.password).unwrap_or_default()),
                Some(given(&w.secrets.sentinel).unwrap_or_default()),
            ),
            _ => (given(&w.secrets.password), given(&w.secrets.sentinel)),
        };
        let clear_registry = w.replaces.as_ref().is_some_and(|old| {
            crate::store::registry_destination(old) != crate::store::registry_destination(&w.config)
        });
        let saved = crate::commands::save_connection(state, w.config, password, sentinel).await?;
        if let Some(r) = given(&w.secrets.registry) {
            state.store.set_registry_secret(&saved.id, &r)?;
        } else if clear_registry {
            state.store.set_registry_secret(&saved.id, "")?;
        }
        out.secrets_saved += w.secrets.count();
        match w.action {
            RowAction::Add => out.added += 1,
            RowAction::Both => out.kept_both += 1,
            RowAction::Replace => out.replaced += 1,
            RowAction::Skip => {}
        }
        out.ids.push(saved.id);
    }
    Ok(out)
}

/// Desktop policy: everything allowed (the hosted adapter answers from the instance configuration).
pub fn desktop_policy() -> TransferPolicy {
    TransferPolicy {
        password_export: true,
    }
}
