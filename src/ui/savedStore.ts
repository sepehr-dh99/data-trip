// Saved queries (v0.25, board AE): reads and writes the library through the backend (`get_saved_queries` /
// `save_saved_queries`: <config>/saved_queries.json, in the signed-in user's own workspace on the hosted build, so
// never shared with other users). Every change re-reads the stored document first and applies on top of it, one at a
// time, so two windows or browser sessions of the same user don't overwrite each other's additions.
import { api } from "../api";
import { emptyLibrary, parseLibrary } from "./savedModel";
import type { Library } from "./savedModel";

/** Window event fired after the stored library changed (the drawer and the palette refresh). */
export const SAVED_CHANGED = "dt-saved-changed";

let cache: Library | null = null;
let chain: Promise<unknown> = Promise.resolve();

/** The last loaded library (null before the first load). */
export const peekLibrary = (): Library | null => cache;

export async function loadLibrary(): Promise<Library> {
  const raw = await api.getSavedQueries();
  cache = parseLibrary(raw, Date.now());
  return cache;
}

/** A new query id (random, unique enough across devices). */
export function newId(): string {
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === "function") return c.randomUUID();
  return "q" + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
}

/**
 * Applies `change` to the freshly read library and stores the result; `change` returns the new library, or null for
 * "nothing to do". Changes run one after the other; the promise resolves with the stored library.
 */
export function mutateLibrary(change: (lib: Library) => Library | null): Promise<Library> {
  const run = async (): Promise<Library> => {
    const current = await loadLibrary();
    const next = change(current);
    if (!next) return current;
    await api.saveSavedQueries({ ...next } as unknown as Record<string, unknown>);
    cache = next;
    window.dispatchEvent(new CustomEvent(SAVED_CHANGED));
    return next;
  };
  const p = chain.then(run, run);
  chain = p.catch(() => undefined);
  return p;
}

export { emptyLibrary };
