// ALL CodeMirror usage lives here, behind the small SqlEditor interface.
import { Compartment, EditorState, Prec, StateEffect, StateField } from "@codemirror/state";
import type { Extension, Transaction, TransactionSpec } from "@codemirror/state";
import {
  Decoration,
  EditorView,
  GutterMarker,
  drawSelection,
  gutter,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
  placeholder,
  WidgetType,
} from "@codemirror/view";
import { defaultKeymap, history, historyKeymap, indentWithTab, isolateHistory, redo, toggleComment, undo } from "@codemirror/commands";
import { highlightSelectionMatches, openSearchPanel, searchKeymap } from "@codemirror/search";
import { autocompletion, closeBrackets, closeBracketsKeymap, completionKeymap } from "@codemirror/autocomplete";
import type { Completion, CompletionContext, CompletionResult } from "@codemirror/autocomplete";
import { HighlightStyle, StreamLanguage, bracketMatching, indentOnInput, syntaxHighlighting } from "@codemirror/language";
import { MSSQL, MySQL, PostgreSQL, SQLite, sql } from "@codemirror/lang-sql";
import { tags as t } from "@lezer/highlight";
import { resplitStatements, splitStatements, statementAt } from "../sqlsplit";
import type { SplitOptions, Statement } from "../sqlsplit";
import { activeRunStmt, layoutRunStmts, runMarkerAt } from "./runGutter";
import type { RawRunStmt, RunLayout } from "./runGutter";
import { findAnchor, normSql, relocateAnchors, statementFor } from "./inlineResults";
import type { ChangedRange, InlineAnchor } from "./inlineResults";
import type { Driver } from "../types";
import { filterCompletions, quoteIfNeeded, splitOptionsFor, statementColumns } from "./sqlutil";
import { sectionedKeyword } from "./keywordSection";
import { codeMirrorKey, matchAction, shortcutLabel } from "./keymap";
import { onSettingsChange } from "./settings";
import { REDIS_COMMANDS, redisLinesAt, splitRedisLines } from "./redis";
import { CONSUME_FLAGS, KAFKA_COMMANDS, PRODUCE_FIELDS } from "./kafka";
import { aiEditorExtension } from "./aiEditor";
import { opsEditorExtension } from "./opsEditor";
import { refPathBefore } from "./federation";
import { ViewPlugin, hoverTooltip } from "@codemirror/view";
import type { DecorationSet, ViewUpdate } from "@codemirror/view";

export interface EditorOptions {
  doc?: string;
  driver: Driver;
  /** Kafka consoles: topic / group names for completion (read lazily on every keystroke). */
  kafkaNames?: () => { topics: string[]; groups: string[] };
  onRun: () => void;
  onRunAll: () => void;
  onChange?: () => void;
  /** The caret / selection moved (restore-on-launch keeps the cursor position). */
  onCursor?: () => void;
  /** Ask AI shortcut (⌘I) pressed in the editor (CodeMirror binds Mod-I itself otherwise). */
  onAskAi?: () => void;
}

export interface Runnable {
  text: string;
  from: number;
  to: number;
}

const DIALECTS = { postgres: PostgreSQL, mysql: MySQL, sqlite: SQLite, mssql: MSSQL } as const;

// ---- Redis: plain-text mode with a tinted command word and command-name completion.

interface RedisStreamState {
  first: boolean;
}
interface StreamLike {
  sol(): boolean;
  eatSpace(): boolean;
  match(re: RegExp): RegExpMatchArray | boolean | null;
  next(): string | void;
}

/** One line = one command: comment lines (# or //), the command word, quoted strings and numbers. */
const redisStream = {
  name: "redis",
  startState: (): RedisStreamState => ({ first: true }),
  token(stream: StreamLike, state: RedisStreamState): string | null {
    if (stream.sol()) state.first = true;
    if (stream.eatSpace()) return null;
    if (state.first && (stream.match(/^#.*/) || stream.match(/^\/\/.*/))) return "comment";
    if (state.first && stream.match(/^[A-Za-z_][\w.]*/)) {
      state.first = false;
      return "typeName";
    }
    state.first = false;
    if (stream.match(/^"(?:[^"\\]|\\.)*"?/) || stream.match(/^'(?:[^'\\]|\\.)*'?/)) return "string";
    if (stream.match(/^-?\d+(?:\.\d+)?(?=\s|$)/)) return "number";
    if (stream.match(/^[^\s"']+/)) return null;
    stream.next();
    return null;
  },
};

const REDIS_COMPLETIONS = REDIS_COMMANDS.map((c) => ({
  label: c.name,
  detail: c.group,
  type: "keyword",
  info: () => {
    const box = document.createElement("div");
    box.className = "rd-sig";
    const head = document.createElement("b");
    head.textContent = c.name;
    box.append(head, document.createTextNode(c.sig.slice(c.name.length)));
    return box;
  },
}));

interface CompletionCtxLike {
  state: { doc: { lineAt(pos: number): { from: number; text: string } } };
  pos: number;
  explicit: boolean;
}

/** Completes the command word at the start of a line (case-insensitive: CodeMirror's matcher ignores case). */
function redisCompletionSource(ctx: CompletionCtxLike): { from: number; options: typeof REDIS_COMPLETIONS; validFor: RegExp } | null {
  const line = ctx.state.doc.lineAt(ctx.pos);
  const before = line.text.slice(0, ctx.pos - line.from);
  const m = /^\s*([A-Za-z][\w.]*)?$/.exec(before);
  if (!m) return null;
  const word = m[1] ?? "";
  if (!word && !ctx.explicit) return null;
  return { from: ctx.pos - word.length, options: REDIS_COMPLETIONS, validFor: /^[\w.]*$/ };
}


// ---- Kafka: line-based command language, plain text with a tinted command word / flags and completion
// for commands, sub-commands, flags and the topic / group names of the cached cluster overview.

const kafkaStream = {
  name: "kafka",
  startState: (): RedisStreamState => ({ first: true }),
  token(stream: StreamLike, state: RedisStreamState): string | null {
    if (stream.sol()) state.first = true;
    if (stream.eatSpace()) return null;
    if (state.first && (stream.match(/^#.*/) || stream.match(/^\/\/.*/))) return "comment";
    if (state.first && stream.match(/^[A-Za-z_][\w]*/)) {
      state.first = false;
      return "typeName";
    }
    state.first = false;
    if (stream.match(/^--[\w-]+/)) return "keyword";
    if (stream.match(/^(?:key|value|partition|partitions|replication|header\.[^\s=]+)(?==)/)) return "keyword";
    if (stream.match(/^"(?:[^"\\]|\\.)*"?/) || stream.match(/^'(?:[^'\\]|\\.)*'?/)) return "string";
    if (stream.match(/^-?\d+(?:\.\d+)?(?=\s|$)/)) return "number";
    if (stream.match(/^[^\s"']+/)) return null;
    stream.next();
    return null;
  },
};

interface KOption {
  label: string;
  detail: string;
  type: string;
  info: () => HTMLElement;
}

const kInfo = (text: string, head = ""): (() => HTMLElement) => () => {
  const box = document.createElement("div");
  box.className = "rd-sig";
  if (head) {
    const b = document.createElement("b");
    b.textContent = head;
    box.append(b, document.createTextNode(text.slice(head.length)));
  } else box.textContent = text;
  return box;
};

const KAFKA_CMD_OPTIONS: KOption[] = KAFKA_COMMANDS.map((c) => ({ label: c.name, detail: c.detail, type: "keyword", info: kInfo(c.sig, c.name) }));
const KAFKA_FLAG_OPTIONS: KOption[] = CONSUME_FLAGS.map((f) => ({ label: f.name, detail: f.detail, type: "property", info: kInfo(f.name + " — " + f.detail) }));
const KAFKA_FIELD_OPTIONS: KOption[] = PRODUCE_FIELDS.map((f) => ({ label: f.name, detail: f.detail, type: "property", info: kInfo(f.name + " — " + f.detail) }));
const KAFKA_CREATE_OPTIONS: KOption[] = [
  { label: "partitions=", detail: "partition count", type: "property", info: kInfo("partitions=<n>") },
  { label: "replication=", detail: "replication factor", type: "property", info: kInfo("replication=<n>") },
];
const kWord = (label: string, detail: string): KOption => ({ label, detail, type: "keyword", info: kInfo(`${label} — ${detail}`) });

function kafkaCompletionSource(names: () => { topics: string[]; groups: string[] }) {
  return (ctx: CompletionCtxLike): { from: number; options: KOption[]; validFor: RegExp } | null => {
    const line = ctx.state.doc.lineAt(ctx.pos);
    const before = line.text.slice(0, ctx.pos - line.from);
    const word = /(\S*)$/.exec(before)?.[1] ?? "";
    const head = before.slice(0, before.length - word.length);
    const toks = head.trim() ? head.trim().split(/\s+/) : [];
    if (toks.length === 0 && !word && !ctx.explicit) return null;
    if (/^\s*(#|\/\/)/.test(before)) return null;
    const n = names();
    const topics = (): KOption[] => n.topics.map((t) => ({ label: t, detail: "topic", type: "variable", info: kInfo(t) }));
    const groups = (): KOption[] => n.groups.map((g) => ({ label: g, detail: "group", type: "variable", info: kInfo(g) }));
    let options: KOption[] = [];
    const cmd = (toks[0] ?? "").toLowerCase();
    if (toks.length === 0) options = KAFKA_CMD_OPTIONS;
    else if (cmd === "describe") {
      if (toks.length === 1) options = [kWord("topic", "describe a topic"), kWord("group", "describe a consumer group")];
      else if (toks.length === 2) options = toks[1].toLowerCase() === "group" ? groups() : toks[1].toLowerCase() === "topic" ? topics() : [];
    } else if (cmd === "create" || cmd === "delete") {
      if (toks.length === 1) options = [kWord("topic", cmd + " a topic")];
      else if (toks.length === 2 && cmd === "delete") options = topics();
      else if (toks.length >= 3 && cmd === "create") options = KAFKA_CREATE_OPTIONS;
    } else if (cmd === "consume") {
      const prev = toks[toks.length - 1].toLowerCase();
      if (toks.length === 1) options = topics();
      else if (/^--(partition|limit|offset|from-timestamp|key-contains|value-contains)$/.test(prev)) options = [];
      else options = KAFKA_FLAG_OPTIONS;
    } else if (cmd === "produce") {
      options = toks.length === 1 ? topics() : KAFKA_FIELD_OPTIONS;
    }
    if (!options.length) return null;
    return { from: ctx.pos - word.length, options, validFor: /^[\w.\-=:]*$/ };
  };
}

const KAFKA_PLACEHOLDER = "Write Kafka commands, one per line — e.g. consume orders.v2 --latest --limit 20. Ctrl/Cmd+Enter runs the line under the cursor.";

const splitOptsFor = splitOptionsFor;

// Syntax colors from the spec (C3): keywords #ff7088, strings #8fd9a8, comments #6e6e76.
const highlight = HighlightStyle.define([
  { tag: [t.keyword, t.operatorKeyword], color: "var(--syn-keyword)", fontWeight: "500" },
  { tag: [t.typeName, t.standard(t.name), t.function(t.variableName), t.function(t.propertyName)], color: "var(--syn-type)" },
  { tag: [t.string, t.special(t.string)], color: "var(--syn-string)" },
  { tag: [t.number, t.bool, t.null], color: "var(--syn-number)" },
  { tag: [t.comment, t.lineComment, t.blockComment], color: "var(--syn-comment)" },
  { tag: [t.punctuation, t.operator, t.paren, t.bracket], color: "var(--syn-punct)" },
  { tag: t.special(t.name), color: "var(--syn-number)" },
]);

const theme = EditorView.theme(
  {
    "&": { height: "100%", backgroundColor: "transparent", color: "var(--syn-text, var(--text-code))", fontSize: "var(--editor-font-size, 13px)" },
    "&.cm-focused": { outline: "none" },
    ".cm-scroller": {
      fontFamily: "var(--editor-font, var(--font-mono))",
      lineHeight: "var(--editor-line-height, 22px)",
      fontVariantLigatures: "var(--editor-ligatures, normal)",
      overflow: "auto",
    },
    ".cm-content": { caretColor: "var(--accent)", padding: "8px 0" },
    ".cm-line": { padding: "0 20px 0 12px" },
    ".cm-cursor, .cm-dropCursor": { borderLeftColor: "var(--accent)", borderLeftWidth: "2px" },
    ".cm-gutters": {
      backgroundColor: "transparent",
      color: "var(--text-gutter)",
      border: "none",
    },
    // 58px gutter, numbers right-aligned with 20px before the code (spec)
    ".cm-lineNumbers .cm-gutterElement": { boxSizing: "border-box", minWidth: "46px", padding: "0 6px 0 8px", textAlign: "right" },
    ".cm-runGutter": { width: "26px" },
    ".cm-runGutter .cm-gutterElement": { display: "flex", alignItems: "center", justifyContent: "center", padding: "0" },
    ".cm-run-active": { backgroundColor: "rgba(255, 255, 255, 0.045)" },
    ".cm-activeLine": { backgroundColor: "var(--editor-active-line)" },
    ".cm-activeLineGutter": { backgroundColor: "var(--editor-active-line)", color: "var(--text-3)" },
    ".cm-selectionBackground": { backgroundColor: "var(--accent-sel-blur) !important" },
    "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground": {
      backgroundColor: "var(--accent-sel) !important",
    },
    ".cm-selectionMatch": { backgroundColor: "rgba(255, 255, 255, 0.07)" },
    ".cm-matchingBracket": { backgroundColor: "rgba(255, 255, 255, 0.08)", outline: "1px solid rgba(255, 112, 136, 0.55)" },
    ".cm-placeholder": { color: "var(--text-4)" },
    ".cm-tooltip": {
      border: "none",
      borderRadius: "12px",
      background: "var(--menu-bg)",
      backdropFilter: "var(--float-blur)",
      boxShadow: "var(--float-shadow), 0 16px 40px rgba(0, 0, 0, 0.35)",
      overflow: "hidden",
      color: "var(--text)",
    },
    ".cm-tooltip.cm-tooltip-autocomplete > ul": {
      fontFamily: "var(--font-mono)",
      fontSize: "12.5px",
      maxHeight: "260px",
      padding: "4px",
    },
    ".cm-tooltip.cm-tooltip-autocomplete > ul > li": { borderRadius: "8px", padding: "3px 10px" },
    ".cm-tooltip-autocomplete ul li[aria-selected]": {
      background: "var(--raised)",
      color: "var(--text)",
    },
    ".cm-completionDetail": { color: "var(--text-3)", fontStyle: "normal", marginLeft: "10px" },
    ".cm-completionMatchedText": { textDecoration: "none", color: "var(--accent-text)" },
    ".cm-panels": { background: "var(--solid-pop)", color: "var(--text)", borderColor: "var(--hair)" },
    ".cm-panels input, .cm-panels button": { fontFamily: "var(--font-ui)" },
    ".cm-panels input": { background: "var(--fill)", border: "none", borderRadius: "999px", padding: "3px 10px", color: "var(--text)" },
    ".cm-panels button": { background: "var(--fill)", backgroundImage: "none", border: "none", borderRadius: "999px", padding: "3px 10px", color: "var(--text)" },
    ".cm-searchMatch": { backgroundColor: "rgba(255, 197, 107, 0.18)", outline: "1px solid rgba(255, 197, 107, 0.4)" },
    ".cm-searchMatch.cm-searchMatch-selected": { backgroundColor: "rgba(255, 26, 60, 0.3)" },
  },
  { dark: true },
);

// ---- Run gutter: a ▶ on the first line of every statement (one per command line for Redis / Kafka). The
// statement under the caret gets a soft line highlight and an accent-colored ▶.
// v0.20: the ▶ sits on the statement's first line that is not only comment (runGutter.ts) and the statements are
// re-split incrementally after an edit (`resplitStatements`): only the text the edit can affect is scanned again.

interface RunState {
  driver: Driver;
  /** The splitter's statements (SQL drivers; empty for Redis / Kafka), kept for the incremental re-split. */
  raw: Statement[];
  layout: RunLayout;
  /** Index into layout.stmts of the statement holding the caret, or -1. */
  active: number;
}

const setRunDriver = StateEffect.define<Driver>();

function isLineBased(driver: Driver): boolean {
  return driver === "redis" || driver === "kafka";
}

function runLayout(state: EditorState, driver: Driver, raw: Statement[]): RunLayout {
  const doc = state.doc;
  const list: RawRunStmt[] = isLineBased(driver)
    ? splitRedisLines(doc.toString()).map((l) => ({ text: l.text, from: l.from, to: l.to, reach: l.to, content: l.from }))
    : raw.map((x) => ({ text: x.text, from: x.start, to: x.end, reach: x.endWithTerminator, content: x.contentStart }));
  return layoutRunStmts(list, (pos) => doc.lineAt(Math.min(pos, doc.length)));
}

function activeStmt(state: EditorState, layout: RunLayout): number {
  const head = state.selection.main.head;
  return activeRunStmt(layout.stmts, head, state.doc.lineAt(head).to);
}

function fullRunState(state: EditorState, driver: Driver): RunState {
  const raw = isLineBased(driver) ? [] : splitStatements(state.doc.toString(), splitOptsFor(driver));
  const layout = runLayout(state, driver, raw);
  return { driver, raw, layout, active: activeStmt(state, layout) };
}

function makeRunField(initial: Driver): StateField<RunState> {
  return StateField.define<RunState>({
    create(state: EditorState): RunState {
      return fullRunState(state, initial);
    },
    update(v: RunState, tr: Transaction): RunState {
      let driver = v.driver;
      for (const e of tr.effects) if (e.is(setRunDriver)) driver = e.value;
      if (driver !== v.driver) return fullRunState(tr.state, driver);
      if (tr.docChanged) {
        if (isLineBased(driver)) return fullRunState(tr.state, driver);
        // one span covering every changed range of the transaction
        let fromA = -1;
        let toA = 0;
        let toB = 0;
        tr.changes.iterChangedRanges((fa: number, ta: number, _fb: number, tb: number) => {
          if (fromA < 0) fromA = fa;
          toA = ta;
          toB = tb;
        });
        if (fromA < 0) return fullRunState(tr.state, driver);
        const raw = resplitStatements(v.raw, tr.state.doc.toString(), { fromA, toA, fromB: fromA, toB }, splitOptsFor(driver));
        const layout = runLayout(tr.state, driver, raw);
        return { driver, raw, layout, active: activeStmt(tr.state, layout) };
      }
      if (tr.selection) {
        const active = activeStmt(tr.state, v.layout);
        return active === v.active ? v : { ...v, active };
      }
      return v;
    },
  });
}

class RunMarker extends GutterMarker {
  constructor(private readonly on: boolean) {
    super();
  }
  eq(other: GutterMarker): boolean {
    return other instanceof RunMarker && other.on === this.on;
  }
  toDOM(): Node {
    const el = document.createElement("span");
    el.className = "cm-run-btn" + (this.on ? " on" : "");
    el.title = `Run statement ${shortcutLabel("runStatement")} · ${/Mac/.test(navigator.userAgent) ? "⌥" : "Alt+"}click: new result tab`;
    el.innerHTML = '<svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M2 1.2v7.6L8.6 5z" fill="currentColor"/></svg>';
    return el;
  }
}
const RUN_OFF = new RunMarker(false);
const RUN_ON = new RunMarker(true);

interface RunHolder {
  cb: ((r: Runnable, opts: { newTab: boolean }) => void) | null;
}

function runGutterExtensions(field: StateField<RunState>, holder: RunHolder): Extension {
  return [
    field,
    gutter({
      class: "cm-runGutter",
      renderEmptyElements: false,
      lineMarker(view: EditorView, line: { from: number }): GutterMarker | null {
        const st = view.state.field(field);
        const m = runMarkerAt(st.layout, st.active, line.from);
        if (!m) return null;
        return m.on ? RUN_ON : RUN_OFF;
      },
      lineMarkerChange: (u: { docChanged: boolean; selectionSet: boolean; transactions: readonly Transaction[] }): boolean =>
        u.docChanged || u.selectionSet || u.transactions.some((tr) => tr.effects.some((e) => e.is(setRunDriver))),
      initialSpacer: (): GutterMarker => RUN_OFF,
      domEventHandlers: {
        mousedown(view: EditorView, line: { from: number }, event: Event): boolean {
          const st = view.state.field(field);
          const m = runMarkerAt(st.layout, st.active, line.from);
          if (!m) return false;
          const s = st.layout.stmts[m.index];
          event.preventDefault();
          view.dispatch({ selection: { anchor: s.content }, scrollIntoView: true });
          view.focus();
          if (holder.cb) holder.cb({ text: s.text, from: s.from, to: s.to }, { newTab: (event as MouseEvent).altKey });
          return true;
        },
      },
    }),
    EditorView.decorations.compute([field], (state: EditorState) => {
      const st = state.field(field);
      if (st.active < 0) return Decoration.none;
      const s = st.layout.stmts[st.active];
      const deco = Decoration.line({ class: "cm-run-active" });
      const ranges: ReturnType<typeof deco.range>[] = [];
      const last = state.doc.lineAt(Math.min(s.to, state.doc.length)).number;
      for (let n = state.doc.lineAt(Math.min(s.hlFrom, state.doc.length)).number; n <= last; n++) ranges.push(deco.range(state.doc.line(n).from));
      return Decoration.set(ranges);
    }),
  ];
}

// ---- v0.21: results under statements. Each anchor follows its statement through edits (inlineResults.ts:
// relocateAnchors, with the run field's statements) and, once it has content, is drawn as a block widget after the
// statement's last line. The widget's DOM is the console's element for that result (built once); `eq` compares the
// result id, so typing never rebuilds it — a fade change only toggles a class (`updateDOM`).

/** What an inline block shows: built by the console (inlineView.ts), reused until the result changes. */
export interface InlineContent {
  /** Result id: a new id draws a new block. */
  id: number;
  el: HTMLElement;
  /** Height estimate (px) before the block was measured. */
  estHeight: number;
}

interface InlineEntry extends InlineAnchor {
  content: InlineContent | null;
}

interface InlineState {
  entries: InlineEntry[];
  deco: DecorationSet;
}

/** Adds an anchor, or re-anchors `key` (re-run: fresh again, content kept until the new result arrives). */
const inlineAnchorEffect = StateEffect.define<{ key: number; from: number; to: number; sql: string }>();
const inlineContentEffect = StateEffect.define<{ key: number; content: InlineContent | null }>();
/** Removes one anchor (-1: all of them). */
const inlineRemoveEffect = StateEffect.define<number>();

class InlineWidget extends WidgetType {
  constructor(
    readonly c: InlineContent,
    readonly stale: boolean,
  ) {
    super();
  }
  eq(other: WidgetType): boolean {
    return other instanceof InlineWidget && other.c.id === this.c.id && other.stale === this.stale;
  }
  toDOM(): HTMLElement {
    // A fresh host per draw (CodeMirror owns it); the block itself is the console's element, moved in — never rebuilt.
    const host = document.createElement("div");
    host.className = "ir-host";
    this.c.el.classList.toggle("ir-stale", this.stale);
    host.appendChild(this.c.el);
    return host;
  }
  updateDOM(dom: HTMLElement): boolean {
    if (dom.firstChild !== this.c.el) return false;
    this.c.el.classList.toggle("ir-stale", this.stale);
    return true;
  }
  get estimatedHeight(): number {
    return this.c.estHeight;
  }
  ignoreEvent(): boolean {
    // the block handles its own clicks, keys and selection; the editor's caret never goes into it
    return true;
  }
}

/** One decoration per (content, faded) pair, so rebuilding the set after an edit allocates nothing new. */
const decoCache = new WeakMap<InlineContent, [ReturnType<typeof Decoration.widget> | null, ReturnType<typeof Decoration.widget> | null]>();
function inlineDeco(c: InlineContent, stale: boolean): ReturnType<typeof Decoration.widget> {
  let pair = decoCache.get(c);
  if (!pair) {
    pair = [null, null];
    decoCache.set(c, pair);
  }
  const i = stale ? 1 : 0;
  let d = pair[i];
  if (!d) {
    d = Decoration.widget({ widget: new InlineWidget(c, stale), block: true, side: 1 });
    pair[i] = d;
  }
  return d;
}

function buildInlineDeco(state: EditorState, entries: readonly InlineEntry[]): DecorationSet {
  const doc = state.doc;
  const ranges: { pos: number; from: number; d: ReturnType<typeof Decoration.widget> }[] = [];
  for (const e of entries) {
    if (!e.content) continue;
    ranges.push({ pos: doc.lineAt(Math.min(e.to, doc.length)).to, from: e.from, d: inlineDeco(e.content, e.stale) });
  }
  if (ranges.length === 0) return Decoration.none;
  ranges.sort((a, b) => a.pos - b.pos || a.from - b.from);
  return Decoration.set(ranges.map((r) => r.d.range(r.pos)));
}

function makeInlineField(runField: StateField<RunState>): StateField<InlineState> {
  return StateField.define<InlineState>({
    create: (): InlineState => ({ entries: [], deco: Decoration.none }),
    update(v: InlineState, tr: Transaction): InlineState {
      let entries = v.entries;
      let changed = false;
      if (tr.docChanged && entries.length) {
        const ranges: ChangedRange[] = [];
        tr.changes.iterChangedRanges((fa: number, ta: number) => ranges.push({ fromA: fa, toA: ta }));
        const stmts = tr.state.field(runField).layout.stmts;
        entries = relocateAnchors(entries, stmts, ranges, (p, assoc) => tr.changes.mapPos(p, assoc));
        changed = true;
      }
      for (const e of tr.effects) {
        if (e.is(inlineAnchorEffect)) {
          const a = e.value;
          const len = tr.state.doc.length;
          const from = Math.max(0, Math.min(len, a.from));
          const to = Math.max(from, Math.min(len, a.to));
          const i = entries.findIndex((x) => x.key === a.key);
          // faded right away when the statement was edited after it started running
          const stmts = tr.state.field(runField).layout.stmts;
          const at = statementFor(stmts, from, to);
          const stale = at >= 0 && normSql(stmts[at].text) !== normSql(a.sql);
          const next: InlineEntry = { key: a.key, from, to, sql: a.sql, stale, content: i >= 0 ? entries[i].content : null };
          entries = i >= 0 ? entries.map((x, k) => (k === i ? next : x)) : [...entries, next];
          changed = true;
        } else if (e.is(inlineContentEffect)) {
          const { key, content } = e.value;
          if (entries.some((x) => x.key === key)) {
            entries = entries.map((x) => (x.key === key ? { ...x, content } : x));
            changed = true;
          }
        } else if (e.is(inlineRemoveEffect)) {
          const key = e.value;
          const next = key < 0 ? [] : entries.filter((x) => x.key !== key);
          if (next.length !== entries.length) {
            entries = next;
            changed = true;
          }
        }
      }
      if (!changed) return v;
      return { entries, deco: buildInlineDeco(tr.state, entries) };
    },
    provide: (f: StateField<InlineState>) => EditorView.decorations.from(f, (s: InlineState) => s.deco),
  });
}

let inlineKeys = 0;

// ---- Cross-source helpers: `source.` / `source.db.` / `source.db.schema.` completion, marks of unknown data
// source names with a quick fix.

/** A marked range (the first part of a cross-source reference); `key` is its text, `message` an error to show. */
export interface FedMark {
  from: number;
  to: number;
  key: string;
  message?: string;
}

export interface FedCompletion {
  label: string;
  /** Text inserted instead of the label (quoted names). */
  apply?: string;
  detail?: string;
  type?: string;
  boost?: number;
}

export interface FedHooks {
  /** `path` = the dotted parts before the word being typed (1–3, quotes removed); null result = not ours. */
  complete?(path: { text: string; quoted: boolean }[]): FedCompletion[] | null | Promise<FedCompletion[] | null>;
  /** Ranges to underline in the whole document. */
  marks?(doc: string): FedMark[];
  /** Hover card of a mark (quick actions). */
  tooltip?(m: FedMark): HTMLElement;
}

interface FedHolder {
  hooks: FedHooks | null;
  current: FedMark[];
}

const refreshFed = StateEffect.define<null>();
const FED_MARK = Decoration.mark({ class: "cm-fed-unattached" });

function fedExtensions(holder: FedHolder): Extension {
  const build = (view: EditorView): DecorationSet => {
    const hk = holder.hooks;
    holder.current = [];
    if (!hk?.marks || view.state.doc.length > 500_000) return Decoration.none;
    const ms = hk.marks(view.state.doc.toString()).filter((m) => m.from < m.to && m.to <= view.state.doc.length);
    holder.current = ms;
    return Decoration.set(
      ms.map((m) => FED_MARK.range(m.from, m.to)),
      true,
    );
  };
  const plugin = ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      constructor(view: EditorView) {
        this.decorations = build(view);
      }
      update(u: ViewUpdate): void {
        if (u.docChanged || u.transactions.some((tr: Transaction) => tr.effects.some((e) => e.is(refreshFed)))) this.decorations = build(u.view);
      }
    },
    { decorations: (v: { decorations: DecorationSet }) => v.decorations },
  );
  const tip = hoverTooltip((_view: EditorView, pos: number) => {
    const m = holder.current.find((x) => pos >= x.from && pos <= x.to);
    const make = holder.hooks?.tooltip;
    if (!m || !make) return null;
    return { pos: m.from, end: m.to, above: true, create: () => ({ dom: make(m) }) };
  });
  const source = (ctx: CompletionContext): CompletionResult | null | Promise<CompletionResult | null> => {
    const complete = holder.hooks?.complete;
    if (!complete) return null;
    const line = ctx.state.doc.lineAt(ctx.pos);
    const ref = refPathBefore(ctx.state.sliceDoc(Math.max(line.from, ctx.pos - 400), ctx.pos));
    if (!ref) return null;
    const word = ref.word;
    const finish = (opts: FedCompletion[] | null): CompletionResult | null =>
      opts && opts.length ? { from: ctx.pos - word.length, options: opts as Completion[], validFor: /^[A-Za-z0-9_]*$/ } : null;
    const res = complete(ref.path);
    return res instanceof Promise ? res.then(finish, () => null) : finish(res);
  };
  return [plugin, tip, EditorState.languageData.of(() => [{ autocomplete: source }])];
}

// ---- v0.15: where a statement failed (error position from the driver), underlined with the message on hover.

interface ErrorMark {
  from: number;
  to: number;
  message: string;
}

const setErrorMarkEffect = StateEffect.define<ErrorMark | null>();
const ERROR_MARK = Decoration.mark({ class: "cm-sql-error" });

const errorMarkField = StateField.define<ErrorMark | null>({
  create: (): ErrorMark | null => null,
  update(v: ErrorMark | null, tr: Transaction): ErrorMark | null {
    for (const e of tr.effects) if (e.is(setErrorMarkEffect)) return e.value;
    // any edit clears it (the position no longer matches what ran)
    return v && tr.docChanged ? null : v;
  },
  provide: (f: StateField<ErrorMark | null>) =>
    EditorView.decorations.from(f, (v: ErrorMark | null) => (v ? Decoration.set([ERROR_MARK.range(v.from, v.to)]) : Decoration.none)),
});

function errorMarkExtension(): Extension {
  const tip = hoverTooltip((view: EditorView, pos: number) => {
    const m = view.state.field(errorMarkField, false);
    if (!m || pos < m.from || pos > m.to) return null;
    return {
      pos: m.from,
      end: m.to,
      above: true,
      create: () => {
        const dom = document.createElement("div");
        dom.className = "cm-sql-error-tip";
        dom.textContent = m.message;
        return { dom };
      },
    };
  });
  const look = EditorView.baseTheme({
    ".cm-sql-error": {
      textDecoration: "underline wavy #ff453a",
      textDecorationSkipInk: "none",
      textUnderlineOffset: "3px",
      backgroundColor: "rgba(255, 69, 58, 0.12)",
    },
    ".cm-sql-error-tip": {
      maxWidth: "520px",
      padding: "6px 9px",
      fontSize: "12px",
      lineHeight: "1.45",
      whiteSpace: "pre-wrap",
      color: "#ffb4ae",
    },
  });
  return [errorMarkField, tip, look];
}

export class SqlEditor {
  /** The live view; null while hibernated (v0.15: only the most recently used consoles keep one). */
  private live: EditorView | null;
  /** The editor state (text, undo history, selection, AI / error marks) while hibernated. */
  private saved: EditorState | null = null;
  private savedScroll: { effect: unknown; top: number; left: number } | null = null;
  private parent: HTMLElement;
  private onCursorCb: (() => void) | undefined;
  private lang = new Compartment();
  /** v0.25 (board AB): code insight (codeInsight.ts, loaded lazily); while set it owns schema completion. */
  private insight = new Compartment();
  private schemaOwned = false;
  /** The plain column completion source, created once (CodeMirror matches results to sources by identity). */
  private readonly plainColumnData = [{ autocomplete: (cx: CompletionContext) => this.plainColumnCompletion(cx) }];
  private driver: Driver;
  private schema: Record<string, string[]> = {};
  private kafkaNames: () => { topics: string[]; groups: string[] };
  private runHolder: RunHolder = { cb: null };
  private keys = new Compartment();
  private offSettings: (() => void) | null = null;
  private fedHolder: FedHolder = { hooks: null, current: [] };
  /** v0.21: statement list of the run gutter and the inline result blocks that follow it. */
  private runField: StateField<RunState>;
  private inlineField: StateField<InlineState>;

  constructor(parent: HTMLElement, opts: EditorOptions) {
    this.driver = opts.driver;
    this.parent = parent;
    this.onCursorCb = opts.onCursor;
    this.kafkaNames = opts.kafkaNames ?? (() => ({ topics: [], groups: [] }));
    const onChange = opts.onChange;
    const onCursor = opts.onCursor;
    this.runField = makeRunField(opts.driver);
    this.inlineField = makeInlineField(this.runField);
    const extensions: Extension[] = [
      lineNumbers(),
      runGutterExtensions(this.runField, this.runHolder),
      this.inlineField,
      aiEditorExtension(),
      fedExtensions(this.fedHolder),
      errorMarkExtension(),
      this.insight.of([]),
      // v0.16: parameter highlighting + snippets
      opsEditorExtension({ driver: () => this.driver, tables: () => this.tableNames(), columns: (st, pos) => this.columnsAt(st, pos) }),
      highlightActiveLineGutter(),
      highlightActiveLine(),
      history(),
      drawSelection(),
      indentOnInput(),
      bracketMatching(),
      closeBrackets(),
      highlightSelectionMatches(),
      syntaxHighlighting(highlight),
      this.lang.of(this.langExtension()),
      this.keys.of(this.keymapExtension()),
      theme,
      EditorView.updateListener.of((u: { docChanged: boolean; selectionSet: boolean }) => {
        if (u.docChanged && onChange) onChange();
        if ((u.selectionSet || u.docChanged) && onCursor) onCursor();
      }),
    ];
    this.live = new EditorView({
      state: EditorState.create({ doc: opts.doc ?? "", extensions }),
      parent,
    });
    // Shortcuts follow the keymap settings (preset + overrides).
    this.offSettings = onSettingsChange(() => this.dispatch({ effects: this.keys.reconfigure(this.keymapExtension()) }));
    // Capture on the container so the run shortcuts win over CodeMirror's own bindings.
    parent.addEventListener(
      "keydown",
      (e: KeyboardEvent) => {
        // Only keys typed in the editor itself (not in the AI prompt box floating over it).
        if (!this.live || (e.target instanceof Node && !this.live.dom.contains(e.target))) return;
        const a = matchAction(e);
        if (a === "runStatement" || a === "runAll") {
          e.preventDefault();
          e.stopPropagation();
          if (a === "runAll") opts.onRunAll();
          else opts.onRun();
        } else if (a === "askAi" && opts.onAskAi) {
          e.preventDefault();
          e.stopPropagation();
          opts.onAskAi();
        }
      },
      true,
    );
  }

  /** CodeMirror keymap: the editor-handled actions of the app keymap (comment, find, undo, redo) + the defaults. */
  private keymapExtension(): Extension {
    const bind = (id: "toggleComment" | "find" | "undo" | "redo", run: (v: EditorView) => boolean): { key: string; run: (v: EditorView) => boolean; preventDefault: boolean }[] => {
      const key = codeMirrorKey(id);
      return key ? [{ key, run, preventDefault: true }] : [];
    };
    return [
      Prec.high(
        keymap.of([
          ...bind("toggleComment", toggleComment),
          ...bind("find", openSearchPanel),
          ...bind("undo", undo),
          ...bind("redo", redo),
        ]),
      ),
      keymap.of([...closeBracketsKeymap, ...defaultKeymap, ...searchKeymap, ...historyKeymap, ...completionKeymap, indentWithTab]),
    ];
  }

  /**
   * Clicking a gutter ▶ moves the caret into that statement and calls `cb` with it (`newTab`: Alt/Option-click,
   * run into a new result tab).
   */
  onRunStatement(cb: (r: Runnable, opts: { newTab: boolean }) => void): void {
    this.runHolder.cb = cb;
  }

  private langExtension(): Extension {
    if (this.driver === "kafka") {
      return [
        StreamLanguage.define(kafkaStream),
        autocompletion({ icons: false, override: [kafkaCompletionSource(() => this.kafkaNames())] }),
        placeholder(KAFKA_PLACEHOLDER),
      ];
    }
    if (this.driver === "redis") {
      return [
        StreamLanguage.define(redisStream),
        autocompletion({ icons: false, override: [redisCompletionSource] }),
        placeholder("Write Redis commands, one per line — Ctrl/Cmd+Enter runs the line under the cursor."),
      ];
    }
    return [
      sql({
        dialect: DIALECTS[this.driver],
        schema: this.schemaOwned ? {} : this.schema,
        upperCaseKeywords: true,
        // columns / code insight's completions are sectioned; unsectioned keywords would rank above all of them
        keywordCompletion: sectionedKeyword,
      }),
      // without code insight: bare column names of the statement's tables (insight brings its own)
      // (a stable source: CodeMirror keeps a query's result only for the same function — see plainColumnData)
      this.schemaOwned ? [] : EditorState.languageData.of(() => this.plainColumnData),
      autocompletion({ icons: false }),
      placeholder("Write SQL here — Ctrl/Cmd+Enter runs the statement at the cursor."),
    ];
  }

  /** Redis and Kafka consoles are line-based: one command per line. */
  private lineBased(): boolean {
    return this.driver === "redis" || this.driver === "kafka";
  }

  getText(): string {
    return this.state.doc.toString();
  }

  setText(text: string): void {
    this.dispatch({ changes: { from: 0, to: this.state.doc.length, insert: text } });
  }

  /** Replace the selection (or insert at the cursor) with `text`. */
  insertText(text: string): void {
    const sel = this.state.selection.main;
    this.dispatch({
      changes: { from: sel.from, to: sel.to, insert: text },
      selection: { anchor: sel.from + text.length },
    });
  }

  /**
   * Inserts `text` as a statement of its own: replaces a selection, otherwise goes on a new line
   * at the cursor (`atEnd`: after the last line), terminating the previous statement and this one
   * with `;` in SQL consoles so the two never run together. The caret ends inside the new statement.
   */
  insertStatement(text: string, atEnd = false): void {
    const st = this.state;
    const sel = st.selection.main;
    const doc = st.doc.toString();
    const lineBased = this.lineBased();
    let body = text.trim();
    if (!body) return;
    if (!lineBased && !body.endsWith(";")) body += ";";
    const back = lineBased ? 0 : 1; // caret lands before the trailing ";"
    if (!atEnd && !sel.empty) {
      this.dispatch({
        changes: { from: sel.from, to: sel.to, insert: body },
        selection: { anchor: sel.from + body.length - back },
        scrollIntoView: true,
        userEvent: "input",
      });
      return;
    }
    // Where to insert: the end of the document, the cursor when it sits on an empty line, or
    // else right after the statement (SQL) / line (Redis, Kafka) under the cursor.
    let pos = atEnd ? doc.length : sel.head;
    if (!atEnd && st.doc.lineAt(pos).text.trim() !== "") {
      pos = st.doc.lineAt(pos).to;
      if (!lineBased) {
        const cur = statementAt(doc, sel.head, splitOptsFor(this.driver));
        if (cur && sel.head >= cur.start && sel.head <= cur.endWithTerminator) {
          pos = Math.max(cur.endWithTerminator, st.doc.lineAt(cur.endWithTerminator).to);
        }
      }
    }
    const changes: { from: number; to: number; insert: string }[] = [];
    const tail = doc.slice(0, pos).trimEnd();
    let prefix = "";
    let shift = 0;
    if (tail) {
      // Close an unterminated previous statement (not when it ends in a line comment).
      const lastLine = tail.slice(tail.lastIndexOf("\n") + 1);
      if (!lineBased && !tail.endsWith(";") && !lastLine.includes("--")) {
        changes.push({ from: tail.length, to: tail.length, insert: ";" });
        shift = 1;
      }
      const lineSoFar = doc.slice(doc.lastIndexOf("\n", pos - 1) + 1, pos);
      if (lineSoFar.trim()) prefix = lineBased ? "\n" : "\n\n";
    }
    const rest = doc.slice(pos);
    const suffix = rest.length > 0 && !/^[ \t]*(\n|$)/.test(rest) ? "\n" : "";
    changes.push({ from: pos, to: pos, insert: prefix + body + suffix });
    this.dispatch({
      changes,
      selection: { anchor: pos + shift + prefix.length + body.length - back },
      scrollIntoView: true,
      userEvent: "input",
    });
  }

  undo(): boolean {
    return this.live ? undo(this.live) : undo(this.target());
  }

  redo(): boolean {
    return this.live ? redo(this.live) : redo(this.target());
  }

  /** Caret offset (head of the main selection). */
  get cursor(): number {
    return this.state.selection.main.head;
  }

  /** Puts the caret at `pos` (clamped to the document) and scrolls it into view. */
  setCursor(pos: number): void {
    const p = Math.max(0, Math.min(this.state.doc.length, Math.floor(pos) || 0));
    this.dispatch({ selection: { anchor: p }, scrollIntoView: true });
  }

  /**
   * What Format SQL works on: the selection (surrounding whitespace excluded), else the statement at the
   * cursor (its terminating `;` excluded, so it stays). Null for Redis / Kafka consoles or nothing there.
   */
  formatTarget(): { from: number; to: number; text: string } | null {
    if (this.lineBased()) return null;
    const st = this.state;
    const sel = st.selection.main;
    if (!sel.empty) {
      const raw = st.sliceDoc(sel.from, sel.to);
      const lead = raw.length - raw.trimStart().length;
      const text = raw.trim();
      if (!text) return null;
      return { from: sel.from + lead, to: sel.from + lead + text.length, text };
    }
    const s = statementAt(st.doc.toString(), sel.head, splitOptsFor(this.driver));
    return s ? { from: s.start, to: s.end, text: s.text } : null;
  }

  /** Replaces [from, to) with `text` as one undoable step and selects the replacement's end. */
  replaceRange(from: number, to: number, text: string): void {
    this.dispatch({
      changes: { from, to, insert: text },
      selection: { anchor: from + text.length },
      scrollIntoView: true,
      userEvent: "input.format",
      annotations: isolateHistory.of("full"),
    });
  }

  getSelectionOrStatementAtCursor(): Runnable | null {
    const st = this.state;
    const sel = st.selection.main;
    if (!sel.empty) {
      const raw = st.sliceDoc(sel.from, sel.to);
      const text = raw.trim();
      if (!text) return null;
      if (this.lineBased()) return { text, from: sel.from, to: sel.to };
      return { text: text.replace(/;\s*$/, ""), from: sel.from, to: sel.to };
    }
    if (this.lineBased()) {
      const l = redisLinesAt(st.doc.toString(), sel.head, sel.head)[0];
      return l ?? null;
    }
    const s = statementAt(st.doc.toString(), sel.head, splitOptsFor(this.driver));
    return s ? { text: s.text, from: s.start, to: s.end } : null;
  }

  /**
   * Replaces the statement whose trimmed text is `oldText` with `newText` (a trailing `;` stays).
   * With several identical statements the one under the cursor wins, else the first. Returns
   * false (and leaves the document alone) when no statement matches any more.
   */
  replaceStatementText(oldText: string, newText: string): boolean {
    if (this.lineBased()) return false;
    const norm = (x: string): string => x.replace(/\s+/g, " ").trim();
    const want = norm(oldText);
    const all = this.getAllStatements().filter((s) => norm(s.text) === want);
    if (all.length === 0) return false;
    const head = this.state.selection.main.head;
    const hit = all.find((s) => head >= s.from && head <= s.to) ?? all[0];
    this.dispatch({ changes: { from: hit.from, to: hit.to, insert: newText } });
    return true;
  }

  /** Splits arbitrary text (e.g. a selection) into statements using this editor's dialect. */
  splitText(text: string): string[] {
    if (this.lineBased()) return splitRedisLines(text).map((l) => l.text);
    return splitStatements(text, splitOptsFor(this.driver)).map((s) => s.text);
  }

  getAllStatements(): Runnable[] {
    if (this.lineBased()) return splitRedisLines(this.getText());
    return splitStatements(this.getText(), splitOptsFor(this.driver)).map((s) => ({
      text: s.text,
      from: s.start,
      to: s.end,
    }));
  }

  // ---------------------------------------------------------------- v0.21: results under statements

  /** The statements of [from, to) (a selection) with document offsets. */
  runnablesIn(from: number, to: number): Runnable[] {
    const slice = this.state.sliceDoc(from, to);
    if (this.lineBased()) return splitRedisLines(slice).map((l) => ({ text: l.text, from: from + l.from, to: from + l.to }));
    return splitStatements(slice, splitOptsFor(this.driver)).map((s) => ({ text: s.text, from: from + s.start, to: from + s.end }));
  }

  /** The statement (Redis / Kafka: command line) holding `pos`, from the run gutter's statement list; null = none. */
  statementRangeAt(pos: number): Runnable | null {
    const stmts = this.state.field(this.runField).layout.stmts;
    for (const s of stmts) {
      if (s.from > pos) break;
      if (pos <= s.reach) return { text: s.text, from: s.from, to: s.to };
    }
    return null;
  }

  /** Inline result anchors (statement ranges, faded or not, whether a block is drawn). */
  inlineAnchors(): readonly { key: number; from: number; to: number; stale: boolean; shown: boolean }[] {
    return this.state.field(this.inlineField).entries.map((e) => ({ key: e.key, from: e.from, to: e.to, stale: e.stale, shown: e.content !== null }));
  }

  /** The key of the block anchored at the statement [from, to] (exact range, else overlapping), or null. */
  findInline(from: number, to: number): number | null {
    return findAnchor(this.state.field(this.inlineField).entries, from, to)?.key ?? null;
  }

  /** Anchors the statement [from, to] that ran as `sql`: its existing block's key (re-run), else a new key. */
  anchorInline(from: number, to: number, sql: string): number {
    const key = this.findInline(from, to) ?? ++inlineKeys;
    this.dispatch({ effects: inlineAnchorEffect.of({ key, from, to, sql }) });
    return key;
  }

  /** A new result for block `key` ran as `sql`: compare later edits with that text (the block keeps its place). */
  rebaseInline(key: number, sql: string): void {
    const e = this.state.field(this.inlineField).entries.find((x) => x.key === key);
    if (e && e.sql !== sql) this.dispatch({ effects: inlineAnchorEffect.of({ key, from: e.from, to: e.to, sql }) });
  }

  /** Shows (or, with null, hides) the block of anchor `key`. */
  setInlineContent(key: number, content: InlineContent | null): void {
    if (!this.state.field(this.inlineField).entries.some((e) => e.key === key)) return;
    this.dispatch({ effects: inlineContentEffect.of({ key, content }) });
  }

  /** Removes the other blocks on the statement of `key` (statements merged by an edit); returns their keys. */
  dropInlineOverlapping(key: number): number[] {
    const entries = this.state.field(this.inlineField).entries;
    const me = entries.find((e) => e.key === key);
    if (!me) return [];
    const gone = entries.filter((e) => e.key !== key && e.from < me.to && e.to > me.from).map((e) => e.key);
    if (gone.length) this.dispatch({ effects: gone.map((k) => inlineRemoveEffect.of(k)) });
    return gone;
  }

  /** Removes one inline block and its anchor (-1: all of them). */
  removeInline(key: number): void {
    if (this.state.field(this.inlineField).entries.length === 0) return;
    this.dispatch({ effects: inlineRemoveEffect.of(key) });
  }

  /** The CodeMirror view, for the AI assistant (aiPanel.ts / aiEditor.ts). */
  get cmView(): EditorView {
    return this.view;
  }

  /** The current editor state — also while hibernated (text, selection, undo history, pending AI text). */
  get state(): EditorState {
    return this.live ? this.live.state : (this.saved as EditorState);
  }

  /** The live view, recreated first when hibernated. */
  private get view(): EditorView {
    this.wake();
    return this.live as EditorView;
  }

  /** Applies a transaction to the live view, or to the saved state while hibernated. */
  private dispatch(spec: TransactionSpec): void {
    if (this.live) {
      this.live.dispatch(spec);
      return;
    }
    if (!this.saved) return;
    const tr = this.saved.update(spec);
    this.saved = tr.state;
    if ((tr.docChanged || tr.selection) && this.onCursorCb) this.onCursorCb();
  }

  /** `{state, dispatch}` for state commands (undo / redo) while hibernated. */
  private target(): { state: EditorState; dispatch: (tr: Transaction) => void } {
    return {
      state: this.state,
      dispatch: (tr: Transaction) => {
        this.saved = tr.state;
        if (this.onCursorCb) this.onCursorCb();
      },
    };
  }

  get hibernated(): boolean {
    return this.live === null;
  }

  /**
   * Destroys the CodeMirror view and keeps its state (text, undo history, selection, marks) and scroll position;
   * every method keeps working on the state, and anything that needs the view (focus, coordinates, the AI box)
   * recreates it.
   */
  hibernate(): void {
    const v = this.live;
    if (!v || this.saved) return;
    const snap = (v as unknown as { scrollSnapshot?: () => unknown }).scrollSnapshot;
    this.savedScroll = { effect: typeof snap === "function" ? snap.call(v) : null, top: v.scrollDOM.scrollTop, left: v.scrollDOM.scrollLeft };
    this.saved = v.state;
    this.live = null;
    v.destroy();
  }

  /** Recreates the view of a hibernated editor at its old place and scroll position. */
  wake(): void {
    if (this.live || !this.saved) return;
    const scroll = this.savedScroll;
    const cfg: { state: EditorState; scrollTo?: unknown } = { state: this.saved };
    if (scroll?.effect) cfg.scrollTo = scroll.effect;
    const v = new EditorView(cfg as { state: EditorState });
    // First child again: overlays (AI box, drop hint, guide card) stay above the editor.
    this.parent.insertBefore(v.dom, this.parent.firstChild);
    this.live = v;
    this.saved = null;
    this.savedScroll = null;
    if (scroll && !scroll.effect) {
      requestAnimationFrame(() => {
        if (this.live !== v) return;
        v.scrollDOM.scrollTop = scroll.top;
        v.scrollDOM.scrollLeft = scroll.left;
      });
    }
  }

  /**
   * Underlines [from, to) as the place a statement failed (v0.15); hovering shows `message`. Cleared by the next
   * edit or `clearErrorMark`. `caret`: also put the caret there and scroll to it.
   */
  setErrorMark(from: number, to: number, message: string, caret = false): void {
    const len = this.state.doc.length;
    const f = Math.max(0, Math.min(len, from));
    const t = Math.max(f, Math.min(len, to));
    this.dispatch({
      effects: setErrorMarkEffect.of(t > f ? { from: f, to: t, message } : null),
      ...(caret ? { selection: { anchor: f }, scrollIntoView: true } : {}),
    });
  }

  clearErrorMark(): void {
    if (this.state.field(errorMarkField, false)) this.dispatch({ effects: setErrorMarkEffect.of(null) });
  }

  /** The current error mark (null = none). */
  get errorMark(): { from: number; to: number; message: string } | null {
    return this.state.field(errorMarkField, false) ?? null;
  }

  /** v0.16: table names for snippet $TABLE completion (default schema bare, other schemas qualified). */
  private tableNames(): string[] {
    const keys = Object.keys(this.schema);
    const bare = new Set(keys.filter((k) => !k.includes(".")));
    return keys.filter((k) => !k.includes(".") || !bare.has(k.slice(k.lastIndexOf(".") + 1))).sort((a, b) => a.localeCompare(b));
  }

  /** v0.16: columns of the tables named in the statement at `pos` (snippet $COLUMN completion). */
  private columnsAt(st: EditorState, pos: number): string[] {
    const s = statementAt(st.doc.toString(), pos, splitOptsFor(this.driver));
    const text = s ? s.text : st.doc.lineAt(pos).text;
    return statementColumns(text, this.driver, this.schema);
  }

  /**
   * Unqualified column names of the tables the statement at the caret names (`WHERE ser` → `service`). The language's
   * own schema completion only offers columns after `table.`; this source covers the rest while code insight is not
   * attached, and is code insight's fallback when it has nothing for the caret (e.g. its catalog is not ready).
   */
  plainColumnCompletion(ctx: CompletionContext): CompletionResult | null {
    if (this.lineBased()) return null;
    const word = ctx.matchBefore(/[\w$\u0080-\uffff]+/);
    const from = word ? word.from : ctx.pos;
    if (!word && !ctx.explicit) return null;
    const before = ctx.state.sliceDoc(Math.max(0, from - 200), from);
    // after "x." (member access) or where a table name goes: not a bare column
    if (/\.\s*$/.test(before) || /\b(?:from|join|into|update|table)\s*$/i.test(before)) return null;
    const line = ctx.state.doc.lineAt(from);
    const head = line.text.slice(0, from - line.from);
    if (((head.match(/'/g) ?? []).length & 1) === 1) return null;
    const cols = this.columnsAt(ctx.state, ctx.pos);
    if (!cols.length) return null;
    const section = { name: "Columns", rank: 0 };
    return {
      from,
      options: cols.map((c): Completion => ({ label: c, apply: quoteIfNeeded(this.driver, c), type: "property", boost: 5, section })),
      validFor: /^[\w$\u0080-\uffff]*$/,
    };
  }

  /** v0.25 (board AB): plugs in (or, with null, removes) the code insight extension. */
  setInsight(ext: Extension | null): void {
    this.schemaOwned = ext !== null;
    this.dispatch({ effects: [this.insight.reconfigure(ext ?? []), this.lang.reconfigure(this.langExtension())] });
  }

  /** v0.25: the statements of the run gutter (SQL consoles), kept up to date incrementally. */
  get sqlStatements(): readonly Statement[] {
    return this.state.field(this.runField).raw;
  }

  setSchema(schema: Record<string, string[]>, driver: Driver): void {
    this.schema = schema;
    this.driver = driver;
    this.dispatch({ effects: [this.lang.reconfigure(this.langExtension()), setRunDriver.of(driver)] });
  }

  focus(): void {
    this.view.focus();
  }

  /** Cross-source completion / unattached-alias marks (null = off). */
  setFedHooks(hooks: FedHooks | null): void {
    this.fedHolder.hooks = hooks;
    this.refreshFedMarks();
  }

  /** Recomputes the cross-source marks (attached sources changed). */
  refreshFedMarks(): void {
    this.dispatch({ effects: refreshFed.of(null) });
  }

  /** Document offset under a viewport point (drops), or null outside the text. */
  posAtCoords(x: number, y: number): number | null {
    return this.view.posAtCoords({ x, y });
  }

  /** Inserts `text` at `pos` (a drop) as its own undo step, caret after it. */
  insertAt(pos: number, text: string): void {
    const p = Math.max(0, Math.min(this.state.doc.length, pos));
    this.dispatch({
      changes: { from: p, to: p, insert: text },
      selection: { anchor: p + text.length },
      scrollIntoView: true,
      userEvent: "input.drop",
      annotations: isolateHistory.of("full"),
    });
    this.view.focus();
  }

  destroy(): void {
    this.offSettings?.();
    this.offSettings = null;
    this.live?.destroy();
    this.live = null;
  }
}

// ---- A small plain / JSON text editor (Kafka produce dialog).

const jsonStream = {
  name: "json",
  startState: (): Record<string, never> => ({}),
  token(stream: StreamLike): string | null {
    if (stream.eatSpace()) return null;
    if (stream.match(/^"(?:[^"\\]|\\.)*"(?=\s*:)/)) return "typeName";
    if (stream.match(/^"(?:[^"\\]|\\.)*"?/)) return "string";
    if (stream.match(/^-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/)) return "number";
    if (stream.match(/^(?:true|false|null)\b/)) return "keyword";
    stream.next();
    return null;
  },
};

export interface TextEditorOptions {
  doc?: string;
  placeholder?: string;
  onChange?: () => void;
  /** Ctrl/Cmd+Enter. */
  onSubmit?: () => void;
}

export class TextEditor {
  private view: EditorView;
  private lang = new Compartment();
  private json = false;
  /** v0.24: problem lines (Produce "Use schema"). */
  private marks = new Compartment();

  constructor(parent: HTMLElement, private opts: TextEditorOptions) {
    const onChange = opts.onChange;
    this.view = new EditorView({
      state: EditorState.create({
        doc: opts.doc ?? "",
        extensions: [
          history(),
          drawSelection(),
          closeBrackets(),
          syntaxHighlighting(highlight),
          this.lang.of(this.langExtension()),
          this.marks.of([]),
          keymap.of([...closeBracketsKeymap, ...defaultKeymap, ...historyKeymap, indentWithTab]),
          theme,
          EditorView.updateListener.of((u: { docChanged: boolean }) => {
            if (u.docChanged && onChange) onChange();
          }),
        ],
      }),
      parent,
    });
    parent.addEventListener(
      "keydown",
      (e: KeyboardEvent) => {
        if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
          e.preventDefault();
          e.stopPropagation();
          opts.onSubmit?.();
        }
      },
      true,
    );
  }

  private langExtension(): Extension {
    return [...(this.json ? [StreamLanguage.define(jsonStream)] : []), ...(this.opts.placeholder ? [placeholder(this.opts.placeholder)] : [])];
  }

  /** JSON colors on / off (the dialog turns them on while the text parses as JSON). */
  setJson(on: boolean): void {
    if (on === this.json) return;
    this.json = on;
    this.view.dispatch({ effects: this.lang.reconfigure(this.langExtension()) });
  }

  getText(): string {
    return this.view.state.doc.toString();
  }

  /** v0.24: marks lines (1-based) that have problems; the title shows the message. Recomputed on every check. */
  setLineMarks(marks: { line: number; message: string }[]): void {
    const doc = this.view.state.doc;
    const seen = new Set<number>();
    const ranges = marks
      .filter((m) => m.line >= 1 && m.line <= doc.lines)
      .sort((a, b) => a.line - b.line)
      .filter((m) => !seen.has(m.line) && seen.add(m.line) !== undefined)
      .map((m) => Decoration.line({ attributes: { class: "cm-sr-err", title: m.message } }).range(doc.line(m.line).from));
    this.view.dispatch({ effects: this.marks.reconfigure(ranges.length ? EditorView.decorations.of(Decoration.set(ranges)) : []) });
  }

  setText(text: string): void {
    this.view.dispatch({ changes: { from: 0, to: this.view.state.doc.length, insert: text } });
  }

  focus(): void {
    this.view.focus();
  }

  destroy(): void {
    this.view.destroy();
  }
}

// ---- Single-line SQL input for the result filter bar (WHERE / ORDER BY).

export interface FilterInputOptions {
  kind: "where" | "order";
  driver: Driver;
  doc?: string;
  placeholder: string;
  /** Enter or Ctrl/Cmd+Enter. */
  onSubmit: () => void;
  /** Escape (when no completion popup is open). */
  onCancel: () => void;
  onChange: () => void;
}

const filterTheme = EditorView.theme(
  {
    "&": { height: "auto", fontSize: "12.5px" },
    ".cm-scroller": { lineHeight: "24px", overflowX: "auto", overflowY: "hidden", scrollbarWidth: "none" },
    ".cm-content": { padding: "0" },
    ".cm-line": { padding: "0 4px 0 8px" },
  },
  { dark: true },
);

export class FilterInput {
  private view: EditorView;
  private lang = new Compartment();
  private driver: Driver;
  private columns: { name: string; type?: string }[] = [];
  private silent = false;

  constructor(parent: HTMLElement, private opts: FilterInputOptions) {
    this.driver = opts.driver;
    this.view = new EditorView({
      state: EditorState.create({
        doc: opts.doc ?? "",
        extensions: [
          history(),
          drawSelection(),
          closeBrackets(),
          syntaxHighlighting(highlight),
          this.lang.of(this.langExtension()),
          // Single line: pasted line breaks become spaces.
          EditorState.transactionFilter.of((tr: Transaction): TransactionSpec | readonly TransactionSpec[] => {
            if (!tr.docChanged || tr.newDoc.lines <= 1) return tr;
            const text = tr.newDoc.toString().replace(/\s*\n\s*/g, " ");
            return [{ changes: { from: 0, to: tr.startState.doc.length, insert: text }, selection: { anchor: text.length } }];
          }),
          // The completion popup's own Enter / Escape bindings run first (highest precedence).
          keymap.of([
            ...closeBracketsKeymap,
            ...historyKeymap,
            { key: "Enter", run: () => (opts.onSubmit(), true) },
            { key: "Mod-Enter", run: () => (opts.onSubmit(), true) },
            { key: "Escape", run: () => (opts.onCancel(), true) },
            ...defaultKeymap,
          ]),
          theme,
          Prec.high(filterTheme),
          EditorView.updateListener.of((u: { docChanged: boolean }) => {
            if (u.docChanged && !this.silent) opts.onChange();
          }),
        ],
      }),
      parent,
    });
    parent.addEventListener(
      "keydown",
      (e: KeyboardEvent) => {
        if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
          e.preventDefault();
          e.stopPropagation();
          opts.onSubmit();
        }
      },
      true,
    );
  }

  private langExtension(): Extension {
    return [
      sql({ dialect: DIALECTS[this.driver as keyof typeof DIALECTS] ?? PostgreSQL, upperCaseKeywords: true }),
      autocompletion({ icons: false, override: [(ctx: CompletionContext) => this.complete(ctx)] }),
      placeholder(this.opts.placeholder),
    ];
  }

  private complete(ctx: CompletionContext): CompletionResult | null {
    const line = ctx.state.doc.lineAt(ctx.pos);
    const before = line.text.slice(0, ctx.pos - line.from);
    // no completion inside a string literal
    if (((before.match(/'/g) ?? []).length & 1) === 1) return null;
    const m = /(?:"(?:[^"]|"")*|`(?:[^`]|``)*|\[[^\]]*|[\w$\u0080-\uffff]+)$/.exec(before);
    const word = m ? m[0] : "";
    if (word === "" && !ctx.explicit) return null;
    const quoted = /^["`\[]/.test(word);
    const options = filterCompletions(this.opts.kind, this.driver, this.columns, quoted)
      .filter((c) => !quoted || c.kind === "column")
      .map((c): Completion => ({
        label: c.label,
        apply: c.apply,
        type: c.kind === "column" ? "property" : "keyword",
        detail: c.detail,
        boost: c.kind === "column" ? 5 : 0,
      }));
    return { from: ctx.pos - word.length, options, validFor: /^["`\[]?[\w$\u0080-\uffff]*$/ };
  }

  /** Columns offered for completion; also re-applies the dialect. */
  setColumns(columns: { name: string; type?: string }[], driver: Driver): void {
    this.columns = columns;
    if (driver !== this.driver) {
      this.driver = driver;
      this.view.dispatch({ effects: this.lang.reconfigure(this.langExtension()) });
    }
  }

  getText(): string {
    return this.view.state.doc.toString();
  }

  /** Replaces the text without reporting a change. */
  setText(text: string): void {
    if (text === this.getText()) return;
    this.silent = true;
    try {
      this.view.dispatch({ changes: { from: 0, to: this.view.state.doc.length, insert: text } });
    } finally {
      this.silent = false;
    }
  }

  focus(): void {
    this.view.focus();
  }

  destroy(): void {
    this.view.destroy();
  }
}
