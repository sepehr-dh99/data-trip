// Node tests of the browser client's pure helpers (src/webClient.ts, CONTRACT.md v0.18): event stream parsing and
// multiplexing, web key bindings, the unload transport, open guards, file permission steps and display names.
// Run: node scripts/test-web-client.mjs   (Node ≥ 22.18; older Node 22: node --experimental-strip-types …)
import assert from "node:assert/strict";

const W = await import("../src/webClient.ts");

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
const tick = () => new Promise((resolve) => setImmediate(resolve));

// ---- SSE parsing

await test("SSE: events split across chunks, comments, CRLF, multi-line data", () => {
  const p = new W.SseParser();
  assert.deepEqual(p.push(": keep-alive\n\nevent: import-progress\nda"), []);
  assert.deepEqual(p.push('ta: {"runId":"a"}\n\n'), [{ event: "import-progress", data: '{"runId":"a"}' }]);
  assert.deepEqual(p.push("event: x\r\ndata: 1\r\ndata: 2\r\n\r\ndata: plain\n\n"), [
    { event: "x", data: "1\n2" },
    { event: "message", data: "plain" },
  ]);
  assert.deepEqual(p.push("event: empty\n\n"), []);
});
await test("SSE: an oversized pending message throws", () => {
  const p = new W.SseParser(10);
  assert.throws(() => p.push("data: " + "x".repeat(20)));
  assert.deepEqual(p.push("data: ok\n\n"), [{ event: "message", data: "ok" }]);
});
await test("backoff: 1 s, 2 s, 4 s … capped at 30 s", () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 20].map((n) => W.backoffDelay(n)), [1000, 2000, 4000, 8000, 16000, 30000, 30000, 30000]);
});

// ---- EventHub with a fake transport and fake timers

function harness() {
  const streams = [];
  const timers = new Map();
  let nextTimer = 1;
  const open = (signal, deliver) => {
    const s = { signal, deliver, accept: null, refuse: null, end: null };
    s.ready = new Promise((accept, refuse) => { s.accept = accept; s.refuse = refuse; });
    s.closed = new Promise((end) => { s.end = end; });
    signal.addEventListener("abort", () => { s.end(); s.refuse(new Error("aborted")); });
    streams.push(s);
    return s.ready.then(() => ({ closed: s.closed }));
  };
  const hub = new W.EventHub(open, {
    set: (run, ms) => { const id = nextTimer++; timers.set(id, { run, ms }); return id; },
    clear: (id) => timers.delete(id),
  });
  const fire = () => { const all = [...timers.values()]; timers.clear(); for (const t of all) t.run(); };
  return { hub, streams, timers, fire };
}

await test("hub: one stream for all subscriptions, opened on first and closed on last unsubscribe", async () => {
  const { hub, streams } = harness();
  const got = [];
  const a = hub.subscribe("import-progress", (p) => got.push(["a", p]));
  const b = hub.subscribe("sqlfile-progress", (p) => got.push(["b", p]));
  const c = hub.subscribe("import-progress", (p) => got.push(["c", p]));
  assert.equal(streams.length, 1);
  streams[0].accept();
  const [ua, ub, uc] = await Promise.all([a, b, c]);
  assert.equal(hub.connected, true);
  assert.equal(hub.subscriptions, 3);
  streams[0].deliver("import-progress", '{"n":1}');
  streams[0].deliver("sqlfile-progress", '{"n":2}');
  streams[0].deliver("other", '{"n":3}');
  streams[0].deliver("import-progress", "not json");
  assert.deepEqual(got, [["a", { n: 1 }], ["c", { n: 1 }], ["b", { n: 2 }]]);
  ua();
  ua(); // twice: no effect
  assert.equal(hub.subscriptions, 2);
  ub();
  assert.equal(streams[0].signal.aborted, false);
  uc();
  assert.equal(hub.subscriptions, 0);
  assert.equal(streams[0].signal.aborted, true);
  assert.equal(hub.connected, false);
  // a new subscription opens a fresh stream
  const d = hub.subscribe("import-progress", () => {});
  assert.equal(streams.length, 2);
  streams[1].accept();
  (await d)();
});

await test("hub: a refused stream never fails the subscriber and is retried with backoff", async () => {
  const { hub, streams, timers, fire } = harness();
  const got = [];
  const sub = hub.subscribe("import-progress", (p) => got.push(p));
  streams[0].refuse(Object.assign(new Error("Event connection limit reached"), { status: 429 }));
  const unsubscribe = await sub; // resolves, never rejects
  assert.equal(typeof unsubscribe, "function");
  assert.equal(hub.reconnecting, true);
  assert.deepEqual([...timers.values()].map((t) => t.ms), [1000]);
  fire();
  assert.equal(streams.length, 2);
  streams[1].refuse(new Error("down"));
  await tick();
  assert.deepEqual([...timers.values()].map((t) => t.ms), [2000]);
  // subscribing during backoff resolves at once (no waiting for the reconnect)
  const other = await hub.subscribe("sqlfile-progress", () => {});
  fire();
  streams[2].accept();
  await tick();
  assert.equal(hub.connected, true);
  streams[2].deliver("import-progress", "5");
  assert.deepEqual(got, [5]);
  // a dropped stream reconnects, the backoff starts again at 1 s
  streams[2].end();
  await tick();
  assert.equal(hub.connected, false);
  assert.deepEqual([...timers.values()].map((t) => t.ms), [1000]);
  other();
  unsubscribe();
  assert.equal(timers.size, 0, "no reconnect without subscribers");
});

await test("hub: a listener that throws does not stop the others; dispose closes everything", async () => {
  const { hub, streams, timers } = harness();
  const got = [];
  const first = hub.subscribe("e", () => { throw new Error("boom"); });
  const second = hub.subscribe("e", (p) => got.push(p));
  streams[0].accept();
  await Promise.all([first, second]);
  streams[0].deliver("e", "1");
  assert.deepEqual(got, [1]);
  hub.dispose();
  assert.equal(streams[0].signal.aborted, true);
  await tick();
  assert.equal(timers.size, 0);
  (await hub.subscribe("e", () => {}))();
  assert.equal(streams.length, 1, "disposed hubs open nothing");
});

// ---- web key bindings

await test("web bindings: browser-reserved shortcuts get web defaults, others stay", () => {
  const table = { newConsole: "Mod-N", closeTab: "Mod-W", reopenTab: "Mod-Shift-T", nextTab: "Ctrl-Tab", prevTab: "Ctrl-Shift-Tab", runStatement: "Mod-Enter", jumpToTab: "Mod-P", saveFile: "Mod-S" };
  assert.deepEqual(W.webBindings(table), {
    newConsole: "Alt-N", closeTab: "Alt-W", reopenTab: "Alt-Shift-T", nextTab: "Alt-PageDown", prevTab: "Alt-PageUp",
    runStatement: "Mod-Enter", jumpToTab: "Mod-P", saveFile: "Mod-S",
  });
  // DataGrip's new console (Mod-Shift-N opens a private window) and its Alt-arrow tab keys
  assert.deepEqual(W.webBindings({ newConsole: "Mod-Shift-N", nextTab: "Alt-ArrowRight" }), { newConsole: "Alt-N", nextTab: "Alt-ArrowRight" });
  // a reserved binding without a web default becomes unbound
  assert.deepEqual(W.webBindings({ somethingElse: "Mod-T" }), { somethingElse: "" });
  // the input is not changed
  assert.equal(table.closeTab, "Mod-W");
  const fallbacks = Object.values(W.WEB_FALLBACKS);
  assert.equal(new Set(fallbacks).size, fallbacks.length);
  for (const f of fallbacks) assert.equal(W.BROWSER_RESERVED.has(f), false);
});

// ---- unload transport

await test("unload transport: keepalive within the 64 KiB quota (shared with in-flight ones), else fetch", () => {
  assert.equal(W.KEEPALIVE_LIMIT, 65536);
  assert.equal(W.unloadTransport(1000), "keepalive");
  assert.equal(W.unloadTransport(65536), "keepalive");
  assert.equal(W.unloadTransport(65537), "fetch");
  assert.equal(W.unloadTransport(40000, 30000), "fetch");
  assert.equal(W.unloadTransport(30000, 30000), "keepalive");
});

// ---- open guards

await test("open guard: a second trigger while loading reuses the pending open", async () => {
  const guard = W.createOpenGuard();
  let opened = 0;
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const open = () => gate.then(() => ++opened);
  const a = guard("designer", open);
  const b = guard("designer", open);
  const other = guard("import", async () => "import");
  assert.equal(a, b);
  release();
  assert.deepEqual(await Promise.all([a, b, other]), [1, 1, "import"]);
  assert.equal(opened, 1);
  // once settled, the next trigger opens again
  assert.equal(await guard("designer", open), 2);
  // a failed open is forgotten too, and a synchronous throw becomes a rejection
  await assert.rejects(guard("x", () => { throw new Error("load failed"); }), /load failed/);
  assert.equal(await guard("x", () => "ok"), "ok");
});

// ---- file permissions

await test("permission step: request only inside a user action, defer a prompt off-gesture", () => {
  assert.equal(W.permissionStep("granted", false, false), "ok");
  assert.equal(W.permissionStep("prompt", true, true), "request");
  assert.equal(W.permissionStep("prompt", true, false), "defer");
  assert.equal(W.permissionStep("prompt", false, true), "defer");
  assert.equal(W.permissionStep("denied", true, true), "deny");
});

// ---- display names

await test("display names hide internal file IDs", () => {
  const id = "3f2b7c1e-1a2b-4c3d-8e9f-0123456789ab";
  assert.equal(W.displayPath(`${id}/result.csv`), "result.csv");
  assert.equal(W.displayPath(`browser-file/${id}/q.sql`), "q.sql");
  assert.equal(W.displayPath(`local/${id}/data.json`), "data.json");
  assert.equal(W.displayPath("/home/me/out.csv"), "/home/me/out.csv");
  assert.equal(W.displayPath("C:\\Users\\me\\out.csv"), "C:\\Users\\me\\out.csv");
  assert.equal(W.isOpaqueFileRef(`browser-file/${id}/q.sql`), true);
  assert.equal(W.isOpaqueFileRef("/tmp/browser-file/q.sql"), false);
  assert.equal(W.isOpaqueFileRef("browser-file/not-a-uuid/q.sql"), false);
});

await test("sign-out: only this workspace's localStorage keys", () => {
  const keys = ["dt.web.w1.settings", "dt.web.w1.density", "dt.web.w10.settings", "dt.web.w2.x", "other"];
  assert.deepEqual(W.workspaceStorageKeys(keys, "w1"), ["dt.web.w1.settings", "dt.web.w1.density"]);
});

console.log(`${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
