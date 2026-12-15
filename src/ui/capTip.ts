// The capsule's tooltip card (board AG): the full name of a data source / database / schema / tab, with what it is
// and where it lives. It opens after 400 ms of hover and at once on keyboard focus (Esc closes it), is linked to its
// element with aria-describedby while it is open, and replaces the browser's own title tooltip for those elements
// (the title comes back when the card closes, so touch and screen readers keep it).
import { h } from "./dom";
import type { TipContent } from "./capTipData";
import { getTip } from "./capTipData";

export const TIP_DELAY_MS = 400;
const TIP_ID = "cap-tip";

/** Wires hover / focus handling for every `[data-tip]` element under `root`; the card is added to `host`. */
export class TipHost {
  private card: HTMLElement | null = null;
  private target: HTMLElement | null = null;
  private armed: HTMLElement | null = null;
  private timer = 0;
  private stash = new Map<HTMLElement, string>();

  constructor(
    private root: HTMLElement,
    private host: () => HTMLElement,
  ) {
    root.addEventListener("pointerover", (e) => {
      if (e.pointerType !== "touch") this.over(e.target);
    });
    root.addEventListener("pointerout", (e) => {
      const to = e.relatedTarget instanceof Node ? e.relatedTarget : null;
      if (this.armed && !(to && this.armed.contains(to))) this.cancel();
    });
    root.addEventListener("pointerdown", () => this.cancel());
    root.addEventListener("focusin", (e) => this.focus(e.target));
    root.addEventListener("focusout", () => this.cancel());
    window.addEventListener(
      "keydown",
      (e) => {
        if (e.key === "Escape" && this.target) this.cancel();
      },
      true,
    );
    window.addEventListener("blur", () => this.cancel());
  }

  /** The pointer is over `target` (the shell replays the first event, which arrives before this file is loaded). */
  over(target: EventTarget | null): void {
    const el = this.find(target);
    if (el === this.armed) return;
    this.cancel();
    if (el) this.arm(el, TIP_DELAY_MS);
  }

  /** Keyboard focus moved to `target`: the card opens at once. */
  focus(target: EventTarget | null): void {
    const el = this.find(target);
    if (!el) return;
    let visible = true;
    try {
      visible = el.matches(":focus-visible");
    } catch {
      /* old engine: any focus counts */
    }
    if (!visible) return;
    this.cancel();
    this.arm(el, 0);
  }

  private find(t: EventTarget | null): HTMLElement | null {
    return t instanceof Element ? t.closest<HTMLElement>("[data-tip]") : null;
  }

  private arm(el: HTMLElement, delay: number): void {
    this.armed = el;
    const title = el.getAttribute("title");
    if (title !== null) {
      this.stash.set(el, title);
      el.removeAttribute("title");
    }
    if (delay <= 0) this.show(el);
    else this.timer = window.setTimeout(() => this.show(el), delay);
  }

  /** Closes the card and gives the title back. Also called when the capsule's content is replaced. */
  cancel(): void {
    window.clearTimeout(this.timer);
    this.armed = null;
    const t = this.target;
    this.target = null;
    this.card?.remove();
    this.card = null;
    if (t) t.removeAttribute("aria-describedby");
    for (const [el, title] of this.stash) if (!el.hasAttribute("title")) el.setAttribute("title", title);
    this.stash.clear();
  }

  /** The element the card belongs to went away: close it. */
  sync(): void {
    if (this.armed && !this.armed.isConnected) this.cancel();
  }

  private show(el: HTMLElement): void {
    if (!el.isConnected) return this.cancel();
    const c = getTip(el);
    if (!c) return;
    const sheet = this.host();
    const card = h(
      "div",
      { class: "cap-tip", role: "tooltip", id: TIP_ID },
      h("div", { class: "cap-tip-kind" }, c.kind),
      h("div", { class: "cap-tip-name" }, c.name),
      ...(c.rows ?? []).map((r) => h("div", { class: "cap-tip-row" }, h("span", { class: "cap-tip-k" }, r.k), h("span", { class: "cap-tip-v" + (r.tone ? " " + r.tone : "") }, r.v))),
      c.hint ? h("div", { class: "cap-tip-hint" }, c.hint) : null,
    );
    this.card?.remove();
    sheet.appendChild(card);
    const sr = sheet.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    const cap = el.closest(".capsule")?.getBoundingClientRect() ?? r;
    const width = Math.min(340, sr.width - 16);
    card.style.width = width + "px";
    card.style.left = Math.max(8, Math.min(r.left - sr.left - 6, sr.width - width - 8)) + "px";
    card.style.top = cap.bottom - sr.top + 6 + "px";
    this.card = card;
    this.target = el;
    el.setAttribute("aria-describedby", TIP_ID);
  }
}
