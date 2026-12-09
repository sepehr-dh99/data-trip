// v0.24 (board AD) — the Kafka connection dialog's "Schema Registry" section: URL, Confluent / Apicurio API,
// none / basic / bearer authentication (secrets go to the keychain / encrypted store via set_registry_secret),
// "Trust the brokers' CA" and Test registry (401 / timeout / not-a-registry reported precisely).
import "../styles/registry.css";
import { api } from "../api";
import type { ConnectionConfig, RegistryCheck, SchemaRegistryConfig } from "../types";
import { clear, errMsg, h, icon } from "./dom";
import { helpHint } from "./help";
import { isDesktop } from "../platform";

export interface RegistrySection {
  el: HTMLElement;
  /** The block to save in `kafka.schemaRegistry` (null when never set up and still off). */
  value(): SchemaRegistryConfig | null;
  /** The secret to store after saving: null = keep the stored one, "" = clear. */
  secretArg(): string | null;
  problem(): string | null;
  /** Kafka-only; "Same as SASL" needs a SASL protocol; the brokers' CA path is shown next to the checkbox. */
  sync(o: { kafka: boolean; sasl: boolean; caPath: string }): void;
}

export interface RegistryOpts {
  editing: boolean;
  /** The dialog's current config (for Test registry). */
  config: () => ConnectionConfig;
  /** The typed SASL password (null = the stored one). */
  password: () => string | null;
}

type Api = "confluent" | "apicurio";
type Auth = "none" | "basic" | "bearer";

export function registrySection(initial: SchemaRegistryConfig | null | undefined, o: RegistryOpts): RegistrySection {
  let enabled = initial?.enabled === true;
  let apiKind: Api = initial?.api === "apicurio" ? "apicurio" : "confluent";
  let auth: Auth = initial?.auth === "basic" || initial?.auth === "bearer" ? initial.auth : "none";
  const initialAuth = auth;
  let sameSasl = initial?.sameAsSasl === true;
  let trustCa = initial?.trustBrokerCa === true;
  let saslOn = false;
  let caPath = "";

  const sw = h("button", { class: "sw", type: "button", role: "switch", "aria-label": "Use a schema registry for this cluster" });
  const state = h("span", { class: "ssh-state" });
  const inUrl = h("input", { class: "input mono", type: "text", value: initial?.url ?? "", spellcheck: false, autocomplete: "off", "aria-label": "Registry URL" });
  const inUser = h("input", { class: "input mono", type: "text", value: initial?.username ?? "", spellcheck: false, autocomplete: "off", "aria-label": "Registry user" });
  const keepHint = o.editing && initialAuth !== "none" ? "Leave blank to keep the saved secret" : "";
  const inPass = h("input", { class: "input", type: "password", autocomplete: "new-password", placeholder: keepHint, "aria-label": "Registry password" });
  const inToken = h("input", { class: "input", type: "password", autocomplete: "new-password", placeholder: keepHint || "eyJ…", "aria-label": "Bearer token" });
  const chkSame = h("input", { type: "checkbox", checked: sameSasl });
  const chkCa = h("input", { type: "checkbox", checked: trustCa });
  const caLabel = h("span", { class: "mono sr-ca-path" });
  const result = h("div", { class: "test-result", role: "status", "aria-live": "polite" });
  const btnTest = h("button", { type: "button", class: "btn" }, icon("plug", 14), "Test registry");

  const seg = <T extends string>(label: string, opts: [T, string][], get: () => T, set: (v: T) => void): HTMLElement => {
    const el = h("div", { class: "seg", role: "radiogroup", "aria-label": label });
    const paint = (): void => {
      clear(el);
      for (const [v, t] of opts) {
        el.append(
          h("button", { type: "button", class: "seg-btn" + (get() === v ? " on" : ""), role: "radio", "aria-checked": String(get() === v), onclick: () => (set(v), sync()) }, t),
        );
      }
    };
    segPainters.push(paint);
    return el;
  };
  const segPainters: (() => void)[] = [];
  const apiSeg = seg<Api>("Registry API", [["confluent", "Confluent"], ["apicurio", "Apicurio"]], () => apiKind, (v) => {
    apiKind = v;
    if (v === "apicurio" && inUrl.value.trim() && !/\/apis\/ccompat\/v\d+\/?$/.test(inUrl.value.trim())) inUrl.placeholder = "https://registry.example.com/apis/ccompat/v7";
  });
  const authSeg = seg<Auth>("Registry authentication", [["none", "None"], ["basic", "Basic"], ["bearer", "Bearer token"]], () => auth, (v) => (auth = v));
  const field = (label: string, input: HTMLElement, cls = ""): HTMLElement => h("label", { class: "field " + cls }, h("span", { class: "field-label" }, label), input);
  const apicurioNote = h("div", { class: "vault-note sr-note" }, "Read through Apicurio’s Confluent-compatible API. Messages written by Apicurio serializers (8-byte global id, or the id in headers) are recognised too.");
  const sameRow = h("label", { class: "check" }, chkSame, h("span", null, "Same user and password as Kafka SASL"));
  const basicRow = h("div", { class: "row2" }, field("User", inUser), field("Password", inPass));
  const basicFields = h("div", { class: "sr-stack" }, basicRow, sameRow);
  const where = isDesktop() ? "kept in the system keychain like passwords" : "kept in the workspace’s encrypted store";
  const bearerFields = h("div", { class: "sr-stack" }, field("Token", inToken), h("div", { class: "sr-hint" }, "Sent as ", h("span", { class: "mono" }, "Authorization: Bearer …"), " · " + where));
  const caRow = h("label", { class: "check" }, chkCa, h("span", null, "Trust the brokers’ CA certificate"), caLabel);
  const fields = h(
    "div",
    { class: "sr-fields" },
    h("div", { class: "row2 sr-api-row" }, field("Registry API", apiSeg, "sr-api"), field("URL", inUrl)),
    apicurioNote,
    field("Authentication", authSeg),
    basicFields,
    bearerFields,
    caRow,
    h("div", { class: "vault-test" }, btnTest, result),
  );
  const head = h(
    "div",
    { class: "sr-head" },
    sw,
    h("span", { class: "prod-titles" }, h("span", { class: "prod-title" }, "Use a schema registry for this cluster"), h("small", null, "Decode keys and values when reading, encode when producing")),
  );
  const el = h(
    "details",
    { class: "vault-adv ssh-sec sr-sec", open: enabled },
    h("summary", null, icon("chevron", 12), "Schema Registry", helpHint("kafka-schema-registry", "Decode Avro / Protobuf / JSON Schema messages"), state),
    h("div", { class: "vault-adv-body" }, head, fields),
  );

  function sync(): void {
    sw.classList.toggle("on", enabled);
    sw.setAttribute("aria-checked", String(enabled));
    fields.style.display = enabled ? "" : "none";
    state.textContent = enabled ? "On · " + (apiKind === "apicurio" ? "Apicurio" : "Confluent API") : "Off";
    state.classList.toggle("on", enabled);
    for (const p of segPainters) p();
    apicurioNote.style.display = apiKind === "apicurio" ? "" : "none";
    inUrl.placeholder = apiKind === "apicurio" ? "https://registry.example.com/apis/ccompat/v7" : "https://schema-registry.example.com:8081";
    sameRow.style.display = saslOn ? "" : "none";
    const same = sameSasl && saslOn;
    basicFields.style.display = auth === "basic" ? "" : "none";
    basicRow.style.display = same ? "none" : "";
    bearerFields.style.display = auth === "bearer" ? "" : "none";
    caRow.style.display = caPath ? "" : "none";
    caLabel.textContent = caPath;
  }
  sw.addEventListener("click", () => {
    enabled = !enabled;
    if (enabled) el.open = true;
    sync();
  });
  chkSame.addEventListener("change", () => ((sameSasl = chkSame.checked), sync()));
  chkCa.addEventListener("change", () => (trustCa = chkCa.checked));

  const value = (): SchemaRegistryConfig | null => {
    if (!enabled && !initial) return null;
    return {
      enabled,
      api: apiKind,
      url: inUrl.value.trim(),
      auth,
      username: auth === "basic" && !(sameSasl && saslOn) ? inUser.value.trim() || null : null,
      sameAsSasl: auth === "basic" && sameSasl && saslOn,
      trustBrokerCa: trustCa && !!caPath,
    };
  };
  const secretArg = (): string | null => {
    if (auth === "basic" && !(sameSasl && saslOn)) return inPass.value !== "" ? inPass.value : null;
    if (auth === "bearer") return inToken.value !== "" ? inToken.value.trim() : null;
    // Switched to no auth / SASL credentials: drop a stored secret.
    return o.editing && initialAuth !== "none" ? "" : null;
  };
  const problem = (): string | null => {
    if (!enabled) return null;
    const url = inUrl.value.trim();
    if (!url) return "Enter the schema registry URL (or turn the registry off).";
    if (!/^https?:\/\/[^\s/]+/i.test(url)) return "The schema registry URL must start with http:// or https://.";
    if (/^https?:\/\/[^/]*@/i.test(url)) return "Put the registry user and password under Authentication, not in the URL.";
    if (auth === "basic" && !(sameSasl && saslOn) && !inUser.value.trim()) return "Enter the schema registry user.";
    if (auth === "bearer" && !inToken.value.trim() && !(o.editing && initialAuth === "bearer")) return "Enter the bearer token for the schema registry.";
    return null;
  };

  const show = (r: RegistryCheck): void => {
    const tone = r.ok ? "ok" : r.kind === "notRegistry" ? "warn" : "err";
    result.className = "test-result sr-result " + tone;
    clear(result);
    result.append(r.ok ? icon("check", 15) : icon("alert", 15), h("span", null, r.message));
  };
  btnTest.addEventListener("click", async () => {
    const p = problem();
    if (p) {
      result.className = "test-result sr-result err";
      result.replaceChildren(icon("alert", 15), h("span", null, p));
      return;
    }
    btnTest.disabled = true;
    result.className = "test-result busy";
    result.textContent = "Contacting the registry…";
    try {
      show(await api.kafkaRegistryTest(o.config(), o.password(), secretArg() || null));
    } catch (e) {
      result.className = "test-result sr-result err";
      result.replaceChildren(icon("alert", 15), h("span", null, errMsg(e)));
    } finally {
      btnTest.disabled = false;
    }
  });

  sync();
  return {
    el,
    value,
    secretArg,
    problem,
    sync: (s) => {
      el.style.display = s.kafka ? "" : "none";
      saslOn = s.sasl;
      caPath = s.caPath;
      sync();
    },
  };
}
