// App-style modal frame shared by the web dialogs (v0.19: upload consent, Save as) and the unsaved-files dialog
// (v0.21, both builds): scrim, `role="dialog"` with `aria-modal`, titled by its heading, focus kept inside (Tab /
// Shift+Tab wrap), Escape and a click on the scrim cancel; focus returns to where it was when the dialog closes.
import { h } from "./dom";

interface Open {
  el: HTMLElement;
  cancel(): void;
}

/** Open modal frames, topmost last. */
const stack: Open[] = [];

const FOCUSABLE = "button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [href], [tabindex]:not([tabindex='-1'])";

// One capture listener, registered when this module loads (before any app dialog registers its own): Escape and Tab
// belong to the topmost frame, so a dialog underneath (Export results) does not close with it.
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

export interface ModalOptions {
  /** Class names of the scrim (default "overlay web-overlay"). */
  overlayClass?: string;
  /** Class names of the dialog (default "dialog web-dialog"). */
  dialogClass?: string;
  /** Class names of the heading (default "web-dialog-title"). */
  titleClass?: string;
}

/** A modal frame titled `title` around `content`; `cancel` runs on Escape and on a click on the scrim. */
export function modal(title: string, content: Node[], cancel: () => void, o: ModalOptions = {}): { dialog: HTMLElement; close(): void } {
  const before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const overlay = h("div", { class: o.overlayClass ?? "overlay web-overlay" });
  const titleId = "dt-dialog-" + Math.random().toString(36).slice(2, 8);
  const dialog = h(
    "div",
    { class: o.dialogClass ?? "dialog web-dialog", role: "dialog", "aria-modal": "true", "aria-labelledby": titleId },
    h("div", { class: o.titleClass ?? "web-dialog-title", id: titleId }, title),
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
