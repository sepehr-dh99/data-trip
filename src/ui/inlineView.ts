// v0.21: the DOM of an inline result block (board Y, "Results under statements"): header (collapse ▾ / ▸, title,
// meta, Open in results ⤢, close ✕) and body (a compact read-only grid of the first rows with its footer, the error
// with its help / AI buttons, or "N rows affected"). Built once per result; editor.ts shows the element as a
// CodeMirror block widget and console.ts decides what goes in it. Texts come from inlineResults.ts.
import type { Cell, ColumnMeta } from "../types";
import { copyText, h, icon } from "./dom";
import { selRect, selectionTsv } from "./gridSelection";
import type { GridPos } from "./gridSelection";
import { cellLabel, columnKind, isNumericType } from "./inlineResults";
import { getSettings } from "./settings";
import { toast } from "./toast";
import "../styles/inline.css";

export interface InlineBlockSpec {
  /** Unique per result: the widget compares it (a new id = a new block DOM). */
  id: number;
  kind: "rows" | "ok" | "err" | "released" | "running";
  title: string;
  meta: string;
  columns?: ColumnMeta[];
  /** The rows shown (already capped to Settings › Console › Rows shown inline). */
  rows?: Cell[][];
  footer?: string;
  /** ok / released / running: the body line. */
  message?: string;
  /** err: the error text. */
  error?: string;
  /** err: buttons under the error (help article, Fix with AI, Go to error, Reconnect). */
  extras?: (HTMLElement | null)[];
  collapsed?: boolean;
  onOpen?: () => void;
  onClose: () => void;
  onRunAgain?: () => void;
}

const IS_MAC = /Mac/.test(navigator.userAgent);

/** Builds a block. The element is reused for as long as the result lives (collapse state is kept on it). */
export function buildInlineBlock(spec: InlineBlockSpec): HTMLElement {
  const body = h("div", { class: "ir-body" });
  const chev = h("button", { class: "ir-chev", type: "button", "aria-label": "Collapse result", "aria-expanded": "true", title: "Collapse" }, "▾");
  const meta = h("span", { class: "ir-meta" }, spec.meta);
  const head = h(
    "div",
    { class: "ir-head" },
    chev,
    h("b", { class: "ir-title", title: spec.title }, spec.kind === "err" ? "Error" : spec.title),
    meta,
    h("span", { class: "ir-spin spinner", "aria-hidden": "true" }),
    h("div", { class: "spacer" }),
  );
  if (spec.kind === "released" && spec.onRunAgain) {
    const run = spec.onRunAgain;
    head.appendChild(h("button", { class: "ir-pill", type: "button", title: "Run the statement again on this console's session", onclick: () => run() }, icon("refresh", 12), "Run again"));
  } else if (spec.onOpen && spec.kind !== "err" && spec.kind !== "running") {
    const open = spec.onOpen;
    head.appendChild(h("button", { class: "ir-pill", type: "button", title: "Show this result in the result panel (all rows, export, value viewer, paging)", onclick: () => open() }, "Open in results ⤢"));
  }
  head.appendChild(h("button", { class: "ir-x", type: "button", "aria-label": "Close result", title: "Close (until the statement runs again)", onclick: () => spec.onClose() }, "✕"));

  const el = h("div", { class: `ir ir-${spec.kind}`, contenteditable: "false", role: "group", "aria-label": spec.kind === "err" ? "Error" : `Result: ${spec.title}`, dataset: { resultId: String(spec.id) } }, head, body);
  const setCollapsed = (on: boolean): void => {
    el.classList.toggle("collapsed", on);
    chev.textContent = on ? "▸" : "▾";
    chev.setAttribute("aria-expanded", String(!on));
    chev.setAttribute("aria-label", on ? "Expand result" : "Collapse result");
    chev.title = on ? "Expand" : "Collapse";
  };
  chev.addEventListener("click", () => setCollapsed(!el.classList.contains("collapsed")));
  // a click on the header (not on its buttons) toggles too
  head.addEventListener("dblclick", (e) => {
    if (!(e.target instanceof HTMLElement) || e.target.closest("button")) return;
    setCollapsed(!el.classList.contains("collapsed"));
  });

  if (spec.kind === "rows") body.appendChild(gridEl(spec.columns ?? [], spec.rows ?? [], spec.footer ?? ""));
  else if (spec.kind === "err") {
    body.appendChild(h("div", { class: "ir-error", role: "alert" }, spec.error ?? ""));
    const extras = (spec.extras ?? []).filter((x): x is HTMLElement => x !== null);
    if (extras.length) body.appendChild(h("div", { class: "ir-actions" }, extras));
  } else body.appendChild(h("div", { class: "ir-msg" }, spec.message ?? ""));
  setCollapsed(spec.collapsed === true);
  return el;
}

/** Running state of an existing block: dimmed, "Running…" in the meta, spinner. */
export function setInlineRunning(el: HTMLElement, on: boolean): void {
  const meta = el.querySelector<HTMLElement>(".ir-meta");
  if (on && !el.classList.contains("ir-busy")) {
    el.classList.add("ir-busy");
    if (meta) {
      meta.dataset.text = meta.textContent ?? "";
      meta.textContent = "Running…";
    }
  } else if (!on && el.classList.contains("ir-busy")) {
    el.classList.remove("ir-busy");
    if (meta && meta.dataset.text !== undefined) {
      meta.textContent = meta.dataset.text;
      delete meta.dataset.text;
    }
  }
}

/** A plain read-only table of the first rows (no virtualization: the rows are capped) with cell selection and copy. */
function gridEl(columns: ColumnMeta[], rows: Cell[][], footer: string): HTMLElement {
  const nullText = getSettings().results.nullText;
  const kinds = columns.map((c) => columnKind(c.name, c.typeName));
  const nums = columns.map((c) => isNumericType(c.typeName));
  const head = h(
    "tr",
    null,
    columns.map((c, i) => h("th", { class: nums[i] ? "num" : "", title: `${c.name} — ${c.typeName}` }, c.name)),
  );
  const cells: HTMLElement[][] = [];
  const trs = rows.map((r) => {
    const line: HTMLElement[] = [];
    const tr = h(
      "tr",
      null,
      columns.map((_, i) => {
        const v = r[i] ?? null;
        const kind = v === null ? " null" : typeof v === "boolean" ? " k-bool" : " k-" + kinds[i];
        const full = v === null ? "" : String(v);
        const td = h("td", { class: "ir-cell" + kind + (nums[i] ? " num" : ""), title: full.length > 40 ? full.slice(0, 2000) : null }, cellLabel(v, nullText));
        line.push(td);
        return td;
      }),
    );
    cells.push(line);
    return tr;
  });
  const table = h("table", { class: "ir-table" }, h("thead", null, head), h("tbody", null, trs));
  const scroll = h("div", { class: "ir-scroll", tabindex: "0", role: "grid", "aria-label": "Rows", "aria-rowcount": String(rows.length) }, table);

  // ---- selection (one rectangle, like the main grid) and copy as TSV
  let anchor: GridPos | null = null;
  let headPos: GridPos | null = null;
  const paint = (): void => {
    const sel = selRect(anchor, headPos);
    cells.forEach((line, r) =>
      line.forEach((td, c) => {
        const on = !!sel && r >= sel.r0 && r <= sel.r1 && c >= sel.c0 && c <= sel.c1;
        if (td.classList.contains("sel") !== on) td.classList.toggle("sel", on);
      }),
    );
  };
  const posOf = (t: EventTarget | null): GridPos | null => {
    if (!(t instanceof HTMLElement)) return null;
    const td = t.closest("td");
    if (!td) return null;
    const tr = td.parentElement as HTMLTableRowElement;
    const r = trs.indexOf(tr);
    const c = cells[r]?.indexOf(td) ?? -1;
    return r >= 0 && c >= 0 ? { r, c } : null;
  };
  scroll.addEventListener("mousedown", (e) => {
    const p = posOf(e.target);
    if (!p || e.button !== 0) return;
    e.preventDefault();
    if (e.shiftKey && anchor) headPos = p;
    else anchor = headPos = p;
    paint();
    scroll.focus({ preventScroll: true });
    const move = (ev: MouseEvent): void => {
      const q = posOf(document.elementFromPoint(ev.clientX, ev.clientY));
      if (q && (q.r !== headPos?.r || q.c !== headPos?.c)) {
        headPos = q;
        paint();
      }
    };
    const up = (): void => {
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mouseup", up);
    };
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up);
  });
  scroll.addEventListener("keydown", (e) => {
    const mod = IS_MAC ? e.metaKey : e.ctrlKey;
    if (mod && !e.altKey && e.code === "KeyC") {
      const sel = selRect(anchor, headPos);
      if (!sel) return;
      e.preventDefault();
      e.stopPropagation();
      const text = selectionTsv(sel, columns.map((c) => c.name), (r, c) => rows[r]?.[c] ?? null, e.shiftKey);
      void copyText(text).then(() => toast(`Copied ${sel.r1 - sel.r0 + 1} × ${sel.c1 - sel.c0 + 1}`, "ok"));
    } else if (mod && !e.altKey && !e.shiftKey && e.code === "KeyA" && rows.length && columns.length) {
      e.preventDefault();
      e.stopPropagation();
      anchor = { r: 0, c: 0 };
      headPos = { r: rows.length - 1, c: columns.length - 1 };
      paint();
    } else if (e.key === "Escape" && anchor) {
      e.stopPropagation();
      anchor = headPos = null;
      paint();
    }
  });
  scroll.addEventListener("blur", () => {
    if (!anchor) return;
    anchor = headPos = null;
    paint();
  });
  return h("div", { class: "ir-grid" }, scroll, h("div", { class: "ir-foot" }, footer));
}
