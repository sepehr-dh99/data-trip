// Settings › Code insight (v0.25, board AB): completion switches, alias style, where go to declaration goes, each
// inspection on / off with its severity, and the "SELECT * on a large table" threshold. Part of the (lazy) settings
// dialog chunk.
import { h } from "./dom";
import { getSettings, updateSettings } from "./settings";
import { INSPECTIONS, PROD_STAR_ROWS, STAR_ROWS, readInsight } from "./insightSettings";
import type { AliasStyle, GoTo, InsightSettings, Severity, StarRows } from "./insightSettings";
import { INSPECTION_NAMES, INSPECTION_NOTES } from "./insightCore";
import { rowsLabel } from "./perfSettings";

type Item = { el: HTMLElement; text: string };

export interface InsightSettingsHost {
  row(title: string, desc: string, control: HTMLElement, extra?: string): Item;
  toggle(label: string, get: () => boolean, set: (v: boolean) => void): HTMLElement;
  seg<T extends string | number>(label: string, opts: [T, string][], get: () => T, set: (v: T) => void): HTMLElement;
  onSync(f: () => void): void;
}

const I = (): InsightSettings => readInsight(getSettings().insight);
const set = (mut: (x: InsightSettings) => void): void =>
  updateSettings((s) => {
    const x = structuredClone(readInsight(s.insight));
    mut(x);
    s.insight = x;
  });

export function buildInsightSettings(host: InsightSettingsHost): Item[] {
  const head = (t: string, note = ""): Item => ({
    el: h("div", { class: "st-label pf-st-head" }, t, note ? h("span", { class: "ins-st-note" }, " · " + note) : null),
    text: (t + " " + note).toLowerCase(),
  });
  const sw = (k: "fkJoins" | "details" | "qualify", title: string, desc: string, extra: string): Item =>
    host.row(title, desc, host.toggle(title, () => I()[k], (v) => set((x) => (x[k] = v))), extra);
  const items: Item[] = [
    head("Completion"),
    sw("fkJoins", "Suggest JOINs from foreign keys", "Related tables first, with alias and ON condition", "join fk foreign key on"),
    sw("details", "Show column types and keys", "Type, PK / FK and nullability in the list; details beside it", "column type primary key nullable"),
    sw("qualify", "Qualify ambiguous columns", "A name found in several joined tables is inserted as alias.column", "ambiguous qualify alias"),
    host.row(
      "Table aliases",
      "Never reuses an alias already in the statement",
      host.seg<AliasStyle>("Table aliases", [["init", "Initials · pe"], ["first", "First letters · p"], ["none", "None"]], () => I().alias, (v) => set((x) => (x.alias = v))),
      "alias initials",
    ),
    host.row(
      "Go to declaration",
      "⌘/Ctrl-click or F12 on a table, column or alias",
      host.seg<GoTo>("Go to declaration", [["explorer", "Explorer"], ["ddl", "DDL"]], () => I().goTo, (v) => set((x) => (x.goTo = v))),
      "go to declaration definition cmd click f12 explorer ddl navigate",
    ),
    head("Inspections", "run locally on the loaded schema · nothing is sent to the server"),
  ];
  for (const id of INSPECTIONS) {
    const name = INSPECTION_NAMES[id];
    const sev = host.seg<Severity>(
      `Severity of ${name}`,
      [["error", "Error"], ["warn", "Warning"], ["weak", "Hint"]],
      () => I().inspections[id].severity,
      (v) => set((x) => (x.inspections[id].severity = v)),
    );
    const it = host.row(name, INSPECTION_NOTES[id], h("div", { class: "ins-st-ctl" }, sev, host.toggle(name, () => I().inspections[id].on, (v) => set((x) => (x.inspections[id].on = v)))), "inspection problem lint " + id);
    host.onSync(() => it.el.classList.toggle("st-dim", !I().inspections[id].on));
    items.push(it);
  }
  items.push(
    host.row(
      "“SELECT * on a large table” starts at",
      `Planner row estimate from the catalog (no query is run). Production data sources: from ${rowsLabel(PROD_STAR_ROWS)} rows.`,
      host.seg<number>("Large table threshold", STAR_ROWS.map((n) => [n, rowsLabel(n) + " rows"] as [number, string]), () => I().starRows, (v) => set((x) => (x.starRows = v as StarRows))),
      "select star threshold rows large table",
    ),
  );
  return items;
}
