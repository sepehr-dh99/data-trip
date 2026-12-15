// v0.26 (board AF): pure texts and rules of the data source Duplicate / Export / Import dialogs (no DOM, no I/O).
// Tested by scripts/test-source-transfer.mjs.
import type { ConnectionConfig } from "../types";
import type { DuplicateResult, ExportResult, ImportAction, ImportRow } from "./sourceTypes";

/** "<name> copy", then "<name> copy 2", … — the first name no data source has. */
export function copyName(name: string, taken: Iterable<string>): string {
  const t = new Set(taken);
  const base = `${name} copy`;
  if (!t.has(base)) return base;
  for (let n = 2; ; n++) if (!t.has(`${base} ${n}`)) return `${base} ${n}`;
}

/** Same rule as the backend (source_transfer::valid_name): not empty, at most 512 bytes, no control / bidi characters. */
export function validName(name: string): boolean {
  const t = name.trim();
  // eslint-disable-next-line no-control-regex
  return t.length > 0 && new TextEncoder().encode(t).length <= 512 && !/[\u0000-\u0008\u000a-\u001f\u007f-\u009f‪-‮⁦-⁩]/.test(t);
}

export const isProd = (c: ConnectionConfig): boolean => c.production?.enabled === true;

/** Where the secret goes: the OS keychain (desktop) or the hosted encrypted store. */
export const storeText = (web: boolean): string => (web ? "the encrypted store on the server (tied to your account)" : "the OS keychain");

/** "Payment Production · PostgreSQL · pay-prod.eu-west.internal:5432" (+ how it signs in). */
export function sourceLine(c: ConnectionConfig, driverLabel: string): string {
  const where =
    c.driver === "sqlite"
      ? c.filePath ?? ""
      : c.driver === "redis" && c.redis?.mode === "sentinel"
        ? (c.redis.sentinels ?? []).join(", ")
        : `${c.host ?? ""}${c.port != null ? ":" + c.port : ""}`;
  const parts = [c.name, driverLabel, where].filter((p) => p);
  if (c.authMethod === "vault") parts.push("signs in through Vault");
  else if (c.driver === "kafka" && c.kafka?.saslMechanism && /sasl/i.test(c.kafka.securityProtocol ?? "")) parts.push(`SASL/${c.kafka.saslMechanism.replace(/-SHA-\d+$/, "")}`);
  return parts.join(" · ");
}

export type CredKind = "password" | "vault" | "none";

/** What the Credentials section of Duplicate offers. */
export function credKind(c: ConnectionConfig): CredKind {
  if (c.driver === "sqlite") return "none";
  if (c.authMethod === "vault") return "vault";
  return "password";
}

export interface CopiedRow {
  text: string;
  more: string;
  kind: "ok" | "prod" | "off";
}

/** "Copied as it is" rows of the Duplicate dialog (board AF scene 6). */
export function copiedRows(c: ConnectionConfig, sshName: string | null, vaultName: string | null): CopiedRow[] {
  const rows: CopiedRow[] = [];
  if (c.driver === "sqlite") rows.push({ text: "File path", more: ` — the same ${c.filePath ?? ""}`, kind: "ok" });
  else if (c.driver === "kafka")
    rows.push({ text: "Connection", more: " — bootstrap servers, SASL mechanism and user, TLS mode and certificate file paths" + (c.kafka?.schemaRegistry?.url ? "; schema registry URL" : ""), kind: "ok" });
  else rows.push({ text: "Connection", more: " — host, port, database, user, SSL / TLS mode and certificate file paths", kind: "ok" });
  if (c.authMethod === "vault") {
    const path = c.vault?.secretPath ? ` and secret path ${c.vault.secretPath}` : "";
    rows.push({ text: "Vault", more: vaultName ? ` — profile “${vaultName}”${path} (a reference, not a secret)` : ` — Vault settings${path} (a reference, not a secret)`, kind: "ok" });
  }
  if (sshName) rows.push({ text: "SSH tunnel", more: ` — “${sshName}” is a shared configuration: the copy uses it, nothing is duplicated`, kind: "ok" });
  rows.push({ text: "Look and place", more: " — color, icon, folder" + (c.driver === "sqlite" ? "" : ", read-only"), kind: "ok" });
  if (c.driver !== "sqlite") rows.push({ text: "Visible databases", more: " — which databases and schemas the explorer shows", kind: "ok" });
  if (isProd(c)) rows.push({ text: "Production safeguards", more: " — PROD tag, confirm writes, type the name to DROP stay on. A copy of Production is Production.", kind: "prod" });
  rows.push({ text: "Not copied", more: " — open tabs, query history, saved queries and the cached schema stay with the original", kind: "off" });
  return rows;
}

/** Credentials options of Duplicate (password kinds). Kafka also has a schema registry secret. */
export function credOptions(c: ConnectionConfig, web: boolean, mac: boolean): { ask: string; copyTitle: string; copy: string } {
  const kafka = c.driver === "kafka";
  const store = storeText(web);
  const what = kafka ? "The saved SASL password and schema registry password" : "The saved password";
  const where = web ? "copied inside the server’s encrypted store" : `read from the keychain${mac ? " (macOS may ask you to allow it)" : ""} and saved as a separate entry for the copy`;
  return {
    ask: `The copy is saved without a password. The first connect asks for it and offers to remember it in ${store}. Nothing is read from there now.`,
    copyTitle: "Copy the saved password" + (kafka ? "s" : ""),
    copy: `${what}${kafka ? " of the original are " : " of the original is "}${where}. The two are independent afterwards: changing one does not change the other.`,
  };
}

/** Text of the toast after Duplicate. */
export function duplicateResult(c: ConnectionConfig, copied: boolean, web: boolean, vaultName: string | null): string {
  const prod = isProd(c) ? " It is marked PROD like the original." : "";
  const kind = credKind(c);
  if (kind === "vault") return `The copy signs in through Vault${vaultName ? ` profile “${vaultName}”` : ""} like the original. Nothing secret was copied or stored.${prod}`;
  if (kind === "none") return `Both entries point at ${c.filePath ?? "the same file"}. Nothing was copied but the settings.`;
  if (!copied) return `The copy has no saved password. DataTrip asks for it the first time you connect, and offers to remember it in ${storeText(web)}.${prod}`;
  return `The saved password was copied to a separate entry in ${storeText(web)}. Changing one later does not change the other.${prod}`;
}

const DIFF_TEXT: Record<string, string> = { type: "different type", file: "different file", host: "different host", port: "different port", database: "different database", user: "different user" };

/** Status pill of an import row. */
export function statusText(r: ImportRow): string {
  let s = r.status === "new" ? "New" : r.status === "same" ? "Already here · same settings" : `Same name · ${DIFF_TEXT[r.differs ?? "host"] ?? "other settings"}`;
  const prof = (label: string, p: ImportRow["ssh"]): string => {
    if (!p) return "";
    if (p.kind === "adds") return ` · adds ${label} “${p.name}”`;
    if (p.kind === "differs") return ` · uses your ${label} “${p.name}”`;
    if (p.kind === "missing") return ` · ${label} configuration not in the file`;
    return "";
  };
  s += prof("SSH", r.ssh) + prof("Vault", r.vault);
  return s;
}

/** Actions offered for a row: a new data source can only be added (or unticked = skipped). */
export function rowActions(r: ImportRow): { id: ImportAction; label: string }[] {
  return r.status === "new"
    ? [{ id: "add", label: "Add" }]
    : [
        { id: "skip", label: "Skip" },
        { id: "both", label: "Keep both" },
        { id: "replace", label: "Replace" },
      ];
}

export interface ImportCounts {
  add: number;
  both: number;
  replace: number;
  skip: number;
}

export function countActions(actions: ImportAction[]): ImportCounts {
  const c: ImportCounts = { add: 0, both: 0, replace: 0, skip: 0 };
  for (const a of actions) c[a]++;
  return c;
}

/** "2 to add · 1 kept alongside · 1 skipped" */
export function importSummary(c: ImportCounts): string {
  return `${c.add} to add` + (c.both ? ` · ${c.both} kept alongside` : "") + (c.replace ? ` · ${c.replace} replaced` : "") + (c.skip ? ` · ${c.skip} skipped` : "");
}

export function importButton(c: ImportCounts): string {
  const n = c.add + c.both + c.replace;
  return `Import ${n} data source${n === 1 ? "" : "s"}`;
}

/** "4 data sources · exported by DataTrip 0.26.0 on 15 Dec 2026 · passwords encrypted" */
export function fileSummary(n: number, by: string | null, at: string | null, encrypted: boolean): string {
  const parts = [`${n} data source${n === 1 ? "" : "s"}`];
  const date = at && !Number.isNaN(Date.parse(at)) ? new Date(at).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : null;
  if (by || date) parts.push(`exported${by ? " by " + by : ""}${date ? " on " + date : ""}`);
  parts.push(encrypted ? "passwords encrypted" : "no passwords");
  return parts.join(" · ");
}

/** "3 data sources · no passwords · about 2.1 kB" */
export function exportSummary(n: number, withPasswords: boolean, bytes: number): string {
  return `${n} data source${n === 1 ? "" : "s"} · ${withPasswords ? "passwords encrypted" : "no passwords"} · about ${(Math.max(bytes, 1) / 1024).toFixed(1)} kB`;
}

/** datasources-2026-12-15.datatrip-sources.json */
export function exportFileName(d: Date): string {
  const p = (n: number): string => String(n).padStart(2, "0");
  return `datasources-${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}.datatrip-sources.json`;
}

/** Passphrase problems shown under the fields (null = fine). */
export function passphraseProblem(a: string, b: string): string | null {
  if ([...a].length < 8) return "Use a passphrase of at least 8 characters.";
  if (a !== b) return "The two passphrases differ.";
  return null;
}

// ---- 0.7.1: say what really happened to the passwords

export interface Outcome {
  kind: "ok" | "error";
  text: string;
}

const plural = (n: number, one: string, many = one + "s"): string => `${n} ${n === 1 ? one : many}`;
const secretStore = (web: boolean): string => (web ? "the server’s encrypted store" : "the OS keychain");

/** Toast after Export. `withPasswords`: the user ticked “Include saved passwords”. */
export function exportOutcome(r: ExportResult, withPasswords: boolean, sources: number, web = false): Outcome {
  const head = plural(sources, "data source");
  if (!withPasswords) return { kind: "ok", text: `${head} · no passwords.` };
  const unreadable = r.unreadable
    ? ` Couldn’t read ${plural(r.unreadable, "saved password")} from ${secretStore(web)}${r.unreadableReason ? ` (${r.unreadableReason})` : ""}; ${r.unreadable === 1 ? "it is" : "they are"} not in the file.`
    : "";
  if (r.passwordsIncluded === 0) {
    const missing = r.noSavedPassword ? ` ${plural(r.noSavedPassword, "data source")} ${r.noSavedPassword === 1 ? "has" : "have"} no saved password.` : "";
    return { kind: "error", text: `No passwords were included.${missing}${unreadable} The file has no passwords and imports without a passphrase.` };
  }
  const text = `${head} · ${plural(r.passwordsIncluded, "password")} included, encrypted.${unreadable}`;
  return { kind: r.unreadable ? "error" : "ok", text };
}

/** Toast text after Duplicate (adds what happened to “Copy the saved password”). */
export function duplicateOutcome(r: DuplicateResult, c: ConnectionConfig, copyRequested: boolean, web: boolean, vaultName: string | null): Outcome {
  const base = duplicateResult(c, copyRequested && r.secretsCopied > 0, web, vaultName);
  if (!copyRequested || credKind(c) !== "password") return { kind: "ok", text: base };
  if (r.unreadableReason)
    return {
      kind: "error",
      text: `Couldn’t read the saved password from ${secretStore(web)} (${r.unreadableReason}). Nothing was copied: the copy asks for it the first time you connect.`,
    };
  if (r.secretsCopied === 0 && r.noSavedPassword) return { kind: "error", text: "The original has no saved password, so none was copied. The copy asks for it the first time you connect." };
  return { kind: "ok", text: base };
}

/** Heading of the import dialog's file error (the message itself is shown in full under it). */
export function fileErrorTitle(_message: string): string {
  return "This file can’t be imported";
}
