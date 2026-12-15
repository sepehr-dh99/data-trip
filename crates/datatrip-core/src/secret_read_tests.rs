use super::*;

#[derive(Debug)]
struct Os(&'static str);
impl std::fmt::Display for Os {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(self.0)
    }
}
impl std::error::Error for Os {}

#[test]
fn keyring_results_keep_no_entry_apart_from_failures() {
    assert_eq!(
        from_keyring(Ok("pw".into())),
        SecretRead::Found("pw".into())
    );
    assert_eq!(
        from_keyring(Err(keyring::Error::NoEntry)),
        SecretRead::Missing
    );
    let denied = from_keyring(Err(keyring::Error::NoStorageAccess(Box::new(Os(
        "User interaction is not allowed.",
    )))));
    assert_eq!(
        denied,
        SecretRead::Unreadable("NoStorageAccess: User interaction is not allowed.".into())
    );
    let failed = from_keyring(Err(keyring::Error::PlatformFailure(Box::new(Os(
        "errSecInternalComponent",
    )))));
    assert_eq!(
        failed,
        SecretRead::Unreadable("PlatformFailure: errSecInternalComponent".into())
    );
    // the secret's bytes never reach the reason
    let bad = from_keyring(Err(keyring::Error::BadEncoding(b"hunter2\xff".to_vec())));
    assert_eq!(bad, SecretRead::Unreadable("BadEncoding".into()));
    let long = from_keyring(Err(keyring::Error::PlatformFailure(Box::new(Os(
        Box::leak("x".repeat(500).into_boxed_str()),
    )))));
    match long {
        SecretRead::Unreadable(r) => assert!(r.chars().count() <= 160),
        other => panic!("{other:?}"),
    }
    assert_eq!(SecretRead::Missing.found(), None);
    assert_eq!(SecretRead::Found("x".into()).found(), Some("x"));
}
