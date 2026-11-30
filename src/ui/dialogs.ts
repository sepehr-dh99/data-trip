import { createOpenGuard } from "../webClient";
import { errMsg } from "./dom";
import { toast } from "./toast";

function report(error: unknown): void {
  toast(`Could not open dialog: ${errMsg(error)}`, "error");
}

/**
 * Lazily loaded dialogs and tabs: a second trigger while the module is still loading reuses the pending open instead
 * of opening twice (the dialogs' own "already open" checks only work once they are in the DOM).
 */
export const guardOpen = createOpenGuard();

export function openSettings(...args: Parameters<typeof import("./settingsDialog").openSettings>): void {
  void guardOpen("settings", () => import("./settingsDialog").then((m) => m.openSettings(...args)).catch(report));
}

export function openConnectionDialog(...args: Parameters<typeof import("./connDialog").openConnectionDialog>): void {
  void guardOpen("connection", () => import("./connDialog").then((m) => m.openConnectionDialog(...args)).catch(report));
}

export function openImportDialog(...args: Parameters<typeof import("./importDialog").openImportDialog>): void {
  void guardOpen("import", () => import("./importDialog").then((m) => m.openImportDialog(...args)).catch(report));
}
