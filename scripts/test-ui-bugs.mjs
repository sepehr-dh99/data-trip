// Regression tests of owner-reported UI bugs that have no pure module to test: they read the shipped sources / styles.
//  1. result grid column titles are shown as the database returned them (no CSS text-transform / case folding)
//  2. a successful Save in the SSH / Vault manager dialogs closes the dialog
// Run: node scripts/test-ui-bugs.mjs
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(join(root, p), "utf8");
let failed = 0;
let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed++;
  } catch (e) {
    failed++;
    console.error(`✕ ${name}\n  ${String(e.stack || e.message).split("\n").slice(0, 6).join("\n  ")}`);
  }
}

/** The declarations of every rule whose selector list contains exactly `selector`, over all stylesheets. */
function declarations(selector) {
  const out = [];
  for (const f of ["glass", "settings", "data", "shell", "inline"]) {
    const css = read(`src/styles/${f}.css`).replace(/\/\*[\s\S]*?\*\//g, "");
    for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      if (m[1].split(",").some((s) => s.trim() === selector)) out.push(m[2]);
    }
  }
  return out;
}

test("result grid column titles keep the database's case (no text-transform on the header cell, name or type)", () => {
  for (const sel of [".g-hc", ".g-hc-main", ".g-hc-name", ".g-hc-type", ".ir-table th", ".iw-table th"]) {
    for (const d of declarations(sel)) assert.ok(!/text-transform\s*:\s*(uppercase|lowercase|capitalize)/.test(d), `${sel} must not change the case of column names`);
  }
  assert.ok(declarations(".g-hc").length > 0);
});

test("grid header renders the column name verbatim", () => {
  const src = read("src/ui/grid.ts");
  const line = src.split("\n").find((l) => l.includes('class: "g-hc-name"'));
  assert.ok(line && line.includes("col.name") && !/toUpperCase|toLowerCase/.test(line));
});

test("SSH and Vault manager dialogs close after a successful Save", () => {
  for (const f of ["src/ui/sshDialog.ts", "src/ui/vaultDialog.ts"]) {
    const src = read(f);
    const at = src.indexOf("shell.btnSave.onclick = async");
    assert.ok(at > 0, f);
    const handler = src.slice(at, src.indexOf("\n    };", at));
    const okPath = handler.slice(handler.indexOf("try {"), handler.indexOf("} catch"));
    assert.ok(/shell\.close\(\)/.test(okPath), `${f}: Save success path must call shell.close()`);
    assert.ok(!/shell\.close\(\)/.test(handler.slice(handler.indexOf("} catch"))), `${f}: errors keep the dialog open`);
  }
});

test("console capsule is one line at every width: no stacked second row, labels capped at 200 px", () => {
  for (const f of readdirSync(join(root, "src/styles"))) {
    const css = read(`src/styles/${f}`).replace(/\/\*[\s\S]*?\*\//g, "");
    assert.ok(!/cap-stacked|\.stacked/.test(css), `${f}: the stacked capsule is gone`);
  }
  for (const f of ["src/ui/app.ts", "src/ui/tabRail.ts"]) assert.ok(!/cap-stacked|"stacked"/.test(read(f)), `${f}: no stacked class`);
  assert.ok(declarations(".crumb-label").some((d) => /max-width\s*:\s*200px/.test(d)));
  assert.ok(/LABEL_CAP = 200/.test(read("src/ui/capsuleFit.ts")));
});

test("capsule: names are cut in the middle (data source, database), the rest at the end; tab data source badge stays", () => {
  const nav = read("src/ui/navigator.ts");
  assert.ok(/crumbLabel\(e\.config\.name, true\)/.test(nav) && /crumbLabel\(dbName, true\)/.test(nav));
  assert.ok(/crumbLabel\(sch, false\)/.test(nav));
  assert.ok(/tab-src/.test(read("src/ui/tabRail.ts")));
});


// 3. Settings: "Reset section" and ✕ shown at the top left under the content, title stuck to the top — the data source
//    Duplicate / Export / Import stylesheet (same st- prefix) redefined .st-head / .st-sub / .st-col / .st-empty for the
//    whole app once it loaded. Every rule in it is scoped to its own dialogs now.
test("sources.css (data source transfer dialogs) only styles its own dialogs", () => {
  const css = read("src/styles/sources.css").replace(/\/\*[\s\S]*?\*\//g, "");
  for (const m of css.matchAll(/([^{}]+)\{[^{}]*\}/g)) {
    // top-level commas only (the scope's own :is(…) list has commas too)
    for (const sel of m[1].replace(/:is\([^)]*\)/g, (x) => x.replace(/,/g, "\u0001")).split(",").map((x) => x.trim().replace(/\u0001/g, ","))) {
      assert.ok(/^:is\(\.st-dup, \.st-export, \.st-import\) /.test(sel) || /^\.dialog\.st-(dup|export|import)$/.test(sel), "unscoped selector: " + sel);
    }
  }
  const settings = read("src/styles/settings.css");
  assert.ok(/\.st-head \{[^}]*align-items: center/.test(settings));
});

// 4. Completion: column names of the statement's tables also without code insight (and as its fallback), and the
//    keywords stay in their own section below them.
test("SQL editor: plain column completion and sectioned keywords", () => {
  const ed = read("src/ui/editor.ts");
  assert.ok(/keywordCompletion: sectionedKeyword,/.test(ed));
  assert.ok(/this\.schemaOwned \? \[\] : EditorState\.languageData\.of\(\(\) => this\.plainColumnData\)/.test(ed));
  const ins = read("src/ui/codeInsight.ts");
  // CodeMirror matches a finished completion query to its source by identity: a provider that builds a new source
  // function on every call drops every result and re-queries forever (owner report: only keywords were listed)
  for (const f of ["src/ui/editor.ts", "src/ui/codeInsight.ts", "src/ui/opsEditor.ts"]) {
    assert.ok(!/languageData\.of\(\(\) => \[\{ autocomplete: \(/.test(read(f)), f + ": completion source created per call");
  }
  assert.ok(/plainColumnCompletion\(ctx\)/.test(ins));
  assert.ok(!/\.catch\(\(\) => undefined\);\s*\}\s*\/\*\* Makes sure the database's introspection/.test(read("src/ui/console.ts")), "insight start-up errors are logged");
});

console.log(`${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
