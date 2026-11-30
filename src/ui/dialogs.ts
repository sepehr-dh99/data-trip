import { createOpenGuard } from "../webClient";
import { isModuleLoadError } from "../webUi";
import { errMsg } from "./dom";
import { toast, toastTitled } from "./toast";

/** A lazily loaded dialog / tab could not open: a chunk that failed to load, or an error of the component itself. */
export function reportOpenFailure(thing: string, error: unknown): void {
  const message = errMsg(error);
  if (isModuleLoadError(message)) toastTitled(`Couldn’t open ${thing}`, "Part of the app failed to load. Try again.");
  else toast(`Couldn’t open ${thing}: ${message}`, "error");
}

const report = (thing: string) => (error: unknown): void => reportOpenFailure(thing, error);

/**
 * Lazily loaded dialogs and tabs: a second trigger while the module is still loading reuses the pending open instead
 * of opening twice (the dialogs' own "already open" checks only work once they are in the DOM).
 */
export const guardOpen = createOpenGuard();

export function openSettings(...args: Parameters<typeof import("./settingsDialog").openSettings>): void {
  void guardOpen("settings", () => import("./settingsDialog").then((m) => m.openSettings(...args)).catch(report("Settings")));
}

export function openConnectionDialog(...args: Parameters<typeof import("./connDialog").openConnectionDialog>): void {
  void guardOpen("connection", () => import("./connDialog").then((m) => m.openConnectionDialog(...args)).catch(report("the connection dialog")));
}

export function openImportDialog(...args: Parameters<typeof import("./importDialog").openImportDialog>): void {
  void guardOpen("import", () => import("./importDialog").then((m) => m.openImportDialog(...args)).catch(report("DataGrip import")));
}
