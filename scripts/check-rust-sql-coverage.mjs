// Gate of .github/workflows/sql-safety.yml: every Rust file listed in scripts/rust-sql-coverage.json must have
// 100% line coverage in the cargo-llvm-cov lcov reports given as arguments
// (`cargo llvm-cov report --lcov --output-path <file>`, one per crate). Uses the per-line `DA:` records — the same
// line data `--show-missing-lines` prints — and lists the uncovered line numbers of a failing file.
//
// Usage: node scripts/check-rust-sql-coverage.mjs <crate-dir>=<report.info> [...]
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const config = JSON.parse(readFileSync(resolve(root, "scripts/rust-sql-coverage.json"), "utf8"));
const norm = (p) => p.replace(/\\/g, "/");

/** lcov text → Map(source path → Map(line → hit count)). */
export function parseLcov(text) {
  const files = new Map();
  let lines = null;
  for (const raw of text.split(/\r?\n/)) {
    if (raw.startsWith("SF:")) {
      const path = norm(raw.slice(3));
      lines = files.get(path) ?? new Map();
      files.set(path, lines);
    } else if (raw.startsWith("DA:") && lines) {
      const [ln, hits] = raw.slice(3).split(",");
      const n = Number(ln);
      lines.set(n, Math.max(lines.get(n) ?? 0, Number(hits)));
    } else if (raw === "end_of_record") lines = null;
  }
  return files;
}

/** Collapses sorted line numbers into "3, 7-9" text. */
export function ranges(nums) {
  const out = [];
  for (let i = 0; i < nums.length; i++) {
    let j = i;
    while (j + 1 < nums.length && nums[j + 1] === nums[j] + 1) j++;
    out.push(i === j ? `${nums[i]}` : `${nums[i]}-${nums[j]}`);
    i = j;
  }
  return out.join(", ");
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const reports = new Map();
  for (const arg of process.argv.slice(2)) {
    const eq = arg.indexOf("=");
    if (eq < 0) throw new Error(`expected <crate-dir>=<report.info>, got ${arg}`);
    reports.set(arg.slice(0, eq).replace(/\/$/, ""), parseLcov(readFileSync(arg.slice(eq + 1), "utf8")));
  }

  let failed = 0;
  const rows = [];
  const missing = [];
  for (const [crate, files] of Object.entries(config.crates)) {
    const report = reports.get(crate);
    if (!report) {
      console.error(`no coverage report for ${crate}`);
      failed++;
      continue;
    }
    for (const file of files) {
      const want = norm(resolve(root, crate, file));
      const hit = [...report.entries()].find(([path]) => path === want || path.endsWith(`/${crate}/${file}`));
      if (!hit) {
        rows.push([`${crate}/${file}`, "-", "-", "NOT IN REPORT"]);
        failed++;
        continue;
      }
      const lines = hit[1];
      const count = lines.size;
      const zero = [...lines.entries()].filter(([, h]) => h === 0).map(([n]) => n).sort((a, b) => a - b);
      const covered = count - zero.length;
      const ok = count > 0 && zero.length === 0;
      if (!ok) {
        failed++;
        if (zero.length) missing.push(`${crate}/${file}: ${ranges(zero)}`);
      }
      rows.push([`${crate}/${file}`, String(covered), String(count), ok ? "100%" : `${((covered / Math.max(count, 1)) * 100).toFixed(2)}%  FAIL`]);
    }
  }
  const w = Math.max(...rows.map((r) => r[0].length));
  for (const r of rows) console.log(`${r[0].padEnd(w)}  ${r[1].padStart(6)} / ${r[2].padStart(6)}  ${r[3]}`);
  if (failed) {
    if (missing.length) console.error(`\nUncovered lines:\n${missing.join("\n")}`);
    console.error(`\n${failed} SQL module(s) below 100% line coverage.`);
    process.exit(1);
  }
  console.log("\nAll SQL modules at 100% line coverage.");
}
