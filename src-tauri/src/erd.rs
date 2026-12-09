//! Desktop adapter of the ERD diagram (v0.24, board Z): the relations catalog (foreign keys with their rules,
//! indexes) and saving an exported PNG (the web build downloads it in the browser instead).

use crate::{error::AppResult, AppState};
use datatrip_core::error::AppError;
use datatrip_core::relations as shared;
pub use shared::Relations;
use tauri::State;

/// Largest image accepted (hex text is twice the bytes).
const MAX_BINARY_BYTES: usize = 256 * 1024 * 1024;

#[tauri::command]
pub async fn schema_relations(
    state: State<'_, AppState>,
    session_id: String,
    parts: Option<Vec<String>>,
) -> AppResult<Relations> {
    shared::schema_relations(&state, session_id, parts).await
}

fn hex_digit(c: u8) -> Option<u8> {
    match c {
        b'0'..=b'9' => Some(c - b'0'),
        b'a'..=b'f' => Some(c - b'a' + 10),
        b'A'..=b'F' => Some(c - b'A' + 10),
        _ => None,
    }
}

fn decode_hex(s: &str) -> Option<Vec<u8>> {
    let b = s.as_bytes();
    if !b.len().is_multiple_of(2) {
        return None;
    }
    b.chunks(2)
        .map(|p| Some((hex_digit(p[0])? << 4) | hex_digit(p[1])?))
        .collect()
}

fn write_atomic(path: &str, bytes: &[u8]) -> AppResult<()> {
    use std::io::Write;
    if path.trim().is_empty() {
        return Err(AppError::new("No file path given"));
    }
    let target = datatrip_core::vault::expand_tilde(path.trim());
    let tmp = format!("{}.dt-tmp", target);
    let res = (|| -> std::io::Result<()> {
        let mut f = std::fs::File::create(&tmp)?;
        f.write_all(bytes)?;
        f.sync_all()?;
        std::fs::rename(&tmp, &target)
    })();
    if let Err(e) = res {
        let _ = std::fs::remove_file(&tmp);
        return Err(AppError::new(format!("Cannot write {}: {}", target, e)));
    }
    Ok(())
}

/// Writes bytes given as hex text (an exported diagram PNG) to a path the user picked in the save dialog.
#[tauri::command]
pub async fn write_binary_file(path: String, hex: String) -> AppResult<()> {
    if hex.len() / 2 > MAX_BINARY_BYTES {
        return Err(AppError::new("The image is larger than 256 MiB"));
    }
    let bytes = decode_hex(&hex).ok_or_else(|| AppError::new("Invalid image data"))?;
    tauri::async_runtime::spawn_blocking(move || write_atomic(&path, &bytes))
        .await
        .map_err(|e| AppError::new(format!("Write failed: {}", e)))?
}

#[cfg(test)]
mod tests {
    use super::decode_hex;

    #[test]
    fn hex_decoding() {
        assert_eq!(decode_hex("00ff7fA0"), Some(vec![0, 255, 127, 160]));
        assert_eq!(decode_hex(""), Some(vec![]));
        assert_eq!(decode_hex("abc"), None);
        assert_eq!(decode_hex("zz"), None);
    }
}
