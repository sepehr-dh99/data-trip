// Saved queries (v0.25, board AE): the Save query dialog (⌥⌘S) — what to save (the statement at the cursor or the
// whole console), name, folder, where it may run, description, tags and the parameters found in the SQL with their
// defaults (found by the console's own scanner). Saving never runs anything.
import type { ChartConfig } from "./chartConfig";
import { clear, errMsg, h } from "./dom";
import { modal } from "./modal";
import { describeParams, kindOfType, scanParams } from "./params";
import type { ParamInfo, ParamKind } from "./params";
import { ENGINE_NAMES, cleanTags, findByName, folderPath, patchQuery, uniqueName, upsertQuery } from "./savedModel";
import type { Library, SavedParam, SavedQuery, SavedScope } from "./savedModel";
import { engineOf, scanKeys, statementsOf, syncParams } from "./savedRules";
import type { ConnLite } from "./savedRules";
import { loadLibrary, mutateLibrary, newId } from "./savedStore";
import { store } from "./state";
import { toast } from "./toast";
import { positionalCount } from "./params";
import "../styles/saved.css";

export interface SaveRequest {
  connId: string;
  /** The statement at the cursor (or the selection) with its lines; null when there is none. */
  statement: { text: string; fromLine: number; toLine: number } | null;
  /** The whole console. */
  text: string;
  /** A chart to save with the query ("Save query with chart…"). */
  chart: ChartConfig | null;
  /** SQL given outright (saving from a result): there is no choice of what to save. */
  sql?: string;
  /** Suggested name (a result's title). */
  name?: string;
  /** Editing an existing query. */
  edit?: SavedQuery;
}

type Scope = "source" | "engine" | "any";

/** The parameter kinds and hints the console's popover would infer for this SQL on this data source. */
function inferParams(sql: string, connId: string): { kinds: Record<string, ParamKind>; hints: Record<string, string> } {
  const entry = store.conns.get(connId);
  const driver = entry?.config.driver;
  if (!entry || !driver || engineOf(driver) === null) return { kinds: {}, hints: {} };
  let q = 0;
  const stmts = statementsOf(sql, driver).map((text) => {
    const tokens = scanParams(text, driver, q);
    q += positionalCount(tokens);
    return { sql: text, tokens };
  });
  const infos: ParamInfo[] = describeParams(stmts, driver, store.schemasFor(connId, null), store.defaultSchemaFor(connId, null));
  const kinds: Record<string, ParamKind> = {};
  const hints: Record<string, string> = {};
  for (const i of infos) {
    if (i.columnType) kinds[i.key] = kindOfType(i.columnType);
    hints[i.key] = i.hint;
  }
  return { kinds, hints };
}

/** Opens the dialog; resolves with the stored query, or null when cancelled. */
export async function openSaveDialog(req: SaveRequest, conns: ConnLite[]): Promise<SavedQuery | null> {
  let lib: Library;
  try {
    lib = await loadLibrary();
  } catch (e) {
    toast(`Couldn't read the saved queries: ${errMsg(e)}`, "error");
    return null;
  }
  const edit = req.edit ?? null;
  const here = conns.find((c) => c.id === req.connId) ?? null;
  const engine = here ? engineOf(here.driver) : null;
  if (!edit && !engine) {
    toast("Saved queries are for SQL data sources (PostgreSQL, MySQL, SQLite, SQL Server)", "info");
    return null;
  }
  return new Promise((resolve) => {
    // ---- state
    let what: "stmt" | "console" = req.statement ? "stmt" : "console";
    let name = edit?.name ?? req.name ?? "";
    let folder = edit?.folder ?? "";
    const initialScope: Scope = edit ? (edit.scope.kind as Scope) : "engine";
    let scopeKind: Scope = initialScope;
    let desc = edit?.description ?? "";
    let tags = [...(edit?.tags ?? [])];
    let ask = edit?.ask ?? true;
    let params: SavedParam[] = edit ? [...edit.params] : [];
    let sqlText = edit?.sql ?? "";
    let tagging = false;
    const editScope: SavedScope | null = edit ? edit.scope : null;
    const currentSql = (): string => (edit ? sqlText : req.sql !== undefined ? req.sql : what === "stmt" && req.statement ? req.statement.text : req.text).trim();

    // ---- elements
    const body = h("div", { class: "sq-body" });
    const saveBtn = h("button", { class: "btn primary", type: "button", onclick: () => void save() });
    let closed = false;
    const finish = (q: SavedQuery | null): void => {
      if (closed) return;
      closed = true;
      frame.close();
      resolve(q);
    };

    const sourceName = editScope?.kind === "source" ? editScope.name || here?.name || "this data source" : (here?.name ?? "this data source");
    const scopeText = (): { note: string; warn: boolean } => {
      if (scopeKind === "source") return { note: `Only offered on ${sourceName}; runs there from anywhere.`, warn: false };
      if (scopeKind === "engine") {
        const eng = engine ?? (editScope?.kind === "engine" ? editScope.engine : "postgres");
        const others = conns.filter((c) => c.driver === eng && c.id !== req.connId).map((c) => c.name);
        return { note: `Runs on the console’s source when it is ${ENGINE_NAMES[eng]}, otherwise you pick one${others.length ? ` (${[sourceName, ...others].slice(0, 3).join(", ")})` : ""}.`, warn: false };
      }
      return { note: "Careful: dates, LIMIT / TOP and quoting differ between engines. DataTrip can’t check other engines for you.", warn: true };
    };

    const driverForParams = (): string => req.connId;
    const rescan = (): { hints: Record<string, string> } => {
      const sql = currentSql();
      const connId = edit && editScope?.kind === "source" ? editScope.connId : driverForParams();
      const { kinds, hints } = inferParams(sql, connId);
      const d = store.conns.get(connId)?.config.driver ?? here?.driver ?? "postgres";
      params = syncParams(sql, d, params, kinds);
      return { hints };
    };
    let hints: Record<string, string> = {};

    const render = (): void => {
      hints = rescan().hints;
      clear(body);
      // what to save
      if (!edit && req.sql === undefined && req.statement) {
        const label = req.statement.fromLine === req.statement.toLine ? `Statement at cursor · line ${req.statement.fromLine}` : `Statement at cursor · lines ${req.statement.fromLine}–${req.statement.toLine}`;
        body.append(
          h(
            "div",
            { class: "sq-row" },
            h("span", { class: "field-label" }, "Save"),
            h("div", { class: "seg", role: "radiogroup", "aria-label": "What to save" }, [["stmt", label], ["console", "Whole console"]].map(([v, t]) => h("button", { class: "seg-btn" + (what === v ? " on" : ""), type: "button", role: "radio", "aria-checked": String(what === v), onclick: () => { what = v as "stmt" | "console"; render(); } }, t))),
          ),
        );
      }
      // name + folder
      const nameIn = h("input", { class: "input", "aria-label": "Name", value: name, spellcheck: false, oninput: () => { name = nameIn.value; syncDup(); syncSave(); } });
      const folderIn = h("input", { class: "input", "aria-label": "Folder", value: folder, placeholder: "No folder", spellcheck: false, oninput: () => { folder = folderIn.value; syncDup(); } });
      const listId = "sq-folders-" + Math.random().toString(36).slice(2, 7);
      folderIn.setAttribute("list", listId);
      const folders = [...new Set([...lib.folders, ...lib.queries.map((q) => q.folder).filter(Boolean)])].sort();
      const dl = h("datalist", { id: listId }, folders.map((f) => h("option", { value: f })));
      const dup = h("div", { class: "sq-dup", role: "alert", hidden: true });
      body.append(
        h("div", { class: "sq-row" }, h("label", { class: "field", style: "flex:1.3" }, h("span", { class: "field-label" }, "Name"), nameIn), h("label", { class: "field" }, h("span", { class: "field-label" }, "Folder"), folderIn, dl)),
        dup,
      );
      const syncDup = (): void => {
        const hit = findByName(lib, name, folderPath(folder), edit?.id ?? null);
        nameIn.classList.toggle("warn", hit !== null);
        dup.hidden = hit === null;
        clear(dup);
        if (hit) {
          const where = folderPath(folder) ? folderPath(folder).replace(/\//g, " / ") : "the top level";
          dup.append(`“${name.trim()}” already exists in ${where}.`, h("button", { class: "btn sm", type: "button", style: "height:22px;font-size:11.5px", onclick: () => void save() }, "Replace it"), h("button", { class: "btn sm", type: "button", style: "height:22px;font-size:11.5px", onclick: () => { name = uniqueName(lib, name.trim(), folderPath(folder), edit?.id ?? null); nameIn.value = name; syncDup(); syncSave(); } }, `Use “${uniqueName(lib, name.trim(), folderPath(folder), edit?.id ?? null)}”`));
        }
        saveBtn.textContent = hit ? "Replace" : edit ? "Save changes" : "Save";
      };
      const syncSave = (): void => {
        saveBtn.disabled = name.trim() === "" || currentSql() === "";
      };
      // runs on
      const scopeNote = h("span", { class: "sq-note" });
      const engineName = ENGINE_NAMES[engine ?? (editScope?.kind === "engine" ? editScope.engine : "postgres")];
      const opts: [Scope, string][] = [["source", sourceName], ["engine", `Any ${engineName} source`], ["any", "Any data source"]];
      const paintScope = (): void => {
        const t = scopeText();
        scopeNote.textContent = t.note;
        scopeNote.classList.toggle("warn", t.warn);
      };
      body.append(
        h(
          "div",
          { class: "field" },
          h("span", { class: "field-label" }, "Runs on"),
          h("div", { class: "seg", role: "radiogroup", "aria-label": "Data source scope" }, opts.map(([v, t]) => h("button", { class: "seg-btn" + (scopeKind === v ? " on" : ""), type: "button", role: "radio", "aria-checked": String(scopeKind === v), onclick: (e: Event) => {
            scopeKind = v;
            const seg = (e.currentTarget as HTMLElement).parentElement;
            seg?.querySelectorAll(".seg-btn").forEach((b, i) => {
              b.classList.toggle("on", opts[i][0] === v);
              b.setAttribute("aria-checked", String(opts[i][0] === v));
            });
            paintScope();
          } }, t))),
          scopeNote,
        ),
      );
      paintScope();
      // edit: the SQL itself
      if (edit) {
        const box = h("textarea", { class: "input sq-sqlbox", "aria-label": "SQL", spellcheck: false, value: sqlText, oninput: () => { sqlText = box.value; syncSave(); } });
        box.addEventListener("change", () => render());
        body.append(h("label", { class: "field" }, h("span", { class: "field-label" }, "SQL"), box));
      }
      // description
      const descIn = h("input", { class: "input", "aria-label": "Description", value: desc, spellcheck: true, oninput: () => { desc = descIn.value; } });
      body.append(h("label", { class: "field" }, h("span", { class: "field-label" }, "Description"), descIn));
      // tags
      const tagRow = h("div", { class: "sq-tags" }, h("span", { class: "field-label", style: "margin-right:4px" }, "Tags"));
      tags.forEach((t, i) => tagRow.append(h("span", { class: "sq-tag" }, t, h("button", { type: "button", "aria-label": `Remove tag ${t}`, onclick: () => { tags = tags.filter((_, k) => k !== i); render(); } }, "✕"))));
      if (tagging) {
        const tin = h("input", { class: "sq-tag-in", "aria-label": "New tag", placeholder: "tag", spellcheck: false });
        const add = (): void => {
          tags = cleanTags([...tags, tin.value]);
          tagging = false;
          render();
        };
        tin.addEventListener("keydown", (e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            e.stopPropagation();
            add();
          } else if (e.key === "Escape") {
            e.stopPropagation();
            tagging = false;
            render();
          }
        });
        tin.addEventListener("blur", () => (tin.value.trim() ? add() : ((tagging = false), render())));
        tagRow.append(tin);
        window.setTimeout(() => tin.focus(), 0);
      } else tagRow.append(h("button", { class: "btn sm", type: "button", style: "height:24px;font-size:11.5px", onclick: () => { tagging = true; render(); } }, "+ Tag"));
      body.append(tagRow);
      // parameters
      const keys = scanKeys(currentSql(), store.conns.get(req.connId)?.config.driver ?? here?.driver ?? "postgres");
      if (keys.length || params.length) {
        const box = h("div", { class: "sq-params" }, h("div", { class: "sq-params-head" }, h("span", null, "Parameters"), h("span", null, `${params.length} found in the SQL · same as the console’s parameter popover`)));
        for (const p of params) {
          const defIn = h("input", { class: "mono", "aria-label": `${p.key} default`, value: p.defaultNull ? "" : p.default, placeholder: p.defaultNull ? "NULL" : p.kind === "date" ? "2026-01-31 or today-30d" : "", disabled: p.defaultNull, spellcheck: false, oninput: () => { p.default = defIn.value; } });
          const kind = h("select", { class: "sq-kind", "aria-label": `${p.key} type`, onchange: () => { p.kind = kind.value as ParamKind; render(); } }, (["text", "number", "date"] as ParamKind[]).map((k) => h("option", { value: k, selected: p.kind === k }, k)));
          const nul = h("button", { class: "sq-null" + (p.defaultNull ? " on" : ""), type: "button", "aria-pressed": String(p.defaultNull), title: "Default to NULL", onclick: () => { p.defaultNull = !p.defaultNull; render(); } }, "NULL");
          box.append(h("div", { class: "sq-param" }, h("span", { class: "lbl", title: p.key }, p.key.startsWith("?") ? `? #${p.key.slice(1)}` : p.key), h("span", { class: "hint", title: hints[p.key] ?? "" }, hints[p.key] || "no column found"), kind, h("label", { class: "sq-def" }, h("span", null, "default"), defIn), nul));
        }
        const box2 = h("button", { class: "sq-check", type: "button", role: "checkbox", "aria-checked": String(ask), onclick: () => { ask = !ask; render(); } }, h("span", { class: "box" + (ask ? " on" : "") }, ask ? "✓" : ""), "Ask for values on every run", h("span", { class: "sq-note" }, ask ? "· prefilled with the defaults" : "· runs straight away with the defaults"));
        box.append(box2);
        body.append(box);
      }
      syncDup();
      syncSave();
      if (!edit) window.setTimeout(() => (document.activeElement === document.body || !frame.dialog.contains(document.activeElement) ? nameIn.focus() : undefined), 0);
    };

    // ---- save
    const save = async (): Promise<void> => {
      const sql = currentSql();
      if (name.trim() === "" || sql === "") return;
      saveBtn.disabled = true;
      const scope = scopeFor();
      try {
        let stored: SavedQuery | null = null;
        await mutateLibrary((cur) => {
          const folderP = folderPath(folder);
          const hit = findByName(cur, name, folderP, edit?.id ?? null);
          const now = Date.now();
          const base: SavedQuery = edit ?? { id: newId(), name: "", folder: "", scope, description: "", tags: [], sql, params: [], ask: true, star: false, chart: null, createdAt: now, updatedAt: now, lastRun: null };
          // saving over another query of the same name keeps that one's identity, favourite and run history
          const target = hit ?? base;
          const next: SavedQuery = {
            ...target,
            name: name.trim().slice(0, 200),
            folder: folderP,
            scope,
            description: desc.trim(),
            tags: cleanTags(tags),
            sql,
            params: params.map((p) => ({ ...p, default: p.default.trim() })),
            ask,
            chart: req.chart ?? (edit ? edit.chart : hit ? hit.chart : null),
            updatedAt: now,
          };
          stored = next;
          let out = upsertQuery(cur, next);
          // editing under a name that replaced another query: the other one goes
          if (edit && hit && hit.id !== edit.id) out = { ...out, queries: out.queries.filter((q) => q.id !== edit.id) };
          return out;
        });
        toast(`Saved “${(stored as SavedQuery | null)?.name ?? name}”${folderPath(folder) ? " in " + folderPath(folder).replace(/\//g, " / ") : ""}`, "ok");
        finish(stored);
      } catch (e) {
        saveBtn.disabled = false;
        toast(`Couldn't save: ${errMsg(e)}`, "error");
      }
    };
    const scopeFor = (): SavedScope => {
      if (scopeKind === "any") return { kind: "any" };
      if (scopeKind === "engine") return { kind: "engine", engine: engine ?? (editScope?.kind === "engine" ? editScope.engine : "postgres") };
      if (editScope?.kind === "source") return editScope;
      return { kind: "source", connId: req.connId, name: here?.name ?? "" };
    };

    const frame = modal(
      edit ? "Edit saved query" : "Save query",
      [
        body,
        h(
          "div",
          { class: "sq-foot" },
          h("div", { class: "tip" }, h("i", null, "i"), h("span", null, h("b", null, "Not a snippet:"), " snippets are templates you expand with Tab. This is a whole query you run again.")),
          h("button", { class: "btn ghost", type: "button", onclick: () => finish(null) }, "Cancel"),
          saveBtn,
        ),
      ],
      () => finish(null),
      { overlayClass: "overlay sq-overlay", dialogClass: "dialog sq-dialog", titleClass: "dialog-title sq-title" },
    );
    frame.dialog.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        void save();
      } else if (e.key === "Enter" && e.target instanceof HTMLInputElement && e.target.getAttribute("aria-label") === "Name") {
        e.preventDefault();
        void save();
      }
    });
    render();
  });
}

/** Stores a chart on an existing saved query. */
export async function saveChartOn(id: string, chart: ChartConfig): Promise<SavedQuery | null> {
  let found: SavedQuery | null = null;
  await mutateLibrary((lib) => {
    const q = lib.queries.find((x) => x.id === id);
    if (!q) return null;
    found = { ...q, chart, updatedAt: Date.now() };
    return patchQuery(lib, id, { chart, updatedAt: Date.now() });
  });
  return found;
}
