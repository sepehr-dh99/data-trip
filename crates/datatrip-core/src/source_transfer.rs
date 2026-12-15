//! Data source export file (`*.datatrip-sources.json`, format "datatrip.data-sources" version 1) and the import
//! plan (board AF · Explorer tree, CONTRACT.md "v0.26 — data source duplicate / export / import").
//!
//! No I/O: building the file, strict parsing / validation, classifying rows against the existing data sources and
//! planning the writes. `source_ops.rs` reads the store and performs the writes. The file never carries a plain-text
//! secret: passwords are left out, or (opt-in) sealed with `source_crypto` under a passphrase.

use crate::error::{AppError, AppResult};
use crate::model::{ConnectionConfig, Driver, FolderMeta, SshProfile, VaultProfile};
use crate::source_crypto as sc;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::collections::{HashMap, HashSet};

pub const FORMAT: &str = "datatrip.data-sources";
pub const VERSION: u64 = 1;
pub const FILE_SUFFIX: &str = ".datatrip-sources.json";
pub const MAX_FILE_BYTES: usize = 4 * 1024 * 1024;
pub const MAX_SOURCES: usize = 500;
pub const MAX_PROFILES: usize = 200;
pub const MAX_FOLDERS: usize = 500;
/// Same bounds as the hosted connection validation.
pub const MAX_NAME_BYTES: usize = 512;
pub const MAX_ENTRY_BYTES: usize = 64 * 1024;
pub const IMPORTED_FOLDER: &str = "Imported";
const PLAIN_PASSWORD: &str =
    "contains a plain-text password. DataTrip only imports encrypted passwords.";

/// (file key, AAD kind) of the sealed secrets a data source entry may carry.
const SECRET_KEYS: [(&str, &str); 3] = [
    ("passwordEnc", "password"),
    ("sentinelPasswordEnc", "sentinel"),
    ("registrySecretEnc", "registry"),
];
const TOP_KEYS: [&str; 9] = [
    "format",
    "version",
    "exportedBy",
    "exportedAt",
    "encryption",
    "folders",
    "sshProfiles",
    "vaultProfiles",
    "dataSources",
];

// ---------------------------------------------------------------------------------------------- wire types

/// What goes into the file besides the always-included connection settings.
#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SourceExportOptions {
    /// Folder, colour and icon of each data source, and the folders' colour / icon.
    #[serde(default = "yes")]
    pub folders: bool,
    /// Visible databases / schemas.
    #[serde(default = "yes")]
    pub scope: bool,
    /// Production safeguards (PROD tag, write confirmation, type-the-name-to-DROP).
    #[serde(default = "yes")]
    pub production: bool,
    /// SSH and Vault configurations the data sources use (hosts, paths, key file locations; never secrets).
    #[serde(default = "yes")]
    pub profiles: bool,
}

fn yes() -> bool {
    true
}

impl Default for SourceExportOptions {
    fn default() -> Self {
        Self {
            folders: true,
            scope: true,
            production: true,
            profiles: true,
        }
    }
}

/// `encryption` block, present only when the file carries sealed passwords.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Encryption {
    /// "scrypt"
    pub kdf: String,
    pub log_n: u8,
    pub r: u32,
    pub p: u32,
    /// 16 bytes, hex.
    pub salt: String,
    /// "aes-256-gcm"
    pub cipher: String,
    /// A sealed constant: a wrong passphrase is reported before anything else.
    pub check: String,
}

/// Plain-text secrets of one data source (in memory only; never serialized).
#[derive(Clone, Default)]
pub struct Secrets {
    pub password: Option<String>,
    pub sentinel: Option<String>,
    pub registry: Option<String>,
}

impl std::fmt::Debug for Secrets {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "Secrets({} set)", self.count())
    }
}

impl Secrets {
    pub fn count(&self) -> usize {
        [&self.password, &self.sentinel, &self.registry]
            .iter()
            .filter(|s| s.as_deref().is_some_and(|s| !s.is_empty()))
            .count()
    }
    fn get(&self, kind: &str) -> Option<&str> {
        match kind {
            "password" => self.password.as_deref(),
            "sentinel" => self.sentinel.as_deref(),
            _ => self.registry.as_deref(),
        }
        .filter(|s| !s.is_empty())
    }
    fn set(&mut self, kind: &str, value: String) {
        match kind {
            "password" => self.password = Some(value),
            "sentinel" => self.sentinel = Some(value),
            _ => self.registry = Some(value),
        }
    }
}

/// One data source read from a file: its settings and its sealed secrets (file key → sealed value).
#[derive(Debug, Clone)]
pub struct FileSource {
    pub config: ConnectionConfig,
    pub sealed: Vec<(&'static str, String)>,
}

#[derive(Debug, Clone)]
pub struct ParsedFile {
    pub version: u64,
    pub exported_by: Option<String>,
    pub exported_at: Option<String>,
    pub encryption: Option<Encryption>,
    pub folders: Vec<FolderMeta>,
    pub ssh: Vec<SshProfile>,
    pub vault: Vec<VaultProfile>,
    pub sources: Vec<FileSource>,
}

impl ParsedFile {
    pub fn sealed_count(&self) -> usize {
        self.sources.iter().map(|s| s.sealed.len()).sum()
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum RowStatus {
    /// No data source of that name.
    New,
    /// Same name and same type, host, port, database and user (or file).
    Same,
    /// Same name, other settings.
    Diff,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum RowAction {
    Add,
    Skip,
    Both,
    Replace,
}

/// How a data source's SSH / Vault configuration reference resolves on import.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfileUse {
    pub name: String,
    /// "adds" (new configuration of that name), "uses" (yours, identical), "differs" (yours is kept, its
    /// settings differ from the file's), "missing" (not in the file and not here: the reference is dropped).
    pub kind: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportRow {
    pub index: usize,
    pub name: String,
    pub driver: Driver,
    pub target: String,
    pub production: bool,
    pub folder: Option<String>,
    pub status: RowStatus,
    /// Diff: the first differing setting ("type", "file", "host", "port", "database", "user").
    pub differs: Option<String>,
    pub existing_id: Option<String>,
    pub existing_production: bool,
    /// Default action (Same → skip, Diff → both, New → add).
    pub action: RowAction,
    /// Name used by "Keep both", e.g. "Payment Stage (imported)".
    pub both_name: String,
    /// Sealed secrets of this row in the file.
    pub secrets: usize,
    pub ssh: Option<ProfileUse>,
    pub vault: Option<ProfileUse>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportPreview {
    pub version: u64,
    pub exported_by: Option<String>,
    pub exported_at: Option<String>,
    /// The file carries sealed passwords.
    pub encrypted: bool,
    /// Sealed secrets in the file.
    pub sealed: usize,
    /// The passphrase was given and accepted.
    pub unlocked: bool,
    /// Hosted: the instance policy does not allow password transfer; secrets in the file are ignored.
    pub secrets_blocked: bool,
    pub rows: Vec<ImportRow>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportChoice {
    pub index: usize,
    pub action: RowAction,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum FolderMode {
    /// Folders from the file.
    #[default]
    Keep,
    /// Everything into "Imported".
    One,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportOutcome {
    pub added: usize,
    pub kept_both: usize,
    pub replaced: usize,
    pub skipped: usize,
    pub secrets_saved: usize,
    pub ssh_added: usize,
    pub vault_added: usize,
    /// Folder colours / icons from the file for folders that are new here (the explorer adds them to its layout).
    pub folders: Vec<FolderMeta>,
    /// Ids of the data sources written (added, kept or replaced), in file order.
    pub ids: Vec<String>,
}

/// Hosted policy shown by the dialogs (desktop: everything allowed).
#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TransferPolicy {
    /// Saved passwords may be exported (encrypted) and imported.
    pub password_export: bool,
}

// ---------------------------------------------------------------------------------------------- names

fn bad_char(c: char) -> bool {
    (c.is_control() && c != '\t') || matches!(c, '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}')
}

/// A data source / folder / profile name from a file: trimmed, not empty, bounded, no control or bidi-override
/// characters. Quotes, markup, SQL and any other text are fine (the UI renders names as text).
pub fn valid_name(name: &str) -> bool {
    let t = name.trim();
    !t.is_empty() && t.len() <= MAX_NAME_BYTES && !t.chars().any(bad_char)
}

/// "<name> (imported)", then "<name> (imported 2)", … — the first that is not taken.
pub fn imported_name(name: &str, taken: &HashSet<String>) -> String {
    let mut n = 1;
    loop {
        let candidate = if n == 1 {
            format!("{name} (imported)")
        } else {
            format!("{name} (imported {n})")
        };
        if !taken.contains(&candidate) {
            return candidate;
        }
        n += 1;
    }
}

/// Host / file / sentinels of a data source, for the import table.
pub fn target_of(c: &ConnectionConfig) -> String {
    if c.driver == Driver::Sqlite {
        return c.file_path.clone().unwrap_or_default();
    }
    if let Some(r) = c
        .redis
        .as_ref()
        .filter(|r| c.driver == Driver::Redis && r.mode == crate::model::RedisMode::Sentinel)
    {
        return r.sentinels.join(", ");
    }
    let host = c.host.clone().unwrap_or_default();
    match c.port {
        Some(p) => format!("{host}:{p}"),
        None => host,
    }
}

/// The first setting that makes two same-name data sources different (None = identical for import).
pub fn first_difference(file: &ConnectionConfig, here: &ConnectionConfig) -> Option<&'static str> {
    if file.driver != here.driver {
        return Some("type");
    }
    if file.file_path != here.file_path {
        return Some("file");
    }
    if file.host != here.host {
        return Some("host");
    }
    if file.port != here.port {
        return Some("port");
    }
    if file.database != here.database {
        return Some("database");
    }
    if file.username != here.username {
        return Some("user");
    }
    None
}

fn is_prod(c: &ConnectionConfig) -> bool {
    c.production.as_ref().is_some_and(|p| p.enabled)
}

// ---------------------------------------------------------------------------------------------- export

pub struct ExportInput<'a> {
    pub sources: &'a [(ConnectionConfig, Secrets)],
    /// Folder appearance from the explorer layout.
    pub folders: &'a [FolderMeta],
    pub ssh: &'a [SshProfile],
    pub vault: &'a [VaultProfile],
    pub options: SourceExportOptions,
    pub exported_by: &'a str,
    pub exported_at: &'a str,
}

/// The file text and how many secrets were sealed into it.
#[derive(Debug, Clone)]
pub struct ExportBuilt {
    pub text: String,
    pub sealed: usize,
}

/// Builds the file text. `key`: Some only when the user opted in to passwords (they are sealed with it). When no
/// secret ends up in the file, no `encryption` header is written either: the result is a plain file (0.7.1 fix).
pub fn build_export(
    input: &ExportInput<'_>,
    key: Option<(&sc::SecretKey, Encryption)>,
) -> AppResult<ExportBuilt> {
    let key = key.filter(|_| input.sources.iter().any(|(_, s)| s.count() > 0));
    let mut sealed_count = 0;
    if input.sources.is_empty() {
        return Err(AppError::new("Choose at least one data source to export."));
    }
    if input.sources.len() > MAX_SOURCES {
        return Err(AppError::new(format!(
            "Export at most {MAX_SOURCES} data sources at a time."
        )));
    }
    let o = input.options;
    let mut entries = Vec::with_capacity(input.sources.len());
    let mut used_folders: Vec<String> = Vec::new();
    let mut used_ssh: Vec<&str> = Vec::new();
    let mut used_vault: Vec<&str> = Vec::new();
    for (config, secrets) in input.sources {
        let mut c = config.clone();
        if !o.folders {
            c.folder = None;
            c.color = None;
            c.icon = None;
        }
        if !o.scope {
            c.scope = None;
        }
        if !o.production {
            c.production = None;
        }
        if let Some(f) = c.folder.as_deref().map(str::trim).filter(|f| !f.is_empty()) {
            if !used_folders.iter().any(|u| u == f) {
                used_folders.push(f.to_owned());
            }
        }
        if let Some(id) = config.ssh_profile_id.as_deref().filter(|s| !s.is_empty()) {
            used_ssh.push(id);
        }
        if let Some(id) = config
            .vault
            .as_ref()
            .and_then(|v| v.profile_id.as_deref())
            .filter(|s| !s.is_empty())
        {
            used_vault.push(id);
        }
        let mut obj = match serde_json::to_value(&c)? {
            Value::Object(m) => m,
            _ => return Err(AppError::new("Could not write a data source.")),
        };
        obj.remove("id");
        obj.insert("password".into(), Value::Null);
        if let Some((k, _)) = &key {
            for (file_key, kind) in SECRET_KEYS {
                if let Some(secret) = secrets.get(kind) {
                    let sealed = sc::seal(k, &sc::secret_aad(&c.name, kind), secret)?;
                    obj.insert(file_key.into(), Value::String(sealed));
                    sealed_count += 1;
                }
            }
        }
        entries.push(Value::Object(obj));
    }
    let mut top = Map::new();
    top.insert("format".into(), FORMAT.into());
    top.insert("version".into(), VERSION.into());
    top.insert("exportedBy".into(), input.exported_by.into());
    top.insert("exportedAt".into(), input.exported_at.into());
    if let Some((_, enc)) = key {
        top.insert("encryption".into(), serde_json::to_value(enc)?);
    }
    if o.folders {
        let folders: Vec<FolderMeta> = used_folders
            .iter()
            .map(|name| {
                input
                    .folders
                    .iter()
                    .find(|f| &f.name == name)
                    .cloned()
                    .unwrap_or(FolderMeta {
                        name: name.clone(),
                        color: None,
                        icon: None,
                    })
            })
            .collect();
        top.insert("folders".into(), serde_json::to_value(folders)?);
    }
    if o.profiles {
        let ssh: Vec<&SshProfile> = input
            .ssh
            .iter()
            .filter(|p| used_ssh.contains(&p.id.as_str()))
            .collect();
        let vault: Vec<&VaultProfile> = input
            .vault
            .iter()
            .filter(|p| used_vault.contains(&p.id.as_str()))
            .collect();
        top.insert("sshProfiles".into(), serde_json::to_value(ssh)?);
        top.insert("vaultProfiles".into(), serde_json::to_value(vault)?);
    }
    top.insert("dataSources".into(), Value::Array(entries));
    let mut text = serde_json::to_string_pretty(&Value::Object(top))?;
    text.push('\n');
    Ok(ExportBuilt {
        text,
        sealed: sealed_count,
    })
}

// ---------------------------------------------------------------------------------------------- parse

fn invalid(msg: impl Into<String>) -> AppError {
    AppError::new(msg)
}

/// The first key of `input` (recursively) that did not survive deserializing and serializing again: a field this
/// version does not know. `parsed` is the re-serialized value.
pub fn unknown_key(input: &Value, parsed: &Value, path: &str) -> Option<String> {
    match (input, parsed) {
        (Value::Object(a), Value::Object(b)) => {
            for (k, v) in a {
                let here = if path.is_empty() {
                    k.clone()
                } else {
                    format!("{path}.{k}")
                };
                match b.get(k) {
                    None => return Some(here),
                    Some(w) => {
                        if let Some(found) = unknown_key(v, w, &here) {
                            return Some(found);
                        }
                    }
                }
            }
            None
        }
        (Value::Array(a), Value::Array(b)) => a
            .iter()
            .zip(b.iter())
            .enumerate()
            .find_map(|(i, (v, w))| unknown_key(v, w, &format!("{path}[{i}]"))),
        _ => None,
    }
}

/// Deserializes one strict object: unknown fields (at any depth) are refused.
fn strict<T: Serialize + serde::de::DeserializeOwned>(value: &Value, what: &str) -> AppResult<T> {
    if !value.is_object() {
        return Err(invalid(format!("{what} is not an object.")));
    }
    let parsed: T =
        serde_json::from_value(value.clone()).map_err(|e| invalid(format!("{what}: {e}")))?;
    let again = serde_json::to_value(&parsed)?;
    if let Some(key) = unknown_key(value, &again, "") {
        return Err(invalid(format!("{what}: unknown field “{key}”.")));
    }
    Ok(parsed)
}

fn list<'a>(top: &'a Map<String, Value>, key: &str, max: usize) -> AppResult<&'a [Value]> {
    match top.get(key) {
        None | Some(Value::Null) => Ok(&[]),
        Some(Value::Array(items)) if items.len() <= max => Ok(items),
        Some(Value::Array(_)) => Err(invalid(format!("“{key}” has more than {max} entries."))),
        Some(_) => Err(invalid(format!("“{key}” is not a list."))),
    }
}

fn opt_text(top: &Map<String, Value>, key: &str) -> AppResult<Option<String>> {
    match top.get(key) {
        None | Some(Value::Null) => Ok(None),
        Some(Value::String(s)) if s.len() <= 200 && !s.chars().any(bad_char) => Ok(Some(s.clone())),
        Some(_) => Err(invalid(format!("“{key}” is not valid."))),
    }
}

fn check_encryption(e: &Encryption) -> AppResult<()> {
    let salt_ok = e.salt.len() == sc::SALT_LEN * 2 && hex::decode(&e.salt).is_ok();
    if e.kdf != "scrypt" || e.cipher != "aes-256-gcm" {
        return Err(invalid(
            "This file uses an encryption this version of DataTrip does not support.",
        ));
    }
    if !(sc::MIN_LOG_N..=sc::MAX_LOG_N).contains(&e.log_n)
        || e.r != sc::KDF_R
        || e.p != sc::KDF_P
        || !salt_ok
        || !sc::sealed_shape_ok(&e.check)
    {
        return Err(invalid("The file’s encryption settings are not valid."));
    }
    Ok(())
}

/// Reads and validates a data source file. Refuses: other formats, newer versions, unknown fields at any level,
/// unknown data source kinds or enum values, oversized files / lists / entries, invalid names, plain-text
/// passwords, sealed values without an `encryption` block, a SQLite source without a file (or another kind with
/// one), and duplicate SSH / Vault configuration ids.
pub fn parse(text: &str) -> AppResult<ParsedFile> {
    if text.len() > MAX_FILE_BYTES {
        return Err(invalid(
            "This file is larger than 4 MiB; it is not a data source export.",
        ));
    }
    let value: Value = serde_json::from_str(text.trim_start_matches('\u{feff}')).map_err(|e| {
        invalid(format!(
            "This file is not valid JSON (line {}, column {}).",
            e.line(),
            e.column()
        ))
    })?;
    let Value::Object(top) = value else {
        return Err(invalid("This is not a DataTrip data source file."));
    };
    if top.get("format").and_then(Value::as_str) != Some(FORMAT) {
        return Err(invalid("This is not a DataTrip data source file."));
    }
    let version = top
        .get("version")
        .and_then(Value::as_u64)
        .ok_or_else(|| invalid("The file has no format version."))?;
    if version > VERSION {
        return Err(invalid(format!(
            "This file was written by a newer DataTrip (format version {version}). Update DataTrip to import it."
        )));
    }
    if version != VERSION {
        return Err(invalid("Unsupported format version."));
    }
    if let Some(k) = top.keys().find(|k| !TOP_KEYS.contains(&k.as_str())) {
        return Err(invalid(format!("Unknown field “{k}” in the file.")));
    }
    let exported_by = opt_text(&top, "exportedBy")?;
    let exported_at = opt_text(&top, "exportedAt")?;
    let encryption = match top.get("encryption") {
        None | Some(Value::Null) => None,
        Some(v) => {
            let e: Encryption = serde_json::from_value(v.clone())
                .map_err(|_| invalid("The file’s encryption settings are not valid."))?;
            check_encryption(&e)?;
            Some(e)
        }
    };

    let mut folders = Vec::new();
    for (i, v) in list(&top, "folders", MAX_FOLDERS)?.iter().enumerate() {
        let f: FolderMeta = strict(v, &format!("Folder {}", i + 1))?;
        if !valid_name(&f.name)
            || f.color.as_ref().is_some_and(|c| c.len() > 64)
            || f.icon.as_ref().is_some_and(|c| c.len() > 64)
        {
            return Err(invalid(format!("Folder {} is not valid.", i + 1)));
        }
        folders.push(f);
    }
    let mut ssh = Vec::new();
    for (i, v) in list(&top, "sshProfiles", MAX_PROFILES)?.iter().enumerate() {
        let p: SshProfile = strict(v, &format!("SSH configuration {}", i + 1))?;
        if !valid_name(&p.name) || p.id.is_empty() || p.id.len() > 128 || p.host.trim().is_empty() {
            return Err(invalid(format!(
                "SSH configuration {} is not valid.",
                i + 1
            )));
        }
        if serde_json::to_vec(&p)?.len() > 16 * 1024 {
            return Err(invalid(format!(
                "SSH configuration {} is too large.",
                i + 1
            )));
        }
        if ssh.iter().any(|q: &SshProfile| q.id == p.id) {
            return Err(invalid(
                "Two SSH configurations in the file have the same id.",
            ));
        }
        ssh.push(p);
    }
    let mut vault = Vec::new();
    for (i, v) in list(&top, "vaultProfiles", MAX_PROFILES)?
        .iter()
        .enumerate()
    {
        let p: VaultProfile = strict(v, &format!("Vault profile {}", i + 1))?;
        if !valid_name(&p.name) || p.id.is_empty() || p.id.len() > 128 {
            return Err(invalid(format!("Vault profile {} is not valid.", i + 1)));
        }
        if serde_json::to_vec(&p)?.len() > 16 * 1024 {
            return Err(invalid(format!("Vault profile {} is too large.", i + 1)));
        }
        if vault.iter().any(|q: &VaultProfile| q.id == p.id) {
            return Err(invalid("Two Vault profiles in the file have the same id."));
        }
        vault.push(p);
    }

    let entries = match top.get("dataSources") {
        Some(Value::Array(items)) if items.len() <= MAX_SOURCES => items,
        Some(Value::Array(_)) => {
            return Err(invalid(format!(
                "The file has more than {MAX_SOURCES} data sources."
            )))
        }
        _ => return Err(invalid("The file has no “dataSources” list.")),
    };
    let mut sources = Vec::with_capacity(entries.len());
    for (i, v) in entries.iter().enumerate() {
        let what = format!("Data source {}", i + 1);
        let Value::Object(obj) = v else {
            return Err(invalid(format!("{what} is not an object.")));
        };
        if serde_json::to_vec(v)?.len() > MAX_ENTRY_BYTES {
            return Err(invalid(format!("{what} is too large.")));
        }
        let mut obj = obj.clone();
        if !matches!(obj.remove("password"), None | Some(Value::Null)) {
            return Err(invalid(format!("{what} {PLAIN_PASSWORD}")));
        }
        let mut sealed = Vec::new();
        for (file_key, _) in SECRET_KEYS {
            match obj.remove(file_key) {
                None | Some(Value::Null) => {}
                Some(Value::String(s)) if sc::sealed_shape_ok(&s) => sealed.push((file_key, s)),
                Some(_) => return Err(invalid(format!("{what}: “{file_key}” is not valid."))),
            }
        }
        if !sealed.is_empty() && encryption.is_none() {
            return Err(invalid(format!(
                "{what} has an encrypted password but the file has no encryption settings."
            )));
        }
        let mut config: ConnectionConfig = strict(&Value::Object(obj), &what)?;
        config.id = String::new();
        let name = config.name.trim().to_owned();
        if !valid_name(&name) {
            return Err(invalid(format!("{what} has an empty or invalid name.")));
        }
        config.name = name;
        let has_file = config
            .file_path
            .as_deref()
            .is_some_and(|p| !p.trim().is_empty());
        if has_file != (config.driver == Driver::Sqlite) {
            return Err(invalid(format!(
                "{what} (“{}”): a SQLite data source needs a file, other kinds must not have one.",
                config.name
            )));
        }
        if let Some(f) = config.folder.as_deref() {
            if f.trim().is_empty() {
                config.folder = None;
            } else if !valid_name(f) {
                return Err(invalid(format!("{what} has an invalid folder name.")));
            }
        }
        sources.push(FileSource { config, sealed });
    }
    // 0.7.0 wrote the header even when no secret was sealed: such a file imports as one without passwords (there is
    // nothing to decrypt, so no passphrase is asked). The header itself was still validated above.
    let encryption = encryption.filter(|_| sources.iter().any(|s| !s.sealed.is_empty()));
    Ok(ParsedFile {
        version,
        exported_by,
        exported_at,
        encryption,
        folders,
        ssh,
        vault,
        sources,
    })
}

/// Derives the key and opens every sealed secret: all or nothing (any failure = wrong passphrase).
pub fn decrypt(file: &ParsedFile, passphrase: &str) -> AppResult<Vec<Secrets>> {
    let Some(enc) = &file.encryption else {
        return Ok(vec![Secrets::default(); file.sources.len()]);
    };
    let salt = hex::decode(&enc.salt).map_err(|_| sc::wrong_passphrase())?;
    let key = sc::derive(passphrase, &salt, enc.log_n, enc.r, enc.p)?;
    sc::verify_check(&key, &enc.check)?;
    let mut out = Vec::with_capacity(file.sources.len());
    for s in &file.sources {
        let mut secrets = Secrets::default();
        for (file_key, sealed) in &s.sealed {
            let kind = SECRET_KEYS
                .iter()
                .find(|(k, _)| k == file_key)
                .map(|(_, kind)| *kind)
                .unwrap_or("password");
            let plain = sc::open(&key, &sc::secret_aad(&s.config.name, kind), sealed)?;
            if plain.len() > sc::MAX_SECRET {
                return Err(sc::wrong_passphrase());
            }
            secrets.set(kind, plain);
        }
        out.push(secrets);
    }
    Ok(out)
}

// ---------------------------------------------------------------------------------------------- classify / plan

fn profile_use<T>(
    reference: Option<&str>,
    in_file: &[T],
    here: &[T],
    id: fn(&T) -> &str,
    name: fn(&T) -> &str,
    same: fn(&T, &T) -> bool,
) -> Option<ProfileUse> {
    let reference = reference.filter(|r| !r.is_empty())?;
    match in_file.iter().find(|p| id(p) == reference) {
        Some(p) => {
            let kind = match here.iter().find(|q| name(q) == name(p)) {
                None => "adds",
                Some(q) if same(p, q) => "uses",
                Some(_) => "differs",
            };
            Some(ProfileUse {
                name: name(p).to_owned(),
                kind: kind.into(),
            })
        }
        None => match here.iter().find(|q| id(q) == reference) {
            Some(q) => Some(ProfileUse {
                name: name(q).to_owned(),
                kind: "uses".into(),
            }),
            None => Some(ProfileUse {
                name: String::new(),
                kind: "missing".into(),
            }),
        },
    }
}

fn same_ssh(a: &SshProfile, b: &SshProfile) -> bool {
    serde_json::to_value(SshProfile {
        id: String::new(),
        ..a.clone()
    })
    .ok()
        == serde_json::to_value(SshProfile {
            id: String::new(),
            ..b.clone()
        })
        .ok()
}

fn same_vault(a: &VaultProfile, b: &VaultProfile) -> bool {
    serde_json::to_value(VaultProfile {
        id: String::new(),
        color: None,
        ..a.clone()
    })
    .ok()
        == serde_json::to_value(VaultProfile {
            id: String::new(),
            color: None,
            ..b.clone()
        })
        .ok()
}

fn ssh_id(p: &SshProfile) -> &str {
    &p.id
}
fn ssh_name(p: &SshProfile) -> &str {
    &p.name
}
fn vault_id(p: &VaultProfile) -> &str {
    &p.id
}
fn vault_name(p: &VaultProfile) -> &str {
    &p.name
}

/// Rows of the import table: each file data source against the existing ones (by exact name).
pub fn classify(
    file: &ParsedFile,
    existing: &[ConnectionConfig],
    local_ssh: &[SshProfile],
    local_vault: &[VaultProfile],
) -> Vec<ImportRow> {
    let mut taken: HashSet<String> = existing.iter().map(|c| c.name.clone()).collect();
    file.sources
        .iter()
        .enumerate()
        .map(|(index, s)| {
            let c = &s.config;
            let here = existing.iter().find(|e| e.name == c.name);
            let differs = here.and_then(|e| first_difference(c, e));
            let status = match (here, differs) {
                (None, _) => RowStatus::New,
                (Some(_), None) => RowStatus::Same,
                (Some(_), Some(_)) => RowStatus::Diff,
            };
            let action = match status {
                RowStatus::New => RowAction::Add,
                RowStatus::Same => RowAction::Skip,
                RowStatus::Diff => RowAction::Both,
            };
            let both_name = imported_name(&c.name, &taken);
            taken.insert(c.name.clone());
            ImportRow {
                index,
                name: c.name.clone(),
                driver: c.driver,
                target: target_of(c),
                production: is_prod(c),
                folder: c.folder.clone(),
                status,
                differs: differs.map(str::to_owned),
                existing_id: here.map(|e| e.id.clone()),
                existing_production: here.is_some_and(is_prod),
                action,
                both_name,
                secrets: s.sealed.len(),
                ssh: profile_use(
                    c.ssh_profile_id.as_deref(),
                    &file.ssh,
                    local_ssh,
                    ssh_id,
                    ssh_name,
                    same_ssh,
                ),
                vault: profile_use(
                    c.vault.as_ref().and_then(|v| v.profile_id.as_deref()),
                    &file.vault,
                    local_vault,
                    vault_id,
                    vault_name,
                    same_vault,
                ),
            }
        })
        .collect()
}

/// One data source to write. `config.id` is empty for a new one, the target's id for Replace.
#[derive(Debug, Clone)]
pub struct PlannedWrite {
    pub index: usize,
    pub action: RowAction,
    pub config: ConnectionConfig,
    pub secrets: Secrets,
    /// Replace: the data source being overwritten.
    pub replaces: Option<ConnectionConfig>,
}

#[derive(Debug, Clone, Default)]
pub struct ImportPlan {
    pub writes: Vec<PlannedWrite>,
    pub skipped: usize,
    /// New SSH / Vault configurations (fresh ids; no secrets).
    pub new_ssh: Vec<SshProfile>,
    pub new_vault: Vec<VaultProfile>,
    /// Folder appearance to add to the explorer layout (folders not known here yet).
    pub new_folders: Vec<FolderMeta>,
}

/// Plans the writes for the user's choices. Rows without a choice use their default action. Replace is only
/// allowed on a row whose name exists; Add only on a new row. Imported data sources are never connected here.
#[allow(clippy::too_many_arguments)]
pub fn plan(
    file: &ParsedFile,
    secrets: &[Secrets],
    existing: &[ConnectionConfig],
    local_ssh: &[SshProfile],
    local_vault: &[VaultProfile],
    local_folders: &[String],
    choices: &[ImportChoice],
    folder_mode: FolderMode,
) -> AppResult<ImportPlan> {
    let rows = classify(file, existing, local_ssh, local_vault);
    let chosen: HashMap<usize, RowAction> = choices.iter().map(|c| (c.index, c.action)).collect();
    if chosen.keys().any(|i| *i >= rows.len()) {
        return Err(invalid("The import choices do not match the file."));
    }
    let mut taken: HashSet<String> = existing.iter().map(|c| c.name.clone()).collect();
    let mut out = ImportPlan::default();
    let mut ssh_map: HashMap<String, Option<String>> = HashMap::new();
    let mut vault_map: HashMap<String, Option<String>> = HashMap::new();
    for row in &rows {
        let action = chosen.get(&row.index).copied().unwrap_or(row.action);
        let ok = match row.status {
            RowStatus::New => matches!(action, RowAction::Add | RowAction::Skip),
            _ => matches!(
                action,
                RowAction::Skip | RowAction::Both | RowAction::Replace
            ),
        };
        if !ok {
            return Err(invalid(format!(
                "“{}”: that choice is not available.",
                row.name
            )));
        }
        if action == RowAction::Skip {
            out.skipped += 1;
            continue;
        }
        let src = &file.sources[row.index];
        let mut c = src.config.clone();
        c.id = String::new();
        // SSH configuration: by name; a new one is added only when none of that name exists.
        if let Some(reference) = c.ssh_profile_id.clone().filter(|r| !r.is_empty()) {
            let mapped = match ssh_map.get(&reference) {
                Some(m) => m.clone(),
                None => {
                    let m = match file.ssh.iter().find(|p| p.id == reference) {
                        Some(p) => match local_ssh.iter().find(|q| q.name == p.name) {
                            Some(q) => Some(q.id.clone()),
                            None => {
                                let id = uuid::Uuid::new_v4().to_string();
                                out.new_ssh.push(SshProfile {
                                    id: id.clone(),
                                    ..p.clone()
                                });
                                Some(id)
                            }
                        },
                        None => local_ssh
                            .iter()
                            .find(|q| q.id == reference)
                            .map(|q| q.id.clone()),
                    };
                    ssh_map.insert(reference.clone(), m.clone());
                    m
                }
            };
            c.ssh_profile_id = mapped;
        }
        if let Some(v) = c.vault.as_mut() {
            if let Some(reference) = v.profile_id.clone().filter(|r| !r.is_empty()) {
                let mapped = match vault_map.get(&reference) {
                    Some(m) => m.clone(),
                    None => {
                        let m = match file.vault.iter().find(|p| p.id == reference) {
                            Some(p) => match local_vault.iter().find(|q| q.name == p.name) {
                                Some(q) => Some(q.id.clone()),
                                None => {
                                    let id = uuid::Uuid::new_v4().to_string();
                                    out.new_vault.push(VaultProfile {
                                        id: id.clone(),
                                        ..p.clone()
                                    });
                                    Some(id)
                                }
                            },
                            None => local_vault
                                .iter()
                                .find(|q| q.id == reference)
                                .map(|q| q.id.clone()),
                        };
                        vault_map.insert(reference.clone(), m.clone());
                        m
                    }
                };
                v.profile_id = mapped;
            }
        }
        if folder_mode == FolderMode::One {
            c.folder = Some(IMPORTED_FOLDER.into());
        }
        let mut replaces = None;
        match action {
            RowAction::Add => {
                if taken.contains(&c.name) {
                    // A second entry of the same name in the file.
                    c.name = imported_name(&c.name, &taken);
                }
            }
            RowAction::Both => c.name = imported_name(&c.name, &taken),
            RowAction::Replace => {
                let target = existing
                    .iter()
                    .find(|e| Some(&e.id) == row.existing_id.as_ref())
                    .ok_or_else(|| invalid("The data source to replace no longer exists."))?;
                c.id = target.id.clone();
                // A replaced Production source stays Production unless the file marks it as well.
                if is_prod(target) && !is_prod(&c) {
                    c.production = target.production.clone();
                }
                replaces = Some(target.clone());
            }
            RowAction::Skip => unreachable!("skipped above"),
        }
        taken.insert(c.name.clone());
        out.writes.push(PlannedWrite {
            index: row.index,
            action,
            config: c,
            secrets: secrets.get(row.index).cloned().unwrap_or_default(),
            replaces,
        });
    }
    if folder_mode == FolderMode::Keep {
        let mut seen: HashSet<String> = local_folders.iter().cloned().collect();
        for w in &out.writes {
            if let Some(f) = w.config.folder.as_deref() {
                if seen.insert(f.to_owned()) {
                    if let Some(meta) = file.folders.iter().find(|m| m.name == f) {
                        out.new_folders.push(meta.clone());
                    }
                }
            }
        }
    }
    Ok(out)
}

// ---------------------------------------------------------------------------------------------- reading secrets (0.7.1)

/// Which secrets a data source can have (password / SASL password, Redis sentinel password, registry secret). Only
/// these are read for Export / Duplicate, and only a missing *password* counts as "no saved password".
pub fn expected_secrets(c: &ConnectionConfig) -> (bool, bool, bool) {
    if c.driver == Driver::Sqlite || c.auth_method != crate::model::AuthMethod::Password {
        return (false, false, false);
    }
    let password = match (&c.driver, &c.kafka) {
        (Driver::Kafka, k) => k
            .as_ref()
            .and_then(|k| k.security_protocol.as_deref())
            .is_some_and(|p| p.to_ascii_lowercase().contains("sasl")),
        _ => true,
    };
    let sentinel = c.driver == Driver::Redis
        && c.redis
            .as_ref()
            .is_some_and(|r| r.mode == crate::model::RedisMode::Sentinel && r.sentinel_auth);
    let registry = c.driver == Driver::Kafka
        && c.kafka
            .as_ref()
            .and_then(|k| k.schema_registry.as_ref())
            .is_some_and(|r| {
                !r.same_as_sasl && matches!(r.auth.as_deref(), Some("basic") | Some("bearer"))
            });
    (password, sentinel, registry)
}

/// What reading one data source's secrets gave.
#[derive(Debug, Clone, Default)]
pub struct ReadSummary {
    pub secrets: Secrets,
    /// The data source signs in with a password, but none is saved.
    pub no_saved_password: bool,
    /// Reasons (keyring error kind + message) of the secrets that are saved but could not be read.
    pub unreadable: Vec<String>,
}

pub fn summarize_reads(
    c: &ConnectionConfig,
    reads: crate::secret_read::SecretReads,
) -> ReadSummary {
    use crate::secret_read::SecretRead;
    let (want_password, _, _) = expected_secrets(c);
    let mut out = ReadSummary::default();
    for (kind, read) in [
        ("password", reads.password),
        ("sentinel", reads.sentinel),
        ("registry", reads.registry),
    ] {
        match read {
            SecretRead::Found(v) if !v.is_empty() => out.secrets.set(kind, v),
            SecretRead::Unreadable(reason) => out.unreadable.push(reason),
            _ => {
                if kind == "password" && want_password {
                    out.no_saved_password = true;
                }
            }
        }
    }
    out
}

/// Counts over the exported (or duplicated) data sources.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct ExportReport {
    pub sources_with_passwords: usize,
    pub no_saved_password: usize,
    pub unreadable: usize,
    /// Distinct reasons, at most three, joined with "; ".
    pub unreadable_reason: Option<String>,
}

impl ExportReport {
    pub fn from_summaries(list: &[ReadSummary]) -> Self {
        let mut reasons: Vec<&str> = Vec::new();
        for r in list.iter().flat_map(|s| s.unreadable.iter()) {
            if !reasons.contains(&r.as_str()) && reasons.len() < 3 {
                reasons.push(r);
            }
        }
        Self {
            sources_with_passwords: list.iter().filter(|s| s.secrets.count() > 0).count(),
            no_saved_password: list.iter().filter(|s| s.no_saved_password).count(),
            unreadable: list.iter().filter(|s| !s.unreadable.is_empty()).count(),
            unreadable_reason: (!reasons.is_empty()).then(|| reasons.join("; ")),
        }
    }
}

/// `export_data_sources` result.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportResult {
    pub text: String,
    /// The file has an `encryption` header (at least one secret sealed).
    pub encrypted: bool,
    /// Secrets sealed into the file.
    pub passwords_included: usize,
    pub sources_with_passwords: usize,
    /// Password data sources without a saved password.
    pub no_saved_password: usize,
    /// Data sources whose saved secret could not be read (OS keychain refused).
    pub unreadable: usize,
    pub unreadable_reason: Option<String>,
}

/// `duplicate_connection` result.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DuplicateResult {
    pub config: ConnectionConfig,
    /// Secrets copied into the copy's own entries.
    pub secrets_copied: usize,
    /// Copy was asked for, but the original has no saved password.
    pub no_saved_password: bool,
    /// Copy was asked for, but a saved secret could not be read: the reason (keyring kind + message).
    pub unreadable_reason: Option<String>,
}

/// Removes empty secrets: none of these are ever written as "" by import (that would clear a stored one).
pub fn nonempty(s: &Option<String>) -> Option<String> {
    s.clone().filter(|v| !v.is_empty())
}

#[cfg(test)]
#[path = "source_transfer_tests.rs"]
mod tests;
