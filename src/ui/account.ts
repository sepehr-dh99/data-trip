// Web only (v0.19, board X "Web access"): the account chip at the bottom of the sidebar and its menu — name,
// sign-in method, Help & shortcuts, Settings, Sign out. The desktop app has no account and never shows it.
import type { WebAccount } from "../platform";
import { accountView } from "../webUi";
import { h } from "./dom";
import { isMenuOpen, showMenu } from "./menu";
import { shortcutLabel } from "./keymap";

export interface AccountActions {
  help(): void;
  settings(): void;
  signOut(): void;
}

export function accountChip(account: WebAccount, actions: AccountActions): HTMLElement {
  const view = accountView(account);
  const chip = h(
    "button",
    { class: "account-chip", type: "button", "aria-haspopup": "menu", "aria-expanded": "false", title: `${view.name} — account` },
    h("span", { class: "account-avatar", "aria-hidden": "true" }, view.initial),
    h("span", { class: "account-text" }, h("span", { class: "account-name" }, view.name), h("span", { class: "account-sub" }, view.short)),
    h("span", { class: "account-caret", "aria-hidden": "true" }, "▴"),
  );
  let open = false;
  let wasOpen = false;
  // A click on the chip while its menu is open only closes it. Registered now, so this capture listener runs before
  // the menu's own outside-pointerdown listener (which closes the menu first).
  window.addEventListener("pointerdown", (e) => {
    if (e.target instanceof Node && chip.contains(e.target)) wasOpen = open && isMenuOpen();
  }, true);
  chip.addEventListener("click", () => {
    if (wasOpen) {
      wasOpen = false;
      return;
    }
    const r = chip.getBoundingClientRect();
    const head = h(
      "div",
      { class: "account-menu-head", role: "presentation" },
      h("div", { class: "account-menu-name" }, view.name),
      h("div", { class: "account-menu-sub" }, view.long),
    );
    open = true;
    chip.setAttribute("aria-expanded", "true");
    showMenu(
      r.left,
      r.top - 8,
      [
        { label: "Help & shortcuts", hint: shortcutLabel("help"), onClick: () => actions.help() },
        { label: "Settings", hint: shortcutLabel("settings"), onClick: () => actions.settings() },
        { label: "Sign out", danger: true, onClick: () => actions.signOut() },
      ],
      {
        above: true,
        width: r.width,
        head,
        className: "account-menu",
        onClose: () => {
          open = false;
          chip.setAttribute("aria-expanded", "false");
          // Escape / an item: keyboard focus goes back to the chip (a click elsewhere focuses its own target).
          if (!document.activeElement || document.activeElement === document.body) chip.focus();
        },
      },
    );
    document.querySelector<HTMLButtonElement>(".account-menu .ctx-item")?.focus();
  });
  return h("div", { class: "account-wrap" }, chip);
}
