// Saved queries (v0.25, board AE): import / export of plain .sql files. Export writes files whose header is SQL
// comments (savedQueryFile.ts: name, folder, runs-on, description, tags, parameters with defaults, chart), so they run
// anywhere and diff well in git; several queries (a folder, or all) share one file, each with its own header. Import
// reads one .sql file: new, changed and identical queries are told apart, name conflicts ask Replace / Keep both /
// Skip, and a file without a header comes in with sensible defaults (the file name is the name, :params detected).
import { api } from "../api";
import { getPlatform, open, save } from "../platform";
import { baseName } from "./sqlFiles";
import { errMsg, h } from "./dom";
import { modal } from "./modal";
import { toast } from "./toast";
import { classifyImport, exportFile, importScope, importedQuery, parseSavedFile } from "./savedQueryFile";
import type { FileQuery, ImportStatus } from "./savedQueryFile";
import { fileStem, findByName, folderPath, uniqueName, upsertQuery } from "./savedModel";
import type { Library, SavedQuery, SavedScope } from "./savedModel";
import { engineOf, syncParams } from "./savedRules";
import type { ConnLite } from "./savedRules";
import { loadLibrary, mutateLibrary, newId } from "./savedStore";
import "../styles/saved.css";

const FILTERS = [
  { name: "SQL files", extensions: ["sql", "txt"] },
  { name: "All files", extensions: ["*"] },
];

export interface FilesHost {
  conns(): ConnLite[];
  currentConnId(): string | null;
}

// ---------------------------------------------------------------- export

/** "Export saved queries": a preview of the file, what to include, then the save dialog. */
export async function exportQueries(host: FilesHost, queries: SavedQuery[], label: string): Promise<void> {
  if (queries.length === 0) {
    toast("There are no saved queries to export", "info");
    return;
  }
  let lib: Library;
  try {
    lib = await loadLibrary();
  } catch (e) {
    toast(`Couldn't read the saved queries: ${errMsg(e)}`, "error");
    return;
  }
  const conns = host.conns();
  const opts = { engineOf: (id: string) => engineOf(conns.find((c) => c.id === id)?.driver ?? "redis") };
  const one = queries.length === 1 && label !== "all" ? queries[0] : null;
  const folderOf = one && one.folder ? lib.queries.filter((q) => q.folder === one.folder || q.folder.startsWith(one.folder + "/")) : [];
  type Which = "one" | "folder" | "all";
  const choices: [Which, string][] = one ? [["one", "This query"]] : [];
  if (one && folderOf.length > 1) choices.push(["folder", `Folder ${one.folder.split("/").pop()} · ${folderOf.length}`]);
  choices.push(["all", `All · ${lib.queries.length}`]);
  let which: Which = one ? "one" : "all";
  if (!one && queries.length !== lib.queries.length) which = "all";
  const pick = (): { list: SavedQuery[]; stem: string } =>
    which === "one" && one ? { list: [one], stem: fileStem(one.name) } : which === "folder" && one ? { list: folderOf, stem: fileStem(one.folder.split("/").pop() ?? "folder") } : { list: lib.queries.length ? lib.queries : queries, stem: "saved-queries" };

  const body = h("div", { class: "sq-body" });
  const saveBtn = h("button", { class: "btn primary", type: "button", onclick: () => void write() });
  let closed = false;
  const done = (): void => {
    if (closed) return;
    closed = true;
    frame.close();
  };
  const render = (): void => {
    body.replaceChildren();
    const { list, stem } = pick();
    const out = exportFile(list, opts);
    const prev = h("div", { class: "sq-preview", role: "region", "aria-label": "File preview" });
    const lines = out.text.split("\n");
    if (lines[lines.length - 1] === "") lines.pop();
    lines.slice(0, 400).forEach((l, i) => prev.append(h("div", { class: "ln" }, h("span", { class: "n" }, String(i + 1)), h("span", { class: l.startsWith("--") && headerLine(l) ? "hdr" : "" }, l || " "))));
    if (lines.length > 400) prev.append(h("div", { class: "ln" }, h("span", { class: "n" }), `… ${lines.length - 400} more lines`));
    if (choices.length > 1) {
      body.append(h("div", { class: "sq-row" }, h("span", { class: "field-label" }, "Export"), h("div", { class: "seg", role: "radiogroup", "aria-label": "Export what" }, choices.map(([v, t]) => h("button", { class: "seg-btn" + (which === v ? " on" : ""), type: "button", role: "radio", "aria-checked": String(which === v), onclick: () => { which = v; render(); } }, t)))));
    }
    body.append(h("div", { class: "sq-row" }, h("b", { style: "font-weight:600" }, "File"), h("span", { class: "mono", style: "color:var(--text-dim)" }, `${stem}.sql`)), prev);
    body.append(h("div", { class: "sq-note" }, which === "one" ? "One file. The header is only comments: the file runs as is in psql or any SQL tool, and DataTrip reads the header back on import." : `One file with ${out.written.length} quer${out.written.length === 1 ? "y" : "ies"}, each starting with its own header. Charts and favourites travel in the header; run history does not.`));
    if (out.skipped.length) body.append(h("div", { class: "sq-note warn" }, `Not exported: ${out.skipped.map((s) => `“${s.name}” (${s.reason})`).join("; ")}`));
    saveBtn.textContent = `Save ${stem}.sql…`;
    saveBtn.disabled = out.written.length === 0;
  };
  const write = async (): Promise<void> => {
    const { list, stem } = pick();
    const out = exportFile(list, opts);
    if (!out.written.length) return;
    let p: string | null;
    try {
      p = await save({ title: "Export saved queries as .sql", defaultPath: `${stem}.sql`, filters: FILTERS, purpose: "sql", localCopy: true });
    } catch (e) {
      toast(`Couldn't open the save dialog: ${errMsg(e)}`, "error");
      return;
    }
    if (!p) return;
    try {
      await api.sqlFileWrite(p, out.text, null, false);
      getPlatform().download?.(p);
      toast(`Exported ${out.written.length} quer${out.written.length === 1 ? "y" : "ies"} to ${baseName(p)}${out.skipped.length ? ` (${out.skipped.length} left out)` : ""}`, "ok");
      done();
    } catch (e) {
      toast(`Couldn't export: ${errMsg(e)}`, "error");
    }
  };
  const frame = modal(
    "Export saved queries",
    [body, h("div", { class: "sq-foot" }, h("div", { class: "spacer" }), h("button", { class: "btn ghost", type: "button", onclick: done }, "Cancel"), saveBtn)],
    done,
    { overlayClass: "overlay", dialogClass: "dialog sq-files", titleClass: "dialog-title sq-title" },
  );
  render();
}

/** A header comment line (not the first SQL comment): the preview colours these. */
function headerLine(l: string): boolean {
  return /^--[ \t]*(@datatrip|@end|name:|folder:|runs-on:|description:|tags:|param |chart:|favou?rite:|ask:)/.test(l);
}

// ---------------------------------------------------------------- import

interface Row {
  f: FileQuery;
  status: ImportStatus;
  on: boolean;
  choice: "replace" | "both" | "skip";
}

function statusText(r: Row): { text: string; color: string } {
  const f = r.f;
  if (r.status === "empty") return { text: "no statement", color: "var(--danger-text)" };
  if (r.status === "identical") return { text: "identical · skipped", color: "var(--text-3)" };
  if (r.status === "changed") return { text: "name exists", color: "var(--warn-text)" };
  const bits = ["new"];
  if (f.params.length) bits.push(`${f.params.length} param${f.params.length === 1 ? "" : "s"}`);
  if (f.chart) bits.push("chart");
  if (!f.headered) bits.push("plain SQL");
  return { text: bits.join(" · "), color: "var(--ok-text)" };
}

/** "Import saved queries": pick a .sql file, review what it holds, import the checked queries. */
export async function importQueries(host: FilesHost): Promise<void> {
  let path: string | null;
  try {
    const r = await open({ multiple: false, directory: false, title: "Import saved queries", filters: FILTERS, purpose: "sql" });
    path = typeof r === "string" ? r : null;
  } catch (e) {
    toast(`Couldn't open the file dialog: ${errMsg(e)}`, "error");
    return;
  }
  if (!path) return;
  let text: string;
  try {
    text = (await api.sqlFileRead(path)).text;
  } catch (e) {
    toast(`Couldn't read ${baseName(path)}: ${errMsg(e).replace(/^FILE_TOO_LARGE:\s*/, "")}`, "error");
    return;
  }
  let lib: Library;
  try {
    lib = await loadLibrary();
  } catch (e) {
    toast(`Couldn't read the saved queries: ${errMsg(e)}`, "error");
    return;
  }
  const file = baseName(path);
  const parsed = parseSavedFile(text, file);
  const conns = host.conns();
  const here = conns.find((c) => c.id === host.currentConnId() && engineOf(c.driver) !== null) ?? null;
  const fallback: SavedScope = here ? { kind: "source", connId: here.id, name: here.name } : { kind: "any" };
  let into = "";
  const rows: Row[] = parsed.queries.map((f) => ({ f, status: "new", on: true, choice: "both" }));
  const classify = (): void => {
    for (const r of rows) {
      r.status = classifyImport(lib, r.f, folderPath(r.f.folder || into));
      if (r.status === "identical" || r.status === "empty") r.on = false;
    }
  };
  classify();
  const body = h("div", { class: "sq-body" });
  const importBtn = h("button", { class: "btn primary", type: "button", onclick: () => void run() });
  let closed = false;
  const done = (): void => {
    if (closed) return;
    closed = true;
    frame.close();
  };
  const render = (): void => {
    body.replaceChildren();
    const intoIn = h("input", { class: "input", "aria-label": "Into folder", value: into, placeholder: "No folder", spellcheck: false, oninput: () => { into = intoIn.value; classify(); renderRows(); } });
    body.append(
      h("div", { class: "sq-row" }, h("span", { class: "field-label" }, "From"), h("span", { class: "chip mono" }, file), h("span", { class: "sq-note" }, `${rows.length} quer${rows.length === 1 ? "y" : "ies"}`)),
      h("label", { class: "sq-row" }, h("span", { class: "field-label", style: "white-space:nowrap" }, "Into folder"), intoIn, h("span", { class: "sq-note", style: "flex:none;max-width:240px" }, "for queries whose header has no folder")),
    );
    list = h("div", { class: "sq-imp" });
    body.append(list);
    renderRows();
    body.append(h("div", { class: "sq-note" }, "Plain .sql files without the header import too: the file name becomes the name, :params are detected, scope is “this data source”."));
    if (parsed.skippedText) body.append(h("div", { class: "sq-note warn" }, "Text before the first header is not part of any query and was left out."));
  };
  let list: HTMLElement = h("div");
  const renderRows = (): void => {
    list.replaceChildren();
    rows.forEach((r) => {
      const st = statusText(r);
      const can = r.status === "new" || r.status === "changed";
      const box = h("input", { type: "checkbox", checked: r.on, disabled: !can, "aria-label": `Import ${r.f.name}`, onchange: () => { r.on = box.checked; renderRows(); } });
      const sub: string[] = [];
      if (r.status === "changed") sub.push(`Same name in ${folderPath(r.f.folder || into).replace(/\//g, " / ") || "the top level"}, different content.`);
      if (r.status === "empty") sub.push("Only comments, nothing to save.");
      if (!r.f.headered && r.status === "new") sub.push(`No header: named “${r.f.name}”, runs ${here ? "on this data source" : "on any data source"}${r.f.hasStatement ? ", :params detected" : ""}.`);
      sub.push(...r.f.notes);
      const choice = r.status === "changed" && r.on
        ? h("div", { style: "padding-left:23px" }, h("div", { class: "seg", role: "radiogroup", "aria-label": "On conflict" }, (["replace", "both", "skip"] as const).map((v) => h("button", { class: "seg-btn" + (r.choice === v ? " on" : ""), type: "button", role: "radio", "aria-checked": String(r.choice === v), onclick: () => { r.choice = v; renderRows(); } }, v === "replace" ? "Replace" : v === "both" ? "Keep both" : "Skip"))))
        : null;
      list.append(h("div", { class: "sq-imp-row" + (r.on ? " on" : "") }, h("div", { class: "sq-imp-top" }, box, h("span", { class: "file", title: r.f.name }, r.f.name), h("span", { class: "st", style: `color:${st.color}` }, st.text)), sub.length ? h("div", { class: "sq-imp-sub" }, sub.join(" ")) : null, choice));
    });
    const n = rows.filter((r) => r.on && (r.status === "new" || (r.status === "changed" && r.choice !== "skip"))).length;
    importBtn.textContent = `Import ${n}`;
    importBtn.disabled = n === 0;
  };
  const run = async (): Promise<void> => {
    importBtn.disabled = true;
    let added = 0;
    let replaced = 0;
    try {
      await mutateLibrary((cur) => {
        let next = cur;
        const now = Date.now();
        for (const r of rows) {
          if (!r.on) continue;
          const folder = folderPath(r.f.folder || into);
          const status = classifyImport(next, r.f, folder);
          if (status === "identical" || status === "empty") continue;
          const driver = here?.driver ?? "postgres";
          const f: FileQuery = r.f.headered ? r.f : { ...r.f, params: syncParams(r.f.sql, driver, [], {}) };
          const scope = importScope(f, fallback);
          if (status === "changed") {
            if (r.choice === "skip") continue;
            if (r.choice === "replace") {
              const ex = findByName(next, f.name, folder);
              if (ex) {
                next = upsertQuery(next, { ...importedQuery(f, { id: ex.id, now, folder, scope }), createdAt: ex.createdAt, star: ex.star || f.star, lastRun: ex.lastRun });
                replaced++;
                continue;
              }
            }
            next = upsertQuery(next, importedQuery(f, { id: newId(), now, folder, scope, name: uniqueName(next, f.name, folder) }));
            added++;
            continue;
          }
          next = upsertQuery(next, importedQuery(f, { id: newId(), now, folder, scope }));
          added++;
        }
        return next;
      });
      toast(`Imported ${added + replaced} quer${added + replaced === 1 ? "y" : "ies"}${replaced ? ` (${replaced} replaced)` : ""} from ${file}`, "ok");
      done();
    } catch (e) {
      importBtn.disabled = false;
      toast(`Couldn't import: ${errMsg(e)}`, "error");
    }
  };
  const frame = modal(
    "Import saved queries",
    [body, h("div", { class: "sq-foot" }, h("div", { class: "spacer" }), h("button", { class: "btn ghost", type: "button", onclick: done }, "Cancel"), importBtn)],
    done,
    { overlayClass: "overlay", dialogClass: "dialog sq-files", titleClass: "dialog-title sq-title" },
  );
  render();
}

