// v0.24 (board AD) — small DOM pieces of the topic tab's registry decoding: badges, the wire-format strip, the
// "why raw" note and the Decoded / Raw bytes segmented control. Pure logic lives in registryView.ts.
import "../styles/registry.css";
import { h } from "./dom";
import type { Badge, Tone, WirePart } from "./registryView";

export function badgeEl(b: Badge): HTMLElement {
  return h("span", { class: "sr-badge " + b.tone }, b.text);
}

export function wireStrip(parts: WirePart[]): HTMLElement {
  return h(
    "div",
    { class: "sr-wire", "aria-label": "Wire format" },
    parts.map((p) => h("span", { class: "sr-wp " + p.kind, title: `${p.bytes} — ${p.what}` }, h("span", { class: "mono b" }, p.bytes), h("span", { class: "w" }, p.what))),
  );
}

export function noteEl(text: string, tone: Tone): HTMLElement {
  return h("div", { class: "sr-reason " + tone, role: "note" }, text);
}

/** A small segmented control (role radiogroup). */
export function miniSeg<T extends string>(label: string, opts: [T, string][], cur: T, set: (v: T) => void, cls = "kf-seg"): HTMLElement {
  return h(
    "div",
    { class: cls, role: "radiogroup", "aria-label": label },
    opts.map(([v, t]) =>
      h("button", { type: "button", class: (cls === "kf-seg" ? "kf-seg-btn" : "kf-mini-btn") + (v === cur ? " on" : ""), role: "radio", "aria-checked": String(v === cur), onclick: () => v !== cur && set(v) }, t),
    ),
  );
}

/** Hex dump of bytes: "0000  00 00 04 13 …  |....|", 16 per line, at most `max` bytes. */
export function hexDumpBytes(bytes: Uint8Array, max = 4096): string {
  const lines: string[] = [];
  const n = Math.min(bytes.length, max);
  for (let i = 0; i < n; i += 16) {
    const chunk = bytes.slice(i, Math.min(n, i + 16));
    const hex = Array.from(chunk, (b) => b.toString(16).padStart(2, "0")).join(" ");
    const ascii = Array.from(chunk, (b) => (b >= 32 && b < 127 ? String.fromCharCode(b) : ".")).join("");
    lines.push(`${i.toString(16).padStart(8, "0")}  ${hex.padEnd(47, " ")}  |${ascii}|`);
  }
  if (bytes.length > n) lines.push(`… ${bytes.length - n} more bytes`);
  return lines.join("\n");
}
