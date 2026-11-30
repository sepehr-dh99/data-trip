// Pure logic of the web access UI (CONTRACT.md "v0.19 — web access UI"): which sign-in methods the sign-in screen
// shows, account labels, the save-as modes, relative times, the workspace save retry loop, upload-consent texts.
// No DOM access and only type imports, so `node scripts/test-web-ui.mjs` can load this module directly.
import type { Timers } from "./webClient";

// ---------------------------------------------------------------- sign-in screen

export interface EntryMethods {
  anonymous: boolean;
  local: boolean;
  oidc: boolean;
  instanceName?: string | null;
}

export interface SignInLayout {
  /** "Continue with single sign-on" (primary). */
  sso: boolean;
  /** "or with a DataTrip account" between single sign-on and the password fields. */
  divider: boolean;
  /** Username / Password fields and their Sign in button. */
  password: boolean;
  /** The password Sign in button is the primary one (no single sign-on). */
  passwordPrimary: boolean;
  /** "Continue as guest" and its note. */
  guest: boolean;
  /** Guest-only instance on a fresh visit: sign in as a guest without showing the screen. */
  auto: boolean;
}

/** What the sign-in screen shows for the instance's methods (`failed`: OIDC came back with an error; `signedOut`). */
export function signInLayout(entry: EntryMethods, flags: { failed?: boolean; signedOut?: boolean } = {}): SignInLayout {
  const sso = entry.oidc;
  const password = entry.local;
  return {
    sso,
    divider: sso && password,
    password,
    passwordPrimary: password && !sso,
    guest: entry.anonymous,
    auto: entry.anonymous && !entry.local && !entry.oidc && !flags.failed && !flags.signedOut,
  };
}

/** The line under "DataTrip": the configured instance name, else "Team instance". */
export function instanceSubtitle(name?: string | null): string {
  const trimmed = (name ?? "").trim();
  return trimmed || "Team instance";
}

/** The error line under the fields: the server's message (wrong password, throttling …) or a transport failure. */
export function signInErrorText(failure: unknown): string {
  const message = failure && typeof failure === "object" ? (failure as { message?: unknown }).message : null;
  return typeof message === "string" && message.trim() ? message.trim() : "Could not reach DataTrip. Try again.";
}

// ---------------------------------------------------------------- account chip

export type SignInMethod = "oidc" | "local" | "guest";

export interface AccountView {
  name: string;
  initial: string;
  /** Under the name on the chip. */
  short: string;
  /** Under the name in the account menu. */
  long: string;
}

/** Chip and menu texts of the signed-in account. Unknown method (older server): a named account without its method. */
export function accountView(account: { name?: string | null; method?: string | null; guest?: boolean }): AccountView {
  const method: SignInMethod | null = account.guest ? "guest"
    : account.method === "oidc" || account.method === "local" || account.method === "guest" ? account.method : null;
  const name = (account.name ?? "").trim() || (method === "guest" ? "Guest" : "Signed in");
  const first = [...name][0] ?? "?";
  const initial = first.toLocaleUpperCase();
  switch (method) {
    case "oidc":
      return { name, initial, short: "Single sign-on", long: "Signed in with single sign-on · private workspace" };
    case "local":
      return { name, initial, short: "DataTrip account", long: "Signed in with a DataTrip account · private workspace" };
    case "guest":
      return { name, initial, short: "Guest", long: "Guest · kept until you sign out or stop using it for a while" };
    default:
      return { name, initial, short: "Private workspace", long: "Private workspace" };
  }
}

// ---------------------------------------------------------------- save as

export type SaveMode = "pick" | "download" | "workspace";

export interface SaveModeChoice {
  /** The modes to offer; the segmented control is shown only when there is more than one. */
  modes: SaveMode[];
  initial: SaveMode;
}

/**
 * Which save modes the web Save as dialog offers: SQL files (not a local copy) can be saved through the File System
 * Access API when the browser has `showSaveFilePicker` ("Choose a folder"), every output can be downloaded; a new
 * SQLite database is created in the workspace.
 */
export function saveModeChoice(purpose: string | undefined, localCopy: boolean, hasPicker: boolean): SaveModeChoice {
  if (purpose === "sqlite") return { modes: ["workspace"], initial: "workspace" };
  if (purpose === "sql" && !localCopy && hasPicker) return { modes: ["pick", "download"], initial: "pick" };
  return { modes: ["download"], initial: "download" };
}

export const SAVE_MODE_LABEL: Readonly<Record<SaveMode, string>> = {
  pick: "Choose a folder",
  download: "Download",
  workspace: "Workspace",
};

/** The note under the file name and the primary button of a save mode. */
export function saveModeText(mode: SaveMode): { note: string; button: string } {
  switch (mode) {
    case "pick":
      return {
        note: "Your browser asks where to save. Later saves go to the same file, and DataTrip checks whether it changed on disk first.",
        button: "Choose location…",
      };
    case "download":
      return {
        note: "This browser can’t keep a file open, so each save downloads a new copy to your Downloads folder.",
        button: "Download",
      };
    default:
      return { note: "The file is created in your private workspace on the server.", button: "Create" };
  }
}

/** A file name the server accepts (no folders, control characters or ":"). Returns an error text or null. */
export function fileNameProblem(name: string): string | null {
  const value = name.trim();
  if (!value) return "Enter a file name.";
  if (value === "." || value === "..") return "Choose another name.";
  if (value.length > 180) return "The name is too long.";
  if (/[\u0000-\u001f\u007f/\\:]/.test(value)) return "A file name can’t contain / \\ : or control characters.";
  return null;
}

// ---------------------------------------------------------------- upload consent

export type UploadReason = "preview" | "import" | "open-sql" | "script" | "run" | "sqlite" | "material";

/** Title, explanation and primary button of the upload-consent dialog. */
export function uploadConsentText(reason: UploadReason): { title: string; text: string; ok: string } {
  const removed = "It goes into your private workspace on the server and is deleted when you sign out or this session ends.";
  switch (reason) {
    case "preview":
      return {
        title: "Preview this file on the server?",
        text: `This browser can’t read the file in place, so DataTrip needs to upload it to read the first rows. ${removed}`,
        ok: "Upload and preview",
      };
    case "import":
      return {
        title: "Upload this file to import it?",
        text: `Import runs on the DataTrip server, so DataTrip needs to upload the file first. ${removed}`,
        ok: "Upload and import",
      };
    case "script":
    case "run":
      return {
        title: "Run this file on the server?",
        text: `Run SQL file runs on the DataTrip server, so DataTrip needs to upload the file first. ${removed}`,
        ok: "Upload and run",
      };
    case "open-sql":
      return {
        title: "Open a copy of this file?",
        text: "This browser can’t keep a file open, so DataTrip uploads a copy to your private workspace on the server. Saving downloads a new copy.",
        ok: "Upload and open",
      };
    case "sqlite":
      return {
        title: "Upload this database?",
        text: "SQLite databases are opened on the server, so DataTrip uploads a copy to your private workspace. Changes go to that copy.",
        ok: "Upload",
      };
    default:
      return {
        title: "Upload this file?",
        text: "Certificates and key files are used by the server, so DataTrip keeps a copy in your private workspace.",
        ok: "Upload",
      };
  }
}

/** The type badge of a file chip: its extension (up to 4 characters), else FILE. */
export function fileBadge(name: string): string {
  const dot = name.lastIndexOf(".");
  const ext = dot > 0 ? name.slice(dot + 1) : "";
  return ext && ext.length <= 4 && /^[a-z0-9]+$/i.test(ext) ? ext.toUpperCase() : "FILE";
}

/** "12.4 MB", "980 KB", "312 bytes". */
export function formatSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "";
  if (bytes < 1000) return `${bytes} ${bytes === 1 ? "byte" : "bytes"}`;
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes / 1000;
  let unit = 0;
  while (value >= 999.95 && unit < units.length - 1) {
    value /= 1000;
    unit += 1;
  }
  return `${value >= 100 ? Math.round(value) : value.toFixed(1).replace(/\.0$/, "")} ${units[unit]}`;
}

// ---------------------------------------------------------------- workspace save retry

/** How often a failed workspace / settings save is retried. */
export const SAVE_RETRY_MS = 10_000;

/** "just now", "1 min ago", "12 min ago", "1 hour ago", "3 hours ago", "2 days ago". */
export function relativeTime(thenMs: number, nowMs: number): string {
  const seconds = Math.max(0, (nowMs - thenMs) / 1000);
  if (seconds < 45) return "just now";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${Math.max(1, minutes)} min ago`;
  const hours = Math.round(seconds / 3600);
  if (hours < 24) return hours === 1 ? "1 hour ago" : `${hours} hours ago`;
  const days = Math.round(seconds / 86400);
  return days === 1 ? "1 day ago" : `${days} days ago`;
}

/** The save-failed card's sub line. */
export function saveFailedSub(lastSavedMs: number | null, nowMs: number, intervalMs = SAVE_RETRY_MS): string {
  const every = `Retrying every ${Math.round(intervalMs / 1000)} seconds`;
  return lastSavedMs === null ? every : `${every} · last saved ${relativeTime(lastSavedMs, nowMs)}`;
}

/**
 * Background saves (workspace, settings) that failed: each failing key keeps its retry function, all are retried
 * every `interval` while any fails (and at once with `retryNow`). A retry reports back through `saved` / `failed`.
 * `visible` is false after `dismiss()` until every save succeeded and a new failure starts.
 */
export class SaveRetry {
  private readonly failing = new Map<string, () => void>();
  private timer: unknown = null;
  private dismissed = false;
  /** When a background save last succeeded (null: not yet in this page). */
  lastSaved: number | null = null;

  private readonly timers: Timers;
  private readonly now: () => number;
  private readonly changed: () => void;
  readonly interval: number;

  constructor(timers: Timers, now: () => number, changed: () => void = () => {}, interval = SAVE_RETRY_MS) {
    this.timers = timers;
    this.now = now;
    this.changed = changed;
    this.interval = interval;
  }

  /** A save is failing right now. */
  get failingCount(): number {
    return this.failing.size;
  }

  /** The card should be shown. */
  get visible(): boolean {
    return this.failing.size > 0 && !this.dismissed;
  }

  /** A retry is scheduled. */
  get scheduled(): boolean {
    return this.timer !== null;
  }

  failed(key: string, retry: () => void): void {
    this.failing.set(key, retry);
    if (this.timer === null) this.timer = this.timers.set(() => this.fire(), this.interval);
    this.changed();
  }

  saved(key: string): void {
    this.lastSaved = this.now();
    if (!this.failing.delete(key)) return;
    if (this.failing.size === 0) {
      this.stop();
      this.dismissed = false;
    }
    this.changed();
  }

  /** Retry now (and again every interval while failing). */
  retryNow(): void {
    this.stop();
    this.fire();
  }

  /** Hide the card; retries go on. */
  dismiss(): void {
    this.dismissed = true;
    this.changed();
  }

  private stop(): void {
    if (this.timer !== null) this.timers.clear(this.timer);
    this.timer = null;
  }

  private fire(): void {
    this.timer = null;
    for (const retry of [...this.failing.values()]) {
      try {
        retry();
      } catch {
        // A retry that throws counts as still failing; the next interval tries again.
      }
    }
    if (this.failing.size > 0 && this.timer === null) this.timer = this.timers.set(() => this.fire(), this.interval);
  }
}

// ---------------------------------------------------------------- lazy-load failures

/** A dynamic import (code-split chunk) failed to load, as opposed to an error of the opened component itself. */
export function isModuleLoadError(message: string): boolean {
  return /dynamically imported module|importing a module script failed|error loading dynamically imported|failed to load module script|chunkloaderror|unable to preload css|loading chunk \S+ failed/i.test(message);
}
