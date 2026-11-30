//! Task spawning that works with or without an ambient Tokio runtime.
//!
//! Before the core crate was split out, background work went through `tauri::async_runtime::spawn`, which
//! always has a (global) runtime. `tokio::spawn` panics when called outside a runtime context, e.g. from a
//! `Drop` impl that runs on a plain thread. [`spawn`] uses the current runtime when there is one and otherwise
//! a small lazily created background runtime.

use std::future::Future;
use std::sync::OnceLock;
use tokio::runtime::{Builder, Handle, Runtime};
use tokio::task::JoinHandle;

fn fallback() -> Option<&'static Runtime> {
    static RT: OnceLock<Option<Runtime>> = OnceLock::new();
    RT.get_or_init(|| {
        Builder::new_multi_thread()
            .worker_threads(1)
            .thread_name("datatrip-background")
            .enable_all()
            .build()
            .ok()
    })
    .as_ref()
}

/// The current runtime's handle, else the background runtime's (`None` only if that could not be created).
pub fn handle() -> Option<Handle> {
    match Handle::try_current() {
        Ok(h) => Some(h),
        Err(_) => fallback().map(|rt| rt.handle().clone()),
    }
}

/// Spawns `fut` without panicking outside a runtime. Returns `None` (and drops `fut`) only when no runtime
/// exists and none could be created; callers treat the work as best-effort cleanup.
pub fn spawn<F>(fut: F) -> Option<JoinHandle<F::Output>>
where
    F: Future + Send + 'static,
    F::Output: Send + 'static,
{
    handle().map(|h| h.spawn(fut))
}

#[cfg(test)]
mod tests {
    #[test]
    fn spawn_outside_a_runtime_does_not_panic() {
        let (tx, rx) = std::sync::mpsc::channel();
        let joined = super::spawn(async move {
            let _ = tx.send(7);
        });
        assert!(joined.is_some());
        assert_eq!(rx.recv_timeout(std::time::Duration::from_secs(5)), Ok(7));
    }
}
