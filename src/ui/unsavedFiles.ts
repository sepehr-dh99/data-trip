// v0.21 (board Y "Unsaved files"): what quitting / closing DataTrip or signing out asks when consoles bound to SQL
// files have unsaved changes — the pure part: which files, their lines, the dialog's texts and the exit gate that
// keeps one decision per request (no dialog loop). DOM: unsavedDialog.ts; node tests: scripts/test-extractors.mjs.

export type ExitAction = "quit" | "close" | "signOut" | "restart";

/** What the shell knows about one console (cheap: no disk access). */
export interface ConsoleFileState {
  id: string;
  /** Bound SQL file; null = an untitled console (never listed: it comes back with the workspace). */
  path: string | null;
  dirty: boolean;
  /** Console title ("Console 1"). */
  title: string;
  /** The text last saved / loaded (the dirty baseline); null = unknown (e.g. not readable yet). */
  saved: string | null;
  /** The editor's text now. */
  text: string;
  /** The file was never written by DataTrip (no known version on disk). */
  neverSaved?: boolean;
}

export interface UnsavedFile {
  id: string;
  /** File name ("orders-report.sql"). */
  name: string;
  /** Console title. */
  console: string;
  /** "~/Desktop/reports" ("" when unknown, e.g. web file references). */
  folder: string;
  /** Lines changed since the last save; null = unknown. */
  changedLines: number | null;
  neverSaved: boolean;
}

function baseName(path: string): string {
  const i = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
  return i >= 0 ? path.slice(i + 1) : path;
}

/** "/Users/me/work/q.sql" → "~/work" (the folder, home shortened); "" for a bare name. */
export function folderOf(path: string): string {
  const i = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
  const dir = i > 0 ? path.slice(0, i) : "";
  const m = /^(\/Users\/[^/]+|\/home\/[^/]+|[A-Za-z]:\\Users\\[^\\]+)(.*)$/.exec(dir);
  return m ? "~" + m[2] : dir;
}

/** Texts above this size are only "modified" (the line count is not worth the time while quitting). */
const LINE_DIFF_LIMIT = 4 * 1024 * 1024;

/**
 * Lines changed between two texts, cheaply: the lines between the common first and last lines (a changed block in
 * the middle counts once, at the size of its longer side). Exact for one edited block, an estimate otherwise.
 */
export function changedLines(before: string, after: string): number {
  if (before === after) return 0;
  const a = before.split("\n");
  const b = after.split("\n");
  let p = 0;
  while (p < a.length && p < b.length && a[p] === b[p]) p++;
  let s = 0;
  const room = Math.min(a.length, b.length) - p;
  while (s < room && a[a.length - 1 - s] === b[b.length - 1 - s]) s++;
  return Math.max(a.length - p - s, b.length - p - s);
}

/** The files the dialog lists: consoles bound to a SQL file with unsaved changes, in tab order. */
export function unsavedFiles(consoles: readonly ConsoleFileState[]): UnsavedFile[] {
  const out: UnsavedFile[] = [];
  for (const c of consoles) {
    if (!c.path || !c.dirty) continue;
    const big = c.text.length > LINE_DIFF_LIMIT || (c.saved !== null && c.saved.length > LINE_DIFF_LIMIT);
    out.push({
      id: c.id,
      name: baseName(c.path),
      console: c.title,
      folder: folderOf(c.path),
      changedLines: c.saved === null || big ? null : changedLines(c.saved, c.text),
      neverSaved: c.neverSaved === true,
    });
  }
  return out;
}

/** The file's location line: "Console 1 · ~/Desktop/reports" (desktop) / "Console 1 · in this browser" (web). */
export function fileWhere(f: UnsavedFile, web: boolean): string {
  if (web) return `${f.console} · in this browser`;
  return f.folder ? `${f.console} · ${f.folder}` : f.console;
}

/** "3 lines changed" / "modified" / "new, never saved". */
export function fileState(f: UnsavedFile): string {
  if (f.neverSaved) return "new, never saved";
  if (f.changedLines === null || f.changedLines <= 0) return "modified";
  return `${f.changedLines.toLocaleString("en-US")} line${f.changedLines === 1 ? "" : "s"} changed`;
}

export interface ExitTexts {
  title: string;
  sub: string;
  note: string;
  /** The "leave without saving" button. */
  discard: string;
  /** The primary button: "Save 2 and quit", or the plain action when no file is checked. */
  save: string;
}

const VERB: Record<ExitAction, string> = { quit: "quit", close: "close", signOut: "sign out", restart: "restart" };
const PLAIN: Record<ExitAction, string> = { quit: "Quit", close: "Close", signOut: "Sign out", restart: "Restart" };
const TITLE: Record<ExitAction, string> = {
  quit: "Quit DataTrip with unsaved files?",
  close: "Close DataTrip with unsaved files?",
  signOut: "Sign out with unsaved files?",
  restart: "Restart DataTrip with unsaved files?",
};

/** The dialog's texts for `action` with `total` listed files of which `checked` are ticked. */
export function exitTexts(action: ExitAction, total: number, checked: number): ExitTexts {
  const verb = VERB[action];
  const files = total === 1 ? "1 SQL file has" : `${total.toLocaleString("en-US")} SQL files have`;
  const web = action === "signOut";
  return {
    title: TITLE[action],
    sub: `${files} changes that aren’t saved to disk. Choose which to save before you ${verb}.`,
    note: web
      ? "Files saved by download go to your Downloads folder. Unsaved changes are lost after you sign out."
      : action === "restart"
        ? "Your open consoles and their text come back after the restart either way; only the files on disk are affected."
        : "Your open consoles and their text come back next time either way; only the files on disk are affected.",
    discard: web ? "Sign out without saving" : "Don’t save",
    save: checked === 0 ? PLAIN[action] : `Save ${checked.toLocaleString("en-US")} and ${verb}`,
  };
}

export interface ExitGate {
  /** A quit / close / sign-out request: true = go ahead and decide; false = a decision is running or already made. */
  begin(): boolean;
  /** The decision: leave (the app exits / signs out — no further dialogs) or stay (Cancel, a failed save). */
  end(leave: boolean): void;
  /** Leaving failed (e.g. the exit command errored): back to asking. */
  reset(): void;
  readonly leaving: boolean;
}

/**
 * One decision per request: a second ⌘Q or window close while the dialog is open is ignored, and once the user chose
 * to leave the app exits for real (the request that follows the exit is not asked again).
 */
export function exitGate(): ExitGate {
  let busy = false;
  let leaving = false;
  return {
    begin() {
      if (busy || leaving) return false;
      busy = true;
      return true;
    },
    end(leave: boolean) {
      busy = false;
      if (leave) leaving = true;
    },
    reset() {
      busy = false;
      leaving = false;
    },
    get leaving() {
      return leaving;
    },
  };
}
