// Node tests of the v0.24 schema-registry UI helpers (src/ui/registryView.ts, board AD): how messages show
// (decoded / raw / why not), raw bytes, wire strips, line diffs, JSON pointer → line, fields as columns.
// Run: node scripts/test-registry.mjs   (Node ≥ 22.18; older Node 22: node --experimental-strip-types …)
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
);

const R = await import("../src/ui/registryView.ts");

let failed = 0;
let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed++;
  } catch (e) {
    failed++;
    console.error(`✕ ${name}\n  ${String(e.stack || e.message).split("\n").slice(0, 6).join("\n  ")}`);
  }
}

const msg = (over) => ({ partition: 0, offset: 1, timestampMs: 0, key: "k", value: "0x0000000413", headers: [], keySize: 1, valueSize: 5, valueTruncated: false, ...over });
const dec = (over) => ({ wire: "confluent", schemaId: 1043, prefixLen: 5, ...over });

test("format labels and subject topics", () => {
  assert.deepEqual(["avro", "protobuf", "json", null].map(R.formatLabel), ["Avro", "Protobuf", "JSON Schema", "Unknown"]);
  assert.deepEqual(["avro", "protobuf", "json", undefined].map(R.formatAbbr), ["AV", "PB", "JS", "?"]);
  assert.deepEqual(R.subjectTopic("payment-confirmed-value"), { topic: "payment-confirmed", role: "value" });
  assert.deepEqual(R.subjectTopic("orders-key"), { topic: "orders", role: "key" });
  assert.equal(R.subjectTopic("-value"), null);
  assert.equal(R.subjectTopic("pay.Money"), null);
  assert.equal(R.compatSource("subject"), "· set on subject");
  assert.equal(R.compatSource("global"), "· global default");
  assert.equal(R.compatSource("unknown"), "");
});

test("raw bytes from the value's text form", () => {
  assert.deepEqual([...R.rawBytes("0x00ff10")], [0, 255, 16]);
  assert.deepEqual([...R.rawBytes("{}")], [123, 125]);
  assert.deepEqual([...R.rawBytes("0xzz")], [48, 120, 122, 122], "not hex: text bytes");
  assert.equal(R.rawBytes(null).length, 0);
  assert.equal(R.hexOf(new Uint8Array([0, 1, 2]), 2), "0x0001…");
  assert.equal(R.hexOf(new Uint8Array([171])), "0xab");
});

test("how a value shows in the grid", () => {
  assert.equal(R.shownValue(msg({ value: null }), "decoded").state, "tomb");
  const plain = R.shownValue(msg({ value: '{"a":1}' }), "decoded");
  assert.deepEqual([plain.state, plain.badge.text], ["plain", "JSON"]);
  assert.equal(R.shownValue(msg({ value: "hello" }), "decoded").badge, null);
  const ok = R.shownValue(msg({ decoded: dec({ format: "avro", version: 7, json: { a: 1 } }) }), "decoded");
  assert.deepEqual([ok.state, ok.badge.text, ok.badge.tone, ok.text], ["ok", "Avro · v7", "ok", '{"a":1}']);
  const noVer = R.shownValue(msg({ decoded: dec({ format: "protobuf", json: "x" }) }), "decoded");
  assert.equal(noVer.badge.text, "Protobuf · id 1043");
  assert.equal(noVer.text, "x");
  const raw = R.shownValue(msg({ decoded: dec({ json: {} }) }), "raw");
  assert.deepEqual([raw.state, raw.badge.text, raw.text], ["raw", "raw", "0x0000000413"]);
  const cases = [
    ["unknownId", "unknown", "raw · id 1043?", "warn"],
    ["decode", "bad", "raw · decode error", "bad"],
    ["auth", "auth", "raw · registry denied", "warn"],
    ["schema", "schema", "raw · schema unreadable", "bad"],
    ["registryDown", "down", "raw · registry offline", "warn"],
  ];
  for (const [error, state, text, tone] of cases) {
    const s = R.shownValue(msg({ decoded: dec({ error }) }), "decoded");
    assert.deepEqual([s.state, s.badge.text, s.badge.tone], [state, text, tone], error);
  }
  assert.equal(R.oneLine("x".repeat(500), 10), "xxxxxxxxxx…");
  assert.equal(R.oneLine(undefined), "null");
});

test("reasons for raw values", () => {
  assert.equal(R.decodeReason(undefined, 5), null);
  assert.equal(R.decodeReason(dec({ json: 1 }), 5), null);
  assert.match(R.decodeReason(dec({ error: "unknownId", schemaId: 2210 }), 5).text, /Schema id 2210 isn’t in the registry/);
  assert.equal(R.decodeReason(dec({ error: "decode", detail: "stopped at byte 36" }), 41).text, "stopped at byte 36");
  assert.match(R.decodeReason(dec({ error: "decode" }), 41).text, /These 41 bytes/);
  assert.equal(R.decodeReason(dec({ error: "decode" }), 41).tone, "bad");
  assert.match(R.decodeReason(dec({ error: "auth", detail: "401" }), 1).text, /refused.*401/);
  assert.match(R.decodeReason(dec({ error: "auth" }), 1).text, /check the registry credentials/);
  assert.match(R.decodeReason(dec({ error: "schema", detail: "bad" }), 1).text, /could not be read here: bad/);
  assert.match(R.decodeReason(dec({ error: "schema" }), 1).text, /could not be read/);
  assert.match(R.decodeReason(dec({ error: "registryDown" }), 1).text, /didn’t answer/);
  assert.match(R.plainReason('{"a":1}'), /first byte is “\{”/);
  assert.match(R.plainReason("abc"), /not 0x00/);
});

test("wire-format strips", () => {
  const bytes = new Uint8Array([0, 0, 0, 4, 0x13, 0x10, 0x70, 0x61, 0x79, 0x5f]);
  const p = R.wireParts(dec({ format: "avro" }), bytes);
  assert.deepEqual(p.map((x) => x.kind), ["magic", "id", "body"]);
  assert.equal(p[1].bytes, "00 00 04 13");
  assert.equal(p[1].what, "schema id 1043");
  assert.equal(p[2].what, "Avro · 5 bytes");
  assert.equal(p[2].bytes, "10 70 61 79 …");
  const proto = R.wireParts(dec({ format: "protobuf", schemaId: 1012 }), new Uint8Array([0, 0, 0, 3, 0xf4, 0, 0x0a, 0x08]));
  assert.deepEqual(proto.map((x) => [x.kind, x.bytes]), [["magic", "00"], ["id", "00 00 03 f4"], ["index", "00"], ["body", "0a 08"]]);
  const nested = R.wireParts(dec({ format: "protobuf" }), new Uint8Array([0, 0, 0, 0, 1, 4, 2, 0, 8]));
  assert.equal(nested[2].bytes, "04 02 00");
  const api = R.wireParts(dec({ wire: "apicurio", prefixLen: 9, schemaId: 1324 }), new Uint8Array([0, 0, 0, 0, 0, 0, 0, 5, 0x2c]));
  assert.equal(api[1].what, "global id 1324");
  assert.equal(api[2].bytes, "—");
  assert.equal(api[2].what, "unknown format · 0 bytes");
  const hdr = R.wireParts(dec({ wire: "header", prefixLen: 0, idHeader: "apicurio.value.globalId", schemaId: 3 }), new Uint8Array([1]));
  assert.deepEqual(hdr.map((x) => x.kind), ["id", "body"]);
  assert.equal(hdr[1].what, "unknown format · 1 byte");
  assert.equal(R.wireParts(dec({ wire: "header", prefixLen: 0 }), new Uint8Array([]))[0].bytes, "header");
});

test("line diff between schema versions", () => {
  const d = R.lineDiff(["a", "b", "c"], ["a", "c", "d"]);
  assert.deepEqual(d.map((x) => x.op + x.t), [" a", "-b", " c", "+d"]);
  assert.deepEqual(R.lineDiff([], ["x"]), [{ op: "+", t: "x" }]);
  assert.deepEqual(R.lineDiff(["x"], []), [{ op: "-", t: "x" }]);
  const big = Array.from({ length: 2100 }, (_, i) => String(i));
  const fallback = R.lineDiff(big, big);
  assert.equal(fallback.length, 4200, "very large inputs: all removed, all added");
});

test("pretty schema text", () => {
  assert.equal(R.prettySchema('{"type":"string"}', "avro"), '{\n  "type": "string"\n}');
  assert.equal(R.prettySchema("syntax = \"proto3\";", "protobuf"), 'syntax = "proto3";');
  assert.equal(R.prettySchema("{oops", "json"), "{oops");
});

test("JSON pointer → editor line", () => {
  const text = '{\n  "payment_id": "pay_92a0",\n  "amount": "54.105",\n  "nested": {\n    "a\\"b": [1,\n      2, "x"]\n  },\n  "list": [\n    {"k": 1}\n  ]\n}';
  assert.equal(R.pointerLine(text, ""), 1);
  assert.equal(R.pointerLine(text, "/amount"), 3);
  assert.equal(R.pointerLine(text, "/nested"), 4);
  assert.equal(R.pointerLine(text, '/nested/a"b'), 5);
  assert.equal(R.pointerLine(text, '/nested/a"b/1'), 6);
  assert.equal(R.pointerLine(text, '/nested/a"b/2'), 6);
  assert.equal(R.pointerLine(text, "/list/0"), 9);
  assert.equal(R.pointerLine(text, "/list/0/k"), 9);
  assert.equal(R.pointerLine(text, "/missing"), null);
  assert.equal(R.pointerLine('{"a~/b": 1}', "/a~0~1b"), 1);
  assert.equal(R.pointerLine('{"s": "line\\nbreak\\t\\u0041"}', "/x"), null);
  assert.equal(R.pointerLine('{"s": "unterminated', "/t"), null);
});

test("fields as columns", () => {
  const ms = [
    msg({ decoded: dec({ json: { amount: "1.00", currency: "EUR", risk: null } }) }),
    msg({ decoded: dec({ json: { amount: 2, method: "card" } }) }),
    msg({ decoded: dec({ json: [1, 2] }) }),
    msg({}),
  ];
  assert.deepEqual(R.topFields(ms), ["amount", "currency", "risk", "method"]);
  assert.deepEqual(R.topFields(ms, 2), ["amount", "currency"]);
  assert.deepEqual(R.fieldCell(ms[0], "amount"), { text: "1.00", nul: false, num: true });
  assert.deepEqual(R.fieldCell(ms[0], "risk"), { text: "null", nul: true, num: false });
  assert.deepEqual(R.fieldCell(ms[0], "method"), { text: "—", nul: true, num: false });
  assert.deepEqual(R.fieldCell(ms[1], "amount"), { text: "2", nul: false, num: true });
  assert.deepEqual(R.fieldCell(ms[3], "amount"), { text: "—", nul: true, num: false });
  assert.equal(R.schemaLabel(dec({ subject: "s", version: 7 })), "s v7 · id 1043");
  assert.equal(R.schemaLabel(dec({ subject: "s" })), "s · id 1043");
  assert.equal(R.schemaLabel(dec({})), "id 1043");
});

console.log(`${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
