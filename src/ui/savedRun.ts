// Saved queries (v0.25, board AE): running one. The run prompt asks only for what it needs — the data source when the
// query may run on several, and its parameters prefilled with the saved defaults — then the query opens in a new
// console tab named after it and runs through the console's normal run path (production confirmation, risky-statement
// check, the pre-run guard). A saved query never runs by itself; "Open in console" only puts its SQL in a console.
import type { ConsolePane } from "./console";
import { runSaved } from "./consoleSaved";
import { errMsg, h } from "./dom";
import { modal } from "./modal";
import { describeParams, scanParams, validateParam, positionalCount } from "./params";
import type { ParamInfo, ParamKind, ParamValue } from "./params";
import { relativeTime } from "./savedModel";
import type { SavedParam, SavedQuery } from "./savedModel";
import { firstInvalid, paramRows, planRun, statementsOf, valuesOf } from "./savedRules";
import type { ConnLite, ParamRow, RunMode } from "./savedRules";
import { mutateLibrary } from "./savedStore";
import { store } from "./state";
import { toast } from "./toast";
import { shortcutLabel } from "./keymap";
import "../styles/saved.css";

/** What running a saved query needs from the shell. */
export interface RunHost {
  conns(): ConnLite[];
  currentConnId(): string | null;
  openConsole(connId: string, opts: { sql: string; title?: string }): Promise<ConsolePane | null>;
}

const SQL_DRIVER = (id: string): ConnLite["driver"] | null => store.conns.get(id)?.config.driver ?? null;

/** The console's description of the parameters of `sql` on a data source (column / type hints). */
function describe(sql: string, connId: string): ParamInfo[] {
  const driver = SQL_DRIVER(connId);
  if (!driver) return [];
  let q = 0;
  const stmts = statementsOf(sql, driver).map((text) => {
    const tokens = scanParams(text, driver, q);
    q += positionalCount(tokens);
    return { sql: text, tokens };
  });
  return describeParams(stmts, driver, store.schemasFor(connId, null), store.defaultSchemaFor(connId, null));
}

function rowsFor(q: SavedQuery, connId: string): ParamRow[] {
  const driver = SQL_DRIVER(connId) ?? "postgres";
  return paramRows(q.sql, driver, q.params, describe(q.sql, connId), new Date());
}

/** "Last run 2 h ago on Payment Production · 8 rows · 21 ms". */
export function lastRunText(q: SavedQuery, now = Date.now()): string {
  const l = q.lastRun;
  if (!l) return "Never run";
  const bits = [`Last run ${relativeTime(l.at, now)}${l.connName ? " on " + l.connName : ""}`];
  if (l.ok && l.rows !== null) bits.push(`${l.rows.toLocaleString("en-US")} row${l.rows === 1 ? "" : "s"}`);
  if (l.ok && l.ms !== null) bits.push(`${l.ms.toLocaleString("en-US")} ms`);
  if (!l.ok) bits.push("failed");
  return bits.join(" · ");
}

interface Answer {
  connId: string;
  values: Record<string, ParamValue>;
  makeDefaults: boolean;
}

/** The run prompt. Resolves with the data source and values, or null (Cancel / Esc). */
function askRun(q: SavedQuery, candidates: ConnLite[], startId: string): Promise<Answer | null> {
  return new Promise((resolve) => {
    let connId = startId;
    let rows = rowsFor(q, connId);
    const values: Record<string, ParamValue> = valuesOf(rows);
    let makeDefaults = false;
    const body = h("div", { class: "sq-body" });
    const run = h("button", { class: "btn primary", type: "button", onclick: () => go() }, "Run ", h("span", { style: "opacity:.75;margin-left:3px" }, shortcutLabel("runStatement") || "⌘↵"));
    let done = false;
    const finish = (a: Answer | null): void => {
      if (done) return;
      done = true;
      frame.close();
      resolve(a);
    };
    const go = (): void => {
      if (firstInvalid(rows, values)) return;
      finish({ connId, values: { ...values }, makeDefaults });
    };
    const render = (): void => {
      body.replaceChildren();
      const conn = candidates.find((c) => c.id === connId);
      const srcSel = h("select", { class: "input", "aria-label": "Data source", onchange: () => {
        connId = srcSel.value;
        rows = rowsFor(q, connId);
        const keep = values;
        for (const r of rows) if (!(r.key in keep)) keep[r.key] = r.value;
        render();
      } }, candidates.map((c) => h("option", { value: c.id, selected: c.id === connId }, c.name)));
      body.append(
        h("div", { class: "sq-srcrow" }, h("span", null, "Data source ", h("span", { style: "color:var(--text-4);font-size:11px" }, `· ${q.scope.kind === "any" ? "any SQL source" : q.scope.kind === "engine" ? "any " + (conn?.driver ?? "") + " source" : "this source only"}`)), candidates.length > 1 ? srcSel : h("span", { class: "chip" }, conn?.name ?? "")),
      );
      for (const r of rows) {
        const v = values[r.key] ?? r.value;
        values[r.key] = v;
        const input = h("input", { class: "mono", "aria-label": `${r.label} value`, value: v.isNull ? "" : v.value, placeholder: v.isNull ? "NULL" : v.kind === "date" ? "YYYY-MM-DD" : v.kind === "number" ? "0" : "text", disabled: v.isNull, spellcheck: false });
        const wrap = h("label", { class: "sq-val" }, input, r.tag ? h("small", null, r.tag) : null);
        const err = h("div", { class: "sq-err", hidden: true });
        const sync = (): void => {
          const msg = validateParam(values[r.key], r.columnType);
          const show = msg !== "" && (values[r.key].value !== "" || input.dataset.touched === "1");
          err.textContent = show ? msg : "";
          err.hidden = !show;
          wrap.classList.toggle("bad", show);
          run.disabled = firstInvalid(rows, values) !== null;
        };
        input.addEventListener("input", () => {
          values[r.key] = { ...values[r.key], value: input.value };
          input.dataset.touched = "1";
          sync();
        });
        const kinds: ParamKind[] = ["text", "number", "date"];
        const kindSeg = h("div", { class: "seg", role: "radiogroup", "aria-label": "Type" }, kinds.map((k) => h("button", { class: "seg-btn" + (v.kind === k ? " on" : ""), type: "button", role: "radio", "aria-checked": String(v.kind === k), onclick: () => { values[r.key] = { ...values[r.key], kind: k }; render(); } }, k)));
        const nul = h("button", { class: "sq-null" + (v.isNull ? " on" : ""), type: "button", "aria-pressed": String(v.isNull), title: "Use NULL", onclick: () => { values[r.key] = { ...values[r.key], isNull: !values[r.key].isNull }; render(); } }, "NULL");
        body.append(h("div", { class: "sq-prow" }, h("div", { class: "name" }, h("b", null, r.label), h("small", { title: r.hint }, r.hint || "no column found")), kindSeg, wrap, nul), err);
        sync();
      }
      run.disabled = firstInvalid(rows, values) !== null;
    };
    const frame = modal(
      `Run “${q.name}”`,
      [
        h("div", { class: "sq-note", style: "padding:0 20px" }, `saved query · ${rows.length} parameter${rows.length === 1 ? "" : "s"}`),
        body,
        h(
          "div",
          { class: "sq-foot" },
          h("button", { class: "sq-check", type: "button", role: "checkbox", "aria-checked": "false", onclick: (e: Event) => {
            makeDefaults = !makeDefaults;
            const b = e.currentTarget as HTMLElement;
            b.setAttribute("aria-checked", String(makeDefaults));
            const box = b.querySelector(".box");
            box?.classList.toggle("on", makeDefaults);
            if (box) box.textContent = makeDefaults ? "✓" : "";
          } }, h("span", { class: "box" }), "Make these the query’s defaults"),
          h("div", { class: "spacer" }),
          h("span", { class: "sq-note" }, "Opens in a new console tab"),
          h("button", { class: "btn ghost", type: "button", onclick: () => finish(null) }, "Cancel ", h("span", { style: "opacity:.6;margin-left:3px" }, "Esc")),
          run,
        ),
      ],
      () => finish(null),
      { overlayClass: "overlay", dialogClass: "dialog sq-run", titleClass: "dialog-title sq-title" },
    );
    frame.dialog.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey && !e.altKey && !(e.target instanceof HTMLButtonElement) && !(e.target instanceof HTMLSelectElement)) {
        e.preventDefault();
        go();
      } else if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        go();
      }
    });
    render();
    (body.querySelector("input:not([disabled])") as HTMLElement | null)?.focus();
  });
}

/** The saved defaults after "Make these the query's defaults": the values used become the new defaults. */
export function adoptDefaults(q: SavedQuery, values: Record<string, ParamValue>, rows: ParamRow[]): SavedParam[] {
  return rows.map((r) => {
    const v = values[r.key] ?? r.value;
    const old = q.params.find((p) => p.key === r.key);
    // an untouched relative date ("today-30d") stays relative
    if (old && !v.isNull && old.kind === v.kind && r.value.value === v.value && !old.defaultNull) return old;
    return { key: r.key, kind: v.kind, default: v.isNull ? "" : v.value, defaultNull: v.isNull };
  });
}

/**
 * Runs a saved query: ↵ "ask" (prompt when it asks for values), ⌘↵ "defaults". Returns once the run started and
 * finished (the console tab stays open).
 */
export async function runSavedQuery(host: RunHost, q: SavedQuery, mode: RunMode): Promise<void> {
  const conns = host.conns();
  const current = host.currentConnId();
  // the preselected source first: its dialect decides the parameters
  const first = planRun(q, conns, current, [], mode);
  if (!first.source) {
    toast(`“${q.name}” can’t run on any of your data sources. ${scopeHint(q)}`, "info");
    return;
  }
  let connId = first.source.id;
  let rows = rowsFor(q, connId);
  const plan = planRun(q, conns, current, rows, mode);
  let values = valuesOf(rows);
  let makeDefaults = false;
  if (plan.prompt) {
    const a = await askRun(q, plan.candidates, connId);
    if (!a) return;
    connId = a.connId;
    rows = rowsFor(q, connId);
    values = a.values;
    makeDefaults = a.makeDefaults;
  }
  const pane = await host.openConsole(connId, { sql: q.sql, title: q.name });
  if (!pane) return;
  const name = store.conns.get(connId)?.config.name ?? "";
  const res = await runSaved(pane, { id: q.id, name: q.name }, rows.length ? values : null, q.chart);
  try {
    await mutateLibrary((lib) => {
      const cur = lib.queries.find((x) => x.id === q.id);
      if (!cur) return null;
      const next: SavedQuery = { ...cur, lastRun: { at: Date.now(), connId, connName: name, rows: res.rows, ms: res.ms, ok: res.ok } };
      if (makeDefaults && rows.length) next.params = adoptDefaults(cur, values, rows);
      return { ...lib, queries: lib.queries.map((x) => (x.id === q.id ? next : x)) };
    });
  } catch (e) {
    toast(`Couldn't record the run: ${errMsg(e)}`, "error");
  }
}

/** "Open in console": the SQL goes into a console of the preselected data source; nothing runs. */
export async function openSavedInConsole(host: RunHost, q: SavedQuery): Promise<void> {
  const src = planRun(q, host.conns(), host.currentConnId(), [], "defaults").source;
  if (!src) {
    toast(`“${q.name}” can’t open on any of your data sources. ${scopeHint(q)}`, "info");
    return;
  }
  const pane = await host.openConsole(src.id, { sql: q.sql });
  if (pane) toast(`Opened “${q.name}” in ${pane.title}. Edits stay in the console until you save (${shortcutLabel("saveQuery") || "⌥⌘S"}).`, "ok", 3500);
}

function scopeHint(q: SavedQuery): string {
  if (q.scope.kind === "source") return `It is saved for ${q.scope.name || "a data source that no longer exists"}.`;
  if (q.scope.kind === "engine") return `It is saved for ${q.scope.engine} data sources.`;
  return "Add a SQL data source first.";
}
