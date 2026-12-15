# DataTrip — work status at handoff (2026-12-09)

Branch `wip/wave1` = main (v0.6.2, e3b0363 + later CI-only commits) + uncommitted wave-1 work below.
Nothing here has been compiled by CI yet.

## Released
- v0.6.2 tagged and published (desktop installers + updater signatures). In-app updates work from 0.6.0 on.

## Approved designs (all on the canvas: https://claude.ai/artifact/Cz4xZQXCPdCSjrg29tXjLW, slug
610c5bfa-f25b-448f-9015-8890a5f714f3). Generators for every board: dev/design-gen/*.py (they write
/home/claude/canvas/project/<Name>.dc.html; validator dev/design-gen/check.py).
| Board | Feature | Generator | State |
|---|---|---|---|
| Z | ERD — schema diagram | erd.py | **Implemented** (wave 1, complete; report below) |
| AC | Performance insights & slow query detection | perf.py (+ paykit.py) | **Implemented** (wave 1, complete) |
| AD | Kafka Schema Registry | schemareg.py | **Implemented** (wave 1, complete) |
| AA | Schema compare | schemacompare.py | **Implemented** (wave 2) |
| AB | Smarter SQL editor | smarteditor.py | **Implemented** (wave 2) |
| AE | Saved queries & quick charts | savedcharts.py | **Implemented** (wave 2) |
| AF | Explorer tree, click behaviour, duplicate/export/import data sources | sourcetree.py | **Implemented** (polish) |
| AG | Console toolbar on one line | toolbar.py | **Implemented** (polish) |

Owner's approved answers to the boards' open questions:
1. ERD double-click opens data. 2. Diagram layouts saved locally per data source (+ database + scope).
3. ERD never guesses relations from *_id names. 4. Schema compare: renamed columns = drop + add for now.
5. Risky migration steps: tick + existing production confirmation is enough. 6. ⌘-click in editor → explorer
(setting for DDL); ⌘B stays Toggle sidebar. 7. Unknown table/column inspection = Error with "Refresh schema"
fix. 8. Slow thresholds: pre-run warning > 1M rows (production 10× stricter = 100k), "also check SELECT" on;
slow mark 2 s; regression 3× the median of ≥3 earlier runs. 9. Performance insights enabled for a source when
its tab is first opened; "My slow queries" also in ⌘K. 10. Schema Registry read-only except Produce; Confluent
API + Apicurio via ccompat with 8-byte global id / header detection. 11. Saved queries in the user's workspace
(private per user on web). 12. Charts: Load all capped at 50k rows; a saved query with a chart opens on the chart.

## Wave-1 details
- ERD (done): new `schema_relations` command (db/catalog.rs queries per engine, relations.rs, tests/sql_erd.rs),
  `write_binary_file` desktop-only command, src/ui/erd*.ts (lazy), styles/erd.css, scripts/test-erd.mjs (20),
  CONTRACT v0.24. Possible CI issue: `tauri::async_runtime::spawn_blocking` in src-tauri/src/erd.rs.
- Performance (partial): check what exists — table_stats command + src/ui/tableStats.ts (shared API for the
  editor), PerformanceOptions in model.rs/types.ts, insights SQL module in progress. Finish per board AC.
- Schema Registry (partial): Avro codec + tests, Protobuf / JSON Schema codecs, registry client, Kafka decode
  integration, UI in progress (src/ui/registry.ts had 2 type errors at handoff). Finish per board AD.
  No new crates allowed (lockfiles can't be updated without network): codecs are hand-written.

## Rules and tooling
- dev/handoff/IMPLEMENTATION_RULES.md — rules every implementation agent must follow (safety, coverage gates,
  parity, no new deps, checks). Paths in it assume the tree at /home/claude/datatrip.
- dev/handoff/tscheck.sh + tscheck-tree.sh — loose type check with third-party modules stubbed (put both in
  /home/claude/, they reference /home/claude/datatrip).
- CI: release.yml (check job on every push; installers only on v* tags / workflow_dispatch / "[build]" in the
  head commit message), web.yml, sql-safety.yml (real PG 13/16, MySQL 8.4, MariaDB 11, SQL Server 2022,
  SQLite; 100% coverage gates for SQL modules).

## AF / AG approved answers (2026-12-15: owner approved every recommendation)
AF: Columns/Keys folders removed; per-kind tint tokens; row estimates in tree; pinned ancestor header always on, 3 rows;
table click selects, chevron/arrow expands, double-click/Enter opens data without toggling; containers keep click-to-toggle;
duplicate asks for password by default (copy is explicit), PROD copy stays PROD; export plain JSON without secrets,
passwords opt-in and passphrase-encrypted (scrypt + AES-256-GCM), hosted web needs admin policy allowPasswordExport;
import skips identical, keeps both on name clash.
AG: no second row; middle ellipsis for source/database names, end ellipsis elsewhere; labels shrink first, then controls
fold into the overflow menu (Results switch first); tooltip after 400 ms and on focus; label cap 200 px; keep source badge
in tabs; tabs fold into +N more early.
