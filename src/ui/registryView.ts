// v0.24 (board AD) — pure helpers of the Kafka schema-registry UI: format badges, how a message shows
// (decoded / raw / why not), raw bytes and hex, wire-format strips, line diffs between schema versions, JSON
// pointer → editor line, and "Fields as columns". No DOM: tested by scripts/test-registry.mjs.
import type { KafkaDecoded, KafkaMessage } from "../types";

export type Tone = "ok" | "warn" | "bad" | "muted";
export interface Badge {
  text: string;
  tone: Tone;
}

/** "avro" → "Avro", "protobuf" → "Protobuf", "json" → "JSON Schema". */
export function formatLabel(format: string | null | undefined): string {
  if (format === "protobuf") return "Protobuf";
  if (format === "json") return "JSON Schema";
  if (format === "avro") return "Avro";
  return "Unknown";
}

/** Explorer chip text: AV / PB / JS. */
export function formatAbbr(format: string | null | undefined): string {
  return format === "protobuf" ? "PB" : format === "json" ? "JS" : format === "avro" ? "AV" : "?";
}

/** Topic and role under the default TopicNameStrategy ("orders-value" → orders, value). */
export function subjectTopic(subject: string): { topic: string; role: "value" | "key" } | null {
  if (subject.endsWith("-value") && subject.length > 6) return { topic: subject.slice(0, -6), role: "value" };
  if (subject.endsWith("-key") && subject.length > 4) return { topic: subject.slice(0, -4), role: "key" };
  return null;
}

export type ShowMode = "decoded" | "raw";

/** How a message's value appears in the grid. */
export interface Shown {
  state: "tomb" | "plain" | "raw" | "ok" | "unknown" | "down" | "bad" | "auth" | "schema";
  badge: Badge | null;
  text: string;
}

/** "0x…" hex text (binary values) → bytes; any other text → its UTF-8 bytes (lossless: the backend sends text
 * only when the bytes were valid UTF-8). */
export function rawBytes(value: string | null): Uint8Array {
  if (value === null) return new Uint8Array(0);
  if (/^0x(?:[0-9a-f]{2})*$/.test(value)) {
    const out = new Uint8Array((value.length - 2) / 2);
    for (let i = 0; i < out.length; i++) out[i] = parseInt(value.slice(2 + i * 2, 4 + i * 2), 16);
    return out;
  }
  return new TextEncoder().encode(value);
}

export function hexOf(bytes: Uint8Array, max = 64): string {
  const n = Math.min(bytes.length, max);
  let s = "";
  for (let i = 0; i < n; i++) s += bytes[i].toString(16).padStart(2, "0");
  return "0x" + s + (bytes.length > n ? "…" : "");
}

const spaced = (bytes: Uint8Array, from: number, to: number): string =>
  Array.from(bytes.slice(from, to), (b) => b.toString(16).padStart(2, "0")).join(" ");

/** Short one-line text of a JSON value (grid cells). */
export function oneLine(v: unknown, max = 400): string {
  const s = typeof v === "string" ? v : JSON.stringify(v) ?? "null";
  return s.length > max ? s.slice(0, max) + "…" : s;
}

/** Grid cell of a message's value, given the Decoded / Raw choice. */
export function shownValue(m: KafkaMessage, mode: ShowMode): Shown {
  if (m.value === null) return { state: "tomb", badge: null, text: "∅ tombstone" };
  const d = m.decoded;
  if (!d) {
    const t = m.value.trim();
    const json = (t.startsWith("{") || t.startsWith("[")) && isJson(t);
    return { state: "plain", badge: json ? { text: "JSON", tone: "muted" } : null, text: m.value };
  }
  const hex = hexOf(rawBytes(m.value), 24);
  if (mode === "raw") return { state: "raw", badge: { text: "raw", tone: "muted" }, text: hex };
  if (d.json !== undefined && !d.error) {
    const v = d.version !== undefined ? ` · v${d.version}` : ` · id ${d.schemaId}`;
    return { state: "ok", badge: { text: formatLabel(d.format) + v, tone: "ok" }, text: oneLine(d.json) };
  }
  switch (d.error) {
    case "unknownId":
      return { state: "unknown", badge: { text: `raw · id ${d.schemaId}?`, tone: "warn" }, text: hex };
    case "decode":
      return { state: "bad", badge: { text: "raw · decode error", tone: "bad" }, text: hex };
    case "auth":
      return { state: "auth", badge: { text: "raw · registry denied", tone: "warn" }, text: hex };
    case "schema":
      return { state: "schema", badge: { text: "raw · schema unreadable", tone: "bad" }, text: hex };
    default:
      return { state: "down", badge: { text: "raw · registry offline", tone: "warn" }, text: hex };
  }
}

function isJson(t: string): boolean {
  try {
    JSON.parse(t);
    return true;
  } catch {
    return false;
  }
}

/** The detail panel's explanation when a framed value could not be decoded (null when it was). */
export function decodeReason(d: KafkaDecoded | undefined, size: number): { text: string; tone: Tone } | null {
  if (!d || (d.json !== undefined && !d.error)) return null;
  switch (d.error) {
    case "unknownId":
      return { text: `Schema id ${d.schemaId} isn’t in the registry: deleted, or written against another registry. Showing the bytes.`, tone: "warn" };
    case "decode":
      return { text: d.detail || `These ${size} bytes don’t match schema id ${d.schemaId}.`, tone: "bad" };
    case "auth":
      return { text: `The registry refused the request for schema id ${d.schemaId}: ${d.detail ?? "check the registry credentials"}. Showing the bytes.`, tone: "warn" };
    case "schema":
      return { text: `Schema id ${d.schemaId} could not be read here: ${d.detail ?? ""}`, tone: "bad" };
    default:
      return { text: `The registry didn’t answer and schema id ${d.schemaId} isn’t cached yet. Showing the bytes. Retry decodes in place.`, tone: "warn" };
  }
}

/** Plain-text note for an unframed value when a registry is set up. */
export function plainReason(value: string): string {
  const first = value.trim().charAt(0);
  const shown = first === "{" || first === "[" ? `“${first}”` : "not 0x00";
  return `Not registry-encoded: the first byte is ${shown}, so the value is shown as text, as before.`;
}

export interface WirePart {
  bytes: string;
  what: string;
  kind: "magic" | "id" | "index" | "body";
}

/** The wire-format strip of a framed value: magic byte, id, (Protobuf message index), body. */
export function wireParts(d: KafkaDecoded, bytes: Uint8Array): WirePart[] {
  const parts: WirePart[] = [];
  const fmt = d.format ? formatLabel(d.format) : "unknown format";
  if (d.wire === "header") {
    parts.push({ bytes: d.idHeader ?? "header", what: `id ${d.schemaId} in a header`, kind: "id" });
  } else {
    parts.push({ bytes: "00", what: "magic", kind: "magic" });
    parts.push({ bytes: spaced(bytes, 1, d.prefixLen), what: (d.wire === "apicurio" ? "global id " : "schema id ") + d.schemaId, kind: "id" });
  }
  let bodyFrom = d.prefixLen;
  if (d.format === "protobuf" && d.wire === "confluent" && bytes.length > bodyFrom) {
    // The message-index list: a single 0 byte for the first message, otherwise count + indexes (varints).
    let end = bodyFrom;
    const count = bytes[end] ?? 0;
    end += 1;
    if (count !== 0) {
      let items = count >> 1;
      while (items > 0 && end < bytes.length) {
        if ((bytes[end] & 0x80) === 0) items--;
        end++;
      }
    }
    parts.push({ bytes: spaced(bytes, bodyFrom, end), what: "msg index", kind: "index" });
    bodyFrom = end;
  }
  const body = bytes.length - bodyFrom;
  parts.push({ bytes: body > 0 ? spaced(bytes, bodyFrom, Math.min(bytes.length, bodyFrom + 4)) + (body > 4 ? " …" : "") : "—", what: `${fmt} · ${body} byte${body === 1 ? "" : "s"}`, kind: "body" });
  return parts;
}

export interface DiffLine {
  op: " " | "+" | "-";
  t: string;
}

/** Line diff (longest common subsequence); very large inputs fall back to "all removed, all added". */
export function lineDiff(a: string[], b: string[]): DiffLine[] {
  const n = a.length;
  const k = b.length;
  if (n * k > 4_000_000) return [...a.map((t) => ({ op: "-" as const, t })), ...b.map((t) => ({ op: "+" as const, t }))];
  const L: Uint32Array[] = [];
  for (let i = 0; i <= n; i++) L.push(new Uint32Array(k + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = k - 1; j >= 0; j--) L[i][j] = a[i] === b[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < k) {
    if (a[i] === b[j]) {
      out.push({ op: " ", t: a[i] });
      i++;
      j++;
    } else if (L[i + 1][j] >= L[i][j + 1]) out.push({ op: "-", t: a[i++] });
    else out.push({ op: "+", t: b[j++] });
  }
  while (i < n) out.push({ op: "-", t: a[i++] });
  while (j < k) out.push({ op: "+", t: b[j++] });
  return out;
}

/** Avro and JSON Schema texts pretty-printed (registries often store them minified); .proto as is. */
export function prettySchema(text: string, format: string): string {
  if (format === "protobuf") return text;
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return text;
  }
}

/** 1-based line of the member a JSON pointer names in `text` ("" → line 1); null when not found. */
export function pointerLine(text: string, pointer: string): number | null {
  if (pointer === "") return 1;
  const want = pointer
    .split("/")
    .slice(1)
    .map((t) => t.replace(/~1/g, "/").replace(/~0/g, "~"));
  let line = 1;
  let i = 0;
  // Path of the value being scanned; each frame: container kind, current key / index.
  const stack: { kind: "o" | "a"; key: string; idx: number; expectKey: boolean }[] = [];
  const pathNow = (): string[] => stack.map((f) => (f.kind === "o" ? f.key : String(f.idx)));
  const matches = (): boolean => {
    const p = pathNow();
    return p.length === want.length && p.every((x, n) => x === want[n]);
  };
  const readString = (): string | null => {
    let s = "";
    i++;
    while (i < text.length) {
      const c = text[i];
      if (c === "\\") {
        const e = text[i + 1];
        s += e === "n" ? "\n" : e === "t" ? "\t" : e === "u" ? String.fromCharCode(parseInt(text.slice(i + 2, i + 6), 16)) : e;
        i += e === "u" ? 6 : 2;
        continue;
      }
      if (c === '"') {
        i++;
        return s;
      }
      if (c === "\n") line++;
      s += c;
      i++;
    }
    return null;
  };
  while (i < text.length) {
    const c = text[i];
    if (c === "\n") {
      line++;
      i++;
      continue;
    }
    if (c === " " || c === "\t" || c === "\r" || c === ":") {
      i++;
      continue;
    }
    const top = stack[stack.length - 1];
    if (c === '"') {
      if (top && top.kind === "a" && matches()) return line;
      const startLine = line;
      const s = readString();
      if (s === null) return null;
      if (top && top.kind === "o" && top.expectKey) {
        top.key = s;
        top.expectKey = false;
        if (matches()) return startLine;
      }
      continue;
    }
    if (c === "{" || c === "[") {
      if (top && top.kind === "a" && matches()) return line;
      stack.push({ kind: c === "{" ? "o" : "a", key: "", idx: 0, expectKey: c === "{" });
      i++;
      continue;
    }
    if (c === "}" || c === "]") {
      stack.pop();
      i++;
      continue;
    }
    if (c === ",") {
      if (top?.kind === "o") top.expectKey = true;
      else if (top) top.idx++;
      i++;
      continue;
    }
    // A scalar: in an array it is the element at the current index.
    if (top && top.kind === "a" && matches()) return line;
    while (i < text.length && !/[\s,\]}]/.test(text[i])) i++;
  }
  return null;
}

/** Top-level fields of the decoded objects, for "Fields as columns" (first seen first, at most `max`). */
export function topFields(msgs: KafkaMessage[], max = 8): string[] {
  const out: string[] = [];
  for (const m of msgs.slice(0, 300)) {
    const j = m.decoded?.json;
    if (!j || typeof j !== "object" || Array.isArray(j)) continue;
    for (const k of Object.keys(j as Record<string, unknown>)) {
      if (!out.includes(k)) out.push(k);
      if (out.length >= max) return out;
    }
  }
  return out;
}

/** A field's cell text in "Fields as columns". */
export function fieldCell(m: KafkaMessage, field: string): { text: string; nul: boolean; num: boolean } {
  const j = m.decoded?.json as Record<string, unknown> | undefined;
  if (!j || typeof j !== "object" || !(field in j)) return { text: "—", nul: true, num: false };
  const v = j[field];
  if (v === null) return { text: "null", nul: true, num: false };
  const num = typeof v === "number" || (typeof v === "string" && /^-?\d+(?:\.\d+)?$/.test(v));
  return { text: oneLine(v, 200), nul: false, num };
}

/** "payment-confirmed-value v7 · id 1043" for the detail panel / confirmations. */
export function schemaLabel(d: KafkaDecoded): string {
  if (d.subject) return `${d.subject}${d.version !== undefined ? " v" + d.version : ""} · id ${d.schemaId}`;
  return `id ${d.schemaId}`;
}

/** Compatibility chip suffix. */
export function compatSource(source: string): string {
  return source === "subject" ? "· set on subject" : source === "global" ? "· global default" : "";
}
