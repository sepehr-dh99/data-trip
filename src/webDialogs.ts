// Web only (v0.19, board X "Web access"): the app-style dialogs that replace the browser's confirm() / prompt() —
// upload consent and Save as — and the save-failed card. Their logic (texts, modes, retry loop) is in webUi.ts.
import { h } from "./ui/dom";
import {
  SAVE_MODE_LABEL, fileBadge, fileNameProblem, formatSize, saveFailedSub, saveModeText, uploadConsentText,
} from "./webUi";
import type { SaveMode, SaveModeChoice, SaveRetry, UploadReason } from "./webUi";

// ---------------------------------------------------------------- modal frame

interface Open {
  el: HTMLElement;
  cancel(): void;
}

/** Open web dialogs, topmost last. */
const stack: Open[] = [];

const FOCUSABLE = "button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [href], [tabindex]:not([tabindex='-1'])";

// One capture listener, registered when this module loads (before any app dialog registers its own): Escape and Tab
// belong to the topmost web dialog, so a dialog underneath (Export results) does not close with it.
window.addEventListener("keydown", (e) => {
  const top = stack[stack.length - 1];
  if (!top) return;
  if (e.key === "Escape") {
    e.preventDefault();
    e.stopImmediatePropagation();
    top.cancel();
  } else if (e.key === "Tab") {
    const items = [...top.el.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((item) => item.offsetParent !== null);
    if (!items.length) return;
    const first = items[0];
    const last = items[items.length - 1];
    const inside = top.el.contains(document.activeElement);
    if (!inside || (e.shiftKey && document.activeElement === first)) {
      e.preventDefault();
      (e.shiftKey ? last : first).focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
    e.stopImmediatePropagation();
  }
}, true);

/**
 * A modal web dialog: scrim, `role="dialog"` with `aria-modal`, focus kept inside (Tab / Shift+Tab wrap), Escape and
 * a click on the scrim cancel. Focus returns to where it was when the dialog closes.
 */
function modal(title: string, content: Node[], cancel: () => void): { dialog: HTMLElement; close(): void } {
  const before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const overlay = h("div", { class: "overlay web-overlay" });
  const titleId = "dt-web-dialog-" + Math.random().toString(36).slice(2, 8);
  const dialog = h(
    "div",
    { class: "dialog web-dialog", role: "dialog", "aria-modal": "true", "aria-labelledby": titleId },
    h("div", { class: "web-dialog-title", id: titleId }, title),
    content,
  );
  overlay.append(dialog);
  overlay.addEventListener("pointerdown", (e) => {
    if (e.target === overlay) entry.cancel();
  });
  const entry: Open = { el: dialog, cancel };
  stack.push(entry);
  document.body.append(overlay);
  return {
    dialog,
    close: () => {
      const i = stack.indexOf(entry);
      if (i >= 0) stack.splice(i, 1);
      overlay.classList.add("leaving");
      window.setTimeout(() => overlay.remove(), 160);
      if (before?.isConnected) before.focus();
    },
  };
}

const button = (label: string, primary: boolean, run: () => void): HTMLButtonElement =>
  h("button", { class: primary ? "btn primary" : "btn", type: "button", onclick: run }, label);

// ---------------------------------------------------------------- upload consent

/** Asks before a file on this computer is uploaded to the workspace (preview, import, run, open a copy). */
export function confirmUpload(file: { name: string; size: number }, reason: UploadReason): Promise<boolean> {
  return new Promise((resolve) => {
    const text = uploadConsentText(reason);
    let settled = false;
    const done = (ok: boolean): void => {
      if (settled) return;
      settled = true;
      frame.close();
      resolve(ok);
    };
    const size = formatSize(file.size);
    const ok = button(text.ok, true, () => done(true));
    const frame = modal(text.title, [
      h(
        "div",
        { class: "web-file-chip" },
        h("span", { class: "web-file-badge", "aria-hidden": "true" }, fileBadge(file.name)),
        h("div", { class: "web-file-meta" },
          h("div", { class: "web-file-name" }, file.name),
          h("div", { class: "web-file-where" }, size ? `${size} · on this computer` : "On this computer")),
      ),
      h("div", { class: "web-dialog-text" }, text.text),
      h("div", { class: "web-dialog-foot" }, button("Cancel", false, () => done(false)), ok),
    ], () => done(false));
    ok.focus();
  });
}

// ---------------------------------------------------------------- save as

export interface SaveAsOptions {
  title: string;
  suggested: string;
  choice: SaveModeChoice;
  /**
   * Saves with the chosen mode and name. Called directly in the click (the folder picker needs the user's action);
   * null = the user cancelled the browser's own picker (the dialog stays open). Errors are shown in the dialog.
   */
  run(mode: SaveMode, name: string): Promise<string | null>;
}

/** The web Save as dialog: file name, mode note ("Choose a folder" / "Download"), primary "Choose location…" / "Download". */
export function saveAsDialog(o: SaveAsOptions): Promise<string | null> {
  return new Promise((resolve) => {
    let mode = o.choice.initial;
    let settled = false;
    let busy = false;
    const done = (path: string | null): void => {
      if (settled) return;
      settled = true;
      frame.close();
      resolve(path);
    };
    const input = h("input", { class: "input web-input", type: "text", value: o.suggested, spellcheck: false, autocomplete: "off" });
    const error = h("div", { class: "web-dialog-error", role: "alert" });
    const note = h("div", { class: "web-dialog-text" });
    // A submit button: Enter in the name field and the click both submit the form (inside the user's action).
    const primary = h("button", { class: "btn primary", type: "submit" });
    const segButtons = o.choice.modes.map((m) => {
      const b = h("button", { class: "seg-btn", type: "button", role: "radio", onclick: () => setMode(m) }, SAVE_MODE_LABEL[m]);
      b.dataset.mode = m;
      return b;
    });
    const seg = o.choice.modes.length > 1 ? h("div", { class: "seg web-seg", role: "radiogroup", "aria-label": "How to save" }, segButtons) : null;
    function setMode(m: SaveMode): void {
      mode = m;
      const text = saveModeText(m);
      note.textContent = text.note;
      primary.textContent = text.button;
      for (const b of segButtons) {
        const on = b.dataset.mode === m;
        b.classList.toggle("on", on);
        b.setAttribute("aria-checked", String(on));
      }
      error.textContent = "";
    }
    async function submit(): Promise<void> {
      if (busy) return;
      const name = input.value.trim();
      const problem = fileNameProblem(name);
      if (problem) {
        error.textContent = problem;
        input.focus();
        return;
      }
      error.textContent = "";
      busy = true;
      primary.disabled = true;
      let pending: Promise<string | null>;
      try {
        pending = o.run(mode, name);
      } catch (e) {
        pending = Promise.reject(e);
      }
      try {
        const path = await pending;
        if (path) done(path);
      } catch (e) {
        error.textContent = e instanceof Error ? e.message : String((e as { message?: string })?.message ?? e);
      } finally {
        busy = false;
        primary.disabled = false;
      }
    }
    const form = h("form", { class: "web-dialog-form" },
      h("label", { class: "web-field" }, h("span", null, "File name"), input),
      seg,
      note,
      error,
      h("div", { class: "web-dialog-foot" }, button("Cancel", false, () => done(null)), primary));
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      void submit();
    });
    const frame = modal(o.title, [form], () => done(null));
    setMode(mode);
    input.focus();
    // Select the name without its extension, like the desktop save dialogs.
    const dot = input.value.lastIndexOf(".");
    input.setSelectionRange(0, dot > 0 ? dot : input.value.length);
  });
}

// ---------------------------------------------------------------- save-failed card

/** Keeps the save-failed card in sync with `retry` (call after every change). */
export function saveFailedCard(retry: SaveRetry, now: () => number = Date.now): () => void {
  let card: HTMLElement | null = null;
  let sub: HTMLElement | null = null;
  return () => {
    if (!retry.visible) {
      card?.remove();
      card = sub = null;
      return;
    }
    const text = saveFailedSub(retry.lastSaved, now(), retry.interval);
    if (card && sub) {
      if (sub.textContent !== text) sub.textContent = text;
      return;
    }
    // The sub line changes every minute: not announced again (aria-live off inside the alert).
    sub = h("div", { class: "web-card-sub", "aria-live": "off" }, text);
    card = h(
      "div",
      { class: "web-save-failed", role: "alert" },
      h(
        "div",
        { class: "web-card-head" },
        h("span", { class: "web-card-ico", "aria-hidden": "true" }, "!"),
        h("div", { class: "web-card-titles" }, h("div", { class: "web-card-title" }, "Couldn’t save your workspace"), sub),
        h("button", { class: "icon-btn web-card-x", type: "button", "aria-label": "Dismiss", onclick: () => retry.dismiss() }, "✕"),
      ),
      h("div", { class: "web-card-text" },
        "Your consoles are still open here. Keep this tab open until saving works again — closing it now loses the changes since the last save."),
      h("div", { class: "web-card-actions" },
        button("Retry now", true, () => retry.retryNow()),
        button("Dismiss", false, () => retry.dismiss())),
    );
    document.body.append(card);
  };
}
