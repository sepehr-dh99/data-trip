// Gate of .github/workflows/sql-safety.yml: every Rust file listed in scripts/rust-sql-coverage.json must have
// 100% line coverage in the cargo-llvm-cov JSON summaries given as arguments
// (`cargo llvm-cov report --json --summary-only --output-path <file>`, one per crate).
//
// Usage: node scripts/check-rust-sql-coverage.mjs <crate-dir>=<summary.json> [...]
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const config = JSON.parse(readFileSync(resolve(root, "scripts/rust-sql-coverage.json"), "utf8"));
const norm = (p) => p.replace(/\\/g, "/");

const summaries = new Map();
for (const arg of process.argv.slice(2)) {
  const eq = arg.indexOf("=");
  if (eq < 0) throw new Error(`expected <crate-dir>=<summary.json>, got ${arg}`);
  summaries.set(arg.slice(0, eq).replace(/\/$/, ""), JSON.parse(readFileSync(arg.slice(eq + 1), "utf8")));
}

let failed = 0;
const rows = [];
for (const [crate, files] of Object.entries(config.crates)) {
  const summary = summaries.get(crate);
  if (!summary) {
    console.error(`no coverage summary for ${crate}`);
    failed++;
    continue;
  }
  const reported = (summary.data ?? []).flatMap((d) => d.files ?? []);
  for (const file of files) {
    const want = norm(resolve(root, crate, file));
    const hit = reported.find((f) => norm(f.filename) === want || norm(f.filename).endsWith(`/${crate}/${file}`));
    if (!hit) {
      rows.push([`${crate}/${file}`, "-", "-", "NOT IN REPORT"]);
      failed++;
      continue;
    }
    const { count, covered } = hit.summary.lines;
    const ok = count > 0 && covered === count;
    if (!ok) failed++;
    rows.push([`${crate}/${file}`, String(covered), String(count), ok ? "100%" : `${((covered / Math.max(count, 1)) * 100).toFixed(2)}%  FAIL`]);
  }
}
const w = Math.max(...rows.map((r) => r[0].length));
for (const r of rows) console.log(`${r[0].padEnd(w)}  ${r[1].padStart(6)} / ${r[2].padStart(6)}  ${r[3]}`);
if (failed) {
  console.error(`\n${failed} SQL module(s) below 100% line coverage (missing lines are listed by the previous step).`);
  process.exit(1);
}
console.log("\nAll SQL modules at 100% line coverage.");
