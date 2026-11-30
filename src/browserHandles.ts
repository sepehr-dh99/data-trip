// Browser-granted SQL file access. Handle IDs are opaque and scoped to the workspace.
import { permissionStep } from "./webClient";

type WritableFile = {
  write(bytes: Blob): Promise<void>;
  close(): Promise<void>;
  abort(): Promise<void>;
};
type Handle = FileSystemFileHandle & {
  queryPermission(options: { mode: "read" | "readwrite" }): Promise<PermissionState>;
  requestPermission(options: { mode: "read" | "readwrite" }): Promise<PermissionState>;
  createWritable(): Promise<WritableFile>;
};
type FilePickers = Window & {
  showOpenFilePicker?: (options: { multiple: false }) => Promise<Handle[]>;
  showSaveFilePicker?: (options: { suggestedName: string }) => Promise<Handle>;
};

const isBrowserFile = (path: string): boolean => path.startsWith("browser-file/");
const pickers = window as FilePickers;
const fileChanged = (name: string) => new Error(`FILE_CHANGED: ${name} was changed on disk after you opened it.`);
/** Transient user activation (a click / key press just now): browsers only show a permission prompt then. */
const userActive = (): boolean => (navigator as Navigator & { userActivation?: { isActive: boolean } }).userActivation?.isActive ?? false;
/** Off-gesture access to a file whose permission must be asked again: the file-access strip offers Grant access. */
export const PERMISSION_DEFERRED = "PERMISSION_DEFERRED";

/**
 * Checks (and only inside a user action, when `allowRequest`, asks for) access to a stored handle. A "prompt" state
 * outside a user action throws PERMISSION_DEFERRED instead of calling requestPermission (which would throw).
 */
async function ensurePermission(handle: Handle, mode: "read" | "readwrite", allowRequest: boolean): Promise<void> {
  const step = permissionStep(await handle.queryPermission({ mode }), allowRequest, userActive());
  if (step === "ok") return;
  if (step === "request" && await handle.requestPermission({ mode }) === "granted") return;
  if (step === "defer") throw new Error(`${PERMISSION_DEFERRED}: The browser needs your OK again to use ${handle.name}.`);
  throw new Error(mode === "read" ? "Permission to read this file was denied" : "Permission to save this file was denied");
}

export function browserHandles(workspaceId: string, guest: boolean) {
  let database: Promise<IDBDatabase> | undefined;
  const memory = new Map<string, Handle>();

  function openDatabase(): Promise<IDBDatabase> {
    database ??= new Promise((resolve, reject) => {
      const request = indexedDB.open(`datatrip-files-${workspaceId}`, 1);
      request.onupgradeneeded = () => request.result.createObjectStore("handles");
      request.onerror = () => reject(request.error);
      request.onsuccess = () => resolve(request.result);
    });
    return database;
  }

  async function store(handle: Handle): Promise<string> {
    const id = `browser-file/${crypto.randomUUID()}/${handle.name}`;
    memory.set(id, handle);
    if (!guest) {
      const db = await openDatabase();
      await new Promise<void>((resolve, reject) => {
        const transaction = db.transaction("handles", "readwrite");
        transaction.objectStore("handles").put(handle, id);
        transaction.onerror = () => reject(transaction.error);
        transaction.oncomplete = () => resolve();
      });
    }
    return id;
  }

  async function get(id: string): Promise<Handle> {
    let handle = memory.get(id);
    if (!handle && !guest) {
      const db = await openDatabase();
      handle = await new Promise<Handle | undefined>((resolve, reject) => {
        const request = db.transaction("handles").objectStore("handles").get(id);
        request.onerror = () => reject(request.error);
        request.onsuccess = () => resolve(request.result as Handle | undefined);
      });
      if (handle) memory.set(id, handle);
    }
    if (!handle) throw new Error("This browser does not have the file handle. Choose the file again.");
    return handle;
  }

  /** `allowRequest`: may ask for permission (only effective inside a user action); false for background checks. */
  async function file(id: string, allowRequest = true): Promise<File> {
    const handle = await get(id);
    await ensurePermission(handle, "read", allowRequest);
    return handle.getFile();
  }

  async function save(
    id: string, text: string, expectedMtimeMs: number | null, bom: boolean,
  ): Promise<{ mtimeMs: number }> {
    const handle = await get(id);
    await ensurePermission(handle, "readwrite", true);
    const before = await handle.getFile();
    if (expectedMtimeMs !== null && before.lastModified !== expectedMtimeMs) throw fileChanged(before.name);
    const stream = await handle.createWritable();
    try {
      await stream.write(new Blob([bom ? "\uFEFF" : "", text], { type: "text/plain;charset=utf-8" }));
      if (expectedMtimeMs !== null && (await handle.getFile()).lastModified !== expectedMtimeMs) throw fileChanged(before.name);
      await stream.close();
    } catch (error) {
      await stream.abort().catch(() => {});
      throw error;
    }
    return { mtimeMs: (await handle.getFile()).lastModified };
  }

  /**
   * Grant access (v0.19 file-access strip): asks for read/write access again. Only called from a click, so the browser
   * shows its prompt; true when access is granted.
   */
  async function request(id: string): Promise<boolean> {
    const handle = await get(id);
    if (await handle.queryPermission({ mode: "readwrite" }) === "granted") return true;
    return await handle.requestPermission({ mode: "readwrite" }) === "granted";
  }

  /** Sign-out: closes and deletes this workspace's handle database (datatrip-files-<workspace>). */
  async function forget(): Promise<void> {
    memory.clear();
    const opened = database;
    database = undefined;
    if (opened) (await opened.catch(() => null))?.close();
    if (guest) return;
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.deleteDatabase(`datatrip-files-${workspaceId}`);
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
    });
  }

  return {
    isBrowserFile,
    file,
    save,
    request,
    forget,
    open: pickers.showOpenFilePicker && (async () => {
      try {
        const [handle] = await pickers.showOpenFilePicker!({ multiple: false });
        return handle ? store(handle) : null;
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") return null;
        throw error;
      }
    }),
    saveAs: pickers.showSaveFilePicker && (async (suggestedName: string) => {
      try {
        return store(await pickers.showSaveFilePicker!({ suggestedName }));
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") return null;
        throw error;
      }
    }),
  };
}
