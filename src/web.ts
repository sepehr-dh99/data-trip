import type { Platform } from "./platform";
import { hasUnsavedWork } from "./platform";
import { EventHub, SseParser, unloadTransport, workspaceStorageKeys } from "./webClient";
import type { OpenStream } from "./webClient";
import { createWebFiles } from "./webFiles";
import { saveFailedCard } from "./webDialogs";
import { SaveRetry, instanceSubtitle, signInErrorText, signInLayout } from "./webUi";
import { h } from "./ui/dom";
import { toast } from "./ui/toast";
import "./styles/web.css";

type BrowserSession = { workspaceId: string; binding: string; guest: boolean; name?: string; method?: "oidc" | "local" | "guest" };
type Entry = {
  session: BrowserSession | null; anonymous: boolean; local: boolean; oidc: boolean; version: string; instanceName?: string | null;
};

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
  // v0.19: failed background saves (workspace / settings) show the save-failed card and are retried every 10 s.
  let renderCard = (): void => {};
  const retry = new SaveRetry({
    set: (run, ms) => window.setTimeout(run, ms),
    clear: (handle) => window.clearTimeout(handle as number),
  }, Date.now, () => renderCard());
  renderCard = saveFailedCard(retry);
  const platform: Platform = {
    ...files,
    mode: "web",
    version,
    preferences,
    account: { name: session.name, method: session.method, guest: session.guest },
    saveStatus: (key, again) => {
      if (again) retry.failed(key, again);
      else retry.saved(key);
    },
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
        else toast("Couldn’t sign out. Check your connection and try again.", "error");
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
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") void verify();
  });
  // The browser's own leave-page prompt while a SQL file has unsaved changes, a job runs or the workspace could not
  // be saved (not for reload()).
  window.addEventListener("beforeunload", (event) => {
    if (leaving || (!hasUnsavedWork() && retry.failingCount === 0)) return;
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

const LOGO = '<svg width="30" height="30" viewBox="0 0 64 64" fill="none" aria-hidden="true"><path d="M14.95 52.23V6.98H31.75A22.62 22.62 0 0 1 36.46 51.74" stroke="#FF1A3C" stroke-width="9.6" stroke-linecap="round" stroke-linejoin="round"/><circle cx="14.95" cy="52.23" r="6.8" stroke="#FF1A3C" stroke-width="5.7"/></svg>';

/** v0.19 sign-in screen (board X "Web access"): only the methods the instance enables; errors under the fields. */
function showEntry(entry: Entry, flags: { failed: boolean; signedOut: boolean }): void {
  const layout = signInLayout(entry, flags);
  const error = h("div", { class: "web-signin-error", role: "alert" });
  if (flags.failed) error.textContent = "Sign-in failed. Try again.";
  const controls: (HTMLButtonElement | HTMLInputElement)[] = [];
  const setBusy = (busy: boolean) => {
    for (const control of controls) control.disabled = busy;
  };
  const submit = (path: string, args: unknown) => {
    setBusy(true);
    error.textContent = "";
    void post<BrowserSession & { url?: string }>(path, args).then((result) => {
      if (result.url) location.assign(result.url);
      else {
        identity?.postMessage(result.binding);
        reload();
      }
    }, (failure) => {
      error.textContent = signInErrorText(failure);
      setBusy(false);
    });
  };
  const button = (label: string, cls: string, run?: () => void) => {
    const b = h("button", { class: "btn " + cls, type: run ? "button" : "submit" }, label);
    if (run) b.addEventListener("click", run);
    controls.push(b);
    return b;
  };
  const brand = h("div", { class: "web-signin-brand" }, h("span", { class: "web-signin-logo" }),
    h("div", null, h("div", { class: "web-signin-product" }, "DataTrip"),
      h("div", { class: "web-signin-instance" }, instanceSubtitle(entry.instanceName))));
  brand.firstElementChild!.innerHTML = LOGO;
  const card = h("main", { class: "web-signin-card", "aria-labelledby": "dt-signin-title" },
    brand, h("h1", { class: "web-signin-title", id: "dt-signin-title" }, "Sign in"));
  if (layout.sso) {
    card.append(button("Continue with single sign-on", "primary web-signin-main", () => submit("/login/oidc", {})));
    if (layout.divider) card.append(h("div", { class: "web-signin-divider" }, h("span"), "or with a DataTrip account", h("span")));
  }
  let username: HTMLInputElement | null = null;
  if (layout.password) {
    const input = (label: string, type: string, autocomplete: string) => {
      const field = h("input", { class: "input web-signin-input", type, placeholder: label, "aria-label": label, autocomplete, required: true });
      controls.push(field);
      return field;
    };
    username = input("Username", "text", "username");
    const password = input("Password", "password", "current-password");
    const form = h("form", { class: "web-signin-form" }, username, password, error,
      button("Sign in", (layout.passwordPrimary ? "primary" : "") + " web-signin-main"));
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      submit("/login/local", { username: username!.value, password: password.value });
      password.value = "";
    });
    card.append(form);
  } else {
    card.append(error);
  }
  if (layout.guest) {
    card.append(h("div", { class: "web-signin-guest" },
      button("Continue as guest", "web-signin-guest-btn", () => submit("/login/guest", {})),
      h("div", { class: "web-signin-note" }, "Guest work is kept only until you sign out or stop using it for a while.")));
  }
  card.append(h("div", { class: "web-signin-foot" }, "Your connections, saved passwords and query history are private to your account."));
  mount.replaceChildren(h("div", { class: "web-signin" }, card));
  (username ?? controls[0])?.focus();
}

async function boot(): Promise<void> {
  const query = new URLSearchParams(location.search);
  const flags = { failed: query.has("signInFailed"), signedOut: query.has("signedOut") };
  const entry = await request<Entry>("/session");
  if (entry.session) {
    await startWorkspace(entry.session, entry.version);
  } else if (signInLayout(entry, flags).auto) {
    // Guest-only instance on a fresh visit: no sign-in screen.
    const [session, bootstrap] = await Promise.all([post<BrowserSession>("/login/guest", {}), import("./bootstrap")]);
    await startWorkspace(session, entry.version, bootstrap);
  } else {
    showEntry(entry, flags);
  }
}

window.addEventListener("pagehide", (event) => { if (event.persisted) mount.hidden = true; });
window.addEventListener("pageshow", (event) => { if (event.persisted) reload(location.href); });
void boot().catch((error) => { mount.textContent = error.message || "Could not start DataTrip"; });
