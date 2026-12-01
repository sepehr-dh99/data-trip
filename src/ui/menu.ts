import { h, icon } from "./dom";

export interface MenuItem {
  label?: string;
  icon?: string;
  /** Radio-style item: shows a check mark in the icon slot when true. */
  checked?: boolean;
  /** Right-aligned hint, e.g. a shortcut. */
  hint?: string;
  danger?: boolean;
  disabled?: boolean;
  sep?: boolean;
  onClick?: () => void;
  /** v0.21: a submenu, opened beside the item on hover, click, → or Enter (← / Escape go back to this item). */
  submenu?: MenuItem[];
  /** v0.21: the item was hovered or got focus (e.g. the Copy as preview). */
  onActive?: () => void;
  /** v0.21: tooltip (e.g. why the item is disabled). */
  title?: string;
}

export interface MenuOptions {
  /** Open upwards: `y` is the bottom edge of the menu instead of its top. */
  above?: boolean;
  /** Minimum width in px (e.g. the width of the anchoring button). */
  minWidth?: number;
  /** Called after the menu closed for any reason. */
  onClose?: () => void;
  /** Non-interactive content above the items (e.g. the web account menu's name and sign-in method). */
  head?: HTMLElement;
  /** Extra class names of the menu element. */
  className?: string;
  /** Fixed width in px (e.g. the anchoring chip's). */
  width?: number;
}

let current: HTMLElement | null = null;
/** v0.21: the open submenu of the current menu (one level). */
let currentSub: HTMLElement | null = null;
let currentCleanup: (() => void) | null = null;

export function closeMenu(): void {
  if (currentSub) {
    currentSub.remove();
    currentSub = null;
  }
  if (current) {
    current.remove();
    current = null;
  }
  const c = currentCleanup;
  currentCleanup = null;
  c?.();
}

export function isMenuOpen(): boolean {
  return current !== null;
}

interface BuiltList {
  el: HTMLElement;
  buttons: HTMLButtonElement[];
  items: Map<HTMLButtonElement, MenuItem>;
}

/** Item rows of one menu level; `act(row, item, how)` gets clicks, hovers and focus. */
function buildList(el: HTMLElement, items: MenuItem[], act: (row: HTMLButtonElement, it: MenuItem, how: "click" | "enter" | "focus") => void): BuiltList {
  const buttons: HTMLButtonElement[] = [];
  const map = new Map<HTMLButtonElement, MenuItem>();
  for (const it of items) {
    if (it.sep) {
      el.appendChild(h("div", { class: "ctx-sep", role: "separator" }));
      continue;
    }
    const lead = it.checked !== undefined ? (it.checked ? icon("check", 15) : h("span", { class: "ico", style: "width:15px" })) : it.icon ? icon(it.icon, 15) : h("span", { class: "ico", style: "width:15px" });
    const sub = !!it.submenu;
    const row = h(
      "button",
      {
        class: "ctx-item" + (it.danger ? " danger" : "") + (it.checked ? " checked" : "") + (sub ? " has-sub" : ""),
        type: "button",
        role: it.checked !== undefined ? "menuitemradio" : "menuitem",
        "aria-checked": it.checked !== undefined ? String(it.checked) : undefined,
        "aria-haspopup": sub ? "menu" : undefined,
        "aria-expanded": sub ? "false" : undefined,
        title: it.title,
        disabled: it.disabled === true,
      },
      lead,
      h("span", { class: "ctx-label" }, it.label ?? ""),
      it.hint ? h("span", { class: "ctx-hint" }, it.hint) : null,
      sub ? h("span", { class: "ctx-chev", "aria-hidden": "true" }, "›") : null,
    );
    row.addEventListener("click", () => act(row, it, "click"));
    row.addEventListener("mouseenter", () => act(row, it, "enter"));
    row.addEventListener("focus", () => act(row, it, "focus"));
    buttons.push(row);
    map.set(row, it);
    el.appendChild(row);
  }
  return { el, buttons, items: map };
}

export function showMenu(x: number, y: number, items: MenuItem[], opts: MenuOptions = {}): void {
  closeMenu();
  const menu = h("div", { class: "ctx-menu" + (opts.className ? " " + opts.className : ""), role: "menu" });
  if (opts.minWidth) menu.style.minWidth = opts.minWidth + "px";
  if (opts.width) menu.style.width = opts.width + "px";
  if (opts.head) menu.appendChild(opts.head);
  let sub: (BuiltList & { owner: HTMLButtonElement }) | null = null;
  let switchTimer = 0;
  const closeSub = (): void => {
    window.clearTimeout(switchTimer);
    if (!sub) return;
    sub.owner.classList.remove("open");
    sub.owner.setAttribute("aria-expanded", "false");
    sub.el.remove();
    if (currentSub === sub.el) currentSub = null;
    sub = null;
  };
  const firstEnabled = (list: HTMLButtonElement[]): HTMLButtonElement | undefined => list.find((b) => !b.disabled);
  const openSub = (owner: HTMLButtonElement, list: MenuItem[], focusFirst: boolean): void => {
    window.clearTimeout(switchTimer);
    if (sub && sub.owner === owner) {
      if (focusFirst) firstEnabled(sub.buttons)?.focus();
      return;
    }
    closeSub();
    const el = h("div", { class: "ctx-menu ctx-sub" + (opts.className ? " " + opts.className : ""), role: "menu", "aria-label": owner.textContent ?? "" });
    el.addEventListener("mouseenter", () => window.clearTimeout(switchTimer));
    const built = buildList(el, list, (row, it, how) => {
      if (how === "click") {
        if (row.disabled) return;
        closeMenu();
        it.onClick?.();
      } else if (!row.disabled) it.onActive?.();
    });
    document.body.appendChild(el);
    const m = menu.getBoundingClientRect();
    const o = owner.getBoundingClientRect();
    const s = el.getBoundingClientRect();
    let left = m.right - 4;
    if (left + s.width > window.innerWidth - 8) left = Math.max(8, m.left - s.width + 4);
    el.style.left = left + "px";
    el.style.top = Math.max(8, Math.min(o.top - 5, window.innerHeight - s.height - 8)) + "px";
    owner.classList.add("open");
    owner.setAttribute("aria-expanded", "true");
    sub = { ...built, owner };
    currentSub = el;
    if (focusFirst) firstEnabled(built.buttons)?.focus();
  };
  const root = buildList(menu, items, (row, it, how) => {
    if (row.disabled) return;
    if (it.submenu) {
      // hover opens at once; a click / Enter also moves the focus into the submenu
      if (how === "click") openSub(row, it.submenu, true);
      else if (how === "enter") openSub(row, it.submenu, false);
      it.onActive?.();
      return;
    }
    if (how === "click") {
      closeMenu();
      it.onClick?.();
      return;
    }
    it.onActive?.();
    if (sub && how === "focus") closeSub();
    else if (sub) {
      // pointer passing over a sibling on its way into the submenu: close only if it stays here
      window.clearTimeout(switchTimer);
      switchTimer = window.setTimeout(closeSub, 220);
    }
  });
  const buttons = root.buttons;
  document.body.appendChild(menu);
  const r = menu.getBoundingClientRect();
  const top = opts.above ? y - r.height : y;
  menu.style.left = Math.max(8, Math.min(x, window.innerWidth - r.width - 8)) + "px";
  menu.style.top = Math.max(8, Math.min(top, window.innerHeight - r.height - 8)) + "px";
  if (opts.above) menu.classList.add("above");
  current = menu;
  const away = (e: Event): void => {
    if (e.target instanceof Node && ((current && current.contains(e.target)) || (currentSub && currentSub.contains(e.target)))) return;
    closeMenu();
  };
  const keys = (e: KeyboardEvent): void => {
    const focused = document.activeElement as HTMLButtonElement;
    const inSub = !!sub && sub.el.contains(focused);
    if (e.key === "Escape") {
      e.stopPropagation();
      if (inSub && sub) {
        const owner = sub.owner;
        closeSub();
        owner.focus();
      } else closeMenu();
      return;
    }
    if (e.key === "ArrowLeft" && inSub && sub) {
      e.preventDefault();
      const owner = sub.owner;
      closeSub();
      owner.focus();
      return;
    }
    if (e.key === "ArrowRight" && !inSub) {
      const it = root.items.get(focused);
      if (it?.submenu && !focused.disabled) {
        e.preventDefault();
        openSub(focused, it.submenu, true);
      }
      return;
    }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const enabled = (inSub && sub ? sub.buttons : buttons).filter((b) => !b.disabled);
      if (!enabled.length) return;
      const i = enabled.indexOf(focused);
      const n = e.key === "ArrowDown" ? (i + 1) % enabled.length : (i - 1 + enabled.length) % enabled.length;
      enabled[n].focus();
    }
  };
  currentCleanup = (): void => {
    window.clearTimeout(switchTimer);
    window.removeEventListener("pointerdown", away, true);
    window.removeEventListener("keydown", keys, true);
    window.removeEventListener("blur", away);
    opts.onClose?.();
  };
  window.addEventListener("pointerdown", away, true);
  window.addEventListener("keydown", keys, true);
  window.addEventListener("blur", away);
}
