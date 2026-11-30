export type CommandTransport = <T>(name: string, args?: Record<string, unknown>) => Promise<T>;
export type EventTransport = <T>(name: string, receive: (event: { payload: T }) => void) => Promise<() => void>;
type FileFilter = { name: string; extensions: string[] };
export interface OpenFileOptions {
  multiple?: false;
  directory?: false;
  defaultPath?: string;
  title?: string;
  filters?: FileFilter[];
  purpose?: "sql" | "script" | "import" | "text" | "material" | "sqlite";
}
export interface SaveFileOptions {
  defaultPath?: string;
  title?: string;
  filters?: FileFilter[];
  purpose?: "sql" | "output" | "sqlite";
  localCopy?: boolean;
}

export interface Platform {
  mode: "desktop" | "web";
  invoke: CommandTransport;
  listen: EventTransport;
  open: (options: OpenFileOptions) => Promise<string | null>;
  save: (options: SaveFileOptions) => Promise<string | null>;
  preferences: Pick<Storage, "getItem" | "setItem">;
  signOut?: () => void;
  version?: string;
  download?: (file: string) => void;
  /** Web: the signed-in account (sidebar account chip). */
  account?: WebAccount;
  /** Web: a background save (workspace / settings) failed (`retry` runs it again) or succeeded (`retry` null). */
  saveStatus?: (key: "workspace" | "settings", retry: (() => void) | null) => void;
  /** Web: asks the browser again for write access to a browser-granted file. Call it inside a click. */
  requestFileAccess?: (path: string) => Promise<boolean>;
}

export interface WebAccount {
  name?: string;
  method?: "oidc" | "local" | "guest";
  guest: boolean;
}

let platform: Platform;
export const setPlatform = (value: Platform): void => { platform = value; };
export const getPlatform = (): Platform => platform;
export const isDesktop = (): boolean => platform.mode === "desktop";
export const hasNativeMenu = (): boolean => isDesktop() && /Mac/.test(navigator.userAgent);
export const invoke: CommandTransport = (name, args) => platform.invoke(name, args);
export const listen: EventTransport = (name, receive) => platform.listen(name, receive);
export const open: Platform["open"] = (options) => platform.open(options);
export const save: Platform["save"] = (options) => platform.save(options);
export const preferences: Platform["preferences"] = {
  getItem: (key) => platform.preferences.getItem(key),
  setItem: (key, value) => platform.preferences.setItem(key, value),
};

// Unsaved work, for the browser's own leave-page prompt (web) — no UI of its own.
let jobs = 0;
let unsavedFiles: () => boolean = () => false;
/** Counts a long-running job (Import data, Run SQL file) until `work` settles. */
export function trackJob<T>(work: Promise<T>): Promise<T> {
  jobs += 1;
  return work.finally(() => {
    jobs -= 1;
  });
}
/** The shell reports whether any console bound to a SQL file has unsaved changes. */
export const setUnsavedFilesCheck = (check: () => boolean): void => {
  unsavedFiles = check;
};
/** A job is running or a SQL file has unsaved changes. */
export const hasUnsavedWork = (): boolean => {
  if (jobs > 0) return true;
  try {
    return unsavedFiles();
  } catch {
    return false;
  }
};
