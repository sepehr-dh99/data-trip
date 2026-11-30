// Node tests of the web access UI's pure logic (src/webUi.ts, CONTRACT.md v0.19): sign-in methods, account labels,
// save-as modes, upload-consent texts, sizes, relative times, the save retry loop and lazy-load failures.
// Run: node scripts/test-web-ui.mjs   (Node ≥ 22.18; older Node 22: node --experimental-strip-types …)
import assert from "node:assert/strict";

const U = await import("../src/webUi.ts");

let failed = 0;
let passed = 0;
async function test(name, fn) {
  try {
    await fn();
    passed++;
  } catch (e) {
    failed++;
    console.error(`✕ ${name}\n  ${String(e.stack || e.message).split("\n").slice(0, 6).join("\n  ")}`);
  }
}

/** Manual timers: `advance(ms)` runs what is due. */
function fakeTimers() {
  let now = 0;
  let next = 1;
  const pending = new Map();
  return {
    timers: {
      set: (run, ms) => {
        const id = next++;
        pending.set(id, { run, at: now + ms });
        return id;
      },
      clear: (id) => pending.delete(id),
    },
    now: () => now,
    advance(ms) {
      const until = now + ms;
      for (;;) {
        const due = [...pending.entries()].filter(([, t]) => t.at <= until).sort((a, b) => a[1].at - b[1].at)[0];
        if (!due) break;
        pending.delete(due[0]);
        now = due[1].at;
        due[1].run();
      }
      now = until;
    },
    get count() {
      return pending.size;
    },
  };
}

// ---- sign-in screen

await test("sign-in: single sign-on + accounts + guest", () => {
  assert.deepEqual(U.signInLayout({ oidc: true, local: true, anonymous: true }), {
    sso: true, divider: true, password: true, passwordPrimary: false, guest: true, auto: false,
  });
});
await test("sign-in: accounts only → password Sign in is primary, no divider", () => {
  const l = U.signInLayout({ oidc: false, local: true, anonymous: false });
  assert.equal(l.sso, false);
  assert.equal(l.divider, false);
  assert.equal(l.password, true);
  assert.equal(l.passwordPrimary, true);
  assert.equal(l.guest, false);
});
await test("sign-in: single sign-on only → no fields, no divider", () => {
  const l = U.signInLayout({ oidc: true, local: false, anonymous: false });
  assert.deepEqual([l.sso, l.divider, l.password, l.passwordPrimary, l.guest, l.auto], [true, false, false, false, false, false]);
});
await test("sign-in: guest-only instances skip the screen, except after sign-out or a failure", () => {
  const guestOnly = { oidc: false, local: false, anonymous: true };
  assert.equal(U.signInLayout(guestOnly).auto, true);
  assert.equal(U.signInLayout(guestOnly, { signedOut: true }).auto, false);
  assert.equal(U.signInLayout(guestOnly, { failed: true }).auto, false);
  assert.equal(U.signInLayout(guestOnly, { signedOut: true }).guest, true);
  assert.equal(U.signInLayout({ oidc: false, local: true, anonymous: true }).auto, false);
});
await test("sign-in: instance subtitle and error text", () => {
  assert.equal(U.instanceSubtitle(null), "Team instance");
  assert.equal(U.instanceSubtitle("   "), "Team instance");
  assert.equal(U.instanceSubtitle(" Acme analytics "), "Acme analytics");
  assert.equal(U.signInErrorText({ status: 401, message: "Invalid username or password" }), "Invalid username or password");
  assert.equal(U.signInErrorText({ status: 429, message: "Too many sign-in attempts; try again in 3 minutes" }),
    "Too many sign-in attempts; try again in 3 minutes");
  assert.equal(U.signInErrorText(new TypeError("")), "Could not reach DataTrip. Try again.");
  assert.equal(U.signInErrorText(undefined), "Could not reach DataTrip. Try again.");
});

// ---- account chip

await test("account: single sign-on, DataTrip account, guest, unknown method", () => {
  assert.deepEqual(U.accountView({ name: "hesam", method: "oidc", guest: false }), {
    name: "hesam", initial: "H", short: "Single sign-on", long: "Signed in with single sign-on · private workspace",
  });
  const local = U.accountView({ name: "operator", method: "local", guest: false });
  assert.equal(local.short, "DataTrip account");
  assert.match(local.long, /DataTrip account · private workspace/);
  const guest = U.accountView({ guest: true });
  assert.equal(guest.name, "Guest");
  assert.equal(guest.initial, "G");
  assert.equal(guest.short, "Guest");
  const old = U.accountView({ guest: false });
  assert.equal(old.name, "Signed in");
  assert.equal(old.short, "Private workspace");
  assert.equal(U.accountView({ name: "élodie", method: "local", guest: false }).initial, "É");
});

// ---- save as

await test("save modes: both only for SQL files with the folder picker", () => {
  assert.deepEqual(U.saveModeChoice("sql", false, true), { modes: ["pick", "download"], initial: "pick" });
  assert.deepEqual(U.saveModeChoice("sql", false, false), { modes: ["download"], initial: "download" });
  assert.deepEqual(U.saveModeChoice("sql", true, true), { modes: ["download"], initial: "download" });
  assert.deepEqual(U.saveModeChoice("output", false, true), { modes: ["download"], initial: "download" });
  assert.deepEqual(U.saveModeChoice(undefined, false, true), { modes: ["download"], initial: "download" });
  assert.deepEqual(U.saveModeChoice("sqlite", false, true), { modes: ["workspace"], initial: "workspace" });
});
await test("save modes: notes and buttons", () => {
  assert.equal(U.saveModeText("pick").button, "Choose location…");
  assert.match(U.saveModeText("pick").note, /same file/);
  assert.equal(U.saveModeText("download").button, "Download");
  assert.match(U.saveModeText("download").note, /Downloads folder/);
  assert.equal(U.saveModeText("workspace").button, "Create");
  assert.equal(U.SAVE_MODE_LABEL.pick, "Choose a folder");
});
await test("file names the server accepts", () => {
  assert.equal(U.fileNameProblem("orders-report.sql"), null);
  assert.equal(U.fileNameProblem("  "), "Enter a file name.");
  assert.equal(U.fileNameProblem(".."), "Choose another name.");
  assert.ok(U.fileNameProblem("a/b.sql"));
  assert.ok(U.fileNameProblem("a\\b.sql"));
  assert.ok(U.fileNameProblem("c:x.sql"));
  assert.ok(U.fileNameProblem("x\u0007.sql"));
  assert.ok(U.fileNameProblem("x".repeat(181)));
});

// ---- upload consent

await test("upload consent: texts per reason", () => {
  const preview = U.uploadConsentText("preview");
  assert.equal(preview.title, "Preview this file on the server?");
  assert.equal(preview.ok, "Upload and preview");
  assert.match(preview.text, /private workspace/);
  assert.equal(U.uploadConsentText("import").ok, "Upload and import");
  assert.equal(U.uploadConsentText("run").ok, "Upload and run");
  assert.equal(U.uploadConsentText("script").ok, "Upload and run");
  assert.equal(U.uploadConsentText("open-sql").ok, "Upload and open");
  assert.equal(U.uploadConsentText("sqlite").ok, "Upload");
  assert.equal(U.uploadConsentText("material").ok, "Upload");
});
await test("file chip: badge and size", () => {
  assert.equal(U.fileBadge("orders-2026-11.csv"), "CSV");
  assert.equal(U.fileBadge("data.ndjson"), "FILE");
  assert.equal(U.fileBadge("README"), "FILE");
  assert.equal(U.fileBadge(".env"), "FILE");
  assert.equal(U.fileBadge("x.json"), "JSON");
  assert.equal(U.formatSize(0), "0 bytes");
  assert.equal(U.formatSize(1), "1 byte");
  assert.equal(U.formatSize(999), "999 bytes");
  assert.equal(U.formatSize(1000), "1 KB");
  assert.equal(U.formatSize(12_400_000), "12.4 MB");
  assert.equal(U.formatSize(980_000), "980 KB");
  assert.equal(U.formatSize(999_999), "1 MB");
  assert.equal(U.formatSize(2_500_000_000), "2.5 GB");
});

// ---- relative time and the save-failed card

await test("relative time", () => {
  const m = 60_000;
  assert.equal(U.relativeTime(0, 10_000), "just now");
  assert.equal(U.relativeTime(10_000, 0), "just now");
  assert.equal(U.relativeTime(0, 50_000), "1 min ago");
  assert.equal(U.relativeTime(0, 2 * m), "2 min ago");
  assert.equal(U.relativeTime(0, 59 * m), "59 min ago");
  assert.equal(U.relativeTime(0, 60 * m), "1 hour ago");
  assert.equal(U.relativeTime(0, 5 * 60 * m), "5 hours ago");
  assert.equal(U.relativeTime(0, 24 * 60 * m), "1 day ago");
  assert.equal(U.relativeTime(0, 3 * 24 * 60 * m), "3 days ago");
});
await test("save-failed sub line", () => {
  assert.equal(U.saveFailedSub(null, 0), "Retrying every 10 seconds");
  assert.equal(U.saveFailedSub(0, 120_000), "Retrying every 10 seconds · last saved 2 min ago");
});
await test("save retry: every 10 s while failing, stops when saved", () => {
  const t = fakeTimers();
  let changes = 0;
  const r = new U.SaveRetry(t.timers, t.now, () => changes++);
  let attempts = 0;
  r.failed("workspace", () => attempts++);
  assert.equal(r.visible, true);
  assert.equal(r.scheduled, true);
  t.advance(9_999);
  assert.equal(attempts, 0);
  t.advance(1);
  assert.equal(attempts, 1);
  // The retry failed again (reported) — still one timer, not two.
  r.failed("workspace", () => attempts++);
  assert.equal(t.count, 1);
  t.advance(10_000);
  assert.equal(attempts, 2);
  // A retry that reports nothing keeps the loop going.
  t.advance(10_000);
  assert.equal(attempts, 3);
  r.saved("workspace");
  assert.equal(r.visible, false);
  assert.equal(r.scheduled, false);
  assert.equal(r.lastSaved, 30_000);
  t.advance(60_000);
  assert.equal(attempts, 3);
  assert.ok(changes >= 3);
});
await test("save retry: Retry now runs at once and restarts the interval", () => {
  const t = fakeTimers();
  const r = new U.SaveRetry(t.timers, t.now);
  let attempts = 0;
  r.failed("settings", () => attempts++);
  t.advance(4_000);
  r.retryNow();
  assert.equal(attempts, 1);
  assert.equal(t.count, 1);
  t.advance(9_999);
  assert.equal(attempts, 1);
  t.advance(1);
  assert.equal(attempts, 2);
});
await test("save retry: two failing saves; card hides only when both succeeded", () => {
  const t = fakeTimers();
  const r = new U.SaveRetry(t.timers, t.now);
  const seen = [];
  r.failed("workspace", () => seen.push("w"));
  r.failed("settings", () => seen.push("s"));
  t.advance(10_000);
  assert.deepEqual(seen.sort(), ["s", "w"]);
  r.saved("settings");
  assert.equal(r.visible, true);
  assert.equal(r.failingCount, 1);
  r.saved("workspace");
  assert.equal(r.visible, false);
});
await test("save retry: Dismiss hides the card, retries go on, a new failure after success shows it again", () => {
  const t = fakeTimers();
  const r = new U.SaveRetry(t.timers, t.now);
  let attempts = 0;
  r.failed("workspace", () => attempts++);
  r.dismiss();
  assert.equal(r.visible, false);
  t.advance(10_000);
  assert.equal(attempts, 1);
  r.failed("workspace", () => attempts++);
  assert.equal(r.visible, false);
  r.saved("workspace");
  r.failed("workspace", () => attempts++);
  assert.equal(r.visible, true);
});
await test("save retry: a throwing retry counts as still failing", () => {
  const t = fakeTimers();
  const r = new U.SaveRetry(t.timers, t.now);
  r.failed("workspace", () => { throw new Error("boom"); });
  t.advance(10_000);
  assert.equal(r.scheduled, true);
  assert.equal(r.visible, true);
});
await test("save retry: saved() of a key that never failed records the time only", () => {
  const t = fakeTimers();
  let changes = 0;
  const r = new U.SaveRetry(t.timers, t.now, () => changes++);
  t.advance(5_000);
  r.saved("workspace");
  assert.equal(r.lastSaved, 5_000);
  assert.equal(changes, 0);
});

// ---- lazy-load failures

await test("module load errors", () => {
  assert.equal(U.isModuleLoadError("Failed to fetch dynamically imported module: https://x/assets/designerPane-abc.js"), true);
  assert.equal(U.isModuleLoadError("error loading dynamically imported module: https://x/a.js"), true);
  assert.equal(U.isModuleLoadError("Importing a module script failed."), true);
  assert.equal(U.isModuleLoadError("Unable to preload CSS for /assets/x.css"), true);
  assert.equal(U.isModuleLoadError("Table not found"), false);
});

console.log(`${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
