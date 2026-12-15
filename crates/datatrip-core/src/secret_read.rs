//! Reading a saved secret for Export / Duplicate (0.7.1 fix): "no saved secret" and "saved but the OS keychain refused
//! to give it" are different outcomes (e.g. a rebuilt or re-signed macOS app is denied items an older build saved).
//! The connect path keeps treating both as "no password". A reason names the keyring error kind and the platform's
//! message, never the secret (BadEncoding's bytes are dropped).

/// Longest reason kept (characters).
const MAX_REASON: usize = 160;

#[derive(Clone, PartialEq, Eq, Default)]
pub enum SecretRead {
    Found(String),
    #[default]
    Missing,
    /// Saved (or possibly saved) but could not be read: the keyring error kind and message.
    Unreadable(String),
}

impl std::fmt::Debug for SecretRead {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            SecretRead::Found(_) => f.write_str("Found(..)"),
            SecretRead::Missing => f.write_str("Missing"),
            SecretRead::Unreadable(r) => write!(f, "Unreadable({r:?})"),
        }
    }
}

impl SecretRead {
    pub fn found(&self) -> Option<&str> {
        match self {
            SecretRead::Found(s) if !s.is_empty() => Some(s),
            _ => None,
        }
    }
    pub fn from_option(value: Option<String>) -> Self {
        match value.filter(|s| !s.is_empty()) {
            Some(s) => SecretRead::Found(s),
            None => SecretRead::Missing,
        }
    }
}

/// The three per-connection secrets (password / SASL password, Redis sentinel password, schema-registry secret).
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct SecretReads {
    pub password: SecretRead,
    pub sentinel: SecretRead,
    pub registry: SecretRead,
}

fn short(text: String) -> String {
    if text.chars().count() <= MAX_REASON {
        return text;
    }
    let mut out: String = text.chars().take(MAX_REASON - 1).collect();
    out.push('…');
    out
}

/// Kind and platform message of a keyring error (no secret material).
pub fn error_reason(e: &keyring::Error) -> String {
    let reason = match e {
        keyring::Error::PlatformFailure(inner) => format!("PlatformFailure: {inner}"),
        keyring::Error::NoStorageAccess(inner) => format!("NoStorageAccess: {inner}"),
        keyring::Error::NoEntry => "NoEntry".to_owned(),
        keyring::Error::BadEncoding(_) => "BadEncoding".to_owned(),
        keyring::Error::TooLong(name, _) => format!("TooLong: {name}"),
        keyring::Error::Invalid(name, _) => format!("Invalid: {name}"),
        keyring::Error::Ambiguous(items) => format!("Ambiguous: {} matching items", items.len()),
        _ => "Unknown keyring error".to_owned(),
    };
    short(reason.trim().to_owned())
}

pub fn from_keyring(result: Result<String, keyring::Error>) -> SecretRead {
    match result {
        Ok(s) => SecretRead::from_option(Some(s)),
        Err(keyring::Error::NoEntry) => SecretRead::Missing,
        Err(e) => SecretRead::Unreadable(error_reason(&e)),
    }
}

#[cfg(test)]
#[path = "secret_read_tests.rs"]
mod tests;
