// v0.24 (board AD) — Kafka schema registry state shared by the explorer's Schemas node, topic tabs and the produce
// dialog: per-connection subjects cache and opening subject tabs (the subject tab itself loads lazily).
import { api } from "../api";
import type { RegistrySubjects, SchemaRegistryConfig } from "../types";
import { dataHost } from "./dataTools";
import { guardOpen, reportOpenFailure } from "./dialogs";
import { errMsg } from "./dom";
import { kafkaSid } from "./kafka";
import { store } from "./state";

/** The connection's registry settings when set up and on. */
export function registryOf(connId: string): SchemaRegistryConfig | null {
  const r = store.conns.get(connId)?.config.kafka?.schemaRegistry ?? null;
  return r && r.enabled && r.url.trim() ? r : null;
}

interface Entry {
  sid: string;
  data: RegistrySubjects | null;
  error: string | null;
  promise: Promise<RegistrySubjects | null> | null;
}

const cache = new Map<string, Entry>();
const listeners = new Set<(connId: string) => void>();

export function onSubjects(fn: (connId: string) => void): void {
  listeners.add(fn);
}

function emit(connId: string): void {
  for (const l of listeners) l(connId);
}

function entryOf(connId: string): Entry | undefined {
  const c = cache.get(connId);
  const sid = kafkaSid(connId);
  return c && sid && c.sid === sid ? c : undefined;
}

export function subjectsOf(connId: string): RegistrySubjects | null {
  return entryOf(connId)?.data ?? null;
}

export function subjectsState(connId: string): { loading: boolean; error: string | null; loaded: boolean } {
  const c = entryOf(connId);
  return { loading: !!c?.promise, error: c?.error ?? null, loaded: !!c?.data };
}

/** Loads (or with `fresh` re-reads) the registry's subjects of a connected Kafka data source. */
export function loadSubjects(connId: string, fresh = false): Promise<RegistrySubjects | null> {
  const sid = kafkaSid(connId);
  if (!sid || !registryOf(connId)) return Promise.resolve(null);
  const cur = entryOf(connId);
  if (cur?.promise) return cur.promise;
  if (cur?.data && !fresh) return Promise.resolve(cur.data);
  const entry: Entry = { sid, data: fresh ? null : cur?.data ?? null, error: null, promise: null };
  cache.set(connId, entry);
  entry.promise = api
    .kafkaRegistrySubjects(sid)
    .then((r) => {
      entry.data = r;
      return r;
    })
    .catch((e) => {
      entry.error = errMsg(e);
      entry.data = null;
      return null;
    })
    .finally(() => {
      entry.promise = null;
      emit(connId);
    });
  emit(connId);
  return entry.promise;
}

export function forgetSubjects(connId: string): void {
  cache.delete(connId);
}

/** Opens (or focuses) the tab of a registry subject. */
export function openSubject(connId: string, subject: string): void {
  void guardOpen(`subject\u0000${connId}\u0000${subject}`, async () => {
    const h = dataHost();
    if (!(await h.ensureConnected(connId))) return;
    try {
      const { SubjectPane } = await import("./subjectPane");
      const open = h.tabs().find((p): p is InstanceType<typeof SubjectPane> => p instanceof SubjectPane && p.matches(connId, subject));
      if (open) {
        h.activate(open);
        return;
      }
      h.addTab(new SubjectPane(connId, subject));
    } catch (error) {
      reportOpenFailure("Schema subject", error);
    }
  });
}
