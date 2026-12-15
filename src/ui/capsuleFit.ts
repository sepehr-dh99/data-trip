// The console capsule (tabs · breadcrumb · run controls · history) stays on ONE line at every width (board AG).
// This file is the pure part: ellipsis helpers (middle for data source / database names, end for other labels), a text
// width cache, and `planCapsule` — given the measured natural widths of the parts and the width that is available, it
// returns what gives way, in a fixed order, until the line fits. No DOM, no I/O: capsuleLayout.ts measures and applies.

/** A label is never wider than this many px (it was 170 px). Longer names are cut in the middle. */
export const LABEL_CAP = 200;
/** Width of an icon-only button in the capsule. */
export const ICON_W = 32;
/** Rounding noise of the width arithmetic (px). */
const EPS = 0.01;

export type Measure = (text: string) => number;

const ELLIPSIS = "…";

/**
 * Keeps both ends of `text` and puts "…" between them so it fits `maxPx` (a data source called
 * "asia32-payments-cluster-eu-west-1" next to "…-eu-west-2" stay distinguishable). The head gets the larger
 * half. Returns `text` itself when it fits; "…" when nothing else does.
 */
export function middleEllipsis(text: string, maxPx: number, measure: Measure): string {
  if (text === "" || measure(text) <= maxPx) return text;
  const chars = Array.from(text);
  const make = (keep: number): string => {
    const head = Math.ceil(keep * 0.55);
    const tail = keep - head;
    return chars.slice(0, head).join("") + ELLIPSIS + (tail > 0 ? chars.slice(chars.length - tail).join("") : "");
  };
  // Largest `keep` (characters of the original that stay) whose result fits: the width grows with `keep`.
  let lo = 0;
  let hi = chars.length - 1;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (measure(make(mid)) <= maxPx) lo = mid;
    else hi = mid - 1;
  }
  return make(lo);
}

/** The start of `text` and "…" at the end (tab titles, schema names, free text: the start carries the meaning). */
export function endEllipsis(text: string, maxPx: number, measure: Measure): string {
  if (text === "" || measure(text) <= maxPx) return text;
  const chars = Array.from(text);
  let lo = 0;
  let hi = chars.length - 1;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (measure(chars.slice(0, mid).join("") + ELLIPSIS) <= maxPx) lo = mid;
    else hi = mid - 1;
  }
  return chars.slice(0, lo).join("") + ELLIPSIS;
}

/** Splits a middle-ellipsised label into [head, tail] around its "…" (so the dots can be drawn dimmer); null when whole. */
export function splitMiddle(shown: string, full: string): [string, string] | null {
  if (shown === full) return null;
  const i = shown.indexOf(ELLIPSIS);
  if (i < 0) return null;
  return [shown.slice(0, i), shown.slice(i + 1)];
}

/**
 * A text-width function with a bounded memory: the same label is measured again on every window resize, so each
 * width is remembered (the cache is dropped when it grows past `limit` entries, never partly).
 */
export function cachedMeasure(raw: Measure, limit = 1500): Measure {
  let cache = new Map<string, number>();
  return (text) => {
    const hit = cache.get(text);
    if (hit !== undefined) return hit;
    if (cache.size >= limit) cache = new Map();
    const w = raw(text);
    cache.set(text, w);
    return w;
  };
}

// ---------------------------------------------------------------------------------------------------- the plan

export type CrumbId = "source" | "db" | "schema" | "obj";

export interface CrumbSpec {
  id: CrumbId;
  /** Width of the separator ("›") before it, gaps included; 0 for the first crumb. It goes away in the one-pill breadcrumb. */
  lead: number;
  /** Width of everything else but the label text: icon / badge, caret, padding, gap. */
  chrome: number;
  /** Natural width of the label text. */
  text: number;
  /** "source" crumb: width when only its badge is left (the one-pill breadcrumb). */
  badgeOnly?: number;
}

/** A control of the capsule: widths include the gap that precedes it. 0 = not there. */
export interface CtlSpec {
  w: number;
  /** Width when it is an icon only (File ▾, Go to…, Explain, Ask AI). */
  icon: number;
}

export interface CapsuleModel {
  /** Width of the capsule (all of it, padding included) that is available. */
  avail: number;
  /** Width of the capsule with everything natural (every part at its full width). */
  natural: number;
  tab: {
    /** Active tab: whole width, the width of its title text and of its data source badge (0 = none). */
    active: number;
    title: number;
    badge: number;
    /** All other tabs together (gaps included) and the "+N more" button (0 = no other tab). */
    others: number;
    more: number;
  };
  /** The placement switch in the tab strip (0 = none). */
  place: number;
  crumbs: CrumbSpec[];
  /** Controls by id: file, goto, ai, expl, all, fed, tx, res (Results switch). */
  ctl: Partial<Record<"file" | "goto" | "ai" | "expl" | "all" | "fed" | "tx" | "res", CtlSpec>>;
  /** Ask AI: width of the ⌘I hint. Results switch: width of its "Results" label, and what "Under" saves. */
  aiKbd: number;
  resLabel: number;
  resShort: number;
  /** The ⋯ overflow button (width + gap). */
  ovf: number;
  /** The separators between tabs, breadcrumb and controls (width + gap, all together). */
  seps: number;
}

export type FoldId = "res" | "fed" | "tx" | "expl" | "all";

export interface CapsuleState {
  /** Hide the placement switch, the "Results" label, the ⌘I hint; "Under statements" → "Under". */
  noPlace: boolean;
  noResLabel: boolean;
  shortRes: boolean;
  noKbd: boolean;
  icon: { file: boolean; goto: boolean; expl: boolean; ai: boolean };
  /** Tabs other than the active one go behind "+N more", then into ⋯ › All tabs. */
  tabsMin: boolean;
  tabsFold: boolean;
  fold: Record<FoldId, boolean>;
  /** Largest label width per crumb. */
  label: Record<CrumbId, number>;
  /** Largest width of the active tab's title / data source badge (0 = badge hidden). */
  tabTitle: number;
  tabBadge: number;
  crumb: "full" | "noschema" | "single";
  /** The very last resort: the separators go and names / the tab title shrink a little more. */
  tight: boolean;
}

export interface CapsulePlan {
  state: CapsuleState;
  /** Names of the steps that were applied, in order. */
  applied: string[];
  /** Estimated width of the capsule in this state. */
  width: number;
  fits: boolean;
  /** Room left for the tab strip (tabs + "+N more"): the tabs that fit are shown, the rest go behind "+N more". */
  tabBudget: number;
  /** Controls that are folded into ⋯ (ids), and whether ⋯ is shown at all. */
  folded: FoldId[];
  overflow: boolean;
}

export function initialState(): CapsuleState {
  return {
    noPlace: false,
    noResLabel: false,
    shortRes: false,
    noKbd: false,
    icon: { file: false, goto: false, expl: false, ai: false },
    tabsMin: false,
    tabsFold: false,
    fold: { res: false, fed: false, tx: false, expl: false, all: false },
    label: { source: LABEL_CAP, db: LABEL_CAP, schema: LABEL_CAP, obj: LABEL_CAP },
    tabTitle: Infinity,
    tabBadge: Infinity,
    crumb: "full",
    tight: false,
  };
}

function cloneState(s: CapsuleState): CapsuleState {
  return { ...s, icon: { ...s.icon }, fold: { ...s.fold }, label: { ...s.label } };
}

/** Width of one crumb in a state (0 = not shown). */
function crumbWidth(c: CrumbSpec, s: CapsuleState): number {
  if (s.crumb !== "full" && c.id === "schema") return 0;
  const text = Math.min(c.text, s.label[c.id], LABEL_CAP);
  if (s.crumb === "single") return c.id === "source" ? (c.badgeOnly ?? c.chrome + text) : c.chrome + text;
  return c.lead + c.chrome + text;
}

function activeTabWidth(m: CapsuleModel, s: CapsuleState): number {
  const title = Math.min(m.tab.title, s.tabTitle);
  const badge = Math.min(m.tab.badge, s.tabBadge);
  return m.tab.active - (m.tab.title - title) - (m.tab.badge - badge);
}

/** What the tab strip takes in a state (the tabs that are certain to be shown, plus "+N more" when others are hidden). */
function tabBlock(m: CapsuleModel, s: CapsuleState): number {
  const active = activeTabWidth(m, s);
  if (s.tabsFold || m.tab.others === 0) return active;
  if (s.tabsMin) return active + m.tab.more;
  return active + m.tab.others;
}

function ctlWidth(m: CapsuleModel, s: CapsuleState, id: keyof CapsuleModel["ctl"]): number {
  const c = m.ctl[id];
  if (!c || c.w <= 0) return 0;
  if (id in s.fold && s.fold[id as FoldId]) return 0;
  if (id === "goto" && s.crumb === "single") return 0;
  if (id in s.icon && s.icon[id as keyof CapsuleState["icon"]]) return c.icon;
  let w = c.w;
  if (id === "ai" && s.noKbd) w -= m.aiKbd;
  if (id === "res") {
    if (s.noResLabel) w -= m.resLabel;
    if (s.shortRes) w -= m.resShort;
  }
  return w;
}

function hasFolded(m: CapsuleModel, s: CapsuleState): boolean {
  for (const id of ["res", "fed", "tx", "expl", "all"] as FoldId[]) if (s.fold[id] && (m.ctl[id]?.w ?? 0) > 0) return true;
  return s.tabsFold && m.tab.others > 0;
}

/** Estimated width of the capsule in a state: the natural width minus what each part gave up. */
export function capsuleWidth(m: CapsuleModel, s: CapsuleState): number {
  let w = m.natural;
  if (s.noPlace) w -= m.place;
  if (s.tight) w -= m.seps;
  w -= m.tab.active + m.tab.others - tabBlock(m, s);
  for (const c of m.crumbs) w -= crumbWidth(c, initialState()) - crumbWidth(c, s);
  for (const id of Object.keys(m.ctl) as (keyof CapsuleModel["ctl"])[]) w -= ctlWidth(m, initialState(), id) - ctlWidth(m, s, id);
  if (hasFolded(m, s)) w += m.ovf;
  return w;
}

/** Narrows the widest of `widths` first (never below `min`) until `excess` px are saved; returns the new widths. */
export function shrinkWidest(widths: number[], min: number, excess: number): number[] {
  const out = widths.slice();
  let left = excess;
  while (left > 0.01) {
    const top = Math.max(...out);
    if (!(top > min)) break;
    // the widest ones come down together, to the next widest value (or as far as `left` allows)
    const next = Math.max(min, ...out.filter((w) => w < top));
    const members = out.filter((w) => w === top).length;
    const take = Math.min(top - next, left / members);
    for (let i = 0; i < out.length; i++) if (out[i] === top) out[i] = top - take;
    left -= take * members;
    if (take < 0.001) break;
  }
  return out;
}

interface Step {
  name: string;
  run: (m: CapsuleModel, s: CapsuleState) => void;
}

/** Names/labels first, controls fold into ⋯ (Results switch first), the breadcrumb collapses last. */
function steps(): Step[] {
  const shrinkNames = (min: number, tabTitle: number, tabBadge: number): Step["run"] => (m, s) => {
    const over = capsuleWidth(m, s) - m.avail;
    if (over > 0.01) {
      const ids = m.crumbs.filter((c) => crumbWidth(c, s) > 0).map((c) => c.id);
      const cur = ids.map((id) => Math.min(m.crumbs.find((c) => c.id === id)!.text, s.label[id], LABEL_CAP));
      const next = shrinkWidest(cur, min, over);
      ids.forEach((id, i) => (s.label[id] = next[i]));
    }
    const over2 = capsuleWidth(m, s) - m.avail;
    if (over2 > 0.01) {
      const title = Math.min(m.tab.title, s.tabTitle);
      s.tabTitle = Math.max(tabTitle, title - over2);
      const over3 = capsuleWidth(m, s) - m.avail;
      if (over3 > 0.01) {
        const badge = Math.min(m.tab.badge, s.tabBadge);
        s.tabBadge = Math.max(tabBadge, badge - over3);
        // a badge squeezed below a few letters says nothing: it goes
        if (tabBadge === 0 && s.tabBadge < 30) s.tabBadge = 0;
      }
    }
  };
  return [
    {
      name: "labels",
      run: (_m, s) => {
        s.noResLabel = true;
        s.shortRes = true;
        s.noPlace = true;
      },
    },
    {
      name: "icons",
      run: (_m, s) => {
        s.icon.file = true;
        s.icon.goto = true;
        s.noKbd = true;
      },
    },
    { name: "tabs", run: (_m, s) => void (s.tabsMin = true) },
    { name: "explain-icon", run: (_m, s) => void (s.icon.expl = true) },
    { name: "fold-results", run: (_m, s) => void (s.fold.res = true) },
    {
      name: "fold-sources-tx",
      run: (_m, s) => {
        s.fold.fed = true;
        s.fold.tx = true;
      },
    },
    { name: "names", run: shrinkNames(84, 100, 70) },
    {
      name: "fold-explain-all",
      run: (_m, s) => {
        s.fold.expl = true;
        s.fold.all = true;
      },
    },
    { name: "ai-icon", run: (_m, s) => void (s.icon.ai = true) },
    {
      name: "fold-tabs",
      run: (_m, s) => {
        s.tabsFold = true;
        s.tabsMin = true;
      },
    },
    { name: "no-schema", run: (_m, s) => void (s.crumb = "noschema") },
    { name: "names-small", run: shrinkNames(48, 64, 0) },
    {
      name: "one-pill",
      run: (_m, s) => {
        s.crumb = "single";
        for (const id of ["db", "obj"] as CrumbId[]) s.label[id] = Math.max(70, Math.min(s.label[id], 120));
      },
    },
    {
      name: "tight",
      run: (m, s) => {
        s.tight = true;
        shrinkNames(40, 48, 0)(m, s);
      },
    },
  ];
}

export const STEP_NAMES: string[] = steps().map((s) => s.name);

/**
 * Decides what gives way for the capsule to fit `m.avail`. A step that would gain nothing is skipped; the plan stops
 * at the first state that fits (`fits` is false only when even the last step does not help).
 */
export function planCapsule(m: CapsuleModel): CapsulePlan {
  let s = initialState();
  const applied: string[] = [];
  let width = capsuleWidth(m, s);
  for (const step of steps()) {
    if (width <= m.avail + EPS) break;
    const next = cloneState(s);
    step.run(m, next);
    const w = capsuleWidth(m, next);
    if (w >= width - 0.5) continue;
    s = next;
    width = w;
    applied.push(step.name);
  }
  const folded = (["res", "fed", "tx", "expl", "all"] as FoldId[]).filter((id) => s.fold[id] && (m.ctl[id]?.w ?? 0) > 0);
  const overflow = hasFolded(m, s);
  return { state: s, applied, width, fits: width <= m.avail + EPS, tabBudget: Math.max(0, m.avail - (width - tabBlock(m, s))), folded, overflow };
}
