// ERD diagram (v0.24, board Z): what is on the diagram as Mermaid, DBML or PlantUML text. Positions are
// dropped; keys, nullability and cardinality are kept (unique FK → one-to-one, nullable FK → optional parent).
// Each format's identifier rules are respected: Mermaid entity / attribute names and types are reduced to the
// characters it accepts (types can't contain commas: numeric(12,2) → numeric), tables outside the default
// schema are prefixed (billing_invoices); DBML quotes names that need it and writes the ON DELETE / ON UPDATE
// rules as ref settings; PlantUML puts each schema in a package. No DOM; golden tests: scripts/test-erd.mjs.
import type { ErdColumn, ErdFk, ErdModel, ErdTable } from "./erdModel";
import { shortType } from "./erdModel";

export type TextFormat = "mermaid" | "dbml" | "plantuml";

export interface ExportOpts {
  /** "keys": only PK / FK / UQ columns; "all" / "names": every column. */
  cols: "all" | "keys" | "names";
  /** Write column types (else a placeholder). */
  types: boolean;
  /** Tables in this schema (or all, when only one schema is exported) aren't prefixed in Mermaid. */
  defaultSchema: string | null;
}

export const TEXT_EXT: Record<TextFormat, string> = { mermaid: "mmd", dbml: "dbml", plantuml: "puml" };

function columnsOf(t: ErdTable, o: ExportOpts): ErdColumn[] {
  return o.cols === "keys" ? t.cols.filter((c) => c.pk || c.fk || c.uq) : t.cols;
}

/** Unique names: a clash gets _2, _3… */
function namer(clean: (s: string) => string): (key: string, raw: string) => string {
  const used = new Map<string, string>();
  const taken = new Set<string>();
  return (key, raw) => {
    const have = used.get(key);
    if (have !== undefined) return have;
    const base = clean(raw);
    let n = base;
    for (let i = 2; taken.has(n); i++) n = `${base}_${i}`;
    taken.add(n);
    used.set(key, n);
    return n;
  };
}

const asciiIdent = (s: string): string => {
  const t = s.replace(/[^A-Za-z0-9_]/g, "_");
  return /^[A-Za-z_]/.test(t) ? t : "_" + t;
};

interface Parts {
  tables: ErdTable[];
  fks: ErdFk[];
  schemas: string[];
}

function parts(m: ErdModel, keys: string[], fks: ErdFk[]): Parts {
  const tables = keys.map((k) => m.tables.get(k)).filter((t): t is ErdTable => !!t);
  const set = new Set(tables.map((t) => t.key));
  const schemas = [...new Set(tables.map((t) => t.schema))];
  return { tables, fks: fks.filter((f) => set.has(f.from) && set.has(f.to)), schemas };
}

const fullType = (m: ErdModel, c: ErdColumn): string => shortType(m.driver, c.type, Infinity);

// ------------------------------------------------------------------ Mermaid

/** A Mermaid attribute type: letters, digits, _ - ( ) [ ]; no commas (precision lists are dropped). */
export function mermaidType(t: string): string {
  let x = t.replace(/\([^)]*,[^)]*\)/g, "").trim().replace(/\s+/g, "_").replace(/[^A-Za-z0-9_()[\]-]/g, "");
  if (!/^[A-Za-z]/.test(x)) x = "t" + x;
  return x;
}

const mermaidAttr = (s: string): string => {
  const t = s.replace(/[^A-Za-z0-9_-]/g, "_");
  return /^[A-Za-z_]/.test(t) ? t : "_" + t;
};

const mermaidText = (s: string): string => s.replace(/"/g, "'").replace(/[\r\n]+/g, " ");

export function toMermaid(m: ErdModel, keys: string[], fks: ErdFk[], o: ExportOpts): string {
  const p = parts(m, keys, fks);
  const plain = (t: ErdTable): boolean => p.schemas.length <= 1 || t.schema === o.defaultSchema;
  const name = namer(asciiIdent);
  const nm = (t: ErdTable): string => name(t.key, plain(t) ? t.name : `${t.schema}_${t.name}`);
  const out = ["erDiagram"];
  for (const t of p.tables) {
    const cols = columnsOf(t, o);
    if (!cols.length) {
      out.push(`    ${nm(t)}`);
      continue;
    }
    out.push(`    ${nm(t)} {`);
    const attr = namer(mermaidAttr);
    for (const c of cols) {
      const k = [c.pk ? "PK" : "", c.fk ? "FK" : "", c.uq ? "UK" : ""].filter(Boolean).join(", ");
      const a = attr(c.name, c.name);
      const notes = [a !== c.name ? mermaidText(c.name) : "", c.nullable ? "nullable" : ""].filter(Boolean).join(", ");
      out.push(`        ${o.types ? mermaidType(fullType(m, c)) : "col"} ${a}${k ? " " + k : ""}${notes ? ` "${notes}"` : ""}`);
    }
    out.push("    }");
  }
  for (const f of p.fks) {
    const child = m.tables.get(f.from)!;
    const parent = m.tables.get(f.to)!;
    out.push(`    ${nm(parent)} ${f.nullable ? "|o" : "||"}--${f.unique ? "o|" : "o{"} ${nm(child)} : "${mermaidText(f.name)}"`);
  }
  return out.join("\n") + "\n";
}

// ------------------------------------------------------------------ DBML

const dbmlName = (s: string): string => (/^[A-Za-z_][A-Za-z0-9_]*$/.test(s) ? s : `"${s.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`);

/** A DBML column type: kept when it is a plain name with an optional (args) / [], else quoted. */
export function dbmlType(t: string): string {
  return /^[A-Za-z_][A-Za-z0-9_]*(\([0-9, ]*\))?(\[\])*$/.test(t) ? t : `"${t.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

const dbmlRule = (r: string): string => r.toLowerCase();

export function toDbml(m: ErdModel, keys: string[], fks: ErdFk[], o: ExportOpts): string {
  const p = parts(m, keys, fks);
  const tname = (t: ErdTable): string => `${dbmlName(t.schema)}.${dbmlName(t.name)}`;
  const out: string[] = [];
  for (const t of p.tables) {
    out.push(`Table ${tname(t)} {`);
    for (const c of columnsOf(t, o)) {
      const s: string[] = [];
      if (c.pk && t.pk.length === 1) s.push("pk");
      if (!c.nullable && !(c.pk && t.pk.length === 1)) s.push("not null");
      if (c.uq) s.push("unique");
      out.push(`  ${dbmlName(c.name)} ${o.types ? dbmlType(fullType(m, c)) : "col"}${s.length ? ` [${s.join(", ")}]` : ""}`);
    }
    if (t.pk.length > 1) {
      out.push("  indexes {");
      out.push(`    (${t.pk.map(dbmlName).join(", ")}) [pk]`);
      out.push("  }");
    }
    out.push("}");
  }
  const ref = (t: ErdTable, cols: string[]): string => `${tname(t)}.${cols.length > 1 ? `(${cols.map(dbmlName).join(", ")})` : dbmlName(cols[0])}`;
  const rname = namer(asciiIdent);
  for (const f of p.fks) {
    const set: string[] = [];
    if (f.onDelete !== "NO ACTION") set.push(`delete: ${dbmlRule(f.onDelete)}`);
    if (f.onUpdate !== "NO ACTION") set.push(`update: ${dbmlRule(f.onUpdate)}`);
    out.push(`Ref ${rname(f.id, f.name)}: ${ref(m.tables.get(f.from)!, f.cols)} ${f.unique ? "-" : ">"} ${ref(m.tables.get(f.to)!, f.refCols)}${set.length ? ` [${set.join(", ")}]` : ""}`);
  }
  return out.join("\n") + "\n";
}

// ------------------------------------------------------------------ PlantUML

const pumlText = (s: string): string => s.replace(/"/g, "'").replace(/[\r\n]+/g, " ");

export function toPlantUml(m: ErdModel, keys: string[], fks: ErdFk[], o: ExportOpts): string {
  const p = parts(m, keys, fks);
  const alias = namer(asciiIdent);
  const al = (t: ErdTable): string => alias(t.key, `${t.schema}_${t.name}`);
  const out = ["@startuml", "hide circle", "skinparam linetype ortho", ""];
  for (const s of p.schemas) {
    out.push(`package ${/^[A-Za-z_][A-Za-z0-9_]*$/.test(s) ? s : `"${pumlText(s)}"`} {`);
    for (const t of p.tables.filter((x) => x.schema === s)) {
      out.push(`  entity "${pumlText(t.name)}" as ${al(t)} {`);
      const cols = columnsOf(t, o);
      const key = cols.filter((c) => c.pk);
      const rest = cols.filter((c) => !c.pk);
      const line = (c: ErdColumn): string =>
        `    ${c.nullable ? "" : "* "}${pumlText(c.name)}${o.types ? " : " + pumlText(fullType(m, c)) : ""}${c.pk ? " <<PK>>" : ""}${c.fk ? " <<FK>>" : ""}`;
      key.forEach((c) => out.push(line(c)));
      if (rest.length) {
        out.push("    --");
        rest.forEach((c) => out.push(line(c)));
      }
      out.push("  }");
    }
    out.push("}");
  }
  out.push("");
  for (const f of p.fks) {
    out.push(`${al(m.tables.get(f.to)!)} ${f.nullable ? "|o" : "||"}--${f.unique ? "o|" : "o{"} ${al(m.tables.get(f.from)!)} : ${pumlText(f.name)}`);
  }
  out.push("@enduml");
  return out.join("\n") + "\n";
}

export function exportText(format: TextFormat, m: ErdModel, keys: string[], fks: ErdFk[], o: ExportOpts): string {
  return format === "mermaid" ? toMermaid(m, keys, fks, o) : format === "dbml" ? toDbml(m, keys, fks, o) : toPlantUml(m, keys, fks, o);
}
