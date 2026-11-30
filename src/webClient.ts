// Pure helpers of the browser client (event stream multiplexing, web key bindings, unload transport, open guards,
// display names of opaque file references). No DOM access and no imports, so `node scripts/test-web-client.mjs`
// can load this module directly. See CONTRACT.md "v0.18 — post-merge fixes".

// ---------------------------------------------------------------- server-sent events

export interface SseMessage {
  event: string;
  data: string;
}

/** Incremental `text/event-stream` parser: `event:` / `data:` fields, `:` comments (keep-alives), blank-line framing. */
export class SseParser {
  private buffer = "";
  private readonly limit: number;

  /** `limit`: the most characters one pending message may hold before the stream is treated as broken. */
  constructor(limit = 512 * 1024) {
    this.limit = limit;
  }

  /** Feeds decoded text; returns the messages it completed. Throws when a pending message exceeds the limit. */
  push(text: string): SseMessage[] {
    this.buffer = (this.buffer + text).replace(/\r\n/g, "\n");
    const out: SseMessage[] = [];
    let end: number;
    while ((end = this.buffer.indexOf("\n\n")) !== -1) {
      const block = this.buffer.slice(0, end);
      this.buffer = this.buffer.slice(end + 2);
      const message = parseBlock(block);
      if (message) out.push(message);
    }
    if (this.buffer.length > this.limit) {
      this.buffer = "";
      throw new Error("Event message too large");
    }
    return out;
  }
}

function parseBlock(block: string): SseMessage | null {
  let event = "message";
  const data: string[] = [];
  for (const line of block.split("\n")) {
    if (!line || line.startsWith(":")) continue;
    const colon = line.indexOf(":");
    const field = colon === -1 ? line : line.slice(0, colon);
    let value = colon === -1 ? "" : line.slice(colon + 1);
    if (value.startsWith(" ")) value = value.slice(1);
    if (field === "event") event = value;
    else if (field === "data") data.push(value);
  }
  return data.length ? { event, data: data.join("\n") } : null;
}

/** Reconnect delay after `failures` consecutive failed or dropped connections: 1 s, 2 s, 4 s … at most 30 s. */
export function backoffDelay(failures: number, base = 1000, max = 30_000): number {
  return Math.min(max, base * 2 ** Math.max(0, failures - 1));
}

export type Deliver = (event: string, data: string) => void;
/**
 * Opens the page's event stream. Resolves once the server accepted it (it is then subscribed to the session's events)
 * with `closed`, which settles when the stream ends; rejects when it could not connect. (`closed` is wrapped in an
 * object: a promise resolved with a promise would wait for the inner one.)
 */
export type OpenStream = (signal: AbortSignal, deliver: Deliver) => Promise<{ closed: Promise<void> }>;
export interface Timers {
  set(run: () => void, ms: number): unknown;
  clear(handle: unknown): void;
}

type Entry = { receive: (payload: unknown) => void };

/**
 * One shared event stream per page, multiplexed by event name. The stream is opened by the first subscription and
 * closed with the last one; a dropped or refused stream is reopened with backoff while anyone listens. Subscribing
 * never fails: progress events are best effort (a job's final state comes from its own request or `/jobs/{id}`).
 */
export class EventHub {
  private listeners = new Map<string, Set<Entry>>();
  private count = 0;
  private controller: AbortController | null = null;
  /** Settles when the current connection attempt has connected or failed (null when connected or idle). */
  private attempt: Promise<void> | null = null;
  private timer: unknown = null;
  private failures = 0;
  private disposed = false;
  private live = false;
  private readonly open: OpenStream;
  private readonly timers: Timers;

  constructor(open: OpenStream, timers: Timers) {
    this.open = open;
    this.timers = timers;
  }

  /** Active subscriptions (all event names). */
  get subscriptions(): number {
    return this.count;
  }

  /** The stream is open right now. */
  get connected(): boolean {
    return this.live;
  }

  /** A reconnect is scheduled. */
  get reconnecting(): boolean {
    return this.timer !== null;
  }

  /**
   * Adds a listener for `name`. Resolves (never rejects) with its unsubscribe function once the stream is open, or
   * right away when it cannot be opened now (it keeps retrying in the background).
   */
  subscribe(name: string, receive: (payload: unknown) => void): Promise<() => void> {
    if (this.disposed) return Promise.resolve(() => {});
    const entry: Entry = { receive };
    let set = this.listeners.get(name);
    if (!set) {
      set = new Set();
      this.listeners.set(name, set);
    }
    set.add(entry);
    this.count += 1;
    if (!this.controller && this.timer === null) this.connect();
    let done = false;
    const unsubscribe = (): void => {
      if (done) return;
      done = true;
      const current = this.listeners.get(name);
      if (current?.delete(entry)) {
        if (!current.size) this.listeners.delete(name);
        this.count -= 1;
        if (this.count === 0) this.stop();
      }
    };
    return (this.attempt ?? Promise.resolve()).then(() => unsubscribe);
  }

  /** Closes the stream and drops every listener (page unload / sign-out). */
  dispose(): void {
    this.disposed = true;
    this.listeners.clear();
    this.count = 0;
    this.stop();
  }

  private connect(): void {
    this.timer = null;
    const controller = new AbortController();
    this.controller = controller;
    let opened: Promise<{ closed: Promise<void> }>;
    try {
      opened = this.open(controller.signal, (event, data) => this.deliver(event, data));
    } catch (error) {
      opened = Promise.reject(error);
    }
    this.attempt = opened.then(() => undefined, () => undefined);
    opened.then(
      ({ closed }) => {
        if (this.controller !== controller) {
          closed.catch(() => undefined);
          return;
        }
        this.live = true;
        this.failures = 0;
        this.attempt = null;
        closed.then(() => this.ended(controller), () => this.ended(controller));
      },
      () => this.ended(controller),
    );
  }

  private ended(controller: AbortController): void {
    if (this.controller !== controller) return;
    this.controller = null;
    this.attempt = null;
    this.live = false;
    if (this.disposed || this.count === 0) return;
    this.failures += 1;
    this.timer = this.timers.set(() => this.connect(), backoffDelay(this.failures));
  }

  private stop(): void {
    if (this.timer !== null) this.timers.clear(this.timer);
    this.timer = null;
    const controller = this.controller;
    this.controller = null;
    this.attempt = null;
    this.live = false;
    controller?.abort();
  }

  private deliver(event: string, data: string): void {
    const set = this.listeners.get(event);
    if (!set?.size) return;
    let payload: unknown;
    try {
      payload = JSON.parse(data);
    } catch {
      return;
    }
    for (const entry of [...set]) {
      try {
        entry.receive(payload);
      } catch {
        // One listener's error must not stop the others or the stream.
      }
    }
  }
}

// ---------------------------------------------------------------- key bindings in the browser

/** Bindings the browser keeps for itself (new window / close tab / reopen tab / switch tab / quit). */
export const BROWSER_RESERVED: ReadonlySet<string> = new Set([
  "Mod-N", "Mod-Shift-N", "Mod-T", "Mod-Shift-T", "Mod-W", "Mod-Shift-W", "Mod-Q",
  "Ctrl-Tab", "Ctrl-Shift-Tab", "Ctrl-PageUp", "Ctrl-PageDown",
]);

/** Web defaults for actions whose preset binding is reserved by the browser. */
export const WEB_FALLBACKS: Readonly<Record<string, string>> = {
  newConsole: "Alt-N",
  closeTab: "Alt-W",
  reopenTab: "Alt-Shift-T",
  nextTab: "Alt-PageDown",
  prevTab: "Alt-PageUp",
};

/** A preset table for the browser: reserved bindings become the web defaults (unbound when there is none). */
export function webBindings<K extends string>(table: Readonly<Record<K, string>>): Record<K, string> {
  const out = { ...table } as Record<K, string>;
  for (const id of Object.keys(out) as K[]) {
    if (BROWSER_RESERVED.has(out[id])) out[id] = WEB_FALLBACKS[id] ?? "";
  }
  return out;
}

// ---------------------------------------------------------------- requests that must survive unload

/** Browsers cap the bodies of all in-flight `keepalive` requests of a page at 64 KiB together. */
export const KEEPALIVE_LIMIT = 64 * 1024;

/** `keepalive` when the body fits the remaining keepalive quota, else a regular fetch. */
export function unloadTransport(bytes: number, inFlightKeepalive = 0): "keepalive" | "fetch" {
  return bytes + inFlightKeepalive <= KEEPALIVE_LIMIT ? "keepalive" : "fetch";
}

// ---------------------------------------------------------------- lazy-load open guards

/** Per key: while an open is pending, further calls get the same promise instead of opening a second time. */
export function createOpenGuard(): <T>(key: string, open: () => Promise<T> | T) => Promise<T> {
  const pending = new Map<string, Promise<unknown>>();
  return <T>(key: string, open: () => Promise<T> | T): Promise<T> => {
    const running = pending.get(key);
    if (running) return running as Promise<T>;
    const started = Promise.resolve().then(open);
    const tracked = started.finally(() => {
      if (pending.get(key) === tracked) pending.delete(key);
    });
    pending.set(key, tracked);
    return tracked;
  };
}

// ---------------------------------------------------------------- browser file permissions

/**
 * What to do with a stored file handle's permission state: `request` only inside a user action (browsers reject
 * `requestPermission` without transient activation); off-gesture a `prompt` state is deferred to the next save / open.
 */
export function permissionStep(state: string, allowRequest: boolean, userActive: boolean): "ok" | "request" | "defer" | "deny" {
  if (state === "granted") return "ok";
  if (state !== "prompt") return "deny";
  return allowRequest && userActive ? "request" : "defer";
}

// ---------------------------------------------------------------- display names of web file references

const OPAQUE_FILE = /^(?:(?:browser-file|local)\/)?[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/(.+)$/i;

/** Workspace file IDs (`<uuid>/name`), browser handles (`browser-file/<uuid>/name`) and local picks (`local/<uuid>/name`). */
export function isOpaqueFileRef(path: string): boolean {
  return OPAQUE_FILE.test(path);
}

/** The text to show for a path: the file name for opaque web references, else the path itself. */
export function displayPath(path: string): string {
  const m = OPAQUE_FILE.exec(path);
  if (!m) return path;
  const name = m[1];
  return name.slice(Math.max(name.lastIndexOf("/"), name.lastIndexOf("\\")) + 1) || name;
}

// ---------------------------------------------------------------- sign-out cleanup

/** The localStorage keys of one web workspace (`dt.web.<workspace>.*`). */
export function workspaceStorageKeys(keys: Iterable<string>, workspaceId: string): string[] {
  const prefix = `dt.web.${workspaceId}.`;
  return [...keys].filter((key) => key.startsWith(prefix));
}
