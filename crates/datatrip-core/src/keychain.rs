//! Every desktop secret (connection, sentinel and registry passwords, Vault and SSH profile secrets, the AI key) goes
//! through this module instead of opening keyring entries directly.
//!
//! macOS asks for permission per keychain item, and an ad-hoc signed or rebuilt app counts as a new app, so one item
//! per secret meant one prompt per secret. On macOS release builds all secrets now live in ONE keychain item
//! (service `DataTrip-Secrets`, user `all`, a JSON map `service -> user -> secret`), read once when the app opens and
//! kept in memory for the run. Items saved by older versions are moved into it the first time they are asked for and
//! then deleted. Windows and Linux keep one item per secret (no per-item prompts there; Windows caps an item at 2.5 KB).
//!
//! Debug builds of the desktop app keep secrets in a private file (`dev-secrets.json`, mode 0600, plain text) so
//! rebuilding never prompts; missing secrets are copied from the keychain once (left in place there). See
//! `install` / `dev_backend`.
//!
//! An unreadable map (access denied, not JSON) is reported as an error for the rest of the run and is never
//! overwritten, so a refused prompt cannot wipe the saved secrets.

use std::collections::{BTreeMap, HashSet};
use std::path::PathBuf;
use std::sync::{Mutex, OnceLock};

pub type KeyResult<T> = Result<T, keyring::Error>;

/// service -> user -> secret.
pub type SecretMap = BTreeMap<String, BTreeMap<String, String>>;

#[cfg_attr(
    not(all(target_os = "macos", feature = "desktop-keychain")),
    allow(dead_code)
)]
const BUNDLE_SERVICE: &str = "DataTrip-Secrets";
#[cfg_attr(
    not(all(target_os = "macos", feature = "desktop-keychain")),
    allow(dead_code)
)]
const BUNDLE_USER: &str = "all";

/// Secret storage addressed like keyring entries (service + user). Errors keep keyring's meaning: `NoEntry` is
/// "nothing saved", anything else is "saved but unreadable" or "cannot store".
pub trait SecretBackend: Send + Sync {
    fn get(&self, service: &str, user: &str) -> KeyResult<String>;
    fn set(&self, service: &str, user: &str, value: &str) -> KeyResult<()>;
    fn delete(&self, service: &str, user: &str) -> KeyResult<()>;
    /// Loads what can be loaded ahead of the first use (the app calls this at startup).
    fn warm(&self) {}
}

/// One OS keychain item per secret.
pub struct OsKeyring;

impl SecretBackend for OsKeyring {
    fn get(&self, service: &str, user: &str) -> KeyResult<String> {
        keyring::Entry::new(service, user)?.get_password()
    }
    fn set(&self, service: &str, user: &str, value: &str) -> KeyResult<()> {
        keyring::Entry::new(service, user)?.set_password(value)
    }
    fn delete(&self, service: &str, user: &str) -> KeyResult<()> {
        keyring::Entry::new(service, user)?.delete_credential()
    }
}

/// Where a whole `SecretMap` is kept.
pub trait MapStore: Send + Sync {
    /// `None`: nothing saved yet.
    fn load(&self) -> KeyResult<Option<SecretMap>>;
    fn save(&self, map: &SecretMap) -> KeyResult<()>;
}

fn platform(msg: String) -> keyring::Error {
    keyring::Error::PlatformFailure(msg.into())
}

/// The map as JSON in a single OS keychain item.
pub struct KeychainItem {
    service: &'static str,
    user: &'static str,
}

impl KeychainItem {
    pub fn new(service: &'static str, user: &'static str) -> Self {
        KeychainItem { service, user }
    }
}

impl MapStore for KeychainItem {
    fn load(&self) -> KeyResult<Option<SecretMap>> {
        match OsKeyring.get(self.service, self.user) {
            Ok(json) => serde_json::from_str(&json)
                .map(Some)
                .map_err(|e| platform(format!("The saved secrets are not valid JSON: {e}"))),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(e) => Err(e),
        }
    }
    fn save(&self, map: &SecretMap) -> KeyResult<()> {
        let json = serde_json::to_string(map).map_err(|e| platform(e.to_string()))?;
        OsKeyring.set(self.service, self.user, &json)
    }
}

/// The map as a JSON file readable only by the user (debug builds).
pub struct JsonFile {
    path: PathBuf,
}

impl JsonFile {
    pub fn new(path: PathBuf) -> Self {
        JsonFile { path }
    }
}

fn file_error(path: &std::path::Path, e: impl std::fmt::Display) -> keyring::Error {
    keyring::Error::NoStorageAccess(format!("{}: {e}", path.display()).into())
}

impl MapStore for JsonFile {
    fn load(&self) -> KeyResult<Option<SecretMap>> {
        match std::fs::read_to_string(&self.path) {
            Ok(text) if text.trim().is_empty() => Ok(None),
            Ok(text) => serde_json::from_str(&text)
                .map(Some)
                .map_err(|e| file_error(&self.path, e)),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
            Err(e) => Err(file_error(&self.path, e)),
        }
    }

    fn save(&self, map: &SecretMap) -> KeyResult<()> {
        use std::io::Write;
        let json = serde_json::to_string_pretty(map).map_err(|e| file_error(&self.path, e))?;
        let tmp = self.path.with_extension("json.tmp");
        let _ = std::fs::remove_file(&tmp);
        let mut options = std::fs::OpenOptions::new();
        options.write(true).create_new(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            options.mode(0o600);
        }
        let write = || -> std::io::Result<()> {
            let mut file = options.open(&tmp)?;
            file.write_all(json.as_bytes())?;
            file.sync_all()?;
            std::fs::rename(&tmp, &self.path)
        };
        write().map_err(|e| {
            let _ = std::fs::remove_file(&tmp);
            file_error(&self.path, e)
        })
    }
}

#[derive(Default)]
struct BundleState {
    /// None: not loaded yet. Err: the load failed (message), kept for the run.
    map: Option<Result<SecretMap, String>>,
    /// Keys already looked up in the legacy store this run.
    checked: HashSet<(String, String)>,
}

/// All secrets in one `MapStore`, loaded once per run; misses fall back to (and migrate from) a legacy backend.
pub struct Bundle {
    store: Box<dyn MapStore>,
    legacy: Option<Box<dyn SecretBackend>>,
    /// Delete a legacy item once it is saved in the map.
    drain_legacy: bool,
    state: Mutex<BundleState>,
}

impl Bundle {
    pub fn new(
        store: Box<dyn MapStore>,
        legacy: Option<Box<dyn SecretBackend>>,
        drain_legacy: bool,
    ) -> Self {
        Bundle {
            store,
            legacy,
            drain_legacy,
            state: Mutex::new(BundleState::default()),
        }
    }

    fn state(&self) -> std::sync::MutexGuard<'_, BundleState> {
        self.state.lock().unwrap_or_else(|e| e.into_inner())
    }

    fn loaded<'a>(
        store: &dyn MapStore,
        slot: &'a mut Option<Result<SecretMap, String>>,
    ) -> KeyResult<&'a mut SecretMap> {
        let loaded = slot.get_or_insert_with(|| {
            store
                .load()
                .map(Option::unwrap_or_default)
                .map_err(|e| e.to_string())
        });
        match loaded {
            Ok(map) => Ok(map),
            Err(msg) => Err(platform(msg.clone())),
        }
    }
}

fn lookup(map: &SecretMap, service: &str, user: &str) -> Option<String> {
    map.get(service)?.get(user).cloned()
}

fn insert(map: &mut SecretMap, service: &str, user: &str, value: &str) -> Option<String> {
    map.entry(service.to_owned())
        .or_default()
        .insert(user.to_owned(), value.to_owned())
}

fn remove(map: &mut SecretMap, service: &str, user: &str) -> Option<String> {
    let users = map.get_mut(service)?;
    let old = users.remove(user);
    if users.is_empty() {
        map.remove(service);
    }
    old
}

impl SecretBackend for Bundle {
    fn get(&self, service: &str, user: &str) -> KeyResult<String> {
        let mut guard = self.state();
        let state = &mut *guard;
        let map = Self::loaded(self.store.as_ref(), &mut state.map)?;
        if let Some(value) = lookup(map, service, user) {
            return Ok(value);
        }
        let Some(legacy) = &self.legacy else {
            return Err(keyring::Error::NoEntry);
        };
        let key = (service.to_owned(), user.to_owned());
        if state.checked.contains(&key) {
            return Err(keyring::Error::NoEntry);
        }
        // A refusal is not remembered: it is reported, and the next use may ask again.
        let value = match legacy.get(service, user) {
            Ok(value) => value,
            Err(keyring::Error::NoEntry) => {
                state.checked.insert(key);
                return Err(keyring::Error::NoEntry);
            }
            Err(e) => return Err(e),
        };
        state.checked.insert(key);
        insert(map, service, user, &value);
        // Not saved: still served from memory this run, and the old item stays until a save works.
        if self.store.save(map).is_ok() && self.drain_legacy {
            let _ = legacy.delete(service, user);
        }
        Ok(value)
    }

    fn set(&self, service: &str, user: &str, value: &str) -> KeyResult<()> {
        let mut guard = self.state();
        let state = &mut *guard;
        let map = Self::loaded(self.store.as_ref(), &mut state.map)?;
        let old = insert(map, service, user, value);
        if let Err(e) = self.store.save(map) {
            match old {
                Some(old) => insert(map, service, user, &old),
                None => remove(map, service, user),
            };
            return Err(e);
        }
        state.checked.insert((service.to_owned(), user.to_owned()));
        Ok(())
    }

    fn delete(&self, service: &str, user: &str) -> KeyResult<()> {
        let mut guard = self.state();
        let state = &mut *guard;
        let map = Self::loaded(self.store.as_ref(), &mut state.map)?;
        if let Some(old) = remove(map, service, user) {
            if let Err(e) = self.store.save(map) {
                insert(map, service, user, &old);
                return Err(e);
            }
        }
        // The old per-item copy too, or a later miss would bring the secret back.
        if let Some(legacy) = &self.legacy {
            let _ = legacy.delete(service, user);
        }
        state.checked.insert((service.to_owned(), user.to_owned()));
        Ok(())
    }

    fn warm(&self) {
        let mut guard = self.state();
        let _ = Self::loaded(self.store.as_ref(), &mut guard.map);
    }
}

/// What a release build uses: one bundled item on macOS desktop builds, one item per secret elsewhere.
pub fn default_backend() -> Box<dyn SecretBackend> {
    #[cfg(all(target_os = "macos", feature = "desktop-keychain"))]
    {
        Box::new(Bundle::new(
            Box::new(KeychainItem::new(BUNDLE_SERVICE, BUNDLE_USER)),
            Some(Box::new(OsKeyring)),
            true,
        ))
    }
    #[cfg(not(all(target_os = "macos", feature = "desktop-keychain")))]
    {
        Box::new(OsKeyring)
    }
}

/// Debug builds: secrets in a private JSON file; a secret the file lacks is copied once from the keychain (which
/// keeps it, so release builds still find it).
pub fn dev_backend(path: PathBuf) -> Box<dyn SecretBackend> {
    Box::new(Bundle::new(
        Box::new(JsonFile::new(path)),
        Some(default_backend()),
        false,
    ))
}

static BACKEND: OnceLock<Box<dyn SecretBackend>> = OnceLock::new();

/// Chooses the backend for this process; must run before the first secret is read. False when one is already set.
pub fn install(backend: Box<dyn SecretBackend>) -> bool {
    BACKEND.set(backend).is_ok()
}

fn backend() -> &'static dyn SecretBackend {
    BACKEND.get_or_init(default_backend).as_ref()
}

pub fn get(service: &str, user: &str) -> KeyResult<String> {
    backend().get(service, user)
}

pub fn set(service: &str, user: &str, value: &str) -> KeyResult<()> {
    backend().set(service, user, value)
}

pub fn delete(service: &str, user: &str) -> KeyResult<()> {
    backend().delete(service, user)
}

/// Reads the bundled secrets now (macOS: the one keychain prompt happens at launch, not at the first connect).
pub fn warm() {
    backend().warm();
}

#[cfg(test)]
#[path = "keychain_tests.rs"]
mod tests;
