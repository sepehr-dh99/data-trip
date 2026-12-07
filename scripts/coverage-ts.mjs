// SQL coverage gate (docs/sql-safety-ts.md): runs the SQL test files with NODE_V8_COVERAGE and requires 100%
// line AND branch coverage of every module listed in scripts/sql-coverage.json. No dependencies: Node ≥ 22.18 strips
// TypeScript types by replacing them with whitespace, so V8's byte offsets are offsets into the .ts source itself.
//
//   node scripts/coverage-ts.mjs              run the tests, then check (npm run test:sql)
//   node scripts/coverage-ts.mjs --no-run     check the raw coverage already in target/coverage-ts/raw
//   node scripts/coverage-ts.mjs --verbose    also list every uncovered range
//
// Semantics (the same as c8 / v8-to-istanbul on V8 block coverage):
// - V8 reports, per process, function ranges and block ranges (if / else arms, ?: arms, the right side of && || ??,
//   switch cases, catch blocks, loop bodies, code after an early return) with execution counts. Several processes
//   load the same module: an offset counts as covered when any process executed it (innermost range wins).
// - lines: every line with non-whitespace text; a line is uncovered when any non-whitespace character on it lies in
//   an unexecuted range.
// - branches: every distinct block range any process reported, plus every function body (a function never called is
//   one unexecuted branch); covered when some process executed it.
// - exclusions: `// coverage: <reason>` at the end of a line, or alone on the line above, excludes the unexecuted
//   ranges that START on that line. The reason is required. An exclusion that excludes nothing fails the gate (no
//   stale exclusions).
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const cfg = JSON.parse(readFileSync(join(root, "scripts/sql-coverage.json"), "utf8"));
const args = new Set(process.argv.slice(2));
const verbose = args.has("--verbose");
const outDir = join(root, "target/coverage-ts");
const rawDir = join(outDir, "raw");

// ---------------------------------------------------------------- run the tests

if (!args.has("--no-run")) {
  rmSync(rawDir, { recursive: true, force: true });
  mkdirSync(rawDir, { recursive: true });
  let bad = 0;
  for (const t of cfg.tests) {
    const r = spawnSync(process.execPath, [join(root, t)], { cwd: root, env: { ...process.env, NODE_V8_COVERAGE: rawDir }, encoding: "utf8" });
    const last = (r.stdout || "").trim().split("\n").pop();
    if (r.status !== 0) {
      bad++;
      console.error(`✕ ${t} (exit ${r.status})\n${(r.stdout || "").slice(-4000)}${(r.stderr || "").slice(-4000)}`);
    } else console.log(`✓ ${t}  ${last ?? ""}`);
  }
  if (bad) {
    console.error(`\n${bad} test file(s) failed — coverage not checked.`);
    process.exit(1);
  }
}

// ---------------------------------------------------------------- read the raw coverage

if (!existsSync(rawDir)) {
  console.error(`No raw coverage in ${rawDir}`);
  process.exit(1);
}
/** url → list of per-process range lists */
const byUrl = new Map();
for (const f of readdirSync(rawDir)) {
  if (!f.endsWith(".json")) continue;
  const j = JSON.parse(readFileSync(join(rawDir, f), "utf8"));
  for (const s of j.result ?? []) {
    if (!s.url.startsWith("file:")) continue;
    const list = byUrl.get(s.url) ?? [];
    list.push(s.functions);
    byUrl.set(s.url, list);
  }
}

// ---------------------------------------------------------------- per module

const EXCL = /\/\/\s*coverage:(.*)$/;

function lineStarts(src) {
  const out = [0];
  for (let i = 0; i < src.length; i++) if (src[i] === "\n") out.push(i + 1);
  return out;
}

function lineOf(starts, off) {
  let lo = 0;
  let hi = starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (starts[mid] <= off) lo = mid;
    else hi = mid - 1;
  }
  return lo; // 0-based
}

function analyze(rel) {
  const file = join(root, rel);
  const src = readFileSync(file, "utf8");
  const n = src.length;
  const starts = lineStarts(src);
  const lines = src.split("\n");
  const url = pathToFileURL(file).href;
  const procs = byUrl.get(url) ?? [];
  // merged: 1 = executed somewhere, 0 = seen but never executed, -1 = never loaded
  const merged = new Int8Array(n).fill(-1);
  /** "start:end" → { start, end, covered } */
  const branches = new Map();
  for (const fns of procs) {
    const ranges = [];
    for (const fn of fns) // every block range, and every function's own range (a never-called function is an unexecuted branch); not the
    // module's top-level range
    fn.ranges.forEach((r, i) => ranges.push({ ...r, block: i > 0 || !(r.startOffset === 0 && r.endOffset >= n) }));
    ranges.sort((a, b) => a.startOffset - b.startOffset || b.endOffset - a.endOffset);
    const cnt = new Float64Array(n).fill(-1);
    for (const r of ranges) cnt.fill(r.count, Math.max(0, r.startOffset), Math.min(n, r.endOffset));
    for (let i = 0; i < n; i++) {
      if (cnt[i] < 0) continue;
      if (cnt[i] > 0) merged[i] = 1;
      else if (merged[i] < 0) merged[i] = 0;
    }
    for (const r of ranges) {
      if (!r.block) continue;
      const key = `${r.startOffset}:${r.endOffset}`;
      const b = branches.get(key) ?? { start: r.startOffset, end: r.endOffset, covered: false };
      if (r.count > 0) b.covered = true;
      branches.set(key, b);
    }
  }
  // a block elided in one process (same count as its parent) but reported unexecuted in another: use the merge
  for (const b of branches.values()) {
    if (b.covered) continue;
    let k = b.start;
    while (k < b.end && /\s/.test(src[k])) k++;
    if (merged[k] === 1) b.covered = true;
  }
  // exclusions
  const excl = []; // { line (0-based target), reason, used }
  lines.forEach((l, i) => {
    const m = EXCL.exec(l);
    if (!m) return;
    const reason = m[1].trim();
    const alone = l.trim().startsWith("//");
    let target = i;
    if (alone) {
      target = i + 1;
      while (target < lines.length && lines[target].trim() === "") target++;
    }
    excl.push({ comment: i, line: target, reason, used: false });
  });
  const problems = [];
  for (const e of excl) if (!e.reason) problems.push(`line ${e.comment + 1}: "// coverage:" needs a reason`);
  const exclLines = new Map(excl.filter((e) => e.reason).map((e) => [e.line, e]));
  let excludedBranches = 0;
  const excluded = new Uint8Array(n);
  for (const b of branches.values()) {
    if (b.covered) continue;
    const e = exclLines.get(lineOf(starts, b.start));
    if (!e) continue;
    e.used = true;
    b.excluded = true;
    excludedBranches++;
    excluded.fill(1, b.start, b.end);
  }
  // unexecuted function ranges (never called) that start on an excluded line
  for (const fns of procs)
    for (const fn of fns) {
      const r = fn.ranges[0];
      if (!r || r.count > 0) continue;
      const e = exclLines.get(lineOf(starts, r.startOffset));
      if (e && merged[r.startOffset] !== 1) {
        e.used = true;
        excluded.fill(1, r.startOffset, r.endOffset);
      }
    }
  for (const e of excl) if (e.reason && !e.used) problems.push(`line ${e.comment + 1}: coverage exclusion excludes nothing (stale) — ${e.reason}`);
  // lines
  let total = 0;
  const uncovered = [];
  lines.forEach((l, i) => {
    if (l.trim() === "") return;
    total++;
    const s = starts[i];
    for (let k = s; k < s + l.length; k++) {
      if (/\s/.test(src[k]) || excluded[k]) continue;
      if (merged[k] !== 1) {
        uncovered.push(i + 1);
        return;
      }
    }
  });
  const bTotal = [...branches.values()].filter((b) => !b.excluded).length;
  const bCovered = [...branches.values()].filter((b) => !b.excluded && b.covered).length;
  const missed = [...branches.values()].filter((b) => !b.excluded && !b.covered).sort((a, b) => a.start - b.start);
  return {
    file: rel,
    loaded: procs.length > 0,
    lines: { total, covered: total - uncovered.length, uncovered },
    branches: { total: bTotal, covered: bCovered, missed: missed.map((b) => ({ line: lineOf(starts, b.start) + 1, text: src.slice(b.start, Math.min(b.end, b.start + 80)).replace(/\s+/g, " ") })) },
    exclusions: excl.filter((e) => e.reason).map((e) => ({ line: e.line + 1, reason: e.reason })),
    excludedBranches,
    problems,
  };
}

const pct = (c, t) => (t === 0 ? 100 : Math.floor((c / t) * 10000) / 100);
const results = cfg.modules.map(analyze);
let fail = false;
console.log("\nSQL module coverage (lines / branches, gate: 100% each)\n");
for (const r of results) {
  const lp = pct(r.lines.covered, r.lines.total);
  const bp = pct(r.branches.covered, r.branches.total);
  const ok = r.loaded && lp === 100 && bp === 100 && r.problems.length === 0;
  if (!ok) fail = true;
  console.log(
    `${ok ? "✓" : "✕"} ${r.file.padEnd(28)} lines ${String(r.lines.covered).padStart(4)}/${String(r.lines.total).padEnd(4)} ${String(lp).padStart(6)}%   branches ${String(r.branches.covered).padStart(4)}/${String(r.branches.total).padEnd(4)} ${String(bp).padStart(6)}%   exclusions ${r.exclusions.length}`,
  );
  if (!r.loaded) console.log("    never loaded by any test");
  for (const p of r.problems) console.log("    " + p);
  if (!ok || verbose) {
    const show = verbose ? r.branches.missed : r.branches.missed.slice(0, 40);
    if (r.lines.uncovered.length) console.log(`    uncovered lines: ${r.lines.uncovered.slice(0, verbose ? 10_000 : 60).join(", ")}${!verbose && r.lines.uncovered.length > 60 ? " …" : ""}`);
    for (const m of show) console.log(`    branch L${m.line}: ${m.text}`);
    if (!verbose && r.branches.missed.length > show.length) console.log(`    … ${r.branches.missed.length - show.length} more (--verbose)`);
  }
}
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, "summary.json"), JSON.stringify(results, null, 2) + "\n");
if (fail) {
  console.error("\nSQL coverage gate FAILED: every listed module must have 100% line and branch coverage (see docs/sql-safety-ts.md).");
  process.exit(1);
}
console.log(`\nSQL coverage gate passed (${results.length} modules).`);
