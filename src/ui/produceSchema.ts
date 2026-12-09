// v0.24 (board AD) — Produce dialog "Use schema": pick a subject and version, insert a template, check the JSON
// against the schema as you type (problems inline, Send stays off) and show how it will be encoded. Loaded lazily
// the first time "Use schema" is chosen. The backend encodes on send (kafka_produce with valueSchema).
import "../styles/registry.css";
import { api } from "../api";
import type { KafkaProduceSchema, RegistryProduceCheck, RegistryVersion } from "../types";
import { clear, errMsg, h } from "./dom";
import type { TextEditor } from "./editor";
import { kafkaSid } from "./kafka";
import { loadSubjects, subjectsOf } from "./registry";
import { formatLabel, pointerLine } from "./registryView";

export interface SchemaModeHost {
  connId: string;
  topic: string;
  editor: TextEditor;
  /** The hint at the right of the "Value" row. */
  hint: HTMLElement;
  /** Validity changed (the dialog restyles Send). */
  onChange: () => void;
}

export interface SchemaSummary {
  label: string;
  format: string;
  id: number;
  bytes: number;
}

export class SchemaMode {
  readonly el: HTMLElement;
  /** Problems list + encoding note, placed under the editor. */
  readonly below: HTMLElement;
  private subject: string | null;
  private version: number | null;
  private versions: RegistryVersion[] = [];
  private last: RegistryProduceCheck | null = null;
  private lastText: string | null = null;
  private error: string | null = null;
  private seq = 0;
  private timer: number | undefined;
  private selSubject: HTMLSelectElement;
  private selVersion: HTMLSelectElement;
  private chip: HTMLElement;
  private btnTpl: HTMLButtonElement;
  private alive = true;

  constructor(
    private host: SchemaModeHost,
    prefill?: KafkaProduceSchema | null,
  ) {
    this.subject = prefill?.subject ?? null;
    this.version = prefill?.version ?? null;
    this.selSubject = h("select", { class: "input mono sr-sel", "aria-label": "Subject" });
    this.selVersion = h("select", { class: "input sr-sel narrow", "aria-label": "Version" });
    this.chip = h("span", { class: "sr-badge ok" });
    this.btnTpl = h("button", { class: "kf-pill-btn", type: "button", onclick: () => this.insertTemplate() }, "Insert template");
    this.el = h("div", { class: "sr-prod-row" }, this.selSubject, this.selVersion, this.chip, h("div", { class: "spacer" }), this.btnTpl);
    this.below = h("div", { class: "sr-prod-below" });
    this.selSubject.addEventListener("change", () => {
      this.subject = this.selSubject.value || null;
      this.version = null;
      void this.loadVersions();
    });
    this.selVersion.addEventListener("change", () => {
      this.version = this.selVersion.value ? Number(this.selVersion.value) : null;
      this.last = null;
      this.check(true);
    });
    void this.loadSubjects();
  }

  destroy(): void {
    this.alive = false;
    window.clearTimeout(this.timer);
    this.host.editor.setLineMarks([]);
  }

  private async loadSubjects(): Promise<void> {
    const r = subjectsOf(this.host.connId) ?? (await loadSubjects(this.host.connId));
    if (!this.alive) return;
    const names = r?.subjects.map((s) => s.name) ?? [];
    if (!this.subject) this.subject = names.find((n) => n === `${this.host.topic}-value`) ?? names[0] ?? null;
    clear(this.selSubject);
    if (!names.length) this.selSubject.append(h("option", { value: "" }, r ? "No subjects" : "Registry unavailable"));
    for (const n of names) this.selSubject.append(h("option", { value: n }, n));
    if (this.subject && !names.includes(this.subject)) this.selSubject.append(h("option", { value: this.subject }, this.subject));
    this.selSubject.value = this.subject ?? "";
    await this.loadVersions();
  }

  private async loadVersions(): Promise<void> {
    const sid = kafkaSid(this.host.connId);
    this.versions = [];
    this.last = null;
    clear(this.selVersion);
    if (!sid || !this.subject) {
      this.render();
      return;
    }
    try {
      const d = await api.kafkaRegistrySubject(sid, this.subject);
      if (!this.alive) return;
      this.versions = d.versions;
    } catch (e) {
      this.error = errMsg(e);
    }
    const latest = this.versions[0]?.version;
    this.selVersion.append(h("option", { value: "" }, latest !== undefined ? `v${latest} · latest` : "latest"));
    for (const v of this.versions.slice(1)) this.selVersion.append(h("option", { value: String(v.version) }, `v${v.version}`));
    this.selVersion.value = this.version !== null && this.version !== latest ? String(this.version) : "";
    this.check(true);
  }

  /** Re-checks the editor text (debounced unless `now`). */
  check(now = false): void {
    window.clearTimeout(this.timer);
    this.lastText = null;
    this.host.onChange();
    this.renderHint();
    this.timer = window.setTimeout(() => void this.run(), now ? 0 : 300);
  }

  private async run(): Promise<void> {
    const sid = kafkaSid(this.host.connId);
    if (!sid || !this.subject) {
      this.render();
      return;
    }
    const text = this.host.editor.getText();
    const mine = ++this.seq;
    try {
      const r = await api.kafkaRegistryCheck(sid, this.subject, this.version, text.trim() ? text : null);
      if (!this.alive || mine !== this.seq) return;
      this.last = r;
      this.lastText = text;
      this.error = null;
    } catch (e) {
      if (!this.alive || mine !== this.seq) return;
      this.last = null;
      this.error = errMsg(e);
    }
    this.render();
    this.host.onChange();
  }

  private insertTemplate(): void {
    if (!this.last) return;
    this.host.editor.setText(this.last.template);
    this.host.editor.focus();
  }

  /** True when the current text was checked and encodes. */
  get ready(): boolean {
    const text = this.host.editor.getText();
    return !!this.last && this.lastText === text && text.trim() !== "" && this.last.issues.length === 0 && this.last.encodedBytes !== null;
  }

  get problems(): number {
    return this.last && this.lastText !== null ? this.last.issues.length : 0;
  }

  request(): KafkaProduceSchema | null {
    return this.subject ? { subject: this.subject, version: this.version } : null;
  }

  summary(): SchemaSummary | null {
    const c = this.last;
    if (!c || c.encodedBytes === null) return null;
    return { label: `${c.subject} v${c.version} · id ${c.schemaId}`, format: formatLabel(c.format), id: c.schemaId, bytes: c.encodedBytes };
  }

  private renderHint(): void {
    const hint = this.host.hint;
    const c = this.last;
    if (this.error) {
      hint.className = "kf-hint sr-bad";
      hint.textContent = "schema unavailable";
    } else if (!c || this.lastText === null) {
      hint.className = "kf-hint";
      hint.textContent = "checking…";
    } else if (!this.host.editor.getText().trim()) {
      hint.className = "kf-hint";
      hint.textContent = "empty — insert a template or type JSON";
    } else if (c.issues.length) {
      hint.className = "kf-hint sr-bad";
      hint.textContent = `${c.issues.length} problem${c.issues.length === 1 ? "" : "s"} · fix ${c.issues.length === 1 ? "it" : "them"} to send`;
    } else {
      hint.className = "kf-hint ok";
      hint.textContent = `✓ valid against ${c.subject} v${c.version}`;
    }
  }

  private render(): void {
    this.renderHint();
    const c = this.last;
    clear(this.chip);
    this.chip.textContent = c ? `${formatLabel(c.format)} · id ${c.schemaId}` : "";
    this.chip.style.display = c ? "" : "none";
    this.btnTpl.disabled = !c;
    clear(this.below);
    const text = this.host.editor.getText();
    const marks: { line: number; message: string }[] = [];
    if (this.error) this.below.append(h("div", { class: "sr-reason bad", role: "alert" }, this.error));
    if (c && this.lastText !== null) {
      const list = h("ul", { class: "sr-issues" });
      for (const i of c.issues) {
        const line = i.line ?? pointerLine(text, i.pointer) ?? 1;
        marks.push({ line, message: i.message });
        list.append(h("li", null, h("span", { class: "sr-ln mono" }, `line ${line}`), h("span", null, i.message)));
      }
      if (c.issues.length) this.below.append(list);
      const enc =
        c.issues.length || c.encodedBytes === null
          ? "Encodes to the Confluent wire format once valid."
          : `Sent as 00 · ${c.prefixHex.split(" ").slice(1).join(" ")} (schema id ${c.schemaId}) · ${formatLabel(c.format)} ${c.format === "json" ? "text" : "binary"}, ${c.encodedBytes} bytes.` + (c.notes.length ? " " + c.notes.join("; ") + "." : "");
      this.below.append(h("div", { class: "sr-enc" }, enc));
    }
    this.host.editor.setLineMarks(marks);
  }
}
