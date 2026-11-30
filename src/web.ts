import type { Platform } from "./platform";
import { hasUnsavedWork } from "./platform";
import { EventHub, SseParser, unloadTransport, workspaceStorageKeys } from "./webClient";
import type { OpenStream } from "./webClient";
import { createWebFiles } from "./webFiles";
import "./styles/web.css";

type BrowserSession = { workspaceId: string; binding: string; guest: boolean };
type Entry = { session: BrowserSession | null; anonymous: boolean; local: boolean; oidc: boolean; version: string };

const mount = document.getElementById("app")!;
const entryPath = "/api/v1";
const identity = typeof BroadcastChannel === "function" ? new BroadcastChannel("datatrip-identity") : null;
const pageRequests = new AbortController();

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch(entryPath + path, { cache: "no-store", credentials: "same-origin", ...options });
  if (!response.ok) {
    const error = await response.json().catch(() => ({ message: response.statusText }));
    throw { ...error, status: response.status };
  }
  return (response.status === 204 ? null : await response.json()) as T;
}

/** Workspace and settings saves: never aborted by reload(), and sent with keepalive (when small enough) to outlive the page. */
const DURABLE = new Set(["/operations/save_workspace", "/operations/save_settings"]);
const durable = new Set<Promise<unknown>>();
let keepaliveBytes = 0;
let leaving = false;
let events: EventHub | null = null;

function post<T>(path: string, args: unknown, binding?: string): Promise<T> {
  const headers = { "Content-Type": "application/json", ...(binding ? { "X-DataTrip-Session": binding } : {}) };
  const body = JSON.stringify(args);
  if (!DURABLE.has(path)) return request<T>(path, { method: "POST", headers, body, signal: pageRequests.signal });
  const bytes = new TextEncoder().encode(body).length;
  const keepalive = unloadTransport(bytes, keepaliveBytes) === "keepalive";
  if (keepalive) keepaliveBytes += bytes;
  const sent: Promise<T> = request<T>(path, { method: "POST", headers, body, keepalive })
    .catch((error: unknown) => {
      // A keepalive request beyond the browser's quota fails (TypeError) before it is sent: send it normally.
      if (keepalive && error instanceof TypeError) return request<T>(path, { method: "POST", headers, body });
      throw error;
    })
    .finally(() => {
      if (keepalive) keepaliveBytes -= bytes;
      durable.delete(sent);
    });
  durable.add(sent);
  return sent;
}

function reload(url = "/"): void {
  leaving = true;
  pageRequests.abort();
  events?.dispose();
  mount.replaceChildren();
  // Let an in-flight workspace / settings save land first (bounded), so reloading does not lose it.
  const pending = [...durable];
  if (!pending.length) {
    location.replace(url);
    return;
  }
  void Promise.race([Promise.allSettled(pending), new Promise((resolve) => window.setTimeout(resolve, 3000))])
    .then(() => location.replace(url));
}

/** The page's single `/events` stream (multiplexed by EventHub). */
function openEvents(binding: string): OpenStream {
  return async (signal, deliver) => {
    const response = await fetch(`${entryPath}/events`, {
      cache: "no-store", credentials: "same-origin",
      headers: { "X-DataTrip-Session": binding, Accept: "text/event-stream" }, signal,
    });
    if (!response.ok || !response.body) {
      void response.body?.cancel().catch(() => undefined);
      throw new Error("Could not subscribe to job progress");
    }
    const reader = response.body.getReader();
    const closed = (async () => {
      const decoder = new TextDecoder();
      const parser = new SseParser();
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          for (const message of parser.push(decoder.decode(value, { stream: true }))) deliver(message.event, message.data);
        }
      } finally {
        void reader.cancel().catch(() => undefined);
      }
    })();
    return { closed };
  };
}

/** Sign-out: forget this workspace's browser-side data (preferences and remembered file handles). */
async function forgetBrowserData(session: BrowserSession, forgetHandles: () => Promise<void>): Promise<void> {
  if (session.guest) return;
  try {
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (key !== null) keys.push(key);
    }
    for (const key of workspaceStorageKeys(keys, session.workspaceId)) localStorage.removeItem(key);
  } catch {
    // Storage may be unavailable (privacy mode); nothing to clear then.
  }
  // Another tab of the same workspace can block the deletion until it reloads: don't wait for that.
  await Promise.race([forgetHandles().catch(() => undefined), new Promise((resolve) => window.setTimeout(resolve, 1500))]);
}

async function startWorkspace(session: BrowserSession, version: string, bootstrap?: typeof import("./bootstrap")): Promise<void> {
  const preferences = session.guest ? memoryPreferences() : {
    getItem: (key: string) => localStorage.getItem(`dt.web.${session.workspaceId}.${key}`),
    setItem: (key: string, value: string) => localStorage.setItem(`dt.web.${session.workspaceId}.${key}`, value),
  };
  const files = createWebFiles(session.binding, session.workspaceId, session.guest, pageRequests.signal, request, post);
  const hub = new EventHub(openEvents(session.binding), {
    set: (run, ms) => window.setTimeout(run, ms),
    clear: (handle) => window.clearTimeout(handle as number),
  });
  events = hub;
  const platform: Platform = {
    ...files,
    mode: "web",
    version,
    preferences,
    async invoke<T>(name: string, args?: Record<string, unknown>): Promise<T> {
      try {
        return await files.invoke<T>(name, args);
      } catch (error) {
        if ((error as { status?: number }).status === 401) reload("/?signedOut=1");
        throw error;
      }
    },
    listen: <T>(name: string, receive: (event: { payload: T }) => void) =>
      hub.subscribe(name, (payload) => receive({ payload: payload as T })),
    signOut: () => {
      void post("/logout", {}, session.binding).then(async () => {
        identity?.postMessage(null);
        await forgetBrowserData(session, files.forgetHandles);
        reload("/?signedOut=1");
      }, (error) => {
        if (error.status === 401) reload("/?signedOut=1");
        else alert("Could not sign out. Try again.");
      });
    },
  };
  const verify = async () => {
    try {
      const active = await request<Entry>("/session");
      if (active.session?.binding !== session.binding) reload("/?signedOut=1");
    } catch {
      // Keep the active editor if the server is temporarily unreachable.
    }
  };
  identity?.addEventListener("message", () => void verify());
  window.addEventListener("dt-workspace-save-failed", () => {
    if (document.querySelector(".web-save-failed")) return;
    const banner = document.createElement("button");
    banner.type = "button";
    banner.className = "web-save-failed";
    banner.textContent = "DataTrip could not save your workspace. Dismiss";
    banner.onclick = () => banner.remove();
    document.body.append(banner);
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") void verify();
  });
  // The browser's own leave-page prompt while a SQL file has unsaved changes or a job runs (not for reload()).
  window.addEventListener("beforeunload", (event) => {
    if (leaving || !hasUnsavedWork()) return;
    event.preventDefault();
    event.returnValue = "";
  });
  window.setInterval(() => void verify(), 30_000);
  const { start } = bootstrap ?? await import("./bootstrap");
  await start(platform);
}

function memoryPreferences(): Platform["preferences"] {
  const values = new Map<string, string>();
  return { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
}

function showEntry(entry: Entry, failed: boolean): void {
  const panel = document.createElement("main");
  panel.className = "web-entry";
  const title = document.createElement("h1");
  title.textContent = "DataTrip";
  const error = document.createElement("p");
  error.setAttribute("role", "status");
  if (failed) error.textContent = "Sign-in failed. Try again.";
  panel.append(title, error);
  const submit = (path: string, args: unknown) => {
    for (const button of panel.querySelectorAll("button")) button.disabled = true;
    error.textContent = "";
    void post<BrowserSession & { url?: string }>(path, args).then((result) => {
      if (result.url) location.assign(result.url);
      else {
        identity?.postMessage(result.binding);
        reload();
      }
    }, (failure) => {
      error.textContent = failure.message || "Could not reach DataTrip";
      for (const button of panel.querySelectorAll("button")) button.disabled = false;
    });
  };
  if (entry.local) {
    const form = document.createElement("form");
    const field = (label: string, type: string, autocomplete: string) => {
      const wrapper = document.createElement("label");
      wrapper.textContent = label;
      const input = document.createElement("input");
      input.type = type;
      input.setAttribute("autocomplete", autocomplete);
      input.required = true;
      wrapper.append(input);
      form.append(wrapper);
      return input;
    };
    const username = field("Username", "text", "username");
    const password = field("Password", "password", "current-password");
    const button = document.createElement("button");
    button.textContent = "Sign in";
    form.append(button);
    form.onsubmit = (event) => {
      event.preventDefault();
      submit("/login/local", { username: username.value, password: password.value });
      password.value = "";
    };
    panel.append(form);
  }
  if (entry.oidc) addButton("Sign in with your identity provider", "/login/oidc");
  if (entry.anonymous) addButton("Continue without signing in", "/login/guest");
  mount.replaceChildren(panel);

  function addButton(label: string, path: string): void {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = label;
    button.onclick = () => submit(path, {});
    panel.append(button);
  }
}

async function boot(): Promise<void> {
  const flags = new URLSearchParams(location.search);
  const failed = flags.has("signInFailed");
  const entry = await request<Entry>("/session");
  if (entry.session) {
    await startWorkspace(entry.session, entry.version);
  } else if (!failed && !flags.has("signedOut") && entry.anonymous && !entry.local && !entry.oidc) {
    const [session, bootstrap] = await Promise.all([post<BrowserSession>("/login/guest", {}), import("./bootstrap")]);
    await startWorkspace(session, entry.version, bootstrap);
  } else {
    showEntry(entry, failed);
  }
}

window.addEventListener("pagehide", (event) => { if (event.persisted) mount.hidden = true; });
window.addEventListener("pageshow", (event) => { if (event.persisted) reload(location.href); });
void boot().catch((error) => { mount.textContent = error.message || "Could not start DataTrip"; });
