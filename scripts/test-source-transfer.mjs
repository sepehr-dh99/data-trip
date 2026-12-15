// Node tests of the v0.26 data source Duplicate / Export / Import texts and rules (src/ui/sourceTransferText.ts,
// board AF · Explorer tree). The file format itself is tested in Rust (source_transfer_tests.rs, tests/source_transfer.rs).
// Run: node scripts/test-source-transfer.mjs
import assert from "node:assert/strict";
import { register } from "node:module";

register(
  "data:text/javascript," +
    encodeURIComponent(`
export async function resolve(specifier, context, next) {
  try {
    return await next(specifier, context);
  } catch (e) {
    if (e && e.code === "ERR_MODULE_NOT_FOUND" && /^\\.{1,2}\\//.test(specifier) && !/\\.[a-z]+$/.test(specifier)) {
      return next(specifier + ".ts", context);
    }
    throw e;
  }
}`),
  import.meta.url,
);

const t = await import("../src/ui/sourceTransferText.ts");
let n = 0;
const test = (name, fn) => {
  fn();
  n++;
};

const pg = { id: "1", name: "Payment Production", driver: "postgres", host: "pay-prod.eu-west.internal", port: 5432, production: { enabled: true, confirmWrites: true, typeNameForDrop: true } };
const kafka = { id: "2", name: "Events", driver: "kafka", host: "kb-1:9093,kb-2:9093", kafka: { securityProtocol: "sasl_ssl", saslMechanism: "SCRAM-SHA-512", schemaRegistry: { url: "https://r" } } };
const vault = { id: "3", name: "Payment Stage", driver: "postgres", host: "pay-stage", port: 5432, authMethod: "vault", vault: { profileId: "v", secretPath: "database/creds/readonly" } };
const lite = { id: "4", name: "local", driver: "sqlite", filePath: "/Users/ada/data/local.sqlite" };

test("copy names", () => {
  assert.equal(t.copyName("A", []), "A copy");
  assert.equal(t.copyName("A", ["A copy", "A copy 2"]), "A copy 3");
  assert.equal(t.copyName("it's \"x\"", ["it's \"x\" copy"]), "it's \"x\" copy 2");
});

test("names", () => {
  for (const ok of ["x'; DROP TABLE t; --", "</script>", "日本 😀", "tab\there"]) assert.ok(t.validName(ok), ok);
  for (const bad of ["", "   ", "a\nb", "rtl‮", "x".repeat(513)]) assert.ok(!t.validName(bad), JSON.stringify(bad));
});

test("source line and credentials", () => {
  assert.equal(t.sourceLine(pg, "PostgreSQL"), "Payment Production · PostgreSQL · pay-prod.eu-west.internal:5432");
  assert.equal(t.sourceLine(kafka, "Kafka"), "Events · Kafka · kb-1:9093,kb-2:9093 · SASL/SCRAM");
  assert.match(t.sourceLine(vault, "PostgreSQL"), /signs in through Vault$/);
  assert.equal(t.credKind(pg), "password");
  assert.equal(t.credKind(vault), "vault");
  assert.equal(t.credKind(lite), "none");
  const k = t.credOptions(kafka, false, true);
  assert.equal(k.copyTitle, "Copy the saved passwords");
  assert.match(k.copy, /SASL password and schema registry password of the original are read from the keychain \(macOS may ask/);
  assert.match(t.credOptions(pg, true, false).copy, /copied inside the server’s encrypted store/);
  assert.match(t.credOptions(pg, false, false).ask, /OS keychain\. Nothing is read from there now\.$/);
});

test("copied rows", () => {
  const rows = t.copiedRows(pg, "bastion-eu", null);
  assert.ok(rows.some((r) => r.text === "SSH tunnel" && r.more.includes("“bastion-eu”")));
  assert.ok(rows.some((r) => r.kind === "prod" && r.more.includes("A copy of Production is Production.")));
  assert.equal(rows.at(-1).kind, "off");
  const v = t.copiedRows(vault, null, "prod-vault");
  assert.ok(v.some((r) => r.text === "Vault" && r.more.includes("“prod-vault”") && r.more.includes("database/creds/readonly")));
  const s = t.copiedRows(lite, null, null);
  assert.equal(s[0].text, "File path");
  assert.ok(!s.some((r) => r.text === "Visible databases"));
});

test("duplicate result", () => {
  assert.match(t.duplicateResult(pg, false, false, null), /has no saved password.*marked PROD/);
  assert.match(t.duplicateResult(pg, true, true, null), /separate entry in the encrypted store/);
  assert.match(t.duplicateResult(vault, false, false, "prod-vault"), /profile “prod-vault”.*Nothing secret/);
  assert.match(t.duplicateResult(lite, false, false, null), /local\.sqlite/);
});

const row = (o) => ({ index: 0, name: "X", driver: "postgres", target: "h:1", production: false, folder: null, status: "new", differs: null, existingId: null, existingProduction: false, action: "add", bothName: "X (imported)", secrets: 0, ssh: null, vault: null, ...o });

test("import rows", () => {
  assert.equal(t.statusText(row({})), "New");
  assert.equal(t.statusText(row({ ssh: { name: "bastion-eu", kind: "adds" } })), "New · adds SSH “bastion-eu”");
  assert.equal(t.statusText(row({ status: "same", action: "skip" })), "Already here · same settings");
  assert.equal(t.statusText(row({ status: "diff", differs: "host" })), "Same name · different host");
  assert.equal(t.statusText(row({ status: "diff", differs: "user", vault: { name: "v", kind: "differs" } })), "Same name · different user · uses your Vault “v”");
  assert.deepEqual(t.rowActions(row({})).map((a) => a.id), ["add"]);
  assert.deepEqual(t.rowActions(row({ status: "same" })).map((a) => a.id), ["skip", "both", "replace"]);
  const c = t.countActions(["add", "skip", "both", "add"]);
  assert.equal(t.importSummary(c), "2 to add · 1 kept alongside · 1 skipped");
  assert.equal(t.importButton(c), "Import 3 data sources");
  assert.equal(t.importButton(t.countActions(["replace"])), "Import 1 data source");
});

test("file and export texts", () => {
  assert.equal(t.fileSummary(4, "DataTrip 0.26.0", "2026-12-15T10:00:00Z", true), "4 data sources · exported by DataTrip 0.26.0 on 15 Dec 2026 · passwords encrypted");
  assert.equal(t.fileSummary(1, null, "garbage", false), "1 data source · no passwords");
  assert.equal(t.exportSummary(3, false, 2150), "3 data sources · no passwords · about 2.1 kB");
  assert.equal(t.exportFileName(new Date(2026, 11, 5)), "datasources-2026-12-05.datatrip-sources.json");
  assert.equal(t.passphraseProblem("short", "short"), "Use a passphrase of at least 8 characters.");
  assert.equal(t.passphraseProblem("long enough", "long enougH"), "The two passphrases differ.");
  assert.equal(t.passphraseProblem("long enough", "long enough"), null);
});

// ---- 0.7.1: what export / duplicate really did with the passwords
const res = (o) => ({ text: "{}", encrypted: false, passwordsIncluded: 0, sourcesWithPasswords: 0, noSavedPassword: 0, unreadable: 0, unreadableReason: null, ...o });

test("export outcome", () => {
  const plain = t.exportOutcome(res({}), false, 3);
  assert.equal(plain.kind, "ok");
  assert.equal(plain.text, "3 data sources · no passwords.");
  const ok = t.exportOutcome(res({ encrypted: true, passwordsIncluded: 3, sourcesWithPasswords: 3 }), true, 3);
  assert.equal(ok.kind, "ok");
  assert.equal(ok.text, "3 data sources · 3 passwords included, encrypted.");
  // the owner's case: passwords on, none saved → a plain file, said loudly
  const none = t.exportOutcome(res({ noSavedPassword: 3 }), true, 8);
  assert.equal(none.kind, "error");
  assert.match(none.text, /^No passwords were included\. 3 data sources have no saved password\. The file has no passwords/);
  const denied = t.exportOutcome(res({ unreadable: 2, unreadableReason: "NoStorageAccess: User interaction is not allowed." }), true, 8);
  assert.equal(denied.kind, "error");
  assert.match(denied.text, /Couldn’t read 2 saved passwords from the OS keychain \(NoStorageAccess: User interaction is not allowed\.\)/);
  const some = t.exportOutcome(res({ encrypted: true, passwordsIncluded: 4, sourcesWithPasswords: 4, unreadable: 1, unreadableReason: "PlatformFailure: x" }), true, 5);
  assert.equal(some.kind, "error");
  assert.match(some.text, /^5 data sources · 4 passwords included, encrypted\. Couldn’t read 1 saved password from the OS keychain \(PlatformFailure: x\)/);
  const web = t.exportOutcome(res({ unreadable: 1, unreadableReason: "r" }), true, 1, true);
  assert.match(web.text, /from the server’s encrypted store/);
});

const dup = (o) => ({ config: pg, secretsCopied: 0, noSavedPassword: false, unreadableReason: null, ...o });
test("duplicate outcome", () => {
  assert.equal(t.duplicateOutcome(dup({}), pg, false, false, null).kind, "ok");
  assert.match(t.duplicateOutcome(dup({ secretsCopied: 1 }), pg, true, false, null).text, /separate entry in the OS keychain/);
  const none = t.duplicateOutcome(dup({ noSavedPassword: true }), pg, true, false, null);
  assert.equal(none.kind, "error");
  assert.match(none.text, /^The original has no saved password, so none was copied\. The copy asks for it the first time you connect\./);
  const denied = t.duplicateOutcome(dup({ unreadableReason: "NoStorageAccess: denied" }), pg, true, false, null);
  assert.equal(denied.kind, "error");
  assert.match(denied.text, /^Couldn’t read the saved password from the OS keychain \(NoStorageAccess: denied\)\. Nothing was copied/);
});

test("file errors", () => {
  assert.equal(t.fileErrorTitle("This is not valid JSON (line 1, column 2)."), "This file can’t be imported");
});

console.log(`source transfer: ${n} groups passed`);
