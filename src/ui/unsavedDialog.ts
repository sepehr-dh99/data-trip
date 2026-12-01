// v0.21 (board Y "Unsaved files"): the dialog shown when quitting / closing DataTrip (desktop) or signing out (web)
// while consoles bound to SQL files have unsaved changes, and the flow around it: pick the files to save, save them
// through the console's own Save (FILE_CHANGED conflict prompt included), or leave without saving. Texts and the file
// list are pure (unsavedFiles.ts); the frame (focus trap, Escape) is ui/modal.ts.
import { h } from "./dom";
import { modal } from "./modal";
import { toast } from "./toast";
import { exitTexts, fileState, fileWhere, unsavedFiles } from "./unsavedFiles";
import type { ExitAction, UnsavedFile } from "./unsavedFiles";
import type { ConsolePane } from "./console";

export type UnsavedChoice = { kind: "cancel" } | { kind: "discard" } | { kind: "save"; ids: string[] };

/** The dialog: every file checked at first; Cancel / Escape / a click on the scrim keep the app open. */
export function unsavedDialog(action: ExitAction, files: UnsavedFile[], web: boolean): Promise<UnsavedChoice> {
  return new Promise((resolve) => {
    let settled = false;
    const done = (c: UnsavedChoice): void => {
      if (settled) return;
      settled = true;
      frame.close();
      resolve(c);
    };
    const checked = new Set(files.map((f) => f.id));
    const first = exitTexts(action, files.length, checked.size);
    const save = h("button", { class: "btn primary ud-save", type: "button", onclick: () => done(checked.size ? { kind: "save", ids: files.filter((f) => checked.has(f.id)).map((f) => f.id) } : { kind: "discard" }) });
    const sync = (): void => {
      save.textContent = exitTexts(action, files.length, checked.size).save;
    };
    const rows = files.map((f) => {
      const box = h("input", {
        type: "checkbox",
        class: "ud-check",
        checked: true,
        "aria-label": `Save ${f.name}`,
        onchange: () => {
          if (box.checked) checked.add(f.id);
          else checked.delete(f.id);
          sync();
        },
      });
      return h(
        "label",
        { class: "ud-file" },
        box,
        h("span", { class: "ud-file-text" }, h("span", { class: "ud-file-name" }, f.name), h("span", { class: "ud-file-where" }, fileWhere(f, web))),
        h("span", { class: "ud-file-state" }, fileState(f)),
      );
    });
    const frame = modal(
      first.title,
      [
        h("div", { class: "ud-sub" }, first.sub),
        h("div", { class: "ud-list", role: "group", "aria-label": "Files to save" }, rows),
        h("div", { class: "ud-note" }, first.note),
        h(
          "div",
          { class: "ud-foot" },
          h("button", { class: "btn ud-cancel", type: "button", onclick: () => done({ kind: "cancel" }) }, "Cancel"),
          h("div", { class: "spacer" }),
          h("button", { class: "btn ud-discard", type: "button", onclick: () => done({ kind: "discard" }) }, first.discard),
          save,
        ),
      ],
      () => done({ kind: "cancel" }),
      { overlayClass: "overlay unsaved-overlay", dialogClass: "dialog unsaved-dialog", titleClass: "ud-title" },
    );
    sync();
    save.focus();
  });
}

/** What the flow needs from the shell. */
export interface UnsavedHost {
  /** Open consoles in tab order. */
  consoles(): ConsolePane[];
  activate(c: ConsolePane): void;
}

/**
 * Before quitting / closing / signing out: true = go ahead (nothing unsaved, files saved or "Don't save"); false =
 * stay (Cancel, or a save hit a conflict / was cancelled / failed — that console is left active and focused).
 */
export async function resolveUnsavedFiles(action: ExitAction, host: UnsavedHost, web: boolean): Promise<boolean> {
  const panes = host.consoles();
  const files = unsavedFiles(panes.map((c, i) => ({ id: String(i), title: c.title, ...c.file.unsavedState() })));
  if (!files.length) return true;
  const choice = await unsavedDialog(action, files, web);
  if (choice.kind === "cancel") return false;
  if (choice.kind === "discard") return true;
  for (const id of choice.ids) {
    const pane = panes[Number(id)];
    if (!pane || !pane.file.dirty) continue;
    // the console is visible while it saves (a FILE_CHANGED prompt or a browser picker belongs to it)
    host.activate(pane);
    let ok = false;
    try {
      ok = await pane.file.save();
    } catch (e) {
      ok = false;
      console.warn("Save before exit failed:", e);
    }
    if (!ok || pane.file.dirty) {
      host.activate(pane);
      pane.focus();
      const verb = action === "signOut" ? "Signing out" : action === "restart" ? "The restart" : action === "close" ? "Closing" : "Quitting";
      toast(`${verb} was stopped: ${pane.file.name} isn’t saved yet.`, "info");
      return false;
    }
  }
  return true;
}
