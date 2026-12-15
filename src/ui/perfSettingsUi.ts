// Settings › Performance (v0.24, board AC): the pre-run warning and its threshold, Still running, the slow mark and
// the regression factor, stricter production thresholds — and per data source: warning, live wait and insights
// (ConnectionConfig.performance, saved with the connection).
import { api } from "../api";
import type { ConnectionConfig } from "../types";
import { errMsg, h } from "./dom";
import { getSettings, updateSettings } from "./settings";
import { store } from "./state";
import { toast } from "./toast";
import { REGRESSION, SLOW_MS, STILL_AFTER, WARN_ROWS, rowsLabel, sourceFlags } from "./perfSettings";
import type { PerfSettings } from "./perfSettings";
import { DRIVER_ABBR } from "./icons";
import "../styles/perf.css";

type Item = { el: HTMLElement; text: string };

export interface PerfSettingsHost {
  row(title: string, desc: string, control: HTMLElement, extra?: string): Item;
  toggle(label: string, get: () => boolean, set: (v: boolean) => void): HTMLElement;
  seg<T extends string | number>(label: string, opts: [T, string][], get: () => T, set: (v: T) => void): HTMLElement;
  onSync(f: () => void): void;
}

const SQL = new Set(["postgres", "mysql", "mssql", "sqlite"]);

function set<K extends keyof PerfSettings>(k: K, v: PerfSettings[K]): void {
  updateSettings((s) => (s.performance[k] = v));
}

async function saveFlag(cfg: ConnectionConfig, k: "warn" | "wait" | "insights", v: boolean): Promise<void> {
  const flags = { ...sourceFlags(cfg), [k]: v };
  try {
    await api.saveConnection({ ...cfg, performance: flags }, null);
    await store.load();
  } catch (e) {
    toast(errMsg(e), "error");
  }
}

export function buildPerfSettings(host: PerfSettingsHost): Item[] {
  const P = (): PerfSettings => getSettings().performance;
  const head = (t: string): Item => ({ el: h("div", { class: "st-label pf-st-head" }, t), text: t.toLowerCase() });
  const dim = (el: HTMLElement): HTMLElement => {
    host.onSync(() => el.classList.toggle("st-dim", !P().warn));
    return el;
  };
  const items: Item[] = [
    head("Before running"),
    host.row("Warn before statements that scan many rows", "Plain EXPLAIN, never ANALYZE — only when cached stats show a large table", host.toggle("Warn before statements that scan many rows", () => P().warn, (v) => set("warn", v)), "pre-run guard warning explain scan"),
  ];
  const above = host.row("Warn above", "Rows the plan reads, planner estimate", host.seg<number>("Warn above", WARN_ROWS.map((n) => [n, rowsLabel(n)] as [number, string]), () => P().warnRows, (v) => set("warnRows", v as PerfSettings["warnRows"])), "threshold rows");
  const sel = host.row("Also check SELECT", "Off: only UPDATE and DELETE are checked; a SELECT shows its first 500 rows", host.toggle("Also check SELECT", () => P().selectGuard, (v) => set("selectGuard", v)), "select");
  dim(above.el);
  dim(sel.el);
  items.push(above, sel, head("While running"));
  items.push(
    host.row("Show “Still running” after", "With Explain plan and Cancel", host.seg<number>("Show Still running after", STILL_AFTER.map((n) => [n, `${n} s`] as [number, string]), () => P().stillAfter, (v) => set("stillAfter", v as PerfSettings["stillAfter"])), "still running long elapsed"),
    host.row("Show what it waits on", "Polls every 2 s from a second session of the data source", host.toggle("Show what it waits on", () => P().showWait, (v) => set("showWait", v)), "wait event lock processlist"),
    host.row("Notify when a long run ends in another tab", "Runs over 30 s; system notification in the background", host.toggle("Notify when a long run ends", () => P().notify, (v) => set("notify", v)), "notification toast background"),
    head("After"),
    host.row("Mark as slow in History above", "Slow only filter, the slow chip on a result, My slow queries", host.seg<number>("Mark as slow above", SLOW_MS.map((n) => [n, `${n / 1000} s`] as [number, string]), () => P().slowMs, (v) => set("slowMs", v as PerfSettings["slowMs"])), "slow history threshold"),
    host.row("Flag a regression at", "Against the median of 3+ earlier runs of the same normalized query", host.seg<number>("Flag a regression at", REGRESSION.map((n) => [n, `${n}×`] as [number, string]), () => P().regression, (v) => set("regression", v as PerfSettings["regression"])), "regression median slower than usual"),
    head("Production data sources"),
    host.row("Thresholds on production", "Stricter: warn above a tenth of the rows (100k by default), Still running after 3 s", host.seg<string>("Thresholds on production", [["same", "Same"], ["strict", "10× stricter"]], () => (P().prodStrict ? "strict" : "same"), (v) => set("prodStrict", v === "strict")), "production stricter"),
  );

  // per data source
  const table = h("div", { class: "pf-st-src" });
  const render = (): void => {
    const conns = store.list().filter((e) => SQL.has(e.config.driver));
    const sw = (label: string, on: boolean, disabled: boolean, go: () => void): HTMLElement =>
      h("button", { class: "sw sm" + (on ? " on" : ""), type: "button", role: "switch", "aria-checked": String(on), "aria-label": label, disabled, onclick: go });
    table.replaceChildren(
      h("div", { class: "pf-st-row head" }, h("span", null, "Data source"), h("span", null, "Warn"), h("span", null, "Wait"), h("span", null, "Insights")),
      ...(conns.length
        ? conns.map((e) => {
            const cfg = e.config;
            const f = sourceFlags(cfg);
            const lite = cfg.driver === "sqlite";
            const note = { postgres: "pg_stat_statements", mysql: "performance_schema", mssql: "Query Store / plan cache", sqlite: "no server: warning only" }[cfg.driver as "postgres"];
            return h(
              "div",
              { class: "pf-st-row" },
              h("span", { class: "pf-st-name" }, h("span", null, h("span", { class: "pf-st-ic", style: `background:${cfg.color ?? "#8e44c4"}` }, DRIVER_ABBR[cfg.driver] ?? ""), cfg.name, cfg.production?.enabled ? h("span", { class: "pf-st-prod" }, " PROD") : null), h("span", { class: "pf-st-note" }, note)),
              sw(`Warn · ${cfg.name}`, f.warn, false, () => void saveFlag(cfg, "warn", !f.warn).then(render)),
              sw(`Wait · ${cfg.name}`, f.wait, lite, () => void saveFlag(cfg, "wait", !f.wait).then(render)),
              sw(`Insights · ${cfg.name}`, f.insights, lite, () => void saveFlag(cfg, "insights", !f.insights).then(render)),
            );
          })
        : [h("div", { class: "pf-st-note pad" }, "No SQL data sources yet.")]),
    );
  };
  host.onSync(render);
  items.push({
    el: h(
      "div",
      { class: "st-row col" },
      h("div", { class: "st-row-title" }, "Per data source"),
      table,
      h("div", { class: "st-row-desc" }, "Insights turn on when a data source’s Performance tab is first opened (nothing is polled elsewhere). Insights and every warning only read. Actions they offer (DROP INDEX, VACUUM, setup SQL) open in a console; running them goes through the usual production confirmation."),
    ),
    text: "per data source warn wait insights production",
  });
  return items;
}
