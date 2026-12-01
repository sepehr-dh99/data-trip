// Fails when the Tauri JavaScript packages (package-lock.json) and the Rust crates (src-tauri/Cargo.lock) are on
// different major.minor versions. `tauri build` refuses to package in that case, but only at release time; this
// check runs in the normal CI check job so a mismatch shows up on the push, not on the tag.
// Run: node scripts/check-tauri-versions.mjs
import { readFileSync } from "node:fs";

const lock = JSON.parse(readFileSync(new URL("../package-lock.json", import.meta.url), "utf8"));
const cargo = readFileSync(new URL("../src-tauri/Cargo.lock", import.meta.url), "utf8");

const npmVersion = (name) => lock.packages?.[`node_modules/${name}`]?.version ?? null;
const crateVersion = (name) => {
  const m = cargo.match(new RegExp(`\\[\\[package\\]\\]\\nname = "${name.replace(/[-]/g, "\\-")}"\\nversion = "([^"]+)"`));
  return m ? m[1] : null;
};
const minor = (v) => v.split(".").slice(0, 2).join(".");

// The pairs tauri's own CLI compares (crate ↔ npm package).
const pairs = [
  ["tauri", "@tauri-apps/api"],
  ["tauri-plugin-dialog", "@tauri-apps/plugin-dialog"],
];

let bad = 0;
for (const [crate, pkg] of pairs) {
  const c = crateVersion(crate);
  const n = npmVersion(pkg);
  if (!c || !n) {
    console.error(`✗ ${crate} / ${pkg}: not found (Cargo.lock: ${c ?? "missing"}, package-lock.json: ${n ?? "missing"})`);
    bad += 1;
  } else if (minor(c) !== minor(n)) {
    console.error(`✗ ${crate} ${c} (src-tauri/Cargo.lock) ≠ ${pkg} ${n} (package-lock.json): major.minor must match`);
    bad += 1;
  } else console.log(`✓ ${crate} ${c} ↔ ${pkg} ${n}`);
}
if (bad) {
  console.error("Fix: pin the npm packages to the crate's line (npm install --save-prefix=\"~\" @tauri-apps/api@<major.minor> @tauri-apps/cli@<major.minor>) or update the crates (cargo update -p tauri in src-tauri), then commit both lock files.");
  process.exit(1);
}
