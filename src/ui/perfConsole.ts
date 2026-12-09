// v0.24 (board AC): the console side of slow-query detection — DOM / IPC glue around the pure modules perfGuard.ts,
// perfSql.ts and perfHistory.ts. The pre-run warning chip (under the statement; Run anyway ↵ / Explain / Add LIMIT /
// ✕), the "Still running" card (elapsed, live wait from a second session, Explain plan, Cancel), the slow / regression
// chip on a result and the notice when a long run ends in a tab that isn't shown.
import type { EditorView } from "@codemirror/view";
import { api } from "../api";
import type { ConnectionConfig, Driver, QueryResult } from "../types";
import { errMsg, h } from "./dom";
import { store } from "./state";
import { toast, toastNode } from "./toast";
import { getSettings } from "./settings";
import { isProduction, sourceFlags, stillAfterSeconds, warnThreshold } from "./perfSettings";
import { addLimit, guardExplain, guardKind, guardWarning, referencedTables, scanEstimate, smallByStats, prodReadsText } from "./perfGuard";
import type { GuardWarning, ScanFormat } from "./perfGuard";
import { clock, compareRun, finishedNotice, pillChip, splitJustRun } from "./perfHistory";
import { getTableStats, peekTableStats } from "./tableStats";
import type { StatsMap } from "./tableStats";
import { estimateSql } from "./prodSafety";
import type { StatementClass } from "./prodSafety";
import "../styles/perf.css";

const GUARD_TIMEOUT_MS = 1500;
const LIMIT_N = 500;
/** Statements whose warning was dismissed for good (⌥-click on ✕), this app session. */
const never = new Set<string>();
const key = (connId: string, sql: string): string => `${connId}\u0000${sql.replace(/\s+/g, " ").trim()}`;

export interface GuardContext {
  connId: string;
  driver: Driver;
  database: string | null;
  defaultSchema: string | null;
  serverVersion: string;
  /** Manual or typed transaction: the guard sends nothing (an EXPLAIN error would abort the transaction). */
  inTx: boolean;
  sessionId: () => Promise<string>;
  wrap: HTMLElement;
  view: EditorView;
  /** Doc offset of the end of the statement in the editor (-1 = not found). */
  anchor: (original: string) => number;
  explain: () => void;
  /** Writes the limited text into the editor (Add LIMIT); false when the statement couldn't be found. */
  replace: (oldText: string, newText: string) => boolean;
}

/** One statement of a run: what is sent, and its text in the editor (null = it ran with parameters). */
export interface GuardStatement {
  sql: string;
  original: string | null;
  /** Not checked here: a production write that gets the production confirmation (its scan estimate goes there instead) or a cross-source statement. */
  skip: boolean;
}

async function statsFor(connId: string, database: string | null): Promise<StatsMap | undefined> {
  const cached = peekTableStats(connId, database);
  if (cached) return cached;
  // a cold cache: read the statistics once (explorer session, not the console's), at most 1 s
  const t = new Promise<undefined>((r) => window.setTimeout(() => r(undefined), 1000));
  return Promise.race([getTableStats(connId, database).catch(() => undefined), t]);
}

/** Runs the guard's plain EXPLAIN on the console's session; null after the timeout / on error (the run goes ahead). */
async function explainFor(ctx: GuardContext, sql: string): Promise<{ format: ScanFormat; columns: string[]; rows: unknown[][]; ms: number } | null> {
  const req = guardExplain(ctx.driver, sql, ctx.serverVersion);
  if (!req) return null;
  const sid = await ctx.sessionId();
  const t0 = performance.now();
  // SQL Server: SHOWPLAN ON / statement / OFF always run to the end (OFF must come before the user's statement)
  const chain = (async () => {
    for (const p of req.pre) await api.execute(sid, p, 1, false);
    try {
      return await api.execute(sid, req.sql, 100, false);
    } finally {
      for (const p of req.post) await api.execute(sid, p, 1, false).catch(() => undefined);
    }
  })();
  const timeout = new Promise<null>((r) => window.setTimeout(() => r(null), GUARD_TIMEOUT_MS));
  const res = await Promise.race([chain.catch(() => null), timeout]);
  if (res === null) {
    if (req.post.length) await chain.catch(() => undefined);
    return null;
  }
  const format: ScanFormat = req.format === "mysql-tree" ? "mysql-json" : (req.format as ScanFormat);
  return { format, columns: res.columns.map((c) => c.name), rows: res.rows, ms: performance.now() - t0 };
}

type Choice = "run" | "cancel" | "explain" | "limit" | "never";

/** The warning chip under the statement; resolves with the user's choice (↵ runs, Esc cancels). */
function askGuard(ctx: GuardContext, anchor: number, w: GuardWarning, canLimit: boolean): Promise<Choice> {
  return new Promise((resolve) => {
    let done = false;
    const finish = (c: Choice): void => {
      if (done) return;
      done = true;
      window.removeEventListener("keydown", onKey, true);
      ctx.view.scrollDOM.removeEventListener("scroll", place);
      box.remove();
      resolve(c);
    };
    const run = h("button", { class: "btn sm primary pg-run", type: "button", onclick: () => finish("run") }, "Run anyway", h("span", { class: "pg-kbd" }, "↵"));
    const box = h(
      "div",
      { class: "pg-chip", role: "alert", "aria-label": `${w.title} · ${w.why}` },
      h("span", { class: "pg-ic", "aria-hidden": "true" }, "!"),
      h("div", { class: "pg-text" }, h("div", null, h("span", { class: "pg-title" }, w.title), h("span", { class: "pg-why" }, ` · ${w.why}`)), h("div", { class: "pg-meta" }, w.meta)),
      run,
      h("button", { class: "btn sm", type: "button", onclick: () => finish("explain") }, "Explain"),
      canLimit ? h("button", { class: "btn sm", type: "button", onclick: () => finish("limit") }, `Add LIMIT ${LIMIT_N}`) : null,
      h("button", { class: "pg-x", type: "button", "aria-label": "Don't run", title: "Don't run (Esc) · ⌥-click: never warn for this statement again", onclick: (e: MouseEvent) => finish(e.altKey ? "never" : "cancel") }, "✕"),
    );
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        finish("cancel");
      } else if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        e.stopPropagation();
        finish("run");
      }
    };
    function place(): void {
      const wrapRect = ctx.wrap.getBoundingClientRect();
      const doc = ctx.view.state.doc;
      const line = doc.lineAt(Math.max(0, Math.min(anchor < 0 ? ctx.view.state.selection.main.head : anchor, doc.length)));
      const c = ctx.view.coordsAtPos(line.to) ?? ctx.view.coordsAtPos(line.from);
      const content = ctx.view.contentDOM.getBoundingClientRect();
      box.style.left = Math.max(8, Math.min(content.left + 24, window.innerWidth - box.offsetWidth - 8, wrapRect.right - box.offsetWidth - 8)) + "px";
      const top = (c ? Math.min(c.bottom, wrapRect.bottom) : wrapRect.top + 8) + 6;
      box.style.top = Math.max(8, Math.min(top, window.innerHeight - box.offsetHeight - 8)) + "px";
    }
    document.body.appendChild(box);
    place();
    ctx.view.scrollDOM.addEventListener("scroll", place);
    window.addEventListener("keydown", onKey, true);
    run.focus();
  });
}

/**
 * The pre-run guard over the statements of one run. Returns the statements to run (an "Add LIMIT" changes one), or
 * null when the user stopped the run (✕ / Esc / Explain). Sends nothing when the setting / data source flag is off,
 * in a transaction, for non-candidates and when the cached statistics show only small tables.
 */
export async function preRunGuard(ctx: GuardContext, list: GuardStatement[]): Promise<string[] | null> {
  const cfg = store.conns.get(ctx.connId)?.config;
  const st = getSettings().performance;
  const out = list.map((x) => x.sql);
  if (!st.warn || !sourceFlags(cfg).warn || ctx.inTx || ctx.driver === "redis" || ctx.driver === "kafka") return out;
  const threshold = warnThreshold(st, isProduction(cfg));
  for (let i = 0; i < list.length; i++) {
    const item = list[i];
    let sql = item.sql;
    let limited = false;
    if (item.skip || !guardKind(sql, ctx.driver, st.checkSelect) || never.has(key(ctx.connId, sql))) continue;
    for (;;) {
      const refs = referencedTables(sql, ctx.driver);
      const stats = await statsFor(ctx.connId, ctx.database);
      if (smallByStats(refs, stats, ctx.driver, ctx.defaultSchema, threshold)) break;
      const ex = await explainFor(ctx, sql).catch(() => null);
      if (!ex) break;
      const est = scanEstimate(ex.format, ex.columns, ex.rows, { driver: ctx.driver, stats, defaultSchema: ctx.defaultSchema, refs });
      const w = est ? guardWarning(ctx.driver, sql, est, threshold, ex.ms, limited) : null;
      if (!w) break;
      const original = item.original;
      const canLimit = !limited && original !== null && addLimit(ctx.driver, sql, LIMIT_N) !== null;
      const choice = await askGuard(ctx, original !== null ? ctx.anchor(original) : -1, w, canLimit);
      if (choice === "run") break;
      if (choice === "never") never.add(key(ctx.connId, sql));
      if (choice === "explain") ctx.explain();
      if (choice !== "limit") return null;
      // Add LIMIT: the editor gets the limited text, then the check runs again — honestly, on the new plan
      const next = addLimit(ctx.driver, sql, LIMIT_N) as string;
      const nextOriginal = addLimit(ctx.driver, original as string, LIMIT_N) as string;
      ctx.replace(original as string, nextOriginal);
      item.original = nextOriginal;
      sql = next;
      out[i] = next;
      limited = true;
    }
  }
  return out;
}

/**
 * The "Reads" line of the single production confirmation (production writes): from the same plain EXPLAIN as the
 * "Affects" estimate; null when the guard is off, the tables are small per cached stats or the plan reads little.
 */
export async function prodReads(connId: string, driver: Driver, database: string | null, defaultSchema: string | null, c: StatementClass, sql: string, explained: (q: string) => Promise<QueryResult | null>): Promise<string | null> {
  const cfg = store.conns.get(connId)?.config;
  const st = getSettings().performance;
  if (!st.warn || !sourceFlags(cfg).warn || (c.kind !== "UPDATE" && c.kind !== "DELETE")) return null;
  const threshold = warnThreshold(st, isProduction(cfg));
  const refs = referencedTables(sql, driver);
  const stats = await statsFor(connId, database);
  if (smallByStats(refs, stats, driver, defaultSchema, threshold)) return null;
  const q = estimateSql(c, sql, driver);
  if (!q || (q.format !== "pg-json" && q.format !== "mysql-rows")) return null;
  const res = await explained(q.sql);
  if (!res) return null;
  const est = scanEstimate(q.format, res.columns.map((x) => x.name), res.rows, { driver, stats, defaultSchema, refs });
  return est ? prodReadsText(driver, est, threshold) : null;
}

// ---------------------------------------------------------------- Still running

export interface StillContext {
  connId: string;
  driver: Driver;
  database: string | null;
  serverVersion: string;
  sql: string;
  consoleSessionId: string | null;
  /** Where the card goes (the result area). */
  host: HTMLElement;
  /** Shown instead of the spinner (it is put back when the card goes). */
  spinner: HTMLElement;
  cancel: () => void;
  openSessions: (connId: string) => void;
  /** The console's result area is not shown ("under statements" with the panel hidden): bring it up. */
  reveal: () => void;
}

/** A second session on the same database (the explorer's), for the live wait and the running plan. */
function secondSession(connId: string, database: string | null): string | null {
  const e = store.conns.get(connId);
  if (!e || e.status !== "connected") return null;
  if (database === null || database === e.defaultDb) return e.session?.sessionId ?? null;
  return e.dbs.get(database)?.session?.sessionId ?? null;
}

/** Starts the "Still running" timer for one statement; call the returned function when it ends. */
export function stillRunning(ctx: StillContext): () => void {
  const cfg: ConnectionConfig | undefined = store.conns.get(ctx.connId)?.config;
  const st = getSettings().performance;
  const after = stillAfterSeconds(st, isProduction(cfg)) * 1000;
  const t0 = Date.now();
  let card: HTMLElement | null = null;
  let tick: number | undefined;
  let poll: number | undefined;
  let ended = false;
  let appended = false;
  let backend: number | null = null;
  const live = (ctx.driver === "postgres" || ctx.driver === "mysql" || ctx.driver === "mssql") && st.showWait && sourceFlags(cfg).wait;
  const timeEl = h("span", { class: "sr-time mono" });
  const titleEl = h("span", { class: "sr-title" }, "Still running");
  const tagEl = h("span", { class: "sr-tag" });
  const waitText = h("div", null);
  const waitSub = h("div", { class: "sr-wait-sub" });
  const waitEl = h("div", { class: "sr-wait", hidden: true }, tagEl, h("div", { class: "sr-wait-text" }, waitText, waitSub));
  const lockBtn = h("button", { class: "btn sm", type: "button", hidden: true, onclick: () => ctx.openSessions(ctx.connId) }, "Open Sessions & locks");
  const plan = h("div", { class: "sr-plan" });
  const srcLabel = h("span", { class: "sr-src" });
  const note =
    ctx.driver === "mysql" && !/maria/i.test(ctx.serverVersion)
      ? "Explain = EXPLAIN FOR CONNECTION (the plan the server runs)"
      : ctx.driver === "mssql"
        ? "Explain = the running request’s plan"
        : ctx.driver === "sqlite"
          ? "SQLite reads the file in this process; Cancel interrupts it at once"
          : "Explain runs on a second session — the statement isn’t touched";
  const explainPlan = async (): Promise<void> => {
    if (plan.childElementCount) {
      plan.replaceChildren();
      return;
    }
    const sid = secondSession(ctx.connId, ctx.database);
    // the insights SQL loads on first use (kept out of the initial bundle)
    const { runningPlan } = await import("./perfSql");
    const req = runningPlan(ctx.driver, backend, ctx.sql, ctx.serverVersion);
    if (!sid || !req) {
      toast("No second session to read the plan from", "info");
      return;
    }
    plan.replaceChildren(h("div", { class: "sr-note" }, "Reading the plan…"));
    try {
      for (const p of req.pre) await api.execute(sid, p, 1, false);
      let res: QueryResult;
      try {
        res = await api.execute(sid, req.sql, 50, false);
      } finally {
        for (const p of req.post) await api.execute(sid, p, 1, false).catch(() => undefined);
      }
      const [{ parsePlan }, { renderPlanView }] = await Promise.all([import("./explainPlan"), import("./explainView")]);
      const parsed = parsePlan(req.format, res.rows, false, ctx.sql);
      if (ended) return;
      plan.replaceChildren(renderPlanView(parsed, { analyzeSupported: false, buffersSupported: false, analyze: false, buffers: false, write: false, kind: "", at: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }), onToggle: () => undefined }));
    } catch (e) {
      plan.replaceChildren(h("div", { class: "sr-note" }, `Couldn't read the plan: ${errMsg(e)}`));
    }
  };
  const pollWait = async (): Promise<void> => {
    if (ended || backend === null) return;
    const sid = secondSession(ctx.connId, ctx.database);
    const { liveWaitSql, mysqlBlockerSql, parseLiveWait } = await import("./perfSql");
    const q = liveWaitSql(ctx.driver as "postgres" | "mysql" | "mssql", backend);
    if (sid && q) {
      try {
        const r = await api.execute(sid, q, 1, false);
        let blocker: unknown[] | undefined;
        const bq = ctx.driver === "mysql" ? mysqlBlockerSql(backend) : null;
        if (bq) blocker = (await api.execute(sid, bq, 1, false).catch(() => null))?.rows[0];
        const w = parseLiveWait(ctx.driver as "postgres" | "mysql" | "mssql", r.rows[0], blocker);
        if (w && !ended && card) {
          waitEl.hidden = false;
          tagEl.textContent = w.tag;
          waitText.textContent = w.text;
          waitSub.textContent = w.sub;
          card.classList.toggle("lock", w.lock);
          titleEl.textContent = w.lock ? "Waiting for a lock" : "Still running";
          lockBtn.hidden = !w.lock;
        }
      } catch {
        /* no permission to read the activity views: the card stays without the wait line */
      }
    }
    if (!ended) poll = window.setTimeout(() => void pollWait(), 2000);
  };
  const show = (): void => {
    if (ended) return;
    card = h(
      "div",
      { class: "sr-card", role: "status" },
      h("div", { class: "sr-head" }, h("span", { class: "spinner", "aria-hidden": "true" }), titleEl, timeEl, h("div", { class: "spacer" }), srcLabel),
      waitEl,
      h(
        "div",
        { class: "sr-acts" },
        ctx.driver === "sqlite" ? null : h("button", { class: "btn sm", type: "button", onclick: () => void explainPlan() }, "Explain plan"),
        lockBtn,
        h("button", { class: "btn sm danger", type: "button", onclick: () => ctx.cancel() }, "Cancel"),
        h("div", { class: "spacer" }),
        h("span", { class: "sr-note" }, note),
      ),
      plan,
    );
    if (ctx.spinner.isConnected) ctx.spinner.replaceWith(card);
    else {
      appended = true;
      ctx.host.appendChild(card);
      ctx.reveal();
    }
    const upd = (): void => {
      timeEl.textContent = clock(Date.now() - t0);
    };
    upd();
    tick = window.setInterval(upd, 1000);
    if (live && ctx.consoleSessionId) {
      void api
        .sessionBackend(ctx.consoleSessionId)
        .then((id) => {
          backend = id;
          if (id !== null) {
            srcLabel.textContent = `live · ${ctx.driver === "postgres" ? `pg_stat_activity · pid ${id}` : ctx.driver === "mysql" ? `PROCESSLIST · id ${id}` : `dm_exec_requests · session ${id}`}`;
            void pollWait();
          }
        })
        .catch(() => undefined);
    }
  };
  const timer = window.setTimeout(show, after);
  return () => {
    ended = true;
    window.clearTimeout(timer);
    window.clearInterval(tick);
    window.clearTimeout(poll);
    if (card) {
      if (appended) card.remove();
      else if (card.isConnected) card.replaceWith(ctx.spinner);
      card = null;
    }
  };
}

// ---------------------------------------------------------------- after a run

/** The slow / regression chip of a result ("slow · 3.4×"): compares with earlier runs of the same normalized query. */
export async function slowChip(connId: string, sql: string, elapsedMs: number, openHistory: ((entryId: number) => void) | null): Promise<HTMLElement | null> {
  const st = getSettings().performance;
  let cmp = null;
  let entryId: number | null = null;
  try {
    const runs = await api.historyRuns(connId, sql, 50);
    const hit = splitJustRun(runs, elapsedMs);
    if (hit) {
      entryId = hit.run.id;
      cmp = compareRun(elapsedMs, hit.earlier, st.regression);
    }
  } catch {
    /* history unavailable: only the threshold decides */
  }
  const label = pillChip(elapsedMs, st.slowMs, cmp);
  if (!label) return null;
  const id = entryId;
  return h(
    "button",
    {
      class: "st-slowchip" + (cmp?.regression ? " reg" : ""),
      type: "button",
      title: cmp?.regression ? "Slower than usual — compare with earlier runs in History" : "Marked slow in History (Settings › Performance)",
      onclick: (e: Event) => {
        e.stopPropagation();
        if (id !== null && openHistory) openHistory(id);
      },
    },
    label,
  );
}

let titleBase: string | null = null;

/** A long run (30 s+) ended while its tab wasn't shown: a toast, or a system notification / title mark when DataTrip is in the background. */
export function notifyFinished(tab: string, elapsedMs: number, rows: number | null, error: string | null, open: () => void): void {
  if (!getSettings().performance.notify) return;
  const n = finishedNotice(tab, elapsedMs, rows, error);
  if (!n) return;
  if (document.hidden) {
    const N = (window as unknown as { Notification?: typeof Notification }).Notification;
    if (N && N.permission === "granted") {
      const note = new N(n.title, { body: n.body });
      note.onclick = () => {
        window.focus();
        open();
      };
      return;
    }
    if (N && N.permission === "default") void N.requestPermission().catch(() => undefined);
    // web / no permission: the window title shows it until DataTrip is back in front
    if (titleBase === null) titleBase = document.title;
    document.title = `● ${n.title} — ${titleBase}`;
    const back = (): void => {
      if (document.hidden) return;
      document.title = titleBase ?? document.title;
      titleBase = null;
      document.removeEventListener("visibilitychange", back);
    };
    document.addEventListener("visibilitychange", back);
  }
  let close: () => void = () => undefined;
  const node = h(
    "div",
    { class: "toast-msg titled", style: "cursor:pointer", onclick: () => (close(), open()) },
    h("b", { class: "toast-title" }, n.title),
    h("div", { class: "toast-sub" }, n.body),
  );
  close = toastNode(node, error ? "error" : "ok", 10_000);
}
