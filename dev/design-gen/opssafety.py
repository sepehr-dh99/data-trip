from kit import *

INP = 'border:0;outline:0;background:rgba(0,0,0,.28);box-shadow:inset 0 0 0 1px rgba(255,255,255,.08);border-radius:8px;height:28px;padding:0 9px;box-sizing:border-box;color:#ececf0;font-size:12px;width:100%'

SESS = '''<sc-if value="{{isSess}}" hint-placeholder-val="{{true}}">
<div style="height:46px;flex-shrink:0;display:flex;align-items:center;gap:8px;padding:0 10px;border-bottom:1px solid rgba(255,255,255,.06)">
<span style="height:30px;padding:0 12px;border-radius:999px;background:rgba(255,255,255,.13);display:flex;align-items:center;gap:7px;font-size:12.5px"><span style="width:15px;height:15px;border-radius:4px;display:flex;align-items:center;justify-content:center;font-size:7.5px;font-weight:700;color:#fff;background:#8e44c4">PG</span>Prod PG — Sessions &amp; locks</span>
<span style="font-size:11.5px;color:#6e6e76">from the data source’s right-click menu</span>
<div style="flex:1"></div>
<button role="switch" aria-checked="{{auto}}" onClick="{{toggleAuto}}" style="display:flex;align-items:center;gap:7px;height:28px;padding:0 6px;border:0;background:transparent;color:#e8e8ec;font-size:12px">''' + SW('autoSw') + '''Auto-refresh</button>
<sc-if value="{{auto}}" hint-placeholder-val="{{true}}">''' + SEGCTL('intervals', 'Refresh interval') + '''</sc-if>
<span style="font-size:11.5px;color:{{refFg}}">{{refLabel}}</span>
<button aria-label="Refresh now" class="pill" onClick="{{refresh}}" style="width:28px;height:28px;border:0;border-radius:999px;background:rgba(118,118,128,.24);color:#f2f2f5">⟳</button>
</div>
<div style="height:44px;flex-shrink:0;display:flex;align-items:center;gap:12px;padding:0 12px;border-bottom:1px solid rgba(255,255,255,.06)">
<button role="switch" aria-checked="{{activeOnly}}" onClick="{{toggleActive}}" style="display:flex;align-items:center;gap:7px;border:0;background:transparent;padding:0;color:#e8e8ec;font-size:12px">''' + SW('actSw') + '''Active only</button>
<button role="switch" aria-checked="{{hideIdle}}" onClick="{{toggleIdle}}" style="display:flex;align-items:center;gap:7px;border:0;background:transparent;padding:0;color:{{idleFg}};font-size:12px">''' + SW('idleSw') + '''Hide idle</button>
<label style="width:280px;display:flex;align-items:center;gap:6px;height:28px;padding:0 10px;border-radius:999px;background:rgba(118,118,128,.2);color:#9a9aa2"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg><input aria-label="Filter sessions" value="{{q}}" onInput="{{setQ}}" placeholder="Filter by user, application or query" style="border:0;background:transparent;outline:0;font:inherit;font-size:12px;width:100%;color:#f2f2f5"></label>
<div style="flex:1"></div>
<span style="font-size:12px;color:#8e8e96">{{countLabel}}</span>
</div>
<sc-if value="{{chain}}" hint-placeholder-val="{{true}}">
<div style="flex-shrink:0;display:flex;align-items:center;gap:10px;padding:8px 14px;background:rgba(255,26,60,.09);border-bottom:1px solid rgba(255,26,60,.22);font-size:12px"><span style="color:#ff7088;font-weight:700">⛓</span><span style="flex:1;color:#e8e8ec">{{chain}}</span><button class="pill" onClick="{{selBlocker}}" style="''' + BTN + ''';height:24px;font-size:11.5px">Select blocker</button></div>
</sc-if>
<div style="flex:1;min-height:0;overflow:hidden;font-size:12px">
<div style="display:grid;grid-template-columns:{{sg}};height:28px;align-items:center;background:rgba(40,40,46,.85);box-shadow:inset 0 -1px 0 rgba(255,255,255,.1);font-size:11px;font-weight:600;color:#a6a6ae"><span style="padding-left:14px">pid</span><span>user</span><span>application</span><span>state</span><span>duration</span><span>waiting on</span><span>query</span></div>
<sc-for list="{{sessions}}" as="s" hint-placeholder-count="10">
<button onClick="{{s.pick}}" style="display:grid;grid-template-columns:{{sg}};width:100%;height:30px;align-items:center;padding:0;border:0;text-align:left;font:inherit;font-size:12px;color:#e8e8ec;background:{{s.bg}};box-shadow:{{s.ring}}">
<span class="mono" style="padding-left:14px;color:#ffc56b">{{s.pid}}</span>
<span>{{s.user}}</span>
<span style="color:#c8c8ce;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;padding-right:8px">{{s.app}}</span>
<span style="display:flex;align-items:center;gap:6px"><span style="width:7px;height:7px;border-radius:50%;background:{{s.dot}}"></span><span style="color:{{s.stFg}}">{{s.state}}</span><sc-if value="{{s.badge}}" hint-placeholder-val="{{false}}"><span style="height:16px;padding:0 6px;border-radius:999px;display:flex;align-items:center;font-size:10px;font-weight:600;color:#fff;background:{{s.badgeBg}}">{{s.badge}}</span></sc-if></span>
<span class="mono" style="color:{{s.durFg}}">{{s.dur}}</span>
<span class="mono" style="color:#ffc56b">{{s.wait}}</span>
<span class="mono" style="color:#a6a6ae;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;padding-right:12px">{{s.query}}</span>
</button>
</sc-for>
</div>
<sc-if value="{{hasSel}}" hint-placeholder-val="{{true}}">
<div style="flex-shrink:0;padding:10px 14px;border-top:1px solid rgba(255,255,255,.08);background:rgba(255,255,255,.025);display:flex;flex-direction:column;gap:7px">
<div style="display:flex;align-items:center;gap:10px"><b>pid {{selPid}}</b><span style="font-size:11.5px;color:#8e8e96">{{selMeta}}</span><div style="flex:1"></div>
<button class="pill" style="''' + BTN + ''';height:26px">Copy query</button>
<button class="pill" onClick="{{askCancel}}" style="''' + BTN + ''';height:26px;opacity:{{actOp}}">Cancel query</button>
<button onClick="{{askKill}}" style="height:26px;padding:0 12px;border:0;border-radius:999px;background:rgba(255,69,58,.2);color:#ff8f87;font-size:12px;font-weight:600;opacity:{{actOp}}">Kill session</button></div>
<div class="mono" style="font-size:11.5px;line-height:17px;color:#d8d8de;white-space:pre-wrap">{{selQuery}}</div>
</div>
</sc-if>
<sc-if value="{{toast}}" hint-placeholder-val="{{false}}"><div style="flex-shrink:0;padding:7px 14px;border-top:1px solid rgba(255,255,255,.06);font-size:12px;color:#6ee08f">{{toast}}</div></sc-if>
<sc-if value="{{ask}}" hint-placeholder-val="{{false}}">
<div style="position:absolute;inset:0;z-index:20;background:rgba(6,6,10,.5);display:flex;align-items:center;justify-content:center">
<div role="alertdialog" aria-label="{{askTitle}}" style="width:470px;padding:20px 22px;display:flex;flex-direction:column;gap:10px;''' + POP + ''';border-radius:20px">
<div style="font-size:15px;font-weight:600">{{askTitle}}</div>
<div style="font-size:12.5px;line-height:19px;color:#c8c8ce">{{askText}}</div>
<div class="mono" style="padding:8px 10px;border-radius:10px;background:rgba(0,0,0,.3);font-size:11.5px;color:#ff9aab">{{askSql}}</div>
<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:4px"><button class="pill" onClick="{{closeAsk}}" style="''' + BTN + ''';height:32px;padding:0 14px">Keep running</button><button onClick="{{doAsk}}" style="height:32px;padding:0 16px;border:0;border-radius:999px;background:#ff453a;color:#fff;font-weight:600;font-size:12.5px">{{askBtn}}</button></div>
</div>
</div>
</sc-if>
</sc-if>
'''

SNIP = '''<sc-if value="{{isSnip}}" hint-placeholder-val="{{false}}">
<div style="flex:1;min-height:0;display:flex">
<div style="width:440px;flex-shrink:0;display:flex;flex-direction:column;border-right:1px solid rgba(255,255,255,.07)">
<div style="height:46px;flex-shrink:0;display:flex;align-items:center;gap:8px;padding:0 10px;border-bottom:1px solid rgba(255,255,255,.06)"><span style="height:30px;padding:0 12px;border-radius:999px;background:rgba(255,255,255,.13);display:flex;align-items:center;gap:7px;font-size:12.5px"><span style="color:#a6a6ae;font-size:12px">›_</span>console · shop</span><div style="flex:1"></div><span style="font-size:11.5px;color:#8e8e96">Type</span>
<sc-for list="{{tryChips}}" as="t" hint-placeholder-count="3"><button class="pill mono" onClick="{{t.go}}" style="height:26px;padding:0 10px;border:0;border-radius:999px;font-size:11.5px;background:{{t.bg}};color:#f2f2f5">{{t.label}}</button></sc-for></div>
<div style="flex:1;min-height:0;position:relative;padding:12px 0">
<sc-for list="{{edLines}}" as="ln" hint-placeholder-count="3"><div class="mono" style="display:flex;align-items:center;height:23px;font-size:13px;white-space:pre"><span style="width:40px;flex-shrink:0;text-align:right;padding-right:14px;box-sizing:border-box;color:#4a4a52;font-size:11.5px">{{ln.n}}</span>''' + SEGS + '''<sc-if value="{{ln.caret}}" hint-placeholder-val="{{false}}"><span style="width:2px;height:17px;background:#FF1A3C;margin-left:1px"></span></sc-if>''' + '''<sc-for list="{{ln.after}}" as="s" hint-placeholder-count="2"><span style="color:{{s.c}};background:{{s.bg}};box-shadow:{{s.ring}};border-radius:4px">{{s.t}}</span></sc-for></div></sc-for>
<sc-if value="{{popOpen}}" hint-placeholder-val="{{true}}">
<div role="listbox" aria-label="Completions" style="position:absolute;left:{{popX}};top:{{popY}};width:330px;padding:5px;''' + POP + ''';border-radius:12px">
<sc-for list="{{popItems}}" as="p" hint-placeholder-count="5"><button role="option" onClick="{{p.go}}" style="width:100%;display:flex;align-items:center;gap:8px;height:28px;padding:0 8px;border:0;border-radius:7px;text-align:left;font-size:12px;background:{{p.bg}};color:#f2f2f5"><span style="width:18px;height:16px;border-radius:4px;display:flex;align-items:center;justify-content:center;font-size:9px;font-weight:700;color:#fff;background:{{p.ibg}}">{{p.ic}}</span><span class="mono" style="font-weight:600">{{p.label}}</span><span class="mono" style="flex:1;min-width:0;color:#8e8e96;font-size:11px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">{{p.desc}}</span><span style="font-size:10.5px;color:#6e6e76">{{p.key}}</span></button></sc-for>
<div style="padding:5px 8px 2px;font-size:10.5px;color:#6e6e76;border-top:1px solid rgba(255,255,255,.07);margin-top:4px">{{popFoot}}</div>
</div>
</sc-if>
</div>
<div style="flex-shrink:0;display:flex;align-items:center;gap:8px;padding:10px 12px;border-top:1px solid rgba(255,255,255,.06)"><span style="flex:1;font-size:11.5px;color:#8e8e96">{{edHint}}</span><sc-if value="{{edBtn}}" hint-placeholder-val="{{true}}"><button onClick="{{edGo}}" style="''' + BTN_PRI + '''">{{edBtn}}</button></sc-if></div>
</div>

<div style="flex:1;min-width:0;display:flex;flex-direction:column">
<div style="height:46px;flex-shrink:0;display:flex;align-items:center;gap:8px;padding:0 14px;border-bottom:1px solid rgba(255,255,255,.06)"><span style="font-size:12px;color:#8e8e96">Settings ›  Editor ›</span><span style="font-weight:600">Snippets</span><div style="flex:1"></div><button class="pill" onClick="{{addSnip}}" style="''' + BTN + '''">+ Add snippet</button></div>
<div style="flex-shrink:0;padding:6px 8px;border-bottom:1px solid rgba(255,255,255,.06)">
<sc-for list="{{snips}}" as="s" hint-placeholder-count="6"><button onClick="{{s.pick}}" style="width:100%;display:grid;grid-template-columns:64px 150px minmax(0,1fr) 120px;align-items:center;height:28px;padding:0 8px;border:0;border-radius:8px;text-align:left;font-size:12px;color:#e8e8ec;background:{{s.bg}}"><span class="mono" style="color:#ff9aab;font-weight:600">{{s.abbr}}</span><span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">{{s.name}}</span><span class="mono" style="color:#8e8e96;font-size:11px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;padding-right:8px">{{s.preview}}</span><span style="font-size:11px;color:#a6a6ae;text-align:right">{{s.dial}}</span></button></sc-for>
</div>
<div style="flex:1;min-height:0;padding:12px 16px;display:flex;flex-direction:column;gap:10px;font-size:12px">
<div style="display:flex;gap:10px"><label style="width:110px;display:flex;flex-direction:column;gap:4px"><span style="color:#a6a6ae">Abbreviation</span><input class="mono" aria-label="Abbreviation" value="{{cur.abbr}}" onInput="{{setAbbr}}" style="''' + INP + ''';color:#ff9aab;font-weight:600"></label><label style="flex:1;display:flex;flex-direction:column;gap:4px"><span style="color:#a6a6ae">Description</span><input aria-label="Description" value="{{cur.name}}" onInput="{{setName}}" style="''' + INP + '''"></label></div>
<label style="display:flex;flex-direction:column;gap:4px"><span style="color:#a6a6ae">Body</span><textarea aria-label="Snippet body" value="{{cur.body}}" onInput="{{setBody}}" spellcheck="false" style="height:78px;resize:none;padding:8px 10px;border:0;outline:0;border-radius:9px;background:rgba(0,0,0,.3);box-shadow:inset 0 0 0 1px rgba(255,255,255,.08);color:#ececf0;font-family:JetBrains Mono,monospace;font-size:12.5px;line-height:19px"></textarea></label>
<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap"><span style="color:#a6a6ae;margin-right:4px">Insert</span><sc-for list="{{phs}}" as="p" hint-placeholder-count="5"><button class="pill mono" title="{{p.tip}}" onClick="{{p.go}}" style="height:24px;padding:0 9px;border:0;border-radius:999px;font-size:11px;background:rgba(255,26,60,.14);color:#ff9aab">{{p.label}}</button></sc-for></div>
<div style="font-size:11.5px;color:#8e8e96;line-height:17px">$CURSOR — where the caret lands · $TABLE / $COLUMN — placeholders you fill in with completion, Tab jumps to the next · $SELECTION — the selected text · $DATE — today</div>
<div style="display:flex;align-items:center;gap:6px"><span style="color:#a6a6ae;width:80px;white-space:nowrap">Applies to</span><sc-for list="{{dials}}" as="d" hint-placeholder-count="4"><button role="checkbox" aria-checked="{{d.on}}" onClick="{{d.go}}" style="display:flex;align-items:center;gap:6px;height:26px;padding:0 10px 0 7px;border:0;border-radius:999px;font-size:11.5px;background:{{d.bg}};color:{{d.fg}}">''' + CHK('d.c') + '''{{d.label}}</button></sc-for></div>
<div style="display:flex;align-items:center;gap:16px"><span style="color:#a6a6ae;width:80px;white-space:nowrap">Expand with</span>''' + SEGCTL('expandKeys', 'Expand key') + '''<button role="switch" aria-checked="{{inComp}}" onClick="{{toggleComp}}" style="display:flex;align-items:center;gap:7px;border:0;background:transparent;padding:0;color:#e8e8ec;font-size:12px">''' + SW('compSw') + '''Show in completion</button></div>
</div>
</div>
</div>
</sc-if>
'''

PROD = '''<sc-if value="{{isProd}}" hint-placeholder-val="{{false}}">
<div style="flex:1;min-height:0;display:flex;gap:14px;padding:14px">
<div role="dialog" aria-label="Connection settings" style="width:380px;flex-shrink:0;display:flex;flex-direction:column;gap:12px;padding:16px 18px;''' + POP + ''';border-radius:18px;font-size:12px">
<div style="display:flex;align-items:center;gap:8px"><span style="width:20px;height:20px;border-radius:5px;display:flex;align-items:center;justify-content:center;font-size:8px;font-weight:700;color:#fff;background:#8e44c4">PG</span><span style="font-size:14px;font-weight:600">Prod PG</span><span style="font-size:11.5px;color:#8e8e96">connection</span></div>
<div style="display:flex;gap:4px"><span style="height:26px;padding:0 12px;border-radius:999px;display:flex;align-items:center;background:rgba(255,255,255,.14);font-weight:600">General</span><span style="height:26px;padding:0 12px;display:flex;align-items:center;color:#8e8e96">SSH / SSL</span><span style="height:26px;padding:0 12px;display:flex;align-items:center;color:#8e8e96">Options</span></div>
<div style="display:flex;gap:8px"><label style="flex:1;display:flex;flex-direction:column;gap:4px"><span style="color:#a6a6ae">Host</span><input class="mono" aria-label="Host" value="pg-prod.internal" style="''' + INP + '''"></label><label style="width:70px;display:flex;flex-direction:column;gap:4px"><span style="color:#a6a6ae">Port</span><input class="mono" aria-label="Port" value="5432" style="''' + INP + '''"></label></div>
<div style="height:1px;background:rgba(255,255,255,.08)"></div>
<button role="switch" aria-checked="{{prodOn}}" onClick="{{toggleProd}}" style="display:flex;align-items:center;gap:10px;border:0;background:transparent;padding:0;color:#f2f2f5;text-align:left">''' + SW('prodSw') + '''<span style="display:flex;flex-direction:column;gap:2px"><span style="font-size:13px;font-weight:600">Production data source</span><span style="font-size:11.5px;color:#8e8e96">Colored bar in its consoles, safer writes</span></span></button>
<div style="display:flex;align-items:center;gap:8px;opacity:{{prodOp}}"><span style="color:#a6a6ae;width:44px">Color</span><sc-for list="{{colors}}" as="c" hint-placeholder-count="5"><button aria-label="{{c.name}}" onClick="{{c.go}}" style="width:22px;height:22px;border:0;border-radius:50%;background:{{c.hex}};box-shadow:{{c.ring}}"></button></sc-for></div>
<sc-for list="{{rules}}" as="r" hint-placeholder-count="3"><button role="checkbox" aria-checked="{{r.on}}" onClick="{{r.go}}" style="display:flex;align-items:flex-start;gap:9px;border:0;background:transparent;padding:0;text-align:left;color:#e8e8ec;opacity:{{prodOp}}"><span style="padding-top:1px">''' + CHK('r.c') + '''</span><span style="display:flex;flex-direction:column;gap:2px"><span style="font-size:12.5px">{{r.label}}</span><span style="font-size:11px;color:#8e8e96">{{r.sub}}</span></span></button></sc-for>
<div style="margin-top:6px;padding:10px 12px;border-radius:12px;background:rgba(255,255,255,.04);display:flex;flex-direction:column;gap:6px"><span style="font-size:11px;color:#8e8e96">In the explorer</span><div style="display:flex;align-items:center;gap:8px;height:22px;font-size:12.5px"><span style="width:16px;height:16px;border-radius:4px;display:flex;align-items:center;justify-content:center;font-size:7.5px;font-weight:700;color:#fff;background:#8e44c4">PG</span><span>Prod PG</span><sc-if value="{{prodOn}}" hint-placeholder-val="{{true}}"><span style="height:17px;padding:0 7px;border-radius:999px;display:flex;align-items:center;font-size:10px;font-weight:700;color:#fff;background:{{chipBg}};box-shadow:inset 0 0 0 1px {{barLine}}">PROD</span></sc-if><div style="flex:1"></div><span style="font-size:10.5px;color:#6ee08f">● connected</span></div><span style="font-size:11px;color:#8e8e96">Its console tabs carry the same color, and ⌘K results show the tag.</span></div>
<div style="margin-top:auto;display:flex;gap:8px;justify-content:flex-end"><button class="pill" style="''' + BTN + '''">Cancel</button><button style="''' + BTN_PRI + '''">Save</button></div>
</div>

<div style="flex:1;min-width:0;position:relative;display:flex;flex-direction:column;border-radius:16px;overflow:hidden;background:rgba(0,0,0,.22);box-shadow:inset 0 0 0 1px rgba(255,255,255,.06)">
<sc-if value="{{prodOn}}" hint-placeholder-val="{{true}}">
<div style="height:24px;flex-shrink:0;display:flex;align-items:center;gap:8px;padding:0 12px;background:{{barBg}};box-shadow:inset 0 -1px 0 {{barLine}};font-size:10.5px;font-weight:700;letter-spacing:.08em;color:{{barFg}}"><span style="width:6px;height:6px;border-radius:50%;background:{{barDot}}"></span>PRODUCTION · Prod PG<div style="flex:1"></div><span style="font-weight:500;letter-spacing:0;font-size:11px;opacity:.85">{{barNote}}</span></div>
</sc-if>
<div style="height:44px;flex-shrink:0;display:flex;align-items:center;gap:6px;padding:0 10px;border-bottom:1px solid rgba(255,255,255,.06)">
<span style="height:28px;flex-shrink:0;white-space:nowrap;padding:0 12px;border-radius:999px;background:rgba(255,255,255,.13);display:flex;align-items:center;gap:7px;font-size:12.5px"><span style="color:#a6a6ae;font-size:12px">›_</span>console · shop<span style="height:17px;padding:0 6px;border-radius:999px;display:flex;align-items:center;font-size:10px;font-weight:600;color:{{chipFg}};background:{{chipBg}}">Prod PG</span></span>
<div style="flex:1"></div>
<button onClick="{{runStmt}}" style="''' + BTN_PRI + ''';flex-shrink:0;white-space:nowrap">▶ Run <span style="opacity:.75;margin-left:3px">⌘↵</span></button>
</div>
<div style="height:38px;flex-shrink:0;display:flex;align-items:center;gap:6px;padding:0 12px;border-bottom:1px solid rgba(255,255,255,.05)"><span style="font-size:11.5px;color:#8e8e96;margin-right:4px">Try a statement</span>
<sc-for list="{{stmtChips}}" as="t" hint-placeholder-count="5"><button class="pill mono" onClick="{{t.go}}" style="height:24px;padding:0 10px;border:0;border-radius:999px;font-size:11px;background:{{t.bg}};color:{{t.fg}}">{{t.label}}</button></sc-for>
</div>
<div style="flex:1;min-height:0;padding:12px 0">
<sc-for list="{{pLines}}" as="ln" hint-placeholder-count="4"><div class="mono" style="display:flex;align-items:center;height:23px;font-size:13px;white-space:pre"><span style="width:40px;flex-shrink:0;text-align:right;padding-right:14px;box-sizing:border-box;color:#4a4a52;font-size:11.5px">{{ln.n}}</span>''' + SEGS + '''</div></sc-for>
</div>
<sc-if value="{{pResult}}" hint-placeholder-val="{{false}}"><div class="mono" style="flex-shrink:0;padding:10px 14px;border-top:1px solid rgba(255,255,255,.07);font-size:12px;color:{{pResFg}}">{{pResult}}</div></sc-if>

<sc-if value="{{confirmOpen}}" hint-placeholder-val="{{true}}">
<div style="position:absolute;inset:0;background:rgba(6,6,10,.5);display:flex;align-items:center;justify-content:center">
<div role="alertdialog" aria-label="{{cTitle}}" style="width:500px;padding:18px 20px;display:flex;flex-direction:column;gap:10px;''' + POP + ''';border-radius:18px;box-shadow:inset 0 0 0 1px {{cRing}},0 24px 70px rgba(0,0,0,.6)">
<div style="display:flex;align-items:center;gap:10px"><span style="width:26px;height:26px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-weight:700;background:{{cIconBg}};color:#fff">!</span><span style="font-size:15px;font-weight:600">{{cTitle}}</span></div>
<div style="display:grid;grid-template-columns:110px minmax(0,1fr);row-gap:6px;font-size:12.5px"><sc-for list="{{cRows}}" as="r" hint-placeholder-count="4"><span style="color:#8e8e96">{{r.k}}</span><span class="mono" style="color:{{r.fg}};font-size:12px">{{r.v}}</span></sc-for></div>
<sc-if value="{{cWarn}}" hint-placeholder-val="{{false}}"><div style="padding:8px 10px;border-radius:10px;background:rgba(255,69,58,.12);color:#ff8f87;font-size:12px">{{cWarn}}</div></sc-if>
<div class="mono" style="padding:8px 10px;border-radius:10px;background:rgba(0,0,0,.3);font-size:11.5px;line-height:17px;color:#d8d8de;white-space:pre-wrap">{{cSql}}</div>
<sc-if value="{{needType}}" hint-placeholder-val="{{false}}"><label style="display:flex;flex-direction:column;gap:5px;font-size:12px"><span style="color:#c8c8ce">Type <b>Prod PG</b> to confirm</span><input aria-label="Type the data source name" value="{{typed}}" onInput="{{setTyped}}" placeholder="Prod PG" style="''' + INP + ''';height:32px;box-shadow:inset 0 0 0 1.5px {{typedRing}}"></label></sc-if>
<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:2px"><button class="pill" onClick="{{cCancel}}" style="''' + BTN + ''';height:32px;padding:0 14px">Cancel</button><button onClick="{{cRun}}" style="height:32px;padding:0 16px;border:0;border-radius:999px;background:#ff453a;color:#fff;font-weight:600;font-size:12.5px;opacity:{{cRunOp}}">{{cBtn}}</button></div>
</div>
</div>
</sc-if>
</div>
</div>
</sc-if>
'''

MAIN = section_open('Running queries &amp; locks + Snippets + Production safety', 3) + SESS + SNIP + PROD + SECTION_CLOSE

JS = r'''class Component extends DCLogic {
  constructor(p) { super(p); this.state = { scene: 'sess', auto: true, iv: '2', tick: 0, activeOnly: false, hideIdle: false, q: '', sel: '48121', ask: '', killed: [], cancelled: [], toast: '',
    snipSel: 'sel', typed0: 'sel', step: 0, expandKey: 'tab', inComp: true, nAdd: 0, snips: null,
    prod: true, color: 'red', confirmW: true, typeName: true, stmt: 'delete', confirm: true, typed: '', pRes: '' }; }
''' + JS_HELPERS + JS_KIT + r'''
  baseSnips() { return [
    { abbr: 'sel', name: 'Select everything from…', body: 'SELECT * FROM $CURSOR', dial: ['pg', 'my', 'ms', 'lite'] },
    { abbr: 'selw', name: 'Select with a filter', body: 'SELECT * FROM $TABLE WHERE $CURSOR', dial: ['pg', 'my', 'ms', 'lite'] },
    { abbr: 'cnt', name: 'Count rows', body: 'SELECT count(*) FROM $TABLE$CURSOR', dial: ['pg', 'my', 'ms', 'lite'] },
    { abbr: 'upd', name: 'Update one row by id', body: 'UPDATE $TABLE SET $CURSOR WHERE id = ;', dial: ['pg', 'my', 'ms', 'lite'] },
    { abbr: 'locks', name: 'Who is blocking whom', body: 'SELECT pid, pg_blocking_pids(pid), query FROM pg_stat_activity WHERE cardinality(pg_blocking_pids(pid)) > 0;', dial: ['pg'] },
    { abbr: 'top', name: 'First 100 rows', body: 'SELECT TOP 100 * FROM $TABLE$CURSOR', dial: ['ms'] }]; }
  renderVals() {
    const st = this.state;
    const scenes = this.sceneBar([['sess', 'Sessions & locks'], ['snip', 'Snippets'], ['prod', 'Production safety']], () => ({ ask: '', confirm: false, pRes: '', typed: '' }));
    const captions = {
      sess: 'Right-click a data source → Sessions & locks: every server session with user, application, state, how long it has run and what it waits for. Lock-wait chains are traced and highlighted (who blocks whom). Filter to active sessions, hide idle ones, search; auto-refresh every few seconds. Cancel query or Kill session after a confirmation — never your own console.',
      snip: 'Snippets expand an abbreviation: type sel and press Tab to get SELECT * FROM | with table completion ready. They also appear in completion. Settings › Editor › Snippets lists them; each has an abbreviation, a body with $CURSOR / $TABLE / $COLUMN / $SELECTION / $DATE placeholders and the dialects it applies to. Edit a body and expand again.',
      prod: 'Mark a data source as Production in its connection dialog (with a color). Its consoles get a thin colored PRODUCTION bar, and writes (INSERT, UPDATE, DELETE, MERGE, DDL) ask first, showing the statement kind, table, filter and estimated rows. Optionally, DROP and TRUNCATE require typing the data source name. Plain SELECTs run as usual.'
    };
    const out = { scenes, caption: captions[st.scene], tree: this.dtTree('Prod PG'), isSess: st.scene === 'sess', isSnip: st.scene === 'snip', isProd: st.scene === 'prod' };

    // ---------- sessions ----------
    const S0 = [
      ['48121', 'app_rw', 'checkout-api', 'idle in transaction', 724, '', "UPDATE shop.orders SET status = 'paid', paid_at = now() WHERE id = 48213;", '10.4.2.17 · xact started 13:51:08 · holds RowExclusiveLock on shop.orders'],
      ['48177', 'app_rw', 'checkout-api', 'active', 221, '48121', "UPDATE shop.orders SET status = 'shipped' WHERE id = 48213;", '10.4.2.18 · wait event Lock: transactionid'],
      ['48190', 'batch', 'order-sync', 'active', 72, '48177', 'SELECT id, status FROM shop.orders WHERE id = 48213 FOR UPDATE;', '10.4.3.40 · wait event Lock: tuple'],
      ['48203', 'reporting', 'metabase', 'active', 48, '', "SELECT date_trunc('day', created_at), sum(total) FROM shop.orders WHERE created_at > now() - interval '90 days' GROUP BY 1;", '10.4.9.12 · wait event IO: DataFileRead'],
      ['47901', 'postgres', 'autovacuum worker', 'active', 251, '', 'autovacuum: VACUUM ANALYZE shop.public.events', 'background worker'],
      ['48214', 'dt_admin', 'DataTrip', 'active', 0, '', 'SELECT pid, usename, application_name, state, query FROM pg_stat_activity;', 'this console'],
      ['48032', 'app_ro', 'catalog-api', 'idle', 2, '', 'SELECT id, sku, price FROM shop.products WHERE sku = ANY($1);', '10.4.2.31'],
      ['48055', 'app_rw', 'checkout-api', 'idle', 14, '', 'COMMIT;', '10.4.2.17'],
      ['48060', 'app_rw', 'checkout-api', 'idle', 31, '', 'SELECT 1;', '10.4.2.18'],
      ['48071', 'app_ro', 'catalog-api', 'idle', 6, '', 'SELECT count(*) FROM shop.products;', '10.4.2.31']
    ];
    let sess = S0.filter(s => st.killed.indexOf(s[0]) < 0).map(s => ({ pid: s[0], user: s[1], app: s[2], state: s[3], dur: s[4], wait: s[5], query: s[6], meta: s[7] }));
    // re-wire waits after kills/cancels
    sess.forEach(s => { if (s.wait && st.killed.indexOf(s.wait) >= 0) { s.wait = ''; if (s.pid === '48177') { s.dur = 0; } } });
    sess.forEach(s => { if (st.cancelled.indexOf(s.pid) >= 0) { s.state = 'idle in transaction'; s.dur = 3; s.query = s.query + '  -- canceled'; sess.forEach(o => { if (o.wait === s.pid) o.wait = '48121'; }); s.wait = ''; } });
    const live = sess.map(s => s.pid);
    const blocked = (pid) => sess.filter(s => s.wait === pid).map(s => s.pid);
    const chainOf = (pid) => { const r = []; let cur = blocked(pid); while (cur.length) { r.push.apply(r, cur); cur = cur.reduce((a, p) => a.concat(blocked(p)), []); } return r; };
    const roots = sess.filter(s => !s.wait && blocked(s.pid).length);
    const inChain = {}; roots.forEach(r => { inChain[r.pid] = 'root'; chainOf(r.pid).forEach(p => { inChain[p] = 'wait'; }); });
    const fmt = (sec) => sec >= 60 ? Math.floor(sec / 60) + ' min ' + String(sec % 60).padStart(2, '0') + ' s' : sec + ' s';
    const q = (st.q || '').toLowerCase();
    const shown = sess.filter(s => (!st.activeOnly || s.state === 'active') && (!st.hideIdle || s.state !== 'idle') && (!q || (s.user + ' ' + s.app + ' ' + s.query).toLowerCase().indexOf(q) >= 0));
    const selS = sess.find(s => s.pid === st.sel);
    const own = selS && selS.pid === '48214';
    const root = roots[0];
    Object.assign(out, {
      auto: st.auto, autoSw: this.sw(st.auto), toggleAuto: () => this.setState({ auto: !st.auto }), intervals: this.seg([['2', '2 s'], ['5', '5 s'], ['10', '10 s']], st.iv, (v) => this.setState({ iv: v })),
      refLabel: st.auto ? '● live · 14:03:' + String(12 + st.tick * 5).padStart(2, '0') : 'paused · 14:03:' + String(12 + st.tick * 5).padStart(2, '0'), refFg: st.auto ? '#6ee08f' : '#8e8e96', refresh: () => this.setState({ tick: (st.tick + 1) % 9 }),
      activeOnly: st.activeOnly, actSw: this.sw(st.activeOnly), toggleActive: () => this.setState({ activeOnly: !st.activeOnly }),
      hideIdle: st.hideIdle, idleSw: this.sw(st.hideIdle || st.activeOnly), idleFg: st.activeOnly ? '#6e6e76' : '#e8e8ec', toggleIdle: () => this.setState({ hideIdle: !st.hideIdle }),
      q: st.q, setQ: (e) => this.setState({ q: e.target.value }), countLabel: shown.length + ' of ' + sess.length + ' sessions · ' + sess.filter(s => s.state !== 'idle').length + ' not idle',
      chain: root ? 'Lock chain: pid ' + root.pid + ' (' + root.app + ', ' + root.state + ' for ' + fmt(root.dur + st.tick * 5) + ') blocks ' + chainOf(root.pid).length + (chainOf(root.pid).length === 1 ? ' session' : ' sessions') + ': ' + [root.pid].concat(chainOf(root.pid)).join(' → ') : '',
      selBlocker: () => root && this.setState({ sel: root.pid }),
      sg: '70px 84px 128px 196px 92px 92px minmax(0,1fr)',
      sessions: shown.map(s => { const c = inChain[s.pid]; const d = s.dur + (s.pid === '48214' ? 0 : st.tick * 5);
        return { pid: s.pid, user: s.user, app: s.app, state: s.wait ? 'waiting' : s.state, dur: fmt(d), wait: s.wait ? 'lock · ' + s.wait : '', query: s.query,
          dot: s.wait ? '#ff9f0a' : s.state === 'active' ? '#30d158' : s.state === 'idle in transaction' ? '#ff453a' : '#6e6e76', stFg: s.state === 'idle' && !s.wait ? '#8e8e96' : '#e8e8ec',
          badge: c === 'root' ? 'blocks ' + chainOf(s.pid).length : s.pid === '48214' ? 'you' : '', badgeBg: c === 'root' ? '#FF1A3C' : 'rgba(255,255,255,.18)',
          durFg: d >= 300 ? '#ff8f87' : d >= 60 ? '#ffc56b' : '#c8c8ce',
          bg: st.sel === s.pid ? 'rgba(255,255,255,.09)' : c ? 'rgba(255,26,60,.07)' : 'transparent',
          ring: (c === 'root' ? 'inset 3px 0 0 #FF1A3C' : c === 'wait' ? 'inset 3px 0 0 #ff9f0a' : 'inset 0 0 0 0 transparent') + ',inset 0 -1px 0 rgba(255,255,255,.04)',
          pick: () => this.setState({ sel: s.pid, toast: '' }) }; }),
      hasSel: !!selS, selPid: selS ? selS.pid : '', selMeta: selS ? selS.user + ' · ' + selS.app + ' · ' + selS.meta : '', selQuery: selS ? selS.query : '',
      actOp: own ? 0.35 : 1,
      askCancel: () => { if (selS && !own) this.setState({ ask: 'cancel' }); }, askKill: () => { if (selS && !own) this.setState({ ask: 'kill' }); },
      ask: !!st.ask && !!selS, askTitle: st.ask === 'kill' ? 'Kill session ' + st.sel + '?' : 'Cancel the query in ' + st.sel + '?',
      askText: st.ask === 'kill' ? 'Disconnects ' + (selS ? selS.app : '') + ' (' + (selS ? selS.user : '') + '). Its open transaction is rolled back' + (inChain[st.sel] === 'root' ? ', which releases the locks blocking ' + chainOf(st.sel).length + ' sessions.' : '.') : 'Stops the running statement. The session stays connected; the application gets an error for this query.',
      askSql: st.ask === 'kill' ? 'SELECT pg_terminate_backend(' + st.sel + ');' : 'SELECT pg_cancel_backend(' + st.sel + ');', askBtn: st.ask === 'kill' ? 'Kill session' : 'Cancel query',
      closeAsk: () => this.setState({ ask: '' }),
      doAsk: () => { if (st.ask === 'kill') this.setState({ killed: st.killed.concat([st.sel]), ask: '', toast: '✓ Session ' + st.sel + ' terminated' + (inChain[st.sel] === 'root' ? ' · waiting sessions continued' : ''), sel: (sess.find(s => s.wait === st.sel) || {}).pid || '' });
        else this.setState({ cancelled: st.cancelled.concat([st.sel]), ask: '', toast: '✓ Query in ' + st.sel + ' canceled' }); },
      toast: st.toast
    });

    // ---------- snippets ----------
    const snips = st.snips || this.baseSnips();
    const curI = Math.max(0, snips.findIndex(s => s.abbr === st.snipSel));
    const cur = snips[curI];
    const upd = (patch) => { const a = snips.map((s, i) => i === curI ? Object.assign({}, s, patch) : s); this.setState({ snips: a, snipSel: patch.abbr !== undefined ? patch.abbr : st.snipSel }); };
    const DL = { pg: 'PG', my: 'MySQL', ms: 'MSSQL', lite: 'SQLite' };
    const typed = snips.find(s => s.abbr === st.typed0) || snips[0];
    const T = 'rgba(255,26,60,.18)', TR = 'inset 0 0 0 1px rgba(255,26,60,.55)';
    const seg = (t, c, bg, ring) => ({ t, c: c || '#ececf0', bg: bg || 'transparent', ring: ring || 'none' });
    let edLines, popItems = [], popOpen = false, popX = '96px', popY = '72px', popFoot = '', edHint = '', edBtn = '', edGo = () => {};
    const tables = ['orders', 'order_items', 'customers', 'events'];
    if (st.step === 0) {
      edLines = [{ n: 1, segs: this.hl('-- type an abbreviation, then Tab'), caret: false, after: [] }, { n: 2, segs: [seg(typed.abbr, '#ececf0')], caret: true, after: [] }];
      const matches = snips.filter(s => s.abbr.indexOf(typed.abbr.slice(0, 2)) === 0 && s.dial.indexOf('pg') >= 0);
      popOpen = st.inComp; popY = '60px'; popX = '52px';
      popItems = matches.slice(0, 3).map((s, i) => ({ ic: '{}', ibg: '#b0306a', label: s.abbr, desc: s.body.replace(/\$CURSOR/g, '').replace(/\$TABLE/g, '…'), key: i === 0 || s.abbr === typed.abbr ? 'Tab' : '', bg: s.abbr === typed.abbr ? 'rgba(255,255,255,.12)' : 'transparent', go: () => this.setState({ typed0: s.abbr, step: 1 }) }))
        .concat([{ ic: 'K', ibg: '#3a3a44', label: 'SELECT', desc: 'keyword', key: '', bg: 'transparent', go: () => {} }, { ic: 'T', ibg: '#3b5b9a', label: 'sellers', desc: 'table · shop.public', key: '', bg: 'transparent', go: () => {} }]);
      popFoot = 'Tab expands the snippet · ↵ accepts · snippets are marked {}';
      edHint = st.inComp ? 'Snippets show up in completion next to keywords and tables.' : 'Snippets are hidden from completion — Tab still expands them.';
      edBtn = 'Press ' + (st.expandKey === 'tab' ? 'Tab' : st.expandKey === 'enter' ? '↵' : 'Space'); edGo = () => this.setState({ step: 1 });
    } else {
      const body = typed.body; const parts = body.split(/(\$CURSOR|\$TABLE|\$COLUMN|\$SELECTION|\$DATE)/);
      const filled = st.step === 2;
      const hasTable = body.indexOf('$TABLE') >= 0;
      const before = [], after = []; let caretSeen = false; let caretTarget = hasTable && !filled ? '$TABLE' : '$CURSOR';
      parts.forEach(p => {
        if (!p) return;
        const target = caretSeen ? after : before;
        if (p === '$TABLE') { if (filled) target.push(seg('orders', '#ececf0')); else target.push(seg('table', '#ff9aab', T, TR)); if (caretTarget === '$TABLE') caretSeen = true; }
        else if (p === '$CURSOR') { if (!hasTable && filled) before.push(seg('orders', '#ececf0')); if (caretTarget === '$CURSOR') caretSeen = true; }
        else if (p === '$COLUMN') target.push(seg('column', '#ff9aab', T, TR));
        else if (p === '$DATE') target.push(seg("'2026-11-27'", '#8fd9a8'));
        else if (p === '$SELECTION') target.push(seg('', '#ececf0'));
        else this.hl(p).forEach(x => target.push(x));
      });
      edLines = [{ n: 1, segs: this.hl('-- type an abbreviation, then Tab'), caret: false, after: [] }, { n: 2, segs: before, caret: true, after }];
      const needTable = !filled && (hasTable || /FROM\s*$/.test(body.split('$CURSOR')[0]));
      if (needTable) {
        popOpen = true; popY = '60px'; popX = '150px';
        popItems = tables.map((t, i) => ({ ic: 'T', ibg: '#3b5b9a', label: t, desc: 'shop.public', key: i === 0 ? '↵' : '', bg: i === 0 ? 'rgba(255,255,255,.12)' : 'transparent', go: () => this.setState({ step: 2 }) }));
        popFoot = hasTable ? '$TABLE placeholder · pick a table, Tab jumps to $CURSOR' : 'caret is at $CURSOR · table completion opens by itself';
        edHint = 'Expanded “' + typed.abbr + '”. ' + (hasTable ? 'The $TABLE placeholder is selected.' : 'The caret sits where $CURSOR was.'); edBtn = 'Pick orders'; edGo = () => this.setState({ step: 2 });
      } else { edHint = filled ? 'Done — the caret is at $CURSOR. Esc leaves placeholder mode.' : 'Expanded “' + typed.abbr + '”.'; edBtn = 'Start over'; edGo = () => this.setState({ step: 0 }); }
    }
    Object.assign(out, {
      tryChips: ['sel', 'selw', 'cnt', 'upd'].map(a => ({ label: a, bg: st.typed0 === a ? 'rgba(255,255,255,.2)' : 'rgba(118,118,128,.24)', go: () => this.setState({ typed0: a, step: 0 }) })),
      edLines, popOpen, popItems, popX, popY, popFoot, edHint, edBtn, edGo,
      snips: snips.map(s => ({ abbr: s.abbr, name: s.name, preview: s.body, dial: s.dial.length === 4 ? 'all SQL' : s.dial.map(d => DL[d]).join(', '), bg: s === cur ? 'rgba(255,255,255,.1)' : 'transparent', pick: () => this.setState({ snipSel: s.abbr }) })),
      cur: { abbr: cur.abbr, name: cur.name, body: cur.body },
      setAbbr: (e) => upd({ abbr: e.target.value }), setName: (e) => upd({ name: e.target.value }), setBody: (e) => upd({ body: e.target.value }),
      phs: [['$CURSOR', 'caret position'], ['$TABLE', 'table placeholder'], ['$COLUMN', 'column placeholder'], ['$SELECTION', 'selected text'], ['$DATE', 'today’s date']].map(p => ({ label: p[0], tip: p[1], go: () => upd({ body: cur.body + (/\s$/.test(cur.body) || !cur.body ? '' : ' ') + p[0] }) })),
      dials: ['pg', 'my', 'ms', 'lite'].map(d => { const on = cur.dial.indexOf(d) >= 0; return { label: DL[d], on, c: this.chk(on), bg: on ? 'rgba(255,255,255,.1)' : 'rgba(255,255,255,.04)', fg: on ? '#f2f2f5' : '#8e8e96', go: () => upd({ dial: on ? cur.dial.filter(x => x !== d) : cur.dial.concat([d]) }) }; }),
      expandKeys: this.seg([['tab', 'Tab'], ['enter', 'Enter'], ['space', 'Space']], st.expandKey, (v) => this.setState({ expandKey: v })),
      inComp: st.inComp, compSw: this.sw(st.inComp), toggleComp: () => this.setState({ inComp: !st.inComp }),
      addSnip: () => { const n = st.nAdd + 1; const a = 'new' + n; this.setState({ snips: snips.concat([{ abbr: a, name: 'New snippet', body: 'SELECT $CURSOR', dial: ['pg', 'my', 'ms', 'lite'] }]), snipSel: a, nAdd: n }); }
    });

    // ---------- production ----------
    const COL = { red: ['#FF1A3C', 'Red'], orange: ['#ff9f0a', 'Orange'], violet: ['#bf5af2', 'Violet'], blue: ['#0a84ff', 'Blue'], green: ['#30d158', 'Green'] };
    const hex = COL[st.color][0];
    const STM = {
      select: ['SELECT', "SELECT id, status, total FROM shop.public.orders\nWHERE status = 'cancelled' LIMIT 20;", '', '', ''],
      update: ['UPDATE', "UPDATE shop.public.customers\nSET marketing_opt_in = false;", 'shop.public.customers', '(no WHERE clause)', '52 340 — every row'],
      delete: ['DELETE', "DELETE FROM shop.public.orders\nWHERE status = 'cancelled'\n  AND created_at < '2025-01-01';", 'shop.public.orders', "status = 'cancelled' AND created_at < '2025-01-01'", '~12 480 (planner estimate)'],
      drop: ['DROP TABLE', 'DROP TABLE shop.public.events_archive_2023;', 'shop.public.events_archive_2023', '—', 'all 8 210 554 rows and the table'],
      truncate: ['TRUNCATE', 'TRUNCATE shop.public.events;', 'shop.public.events', '—', 'all ~3.4M rows']
    };
    const sm = STM[st.stmt]; const isWrite = st.stmt !== 'select'; const danger = st.stmt === 'drop' || st.stmt === 'truncate';
    const needType = st.prod && st.typeName && danger; const typedOk = !needType || st.typed === 'Prod PG';
    const asks = st.prod && st.confirmW && isWrite;
    const result = { select: '✓ 20 rows · 9 ms', update: '✓ UPDATE 52340 · 1.8 s · committed', delete: '✓ DELETE 12480 · 214 ms · committed', drop: '✓ DROP TABLE · 31 ms', truncate: '✓ TRUNCATE TABLE · 12 ms' };
    const pr = st.pRes;
    Object.assign(out, {
      prodOn: st.prod, prodSw: this.sw(st.prod), toggleProd: () => this.setState({ prod: !st.prod, confirm: false, pRes: '' }), prodOp: st.prod ? 1 : 0.4,
      colors: Object.keys(COL).map(k => ({ name: COL[k][1], hex: COL[k][0], ring: st.color === k ? '0 0 0 2px #1c1b22,0 0 0 4px ' + COL[k][0] : 'none', go: () => this.setState({ color: k }) })),
      rules: [['confirmW', 'Confirm before writes', 'INSERT, UPDATE, DELETE, MERGE and DDL show a summary first', st.confirmW], ['typeName', 'Type the data source name for DROP / TRUNCATE', 'An extra step for statements that remove whole tables or all rows', st.typeName]]
        .map(r => ({ label: r[1], sub: r[2], on: r[3], c: this.chk(r[3] && st.prod), go: () => { if (st.prod) this.setState({ [r[0]]: !r[3], confirm: false }); } })),
      barBg: hex + '2e', barLine: hex + '66', barFg: '#fff', barDot: hex, barNote: st.confirmW ? 'writes ask for confirmation' : 'no write confirmation',
      chipBg: st.prod ? hex + '33' : 'rgba(255,255,255,.1)', chipFg: st.prod ? '#fff' : '#c8c8ce',
      stmtChips: [['select', 'SELECT'], ['update', 'UPDATE'], ['delete', 'DELETE'], ['drop', 'DROP'], ['truncate', 'TRUNCATE']].map(t => ({ label: t[1], bg: st.stmt === t[0] ? 'rgba(255,255,255,.2)' : 'rgba(118,118,128,.2)', fg: st.stmt === t[0] ? '#fff' : '#a6a6ae', go: () => this.setState({ stmt: t[0], confirm: false, pRes: '', typed: '' }) })),
      pLines: sm[1].split('\n').map((l, i) => ({ n: i + 1, segs: this.hl(l) })),
      runStmt: () => asks ? this.setState({ confirm: true, typed: '', pRes: '' }) : this.setState({ pRes: result[st.stmt] + (st.prod && isWrite ? ' · (confirmation is off)' : '') }),
      pResult: pr, pResFg: pr && pr.indexOf('✕') === 0 ? '#ff8f87' : '#6ee08f',
      confirmOpen: st.scene === 'prod' && st.confirm && asks,
      cTitle: 'Run ' + sm[0] + ' on production?', cRing: hex + '99', cIconBg: hex,
      cRows: [{ k: 'Data source', v: 'Prod PG · shop', fg: '#ff9aab' }, { k: 'Statement', v: sm[0], fg: '#ececf0' }, { k: 'Table', v: sm[2], fg: '#ececf0' }, { k: 'Filter', v: sm[3], fg: st.stmt === 'update' ? '#ff8f87' : '#ececf0' }, { k: 'Affects', v: sm[4], fg: '#ffc56b' }],
      cWarn: st.stmt === 'update' ? 'No WHERE clause: every row in shop.public.customers will be updated.' : danger ? 'This removes data permanently and cannot be undone after commit.' : '',
      cSql: sm[1], needType, typed: st.typed, setTyped: (e) => this.setState({ typed: e.target.value }), typedRing: st.typed && !typedOk ? 'rgba(255,69,58,.7)' : typedOk && needType ? 'rgba(48,209,88,.7)' : 'rgba(255,255,255,.1)',
      cRunOp: typedOk ? 1 : 0.4, cBtn: 'Run ' + sm[0],
      cCancel: () => this.setState({ confirm: false, pRes: '✕ Canceled — nothing was sent to the server' }),
      cRun: () => { if (typedOk) this.setState({ confirm: false, pRes: result[st.stmt] }); }
    });
    return out;
  }
}'''

build('DataTrip — sessions and locks, snippets, production safety', MAIN, JS, '/home/claude/canvas/project/OpsSafety.dc.html')
