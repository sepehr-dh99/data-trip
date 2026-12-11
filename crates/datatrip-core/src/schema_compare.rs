//! Schema compare (board AA): the commands. `schema_snapshot` reads one part of a schema on a session
//! (`schema_snapshot.rs`); `schema_compare` and `schema_migration` are pure: they take the snapshots the UI read
//! (one per part and side, merged here) and return the comparison / the migration script. Nothing here runs
//! anything on a database except the catalog reads of `schema_snapshot`.

use crate::error::{AppError, AppResult};
use crate::schema_diff::{compare, merge, CompareOptions, Comparison};
use crate::schema_migrate::{
    default_selection, plan, script, Change, Labels, Script, ScriptOptions,
};
use crate::schema_model::SchemaSnapshot;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CompareResult {
    pub comparison: Comparison,
    /// Steps that make the target like the source.
    pub changes: Vec<Change>,
    /// Ticked by default: the safe ones.
    pub selection: Vec<String>,
}

/// Most snapshot parts accepted per side (one per part, with retries).
pub const MAX_PARTS: usize = 32;

fn sides(
    source: Vec<SchemaSnapshot>,
    target: Vec<SchemaSnapshot>,
) -> AppResult<(SchemaSnapshot, SchemaSnapshot)> {
    if source.is_empty()
        || target.is_empty()
        || source.len() > MAX_PARTS
        || target.len() > MAX_PARTS
    {
        return Err(AppError::new("Both sides need a schema snapshot"));
    }
    let (s, t) = (merge(source), merge(target));
    if s.dialect != t.dialect {
        return Err(AppError::new(
            "Schema compare needs the same engine on both sides",
        ));
    }
    Ok((s, t))
}

pub fn schema_compare(
    source: Vec<SchemaSnapshot>,
    target: Vec<SchemaSnapshot>,
    options: CompareOptions,
    script_options: ScriptOptions,
    labels: Labels,
) -> AppResult<CompareResult> {
    let (s, t) = sides(source, target)?;
    let p = plan(&s, &t, &options, &script_options, &labels);
    Ok(CompareResult {
        comparison: compare(&s, &t, &options),
        selection: default_selection(&p),
        changes: p.changes,
    })
}

pub fn schema_migration(
    source: Vec<SchemaSnapshot>,
    target: Vec<SchemaSnapshot>,
    options: CompareOptions,
    script_options: ScriptOptions,
    labels: Labels,
    selected: Vec<String>,
) -> AppResult<Script> {
    let (s, t) = sides(source, target)?;
    let p = plan(&s, &t, &options, &script_options, &labels);
    Ok(script(&p, &selected, &script_options, &labels))
}
