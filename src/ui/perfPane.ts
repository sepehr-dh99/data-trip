// Performance tab (v0.24, board AC): per data source, loaded lazily (dynamic import from app.ts). Top queries, Indexes,
// Tables & vacuum, Transactions, Cache & I/O and My slow queries, with the states Ready / Loading / Not set up / No
// permission. Every query is a read of statistics views (perfSql.ts, read-only, on the tab's own session); actions
// (Drop…, VACUUM…, OPTIMIZE…, REORGANIZE…, setup SQL) only open SQL in a new console — running it there goes through
// the usual production confirmation. "Last hour" compares readings DataTrip takes while this tab is open.
import { api } from "../api";
import type { Driver, HistoryEntry, SessionInfo } from "../types";
import { DRIVER_LABELS } from "../types";
import { copyText, errMsg, h, icon } from "./dom";
import { humanSize } from "./format";
import { getSettings } from "./settings";
import { store } from "./state";
import type { TabPane } from "./tabs";
import { toast } from "./toast";
import { DRIVER_ABBR } from "./icons";
import * as Q from "./perfSql";
import type { InsightsDriver, LongTx, Probe, Reading, Section, TopRow, TopSort } from "./perfSql";
import { displayFingerprint, fmtMs, slowGroups } from "./perfHistory";
import type { SlowGroup } from "./perfHistory";
import { sourceFlags } from "./perfSettings";
import "../styles/perf.css";

export interface PerfHost {
  /** A new console on the data source with this SQL in it (nothing runs). */
  openConsole(connId: string, sql: string): void;
  openSessions(connId: string): void;
  /** Opens the History panel on one entry (compare its runs). */
  openHistory(entryId: number): void;
}

type State = "loading" | "ready" | "setup" | "denied" | "error" | "na";
interface SectionData {
  state: State;
  error: string;
  /** Nav count text and tone. */
  count: string;
  tone: "n" | "w" | "r";
  loaded: boolean;
}

const READ_EVERY_MS = 5 * 60_000;
const HOUR = 3600_000;
const NAMES: Record<string, Record<Exclude<Section, "mine">, string>> = {
  postgres: { top: "Top queries", idx: "Indexes", tables: "Tables & vacuum", tx: "Transactions", cache: "Cache & I/O" },
  mysql: { top: "Top statements", idx: "Indexes", tables: "Tables", tx: "Transactions", cache: "Buffer pool" },
  mssql: { top: "Top queries", idx: "Indexes", tables: "Tables", tx: "Transactions", cache: "Memory" },
  sqlite: { top: "Top queries", idx: "Indexes", tables: "Tables", tx: "Transactions", cache: "Cache" },
};
const SECTIONS: Section[] = ["top", "idx", "tables", "tx", "cache", "mine"];
const fmtN = (n: number | null | undefined): string => {
  if (n === null || n === undefined || !Number.isFinite(n)) return "—";
  if (n >= 1e9) return `${(n / 1e9).toFixed(1)}B`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e4) return `${Math.round(n / 1e3)}k`;
  return Math.round(n).toLocaleString("en-US");
};
const ago = (secs: number | null, now: number): string => {
  if (secs === null) return "—";
  const d = Math.max(0, now - secs);
  if (d < 3600) return `${Math.max(1, Math.round(d / 60))} min ago`;
  if (d < 86400) return `${Math.round(d / 3600)} h ago`;
  const days = Math.round(d / 86400);
  return `${days} day${days === 1 ? "" : "s"} ago`;
};
const span = (secs: number): string => (secs >= 86400 ? `${Math.round(secs / 86400)} d` : secs >= 3600 ? `${Math.round(secs / 3600)} h` : `${Math.max(1, Math.round(secs / 60))} min`);
const num = (v: unknown): number | null => {
  const x = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  return Number.isFinite(x) ? x : null;
};
const s = (v: unknown): string => (v === null || v === undefined ? "" : String(v));

interface Col {
  t: string;
  right?: boolean;
  w: string;
}

export class PerfPane implements TabPane {
  readonly kind = "performance" as const;
  readonly el: HTMLElement;
  readonly controls: HTMLElement = h("div", { class: "cap-controls" });
  title = "Performance";
  database: string | null = null;
  readonly tabIcon = { icon: "clock", cls: "kt-perf" };

  private session: SessionInfo | null = null;
  private opening: Promise<SessionInfo> | null = null;
  private alive = true;
  private probe: Probe | null = null;
  private probeError: string | null = null;
  private sec: Section;
  private data = new Map<Section, SectionData>();
  private range = "reset";
  private sort: TopSort = "total";
  private qsel = 0;
  private updated: Date | null = null;
  private busy = false;
  private timer: number | undefined;
  private readings: Reading[] = [];
  private top: Q.TopResult | null = null;
  private topCache = false;
  private planEl: HTMLElement | null = null;
  private idx: { unused: unknown[][]; dup: unknown[][]; unusedState: State; unusedError: string } = { unused: [], dup: [], unusedState: "loading", unusedError: "" };
  private tables: unknown[][] = [];
  private frag: unknown[][] | null = null;
  private tx: LongTx[] = [];
  private cache: { tiles: [string, string, string, "g" | "w" | "n"][]; perTable: unknown[][] } = { tiles: [], perTable: [] };
  private mine: SlowGroup[] = [];
  private mineError = "";
  private headEl: HTMLElement;
  private navEl: HTMLElement;
  private bodyEl: HTMLElement;
  private lazy: (() => Promise<boolean>) | null = null;

  constructor(
    public connId: string,
    private host: PerfHost,
    init: { ensure?: () => Promise<boolean> } = {},
  ) {
    this.sec = this.driver === "sqlite" || !Q.hasInsights(this.driver) ? "mine" : "top";
    if (this.driver === "mssql") this.range = "1h";
    for (const id of SECTIONS) this.data.set(id, { state: "loading", error: "", count: "", tone: "n", loaded: false });
    this.headEl = h("div", { class: "pf-head" });
    this.navEl = h("nav", { class: "pf-nav", "aria-label": "Insights" });
    this.bodyEl = h("div", { class: "pf-body", role: "region", "aria-label": "Insights" });
    this.el = h("div", { class: "perf-view", tabindex: "-1" }, this.headEl, h("div", { class: "pf-main" }, this.navEl, this.bodyEl));
    this.title = `Performance · ${this.connName}`;
    this.render();
    if (init.ensure) {
      this.lazy = init.ensure;
      return;
    }
    void this.refresh();
    this.schedule();
  }

  // ---------------------------------------------------------------- TabPane

  get driver(): Driver {
    return store.conns.get(this.connId)?.config.driver ?? "postgres";
  }
  private get connName(): string {
    return store.conns.get(this.connId)?.config.name ?? "Data source";
  }
  get effectiveDatabase(): string | null {
    return null;
  }
  get isRunning(): boolean {
    return false;
  }
  focus(): void {
    this.el.focus({ preventScroll: true });
    const ensure = this.lazy;
    if (ensure) {
      this.lazy = null;
      void ensure().then((ok) => {
        if (!ok || !this.alive) {
          this.lazy = ensure;
          return;
        }
        void this.refresh();
        this.schedule();
      });
    }
  }
  updateSchema(): void {}
  dropSession(): void {
    this.session = null;
    this.opening = null;
  }
  async dispose(): Promise<void> {
    this.alive = false;
    window.clearTimeout(this.timer);
    const sess = this.session;
    this.session = null;
    if (sess) await api.closeSession(sess.sessionId).catch(() => undefined);
  }
  async switchDatabase(): Promise<void> {}
  async switchConnection(): Promise<void> {}
  currentSchemaName(): string | null {
    return null;
  }
  async setDefaultSchema(): Promise<void> {}

  matches(connId: string): boolean {
    return this.connId === connId;
  }

  /** Shows one section (⌘K / menu can open on a section). */
  show(section: Section): void {
    this.sec = section;
    this.render();
  }

  // ---------------------------------------------------------------- data

  private ensureSession(): Promise<SessionInfo> {
    if (this.session) return Promise.resolve(this.session);
    if (!this.opening) {
      this.opening = api.openSession(this.connId, null).then(
        (sess) => {
          if (!this.alive) {
            void api.closeSession(sess.sessionId).catch(() => undefined);
            throw new Error("closed");
          }
          this.session = sess;
          return sess;
        },
        (e) => {
          this.opening = null;
          throw e;
        },
      );
    }
    return this.opening;
  }

  /** One read-only statement on the tab's own session (never recorded in history). */
  private async rows(sql: string, max = 5000): Promise<unknown[][]> {
    const sess = await this.ensureSession();
    return (await api.execute(sess.sessionId, sql, max, false)).rows;
  }

  /** Readings for "Last hour", only while the tab is open and insights are on for the source. */
  private schedule(): void {
    window.clearTimeout(this.timer);
    if (!this.alive) return;
    this.timer = window.setTimeout(async () => {
      const cfg = store.conns.get(this.connId)?.config;
      if (sourceFlags(cfg).insights && store.conns.get(this.connId)?.status === "connected" && this.probe && Q.topState(this.probe) === "ready" && this.driver !== "mssql") {
        await this.loadTop(true).catch(() => undefined);
      }
      this.schedule();
    }, READ_EVERY_MS);
  }

  private set(sec: Section, patch: Partial<SectionData>): void {
    this.data.set(sec, { ...(this.data.get(sec) as SectionData), ...patch });
  }

  /** Reads every section: one round-trip (two at most) per section, on the tab's own read-only session. */
  async refresh(): Promise<void> {
    if (this.busy || !this.alive) return;
    this.busy = true;
    this.render();
    const d = this.driver;
    if (Q.hasInsights(d)) {
      try {
        const now = Math.floor(Date.now() / 1000);
        const p = await this.rows(d === "postgres" ? Q.PG_PROBE : d === "mysql" ? Q.MYSQL_PROBE : Q.MSSQL_PROBE, 1);
        let uptime: number | null = null;
        if (d === "mysql") uptime = Q.statusMap(await this.rows(Q.MYSQL_STATUS).catch(() => [])).get("uptime") ?? null;
        this.probe = Q.parseProbe(d, p[0] ?? [], now, uptime);
        this.probeError = null;
      } catch (e) {
        this.probeError = errMsg(e);
        for (const id of SECTIONS) if (id !== "mine") this.set(id, { state: Q.errorKind(this.probeError) === "denied" ? "denied" : "error", error: this.probeError, count: "!", tone: "r", loaded: true });
      }
      if (this.probe && !this.probeError) {
        for (const [sec, f] of [["top", () => this.loadTop(false)], ["idx", () => this.loadIdx()], ["tables", () => this.loadTables()], ["tx", () => this.loadTx()], ["cache", () => this.loadCache()]] as [Section, () => Promise<void>][]) {
          if (!this.alive) return;
          await f().catch((e) => {
            const msg = errMsg(e);
            const kind = Q.errorKind(msg);
            this.set(sec, { state: kind === "setup" ? "setup" : kind === "denied" ? "denied" : "error", error: msg, count: kind === "denied" ? "limited" : "!", tone: kind === "error" ? "r" : "w", loaded: true });
          });
          this.render();
        }
      }
    } else {
      for (const id of SECTIONS) if (id !== "mine") this.set(id, { state: "na", count: "n/a", tone: "n", loaded: true });
    }
    await this.loadMine();
    this.updated = new Date();
    this.busy = false;
    if (this.alive) this.render();
  }

  private async loadTop(reading: boolean): Promise<void> {
    const p = this.probe as Probe;
    const d = p.driver;
    if (Q.topState(p) === "setup") {
      this.set("top", { state: "setup", count: d === "mysql" ? "off" : "setup", tone: "w", loaded: true });
      return;
    }
    let sql: string;
    this.topCache = false;
    if (d === "postgres") sql = Q.pgTopSql(p.source as string, p.sourceVersion);
    else if (d === "mysql") sql = Q.mysqlTopSql(Q.mysqlHasSample(p));
    else if (p.source && /READ/.test(p.source)) sql = Q.mssqlTopQsSql(this.range === "24h" ? 24 : this.range === "7d" ? 168 : 1);
    else {
      sql = Q.MSSQL_TOP_CACHE;
      this.topCache = true;
    }
    const top = Q.parseTop(d, await this.rows(sql, 500));
    this.top = top;
    if (d !== "mssql") {
      const now = Date.now();
      this.readings = [...this.readings.filter((r) => now - r.at <= 2 * HOUR), Q.readingOf(now, top.rows)];
    }
    const hidden = top.rows.some(Q.isHiddenText);
    this.set("top", { state: "ready", count: top.count.toLocaleString("en-US"), tone: hidden ? "w" : "n", loaded: true });
    if (reading && this.sec === "top") this.render();
  }

  private async loadIdx(): Promise<void> {
    const p = this.probe as Probe;
    const d = p.driver;
    this.idx = { unused: [], dup: [], unusedState: "ready", unusedError: "" };
    if (d === "postgres") {
      this.idx.unused = await this.rows(Q.PG_UNUSED_INDEXES);
      this.idx.dup = await this.rows(Q.PG_DUPLICATE_INDEXES);
    } else if (d === "mysql") {
      if (p.source === null) this.idx.unusedState = "setup";
      else this.idx.unused = await this.rows(Q.MYSQL_UNUSED_INDEXES);
      this.idx.dup = await this.rows(Q.MYSQL_DUPLICATE_INDEXES);
    } else {
      this.idx.unused = await this.rows(Q.MSSQL_UNUSED_INDEXES);
    }
    const n = this.idx.unused.length + this.idx.dup.length;
    this.set("idx", { state: "ready", count: this.idx.unusedState === "setup" ? "off" : String(n), tone: n > 0 || this.idx.unusedState === "setup" ? "w" : "n", loaded: true });
  }

  private async loadTables(): Promise<void> {
    const d = (this.probe as Probe).driver;
    this.tables = await this.rows(d === "postgres" ? Q.PG_TABLES : d === "mysql" ? Q.MYSQL_TABLES : Q.MSSQL_TABLES);
    if (d === "postgres") this.tx = Q.parseLongTx(d, await this.rows(Q.PG_LONG_TX).catch(() => []));
    const warn = this.tables.filter((r) => this.tableNeedsWork(r)).length;
    this.set("tables", { state: "ready", count: d === "mssql" && this.frag === null ? "—" : String(warn), tone: warn ? "w" : "n", loaded: true });
  }

  private tableNeedsWork(r: unknown[]): boolean {
    const d = (this.probe as Probe).driver;
    if (d === "postgres") {
      const live = num(r[2]) ?? 0;
      const dead = num(r[3]) ?? 0;
      return dead > 1000 && dead / Math.max(1, live + dead) > 0.1;
    }
    if (d === "mysql") {
      const data = num(r[3]) ?? 0;
      const free = num(r[5]) ?? 0;
      return free >= 64 * 1024 * 1024 && free >= 0.2 * data;
    }
    return this.frag !== null && this.frag.some((f) => s(f[0]) === s(r[0]) && s(f[1]) === s(r[1]) && (num(f[3]) ?? 0) >= 30);
  }

  private async loadTx(): Promise<void> {
    const d = (this.probe as Probe).driver;
    this.tx = Q.parseLongTx(d, await this.rows(d === "postgres" ? Q.PG_LONG_TX : d === "mysql" ? Q.MYSQL_LONG_TX : Q.MSSQL_LONG_TX));
    const blocking = this.tx.some((t) => t.blocks > 0);
    this.set("tx", { state: "ready", count: String(this.tx.length), tone: blocking ? "r" : this.tx.length ? "w" : "n", loaded: true });
  }

  private async loadCache(): Promise<void> {
    const d = (this.probe as Probe).driver;
    const pct = (x: number | null): string => (x === null ? "—" : `${x.toFixed(2)}%`);
    const tone = (x: number | null): "g" | "w" | "n" => (x === null ? "n" : x >= 99 ? "g" : x >= 95 ? "n" : "w");
    if (d === "postgres") {
      const r = (await this.rows(Q.PG_CACHE, 1))[0] ?? [];
      const hit = Q.ratio(num(r[0]), num(r[1]));
      const ih = Q.ratio(num(r[5]), num(r[6]));
      const temp = num(r[2]);
      const dl = num(r[3]);
      this.cache.tiles = [
        ["Cache hit", pct(hit), "pg_stat_database · blks_hit", tone(hit)],
        ["Index hit", pct(ih), "pg_statio_user_indexes", tone(ih)],
        ["Temp files", humanSize(temp) ?? "—", `since reset · work_mem ${s(r[7])}`, temp && temp > 1e9 ? "w" : "n"],
        ["Deadlocks", fmtN(dl), "since reset", dl ? "w" : "g"],
      ];
      const block = num(r[8]) ?? 8192;
      this.cache.perTable = (await this.rows(Q.PG_CACHE_TABLES)).map((t) => [t[0], t[1], Q.ratio(num(t[2]), num(t[3])), (num(t[3]) ?? 0) * block]);
      this.set("cache", { state: "ready", count: hit === null ? "—" : `${hit.toFixed(1)}%`, tone: hit !== null && hit < 95 ? "w" : "n", loaded: true });
    } else if (d === "mysql") {
      const st = Q.statusMap(await this.rows(Q.MYSQL_STATUS));
      const pool = num((await this.rows(Q.MYSQL_POOL_SIZE, 1))[0]?.[0]);
      const req = st.get("innodb_buffer_pool_read_requests") ?? null;
      const reads = st.get("innodb_buffer_pool_reads") ?? null;
      const hit = req ? (100 * (req - (reads ?? 0))) / req : null;
      const total = st.get("innodb_buffer_pool_pages_total") ?? null;
      const free = st.get("innodb_buffer_pool_pages_free") ?? null;
      const used = total ? (100 * (total - (free ?? 0))) / total : null;
      const tmp = st.get("created_tmp_tables") ?? null;
      const disk = st.get("created_tmp_disk_tables") ?? null;
      const dl = st.get("innodb_deadlocks");
      this.cache.tiles = [
        ["Buffer pool hit", pct(hit), "read_requests vs reads", tone(hit)],
        ["Pool used", used === null ? "—" : `${Math.round(used)}%`, pool ? `of ${humanSize(pool)}` : "", "n"],
        ["Tmp disk tables", tmp ? `${Math.round((100 * (disk ?? 0)) / tmp)}%` : "—", "of all tmp tables", tmp && (disk ?? 0) / tmp > 0.1 ? "w" : "n"],
        ["Deadlocks", dl === undefined ? "—" : fmtN(dl), dl === undefined ? "not reported by this server" : "since start", dl ? "w" : "g"],
      ];
      this.cache.perTable = [];
      this.set("cache", { state: "ready", count: hit === null ? "—" : `${hit.toFixed(1)}%`, tone: hit !== null && hit < 95 ? "w" : "n", loaded: true });
    } else {
      const c = Q.parseMssqlCounters(await this.rows(Q.MSSQL_CACHE));
      this.cache.tiles = [
        ["Buffer cache hit", c.hitPct === null ? "—" : `${c.hitPct.toFixed(1)}%`, "performance counters", tone(c.hitPct)],
        ["Page life exp.", c.pleSeconds === null ? "—" : span(c.pleSeconds), "Buffer Manager", "n"],
        ["Memory grants pending", fmtN(c.grantsPending), "now", c.grantsPending ? "w" : "g"],
        ["Deadlocks", fmtN(c.deadlocks), "since start", c.deadlocks ? "w" : "g"],
      ];
      this.cache.perTable = [];
      this.set("cache", { state: "ready", count: c.pleSeconds === null ? "—" : `PLE ${span(c.pleSeconds)}`, tone: "n", loaded: true });
    }
  }

  /** My slow queries: the local history only (never sent anywhere). */
  private async loadMine(): Promise<void> {
    const st = getSettings().performance;
    try {
      const slow = await api.slowHistory(this.connId, null, st.slowMs, 500);
      const byFp = new Map<string, HistoryEntry>();
      for (const e of slow) if (e.fingerprint && !byFp.has(e.fingerprint)) byFp.set(e.fingerprint, e);
      const all: HistoryEntry[] = [...slow];
      for (const e of [...byFp.values()].slice(0, 20)) all.push(...(await api.historyRuns(this.connId, e.sql, 200)));
      this.mine = slowGroups(all, st.slowMs, st.regression);
      this.mineError = "";
      this.set("mine", { state: "ready", count: String(this.mine.length), tone: this.mine.some((g) => g.tone === "r") ? "r" : this.mine.length ? "w" : "n", loaded: true });
    } catch (e) {
      this.mineError = errMsg(e);
      this.set("mine", { state: "error", error: this.mineError, count: "!", tone: "r", loaded: true });
    }
  }

  // ---------------------------------------------------------------- actions

  private toConsole(what: string, sql: string): void {
    this.host.openConsole(this.connId, sql);
    const prod = store.conns.get(this.connId)?.config.production?.enabled;
    toast(`${what} — opened in a new console on ${this.connName}. Nothing ran.${prod ? " Running it asks for production confirmation." : ""}`, "info");
  }

  private async explainTop(t: TopRow): Promise<void> {
    const p = this.probe as Probe;
    const req = Q.topExplain(p.driver, t, p.version, p.versionText);
    if ("reason" in req) {
      toast(req.reason, "info");
      return;
    }
    await this.showPlan(req.sql, req.format, t.text);
  }

  private async showMssqlPlan(t: TopRow): Promise<void> {
    const sql = this.topCache ? Q.mssqlCachedPlanSql(t.id) : Q.mssqlQsPlanSql(t.id);
    if (!sql) return;
    await this.showPlan(sql, "mssql-xml", t.text);
  }

  private async showPlan(sql: string, format: "pg-json" | "mysql-json" | "mssql-xml" | "sqlite" | "mysql-tree", text: string): Promise<void> {
    const host = this.planEl;
    if (!host) return;
    host.replaceChildren(h("div", { class: "pf-note" }, "Planning…"));
    try {
      const [{ parsePlan }, { renderPlanView }] = await Promise.all([import("./explainPlan"), import("./explainView")]);
      const rows = await this.rows(sql, 50);
      const plan = parsePlan(format, rows, false, text);
      const at = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      host.replaceChildren(renderPlanView(plan, { analyzeSupported: false, buffersSupported: false, analyze: false, buffers: false, write: false, kind: "", at, onToggle: () => undefined }));
    } catch (e) {
      host.replaceChildren(h("div", { class: "pf-note err" }, errMsg(e)));
    }
  }

  // ---------------------------------------------------------------- rendering

  private render(): void {
    if (!this.alive) return;
    this.renderHead();
    this.renderNav();
    this.renderBody();
  }

  private ranges(): [string, string][] {
    const p = this.probe;
    const now = Math.floor(Date.now() / 1000);
    if (this.driver === "postgres") return [["reset", p?.since ? `Since reset · ${span(now - p.since)}` : "Since reset"], ["delta", "Last hour"]];
    if (this.driver === "mysql") return [["reset", p?.since ? `Since start · ${span(now - p.since)}` : "Since start"], ["delta", "Last hour"]];
    if (this.driver === "mssql" && p?.source && /READ/.test(p.source)) return [["1h", "Last hour"], ["24h", "24 h"], ["7d", "7 days"]];
    return [];
  }

  private renderHead(): void {
    const cfg = store.conns.get(this.connId)?.config;
    const p = this.probe;
    const d = this.driver;
    const sub =
      d === "sqlite"
        ? "SQLite · file on this computer"
        : !p
          ? DRIVER_LABELS[d]
          : d === "postgres"
            ? `PostgreSQL ${(p.version / 10000) | 0}${p.source ? ` · pg_stat_statements ${p.sourceVersion ?? ""}` : ""}`
            : d === "mysql"
              ? `${p.maria ? "MariaDB" : "MySQL"} ${p.versionText.split("-")[0]}${p.source ? " · performance_schema" : ""}${p.hasSys ? " · sys schema" : ""}`
              : `SQL Server · ${p.source && /READ/.test(p.source) ? `Query Store on (${p.database ?? ""})` : "plan cache (Query Store off)"}`;
    const ranges = this.ranges();
    const top = this.data.get("top") as SectionData;
    const seg =
      ranges.length && top.state !== "loading" && !(top.state === "setup" && d !== "mssql")
        ? h(
            "div",
            { class: "seg pf-seg", role: "radiogroup", "aria-label": "Time range" },
            ranges.map(([v, label]) =>
              h("button", {
                class: "seg-btn" + (this.range === v ? " on" : ""),
                type: "button",
                role: "radio",
                "aria-checked": String(this.range === v),
                onclick: () => {
                  this.range = v;
                  this.qsel = 0;
                  if (d === "mssql") void this.loadTop(false).then(() => this.render(), (e) => toast(errMsg(e), "error"));
                  this.render();
                },
              }, label),
            ),
          )
        : null;
    this.headEl.replaceChildren(
      h("span", { class: "pf-badge", style: `background:${cfg?.color ?? "#8e44c4"}` }, DRIVER_ABBR[d] ?? d.slice(0, 2).toUpperCase()),
      h("b", { class: "pf-title" }, `${this.connName} — Performance`),
      h("span", { class: "pf-sub" }, sub),
      h("div", { class: "spacer" }),
      seg ?? "",
      h("span", { class: "pf-sub" }, this.busy ? "Reading…" : this.updated ? `Updated ${this.updated.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}` : ""),
      h("button", { class: "icon-btn sm", type: "button", title: "Refresh — one round-trip per section, on the tab's own read-only session", "aria-label": "Refresh", disabled: this.busy, onclick: () => void this.refresh() }, icon("refresh", 14)),
      h("span", { class: "pf-ro", title: "Insights only read statistics views; actions open SQL in a console" }, "Read-only"),
    );
  }

  private renderNav(): void {
    const names = NAMES[this.driver] ?? NAMES.postgres;
    const na = !Q.hasInsights(this.driver);
    const p = this.probe;
    const now = Math.floor(Date.now() / 1000);
    const foot = na
      ? `${DRIVER_LABELS[this.driver]} has no server statistics. Your own slow runs are still tracked.`
      : `${p?.since ? (this.driver === "postgres" ? `Stats reset ${ago(p.since, now)}` : `Server up ${span(now - p.since)}`) : "Counters since the server's last reset"}. Only reads statistics views; never changes anything.`;
    this.navEl.replaceChildren(
      ...SECTIONS.map((id) => {
        const d = this.data.get(id) as SectionData;
        const dis = na && id !== "mine";
        return h(
          "button",
          {
            class: "pf-nav-btn" + (this.sec === id ? " on" : ""),
            type: "button",
            disabled: dis,
            "aria-current": this.sec === id ? "true" : undefined,
            onclick: () => {
              this.sec = id;
              this.qsel = 0;
              this.render();
            },
          },
          h("span", { class: "pf-nav-label" }, id === "mine" ? "My slow queries" : names[id]),
          h("span", { class: `pf-count t-${d.tone}` }, d.state === "loading" && !d.loaded ? "…" : d.count),
        );
      }),
      h("div", { class: "spacer" }),
      h("div", { class: "pf-foot" }, foot),
    );
  }

  private head(title: string, note = "", extra: HTMLElement | null = null): HTMLElement {
    return h("div", { class: "pf-sechead" }, title ? h("b", null, title) : null, h("span", { class: "pf-note" }, note), h("div", { class: "spacer" }), extra);
  }

  private banner(text: string, tone: "w" | "i", btn?: string, go?: () => void): HTMLElement {
    return h("div", { class: `pf-banner t-${tone}`, role: "note" }, h("span", { class: "pf-banner-ic" }, tone === "w" ? "!" : "i"), h("span", { class: "pf-banner-text" }, text), btn ? h("button", { class: "btn sm", type: "button", onclick: () => go?.() }, btn) : null);
  }

  private card(o: { tone: "w" | "r"; title: string; text: string; steps?: { t: string; code?: string }[]; acts?: [string, () => void, boolean?][] }): HTMLElement {
    return h(
      "div",
      { class: `pf-card t-${o.tone}`, role: "status" },
      h("div", { class: "pf-card-head" }, h("span", { class: "pf-card-ic" }, o.tone === "w" ? "!" : "✕"), h("div", null, h("div", { class: "pf-card-title" }, o.title), h("div", { class: "pf-card-text" }, o.text))),
      ...(o.steps ?? []).map((st, i) => h("div", { class: "pf-step" }, h("span", { class: "pf-step-n" }, String(i + 1)), h("div", null, h("div", null, st.t), st.code ? h("pre", { class: "pf-code mono" }, st.code) : null))),
      o.acts?.length ? h("div", { class: "pf-card-acts" }, o.acts.map(([label, go, pri]) => h("button", { class: "btn sm" + (pri ? " primary" : ""), type: "button", onclick: go }, label))) : null,
    );
  }

  private grid(cols: Col[], rows: { cells: (HTMLElement | string)[]; sel?: boolean; go?: () => void }[]): HTMLElement {
    const tpl = cols.map((c) => c.w).join(" ");
    return h(
      "div",
      { class: "pf-grid", role: "table" },
      h("div", { class: "pf-gh", role: "row", style: `grid-template-columns:${tpl}` }, cols.map((c) => h("span", { class: c.right ? "r" : "", role: "columnheader" }, c.t))),
      ...rows.map((r) =>
        h(
          "div",
          { class: "pf-gr" + (r.sel ? " sel" : "") + (r.go ? " click" : ""), role: "row", style: `grid-template-columns:${tpl}`, onclick: r.go },
          r.cells.map((c, i) => (typeof c === "string" ? h("span", { class: (cols[i].right ? "r " : "") + "mono", title: c }, c) : c)),
        ),
      ),
    );
  }

  private bar(pct: number, cls = ""): HTMLElement {
    return h("span", { class: "pf-barcell mono" }, h("span", { class: "pf-bar " + cls }, h("span", { style: `width:${Math.max(2, Math.min(100, pct))}%` })), `${pct.toFixed(1)}%`);
  }

  private tag(text: string, tone: "r" | "w" | "n"): HTMLElement {
    return h("span", { class: "pf-tagcell" }, text ? h("span", { class: `pf-tag t-${tone}` }, text) : null);
  }

  private btnCell(label: string, go: () => void): HTMLElement {
    return h("span", { class: "pf-btncell" }, label ? h("button", { class: "btn sm", type: "button", onclick: (e: Event) => (e.stopPropagation(), go()) }, label) : null);
  }

  private renderBody(): void {
    const d = this.data.get(this.sec) as SectionData;
    const out: (HTMLElement | null)[] = [];
    if (this.sec !== "mine" && (!d.loaded || (this.busy && d.state === "loading"))) {
      const what = { postgres: "pg_stat_statements", mysql: "events_statements_summary_by_digest", mssql: "Query Store" }[this.driver as InsightsDriver] ?? "statistics";
      out.push(h("div", { class: "pf-skel" }, h("div", { class: "pf-skel-head" }, h("span", { class: "spin" }), `Reading ${this.sec === "top" ? what : "statistics views"}…`), ...[62, 48, 71, 40, 55, 66].map((w) => h("div", { class: "pf-skel-row" }, h("span", { style: `width:${w}%` }), h("span"), h("span")))));
      this.bodyEl.replaceChildren(...out.filter((x): x is HTMLElement => !!x));
      return;
    }
    if (d.state === "denied" && this.sec !== "top") out.push(this.deniedCard(d.error));
    else if (d.state === "error") out.push(this.card({ tone: "r", title: "Couldn't read this section", text: d.error, acts: [["Check again", () => void this.refresh(), true]] }));
    else if (this.sec === "top") out.push(...this.renderTop());
    else if (this.sec === "idx") out.push(...this.renderIdx());
    else if (this.sec === "tables") out.push(...this.renderTables());
    else if (this.sec === "tx") out.push(...this.renderTx());
    else if (this.sec === "cache") out.push(...this.renderCache());
    else out.push(...this.renderMine());
    this.bodyEl.replaceChildren(...out.filter((x): x is HTMLElement => !!x));
  }

  private deniedCard(msg: string): HTMLElement {
    const p = this.probe as Probe;
    const grant = Q.grantSql(p.driver, p);
    const text =
      p.driver === "postgres"
        ? `${msg} Ask an admin for read access to the statistics:`
        : p.driver === "mysql"
          ? `${msg} Ask an admin for read access:`
          : `${msg} Query statistics need ${p.version >= 16 ? "VIEW SERVER PERFORMANCE STATE" : "VIEW SERVER STATE"}; Query Store needs VIEW DATABASE STATE on ${p.database ?? "the database"}.`;
    return this.card({
      tone: "r",
      title: p.driver === "mssql" ? "Permission to read the server's statistics was denied" : p.driver === "mysql" ? "No permission to read performance_schema" : "No permission to read these statistics",
      text,
      steps: [{ t: "Read-only, no other privileges needed:", code: grant }],
      acts: [["Copy GRANT", () => void copyText(grant).then(() => toast("GRANT copied", "ok"))], ["Check again", () => void this.refresh(), true]],
    });
  }

  private renderTop(): (HTMLElement | null)[] {
    const p = this.probe as Probe;
    const d = p.driver;
    const st = this.data.get("top") as SectionData;
    const out: (HTMLElement | null)[] = [];
    if (st.state === "setup") {
      if (d === "postgres") {
        const steps = Q.pgSetupSteps(p.preload);
        const loaded = Q.preloadWith(p.preload) === null;
        out.push(
          this.card({
            tone: "w",
            title: `pg_stat_statements isn’t set up on ${this.connName}`,
            text: `Top queries need the pg_stat_statements extension. ${p.preload === null ? "Your role can't see shared_preload_libraries, so both steps are shown." : loaded ? "The library is loaded; the extension is not created in this database." : "Checked: it is not in shared_preload_libraries, so the server must load it at start."} Indexes, tables, transactions and cache below work without it.`,
            steps: steps.map((x) => ({ t: x.text, code: x.sql })),
            acts: [["Open setup SQL in console", () => this.toConsole("Setup SQL", Q.pgSetupSql(p.preload)), true], ["Check again", () => void this.refresh()]],
          }),
        );
      } else {
        out.push(
          this.card({
            tone: "w",
            title: `performance_schema is off on ${this.connName}`,
            text: `Top statements and index usage come from performance_schema, which can only be turned on at server start${p.maria ? " (MariaDB has it off by default)" : ""}. Tables and transactions still work.`,
            steps: [{ t: "In my.cnf, under [mysqld] — then restart the server:", code: "performance_schema = ON" }, { t: "Optional: the sys schema (bundled with MySQL 5.7+, MariaDB 10.6+) adds lock-wait views." }],
            acts: [["Check again", () => void this.refresh(), true]],
          }),
        );
      }
      return out;
    }
    if (st.state === "denied") return [this.deniedCard(st.error)];
    const top = this.top;
    if (!top) return out;
    let rows = top.rows;
    let delta = false;
    if (d !== "mssql" && this.range === "delta") {
      delta = true;
      const now = Date.now();
      const base = Q.baseReading(this.readings, this.readings[this.readings.length - 1]?.at ?? now, HOUR);
      const t = (x: number): string => new Date(x).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      if (!base) {
        out.push(this.banner(`Last hour needs two readings: DataTrip took the first at ${t(this.readings[0]?.at ?? now)} and takes one every 5 minutes while this tab is open. The server keeps only totals since ${d === "postgres" ? "the last reset" : "it started"}.`, "i"));
        rows = [];
      } else {
        rows = Q.deltaTop(rows, base);
        out.push(this.banner(`Last hour = the difference between two readings DataTrip took while this tab was open (${t(base.at)} and ${t(this.readings[this.readings.length - 1].at)}). Open the tab earlier to cover a longer window; the server keeps only totals since ${d === "postgres" ? "reset" : "start"}.`, "i"));
      }
    }
    if (d === "postgres" && !p.readAll && top.rows.some(Q.isHiddenText)) {
      const g = Q.grantSql("postgres", p);
      out.push(this.banner(`Query text of other roles shows as <insufficient privilege>. Your role (${p.user}) can see its own statements only — ask for pg_read_all_stats to see all.`, "w", "Copy GRANT", () => void copyText(g).then(() => toast("GRANT copied", "ok"))));
    }
    if (d === "mssql" && this.topCache) out.push(this.banner(`Query Store is off for ${p.database ?? "this database"}, so this list comes from the plan cache since the last restart and loses queries whose plans were evicted. Turn Query Store on for time ranges.`, "w", "Open SQL in console", () => this.toConsole("Query Store setup", Q.mssqlQueryStoreOnSql(p.database ?? "master"))));
    rows = d === "mssql" ? rows : Q.sortTop(rows, this.sort);
    const sum = rows.reduce((a, r) => a + r.totalMs, 0) || 1;
    const now = Math.floor(Date.now() / 1000);
    const since = d === "postgres" ? (top.reset ?? p.since) : p.since;
    const label =
      d === "mssql"
        ? `Top queries · ${this.topCache ? "plan cache" : ({ "1h": "last hour", "24h": "last 24 h", "7d": "last 7 days" } as Record<string, string>)[this.range]}`
        : `${d === "mysql" ? "Top statements" : "Top queries"} · ${delta ? "last hour" : since ? `since ${d === "postgres" ? "reset" : "server start"} ${span(now - since)} ago` : "since reset"}`;
    const sortSeg =
      d === "mssql"
        ? null
        : h(
            "div",
            { class: "seg pf-seg sm", role: "radiogroup", "aria-label": "Sort" },
            ([["total", "Total time"], ["mean", "Mean"], ["calls", "Calls"], ["rows", "Rows"]] as [TopSort, string][]).map(([v, l]) =>
              h("button", { class: "seg-btn" + (this.sort === v ? " on" : ""), type: "button", role: "radio", "aria-checked": String(this.sort === v), onclick: () => ((this.sort = v), (this.qsel = 0), this.render()) }, l),
            ),
          );
    const src = d === "postgres" ? "pg_stat_statements" : d === "mysql" ? "performance_schema.events_statements_summary_by_digest" : this.topCache ? "sys.dm_exec_query_stats" : "sys.query_store_runtime_stats";
    out.push(this.head(label, `${fmtMs(rows.reduce((a, r) => a + r.totalMs, 0))} of execution in ${delta ? rows.length : top.count.toLocaleString("en-US")} ${d === "mysql" ? "digests" : "normalized statements"} · ${src}`, sortSeg));
    if (!rows.length) {
      out.push(h("div", { class: "pf-empty" }, delta ? "Nothing ran in this window." : "No statements recorded yet."));
      return out;
    }
    const sel = Math.min(this.qsel, rows.length - 1);
    const meanTone = (ms: number): string => (ms > 1000 ? "t-r" : ms > 100 ? "t-w" : "");
    const q = (r: TopRow): HTMLElement => h("span", { class: "mono pf-q" + (Q.isHiddenText(r) ? " dim" : ""), title: r.text }, r.text.replace(/\s+/g, " "));
    const n = (v: string, cls = ""): HTMLElement => h("span", { class: "r mono " + cls }, v);
    const list = rows.slice(0, 100);
    if (d === "postgres")
      out.push(this.grid([{ t: "Query", w: "minmax(0,1fr)" }, { t: "Calls", right: true, w: "84px" }, { t: "Total", right: true, w: "84px" }, { t: "Mean", right: true, w: "80px" }, { t: "% of total", w: "120px" }, { t: "Rows", right: true, w: "80px" }], list.map((r, i) => ({ sel: i === sel, go: () => ((this.qsel = i), this.render()), cells: [q(r), n(fmtN(r.calls)), n(fmtMs(r.totalMs)), n(fmtMs(r.meanMs), meanTone(r.meanMs)), this.bar((100 * r.totalMs) / sum, i === 0 ? "hot" : ""), n(fmtN(r.rows))] }))));
    else if (d === "mysql")
      out.push(this.grid([{ t: "Digest", w: "minmax(0,1fr)" }, { t: "Count", right: true, w: "80px" }, { t: "Total", right: true, w: "84px" }, { t: "Avg", right: true, w: "80px" }, { t: "Rows examined", right: true, w: "100px" }, { t: "No index", right: true, w: "70px" }], list.map((r, i) => ({ sel: i === sel, go: () => ((this.qsel = i), this.render()), cells: [q(r), n(fmtN(r.calls)), n(fmtMs(r.totalMs)), n(fmtMs(r.meanMs), meanTone(r.meanMs)), n(fmtN(r.examined), (r.examined ?? 0) > 1e8 ? "t-r" : ""), n(r.noIndex ? fmtN(r.noIndex) : "—", r.noIndex ? "t-w" : "dim")] }))));
    else
      out.push(this.grid([{ t: "Query", w: "minmax(0,1fr)" }, { t: "Executions", right: true, w: "84px" }, { t: "Total", right: true, w: "90px" }, { t: "Avg duration", right: true, w: "90px" }, { t: "Plans", right: true, w: "70px" }], list.map((r, i) => ({ sel: i === sel, go: () => ((this.qsel = i), this.render()), cells: [q(r), n(fmtN(r.calls)), n(fmtMs(r.totalMs)), n(fmtMs(r.meanMs), meanTone(r.meanMs)), (r.plans ?? 1) > 1 ? this.tag(`${r.plans} plans`, "w") : n("1")] }))));
    const t = list[sel];
    if (Q.isHiddenText(t)) return out;
    const stats: [string, string, string?][] =
      d === "postgres"
        ? [["Calls", fmtN(t.calls)], ["Mean", `${fmtMs(t.meanMs)}${t.sdMs !== null ? " ± " + fmtMs(t.sdMs) : ""}`, "t-w"], ["Min / max", `${t.minMs === null ? "—" : fmtMs(t.minMs)} / ${t.maxMs === null ? "—" : fmtMs(t.maxMs)}`], ["Rows per call", (t.rows / Math.max(1, t.calls)).toFixed(1)], ["Buffer hit", t.hit === null ? "—" : `${t.hit.toFixed(1)}%`, t.hit !== null && t.hit < 95 ? "t-r" : "t-g"]]
        : d === "mysql"
          ? [["Count", fmtN(t.calls)], ["Avg", fmtMs(t.meanMs), "t-w"], ["Rows examined / call", fmtN(Math.round((t.examined ?? 0) / Math.max(1, t.calls)))], ["Full scans", t.noIndex ? String(t.noIndex) : "0", t.noIndex ? "t-w" : "t-g"], ...(t.schema ? [["Schema", t.schema] as [string, string]] : [])]
          : [["Executions", fmtN(t.calls)], ["Avg", fmtMs(t.meanMs), "t-w"], ["Avg logical reads", fmtN(t.reads)]];
    this.planEl = h("div", { class: "pf-plan" });
    const acts: [string, () => void, boolean][] =
      d === "mssql"
        ? [["Show plan", () => void this.showMssqlPlan(t), true], ["Open in console", () => this.toConsole("The query", t.text), false], ["Copy", () => void copyText(t.text).then(() => toast("Copied", "ok")), false]]
        : [
            [d === "postgres" ? (/\$\d/.test(t.text) ? "Explain (generic plan)" : "Explain") : "Explain sample", () => void this.explainTop(t), true],
            ["Open in console", () => this.toConsole(d === "mysql" && t.sample ? "The sample statement" : "The query", d === "mysql" && t.sample ? t.sample : t.text), false],
            [d === "mysql" ? "Copy digest" : "Copy", () => void copyText(t.text).then(() => toast("Copied", "ok")), false],
          ];
    const note =
      d === "postgres"
        ? "$1…$n stay placeholders — Run asks for values in the parameters popover. Explain never runs the statement."
        : d === "mysql"
          ? "Digests replace literals with ?; Explain uses the server’s query sample (MySQL 8.0.3+)."
          : (t.plans ?? 1) > 1
            ? "Several plans for one query can mean a plan regression. Plans come from Query Store / plan cache — never re-run."
            : "Plans come from Query Store / plan cache — never re-run.";
    out.push(
      h(
        "div",
        { class: "pf-detail" },
        h("pre", { class: "pf-sql mono" }, t.text),
        h("div", { class: "pf-stats" }, stats.map(([k, v, c]) => h("span", null, h("span", { class: "k" }, k), " ", h("span", { class: "mono " + (c ?? "") }, v)))),
        h("div", { class: "pf-acts" }, acts.map(([l, go, pri]) => h("button", { class: "btn sm" + (pri ? " primary" : ""), type: "button", onclick: go }, l)), h("span", { class: "pf-note" }, note)),
        this.planEl,
      ),
    );
    return out;
  }

  private renderIdx(): (HTMLElement | null)[] {
    const p = this.probe as Probe;
    const d = p.driver;
    const now = Math.floor(Date.now() / 1000);
    const age = p.since ? span(now - p.since) : "?";
    const out: (HTMLElement | null)[] = [this.banner("Usage is counted per server and since the last reset / restart. An index used by a monthly job or only on a replica looks unused here — check before dropping.", "w")];
    const drop = (sch: string, tbl: string, ix: string): void => this.toConsole(`DROP INDEX ${ix}`, Q.dropIndexSql(d, sch, tbl, ix));
    out.push(this.head("Unused indexes", { postgres: `idx_scan = 0 since stats reset (${age}) · pg_stat_user_indexes`, mysql: `no reads since server start (${age}) · performance_schema index I/O`, mssql: `no seeks / scans / lookups since restart (${age}) · sys.dm_db_index_usage_stats` }[d]));
    if (this.idx.unusedState === "setup") out.push(this.card({ tone: "w", title: "Index usage needs performance_schema", text: "Turn it on (see Top statements). Duplicate indexes below come from information_schema and work without it." }));
    else if (!this.idx.unused.length) out.push(h("div", { class: "pf-empty" }, "No unused indexes."));
    else {
      const cols: Col[] = [{ t: "Index", w: "minmax(0,1.1fr)" }, { t: "On", w: "minmax(0,1.2fr)" }, { t: "Size", right: true, w: "70px" }, { t: "Scans", right: true, w: "56px" }, { t: "Cost", right: true, w: "112px" }, { t: "", w: "76px" }];
      out.push(
        this.grid(
          cols,
          this.idx.unused.map((r) => {
            const [sch, tbl, ix] = [s(r[0]), s(r[1]), s(r[2])];
            const size = d === "mysql" ? null : num(r[3]);
            const writes = num(d === "mysql" ? r[4] : r[5]);
            const on = d === "postgres" ? s(r[6]).replace(/^.*? ON /, "") : `${sch}.${tbl}`;
            return { cells: [h("span", { class: "mono" }, ix), h("span", { class: "dim", title: on }, on), h("span", { class: "r mono t-w" }, size === null ? "—" : humanSize(size) ?? "—"), h("span", { class: "r mono t-r" }, "0"), h("span", { class: "r mono dim" }, writes === null ? "" : `${fmtN(writes)} writes`), this.btnCell("Drop…", () => drop(sch, tbl, ix))] };
          }),
        ),
      );
    }
    if (d !== "mssql") {
      out.push(this.head("Duplicate or covered", d === "postgres" ? "same columns, or a prefix of another index on the same table" : "same columns, or a left prefix of another index (information_schema)"));
      if (!this.idx.dup.length) out.push(h("div", { class: "pf-empty" }, "No duplicate or covered indexes."));
      else
        out.push(
          this.grid(
            [{ t: "Index", w: "minmax(0,1.1fr)" }, { t: "Why", w: "minmax(0,2.2fr)" }, { t: "Size", right: true, w: "76px" }, { t: "", w: "76px" }],
            this.idx.dup.map((r) => {
              const [sch, tbl, ix, by] = [s(r[0]), s(r[1]), s(r[2]), s(r[3])];
              const why = d === "postgres" ? `${s(r[5]) === "identical" ? "identical to" : "covered by"} ${by} — ${s(r[7]).replace(/^.*? USING /, "")}` : `(${s(r[4])}) — ${s(r[4]) === s(r[5]) ? "identical to" : "covered by"} ${by} (${s(r[5])})`;
              return { cells: [h("span", { class: "mono" }, ix), h("span", { class: "dim", title: why }, why), h("span", { class: "r mono t-w" }, d === "postgres" ? humanSize(num(r[4])) ?? "—" : "—"), this.btnCell("Drop…", () => drop(sch, tbl, ix))] };
            }),
          ),
        );
    }
    out.push(h("div", { class: "pf-note pad" }, "Primary keys, unique indexes and indexes behind constraints are never listed. Drop… only writes the SQL into a console."));
    return out;
  }

  private renderTables(): (HTMLElement | null)[] {
    const d = (this.probe as Probe).driver;
    const out: (HTMLElement | null)[] = [];
    const now = Math.floor(Date.now() / 1000);
    if (d === "postgres") {
      out.push(this.head("Dead rows & maintenance", "pg_stat_user_tables · bloat itself needs pgstattuple, which isn’t run automatically"));
      let worst: { t: string; days: number } | null = null;
      out.push(
        this.grid(
          [{ t: "Table", w: "minmax(0,1fr)" }, { t: "Live", right: true, w: "80px" }, { t: "Dead", right: true, w: "80px" }, { t: "Dead %", w: "110px" }, { t: "Size", right: true, w: "70px" }, { t: "Autovacuum", w: "104px" }, { t: "Autoanalyze", w: "104px" }, { t: "", w: "96px" }],
          this.tables.map((r) => {
            const live = num(r[2]) ?? 0;
            const dead = num(r[3]) ?? 0;
            const pct = (100 * dead) / Math.max(1, live + dead);
            const lastVac = Math.max(num(r[5]) ?? 0, num(r[6]) ?? 0) || null;
            const needs = this.tableNeedsWork(r);
            if (needs && lastVac !== null && now - lastVac > 86400 && (!worst || (now - lastVac) / 86400 > worst.days)) worst = { t: s(r[1]), days: Math.round((now - lastVac) / 86400) };
            return {
              cells: [
                h("span", { class: "mono", title: `${s(r[0])}.${s(r[1])}` }, s(r[1])),
                h("span", { class: "r mono" }, fmtN(live)),
                h("span", { class: "r mono" + (pct > 10 ? " t-r" : "") }, fmtN(dead)),
                this.bar(pct, pct > 10 ? "bad" : "mute"),
                h("span", { class: "r mono" }, humanSize(num(r[4])) ?? "—"),
                h("span", { class: needs ? "t-r" : "dim" }, ago(num(r[6]), now)),
                h("span", { class: "dim" }, ago(num(r[8]), now)),
                this.btnCell(needs ? "VACUUM…" : "", () => this.toConsole(`VACUUM ${s(r[1])}`, Q.vacuumSql(s(r[0]), s(r[1])))),
              ],
            };
          }),
        ),
      );
      const w = worst as { t: string; days: number } | null;
      if (w) {
        const holder = this.tx.find((t) => t.holdsVacuum);
        out.push(this.banner(`${w.t}: autovacuum hasn’t finished in ${w.days} day${w.days === 1 ? "" : "s"}.${holder ? ` A long transaction (pid ${holder.pid}, ${span(holder.seconds)}) holds back cleanup — see Transactions.` : ""}`, "w", "Transactions", () => ((this.sec = "tx"), this.render())));
      }
    } else if (d === "mysql") {
      out.push(this.head("Tables", "information_schema.TABLES · DATA_FREE is reclaimable space"));
      out.push(
        this.grid(
          [{ t: "Table", w: "minmax(0,1fr)" }, { t: "Rows (est.)", right: true, w: "90px" }, { t: "Data", right: true, w: "90px" }, { t: "Free", right: true, w: "90px" }, { t: "", w: "96px" }],
          this.tables.map((r) => {
            const needs = this.tableNeedsWork(r);
            return { cells: [h("span", { class: "mono", title: `${s(r[0])}.${s(r[1])}` }, s(r[1])), h("span", { class: "r mono" }, fmtN(num(r[2]))), h("span", { class: "r mono" }, humanSize(num(r[3])) ?? "—"), h("span", { class: "r mono" + (needs ? " t-w" : "") }, humanSize(num(r[5])) ?? "—"), this.btnCell(needs ? "OPTIMIZE…" : "", () => this.toConsole(`OPTIMIZE TABLE ${s(r[1])}`, Q.optimizeSql(s(r[0]), s(r[1]))))] };
          }),
        ),
      );
    } else {
      const check = h("button", { class: "btn sm", type: "button", onclick: () => void this.checkFragmentation() }, this.frag === null ? "Check fragmentation" : "Check again");
      out.push(this.head("Tables & fragmentation", "sys.dm_db_partition_stats · fragmentation via dm_db_index_physical_stats (LIMITED, on request)", check));
      out.push(
        this.grid(
          [{ t: "Table", w: "minmax(0,1fr)" }, { t: "Rows", right: true, w: "90px" }, { t: "Reserved", right: true, w: "90px" }, { t: "Fragmentation", right: true, w: "110px" }, { t: "", w: "110px" }],
          this.tables.map((r) => {
            const f = this.frag?.filter((x) => s(x[0]) === s(r[0]) && s(x[1]) === s(r[1])).reduce((a, x) => Math.max(a, num(x[3]) ?? 0), 0) ?? null;
            const needs = this.tableNeedsWork(r);
            return { cells: [h("span", { class: "mono" }, `${s(r[0])}.${s(r[1])}`), h("span", { class: "r mono" }, fmtN(num(r[2]))), h("span", { class: "r mono" }, humanSize(num(r[3])) ?? "—"), h("span", { class: "r mono" + (needs ? " t-w" : "") }, f === null ? "—" : `${Math.round(f)}%`), this.btnCell(needs ? "REORGANIZE…" : "", () => this.toConsole(`REORGANIZE ${s(r[1])}`, Q.reorganizeSql(s(r[0]), s(r[1]))))] };
          }),
        ),
      );
    }
    if (!this.tables.length) out.push(h("div", { class: "pf-empty" }, "No tables."));
    return out;
  }

  private async checkFragmentation(): Promise<void> {
    try {
      this.frag = await this.rows(Q.MSSQL_FRAGMENTATION);
      const warn = this.tables.filter((r) => this.tableNeedsWork(r)).length;
      this.set("tables", { count: String(warn), tone: warn ? "w" : "n" });
    } catch (e) {
      toast(errMsg(e), "error");
    }
    this.render();
  }

  private renderTx(): (HTMLElement | null)[] {
    const d = (this.probe as Probe).driver;
    const out: (HTMLElement | null)[] = [this.head("Long-running and idle-in-transaction", { postgres: "pg_stat_activity · open longer than 5 min", mysql: "information_schema.INNODB_TRX · open longer than 5 min", mssql: "sys.dm_tran_active_transactions · open longer than 5 min" }[d])];
    if (!this.tx.length) out.push(h("div", { class: "pf-empty" }, "Nothing open longer than 5 minutes."));
    else
      out.push(
        this.grid(
          [{ t: d === "mssql" ? "session" : d === "mysql" ? "thread" : "pid", w: "70px" }, { t: "Application", w: "130px" }, { t: "State", w: "140px" }, { t: "Open for", right: true, w: "100px" }, { t: "Impact", w: "130px" }, { t: "Last statement", w: "minmax(0,1fr)" }],
          this.tx.map((t) => ({
            cells: [
              h("span", { class: "mono t-w" }, t.pid),
              h("span", { title: t.app }, t.app),
              h("span", { class: t.state === "active" ? "t-g" : "t-w" }, t.state),
              h("span", { class: "r mono t-r" }, span(t.seconds)),
              this.tag(t.blocks ? `blocks ${t.blocks}` : t.holdsVacuum ? "holds back vacuum" : "", "r"),
              h("span", { class: "mono dim", title: t.query }, t.query),
            ],
          })),
        ),
      );
    out.push(this.banner("Cancel and kill live in Sessions & locks, with their confirmations — Insights only points there.", "i", "Open Sessions & locks", () => this.host.openSessions(this.connId)));
    return out;
  }

  private renderCache(): (HTMLElement | null)[] {
    const d = (this.probe as Probe).driver;
    const out: (HTMLElement | null)[] = [this.head("Cache & I/O", `ratios since ${d === "postgres" ? "stats reset" : "server start"} · a low ratio on a hot table means it doesn’t fit in memory`)];
    out.push(h("div", { class: "pf-tiles" }, this.cache.tiles.map(([l, v, sub, tone]) => h("div", { class: "pf-tile" }, h("div", { class: "k" }, l), h("div", { class: `v t-${tone}` }, v), h("div", { class: "sub" }, sub)))));
    if (d === "postgres" && this.cache.perTable.length) {
      out.push(this.head("Per table", "pg_statio_user_tables · heap blocks hit / read"));
      out.push(
        this.grid(
          [{ t: "Table", w: "minmax(0,1fr)" }, { t: "Heap hit", w: "140px" }, { t: "Read", right: true, w: "90px" }],
          this.cache.perTable.map((r) => {
            const hit = r[2] as number | null;
            return { cells: [h("span", { class: "mono" }, s(r[1])), hit === null ? h("span", { class: "dim" }, "—") : this.bar(hit, hit < 95 ? "warn" : "good"), h("span", { class: "r mono" }, humanSize(r[3] as number) ?? "—")] };
          }),
        ),
      );
    }
    return out;
  }

  private renderMine(): (HTMLElement | null)[] {
    const st = getSettings().performance;
    const out: (HTMLElement | null)[] = [this.head("My slow queries", `your runs above ${fmtMs(st.slowMs)} from this computer’s history · grouped by normalized text · ${Q.hasInsights(this.driver) ? "all engines" : `works for ${DRIVER_LABELS[this.driver]} too`}`)];
    if (this.mineError) out.push(h("div", { class: "pf-empty err" }, this.mineError));
    else if (!this.mine.length) out.push(h("div", { class: "pf-empty" }, "No slow runs yet."));
    else {
      const now = new Date();
      const when = (iso: string): string => {
        const dt = new Date(iso);
        return isNaN(dt.getTime()) ? "" : dt.toDateString() === now.toDateString() ? `today ${dt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}` : dt.toLocaleDateString([], { month: "short", day: "numeric" });
      };
      out.push(
        this.grid(
          [{ t: "Normalized query", w: "minmax(0,1fr)" }, { t: "Runs", right: true, w: "54px" }, { t: "Median", right: true, w: "74px" }, { t: "Worst", right: true, w: "74px" }, { t: "Last", w: "96px" }, { t: "Trend", w: "110px" }],
          this.mine.map((g) => ({
            go: () => this.host.openHistory(g.lastId),
            cells: [h("span", { class: "mono", title: g.sql }, displayFingerprint(g.fingerprint)), h("span", { class: "r mono" }, String(g.runs)), h("span", { class: "r mono t-w" }, fmtMs(g.medianMs)), h("span", { class: "r mono t-r" }, fmtMs(g.worstMs)), h("span", { class: "dim" }, when(g.lastAt)), this.tag(g.trend, g.tone)],
          })),
        ),
      );
    }
    out.push(h("div", { class: "pf-note pad" }, "Stored locally with query history (never sent anywhere). Click a row to compare its runs. Threshold and regression factor: Settings › Performance."));
    return out;
  }
}
