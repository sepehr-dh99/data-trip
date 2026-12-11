// Schema compare (board AA): the pure parts of the comparison view — the side-by-side line diff of two canonical
// DDL texts (LCS on lines, adjacent left-only / right-only runs paired into "changed" rows with the changed middle
// of the line highlighted), the object tree's grouping / filtering, the tick rules of the migration list (ticking a
// change ticks what it needs; unticking one unticks what needs it) and the comparison profiles' storage format.
// No DOM, no SQL. Tests: scripts/test-compare.mjs.
import type { DiffObject, DiffStatus, MigrationChange } from "./compareTypes";

export interface Seg {
  t: string;
  /** the changed part of a "~" row */
  hl: boolean;
}

export interface DiffRow {
  /** 1-based line numbers; 0 when the side has no line */
  ln: number;
  rn: number;
  l: Seg[];
  r: Seg[];
  /** "=" same, "~" changed, "l" only left (source), "r" only right (target) */
  kind: "=" | "~" | "l" | "r";
}

/** Largest texts diffed line by line (beyond it: the whole texts side by side as changed). */
const MAX_CELLS = 4_000_000;

/** Common prefix / suffix of two lines: the middle is highlighted. */
export function inline(a: string, b: string): [Seg[], Seg[]] {
  let p = 0;
  while (p < a.length && p < b.length && a[p] === b[p]) p++;
  let s = 0;
  while (s < a.length - p && s < b.length - p && a[a.length - 1 - s] === b[b.length - 1 - s]) s++;
  const cut = (t: string): Seg[] =>
    [
      { t: t.slice(0, p), hl: false },
      { t: t.slice(p, t.length - s), hl: true },
      { t: t.slice(t.length - s), hl: false },
    ].filter((x) => x.t.length > 0);
  return [cut(a), cut(b)];
}

/** Side-by-side rows of two line lists (left = source, right = target). */
export function lineDiff(a: string[], b: string[]): DiffRow[] {
  const n = a.length;
  const m = b.length;
  const ops: [string, number, number][] = [];
  if (n * m > MAX_CELLS) {
    for (let i = 0; i < n; i++) ops.push(["+l", i, -1]);
    for (let j = 0; j < m; j++) ops.push(["+r", -1, j]);
  } else {
    const dp: Int32Array[] = [];
    for (let i = 0; i <= n; i++) dp.push(new Int32Array(m + 1));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    let i = 0;
    let j = 0;
    while (i < n || j < m) {
      if (i < n && j < m && a[i] === b[j]) {
        ops.push(["=", i, j]);
        i++;
        j++;
      } else if (j < m && (i >= n || dp[i][j + 1] >= dp[i + 1][j])) {
        ops.push(["+r", -1, j]);
        j++;
      } else {
        ops.push(["+l", i, -1]);
        i++;
      }
    }
  }
  const rows: DiffRow[] = [];
  let k = 0;
  while (k < ops.length) {
    const [op, li, ri] = ops[k];
    if (op === "=") {
      rows.push({ ln: li + 1, rn: ri + 1, l: [{ t: a[li], hl: false }], r: [{ t: b[ri], hl: false }], kind: "=" });
      k++;
      continue;
    }
    const L: number[] = [];
    const R: number[] = [];
    while (k < ops.length && ops[k][0] !== "=") {
      if (ops[k][0] === "+l") L.push(ops[k][1]);
      else R.push(ops[k][2]);
      k++;
    }
    for (let x = 0; x < Math.max(L.length, R.length); x++) {
      const hasL = x < L.length;
      const hasR = x < R.length;
      if (hasL && hasR) {
        const [l, r] = inline(a[L[x]], b[R[x]]);
        rows.push({ ln: L[x] + 1, rn: R[x] + 1, l, r, kind: "~" });
      } else if (hasL) rows.push({ ln: L[x] + 1, rn: 0, l: [{ t: a[L[x]], hl: false }], r: [], kind: "l" });
      else rows.push({ ln: 0, rn: R[x] + 1, l: [], r: [{ t: b[R[x]], hl: false }], kind: "r" });
    }
  }
  return rows;
}

// ---------------------------------------------------------------- tree

export type Filter = "all" | "source" | "target" | "different";

export const KIND_GROUPS: [string, string][] = [
  ["table", "Tables"],
  ["view", "Views"],
  ["materialized view", "Materialized views"],
  ["function", "Functions"],
  ["procedure", "Procedures"],
  ["sequence", "Sequences"],
  ["trigger", "Triggers"],
];

export function counts(objs: DiffObject[]): Record<Filter | "equal", number> {
  const c = { all: 0, source: 0, target: 0, different: 0, equal: 0 };
  for (const o of objs) {
    if (o.status === "equal") c.equal++;
    else {
      c.all++;
      c[o.status]++;
    }
  }
  return c;
}

export interface TreeGroup {
  kind: string;
  label: string;
  objects: DiffObject[];
  equal: number;
}

/** Objects grouped by kind, filtered by status and text; equal ones only with `showEqual` (and "All"). */
export function tree(objs: DiffObject[], filter: Filter, query: string, showEqual: boolean): TreeGroup[] {
  const q = query.trim().toLowerCase();
  const out: TreeGroup[] = [];
  for (const [kind, label] of KIND_GROUPS) {
    const mine = objs.filter((o) => o.kind === kind && (!q || o.name.toLowerCase().includes(q) || (o.table ?? "").toLowerCase().includes(q)));
    const diff = mine.filter((o) => o.status !== "equal" && (filter === "all" || o.status === filter));
    const eq = showEqual && filter === "all" ? mine.filter((o) => o.status === "equal") : [];
    if (diff.length || eq.length) out.push({ kind, label, objects: [...diff, ...eq], equal: eq.length });
  }
  return out;
}

export function statusText(s: DiffStatus, srcName: string, tgtName: string): string {
  if (s === "source") return `only in ${srcName}`;
  if (s === "target") return `only in ${tgtName}`;
  return s === "different" ? "different" : "equal";
}

// ---------------------------------------------------------------- ticks

/** Ticks a change (and what it needs) or unticks it (and what needs it). Unsupported changes never tick. */
export function setTick(changes: MigrationChange[], ticked: Set<string>, id: string, on: boolean): Set<string> {
  const out = new Set(ticked);
  const byId = new Map(changes.map((c) => [c.id, c]));
  const stack = [id];
  while (stack.length) {
    const cur = stack.pop() as string;
    const c = byId.get(cur);
    if (!c || c.unsupported) continue;
    if (on) {
      if (out.has(cur)) continue;
      out.add(cur);
      stack.push(...c.requires);
    } else {
      if (!out.has(cur) && cur !== id) continue;
      out.delete(cur);
      for (const x of changes) if (x.requires.includes(cur) && out.has(x.id)) stack.push(x.id);
    }
  }
  return out;
}

/** "Ticked together with …" for a change that needs others. */
export function requiresText(changes: MigrationChange[], c: MigrationChange): string {
  const labels = c.requires.map((r) => changes.find((x) => x.id === r)?.label).filter((x): x is string => !!x);
  return labels.length ? `Ticked together with: ${labels.join(" · ")}` : "";
}

// ---------------------------------------------------------------- profiles

export interface CompareSide {
  connId: string;
  database: string | null;
  schema: string;
}

export interface CompareProfile {
  id: string;
  name: string;
  source: CompareSide;
  target: CompareSide;
  /** Kept compare / ignore options (null: the defaults at run time). */
  options: Record<string, boolean> | null;
  palette: boolean;
  /** Last run: when and how many differences. */
  lastAt: number | null;
  lastCount: number | null;
}

export const PROFILES_KEY = "dt.compare.profiles";

/** Profiles from their stored JSON (anything malformed dropped). */
export function parseProfiles(raw: string | null): CompareProfile[] {
  if (!raw) return [];
  try {
    const v = JSON.parse(raw) as unknown;
    if (!Array.isArray(v)) return [];
    const side = (s: unknown): s is CompareSide => !!s && typeof (s as CompareSide).connId === "string" && typeof (s as CompareSide).schema === "string";
    return v.filter((p): p is CompareProfile => !!p && typeof p.id === "string" && typeof p.name === "string" && side(p.source) && side(p.target));
  } catch {
    return [];
  }
}

/** "Last run 14:32 · 12 differences" / "Dec 2 · schemas match". */
export function lastRunText(p: CompareProfile, now: number): string {
  if (p.lastAt === null || p.lastCount === null) return "Not run yet";
  const d = new Date(p.lastAt);
  const today = new Date(now).toDateString() === d.toDateString();
  const when = today ? `Last run ${d.toTimeString().slice(0, 5)}` : d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  return `${when} · ${p.lastCount === 0 ? "schemas match" : `${p.lastCount} difference${p.lastCount === 1 ? "" : "s"}`}`;
}
