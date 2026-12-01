// In-app help entry points (v0.15, board S). v0.21: the help center, the article popovers and the article texts
// (./helpView, ../help/articles) load on first use so they stay out of the initial bundle. What must be known
// at once stays here: whether an error has an article (../help/errorHelp) and the small buttons themselves.
import { errorArticleFor } from "../help/errorHelp";
import { h } from "./dom";
import { toast } from "./toast";
import type { ErrorHelpContext, HelpHost } from "./helpView";
import "../styles/help.css";

export type { ErrorHelpContext, HelpHost } from "./helpView";

type View = typeof import("./helpView");

let host: HelpHost | null = null;
let view: View | null = null;
let loading: Promise<View> | null = null;

function load(): Promise<View> {
  loading ??= import("./helpView").then(
    (v) => {
      if (host) v.initHelp(host);
      view = v;
      return v;
    },
    (e: unknown) => {
      loading = null; // a failed chunk load can be retried on the next click
      throw e;
    },
  );
  return loading;
}

function withView(f: (v: View) => void): void {
  load().then(f, () => toast("Couldn’t open help: part of the app failed to load. Try again.", "error"));
}

export function initHelp(h0: HelpHost): void {
  host = h0;
  view?.initHelp(h0);
}

export function isHelpOpen(): boolean {
  return view?.isHelpOpen() ?? false;
}

/** Opens the help center (at article `id` when given). */
export function openHelp(id?: string): void {
  withView((v) => v.openHelp(id));
}

/** The troubleshooting article for an error message, or null. */
export function helpForError(msg: string, ctx: ErrorHelpContext = {}): string | null {
  return errorArticleFor(msg, ctx);
}

/** "? What does this mean" for a known error (null when there is no article for it). */
export function errorHelpButton(msg: string, ctx: ErrorHelpContext = {}): HTMLButtonElement | null {
  const id = helpForError(msg, ctx);
  if (!id) return null;
  const b = h("button", { class: "btn sm help-err-btn", type: "button", title: "Open the matching help article" }, h("span", { class: "help-q", "aria-hidden": "true" }, "?"), "What does this mean?");
  b.addEventListener("click", (e) => {
    e.stopPropagation();
    withView((v) => v.toggleErrorPopover(b, id, ctx));
  });
  return b;
}

/** A small ? next to a dialog field label: one-line tooltip, click for the article. */
export function helpHint(id: string, tip: string): HTMLButtonElement {
  const b = h("button", { class: "help-hint", type: "button", title: tip, "aria-label": `Help: ${tip}`, tabindex: "-1" }, "?");
  b.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    withView((v) => v.openHelpPopover(b, id, tip));
  });
  return b;
}
