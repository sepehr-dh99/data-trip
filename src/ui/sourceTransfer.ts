// v0.26 (board AF · Explorer tree, scenes "Duplicate", "Export", "Import"): data source Duplicate / Export / Import
// dialogs. Lazily loaded (dialogs.ts). Secrets never reach this module: Duplicate only says whether to copy them,
// Export sends a passphrase (the backend seals the passwords), Import sends the file's passphrase.
import "../styles/sources.css";
import { api } from "../api";
import { getPlatform, isDesktop, open, save } from "../platform";
import { DRIVER_LABELS } from "../types";
import type { ConnectionConfig, SshProfile, VaultProfile } from "../types";
import { confirmDialog } from "./confirm";
import { clear, debounce, errMsg, h, icon } from "./dom";
import { DRIVER_ABBR } from "./icons";
import { connKey, dropOn, folderMeta, setFolderLook } from "./layout";
import { modal } from "./modal";
import { DRIVER_COLORS } from "./sqlutil";
import { store } from "./state";
import { toast, toastTitled } from "./toast";
import type { ImportAction, ImportPreview, ImportRow, SourceExportOptions, TransferPolicy } from "./sourceTypes";
import {
  copiedRows,
  copyName,
  countActions,
  credKind,
  credOptions,
  duplicateOutcome,
  exportFileName,
  exportOutcome,
  exportSummary,
  fileErrorTitle,
  fileSummary,
  importButton,
  importSummary,
  isProd,
  passphraseProblem,
  rowActions,
  sourceLine,
  statusText,
  validName,
} from "./sourceTransferText";

const web = (): boolean => !isDesktop();
const mac = (): boolean => document.documentElement.classList.contains("mac") || /Mac/.test(navigator.userAgent);
const exportedBy = (): string => (getPlatform().version ? `DataTrip ${getPlatform().version}` : "DataTrip");
const badge = (driver: string): HTMLElement => h("span", { class: "drv-badge", style: `--c:${DRIVER_COLORS[driver] ?? "#555"}`, "aria-hidden": "true" }, DRIVER_ABBR[driver] ?? "");

function folderNames(): string[] {
  const s = new Set<string>();
  for (const e of store.list()) {
    const f = e.config.folder?.trim();
    if (f) s.add(f);
  }
  return [...s].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base", numeric: true }));
}

let policyCache: TransferPolicy | null = null;
async function policy(): Promise<TransferPolicy> {
  if (policyCache) return policyCache;
  try {
    policyCache = await api.dataSourceTransferPolicy();
  } catch {
    policyCache = { passwordExport: !web() };
  }
  return policyCache;
}

function check(title: string, text: string, on: boolean, onChange: (v: boolean) => void, locked = false): HTMLElement {
  const box = h("input", { type: "checkbox", checked: on, disabled: locked, "aria-label": title });
  box.addEventListener("change", () => onChange(box.checked));
  return h("label", { class: "st-check" + (locked ? " locked" : "") }, box, h("span", null, h("span", { class: "st-check-title" }, title), h("span", { class: "st-check-text" }, text)));
}

function seg<T extends string>(options: { id: T; label: string }[], cur: T, pick: (v: T) => void, label: string): HTMLElement {
  return h(
    "div",
    { class: "seg", role: "radiogroup", "aria-label": label },
    options.map((o) => h("button", { type: "button", role: "radio", "aria-checked": String(o.id === cur), class: "seg-btn" + (o.id === cur ? " on" : ""), onclick: () => pick(o.id) }, o.label)),
  );
}

// ------------------------------------------------------------------------------------------------ Duplicate

/** Duplicate…: name, folder, how to treat credentials. `done` gets the copy's id (it is never connected). */
export async function openDuplicateDialog(id: string, done: (newId: string, openEdit: boolean) => void): Promise<void> {
  if (document.querySelector(".st-dup")) return;
  const entry = store.conns.get(id);
  if (!entry) return;
  const c = entry.config;
  const [ssh, vault] = await Promise.all([api.listSshProfiles().catch((): SshProfile[] => []), api.listVaultProfiles().catch((): VaultProfile[] => [])]);
  const sshName = c.sshProfileId ? ssh.find((p) => p.id === c.sshProfileId)?.name ?? null : null;
  const vaultName = c.vault?.profileId ? vault.find((p) => p.id === c.vault?.profileId)?.name ?? null : null;
  const kind = credKind(c);
  let mode: "ask" | "copy" = "ask";
  let openEdit = true;
  let busy = false;

  const nameIn = h("input", { class: "input", "aria-label": "Name", value: copyName(c.name, store.list().map((e) => e.config.name)), spellcheck: false });
  const folderSel = h("select", { class: "input", "aria-label": "Folder" });
  folderSel.append(h("option", { value: "" }, "No folder"));
  for (const f of folderNames()) folderSel.append(h("option", { value: f, selected: f === (c.folder?.trim() ?? "") }, f));
  const copied = h(
    "div",
    { class: "st-card" },
    h("div", { class: "st-sect" }, "Copied as it is"),
    copiedRows(c, sshName, vaultName).map((r) => h("div", { class: "st-copied " + r.kind }, h("span", { class: "mk", "aria-hidden": "true" }, r.kind === "off" ? "–" : "✓"), h("span", null, r.text, h("span", { class: "more" }, r.more)))),
  );
  const creds = h("div", { class: "st-creds" });
  const err = h("div", { class: "st-info err", role: "alert", style: "display:none" });
  const renderCreds = (): void => {
    clear(creds);
    creds.append(h("div", { class: "st-sect" }, "Credentials"));
    if (kind === "password") {
      const t = credOptions(c, web(), mac());
      const opt = (v: "ask" | "copy", title: string, text: string, badgeText: string): HTMLElement => {
        const radio = h("input", { type: "radio", name: "st-dup-cred", checked: mode === v, "aria-label": title });
        return h(
          "label",
          { class: "st-opt" + (mode === v ? " on" : ""), onclick: () => ((mode = v), renderCreds()) },
          radio,
          h("span", null, h("span", { class: "st-opt-title" }, title, badgeText ? h("span", { class: "st-opt-badge" }, badgeText) : null), h("span", { class: "st-opt-text" }, text)),
        );
      };
      creds.append(opt("ask", "Ask me for the password", t.ask, "recommended"), opt("copy", t.copyTitle, t.copy, ""));
      if (mode === "copy") creds.append(h("div", { class: "st-info warn" }, h("b", null, "!"), h("span", null, "This copies a secret. It is shown here once, and never happens by default.")));
    } else if (kind === "vault") {
      creds.append(h("div", { class: "st-info" }, h("b", null, "i"), h("span", null, "This data source signs in through Vault: no password is stored in it, so there is nothing to copy. The copy asks Vault for credentials the same way.")));
    } else {
      creds.append(
        h("div", { class: "st-info warn" }, h("b", null, "!"), h("span", null, "SQLite has no credentials. The copy points to the same file, so both entries open the same database; change the path in Edit if you meant a second file.")),
      );
    }
  };
  renderCreds();
  const editBox = h("input", { type: "checkbox", checked: true });
  editBox.addEventListener("change", () => (openEdit = editBox.checked));
  const go = h("button", { type: "button", class: "btn primary" }, "Duplicate");
  const cancel = h("button", { type: "button", class: "btn ghost", onclick: () => frame.close() }, "Cancel");
  const run = async (): Promise<void> => {
    if (busy) return;
    const name = nameIn.value.trim();
    if (!validName(name)) {
      err.textContent = "Enter a name (no line breaks, at most 512 bytes).";
      err.style.display = "";
      nameIn.focus();
      return;
    }
    busy = true;
    go.disabled = true;
    try {
      const copyAsked = kind === "password" && mode === "copy";
      const result = await api.duplicateConnection(id, name, folderSel.value || null, copyAsked);
      const copy = result.config;
      frame.close();
      const outcome = duplicateOutcome(result, c, copyAsked, web(), vaultName);
      toastTitled(`Duplicated as “${copy.name}”`, outcome.text, outcome.kind, outcome.kind === "error" ? 20000 : 7000);
      done(copy.id, openEdit);
    } catch (e) {
      err.textContent = errMsg(e);
      err.style.display = "";
      busy = false;
      go.disabled = false;
    }
  };
  go.addEventListener("click", () => void run());
  nameIn.addEventListener("keydown", (e) => {
    if (e.key === "Enter") void run();
  });
  const frame = modal(
    "Duplicate data source",
    [
      h("div", { class: "st-title-sub" }, sourceLine(c, DRIVER_LABELS[c.driver])),
      h(
        "div",
        { class: "dialog-body" },
        h("div", { class: "st-row2" }, h("label", { class: "field" }, h("span", { class: "field-label" }, "Name"), nameIn), h("label", { class: "field" }, h("span", { class: "field-label" }, "Folder"), folderSel)),
        copied,
        creds,
        err,
      ),
      h(
        "div",
        { class: "dialog-foot" },
        h("label", { class: "st-foot-check" }, editBox, "Open “Edit data source” next, to change the host or database"),
        h("div", { class: "spacer" }),
        cancel,
        go,
      ),
    ],
    () => frame.close(),
    { overlayClass: "overlay", dialogClass: "dialog st-dup", titleClass: "dialog-title st-title" },
  );
  nameIn.focus();
  nameIn.select();
}

/** After Duplicate: reload, put the copy right after the original and open Edit when asked. Never connects. */
export async function placeCopy(originalId: string, copyId: string): Promise<void> {
  await store.load();
  try {
    dropOn(connKey(copyId), connKey(originalId), "after", () => true);
  } catch {
    // the copy keeps its default (alphabetical) place
  }
}

// ------------------------------------------------------------------------------------------------ Export

function download(text: string, file: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const a = h("a", { href: url, download: file, style: "display:none" });
  document.body.append(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Export data sources…: `preselect` = the sources to tick (menu of a source / folder / multi-selection); null = all. */
export async function openExportDialog(preselect: string[] | null): Promise<void> {
  if (document.querySelector(".st-export")) return;
  const all = store.list().map((e) => e.config);
  if (!all.length) {
    toast("There are no data sources to export yet.", "info");
    return;
  }
  const pol = await policy();
  const locked = web() && !pol.passwordExport;
  const sel = new Set(preselect && preselect.length ? preselect.filter((id) => all.some((c) => c.id === id)) : all.map((c) => c.id));
  const opts: SourceExportOptions = { folders: true, scope: true, production: true, profiles: true };
  let withPw = false;
  let previewText = "";
  const pass1 = h("input", { class: "input", type: "password", placeholder: "Passphrase", "aria-label": "Passphrase", autocomplete: "new-password" });
  const pass2 = h("input", { class: "input", type: "password", placeholder: "Repeat", "aria-label": "Repeat passphrase", autocomplete: "new-password" });
  const sub = h("span", { class: "st-sub" });
  const list = h("div", { class: "st-list", role: "group", "aria-label": "Data sources" });
  const allBtn = h("button", { type: "button", class: "btn ghost sm" });
  const incBox = h("div", { class: "st-card" });
  const pwBox = h("div", { class: "st-pw" });
  const json = h("pre", { class: "st-json", "aria-label": "File preview" });
  const fileName = exportFileName(new Date());
  const summary = h("span", { class: "st-summary" });
  const go = h("button", { type: "button", class: "btn primary" }, web() ? "Download" : "Save file…");
  const ordered = (): ConnectionConfig[] => {
    const byFolder = new Map<string, ConnectionConfig[]>();
    for (const c of all) {
      const f = c.folder?.trim() || "";
      byFolder.set(f, [...(byFolder.get(f) ?? []), c]);
    }
    const keys = [...byFolder.keys()].sort((a, b) => (a === "" ? 1 : b === "" ? -1 : a.localeCompare(b)));
    return keys.flatMap((k) => (byFolder.get(k) ?? []).sort((a, b) => a.name.localeCompare(b.name)));
  };
  const renderList = (): void => {
    clear(list);
    let last: string | null = null;
    for (const c of ordered()) {
      const f = c.folder?.trim() || "No folder";
      if (f !== last) {
        list.append(h("div", { class: "st-list-head" }, f));
        last = f;
      }
      const box = h("input", { type: "checkbox", checked: sel.has(c.id), "aria-label": c.name });
      box.addEventListener("change", () => {
        if (box.checked) sel.add(c.id);
        else sel.delete(c.id);
        sync();
      });
      const meta = isProd(c) ? "PROD" : c.authMethod === "vault" ? "Vault" : c.driver === "sqlite" ? "file" : DRIVER_LABELS[c.driver].split(" ")[0];
      list.append(h("label", { class: "st-item" }, box, badge(c.driver), h("span", { class: "nm" }, c.name), h("span", { class: "meta" }, meta)));
    }
  };
  allBtn.addEventListener("click", () => {
    if (sel.size === all.length) sel.clear();
    else for (const c of all) sel.add(c.id);
    renderList();
    sync();
  });
  const renderInc = (): void => {
    clear(incBox);
    const tg = (k: keyof SourceExportOptions) => (v: boolean) => {
      opts[k] = v;
      sync();
    };
    incBox.append(
      check("Connection settings", "Host, port, database, user, SSL / TLS and options. Always included.", true, () => undefined, true),
      check("Folders, order, colours and icons", "So the tree looks the same after import.", opts.folders, tg("folders")),
      check("Visible databases", "Which databases and schemas the explorer shows.", opts.scope, tg("scope")),
      check("Production safeguards", "PROD tag, write confirmation, type-the-name-to-DROP.", opts.production, tg("production")),
      check("SSH and Vault configurations they use", "Hosts, secret paths and key file locations only. Never tokens, private keys or passwords.", opts.profiles, tg("profiles")),
    );
  };
  const pwNote = h("div", { class: "st-pw-note" });
  const renderPw = (): void => {
    clear(pwBox);
    pwBox.className = "st-pw" + (withPw && !locked ? " on" : "");
    const box = h("input", { type: "checkbox", checked: withPw && !locked, disabled: locked, "aria-label": "Include saved passwords" });
    box.addEventListener("change", () => {
      withPw = box.checked;
      renderPw();
      sync();
      if (withPw) pass1.focus();
    });
    const text = locked
      ? "This server does not allow exporting saved passwords. The file will contain none. Ask an administrator (Admin › Policies › Password export) if you need them."
      : web()
        ? "Copies each saved password out of the server’s encrypted store into the file, encrypted again with your passphrase. Leave off to share the file freely, for example in git or chat."
        : "Reads each saved password from the OS keychain and stores it encrypted in the file. Leave off to share the file freely, for example in git or chat.";
    pwBox.append(
      h(
        "label",
        { class: "st-check" + (locked ? " locked" : "") },
        box,
        h(
          "span",
          null,
          h("span", { class: "st-check-title" }, "Include saved passwords", h("span", { class: "st-tag" + (locked ? " lock" : "") }, locked ? "turned off by your admin" : "off by default")),
          h("span", { class: "st-check-text" }, text),
        ),
      ),
    );
    if (withPw && !locked) {
      pwBox.append(h("div", { class: "st-pw-fields" }, pass1, pass2), pwNote);
    }
  };
  const updateNote = (): void => {
    const p = passphraseProblem(pass1.value, pass2.value);
    const typed = pass1.value.length > 0 || pass2.value.length > 0;
    pwNote.className = "st-pw-note" + (p && typed ? " err" : "");
    pwNote.textContent =
      p && typed ? p : "Passwords are encrypted with this passphrase (scrypt + AES-256-GCM). DataTrip never writes a password as plain text, and cannot recover the passphrase.";
  };
  pass1.addEventListener("input", () => (updateNote(), syncFoot()));
  pass2.addEventListener("input", () => (updateNote(), syncFoot()));
  const ids = (): string[] => ordered().filter((c) => sel.has(c.id)).map((c) => c.id);
  const refreshPreview = debounce(async () => {
    const chosen = ids();
    if (!chosen.length) {
      previewText = "";
      json.textContent = "// nothing selected";
      syncFoot();
      return;
    }
    try {
      previewText = (await api.exportDataSources(chosen, { ...opts }, null, exportedBy())).text;
      const lines = previewText.split("\n");
      json.textContent = (lines.length > 400 ? [...lines.slice(0, 400), `// … ${lines.length - 400} more lines`] : lines).join("\n");
      if (withPw && !locked) json.textContent = "// saved passwords are added encrypted (\"passwordEnc\": \"dt1:…\") when you save\n" + json.textContent;
    } catch (e) {
      json.textContent = "// " + errMsg(e);
    }
    syncFoot();
  }, 150);
  const syncFoot = (): void => {
    const n = sel.size;
    const pwOn = withPw && !locked;
    summary.textContent = exportSummary(n, pwOn, previewText.length);
    go.disabled = n === 0 || (pwOn && passphraseProblem(pass1.value, pass2.value) !== null);
  };
  const sync = (): void => {
    sub.textContent = `${sel.size} of ${all.length} selected`;
    allBtn.textContent = sel.size === all.length ? "None" : "All";
    syncFoot();
    void refreshPreview();
  };
  go.addEventListener("click", async () => {
    const chosen = ids();
    const pwOn = withPw && !locked;
    if (!chosen.length || (pwOn && passphraseProblem(pass1.value, pass2.value))) return;
    go.disabled = true;
    try {
      const result = await api.exportDataSources(chosen, { ...opts }, pwOn ? pass1.value : null, exportedBy());
      const text = result.text;
      const outcome = exportOutcome(result, pwOn, chosen.length, web());
      const report = (title: string): void => toastTitled(title, outcome.text, outcome.kind, outcome.kind === "error" ? 20000 : 7000);
      if (web()) {
        download(text, fileName);
        frame.close();
        report(`Downloaded ${fileName}`);
        return;
      }
      const path = await save({ title: "Export data sources", defaultPath: fileName, filters: [{ name: "DataTrip data sources", extensions: ["json"] }], purpose: "output" });
      if (!path) {
        go.disabled = false;
        return;
      }
      await api.writeTextFile(path, text);
      frame.close();
      report(`Saved ${path.split(/[\\/]/).pop()}`);
    } catch (e) {
      toast(errMsg(e), "error");
      go.disabled = false;
    }
  });
  renderList();
  renderInc();
  renderPw();
  updateNote();
  const frame = modal(
    "Export data sources",
    [
      h("div", { class: "st-title-row" }, sub),
      h(
        "div",
        { class: "st-cols" },
        h("div", { class: "st-col list" }, h("div", { class: "st-col-head" }, h("span", { class: "st-sect" }, "Data sources"), h("span", { class: "spacer" }), allBtn), list),
        h("div", { class: "st-col opts" }, h("div", { class: "st-sect" }, "What goes into the file"), incBox, h("div", { class: "st-sect" }, "Passwords"), pwBox),
        h("div", { class: "st-col preview" }, h("div", { class: "st-col-head" }, h("span", { class: "st-sect" }, "File preview"), h("span", { class: "spacer" }), h("span", { class: "st-file" }, fileName)), json),
      ),
      h(
        "div",
        { class: "dialog-foot" },
        summary,
        h("div", { class: "spacer" }),
        h("span", { class: "st-where" }, web() ? "Your browser downloads the file; the server keeps no copy." : "Saved with the system file dialog."),
        h("button", { type: "button", class: "btn ghost", onclick: () => frame.close() }, "Cancel"),
        go,
      ),
    ],
    () => frame.close(),
    { overlayClass: "overlay", dialogClass: "dialog st-export", titleClass: "dialog-title st-title" },
  );
  sync();
}

// ------------------------------------------------------------------------------------------------ Import

export interface ImportHost {
  /** The DataGrip tab: the existing "Import from DataGrip" dialog. */
  openDataGrip(): void;
  /** Data sources were written (ids in file order). */
  onImported(ids: string[]): void;
}

/** Import data sources › From DataTrip file…: choose a file, sort its rows, import the chosen ones. Never connects. */
export function openImportSourcesDialog(host: ImportHost): void {
  if (document.querySelector(".st-import")) return;
  let text = "";
  let fileLabel = "No file chosen";
  let preview: ImportPreview | null = null;
  let passphrase: string | null = null;
  let folders: "keep" | "one" = "keep";
  let withoutPw = false;
  const actions = new Map<number, ImportAction>();
  const fileName = h("div", { class: "fn" }, fileLabel);
  const fileSub = h("div", { class: "fs" }, "Choose a .datatrip-sources.json file exported by DataTrip.");
  // 0.7.1: a file that can't be read is said loudly (file bar in error style + the full message in the table).
  let fileError: string | null = null;
  const passRow = h("div", { class: "st-pass" });
  const body = h("div", { class: "st-tbody", role: "table", "aria-label": "Data sources in the file" });
  const summary = h("span", { class: "st-where" });
  const foldersSeg = h("span");
  const go = h("button", { type: "button", class: "btn primary", disabled: true }, "Import");
  const passIn = h("input", { class: "input", type: "password", "aria-label": "Passphrase", autocomplete: "off" });
  const passMsg = h("span");

  const actionOf = (r: ImportRow): ImportAction => actions.get(r.index) ?? r.action;
  const renderRows = (): void => {
    clear(body);
    if (!preview && fileError) {
      body.append(h("div", { class: "st-info err st-file-error", role: "alert" }, h("b", null, "!"), h("span", null, h("b", null, fileErrorTitle(fileError)), h("br"), fileError)));
      return;
    }
    if (!preview) {
      body.append(h("div", { class: "st-empty" }, "Choose a file to see its data sources. Nothing is written until you import."));
      return;
    }
    if (!preview.rows.length) {
      body.append(h("div", { class: "st-empty" }, "This file has no data sources."));
      return;
    }
    for (const r of preview.rows) {
      const cur = actionOf(r);
      const box = h("input", { type: "checkbox", checked: cur !== "skip", "aria-label": `Import ${r.name}` });
      box.addEventListener("change", () => {
        actions.set(r.index, box.checked ? (r.action === "skip" ? "both" : r.action) : "skip");
        renderRows();
        syncFoot();
      });
      const pwText = preview.unlocked && r.secrets > 0 ? "in file · encrypted" : "asks on connect";
      body.append(
        h(
          "div",
          { class: "st-tr" + (cur === "skip" ? " skip" : ""), role: "row" },
          box,
          badge(r.driver),
          h("div", { class: "nm" }, h("span", { title: r.name }, cur === "both" ? r.bothName : r.name), r.production ? h("span", { class: "st-prod" }, "PROD") : null),
          h("div", { class: "host", title: r.target }, r.target),
          h("div", null, h("span", { class: "st-status " + r.status, title: statusText(r) }, statusText(r))),
          seg(rowActions(r), cur === "skip" && r.status === "new" ? "add" : cur, (v) => (actions.set(r.index, v), renderRows(), syncFoot()), `If “${r.name}” exists`),
          h("div", { class: "pw" + (pwText.startsWith("in file") ? " enc" : "") }, pwText),
        ),
      );
    }
  };
  const counts = () => countActions(preview ? preview.rows.map(actionOf) : []);
  const syncFoot = (): void => {
    const c = counts();
    summary.textContent = preview ? importSummary(c) : "";
    go.textContent = importButton(c);
    go.disabled = !preview || c.add + c.both + c.replace === 0 || (preview.encrypted && !preview.secretsBlocked && !preview.unlocked && !withoutPw);
    clear(foldersSeg);
    foldersSeg.append(
      seg(
        [
          { id: "keep", label: "Keep folders from the file" },
          { id: "one", label: "Put all in “Imported”" },
        ],
        folders,
        (v) => ((folders = v), syncFoot()),
        "Folders",
      ),
    );
  };
  const renderPass = (): void => {
    clear(passRow);
    if (!preview?.encrypted) return;
    if (preview.secretsBlocked) {
      passRow.append(h("span", null, "This file has encrypted passwords, but this server does not import passwords (admin policy). The first connect asks for them."));
      return;
    }
    if (preview.unlocked) {
      passRow.append(h("span", { class: "ok" }, `✓ Accepted — ${preview.sealed} password${preview.sealed === 1 ? "" : "s"} will be saved`));
      return;
    }
    const unlock = h("button", { type: "button", class: "btn sm" }, "Unlock");
    const tryUnlock = async (): Promise<void> => {
      if (!passIn.value) return;
      unlock.disabled = true;
      try {
        const p = await api.importSourcesPreview(text, passIn.value);
        passphrase = passIn.value;
        preview = p;
        renderPass();
        renderRows();
        syncFoot();
      } catch (e) {
        passMsg.className = "bad";
        passMsg.textContent = errMsg(e);
        unlock.disabled = false;
      }
    };
    unlock.addEventListener("click", () => void tryUnlock());
    passIn.onkeydown = (e: KeyboardEvent) => {
      if (e.key === "Enter") void tryUnlock();
    };
    passMsg.className = "";
    passMsg.textContent = "";
    if (withoutPw) {
      passRow.append(
        h("span", null, "Importing without passwords: the first connect asks for them."),
        h("button", { type: "button", class: "btn ghost sm", onclick: () => ((withoutPw = false), renderPass(), syncFoot()) }, "Enter the passphrase instead"),
      );
      return;
    }
    const skip = h("button", { type: "button", class: "btn ghost sm", onclick: () => ((withoutPw = true), renderPass(), syncFoot()) }, "Import without passwords");
    passRow.append(h("span", null, "This file has encrypted passwords. Passphrase"), passIn, unlock, skip, passMsg);
    passIn.focus();
  };
  const fileBar = h("div", { class: "st-filebar" }, icon("file", 18), h("div", { class: "txt" }, fileName, fileSub), h("button", { type: "button", class: "btn", onclick: () => void load() }, web() ? "Choose file… (browser)" : "Choose file…"));
  const load = async (): Promise<void> => {
    try {
      const path = await open({ title: "Import data sources", multiple: false, directory: false, filters: [{ name: "DataTrip data sources", extensions: ["json"] }], purpose: "text" });
      if (typeof path !== "string") return;
      fileLabel = path.split(/[\\/]/).pop() ?? path;
      fileName.textContent = fileLabel;
      const t = await api.readTextFile(path);
      const p = await api.importSourcesPreview(t, null);
      text = t;
      preview = p;
      passphrase = null;
      withoutPw = false;
      passIn.value = "";
      actions.clear();
      fileError = null;
      fileBar.classList.remove("err");
      fileSub.textContent = fileSummary(p.rows.length, p.exportedBy, p.exportedAt, p.encrypted);
    } catch (e) {
      preview = null;
      text = "";
      fileError = errMsg(e);
      fileBar.classList.add("err");
      fileSub.textContent = fileError;
    }
    renderPass();
    renderRows();
    syncFoot();
  };
  go.addEventListener("click", async () => {
    if (!preview) return;
    const p = preview;
    const replacingProd = p.rows.filter((r) => actionOf(r) === "replace" && r.existingProduction);
    if (replacingProd.length) {
      const names = replacingProd.map((r) => `“${r.name}”`).join(", ");
      if (!(await confirmDialog("Replace a Production data source?", `${names} ${replacingProd.length === 1 ? "is" : "are"} marked PROD. Replace overwrites its settings with the file’s; the PROD safeguards stay on.`, "Replace", true)))
        return;
    }
    go.disabled = true;
    try {
      const out = await api.importDataSources(
        text,
        passphrase,
        p.rows.map((r) => ({ index: r.index, action: actionOf(r) })),
        folders,
      );
      for (const f of out.folders) if (!folderMeta(f.name) && (f.color || f.icon)) setFolderLook(f.name, { color: f.color, icon: f.icon });
      await store.load();
      frame.close();
      const n = out.added + out.keptBoth + out.replaced;
      const bits = [out.keptBoth ? `${out.keptBoth} kept alongside` : "", out.replaced ? `${out.replaced} replaced` : "", out.skipped ? `${out.skipped} skipped` : "", out.secretsSaved ? `${out.secretsSaved} password${out.secretsSaved === 1 ? "" : "s"} saved` : ""].filter((b) => b);
      toastTitled(`Imported ${n} data source${n === 1 ? "" : "s"}`, (bits.length ? bits.join(" · ") + ". " : "") + "Nothing was connected.", "ok", 7000);
      host.onImported(out.ids);
    } catch (e) {
      toast(errMsg(e), "error");
      go.disabled = false;
    }
  });
  const tabs = seg(
    [
      { id: "dt", label: "DataTrip file" },
      { id: "dg", label: "DataGrip" },
    ],
    "dt",
    (v) => {
      if (v === "dg") {
        frame.close();
        host.openDataGrip();
      }
    },
    "Import from",
  );
  const frame = modal(
    "Import data sources",
    [
      h("div", { class: "st-title-row" }, tabs),
      fileBar,
      passRow,
      h(
        "div",
        { class: "st-table" },
        h("div", { class: "st-thead", role: "row" }, h("span"), h("span"), h("span", null, "Data source"), h("span", null, "Host"), h("span", null, "Status"), h("span", null, "If it exists"), h("span", null, "Password")),
        body,
      ),
      h(
        "div",
        { class: "dialog-foot st-foot" },
        h("span", { class: "st-foot-label" }, "Folders"),
        foldersSeg,
        summary,
        h("div", { class: "spacer" }),
        h("button", { type: "button", class: "btn ghost", onclick: () => frame.close() }, "Cancel"),
        go,
      ),
    ],
    () => frame.close(),
    { overlayClass: "overlay", dialogClass: "dialog st-import", titleClass: "dialog-title st-title" },
  );
  renderRows();
  syncFoot();
}
