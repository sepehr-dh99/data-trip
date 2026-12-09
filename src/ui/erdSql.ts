// ERD diagram (v0.24, board Z): the only SQL the diagram builds — "Copy JOIN" on a relation puts the JOIN clause
// that follows the foreign key on the clipboard (nothing runs). The child table is referred to by its name (as a
// FROM would name it), the parent is schema-qualified when it lives in another schema and gets an alias when
// both names are equal (self-references). Identifiers are quoted only when needed (quoteIfNeeded).
// Coverage-gated (scripts/sql-coverage.json); executed on real databases through scripts/emit-sql-fixtures.mjs.
import type { Driver } from "../types";
import { quoteIfNeeded } from "./sqlutil";

export interface JoinFk {
  /** Referencing (child) table. */
  schema: string;
  table: string;
  cols: string[];
  /** Referenced (parent) table. */
  refSchema: string;
  refTable: string;
  refCols: string[];
}

/** `JOIN parent ON parent.id = child.parent_id [AND …]` for a foreign key (pairwise columns). */
export function joinSql(driver: Driver, fk: JoinFk): string {
  const q = (n: string): string => quoteIfNeeded(driver, n);
  const child = q(fk.table);
  const target = (fk.refSchema !== fk.schema ? q(fk.refSchema) + "." : "") + q(fk.refTable);
  const alias = fk.refTable === fk.table ? q(fk.table === "parent" ? "parent_row" : "parent") : null;
  const pref = alias ?? q(fk.refTable);
  const on = fk.refCols.map((rc, i) => `${pref}.${q(rc)} = ${child}.${q(fk.cols[i])}`).join(" AND ");
  return `JOIN ${target}${alias ? " AS " + alias : ""} ON ${on}`;
}
