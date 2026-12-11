//! Saved queries (v0.25, board AE): the user's library of named queries lives in `<config>/saved_queries.json`
//! next to `workspace.json` — on the hosted build that directory is the signed-in user's own workspace, so the
//! library is private per user and never shared. The shape of the document is owned by the frontend
//! (`src/ui/savedModel.ts`); the backend only refuses what cannot be a library, so a broken client cannot fill the
//! disk of a hosted instance. Saved queries never run by themselves: nothing here touches a database.

use crate::error::{AppError, AppResult};

/// Largest saved library (serialized JSON). Below the hosted 10 MiB operation body limit.
pub const MAX_BYTES: usize = 8 * 1024 * 1024;
/// Most queries one library may hold.
pub const MAX_QUERIES: usize = 5000;

/// Checks a library document before it is written: a JSON object whose `queries` (when present) is an array of at
/// most [`MAX_QUERIES`] objects, at most [`MAX_BYTES`] when serialized.
pub fn validate(doc: &serde_json::Value) -> AppResult<()> {
    let Some(obj) = doc.as_object() else {
        return Err(AppError::new("Saved queries must be a JSON object."));
    };
    if let Some(queries) = obj.get("queries") {
        let Some(list) = queries.as_array() else {
            return Err(AppError::new("Saved queries: \"queries\" must be a list."));
        };
        if list.len() > MAX_QUERIES {
            return Err(AppError::new(format!(
                "A library holds at most {MAX_QUERIES} saved queries."
            )));
        }
        if list.iter().any(|q| !q.is_object()) {
            return Err(AppError::new(
                "Saved queries: every query must be an object.",
            ));
        }
    }
    if serde_json::to_vec(doc)?.len() > MAX_BYTES {
        return Err(AppError::new(
            "The saved queries are too large to store (8 MiB at most).",
        ));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn accepts_an_empty_and_a_normal_library() {
        assert!(validate(&json!({})).is_ok());
        assert!(validate(&json!({"v": 1, "queries": [], "folders": []})).is_ok());
        assert!(validate(&json!({"v": 1, "queries": [{"id": "a", "sql": "select 1"}]})).is_ok());
    }

    #[test]
    fn refuses_what_is_not_a_library() {
        assert!(validate(&json!([])).is_err());
        assert!(validate(&json!("x")).is_err());
        assert!(validate(&json!({"queries": {"a": 1}})).is_err());
        assert!(validate(&json!({"queries": [1]})).is_err());
        assert!(validate(&json!({"queries": [null]})).is_err());
    }

    #[test]
    fn refuses_too_many_queries() {
        let many: Vec<_> = (0..=MAX_QUERIES).map(|i| json!({ "id": i })).collect();
        assert!(validate(&json!({ "queries": many })).is_err());
        let ok: Vec<_> = (0..MAX_QUERIES).map(|i| json!({ "id": i })).collect();
        assert!(validate(&json!({ "queries": ok })).is_ok());
    }

    #[test]
    fn refuses_an_oversized_document() {
        let big = "x".repeat(MAX_BYTES);
        let err = validate(&json!({ "queries": [{ "sql": big }] })).unwrap_err();
        assert!(err.message.contains("too large"));
    }
}
