from kit import *

# Board AA · Schema compare (stage vs production, same engine).

MENU = 'padding:5px;border-radius:14px;background:rgba(48,48,54,.97);box-shadow:inset 0 1px 0 rgba(255,255,255,.12),inset 0 0 0 .5px rgba(255,255,255,.08),0 16px 40px rgba(0,0,0,.5)'
CHIP = 'height:24px;padding:0 10px;border:0;border-radius:999px;font-size:11.5px'
FIELD = 'box-sizing:border-box;width:100%;height:34px;display:flex;align-items:center;gap:8px;padding:0 12px;border:0;border-radius:11px;background:rgba(118,118,128,.2);color:#f2f2f5;font-size:12.5px;text-align:left'
PROD = '<span style="height:16px;padding:0 6px;border-radius:5px;background:rgba(255,26,60,.22);box-shadow:inset 0 0 0 1px rgba(255,26,60,.5);color:#fff;font-size:9.5px;font-weight:700;letter-spacing:.04em;display:inline-flex;align-items:center">PROD</span>'
DIFFLINE = '<sc-for list="{{ln.segs}}" as="s" hint-placeholder-count="3"><span style="color:{{s.c}};background:{{s.bg}};border-radius:3px">{{s.t}}</span></sc-for>'

TABS = '''<div style="height:44px;flex-shrink:0;display:flex;align-items:center;gap:4px;padding:0 10px;border-bottom:1px solid rgba(255,255,255,.06)">
<span style="height:30px;padding:0 12px;border-radius:999px;display:flex;align-items:center;font-size:12.5px;color:#9a9aa2">Console 1</span>
<span style="height:30px;padding:0 12px;border-radius:999px;background:{{cmpTabBg}};display:flex;align-items:center;gap:7px;font-size:12.5px;font-weight:{{cmpTabW}};color:{{cmpTabFg}}"><span style="color:#ff7088;font-size:13px">⇄</span>{{tabTitle}}<span style="font-weight:400;color:#8e8e96;font-size:12px">schema compare</span></span>
<sc-if value="{{hasConsoleTab}}" hint-placeholder-val="{{false}}"><span style="height:30px;padding:0 12px;border-radius:999px;background:{{conTabBg}};display:flex;align-items:center;gap:7px;font-size:12.5px;font-weight:{{conTabW}};color:{{conTabFg}}"><span style="width:7px;height:7px;border-radius:50%;background:#ff453a"></span>migration.sql<span style="font-weight:400;color:#8e8e96;font-size:12px">Payment Production</span></span></sc-if>
<div style="flex:1"></div>
<sc-if value="{{hasStateChips}}" hint-placeholder-val="{{true}}"><span style="font-size:11px;color:#8e8e96;margin-right:2px">{{stateLabel}}</span><sc-for list="{{stateChips}}" as="g" hint-placeholder-count="4"><button class="pill" onClick="{{g.go}}" style="''' + CHIP + ''';background:{{g.bg}};color:{{g.fg}}">{{g.label}}</button></sc-for></sc-if>
</div>
'''

# ------------------------------------------------------------------ scene 1: setup
SIDE = '''<div style="flex:1;min-width:0;border-radius:16px;padding:14px 16px;display:flex;flex-direction:column;gap:10px;background:rgba(255,255,255,.035);box-shadow:inset 0 0 0 1px {{SIDE.ring}};position:relative">
<div style="display:flex;align-items:center;gap:8px"><span style="font-size:10.5px;font-weight:700;letter-spacing:.08em;color:{{SIDE.tagFg}}">{{SIDE.tag}}</span><span style="font-size:12px;color:#8e8e96">{{SIDE.role}}</span></div>
<label style="display:flex;flex-direction:column;gap:5px;font-size:11.5px;color:#a6a6ae">Data source
<button onClick="{{SIDE.open}}" style="''' + FIELD + ''';box-shadow:{{SIDE.fieldRing}}"><span style="width:18px;height:18px;border-radius:5px;background:{{SIDE.ibg}};color:#fff;font-size:8px;font-weight:700;display:flex;align-items:center;justify-content:center">{{SIDE.ic}}</span><span style="font-weight:600">{{SIDE.name}}</span><sc-if value="{{SIDE.prod}}" hint-placeholder-val="{{false}}">''' + PROD + '''</sc-if><span style="flex:1;font-size:11.5px;color:#8e8e96">{{SIDE.engine}}</span><span style="color:#8e8e96;font-size:9px">▼</span></button></label>
<div style="display:flex;gap:8px">
<label style="flex:1;display:flex;flex-direction:column;gap:5px;font-size:11.5px;color:#a6a6ae">Database<span class="mono" style="''' + FIELD + ''';font-size:12px">{{SIDE.db}}<span style="flex:1"></span><span style="color:#8e8e96;font-size:9px">▼</span></span></label>
<label style="flex:1;display:flex;flex-direction:column;gap:5px;font-size:11.5px;color:#a6a6ae">{{SIDE.schemaWord}}<span class="mono" style="''' + FIELD + ''';font-size:12px">{{SIDE.schema}}<span style="flex:1"></span><span style="color:#8e8e96;font-size:9px">▼</span></span></label>
</div>
<sc-if value="{{SIDE.err}}" hint-placeholder-val="{{false}}"><div role="alert" style="font-size:12px;line-height:17px;color:#ff8f87">{{SIDE.errText}}</div></sc-if>
<sc-if value="{{SIDE.ddOpen}}" hint-placeholder-val="{{false}}">
<div role="listbox" style="position:absolute;left:16px;right:16px;top:86px;z-index:20;''' + MENU + '''">
<sc-for list="{{SIDE.opts}}" as="o" hint-placeholder-count="5"><button role="option" class="hov" onClick="{{o.pick}}" style="width:100%;display:flex;align-items:center;gap:9px;height:34px;padding:0 10px;border:0;border-radius:9px;background:{{o.bg}};color:#f2f2f5;text-align:left;font-size:12.5px;opacity:{{o.op}}"><span style="width:18px;height:18px;border-radius:5px;background:{{o.ibg}};color:#fff;font-size:8px;font-weight:700;display:flex;align-items:center;justify-content:center">{{o.ic}}</span><span style="flex:1"><span style="font-weight:600">{{o.name}}</span><span style="margin-left:8px;font-size:11.5px;color:#8e8e96">{{o.engine}}</span></span><span style="font-size:11px;color:{{o.noteFg}}">{{o.note}}</span></button></sc-for>
</div>
</sc-if>
</div>'''

SETUP = '''<sc-if value="{{isSetup}}" hint-placeholder-val="{{true}}">
<div style="flex:1;min-height:0;overflow:auto;padding:16px 22px;display:flex;flex-direction:column;gap:14px">
<div style="display:flex;align-items:stretch;gap:10px">
''' + SIDE.replace('SIDE.', 'src.') + '''
<div style="display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px"><button aria-label="Swap source and target" onClick="{{swap}}" class="pill" style="width:36px;height:36px;border:0;border-radius:50%;background:rgba(118,118,128,.26);color:#f2f2f5;font-size:15px">⇄</button><span style="font-size:10.5px;color:#6e6e76">swap</span></div>
''' + SIDE.replace('SIDE.', 'tgt.') + '''
</div>

<sc-if value="{{showOptions}}" hint-placeholder-val="{{true}}">
<div style="display:flex;gap:14px">
<div style="flex:1.3;padding:12px 14px;border-radius:14px;background:rgba(255,255,255,.035)">
<div style="font-size:12px;font-weight:600;margin-bottom:8px">Compare</div>
<div style="display:grid;grid-template-columns:1fr 1fr;gap:7px 12px">
<sc-for list="{{whatOpts}}" as="o" hint-placeholder-count="8"><button role="checkbox" aria-checked="{{o.on}}" onClick="{{o.go}}" title="{{o.tip}}" style="display:flex;align-items:center;gap:8px;border:0;background:transparent;padding:0;color:{{o.fg}};font-size:12.5px;text-align:left;opacity:{{o.op}}">''' + CHK('o.chk') + '''<span style="flex:1">{{o.label}}</span><span style="font-size:11px;color:#6e6e76">{{o.note}}</span></button></sc-for>
</div>
</div>
<div style="flex:1;padding:12px 14px;border-radius:14px;background:rgba(255,255,255,.035)">
<div style="font-size:12px;font-weight:600;margin-bottom:8px">Ignore</div>
<div style="display:flex;flex-direction:column;gap:7px">
<sc-for list="{{ignoreOpts}}" as="o" hint-placeholder-count="5"><button role="checkbox" aria-checked="{{o.on}}" onClick="{{o.go}}" style="display:flex;align-items:center;gap:8px;border:0;background:transparent;padding:0;color:#e8e8ec;font-size:12.5px;text-align:left">''' + CHK('o.chk') + '''{{o.label}}</button></sc-for>
</div>
</div>
</div>
<div style="font-size:11.5px;color:#8e8e96;line-height:17px">{{engineNote}}</div>
</sc-if>

<sc-if value="{{showProgress}}" hint-placeholder-val="{{false}}">
<div style="display:flex;gap:14px">
<sc-for list="{{progress}}" as="p" hint-placeholder-count="2"><div style="flex:1;padding:12px 14px;border-radius:14px;background:rgba(255,255,255,.035);display:flex;flex-direction:column;gap:7px">
<div style="display:flex;align-items:center;gap:8px;font-size:12.5px"><b style="font-weight:600">{{p.name}}</b><sc-if value="{{p.prod}}" hint-placeholder-val="{{false}}">''' + PROD + '''</sc-if><span style="flex:1"></span><span style="font-size:11.5px;color:#8e8e96">{{p.meta}}</span></div>
<sc-for list="{{p.steps}}" as="s" hint-placeholder-count="7"><div style="display:flex;align-items:center;gap:9px;font-size:12px"><span style="width:14px;text-align:center;color:{{s.c}}">{{s.g}}</span><span style="width:150px;color:{{s.fg}}">{{s.label}}</span><span style="flex:1;height:4px;border-radius:2px;background:rgba(255,255,255,.07);overflow:hidden"><span style="display:block;height:100%;width:{{s.w}};background:{{s.bar}}"></span></span><span style="width:110px;text-align:right;font-size:11.5px;color:{{s.mc}}">{{s.meta}}</span></div></sc-for>
</div></sc-for>
</div>
<sc-if value="{{hasError}}" hint-placeholder-val="{{false}}">
<div role="alert" style="display:flex;align-items:flex-start;gap:10px;padding:12px 14px;border-radius:14px;background:rgba(255,69,58,.1);box-shadow:inset 0 0 0 1px rgba(255,69,58,.3)">
<span style="width:22px;height:22px;border-radius:50%;background:rgba(255,69,58,.2);color:#ff8f87;display:flex;align-items:center;justify-content:center;font-weight:700;flex-shrink:0">!</span>
<div style="flex:1;font-size:12.5px;line-height:18px"><b style="font-weight:600">Couldn’t read functions from Payment Production</b><div class="mono" style="font-size:11.5px;color:#ffb3ad">ERROR: canceling statement due to statement timeout</div><div style="color:#c8c8d0">Everything else was read. Retry, or compare without functions — they will show as “not compared”.</div></div>
<button class="pill" onClick="{{retry}}" style="''' + BTN + '''">Retry</button><button class="pill" onClick="{{skipFns}}" style="''' + BTN + '''">Compare without functions</button>
</div>
</sc-if>
</sc-if>

<div style="flex:1"></div>
<sc-if value="{{showOptions}}" hint-placeholder-val="{{true}}"><div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap"><span style="font-size:11.5px;color:#8e8e96">Saved comparisons</span><sc-for list="{{recent}}" as="r" hint-placeholder-count="3"><button class="pill" onClick="{{r.go}}" style="height:28px;padding:0 12px;border:0;border-radius:999px;background:rgba(118,118,128,.2);color:#f2f2f5;font-size:12px;display:flex;align-items:center;gap:7px"><span style="color:#ff7088;font-size:10px">▶</span>{{r.name}}<span style="color:#8e8e96;font-size:11px">{{r.meta}}</span></button></sc-for></div></sc-if>
<div style="display:flex;align-items:center;gap:12px">
<button role="checkbox" aria-checked="{{saveProf}}" onClick="{{toggleSaveProf}}" style="display:flex;align-items:center;gap:8px;border:0;background:transparent;padding:0;color:#e8e8ec;font-size:12.5px">''' + CHK('saveProfChk') + '''Save as comparison profile</button>
<sc-if value="{{saveProfOn}}" hint-placeholder-val="{{false}}"><input aria-label="Profile name" value="Stage → Production · public" style="width:220px;height:30px;padding:0 12px;border:0;border-radius:10px;background:rgba(118,118,128,.2);color:#f2f2f5;font:inherit;font-size:12.5px;outline:none"></sc-if>
<div style="flex:1"></div>
<span style="font-size:11.5px;color:#8e8e96">{{runNote}}</span>
<sc-if value="{{running}}" hint-placeholder-val="{{false}}"><button class="pill" onClick="{{cancelRun}}" style="''' + BTN + ''';height:32px;padding:0 14px">Cancel</button><button class="pill" onClick="{{showResult}}" style="''' + BTN + ''';height:32px;padding:0 14px">Show result →</button></sc-if>
<sc-if value="{{notRunning}}" hint-placeholder-val="{{true}}"><button onClick="{{runCompare}}" style="''' + BTN_PRI + ''';height:32px;padding:0 18px;opacity:{{runOp}}">Compare</button></sc-if>
</div>
</div>
</sc-if>
'''

# ------------------------------------------------------------------ shared header for result scenes
PAIR = '''<div style="height:42px;flex-shrink:0;display:flex;align-items:center;gap:8px;padding:0 12px;border-bottom:1px solid rgba(255,255,255,.06);white-space:nowrap">
<span title="Source" style="width:8px;height:8px;border-radius:50%;background:#30d158"></span><span style="font-size:12.5px;font-weight:600">{{srcName}}</span>
<span style="color:#8e8e96">→</span>
<span title="Target" style="width:8px;height:8px;border-radius:50%;background:#ff453a"></span><span style="font-size:12.5px;font-weight:600">{{tgtName}}</span><sc-if value="{{tgtProd}}" hint-placeholder-val="{{true}}">''' + PROD + '''</sc-if><span class="mono" style="font-size:12px;color:#a6a6ae">payments.public</span>
<span style="font-size:11.5px;color:#8e8e96;margin-left:6px">{{pairMeta}}</span>
<div style="flex:1"></div>
<button class="pill" onClick="{{recompare}}" style="''' + BTN + '''">↻ Re-compare</button>
<sc-if value="{{showToScript}}" hint-placeholder-val="{{true}}"><button onClick="{{toScript}}" style="''' + BTN_PRI + '''">Migration script →</button></sc-if>
</div>
'''

# ------------------------------------------------------------------ scene 2: differences
DIFF = '''<sc-if value="{{isDiff}}" hint-placeholder-val="{{false}}">
''' + PAIR + '''
<div style="height:42px;flex-shrink:0;display:flex;align-items:center;gap:8px;padding:0 12px;border-bottom:1px solid rgba(255,255,255,.06)">
<sc-for list="{{filters}}" as="f" hint-placeholder-count="4"><button class="pill" onClick="{{f.go}}" style="height:26px;padding:0 10px;border:0;border-radius:999px;display:flex;align-items:center;gap:6px;font-size:12px;background:{{f.bg}};color:{{f.fg}}"><span style="font-weight:700;color:{{f.gc}}">{{f.glyph}}</span>{{f.label}}<span style="color:#8e8e96">{{f.n}}</span></button></sc-for>
<span style="width:1px;height:16px;background:rgba(255,255,255,.1)"></span>
<button role="switch" aria-checked="{{showEq}}" onClick="{{toggleEq}}" style="display:flex;align-items:center;gap:7px;border:0;background:transparent;padding:0;color:#c8c8d0;font-size:12px">''' + SW('eqSw') + '''Show equal ({{eqCount}})</button>
<div style="flex:1"></div>
<label style="width:170px;display:flex;align-items:center;gap:6px;height:28px;padding:0 10px;border-radius:999px;background:rgba(118,118,128,.2);color:#9a9aa2"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg><input aria-label="Filter objects" value="{{q}}" onInput="{{setQ}}" placeholder="Filter objects" style="border:0;background:transparent;outline:0;font:inherit;font-size:12px;width:100%;color:#f2f2f5"></label>
</div>
<sc-if value="{{identical}}" hint-placeholder-val="{{false}}">
<div style="flex:1;display:flex;align-items:center;justify-content:center"><div style="text-align:center;display:flex;flex-direction:column;gap:8px;align-items:center"><span style="width:44px;height:44px;border-radius:50%;background:rgba(48,209,88,.16);color:#6ee08f;display:flex;align-items:center;justify-content:center;font-size:20px">✓</span><div style="font-size:15px;font-weight:600">The schemas match</div><div style="font-size:12.5px;color:#a6a6ae;max-width:420px;line-height:19px">All 35 objects in payments.public are the same in Payment Stage and Payment Production (ignoring whitespace, comments, owners and grants).</div></div></div>
</sc-if>
<sc-if value="{{notIdentical}}" hint-placeholder-val="{{true}}">
<div style="flex:1;min-height:0;display:flex">
<div style="width:290px;flex-shrink:0;overflow:auto;padding:6px;border-right:1px solid rgba(255,255,255,.07)">
<sc-for list="{{treeRows}}" as="r" hint-placeholder-count="16">
<sc-if value="{{r.isGroup}}" hint-placeholder-val="{{false}}"><div style="display:flex;align-items:center;gap:6px;height:26px;padding:0 8px;margin-top:4px;font-size:10.5px;font-weight:600;letter-spacing:.05em;text-transform:uppercase;color:#9a9aa2"><span style="flex:1">{{r.label}}</span><span style="font-weight:500;letter-spacing:0;text-transform:none;color:#6e6e76">{{r.meta}}</span></div></sc-if>
<sc-if value="{{r.isObj}}" hint-placeholder-val="{{true}}"><button onClick="{{r.pick}}" class="tr" style="width:100%;display:flex;align-items:center;gap:7px;height:26px;padding:0 8px 0 {{r.pad}};border:0;border-radius:8px;background:{{r.bg}};box-shadow:{{r.ring}};color:#f2f2f5;text-align:left"><span style="width:14px;font-size:9px;color:#6e6e76">{{r.chev}}</span><span style="width:16px;height:16px;border-radius:5px;flex-shrink:0;display:flex;align-items:center;justify-content:center;font-size:11px;font-weight:700;color:{{r.gc}};background:{{r.gbg}}">{{r.glyph}}</span><span class="mono" style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:{{r.fs}};color:{{r.fg}}">{{r.label}}</span><span style="font-size:10.5px;color:#6e6e76;white-space:nowrap">{{r.meta}}</span></button></sc-if>
</sc-for>
<sc-if value="{{noMatch}}" hint-placeholder-val="{{false}}"><div style="padding:16px 10px;color:#8e8e96;font-size:12px;text-align:center">No differences match this filter.</div></sc-if>
</div>
<div style="flex:1;min-width:0;display:flex;flex-direction:column">
<div style="padding:10px 14px 8px;display:flex;flex-direction:column;gap:7px;border-bottom:1px solid rgba(255,255,255,.06)">
<div style="display:flex;align-items:center;gap:8px"><span style="font-size:11px;color:#8e8e96;text-transform:uppercase;letter-spacing:.05em;font-weight:600">{{selKind}}</span><span class="mono" style="font-size:13px;font-weight:600">{{selName}}</span><span style="height:20px;padding:0 8px;border-radius:999px;display:flex;align-items:center;font-size:11px;font-weight:600;color:{{selFg}};background:{{selBg}}">{{selStatus}}</span><div style="flex:1"></div><button class="pill" onClick="{{prevDiff}}" style="''' + BTN + ''';height:24px;font-size:11.5px">↑</button><button class="pill" onClick="{{nextDiff}}" style="''' + BTN + ''';height:24px;font-size:11.5px">Next difference ↓</button></div>
<sc-if value="{{hasChanges}}" hint-placeholder-val="{{true}}"><div style="display:flex;flex-wrap:wrap;gap:5px"><sc-for list="{{selChanges}}" as="c" hint-placeholder-count="4"><span class="mono" style="height:22px;padding:0 8px;border-radius:7px;display:flex;align-items:center;gap:6px;font-size:11px;background:{{c.bg}};color:#e8e8ec"><b style="color:{{c.gc}}">{{c.g}}</b>{{c.label}}<span style="color:#8e8e96">{{c.detail}}</span></span></sc-for></div></sc-if>
</div>
<sc-if value="{{selEqual}}" hint-placeholder-val="{{false}}"><div style="flex:1;display:flex;align-items:center;justify-content:center;color:#8e8e96;font-size:12.5px">Identical in both · nothing to change</div></sc-if>
<sc-if value="{{selHasDiff}}" hint-placeholder-val="{{true}}">
<div style="display:grid;grid-template-columns:1fr 1fr;height:28px;flex-shrink:0;align-items:center;font-size:11.5px;border-bottom:1px solid rgba(255,255,255,.06)"><span style="padding:0 12px;color:#8fd9a8;font-weight:600">{{srcName}} <span style="color:#8e8e96;font-weight:400">· source</span></span><span style="padding:0 12px;color:#ff9aab;font-weight:600;box-shadow:inset 1px 0 0 rgba(255,255,255,.07)">{{tgtName}} <span style="color:#8e8e96;font-weight:400">· target</span></span></div>
<div class="mono" style="flex:1;min-height:0;overflow:auto;font-size:11px;line-height:16px;padding:4px 0">
<sc-for list="{{diffRows}}" as="d" hint-placeholder-count="18"><div style="display:grid;grid-template-columns:28px 1fr 28px 1fr">
<span style="text-align:right;padding-right:6px;color:#4a4a52;background:{{d.lbg}}">{{d.ln}}</span><span style="padding:1px 8px 1px 4px;white-space:pre-wrap;word-break:break-word;background:{{d.lbg}};color:{{d.lfg}}"><sc-for list="{{d.l}}" as="s" hint-placeholder-count="2"><span style="background:{{s.bg}};border-radius:3px">{{s.t}}</span></sc-for></span>
<span style="text-align:right;padding-right:6px;color:#4a4a52;background:{{d.rbg}};box-shadow:inset 1px 0 0 rgba(255,255,255,.07)">{{d.rn}}</span><span style="padding:1px 8px 1px 4px;white-space:pre-wrap;word-break:break-word;background:{{d.rbg}};color:{{d.rfg}}"><sc-for list="{{d.r}}" as="s" hint-placeholder-count="2"><span style="background:{{s.bg}};border-radius:3px">{{s.t}}</span></sc-for></span>
</div></sc-for>
</div>
</sc-if>
</div>
</div>
</sc-if>
</sc-if>
'''

# ------------------------------------------------------------------ scene 3: migration script
MIGRATE = '''<sc-if value="{{isMigrate}}" hint-placeholder-val="{{false}}">
<div style="height:44px;flex-shrink:0;display:flex;align-items:center;gap:10px;padding:0 12px;border-bottom:1px solid rgba(255,255,255,.06);white-space:nowrap">
''' + SEGCTL('dirOpts', 'Direction') + '''
<div style="flex:1"></div>
<span style="font-size:11px;color:#8e8e96">Preview as</span>''' + SEGCTL('dialOpts', 'Dialect') + '''
</div>
<div style="flex:1;min-height:0;display:flex">
<div style="width:372px;flex-shrink:0;display:flex;flex-direction:column;border-right:1px solid rgba(255,255,255,.07)">
<div style="flex:1;min-height:0;overflow:auto;padding:6px 8px">
<sc-for list="{{chRows}}" as="c" hint-placeholder-count="16">
<sc-if value="{{c.isGroup}}" hint-placeholder-val="{{false}}"><div style="display:flex;align-items:center;gap:8px;height:26px;padding:0 6px;margin-top:4px;font-size:10.5px;font-weight:600;letter-spacing:.05em;text-transform:uppercase;color:{{c.fg}}"><span style="flex:1">{{c.label}}</span><span style="font-weight:500;letter-spacing:0;text-transform:none;color:#6e6e76">{{c.meta}}</span></div></sc-if>
<sc-if value="{{c.isItem}}" hint-placeholder-val="{{true}}"><div style="display:flex;align-items:flex-start;gap:9px;padding:5px 6px;border-radius:9px;background:{{c.bg}};opacity:{{c.op}}"><button role="checkbox" aria-checked="{{c.on}}" aria-label="Include" onClick="{{c.toggle}}" style="border:0;background:transparent;padding:0;margin-top:1px;display:flex">''' + CHK('c.chk') + '''</button><div style="flex:1;min-width:0"><div style="font-size:12.5px;line-height:17px;color:{{c.fg}}"><span style="font-weight:700;color:{{c.gc}};margin-right:5px">{{c.glyph}}</span>{{c.label}}</div><sc-if value="{{c.hasNote}}" hint-placeholder-val="{{false}}"><div style="font-size:11px;line-height:15px;color:{{c.nfg}};margin-top:1px">{{c.note}}</div></sc-if></div></div></sc-if>
</sc-for>
</div>
<div style="padding:8px 12px 10px;border-top:1px solid rgba(255,255,255,.06);display:flex;flex-direction:column;gap:7px">
<sc-for list="{{scriptOpts}}" as="o" hint-placeholder-count="3"><button role="checkbox" aria-checked="{{o.on}}" onClick="{{o.go}}" style="display:flex;align-items:flex-start;gap:8px;border:0;background:transparent;padding:0;color:{{o.fg}};font-size:12px;text-align:left;line-height:16px;opacity:{{o.op}}">''' + CHK('o.chk') + '''<span>{{o.label}}<span style="color:#8e8e96"> {{o.note}}</span></span></button></sc-for>
</div>
</div>
<div style="flex:1;min-width:0;display:flex;flex-direction:column">
<div style="height:40px;flex-shrink:0;display:flex;align-items:center;gap:8px;padding:0 12px;border-bottom:1px solid rgba(255,255,255,.06);white-space:nowrap">
<span style="font-weight:600">Script</span><span style="font-size:11.5px;color:#8e8e96">{{scriptMeta}}</span><sc-if value="{{hasRisk}}" hint-placeholder-val="{{false}}"><span style="height:20px;padding:0 8px;border-radius:999px;display:flex;align-items:center;font-size:11px;font-weight:600;color:#ff8f87;background:rgba(255,69,58,.15)">{{riskLabel}}</span></sc-if>
<div style="flex:1"></div>
<button class="pill" onClick="{{copyScript}}" style="''' + BTN + '''">{{copyLabel}}</button><button class="pill" onClick="{{saveScript}}" style="''' + BTN + '''">Save .sql…</button><button onClick="{{openConsole}}" style="''' + BTN_PRI + '''">Open in console</button>
</div>
<div class="mono" style="flex:1;min-height:0;overflow:auto;padding:6px 0;font-size:11.5px;line-height:17px">
<sc-for list="{{scriptLines}}" as="ln" hint-placeholder-count="20"><div style="display:flex;background:{{ln.bg}};box-shadow:{{ln.edge}}"><span style="width:36px;flex-shrink:0;text-align:right;padding-right:10px;color:#4a4a52">{{ln.n}}</span><span style="white-space:pre-wrap;word-break:break-word;padding-right:12px">''' + SEGS + '''</span></div></sc-for>
</div>
<div style="padding:8px 12px;border-top:1px solid rgba(255,255,255,.06);font-size:11.5px;line-height:16px;color:#a6a6ae">{{scriptFoot}}</div>
</div>
</div>

<sc-if value="{{consoleOpen}}" hint-placeholder-val="{{false}}">
<div style="position:absolute;inset:0;z-index:30;display:flex;flex-direction:column;background:#17161c">
<div style="height:24px;flex-shrink:0;display:flex;align-items:center;gap:8px;margin:8px 12px 4px;padding:0 12px;border-radius:8px;background:rgba(255,26,60,.18);box-shadow:inset 0 0 0 1px rgba(255,26,60,.4);font-size:10.5px;font-weight:700;letter-spacing:.08em;color:#ff9aab"><span style="width:6px;height:6px;border-radius:50%;background:#FF1A3C"></span>PRODUCTION · Payment Production<div style="flex:1"></div><span style="font-weight:500;letter-spacing:0;font-size:11px;opacity:.85">writes ask for confirmation · DROP / TRUNCATE ask for the name</span></div>
<div style="height:40px;flex-shrink:0;display:flex;align-items:center;gap:8px;padding:0 12px"><span style="font-size:12px;color:#a6a6ae">migration.sql · payments · not saved · nothing has run</span><div style="flex:1"></div><button class="pill" onClick="{{closeConsole}}" style="''' + BTN + '''">Back to compare</button><button onClick="{{runAll}}" style="''' + BTN_PRI + ''';box-shadow:0 4px 16px rgba(255,26,60,.35)">▶ Run script</button></div>
<div class="mono" style="flex:1;min-height:0;overflow:auto;padding:4px 0;font-size:12px;line-height:19px">
<sc-for list="{{scriptLines}}" as="ln" hint-placeholder-count="20"><div style="display:flex"><span style="width:44px;flex-shrink:0;text-align:right;padding-right:14px;color:#4a4a52">{{ln.n}}</span><span style="white-space:pre-wrap">''' + SEGS + '''</span></div></sc-for>
</div>
<sc-if value="{{confirmOpen}}" hint-placeholder-val="{{false}}">
<div style="position:absolute;inset:0;background:rgba(6,6,10,.55);display:flex;align-items:center;justify-content:center">
<div role="alertdialog" aria-label="Run on production" style="width:520px;padding:20px 22px;display:flex;flex-direction:column;gap:12px;''' + POP + ''';border-radius:20px;box-shadow:inset 0 0 0 1px rgba(255,26,60,.35),0 30px 90px rgba(0,0,0,.6)">
<div style="font-size:15px;font-weight:600">{{confTitle}}</div>
<div style="display:grid;grid-template-columns:auto 1fr;gap:5px 14px;font-size:12px">
<sc-for list="{{confRows}}" as="r" hint-placeholder-count="6"><span style="color:#8e8e96">{{r.k}}</span><span class="mono" style="color:{{r.c}};font-size:11.5px">{{r.v}}</span></sc-for>
</div>
<sc-if value="{{confWarnOn}}" hint-placeholder-val="{{true}}"><div style="padding:9px 12px;border-radius:10px;background:rgba(255,69,58,.12);color:#ffb3ad;font-size:12px;line-height:17px">{{confWarn}}</div></sc-if>
<sc-if value="{{needName}}" hint-placeholder-val="{{false}}"><label style="display:flex;flex-direction:column;gap:5px;font-size:12px;color:#a6a6ae">Type Payment Production to confirm<input aria-label="Type the data source name" value="{{typed}}" onInput="{{setTyped}}" placeholder="Payment Production" style="height:34px;padding:0 12px;border:0;border-radius:10px;background:rgba(118,118,128,.2);color:#f2f2f5;font:inherit;font-size:13px;outline:none;box-shadow:{{typedRing}}"></label></sc-if>
<div style="display:flex;gap:8px;justify-content:flex-end"><button class="pill" onClick="{{cancelConfirm}}" style="''' + BTN + ''';height:32px;padding:0 14px">Cancel</button><button onClick="{{doRun}}" style="height:32px;padding:0 16px;border:0;border-radius:999px;background:#ff453a;color:#fff;font-weight:600;font-size:12px;opacity:{{runOkOp}}">{{confOk}}</button></div>
</div>
</div>
</sc-if>
</div>
</sc-if>
</sc-if>
'''

# ------------------------------------------------------------------ scene 4: re-compare & profiles
AFTER = '''<sc-if value="{{isAfter}}" hint-placeholder-val="{{false}}">
''' + PAIR + '''
<div style="flex:1;min-height:0;display:flex">
<div style="flex:1;min-width:0;display:flex;flex-direction:column;padding:12px 14px;gap:10px;overflow:auto">
<div role="status" style="display:flex;align-items:center;gap:10px;padding:10px 14px;border-radius:14px;background:{{abBg}};box-shadow:inset 0 0 0 1px {{abRing}}">
<span style="width:9px;height:9px;border-radius:50%;flex-shrink:0;background:{{abDot}}"></span>
<div style="flex:1;font-size:12.5px;line-height:18px"><b style="font-weight:600">{{abTitle}}</b><div style="color:#c8c8d0">{{abText}}</div></div>
<sc-if value="{{abBtn}}" hint-placeholder-val="{{true}}"><button onClick="{{recompare}}" style="''' + BTN_PRI + '''">Re-compare now</button></sc-if>
</div>
<sc-if value="{{hasErrBox}}" hint-placeholder-val="{{false}}"><div class="mono" style="padding:10px 12px;border-radius:12px;background:rgba(0,0,0,.3);font-size:11.5px;line-height:17px;color:#ffb3ad;white-space:pre-wrap">{{errBox}}</div></sc-if>
<div style="display:flex;flex-direction:column;gap:2px;opacity:{{listOp}}">
<sc-for list="{{afterRows}}" as="r" hint-placeholder-count="12">
<sc-if value="{{r.isGroup}}" hint-placeholder-val="{{false}}"><div style="display:flex;align-items:center;gap:8px;height:28px;padding:0 6px;margin-top:6px;font-size:10.5px;font-weight:600;letter-spacing:.05em;text-transform:uppercase;color:{{r.fg}}"><span style="flex:1">{{r.label}}</span><span style="font-weight:500;letter-spacing:0;text-transform:none;color:#6e6e76">{{r.meta}}</span></div></sc-if>
<sc-if value="{{r.isItem}}" hint-placeholder-val="{{true}}"><div style="display:flex;align-items:center;gap:9px;height:30px;padding:0 8px;border-radius:9px;background:rgba(255,255,255,.03)"><span style="width:16px;height:16px;border-radius:5px;display:flex;align-items:center;justify-content:center;font-size:11px;font-weight:700;color:{{r.gc}};background:{{r.gbg}}">{{r.glyph}}</span><span class="mono" style="font-size:12px;color:{{r.fg}};text-decoration:{{r.strike}}">{{r.label}}</span><span style="flex:1;font-size:11.5px;color:#8e8e96;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">{{r.note}}</span><span style="font-size:11px;color:{{r.tagFg}}">{{r.tag}}</span></div></sc-if>
</sc-for>
</div>
</div>
<aside aria-label="Saved comparisons" style="width:330px;flex-shrink:0;display:flex;flex-direction:column;gap:10px;padding:12px 14px;border-left:1px solid rgba(255,255,255,.07);background:rgba(24,23,30,.5)">
<div style="display:flex;align-items:center"><span style="font-weight:600">Saved comparisons</span><div style="flex:1"></div><span style="font-size:11px;color:#8e8e96">this computer</span></div>
<sc-for list="{{profiles}}" as="p" hint-placeholder-count="4"><div style="padding:9px 10px;border-radius:12px;background:{{p.bg}};box-shadow:{{p.ring}};display:flex;flex-direction:column;gap:4px">
<div style="display:flex;align-items:center;gap:8px"><span style="flex:1;font-size:12.5px;font-weight:600">{{p.name}}</span><button class="pill" onClick="{{p.run}}" style="height:24px;padding:0 10px;border:0;border-radius:999px;background:rgba(118,118,128,.26);color:#f2f2f5;font-size:11.5px">▶ Run</button></div>
<div style="font-size:11.5px;color:#a6a6ae">{{p.pair}}</div>
<div style="font-size:11px;color:{{p.lastFg}}">{{p.last}}</div>
</div></sc-for>
<sc-if value="{{saveForm}}" hint-placeholder-val="{{true}}">
<div style="padding:10px;border-radius:12px;background:rgba(255,255,255,.04);display:flex;flex-direction:column;gap:8px">
<div style="font-size:12px;font-weight:600">Save this comparison</div>
<input aria-label="Profile name" value="{{profName}}" onInput="{{setProfName}}" style="height:30px;padding:0 10px;border:0;border-radius:9px;background:rgba(118,118,128,.2);color:#f2f2f5;font:inherit;font-size:12.5px;outline:none">
<sc-for list="{{profOpts}}" as="o" hint-placeholder-count="2"><button role="checkbox" aria-checked="{{o.on}}" onClick="{{o.go}}" style="display:flex;align-items:center;gap:8px;border:0;background:transparent;padding:0;color:#e8e8ec;font-size:12px">''' + CHK('o.chk') + '''{{o.label}}</button></sc-for>
<div style="display:flex;justify-content:flex-end"><button onClick="{{saveProfile}}" style="''' + BTN_PRI + '''">Save profile</button></div>
</div>
</sc-if>
<div style="font-size:11px;color:#8e8e96;line-height:16px">Profiles keep the two data sources, database, schema and options — never passwords. They show up in ⌘K as “Compare: …”.</div>
</aside>
</div>
</sc-if>
'''

MAIN = (section_open('AA · Schema compare', 4) + TABS
        + '<div style="flex:1;min-height:0;display:flex;flex-direction:column;position:relative">'
        + SETUP + DIFF + MIGRATE + AFTER + '</div>' + SECTION_CLOSE)

JS = r'''class Component extends DCLogic {
  constructor(p) {
    super(p);
    this.state = { scene: 'setup', src: 'stage', tgt: 'prod', dd: null, phase: 'ready', what: { tables: true, columns: true, indexes: true, constraints: true, views: true, routines: true, sequences: true, triggers: true }, ign: { ws: true, owner: true, coll: false, order: true, names: false }, saveProf: false, filter: 'all', showEq: false, q: '', sel: 'refunds', open: { refunds: true }, result: 'diff', dir: 'fwd', dial: 'postgres', checked: null, online: false, tx: true, pre: true, copied: false, console: false, confirm: false, typed: '', after: 'stale', profName: 'Stage → Production · public', profCmdK: true, profOpts: true, saved: false };
  }
''' + JS_HELPERS + JS_KIT + r'''
  sources() {
    return {
      prod: { name: 'Payment Production', ic: 'PG', ibg: '#8e44c4', engine: 'PostgreSQL 16.4', eng: 'pg', prod: true },
      stage: { name: 'Payment Stage', ic: 'PG', ibg: '#8e44c4', engine: 'PostgreSQL 16.2', eng: 'pg', prod: false },
      beta: { name: 'beta', ic: 'PG', ibg: '#8e44c4', engine: 'PostgreSQL 16.1', eng: 'pg', prod: false },
      checkout: { name: 'Checkout MySQL', ic: 'MY', ibg: '#c4701f', engine: 'MySQL 8.0', eng: 'my', prod: false },
      sandbox: { name: 'Local sandbox', ic: 'SQ', ibg: '#2a9d4a', engine: 'SQLite 3.45', eng: 'sq', prod: false }
    };
  }
  // ---------------------------------------------------------------- compared objects (canonical PostgreSQL DDL)
  objects() {
    if (this._o) return this._o;
    const tbl = (name, body, idx) => ['CREATE TABLE public.' + name + ' ('].concat(body.map((l, i) => '    ' + l), [');'], idx || []);
    const fk = (name, col, ref, act) => ['CONSTRAINT ' + name, '    FOREIGN KEY (' + col + ') REFERENCES ' + ref + (act ? '' : ','), ...(act ? ['    ON DELETE ' + act + ','] : [])];
    const last = (arr) => { const a = arr.slice(); a[a.length - 1] = a[a.length - 1].replace(/,$/, ''); return a; };
    const ix = (name, t, c) => ['CREATE INDEX ' + name, '    ON public.' + t + ' USING btree (' + c + ');'];
    const refunds = (v) => tbl('refunds', last([
      'id bigint GENERATED BY DEFAULT AS IDENTITY,', 'payment_id bigint NOT NULL,', 'parent_refund_id bigint,',
      'amount numeric(' + (v ? '14' : '12') + ',2) NOT NULL,', 'reason text,', ...(v ? ["reason_code text NOT NULL DEFAULT 'other'::text,"] : []),
      'created_at timestamp with time zone NOT NULL DEFAULT now(),', 'CONSTRAINT refunds_pkey PRIMARY KEY (id),',
      ...fk('refunds_payment_id_fkey', 'payment_id', 'payments(id)', v ? 'RESTRICT' : ''),
      ...fk('refunds_parent_refund_id_fkey', 'parent_refund_id', 'refunds(id)', '')]),
      ix('refunds_payment_id_idx', 'refunds', 'payment_id').concat(v ? ix('refunds_created_at_idx', 'refunds', 'created_at') : []));
    const checkout = (v) => tbl('checkout_sessions', last([
      'id uuid NOT NULL DEFAULT gen_random_uuid(),', 'merchant_id bigint NOT NULL,', 'customer_id bigint,', 'amount numeric(12,2) NOT NULL,', 'currency character(3) NOT NULL,',
      v ? "status character varying(20) NOT NULL DEFAULT 'open'::character varying," : "status text NOT NULL DEFAULT 'open'::text,",
      'expires_at timestamp with time zone NOT NULL,', 'CONSTRAINT checkout_sessions_pkey PRIMARY KEY (id),',
      ...fk('checkout_sessions_merchant_id_fkey', 'merchant_id', 'merchants(id)', ''),
      ...fk('checkout_sessions_customer_id_fkey', 'customer_id', 'customers(id)', 'SET NULL')]),
      ix('checkout_sessions_merchant_id_idx', 'checkout_sessions', 'merchant_id'));
    const customers = (v) => tbl('customers', last([
      'id bigint GENERATED BY DEFAULT AS IDENTITY,', 'merchant_id bigint NOT NULL,', v ? 'email citext NOT NULL,' : 'email citext,', 'name text,',
      'created_at timestamp with time zone NOT NULL DEFAULT now(),', 'CONSTRAINT customers_pkey PRIMARY KEY (id),', 'CONSTRAINT customers_email_key UNIQUE (email),',
      ...fk('customers_merchant_id_fkey', 'merchant_id', 'merchants(id)', 'RESTRICT')]));
    const payouts = (v) => tbl('payouts', last([
      'id bigint GENERATED BY DEFAULT AS IDENTITY,', 'merchant_id bigint NOT NULL,', 'amount numeric(14,2) NOT NULL,', 'arrival_date date NOT NULL,', 'status text NOT NULL,', ...(v ? [] : ['legacy_ref text,']),
      'CONSTRAINT payouts_pkey PRIMARY KEY (id),', ...fk('payouts_merchant_id_fkey', 'merchant_id', 'merchants(id)', 'RESTRICT')]));
    const links = tbl('payment_links', last(['id bigint GENERATED BY DEFAULT AS IDENTITY,', 'merchant_id bigint NOT NULL,', 'slug text NOT NULL,', 'amount numeric(12,2),', 'currency character(3) NOT NULL,', 'expires_at timestamp with time zone,', 'CONSTRAINT payment_links_pkey PRIMARY KEY (id),', 'CONSTRAINT payment_links_slug_key UNIQUE (slug),', ...fk('payment_links_merchant_id_fkey', 'merchant_id', 'merchants(id)', '')]));
    const events = tbl('payment_events', last(['payment_id bigint NOT NULL,', 'seq integer NOT NULL,', 'kind text NOT NULL,', 'payload jsonb NOT NULL,', 'at timestamp with time zone NOT NULL DEFAULT now(),', 'CONSTRAINT payment_events_pkey PRIMARY KEY (payment_id, seq),', ...fk('payment_events_payment_id_fkey', 'payment_id', 'payments(id)', 'CASCADE')]));
    const settle = (v) => ['CREATE OR REPLACE VIEW public.v_daily_settlement AS', ' SELECT p.merchant_id,', "    date_trunc('day', p.captured_at) AS day,", v ? '    sum(p.amount) AS gross,' : '    sum(p.amount) AS gross', ...(v ? ['    sum(refund_total(p.id)) AS refunded'] : []), '   FROM payments p', v ? "  WHERE p.status = 'captured'::payment_status" : '  WHERE p.captured_at IS NOT NULL', "  GROUP BY p.merchant_id, (date_trunc('day', p.captured_at));"];
    const legacy = ['CREATE OR REPLACE VIEW public.v_legacy_payouts AS', ' SELECT po.id,', '    po.legacy_ref,', '    po.amount', '   FROM payouts po', '  WHERE po.legacy_ref IS NOT NULL;'];
    const rtotal = (v) => ['CREATE OR REPLACE FUNCTION public.refund_total(p_payment_id bigint)', ' RETURNS numeric', ' LANGUAGE sql', ' STABLE', 'AS $function$', '  SELECT COALESCE(sum(amount), 0)', '  FROM refunds', '  WHERE payment_id = p_payment_id', ...(v ? ['    AND parent_refund_id IS NULL'] : []), '$function$'];
    const check = ['CREATE OR REPLACE FUNCTION public.check_refund_amount()', ' RETURNS trigger', ' LANGUAGE plpgsql', 'AS $function$', 'BEGIN', '  IF NEW.amount > (SELECT amount FROM payments', '                   WHERE id = NEW.payment_id)', '       - refund_total(NEW.payment_id) THEN', "    RAISE EXCEPTION 'refund exceeds payment';", '  END IF;', '  RETURN NEW;', 'END', '$function$'];
    const seq = ['CREATE SEQUENCE public.payout_number_seq', '    AS bigint', '    START WITH 100000', '    INCREMENT BY 1', '    NO MINVALUE', '    NO MAXVALUE', '    CACHE 1;'];
    const trg = ['CREATE TRIGGER refunds_check_amount', '    BEFORE INSERT ON public.refunds', '    FOR EACH ROW', '    EXECUTE FUNCTION check_refund_amount();'];
    const O = [
      { id: 'refunds', kind: 'table', status: 'diff', src: refunds(true), tgt: refunds(false), ch: [['+', 'column reason_code', "text NOT NULL DEFAULT 'other'"], ['≠', 'column amount', 'numeric(12,2) → numeric(14,2)'], ['+', 'index refunds_created_at_idx', ''], ['≠', 'refunds_payment_id_fkey', 'ON DELETE NO ACTION → RESTRICT']] },
      { id: 'checkout_sessions', kind: 'table', status: 'diff', src: checkout(true), tgt: checkout(false), ch: [['≠', 'column status', 'text → varchar(20)']] },
      { id: 'customers', kind: 'table', status: 'diff', src: customers(true), tgt: customers(false), ch: [['≠', 'column email', 'NULL → NOT NULL']] },
      { id: 'payouts', kind: 'table', status: 'diff', src: payouts(true), tgt: payouts(false), ch: [['−', 'column legacy_ref', 'only in target']] },
      { id: 'payment_links', kind: 'table', status: 'src', src: links, tgt: [], ch: [] },
      { id: 'payment_events', kind: 'table', status: 'tgt', src: [], tgt: events, ch: [] },
      { id: 'v_daily_settlement', kind: 'view', status: 'diff', src: settle(true), tgt: settle(false), ch: [['+', 'column refunded', ''], ['≠', 'WHERE', '']] },
      { id: 'v_legacy_payouts', kind: 'view', status: 'tgt', src: [], tgt: legacy, ch: [] },
      { id: 'refund_total(bigint)', kind: 'function', status: 'diff', src: rtotal(true), tgt: rtotal(false), ch: [['≠', 'body', '1 line added']] },
      { id: 'check_refund_amount()', kind: 'function', status: 'src', src: check, tgt: [], ch: [] },
      { id: 'payout_number_seq', kind: 'sequence', status: 'src', src: seq, tgt: [], ch: [] },
      { id: 'refunds_check_amount', kind: 'trigger', status: 'src', src: trg, tgt: [], ch: [], on: 'refunds' }
    ];
    const EQ = { table: ['disputes', 'merchants', 'payment_methods', 'payments'], view: ['v_open_disputes', 'v_refund_rate'], function: ['capture_payment(bigint)', 'merchant_balance(bigint)', 'next_invoice_number()', 'payment_status_label(payment_status)', 'refundable_amount(bigint)', 'set_created_at()', 'settle_day(date)', 'void_payment(bigint)'], sequence: ['invoice_number_seq', 'ledger_batch_seq', 'merchant_code_seq', 'payout_batch_seq', 'statement_seq'], trigger: ['disputes_set_created_at', 'merchants_audit', 'payouts_set_created_at', 'refunds_set_created_at'] };
    this._o = { O, EQ };
    return this._o;
  }
  // flip source/target for the reverse direction / swapped pair
  status(o) { if (!this.state.swapped) return o.status; return o.status === 'src' ? 'tgt' : (o.status === 'tgt' ? 'src' : o.status); }
  lineDiff(a, b) {
    // LCS on lines; returns rows {l, r, kind}
    const n = a.length, m = b.length, dp = [];
    for (let i = 0; i <= n; i++) { dp.push(new Array(m + 1).fill(0)); }
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    const ops = []; let i = 0, j = 0;
    while (i < n || j < m) {
      if (i < n && j < m && a[i] === b[j]) { ops.push(['=', i, j]); i++; j++; }
      else if (j < m && (i >= n || dp[i][j + 1] >= dp[i + 1][j])) { ops.push(['+r', -1, j]); j++; }
      else { ops.push(['+l', i, -1]); i++; }
    }
    // pair adjacent left-only / right-only runs into "changed" rows
    const rows = []; let k = 0;
    while (k < ops.length) {
      if (ops[k][0] === '=') { rows.push({ l: ops[k][1], r: ops[k][2], kind: '=' }); k++; continue; }
      const L = [], R = [];
      while (k < ops.length && ops[k][0] !== '=') { if (ops[k][0] === '+l') L.push(ops[k][1]); else R.push(ops[k][2]); k++; }
      const c = Math.max(L.length, R.length);
      for (let x = 0; x < c; x++) rows.push({ l: x < L.length ? L[x] : -1, r: x < R.length ? R[x] : -1, kind: (x < L.length && x < R.length) ? '~' : (x < L.length ? 'l' : 'r') });
    }
    return rows;
  }
  inline(a, b) {
    let p = 0; while (p < a.length && p < b.length && a[p] === b[p]) p++;
    let s = 0; while (s < a.length - p && s < b.length - p && a[a.length - 1 - s] === b[b.length - 1 - s]) s++;
    const cut = (t) => [{ t: t.slice(0, p), bg: 'transparent' }, { t: t.slice(p, t.length - s), bg: 'rgba(255,214,10,.28)' }, { t: t.slice(t.length - s), bg: 'transparent' }].filter(x => x.t.length);
    return [cut(a), cut(b)];
  }
  // ---------------------------------------------------------------- migration changes
  changes() {
    const fwd = this.state.dir === 'fwd';
    if (fwd) return [
      { id: 'seq', obj: 'payout_number_seq', g: '+', label: 'Create sequence payout_number_seq', risk: 0, na: { my: 'MySQL has no sequences (MariaDB 10.3+ does)', sq: 'SQLite has no sequences' } },
      { id: 'fn', obj: 'refund_total(bigint)', g: '≠', label: 'Replace function refund_total(bigint)', risk: 0, na: { sq: 'SQLite has no stored functions' } },
      { id: 'fn2', obj: 'check_refund_amount()', g: '+', label: 'Create function check_refund_amount()', risk: 0, na: { my: 'MySQL triggers carry their own body', ms: 'SQL Server triggers carry their own body', sq: 'SQLite triggers carry their own body' } },
      { id: 'links', obj: 'payment_links', g: '+', label: 'Create table payment_links', risk: 0 },
      { id: 'rc', obj: 'refunds', g: '+', label: 'Add column refunds.reason_code', risk: 0, note: "NOT NULL with a default — existing rows get 'other'." },
      { id: 'amt', obj: 'refunds', g: '≠', label: 'Widen refunds.amount to numeric(14,2)', risk: 0 },
      { id: 'fk', obj: 'refunds', g: '≠', label: 'refunds_payment_id_fkey: ON DELETE RESTRICT', risk: 0, note: 'Dropped and re-added; existing rows re-checked.', na: { ms: 'SQL Server has no RESTRICT; NO ACTION behaves the same' } },
      { id: 'idx', obj: 'refunds', g: '+', label: 'Create index refunds_created_at_idx', risk: 0, note: 'Blocks writes to refunds while building, unless online.' },
      { id: 'view', obj: 'v_daily_settlement', g: '≠', label: 'Replace view v_daily_settlement', risk: 0 },
      { id: 'trg', obj: 'refunds_check_amount', g: '+', label: 'Create trigger refunds_check_amount', risk: 0, dep: 'fn2', note: 'Ticked together with check_refund_amount().' },
      { id: 'status', obj: 'checkout_sessions', g: '≠', label: 'Narrow checkout_sessions.status to varchar(20)', risk: 2, note: 'Fails if a status is longer than 20 characters (pre-check below). Locks the table while every row is checked.' },
      { id: 'email', obj: 'customers', g: '≠', label: 'Set customers.email NOT NULL', risk: 2, note: 'Fails if any email is NULL (pre-check below). Scans customers under an exclusive lock.' },
      { id: 'dropview', obj: 'v_legacy_payouts', g: '−', label: 'Drop view v_legacy_payouts', risk: 1, note: 'Only in Payment Production. Queries that use it will fail.' },
      { id: 'dropcol', obj: 'payouts', g: '−', label: 'Drop column payouts.legacy_ref', risk: 2, dep: 'dropview', note: 'Deletes the column and its data (≈ 38,400 non-null values). v_legacy_payouts uses it, so the view is dropped too.' },
      { id: 'droptbl', obj: 'payment_events', g: '−', label: 'Drop table payment_events', risk: 2, note: 'Deletes the table and ≈ 1.2 M rows. Nothing references it.' }
    ];
    return [
      { id: 'r_trg', obj: 'refunds_check_amount', g: '−', label: 'Drop trigger refunds_check_amount', risk: 1, note: 'Refunds larger than the payment are no longer stopped.' },
      { id: 'r_fn2', obj: 'check_refund_amount()', g: '−', label: 'Drop function check_refund_amount()', risk: 1, dep: 'r_trg', na: { my: 'MySQL triggers carry their own body', ms: 'SQL Server triggers carry their own body', sq: 'SQLite triggers carry their own body' } },
      { id: 'r_view', obj: 'v_daily_settlement', g: '≠', label: 'Rebuild view v_daily_settlement', risk: 1, note: 'CREATE OR REPLACE can’t remove a column: dropped and created again.' },
      { id: 'r_fn', obj: 'refund_total(bigint)', g: '≠', label: 'Replace function refund_total(bigint)', risk: 0, na: { sq: 'SQLite has no stored functions' } },
      { id: 'r_fk', obj: 'refunds', g: '≠', label: 'refunds_payment_id_fkey: ON DELETE NO ACTION', risk: 0, na: { ms: 'SQL Server has no RESTRICT; NO ACTION behaves the same' } },
      { id: 'r_status', obj: 'checkout_sessions', g: '≠', label: 'Widen checkout_sessions.status to text', risk: 0 },
      { id: 'r_email', obj: 'customers', g: '≠', label: 'Allow NULL in customers.email', risk: 0 },
      { id: 'r_col', obj: 'payouts', g: '+', label: 'Add column payouts.legacy_ref', risk: 0 },
      { id: 'r_vleg', obj: 'v_legacy_payouts', g: '+', label: 'Create view v_legacy_payouts', risk: 0, dep: 'r_col' },
      { id: 'r_tbl', obj: 'payment_events', g: '+', label: 'Create table payment_events', risk: 0 },
      { id: 'r_idx', obj: 'refunds', g: '−', label: 'Drop index refunds_created_at_idx', risk: 1, note: 'Queries filtering refunds by created_at get slower.' },
      { id: 'r_amt', obj: 'refunds', g: '≠', label: 'Narrow refunds.amount to numeric(12,2)', risk: 2, note: 'Fails if an amount has more than 10 digits before the point (pre-check below).' },
      { id: 'r_rc', obj: 'refunds', g: '−', label: 'Drop column refunds.reason_code', risk: 2, note: 'Deletes the column and its data (≈ 9,800 rows in Payment Stage).' },
      { id: 'r_tlinks', obj: 'payment_links', g: '−', label: 'Drop table payment_links', risk: 2, note: 'Deletes the table and ≈ 2,140 rows in Payment Stage.' },
      { id: 'r_seq', obj: 'payout_number_seq', g: '−', label: 'Drop sequence payout_number_seq', risk: 1, na: { my: 'MySQL has no sequences (MariaDB 10.3+ does)', sq: 'SQLite has no sequences' } }
    ];
  }
  checkedSet() {
    const st = this.state;
    if (st.checked && st.checked._dir === st.dir) return st.checked;
    const c = { _dir: st.dir }; this.changes().forEach(x => { c[x.id] = x.risk === 0; });
    return c;
  }
  // ---------------------------------------------------------------- SQL per dialect
  sqlFor(ch, d) {
    const st = this.state;
    const Q = { postgres: (n) => 'public.' + n, mysql: (n) => '`' + n + '`', mssql: (n) => '[dbo].[' + n + ']', sqlite: (n) => n }[d];
    const C = { postgres: (n) => n, mysql: (n) => '`' + n + '`', mssql: (n) => '[' + n + ']', sqlite: (n) => n }[d];
    const T = (lt) => {
      const m = { postgres: { text: 'text', ts: 'timestamptz', json: 'jsonb', citext: 'citext' }, mysql: { text: 'varchar(255)', ts: 'datetime(6)', json: 'json', citext: 'varchar(255)' }, mssql: { text: 'nvarchar(255)', ts: 'datetimeoffset', json: 'nvarchar(max)', citext: 'nvarchar(255)' }, sqlite: { text: 'TEXT', ts: 'TEXT', json: 'TEXT', citext: 'TEXT COLLATE NOCASE' } }[d];
      if (m[lt]) return m[lt];
      if (/^numeric/.test(lt)) return d === 'postgres' || d === 'sqlite' ? lt : lt.replace('numeric', 'decimal');
      if (/^varchar/.test(lt)) return d === 'mssql' ? 'n' + lt : lt;
      if (/^char/.test(lt)) return d === 'mssql' ? 'n' + lt : lt;
      if (lt === 'bigint') return d === 'sqlite' ? 'INTEGER' : 'bigint';
      if (lt === 'int') return d === 'sqlite' ? 'INTEGER' : (d === 'postgres' ? 'integer' : 'int');
      return lt;
    };
    const NOW = { postgres: 'now()', mysql: 'CURRENT_TIMESTAMP(6)', mssql: 'SYSDATETIMEOFFSET()', sqlite: 'CURRENT_TIMESTAMP' }[d];
    const STR = (s) => (d === 'mssql' ? 'N' : '') + "'" + s + "'";
    const A = 'ALTER TABLE ';
    const GO = d === 'mssql' ? ['GO'] : [];
    const ID = { postgres: 'bigint GENERATED BY DEFAULT AS IDENTITY', mysql: 'bigint NOT NULL AUTO_INCREMENT', mssql: 'bigint IDENTITY(1,1) NOT NULL', sqlite: 'INTEGER PRIMARY KEY' }[d];
    const createTable = (name, cols, pk, extra) => {
      const body = cols.map(c => '    ' + C(c[0]) + ' ' + (c[1] === 'id' ? ID : T(c[1]) + (c[2] ? ' NOT NULL' : '') + (c[3] ? ' DEFAULT ' + (c[3] === 'now' ? NOW : c[3]) : '')));
      if (pk && !(d === 'sqlite' && cols[0][1] === 'id')) body.push('    CONSTRAINT ' + C(name + '_pkey') + ' PRIMARY KEY (' + pk.map(C).join(', ') + ')');
      (extra || []).forEach(e => body.push('    ' + e));
      return ['CREATE TABLE ' + Q(name) + ' (', body.join(',\n'), ');'].join('\n');
    };
    const fkDef = (name, col, ref, act) => 'CONSTRAINT ' + C(name) + ' FOREIGN KEY (' + C(col) + ') REFERENCES ' + Q(ref) + ' (' + C('id') + ')' + (act ? ' ON DELETE ' + act : '');
    const rebuild = (t, why) => ['-- SQLite can’t ' + why + ' in place: the table is rebuilt', '-- (copy → drop → rename), as Table designer › Apply does.', 'PRAGMA foreign_keys = OFF;', 'CREATE TABLE ' + t + '_new ( … desired definition … );', 'INSERT INTO ' + t + '_new SELECT * FROM ' + t + ';', 'DROP TABLE ' + t + ';', 'ALTER TABLE ' + t + '_new RENAME TO ' + t + ';', 'PRAGMA foreign_keys = ON;'].join('\n');
    const settleBody = (v) => {
      const day = { postgres: "date_trunc('day', p.captured_at)", mysql: 'DATE(p.captured_at)', mssql: 'CAST(p.captured_at AS date)', sqlite: 'date(p.captured_at)' }[d];
      const rt = d === 'sqlite' ? '(SELECT COALESCE(sum(r.amount), 0) FROM refunds r\n                WHERE r.payment_id = p.id AND r.parent_refund_id IS NULL)' : (d === 'mssql' ? '[dbo].[refund_total](p.id)' : 'refund_total(p.id)');
      const cap = d === 'postgres' ? "'captured'::payment_status" : "'captured'";
      return ['SELECT p.merchant_id,', '       ' + day + ' AS day,', '       sum(p.amount) AS gross' + (v ? ',' : ''), ...(v ? ['       sum(' + rt + ') AS refunded'] : []), '  FROM ' + Q('payments') + ' p', ' WHERE ' + (v ? 'p.status = ' + cap : 'p.captured_at IS NOT NULL'), ' GROUP BY p.merchant_id, ' + day].join('\n');
    };
    const viewStmt = (name, body, replace) => {
      if (d === 'mssql') return ['GO', 'CREATE OR ALTER VIEW ' + Q(name) + ' AS', body + ';', 'GO'].join('\n');
      if (d === 'sqlite') return ['DROP VIEW IF EXISTS ' + name + ';', 'CREATE VIEW ' + name + ' AS', body + ';'].join('\n');
      return [(replace ? 'CREATE OR REPLACE VIEW ' : 'CREATE VIEW ') + Q(name) + ' AS', body + ';'].join('\n');
    };
    const rtFn = (v) => {
      const and = v ? '\n     AND parent_refund_id IS NULL' : '';
      if (d === 'postgres') return 'CREATE OR REPLACE FUNCTION public.refund_total(p_payment_id bigint)\n RETURNS numeric LANGUAGE sql STABLE\nAS $function$\n  SELECT COALESCE(sum(amount), 0) FROM refunds\n   WHERE payment_id = p_payment_id' + and + '\n$function$;';
      if (d === 'mysql') return 'DROP FUNCTION IF EXISTS `refund_total`;\nDELIMITER $$\nCREATE FUNCTION `refund_total`(p_payment_id bigint) RETURNS decimal(14,2)\nREADS SQL DATA\nRETURN (SELECT COALESCE(SUM(amount), 0) FROM `refunds`\n   WHERE payment_id = p_payment_id' + and + ')$$\nDELIMITER ;';
      return 'GO\nCREATE OR ALTER FUNCTION [dbo].[refund_total](@p_payment_id bigint)\nRETURNS decimal(14,2) AS\nBEGIN\n  RETURN (SELECT COALESCE(SUM(amount), 0) FROM [dbo].[refunds]\n   WHERE payment_id = @p_payment_id' + and.replace('parent', 'parent') + ');\nEND;\nGO';
    };
    const trgStmt = () => {
      if (d === 'postgres') return 'CREATE TRIGGER refunds_check_amount\n    BEFORE INSERT ON public.refunds\n    FOR EACH ROW EXECUTE FUNCTION check_refund_amount();';
      if (d === 'mysql') return "DELIMITER $$\nCREATE TRIGGER `refunds_check_amount` BEFORE INSERT ON `refunds`\nFOR EACH ROW\nBEGIN\n  IF NEW.amount > (SELECT amount FROM `payments` WHERE id = NEW.payment_id)\n       - refund_total(NEW.payment_id) THEN\n    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'refund exceeds payment';\n  END IF;\nEND$$\nDELIMITER ;";
      if (d === 'mssql') return "GO\nCREATE OR ALTER TRIGGER [dbo].[refunds_check_amount] ON [dbo].[refunds]\nAFTER INSERT AS\nBEGIN\n  IF EXISTS (SELECT 1 FROM inserted i JOIN [dbo].[payments] p ON p.id = i.payment_id\n             WHERE [dbo].[refund_total](i.payment_id) > p.amount)\n    THROW 50001, N'refund exceeds payment', 1;\nEND;\nGO";
      return "CREATE TRIGGER refunds_check_amount BEFORE INSERT ON refunds\nFOR EACH ROW WHEN NEW.amount > (SELECT amount FROM payments WHERE id = NEW.payment_id)\n  - (SELECT COALESCE(sum(amount), 0) FROM refunds\n     WHERE payment_id = NEW.payment_id AND parent_refund_id IS NULL)\nBEGIN\n  SELECT RAISE(ABORT, 'refund exceeds payment');\nEND;";
    };
    const idx = () => {
      const on = st.online;
      if (d === 'postgres') return 'CREATE INDEX ' + (on ? 'CONCURRENTLY ' : '') + 'refunds_created_at_idx ON public.refunds (created_at);';
      if (d === 'mysql') return 'CREATE INDEX `refunds_created_at_idx` ON `refunds` (`created_at`)' + (on ? ' ALGORITHM=INPLACE LOCK=NONE' : '') + ';';
      if (d === 'mssql') return 'CREATE INDEX [refunds_created_at_idx] ON [dbo].[refunds] ([created_at])' + (on ? ' WITH (ONLINE = ON)' : '') + ';';
      return 'CREATE INDEX refunds_created_at_idx ON refunds (created_at);';
    };
    const fkChange = (act) => {
      if (d === 'sqlite') return rebuild('refunds', 'change a foreign key');
      const drop = A + Q('refunds') + (d === 'mysql' ? ' DROP FOREIGN KEY ' : ' DROP CONSTRAINT ') + C('refunds_payment_id_fkey') + ';';
      const nv = d === 'postgres' && st.online;
      const add = A + Q('refunds') + ' ADD ' + fkDef('refunds_payment_id_fkey', 'payment_id', 'payments', act) + (nv ? ' NOT VALID' : '') + ';';
      return [drop, add].concat(nv ? [A + 'public.refunds VALIDATE CONSTRAINT refunds_payment_id_fkey;'] : []).join('\n');
    };
    const alterCol = (t, c, lt, nn) => {
      if (d === 'postgres') return A + Q(t) + ' ALTER COLUMN ' + c + ' TYPE ' + T(lt) + ' USING ' + c + '::' + T(lt) + ';';
      if (d === 'mysql') return A + Q(t) + ' MODIFY COLUMN ' + C(c) + ' ' + T(lt) + (nn ? ' NOT NULL' : ' NULL') + (c === 'status' ? " DEFAULT 'open'" : '') + ';';
      if (d === 'mssql' && c === 'status') return ['-- SQL Server: the default constraint on status must be dropped around ALTER COLUMN', A + Q(t) + ' DROP CONSTRAINT [DF_checkout_sessions_status];', A + Q(t) + ' ALTER COLUMN ' + C(c) + ' ' + T(lt) + ' NOT NULL;', A + Q(t) + " ADD CONSTRAINT [DF_checkout_sessions_status] DEFAULT N'open' FOR [status];"].join('\n');
      if (d === 'mssql') return A + Q(t) + ' ALTER COLUMN ' + C(c) + ' ' + T(lt) + (nn ? ' NOT NULL' : ' NULL') + ';';
      return rebuild(t, 'change a column type');
    };
    const nullCol = (on) => {
      if (d === 'postgres') return A + 'public.customers ALTER COLUMN email ' + (on ? 'SET' : 'DROP') + ' NOT NULL;';
      if (d === 'mysql') return A + '`customers` MODIFY COLUMN `email` varchar(255) ' + (on ? 'NOT NULL' : 'NULL') + ';';
      if (d === 'mssql') return ['-- SQL Server: the unique constraint on email must be dropped around ALTER COLUMN', A + '[dbo].[customers] DROP CONSTRAINT [customers_email_key];', A + '[dbo].[customers] ALTER COLUMN [email] nvarchar(255) ' + (on ? 'NOT NULL' : 'NULL') + ';', A + '[dbo].[customers] ADD CONSTRAINT [customers_email_key] UNIQUE ([email]);'].join('\n');
      return rebuild('customers', 'change NOT NULL');
    };
    const sqliteRebuild = (t) => {
      const k = this.checkedSet(), fwd = st.dir === 'fwd';
      // the desired shape = target shape with the ticked changes applied
      const has = (id) => !!k[id];
      const lines = ['-- SQLite can’t alter a column or a foreign key in place: ' + t + ' is rebuilt', '-- (create new → copy rows → drop → rename), as Table designer › Apply does.'];
      let cols, copy, idx;
      if (t === 'refunds') {
        const wide = fwd ? has('amt') : !has('r_amt');
        const restrict = fwd ? has('fk') : !has('r_fk');
        const rc = fwd ? has('rc') : !has('r_rc');
        const hadRc = !fwd;
        cols = ['id INTEGER PRIMARY KEY', 'payment_id INTEGER NOT NULL REFERENCES payments (id)' + (restrict ? ' ON DELETE RESTRICT' : ''), 'parent_refund_id INTEGER REFERENCES refunds (id)', 'amount numeric(' + (wide ? '14' : '12') + ',2) NOT NULL', 'reason TEXT'].concat(rc ? ["reason_code TEXT NOT NULL DEFAULT 'other'"] : [], ['created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP']);
        copy = ['id', 'payment_id', 'parent_refund_id', 'amount', 'reason'].concat(rc && hadRc ? ['reason_code'] : [], ['created_at']);
        idx = ['CREATE INDEX refunds_payment_id_idx ON refunds (payment_id);'].concat((fwd ? has('idx') : !has('r_idx')) ? ['CREATE INDEX refunds_created_at_idx ON refunds (created_at);'] : []);
        if (!fwd && !has('r_trg')) idx.push('-- DROP TABLE removed the trigger on refunds: create it again', "CREATE TRIGGER refunds_check_amount BEFORE INSERT ON refunds\nFOR EACH ROW WHEN NEW.amount > (SELECT amount FROM payments WHERE id = NEW.payment_id)\n  - (SELECT COALESCE(sum(amount), 0) FROM refunds\n     WHERE payment_id = NEW.payment_id AND parent_refund_id IS NULL)\nBEGIN\n  SELECT RAISE(ABORT, 'refund exceeds payment');\nEND;");
      } else if (t === 'checkout_sessions') {
        const narrow = fwd ? has('status') : !has('r_status');
        lines.push('-- SQLite doesn’t enforce varchar lengths: only the declared type changes.');
        cols = ['id TEXT PRIMARY KEY', 'merchant_id INTEGER NOT NULL REFERENCES merchants (id)', 'customer_id INTEGER REFERENCES customers (id) ON DELETE SET NULL', 'amount numeric(12,2) NOT NULL', 'currency char(3) NOT NULL', 'status ' + (narrow ? 'varchar(20)' : 'TEXT') + " NOT NULL DEFAULT 'open'", 'expires_at TEXT NOT NULL'];
        copy = ['id', 'merchant_id', 'customer_id', 'amount', 'currency', 'status', 'expires_at'];
        idx = ['CREATE INDEX checkout_sessions_merchant_id_idx ON checkout_sessions (merchant_id);'];
      } else {
        const nn = fwd ? has('email') : !has('r_email');
        cols = ['id INTEGER PRIMARY KEY', 'merchant_id INTEGER NOT NULL REFERENCES merchants (id) ON DELETE RESTRICT', 'email TEXT COLLATE NOCASE' + (nn ? ' NOT NULL' : '') + ' UNIQUE', 'name TEXT', 'created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP'];
        copy = ['id', 'merchant_id', 'email', 'name', 'created_at'];
        idx = [];
      }
      return lines.concat(['CREATE TABLE ' + t + '_new (', cols.map(c => '    ' + c).join(',\n'), ');', 'INSERT INTO ' + t + '_new (' + copy.join(', ') + ')', '    SELECT ' + copy.join(', ') + ' FROM ' + t + ';', 'DROP TABLE ' + t + ';', 'ALTER TABLE ' + t + '_new RENAME TO ' + t + ';'], idx).join('\n');
    };
    const linksTable = () => createTable('payment_links', [['id', 'id'], ['merchant_id', 'bigint', true], ['slug', 'text', true], ['amount', 'numeric(12,2)'], ['currency', 'char(3)', true], ['expires_at', 'ts']], ['id'], ['CONSTRAINT ' + C('payment_links_slug_key') + ' UNIQUE (' + C('slug') + ')', fkDef('payment_links_merchant_id_fkey', 'merchant_id', 'merchants', '')]);
    const eventsTable = () => createTable('payment_events', [['payment_id', 'bigint', true], ['seq', 'int', true], ['kind', 'text', true], ['payload', 'json', true], ['at', 'ts', true, 'now']], ['payment_id', 'seq'], [fkDef('payment_events_payment_id_fkey', 'payment_id', 'payments', 'CASCADE')]);
    const S = {
      seq: () => d === 'mssql' ? 'CREATE SEQUENCE [dbo].[payout_number_seq] AS bigint START WITH 100000 INCREMENT BY 1;' : 'CREATE SEQUENCE public.payout_number_seq AS bigint START WITH 100000;',
      fn: () => rtFn(true),
      fn2: () => 'CREATE OR REPLACE FUNCTION public.check_refund_amount()\n RETURNS trigger LANGUAGE plpgsql\nAS $function$\nBEGIN\n  IF NEW.amount > (SELECT amount FROM payments WHERE id = NEW.payment_id)\n       - refund_total(NEW.payment_id) THEN\n    RAISE EXCEPTION \'refund exceeds payment\';\n  END IF;\n  RETURN NEW;\nEND\n$function$;',
      links: linksTable,
      rc: () => d === 'mysql' ? A + '`refunds` ADD COLUMN `reason_code` varchar(255) NOT NULL DEFAULT \'other\' AFTER `reason`;' : (d === 'mssql' ? A + '[dbo].[refunds] ADD [reason_code] nvarchar(255) NOT NULL\n    CONSTRAINT [DF_refunds_reason_code] DEFAULT N\'other\';' : A + Q('refunds') + ' ADD COLUMN reason_code ' + T('text') + ' NOT NULL DEFAULT \'other\';'),
      amt: () => alterCol('refunds', 'amount', 'numeric(14,2)', true),
      fk: () => fkChange('RESTRICT'),
      idx,
      view: () => viewStmt('v_daily_settlement', settleBody(true), true),
      trg: trgStmt,
      status: () => alterCol('checkout_sessions', 'status', 'varchar(20)', true),
      email: () => nullCol(true),
      dropview: () => 'DROP VIEW ' + Q('v_legacy_payouts') + ';',
      dropcol: () => A + Q('payouts') + ' DROP COLUMN ' + C('legacy_ref') + ';',
      droptbl: () => 'DROP TABLE ' + Q('payment_events') + ';',
      r_trg: () => d === 'postgres' ? 'DROP TRIGGER refunds_check_amount ON public.refunds;' : (d === 'mysql' ? 'DROP TRIGGER `refunds_check_amount`;' : (d === 'mssql' ? 'DROP TRIGGER [dbo].[refunds_check_amount];' : 'DROP TRIGGER refunds_check_amount;')),
      r_fn2: () => 'DROP FUNCTION public.check_refund_amount();',
      r_view: () => d === 'postgres' ? 'DROP VIEW public.v_daily_settlement;\n' + viewStmt('v_daily_settlement', settleBody(false), false) : viewStmt('v_daily_settlement', settleBody(false), true),
      r_fn: () => rtFn(false),
      r_fk: () => fkChange(''),
      r_status: () => d === 'postgres' ? A + 'public.checkout_sessions ALTER COLUMN status TYPE text;' : alterCol('checkout_sessions', 'status', 'text', true),
      r_email: () => nullCol(false),
      r_col: () => A + Q('payouts') + ' ADD ' + (d === 'mssql' ? '' : 'COLUMN ') + C('legacy_ref') + ' ' + T('text') + ';',
      r_vleg: () => viewStmt('v_legacy_payouts', 'SELECT po.id, po.legacy_ref, po.amount\n  FROM ' + Q('payouts') + ' po\n WHERE po.legacy_ref IS NOT NULL', false),
      r_tbl: eventsTable,
      r_idx: () => d === 'postgres' ? 'DROP INDEX ' + (st.online ? 'CONCURRENTLY ' : '') + 'public.refunds_created_at_idx;' : (d === 'mysql' ? 'DROP INDEX `refunds_created_at_idx` ON `refunds`;' : (d === 'mssql' ? 'DROP INDEX [refunds_created_at_idx] ON [dbo].[refunds];' : 'DROP INDEX refunds_created_at_idx;')),
      r_amt: () => alterCol('refunds', 'amount', 'numeric(12,2)', true),
      r_rc: () => d === 'mssql' ? A + '[dbo].[refunds] DROP CONSTRAINT [DF_refunds_reason_code];\n' + A + '[dbo].[refunds] DROP COLUMN [reason_code];' : A + Q('refunds') + ' DROP COLUMN ' + C('reason_code') + ';',
      r_tlinks: () => 'DROP TABLE ' + Q('payment_links') + ';',
      rb_refunds: () => sqliteRebuild('refunds'), rb_checkout_sessions: () => sqliteRebuild('checkout_sessions'), rb_customers: () => sqliteRebuild('customers'),
      r_seq: () => d === 'mssql' ? 'DROP SEQUENCE [dbo].[payout_number_seq];' : 'DROP SEQUENCE public.payout_number_seq;'
    };
    return S[ch.id]();
  }
  dialKey() { return { postgres: 'pg', mysql: 'my', mssql: 'ms', sqlite: 'sq' }[this.state.dial]; }
  script() {
    const st = this.state, d = st.dial, dk = this.dialKey(), chk = this.checkedSet();
    const list = this.changes().filter(c => chk[c.id] && !(c.na && c.na[dk]));
    const lines = [];
    const push = (text, kind) => text.split('\n').forEach(t => lines.push({ t, kind }));
    const srcN = st.dir === 'fwd' ? 'Payment Stage' : 'Payment Production', tgtN = st.dir === 'fwd' ? 'Payment Production' : 'Payment Stage';
    const all = this.changes().filter(c => !(c.na && c.na[dk]));
    push('-- Generated by DataTrip schema compare · 2026-12-08 14:36', 'c');
    push('-- Make ' + tgtN + ' · payments.public like ' + srcN + ' · payments.public', 'c');
    push('-- ' + list.length + ' of ' + all.length + ' changes · nothing has run yet', 'c');
    const pre = [];
    if (st.pre) {
      const ins = (id) => list.some(c => c.id === id);
      const len = { postgres: 'length', mysql: 'CHAR_LENGTH', mssql: 'LEN', sqlite: 'length' }[d];
      const qn = (n) => ({ postgres: 'public.' + n, mysql: '`' + n + '`', mssql: '[dbo].[' + n + ']', sqlite: n }[d]);
      if (ins('status')) pre.push('SELECT count(*) AS too_long FROM ' + qn('checkout_sessions') + ' WHERE ' + len + '(status) > 20;');
      if (ins('email')) pre.push('SELECT count(*) AS no_email FROM ' + qn('customers') + ' WHERE email IS NULL;');
      if (ins('r_amt')) pre.push('SELECT count(*) AS too_big FROM ' + qn('refunds') + ' WHERE abs(amount) >= 10000000000;');
    }
    if (pre.length) { push('', 'b'); push('-- Pre-checks (read-only): each should return 0 before you run the rest.', 'c'); pre.forEach(p => push(p, 'check')); }
    const tx = st.tx && d !== 'mysql';
    const online = st.online && d === 'postgres';
    const conc = list.filter(c => online && (c.id === 'idx' || c.id === 'r_idx'));
    let main = list.filter(c => !conc.includes(c));
    if (d === 'sqlite') {
      const RB = { refunds: ['amt', 'fk', 'rc', 'idx', 'r_amt', 'r_fk', 'r_rc', 'r_idx'], checkout_sessions: ['status', 'r_status'], customers: ['email', 'r_email'] };
      const needs = { refunds: ['amt', 'fk', 'r_amt', 'r_fk'], checkout_sessions: ['status', 'r_status'], customers: ['email', 'r_email'] };
      const folded = [];
      Object.keys(RB).forEach(t => {
        const hit = main.filter(c => needs[t].includes(c.id));
        if (!hit.length) return;
        const parts = main.filter(c => RB[t].includes(c.id));
        const at = main.indexOf(parts[0]);
        const rb = { id: 'rb_' + t, label: 'Rebuild ' + t + ': ' + parts.map(c => c.label.replace(/^[A-Z][a-z]+ /, '').replace(t + '.', '')).join(' · '), risk: Math.max.apply(null, parts.map(c => c.risk)), g: '≠' };
        main = main.filter(c => !parts.includes(c));
        main.splice(at, 0, rb);
        folded.push(t);
      });
      if (folded.length) { push('', 'b'); push('-- Foreign key checks pause around the rebuilds (PRAGMA has no effect inside a transaction).', 'c'); push('PRAGMA foreign_keys = OFF;', 'k'); }
      this._sqFold = folded.length > 0;
    } else this._sqFold = false;
    push('', 'b');
    if (d === 'mysql') push('-- MySQL commits every DDL statement on its own: if one fails, the ones before it stay applied.', 'c');
    if (tx) push({ postgres: 'BEGIN;', mssql: 'BEGIN TRANSACTION;\nGO', sqlite: 'BEGIN;' }[d], 'k');
    main.forEach(c => { push('', 'b'); push('-- ' + c.label, 'c' + c.risk); push(this.sqlFor(c, d), 'r' + c.risk); });
    if (tx) { push('', 'b'); push({ postgres: 'COMMIT;', mssql: 'COMMIT TRANSACTION;\nGO', sqlite: 'COMMIT;' }[d], 'k'); }
    if (this._sqFold) { push('', 'b'); push('PRAGMA foreign_keys = ON;', 'k'); push('PRAGMA foreign_key_check;  -- should return no rows', 'check'); }
    if (conc.length) { push('', 'b'); push('-- Outside the transaction: CONCURRENTLY can’t run inside one.', 'c'); conc.forEach(c => { push('-- ' + c.label, 'c0'); push(this.sqlFor(c, d), 'r0'); }); }
    return { lines, list, all, pre };
  }
  tree() {
    const st = this.state, t = [], S = this.sources();
    const row = (dd, o, sel) => t.push(Object.assign({ chev: '', meta: '', mc: '#6e6e76', ic: '', ibg: 'transparent', ls: '' }, o, { indent: dd * 12, style: 'display:flex;align-items:center;height:22px;padding:0 8px;border-radius:7px;font-size:12.5px;' + (sel ? 'background:rgba(255,255,255,.12);box-shadow:inset 0 1px 0 rgba(255,255,255,.08);color:#fff;font-weight:600;' : '') }));
    const grp = (n, c) => row(0, { chev: '▾', label: n, meta: c, ls: 'color:#9a9aa2;font-weight:600;font-size:11px;text-transform:uppercase;letter-spacing:.05em' });
    const role = (k) => (st.src === k ? 'source' : (st.tgt === k ? 'target' : ''));
    const rc = (k) => (st.src === k ? '#8fd9a8' : '#ff9aab');
    grp('Production', '1');
    row(1, { chev: '▾', ic: 'PG', ibg: '#8e44c4', label: 'Payment Production', meta: '● connected', mc: '#6ee08f' });
    row(2, { chev: '▾', label: 'payments', ls: 'color:#d8d8de' });
    row(3, { chev: '▸', label: 'public', meta: role('prod'), mc: rc('prod'), ls: 'color:#d8d8de' });
    row(3, { chev: '▸', label: 'billing', ls: 'color:#a6a6ae' });
    grp('Staging', '2');
    row(1, { chev: '▾', ic: 'PG', ibg: '#8e44c4', label: 'Payment Stage', meta: '● connected', mc: '#6ee08f' });
    row(2, { chev: '▾', label: 'payments', ls: 'color:#d8d8de' });
    row(3, { chev: '▸', label: 'public', meta: role('stage'), mc: rc('stage'), ls: 'color:#d8d8de' });
    row(3, { chev: '▸', label: 'billing', ls: 'color:#a6a6ae' });
    row(1, { chev: '▸', ic: 'MY', ibg: '#c4701f', label: 'Checkout MySQL', meta: role('checkout') || 'Stage', mc: role('checkout') ? rc('checkout') : '#ffb340' });
    grp('Local', '2');
    row(1, { chev: '▸', ic: 'PG', ibg: '#8e44c4', label: 'beta', meta: role('beta') || 'localhost', mc: role('beta') ? rc('beta') : '#8e8e96' });
    row(1, { chev: '▸', ic: 'SQ', ibg: '#2a9d4a', label: 'Local sandbox', meta: 'sandbox.db' });
    return t;
  }
  renderVals() {
    const st = this.state, on = (k) => st.scene === k, S = this.sources();
    const scenes = this.sceneBar([['setup', 'Pick & run'], ['diff', 'Differences'], ['migrate', 'Migration script'], ['after', 'Re-compare & profiles']], (s) => ({ dd: null, console: false, confirm: false, typed: '', copied: false, phase: s === 'setup' ? 'ready' : st.phase, src: s === 'setup' ? st.src : 'stage', tgt: s === 'setup' ? st.tgt : 'prod', swapped: false, after: s === 'after' ? 'stale' : st.after }));
    const captions = {
      setup: 'Open from a schema’s right-click menu (Compare schema with…), ⌘K or a saved profile. Source is how it should be, target is what would change: two data sources of the same engine, or two schemas in one. Only catalog queries run, on both sides in parallel — no data is read, nothing changes. Cross-engine (e.g. PostgreSQL vs MySQL) is out of scope: other engines are greyed out.',
      diff: 'Differences are grouped by kind; equal objects stay hidden unless you ask. + exists only in the source (would be created), − only in the target (would be dropped), ≠ differs. Pick an object for a side-by-side DDL diff in a canonical form — one clause per line, no alignment padding — so only real changes light up. Changed text inside a line is highlighted.',
      migrate: 'The script makes the target like the source (or the reverse). Everything that removes or narrows — DROP TABLE / COLUMN, a narrower type, NOT NULL on existing rows — is red and unticked until you tick it. Dependencies tick together. Open in console never runs anything: on Payment Production it opens under the PRODUCTION bar, and Run asks for confirmation (and the name, for DROP).',
      after: 'When DDL runs on either side, the comparison is marked out of date and offers Re-compare. What you left unticked stays listed, so nothing is silently forgotten. Save a pair (sources, database, schema and options) as a profile to rerun it in one click or from ⌘K.'
    };
    const O = this.objects().O, EQ = this.objects().EQ;
    const srcS = S[st.src], tgtS = S[st.tgt];
    const cross = srcS.eng !== tgtS.eng;
    const same = st.src === st.tgt;
    // ---------------- setup
    const side = (key, which) => {
      const s = S[st[key]];
      const err = which === 'tgt' && cross ? s.name + ' is ' + s.engine + '; ' + srcS.name + ' is ' + srcS.engine + '. Schema compare needs the same engine on both sides.' : (which === 'tgt' && same ? 'Pick two different data sources, or two different schemas.' : '');
      return {
        tag: which === 'src' ? 'SOURCE' : 'TARGET', role: which === 'src' ? 'how it should be' : 'what the script would change', tagFg: which === 'src' ? '#8fd9a8' : '#ff9aab',
        ring: err ? 'rgba(255,69,58,.45)' : (which === 'tgt' && s.prod ? 'rgba(255,26,60,.3)' : 'rgba(255,255,255,.06)'),
        name: s.name, ic: s.ic, ibg: s.ibg, engine: s.engine, prod: s.prod, db: s.eng === 'sq' ? 'main' : 'payments', schema: s.eng === 'my' ? '—' : (s.eng === 'sq' ? 'main' : 'public'), schemaWord: s.eng === 'my' ? 'Schema (= database in MySQL)' : 'Schema',
        fieldRing: err ? 'inset 0 0 0 1px rgba(255,69,58,.6)' : 'none', err: !!err, errText: err,
        open: () => this.setState({ dd: st.dd === which ? null : which }), ddOpen: st.dd === which,
        opts: Object.keys(S).map(k => { const o = S[k]; const other = which === 'tgt' ? srcS : tgtS; const bad = o.eng !== other.eng; return { name: o.name, ic: o.ic, ibg: o.ibg, engine: o.engine, bg: st[key] === k ? 'rgba(255,255,255,.1)' : 'transparent', op: bad ? 0.45 : 1, note: bad ? 'different engine' : (o.prod ? 'PROD' : (st[key] === k ? '✓' : '')), noteFg: bad ? '#8e8e96' : (o.prod ? '#ff9aab' : '#ff7088'), pick: () => this.setState({ [key]: k, dd: null, phase: 'ready' }) }; })
      };
    };
    const whatList = [['tables', 'Tables'], ['columns', 'Columns'], ['indexes', 'Indexes'], ['constraints', 'Constraints', 'PK, unique, check, FK'], ['views', 'Views'], ['routines', 'Functions & procedures'], ['sequences', 'Sequences'], ['triggers', 'Triggers']];
    const naFor = (k) => { const e = srcS.eng; if (e === 'sq' && (k === 'routines' || k === 'sequences')) return 'not in SQLite'; if (e === 'my' && k === 'sequences') return 'not in MySQL'; return ''; };
    const whatOpts = whatList.map(w => { const na = naFor(w[0]); const v = !na && st.what[w[0]]; return { label: w[1], note: na || w[2] || '', tip: na, on: v ? 'true' : 'false', chk: this.chk(v), fg: na ? '#6e6e76' : '#e8e8ec', op: na ? 0.6 : 1, go: () => { if (na) return; const x = Object.assign({}, st.what); x[w[0]] = !x[w[0]]; this.setState({ what: x }); } }; });
    const ignList = [['ws', 'Whitespace and comments in view / function bodies'], ['owner', 'Owners and grants'], ['coll', 'Collation'], ['order', 'Column order'], ['names', 'Constraint and index names (match by definition)']];
    const ignoreOpts = ignList.map(w => ({ label: w[1], on: st.ign[w[0]] ? 'true' : 'false', chk: this.chk(st.ign[w[0]]), go: () => { const x = Object.assign({}, st.ign); x[w[0]] = !x[w[0]]; this.setState({ ign: x }); } }));
    const engineNote = { pg: 'PostgreSQL: also compares identity / default expressions, partition keys and enum types used by columns. Extensions, roles and data are not compared.', my: 'MySQL / MariaDB: schema = database. Compares engine (InnoDB), charset and AUTO_INCREMENT columns; not the AUTO_INCREMENT counter.', sq: 'SQLite: schema = main or an attached database. Views and triggers are compared by their SQL text; no functions or sequences exist.' }[srcS.eng];
    const ph = st.phase;
    const stepsFor = (who) => {
      const errSide = ph === 'error' && who === 'tgt';
      const list = [['Tables & columns', '41 tables', 1], ['Indexes', '63', 1], ['Constraints', '118', 1], ['Views', '6', 1], ['Functions & procedures', who === 'src' ? '9 of 12' : '4 of 11', who === 'src' ? 0.75 : 0.36], ['Sequences', '', 0], ['Triggers', '', 0]];
      return list.map((s, i) => {
        const done = s[2] === 1, cur = s[2] > 0 && s[2] < 1;
        if (errSide && i === 4) return { g: '✕', c: '#ff8f87', label: s[0], fg: '#ffb3ad', w: '36%', bar: '#ff453a', meta: 'timed out after 30 s', mc: '#ff8f87' };
        if (errSide && i > 4) return { g: '·', c: '#6e6e76', label: s[0], fg: '#8e8e96', w: '0%', bar: '#FF1A3C', meta: 'skipped', mc: '#6e6e76' };
        return { g: done ? '✓' : (cur ? '◌' : '·'), c: done ? '#6ee08f' : (cur ? '#ffc56b' : '#6e6e76'), label: s[0], fg: done || cur ? '#e8e8ec' : '#8e8e96', w: Math.round(s[2] * 100) + '%', bar: done ? '#30d158' : '#FF1A3C', meta: s[1], mc: '#8e8e96' };
      });
    };
    const progress = [{ name: srcS.name, prod: srcS.prod, meta: 'source · 1.4 s', steps: stepsFor('src') }, { name: tgtS.name, prod: tgtS.prod, meta: ph === 'error' ? 'target · stopped' : 'target · 1.4 s', steps: stepsFor('tgt') }];
    const blocked = cross || same;
    const stateChip = (cur, val, label, patch) => ({ label, bg: cur === val ? 'rgba(255,255,255,.18)' : 'rgba(118,118,128,.18)', fg: cur === val ? '#fff' : '#a6a6ae', go: () => this.setState(patch) });
    let stateChips = [], stateLabel = '';
    if (on('setup')) { stateLabel = 'State'; stateChips = [stateChip(cross ? 'cross' : ph, 'ready', 'Ready', { phase: 'ready', tgt: 'prod', src: 'stage' }), stateChip(cross ? 'cross' : ph, 'running', 'Comparing', { phase: 'running', tgt: 'prod', src: 'stage' }), stateChip(cross ? 'cross' : ph, 'error', 'Read error', { phase: 'error', tgt: 'prod', src: 'stage' }), stateChip(cross ? 'cross' : ph, 'cross', 'Different engine', { phase: 'ready', tgt: 'checkout', src: 'stage', dd: null })]; }
    if (on('diff')) { stateLabel = 'Result'; stateChips = [stateChip(st.result, 'diff', '12 differences', { result: 'diff' }), stateChip(st.result, 'same', 'Identical', { result: 'same' })]; }
    if (on('after')) { stateLabel = 'After running'; stateChips = [stateChip(st.after, 'stale', 'Out of date', { after: 'stale' }), stateChip(st.after, 'fresh', 'Re-compared', { after: 'fresh' }), stateChip(st.after, 'failed', 'Run failed', { after: 'failed' })]; }
    // ---------------- differences
    const glyph = (s) => s === 'src' ? ['+', '#6ee08f', 'rgba(48,209,88,.16)'] : (s === 'tgt' ? ['−', '#ff8f87', 'rgba(255,69,58,.16)'] : (s === 'diff' ? ['≠', '#ffc56b', 'rgba(255,159,10,.16)'] : ['=', '#8e8e96', 'rgba(142,142,150,.14)']));
    const cnt = { all: O.length, src: O.filter(o => o.status === 'src').length, tgt: O.filter(o => o.status === 'tgt').length, diff: O.filter(o => o.status === 'diff').length };
    const filters = [['all', 'All', '', '#fff'], ['src', 'Only in Payment Stage', '+', '#6ee08f'], ['tgt', 'Only in Payment Production', '−', '#ff8f87'], ['diff', 'Different', '≠', '#ffc56b']].map(f => ({ label: f[1], glyph: f[2], gc: f[3], n: String(cnt[f[0]]), bg: st.filter === f[0] ? 'rgba(255,255,255,.16)' : 'rgba(118,118,128,.18)', fg: st.filter === f[0] ? '#fff' : '#c8c8d0', go: () => this.setState({ filter: f[0] }) }));
    const qq = (st.q || '').toLowerCase();
    const kinds = [['table', 'Tables'], ['view', 'Views'], ['function', 'Functions'], ['sequence', 'Sequences'], ['trigger', 'Triggers']];
    const treeRows = [];
    const visibleObjs = [];
    kinds.forEach(k => {
      const objs = O.filter(o => o.kind === k[0] && (st.filter === 'all' || o.status === st.filter) && (!qq || o.id.toLowerCase().indexOf(qq) >= 0));
      const eqs = st.showEq && (st.filter === 'all') ? EQ[k[0]].filter(n => !qq || n.indexOf(qq) >= 0) : [];
      if (!objs.length && !eqs.length) return;
      treeRows.push({ isGroup: true, isObj: false, label: k[1], meta: objs.length + (eqs.length ? ' + ' + eqs.length + ' equal' : '') });
      objs.forEach(o => {
        visibleObjs.push(o.id);
        const g = glyph(o.status), sel = st.sel === o.id, open = !!st.open[o.id] && o.ch.length > 0;
        treeRows.push({ isGroup: false, isObj: true, pad: '6px', chev: o.ch.length ? (open ? '▾' : '▸') : '', glyph: g[0], gc: g[1], gbg: g[2], label: o.id, fs: '12px', fg: '#f2f2f5', meta: o.ch.length ? o.ch.length + (o.ch.length === 1 ? ' change' : ' changes') : (o.status === 'src' ? 'new' : 'only in target'), bg: sel ? 'rgba(255,255,255,.12)' : 'transparent', ring: sel ? 'inset 0 1px 0 rgba(255,255,255,.08)' : 'none', pick: () => { const op = Object.assign({}, st.open); if (st.sel === o.id) op[o.id] = !op[o.id]; else op[o.id] = true; this.setState({ sel: o.id, open: op }); } });
        if (open) o.ch.forEach(c => { const gg = c[0] === '+' ? glyph('src') : (c[0] === '−' ? glyph('tgt') : glyph('diff')); treeRows.push({ isGroup: false, isObj: true, pad: '28px', chev: '', glyph: gg[0], gc: gg[1], gbg: 'transparent', label: c[1], fs: '11.5px', fg: '#c8c8d0', meta: '', bg: 'transparent', ring: 'none', pick: () => this.setState({ sel: o.id }) }); });
      });
      eqs.forEach(n => { const g = glyph('eq'), sel = st.sel === n; visibleObjs.push(n); treeRows.push({ isGroup: false, isObj: true, pad: '6px', chev: '', glyph: g[0], gc: g[1], gbg: g[2], label: n, fs: '12px', fg: '#8e8e96', meta: 'equal', bg: sel ? 'rgba(255,255,255,.12)' : 'transparent', ring: 'none', pick: () => this.setState({ sel: n }) }); });
    });
    const selO = O.find(o => o.id === st.sel);
    const selEqKind = !selO ? (kinds.find(k => EQ[k[0]].includes(st.sel)) || ['table'])[0] : null;
    let diffRows = [];
    if (selO) {
      const a = selO.src, b = selO.tgt;
      if (!a.length || !b.length) {
        const only = a.length ? a : b, left = !!a.length;
        diffRows = only.map((t, i) => ({ ln: left ? i + 1 : '', rn: left ? '' : i + 1, l: left ? [{ t, bg: 'transparent' }] : [{ t: i === 0 ? 'Not in ' + (left ? 'Payment Production' : 'Payment Stage') : '', bg: 'transparent' }], r: left ? [{ t: i === 0 ? 'Not in Payment Production' : '', bg: 'transparent' }] : [{ t, bg: 'transparent' }], lbg: left ? 'rgba(48,209,88,.10)' : 'rgba(255,255,255,.02)', rbg: left ? 'rgba(255,255,255,.02)' : 'rgba(255,69,58,.10)', lfg: left ? '#e8e8ec' : '#6e6e76', rfg: left ? '#6e6e76' : '#e8e8ec' }));
      } else {
        diffRows = this.lineDiff(a, b).map(r => {
          const L = r.l >= 0 ? a[r.l] : '', R = r.r >= 0 ? b[r.r] : '';
          let l = [{ t: L, bg: 'transparent' }], rr = [{ t: R, bg: 'transparent' }];
          if (r.kind === '~') { const x = this.inline(L, R); l = x[0]; rr = x[1]; }
          const bgL = r.kind === '=' ? 'transparent' : (r.kind === 'l' ? 'rgba(48,209,88,.12)' : (r.kind === '~' ? 'rgba(255,159,10,.10)' : 'rgba(255,255,255,.025)'));
          const bgR = r.kind === '=' ? 'transparent' : (r.kind === 'r' ? 'rgba(255,69,58,.12)' : (r.kind === '~' ? 'rgba(255,159,10,.10)' : 'rgba(255,255,255,.025)'));
          return { ln: r.l >= 0 ? r.l + 1 : '', rn: r.r >= 0 ? r.r + 1 : '', l, r: rr, lbg: bgL, rbg: bgR, lfg: r.kind === '=' ? '#a6a6ae' : '#f2f2f5', rfg: r.kind === '=' ? '#a6a6ae' : '#f2f2f5' };
        });
      }
    }
    const statusText = (s) => s === 'src' ? 'only in Payment Stage' : (s === 'tgt' ? 'only in Payment Production' : (s === 'diff' ? 'different' : 'equal'));
    const sg = selO ? glyph(selO.status) : glyph('eq');
    const diffIds = visibleObjs.filter(id => O.some(o => o.id === id));
    const moveSel = (k) => { const i = diffIds.indexOf(st.sel); const n = diffIds[(i + k + diffIds.length) % diffIds.length]; if (n) { const op = Object.assign({}, st.open); op[n] = true; this.setState({ sel: n, open: op }); } };
    // ---------------- migration
    const dk = this.dialKey();
    const chk = this.checkedSet();
    const ch = this.changes();
    const setChk = (id, v) => {
      const c = Object.assign({}, chk); c[id] = v;
      ch.forEach(x => { if (x.dep === id && !v) c[x.id] = false; });
      const me = ch.find(x => x.id === id); if (me && me.dep && v) c[me.dep] = true;
      this.setState({ checked: c, copied: false });
    };
    const chRows = [];
    const safe = ch.filter(c => c.risk === 0), risky = ch.filter(c => c.risk > 0);
    const item = (c) => {
      const na = c.na && c.na[dk];
      const v = !!chk[c.id] && !na;
      const red = c.risk === 2, amber = c.risk === 1;
      return { isGroup: false, isItem: true, on: v ? 'true' : 'false', chk: na ? { box: 'transparent', mark: '', ring: 'inset 0 0 0 1.5px rgba(255,255,255,.12)' } : (v && red ? { box: '#ff453a', mark: '✓', ring: 'none' } : this.chk(v)), toggle: () => { if (!na) setChk(c.id, !v); },
        glyph: c.g, gc: c.g === '+' ? '#6ee08f' : (c.g === '−' ? '#ff8f87' : '#ffc56b'), label: c.label, fg: red ? '#ff8f87' : (amber ? '#ffc56b' : '#f2f2f5'),
        hasNote: !!(na || c.note), note: na ? 'n/a — ' + na : c.note, nfg: na ? '#6e6e76' : (red ? '#ffb3ad' : '#8e8e96'), bg: red && v ? 'rgba(255,69,58,.1)' : 'transparent', op: na ? 0.55 : 1 };
    };
    chRows.push({ isGroup: true, isItem: false, label: 'Changes', meta: safe.filter(c => chk[c.id]).length + ' of ' + safe.length + ' ticked', fg: '#9a9aa2' });
    safe.forEach(c => chRows.push(item(c)));
    chRows.push({ isGroup: true, isItem: false, label: '⚠ Needs review · unticked by default', meta: risky.filter(c => chk[c.id]).length + ' of ' + risky.length, fg: '#ff8f87' });
    risky.forEach(c => chRows.push(item(c)));
    const scr = this.script();
    const riskyOn = scr.list.filter(c => c.risk === 2).length;
    const kindBg = { c: 'transparent', b: 'transparent', k: 'transparent', check: 'rgba(91,141,239,.10)', r0: 'transparent', r1: 'rgba(255,159,10,.08)', r2: 'rgba(255,69,58,.13)', c0: 'transparent', c1: 'rgba(255,159,10,.08)', c2: 'rgba(255,69,58,.13)' };
    const kindEdge = { r1: 'inset 3px 0 0 #ff9f0a', c1: 'inset 3px 0 0 #ff9f0a', r2: 'inset 3px 0 0 #ff453a', c2: 'inset 3px 0 0 #ff453a', check: 'inset 3px 0 0 #5b8def' };
    const scriptLines = scr.lines.map((l, i) => ({ n: i + 1, segs: this.hl(l.t), bg: kindBg[l.kind] || 'transparent', edge: kindEdge[l.kind] || 'none' }));
    const stmtCount = scr.lines.filter(l => /;\s*$/.test(l.t) && !/^\s*--/.test(l.t) && l.kind !== 'check' && l.kind !== 'k').length;
    const dirOpts = this.seg([['fwd', 'Make Payment Production like Payment Stage'], ['rev', 'Make Payment Stage like Payment Production']], st.dir, (x) => this.setState({ dir: x, checked: null, copied: false }));
    const dialOpts = this.seg([['postgres', 'PostgreSQL'], ['mysql', 'MySQL'], ['mssql', 'SQL Server'], ['sqlite', 'SQLite']], st.dial, (x) => this.setState({ dial: x, copied: false }));
    const opt = (key, label, note, disabled) => ({ label, note, on: st[key] && !disabled ? 'true' : 'false', chk: disabled ? { box: 'transparent', mark: '', ring: 'inset 0 0 0 1.5px rgba(255,255,255,.12)' } : this.chk(st[key]), fg: disabled ? '#8e8e96' : '#e8e8ec', op: disabled ? 0.6 : 1, go: () => { if (!disabled) this.setState({ [key]: !st[key], copied: false }); } });
    const onlineNote = { postgres: '— CONCURRENTLY; FKs NOT VALID + VALIDATE', mysql: '— ALGORITHM=INPLACE, LOCK=NONE', mssql: '— ONLINE = ON (Enterprise)', sqlite: '— n/a in SQLite' }[st.dial];
    const scriptOpts = [opt('tx', 'One transaction', st.dial === 'mysql' ? '— not possible in MySQL' : '— a failure undoes everything', st.dial === 'mysql'), opt('online', 'Online index builds', onlineNote, st.dial === 'sqlite'), opt('pre', 'Pre-checks', '— read-only counts for risky steps')];
    const tgtNameNow = st.dir === 'fwd' ? 'Payment Production' : 'Payment Stage';
    const scriptFoot = (st.dial === 'postgres' ? '' : 'Board-only preview: the dialect always follows the two data sources. ') + 'Nothing runs from this tab. Open in console puts the script in a new console on ' + tgtNameNow + (st.dir === 'fwd' ? ' — under the PRODUCTION bar, where Run asks for confirmation.' : '.');
    // console + confirm
    const writes = scr.list.length;
    const drops = scr.list.filter(c => c.g === '−' || c.id === 'r_view').length;
    const needName = drops > 0;
    const typedOk = !needName || st.typed === 'Payment Production';
    const confRows = [{ k: 'Data source', v: 'Payment Production · payments', c: '#ff9aab' }].concat(scr.list.slice(0, 5).map((c, i) => ({ k: i === 0 ? 'Statements' : '', v: c.label, c: c.risk === 2 ? '#ff8f87' : '#e8e8ec' })));
    if (scr.list.length > 5) confRows.push({ k: '', v: '… and ' + (scr.list.length - 5) + ' more', c: '#8e8e96' });
    const warnParts = [];
    if (drops) warnParts.push(drops + (drops === 1 ? ' step removes' : ' steps remove') + ' objects or data permanently.');
    if (riskyOn) warnParts.push(riskyOn + ' risky ' + (riskyOn === 1 ? 'step' : 'steps') + ' ticked.');
    warnParts.push('The script runs inside BEGIN … COMMIT: if a statement fails, PostgreSQL rolls back all of it.');
    // ---------------- after
    const resolvedIds = new Set();
    const leftObjs = [];
    const fwdCh = st.dir === 'fwd' ? ch : [];
    const objOf = {}; (st.dir === 'fwd' ? ch : []).forEach(c => { (objOf[c.obj] = objOf[c.obj] || []).push(c); });
    O.forEach(o => {
      const cs = objOf[o.id] || [];
      const allDone = cs.length > 0 && cs.every(c => chk[c.id]);
      if (st.after === 'fresh' && allDone) resolvedIds.add(o.id); else leftObjs.push(o);
    });
    const afterRows = [];
    if (st.after === 'fresh') {
      afterRows.push({ isGroup: true, isItem: false, label: 'Still different · ' + leftObjs.length, meta: 'you left these unticked', fg: '#ffc56b' });
      leftObjs.forEach(o => { const g = glyph(o.status); const cs = (objOf[o.id] || []).filter(c => !chk[c.id]); afterRows.push({ isGroup: false, isItem: true, glyph: g[0], gc: g[1], gbg: g[2], label: o.id, fg: '#f2f2f5', strike: 'none', note: cs.map(c => c.label).join(' · ') || statusText(o.status), tag: 'skipped', tagFg: '#ffc56b' }); });
      afterRows.push({ isGroup: true, isItem: false, label: 'Resolved · ' + resolvedIds.size, meta: 'now equal', fg: '#6ee08f' });
      O.filter(o => resolvedIds.has(o.id)).forEach(o => afterRows.push({ isGroup: false, isItem: true, glyph: '=', gc: '#6ee08f', gbg: 'rgba(48,209,88,.14)', label: o.id, fg: '#a6a6ae', strike: 'none', note: o.kind, tag: '✓ equal', tagFg: '#6ee08f' }));
    } else {
      afterRows.push({ isGroup: true, isItem: false, label: 'Differences at 14:32 · 12', meta: st.after === 'failed' ? 'unchanged — nothing was applied' : 'may no longer be accurate', fg: '#9a9aa2' });
      O.forEach(o => { const g = glyph(o.status); afterRows.push({ isGroup: false, isItem: true, glyph: g[0], gc: g[1], gbg: g[2], label: o.id, fg: '#c8c8d0', strike: 'none', note: o.kind + ' · ' + statusText(o.status), tag: '', tagFg: '#8e8e96' }); });
    }
    const ab = {
      stale: { abTitle: 'Payment Production changed after this comparison', abText: writes + ' statements ran in migration.sql at 14:41 (committed). The list below is from 14:32.', abBg: 'rgba(255,159,10,.12)', abRing: 'rgba(255,159,10,.32)', abDot: '#ff9f0a', abBtn: true },
      fresh: { abTitle: 'Re-compared at 14:42 · ' + resolvedIds.size + ' resolved, ' + leftObjs.length + ' left', abText: 'Everything you ran now matches Payment Stage. The rest is what you chose not to change.', abBg: 'rgba(48,209,88,.1)', abRing: 'rgba(48,209,88,.3)', abDot: '#30d158', abBtn: false },
      failed: { abTitle: 'The script stopped at statement 7 and was rolled back', abText: 'Nothing changed on Payment Production, so these differences still stand. (On MySQL the statements before the failing one would stay applied — DataTrip would say which.)', abBg: 'rgba(255,69,58,.1)', abRing: 'rgba(255,69,58,.3)', abDot: '#ff453a', abBtn: true }
    }[st.after];
    const profiles = [
      { name: 'Stage → Production · public', pair: 'Payment Stage → Payment Production · payments.public', last: st.after === 'fresh' ? 'Last run 14:42 · ' + leftObjs.length + ' differences' : 'Last run 14:32 · 12 differences', lastFg: '#ffc56b', cur: true, show: st.saved },
      { name: 'beta → Stage · public', pair: 'beta → Payment Stage · payments.public', last: 'Yesterday 18:05 · 5 differences', lastFg: '#ffc56b' },
      { name: 'Stage → Production · billing', pair: 'Payment Stage → Payment Production · payments.billing', last: 'Dec 2 · schemas match', lastFg: '#6ee08f' }
    ].filter(p => !p.cur || p.show).map(p => ({ name: p.name, pair: p.pair, last: p.last, lastFg: p.lastFg, bg: p.cur ? 'rgba(255,26,60,.08)' : 'rgba(255,255,255,.04)', ring: p.cur ? 'inset 0 0 0 1px rgba(255,26,60,.3)' : 'none', run: () => this.setState({ scene: 'diff', result: 'diff' }) }));
    const popt = (key, label) => ({ label, on: st[key] ? 'true' : 'false', chk: this.chk(st[key]), go: () => this.setState({ [key]: !st[key] }) });
    return {
      scenes, caption: captions[st.scene], tree: this.tree(),
      cmpTabBg: st.console ? 'transparent' : 'rgba(255,255,255,.12)', cmpTabW: st.console ? 400 : 600, cmpTabFg: st.console ? '#9a9aa2' : '#f2f2f5',
      tabTitle: (st.swapped ? 'Production → Stage' : (S[st.src].name.replace('Payment ', '') + ' → ' + S[st.tgt].name.replace('Payment ', ''))),
      hasConsoleTab: on('migrate') && st.console, conTabBg: 'rgba(255,255,255,.12)', conTabW: 600, conTabFg: '#f2f2f5',
      hasStateChips: stateChips.length > 0, stateLabel, stateChips,
      // setup
      isSetup: on('setup'), src: side('src', 'src'), tgt: side('tgt', 'tgt'),
      swap: () => this.setState({ src: st.tgt, tgt: st.src, dd: null }),
      showOptions: ph === 'ready', showProgress: ph === 'running' || ph === 'error', hasError: ph === 'error',
      whatOpts, ignoreOpts, engineNote,
      recent: [['Stage → Production · billing', 'schemas matched Dec 2'], ['beta → Stage · public', '5 differences yesterday']].map(r => ({ name: r[0], meta: r[1], go: () => this.setState({ scene: 'diff', phase: 'ready' }) })),
      progress, retry: () => this.setState({ phase: 'running' }), skipFns: () => this.setState({ scene: 'diff', phase: 'ready' }),
      saveProf: st.saveProf ? 'true' : 'false', saveProfChk: this.chk(st.saveProf), saveProfOn: st.saveProf, toggleSaveProf: () => this.setState({ saveProf: !st.saveProf }),
      running: ph === 'running', notRunning: ph !== 'running',
      runNote: blocked ? 'Fix the target to compare' : (ph === 'running' ? 'Reading both catalogs in parallel · read-only' : (ph === 'error' ? 'Read failed on the target' : 'Reads the catalog only · ~2 s for 41 tables')),
      runOp: blocked ? 0.4 : 1, runCompare: () => { if (!blocked) this.setState({ phase: 'running' }); }, cancelRun: () => this.setState({ phase: 'ready' }), showResult: () => this.setState({ scene: 'diff', phase: 'ready', saved: st.saveProf || st.saved }),
      // pair header
      srcName: 'Payment Stage', tgtName: 'Payment Production', tgtProd: true, pairMeta: on('after') && st.after === 'fresh' ? 're-compared 14:42' : 'compared 14:32 · 35 objects',
      recompare: () => this.setState(on('after') ? { after: 'fresh' } : { scene: 'diff' }), showToScript: !on('after') || st.after !== 'stale', toScript: () => this.setState({ scene: 'migrate' }),
      // diff
      isDiff: on('diff'), filters, showEq: st.showEq ? 'true' : 'false', eqSw: this.sw(st.showEq), eqCount: 23, toggleEq: () => this.setState({ showEq: !st.showEq }),
      q: st.q, setQ: (e) => this.setState({ q: e && e.target ? e.target.value : '' }),
      identical: st.result === 'same', notIdentical: st.result !== 'same',
      treeRows, noMatch: treeRows.length === 0,
      selKind: selO ? selO.kind : selEqKind, selName: st.sel, selStatus: selO ? statusText(selO.status) : 'equal', selFg: sg[1], selBg: sg[2],
      hasChanges: !!(selO && selO.ch.length), selChanges: selO ? selO.ch.map(c => { const g = c[0] === '+' ? glyph('src') : (c[0] === '−' ? glyph('tgt') : glyph('diff')); return { g: c[0], gc: g[1], bg: g[2], label: c[1], detail: c[2] }; }) : [],
      selEqual: !selO, selHasDiff: !!selO, diffRows,
      prevDiff: () => moveSel(-1), nextDiff: () => moveSel(1),
      // migrate
      isMigrate: on('migrate'), dirOpts, dialOpts, chRows, scriptOpts, scriptLines,
      scriptMeta: stmtCount + ' statements' + (scr.pre.length ? ' + ' + scr.pre.length + (scr.pre.length === 1 ? ' pre-check' : ' pre-checks') : '') + ' · ' + { postgres: 'PostgreSQL', mysql: 'MySQL', mssql: 'SQL Server', sqlite: 'SQLite' }[st.dial],
      hasRisk: riskyOn > 0, riskLabel: riskyOn + ' risky ' + (riskyOn === 1 ? 'step' : 'steps'),
      copyLabel: st.copied ? 'Copied ✓' : 'Copy', copyScript: () => this.setState({ copied: true }), saveScript: () => this.setState({ copied: false }),
      scriptFoot,
      consoleOpen: on('migrate') && st.console, openConsole: () => this.setState({ console: true, confirm: false, typed: '', dial: 'postgres', dir: 'fwd' }), closeConsole: () => this.setState({ console: false, confirm: false }),
      runAll: () => this.setState({ confirm: true }), confirmOpen: st.confirm, cancelConfirm: () => this.setState({ confirm: false }),
      confTitle: 'Run ' + writes + ' write statements on production?', confRows, confWarnOn: true, confWarn: warnParts.join(' '),
      needName, typed: st.typed, setTyped: (e) => this.setState({ typed: e && e.target ? e.target.value : '' }), typedRing: st.typed ? (typedOk ? 'inset 0 0 0 1.5px #30d158' : 'inset 0 0 0 1.5px #ff453a') : 'none',
      runOkOp: typedOk ? 1 : 0.4, confOk: 'Run ' + writes + ' statements', doRun: () => { if (typedOk) this.setState({ scene: 'after', after: 'stale', console: false, confirm: false }); },
      // after
      isAfter: on('after'), abTitle: ab.abTitle, abText: ab.abText, abBg: ab.abBg, abRing: ab.abRing, abDot: ab.abDot, abBtn: ab.abBtn,
      hasErrBox: st.after === 'failed', errBox: 'ERROR:  column "email" of relation "customers" contains null values\nSTATEMENT:  ALTER TABLE public.customers ALTER COLUMN email SET NOT NULL;\n-- the pre-check returned no_email = 3: fix those rows, or untick this change',
      listOp: st.after === 'stale' ? 0.6 : 1, afterRows, profiles,
      saveForm: !st.saved, profName: st.profName, setProfName: (e) => this.setState({ profName: e && e.target ? e.target.value : '' }),
      profOpts: [popt('profOpts', 'Keep the compare and ignore options'), popt('profCmdK', 'Show in ⌘K')], saveProfile: () => this.setState({ saved: true })
    };
  }
}'''

build('DataTrip — schema compare', MAIN, JS, '/home/claude/canvas/project/SchemaCompare.dc.html')
