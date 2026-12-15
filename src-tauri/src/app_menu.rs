//! The app menu. macOS: a native menu bar; every custom item emits the Tauri event `menu` with its id
//! (the frontend's `App.runCommand` handles it, `src/ui/appMenu.ts`). Windows / Linux: no native menu bar
//! (the window stays clean); the frontend shows the same structure from a ☰ button instead.
//!
//! Custom items have no accelerators on purpose: their shortcuts are handled (and remappable) in the webview,
//! and a menu accelerator would fire the action a second time. The predefined Edit items keep theirs, so
//! ⌘C / ⌘V / ⌘Z keep working in every text field. v0.21: Quit is a custom item with ⌘Q (not a webview shortcut)
//! instead of the predefined one, so it can ask about unsaved SQL files first (exit.rs); without the frontend's
//! guard it quits at once as before.

use tauri::{Builder, Runtime};

#[cfg(target_os = "macos")]
use tauri::menu::{Menu, MenuBuilder, MenuItemBuilder, PredefinedMenuItem, SubmenuBuilder};
#[cfg(target_os = "macos")]
use tauri::{AppHandle, Emitter};

/// Event sent to the frontend when a custom menu item is clicked; the payload is the item id.
pub const MENU_EVENT: &str = "menu";

/// v0.21: id of the custom Quit item (⌘Q).
#[cfg(target_os = "macos")]
const QUIT_ID: &str = "quit";

/// Installs the native menu bar (macOS only; elsewhere the builder is returned unchanged).
#[cfg(target_os = "macos")]
pub fn with_app_menu<R: Runtime>(builder: Builder<R>) -> Builder<R> {
    builder.menu(build::<R>).on_menu_event(|app, event| {
        if event.id().0.as_str() == QUIT_ID {
            if !crate::exit::ask(app, "quit") {
                app.exit(0);
            }
            return;
        }
        let _ = app.emit(MENU_EVENT, event.id().0.clone());
    })
}

/// Installs the native menu bar (macOS only; elsewhere the builder is returned unchanged).
#[cfg(not(target_os = "macos"))]
pub fn with_app_menu<R: Runtime>(builder: Builder<R>) -> Builder<R> {
    builder
}

#[cfg(target_os = "macos")]
fn build<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<Menu<R>> {
    let datatrip = SubmenuBuilder::new(app, "DataTrip")
        .item(&PredefinedMenuItem::about(
            app,
            Some("About DataTrip"),
            None,
        )?)
        .separator()
        .text("settings", "Settings…")
        .text("keyboardShortcuts", "Keyboard shortcuts…")
        .separator()
        .item(&PredefinedMenuItem::hide(app, Some("Hide DataTrip"))?)
        .item(&PredefinedMenuItem::hide_others(app, None)?)
        .item(&PredefinedMenuItem::show_all(app, None)?)
        .separator()
        .item(
            &MenuItemBuilder::with_id(QUIT_ID, "Quit DataTrip")
                .accelerator("CmdOrCtrl+Q")
                .build(app)?,
        )
        .build()?;
    // v0.26 (board AF): File › Import data sources ▸ From DataTrip file… / From DataGrip…
    let import_sources = SubmenuBuilder::new(app, "Import data sources")
        .text("importSources", "From DataTrip file…")
        .text("importDataGrip", "From DataGrip…")
        .build()?;
    let file = SubmenuBuilder::new(app, "File")
        .text("newConnection", "New connection…")
        .text("newConsole", "New console")
        .text("newCrossSource", "New cross-source console")
        .separator()
        .text("openFile", "Open SQL file…")
        .text("saveFile", "Save")
        .text("saveFileAs", "Save as…")
        .text("exportSelection", "Export selection as .sql…")
        .text("saveQuery", "Save query…")
        .text("importSavedQueries", "Import saved queries…")
        .text("exportSavedQueries", "Export saved queries…")
        .text("runSqlFile", "Run SQL file on a data source…")
        .text("importData", "Import data…")
        .text("newTable", "New table…")
        .text("showDdl", "Show DDL")
        .separator()
        .item(&import_sources)
        .text("exportSources", "Export data sources…")
        .text("duplicateSource", "Duplicate data source…")
        .text("vaultProfiles", "Vault profiles…")
        .text("sshProfiles", "SSH configurations…")
        .separator()
        .text("reopenTab", "Reopen closed tab")
        .text("closeTab", "Close tab")
        .build()?;
    let edit = SubmenuBuilder::new(app, "Edit")
        .item(&PredefinedMenuItem::undo(app, None)?)
        .item(&PredefinedMenuItem::redo(app, None)?)
        .separator()
        .item(&PredefinedMenuItem::cut(app, None)?)
        .item(&PredefinedMenuItem::copy(app, None)?)
        .item(&PredefinedMenuItem::paste(app, None)?)
        .item(&PredefinedMenuItem::select_all(app, None)?)
        .build()?;
    let view = SubmenuBuilder::new(app, "View")
        .text("tabsTop", "Tabs on top")
        .text("tabsLeft", "Tabs on the left")
        .text("tabsRight", "Tabs on the right")
        .separator()
        .text("toggleSidebar", "Show / hide sidebar")
        .text("compactExplorer", "Compact explorer")
        .separator()
        .text("queryHistory", "Query history")
        .text("savedQueries", "Saved queries")
        .text("commandPalette", "Command palette…")
        .build()?;
    let console = SubmenuBuilder::new(app, "Console")
        .text("runStatement", "Run statement")
        .text("runAll", "Run all")
        .text("cancel", "Cancel query")
        .separator()
        .text("formatSql", "Format SQL")
        .text("askAi", "Ask AI…")
        .text("explain", "Explain plan")
        .text("goToDeclaration", "Go to declaration")
        .text("quickFix", "Show quick fixes")
        .text("showProblems", "Problems")
        .separator()
        .text("attachSource", "Attach source…")
        .separator()
        .text("reconnect", "Reconnect data source")
        .build()?;
    // Tools: the workspaces that aren't tied to one console (schema compare, performance, diagram, sessions).
    let tools = SubmenuBuilder::new(app, "Tools")
        .text("compareSchemas", "Schema compare…")
        .text("showDiagram", "Show diagram")
        .separator()
        .text("performance", "Performance insights")
        .text("slowQueries", "My slow queries")
        .text("sessions", "Sessions & locks")
        .separator()
        .text("schemaRegistry", "Kafka schema registry")
        .build()?;
    let window = SubmenuBuilder::new(app, "Window")
        .item(&PredefinedMenuItem::minimize(app, None)?)
        .item(&PredefinedMenuItem::maximize(app, Some("Zoom"))?)
        .separator()
        .text("nextTab", "Next tab")
        .text("prevTab", "Previous tab")
        .text("jumpToTab", "Jump to tab…")
        .build()?;
    let help = SubmenuBuilder::new(app, "Help")
        .text("help", "DataTrip help")
        .text("welcomeTour", "Welcome tour")
        .separator()
        .text("helpShortcuts", "Keyboard shortcuts…")
        .text("crossSourceGuide", "Cross-source queries guide")
        .text("helpPalette", "Command palette…")
        .separator()
        .text("checkUpdates", "Check for updates…")
        .build()?;
    MenuBuilder::new(app)
        .items(&[&datatrip, &file, &edit, &view, &console, &tools, &window, &help])
        .build()
}
