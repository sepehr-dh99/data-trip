// v0.20: placement of the editor's run gutter ▶ (pure logic; editor.ts wires it into CodeMirror, node tests in
// scripts/test-grid-editor.mjs). One ▶ per statement, on the line of its first token that is not a comment — a
// comment typed after a `;` or above a statement no longer pulls the next statement's ▶ onto that line — and never
// two on one line (statements sharing a line share the ▶).
// v0.22: in SQL consoles statements may also be separated by blank lines (sqlsplit.ts `blankLines`): such a statement
// gets its ▶ the same way (its first non-comment line), its reach ends at its text (no terminator), and a caret on the
// blank lines between two statements belongs to neither (no highlight; run at cursor takes the one before, as after a `;`).

export interface RawRunStmt {
  text: string;
  /** Start of the statement (a leading comment counts). */
  from: number;
  /** End of the statement text (terminator excluded). */
  to: number;
  /** End including the terminating `;` (the caret counts as inside up to here). */
  reach: number;
  /** First token that is not a comment. */
  content: number;
}

export interface RunStmt extends RawRunStmt {
  /** Start of the line that carries this statement's ▶. */
  mark: number;
  /** Start of the first line of the soft "statement under the caret" highlight. */
  hlFrom: number;
}

export interface RunLayout {
  stmts: RunStmt[];
  /** ▶ line start → index of the first statement on that line. */
  byLine: Map<number, number>;
}

export interface LineSpan {
  from: number;
  to: number;
}

/** Lays the statements out on lines; `lineAt(pos)` is the line holding `pos` (CodeMirror's `doc.lineAt`). */
export function layoutRunStmts(raw: readonly RawRunStmt[], lineAt: (pos: number) => LineSpan): RunLayout {
  const stmts: RunStmt[] = [];
  const byLine = new Map<number, number>();
  let prevReach = -1;
  for (const r of raw) {
    const mark = lineAt(r.content).from;
    let hlFrom = lineAt(r.from).from;
    // the statement starts with a comment on the line where the previous one ended: highlight from the next line
    if (prevReach >= 0 && hlFrom < prevReach) hlFrom = Math.min(mark, lineAt(prevReach).to + 1);
    if (!byLine.has(mark)) byLine.set(mark, stmts.length);
    stmts.push({ ...r, mark, hlFrom });
    prevReach = r.reach;
  }
  return { stmts, byLine };
}

/** Index of the statement holding the caret (`head`, on a line ending at `lineEnd`), or -1. */
export function activeRunStmt(stmts: readonly RawRunStmt[], head: number, lineEnd: number): number {
  for (let i = 0; i < stmts.length; i++) {
    const s = stmts[i];
    if (head < s.from) break;
    if (head <= s.reach || (head <= lineEnd && lineEnd <= s.reach)) return i;
  }
  return -1;
}

/**
 * The ▶ on the line starting at `lineFrom`: null when there is none; else the statement it runs (the one under the
 * caret when that one shares the line, otherwise the first on the line) and whether it is drawn active.
 */
export function runMarkerAt(layout: RunLayout, active: number, lineFrom: number): { index: number; on: boolean } | null {
  const first = layout.byLine.get(lineFrom);
  if (first === undefined) return null;
  const act = active >= 0 ? layout.stmts[active] : undefined;
  if (act && act.mark === lineFrom) return { index: active, on: true };
  return { index: first, on: false };
}
