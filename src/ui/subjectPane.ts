// v0.24 (board AD) — a schema-registry subject in a tab: versions with their schema ids, the compatibility level
// and where it is set (subject or global default), the schema (Avro JSON, .proto, JSON Schema) highlighted, a
// line diff against the previous version, which topic uses it and what it references. Read-only: nothing is
// registered, changed or deleted. Loaded lazily (registry.ts → openSubject).
import "../styles/registry.css";
import { api } from "../api";
import type { RegistrySchemaText, RegistrySubjectDetail } from "../types";
import { clear, copyText, errMsg, h, icon } from "./dom";
import { kafkaSid } from "./kafka";
import { registryOf } from "./registry";
import { compatSource, formatLabel, lineDiff, prettySchema, subjectTopic } from "./registryView";
import type { DiffLine } from "./registryView";
import { store } from "./state";
import type { TabPane } from "./tabs";
import { toast } from "./toast";

type View = "schema" | "diff";

/** Token classes for one line of a schema (JSON or .proto). */
function tint(line: string, proto: boolean): HTMLElement {
  const out = h("span", { class: "sr-code" });
  const re = proto
    ? /(\/\/.*$)|("(?:[^"\\]|\\.)*")|(\b\d+\b)|([A-Za-z_][A-Za-z0-9_.]*)|(\s+)|(.)/g
    : /("(?:[^"\\]|\\.)*")(?=\s*:)|("(?:[^"\\]|\\.)*")|(-?\d+(?:\.\d+)?)|(\btrue\b|\bfalse\b|\bnull\b)|(\s+)|(.)/g;
  const KW = /^(syntax|package|import|message|enum|repeated|optional|required|oneof|map|reserved|option|service|rpc|returns)$/;
  const TY = /^(string|int32|int64|uint32|uint64|sint32|sint64|fixed32|fixed64|sfixed32|sfixed64|bool|double|float|bytes|google\.protobuf\.[A-Za-z]+)$/;
  let m: RegExpExecArray | null;
  while ((m = re.exec(line))) {
    let cls = "";
    if (proto) {
      if (m[1]) cls = "c";
      else if (m[2]) cls = "s";
      else if (m[3]) cls = "n";
      else if (m[4] && KW.test(m[4])) cls = "kw";
      else if (m[4] && TY.test(m[4])) cls = "ty";
      else if (m[6]) cls = "p";
    } else if (m[1]) cls = "k";
    else if (m[2]) cls = "s";
    else if (m[3]) cls = "n";
    else if (m[4]) cls = "kw";
    else if (m[6]) cls = "p";
    out.append(cls ? h("span", { class: "sr-t-" + cls }, m[0]) : document.createTextNode(m[0]));
  }
  if (!line) out.textContent = "​";
  return out;
}

export class SubjectPane implements TabPane {
  readonly kind = "subject" as const;
  readonly el: HTMLElement;
  readonly controls: HTMLElement = h("div", { class: "cap-controls" });
  title: string;
  database: string | null = null;
  readonly tabIcon = { icon: "braces", cls: "tt-subject" };
  private detail: RegistrySubjectDetail | null = null;
  private texts = new Map<number, RegistrySchemaText>();
  private ver: number | null = null;
  private view: View = "schema";
  private error: string | null = null;
  private loading = false;
  private copied = false;
  private seq = 0;

  constructor(
    public connId: string,
    readonly subject: string,
  ) {
    this.title = subject;
    this.el = h("div", { class: "sr-pane", tabindex: "-1" });
    this.render();
    void this.load();
  }

  matches(connId: string, subject: string): boolean {
    return this.connId === connId && this.subject === subject;
  }

  get effectiveDatabase(): string | null {
    return null;
  }
  get isRunning(): boolean {
    return false;
  }
  focus(): void {
    this.el.focus({ preventScroll: true });
  }
  async dispose(): Promise<void> {}
  dropSession(): void {
    this.error = "The connection was closed. Reconnect and reload.";
    this.render();
  }
  updateSchema(): void {}
  async switchDatabase(): Promise<void> {}
  async switchConnection(): Promise<void> {}
  currentSchemaName(): string | null {
    return null;
  }
  async setDefaultSchema(): Promise<void> {}

  private async load(): Promise<void> {
    const mine = ++this.seq;
    const sid = kafkaSid(this.connId);
    this.loading = true;
    this.error = null;
    this.render();
    if (!sid || !registryOf(this.connId)) {
      this.loading = false;
      this.error = sid ? null : "Not connected.";
      this.render();
      return;
    }
    try {
      const d = await api.kafkaRegistrySubject(sid, this.subject);
      if (mine !== this.seq) return;
      this.detail = d;
      this.texts.set(d.latest.version, d.latest);
      if (this.ver === null || !d.versions.some((v) => v.version === this.ver)) this.ver = d.latest.version;
      await this.ensureTexts();
    } catch (e) {
      if (mine !== this.seq) return;
      this.error = errMsg(e);
    } finally {
      if (mine === this.seq) {
        this.loading = false;
        this.render();
      }
    }
  }

  /** The selected version's text, and the previous version's for the diff. */
  private async ensureTexts(): Promise<void> {
    const sid = kafkaSid(this.connId);
    if (!sid || this.ver === null) return;
    const want = [this.ver, this.prevVersion()].filter((v): v is number => v !== null && !this.texts.has(v));
    for (const v of want) {
      try {
        this.texts.set(v, await api.kafkaRegistrySchema(sid, this.subject, v));
      } catch (e) {
        this.error = errMsg(e);
      }
    }
  }

  private prevVersion(): number | null {
    const vs = this.detail?.versions ?? [];
    const i = vs.findIndex((v) => v.version === this.ver);
    return i >= 0 && i + 1 < vs.length ? vs[i + 1].version : null;
  }

  private async pick(v: number): Promise<void> {
    this.ver = v;
    this.copied = false;
    await this.ensureTexts();
    this.render();
  }

  private lines(v: number | null): string[] {
    const t = v === null ? undefined : this.texts.get(v);
    return t ? prettySchema(t.schema, t.format).replace(/\n$/, "").split("\n") : [];
  }

  private render(): void {
    clear(this.el);
    if (!registryOf(this.connId)) {
      const name = store.conns.get(this.connId)?.config.name ?? "this data source";
      this.el.append(
        this.message("braces", `No schema registry for ${name}`, "Add the registry URL to decode Avro, Protobuf and JSON Schema messages and browse their subjects here.", null, [
          ["Set up schema registry…", () => window.dispatchEvent(new CustomEvent("dt-edit-connection", { detail: this.connId })), true],
        ]),
      );
      return;
    }
    const d = this.detail;
    if (!d) {
      if (this.error) {
        this.el.append(
          this.message("alert", "Couldn’t reach the schema registry", "Topics, messages and consumer groups still work; registry-encoded messages show raw until it answers.", this.error, [
            ["Retry", () => void this.load(), true],
            ["Edit connection…", () => window.dispatchEvent(new CustomEvent("dt-edit-connection", { detail: this.connId })), false],
          ]),
        );
      } else {
        this.el.append(h("div", { class: "sr-center", role: "status" }, h("span", { class: "spinner", "aria-hidden": "true" }), h("div", { class: "sr-msg-title" }, `Reading ${this.subject} from the registry…`)));
      }
      return;
    }
    const fmt = d.latest.format;
    const cur = this.ver !== null ? this.texts.get(this.ver) : undefined;
    const prev = this.prevVersion();
    const view: View = prev !== null ? this.view : "schema";
    const topic = subjectTopic(this.subject);
    const chip = (t: string | HTMLElement, title = ""): HTMLElement => h("span", { class: "kf-chip", title }, t);
    const head = h(
      "div",
      { class: "kf-head sr-head-row" },
      h("span", { class: "kf-name mono", title: this.subject }, this.subject),
      h("span", { class: "sr-badge fmt-" + fmt }, formatLabel(fmt)),
      chip(`${d.versions.length} version${d.versions.length === 1 ? "" : "s"}`),
      chip(`latest v${d.latest.version} · id ${d.latest.id}`),
      d.compatibility
        ? chip(
            h("span", null, "compatibility ", h("b", null, d.compatibility), " ", h("span", { class: "dim" }, compatSource(d.compatibilitySource))),
            d.compatibilitySource === "subject" ? `GET /config/${this.subject} (subject override)` : `GET /config/${this.subject} → falls back to /config`,
          )
        : null,
      h("div", { class: "spacer" }),
      topic && store.conns.get(this.connId)
        ? h("button", { class: "kf-pill-btn", type: "button", onclick: () => this.openTopic(topic.topic) }, icon("topic", 13), "Open topic")
        : null,
      h(
        "button",
        {
          class: "kf-pill-btn",
          type: "button",
          disabled: !cur,
          onclick: () =>
            void copyText(cur ? prettySchema(cur.schema, cur.format) : "").then(() => {
              this.copied = true;
              this.render();
              toast("Schema copied", "ok");
            }),
        },
        this.copied ? "Copied ✓" : "Copy schema",
      ),
      h("button", { class: "kf-icon-btn", type: "button", title: "Reload", "aria-label": "Reload", onclick: () => void this.load() }, icon("refresh", 14)),
    );
    const list = h("div", { class: "sr-versions", role: "listbox", "aria-label": "Versions" }, h("div", { class: "sr-vhead" }, "Versions"));
    for (const v of d.versions) {
      const on = v.version === this.ver;
      const base = view === "diff" && v.version === prev;
      list.append(
        h(
          "button",
          { class: "sr-ver" + (on ? " on" : "") + (base ? " base" : ""), type: "button", role: "option", "aria-selected": String(on), onclick: () => void this.pick(v.version) },
          h("b", null, `v${v.version}`),
          h("span", { class: "mono dim" }, v.id !== null ? `id ${v.id}` : ""),
          h("span", { class: "spacer" }),
          v.version === d.latest.version ? h("span", { class: "sr-tag ok" }, "latest") : base ? h("span", { class: "sr-tag warn" }, "base") : null,
        ),
      );
    }
    if (d.truncated) list.append(h("div", { class: "sr-vfoot" }, "Older versions are listed without ids."));
    list.append(h("div", { class: "sr-vfoot" }, "The registry keeps no dates for versions, only numbers and ids."));

    const seg = h(
      "div",
      { class: "kf-seg", role: "radiogroup", "aria-label": "Schema view" },
      ([["schema", "Schema"], ...(prev !== null ? [["diff", `Diff with v${prev}`]] : [])] as [View, string][]).map(([v, t]) =>
        h("button", { type: "button", class: "kf-seg-btn" + (view === v ? " on" : ""), role: "radio", "aria-checked": String(view === v), onclick: () => ((this.view = v), this.render()) }, t),
      ),
    );
    const code = h("div", { class: "sr-codebox mono", tabindex: "0", "aria-label": "Schema" });
    let info = "";
    let sum = "";
    const proto = fmt === "protobuf";
    if (view === "diff" && prev !== null) {
      const diff: DiffLine[] = lineDiff(this.lines(prev), this.lines(this.ver));
      const add = diff.filter((x) => x.op === "+").length;
      const del = diff.filter((x) => x.op === "-").length;
      let n = 0;
      for (const x of diff) {
        if (x.op !== "-") n++;
        code.append(h("div", { class: "sr-line" + (x.op === "+" ? " add" : x.op === "-" ? " del" : "") }, h("span", { class: "sr-mark" }, x.op === " " ? "" : x.op === "-" ? "−" : "+"), h("span", { class: "sr-ln" }, x.op === "-" ? "" : String(n)), tint(x.t, proto)));
      }
      const pid = d.versions.find((v) => v.version === prev)?.id;
      const cid = d.versions.find((v) => v.version === this.ver)?.id;
      info = `v${prev} (id ${pid ?? "?"}) → v${this.ver} (id ${cid ?? "?"})`;
      sum = add || del ? `+${add} −${del} lines${d.compatibility ? " · registered under " + d.compatibility : ""}` : "no text change";
    } else {
      this.lines(this.ver).forEach((l, i) => code.append(h("div", { class: "sr-line" }, h("span", { class: "sr-mark" }), h("span", { class: "sr-ln" }, String(i + 1)), tint(l, proto))));
      info = cur ? `v${cur.version} · schema id ${cur.id}` : this.loading ? "loading…" : "";
    }
    const lang = fmt === "avro" ? "Avro schema (JSON)" : proto ? ".proto" : "JSON Schema";
    const refs = cur?.references.length ? cur.references.map((r) => `${r.name} (${r.subject} v${r.version})`).join(", ") : "none";
    const panel = h(
      "div",
      { class: "sr-codepanel" },
      h("div", { class: "sr-codehead" }, seg, h("span", { class: "dim" }, info), h("div", { class: "spacer" }), sum ? h("span", { class: "dim" }, sum) : null, h("span", { class: "sr-lang" }, lang)),
      code,
      h(
        "div",
        { class: "sr-codefoot" },
        h("span", null, "Used by ", h("span", { class: "mono" }, topic ? `${topic.topic} (${topic.role})` : "— (not a topic-name subject)")),
        h("span", null, "References ", h("span", { class: "mono" }, refs)),
        h("div", { class: "spacer" }),
        h("span", null, "Read-only here · no register / delete"),
      ),
    );
    this.el.append(head, this.error ? h("div", { class: "sr-reason bad sr-inline", role: "alert" }, this.error) : "", h("div", { class: "sr-body" }, list, panel));
  }

  private message(ic: string, title: string, sub: string, err: string | null, buttons: [string, () => void, boolean][]): HTMLElement {
    return h(
      "div",
      { class: "sr-center", role: err ? "alert" : "status" },
      h("span", { class: "sr-msg-ico" + (err ? " bad" : "") }, icon(ic, 18)),
      h("div", { class: "sr-msg-title" }, title),
      h("div", { class: "sr-msg-sub" }, sub),
      err ? h("div", { class: "sr-msg-err mono" }, err) : null,
      h("div", { class: "sr-msg-btns" }, buttons.map(([t, fn, pri]) => h("button", { class: "btn" + (pri ? " primary" : ""), type: "button", onclick: fn }, t))),
    );
  }

  private openTopic(topic: string): void {
    // The explorer host opens topic tabs; the shell listens for this event (same path as the navigator).
    window.dispatchEvent(new CustomEvent("dt-open-topic", { detail: { connId: this.connId, topic } }));
  }
}
