// App themes (Settings › Appearance › Theme): the default theme sets no token, every other theme sets a complete,
// valid token set, paired editor presets exist, settings keep a known theme id, and the CSS uses the tokens.
// Run: node scripts/test-app-themes.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const T = await import("../src/ui/appThemes.ts");
const E = await import("../src/ui/themes.ts");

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

const HEX = /^#[0-9a-fA-F]{6}$/;
const COLOR = /^(#[0-9a-f]{6}|rgba\(\d{1,3}, \d{1,3}, \d{1,3}, 0?\.\d+\)|linear-gradient\(.+\)|\d{1,3}, \d{1,3}, \d{1,3})$/;

test("default theme sets nothing (glass.css stays in charge)", () => {
  assert.equal(T.DEFAULT_APP_THEME, "datatrip");
  assert.deepEqual(T.appThemeVars("datatrip", false), {});
  assert.deepEqual(T.appThemeVars("datatrip", true), {});
});

test("unknown ids fall back to the default theme", () => {
  assert.equal(T.getAppTheme("nope").id, "datatrip");
  assert.deepEqual(T.appThemeVars("nope", false), {});
});

test("theme ids are unique; colors are hex; editor presets exist", () => {
  const ids = new Set();
  for (const t of T.APP_THEMES) {
    assert.ok(!ids.has(t.id), `duplicate ${t.id}`);
    ids.add(t.id);
    for (const c of [t.bg, t.surface, t.text, t.accent, ...t.glow]) assert.match(c, HEX, `${t.id}: ${c}`);
    assert.equal(E.getTheme(t.editor).id, t.editor, `${t.id}: editor preset ${t.editor} missing`);
  }
});

test("every non-default theme sets every token, with a valid value, in both transparency modes", () => {
  for (const t of T.APP_THEMES.filter((x) => x.id !== "datatrip")) {
    for (const reduce of [false, true]) {
      const v = T.appThemeVars(t.id, reduce);
      assert.deepEqual(Object.keys(v).sort(), [...T.APP_THEME_TOKENS].sort(), `${t.id} reduce=${reduce}`);
      for (const [k, val] of Object.entries(v)) assert.match(val, COLOR, `${t.id} ${k}: ${val}`);
    }
    // reduce transparency: opaque glass
    const solid = T.appThemeVars(t.id, true);
    for (const k of ["--card-bg", "--sheet-bg", "--float-bg", "--pop-bg", "--menu-bg"]) assert.match(solid[k], HEX, `${t.id} ${k}`);
  }
});

test("text stays readable: primary text is much lighter than the canvas", () => {
  const lum = (hex) => {
    const n = parseInt(hex.slice(1), 16);
    const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => {
      c /= 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
  };
  const ratio = (a, b) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
  for (const t of T.APP_THEMES) {
    const v = t.id === "datatrip" ? { "--text-2": "#9a9aa2" } : T.appThemeVars(t.id, false);
    assert.ok(ratio(t.text, t.bg) >= 12, `${t.id}: text ${ratio(t.text, t.bg).toFixed(1)}:1`);
    assert.ok(ratio(v["--text-2"], t.bg) >= 4.5, `${t.id}: secondary text ${ratio(v["--text-2"], t.bg).toFixed(1)}:1`);
  }
});

test("settings: theme is stored, validated and applied; the cards are in Appearance", () => {
  const settings = readFileSync(join(root, "src/ui/settings.ts"), "utf8");
  assert.match(settings, /theme: getAppTheme\(str\(a\.theme, DEFAULT_APP_THEME\)\)\.id/);
  assert.match(settings, /for \(const k of APP_THEME_TOKENS\) st\.removeProperty\(k\)/);
  const dialog = readFileSync(join(root, "src/ui/settingsDialog.ts"), "utf8");
  assert.match(dialog, /this\.section\("appearance", \[theme,/);
});

test("glass.css: the default surface tint is a token, and no hardcoded copy of it is left", () => {
  const glass = readFileSync(join(root, "src/styles/glass.css"), "utf8");
  assert.match(glass, /--surface-rgb: 40, 40, 46;/);
  for (const f of ["glass", "data", "inline", "perf", "registry"]) {
    assert.ok(!readFileSync(join(root, `src/styles/${f}.css`), "utf8").includes("rgba(40, 40, 46,"), f);
  }
});

console.log(`${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
