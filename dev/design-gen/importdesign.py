from kit import *

INP = 'border:0;outline:0;background:rgba(0,0,0,.28);box-shadow:inset 0 0 0 1px rgba(255,255,255,.08);border-radius:7px;height:26px;padding:0 8px;box-sizing:border-box;color:#ececf0;font-size:12px;width:100%'

IMPORT = '''<sc-if value="{{isImport}}" hint-placeholder-val="{{true}}">
<div style="position:absolute;inset:0;padding:14px;opacity:.35">
<div class="mono" style="display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:1px;font-size:12px;color:#8e8e96"><sc-for list="{{bgCells}}" as="b" hint-placeholder-count="12"><span style="height:26px;display:flex;align-items:center;padding:0 8px;background:rgba(255,255,255,.03)">{{b}}</span></sc-for></div>
</div>
<div style="position:absolute;inset:0;background:rgba(6,6,10,.5);display:flex;align-items:center;justify-content:center">
<div role="dialog" aria-label="Import data" style="width:950px;height:610px;display:flex;flex-direction:column;''' + POP + ''';border-radius:20px">
<div style="height:50px;flex-shrink:0;display:flex;align-items:center;gap:10px;padding:0 14px 0 20px"><span style="font-size:15px;font-weight:600">Import data</span><span style="font-size:12px;color:#8e8e96">into Prod PG · shop</span><div style="flex:1"></div><button aria-label="Close" style="width:28px;height:28px;border:0;border-radius:50%;background:transparent;color:#a6a6ae">✕</button></div>
<div style="height:40px;flex-shrink:0;display:flex;align-items:center;gap:6px;padding:0 16px;border-bottom:1px solid rgba(255,255,255,.07)">
<sc-for list="{{steps}}" as="s" hint-placeholder-count="5"><button onClick="{{s.go}}" style="display:flex;align-items:center;gap:7px;height:28px;padding:0 10px 0 5px;border:0;border-radius:999px;font-size:12px;background:{{s.bg}};color:{{s.fg}};font-weight:{{s.w}}"><span style="width:19px;height:19px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:10.5px;font-weight:700;background:{{s.dotBg}};color:{{s.dotFg}}">{{s.dot}}</span>{{s.label}}</button><sc-if value="{{s.line}}" hint-placeholder-val="{{true}}"><span style="width:14px;height:1px;background:rgba(255,255,255,.15)"></span></sc-if></sc-for>
</div>
<div style="flex:1;min-height:0;padding:16px 20px;position:relative;overflow:hidden">

<sc-if value="{{s1}}" hint-placeholder-val="{{true}}">
<div style="height:170px;border-radius:16px;border:1.5px dashed rgba(255,255,255,.2);background:rgba(255,255,255,.025);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px">
<span style="width:40px;height:40px;border-radius:50%;background:rgba(255,26,60,.16);color:#ff9aab;display:flex;align-items:center;justify-content:center;font-size:18px">⇣</span>
<div style="font-size:14px;font-weight:600">Drop a CSV, TSV or JSON file here</div>
<div style="display:flex;gap:8px"><button class="pill" style="''' + BTN + '''">Choose file…</button><button class="pill" style="''' + BTN + '''">Paste from clipboard</button></div>
<div style="font-size:11px;color:#6e6e76">.csv .tsv .txt .json .ndjson · any size, streamed in batches</div>
</div>
<div style="margin:16px 0 8px;font-size:12px;color:#8e8e96">Selected file</div>
<div style="display:flex;flex-direction:column;gap:6px">
<sc-for list="{{files}}" as="f" hint-placeholder-count="2"><button onClick="{{f.pick}}" style="display:flex;align-items:center;gap:12px;height:54px;padding:0 14px;border:0;border-radius:12px;text-align:left;color:#f2f2f5;background:{{f.bg}};box-shadow:{{f.ring}}"><span style="width:38px;height:30px;border-radius:7px;display:flex;align-items:center;justify-content:center;font-size:10px;font-weight:700;color:#fff;background:{{f.ibg}}">{{f.badge}}</span><span style="flex:1;display:flex;flex-direction:column;gap:2px"><span style="font-weight:600;font-size:13px">{{f.name}}</span><span class="mono" style="font-size:11px;color:#8e8e96">{{f.path}}</span></span><span style="font-size:12px;color:#c8c8ce">{{f.meta}}</span></button></sc-for>
</div>
</sc-if>

<sc-if value="{{s2}}" hint-placeholder-val="{{false}}">
<div style="display:flex;gap:18px;height:100%">
<div style="width:270px;flex-shrink:0;display:flex;flex-direction:column;gap:12px;font-size:12px">
<div style="display:flex;align-items:center;gap:6px;color:#6ee08f;font-size:11.5px">✓ Detected automatically — change anything</div>
<sc-if value="{{isCsv}}" hint-placeholder-val="{{true}}">
<div style="display:flex;flex-direction:column;gap:5px"><span style="color:#a6a6ae">Delimiter</span>''' + SEGCTL('delims', 'Delimiter') + '''</div>
<div style="display:flex;flex-direction:column;gap:5px"><span style="color:#a6a6ae">Quote character</span>''' + SEGCTL('quotes', 'Quote') + '''</div>
<button role="checkbox" aria-checked="{{header}}" onClick="{{toggleHeader}}" style="display:flex;align-items:center;gap:8px;border:0;background:transparent;padding:0;color:#e8e8ec;font-size:12px">''' + CHK('headerChk') + '''First row is the header</button>
</sc-if>
<sc-if value="{{isJsonFile}}" hint-placeholder-val="{{false}}">
<div style="display:flex;flex-direction:column;gap:5px"><span style="color:#a6a6ae">Layout</span>''' + SEGCTL('layouts', 'Layout') + '''</div>
<button role="checkbox" aria-checked="{{flatten}}" onClick="{{toggleFlatten}}" style="display:flex;align-items:center;gap:8px;border:0;background:transparent;padding:0;color:#e8e8ec;font-size:12px">''' + CHK('flatChk') + '''Flatten nested objects (customer.id)</button>
</sc-if>
<div style="display:flex;flex-direction:column;gap:5px"><span style="color:#a6a6ae">Encoding</span>''' + SEGCTL('encs', 'Encoding') + '''</div>
<label style="display:flex;flex-direction:column;gap:5px"><span style="color:#a6a6ae">Treat as NULL</span><input class="mono" aria-label="Null string" value="{{nullStr}}" onInput="{{setNull}}" placeholder="empty field" style="''' + INP + '''"></label>
<label style="display:flex;flex-direction:column;gap:5px"><span style="color:#a6a6ae">Date format</span><input class="mono" aria-label="Date format" value="{{dateFmt}}" onInput="{{setDateFmt}}" placeholder="auto (YYYY-MM-DD)" style="''' + INP + '''"></label>
</div>
<div style="flex:1;min-width:0;display:flex;flex-direction:column;gap:8px">
<div style="font-size:12px;color:#8e8e96">Preview · first {{prevCount}} of ~{{fileRows}} rows · {{prevCols}} columns</div>
<div class="mono" style="border-radius:12px;overflow:hidden;box-shadow:inset 0 0 0 1px rgba(255,255,255,.07);font-size:11.5px">
<div style="display:grid;grid-template-columns:{{prevGrid}};height:28px;background:rgba(40,40,46,.9)"><sc-for list="{{prevHead}}" as="h" hint-placeholder-count="6"><span style="display:flex;align-items:center;padding:0 8px;font-family:Inter,sans-serif;font-weight:600;font-size:11.5px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;box-shadow:inset -1px 0 0 rgba(255,255,255,.06)">{{h}}</span></sc-for></div>
<sc-for list="{{prevRows}}" as="r" hint-placeholder-count="6"><div style="display:grid;grid-template-columns:{{prevGrid}};height:27px;box-shadow:inset 0 1px 0 rgba(255,255,255,.05)"><sc-for list="{{r.cells}}" as="c" hint-placeholder-count="6"><span style="display:flex;align-items:center;padding:0 8px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;color:{{c.fg}};font-style:{{c.fs}};box-shadow:inset -1px 0 0 rgba(255,255,255,.05)">{{c.v}}</span></sc-for></div></sc-for>
</div>
<sc-if value="{{prevNote}}" hint-placeholder-val="{{false}}"><div style="font-size:12px;color:#ffc56b">{{prevNote}}</div></sc-if>
</div>
</div>
</sc-if>

<sc-if value="{{s3}}" hint-placeholder-val="{{false}}">
<div style="display:flex;gap:10px;margin-bottom:12px">
<sc-for list="{{targets}}" as="t" hint-placeholder-count="2"><button onClick="{{t.pick}}" style="flex:1;display:flex;align-items:center;gap:10px;height:50px;padding:0 14px;border:0;border-radius:12px;text-align:left;color:#f2f2f5;background:{{t.bg}};box-shadow:{{t.ring}}"><span style="width:16px;height:16px;border-radius:50%;box-shadow:inset 0 0 0 {{t.rw}} {{t.rc}}"></span><span style="display:flex;flex-direction:column;gap:2px"><span style="font-weight:600;font-size:13px">{{t.label}}</span><span class="mono" style="font-size:11px;color:#8e8e96">{{t.sub}}</span></span></button></sc-for>
</div>
<div style="display:grid;grid-template-columns:130px 150px 180px 120px minmax(0,1fr);height:26px;align-items:center;font-size:11px;font-weight:600;color:#8e8e96;text-transform:uppercase;letter-spacing:.04em;padding:0 4px"><span>Source column</span><span>Sample</span><span>{{tgtHead}}</span><span>Type</span><span>Check</span></div>
<sc-for list="{{maps}}" as="m" hint-placeholder-count="6">
<div style="position:relative;display:grid;grid-template-columns:130px 150px 180px 120px minmax(0,1fr);height:34px;align-items:center;padding:0 4px;box-shadow:inset 0 1px 0 rgba(255,255,255,.05);font-size:12px">
<span class="mono" style="color:#e8e8ec">{{m.src}}</span>
<span class="mono" style="color:#8e8e96;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;padding-right:10px">{{m.sample}}</span>
<span style="padding-right:10px"><sc-if value="{{m.isMap}}" hint-placeholder-val="{{true}}"><button onClick="{{m.openTgt}}" class="mono" style="width:100%;height:26px;display:flex;align-items:center;gap:6px;padding:0 8px;border:0;border-radius:7px;text-align:left;font-size:12px;background:rgba(118,118,128,.22);color:{{m.tgtFg}}"><span style="color:#55555d">→</span><span style="flex:1">{{m.tgt}}</span><span style="color:#8e8e96;font-size:9px">▼</span></button></sc-if><sc-if value="{{m.isNew}}" hint-placeholder-val="{{false}}"><input class="mono" aria-label="New column name" value="{{m.tgt}}" onInput="{{m.rename}}" style="''' + INP + '''"></sc-if></span>
<span style="padding-right:10px"><sc-if value="{{m.isNew}}" hint-placeholder-val="{{false}}"><button onClick="{{m.openType}}" class="mono" style="width:100%;height:26px;display:flex;align-items:center;gap:6px;padding:0 8px;border:0;border-radius:7px;text-align:left;font-size:12px;background:rgba(118,118,128,.22);color:#8fb4ff"><span style="flex:1">{{m.type}}</span><span style="color:#8e8e96;font-size:9px">▼</span></button></sc-if><sc-if value="{{m.isMap}}" hint-placeholder-val="{{true}}"><span class="mono" style="color:#8fb4ff">{{m.type}}</span></sc-if></span>
<span style="display:flex;align-items:center;gap:8px;color:{{m.chkFg}};font-size:11.5px;min-width:0"><span style="flex:1;min-width:0">{{m.chk}}</span><sc-if value="{{m.fix}}" hint-placeholder-val="{{false}}"><button class="pill" onClick="{{m.doFix}}" style="''' + BTN + ''';height:22px;padding:0 9px;font-size:11px">{{m.fix}}</button></sc-if></span>
<sc-if value="{{m.menu}}" hint-placeholder-val="{{false}}"><div role="menu" style="position:absolute;left:{{m.menuLeft}};top:32px;z-index:20;width:220px;padding:5px;''' + POP + ''';border-radius:11px"><sc-for list="{{m.opts}}" as="o" hint-placeholder-count="6"><button role="menuitem" class="hov" onClick="{{o.pick}}" style="width:100%;display:flex;align-items:center;gap:8px;height:26px;padding:0 8px;border:0;border-radius:6px;background:transparent;color:#f2f2f5;font-size:12px;text-align:left"><span style="width:10px;color:#FF1A3C">{{o.check}}</span><span class="mono" style="flex:1">{{o.label}}</span><span class="mono" style="font-size:10.5px;color:#6e6e76">{{o.hint}}</span></button></sc-for></div></sc-if>
</div>
</sc-for>
<div style="margin-top:10px;font-size:12px;color:#8e8e96">{{mapSummary}}</div>
</sc-if>

<sc-if value="{{s4}}" hint-placeholder-val="{{false}}">
<div style="display:flex;flex-direction:column;gap:14px;max-width:700px;font-size:12.5px">
<div style="display:flex;align-items:flex-start;gap:12px"><button role="checkbox" aria-checked="{{trunc}}" aria-label="Truncate first" onClick="{{toggleTrunc}}" style="border:0;background:transparent;padding:2px 0 0">''' + CHK('truncChk') + '''</button><div style="display:flex;flex-direction:column;gap:3px"><span>Empty <b class="mono">{{tgtName}}</b> before importing (TRUNCATE)</span><sc-if value="{{trunc}}" hint-placeholder-val="{{false}}"><span style="color:#ff8f87;font-size:12px">Deletes all {{tgtRows}} rows currently in the table. Cannot be undone after commit.</span></sc-if></div></div>
<div style="display:flex;align-items:center;gap:12px"><span style="width:200px;color:#a6a6ae">If the key ({{keyCol}}) already exists</span>''' + SEGCTL('conflicts', 'On conflict') + '''<span style="font-size:11.5px;color:#8e8e96">{{conflictNote}}</span></div>
<div style="display:flex;align-items:center;gap:12px"><span style="width:200px;color:#a6a6ae">Batch size</span><input class="mono" aria-label="Batch size" value="{{batch}}" onInput="{{setBatch}}" style="''' + INP + ''';width:100px"><span style="font-size:11.5px;color:#8e8e96">{{batchNote}}</span></div>
<div style="display:flex;align-items:center;gap:12px"><span style="width:200px;color:#a6a6ae">Transactions</span>''' + SEGCTL('txs', 'Transactions') + '''</div>
<div style="display:flex;align-items:center;gap:12px"><span style="width:200px;color:#a6a6ae">Stop after</span><input class="mono" aria-label="Stop after errors" value="100" style="''' + INP + ''';width:70px"><span style="font-size:11.5px;color:#8e8e96">failed rows (the rest are reported, not imported)</span></div>
<div class="mono" style="margin-top:6px;padding:12px 14px;border-radius:12px;background:rgba(0,0,0,.28);font-size:11.5px;line-height:19px;color:#c8c8ce;white-space:pre-wrap">{{planSql}}</div>
<div style="display:flex;align-items:center;gap:8px;font-size:12px;color:#ff9aab"><span style="width:8px;height:8px;border-radius:50%;background:#FF1A3C"></span>Prod PG is a production data source — you’ll confirm before anything is written.</div>
</div>
</sc-if>

<sc-if value="{{s5}}" hint-placeholder-val="{{false}}">
<div style="display:flex;flex-direction:column;gap:12px">
<div style="display:flex;align-items:center;gap:10px"><span style="font-size:15px;font-weight:600">{{runTitle}}</span><div style="flex:1"></div><sc-if value="{{running}}" hint-placeholder-val="{{true}}"><button class="pill" style="''' + BTN + '''">Pause</button><button class="pill" style="''' + BTN + ''';color:#ff8f87">Cancel</button><button class="pill" onClick="{{finish}}" style="''' + BTN + ''';background:transparent;color:#8e8e96;font-size:11px">demo: finish ›</button></sc-if></div>
<div style="height:8px;border-radius:999px;background:rgba(255,255,255,.1);overflow:hidden"><div style="height:100%;width:{{pct}};border-radius:999px;background:{{barC}}"></div></div>
<div style="display:flex;gap:22px;font-size:12.5px"><span>{{doneRows}}</span><span style="color:#6ee08f">✓ {{insRows}} inserted</span><span style="color:#ffc56b">↷ {{skipRows}} skipped (key exists)</span><span style="color:#ff8f87">✕ {{failRows}} failed</span><span style="color:#8e8e96">{{rate}}</span></div>
<div style="margin-top:6px;font-size:12px;color:#a6a6ae">Failed rows</div>
<div class="mono" style="border-radius:12px;overflow:hidden;box-shadow:inset 0 0 0 1px rgba(255,255,255,.07);font-size:11.5px">
<div style="display:grid;grid-template-columns:80px 140px 120px minmax(0,1fr);height:28px;align-items:center;background:rgba(40,40,46,.9);font-family:Inter,sans-serif;font-weight:600;font-size:11.5px"><span style="padding:0 10px">Line</span><span style="padding:0 10px">Column</span><span style="padding:0 10px">Value</span><span style="padding:0 10px">Error</span></div>
<sc-for list="{{errRows}}" as="e" hint-placeholder-count="3"><div style="display:grid;grid-template-columns:80px 140px 120px minmax(0,1fr);height:28px;align-items:center;box-shadow:inset 0 1px 0 rgba(255,255,255,.05)"><span style="padding:0 10px;color:#ffc56b">{{e.line}}</span><span style="padding:0 10px">{{e.col}}</span><span style="padding:0 10px;color:#ff8f87">{{e.val}}</span><span style="padding:0 10px;color:#c8c8ce;font-family:Inter,sans-serif;font-size:12px">{{e.msg}}</span></div></sc-for>
</div>
<sc-if value="{{done}}" hint-placeholder-val="{{false}}"><div style="display:flex;gap:8px"><button class="pill" style="''' + BTN + '''">Save failed rows as CSV…</button><button class="pill" style="''' + BTN + '''">Copy errors</button><button class="pill" style="''' + BTN + '''">Open {{tgtName}}</button></div></sc-if>
</div>
</sc-if>
</div>
<div style="height:58px;flex-shrink:0;display:flex;align-items:center;gap:8px;padding:0 20px;border-top:1px solid rgba(255,255,255,.07)">
<span style="font-size:12px;color:#8e8e96">{{footInfo}}</span><div style="flex:1"></div>
<sc-if value="{{canBack}}" hint-placeholder-val="{{false}}"><button class="pill" onClick="{{back}}" style="''' + BTN + ''';height:32px;padding:0 16px">Back</button></sc-if>
<button onClick="{{next}}" style="''' + BTN_PRI + ''';height:32px;padding:0 18px;opacity:{{nextOp}}">{{nextLabel}}</button>
</div>
</div>
</div>
</sc-if>
'''

DESIGN = '''<sc-if value="{{isDesign}}" hint-placeholder-val="{{false}}">
<div style="height:46px;flex-shrink:0;display:flex;align-items:center;gap:8px;padding:0 10px;border-bottom:1px solid rgba(255,255,255,.06)">
<span style="height:30px;padding:0 12px;border-radius:999px;background:rgba(255,255,255,.13);display:flex;align-items:center;gap:7px;font-size:12.5px"><span style="width:15px;height:15px;border-radius:4px;display:flex;align-items:center;justify-content:center;font-size:8px;font-weight:700;color:#fff;background:#3b5b9a">T</span>{{dTab}}</span>
''' + SEGCTL('dModes', 'Mode') + '''
<div style="flex:1"></div><span style="font-size:11.5px;color:#8e8e96">Data source</span>
''' + SEGCTL('dialects', 'Data source') + '''
</div>
<div style="flex:1;min-height:0;display:flex;position:relative">
<div style="flex:1;min-width:0;display:flex;flex-direction:column">
<div style="height:46px;flex-shrink:0;display:flex;align-items:center;gap:10px;padding:0 12px">
<label style="display:flex;align-items:center;gap:4px;font-size:12px"><span class="mono" style="color:#8e8e96">{{schemaPrefix}}</span><input class="mono" aria-label="Table name" value="{{tName}}" onInput="{{setTName}}" style="''' + INP + ''';width:150px;font-weight:600"></label>
''' + SEGCTL('subTabs', 'Section') + '''
<div style="flex:1"></div>
<button class="pill" onClick="{{addThing}}" style="''' + BTN + '''">{{addLabel}}</button>
</div>

<sc-if value="{{subCols}}" hint-placeholder-val="{{true}}">
<div style="display:grid;grid-template-columns:{{cg}};height:26px;align-items:center;padding:0 12px;font-size:10.5px;font-weight:600;color:#8e8e96;text-transform:uppercase;letter-spacing:.04em"><span></span><span>Name</span><span>Type</span><span>Not null</span><span>Default</span><span>PK</span><span>Comment</span><span></span></div>
<sc-for list="{{dcols}}" as="c" hint-placeholder-count="7">
<div style="position:relative;display:grid;grid-template-columns:{{cg}};gap:0;height:34px;align-items:center;padding:0 12px;background:{{c.bg}};box-shadow:{{c.stripe}}">
<span style="color:#55555d;font-size:11px">⋮⋮</span>
<span style="padding-right:8px"><input class="mono" aria-label="Column name" value="{{c.name}}" onInput="{{c.setName}}" style="''' + INP + ''';color:{{c.nameFg}};text-decoration:{{c.strike}}"></span>
<span style="padding-right:8px"><button onClick="{{c.openType}}" class="mono" style="width:100%;height:26px;display:flex;align-items:center;gap:4px;padding:0 8px;border:0;border-radius:7px;text-align:left;font-size:12px;background:rgba(118,118,128,.22);color:#8fb4ff"><span style="flex:1;overflow:hidden;white-space:nowrap;text-overflow:ellipsis">{{c.type}}</span><span style="color:#8e8e96;font-size:9px">▼</span></button></span>
<span><button role="checkbox" aria-checked="{{c.nn}}" aria-label="Not null" onClick="{{c.toggleNn}}" style="border:0;background:transparent;padding:0;display:flex">''' + CHK('c.nnChk') + '''</button></span>
<span style="padding-right:8px"><input class="mono" aria-label="Default" value="{{c.def}}" onInput="{{c.setDef}}" placeholder="—" style="''' + INP + '''"></span>
<span><button role="checkbox" aria-checked="{{c.pk}}" aria-label="Primary key" onClick="{{c.togglePk}}" style="border:0;background:transparent;padding:0;display:flex">''' + CHK('c.pkChk') + '''</button></span>
<span style="padding-right:8px"><input aria-label="Comment" value="{{c.cmt}}" onInput="{{c.setCmt}}" placeholder="Add a comment" style="''' + INP + '''"></span>
<span style="display:flex;gap:2px;justify-content:flex-end"><button aria-label="Move up" class="hov" onClick="{{c.up}}" style="width:22px;height:22px;border:0;border-radius:6px;background:transparent;color:#a6a6ae;font-size:10px">▲</button><button aria-label="Move down" class="hov" onClick="{{c.down}}" style="width:22px;height:22px;border:0;border-radius:6px;background:transparent;color:#a6a6ae;font-size:10px">▼</button><button aria-label="{{c.delTip}}" class="hov" onClick="{{c.del}}" style="width:22px;height:22px;border:0;border-radius:6px;background:transparent;color:{{c.delFg}};font-size:11px">{{c.delGlyph}}</button></span>
<sc-if value="{{c.menu}}" hint-placeholder-val="{{false}}"><div role="menu" aria-label="Types" style="position:absolute;left:170px;top:32px;z-index:20;width:240px;max-height:330px;overflow:auto;padding:5px;''' + POP + ''';border-radius:11px"><div style="padding:3px 8px 5px;font-size:10.5px;color:#8e8e96">{{dialectName}} types</div><sc-for list="{{c.opts}}" as="o" hint-placeholder-count="8"><button role="menuitem" class="hov" onClick="{{o.pick}}" style="width:100%;display:flex;align-items:center;gap:8px;height:25px;padding:0 8px;border:0;border-radius:6px;background:transparent;color:#f2f2f5;font-size:12px;text-align:left"><span style="width:10px;color:#FF1A3C">{{o.check}}</span><span class="mono" style="flex:1">{{o.label}}</span><span style="font-size:10.5px;color:#6e6e76">{{o.hint}}</span></button></sc-for></div></sc-if>
</div>
</sc-for>
<div style="padding:10px 14px;display:flex;gap:14px;font-size:11.5px;color:#8e8e96"><span><span style="color:#6ee08f">▌</span> new</span><span><span style="color:#ffc56b">▌</span> changed</span><span><span style="color:#ff8f87">▌</span> dropped</span><span>{{reorderNote}}</span></div>
</sc-if>

<sc-if value="{{subIdx}}" hint-placeholder-val="{{false}}">
<div style="display:grid;grid-template-columns:240px 200px 90px minmax(0,1fr) 30px;height:26px;align-items:center;padding:0 12px;font-size:10.5px;font-weight:600;color:#8e8e96;text-transform:uppercase;letter-spacing:.04em"><span>Name</span><span>Columns</span><span>Unique</span><span>Kind</span><span></span></div>
<sc-for list="{{didx}}" as="x" hint-placeholder-count="3"><div style="display:grid;grid-template-columns:240px 200px 90px minmax(0,1fr) 30px;height:34px;align-items:center;padding:0 12px;background:{{x.bg}};box-shadow:{{x.stripe}}">
<span style="padding-right:8px"><input class="mono" aria-label="Index name" value="{{x.name}}" onInput="{{x.setName}}" style="''' + INP + ''';text-decoration:{{x.strike}}"></span>
<span style="padding-right:8px"><input class="mono" aria-label="Index columns" value="{{x.cols}}" onInput="{{x.setCols}}" style="''' + INP + '''"></span>
<span><button role="checkbox" aria-checked="{{x.uniq}}" aria-label="Unique" onClick="{{x.toggleUniq}}" style="border:0;background:transparent;padding:0;display:flex">''' + CHK('x.uChk') + '''</button></span>
<span style="font-size:12px;color:#8e8e96">{{x.kind}}</span>
<button aria-label="{{x.delTip}}" class="hov" onClick="{{x.del}}" style="width:22px;height:22px;border:0;border-radius:6px;background:transparent;color:{{x.delFg}};font-size:11px">{{x.delGlyph}}</button>
</div></sc-for>
</sc-if>

<sc-if value="{{subFk}}" hint-placeholder-val="{{false}}">
<div style="display:grid;grid-template-columns:200px 130px minmax(0,1fr) 110px 30px;height:26px;align-items:center;padding:0 12px;font-size:10.5px;font-weight:600;color:#8e8e96;text-transform:uppercase;letter-spacing:.04em"><span>Name</span><span>Column</span><span>References</span><span>On delete</span><span></span></div>
<sc-for list="{{dfk}}" as="f" hint-placeholder-count="1"><div style="display:grid;grid-template-columns:200px 130px minmax(0,1fr) 110px 30px;height:34px;align-items:center;padding:0 12px;background:rgba(48,209,88,.06);box-shadow:inset 3px 0 0 #30d158">
<span class="mono" style="font-size:12px">{{f.name}}</span><span class="mono" style="font-size:12px">{{f.col}}</span><span class="mono" style="font-size:12px;color:#8fb4ff">{{f.ref}}</span><span style="font-size:12px;color:#c8c8ce">{{f.onDel}}</span>
<button aria-label="Remove foreign key" class="hov" onClick="{{f.del}}" style="width:22px;height:22px;border:0;border-radius:6px;background:transparent;color:#ff8f87;font-size:11px">✕</button>
</div></sc-for>
<sc-if value="{{noFk}}" hint-placeholder-val="{{true}}"><div style="padding:14px;font-size:12px;color:#8e8e96">No foreign keys on this table. Add one with “+ Add foreign key”.</div></sc-if>
<div style="margin:12px;padding:10px 12px;border-radius:10px;background:rgba(255,255,255,.04);font-size:12px;color:#a6a6ae">Referenced by <span class="mono" style="color:#e8e8ec">orders.customer_id</span> → <span class="mono" style="color:#e8e8ec">{{tName}}.id</span> (orders_customer_fk) — dropping or retyping <span class="mono">id</span> would break it.</div>
</sc-if>
</div>

<aside aria-label="SQL preview" style="width:340px;flex-shrink:0;display:flex;flex-direction:column;border-left:1px solid rgba(255,255,255,.08);background:rgba(30,29,36,.6)">
<div style="height:42px;flex-shrink:0;display:flex;align-items:center;gap:8px;padding:0 12px;border-bottom:1px solid rgba(255,255,255,.06)"><span style="font-weight:600">SQL preview</span><span style="font-size:11.5px;color:#8e8e96">{{stmtCount}}</span><div style="flex:1"></div><button class="pill" onClick="{{copySql}}" style="''' + BTN + ''';height:24px;font-size:11.5px">{{copySqlLabel}}</button></div>
<div class="mono" style="flex:1;min-height:0;overflow:auto;padding:10px 12px;font-size:11.5px;line-height:18px">
<sc-for list="{{sqlLines}}" as="ln" hint-placeholder-count="10"><div style="white-space:pre-wrap;word-break:break-word">''' + SEGS + '''</div></sc-for>
</div>
<div style="flex-shrink:0;padding:10px 12px;border-top:1px solid rgba(255,255,255,.06);display:flex;flex-direction:column;gap:8px">
<div style="font-size:11.5px;line-height:16px;color:{{txFg}}">{{txNote}}</div>
<sc-if value="{{applied}}" hint-placeholder-val="{{false}}"><div style="font-size:11.5px;color:#6ee08f">{{applied}}</div></sc-if>
<div style="display:flex;gap:8px;justify-content:flex-end"><button class="pill" onClick="{{revertAll}}" style="''' + BTN + '''">Revert all</button><button onClick="{{askApply}}" style="''' + BTN_PRI + ''';opacity:{{applyOp}}">Apply…</button></div>
</div>
</aside>

<sc-if value="{{confirm}}" hint-placeholder-val="{{false}}">
<div style="position:absolute;inset:0;z-index:30;background:rgba(6,6,10,.5);display:flex;align-items:center;justify-content:center">
<div role="alertdialog" aria-label="Apply changes" style="width:560px;padding:20px 22px;display:flex;flex-direction:column;gap:12px;''' + POP + ''';border-radius:20px">
<div style="font-size:15px;font-weight:600">{{confirmTitle}}</div>
<div style="font-size:12px;color:#a6a6ae">{{confirmSub}}</div>
<div class="mono" style="max-height:220px;overflow:auto;padding:10px 12px;border-radius:12px;background:rgba(0,0,0,.3);font-size:11.5px;line-height:18px"><sc-for list="{{sqlLines}}" as="ln" hint-placeholder-count="6"><div style="white-space:pre-wrap;word-break:break-word">''' + SEGS + '''</div></sc-for></div>
<div style="font-size:12px;line-height:17px;color:{{txFg}}">{{txNote}}</div>
<div style="display:flex;gap:8px;justify-content:flex-end"><button class="pill" onClick="{{cancelApply}}" style="''' + BTN + ''';height:32px;padding:0 14px">Cancel</button><button onClick="{{doApply}}" style="''' + BTN_PRI + ''';height:32px;padding:0 16px">{{applyLabel}}</button></div>
</div>
</div>
</sc-if>
</div>
</sc-if>
'''

MAIN = section_open('Import data + Table designer', 2) + IMPORT + DESIGN + SECTION_CLOSE

JS = r'''class Component extends DCLogic {
  constructor(p) { super(p); this.state = Object.assign({ scene: 'import', step: 2, file: 'csv', delim: ',', quote: '"', header: true, enc: 'utf8', nullStr: '', dateFmt: '', layout: 'nd', flatten: true,
    target: 'existing', mapOverride: {}, newNames: {}, newTypes: {}, menuRow: '', trunc: false, conflict: 'skip', batch: '1000', tx: 'batch', phase: 'running' }, this.designInit()); }
''' + JS_HELPERS + JS_KIT + r'''
  designInit() {
    const orig = this.origCols();
    const cols = orig.map(c => Object.assign({}, c));
    cols[2].name = 'full_name'; cols[1].cmt = 'Login email, unique';
    cols.push({ k: 'n1', name: 'marketing_opt_in', kind: 'bool', nn: true, def: 'false', pk: false, cmt: 'Consent for newsletters' });
    return { dMode: 'alter', dialect: 'pg', cols, idx: this.origIdx().map(x => Object.assign({}, x)), fks: [], sub: 'cols', typeOpen: '', confirm: false, applied: '', sqlCopied: false, tName: 'customers', nNew: 1, origOverride: null, origIdxOverride: null };
  }
  origCols() { return [
    { k: 'c1', name: 'id', kind: 'big', nn: true, def: '', pk: true, cmt: '' }, { k: 'c2', name: 'email', kind: 'text', nn: true, def: '', pk: false, cmt: '' },
    { k: 'c3', name: 'name', kind: 'text', nn: true, def: '', pk: false, cmt: '' }, { k: 'c4', name: 'country', kind: 'ch2', nn: false, def: '', pk: false, cmt: '' },
    { k: 'c5', name: 'signup_date', kind: 'date', nn: false, def: '', pk: false, cmt: '' }, { k: 'c6', name: 'lifetime_value', kind: 'dec', nn: true, def: '0', pk: false, cmt: '' }]; }
  origIdx() { return [{ k: 'i1', name: 'customers_pkey', cols: 'id', uniq: true, prim: true }, { k: 'i2', name: 'customers_email_key', cols: 'email', uniq: true }, { k: 'i3', name: 'customers_country_idx', cols: 'country', uniq: false }]; }
  csvSplit(line, d, q) {
    const out = []; let cur = '', inq = false;
    for (let i = 0; i < line.length; i++) { const ch = line[i];
      if (q && ch === q) { inq = !inq; continue; }
      if (ch === d && !inq) { out.push(cur); cur = ''; } else cur += ch; }
    out.push(cur); return out;
  }
  // ---------- import ----------
  importVals(st) {
    const RAW = ['id,email,full_name,country,signup_date,lifetime_value', '1042,m.rossi@example.com,"Rossi, Marco",IT,13/11/2026,1204.50', '1043,j.okafor@example.com,Jide Okafor,NG,14/11/2026,88.00', '1044,a.lindqvist@example.com,"Lindqvist, Åsa",SE,14/11/2026,310.25', '1045,k.tanaka@example.com,Kenji Tanaka,JP,15/11/2026,0', '1046,l.moreau@example.com,Léa Moreau,FR,16/11/2026,n/a', '1047,p.novak@example.com,Petr Novák,CZ,16/11/2026,57.90'];
    const OBJS = [{ order_id: 48230, status: 'paid', total: 64.5, customer: { id: 1042, email: 'm.rossi@example.com' }, created_at: '2026-11-27T08:12:00Z' }, { order_id: 48231, status: 'pending', total: 12.99, customer: { id: 1051, email: 'z.ali@example.com' }, created_at: '2026-11-27T08:15:41Z' }, { order_id: 48232, status: 'paid', total: 189, customer: { id: 1044, email: 'a.lindqvist@example.com' }, created_at: '2026-11-27T08:19:03Z' }, { order_id: 48233, status: 'shipped', total: 33.4, customer: { id: 1047, email: 'p.novak@example.com' }, created_at: '2026-11-27T08:22:57Z' }];
    const isCsv = st.file === 'csv';
    const latin = (s) => st.enc === 'latin1' ? s.replace(/Å/g, 'Ã…').replace(/é/g, 'Ã©').replace(/á/g, 'Ã¡') : st.enc === 'utf16' ? s.replace(/[^\x00-\x7f]/g, '�') : s;
    let head, rows;
    if (isCsv) {
      const d = st.delim === 'tab' ? '\t' : st.delim; const parsed = RAW.map(l => this.csvSplit(latin(l), d, st.quote === 'none' ? '' : st.quote));
      head = st.header ? parsed[0] : parsed[0].map((_, i) => 'column' + (i + 1)); rows = st.header ? parsed.slice(1) : parsed.slice(0, 6);
    } else {
      const flat = (o) => { const r = {}; Object.keys(o).forEach(k => { if (o[k] && typeof o[k] === 'object' && st.flatten) Object.keys(o[k]).forEach(k2 => { r[k + '.' + k2] = String(o[k][k2]); }); else r[k] = typeof o[k] === 'object' ? JSON.stringify(o[k]) : String(o[k]); }); return r; };
      const fl = OBJS.map(flat); head = Object.keys(fl[0]); rows = fl.map(r => head.map(h => r[h]));
    }
    const isNull = (v) => v === '' ? true : (st.nullStr !== '' && v === st.nullStr);
    const n = head.length;
    // targets
    const TC = isCsv ? [['id', 'bigint'], ['email', 'text'], ['name', 'text'], ['country', 'char(2)'], ['signup_date', 'date'], ['lifetime_value', 'numeric(12,2)'], ['created_at', 'timestamptz']]
      : [['id', 'bigint'], ['status', 'text'], ['total', 'numeric(12,2)'], ['customer_id', 'bigint'], ['created_at', 'timestamptz'], ['paid_at', 'timestamptz'], ['currency', 'char(3)']];
    const autoMap = isCsv ? { id: 'id', email: 'email', full_name: 'name', country: 'country', signup_date: 'signup_date', lifetime_value: 'lifetime_value' } : { order_id: 'id', status: 'status', total: 'total', 'customer.id': 'customer_id', 'customer.email': '', created_at: 'created_at' };
    const tgtName = isCsv ? 'customers' : 'orders';
    const dateOk = (v) => /^\d{4}-\d{2}-\d{2}/.test(v) || (/^(dd\/MM\/yyyy|d\/M\/yyyy)$/.test(st.dateFmt) && /^\d\d?\/\d\d?\/\d{4}$/.test(v));
    const infer = (vals) => { const vs = vals.filter(v => !isNull(v)); if (vs.every(v => /^-?\d+$/.test(v))) return 'bigint'; if (vs.every(v => /^-?\d+(\.\d+)?$/.test(v))) return 'numeric(12,2)'; if (vs.every(v => /^\d{4}-\d{2}-\d{2}T/.test(v))) return 'timestamptz'; if (vs.every(v => /^\d\d?\/\d\d?\/\d{4}$/.test(v) || /^\d{4}-\d{2}-\d{2}$/.test(v))) return 'date'; return 'text'; };
    const TYPES = ['bigint', 'integer', 'numeric(12,2)', 'text', 'varchar(255)', 'boolean', 'date', 'timestamptz', 'jsonb'];
    let warnCount = 0, mapped = 0;
    const maps = head.map((h, i) => {
      const vals = rows.map(r => r[i] === undefined ? '' : r[i]);
      const isNew = st.target === 'new';
      const tgt = isNew ? (st.newNames[h] !== undefined ? st.newNames[h] : h.replace(/\./g, '_')) : (st.mapOverride[h] !== undefined ? st.mapOverride[h] : (autoMap[h] !== undefined ? autoMap[h] : ''));
      const ty = isNew ? (st.newTypes[h] || infer(vals)) : ((TC.find(t => t[0] === tgt) || [0, ''])[1]);
      let chk = '✓ ok', fg = '#6ee08f', fix = '', doFix = () => {};
      if (!tgt) { chk = 'skipped — not imported'; fg = '#8e8e96'; }
      else {
        mapped++;
        const bad = vals.filter(v => !isNull(v)).filter(v => /bigint|integer/.test(ty) ? !/^-?\d+$/.test(v) : /numeric/.test(ty) ? !/^-?\d+(\.\d+)?$/.test(v) : ty === 'date' ? !dateOk(v) : /char\((\d)\)/.test(ty) ? v.length > Number(/char\((\d)\)/.exec(ty)[1]) : false);
        if (bad.length) {
          warnCount++; fg = '#ffc56b';
          if (ty === 'date') { chk = '⚠ “' + bad[0] + '” isn’t YYYY-MM-DD'; fix = 'Use dd/MM/yyyy'; doFix = () => this.setState({ dateFmt: 'dd/MM/yyyy' }); }
          else if (/numeric|bigint|integer/.test(ty)) { chk = '⚠ “' + bad[0] + '” isn’t a number'; fix = 'Treat “' + bad[0] + '” as NULL'; doFix = () => this.setState({ nullStr: bad[0] }); }
          else chk = '⚠ “' + bad[0] + '” is too long for ' + ty;
        } else if (!isNew && h !== tgt) chk = '✓ matched by name';
      }
      const opts = isNew ? TYPES.map(t => ({ label: t, hint: '', check: t === ty ? '✓' : '', pick: () => { const o = Object.assign({}, st.newTypes); o[h] = t; this.setState({ newTypes: o, menuRow: '' }); } }))
        : TC.map(t => ({ label: t[0], hint: t[1], check: t[0] === tgt ? '✓' : '', pick: () => { const o = Object.assign({}, st.mapOverride); o[h] = t[0]; this.setState({ mapOverride: o, menuRow: '' }); } }))
          .concat([{ label: '— skip column', hint: '', check: tgt === '' ? '✓' : '', pick: () => { const o = Object.assign({}, st.mapOverride); o[h] = ''; this.setState({ mapOverride: o, menuRow: '' }); } }]);
      return { src: h, sample: vals.slice(0, 2).map(v => isNull(v) ? 'NULL' : v).join(' · '), tgt: tgt || 'skip', tgtFg: tgt ? '#ececf0' : '#8e8e96', type: ty || '—', isNew, isMap: !isNew, chk, chkFg: fg, fix, doFix,
        menu: st.menuRow === h, menuLeft: isNew ? '464px' : '284px', opts, openTgt: () => this.setState({ menuRow: st.menuRow === h ? '' : h }), openType: () => this.setState({ menuRow: st.menuRow === h ? '' : h }),
        rename: (e) => { const o = Object.assign({}, st.newNames); o[h] = e.target.value; this.setState({ newNames: o }); } };
    });
    const usedT = maps.map(m => m.tgt);
    const unmapped = TC.filter(t => usedT.indexOf(t[0]) < 0).map(t => t[0]);
    const fRows = isCsv ? 18240 : 25410;
    const fmtN = (x) => x.toLocaleString('en-US').replace(/,/g, ' ');
    const stepNames = ['File', 'Format', 'Target', 'Options', 'Import'];
    const steps = stepNames.map((s, i) => { const k = i + 1; const cur = st.step === k; const done = st.step > k;
      return { line: k < 5, label: s, dot: done ? '✓' : String(k), bg: cur ? 'rgba(255,255,255,.12)' : 'transparent', fg: cur ? '#fff' : done ? '#c8c8ce' : '#8e8e96', w: cur ? 600 : 500,
        dotBg: cur ? '#FF1A3C' : done ? 'rgba(48,209,88,.25)' : 'rgba(255,255,255,.1)', dotFg: cur ? '#fff' : done ? '#6ee08f' : '#a6a6ae', go: () => { if (k < 5) this.setState({ step: k, menuRow: '' }); } }; });
    const cols = maps.filter(m => m.tgt !== 'skip').map(m => m.tgt);
    const batches = Math.ceil(fRows / Math.max(1, parseInt(st.batch, 10) || 1000));
    const running = st.phase === 'running';
    const ins = running ? 11672 : (st.conflict === 'skip' ? fRows - 4 : fRows - 1);
    const files = [['csv', 'customers_2026-11.csv', '~/Downloads/customers_2026-11.csv', '2.4 MB · CSV · ~18 240 rows', 'CSV', '#2a9d4a'], ['json', 'orders_export.ndjson', '~/work/exports/orders_export.ndjson', '6.1 MB · NDJSON · ~25 410 rows', 'JSON', '#c4701f']];
    const bg = [];
    for (let r = 0; r < 14; r++) for (let c = 0; c < 6; c++) bg.push(r === 0 ? ['id', 'email', 'name', 'country', 'signup_date', 'lifetime_value'][c] : c === 0 ? String(1000 + r) : '');
    return {
      bgCells: bg, steps, s1: st.step === 1, s2: st.step === 2, s3: st.step === 3, s4: st.step === 4, s5: st.step === 5,
      files: files.map(f => ({ name: f[1], path: f[2], meta: f[3], badge: f[4], ibg: f[5], pick: () => this.setState({ file: f[0], mapOverride: {}, newNames: {}, newTypes: {}, nullStr: '', dateFmt: '' }), bg: st.file === f[0] ? 'rgba(255,255,255,.08)' : 'rgba(255,255,255,.03)', ring: st.file === f[0] ? 'inset 0 0 0 1.5px #FF1A3C' : 'none' })),
      isCsv, isJsonFile: !isCsv,
      delims: this.seg([[',', ','], [';', ';'], ['tab', 'Tab'], ['|', '|']], st.delim, (v) => this.setState({ delim: v })),
      quotes: this.seg([['"', '"'], ["'", "'"], ['none', 'none']], st.quote, (v) => this.setState({ quote: v })),
      encs: this.seg([['utf8', 'UTF-8'], ['utf16', 'UTF-16'], ['latin1', 'Latin-1']], st.enc, (v) => this.setState({ enc: v })),
      layouts: this.seg([['nd', 'NDJSON'], ['arr', 'JSON array']], st.layout, (v) => this.setState({ layout: v })),
      header: st.header, headerChk: this.chk(st.header), toggleHeader: () => this.setState({ header: !st.header }),
      flatten: st.flatten, flatChk: this.chk(st.flatten), toggleFlatten: () => this.setState({ flatten: !st.flatten }),
      nullStr: st.nullStr, setNull: (e) => this.setState({ nullStr: e.target.value }), dateFmt: st.dateFmt, setDateFmt: (e) => this.setState({ dateFmt: e.target.value }),
      prevCount: rows.length, fileRows: fmtN(fRows), prevCols: n, prevGrid: 'repeat(' + n + ',minmax(0,1fr))', prevHead: head,
      prevRows: rows.map(r => ({ cells: head.map((_, i) => { const v = r[i] === undefined ? '' : r[i]; return { v: isNull(v) ? 'NULL' : v, fg: isNull(v) ? '#6e6e76' : /^-?\d+(\.\d+)?$/.test(v) ? '#ffc56b' : '#e8e8ec', fs: isNull(v) ? 'italic' : 'normal' }; }) })),
      prevNote: n === 1 ? 'Everything lands in one column — the delimiter is probably wrong.' : st.enc !== 'utf8' && isCsv ? 'Accented names look garbled — the file is most likely UTF-8.' : !st.header && isCsv ? 'The first row is now data: column names are column1…column' + n + '.' : '',
      targets: [['existing', 'Existing table', 'shop.public.' + tgtName + ' · ' + (isCsv ? '52 340' : '1 200 616') + ' rows'], ['new', 'Create a new table', 'shop.public.' + tgtName + '_import · types inferred']].map(t => ({ label: t[1], sub: t[2], pick: () => this.setState({ target: t[0], menuRow: '' }), bg: st.target === t[0] ? 'rgba(255,255,255,.08)' : 'rgba(255,255,255,.03)', ring: st.target === t[0] ? 'inset 0 0 0 1.5px #FF1A3C' : 'inset 0 0 0 1px rgba(255,255,255,.06)', rw: st.target === t[0] ? '5px' : '1.5px', rc: st.target === t[0] ? '#FF1A3C' : 'rgba(255,255,255,.35)' })),
      tgtHead: st.target === 'new' ? 'New column' : 'Target column', maps,
      mapSummary: st.target === 'new' ? 'Creates shop.public.' + tgtName + '_import with ' + mapped + ' columns, then imports into it. Click a type to change it.' : mapped + ' of ' + head.length + ' source columns mapped' + (unmapped.length ? ' · not filled: ' + unmapped.join(', ') + ' (uses the column default or NULL)' : '') + (warnCount ? ' · ' + warnCount + ' warning' + (warnCount > 1 ? 's' : '') : ''),
      tgtName: st.target === 'new' ? tgtName + '_import' : tgtName, tgtRows: isCsv ? '52 340' : '1 200 616', keyCol: isCsv ? 'id' : 'id',
      trunc: st.trunc, truncChk: this.chk(st.trunc), toggleTrunc: () => this.setState({ trunc: !st.trunc }),
      conflicts: this.seg([['error', 'Fail the row'], ['skip', 'Skip'], ['update', 'Update']], st.conflict, (v) => this.setState({ conflict: v })),
      conflictNote: st.conflict === 'update' ? 'ON CONFLICT (id) DO UPDATE' : st.conflict === 'skip' ? 'ON CONFLICT DO NOTHING' : 'reported in failed rows',
      batch: st.batch, setBatch: (e) => this.setState({ batch: e.target.value }), batchNote: fmtN(batches) + ' batches',
      txs: this.seg([['batch', 'Commit each batch'], ['one', 'One transaction (all or nothing)']], st.tx, (v) => this.setState({ tx: v })),
      planSql: (st.trunc ? 'TRUNCATE shop.public.' + tgtName + ';\n' : '') + 'INSERT INTO shop.public.' + (st.target === 'new' ? tgtName + '_import' : tgtName) + ' (' + cols.join(', ') + ')\nVALUES ($1, $2, …)   -- ' + fmtN(fRows) + ' rows in ' + batches + ' batches' + (st.conflict === 'skip' ? '\nON CONFLICT (id) DO NOTHING' : st.conflict === 'update' ? '\nON CONFLICT (id) DO UPDATE SET …' : '') + ';',
      running, done: !running, runTitle: running ? 'Importing ' + (isCsv ? 'customers_2026-11.csv' : 'orders_export.ndjson') + ' → ' + tgtName : '✓ Import finished in 4.8 s',
      pct: running ? '64%' : '100%', barC: running ? '#FF1A3C' : '#30d158', doneRows: (running ? fmtN(11676) : fmtN(fRows)) + ' / ' + fmtN(fRows) + ' rows',
      insRows: fmtN(ins), skipRows: st.conflict === 'skip' ? '3' : '0', failRows: '1', rate: running ? '4 100 rows/s · about 2 s left' : (st.tx === 'one' ? 'committed once' : batches + ' batches committed'),
      errRows: [{ line: '4 812', col: 'lifetime_value', val: "'n/a'", msg: 'invalid input syntax for type numeric' }].concat(running ? [] : []),
      finish: () => this.setState({ phase: 'done' }),
      footInfo: (isCsv ? 'customers_2026-11.csv' : 'orders_export.ndjson') + ' · ' + (st.step >= 3 ? '→ shop.public.' + (st.target === 'new' ? tgtName + '_import' : tgtName) : 'Prod PG · shop'),
      canBack: st.step > 1 && st.step < 5, back: () => this.setState({ step: Math.max(1, st.step - 1), menuRow: '' }),
      nextLabel: st.step === 4 ? 'Import ' + fmtN(fRows) + ' rows' : st.step === 5 ? (running ? 'Run in background' : 'Done') : 'Next', nextOp: 1,
      next: () => st.step === 4 ? this.setState({ step: 5, phase: 'running', menuRow: '' }) : st.step === 5 ? this.setState({ step: 1, phase: 'running' }) : this.setState({ step: st.step + 1, menuRow: '' })
    };
  }
  // ---------- table designer ----------
  designVals(st) {
    const KINDS = ['big', 'int', 'dec', 'str', 'text', 'bool', 'date', 'ts', 'json', 'uuid', 'bin', 'ch2'];
    const KN = ['64-bit integer', 'integer', 'decimal', 'short text', 'text', 'boolean', 'date', 'timestamp', 'JSON', 'UUID', 'binary', '2-char code'];
    const TY = { pg: ['bigint', 'integer', 'numeric(12,2)', 'varchar(255)', 'text', 'boolean', 'date', 'timestamptz', 'jsonb', 'uuid', 'bytea', 'char(2)'],
      my: ['BIGINT', 'INT', 'DECIMAL(12,2)', 'VARCHAR(255)', 'TEXT', 'TINYINT(1)', 'DATE', 'DATETIME(6)', 'JSON', 'CHAR(36)', 'BLOB', 'CHAR(2)'],
      ms: ['bigint', 'int', 'decimal(12,2)', 'nvarchar(255)', 'nvarchar(max)', 'bit', 'date', 'datetime2', 'nvarchar(max)', 'uniqueidentifier', 'varbinary(max)', 'nchar(2)'],
      lite: ['INTEGER', 'INTEGER', 'NUMERIC', 'TEXT', 'TEXT', 'INTEGER', 'TEXT', 'TEXT', 'TEXT', 'TEXT', 'BLOB', 'TEXT'] };
    const DS = { pg: ['Prod PG', 'public.', 'PostgreSQL'], my: ['Stage MySQL', 'shop.', 'MySQL'], ms: ['Reports MSSQL', 'dbo.', 'SQL Server'], lite: ['Local sandbox', '', 'SQLite'] };
    const d = st.dialect; const create = st.dMode === 'create';
    const ty = (c) => TY[d][KINDS.indexOf(c.kind)];
    const dv = (v) => { if (v === '') return ''; if (d !== 'pg' && (v === 'false' || v === 'true')) return v === 'true' ? '1' : '0'; if (v === 'now()') return d === 'ms' ? 'SYSUTCDATETIME()' : d === 'pg' ? 'now()' : 'CURRENT_TIMESTAMP'; return v; };
    const q = (s) => "'" + s.replace(/'/g, "''") + "'";
    const T = DS[d][1] + st.tName; const tn = st.tName;
    const orig = st.origOverride || this.origCols(); const om = {}; orig.forEach(c => { om[c.k] = c; });
    const origIdx = st.origIdxOverride || this.origIdx();
    const cols = create ? st.cols.filter(c => !c.deleted) : st.cols;
    const S = []; // statements: [text, isComment]
    const colDef = (c) => '    ' + c.name + ' ' + ty(c) + (c.nn ? ' NOT NULL' : '') + (c.def !== '' ? ' DEFAULT ' + dv(c.def) : '') + (d === 'my' && c.cmt ? ' COMMENT ' + q(c.cmt) : '');
    let rebuild = false;
    if (create) {
      const live = st.cols.filter(c => !c.deleted); const pk = live.filter(c => c.pk).map(c => c.name);
      const body = live.map(colDef).concat(pk.length ? ['    PRIMARY KEY (' + pk.join(', ') + ')'] : []).concat(st.fks.map(f => '    CONSTRAINT ' + f.name + ' FOREIGN KEY (' + f.col + ') REFERENCES ' + f.ref));
      S.push(['CREATE TABLE ' + T + ' (\n' + body.join(',\n') + '\n);', false]);
      st.idx.filter(x => !x.deleted && !x.prim).forEach(x => S.push(['CREATE ' + (x.uniq ? 'UNIQUE ' : '') + 'INDEX ' + x.name + ' ON ' + T + ' (' + x.cols + ');', false]));
      live.filter(c => c.cmt).forEach(c => { if (d === 'pg') S.push(['COMMENT ON COLUMN ' + T + '.' + c.name + ' IS ' + q(c.cmt) + ';', false]); else if (d === 'ms') S.push(["EXEC sp_addextendedproperty 'MS_Description', N" + q(c.cmt) + ", 'SCHEMA', 'dbo', 'TABLE', '" + tn + "', 'COLUMN', '" + c.name + "';", false]); });
      if (d === 'lite' && live.some(c => c.cmt)) S.push(['-- SQLite has no column comments; they are kept in DataTrip only', true]);
    } else {
      const A = 'ALTER TABLE ' + T + ' ';
      st.cols.forEach((c, i) => {
        const o = om[c.k];
        if (!o) { if (c.deleted) return; const prev = i > 0 ? st.cols[i - 1].name : '';
          if (d === 'ms') S.push([A + 'ADD ' + c.name + ' ' + ty(c) + (c.nn ? ' NOT NULL' : ' NULL') + (c.def !== '' ? ' CONSTRAINT DF_' + tn + '_' + c.name + ' DEFAULT ' + dv(c.def) : '') + ';', false]);
          else S.push([A + 'ADD COLUMN ' + colDef(c).trim() + (d === 'my' && prev ? ' AFTER ' + prev : '') + ';', false]);
          if (c.cmt && d === 'pg') S.push(['COMMENT ON COLUMN ' + T + '.' + c.name + ' IS ' + q(c.cmt) + ';', false]);
          if (c.cmt && d === 'ms') S.push(["EXEC sp_addextendedproperty 'MS_Description', N" + q(c.cmt) + ", 'SCHEMA', 'dbo', 'TABLE', '" + tn + "', 'COLUMN', '" + c.name + "';", false]);
          return; }
        if (c.deleted) { S.push([A + 'DROP COLUMN ' + o.name + ';', false]); return; }
        const ren = c.name !== o.name, tyc = c.kind !== o.kind, nnc = c.nn !== o.nn, dfc = c.def !== o.def, cmc = c.cmt !== o.cmt;
        if (d === 'my') {
          if (ren && !(tyc || nnc || dfc || cmc)) S.push([A + 'RENAME COLUMN ' + o.name + ' TO ' + c.name + ';', false]);
          else if (ren || tyc || nnc || dfc || cmc) S.push([A + (ren ? 'CHANGE COLUMN ' + o.name + ' ' : 'MODIFY COLUMN ') + colDef(c).trim() + ';', false]);
          return;
        }
        if (ren) S.push([d === 'ms' ? "EXEC sp_rename 'dbo." + tn + '.' + o.name + "', '" + c.name + "', 'COLUMN';" : A + 'RENAME COLUMN ' + o.name + ' TO ' + c.name + ';', false]);
        if (d === 'lite') { if (tyc || nnc || dfc) rebuild = true; if (cmc) S.push(['-- SQLite has no column comments; kept in DataTrip only', true]); return; }
        if (d === 'pg') {
          if (tyc) S.push([A + 'ALTER COLUMN ' + c.name + ' TYPE ' + ty(c) + ' USING ' + c.name + '::' + ty(c) + ';', false]);
          if (nnc) S.push([A + 'ALTER COLUMN ' + c.name + (c.nn ? ' SET NOT NULL;' : ' DROP NOT NULL;'), false]);
          if (dfc) S.push([A + 'ALTER COLUMN ' + c.name + (c.def !== '' ? ' SET DEFAULT ' + dv(c.def) + ';' : ' DROP DEFAULT;'), false]);
          if (cmc) S.push(['COMMENT ON COLUMN ' + T + '.' + c.name + ' IS ' + (c.cmt ? q(c.cmt) : 'NULL') + ';', false]);
        } else {
          if (tyc || nnc) S.push([A + 'ALTER COLUMN ' + c.name + ' ' + ty(c) + (c.nn ? ' NOT NULL;' : ' NULL;'), false]);
          if (dfc) { if (o.def !== '') S.push([A + 'DROP CONSTRAINT DF_' + tn + '_' + o.name + ';', false]); if (c.def !== '') S.push([A + 'ADD CONSTRAINT DF_' + tn + '_' + c.name + ' DEFAULT ' + dv(c.def) + ' FOR ' + c.name + ';', false]); }
          if (cmc) S.push(["EXEC sp_addextendedproperty 'MS_Description', N" + q(c.cmt) + ", 'SCHEMA', 'dbo', 'TABLE', '" + tn + "', 'COLUMN', '" + c.name + "';", false]);
        }
      });
      const pkNow = st.cols.filter(c => c.pk && !c.deleted).map(c => c.name).join(', '), pkWas = orig.filter(c => c.pk).map(c => (st.cols.find(x => x.k === c.k) || c).name).join(', ');
      if (pkNow !== pkWas) { if (d === 'lite') rebuild = true; else S.push([d === 'my' ? A + 'DROP PRIMARY KEY' + (pkNow ? ', ADD PRIMARY KEY (' + pkNow + ')' : '') + ';' : A + 'DROP CONSTRAINT ' + (d === 'pg' ? tn + '_pkey' : 'PK_' + tn) + (pkNow ? (d === 'pg' ? ', ADD PRIMARY KEY (' + pkNow + ');' : ';\n' + A + 'ADD CONSTRAINT PK_' + tn + ' PRIMARY KEY (' + pkNow + ');') : ';'), false]); }
      const ordNow = st.cols.filter(c => om[c.k]).map(c => c.k).join(), ordWas = orig.map(c => c.k).join();
      if (ordNow !== ordWas) { if (d === 'my') { st.cols.forEach((c, i) => { if (om[c.k] && i > 0 && !c.deleted) { const prevO = orig.findIndex(x => x.k === c.k); const prevN = st.cols.slice(0, i).filter(x => om[x.k]).length; if (prevO !== prevN) S.push([A + 'MODIFY COLUMN ' + colDef(c).trim() + ' AFTER ' + st.cols[i - 1].name + ';', false]); } }); } else if (d === 'lite') rebuild = true; else S.push(['-- ' + DS[d][2] + ' can’t reorder existing columns; the new order is shown in DataTrip only', true]); }
      st.idx.forEach(x => { const o = origIdx.find(y => y.k === x.k);
        if (!o && !x.deleted) S.push(['CREATE ' + (x.uniq ? 'UNIQUE ' : '') + 'INDEX ' + x.name + ' ON ' + T + ' (' + x.cols + ');', false]);
        if (o && x.deleted) S.push([d === 'pg' ? 'DROP INDEX ' + DS[d][1] + o.name + ';' : d === 'lite' ? 'DROP INDEX ' + o.name + ';' : 'DROP INDEX ' + o.name + ' ON ' + T + ';', false]);
        if (o && !x.deleted && (o.name !== x.name || o.cols !== x.cols || o.uniq !== x.uniq) && !o.prim) S.push([d === 'pg' && o.cols === x.cols && o.uniq === x.uniq ? 'ALTER INDEX ' + DS[d][1] + o.name + ' RENAME TO ' + x.name + ';' : (d === 'pg' ? 'DROP INDEX ' + DS[d][1] + o.name : d === 'lite' ? 'DROP INDEX ' + o.name : 'DROP INDEX ' + o.name + ' ON ' + T) + ';\nCREATE ' + (x.uniq ? 'UNIQUE ' : '') + 'INDEX ' + x.name + ' ON ' + T + ' (' + x.cols + ');', false]); });
      st.fks.forEach(f => { if (d === 'lite') rebuild = true; else S.push([A + 'ADD CONSTRAINT ' + f.name + ' FOREIGN KEY (' + f.col + ') REFERENCES ' + f.ref + ';', false]); });
      if (rebuild) {
        const live = st.cols.filter(c => !c.deleted); const pk = live.filter(c => c.pk).map(c => c.name);
        const keep = live.filter(c => om[c.k]);
        for (let i = S.length - 1; i >= 0; i--) if (!S[i][1]) S.splice(i, 1);
        S.unshift(['-- SQLite can’t change a column’s type, NOT NULL, default, key or order:\n-- DataTrip rebuilds the table (copy → drop → rename)', true]);
        S.push(['CREATE TABLE ' + tn + '_new (\n' + live.map(colDef).concat(pk.length ? ['    PRIMARY KEY (' + pk.join(', ') + ')'] : []).concat(st.fks.map(f => '    CONSTRAINT ' + f.name + ' FOREIGN KEY (' + f.col + ') REFERENCES ' + f.ref)).join(',\n') + '\n);', false]);
        S.push(['INSERT INTO ' + tn + '_new (' + keep.map(c => c.name).join(', ') + ')\nSELECT ' + keep.map(c => om[c.k].name).join(', ') + ' FROM ' + tn + ';', false]);
        S.push(['DROP TABLE ' + tn + ';', false]); S.push(['ALTER TABLE ' + tn + '_new RENAME TO ' + tn + ';', false]);
        st.idx.filter(x => !x.deleted && !x.prim && !/_pkey$/.test(x.name)).forEach(x => S.push(['CREATE ' + (x.uniq ? 'UNIQUE ' : '') + 'INDEX ' + x.name + ' ON ' + tn + ' (' + x.cols + ');', false]));
      }
    }
    const nStmt = S.filter(s => !s[1]).length;
    const sqlLines = [];
    S.forEach((s, i) => { if (i) sqlLines.push({ segs: [{ t: ' ', c: '#fff', bg: 'transparent', ring: 'none' }] }); s[0].split('\n').forEach(l => sqlLines.push({ segs: this.hl(l) })); });
    if (!S.length) sqlLines.push({ segs: [{ t: '-- No changes yet', c: '#6e6e76', bg: 'transparent', ring: 'none' }] });
    const setCol = (k, patch) => this.setState({ cols: st.cols.map(c => c.k === k ? Object.assign({}, c, patch) : c), applied: '' });
    const move = (i, dir) => { const j = i + dir; if (j < 0 || j >= st.cols.length) return; const a = st.cols.slice(); const t = a[i]; a[i] = a[j]; a[j] = t; this.setState({ cols: a, applied: '' }); };
    const dcols = cols.map((c, i) => { const o = om[c.k]; const isNew = !o; const ch = o && (c.name !== o.name || c.kind !== o.kind || c.nn !== o.nn || c.def !== o.def || c.cmt !== o.cmt || c.pk !== o.pk);
      const stripe = create ? 'inset 0 -1px 0 rgba(255,255,255,.04)' : c.deleted ? 'inset 3px 0 0 #ff453a' : isNew ? 'inset 3px 0 0 #30d158' : ch ? 'inset 3px 0 0 #ff9f0a' : 'inset 0 -1px 0 rgba(255,255,255,.04)';
      return { name: c.name, type: ty(c), nn: c.nn, pk: c.pk, def: dv(c.def), cmt: c.cmt, nnChk: this.chk(c.nn), pkChk: this.chk(c.pk),
        bg: create ? 'transparent' : c.deleted ? 'rgba(255,69,58,.07)' : isNew ? 'rgba(48,209,88,.06)' : ch ? 'rgba(255,159,10,.05)' : 'transparent', stripe,
        nameFg: c.deleted ? '#ff8f87' : '#ececf0', strike: c.deleted ? 'line-through' : 'none',
        setName: (e) => setCol(c.k, { name: e.target.value }), setDef: (e) => setCol(c.k, { def: e.target.value }), setCmt: (e) => setCol(c.k, { cmt: e.target.value }),
        toggleNn: () => setCol(c.k, { nn: !c.nn }), togglePk: () => setCol(c.k, { pk: !c.pk, nn: !c.pk ? true : c.nn }),
        up: () => move(st.cols.indexOf(c), -1), down: () => move(st.cols.indexOf(c), 1),
        del: () => isNew ? this.setState({ cols: st.cols.filter(x => x.k !== c.k) }) : setCol(c.k, { deleted: !c.deleted }), delGlyph: c.deleted ? '↺' : '✕', delFg: c.deleted ? '#6ee08f' : '#ff8f87', delTip: c.deleted ? 'Restore column' : 'Delete column',
        menu: st.typeOpen === c.k, openType: () => this.setState({ typeOpen: st.typeOpen === c.k ? '' : c.k }),
        opts: KINDS.map((k, j) => ({ label: TY[d][j], hint: KN[j], check: k === c.kind ? '✓' : '', pick: () => { this.setState({ cols: st.cols.map(x => x.k === c.k ? Object.assign({}, x, { kind: k }) : x), typeOpen: '', applied: '' }); } })) }; });
    const didx = st.idx.map(x => { const o = origIdx.find(y => y.k === x.k); const isNew = !o;
      const setX = (patch) => this.setState({ idx: st.idx.map(y => y.k === x.k ? Object.assign({}, y, patch) : y), applied: '' });
      return { name: x.name, cols: x.cols, uniq: x.uniq, uChk: this.chk(x.uniq), kind: x.prim ? 'primary key' : (x.uniq ? 'unique ' : '') + (d === 'pg' ? 'btree' : 'index'),
        bg: x.deleted ? 'rgba(255,69,58,.07)' : isNew && !create ? 'rgba(48,209,88,.06)' : 'transparent', stripe: x.deleted ? 'inset 3px 0 0 #ff453a' : isNew && !create ? 'inset 3px 0 0 #30d158' : 'inset 0 -1px 0 rgba(255,255,255,.04)', strike: x.deleted ? 'line-through' : 'none',
        setName: (e) => setX({ name: e.target.value }), setCols: (e) => setX({ cols: e.target.value }), toggleUniq: () => { if (!x.prim) setX({ uniq: !x.uniq }); },
        del: () => isNew ? this.setState({ idx: st.idx.filter(y => y.k !== x.k) }) : setX({ deleted: !x.deleted }), delGlyph: x.deleted ? '↺' : '✕', delFg: x.deleted ? '#6ee08f' : '#ff8f87', delTip: x.deleted ? 'Restore index' : 'Drop index' }; });
    const liveCount = st.cols.filter(c => !c.deleted).length;
    const tx = d === 'my' ? ['MySQL commits each DDL statement on its own, so this can’t run in one transaction: statements run in order and stop at the first error.', '#ffc56b']
      : [DS[d][2] + ' runs all statements in one transaction — if any fails, nothing changes.' + (d === 'pg' ? ' Prod PG is Production: you’ll confirm first.' : ''), '#a6a6ae'];
    const nf = st.nNew;
    return {
      dTab: create ? 'New table — Design' : st.tName + ' — Design', schemaPrefix: DS[d][1] || '(main)', tName: st.tName, setTName: (e) => this.setState({ tName: e.target.value }),
      dModes: this.seg([['alter', 'Alter customers'], ['create', 'New table']], st.dMode, (m) => { const base = this.designInit(); if (m === 'create') { base.cols = [{ k: 'n1', name: 'id', kind: 'big', nn: true, def: '', pk: true, cmt: '' }, { k: 'n2', name: 'code', kind: 'ch2', nn: true, def: '', pk: false, cmt: 'ISO 3166-1 alpha-2' }, { k: 'n3', name: 'name', kind: 'str', nn: true, def: '', pk: false, cmt: '' }, { k: 'n4', name: 'created_at', kind: 'ts', nn: true, def: 'now()', pk: false, cmt: '' }]; base.idx = [{ k: 'ni1', name: 'countries_code_key', cols: 'code', uniq: true }]; base.tName = 'countries'; base.nNew = 4; } this.setState(Object.assign(base, { dMode: m, dialect: st.dialect })); }),
      dialects: this.seg([['pg', 'Prod PG'], ['my', 'Stage MySQL'], ['ms', 'Reports MSSQL'], ['lite', 'Local SQLite']], d, (v) => this.setState({ dialect: v, typeOpen: '', applied: '' })), dialectName: DS[d][2],
      subTabs: this.seg([['cols', 'Columns ' + liveCount], ['idx', 'Indexes ' + st.idx.filter(x => !x.deleted).length], ['fk', 'Foreign keys ' + st.fks.length]], st.sub, (v) => this.setState({ sub: v, typeOpen: '' })),
      subCols: st.sub === 'cols', subIdx: st.sub === 'idx', subFk: st.sub === 'fk',
      addLabel: st.sub === 'cols' ? '+ Add column' : st.sub === 'idx' ? '+ Add index' : '+ Add foreign key',
      addThing: () => { if (st.sub === 'cols') this.setState({ cols: st.cols.concat([{ k: 'n' + (nf + 1), name: 'column_' + (nf + 1), kind: 'str', nn: false, def: '', pk: false, cmt: '' }]), nNew: nf + 1, applied: '' });
        else if (st.sub === 'idx') this.setState({ idx: st.idx.concat([{ k: 'ni' + (nf + 1), name: st.tName + '_signup_date_idx', cols: 'signup_date', uniq: false }]), nNew: nf + 1, applied: '' });
        else if (!st.fks.length) this.setState({ fks: [{ name: st.tName + '_country_fk', col: 'country', ref: 'countries (code)', onDel: 'RESTRICT' }], applied: '' }); },
      cg: '18px 140px 132px 54px 96px 32px minmax(0,1fr) 72px', dcols, didx,
      dfk: st.fks.map(f => ({ name: f.name, col: f.col, ref: f.ref, onDel: f.onDel, del: () => this.setState({ fks: [] }) })), noFk: st.fks.length === 0,
      reorderNote: '▲▼ reorder · click a type for the ' + DS[d][2] + ' list',
      stmtCount: nStmt + (nStmt === 1 ? ' statement' : ' statements'), sqlLines,
      copySqlLabel: st.sqlCopied ? 'Copied ✓' : 'Copy', copySql: () => this.setState({ sqlCopied: true }),
      txNote: tx[0], txFg: tx[1], applied: st.applied, applyOp: nStmt ? 1 : 0.4,
      revertAll: () => this.setState(Object.assign(this.designInit(), { dialect: st.dialect, dMode: 'alter', cols: (st.origOverride || this.origCols()).map(c => Object.assign({}, c)), idx: (st.origIdxOverride || this.origIdx()).map(x => Object.assign({}, x)), origOverride: st.origOverride, origIdxOverride: st.origIdxOverride })),
      askApply: () => { if (nStmt) this.setState({ confirm: true, typeOpen: '' }); }, cancelApply: () => this.setState({ confirm: false }),
      confirm: st.confirm, confirmTitle: 'Apply ' + nStmt + (nStmt === 1 ? ' statement' : ' statements') + ' to ' + st.tName + '?', confirmSub: DS[d][0] + ' · ' + DS[d][2] + (d === 'pg' ? ' · Production data source' : ''),
      applyLabel: d === 'my' ? 'Run ' + nStmt + ' statements' : 'Apply in one transaction',
      doApply: () => { const live = st.cols.filter(c => !c.deleted).map(c => Object.assign({}, c, { deleted: false })); const ix = st.idx.filter(x => !x.deleted).map((x, i) => Object.assign({}, x, { k: 'a' + i })); this.setState({ confirm: false, applied: '✓ Applied ' + nStmt + ' statements in 86 ms · table reloaded', cols: live, origOverride: live.map(c => Object.assign({}, c)), idx: ix, origIdxOverride: ix.map(x => Object.assign({}, x)), fks: [], dMode: 'alter' }); }
    };
  }
  renderVals() {
    const st = this.state;
    const scenes = this.sceneBar([['import', 'Import CSV / JSON'], ['design', 'Table designer']], () => ({ menuRow: '', typeOpen: '', confirm: false }));
    const captions = {
      import: 'Right-click a table (or a schema) → Import data…: a 5-step wizard. Format is detected but editable, with a live preview of the first rows; map columns to an existing table (with type checks and one-click fixes) or create a new one with inferred types; choose truncate, conflict handling and batching; then a progress view with a failed-rows report. Steps are clickable.',
      design: 'Design table… (or New table) edits columns, indexes and foreign keys in a grid: rename, retype from the engine’s own type list, nullability, default, key, comment, reorder, drop. The SQL pane shows exactly what will run — ALTERs for an existing table, CREATE for a new one — in PostgreSQL, MySQL, SQL Server or SQLite syntax. Apply asks first and runs it in a transaction where the engine allows.'
    };
    return Object.assign({ scenes, caption: captions[st.scene], tree: this.dtTree('shop'), isImport: st.scene === 'import', isDesign: st.scene === 'design' }, this.importVals(st), this.designVals(st));
  }
}'''

build('DataTrip — import data and table designer', MAIN, JS, '/home/claude/canvas/project/ImportDesign.dc.html')
