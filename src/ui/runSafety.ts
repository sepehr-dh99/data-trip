// What the console decides before / after it sends a statement (pure, no DOM; docs/sql-safety-ts.md):
// "Confirm risky statements" (UPDATE / DELETE without WHERE, DROP, TRUNCATE), the reconnect retry (only statements that
// can't change anything run twice) and the typed-transaction tracking that tells Explain ANALYZE to use a savepoint.
// Moved out of console.ts; node tests: scripts/test-sql-safety.mjs.
import type { Driver } from "../types";
import { maskCode } from "./params";
import { classifyAll, classifyStatement } from "./prodSafety";

/** Why a statement is risky (UPDATE / DELETE without WHERE, DROP, TRUNCATE), or null. Every statement of the text counts. */
export function riskOf(sql: string, driver: Driver): string | null {
  for (const c of classifyAll(sql, driver)) {
    if (c.destructive) return c.kind.startsWith("TRUNCATE") ? "TRUNCATE" : "DROP";
    if (c.noWhere) return `${c.kind} without WHERE`;
  }
  return null;
}

const READ_ONLY_HEADS = ["select", "with", "show", "explain", "describe", "desc"];
const CHANGE_WORDS = /\b(insert|update|delete|merge|upsert|replace|into|drop|truncate|alter|create|grant|revoke|call|exec|execute|lock|set|copy|vacuum|analyze|analyse|do)\b/i;

/**
 * A statement that only reads, so re-running it after a reconnect is harmless: SELECT / WITH / SHOW / EXPLAIN /
 * DESCRIBE without any data-changing keyword anywhere (WITH … DELETE, EXPLAIN ANALYZE UPDATE, SELECT … INTO,
 * SELECT … FOR UPDATE are all refused) and not a write for the statement classifier (side-effect calls such as
 * nextval(), several statements).
 */
export function isReadOnlyStatement(sql: string, driver: Driver): boolean {
  const t = maskCode(sql, driver).trim();
  const kw = /^([A-Za-z]+)/.exec(t)?.[1]?.toLowerCase();
  if (!kw || !READ_ONLY_HEADS.includes(kw)) return false;
  if (CHANGE_WORDS.test(t.slice(kw.length))) return false;
  return !classifyStatement(sql, driver).write;
}

/**
 * How a typed statement changes the session's transaction state: "open" (BEGIN, START TRANSACTION, SAVEPOINT,
 * SET TRANSACTION, MySQL SET autocommit = 0, SQL Server SET IMPLICIT_TRANSACTIONS ON), "close" (COMMIT, END,
 * ROLLBACK but not ROLLBACK TO, MySQL SET autocommit = 1), or null. Redis: MULTI opens, EXEC / DISCARD close.
 */
export function txEffect(sql: string, driver: Driver): "open" | "close" | null {
  const t = maskCode(sql, driver).trim().toLowerCase().replace(/\s+/g, " ");
  if (driver === "redis") return /^multi\b/.test(t) ? "open" : /^(?:exec|discard)\b/.test(t) ? "close" : null;
  if (/^(?:begin|start transaction|savepoint|set transaction|xa start|xa begin)\b/.test(t)) return "open";
  if (/^set (?:@@(?:session\.)?|session |local )?autocommit ?= ?(?:0|off|false)\b/.test(t)) return "open";
  if (/^set implicit_transactions on\b/.test(t)) return "open";
  if (/^(?:commit|end)\b/.test(t) || (/^rollback\b/.test(t) && !/^rollback (?:work |transaction |tran )?to\b/.test(t))) return "close";
  if (/^set (?:@@(?:session\.)?|session |local )?autocommit ?= ?(?:1|on|true)\b/.test(t)) return "close";
  return null;
}
