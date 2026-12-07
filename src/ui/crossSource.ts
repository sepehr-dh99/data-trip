// Cross-source consoles: the "pick SQL data sources" dialog and the example query of the guide card, built from
// real tables of the attached sources.
import { DRIVER_LABELS } from "../types";
import { h, icon } from "./dom";
import { FED_DRIVERS } from "./federation";
import { connColor } from "./sqlutil";
import { store } from "./state";

// ---------------------------------------------------------------- example query (sqlTemplates.ts)

export { exampleQuery } from "./sqlTemplates";
export type { ExampleSource } from "./sqlTemplates";

// ---------------------------------------------------------------- source picker

/** SQL data sources a cross-source query can read from. */
export function fedCandidates(): { id: string; name: string; driver: string }[] {
  return store
    .list()
    .filter((e) => FED_DRIVERS.has(e.config.driver))
    .map((e) => ({ id: e.config.id, name: e.config.name, driver: DRIVER_LABELS[e.config.driver].split(" / ")[0] }));
}

/**
 * "New cross-source console": pick two or more SQL data sources. Resolves with their ids (the first one becomes
 * the console's own source), or null when cancelled. `preselect` ids start checked.
 */
export function pickCrossSources(preselect: string[] = []): Promise<string[] | null> {
  return new Promise((resolve) => {
    const cands = fedCandidates();
    const chosen: string[] = preselect.filter((id) => cands.some((c) => c.id === id));
    const overlay = h("div", { class: "overlay" });
    const okBtn = h("button", { class: "btn primary", type: "button" }, "Open console");
    const countEl = h("span", { class: "xs-count" });
    const sync = (): void => {
      okBtn.disabled = chosen.length < 2;
      countEl.textContent = chosen.length < 2 ? "Pick at least two" : `${chosen.length} sources`;
    };
    const done = (v: string[] | null): void => {
      window.removeEventListener("keydown", onKey, true);
      overlay.classList.add("leaving");
      window.setTimeout(() => overlay.remove(), 160);
      resolve(v);
    };
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === "Escape") {
        e.stopPropagation();
        done(null);
      } else if (e.key === "Enter" && chosen.length >= 2 && !(e.target instanceof HTMLButtonElement)) {
        e.preventDefault();
        done([...chosen]);
      }
    };
    okBtn.addEventListener("click", () => chosen.length >= 2 && done([...chosen]));
    const rows = cands.map((c) => {
      const e = store.conns.get(c.id);
      const cb = h("input", { type: "checkbox", checked: chosen.includes(c.id), "aria-label": c.name });
      cb.addEventListener("change", () => {
        const i = chosen.indexOf(c.id);
        if (cb.checked && i < 0) chosen.push(c.id);
        else if (!cb.checked && i >= 0) chosen.splice(i, 1);
        sync();
      });
      return h(
        "label",
        { class: "xs-row" },
        cb,
        h("span", { class: "fed-dot", style: `--c:${e ? connColor(e.config) : "var(--text-3)"}`, "aria-hidden": "true" }),
        h("span", { class: "xs-name" }, c.name),
        h("span", { class: "xs-meta" }, c.driver + (e?.status === "connected" ? " · connected" : "")),
      );
    });
    overlay.appendChild(
      h(
        "div",
        { class: "dialog small xs-dialog", role: "dialog", "aria-modal": "true", "aria-label": "New cross-source console" },
        h("div", { class: "dialog-head" }, h("div", { class: "dialog-title" }, icon("layers", 18), "New cross-source console")),
        h(
          "div",
          { class: "dialog-body" },
          h("p", { class: "xs-lead" }, "Pick the data sources to query together. The first one you pick is the console's own source. In SQL each one is its name in lower case with _ for spaces: dataSource.database.table."),
          cands.length >= 2 ? h("div", { class: "xs-list" }, rows) : h("p", { class: "xs-lead" }, "You need at least two PostgreSQL, MySQL, SQLite or SQL Server data sources."),
        ),
        h("div", { class: "dialog-foot" }, countEl, h("div", { class: "spacer" }), h("button", { class: "btn ghost", type: "button", onclick: () => done(null) }, "Cancel"), okBtn),
      ),
    );
    overlay.addEventListener("pointerdown", (e) => {
      if (e.target === overlay) done(null);
    });
    document.body.appendChild(overlay);
    window.addEventListener("keydown", onKey, true);
    sync();
    overlay.querySelector<HTMLInputElement>("input")?.focus();
  });
}
