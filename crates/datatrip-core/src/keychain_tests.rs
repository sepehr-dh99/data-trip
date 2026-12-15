use super::*;
use std::collections::HashMap;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Arc;

fn failure(msg: &str) -> keyring::Error {
    keyring::Error::PlatformFailure(msg.to_owned().into())
}

/// Per-item store (stands in for the old one-item-per-secret keychain entries).
#[derive(Default)]
struct FakeItems {
    items: Mutex<HashMap<(String, String), String>>,
    gets: AtomicUsize,
    deny: bool,
}

impl FakeItems {
    fn with(items: &[(&str, &str, &str)]) -> Self {
        let fake = FakeItems::default();
        for (s, u, v) in items {
            fake.items
                .lock()
                .unwrap()
                .insert((s.to_string(), u.to_string()), v.to_string());
        }
        fake
    }
    fn has(&self, s: &str, u: &str) -> bool {
        self.items
            .lock()
            .unwrap()
            .contains_key(&(s.to_owned(), u.to_owned()))
    }
}

impl SecretBackend for Arc<FakeItems> {
    fn get(&self, service: &str, user: &str) -> KeyResult<String> {
        self.gets.fetch_add(1, Ordering::SeqCst);
        if self.deny {
            return Err(failure("denied"));
        }
        self.items
            .lock()
            .unwrap()
            .get(&(service.to_owned(), user.to_owned()))
            .cloned()
            .ok_or(keyring::Error::NoEntry)
    }
    fn set(&self, service: &str, user: &str, value: &str) -> KeyResult<()> {
        self.items
            .lock()
            .unwrap()
            .insert((service.to_owned(), user.to_owned()), value.to_owned());
        Ok(())
    }
    fn delete(&self, service: &str, user: &str) -> KeyResult<()> {
        self.items
            .lock()
            .unwrap()
            .remove(&(service.to_owned(), user.to_owned()))
            .map(|_| ())
            .ok_or(keyring::Error::NoEntry)
    }
}

/// Whole-map store (stands in for the single keychain item / the dev file).
#[derive(Default)]
struct FakeMap {
    saved: Mutex<Option<SecretMap>>,
    loads: AtomicUsize,
    saves: AtomicUsize,
    fail_load: bool,
    fail_save: bool,
}

impl MapStore for Arc<FakeMap> {
    fn load(&self) -> KeyResult<Option<SecretMap>> {
        self.loads.fetch_add(1, Ordering::SeqCst);
        if self.fail_load {
            return Err(failure("user denied access"));
        }
        Ok(self.saved.lock().unwrap().clone())
    }
    fn save(&self, map: &SecretMap) -> KeyResult<()> {
        self.saves.fetch_add(1, Ordering::SeqCst);
        if self.fail_save {
            return Err(failure("write refused"));
        }
        *self.saved.lock().unwrap() = Some(map.clone());
        Ok(())
    }
}

impl FakeMap {
    fn saved_value(&self, s: &str, u: &str) -> Option<String> {
        self.saved.lock().unwrap().as_ref()?.get(s)?.get(u).cloned()
    }
}

fn bundle(map: &Arc<FakeMap>, legacy: Option<&Arc<FakeItems>>, drain: bool) -> Bundle {
    Bundle::new(
        Box::new(map.clone()),
        legacy.map(|l| Box::new(l.clone()) as Box<dyn SecretBackend>),
        drain,
    )
}

fn is_no_entry<T: std::fmt::Debug>(r: KeyResult<T>) -> bool {
    matches!(r, Err(keyring::Error::NoEntry))
}

#[test]
fn one_load_serves_every_secret() {
    let map = Arc::new(FakeMap::default());
    let b = bundle(&map, None, true);
    b.set("DataTrip", "a", "pa").unwrap();
    b.set("DataTrip-Vault", "a", "token").unwrap();
    assert_eq!(b.get("DataTrip", "a").unwrap(), "pa");
    assert_eq!(b.get("DataTrip-Vault", "a").unwrap(), "token");
    assert!(is_no_entry(b.get("DataTrip", "missing")));
    assert_eq!(map.loads.load(Ordering::SeqCst), 1);
    assert_eq!(map.saved_value("DataTrip", "a").as_deref(), Some("pa"));
}

#[test]
fn a_new_run_reads_what_the_last_run_saved() {
    let map = Arc::new(FakeMap::default());
    bundle(&map, None, true).set("DataTrip", "a", "pa").unwrap();
    let next = bundle(&map, None, true);
    assert_eq!(next.get("DataTrip", "a").unwrap(), "pa");
}

#[test]
fn warm_loads_up_front() {
    let map = Arc::new(FakeMap::default());
    let b = bundle(&map, None, true);
    b.warm();
    assert_eq!(map.loads.load(Ordering::SeqCst), 1);
    b.warm();
    let _ = b.get("DataTrip", "a");
    assert_eq!(map.loads.load(Ordering::SeqCst), 1);
}

#[test]
fn old_items_move_into_the_bundle_once_and_are_removed() {
    let map = Arc::new(FakeMap::default());
    let legacy = Arc::new(FakeItems::with(&[("DataTrip", "a", "old-pa")]));
    let b = bundle(&map, Some(&legacy), true);
    assert_eq!(b.get("DataTrip", "a").unwrap(), "old-pa");
    assert_eq!(map.saved_value("DataTrip", "a").as_deref(), Some("old-pa"));
    assert!(!legacy.has("DataTrip", "a"));
    // Served from the bundle afterwards, also in a later run.
    assert_eq!(b.get("DataTrip", "a").unwrap(), "old-pa");
    assert_eq!(
        bundle(&map, Some(&legacy), true)
            .get("DataTrip", "a")
            .unwrap(),
        "old-pa"
    );
    assert_eq!(legacy.gets.load(Ordering::SeqCst), 1);
}

#[test]
fn without_drain_old_items_are_copied_but_kept() {
    let map = Arc::new(FakeMap::default());
    let legacy = Arc::new(FakeItems::with(&[("DataTrip", "a", "old-pa")]));
    let b = bundle(&map, Some(&legacy), false);
    assert_eq!(b.get("DataTrip", "a").unwrap(), "old-pa");
    assert_eq!(map.saved_value("DataTrip", "a").as_deref(), Some("old-pa"));
    assert!(legacy.has("DataTrip", "a"));
}

#[test]
fn a_missing_old_item_is_looked_up_once_per_run() {
    let map = Arc::new(FakeMap::default());
    let legacy = Arc::new(FakeItems::default());
    let b = bundle(&map, Some(&legacy), true);
    assert!(is_no_entry(b.get("DataTrip", "a")));
    assert!(is_no_entry(b.get("DataTrip", "a")));
    assert_eq!(legacy.gets.load(Ordering::SeqCst), 1);
}

#[test]
fn an_old_item_the_keychain_refuses_is_reported_not_hidden() {
    let map = Arc::new(FakeMap::default());
    let legacy = Arc::new(FakeItems {
        deny: true,
        ..Default::default()
    });
    let b = bundle(&map, Some(&legacy), true);
    assert!(matches!(
        b.get("DataTrip", "a"),
        Err(keyring::Error::PlatformFailure(_))
    ));
}

#[test]
fn delete_removes_both_copies_so_nothing_comes_back() {
    let map = Arc::new(FakeMap::default());
    let legacy = Arc::new(FakeItems::with(&[("DataTrip", "a", "old-pa")]));
    let b = bundle(&map, Some(&legacy), false);
    assert_eq!(b.get("DataTrip", "a").unwrap(), "old-pa");
    b.delete("DataTrip", "a").unwrap();
    assert!(!legacy.has("DataTrip", "a"));
    assert!(is_no_entry(b.get("DataTrip", "a")));
    assert_eq!(map.saved_value("DataTrip", "a"), None);
    assert!(is_no_entry(
        bundle(&map, Some(&legacy), false).get("DataTrip", "a")
    ));
}

#[test]
fn an_unreadable_bundle_is_never_overwritten() {
    let map = Arc::new(FakeMap {
        fail_load: true,
        ..Default::default()
    });
    let b = bundle(&map, None, true);
    let err = b.get("DataTrip", "a").unwrap_err();
    assert!(err.to_string().contains("user denied access"), "{err}");
    assert!(b.set("DataTrip", "a", "pa").is_err());
    assert!(b.delete("DataTrip", "a").is_err());
    assert_eq!(map.saves.load(Ordering::SeqCst), 0);
    // A refused load is not retried (no prompt per secret).
    assert_eq!(map.loads.load(Ordering::SeqCst), 1);
}

#[test]
fn a_failed_save_keeps_the_previous_value() {
    let map = Arc::new(FakeMap::default());
    bundle(&map, None, true).set("DataTrip", "a", "pa").unwrap();
    let failing = Arc::new(FakeMap {
        saved: Mutex::new(map.saved.lock().unwrap().clone()),
        fail_save: true,
        ..Default::default()
    });
    let b = bundle(&failing, None, true);
    assert!(b.set("DataTrip", "a", "new").is_err());
    assert_eq!(b.get("DataTrip", "a").unwrap(), "pa");
    assert!(b.set("DataTrip", "b", "pb").is_err());
    assert!(is_no_entry(b.get("DataTrip", "b")));
}

#[test]
fn empty_services_are_dropped_from_the_saved_map() {
    let map = Arc::new(FakeMap::default());
    let b = bundle(&map, None, true);
    b.set("DataTrip-SSH", "p", "x").unwrap();
    b.delete("DataTrip-SSH", "p").unwrap();
    assert!(map.saved.lock().unwrap().as_ref().unwrap().is_empty());
}

fn temp_file(name: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("datatrip-keychain-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir_all(&dir).unwrap();
    dir.join(name)
}

#[test]
fn json_file_round_trips_and_is_private() {
    let path = temp_file("dev-secrets.json");
    let file = JsonFile::new(path.clone());
    assert!(file.load().unwrap().is_none());
    let mut map = SecretMap::new();
    map.entry("DataTrip".into())
        .or_default()
        .insert("a".into(), "pa".into());
    file.save(&map).unwrap();
    assert_eq!(file.load().unwrap(), Some(map));
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let mode = std::fs::metadata(&path).unwrap().permissions().mode();
        assert_eq!(mode & 0o777, 0o600);
    }
    let _ = std::fs::remove_dir_all(path.parent().unwrap());
}

#[test]
fn a_corrupt_json_file_is_an_error_not_an_empty_store() {
    let path = temp_file("dev-secrets.json");
    std::fs::write(&path, "{not json").unwrap();
    assert!(JsonFile::new(path.clone()).load().is_err());
    let _ = std::fs::remove_dir_all(path.parent().unwrap());
}

#[test]
fn dev_store_keeps_secrets_in_the_file() {
    let path = temp_file("dev-secrets.json");
    let legacy = Arc::new(FakeItems::with(&[("DataTrip", "a", "from-keychain")]));
    let b = Bundle::new(
        Box::new(JsonFile::new(path.clone())),
        Some(Box::new(legacy.clone())),
        false,
    );
    assert_eq!(b.get("DataTrip", "a").unwrap(), "from-keychain");
    b.set("DataTrip", "b", "typed-in-dev").unwrap();
    // Next dev run: served from the file, keychain untouched.
    let next = Bundle::new(
        Box::new(JsonFile::new(path.clone())),
        Some(Box::new(legacy.clone())),
        false,
    );
    assert_eq!(next.get("DataTrip", "a").unwrap(), "from-keychain");
    assert_eq!(next.get("DataTrip", "b").unwrap(), "typed-in-dev");
    assert_eq!(legacy.gets.load(Ordering::SeqCst), 1);
    assert!(!legacy.has("DataTrip", "b"));
    let _ = std::fs::remove_dir_all(path.parent().unwrap());
}
