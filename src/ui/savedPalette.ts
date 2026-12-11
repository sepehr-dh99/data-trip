// Saved queries (v0.25, board AE): saved queries in ⌘K. "run ref" lists them with folder and scope; ↵ runs (asking for
// parameters when the query asks for them), ⌥↵ opens in a console, ⌘↵ runs with the defaults.
import type { PaletteItem } from "./palette";
import { shortcutLabel } from "./keymap";
import { runsHere, scopeChip } from "./savedRules";
import type { ConnLite, RunMode } from "./savedRules";
import type { Library, SavedQuery } from "./savedModel";

export interface PaletteHost {
  conns(): ConnLite[];
  currentConnId(): string | null;
  run(q: SavedQuery, mode: RunMode): void;
  openInConsole(q: SavedQuery): void;
}

/** Actions of the feature plus one palette item per saved query. */
export function savedPaletteItems(lib: Library, host: PaletteHost, command: (id: string) => void): PaletteItem[] {
  const act = (id: string, label: string, hint: string, keywords: string): PaletteItem => ({ group: "Actions", label, icon: id.includes("port") ? "download" : "bookmark", hint, keywords, run: () => command(id) });
  const actions = [
    act("savedQueries", "Saved queries", shortcutLabel("savedQueries"), "library favourites run"),
    act("saveQuery", "Save query…", shortcutLabel("saveQuery"), "library statement"),
    act("importSavedQueries", "Import saved queries (.sql)…", "", "files header git"),
    act("exportSavedQueries", "Export saved queries as .sql…", "", "files header git"),
  ];
  const conns = host.conns();
  const cur = host.currentConnId();
  return actions.concat(lib.queries.map((q) => {
    const ok = runsHere(q, cur, conns);
    const n = q.params.length;
    const detail = [q.folder ? q.folder.replace(/\//g, " / ") : "", scopeChip(q.scope, cur), n ? `${n} param${n === 1 ? "" : "s"}` : ""].filter(Boolean).join(" · ");
    return {
      group: "Saved queries",
      label: q.name,
      detail,
      hint: ok ? (n && q.ask ? "↵ run…" : "↵ run") : "other source",
      icon: "bookmark",
      keywords: `run saved query ${q.tags.join(" ")} ${q.description}`,
      run: () => host.run(q, "ask"),
      alt: () => host.openInConsole(q),
      mod: () => host.run(q, "defaults"),
    };
  }));
}
