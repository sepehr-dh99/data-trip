from kit import *

# Board Z · ERD — schema diagram (read-only).
# Canvas: 1028 × ~588 px. World coordinates are scaled by `zoom` and offset by `pan`.

MENU = 'padding:5px;border-radius:14px;background:rgba(48,48,54,.96);box-shadow:inset 0 1px 0 rgba(255,255,255,.12),inset 0 0 0 .5px rgba(255,255,255,.08),0 16px 40px rgba(0,0,0,.5)'
ITEM = 'width:100%;display:flex;align-items:center;gap:9px;height:28px;padding:0 10px;border:0;border-radius:9px;text-align:left;font-size:12.5px'
TB = 'height:28px;flex-shrink:0;white-space:nowrap;padding:0 10px;border:0;border-radius:999px;font-size:12px;display:flex;align-items:center;gap:6px'
CHIP = 'height:24px;padding:0 10px;border:0;border-radius:999px;font-size:11.5px'

SIDE_MENU = '''<sc-if value="{{ctxOpen}}" hint-placeholder-val="{{false}}">
<div role="menu" aria-label="{{ctxTitle}}" style="position:absolute;left:30px;top:{{ctxTop}};z-index:9;width:238px;''' + MENU + '''">
<div style="padding:4px 10px 6px;font-size:11px;color:#8e8e96">{{ctxTitle}}</div>
<sc-for list="{{ctxItems}}" as="i" hint-placeholder-count="6">
<sc-if value="{{i.sep}}" hint-placeholder-val="{{false}}"><div style="height:1px;margin:4px 8px;background:rgba(255,255,255,.1)"></div></sc-if>
<sc-if value="{{i.item}}" hint-placeholder-val="{{true}}"><button role="menuitem" class="hov" onClick="{{i.go}}" style="''' + ITEM + ''';background:{{i.bg}};color:{{i.fg}};font-weight:{{i.w}}"><span style="flex:1">{{i.label}}</span><sc-if value="{{i.isNew}}" hint-placeholder-val="{{false}}"><span style="height:16px;padding:0 6px;border-radius:5px;background:rgba(255,26,60,.2);color:#ff9aab;font-size:9.5px;font-weight:700;letter-spacing:.04em;display:flex;align-items:center">NEW</span></sc-if><span style="color:#8e8e96;font-size:11.5px">{{i.hint}}</span></button></sc-if>
</sc-for>
</div>
</sc-if>
'''

TABS = '''<div style="height:44px;flex-shrink:0;display:flex;align-items:center;gap:4px;padding:0 10px;border-bottom:1px solid rgba(255,255,255,.06)">
<span style="height:30px;padding:0 12px;border-radius:999px;display:flex;align-items:center;font-size:12.5px;color:#9a9aa2">Console 1</span>
<span style="height:30px;padding:0 12px;border-radius:999px;background:rgba(255,255,255,.12);box-shadow:inset 0 1px 0 rgba(255,255,255,.08);display:flex;align-items:center;gap:7px;font-size:12.5px;font-weight:600"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#ff7088" stroke-width="2" aria-hidden="true"><rect x="2" y="3" width="8" height="7" rx="1.5"/><rect x="14" y="14" width="8" height="7" rx="1.5"/><path d="M10 6.5h3a2 2 0 0 1 2 2V14"/></svg>{{tabTitle}}<span style="font-weight:400;color:#8e8e96;font-size:12px">{{tabSub}}</span></span>
<sc-for list="{{extraTabs}}" as="t" hint-placeholder-count="1"><span style="height:30px;padding:0 12px;border-radius:999px;display:flex;align-items:center;gap:6px;font-size:12.5px;color:#9a9aa2"><span style="font-size:11px">▦</span>{{t}}</span></sc-for>
<div style="flex:1"></div>
<span style="font-size:11.5px;color:#8e8e96;white-space:nowrap">{{countLabel}}</span><span style="width:1px;height:14px;background:rgba(255,255,255,.12);margin:0 6px"></span><span style="font-size:11.5px;color:#6e6e76;white-space:nowrap">{{savedNote}}</span>
</div>
<div style="height:42px;flex-shrink:0;display:flex;align-items:center;gap:6px;padding:0 10px;border-bottom:1px solid rgba(255,255,255,.06);white-space:nowrap">
<span style="width:18px;height:18px;border-radius:5px;background:#8e44c4;color:#fff;font-size:8px;font-weight:700;display:flex;align-items:center;justify-content:center">PG</span>
<span style="font-size:12px;font-weight:600;white-space:nowrap">Payment Production</span>
<span style="height:16px;padding:0 6px;border-radius:5px;background:rgba(255,26,60,.22);box-shadow:inset 0 0 0 1px rgba(255,26,60,.5);color:#fff;font-size:9.5px;font-weight:700;letter-spacing:.04em;display:flex;align-items:center">PROD</span>
<span style="color:#6e6e76">›</span><span style="font-size:12px">payments</span><span style="color:#6e6e76">›</span><span title="{{scopeTip}}" style="font-size:12px;color:#c8c8d0">{{scopeLabel}}</span>
<div style="flex:1"></div>
<label style="width:128px;flex-shrink:0;display:flex;align-items:center;gap:6px;height:28px;padding:0 10px;border-radius:999px;background:rgba(118,118,128,.2);color:#9a9aa2"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg><input aria-label="Find table" value="{{find}}" onInput="{{setFind}}" placeholder="Find table  ⌘F" style="border:0;background:transparent;outline:0;font:inherit;font-size:12px;width:100%;color:#f2f2f5"></label>
''' + SEGCTL('colModes', 'Columns') + '''
<button class="pill" aria-pressed="{{colorOn}}" onClick="{{toggleColor}}" style="''' + TB + ''';background:{{colorBg}};color:{{colorFg}}"><span style="display:flex;gap:2px"><span style="width:6px;height:6px;border-radius:50%;background:#8fb4ff"></span><span style="width:6px;height:6px;border-radius:50%;background:#ffc56b"></span><span style="width:6px;height:6px;border-radius:50%;background:#6ee08f"></span></span>Color</button>
<button class="pill" aria-pressed="{{groupOn}}" onClick="{{toggleGroup}}" style="''' + TB + ''';background:{{groupBg}};color:{{groupFg}}">▢ Group</button>
<button class="pill" onClick="{{autoLayout}}" style="''' + TB + ''';background:rgba(118,118,128,.24);color:#f2f2f5">Auto layout</button>
<button class="pill" onClick="{{toggleExport}}" style="''' + TB + ''';background:{{exportBg}};color:#f2f2f5">Export ▾</button>
</div>
'''

# The diagram canvas (shared by all scenes).
CANVAS = '''<div onMouseDown="{{bgDown}}" onMouseMove="{{move}}" onMouseUp="{{up}}" onMouseLeave="{{up}}" onClick="{{bgClick}}" style="flex:1;min-width:0;position:relative;overflow:hidden;cursor:{{cursor}};background-color:rgba(10,10,14,.35);background-image:radial-gradient(rgba(255,255,255,.07) 1px,transparent 1px);background-size:{{gridSize}};background-position:{{gridPos}}">
<div style="position:absolute;left:0;top:0;transform-origin:0 0;transform:{{xform}}">
<sc-for list="{{frames}}" as="f" hint-placeholder-count="3"><div style="position:absolute;left:{{f.x}};top:{{f.y}};width:{{f.w}};height:{{f.h}};border-radius:18px;background:{{f.bg}};box-shadow:inset 0 0 0 1px {{f.ring}}"><span style="position:absolute;left:12px;top:-22px;font-size:12px;font-weight:600;color:{{f.fg}}">{{f.label}}</span></div></sc-for>
<sc-for list="{{edges}}" as="e" hint-placeholder-count="12"><svg width="1" height="1" style="position:absolute;left:0;top:0;overflow:visible;pointer-events:none" aria-hidden="true"><path d="{{e.d}}" fill="none" stroke="{{e.col}}" stroke-width="{{e.sw}}"/><path d="{{e.marks}}" fill="none" stroke="{{e.col}}" stroke-width="1.5" stroke-linecap="round"/><circle cx="{{e.c1x}}" cy="{{e.c1y}}" r="{{e.c1r}}" fill="#1c1b22" stroke="{{e.col}}" stroke-width="1.5"/><circle cx="{{e.c2x}}" cy="{{e.c2y}}" r="{{e.c2r}}" fill="#1c1b22" stroke="{{e.col}}" stroke-width="1.5"/><path d="{{e.d}}" fill="none" stroke="transparent" stroke-width="12" style="pointer-events:stroke;cursor:pointer" onMouseEnter="{{e.enter}}" onClick="{{e.pick}}"/></svg></sc-for>
<sc-for list="{{cards}}" as="c" hint-placeholder-count="13">
<div onContextMenu="{{c.ctx}}" style="position:absolute;left:{{c.x}};top:{{c.y}};width:{{c.w}};opacity:{{c.op}};border-radius:10px;background:rgba(34,33,40,.94);box-shadow:{{c.ring}};overflow:hidden">
<div onMouseDown="{{c.down}}" onClick="{{c.pick}}" onDoubleClick="{{c.dbl}}" title="Drag to move · double-click to open data · right-click for more" style="height:28px;display:flex;align-items:center;gap:6px;padding:0 6px 0 9px;background:{{c.hbg}};box-shadow:inset 0 -1px 0 rgba(255,255,255,.07),inset 3px 0 0 {{c.stripe}};cursor:grab">
<span style="font-size:11px;color:{{c.sc}}">▦</span>
<span style="flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-size:12px;font-weight:600"><span style="font-weight:400;color:#8e8e96">{{c.prefix}}</span>{{c.name}}</span>
<sc-if value="{{c.hasMore}}" hint-placeholder-val="{{false}}"><button onClick="{{c.addMore}}" title="{{c.moreTip}}" style="height:18px;padding:0 6px;border:0;border-radius:999px;background:rgba(255,26,60,.2);color:#ff9aab;font-size:10.5px;font-weight:600">{{c.more}}</button></sc-if>
<span style="font-size:10.5px;color:#6e6e76">{{c.meta}}</span>
<button aria-label="{{c.chevTip}}" onClick="{{c.toggle}}" style="width:18px;height:18px;border:0;border-radius:5px;background:transparent;color:#8e8e96;font-size:9px;padding:0">{{c.chev}}</button>
</div>
<sc-for list="{{c.rows}}" as="r" hint-placeholder-count="6"><div onClick="{{r.pick}}" class="mono" style="height:18px;display:flex;align-items:center;gap:4px;padding:0 8px 0 6px;font-size:11px;background:{{r.bg}};cursor:pointer">
<span style="width:17px;flex-shrink:0;font-size:8.5px;font-weight:700;color:{{r.k1c}}">{{r.k1}}</span><span style="width:15px;flex-shrink:0;font-size:8.5px;font-weight:700;color:#8fb4ff">{{r.k2}}</span>
<span style="flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:{{r.fg}};font-weight:{{r.w}}">{{r.name}}</span>
<span style="color:{{r.tc}};font-size:10.5px;white-space:nowrap">{{r.type}}</span>
</div></sc-for>
<sc-if value="{{c.hasHidden}}" hint-placeholder-val="{{false}}"><div style="height:18px;display:flex;align-items:center;padding:0 10px 0 27px;font-size:10.5px;color:#6e6e76">{{c.hidden}}</div></sc-if>
<div style="height:6px"></div>
</div>
</sc-for>
</div>

<sc-if value="{{hasBanner}}" hint-placeholder-val="{{false}}">
<div role="status" style="position:absolute;left:12px;right:12px;top:{{bannerTop}};z-index:12;display:flex;align-items:center;gap:10px;padding:9px 12px;border-radius:12px;background:{{bannerBg}};box-shadow:inset 0 0 0 1px {{bannerRing}};backdrop-filter:blur(20px);font-size:12px;line-height:17px">
<span style="width:8px;height:8px;border-radius:50%;flex-shrink:0;background:{{bannerDot}}"></span><div style="flex:1"><b style="font-weight:600">{{bannerTitle}}</b> <span style="color:#c8c8d0">{{bannerText}}</span></div>
<sc-if value="{{bannerRetry}}" hint-placeholder-val="{{false}}"><button class="pill" onClick="{{retry}}" style="''' + BTN + ''';height:26px">Retry</button></sc-if>
</div>
</sc-if>

<sc-if value="{{loading}}" hint-placeholder-val="{{false}}">
<div style="position:absolute;inset:0;z-index:11;display:flex;align-items:center;justify-content:center;background:rgba(14,14,18,.35)">
<div role="status" style="width:360px;padding:18px 20px;display:flex;flex-direction:column;gap:9px;''' + POP + '''">
<div style="font-weight:600">Reading the catalog of payments…</div>
<sc-for list="{{loadSteps}}" as="s" hint-placeholder-count="5"><div style="display:flex;align-items:center;gap:9px;font-size:12px"><span style="width:14px;text-align:center;color:{{s.c}}">{{s.g}}</span><span style="flex:1;color:{{s.fg}}">{{s.label}}</span><span style="color:#8e8e96;font-size:11.5px">{{s.meta}}</span></div></sc-for>
<div style="height:4px;border-radius:2px;background:rgba(255,255,255,.08);overflow:hidden"><div style="width:62%;height:100%;background:#FF1A3C"></div></div>
<div style="display:flex;justify-content:space-between;align-items:center"><span style="font-size:11.5px;color:#8e8e96">Read-only catalog queries · 0.8 s</span><button class="pill" style="''' + BTN + ''';height:26px">Cancel</button></div>
</div>
</div>
</sc-if>

<sc-if value="{{hasChips}}" hint-placeholder-val="{{true}}">
<div style="position:absolute;left:12px;top:{{chipsTop}};z-index:13;display:flex;gap:6px;align-items:center;flex-wrap:wrap;max-width:820px">
<span style="font-size:11px;color:#8e8e96">{{chipsLabel}}</span>
<sc-for list="{{chips}}" as="g" hint-placeholder-count="4"><button class="pill" onClick="{{g.go}}" style="''' + CHIP + ''';background:{{g.bg}};color:{{g.fg}};box-shadow:{{g.ring}}">{{g.label}}</button></sc-for>
<span style="width:8px"></span>
<span style="font-size:11px;color:#8e8e96">{{chips2Label}}</span>
<sc-for list="{{chips2}}" as="g" hint-placeholder-count="4"><button class="pill" onClick="{{g.go}}" style="''' + CHIP + ''';background:{{g.bg}};color:{{g.fg}};box-shadow:{{g.ring}}">{{g.label}}</button></sc-for>
</div>
</sc-if>

<sc-if value="{{showLegend}}" hint-placeholder-val="{{true}}">
<div style="position:absolute;left:12px;bottom:12px;z-index:10;display:flex;align-items:center;gap:12px;height:30px;padding:0 12px;border-radius:999px;background:rgba(48,48,54,.82);backdrop-filter:blur(20px);box-shadow:inset 0 1px 0 rgba(255,255,255,.1);font-size:11px;color:#a6a6ae">
<span><b style="color:#ffc56b;font-size:9px">PK</b> primary</span><span><b style="color:#8fb4ff;font-size:9px">FK</b> foreign</span><span><b style="color:#d9a6ff;font-size:9px">UQ</b> unique</span><span><b style="color:#a6a6ae;font-size:9px">IX</b> indexed</span><span><span class="mono">?</span> nullable</span>
<svg width="34" height="12" viewBox="0 0 34 12" aria-hidden="true"><path d="M2 6h30M26 6l6-5M26 6l6 5M5 1v10M9 1v10" stroke="#c8c8d0" stroke-width="1.3" fill="none"/></svg><span>one → many</span>
<svg width="34" height="12" viewBox="0 0 34 12" aria-hidden="true"><path d="M2 6h22M26 6h6M5 1v10" stroke="#c8c8d0" stroke-width="1.3" fill="none"/><circle cx="10.5" cy="6" r="3" fill="#2a2930" stroke="#c8c8d0" stroke-width="1.3"/><path d="M28 1v10" stroke="#c8c8d0" stroke-width="1.3"/></svg><span>optional</span>
</div>
</sc-if>

<div style="position:absolute;right:12px;bottom:12px;z-index:10;display:flex;flex-direction:column;align-items:flex-end;gap:8px">
<sc-if value="{{showMm}}" hint-placeholder-val="{{true}}"><div aria-label="Minimap" style="position:relative;width:{{mmW}};height:{{mmH}};border-radius:10px;background:rgba(30,30,36,.85);box-shadow:inset 0 0 0 1px rgba(255,255,255,.08);overflow:hidden">
<sc-for list="{{mm}}" as="m" hint-placeholder-count="13"><span style="position:absolute;left:{{m.x}};top:{{m.y}};width:{{m.w}};height:{{m.h}};border-radius:2px;background:{{m.c}}"></span></sc-for>
<span style="position:absolute;left:{{vpX}};top:{{vpY}};width:{{vpW}};height:{{vpH}};border-radius:3px;box-shadow:inset 0 0 0 1.5px rgba(255,26,60,.8);background:rgba(255,26,60,.06)"></span>
</div></sc-if>
<div style="display:flex;align-items:center;gap:2px;height:32px;padding:0 4px;border-radius:999px;background:rgba(48,48,54,.85);backdrop-filter:blur(20px);box-shadow:inset 0 1px 0 rgba(255,255,255,.1)">
<button aria-label="Zoom out" onClick="{{zoomOut}}" class="hov" style="width:26px;height:26px;border:0;border-radius:50%;background:transparent;color:#f2f2f5">−</button>
<span style="width:44px;text-align:center;font-size:11.5px;color:#c8c8d0">{{zoomLabel}}</span>
<button aria-label="Zoom in" onClick="{{zoomIn}}" class="hov" style="width:26px;height:26px;border:0;border-radius:50%;background:transparent;color:#f2f2f5">+</button>
<button onClick="{{fitNow}}" class="hov" style="height:26px;padding:0 10px;border:0;border-radius:999px;background:transparent;color:#f2f2f5;font-size:11.5px">Fit</button>
</div>
</div>

<sc-if value="{{tipOpen}}" hint-placeholder-val="{{false}}">
<div role="tooltip" style="position:absolute;left:{{tipX}};top:{{tipY}};z-index:20;width:300px;padding:12px 14px;display:flex;flex-direction:column;gap:7px;''' + POP + ''';border-radius:14px;font-size:12px">
<div class="mono" style="font-size:12px;font-weight:600;color:#f2f2f5">{{tipName}}</div>
<div class="mono" style="font-size:11.5px;color:#c8c8d0;line-height:17px">{{tipFrom}}<br>→ {{tipTo}}</div>
<div style="display:grid;grid-template-columns:auto 1fr;gap:3px 10px;font-size:11.5px"><span style="color:#8e8e96">Cardinality</span><span>{{tipCard}}</span><span style="color:#8e8e96">On delete</span><span style="color:{{tipDelC}}">{{tipDel}}</span><span style="color:#8e8e96">On update</span><span>{{tipUpd}}</span><span style="color:#8e8e96">Index</span><span style="color:{{tipIxC}}">{{tipIx}}</span></div>
<div style="display:flex;gap:6px"><button class="pill" onClick="{{copyJoin}}" style="''' + BTN + ''';height:24px;font-size:11.5px">{{joinLabel}}</button><button class="pill" onClick="{{tipDdl}}" style="''' + BTN + ''';height:24px;font-size:11.5px">Show DDL</button></div>
</div>
</sc-if>

<sc-if value="{{menuOpen}}" hint-placeholder-val="{{false}}">
<div role="menu" aria-label="Table actions" style="position:absolute;left:{{menuX}};top:{{menuY}};z-index:21;width:236px;''' + MENU + '''">
<div style="padding:4px 10px 6px;font-size:11px;color:#8e8e96">{{menuTitle}}</div>
<sc-for list="{{menuItems}}" as="i" hint-placeholder-count="9">
<sc-if value="{{i.sep}}" hint-placeholder-val="{{false}}"><div style="height:1px;margin:4px 8px;background:rgba(255,255,255,.1)"></div></sc-if>
<sc-if value="{{i.item}}" hint-placeholder-val="{{true}}"><button role="menuitem" class="hov" onClick="{{i.go}}" style="''' + ITEM + ''';background:transparent;color:{{i.fg}}"><span style="flex:1">{{i.label}}</span><span style="color:#8e8e96;font-size:11.5px">{{i.hint}}</span></button></sc-if>
</sc-for>
</div>
</sc-if>

<sc-if value="{{hasToast}}" hint-placeholder-val="{{false}}">
<div role="status" style="position:absolute;left:50%;bottom:58px;transform:translateX(-50%);z-index:22;display:flex;align-items:center;gap:10px;height:36px;padding:0 14px;border-radius:999px;background:rgba(48,48,54,.95);box-shadow:inset 0 1px 0 rgba(255,255,255,.12),0 14px 40px rgba(0,0,0,.5);font-size:12px;white-space:nowrap"><span style="width:7px;height:7px;border-radius:50%;background:#30d158"></span>{{toast}}</div>
</sc-if>

<sc-if value="{{bigPrompt}}" hint-placeholder-val="{{false}}">
<div style="position:absolute;inset:0;z-index:14;display:flex;align-items:center;justify-content:center;background:rgba(14,14,18,.55)">
<div style="width:420px;padding:20px 22px;display:flex;flex-direction:column;gap:10px;''' + POP + ''';border-radius:20px">
<div style="font-size:15px;font-weight:600">240 tables is a lot to draw at once</div>
<div style="font-size:12.5px;color:#c8c8d0;line-height:19px">Start from one table and add its related tables level by level, or tick tables in the list. You can still draw everything — cards collapse to key columns and lines are bundled.</div>
<div style="display:flex;flex-direction:column;gap:2px;padding:6px;border-radius:12px;background:rgba(255,255,255,.04)">
<sc-for list="{{bigPicks}}" as="b" hint-placeholder-count="4"><button class="hov" onClick="{{b.go}}" style="display:flex;align-items:center;gap:10px;height:30px;padding:0 10px;border:0;border-radius:8px;background:transparent;color:#f2f2f5;text-align:left;font-size:12.5px"><span class="mono" style="flex:1">{{b.name}}</span><span style="font-size:11px;color:#8e8e96">{{b.meta}}</span></button></sc-for>
</div>
<div style="display:flex;gap:8px;justify-content:flex-end"><button class="pill" onClick="{{bigAll}}" style="''' + BTN + ''';height:30px">Draw all 240 (keys only)</button><button onClick="{{bigStart}}" style="''' + BTN_PRI + ''';height:30px">Start from refunds</button></div>
</div>
</div>
</sc-if>
</div>
'''

LARGE_PANEL = '''<sc-if value="{{isLarge}}" hint-placeholder-val="{{false}}">
<aside aria-label="Tables" style="width:250px;flex-shrink:0;display:flex;flex-direction:column;border-right:1px solid rgba(255,255,255,.07);background:rgba(24,23,30,.55)">
<div style="padding:10px 12px 8px;display:flex;flex-direction:column;gap:8px;border-bottom:1px solid rgba(255,255,255,.06)">
<div style="display:flex;align-items:center;gap:8px;font-size:12px"><span style="color:#8e8e96">Start from</span><span class="mono" style="height:24px;padding:0 10px;border-radius:8px;background:rgba(255,26,60,.16);color:#ff9aab;display:flex;align-items:center;font-size:11.5px">{{focusName}}</span></div>
<div style="display:flex;align-items:center;gap:8px;font-size:12px"><span style="color:#8e8e96;flex:1;white-space:nowrap">Related</span>''' + SEGCTL('levelOpts', 'Levels') + '''</div>
<label style="display:flex;align-items:center;gap:6px;height:28px;padding:0 10px;border-radius:999px;background:rgba(118,118,128,.2);color:#9a9aa2"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg><input aria-label="Filter tables" value="{{q}}" onInput="{{setQ}}" placeholder="Filter tables" style="border:0;background:transparent;outline:0;font:inherit;font-size:12px;width:100%;color:#f2f2f5"></label>
</div>
<div style="flex:1;min-height:0;overflow:auto;padding:6px">
<sc-for list="{{tlist}}" as="t" hint-placeholder-count="14">
<sc-if value="{{t.isGroup}}" hint-placeholder-val="{{false}}"><div style="display:flex;align-items:center;gap:7px;height:26px;padding:0 8px;font-size:11px;font-weight:600;letter-spacing:.04em;text-transform:uppercase;color:#9a9aa2"><span style="width:8px;height:8px;border-radius:50%;background:{{t.dot}}"></span><span style="flex:1">{{t.name}}</span><span style="font-weight:500;letter-spacing:0;text-transform:none;color:#6e6e76">{{t.meta}}</span></div></sc-if>
<sc-if value="{{t.isNote}}" hint-placeholder-val="{{false}}"><div style="height:24px;display:flex;align-items:center;padding:0 8px 0 31px;font-size:11.5px;color:#6e6e76">{{t.name}}</div></sc-if>
<sc-if value="{{t.isRow}}" hint-placeholder-val="{{true}}"><div class="tr" style="display:flex;align-items:center;gap:8px;height:26px;padding:0 8px;border-radius:8px;background:{{t.bg}}"><button role="checkbox" aria-checked="{{t.on}}" aria-label="Show on diagram" onClick="{{t.toggle}}" style="border:0;background:transparent;padding:0;display:flex">''' + CHK('t.chk') + '''</button><span class="mono" style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12px;color:{{t.fg}}">{{t.name}}</span><span style="font-size:10.5px;color:{{t.dc}}">{{t.dist}}</span><button title="Start from this table" aria-label="Start from {{t.name}}" onClick="{{t.focus}}" class="hov" style="width:20px;height:20px;border:0;border-radius:6px;background:transparent;color:{{t.fc}};font-size:12px;padding:0">⌖</button></div></sc-if>
</sc-for>
</div>
<div style="padding:8px 12px;border-top:1px solid rgba(255,255,255,.06);display:flex;flex-direction:column;gap:6px">
<div style="font-size:11.5px;color:#8e8e96">{{shownNote}}</div>
<button class="pill" onClick="{{toggleBig}}" style="''' + CHIP + ''';align-self:flex-start;background:{{bigBg}};color:{{bigFg}}">{{bigLabel}}</button>
</div>
</aside>
</sc-if>
'''

EXPORT_PANEL = '''<sc-if value="{{isExport}}" hint-placeholder-val="{{false}}">
<aside aria-label="Export diagram" style="width:360px;flex-shrink:0;display:flex;flex-direction:column;border-left:1px solid rgba(255,255,255,.08);background:rgba(30,29,36,.7)">
<div style="padding:12px 14px 8px;display:flex;align-items:center;gap:8px"><span style="font-weight:600">Export diagram</span><span style="font-size:11.5px;color:#8e8e96">{{exportScope}}</span></div>
<div style="display:flex;flex-wrap:wrap;gap:4px;padding:0 14px 8px">
<sc-for list="{{fmts}}" as="f" hint-placeholder-count="5"><button class="pill" onClick="{{f.go}}" style="height:26px;padding:0 10px;border:0;border-radius:999px;font-size:12px;background:{{f.bg}};color:{{f.fg}};font-weight:{{f.w}}">{{f.label}}</button></sc-for>
</div>
<div style="display:flex;flex-wrap:wrap;gap:10px 14px;padding:0 14px 10px;font-size:12px">
<sc-for list="{{exOpts}}" as="o" hint-placeholder-count="3"><button role="checkbox" aria-checked="{{o.on}}" onClick="{{o.go}}" style="display:flex;align-items:center;gap:7px;border:0;background:transparent;padding:0;color:#e8e8ec;font-size:12px">''' + CHK('o.chk') + '''{{o.label}}</button></sc-for>
</div>
<sc-if value="{{isText}}" hint-placeholder-val="{{true}}">
<pre class="mono" style="flex:1;min-height:0;margin:0 14px;padding:10px 12px;border-radius:12px;background:rgba(0,0,0,.32);font-size:11px;line-height:16px;color:#e8e8ec;white-space:pre;overflow:auto">{{exportText}}</pre>
</sc-if>
<sc-if value="{{isImage}}" hint-placeholder-val="{{false}}">
<div style="flex:1;min-height:0;margin:0 14px;border-radius:12px;background:{{imgBg}};box-shadow:inset 0 0 0 1px rgba(255,255,255,.08);position:relative;overflow:hidden">
<sc-for list="{{thumb}}" as="m" hint-placeholder-count="13"><span style="position:absolute;left:{{m.x}};top:{{m.y}};width:{{m.w}};height:{{m.h}};border-radius:3px;background:{{m.c}};box-shadow:inset 0 3px 0 {{m.s}}"></span></sc-for>
<span style="position:absolute;right:10px;bottom:8px;font-size:11px;color:#8e8e96">{{imgMeta}}</span>
</div>
</sc-if>
<div style="padding:6px 14px 0;font-size:11px;color:#8e8e96;line-height:15px">{{exportNote}}</div>
<div style="padding:8px 14px 10px;display:flex;gap:8px;justify-content:flex-end;align-items:center"><button class="pill" onClick="{{doCopy}}" style="''' + BTN + '''">{{copyLabel}}</button><button onClick="{{doSave}}" style="''' + BTN_PRI + '''">{{saveLabel}}</button></div>
<div style="margin:0 14px 14px;padding:10px 12px;border-radius:12px;background:rgba(255,255,255,.04);display:flex;flex-direction:column;gap:7px">
<div style="display:flex;align-items:center;gap:8px"><span style="font-weight:600;font-size:12.5px">Layout</span><span style="font-size:11.5px;color:#6ee08f">{{layoutState}}</span></div>
<div style="font-size:11.5px;color:#a6a6ae;line-height:16px">{{layoutText}}</div>
<div style="display:flex;gap:6px;flex-wrap:wrap"><button class="pill" onClick="{{autoLayout}}" style="''' + BTN + ''';height:26px;font-size:11.5px">Reset to auto layout</button><button class="pill" onClick="{{applyStage}}" style="''' + BTN + ''';height:26px;font-size:11.5px">{{applyStageLabel}}</button></div>
</div>
</aside>
</sc-if>
'''

PALETTE = '''<sc-if value="{{palOpen}}" hint-placeholder-val="{{false}}">
<div style="position:absolute;inset:0;z-index:40;background:rgba(6,6,10,.35);display:flex;justify-content:center;align-items:flex-start;padding-top:70px">
<div role="dialog" aria-label="Command palette" style="width:560px;display:flex;flex-direction:column;border-radius:16px;background:rgba(48,48,54,.94);backdrop-filter:blur(24px);box-shadow:inset 0 1px 0 rgba(255,255,255,.12),0 30px 80px rgba(0,0,0,.6);overflow:hidden">
<div style="display:flex;align-items:center;gap:10px;height:48px;padding:0 16px;border-bottom:1px solid rgba(255,255,255,.1)"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#9a9aa2" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg><span style="font-size:14px">diagram</span><span style="width:1.5px;height:18px;background:#FF1A3C"></span></div>
<div style="padding:6px">
<sc-for list="{{palRows}}" as="p" hint-placeholder-count="6">
<sc-if value="{{p.isGroup}}" hint-placeholder-val="{{false}}"><div style="padding:6px 10px 2px;color:#8e8e96;font-size:10.5px;font-weight:600;letter-spacing:.05em;text-transform:uppercase">{{p.label}}</div></sc-if>
<sc-if value="{{p.isRow}}" hint-placeholder-val="{{true}}"><button onClick="{{p.go}}" style="width:100%;display:flex;align-items:center;gap:10px;height:32px;padding:0 10px;border:0;border-radius:8px;background:{{p.bg}};color:#f2f2f5;text-align:left;font-size:13px"><span style="color:#a6a6ae;width:16px">{{p.ico}}</span><span style="flex:1">{{p.label}}<span style="margin-left:8px;color:#8e8e96;font-size:12px">{{p.detail}}</span></span><span style="color:#8e8e96;font-size:11.5px">{{p.hint}}</span></button></sc-if>
</sc-for>
</div>
<div style="display:flex;gap:14px;height:30px;align-items:center;padding:0 14px;border-top:1px solid rgba(255,255,255,.1);color:#8e8e96;font-size:11px"><span>↵ open</span><span>↑↓ move</span><span>esc close</span></div>
</div>
</div>
</sc-if>
'''

MAIN = (section_open('Z · ERD — schema diagram', 4)
        + TABS
        + '<div style="flex:1;min-height:0;display:flex;position:relative">'
        + LARGE_PANEL + CANVAS + EXPORT_PANEL
        + '</div>' + PALETTE + SECTION_CLOSE)

JS = r'''class Component extends DCLogic {
  constructor(p) {
    super(p);
    this.state = Object.assign({ scene: 'open' }, this.sceneDefaults('open'));
  }
''' + JS_HELPERS + JS_KIT + r'''
  sceneDefaults(s) {
    const base = { entry: 'db', ctx: true, pal: false, load: 'ready', openSet: 'all', cols: 'all', color: true, group: false, collapsed: {}, pos: {}, view: null, drag: null, panning: null, selCol: null, hoverEdge: null, menuT: null, selT: null, toast: '', tabs: [], find: '', focus: 'refunds', levels: 1, added: {}, removed: {}, q: '', big: false, fmt: 'mermaid', types: true, scale2: true, transparent: false, copied: false, savedAt: '14:32', exportOpen: false, applied: false };
    if (s === 'large') return Object.assign(base, { cols: 'keys', ctx: false });
    if (s === 'interact') return Object.assign(base, { ctx: false, selCol: 'credit_notes.invoice_id', hoverEdge: 'f9' });
    if (s === 'export') return Object.assign(base, { ctx: false, exportOpen: true });
    return base;
  }
  // ---------------------------------------------------------------- model
  model() {
    if (this._m) return this._m;
    const T = [
      ['merchants', 'public', [['id', 'bigint', 'P'], ['name', 'text', ''], ['mcc', 'char(4)', 'N'], ['country', 'char(2)', ''], ['created_at', 'timestamptz', '']]],
      ['payouts', 'public', [['id', 'bigint', 'P'], ['merchant_id', 'bigint', 'FI'], ['amount', 'numeric(14,2)', ''], ['arrival_date', 'date', ''], ['status', 'text', ''], ['legacy_ref', 'text', 'N']]],
      ['customers', 'public', [['id', 'bigint', 'P'], ['merchant_id', 'bigint', 'FI'], ['email', 'citext', 'UN'], ['name', 'text', 'N'], ['created_at', 'timestamptz', '']]],
      ['payment_methods', 'public', [['id', 'bigint', 'P'], ['customer_id', 'bigint', 'FI'], ['kind', 'text', ''], ['last4', 'char(4)', 'N'], ['fingerprint', 'text', 'U']]],
      ['checkout_sessions', 'public', [['id', 'uuid', 'P'], ['merchant_id', 'bigint', 'FI'], ['customer_id', 'bigint', 'FNI'], ['amount', 'numeric(12,2)', ''], ['currency', 'char(3)', ''], ['status', 'text', ''], ['expires_at', 'timestamptz', '']]],
      ['payments', 'public', [['id', 'bigint', 'P'], ['checkout_session_id', 'uuid', 'FUN'], ['merchant_id', 'bigint', 'FI'], ['customer_id', 'bigint', 'FN'], ['method_id', 'bigint', 'FNI'], ['amount', 'numeric(12,2)', ''], ['currency', 'char(3)', ''], ['status', 'payment_status', ''], ['captured_at', 'timestamptz', 'N'], ['created_at', 'timestamptz', 'I']]],
      ['payment_events', 'public', [['payment_id', 'bigint', 'PF'], ['seq', 'int', 'P'], ['kind', 'text', ''], ['payload', 'jsonb', ''], ['at', 'timestamptz', '']]],
      ['refunds', 'public', [['id', 'bigint', 'P'], ['payment_id', 'bigint', 'FI'], ['parent_refund_id', 'bigint', 'FN'], ['amount', 'numeric(12,2)', ''], ['reason', 'text', 'N'], ['created_at', 'timestamptz', '']]],
      ['disputes', 'public', [['id', 'bigint', 'P'], ['payment_id', 'bigint', 'FI'], ['status', 'text', ''], ['amount', 'numeric(12,2)', ''], ['opened_at', 'timestamptz', '']]],
      ['invoices', 'billing', [['id', 'bigint', 'P'], ['merchant_id', 'bigint', 'FI'], ['number', 'text', 'U'], ['period_start', 'date', ''], ['status', 'text', ''], ['total', 'numeric(14,2)', '']]],
      ['invoice_lines', 'billing', [['invoice_id', 'bigint', 'PF'], ['line_no', 'int', 'P'], ['payment_id', 'bigint', 'FNI'], ['description', 'text', ''], ['amount', 'numeric(12,2)', '']]],
      ['credit_notes', 'billing', [['id', 'bigint', 'P'], ['invoice_id', 'bigint', 'FI'], ['line_no', 'int', 'F'], ['amount', 'numeric(12,2)', ''], ['issued_at', 'timestamptz', '']]],
      ['entries', 'ledger', [['id', 'bigint', 'P'], ['payment_id', 'bigint', 'FNI'], ['refund_id', 'bigint', 'FNI'], ['account', 'text', ''], ['debit', 'numeric(14,2)', ''], ['credit', 'numeric(14,2)', ''], ['posted_at', 'timestamptz', '']]]
    ];
    const F = [
      ['f1', 'customers', ['merchant_id'], 'merchants', ['id'], 'RESTRICT', 'NO ACTION'],
      ['f2', 'payment_methods', ['customer_id'], 'customers', ['id'], 'CASCADE', 'NO ACTION'],
      ['f3', 'checkout_sessions', ['merchant_id'], 'merchants', ['id'], 'NO ACTION', 'NO ACTION'],
      ['f4', 'checkout_sessions', ['customer_id'], 'customers', ['id'], 'SET NULL', 'NO ACTION'],
      ['f5', 'payments', ['checkout_session_id'], 'checkout_sessions', ['id'], 'NO ACTION', 'NO ACTION'],
      ['f6', 'payments', ['merchant_id'], 'merchants', ['id'], 'RESTRICT', 'NO ACTION'],
      ['f7', 'payments', ['customer_id'], 'customers', ['id'], 'SET NULL', 'NO ACTION'],
      ['f8', 'payments', ['method_id'], 'payment_methods', ['id'], 'SET NULL', 'NO ACTION'],
      ['f9', 'refunds', ['payment_id'], 'payments', ['id'], 'RESTRICT', 'NO ACTION'],
      ['f10', 'refunds', ['parent_refund_id'], 'refunds', ['id'], 'NO ACTION', 'NO ACTION'],
      ['f11', 'payment_events', ['payment_id'], 'payments', ['id'], 'CASCADE', 'NO ACTION'],
      ['f12', 'disputes', ['payment_id'], 'payments', ['id'], 'RESTRICT', 'NO ACTION'],
      ['f13', 'payouts', ['merchant_id'], 'merchants', ['id'], 'RESTRICT', 'NO ACTION'],
      ['f14', 'invoices', ['merchant_id'], 'merchants', ['id'], 'RESTRICT', 'NO ACTION'],
      ['f15', 'invoice_lines', ['invoice_id'], 'invoices', ['id'], 'CASCADE', 'NO ACTION'],
      ['f16', 'invoice_lines', ['payment_id'], 'payments', ['id'], 'SET NULL', 'NO ACTION'],
      ['f17', 'credit_notes', ['invoice_id', 'line_no'], 'invoice_lines', ['invoice_id', 'line_no'], 'CASCADE', 'CASCADE'],
      ['f18', 'entries', ['payment_id'], 'payments', ['id'], 'RESTRICT', 'NO ACTION'],
      ['f19', 'entries', ['refund_id'], 'refunds', ['id'], 'RESTRICT', 'NO ACTION']
    ];
    const tables = {};
    T.forEach(t => { tables[t[0]] = { id: t[0], schema: t[1], cols: t[2].map(c => ({ name: c[0], type: c[1], pk: c[2].includes('P'), fk: c[2].includes('F'), uq: c[2].includes('U'), ix: c[2].includes('I'), nul: c[2].includes('N') })) }; });
    const fks = F.map(f => ({ id: f[0], from: f[1], cols: f[2], to: f[3], refCols: f[4], del: f[5], upd: f[6], name: f[1] + '_' + f[2].join('_') + '_fkey' }));
    fks.forEach(f => {
      const t = tables[f.from];
      f.nullable = f.cols.some(c => t.cols.find(x => x.name === c).nul);
      const c0 = t.cols.find(x => x.name === f.cols[0]);
      f.unique = f.cols.length === 1 && c0.uq;
      const pkCols = t.cols.filter(x => x.pk).map(x => x.name);
      f.indexed = c0.ix || c0.uq || pkCols[0] === f.cols[0];
      f.ixName = c0.uq ? f.from + '_' + f.cols[0] + '_key' : (pkCols[0] === f.cols[0] ? f.from + '_pkey' : (f.cols.length > 1 ? f.from + '_invoice_line_idx' : f.from + '_' + f.cols[0] + '_idx'));
    });
    const order = T.map(t => t[0]);
    const preset = { payouts: [40, 60], customers: [40, 218], payment_methods: [40, 376], merchants: [290, 60], checkout_sessions: [540, 300], payments: [790, 60], payment_events: [790, 308], refunds: [1040, 60], disputes: [1040, 236], invoices: [290, 560], invoice_lines: [540, 560], credit_notes: [790, 560], entries: [1040, 560] };
    const SC = { public: '#8fb4ff', billing: '#ffc56b', ledger: '#6ee08f' };
    this._m = { tables, fks, order, preset, SC };
    return this._m;
  }
  neighbors(id) {
    const out = new Set();
    this.model().fks.forEach(f => { if (f.from === id && f.to !== id) out.add(f.to); if (f.to === id && f.from !== id) out.add(f.from); });
    return out;
  }
  distances(start) {
    const d = {}; d[start] = 0; const q = [start];
    while (q.length) { const x = q.shift(); this.neighbors(x).forEach(n => { if (d[n] === undefined) { d[n] = d[x] + 1; q.push(n); } }); }
    return d;
  }
  // which tables are on the diagram
  visible() {
    const st = this.state, m = this.model();
    if (st.scene === 'open' && st.openSet === 'three') return ['payments', 'refunds', 'disputes'].concat(Object.keys(st.added).filter(k => st.added[k]));
    if (st.scene === 'large') {
      if (st.big && !st.bigGo) return [];
      const d = this.distances(st.focus);
      const lv = st.levels === 'all' ? 99 : st.levels;
      return m.order.filter(id => ((d[id] !== undefined && d[id] <= lv) || st.added[id]) && !st.removed[id]);
    }
    return m.order.slice();
  }
  // ---------------------------------------------------------------- geometry
  rowsOf(t) {
    const st = this.state;
    if (st.collapsed[t.id] || st.cols === 'names') return [];
    let cols = t.cols;
    if (st.cols === 'keys') cols = cols.filter(c => c.pk || c.fk || c.uq);
    return cols;
  }
  cardH(t) { return 34 + this.rowsOf(t).length * 18 + (this.hiddenCount(t) ? 18 : 0); }
  hiddenCount(t) { const st = this.state; if (st.collapsed[t.id] || st.cols !== 'keys') return 0; return t.cols.length - this.rowsOf(t).length; }
  layout(ids) {
    const st = this.state, m = this.model(), pos = {};
    if (st.scene === 'open' && st.load === 'nofk') {
      ids.forEach((id, i) => { pos[id] = [40 + (i % 5) * 250, 60 + Math.floor(i / 5) * 250]; });
    } else if (st.scene === 'large') {
      if (st.group) {
        // schema blocks, left to right; a grid of 2 columns inside each block
        let x = 40;
        ['public', 'billing', 'ledger'].forEach(s => {
          const inS = ids.filter(id => m.tables[id].schema === s);
          if (!inS.length) return;
          const ncol = inS.length > 3 ? 2 : 1;
          const colY = []; for (let i = 0; i < ncol; i++) colY.push(60);
          inS.forEach((id, i) => { const c = i % ncol; pos[id] = [x + c * 250, colY[c]]; colY[c] += this.cardH(m.tables[id]) + 30; });
          x += ncol * 250 + 40;
        });
      } else {
        const d = this.distances(st.focus);
        const byLv = {};
        ids.forEach(id => { const l = d[id] === undefined ? 9 : d[id]; (byLv[l] = byLv[l] || []).push(id); });
        let col = 0;
        Object.keys(byLv).map(Number).sort((a, b) => a - b).forEach(l => {
          const list = byLv[l].sort((a, b) => (m.tables[a].schema + a).localeCompare(m.tables[b].schema + b));
          for (let i = 0; i < list.length; i += 4) {
            let y = 60;
            list.slice(i, i + 4).forEach(id => { pos[id] = [40 + col * 250, y]; y += this.cardH(m.tables[id]) + 30; });
            col += 1;
          }
        });
      }
    } else {
      ids.forEach(id => { pos[id] = m.preset[id].slice(); });
    }
    ids.forEach(id => { if (st.pos[id]) pos[id] = st.pos[id].slice(); });
    return pos;
  }
  canvasSize() {
    const s = this.state.scene;
    return [s === 'large' ? 778 : (s === 'export' ? 668 : 1028), 588];
  }
  bounds(ids, pos) {
    const m = this.model();
    if (!ids.length) return [0, 0, 800, 500];
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    ids.forEach(id => { const p = pos[id]; x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0] + 200); y1 = Math.max(y1, p[1] + this.cardH(m.tables[id])); });
    return [x0, y0, x1, y1];
  }
  view(ids, pos) {
    const st = this.state;
    if (st.view) return st.view;
    const b = this.bounds(ids, pos), cs = this.canvasSize();
    const banner = st.scene === 'open' && (st.load === 'nofk' || st.load === 'partial');
    const padT = (st.scene === 'open' || st.scene === 'interact' ? 46 : 16) + (banner ? 44 : 0) + (st.group ? 24 : 0);
    const padB = st.scene === 'export' ? 54 : 50;
    const z = Math.min(1, Math.min((cs[0] - 40) / (b[2] - b[0]), (cs[1] - padT - padB) / (b[3] - b[1])));
    const zoom = Math.max(0.4, Math.floor(z * 100) / 100);
    return { zoom, panX: Math.round((cs[0] - (b[2] - b[0]) * zoom) / 2 - b[0] * zoom), panY: Math.round(padT + ((cs[1] - padT - padB) - (b[3] - b[1]) * zoom) / 2 - b[1] * zoom) };
  }
  colY(t, p, col) {
    const rows = this.rowsOf(t);
    const i = rows.findIndex(c => c.name === col);
    return i < 0 ? p[1] + 14 : p[1] + 28 + i * 18 + 9;
  }
  edgeGeom(f, pos) {
    const m = this.model(), W = 200;
    const a = m.tables[f.from], b = m.tables[f.to], pa = pos[f.from], pb = pos[f.to];
    const ys = f.cols.map(c => this.colY(a, pa, c)), yr = f.refCols.map(c => this.colY(b, pb, c));
    const ya = (Math.min.apply(null, ys) + Math.max.apply(null, ys)) / 2, yb = (Math.min.apply(null, yr) + Math.max.apply(null, yr)) / 2;
    let xa, xb, sa, sb, ctl;
    if (f.from === f.to) { xa = pa[0] + W; xb = xa; sa = 1; sb = 1; ctl = 46; }
    else if (pa[0] + W <= pb[0]) { xa = pa[0] + W; xb = pb[0]; sa = 1; sb = -1; ctl = Math.max(24, (xb - xa) / 2); }
    else if (pb[0] + W <= pa[0]) { xa = pa[0]; xb = pb[0] + W; sa = -1; sb = 1; ctl = Math.max(24, (xa - xb) / 2); }
    else { xa = pa[0]; xb = pb[0]; sa = -1; sb = -1; ctl = 50; }
    const r = (n) => Math.round(n * 10) / 10;
    let marks = '';
    // multi-column brackets
    const br = (x, s, list) => { if (list.length < 2) return x; const lo = Math.min.apply(null, list), hi = Math.max.apply(null, list); marks += 'M' + r(x) + ' ' + r(lo) + 'h' + (s * 5) + 'V' + r(hi) + 'h' + (-s * 5); return x + s * 5; };
    const ax = br(xa, sa, ys), bx = br(xb, sb, yr);
    const d = 'M' + r(ax) + ' ' + r(ya) + 'C' + r(ax + sa * ctl) + ' ' + r(ya) + ' ' + r(bx + sb * ctl) + ' ' + r(yb) + ' ' + r(bx) + ' ' + r(yb);
    const bar = (x, y) => 'M' + r(x) + ' ' + r(y - 5) + 'V' + r(y + 5);
    let c1 = [0, 0, 0], c2 = [0, 0, 0];
    // child end: many (crow's foot) or one (unique FK), always optional on that side
    if (f.unique) { marks += bar(ax + sa * 7, ya); c1 = [ax + sa * 14, ya, 3.2]; }
    else { const p = ax + sa * 12; marks += 'M' + r(p) + ' ' + r(ya) + 'L' + r(ax) + ' ' + r(ya - 5.5) + 'M' + r(p) + ' ' + r(ya) + 'L' + r(ax) + ' ' + r(ya + 5.5); c1 = [ax + sa * 17, ya, 3.2]; }
    // parent end: exactly one (NOT NULL FK) or zero-or-one (nullable FK)
    marks += bar(bx + sb * 6, yb);
    if (f.nullable) c2 = [bx + sb * 13.5, yb, 3.2]; else marks += bar(bx + sb * 11, yb);
    // midpoint of the bezier (t = .5)
    const mx = (ax + 3 * (ax + sa * ctl) + 3 * (bx + sb * ctl) + bx) / 8, my = (ya + yb) / 2;
    return { d, marks, c1, c2, mx, my };
  }
  pathSet() {
    const st = this.state, m = this.model();
    const edges = new Set(), cols = new Set();
    if (!st.selCol) return null;
    const [t0, c0] = st.selCol.split('.');
    cols.add(st.selCol);
    const up = (t, c, seen) => {
      m.fks.forEach(f => {
        if (f.from !== t || !f.cols.includes(c) || seen.has(f.id)) return;
        seen.add(f.id); edges.add(f.id);
        f.cols.forEach(x => cols.add(f.from + '.' + x));
        f.refCols.forEach(x => { cols.add(f.to + '.' + x); up(f.to, x, seen); });
      });
    };
    up(t0, c0, new Set());
    m.fks.forEach(f => { if (f.to === t0 && f.refCols.includes(c0)) { edges.add(f.id); f.cols.forEach(x => cols.add(f.from + '.' + x)); f.refCols.forEach(x => cols.add(f.to + '.' + x)); } });
    return { edges, cols };
  }
  short(type) { return type; }
  // ---------------------------------------------------------------- export text
  exportText(ids) {
    const st = this.state, m = this.model(), fmt = st.fmt;
    const tabs = ids.map(id => m.tables[id]);
    const fks = m.fks.filter(f => ids.includes(f.from) && ids.includes(f.to));
    const colsOf = (t) => st.cols === 'keys' ? t.cols.filter(c => c.pk || c.fk || c.uq) : t.cols;
    if (fmt === 'mermaid') {
      const nm = (t) => t.schema === 'public' ? t.id : t.schema + '_' + t.id;
      const out = ['erDiagram'];
      tabs.forEach(t => {
        out.push('    ' + nm(t) + ' {');
        colsOf(t).forEach(c => {
          const k = [c.pk ? 'PK' : '', c.fk ? 'FK' : '', c.uq ? 'UK' : ''].filter(Boolean).join(', ');
          const ty = c.type.replace(/\(\d+,\d+\)/, '');
          out.push('        ' + (st.types ? ty : 'col') + ' ' + c.name + (k ? ' ' + k : '') + (c.nul ? ' "nullable"' : ''));
        });
        out.push('    }');
      });
      fks.forEach(f => out.push('    ' + nm(m.tables[f.to]) + ' ' + (f.nullable ? '|o' : '||') + '--' + (f.unique ? 'o|' : 'o{') + ' ' + nm(m.tables[f.from]) + ' : "' + f.name + '"'));
      return out.join('\n');
    }
    if (fmt === 'dbml') {
      const out = [];
      tabs.forEach(t => {
        out.push('Table ' + t.schema + '.' + t.id + ' {');
        const pk = t.cols.filter(c => c.pk);
        colsOf(t).forEach(c => {
          const s = []; if (c.pk && pk.length === 1) s.push('pk'); if (!c.nul && !c.pk) s.push('not null'); if (c.uq) s.push('unique');
          out.push('  ' + c.name + ' ' + (st.types ? c.type : 'col') + (s.length ? ' [' + s.join(', ') + ']' : ''));
        });
        if (pk.length > 1) { out.push('  indexes {'); out.push('    (' + pk.map(c => c.name).join(', ') + ') [pk]'); out.push('  }'); }
        out.push('}');
      });
      const q = (t, cs) => t.schema + '.' + t.id + '.' + (cs.length > 1 ? '(' + cs.join(', ') + ')' : cs[0]);
      fks.forEach(f => {
        const set = []; if (f.del !== 'NO ACTION') set.push('delete: ' + f.del.toLowerCase()); if (f.upd !== 'NO ACTION') set.push('update: ' + f.upd.toLowerCase());
        out.push('Ref ' + f.name + ': ' + q(m.tables[f.from], f.cols) + (f.unique ? ' - ' : ' > ') + q(m.tables[f.to], f.refCols) + (set.length ? ' [' + set.join(', ') + ']' : ''));
      });
      return out.join('\n');
    }
    if (fmt === 'plantuml') {
      const al = (t) => t.schema + '_' + t.id;
      const out = ['@startuml', 'hide circle', 'skinparam linetype ortho', ''];
      ['public', 'billing', 'ledger'].forEach(s => {
        const inS = tabs.filter(t => t.schema === s);
        if (!inS.length) return;
        out.push('package ' + s + ' {');
        inS.forEach(t => {
          out.push('  entity "' + t.id + '" as ' + al(t) + ' {');
          const cs = colsOf(t), keys = cs.filter(c => c.pk), rest = cs.filter(c => !c.pk);
          const line = (c) => '    ' + (c.nul ? '' : '* ') + c.name + (st.types ? ' : ' + c.type : '') + (c.pk ? ' <<PK>>' : '') + (c.fk ? ' <<FK>>' : '');
          keys.forEach(c => out.push(line(c)));
          if (rest.length) { out.push('    --'); rest.forEach(c => out.push(line(c))); }
          out.push('  }');
        });
        out.push('}');
      });
      out.push('');
      fks.forEach(f => out.push(al(m.tables[f.to]) + ' ' + (f.nullable ? '|o' : '||') + '--' + (f.unique ? 'o|' : 'o{') + ' ' + al(m.tables[f.from]) + ' : ' + f.name));
      out.push('@enduml');
      return out.join('\n');
    }
    return '';
  }
  // ---------------------------------------------------------------- sidebar
  tree() {
    const st = this.state, m = this.model(), t = [];
    const multi = st.scene === 'open' && st.entry === 'tables';
    const picked = { payments: 1, refunds: 1, disputes: 1 };
    const row = (d, o, sel) => t.push(Object.assign({ chev: '', meta: '', mc: '#6e6e76', ic: '', ibg: 'transparent', ls: '' }, o, { indent: d * 12, style: 'display:flex;align-items:center;height:22px;padding:0 8px;border-radius:7px;font-size:12.5px;' + (sel ? 'background:rgba(255,255,255,.12);box-shadow:inset 0 1px 0 rgba(255,255,255,.08);color:#fff;font-weight:600;' : '') }));
    const grp = (n, c) => row(0, { chev: '▾', label: n, meta: c, ls: 'color:#9a9aa2;font-weight:600;font-size:11px;text-transform:uppercase;letter-spacing:.05em' });
    grp('Production', '1');
    row(1, { chev: '▾', ic: 'PG', ibg: '#8e44c4', label: 'Payment Production', meta: '● connected', mc: '#6ee08f' });
    row(2, { chev: '▾', label: 'payments', meta: '3 schemas', ls: 'color:#d8d8de' }, st.scene === 'open' && st.entry === 'db' && st.ctx);
    row(3, { chev: '▾', label: 'public', meta: '9', ls: 'color:#d8d8de' });
    if (multi) {
      ['checkout_sessions', 'customers', 'disputes', 'merchants', 'payment_events', 'payment_methods', 'payments', 'payouts', 'refunds'].forEach(n => row(4, { chev: '▸', ic: '▦', ibg: 'transparent', label: n, ls: 'font-family:JetBrains Mono,monospace;font-size:11.5px' }, !!picked[n]));
    } else {
      row(4, { chev: '▸', label: 'tables', meta: '9', ls: 'color:#a6a6ae' });
      row(4, { chev: '▸', label: 'views', meta: '3', ls: 'color:#a6a6ae' });
      row(4, { chev: '▸', label: 'functions', meta: '11', ls: 'color:#a6a6ae' });
    }
    row(3, { chev: '▸', label: 'billing', meta: '3', ls: 'color:#d8d8de' });
    row(3, { chev: '▸', label: 'ledger', meta: '1', ls: 'color:#d8d8de' });
    grp('Staging', '1');
    row(1, { chev: '▸', ic: 'PG', ibg: '#8e44c4', label: 'Payment Stage', meta: 'Stage', mc: '#ffb340' });
    grp('Local', '1');
    row(1, { chev: '▸', ic: 'PG', ibg: '#8e44c4', label: 'beta', meta: 'localhost', mc: '#8e8e96' });
    return t;
  }
  // ---------------------------------------------------------------- render
  renderVals() {
    const st = this.state, m = this.model(), on = (k) => st.scene === k;
    const scenes = this.sceneBar([['open', 'Open'], ['large', 'Large schemas'], ['interact', 'Interactions'], ['export', 'Export & layout']], (s) => this.sceneDefaults(s));
    const captions = {
      open: 'Right-click a database or schema → Show diagram, or select tables in the explorer, or ⌘K “diagram”. It opens as a read-only tab: cards list columns with PK / FK / UQ / IX markers and types; lines show crow’s-foot cardinality — one-to-one for unique FKs, optional ends for nullable ones, self-references as loops, multi-column FKs as one bracketed line. Drag cards, pan the background; the layout is saved for this data source.',
      large: 'For big schemas, start from one table and add related tables level by level (FKs in either direction, across schemas). Tick tables in the list, filter by name, show only key columns, color or group by schema. A “+n” badge on a card adds its hidden neighbours. Above 80 tables nothing is drawn until you pick a start; more than 40 cards switch to keys only.',
      interact: 'Click a column to trace its FK path: up through every referenced key (credit_notes → invoice_lines → invoices) and one level down to what references it; the rest dims. Hover a line for the constraint, cardinality, ON DELETE / ON UPDATE and whether the FK column has an index. Double-click a card to open its data; right-click for Show DDL, Edit table… (the table designer) and diagram actions. Nothing here changes the database.',
      export: 'Export what is on the diagram: PNG (1× or 2×) or SVG, or copy it as Mermaid, DBML or PlantUML text — positions are dropped, keys and cardinality kept. The layout (positions, collapsed cards, zoom) saves automatically per data source and database; Payment Stage keeps its own unless you copy this one over. Reset returns to the auto layout.'
    };
    const ids0 = this.visible();
    const loadingNow = on('open') && st.load === 'loading';
    const ids = ids0;
    const pos = this.layout(ids);
    const v = this.view(ids, pos);
    const cs = this.canvasSize();
    const ps = this.pathSet();
    const sel = st.selT;
    const findQ = (st.find || '').trim().toLowerCase();
    const hiliteFks = new Set();
    if (st.hoverEdge) hiliteFks.add(st.hoverEdge);
    const fksShown = (on('open') && st.load === 'nofk') ? [] : m.fks.filter(f => ids.includes(f.from) && ids.includes(f.to));
    const relatedToSel = new Set();
    if (sel) { relatedToSel.add(sel); fksShown.forEach(f => { if (f.from === sel || f.to === sel) { relatedToSel.add(f.from); relatedToSel.add(f.to); hiliteFks.add(f.id); } }); }
    const noIx = on('open') && st.load === 'partial';
    // cards
    const cards = loadingNow ? [] : ids.map(id => {
      const t = m.tables[id], p = pos[id], sc = m.SC[t.schema];
      const rows = this.rowsOf(t);
      let dim = false;
      if (ps) dim = !t.cols.some(c => ps.cols.has(id + '.' + c.name));
      else if (sel) dim = !relatedToSel.has(id);
      else if (findQ) dim = id.indexOf(findQ) < 0;
      const found = findQ && id.indexOf(findQ) >= 0;
      const hidden = this.hiddenCount(t);
      const nb = on('large') ? [...this.neighbors(id)].filter(n => !ids.includes(n)) : [];
      return {
        x: p[0] + 'px', y: p[1] + 'px', w: '200px', op: dim ? 0.32 : 1,
        ring: (sel === id || found) ? 'inset 0 0 0 1.5px rgba(255,26,60,.85),0 10px 30px rgba(0,0,0,.45)' : 'inset 0 1px 0 rgba(255,255,255,.08),inset 0 0 0 1px rgba(255,255,255,.08),0 10px 30px rgba(0,0,0,.4)',
        hbg: st.color ? 'color-mix(in srgb,' + sc + ' 14%,rgba(44,43,52,.96))' : 'rgba(44,43,52,.96)', stripe: st.color ? sc : 'transparent', sc: st.color ? sc : '#8e8e96',
        prefix: t.schema === 'public' ? '' : t.schema + '.', name: id,
        meta: (st.collapsed[id] || st.cols === 'names') ? t.cols.length + ' cols' : '',
        chev: st.collapsed[id] ? '▸' : '▾', chevTip: st.collapsed[id] ? 'Expand' : 'Collapse',
        toggle: (ev) => { this._hit = true; const c = Object.assign({}, this.state.collapsed); c[id] = !c[id]; this.setState({ collapsed: c }); },
        hasMore: nb.length > 0, more: '+' + nb.length, moreTip: 'Add ' + nb.join(', '),
        addMore: () => { this._hit = true; const a = Object.assign({}, this.state.added); nb.forEach(n => { a[n] = true; }); const r = Object.assign({}, this.state.removed); nb.forEach(n => { delete r[n]; }); this.setState({ added: a, removed: r, view: null }); },
        hasHidden: hidden > 0, hidden: hidden ? '+ ' + hidden + ' more columns' : '',
        down: (ev) => { this._grab = true; if (!ev) return; const pp = pos[id]; this.setState({ drag: { id, sx: ev.clientX, sy: ev.clientY, ox: pp[0], oy: pp[1], moved: false } }); },
        pick: () => { this._hit = true; if (this.state.drag && this.state.drag.moved) return; this.setState({ selT: this.state.selT === id ? null : id, selCol: null, menuT: null }); },
        dbl: () => { this._hit = true; const tabs = this.state.tabs.includes(id) ? this.state.tabs : this.state.tabs.concat([id]); this.setState({ tabs, toast: 'Opened ' + t.schema + '.' + id + ' in a new tab · first 200 rows', menuT: null }); },
        ctx: (ev) => { if (ev && ev.preventDefault) ev.preventDefault(); this._hit = true; this.setState({ menuT: id, selT: id, selCol: null }); },
        rows: rows.map(c => {
          const key = id + '.' + c.name;
          const inPath = ps && ps.cols.has(key);
          const k1 = c.pk ? 'PK' : (c.uq && !noIx ? 'UQ' : (c.ix && !noIx ? 'IX' : ''));
          return {
            k1, k1c: c.pk ? '#ffc56b' : (c.uq ? '#d9a6ff' : '#8e8e96'), k2: c.fk ? 'FK' : '',
            name: c.name, fg: inPath ? '#fff' : (c.nul ? '#a6a6ae' : '#e8e8ec'), w: inPath || (st.selCol === key) ? 600 : 400,
            type: c.type + (c.nul ? '?' : ''), tc: inPath ? '#ff9aab' : '#6e6e76',
            bg: st.selCol === key ? 'rgba(255,26,60,.32)' : (inPath ? 'rgba(255,26,60,.14)' : 'transparent'),
            pick: () => { this._hit = true; this.setState({ selCol: this.state.selCol === key ? null : key, selT: null, menuT: null }); }
          };
        })
      };
    });
    // edges
    const edges = loadingNow ? [] : fksShown.map(f => {
      const g = this.edgeGeom(f, pos);
      const inPath = ps && ps.edges.has(f.id);
      const hot = inPath || hiliteFks.has(f.id);
      const dim = (ps && !inPath) || (sel && !hiliteFks.has(f.id)) || (findQ && f.from.indexOf(findQ) < 0 && f.to.indexOf(findQ) < 0);
      return {
        d: g.d, marks: g.marks, col: hot ? '#ff4d68' : (dim ? 'rgba(200,200,215,.12)' : 'rgba(200,200,215,.5)'), sw: hot ? 2 : 1.3,
        c1x: g.c1[0], c1y: g.c1[1], c1r: g.c1[2], c2x: g.c2[0], c2y: g.c2[1], c2r: g.c2[2],
        enter: () => { if (this.state.hoverEdge !== f.id) this.setState({ hoverEdge: f.id, joinCopied: false }); },
        pick: () => { this._hit = true; this.setState({ hoverEdge: f.id }); }
      };
    });
    // frames (group by schema)
    const frames = [];
    if (st.group && !loadingNow) {
      ['public', 'billing', 'ledger'].forEach(s => {
        const inS = ids.filter(id => m.tables[id].schema === s);
        if (!inS.length) return;
        const b = this.bounds(inS, pos), sc = m.SC[s];
        frames.push({ x: (b[0] - 16) + 'px', y: (b[1] - 16) + 'px', w: (b[2] - b[0] + 32) + 'px', h: (b[3] - b[1] + 32) + 'px', bg: st.color ? 'color-mix(in srgb,' + sc + ' 6%,transparent)' : 'rgba(255,255,255,.025)', ring: st.color ? 'color-mix(in srgb,' + sc + ' 30%,transparent)' : 'rgba(255,255,255,.1)', fg: st.color ? sc : '#a6a6ae', label: s + ' · ' + inS.length });
      });
    }
    // minimap
    const b = this.bounds(ids, pos);
    const mmW = 168, ww = Math.max(1, b[2] - b[0] + 80), wh = Math.max(1, b[3] - b[1] + 80);
    const mk = mmW / ww, mmH = Math.max(60, Math.min(120, Math.round(wh * mk)));
    const k = Math.min(mk, mmH / wh);
    const ox = b[0] - 40, oy = b[1] - 40;
    const mm = ids.map(id => { const t = m.tables[id], p = pos[id]; return { x: ((p[0] - ox) * k) + 'px', y: ((p[1] - oy) * k) + 'px', w: (200 * k) + 'px', h: (this.cardH(t) * k) + 'px', c: st.color ? m.SC[t.schema] : 'rgba(255,255,255,.4)' }; });
    const vx = (-v.panX / v.zoom - ox) * k, vy = (-v.panY / v.zoom - oy) * k, vw = cs[0] / v.zoom * k, vh = cs[1] / v.zoom * k;
    const clampV = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
    const sx0 = v.panX + b[0] * v.zoom, sy0 = v.panY + b[1] * v.zoom, sx1 = v.panX + b[2] * v.zoom, sy1 = v.panY + b[3] * v.zoom;
    const showMm = ids.length > 0 && (sx0 < 0 || sy0 < 0 || sx1 > cs[0] || sy1 > cs[1] - 48);
    // tooltip
    let tip = { tipOpen: false };
    const he = st.hoverEdge && fksShown.find(f => f.id === st.hoverEdge);
    if (he && !st.menuT) {
      const g = this.edgeGeom(he, pos);
      let tx = v.panX + g.mx * v.zoom + 14, ty = v.panY + g.my * v.zoom - 20;
      if (tx + 310 > cs[0]) tx = v.panX + g.mx * v.zoom - 314;
      tx = clampV(tx, 8, cs[0] - 310); ty = clampV(ty, 84, cs[1] - 230);
      const childT = he.from, parentT = he.to;
      tip = {
        tipOpen: true, tipX: tx + 'px', tipY: ty + 'px', tipName: he.name,
        tipFrom: m.tables[childT].schema + '.' + childT + ' (' + he.cols.join(', ') + ')', tipTo: m.tables[parentT].schema + '.' + parentT + ' (' + he.refCols.join(', ') + ')',
        tipCard: he.from === he.to ? 'refund → parent refund (optional)' : ((he.unique ? 'one ' : 'many ') + childT + ' → ' + (he.nullable ? 'zero or one ' : 'one ') + parentT.replace(/s$/, '')),
        tipDel: he.del, tipDelC: he.del === 'CASCADE' ? '#ffc56b' : '#e8e8ec', tipUpd: he.upd,
        tipIx: he.indexed ? '✓ ' + he.ixName : '⚠ none on ' + childT + '.' + he.cols[0] + ' — deleting a ' + parentT.replace(/s$/, '') + ' scans ' + childT,
        tipIxC: he.indexed ? '#6ee08f' : '#ffc56b',
        joinLabel: st.joinCopied ? 'Copied ✓' : 'Copy JOIN',
        copyJoin: () => { this._hit = true; this.setState({ joinCopied: true, toast: 'Copied: JOIN ' + m.tables[parentT].schema + '.' + parentT + ' ON ' + he.refCols.map((c, i) => parentT + '.' + c + ' = ' + childT + '.' + he.cols[i]).join(' AND ') }); },
        tipDdl: () => { this._hit = true; this.setState({ toast: 'Show DDL › ' + childT + ' opened beside the diagram' }); }
      };
    }
    // context menu on a card
    let menu = { menuOpen: false };
    if (st.menuT && pos[st.menuT]) {
      const p = pos[st.menuT], t = st.menuT;
      const sep = { sep: true, item: false };
      const it = (label, hint, go, fg) => ({ sep: false, item: true, label, hint, fg: fg || '#f2f2f5', go: () => { this._hit = true; go(); } });
      menu = {
        menuOpen: true, menuX: clampV(v.panX + (p[0] + 150) * v.zoom, 8, cs[0] - 244) + 'px', menuY: clampV(v.panY + (p[1] + 14) * v.zoom, 90, cs[1] - 330) + 'px',
        menuTitle: 'Table · ' + m.tables[t].schema + '.' + t,
        menuItems: [
          it('Open data', 'double-click', () => this.setState({ menuT: null, tabs: this.state.tabs.includes(t) ? this.state.tabs : this.state.tabs.concat([t]), toast: 'Opened ' + t + ' in a new tab' })),
          it('Show DDL', '⌘⌥D', () => this.setState({ menuT: null, toast: 'Show DDL › ' + t })),
          it('Edit table…', 'designer', () => this.setState({ menuT: null, toast: 'Table designer › ' + t + ' (changes are made there, not here)' })),
          it('Copy name', '', () => this.setState({ menuT: null, toast: 'Copied ' + m.tables[t].schema + '.' + t })),
          sep,
          it('Select related tables', '', () => this.setState({ menuT: null, selT: t })),
          it('Show only this and related', '', () => this.setState({ scene: 'large', focus: t, levels: 1, menuT: null, selT: null, selCol: null, view: null, cols: 'keys', pos: {} })),
          it(st.collapsed[t] ? 'Expand card' : 'Collapse card', '', () => { const c = Object.assign({}, this.state.collapsed); c[t] = !c[t]; this.setState({ collapsed: c, menuT: null }); }),
          it('Hide from diagram', '', () => { const r = Object.assign({}, this.state.removed); r[t] = true; this.setState({ removed: r, menuT: null, scene: this.state.scene }); }, '#ff8f87')
        ]
      };
      if (!on('large')) menu.menuItems.pop();
    }
    // sidebar context menu
    const sideItem = (label, hint, go, isNew) => ({ sep: false, item: true, label, hint, isNew: !!isNew, go: () => go(), bg: isNew ? 'rgba(255,255,255,.1)' : 'transparent', fg: '#f2f2f5', w: isNew ? 600 : 400 });
    const openDiag = (set) => () => this.setState({ ctx: false, pal: false, openSet: set, view: null, pos: {}, added: {} });
    let ctxItems = [], ctxTitle = '', ctxTop = '0px';
    if (st.entry === 'db') {
      ctxTitle = 'Database · payments'; ctxTop = '66px';
      ctxItems = [sideItem('New console here', '', () => {}), sideItem('Show diagram', '⌥⌘U', openDiag('all'), true), sideItem('Compare schema with…', '', () => {}), { sep: true, item: false }, sideItem('Refresh', '', () => {}), sideItem('Copy name', '', () => {})];
    } else {
      ctxTitle = '3 tables selected'; ctxTop = '242px';
      ctxItems = [sideItem('Open data (3 tabs)', '', () => {}), sideItem('Show diagram', '⌥⌘U', openDiag('three'), true), sideItem('Show diagram with related', '', openDiag('all')), { sep: true, item: false }, sideItem('Copy names', '', () => {})];
    }
    // chips (scene-specific)
    const chip = (cur, key, val, label, extra) => ({ label, bg: cur === val ? 'rgba(255,255,255,.18)' : 'rgba(48,48,54,.85)', fg: cur === val ? '#fff' : '#a6a6ae', ring: 'inset 0 0 0 .5px rgba(255,255,255,.1)', go: () => { this._hit = true; this.setState(Object.assign({ [key]: val }, extra || {})); } });
    let chips = [], chips2 = [], chipsLabel = '', chips2Label = '';
    if (on('open')) {
      chipsLabel = 'Open from';
      const ent = st.pal ? 'pal' : st.entry;
      chips = [chip(ent, 'entry', 'db', 'Explorer · database', { ctx: true, pal: false }), chip(ent, 'entry', 'tables', 'Explorer · 3 tables', { ctx: true, pal: false }), chip(ent, 'pal', 'pal', '⌘K', { pal: true, ctx: false })];
      chips[2].go = () => { this._hit = true; this.setState({ pal: true, ctx: false }); };
      chips2Label = 'State';
      chips2 = [['ready', 'Ready'], ['loading', 'Loading'], ['nofk', 'No foreign keys'], ['partial', 'Partly failed']].map(s => chip(st.load, 'load', s[0], s[1], { view: null, pos: {} }));
    } else if (on('interact')) {
      chipsLabel = 'Try';
      chips = [
        { label: 'Column path', go: () => { this._hit = true; this.setState({ selCol: 'credit_notes.invoice_id', hoverEdge: null, menuT: null, selT: null }); } },
        { label: 'Referenced key', go: () => { this._hit = true; this.setState({ selCol: 'payments.id', hoverEdge: null, menuT: null, selT: null }); } },
        { label: 'Line details', go: () => { this._hit = true; this.setState({ selCol: null, hoverEdge: 'f7', menuT: null, selT: null }); } },
        { label: 'Table menu', go: () => { this._hit = true; this.setState({ selCol: null, hoverEdge: null, menuT: 'refunds', selT: 'refunds' }); } }
      ].map(c => Object.assign({ bg: 'rgba(48,48,54,.85)', fg: '#c8c8d0', ring: 'inset 0 0 0 .5px rgba(255,255,255,.1)' }, c));
    }
    // banner
    let banner = { hasBanner: false };
    if (on('open') && st.load === 'nofk') banner = { hasBanner: true, bannerTitle: 'No foreign keys in beta › payments.', bannerText: 'The 13 tables are laid out in a grid. DataTrip only draws declared constraints — it never guesses links from column names.', bannerBg: 'rgba(91,141,239,.14)', bannerRing: 'rgba(91,141,239,.3)', bannerDot: '#8fb4ff', bannerRetry: false };
    if (on('open') && st.load === 'partial') banner = { hasBanner: true, bannerTitle: 'Indexes couldn’t be read', bannerText: '(canceling statement due to statement timeout, 30 s). UQ / IX markers are missing; tables, keys and lines are complete.', bannerBg: 'rgba(255,159,10,.13)', bannerRing: 'rgba(255,159,10,.32)', bannerDot: '#ff9f0a', bannerRetry: true };
    // loading
    const loadSteps = [['✓', 'Columns', '13 tables · 74 columns', '#6ee08f'], ['✓', 'Primary keys', '13', '#6ee08f'], ['✓', 'Indexes', '21', '#6ee08f'], ['◌', 'Foreign keys', 'reading…', '#ffc56b'], ['·', 'ON DELETE / ON UPDATE rules', '', '#6e6e76']].map(s => ({ g: s[0], label: s[1], meta: s[2], c: s[3], fg: s[0] === '·' ? '#8e8e96' : '#e8e8ec' }));
    // large panel
    const d = this.distances(st.focus);
    const tl = [];
    const qq = (st.q || '').toLowerCase();
    const lv = st.levels === 'all' ? 99 : st.levels;
    ['public', 'billing', 'ledger'].forEach(s => {
      const inS = m.order.filter(id => m.tables[id].schema === s && (!qq || id.indexOf(qq) >= 0));
      if (!inS.length) return;
      tl.push({ isGroup: true, isRow: false, name: s, meta: (st.big ? { public: 172, billing: 41, ledger: 27 }[s] : inS.length) + (inS.length === 1 && !st.big ? ' table' : ' tables'), dot: st.color ? m.SC[s] : '#6e6e76' });
      inS.sort().forEach(id => {
        const vis = ids.includes(id);
        tl.push({ isGroup: false, isRow: true, name: id, on: vis ? 'true' : 'false', chk: this.chk(vis), fg: vis ? '#f2f2f5' : '#8e8e96', bg: id === st.focus ? 'rgba(255,26,60,.1)' : 'transparent',
          dist: st.big && !st.bigGo ? '' : (id === st.focus ? 'start' : (d[id] !== undefined ? d[id] + (d[id] === 1 ? ' hop' : ' hops') : '—')), dc: id === st.focus ? '#ff9aab' : '#6e6e76', fc: id === st.focus ? '#ff7088' : '#6e6e76',
          toggle: () => { const a = Object.assign({}, this.state.added), r = Object.assign({}, this.state.removed); if (vis) { r[id] = true; delete a[id]; } else { a[id] = true; delete r[id]; } this.setState({ added: a, removed: r, view: null, bigGo: true }); },
          focus: () => this.setState({ focus: id, added: {}, removed: {}, view: null, pos: {}, bigGo: true }) });
      });
      if (st.big) tl.push({ isGroup: false, isRow: false, isNote: true, name: '+ ' + ({ public: 163, billing: 38, ledger: 26 }[s]) + ' more — type to filter' });
    });
    const levelOpts = this.seg([[0, '0'], [1, '1'], [2, '2'], [3, '3'], ['all', 'All']], st.levels, (x) => this.setState({ levels: x, view: null, pos: {}, removed: {} }));
    // export
    const fmtList = [['png', 'PNG'], ['svg', 'SVG'], ['mermaid', 'Mermaid'], ['dbml', 'DBML'], ['plantuml', 'PlantUML']];
    const isText = ['mermaid', 'dbml', 'plantuml'].includes(st.fmt);
    const fmts = fmtList.map(f => ({ label: f[1], bg: st.fmt === f[0] ? 'rgba(255,255,255,.18)' : 'rgba(118,118,128,.18)', fg: st.fmt === f[0] ? '#fff' : '#a6a6ae', w: st.fmt === f[0] ? 600 : 500, go: () => this.setState({ fmt: f[0], copied: false }) }));
    const opt = (key, label) => ({ label, on: st[key] ? 'true' : 'false', chk: this.chk(st[key]), go: () => this.setState({ [key]: !st[key], copied: false }) });
    const exOpts = isText ? [opt('types', 'Column types')] : [opt('scale2', '2× resolution'), opt('transparent', 'Transparent background')];
    const tb = this.bounds(ids, pos), tk = Math.min(330 / (tb[2] - tb[0] + 80), 300 / (tb[3] - tb[1] + 80));
    const thumb = ids.map(id => { const t = m.tables[id], p = pos[id]; return { x: (10 + (p[0] - tb[0] + 20) * tk) + 'px', y: (14 + (p[1] - tb[1] + 20) * tk) + 'px', w: (200 * tk) + 'px', h: (this.cardH(t) * tk) + 'px', c: st.transparent ? 'rgba(60,60,70,.9)' : 'rgba(52,51,60,.95)', s: st.color ? m.SC[t.schema] : 'rgba(255,255,255,.3)' }; });
    const px = (n) => Math.round(n).toLocaleString('en-US');
    const sc2 = st.scale2 ? 2 : 1;
    const imgMeta = st.fmt === 'svg' ? 'vector · ' + ids.length + ' tables · fonts embedded' : px((tb[2] - tb[0] + 80) * sc2) + ' × ' + px((tb[3] - tb[1] + 80) * sc2) + ' px';
    const fileBase = 'payments-diagram';
    const exportNote = isText ? (st.fmt === 'mermaid' ? 'Mermaid types can’t contain commas, so numeric(12,2) is written as numeric. Tables outside public are prefixed (billing_invoices).' : (st.fmt === 'dbml' ? 'Schema-qualified tables, composite keys as index blocks, ON DELETE / ON UPDATE as ref settings. Opens in dbdiagram.io.' : 'Crow’s-foot (IE) notation, one package per schema; * marks NOT NULL.')) : (st.fmt === 'png' ? 'What you see, without the toolbar, legend and minimap. Copy image puts it on the clipboard.' : 'Vector, with selectable text — good for docs and wikis.');
    const ext = { png: '.png', svg: '.svg', mermaid: '.mmd', dbml: '.dbml', plantuml: '.puml' }[st.fmt];
    const scopeLabel = on('large') ? (st.big && !st.bigGo ? '240 tables' : 'from ' + st.focus) : (on('open') && st.openSet === 'three' ? '3 selected tables' : '3 schemas');
    const countLabel = loadingNow ? 'loading…' : (ids.length + (ids.length === 1 ? ' table' : ' tables') + ' · ' + fksShown.length + ' relations');
    const shownNote = st.big && !st.bigGo ? 'Nothing drawn yet · 240 tables' : ids.length + ' of 13 tables on the diagram · ' + fksShown.length + ' relations';
    // palette
    const palRows = [
      { isGroup: true, isRow: false, label: 'Commands' },
      { isGroup: false, isRow: true, ico: '◇', label: 'Show diagram', detail: 'Payment Production › payments', hint: '⌥⌘U', bg: 'rgba(255,26,60,.14)', go: openDiag('all') },
      { isGroup: false, isRow: true, ico: '◇', label: 'Show diagram', detail: 'Payment Stage › payments', hint: '', bg: 'transparent', go: openDiag('all') },
      { isGroup: false, isRow: true, ico: '◇', label: 'Show diagram from table…', detail: 'pick a start table', hint: '', bg: 'transparent', go: () => this.setState(Object.assign({ scene: 'large' }, this.sceneDefaults('large'))) },
      { isGroup: true, isRow: false, label: 'Recent diagrams' },
      { isGroup: false, isRow: true, ico: '◇', label: 'payments', detail: 'Payment Production · 13 tables · saved layout', hint: '', bg: 'transparent', go: openDiag('all') }
    ].map(r => Object.assign({ ico: '', detail: '', hint: '', bg: 'transparent', go: () => {} }, r));
    const zl = [0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1, 1.1, 1.25, 1.5];
    const setZoom = (nz) => { const c = this.canvasSize(); const cx = c[0] / 2, cy = c[1] / 2; this.setState({ view: { zoom: nz, panX: Math.round(cx - (cx - v.panX) * nz / v.zoom), panY: Math.round(cy - (cy - v.panY) * nz / v.zoom) } }); };
    const isLargeEmpty = on('large') && st.big && !st.bigGo;
    return Object.assign({
      scenes, caption: captions[st.scene], tree: this.tree(),
      ctxOpen: on('open') && st.ctx && !st.pal, ctxTitle, ctxTop, ctxItems,
      palOpen: on('open') && st.pal, palRows,
      tabTitle: on('large') ? 'refunds + related' : 'payments', tabSub: on('large') ? 'diagram' : 'diagram · Payment Production', extraTabs: st.tabs,
      savedNote: on('export') || st.pos && Object.keys(st.pos).length ? 'Layout saved · ' + st.savedAt : 'Read-only',
      scopeLabel, countLabel,
      find: st.find, setFind: (e) => this.setState({ find: e && e.target ? e.target.value : '' }),
      colModes: this.seg([['all', 'All'], ['keys', 'Keys'], ['names', 'Names']], st.cols, (x) => this.setState({ cols: x, view: null })),
      colorOn: st.color ? 'true' : 'false', colorBg: st.color ? 'rgba(255,255,255,.16)' : 'rgba(118,118,128,.24)', colorFg: st.color ? '#fff' : '#a6a6ae', toggleColor: () => this.setState({ color: !st.color }),
      groupOn: st.group ? 'true' : 'false', groupBg: st.group ? 'rgba(255,255,255,.16)' : 'rgba(118,118,128,.24)', groupFg: st.group ? '#fff' : '#a6a6ae', toggleGroup: () => this.setState({ group: !st.group, view: null, pos: on('large') ? {} : st.pos }),
      autoLayout: () => this.setState({ pos: {}, view: null, savedAt: '14:33', toast: 'Auto layout applied · saved for Payment Production › payments' }),
      exportBg: st.exportOpen ? 'rgba(255,255,255,.18)' : 'rgba(118,118,128,.24)', toggleExport: () => this.setState(st.scene === 'export' ? { exportOpen: !st.exportOpen } : Object.assign({ scene: 'export' }, this.sceneDefaults('export'))),
      cursor: st.panning ? 'grabbing' : (st.drag ? 'grabbing' : 'default'),
      gridSize: (22 * v.zoom) + 'px ' + (22 * v.zoom) + 'px', gridPos: v.panX + 'px ' + v.panY + 'px',
      xform: 'translate(' + v.panX + 'px,' + v.panY + 'px) scale(' + v.zoom + ')',
      frames, edges, cards,
      bgDown: (ev) => { if (this._grab) { this._grab = false; return; } if (!ev) return; this.setState({ panning: { sx: ev.clientX, sy: ev.clientY, px: v.panX, py: v.panY, z: v.zoom } }); },
      move: (ev) => {
        const s = this.state; if (!ev) return;
        if (s.drag) { const dz = v.zoom; const p = Object.assign({}, s.pos); p[s.drag.id] = [Math.round(s.drag.ox + (ev.clientX - s.drag.sx) / dz), Math.round(s.drag.oy + (ev.clientY - s.drag.sy) / dz)]; const keep = {}; ids.forEach(id => { keep[id] = p[id] || pos[id]; }); this.setState({ pos: keep, view: v, drag: Object.assign({}, s.drag, { moved: true }), savedAt: '14:33' }); }
        else if (s.panning) this.setState({ view: { zoom: s.panning.z, panX: s.panning.px + ev.clientX - s.panning.sx, panY: s.panning.py + ev.clientY - s.panning.sy } });
      },
      up: () => { const s = this.state; if (s.drag || s.panning) this.setState({ drag: null, panning: null }); },
      bgClick: () => { if (this._hit) { this._hit = false; return; } const s = this.state; if (s.selCol || s.selT || s.menuT || s.hoverEdge) this.setState({ selCol: null, selT: null, menuT: null, hoverEdge: null }); },
      hasChips: on('open') || on('interact'), chipsTop: '12px', chipsLabel, chips, chips2Label, chips2,
      bannerTop: '46px', retry: () => this.setState({ load: 'ready' }),
      loading: loadingNow, loadSteps,
      showLegend: !on('export'),
      mmW: mmW + 'px', mmH: mmH + 'px', mm, vpX: clampV(vx, -4, mmW) + 'px', vpY: clampV(vy, -4, mmH) + 'px', vpW: clampV(vw, 6, mmW + 8) + 'px', vpH: clampV(vh, 6, mmH + 8) + 'px',
      zoomLabel: Math.round(v.zoom * 100) + '%', showMm, scopeTip: on('large') ? 'Tables within ' + st.levels + ' FK hops of ' + st.focus : 'Schemas public, billing and ledger',
      zoomOut: () => { const i = zl.findIndex(z => z >= v.zoom - 0.001); setZoom(zl[Math.max(0, (i < 0 ? zl.length : i) - 1)]); },
      zoomIn: () => { const i = zl.findIndex(z => z > v.zoom + 0.001); setZoom(zl[i < 0 ? zl.length - 1 : i]); },
      fitNow: () => this.setState({ view: null }),
      hasToast: !!st.toast, toast: st.toast,
      bigPrompt: isLargeEmpty, bigPicks: [['refunds', '6 columns · 4 relations'], ['payments', '10 columns · 9 relations'], ['invoices', 'billing · 3 relations'], ['entries', 'ledger · 2 relations']].map(x => ({ name: x[0], meta: x[1], go: () => this.setState({ focus: x[0], bigGo: true, view: null, pos: {} }) })),
      bigAll: () => this.setState({ bigGo: true, levels: 'all', cols: 'keys', view: null, pos: {} }), bigStart: () => this.setState({ bigGo: true, view: null, pos: {} }),
      isLarge: on('large'), focusName: st.focus, levelOpts, q: st.q, setQ: (e) => this.setState({ q: e && e.target ? e.target.value : '' }), tlist: tl, shownNote,
      toggleBig: () => this.setState({ big: !st.big, bigGo: false, view: null, pos: {}, added: {}, removed: {} }), bigLabel: st.big ? '✓ Simulating 240 tables' : 'Simulate a 240-table schema', bigBg: st.big ? 'rgba(255,255,255,.18)' : 'rgba(118,118,128,.2)', bigFg: st.big ? '#fff' : '#a6a6ae',
      isExport: on('export') && st.exportOpen, exportScope: ids.length + ' tables · ' + fksShown.length + ' relations', fmts, exOpts, isText, isImage: !isText,
      exportText: isText ? this.exportText(ids) : '', imgBg: st.transparent ? 'repeating-conic-gradient(rgba(255,255,255,.06) 0 25%,transparent 0 50%) 0 0/14px 14px' : '#141418', thumb, imgMeta, exportNote,
      copyLabel: st.copied ? 'Copied ✓' : (isText ? 'Copy' : (st.fmt === 'png' ? 'Copy image' : 'Copy SVG')), doCopy: () => this.setState({ copied: true }),
      saveLabel: 'Save ' + ext + '…', doSave: () => this.setState({ toast: 'Saved ' + fileBase + ext + ' · ' + (isText ? 'text' : imgMeta) }),
      layoutState: '● saved ' + st.savedAt,
      layoutText: 'Positions of 13 cards, collapsed cards and zoom for Payment Production › payments. Kept in DataTrip’s app data, never in the database.',
      applyStage: () => this.setState({ applied: true, toast: 'Layout copied to Payment Stage › payments (13 of 13 tables matched)' }), applyStageLabel: st.applied ? 'Copied to Payment Stage ✓' : 'Use on Payment Stage…'
    }, banner, tip, menu);
  }
}'''

build('DataTrip — ERD schema diagram', MAIN, JS, '/home/claude/canvas/project/Erd.dc.html', sidebar_extra=SIDE_MENU)
