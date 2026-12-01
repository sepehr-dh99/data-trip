//! v0.21: quitting / closing DataTrip with unsaved SQL files (board Y "Unsaved files").
//!
//! Once the frontend listens (`set_exit_guard(true)`), a window close, the macOS Quit item (⌘Q) and an exit request of
//! the event loop without an exit code are not carried out at once: the event `quit-requested` (payload `"close"` or
//! `"quit"`) asks the frontend, which shows the unsaved-files dialog when needed, saves the workspace and then calls
//! `app_exit`. After `app_exit` nothing is asked again. Exits with a code (`app_exit` itself, the updater's restart)
//! are never held. Without the guard (frontend not loaded, or failed) everything closes as before.

use std::sync::atomic::{AtomicBool, Ordering};
use tauri::{AppHandle, Emitter, Runtime};

/// Event asking the frontend whether DataTrip may quit; payload `"close"` (window) or `"quit"` (app).
pub const QUIT_REQUESTED: &str = "quit-requested";

/// Label of the app's main window (tauri.conf.json). Only closing this window means "close DataTrip".
pub const MAIN_WINDOW: &str = "main";

/// Whether closing the window `label` must go through the unsaved-files question. Other windows (the Vault
/// sign-in window, which DataTrip closes itself once the login finishes) close normally: asking for them made
/// the frontend quit the whole app (fixed in 0.6.1).
pub fn guards_close_of(label: &str) -> bool {
    label == MAIN_WINDOW
}

static GUARD: AtomicBool = AtomicBool::new(false);
static APPROVED: AtomicBool = AtomicBool::new(false);

/// Asks the frontend instead of quitting / closing now. `false`: nobody decides (no guard, already approved, or the
/// event could not be sent), the caller goes on as usual.
pub fn ask<R: Runtime>(app: &AppHandle<R>, kind: &str) -> bool {
    if !GUARD.load(Ordering::SeqCst) || APPROVED.load(Ordering::SeqCst) {
        return false;
    }
    app.emit(QUIT_REQUESTED, kind.to_string()).is_ok()
}

/// The frontend listens for `quit-requested` (true) or stopped doing so (false).
#[tauri::command]
pub fn set_exit_guard(enabled: bool) {
    GUARD.store(enabled, Ordering::SeqCst);
}

/// Quits DataTrip for real (the frontend has decided about unsaved files).
#[tauri::command]
pub fn app_exit(app: AppHandle) {
    APPROVED.store(true, Ordering::SeqCst);
    app.exit(0);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_main_window_close_is_guarded() {
        assert!(guards_close_of("main"));
        assert!(!guards_close_of("vault-oidc"));
        assert!(!guards_close_of(""));
    }
}
