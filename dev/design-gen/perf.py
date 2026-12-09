from paykit import *

def PV():
    g = lambda lab, hole: ('<span style="margin-left:8px">{{' + lab + '}}</span><div style="display:flex;gap:4px"><sc-for list="{{' + hole + '}}" as="o" hint-placeholder-count="3"><button class="pill" onClick="{{o.pick}}" style="height:24px;padding:0 9px;border:0;border-radius:999px;font-size:11px;background:{{o.bg}};color:{{o.fg}};font-weight:{{o.w}}">{{o.label}}</button></sc-for></div>')
    return ('<div style="height:38px;flex-shrink:0;display:flex;align-items:center;gap:6px;padding:0 12px;border-bottom:1px dashed rgba(255,255,255,.1);font-size:11px;color:#6e6e76;overflow:hidden;white-space:nowrap"><span style="font-weight:600;letter-spacing:.06em;text-transform:uppercase;font-size:10px">Preview</span>'
            + g('pvL1', 'pv1') + g('pvL2', 'pv2') + g('pvL3', 'pv3') + '</div>')

# ---------------------------------------------------------------- generic blocks (insights content)
CELL = ('<span style="display:flex;align-items:center;gap:7px;min-width:0;padding:0 10px;justify-content:{{c.j}};color:{{c.fg}};font-family:{{c.ff}};font-size:{{c.fs}};white-space:nowrap;overflow:hidden">'
        '<sc-if value="{{c.bar}}" hint-placeholder-val="{{false}}"><span style="width:46px;height:6px;flex-shrink:0;border-radius:999px;background:rgba(255,255,255,.08);overflow:hidden"><span style="display:block;height:100%;width:{{c.bar}};background:{{c.barC}};border-radius:999px"></span></span></sc-if>'
        '<sc-if value="{{c.tag}}" hint-placeholder-val="{{false}}"><span style="height:17px;padding:0 7px;border-radius:999px;display:inline-flex;align-items:center;font-family:Inter,sans-serif;font-size:10.5px;font-weight:600;color:{{c.tagFg}};background:{{c.tagBg}}">{{c.tag}}</span></sc-if>'
        '<span style="overflow:hidden;text-overflow:ellipsis">{{c.v}}</span>'
        '<sc-if value="{{c.btn}}" hint-placeholder-val="{{false}}"><button class="pill" onClick="{{c.go}}" style="height:22px;padding:0 9px;border:0;border-radius:999px;background:rgba(118,118,128,.24);color:#f2f2f5;font-family:Inter,sans-serif;font-size:11.5px">{{c.btn}}</button></sc-if>'
        '</span>')

BLOCKS = '''<sc-for list="{{blocks}}" as="b" hint-placeholder-count="2">
<sc-if value="{{b.isHead}}" hint-placeholder-val="{{true}}"><div style="display:flex;align-items:center;gap:10px;min-height:30px;padding:6px 14px 4px"><b style="font-size:12.5px;font-weight:600">{{b.title}}</b><span style="font-size:11.5px;color:#8e8e96">{{b.note}}</span><div style="flex:1"></div>
<sc-if value="{{b.seg}}" hint-placeholder-val="{{false}}"><span style="font-size:11px;color:#8e8e96">{{b.segLabel}}</span>''' + SEGCTL('b.seg', 'Sort') + '''</sc-if></div></sc-if>
<sc-if value="{{b.isBanner}}" hint-placeholder-val="{{false}}"><div role="note" style="display:flex;align-items:center;gap:10px;margin:6px 12px 2px;padding:8px 12px;border-radius:10px;background:{{b.bg}};box-shadow:inset 0 0 0 1px {{b.ring}};font-size:12px;line-height:17px"><span style="font-weight:700;color:{{b.icFg}}">{{b.ic}}</span><span style="flex:1;color:#e8e8ec">{{b.text}}</span><sc-if value="{{b.btn}}" hint-placeholder-val="{{false}}"><button class="pill" onClick="{{b.go}}" style="height:24px;padding:0 10px;border:0;border-radius:999px;background:rgba(118,118,128,.26);color:#f2f2f5;font-size:11.5px;white-space:nowrap">{{b.btn}}</button></sc-if></div></sc-if>
<sc-if value="{{b.isGrid}}" hint-placeholder-val="{{true}}"><div style="margin:2px 0 4px">
<div style="display:grid;grid-template-columns:{{b.cols}};height:26px;align-items:center;background:rgba(40,40,46,.7);box-shadow:inset 0 -1px 0 rgba(255,255,255,.08);font-size:11px;font-weight:600;color:#a6a6ae"><sc-for list="{{b.head}}" as="h" hint-placeholder-count="5"><span style="padding:0 10px;text-align:{{h.a}};white-space:nowrap;color:{{h.fg}}">{{h.t}}</span></sc-for></div>
<sc-for list="{{b.rows}}" as="r" hint-placeholder-count="5"><div onClick="{{r.go}}" style="display:grid;grid-template-columns:{{b.cols}};height:{{r.h}};align-items:center;cursor:pointer;background:{{r.bg}};box-shadow:{{r.ring}}">
<sc-for list="{{r.cells}}" as="c" hint-placeholder-count="5">''' + CELL + '''</sc-for>
</div></sc-for>
</div></sc-if>
<sc-if value="{{b.isDetail}}" hint-placeholder-val="{{false}}"><div style="margin:6px 12px 8px;padding:10px 12px;border-radius:12px;background:rgba(255,255,255,.035);box-shadow:inset 0 0 0 1px rgba(255,255,255,.06);display:flex;flex-direction:column;gap:8px">
<div class="mono" style="font-size:12px;line-height:19px;white-space:pre-wrap;word-break:break-word"><sc-for list="{{b.sql}}" as="s" hint-placeholder-count="6"><span style="color:{{s.c}};background:{{s.bg}};box-shadow:{{s.ring}};border-radius:3px">{{s.t}}</span></sc-for></div>
<div style="display:flex;flex-wrap:wrap;gap:4px 18px;font-size:11.5px"><sc-for list="{{b.stats}}" as="k" hint-placeholder-count="5"><span><span style="color:#8e8e96">{{k.k}}</span> <span class="mono" style="color:{{k.c}}">{{k.v}}</span></span></sc-for></div>
<div style="display:flex;align-items:center;gap:6px"><sc-for list="{{b.acts}}" as="a" hint-placeholder-count="3"><button class="pill" onClick="{{a.go}}" style="height:26px;padding:0 11px;border:0;border-radius:999px;font-size:12px;background:{{a.bg}};color:{{a.fg}};font-weight:{{a.w}}">{{a.label}}</button></sc-for><span style="font-size:11px;color:#7c7c84;margin-left:6px">{{b.note}}</span></div>
</div></sc-if>
<sc-if value="{{b.isTiles}}" hint-placeholder-val="{{false}}"><div style="display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;margin:6px 12px 6px"><sc-for list="{{b.tiles}}" as="t" hint-placeholder-count="4"><div style="padding:10px 12px;border-radius:12px;background:rgba(255,255,255,.04);box-shadow:inset 0 0 0 1px rgba(255,255,255,.06)"><div style="font-size:11px;color:#8e8e96">{{t.label}}</div><div style="font-size:20px;font-weight:600;margin-top:2px;color:{{t.fg}}">{{t.v}}</div><div style="font-size:11px;color:#7c7c84;margin-top:2px">{{t.sub}}</div></div></sc-for></div></sc-if>
<sc-if value="{{b.isCard}}" hint-placeholder-val="{{false}}"><div style="margin:14px auto;width:620px;padding:16px 18px;border-radius:16px;background:rgba(255,255,255,.04);box-shadow:inset 0 0 0 1px {{b.ring}};display:flex;flex-direction:column;gap:10px">
<div style="display:flex;gap:10px;align-items:flex-start"><span style="width:26px;height:26px;flex-shrink:0;border-radius:50%;display:flex;align-items:center;justify-content:center;font-weight:700;color:{{b.icFg}};background:{{b.icBg}}">{{b.ic}}</span><div style="flex:1"><div style="font-size:14px;font-weight:600">{{b.title}}</div><div style="font-size:12px;color:#c8c8ce;line-height:18px;margin-top:3px">{{b.text}}</div></div></div>
<sc-for list="{{b.steps}}" as="p" hint-placeholder-count="2"><div style="display:flex;gap:10px;align-items:flex-start;padding-left:36px"><span style="width:18px;height:18px;flex-shrink:0;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:10.5px;font-weight:700;background:rgba(255,255,255,.1)">{{p.n}}</span><div style="flex:1;min-width:0"><div style="font-size:12px;color:#e8e8ec">{{p.t}}</div><sc-if value="{{p.code}}" hint-placeholder-val="{{true}}"><div class="mono" style="margin-top:4px;padding:6px 9px;border-radius:8px;background:rgba(0,0,0,.3);font-size:11.5px;color:#ff9aab;white-space:pre">{{p.code}}</div></sc-if></div></div></sc-for>
<div style="display:flex;gap:6px;padding-left:36px"><sc-for list="{{b.acts}}" as="a" hint-placeholder-count="2"><button class="pill" onClick="{{a.go}}" style="height:28px;padding:0 12px;border:0;border-radius:999px;font-size:12px;background:{{a.bg}};color:{{a.fg}};font-weight:{{a.w}}">{{a.label}}</button></sc-for></div>
</div></sc-if>
<sc-if value="{{b.isSkel}}" hint-placeholder-val="{{false}}"><div style="padding:8px 14px;display:flex;flex-direction:column;gap:12px"><div style="display:flex;align-items:center;gap:8px;font-size:12px;color:#a6a6ae"><span style="width:14px;height:14px;border-radius:50%;border:2px solid rgba(255,255,255,.12);border-top-color:#FF1A3C"></span>{{b.text}}</div><sc-for list="{{b.bars}}" as="w" hint-placeholder-count="6"><div style="display:flex;gap:16px"><span style="height:10px;border-radius:6px;background:rgba(255,255,255,.07);width:{{w}}"></span><span style="height:10px;width:60px;border-radius:6px;background:rgba(255,255,255,.05)"></span><span style="height:10px;width:60px;border-radius:6px;background:rgba(255,255,255,.05)"></span></div></sc-for></div></sc-if>
</sc-for>'''

INSIGHTS = '''<sc-if value="{{isIns}}" hint-placeholder-val="{{true}}">
<div style="flex:1;min-height:0;display:flex;flex-direction:column">
<div style="height:44px;flex-shrink:0;display:flex;align-items:center;gap:8px;padding:0 12px;border-bottom:1px solid rgba(255,255,255,.06)">
<span style="width:16px;height:16px;border-radius:4px;display:flex;align-items:center;justify-content:center;font-size:7.5px;font-weight:700;color:#fff;background:{{insIbg}}">{{insIc}}</span><b style="font-size:13px;font-weight:600">{{insTitle}}</b><span style="font-size:11.5px;color:#8e8e96">{{insSub}}</span>
<div style="flex:1"></div>
<sc-if value="{{hasRange}}" hint-placeholder-val="{{true}}">''' + SEGCTL('ranges', 'Time range') + '''</sc-if>
<span style="font-size:11.5px;color:#8e8e96">{{updLabel}}</span>
<button aria-label="Refresh" class="pill" onClick="{{refresh}}" style="width:28px;height:28px;border:0;border-radius:999px;background:rgba(118,118,128,.24);color:#f2f2f5">⟳</button>
<span title="Insights only read statistics views; actions open SQL in a console" style="height:22px;padding:0 9px;border-radius:999px;display:flex;align-items:center;font-size:11px;font-weight:600;color:#6ee08f;background:rgba(48,209,88,.12)">Read-only</span>
</div>
<div style="flex:1;min-height:0;display:flex">
<nav aria-label="Insights" style="width:176px;flex-shrink:0;padding:8px 6px;display:flex;flex-direction:column;gap:2px;border-right:1px solid rgba(255,255,255,.06)">
<sc-for list="{{insNav}}" as="n" hint-placeholder-count="6"><button class="hov" onClick="{{n.go}}" style="display:flex;align-items:center;gap:8px;height:30px;padding:0 10px;border:0;border-radius:9px;text-align:left;font-size:12.5px;background:{{n.bg}};color:{{n.fg}};font-weight:{{n.w}};opacity:{{n.op}}"><span style="flex:1;white-space:nowrap">{{n.label}}</span><span style="height:17px;padding:0 6px;border-radius:999px;display:flex;align-items:center;font-size:10.5px;font-weight:600;color:{{n.cFg}};background:{{n.cBg}}">{{n.count}}</span></button></sc-for>
<div style="flex:1"></div>
<div style="padding:8px 10px 0;font-size:10.5px;line-height:15px;color:#6e6e76">{{insFoot}}</div>
</nav>
<div style="flex:1;min-width:0;overflow:hidden;padding-bottom:8px">''' + BLOCKS + '''</div>
</div>
</div>
</sc-if>
'''

EDITOR = '''<sc-if value="{{isConsole}}" hint-placeholder-val="{{false}}">
<div style="position:relative;z-index:5;flex-shrink:0;padding:6px 0 4px">
<sc-for list="{{lines}}" as="ln" hint-placeholder-count="6">''' + LINE + '''</sc-for>
<sc-if value="{{guard}}" hint-placeholder-val="{{false}}">
<div role="alert" style="margin:6px 16px 4px 56px;display:flex;align-items:center;gap:12px;padding:9px 10px 9px 12px;border-radius:12px;background:{{gBg}};box-shadow:inset 0 0 0 1px {{gRing}}">
<span style="width:22px;height:22px;flex-shrink:0;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:12px;font-weight:700;color:#1a1a1e;background:{{gIc}}">!</span>
<div style="flex:1;min-width:0"><div style="font-size:12.5px;font-weight:600">{{gTitle}} <span style="font-weight:400;color:#c8c8ce">· {{gWhy}}</span></div><div style="font-size:11px;color:#8e8e96;margin-top:2px">{{gMeta}}</div></div>
<button onClick="{{gRun}}" style="height:28px;padding:0 12px;border:0;border-radius:999px;background:rgba(255,255,255,.14);color:#fff;font-weight:600;font-size:12px;white-space:nowrap">Run anyway <span style="opacity:.6">↵</span></button>
<button class="pill" onClick="{{gExplain}}" style="height:28px;padding:0 11px;border:0;border-radius:999px;background:rgba(118,118,128,.24);color:#f2f2f5;font-size:12px">Explain</button>
<sc-if value="{{gCanLimit}}" hint-placeholder-val="{{true}}"><button class="pill" onClick="{{gLimit}}" style="height:28px;padding:0 11px;border:0;border-radius:999px;background:rgba(118,118,128,.24);color:#f2f2f5;font-size:12px;white-space:nowrap">Add LIMIT 500</button></sc-if>
<button aria-label="Don't run" onClick="{{gClose}}" style="width:26px;height:26px;border:0;border-radius:50%;background:transparent;color:#8e8e96">✕</button>
</div>
</sc-if>
</div>
<div style="flex:1;min-height:0;position:relative;border-top:1px solid rgba(255,255,255,.06);display:flex;flex-direction:column">
<sc-if value="{{resGrid}}" hint-placeholder-val="{{false}}"><div class="mono" style="font-size:12.5px">
<div style="display:grid;grid-template-columns:{{rCols}};height:28px;background:rgba(40,40,46,.85);box-shadow:inset 0 -1px 0 rgba(255,255,255,.1)"><sc-for list="{{rHead}}" as="h" hint-placeholder-count="4"><span style="display:flex;align-items:center;padding:0 10px;font-family:Inter,sans-serif;font-size:12px;font-weight:600">{{h}}</span></sc-for></div>
<sc-for list="{{rRows}}" as="r" hint-placeholder-count="4"><div style="display:grid;grid-template-columns:{{rCols}};height:27px;box-shadow:inset 0 -1px 0 rgba(255,255,255,.05)"><sc-for list="{{r}}" as="c" hint-placeholder-count="4"><span style="display:flex;align-items:center;padding:0 10px;color:{{c.fg}};white-space:nowrap;overflow:hidden">{{c.v}}</span></sc-for></div></sc-for>
</div></sc-if>
<sc-if value="{{resWait}}" hint-placeholder-val="{{false}}"><div role="status" style="flex:1;display:flex;align-items:center;justify-content:center;gap:10px;color:#a6a6ae;font-weight:500"><span style="width:16px;height:16px;border-radius:50%;border:2px solid rgba(255,255,255,.12);border-top-color:#FF1A3C"></span>{{waitText}}</div></sc-if>
<sc-if value="{{still}}" hint-placeholder-val="{{false}}">
<div role="status" style="margin:22px auto 0;width:600px;padding:16px 18px;border-radius:16px;background:rgba(255,255,255,.04);box-shadow:inset 0 0 0 1px {{stRing}};display:flex;flex-direction:column;gap:10px">
<div style="display:flex;align-items:center;gap:12px"><span style="width:18px;height:18px;border-radius:50%;border:2px solid rgba(255,255,255,.12);border-top-color:{{stSpin}}"></span><span style="font-size:15px;font-weight:600">{{stTitle}}</span><span class="mono" style="font-size:15px;color:{{stTimeFg}}">{{stTime}}</span><div style="flex:1"></div><span style="font-size:11px;color:#7c7c84">{{stSource}}</span></div>
<div style="display:flex;gap:10px;align-items:flex-start;padding:8px 10px;border-radius:10px;background:rgba(0,0,0,.22)"><span style="height:18px;padding:0 7px;border-radius:999px;display:flex;align-items:center;font-size:10.5px;font-weight:600;white-space:nowrap;color:{{stTagFg}};background:{{stTagBg}}">{{stTag}}</span><div style="flex:1;font-size:12px;line-height:18px;color:#e8e8ec">{{stWait}}<div style="color:#8e8e96;font-size:11.5px">{{stWaitSub}}</div></div></div>
<div style="display:flex;align-items:center;gap:8px"><button class="pill" onClick="{{stExplain}}" style="height:28px;padding:0 12px;border:0;border-radius:999px;background:rgba(118,118,128,.26);color:#f2f2f5;font-size:12px">Explain plan</button><sc-if value="{{stLock}}" hint-placeholder-val="{{false}}"><button class="pill" style="height:28px;padding:0 12px;border:0;border-radius:999px;background:rgba(118,118,128,.26);color:#f2f2f5;font-size:12px">Open Sessions &amp; locks</button></sc-if><button style="height:28px;padding:0 12px;border:0;border-radius:999px;background:rgba(255,69,58,.2);color:#ff8f87;font-size:12px;font-weight:600">Cancel</button><div style="flex:1"></div><span style="font-size:11px;color:#7c7c84">{{stNote}}</span></div>
</div>
</sc-if>
<sc-if value="{{plan}}" hint-placeholder-val="{{false}}"><div style="margin:10px 16px 0;border-radius:12px;background:rgba(255,255,255,.03);box-shadow:inset 0 0 0 1px rgba(255,255,255,.06);overflow:hidden">
<div style="display:flex;align-items:center;gap:10px;height:32px;padding:0 12px;border-bottom:1px solid rgba(255,255,255,.06);font-size:12px"><b>Plan</b><span style="color:#8e8e96">{{planInfo}}</span></div>
<sc-for list="{{planRows}}" as="p" hint-placeholder-count="3"><div style="display:flex;align-items:center;gap:8px;height:30px;padding:0 12px;font-size:12px"><span style="width:{{p.ind}}"></span><b style="font-weight:600">{{p.n}}</b><span class="mono" style="font-size:11px;color:#8e8e96">{{p.d}}</span><div style="flex:1"></div><span class="mono" style="font-size:11.5px;color:#ffc56b">{{p.rows}}</span><sc-if value="{{p.slow}}" hint-placeholder-val="{{false}}"><span style="height:16px;padding:0 6px;border-radius:999px;display:flex;align-items:center;font-size:10px;color:#fff;background:#FF1A3C">{{p.slow}}</span></sc-if></div></sc-for>
<sc-if value="{{planHint}}" hint-placeholder-val="{{true}}"><div style="display:flex;align-items:center;gap:10px;padding:8px 12px;background:rgba(255,26,60,.08);border-top:1px solid rgba(255,26,60,.18);font-size:12px"><span style="flex:1">{{planHint}}</span><span class="pill" style="height:24px;padding:0 10px;border-radius:999px;background:rgba(118,118,128,.24);display:flex;align-items:center;font-size:11.5px">Copy CREATE INDEX</span></div></sc-if>
</div></sc-if>
<sc-if value="{{anno}}" hint-placeholder-val="{{false}}"><div style="margin:14px 16px 0;padding:9px 12px;border-radius:10px;border:1px dashed rgba(255,255,255,.18);font-size:11.5px;line-height:17px;color:#a6a6ae"><b style="color:#d8d8de;font-weight:600">Behind the scenes · </b>{{anno}}</div></sc-if>
</div>
</sc-if>
'''

HISTORY = '''<sc-if value="{{drawer}}" hint-placeholder-val="{{false}}">
<aside aria-label="Query history" style="position:absolute;top:56px;right:12px;bottom:12px;z-index:7;width:372px;display:flex;flex-direction:column;border-radius:18px;background:rgba(40,40,46,.96);box-shadow:inset 0 1px 0 rgba(255,255,255,.1),inset 0 0 0 .5px rgba(255,255,255,.07),0 18px 50px rgba(0,0,0,.45)">
<div style="display:flex;align-items:center;gap:8px;padding:12px 10px 8px 16px"><span style="flex:1;font-size:14px;font-weight:600">History</span>
<button class="pill" onClick="{{toggleSlow}}" style="height:24px;padding:0 10px;border:0;border-radius:999px;font-size:12px;background:{{slowBg}};color:{{slowFg}};font-weight:500">Slow only</button>
<span style="height:24px;padding:0 10px;border-radius:999px;display:flex;align-items:center;background:rgba(118,118,128,.24);font-size:12px">Payment Production</span>
<span style="width:24px;height:24px;display:flex;align-items:center;justify-content:center;color:#8e8e96">✕</span></div>
<div style="display:flex;align-items:center;gap:6px;height:28px;margin:0 12px 8px;padding:0 10px;border-radius:999px;background:rgba(118,118,128,.24);color:#9a9aa2;font-size:12px">⌕ Search history</div>
<div style="flex:1;min-height:0;overflow:hidden;padding:0 8px 10px">
<sc-for list="{{hist}}" as="h" hint-placeholder-count="5"><div onClick="{{h.go}}" style="display:flex;flex-direction:column;gap:5px;padding:9px 10px;border-radius:12px;cursor:pointer;background:{{h.bg}}">
<div style="display:flex;align-items:center;gap:7px;color:#8e8e96;font-size:11.5px"><span style="width:7px;height:7px;border-radius:50%;background:{{h.dot}}"></span>{{h.when}}<div style="flex:1"></div><sc-if value="{{h.slow}}" hint-placeholder-val="{{false}}"><span style="height:17px;padding:0 7px;border-radius:999px;display:flex;align-items:center;font-size:10.5px;font-weight:600;color:#ffc56b;background:rgba(255,159,10,.16)">slow</span></sc-if><span style="color:{{h.statFg}}">{{h.stats}}</span></div>
<div class="mono" style="font-size:12px;line-height:18px;color:#ececf0;max-height:36px;overflow:hidden">{{h.sql}}</div>
<sc-if value="{{h.reg}}" hint-placeholder-val="{{false}}"><div style="font-size:11.5px;color:#ff8f87;font-weight:500">↑ {{h.reg}}</div></sc-if>
<sc-if value="{{h.err}}" hint-placeholder-val="{{false}}"><div style="font-size:11.5px;color:#ff8f87">{{h.err}}</div></sc-if>
<sc-if value="{{h.open}}" hint-placeholder-val="{{false}}">
<div style="margin-top:4px;padding:10px;border-radius:10px;background:rgba(0,0,0,.25);display:flex;flex-direction:column;gap:8px">
<div style="font-size:11.5px;color:#c8c8ce">{{cmpTitle}}</div>
<div style="position:relative;height:76px;display:flex;align-items:flex-end;gap:6px;padding:0 2px;border-bottom:1px solid rgba(255,255,255,.1)">
<div style="position:absolute;left:0;right:0;bottom:{{cmpMed}};border-top:1px dashed rgba(255,255,255,.3)"></div>
<span style="position:absolute;left:2px;bottom:{{cmpMed}};font-size:10px;color:#a6a6ae;transform:translateY(-2px)">median {{cmpMedLabel}}</span>
<sc-for list="{{cmpBars}}" as="r" hint-placeholder-count="7"><div title="{{r.tip}}" style="flex:1;height:{{r.h}};border-radius:4px 4px 1px 1px;background:{{r.c}}"></div></sc-for>
</div>
<div style="display:flex;gap:6px;font-size:10px;color:#7c7c84"><sc-for list="{{cmpBars}}" as="r" hint-placeholder-count="7"><span style="flex:1;text-align:center">{{r.d}}</span></sc-for></div>
<div style="font-size:11px;color:#8e8e96;line-height:16px">{{cmpNote}}</div>
<div style="display:flex;gap:6px"><button class="pill" onClick="{{cmpExplain}}" style="height:24px;padding:0 10px;border:0;border-radius:999px;background:rgba(255,26,60,.18);color:#ff9aab;font-size:11.5px;font-weight:600">Explain</button><span class="pill" style="height:24px;padding:0 10px;border-radius:999px;display:flex;align-items:center;background:rgba(118,118,128,.24);font-size:11.5px">Open in console</span><span class="pill" style="height:24px;padding:0 10px;border-radius:999px;display:flex;align-items:center;background:rgba(118,118,128,.24);font-size:11.5px">All runs</span></div>
</div>
</sc-if>
</div></sc-for>
</div>
</aside>
</sc-if>
'''

PRODDLG = '''<sc-if value="{{prodDlg}}" hint-placeholder-val="{{false}}">
<div style="position:absolute;inset:0;z-index:12;background:rgba(6,6,10,.5);display:flex;align-items:center;justify-content:center">
<div role="alertdialog" aria-label="Run on production" style="width:540px;padding:20px 22px;display:flex;flex-direction:column;gap:12px;border-radius:22px;background:#2a2930;box-shadow:inset 0 1px 0 rgba(255,255,255,.1),0 30px 90px rgba(0,0,0,.6)">
<div style="display:flex;align-items:center;gap:10px"><span style="height:20px;padding:0 8px;border-radius:999px;display:flex;align-items:center;font-size:10.5px;font-weight:700;letter-spacing:.06em;color:#fff;background:rgba(255,26,60,.3);box-shadow:inset 0 0 0 1px rgba(255,26,60,.55)">PROD</span><span style="font-size:16px;font-weight:600">Run UPDATE on Payment Production?</span></div>
<div class="mono" style="padding:9px 11px;border-radius:10px;background:rgba(0,0,0,.3);font-size:11.5px;line-height:18px;color:#e8e8ec">UPDATE payments SET status = 'expired'<br>WHERE status = 'pending' AND created_at &lt; now() - interval '30 days'</div>
<div style="display:flex;flex-direction:column;gap:6px;font-size:12.5px">
<div style="display:flex;gap:10px"><span style="width:84px;color:#8e8e96">Changes</span><span>~412k rows <span style="color:#8e8e96">(planner estimate)</span></span></div>
<div style="display:flex;gap:10px;padding:6px 8px;margin:0 -8px;border-radius:8px;background:rgba(255,159,10,.1)"><span style="width:84px;color:#ffc56b">Reads</span><span>~83M rows · Seq Scan on payments <span style="color:#8e8e96">— slow, and row locks are held until it finishes</span></span></div>
<div style="display:flex;gap:10px"><span style="width:84px;color:#8e8e96">Database</span><span>payments · auto-commit</span></div>
</div>
<div style="font-size:11.5px;color:#8e8e96;line-height:17px">One dialog: the slow-query estimate joins the production confirmation instead of a second prompt. Both numbers come from the same plain EXPLAIN — nothing ran yet.</div>
<div style="display:flex;gap:8px;justify-content:flex-end"><button class="pill" onClick="{{closeProd}}" style="height:32px;padding:0 14px;border:0;border-radius:999px;background:rgba(118,118,128,.26);color:#f2f2f5;font-size:12.5px">Cancel</button><button class="pill" onClick="{{explainProd}}" style="height:32px;padding:0 14px;border:0;border-radius:999px;background:rgba(118,118,128,.26);color:#f2f2f5;font-size:12.5px">Explain first</button><button onClick="{{closeProd}}" style="height:32px;padding:0 16px;border:0;border-radius:999px;background:#FF1A3C;color:#fff;font-weight:600;font-size:12.5px">Run on production</button></div>
</div>
</div>
</sc-if>
'''

PALETTE = '''<sc-if value="{{palette}}" hint-placeholder-val="{{false}}">
<div style="position:absolute;inset:0;z-index:12;background:rgba(6,6,10,.35);display:flex;justify-content:center;padding-top:70px">
<div role="dialog" aria-label="Command palette" style="width:560px;height:max-content;border-radius:18px;background:#2c2b32;box-shadow:inset 0 1px 0 rgba(255,255,255,.1),0 30px 90px rgba(0,0,0,.6);overflow:hidden">
<div style="display:flex;align-items:center;gap:10px;height:46px;padding:0 16px;border-bottom:1px solid rgba(255,255,255,.07);font-size:14px"><span style="color:#8e8e96">⌕</span><span>perf</span><span style="width:2px;height:18px;background:#FF1A3C"></span></div>
<div style="padding:6px">
<sc-for list="{{palItems}}" as="p" hint-placeholder-count="4"><div style="display:flex;align-items:center;gap:10px;height:34px;padding:0 10px;border-radius:9px;background:{{p.bg}};font-size:13px"><span style="width:16px;color:#a6a6ae">{{p.ic}}</span><span style="flex:1">{{p.label}}</span><span style="font-size:11.5px;color:#8e8e96">{{p.key}}</span></div></sc-for>
</div>
</div>
</div>
</sc-if>
'''

SETTINGS = '''<sc-if value="{{isSettings}}" hint-placeholder-val="{{false}}">
<div style="position:absolute;inset:0;z-index:12;background:rgba(6,6,10,.5);display:flex;align-items:center;justify-content:center">
<div role="dialog" aria-label="Settings" style="width:980px;height:600px;display:flex;border-radius:22px;overflow:hidden;background:rgba(34,33,40,.96);box-shadow:inset 0 1px 0 rgba(255,255,255,.1),inset 0 0 0 .5px rgba(255,255,255,.08),0 30px 90px rgba(0,0,0,.6)">
<nav style="width:184px;flex-shrink:0;padding:16px 10px;display:flex;flex-direction:column;gap:2px;background:rgba(0,0,0,.16);border-right:1px solid rgba(255,255,255,.06)">
<div style="padding:0 10px 10px;font-size:16px;font-weight:700">Settings</div>
<sc-for list="{{stNav}}" as="c" hint-placeholder-count="8"><div style="display:flex;align-items:center;gap:9px;height:30px;padding:0 9px;border-radius:9px;font-size:12.5px;background:{{c.bg}};color:{{c.fg}};font-weight:{{c.w}}"><span style="width:20px;height:20px;border-radius:6px;display:flex;align-items:center;justify-content:center;font-size:10px;font-weight:700;color:#fff;background:{{c.ibg}}">{{c.ic}}</span>{{c.label}}<sc-if value="{{c.isNew}}" hint-placeholder-val="{{false}}"><span style="margin-left:auto;font-size:9.5px;font-weight:700;color:#ff9aab">NEW</span></sc-if></div></sc-for>
</nav>
<div style="flex:1;min-width:0;display:flex;flex-direction:column">
<div style="height:54px;flex-shrink:0;display:flex;align-items:center;gap:12px;padding:0 22px;border-bottom:1px solid rgba(255,255,255,.06)"><span style="font-size:15px;font-weight:600">Performance</span><span style="color:#8e8e96;font-size:12px">Slow-query warnings, history marks and server insights</span><div style="flex:1"></div><button class="pill" onClick="{{resetSettings}}" style="''' + BTN + '''">Reset section</button></div>
<div style="flex:1;min-height:0;display:flex;gap:22px;padding:14px 22px;overflow:hidden">
<div style="flex:1;min-width:0;display:flex;flex-direction:column;gap:8px">
<sc-for list="{{stRows}}" as="r" hint-placeholder-count="8">
<sc-if value="{{r.head}}" hint-placeholder-val="{{false}}"><div style="margin-top:4px;font-size:11px;font-weight:600;letter-spacing:.05em;text-transform:uppercase;color:#8e8e96">{{r.head}}</div></sc-if>
<sc-if value="{{r.isSw}}" hint-placeholder-val="{{true}}"><button role="switch" aria-checked="{{r.on}}" onClick="{{r.go}}" style="display:flex;align-items:center;gap:12px;border:0;background:transparent;padding:0;text-align:left;color:#f2f2f5;opacity:{{r.op}}"><span style="flex:1;min-width:0"><span style="display:block;font-size:12.5px">{{r.title}}</span><span style="display:block;font-size:11.5px;color:#8e8e96;line-height:16px">{{r.desc}}</span></span>''' + SW('r') + '''</button></sc-if>
<sc-if value="{{r.isSeg}}" hint-placeholder-val="{{false}}"><div style="display:flex;align-items:center;gap:12px;opacity:{{r.op}}"><span style="flex:1;min-width:0;font-size:12.5px">{{r.title}}<span style="display:block;font-size:11.5px;color:#8e8e96;line-height:16px">{{r.desc}}</span></span>''' + SEGCTL('r.seg', 'Option') + '''</div></sc-if>
</sc-for>
</div>
<div style="width:356px;flex-shrink:0;display:flex;flex-direction:column;gap:8px">
<div style="font-size:11px;font-weight:600;letter-spacing:.05em;text-transform:uppercase;color:#8e8e96">Per data source</div>
<div style="border-radius:12px;background:rgba(255,255,255,.03);box-shadow:inset 0 0 0 1px rgba(255,255,255,.05);overflow:hidden">
<div style="display:grid;grid-template-columns:minmax(0,1fr) 46px 46px 50px;height:28px;align-items:center;font-size:10.5px;font-weight:600;color:#8e8e96;box-shadow:inset 0 -1px 0 rgba(255,255,255,.06)"><span style="padding-left:12px">Data source</span><span>Warn</span><span>Wait</span><span>Insights</span></div>
<sc-for list="{{stSrc}}" as="d" hint-placeholder-count="5"><div style="display:grid;grid-template-columns:minmax(0,1fr) 46px 46px 50px;height:40px;align-items:center;box-shadow:inset 0 -1px 0 rgba(255,255,255,.04)">
<span style="padding-left:12px;min-width:0;overflow:hidden"><span style="display:flex;align-items:center;gap:6px;font-size:12.5px;white-space:nowrap"><span style="width:15px;height:15px;border-radius:4px;display:flex;align-items:center;justify-content:center;font-size:7px;font-weight:700;color:#fff;background:{{d.ibg}}">{{d.ic}}</span>{{d.name}}<sc-if value="{{d.prod}}" hint-placeholder-val="{{false}}"><span style="font-size:9.5px;font-weight:700;color:#ff7088">PROD</span></sc-if></span><span style="display:block;font-size:10.5px;color:#7c7c84;padding-left:21px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">{{d.note}}</span></span>
<sc-for list="{{d.sws}}" as="s" hint-placeholder-count="3"><button role="switch" aria-checked="{{s.on}}" aria-label="{{s.label}}" onClick="{{s.go}}" style="border:0;background:transparent;padding:0;display:flex;opacity:{{s.op}}">''' + SW('s') + '''</button></sc-for>
</div></sc-for>
</div>
<div style="font-size:11.5px;line-height:17px;color:#8e8e96">{{stSrcNote}}</div>
</div>
</div>
</div>
</div>
</div>
</sc-if>
'''

MENU = '''<sc-if value="{{dsMenu}}" hint-placeholder-val="{{false}}">
<div role="menu" aria-label="Payment Production" style="position:absolute;left:52px;top:46px;z-index:20;width:214px;padding:6px;''' + MENU_BG + ''';font-size:12.5px">
<sc-for list="{{menuItems}}" as="m" hint-placeholder-count="10">
<sc-if value="{{m.sep}}" hint-placeholder-val="{{false}}"><div style="height:1px;margin:5px 8px;background:rgba(255,255,255,.1)"></div></sc-if>
<sc-if value="{{m.item}}" hint-placeholder-val="{{true}}"><div style="display:flex;align-items:center;gap:9px;height:28px;padding:0 10px;border-radius:8px;background:{{m.bg}};color:{{m.fg}}"><span style="flex:1">{{m.label}}</span><sc-if value="{{m.isNew}}" hint-placeholder-val="{{false}}"><span style="font-size:9.5px;font-weight:700;color:#ff9aab">NEW</span></sc-if><span style="color:#8e8e96;font-size:11.5px">{{m.key}}</span></div></sc-if>
</sc-for>
</div>
</sc-if>'''

STAGE = PV() + '''
<div style="flex:1;min-height:0;position:relative;display:flex;flex-direction:column;padding-top:56px">
''' + CAPSULE + '''<sc-if value="{{isConsole}}" hint-placeholder-val="{{false}}">''' + PRODBAR + '''</sc-if>
''' + INSIGHTS + EDITOR + '''
<sc-if value="{{hasPill}}" hint-placeholder-val="{{false}}">''' + PILL + '''</sc-if>
''' + HISTORY + '''
<sc-if value="{{toast}}" hint-placeholder-val="{{false}}"><div role="status" style="position:absolute;left:16px;bottom:66px;z-index:10;max-width:400px;display:flex;gap:10px;align-items:flex-start;padding:11px 16px 11px 13px;border-radius:16px;background:rgba(48,48,54,.96);box-shadow:inset 0 1px 0 rgba(255,255,255,.12),0 16px 40px rgba(0,0,0,.4);font-size:12.5px;line-height:18px"><span style="color:{{toastIc}};font-weight:700">●</span><span style="flex:1">{{toast}}</span></div></sc-if>
''' + PRODDLG + PALETTE + SETTINGS + '''
</div>
'''

MAIN = section_open('Performance insights & slow query detection', 5) + STAGE + SECTION_CLOSE

JS = r'''class Component extends DCLogic {
  constructor(p) { super(p); this.state = this.initial(); }
  initial() {
    return { scene: 'insights', eng: 'pg', ist: 'ready', sec: 'top', sort: 'total', range: 'reset', qsel: 0, opened: 'tab', toast: '',
      bcase: 'big', guard: 'shown', limited: false, rt: 'long', rexpl: false, hsel: 0, slowOnly: false, notify: true,
      set: { warn: true, sel: true, rows: '1m', still: '5', wait: true, notify: true, slow: '2', reg: '3', prod: 'strict' },
      src: { prod: [true, true, true], stage: [true, true, true], beta: [true, true, true], rep: [false, true, true], local: [true, false, false] } };
  }
''' + JS_HELPERS + JS_KIT + PAY_JS + r'''
  engInfo(e) {
    return {
      pg: { ic: 'PG', ibg: '#8e44c4', name: 'Payment Production', sub: 'PostgreSQL 18.1 · pg_stat_statements 1.12', ranges: [['reset', 'Since reset · 6 d'], ['delta', 'Last hour']], since: 'Stats reset Dec 2, 09:14' },
      my: { ic: 'MY', ibg: '#c4701f', name: 'beta', sub: 'MySQL 8.4.3 · performance_schema · sys schema', ranges: [['reset', 'Since start · 3 d'], ['delta', 'Last hour']], since: 'Server up 3 d (no reset since)' },
      ms: { ic: 'MS', ibg: '#2a6fdb', name: 'Reporting', sub: 'SQL Server 2022 · Query Store on (reporting)', ranges: [['1h', 'Last hour'], ['24h', '24 h'], ['7d', '7 days']], since: 'Query Store, 15-min intervals' },
      lite: { ic: 'SQ', ibg: '#2a9d4a', name: 'local.sqlite', sub: 'SQLite 3.46 · file on this computer', ranges: [], since: '' }
    }[e];
  }
  fmtMs(ms) { if (ms >= 3600000) return (ms / 3600000).toFixed(1) + ' h'; if (ms >= 60000) return (ms / 60000).toFixed(1) + ' min'; if (ms >= 1000) return (ms / 1000).toFixed(ms >= 10000 ? 1 : 2) + ' s'; return (ms >= 10 ? ms.toFixed(0) : ms.toFixed(2)) + ' ms'; }
  fmtN(n) { if (n >= 1e9) return (n / 1e9).toFixed(1) + 'B'; if (n >= 1e6) return (n / 1e6).toFixed(1) + 'M'; if (n >= 1e4) return Math.round(n / 1e3) + 'k'; return n.toLocaleString('en-US'); }
  topData(e) {
    if (e === 'pg') return [
      ['SELECT p.id, p.amount, p.status, p.created_at FROM payments p WHERE p.customer_id = $1 ORDER BY p.created_at DESC LIMIT $2', 18420331, 34560000, 92101655, 0.6, 0.4, 41.2, 99.9, 0.8],
      ['UPDATE payments SET status = $1, captured_at = now() WHERE id = $2', 6102884, 18720000, 6102884, 1.1, 0.9, 210.4, 99.7, 1.1],
      ['SELECT count(*) FROM payment_events WHERE payment_id = $1 AND type = $2', 2204118, 17280000, 2204118, 3.2, 0.7, 880.1, 96.4, 0.9],
      ['SELECT c.merchant_id, sum(p.amount) FROM checkouts c JOIN payments p ON p.checkout_id = c.id WHERE c.merchant_id = $1 AND c.created_at >= $2 GROUP BY c.merchant_id', 41206, 14040000, 41206, 118.5, 14.1, 4120.6, 98.8, 1.4],
      ['INSERT INTO payment_events (payment_id, type, payload) VALUES ($1, $2, $3)', 31877402, 11160000, 31877402, 0.2, 0.1, 96.0, 99.9, 1.0],
      ['SELECT r.* FROM refunds r WHERE r.status = $1 AND r.created_at < $2', 1440, 8640000, 3412880, 410.2, 4210.0, 9310.4, 92.1, 0.7],
      ['SELECT * FROM payments WHERE psp_reference LIKE $1', 212, 5724000, 318, 2210.7, 19400.2, 31820.5, 61.0, 6.0]
    ];
    if (e === 'my') return [
      ['SELECT `id` , `amount` , `status` FROM `payments` WHERE `customer_id` = ? ORDER BY `created_at` DESC LIMIT ?', 2104551, 4320000, 9800211, 0, 1, 0.9],
      ['UPDATE `payments` SET `status` = ? , `captured_at` = NOW ( ) WHERE `id` = ?', 690112, 2484000, 690112, 0, 1, 1.0],
      ['SELECT COUNT ( * ) FROM `payment_events` WHERE `payment_id` = ? AND `type` = ?', 380205, 2160000, 1940112, 0, 1, 0.8],
      ['SELECT * FROM `payments` WHERE `psp_reference` LIKE ?', 37, 1188000, 3108000000, 37, 0, 5.0],
      ['INSERT INTO `payment_events` ( `payment_id` , `type` , `payload` ) VALUES (...)', 4022118, 864000, 0, 0, 1, 1.0]
    ];
    if (e === 'ms') return [
      ['SELECT TOP (@p0) i.number, i.total FROM dbo.invoices i WHERE i.merchant_id = @p1 ORDER BY i.issued_at DESC', 88412, 1940000, 412.6, 1, 1.1],
      ['EXEC dbo.usp_daily_settlement @day', 24, 1210000, 1840221.0, 2, 0.9],
      ['SELECT m.country, SUM(f.amount) FROM dbo.payments_fact f JOIN dbo.merchants m ON m.id = f.merchant_id WHERE f.day >= @p0 GROUP BY m.country', 1902, 980000, 96220.4, 1, 3.2],
      ['UPDATE dbo.invoices SET status = @p0 WHERE id = @p1', 120330, 410000, 6.1, 1, 1.0]
    ];
    return [];
  }
  hlParams(src) { return this.hl(src, true); }
  // ------------------------------------------------------------------ insights
  insights(out) {
    const st = this.state, e = st.eng, inf = this.engInfo(e);
    Object.assign(out, { isIns: true, insIc: inf.ic, insIbg: inf.ibg, insTitle: inf.name + ' — Performance', insSub: inf.sub, hasRange: inf.ranges.length > 0 && st.ist !== 'loading' && !(st.ist === 'setup' && e !== 'ms') });
    const rangeOk = inf.ranges.find(r => r[0] === st.range) ? st.range : (inf.ranges[0] || [''])[0];
    out.ranges = this.seg(inf.ranges, rangeOk, (v) => this.setState({ range: v }));
    out.updLabel = st.ist === 'loading' ? 'Reading…' : 'Updated 14:06';
    out.refresh = () => this.setState({ toast: 'Refreshed — 1 round-trip per section, on the tab’s own read-only session.', toastIc: '#6ee08f' });
    out.capTabs = this.capTabsOf([['Console 1', 'payments'], ['Performance', inf.name, '#30d158'], ['Sessions & locks', inf.name]], 1);
    out.capControls = false;
    const lite = e === 'lite';
    const names = { pg: ['Top queries', 'Indexes', 'Tables & vacuum', 'Transactions', 'Cache & I/O'], my: ['Top statements', 'Indexes', 'Tables', 'Transactions', 'Buffer pool'], ms: ['Top queries', 'Indexes', 'Tables', 'Transactions', 'Memory'], lite: ['Top queries', 'Indexes', 'Tables', 'Transactions', 'Cache'] }[e];
    const counts = { pg: [['1,284', 'n'], ['5', 'w'], ['1', 'w'], ['2', 'r'], ['99.3%', 'n']], my: [['412', 'n'], ['3', 'w'], ['1', 'w'], ['1', 'w'], ['99.7%', 'n']], ms: [['96', 'n'], ['2', 'w'], ['—', 'n'], ['0', 'n'], ['PLE 41 min', 'n']], lite: [['n/a', 'n'], ['n/a', 'n'], ['n/a', 'n'], ['n/a', 'n'], ['n/a', 'n']] }[e];
    if (st.ist === 'setup' && e === 'pg') counts[0] = ['setup', 'w'];
    if (st.ist === 'setup' && e === 'my') { counts[0] = ['off', 'w']; counts[1] = ['off', 'w']; }
    if (st.ist === 'denied' && e !== 'lite') counts[0] = ['limited', 'w'];
    const tone = { n: ['#a6a6ae', 'rgba(118,118,128,.2)'], w: ['#ffc56b', 'rgba(255,159,10,.16)'], r: ['#ff8f87', 'rgba(255,69,58,.18)'] };
    const ids = ['top', 'idx', 'tables', 'tx', 'cache', 'mine'];
    const sec = lite ? 'mine' : st.sec;
    out.insNav = ids.map((id, i) => {
      const c = id === 'mine' ? [lite ? '2' : '3', 'w'] : counts[i];
      const dis = lite && id !== 'mine';
      return { label: id === 'mine' ? 'My slow queries' : names[i], count: c[0], cFg: tone[c[1]][0], cBg: tone[c[1]][1], bg: sec === id ? 'rgba(255,255,255,.12)' : 'transparent', fg: sec === id ? '#fff' : '#c8c8ce', w: sec === id ? 600 : 400, op: dis ? 0.45 : 1, go: () => { if (!dis) this.setState({ sec: id, qsel: 0, toast: '' }); } };
    });
    out.insFoot = lite ? 'SQLite has no server statistics. Your own slow runs are still tracked.' : (inf.since + '. Only reads statistics views; never changes anything.');
    const B = [];
    const head = (title, note, seg, segLabel) => B.push({ isHead: true, title, note: note || '', seg: seg || null, segLabel: segLabel || '' });
    const banner = (text, tn, btn, go) => B.push({ isBanner: true, text, ic: tn === 'w' ? '!' : 'i', icFg: tn === 'w' ? '#ffc56b' : '#8fb4ff', bg: tn === 'w' ? 'rgba(255,159,10,.1)' : 'rgba(91,141,239,.12)', ring: tn === 'w' ? 'rgba(255,159,10,.25)' : 'rgba(91,141,239,.25)', btn: btn || '', go: go || (() => {}) });
    const grid = (cols, head, rows) => B.push({ isGrid: true, cols, head: head.map(h => typeof h === 'string' ? { t: h, a: 'left', fg: '#a6a6ae' } : h), rows });
    const card = (x) => B.push(Object.assign({ isCard: true, ring: 'rgba(255,255,255,.08)', steps: [], acts: [] }, x));
    const act = (label, go, pri) => ({ label, go: go || (() => {}), bg: pri ? '#FF1A3C' : 'rgba(118,118,128,.26)', fg: '#fff', w: pri ? 600 : 500 });
    const C = (v, o) => Object.assign({ v: String(v), fg: '#e8e8ec', j: 'flex-start', ff: 'Inter,sans-serif', fs: '12px', bar: '', barC: '', tag: '', tagFg: '', tagBg: '', btn: '', go: () => {} }, o || {});
    const R = (cells, i, sel, go) => ({ cells, h: '30px', bg: sel ? 'rgba(255,255,255,.08)' : 'transparent', ring: sel ? 'inset 2px 0 0 #FF1A3C' : 'none', go: go || (() => {}) });
    const num = (v, fg) => C(v, { j: 'flex-end', ff: 'JetBrains Mono,monospace', fs: '11.5px', fg: fg || '#e8e8ec' });
    const toConsole = (what) => () => this.setState({ toast: what + ' — opened in a new console on ' + inf.name + '. Nothing ran.' + (e === 'pg' ? ' Running it asks for production confirmation (DROP: type the name).' : ''), toastIc: '#8fb4ff' });

    if (st.ist === 'loading') { B.push({ isSkel: true, text: { pg: 'Reading pg_stat_statements…', my: 'Reading events_statements_summary_by_digest…', ms: 'Reading Query Store…', lite: 'Reading local history…' }[e], bars: ['62%', '48%', '71%', '40%', '55%', '66%', '38%'] }); out.blocks = B; return; }

    if (sec === 'top') {
      if (st.ist === 'setup' && e === 'pg') {
        card({ ic: '!', icFg: '#1a1a1e', icBg: '#ff9f0a', ring: 'rgba(255,159,10,.3)', title: 'pg_stat_statements isn’t set up on Payment Production', text: 'Top queries need the pg_stat_statements extension. Checked: it is not in shared_preload_libraries, so the server must load it at start. Indexes, tables, transactions and cache below work without it.',
          steps: [{ n: 1, t: 'Load the library (needs a restart). Managed PostgreSQL (RDS, Cloud SQL, Azure): set it in the parameter group instead.', code: "ALTER SYSTEM SET shared_preload_libraries = 'pg_stat_statements';" }, { n: 2, t: 'After the restart, create the extension in this database (needs CREATE privilege).', code: 'CREATE EXTENSION IF NOT EXISTS pg_stat_statements;' }],
          acts: [act('Open setup SQL in console', toConsole('Setup SQL'), true), act('Check again', () => this.setState({ ist: 'ready', toast: 'pg_stat_statements found — collecting since now.', toastIc: '#6ee08f' }))] });
        out.blocks = B; return;
      }
      if (st.ist === 'setup' && e === 'my') {
        card({ ic: '!', icFg: '#1a1a1e', icBg: '#ff9f0a', ring: 'rgba(255,159,10,.3)', title: 'performance_schema is off on beta', text: 'Top statements and index usage come from performance_schema, which can only be turned on at server start (MariaDB has it off by default). Tables and transactions below still work.',
          steps: [{ n: 1, t: 'In my.cnf, under [mysqld] — then restart the server:', code: 'performance_schema = ON' }, { n: 2, t: 'Optional: the sys schema (bundled with MySQL 5.7+, MariaDB 10.6+) adds unused and redundant index views.', code: '' }],
          acts: [act('Check again', () => this.setState({ ist: 'ready' }), true)] });
        out.blocks = B; return;
      }
      if (st.ist === 'denied' && e === 'my') {
        card({ ic: '✕', icFg: '#fff', icBg: '#ff453a', ring: 'rgba(255,69,58,.3)', title: 'No permission to read performance_schema', text: 'SELECT command denied to user ’beta_ro’@’%’ for table ’events_statements_summary_by_digest’. Ask an admin for read access:',
          steps: [{ n: 1, t: 'Read-only, no other privileges needed:', code: "GRANT SELECT ON performance_schema.* TO 'beta_ro'@'%';" }], acts: [act('Copy GRANT', () => {}), act('Check again', () => this.setState({ ist: 'ready' }), true)] });
        out.blocks = B; return;
      }
      if (st.ist === 'denied' && e === 'ms') {
        card({ ic: '✕', icFg: '#fff', icBg: '#ff453a', ring: 'rgba(255,69,58,.3)', title: 'VIEW SERVER PERFORMANCE STATE permission was denied', text: 'Query statistics need it on SQL Server 2022 (VIEW SERVER STATE on older versions). Query Store needs VIEW DATABASE STATE on reporting.',
          steps: [{ n: 1, t: 'Ask an admin to run:', code: 'GRANT VIEW SERVER PERFORMANCE STATE TO [reporting_ro];' }], acts: [act('Copy GRANT', () => {}), act('Check again', () => this.setState({ ist: 'ready' }), true)] });
        out.blocks = B; return;
      }
      const data = this.topData(e);
      if (e === 'pg') {
        const delta = rangeOk === 'delta';
        const scale = [0.004, 0.006, 0.005, 0.009, 0.006, 0, 0.21];
        let rows = data.map((d, i) => ({ i, sql: d[0], calls: delta ? Math.round(d[1] * scale[i]) : d[1], total: delta ? d[2] * scale[i] : d[2], rows: delta ? Math.round(d[3] * scale[i]) : d[3], min: d[4], mean: d[2] / d[1], max: d[6], hit: d[7], sd: d[8] }));
        if (delta) rows = rows.filter(r => r.calls > 0);
        const sum = rows.reduce((a, r) => a + r.total, 0);
        const key = { total: 'total', mean: 'mean', calls: 'calls', rows: 'rows' }[st.sort];
        rows.sort((a, b) => b[key] - a[key]);
        if (delta) banner('Last hour = the difference between two readings DataTrip took while this tab was open (13:06 and 14:06). Open the tab earlier to cover a longer window; the server keeps only totals since reset.', 'i');
        if (st.ist === 'denied') banner('Query text of other roles shows as <insufficient privilege>. Your role (app_readonly) can see its own statements only — ask for pg_read_all_stats to see all.', 'w', 'Copy GRANT');
        head(delta ? 'Top queries · last hour' : 'Top queries · since reset 6 days ago', this.fmtMs(sum) + ' of execution in ' + (delta ? rows.length : '1,284') + ' normalized statements', this.seg([['total', 'Total time'], ['mean', 'Mean'], ['calls', 'Calls'], ['rows', 'Rows']], st.sort, (v) => this.setState({ sort: v, qsel: 0 })), 'Sort');
        const sel = Math.min(st.qsel, rows.length - 1);
        const hidden = (r) => st.ist === 'denied' && (r.i === 2 || r.i === 4);
        grid('minmax(0,1fr) 84px 84px 80px 120px 80px', ['Query', { t: 'Calls', a: 'right', fg: st.sort === 'calls' ? '#fff' : '#a6a6ae' }, { t: 'Total', a: 'right', fg: st.sort === 'total' ? '#fff' : '#a6a6ae' }, { t: 'Mean', a: 'right', fg: st.sort === 'mean' ? '#fff' : '#a6a6ae' }, { t: '% of total', a: 'left', fg: '#a6a6ae' }, { t: 'Rows', a: 'right', fg: st.sort === 'rows' ? '#fff' : '#a6a6ae' }],
          rows.map((r, i) => { const pct = r.total / sum * 100; return R([C(hidden(r) ? '<insufficient privilege>' : r.sql, { ff: 'JetBrains Mono,monospace', fs: '11.5px', fg: hidden(r) ? '#8e8e96' : '#ececf0' }), num(this.fmtN(r.calls)), num(this.fmtMs(r.total)), num(this.fmtMs(r.mean), r.mean > 1000 ? '#ff8f87' : (r.mean > 100 ? '#ffc56b' : '#e8e8ec')), C(pct.toFixed(1) + '%', { bar: Math.max(3, pct) + '%', barC: i === 0 ? '#FF1A3C' : 'rgba(255,112,136,.6)', ff: 'JetBrains Mono,monospace', fs: '11.5px' }), num(this.fmtN(r.rows))], i, i === sel, () => this.setState({ qsel: i })); }));
        const q = rows[sel];
        if (q && !hidden(q)) B.push({ isDetail: true, sql: this.hlParams(q.sql), stats: [{ k: 'Calls', v: this.fmtN(q.calls), c: '#e8e8ec' }, { k: 'Mean', v: this.fmtMs(q.mean) + ' ± ' + this.fmtMs(q.sd * q.mean / 2), c: '#ffc56b' }, { k: 'Min / max', v: this.fmtMs(q.min) + ' / ' + this.fmtMs(q.max), c: '#e8e8ec' }, { k: 'Rows per call', v: (q.rows / q.calls).toFixed(1), c: '#e8e8ec' }, { k: 'Buffer hit', v: q.hit + '%', c: q.hit < 95 ? '#ff8f87' : '#6ee08f' }],
          acts: [act('Explain (generic plan)', () => this.setState({ toast: 'EXPLAIN (GENERIC_PLAN) — plans the $n placeholders without values (PostgreSQL 16+). Shown in a new console’s plan view.', toastIc: '#8fb4ff' }), true), act('Open in console', toConsole('The query')), act('Copy', () => {})], note: '$1…$n stay placeholders — Run asks for values in the parameters popover.' });
      } else if (e === 'my') {
        const sum = data.reduce((a, d) => a + d[2], 0);
        head('Top statements · since server start 3 days ago', this.fmtMs(sum) + ' in 412 digests · performance_schema.events_statements_summary_by_digest');
        const sel = Math.min(st.qsel, data.length - 1);
        grid('minmax(0,1fr) 80px 84px 80px 96px 70px', ['Digest', { t: 'Count', a: 'right', fg: '#a6a6ae' }, { t: 'Total', a: 'right', fg: '#fff' }, { t: 'Avg', a: 'right', fg: '#a6a6ae' }, { t: 'Rows examined', a: 'right', fg: '#a6a6ae' }, { t: 'No index', a: 'right', fg: '#a6a6ae' }],
          data.map((d, i) => R([C(d[0], { ff: 'JetBrains Mono,monospace', fs: '11.5px' }), num(this.fmtN(d[1])), num(this.fmtMs(d[2])), num(this.fmtMs(d[2] / d[1]), d[2] / d[1] > 1000 ? '#ff8f87' : '#e8e8ec'), num(this.fmtN(d[3]), d[3] > 1e8 ? '#ff8f87' : '#e8e8ec'), num(d[4] ? this.fmtN(d[4]) : '—', d[4] ? '#ffc56b' : '#8e8e96')], i, i === sel, () => this.setState({ qsel: i }))));
        const q = data[sel];
        B.push({ isDetail: true, sql: this.hlParams(q[0].replace(/`/g, '')), stats: [{ k: 'Count', v: this.fmtN(q[1]), c: '#e8e8ec' }, { k: 'Avg', v: this.fmtMs(q[2] / q[1]), c: '#ffc56b' }, { k: 'Rows examined / call', v: this.fmtN(Math.round(q[3] / q[1])), c: '#e8e8ec' }, { k: 'Full scans', v: q[4] ? String(q[4]) : '0', c: q[4] ? '#ffc56b' : '#6ee08f' }],
          acts: [act('Explain sample', () => this.setState({ toast: 'EXPLAIN FORMAT=JSON of QUERY_SAMPLE_TEXT — a real statement with literals, captured by the server (MySQL 8.0.3+).', toastIc: '#8fb4ff' }), true), act('Open in console', toConsole('The sample statement')), act('Copy digest', () => {})], note: 'Digests replace literals with ?; Explain uses the server’s query sample.' });
      } else if (e === 'ms') {
        const sum = data.reduce((a, d) => a + d[2], 0);
        if (st.ist === 'setup') banner('Query Store is off for reporting, so this list comes from the plan cache since the last restart (3 d) and loses queries whose plans were evicted. Turn Query Store on for time ranges.', 'w', 'Open SQL in console', toConsole('ALTER DATABASE [reporting] SET QUERY_STORE = ON'));
        head('Top queries · ' + ({ '1h': 'last hour', '24h': 'last 24 h', '7d': 'last 7 days' }[rangeOk] || 'plan cache'), this.fmtMs(sum) + ' of execution · sys.query_store_runtime_stats');
        const sel = Math.min(st.qsel, data.length - 1);
        grid('minmax(0,1fr) 84px 90px 90px 70px', ['Query', { t: 'Executions', a: 'right', fg: '#a6a6ae' }, { t: 'Total', a: 'right', fg: '#fff' }, { t: 'Avg duration', a: 'right', fg: '#a6a6ae' }, { t: 'Plans', a: 'right', fg: '#a6a6ae' }],
          data.map((d, i) => R([C(d[0], { ff: 'JetBrains Mono,monospace', fs: '11.5px' }), num(this.fmtN(d[1])), num(this.fmtMs(d[2])), num(this.fmtMs(d[2] / d[1]), d[2] / d[1] > 1000 ? '#ff8f87' : '#e8e8ec'), C(d[4] > 1 ? '' : '1', { j: 'flex-end', tag: d[4] > 1 ? d[4] + ' plans' : '', tagFg: '#ffc56b', tagBg: 'rgba(255,159,10,.16)', ff: 'JetBrains Mono,monospace', fs: '11.5px' })], i, i === sel, () => this.setState({ qsel: i }))));
        const q = data[sel];
        B.push({ isDetail: true, sql: this.hlParams(q[0]), stats: [{ k: 'Executions', v: this.fmtN(q[1]), c: '#e8e8ec' }, { k: 'Avg', v: this.fmtMs(q[2] / q[1]), c: '#ffc56b' }, { k: 'Avg logical reads', v: this.fmtN(Math.round(q[3])), c: '#e8e8ec' }],
          acts: [act('Show plan', () => this.setState({ toast: 'Cached plan from Query Store (sys.query_store_plan) — shown in the plan view; nothing is executed.', toastIc: '#8fb4ff' }), true), act('Open in console', toConsole('The query')), act('Copy', () => {})], note: q[4] > 1 ? 'Several plans for one query can mean a plan regression; Show plan lists them. Never re-run.' : 'Plans come from Query Store / plan cache — never re-run.' });
      }
    }
    if (sec === 'idx') {
      if (e === 'my' && st.ist === 'setup') { card({ ic: '!', icFg: '#1a1a1e', icBg: '#ff9f0a', title: 'Index usage needs performance_schema', text: 'sys.schema_unused_indexes and sys.schema_redundant_indexes read it. Turn it on (see Top statements).' }); out.blocks = B; return; }
      const since = { pg: 'idx_scan = 0 since stats reset (6 d) · pg_stat_user_indexes', my: 'no reads since server start (3 d) · sys.schema_unused_indexes', ms: 'no seeks/scans/lookups since restart (3 d) · sys.dm_db_index_usage_stats' }[e];
      banner('Usage is counted per server and since the last reset/restart. An index used by a monthly job or only on a replica looks unused here — check before dropping.', 'w');
      head('Unused indexes', since);
      const un = e === 'ms' ? [['IX_invoices_status', 'dbo.invoices (status)', '1.2 GB', '0', '310k writes']] : (e === 'my' ? [['payments_status_idx', 'payments (status)', '1.1 GB', '0', '690k writes'], ['payment_events_type_idx', 'payment_events (type)', '2.4 GB', '0', '4.0M writes']] : [['payments_status_idx', 'payments (status)', '2.9 GB', '0', '6.1M writes'], ['payment_events_type_idx', 'payment_events (type)', '6.1 GB', '0', '31.9M writes'], ['refunds_reason_trgm', 'refunds USING gin (reason gin_trgm_ops)', '210 MB', '0', '41k writes']]);
      const drop = (n) => e === 'pg' ? 'DROP INDEX CONCURRENTLY IF EXISTS public.' + n + ';' : (e === 'my' ? 'ALTER TABLE payments DROP INDEX ' + n + ';' : 'DROP INDEX ' + n + ' ON dbo.invoices;');
      grid('minmax(0,1.1fr) minmax(0,1.2fr) 70px 56px 112px 76px', ['Index', 'On', { t: 'Size', a: 'right', fg: '#a6a6ae' }, { t: 'Scans', a: 'right', fg: '#a6a6ae' }, { t: 'Cost', a: 'right', fg: '#a6a6ae' }, ''],
        un.map((u, i) => R([C(u[0], { ff: 'JetBrains Mono,monospace', fs: '11.5px' }), C(u[1], { fg: '#a6a6ae', fs: '11.5px' }), num(u[2], '#ffc56b'), num(u[3], '#ff8f87'), num(u[4], '#a6a6ae'), C('', { btn: 'Drop…', go: toConsole(drop(u[0])), j: 'flex-end' })], i, false)));
      if (e !== 'ms') {
        head('Duplicate or covered', e === 'pg' ? 'same columns, or a prefix of another index on the same table' : 'sys.schema_redundant_indexes');
        const dup = [['payments_customer_id_idx', '(customer_id) — covered by payments_customer_created_idx (customer_id, created_at)', '1.8 GB'], ['checkouts_merchant_idx2', '(merchant_id) — identical to checkouts_merchant_id_idx', '940 MB']];
        grid('minmax(0,1.1fr) minmax(0,2.2fr) 76px 76px', ['Index', 'Why', { t: 'Size', a: 'right', fg: '#a6a6ae' }, ''], dup.map((d, i) => R([C(d[0], { ff: 'JetBrains Mono,monospace', fs: '11.5px' }), C(d[1], { fg: '#c8c8ce', fs: '11.5px' }), num(d[2], '#ffc56b'), C('', { btn: 'Drop…', go: toConsole(drop(d[0])), j: 'flex-end' })], i, false)));
      }
      B.push({ isHead: true, title: '', note: 'Primary keys, unique indexes and indexes behind constraints are never listed. Drop… only writes the SQL into a console.', seg: null, segLabel: '' });
    }
    if (sec === 'tables') {
      if (e === 'pg') {
        head('Dead rows & maintenance', 'pg_stat_user_tables · bloat itself needs pgstattuple, which isn’t run automatically');
        const t = [['payment_events', 310e6, 58.2e6, '96 GB', '9 days ago', '2 days ago', true], ['payments', 83.2e6, 4.1e6, '41 GB', '6 h ago', '2 h ago'], ['checkouts', 64.0e6, 1.9e6, '22 GB', '14 h ago', '3 h ago'], ['refunds', 2.1e6, 12e3, '640 MB', '1 day ago', '35 min ago'], ['disputes', 118e3, 0, '38 MB', '—', '4 days ago']];
        grid('minmax(0,1fr) 80px 80px 110px 70px 104px 104px 96px', ['Table', { t: 'Live', a: 'right', fg: '#a6a6ae' }, { t: 'Dead', a: 'right', fg: '#a6a6ae' }, 'Dead %', { t: 'Size', a: 'right', fg: '#a6a6ae' }, 'Autovacuum', 'Autoanalyze', ''],
          t.map((r, i) => { const pct = r[2] / (r[1] + r[2]) * 100; return R([C(r[0], { ff: 'JetBrains Mono,monospace', fs: '11.5px' }), num(this.fmtN(r[1])), num(this.fmtN(r[2]), pct > 10 ? '#ff8f87' : '#e8e8ec'), C(pct.toFixed(1) + '%', { bar: Math.max(2, pct * 4) + '%', barC: pct > 10 ? '#ff453a' : 'rgba(255,255,255,.4)', ff: 'JetBrains Mono,monospace', fs: '11.5px' }), num(r[3]), C(r[4], { fg: r[6] ? '#ff8f87' : '#c8c8ce', fs: '11.5px' }), C(r[5], { fg: '#c8c8ce', fs: '11.5px' }), C('', { btn: r[6] ? 'VACUUM…' : '', go: toConsole('VACUUM (ANALYZE, VERBOSE) public.' + r[0] + ';'), j: 'flex-end' })], i, false); }));
        banner('payment_events: autovacuum hasn’t finished in 9 days. A long transaction (pid 50311, 41 min) holds back cleanup — see Transactions.', 'w', 'Transactions', () => this.setState({ sec: 'tx' }));
      } else if (e === 'my') {
        head('Tables', 'information_schema.TABLES · DATA_FREE is reclaimable space');
        grid('minmax(0,1fr) 90px 90px 90px 96px', ['Table', { t: 'Rows (est.)', a: 'right', fg: '#a6a6ae' }, { t: 'Data', a: 'right', fg: '#a6a6ae' }, { t: 'Free', a: 'right', fg: '#a6a6ae' }, ''], [['payment_events', '41.0M', '18 GB', '6.2 GB', true], ['payments', '9.6M', '4.1 GB', '120 MB'], ['refunds', '220k', '64 MB', '4 MB']].map((r, i) => R([C(r[0], { ff: 'JetBrains Mono,monospace', fs: '11.5px' }), num(r[1]), num(r[2]), num(r[3], r[4] ? '#ffc56b' : '#e8e8ec'), C('', { btn: r[4] ? 'OPTIMIZE…' : '', go: toConsole('OPTIMIZE TABLE payment_events;'), j: 'flex-end' })], i, false)));
      } else {
        head('Tables & fragmentation', 'sys.dm_db_partition_stats · fragmentation via dm_db_index_physical_stats (LIMITED, on request)');
        grid('minmax(0,1fr) 90px 90px 110px 96px', ['Table', { t: 'Rows', a: 'right', fg: '#a6a6ae' }, { t: 'Reserved', a: 'right', fg: '#a6a6ae' }, { t: 'Fragmentation', a: 'right', fg: '#a6a6ae' }, ''], [['dbo.payments_fact', '410M', '88 GB', '31%', true], ['dbo.invoices', '12.0M', '9.4 GB', '6%'], ['dbo.merchants', '18k', '12 MB', '—']].map((r, i) => R([C(r[0], { ff: 'JetBrains Mono,monospace', fs: '11.5px' }), num(r[1]), num(r[2]), num(r[3], r[4] ? '#ffc56b' : '#e8e8ec'), C('', { btn: r[4] ? 'REORGANIZE…' : '', go: toConsole('ALTER INDEX ALL ON dbo.payments_fact REORGANIZE;'), j: 'flex-end' })], i, false)));
      }
    }
    if (sec === 'tx') {
      head('Long-running and idle-in-transaction', { pg: 'pg_stat_activity · open longer than 5 min', my: 'information_schema.INNODB_TRX · open longer than 5 min', ms: 'sys.dm_tran_active_transactions · open longer than 5 min' }[e]);
      const rows = e === 'pg' ? [['48122', 'checkout-worker', 'idle in transaction', '12 min 04 s', 'blocks 3', "UPDATE payments SET status = 'captured' WHERE id = 99120731"], ['50311', 'metabase', 'active', '41 min 10 s', 'holds back vacuum', 'SELECT … FROM payment_events e JOIN payments p …'], ['50877', 'ops (psql)', 'idle in transaction', '6 min 31 s', '', 'DELETE FROM disputes WHERE created_at < …']] : (e === 'my' ? [['3312', 'checkout-worker', 'idle in transaction', '9 min 12 s', 'blocks 1', 'UPDATE payments SET status = ? …']] : []);
      if (!rows.length) B.push({ isHead: true, title: '', note: 'Nothing open longer than 5 minutes.', seg: null, segLabel: '' });
      else grid('70px 130px 140px 100px 130px minmax(0,1fr)', ['pid', 'Application', 'State', { t: 'Open for', a: 'right', fg: '#a6a6ae' }, 'Impact', 'Last statement'], rows.map((r, i) => R([C(r[0], { ff: 'JetBrains Mono,monospace', fs: '11.5px', fg: '#ffc56b' }), C(r[1], { fs: '11.5px' }), C(r[2], { fg: r[2] === 'active' ? '#6ee08f' : '#ffc56b', fs: '11.5px' }), num(r[3], '#ff8f87'), C('', { tag: r[4], tagFg: '#ff8f87', tagBg: r[4] ? 'rgba(255,69,58,.16)' : 'transparent' }), C(r[5], { ff: 'JetBrains Mono,monospace', fs: '11px', fg: '#a6a6ae' })], i, false)));
      B.push({ isBanner: true, text: 'Cancel and kill live in Sessions & locks, with their confirmations — Insights only points there.', ic: 'i', icFg: '#8fb4ff', bg: 'rgba(91,141,239,.12)', ring: 'rgba(91,141,239,.25)', btn: 'Open Sessions & locks', go: () => this.setState({ toast: 'Sessions & locks opens filtered to these pids.', toastIc: '#8fb4ff' }) });
    }
    if (sec === 'cache') {
      const tiles = { pg: [['Cache hit', '99.31%', 'pg_stat_database · blks_hit', '#6ee08f'], ['Index hit', '99.82%', 'pg_statio_user_indexes', '#6ee08f'], ['Temp files', '14.2 GB', 'since reset · work_mem 16 MB', '#ffc56b'], ['Deadlocks', '3', 'since reset', '#ffc56b']], my: [['Buffer pool hit', '99.71%', 'read_requests vs reads', '#6ee08f'], ['Pool used', '91%', 'of 24 GB', '#e8e8ec'], ['Tmp disk tables', '12%', 'of all tmp tables', '#ffc56b'], ['Deadlocks', '1', 'since start', '#ffc56b']], ms: [['Buffer cache hit', '99.9%', 'performance counters', '#6ee08f'], ['Page life exp.', '41 min', 'per NUMA node avg', '#e8e8ec'], ['Memory grants pending', '0', 'now', '#6ee08f'], ['Deadlocks/s', '0', 'last minute', '#6ee08f']] }[e];
      head('Cache & I/O', 'ratios since ' + (e === 'pg' ? 'stats reset' : 'server start') + ' · a low ratio on a hot table means it doesn’t fit in memory');
      B.push({ isTiles: true, tiles: tiles.map(t => ({ label: t[0], v: t[1], sub: t[2], fg: t[3] })) });
      if (e === 'pg') {
        head('Per table', 'pg_statio_user_tables · heap blocks hit / read');
        grid('minmax(0,1fr) 140px 90px 90px', ['Table', 'Heap hit', { t: 'Read', a: 'right', fg: '#a6a6ae' }, { t: 'Hit', a: 'right', fg: '#a6a6ae' }], [['payment_events', 91.2, '1.9 TB'], ['checkouts', 98.9, '210 GB'], ['payments', 99.6, '88 GB'], ['refunds', 99.9, '1.1 GB']].map((r, i) => R([C(r[0], { ff: 'JetBrains Mono,monospace', fs: '11.5px' }), C(r[1] + '%', { bar: r[1] + '%', barC: r[1] < 95 ? '#ff9f0a' : '#30d158', ff: 'JetBrains Mono,monospace', fs: '11.5px' }), num(r[2]), num(r[1] + '%', r[1] < 95 ? '#ffc56b' : '#6ee08f')], i, false)));
      }
    }
    if (sec === 'mine') {
      head('My slow queries', 'your runs above 2 s from this computer’s history · grouped by normalized text · ' + (lite ? 'works for SQLite too' : 'all engines'));
      const my = lite ? [['SELECT * FROM events WHERE json_extract(payload, ?) = ?', 9, '3.8 s', '6.0 s', 'today 11:20', '', ''], ['SELECT day, count(*) FROM sessions GROUP BY day', 3, '2.4 s', '2.6 s', 'Dec 5', '', '']] : [['SELECT p.id, p.amount, … FROM payments p WHERE p.psp_reference LIKE ? ORDER BY …', 6, '8.1 s', '27.4 s', 'today 14:02', '3.4× slower', 'r'], ['SELECT c.merchant_id, sum(p.amount) FROM checkouts c JOIN payments p … GROUP BY …', 14, '4.2 s', '9.9 s', 'today 13:51', 'stable', 'n'], ["UPDATE payments SET status = ? WHERE status = ? AND created_at < now() - interval ?", 2, '48.0 s', '52.1 s', 'Dec 4', 'canceled once', 'w']];
      grid('minmax(0,1fr) 54px 74px 74px 96px 110px', ['Normalized query', { t: 'Runs', a: 'right', fg: '#a6a6ae' }, { t: 'Median', a: 'right', fg: '#a6a6ae' }, { t: 'Worst', a: 'right', fg: '#a6a6ae' }, 'Last', 'Trend'],
        my.map((r, i) => R([C(r[0], { ff: 'JetBrains Mono,monospace', fs: '11.5px' }), num(r[1]), num(r[2], '#ffc56b'), num(r[3], '#ff8f87'), C(r[4], { fs: '11.5px', fg: '#c8c8ce' }), C('', { tag: r[5], tagFg: r[6] === 'r' ? '#ff8f87' : (r[6] === 'w' ? '#ffc56b' : '#a6a6ae'), tagBg: r[6] === 'r' ? 'rgba(255,69,58,.16)' : 'rgba(118,118,128,.2)' })], i, false, () => this.setState({ scene: 'after', hsel: 0 }))));
      B.push({ isHead: true, title: '', note: 'Stored locally with query history (never sent anywhere). Click a row to compare its runs. Threshold and regression factor: Settings › Performance.', seg: null, segLabel: '' });
    }
    out.blocks = B;
  }
  // ------------------------------------------------------------------ before run
  before(out) {
    const st = this.state, e = st.eng, k = st.bcase;
    out.isConsole = true; out.prod = e === 'pg'; out.hasPill = true;
    const T = e === 'ms' ? 'dbo.payments' : 'payments';
    const src = {
      big: ['-- Find a payment by provider reference', 'SELECT p.id, p.amount, p.status, p.created_at', 'FROM ' + T + ' p', "WHERE p.psp_reference LIKE '%4417%'", 'ORDER BY p.created_at DESC' + (st.limited ? (e === 'ms' ? ';' : '\nLIMIT 500;') : ';')],
      small: ['-- Merchants in Germany', "SELECT m.id, m.name, m.country FROM merchants m WHERE m.country = 'DE';"],
      index: ['-- Latest payments of one customer', 'SELECT p.id, p.amount, p.status', 'FROM ' + T + ' p WHERE p.customer_id = 88412', 'ORDER BY p.created_at DESC LIMIT 20;'],
      prodwrite: ['-- Expire stale pending payments', "UPDATE payments SET status = 'expired'", "WHERE status = 'pending' AND created_at < now() - interval '30 days';"]
    }[k];
    const lines = [];
    src.forEach(l => l.split('\n').forEach(x => lines.push(x)));
    if (st.limited && e === 'ms') lines[1] = 'SELECT TOP (500) p.id, p.amount, p.status, p.created_at';
    out.lines = this.lineRows(lines, { runs: [1], active: lines.map((x, i) => i).filter(i => i >= 1) });
    out.pvL1 = 'Statement'; out.pv1 = this.chips([['big', 'Big table → warning'], ['small', 'Small table'], ['index', 'Big table, index'], ['prodwrite', 'UPDATE on production']], k, (v) => this.setState({ bcase: v, guard: 'shown', limited: false, toast: '' }));
    out.pvL2 = 'Engine'; out.pv2 = this.chips([['pg', 'PostgreSQL'], ['my', 'MySQL'], ['ms', 'SQL Server'], ['lite', 'SQLite']], e, (v) => this.setState({ eng: v, guard: 'shown', limited: false, bcase: v !== 'pg' && k === 'prodwrite' ? 'big' : k }));
    out.pvL3 = ''; out.pv3 = [];
    out.capTabs = this.capTabsOf([['Console 1', { pg: 'payments', my: 'beta', ms: 'reporting', lite: 'local' }[e], e === 'pg' ? '#FF1A3C' : '#30d158']], 0);
    out.pillMeta = { pg: 'PostgreSQL 18.1 · payments', my: 'MySQL 8.4.3 · beta', ms: 'SQL Server 2022 · reporting', lite: 'SQLite 3.46 · local.sqlite' }[e];
    const runBig = () => this.setState({ guard: 'ran', toast: '' });
    if (k === 'big') {
      const w = {
        pg: ['Scans ~83M rows', 'Seq Scan on payments — LIKE \'%…%\' can’t use a btree index', 'Plain EXPLAIN (nothing ran) · 41 ms · warns above 1M rows'],
        my: ['Scans ~83M rows', 'type ALL on payments (full table scan)', 'EXPLAIN · 18 ms · warns above 1M rows'],
        ms: ['Reads ~83M rows', 'Clustered Index Scan on dbo.payments', 'Estimated plan (SHOWPLAN_XML) · 55 ms · warns above 1M rows'],
        lite: ['Full scan of payments', 'SCAN payments — ~1.2M rows per sqlite_stat1', 'EXPLAIN QUERY PLAN · 1 ms · local file, no round-trip']
      }[e];
      if (st.limited) { w[0] = 'Still scans ~83M rows'; w[1] = 'few rows match, so LIMIT can’t stop the scan early'; }
      if (st.guard === 'shown') Object.assign(out, { guard: true, gBg: 'rgba(255,159,10,.1)', gRing: 'rgba(255,159,10,.32)', gIc: '#ff9f0a', gTitle: w[0], gWhy: w[1], gMeta: w[2], gCanLimit: !st.limited, gRun: runBig, gExplain: () => this.setState({ guard: 'explain' }), gLimit: () => this.setState({ limited: true }), gClose: () => this.setState({ guard: 'closed' }) });
      out.pillStat = st.guard === 'shown' ? 'Waiting for you' : 'Ready'; out.pillDot = st.guard === 'shown' ? '#ff9f0a' : '#30d158';
      if (st.guard === 'ran') { Object.assign(out, { resGrid: true, rCols: '90px 110px 110px 1fr', rHead: ['id', 'amount', 'status', 'created_at'], rRows: [[99120731, '42.00', 'captured', '2026-12-08 13:41:09'], [98804112, '310.00', 'refunded', '2026-12-07 22:02:51'], [97411020, '18.90', 'captured', '2026-12-06 09:15:33']].map(r => r.map((v, i) => ({ v, fg: i === 0 ? '#8fb4ff' : (i === 1 ? '#ffc56b' : (i === 3 ? '#8fd9a8' : '#e8e8ec')) }))) }); out.pillStat = '318 rows'; out.pillMeta = '27.4 s · marked slow in History'; out.pillDot = '#ff9f0a'; }
      if (st.guard === 'explain') Object.assign(out, { plan: true, planInfo: 'EXPLAIN · estimates only, not executed', planRows: [{ ind: '0px', n: 'Sort', d: 'p.created_at DESC', rows: '~8.3k', slow: '' }, { ind: '18px', n: e === 'ms' ? 'Clustered Index Scan' : (e === 'my' ? 'Table scan (ALL)' : 'Seq Scan on payments p'), d: "Filter: psp_reference ~~ '%4417%'", rows: '~83M read', slow: 'slowest' }], planHint: e === 'pg' ? 'A trigram index serves LIKE \'%…%\': CREATE INDEX CONCURRENTLY ON payments USING gin (psp_reference gin_trgm_ops) — needs pg_trgm.' : 'No index can serve a leading-wildcard LIKE; consider a full-text or reverse-reference column.' });
      if (st.guard === 'closed') out.anno = 'Dismissed with ✕ / Esc: nothing ran. The warning comes back next time the statement is run unchanged — or never again for it with ⌥-click on ✕.';
      if (st.guard === 'shown') out.anno = 'Run (⌘↵) → DataTrip parses the tables (payments), sees ~83M rows in its cached stats → sends one plain EXPLAIN on the console’s session (no ANALYZE, 1.5 s timeout, skipped inside a manual transaction) → the plan scans more than the threshold, so the run pauses here. ↵ runs it, Esc cancels.';
    }
    if (k === 'small') {
      Object.assign(out, { resGrid: true, rCols: '80px 1fr 100px', rHead: ['id', 'name', 'country'], rRows: [[412, 'Nordlicht GmbH', 'DE'], [977, 'Kaffeerösterei Weber', 'DE'], [1203, 'Berlin Bikes', 'DE']].map(r => r.map((v, i) => ({ v, fg: i === 0 ? '#8fb4ff' : '#e8e8ec' }))) });
      out.pillStat = '42 rows'; out.pillMeta = '6 ms · ' + out.pillMeta;
      out.anno = 'No EXPLAIN was sent: the cached table stats say merchants has ~18k rows, under the 1M threshold. Zero extra round-trips — the run starts exactly as today. Stats are loaded with the schema and refreshed with it.';
    }
    if (k === 'index') {
      Object.assign(out, { resGrid: true, rCols: '100px 110px 1fr', rHead: ['id', 'amount', 'status'], rRows: [[99120731, '42.00', 'captured'], [98955002, '12.50', 'captured'], [98110345, '99.00', 'refunded']].map(r => r.map((v, i) => ({ v, fg: i === 0 ? '#8fb4ff' : (i === 1 ? '#ffc56b' : '#e8e8ec') }))) });
      out.pillStat = '20 rows'; out.pillMeta = '3 ms · ' + out.pillMeta;
      out.anno = { pg: 'payments is large, so one plain EXPLAIN ran first (4 ms): Index Scan using payments_customer_created_idx, ~20 rows → no warning, the statement ran right away.', my: 'payments is large, so one EXPLAIN ran first (2 ms): type ref on payments_customer_created_idx, rows ~20 → no warning.', ms: 'payments is large, so the estimated plan was fetched first (9 ms): Index Seek, ~20 rows → no warning.', lite: 'EXPLAIN QUERY PLAN (local, <1 ms): SEARCH payments USING INDEX payments_customer_created_idx → no warning.' }[e];
    }
    if (k === 'prodwrite') {
      out.prodDlg = st.guard === 'shown';
      out.closeProd = () => this.setState({ guard: 'closed' });
      out.explainProd = () => this.setState({ guard: 'closed', toast: 'Explain opens the plan view (plain EXPLAIN — ANALYZE of a write asks separately and runs inside ROLLBACK).', toastIc: '#8fb4ff' });
      out.pillStat = 'Waiting for you'; out.pillDot = '#ff9f0a';
      if (st.guard !== 'shown') { out.pillStat = 'Ready'; out.pillDot = '#30d158'; out.anno = 'Closed without running. Writes on production always ask (existing confirmation); the scan estimate is just one more line in it.'; }
    }
  }
  // ------------------------------------------------------------------ while running
  running(out) {
    const st = this.state, e = st.eng, rt = st.rt;
    out.isConsole = true; out.prod = e === 'pg'; out.hasPill = true; out.capIdle = false; out.capRunning = true; out.capDim = 0.4;
    const src = ['-- Revenue per merchant since November', 'SELECT c.merchant_id, sum(p.amount) AS revenue', 'FROM checkouts c', 'JOIN payments p ON p.checkout_id = c.id', "WHERE c.created_at >= '2026-11-01'", 'GROUP BY c.merchant_id ORDER BY revenue DESC;'];
    out.lines = this.lineRows(src, { runs: [1], active: [1, 2, 3, 4, 5] });
    out.lines[0].runFg = '#6e6e76';
    out.lines[1].runFg = '#FF1A3C';
    out.capTabs = this.capTabsOf([['Console 1', { pg: 'payments', my: 'beta', ms: 'reporting', lite: 'local' }[e], '#FF1A3C'], ['refunds report', 'payments']], 0);
    out.pvL1 = 'Elapsed'; out.pv1 = this.chips([['q', '2 s'], ['long', '14 s'], ['lock', 'Lock wait'], ['done', 'Finished in another tab']], rt, (v) => this.setState({ rt: v, rexpl: false, toast: '' }));
    out.pvL2 = 'Engine'; out.pv2 = this.chips([['pg', 'PostgreSQL'], ['my', 'MySQL'], ['ms', 'SQL Server'], ['lite', 'SQLite']], e, (v) => this.setState({ eng: v, rexpl: false }));
    out.pvL3 = ''; out.pv3 = [];
    const W = {
      pg: { long: ['IO', 'Waiting on IO: DataFileRead', 'Reading table pages from disk · from pg_stat_activity, every 2 s'], lock: ['Lock', 'Waiting for a lock: transactionid', 'Blocked by pid 48122 — checkout-worker, idle in transaction for 12 min'], src: 'pg_stat_activity · pid 51904' },
      my: { long: ['State', 'Sending data', 'Reading and sending rows · PROCESSLIST STATE, every 2 s'], lock: ['Lock', 'Waiting for row lock', 'Blocked by thread 3312 — checkout-worker (sys.innodb_lock_waits)'], src: 'PROCESSLIST · id 4471' },
      ms: { long: ['Wait', 'PAGEIOLATCH_SH', 'Reading data pages from disk · sys.dm_exec_requests, every 2 s'], lock: ['Lock', 'LCK_M_S', 'Blocked by session 61 — settlement job'], src: 'dm_exec_requests · session 74' },
      lite: { long: ['Local', 'SQLite reports no progress', 'The file is read in this process; Cancel interrupts it at once'], lock: ['Busy', 'Database is locked by another writer', 'Retrying until busy_timeout (5 s), then it fails with SQLITE_BUSY'], src: 'local file' }
    }[e];
    if (rt === 'q') { out.resWait = true; out.waitText = 'Running…'; out.pillStat = 'Running'; out.pillMeta = '0:02'; out.pillDot = '#FF1A3C'; out.anno = 'Under 5 s nothing changes: the spinner and Cancel, as today. No extra queries are sent.'; }
    if (rt === 'long' || rt === 'lock') {
      const lock = rt === 'lock';
      const w = lock ? W.lock : W.long;
      Object.assign(out, { still: true, stRing: lock ? 'rgba(255,159,10,.3)' : 'rgba(255,255,255,.08)', stSpin: lock ? '#ff9f0a' : '#FF1A3C', stTitle: lock ? 'Waiting for a lock' : 'Still running', stTime: lock ? '1:12' : '0:14', stTimeFg: lock ? '#ffc56b' : '#e8e8ec', stSource: e === 'lite' ? '' : 'live · ' + W.src,
        stTag: w[0], stTagFg: lock ? '#ffc56b' : '#8fb4ff', stTagBg: lock ? 'rgba(255,159,10,.16)' : 'rgba(91,141,239,.16)', stWait: w[1], stWaitSub: w[2], stLock: lock && e !== 'lite',
        stExplain: () => this.setState({ rexpl: !st.rexpl }), stNote: e === 'my' ? 'Explain = EXPLAIN FOR CONNECTION 4471' : (e === 'ms' ? 'Explain = the running request’s plan' : 'Explain runs on a second session') });
      out.pillStat = lock ? 'Waiting' : 'Running'; out.pillMeta = lock ? '1:12 · lock' : '0:14'; out.pillDot = lock ? '#ff9f0a' : '#FF1A3C';
      if (st.rexpl) Object.assign(out, { plan: true, planInfo: e === 'pg' ? 'plain EXPLAIN on a separate session — the running statement isn’t touched' : (e === 'my' ? 'EXPLAIN FOR CONNECTION — the plan the server is executing' : 'estimated plan'), planRows: { pg: [['Sort', 'revenue DESC', '~18k'], ['HashAggregate', 'c.merchant_id', '~18k'], ['Hash Join', 'p.checkout_id = c.id', '~9.1M'], ['Seq Scan on payments p', '', '~83M']], my: [['Sort', 'revenue DESC', '~18k'], ['Aggregate using temporary table', '', '~18k'], ['Inner hash join', 'p.checkout_id = c.id', '~9.1M'], ['Table scan on p', 'payments', '~83M']], ms: [['Sort', 'revenue DESC', '~18k'], ['Hash Match (Aggregate)', 'c.merchant_id', '~18k'], ['Hash Match (Inner Join)', 'p.checkout_id = c.id', '~9.1M'], ['Clustered Index Scan', 'dbo.payments', '~83M']], lite: [['USE TEMP B-TREE FOR ORDER BY', '', ''], ['USE TEMP B-TREE FOR GROUP BY', '', ''], ['SEARCH c USING INTEGER PRIMARY KEY', '', ''], ['SCAN p', 'payments', '']] }[e].map((r, i) => ({ ind: (i * 14) + 'px', n: r[0], d: r[1], rows: r[2], slow: i === 3 ? 'slowest' : '' })), planHint: '' });
    }
    if (rt === 'done') {
      out.capIdle = true; out.capRunning = false; out.capDim = 1;
      out.capTabs = this.capTabsOf([['Console 1', 'payments', '#30d158'], ['refunds report', 'payments', '#FF1A3C']], 1);
      out.lines = this.lineRows(['-- Refunds waiting for review', "SELECT r.id, r.amount FROM refunds r WHERE r.status = 'requested';"], { runs: [1], active: [1] });
      out.toast = 'Console 1 finished after 48.2 s — 18,412 rows. Click to open.'; out.toastIc = '#6ee08f';
      out.pillStat = 'Ready'; out.pillMeta = 'PostgreSQL 18.1 · payments';
      out.anno = 'You switched tabs while it ran. Runs longer than 30 s announce their end with a toast; when DataTrip is in the background, a system notification instead (desktop; browser tab title on the web).';
    }
  }
  // ------------------------------------------------------------------ after: history
  after(out) {
    const st = this.state;
    out.isConsole = true; out.prod = true; out.hasPill = true; out.drawer = true;
    out.lines = this.lineRows(['-- Find a payment by provider reference', 'SELECT p.id, p.amount, p.status, p.created_at', 'FROM payments p', "WHERE p.psp_reference LIKE '%4417%'", 'ORDER BY p.created_at DESC;'], { runs: [1], active: [1, 2, 3, 4] });
    Object.assign(out, { resGrid: true, rCols: '90px 90px 100px 1fr', rHead: ['id', 'amount', 'status', 'created_at'], rRows: [[99120731, '42.00', 'captured', '2026-12-08 13:41'], [98804112, '310.00', 'refunded', '2026-12-07 22:02']].map(r => r.map((v, i) => ({ v, fg: i === 0 ? '#8fb4ff' : (i === 1 ? '#ffc56b' : '#e8e8ec') }))) });
    out.pillStat = '318 rows'; out.pillMeta = '27.4 s'; out.pillDot = '#ff9f0a';
    out.pillChips = [{ label: 'slow · 3.4×', bg: 'rgba(255,159,10,.18)', fg: '#ffc56b', go: () => this.setState({ hsel: 0 }) }];
    out.pvL1 = 'History'; out.pv1 = this.chips([[false, 'All runs'], [true, 'Slow only']], st.slowOnly, (v) => this.setState({ slowOnly: v }));
    out.pvL2 = 'Compare'; out.pv2 = this.chips([[0, 'Regression'], [2, 'Stable slow query'], [-1, 'Closed']], st.hsel, (v) => this.setState({ hsel: v }));
    out.pvL3 = ''; out.pv3 = [];
    const H = [
      { when: '14:02:11', stats: '318 rows · 27.4 s', slow: true, reg: '3.4× slower than usual (8.1 s)', sql: "SELECT p.id, p.amount, p.status, p.created_at FROM payments p WHERE p.psp_reference LIKE '%4417%' ORDER BY p.created_at DESC;" },
      { when: '13:58:40', stats: '42 rows · 6 ms', sql: "SELECT m.id, m.name, m.country FROM merchants m WHERE m.country = 'DE';" },
      { when: '13:51:03', stats: '18k rows · 9.9 s', slow: true, sql: "SELECT c.merchant_id, sum(p.amount) AS revenue FROM checkouts c JOIN payments p ON p.checkout_id = c.id WHERE c.created_at >= '2026-11-01' GROUP BY c.merchant_id …" },
      { when: '13:40:22', stats: '41.0 s', slow: true, err: 'canceling statement due to user request', sql: "UPDATE payments SET status = 'expired' WHERE status = 'pending' AND created_at < now() - interval '30 days';" },
      { when: '13:12:09', stats: '20 rows · 4 ms', sql: 'SELECT p.id, p.amount, p.status FROM payments p WHERE p.customer_id = 88412 ORDER BY p.created_at DESC LIMIT 20;' }
    ];
    out.hist = H.map((h, i) => Object.assign({ slow: false, reg: '', err: '' }, h, { i })).filter(h => !st.slowOnly || h.slow).map(h => ({ when: h.when, stats: h.stats, statFg: h.slow ? '#ffc56b' : '#8e8e96', slow: h.slow, reg: h.reg, err: h.err, sql: h.sql, dot: h.err ? '#ff453a' : '#30d158', open: st.hsel === h.i, bg: st.hsel === h.i ? 'rgba(255,255,255,.07)' : 'transparent', go: () => this.setState({ hsel: st.hsel === h.i ? -1 : h.i }) }));
    out.toggleSlow = () => this.setState({ slowOnly: !st.slowOnly });
    out.slowBg = st.slowOnly ? 'rgba(255,159,10,.22)' : 'rgba(118,118,128,.24)'; out.slowFg = st.slowOnly ? '#ffc56b' : '#f2f2f5';
    const runs = st.hsel === 2 ? [['Nov 28', 4.0], ['Dec 1', 4.4], ['Dec 2', 3.9], ['Dec 3', 4.6], ['Dec 4', 4.1], ['Dec 6', 5.0], ['Dec 7', 4.3], ['today', 9.9]] : [['Nov 24', 7.6], ['Nov 27', 8.4], ['Nov 30', 8.1], ['Dec 2', 7.9], ['Dec 4', 8.8], ['today', 27.4]];
    const med = st.hsel === 2 ? 4.2 : 8.1;
    const max = Math.max.apply(null, runs.map(r => r[1]));
    out.cmpBars = runs.map((r, i) => ({ d: r[0], h: Math.max(4, Math.round(r[1] / max * 70)) + 'px', c: i === runs.length - 1 ? (r[1] / med >= 3 ? '#ff453a' : '#ff9f0a') : 'rgba(255,255,255,.28)', tip: r[1] + ' s' }));
    out.cmpMed = Math.round(med / max * 70) + 'px'; out.cmpMedLabel = med + ' s';
    out.cmpTitle = st.hsel === 2 ? 'Runs of this query · 14 runs, median 4.2 s' : 'Runs of this query · 6 runs, median 8.1 s';
    out.cmpNote = st.hsel === 2 ? 'Slow (above 2 s) but steady: 2.4× the median today — under the 3× regression mark, so no flag.' : 'Matched by normalized text (literals → ?, IN lists folded, case and spaces ignored). Flagged because today is ≥ 3× the median of the earlier runs (needs 3+). Rows are similar (310–330), so the data didn’t grow — the plan or the server did.';
    out.cmpExplain = () => this.setState({ toast: 'Explain opens the plan view for this statement (plain EXPLAIN; ANALYZE optional, as today).', toastIc: '#8fb4ff' });
  }
  // ------------------------------------------------------------------ settings
  settings(out) {
    const st = this.state, s = st.set;
    out.isSettings = true; out.isConsole = true; out.prod = true; out.hasPill = true;
    out.lines = this.lineRows(['SELECT p.id FROM payments p;'], { runs: [0] });
    out.stNav = [['Ed', '#ff3b5c', 'Editor'], ['Ci', '#30d158', 'Code insight'], ['Rs', '#0a84ff', 'Results grid'], ['Cn', '#ff6b3d', 'Console'], ['Km', '#30b0c7', 'Keymap'], ['Dh', '#34c759', 'Data & history'], ['Pf', '#ff9f0a', 'Performance', true], ['AI', '#bf5af2', 'AI assistant']].map(x => ({ ic: x[0], ibg: x[1], label: x[2], isNew: !!x[3], bg: x[3] ? 'rgba(255,255,255,.12)' : 'transparent', fg: x[3] ? '#fff' : '#c8c8ce', w: x[3] ? 600 : 400 }));
    const upd = (k, v) => { const x = Object.assign({}, s); x[k] = v; this.setState({ set: x }); };
    const sw = (k, title, desc, dis) => Object.assign({ head: '', isSw: true, isSeg: false, title, desc, on: s[k] ? 'true' : 'false', op: dis ? 0.45 : 1, go: () => upd(k, !s[k]), seg: [] }, this.sw(s[k]));
    const sg = (k, title, desc, opts, dis) => ({ head: '', isSw: false, isSeg: true, title, desc, op: dis ? 0.45 : 1, seg: this.seg(opts, s[k], (v) => upd(k, v)), on: 'false', go: () => {}, track: '', knob: '' });
    const hd = (t) => ({ head: t, isSw: false, isSeg: false, title: '', desc: '', on: 'false', op: 1, go: () => {}, seg: [], track: '', knob: '' });
    out.stRows = [hd('Before running'), sw('warn', 'Warn before statements that scan many rows', 'Plain EXPLAIN, never ANALYZE — only when cached stats show a large table'),
      sg('rows', 'Warn above', 'Rows the plan reads, planner estimate', [['100k', '100k'], ['1m', '1M'], ['10m', '10M']], !s.warn), sw('sel', 'Also check SELECT', 'Off: only UPDATE and DELETE are checked', !s.warn),
      hd('While running'), sg('still', 'Show “Still running” after', 'With Explain plan and Cancel', [['3', '3 s'], ['5', '5 s'], ['10', '10 s'], ['30', '30 s']]), sw('wait', 'Show what it waits on', 'Polls every 2 s on the data source’s Sessions session'), sw('notify', 'Notify when a long run ends in another tab', 'Runs over 30 s; system notification in the background'),
      hd('After'), sg('slow', 'Mark as slow in History above', '', [['1', '1 s'], ['2', '2 s'], ['5', '5 s'], ['10', '10 s']]), sg('reg', 'Flag a regression at', 'Against the median of 3+ earlier runs', [['2', '2×'], ['3', '3×'], ['5', '5×']]),
      hd('Production data sources'), sg('prod', 'Thresholds on production', 'Stricter: warn above 100k rows, Still running after 3 s', [['same', 'Same'], ['strict', '10× stricter']])];
    const srcs = [['prod', 'PG', '#8e44c4', 'Payment Production', true, 'pg_stat_statements'], ['stage', 'PG', '#8e44c4', 'Payment Stage', false, 'pg_stat_statements'], ['beta', 'MY', '#c4701f', 'beta', false, 'performance_schema + sys'], ['rep', 'MS', '#2a6fdb', 'Reporting', false, 'Query Store'], ['local', 'SQ', '#2a9d4a', 'local.sqlite', false, 'no server: warning only']];
    out.stSrc = srcs.map(d => ({ ic: d[1], ibg: d[2], name: d[3], prod: d[4], note: d[5], sws: [0, 1, 2].map(j => { const on = st.src[d[0]][j]; const na = d[0] === 'local' && j > 0; return Object.assign({ label: ['Warn', 'Wait', 'Insights'][j] + ' · ' + d[3], on: on ? 'true' : 'false', op: na ? 0.3 : 1, go: () => { if (na) return; const x = JSON.parse(JSON.stringify(st.src)); x[d[0]][j] = !on; this.setState({ src: x }); } }, this.sw(on)); }) }));
    out.stSrcNote = 'Insights and every warning only read. Actions they offer (DROP INDEX, VACUUM, setup SQL) open in a console; running them goes through the usual production confirmation.';
    out.resetSettings = () => { const i = this.initial(); this.setState({ set: i.set, src: i.src }); };
    out.pvL1 = 'Opened from'; out.pv1 = [{ label: 'Settings › Performance', pick: () => {}, bg: 'rgba(118,118,128,.16)', fg: '#a6a6ae', w: 500 }];
    out.pvL2 = ''; out.pv2 = []; out.pvL3 = ''; out.pv3 = [];
  }
  renderVals() {
    const st = this.state, sc = st.scene;
    const scenes = this.sceneBar([['insights', 'Server insights'], ['before', 'Before run'], ['running', 'While running'], ['after', 'History & regressions'], ['settings', 'Settings']], (k) => ({ toast: '', guard: 'shown', limited: false, rexpl: false }));
    const captions = {
      insights: 'A Performance tab per data source (data-source menu or ⌘K) that only reads statistics views: top queries, unused and duplicate indexes, dead rows and vacuum, long or idle-in-transaction sessions, cache hit ratios. Actions (Drop…, VACUUM…, setup) only open SQL in a console. Needs pg_stat_statements on PostgreSQL, performance_schema on MySQL / MariaDB, Query Store for SQL Server time ranges; SQLite has no server statistics.',
      before: 'On Run, DataTrip checks the tables of a SELECT / UPDATE / DELETE against its cached row estimates. Small tables run immediately — no extra round-trip. For large ones it sends one plain EXPLAIN (never ANALYZE) and pauses only if the plan reads more than the threshold, offering Run anyway, Explain or Add LIMIT. On production, writes keep their single confirmation, now with the scan estimate.',
      running: 'After 5 s a run shows elapsed time, Explain plan (on a second session — the statement isn’t touched) and Cancel. Where the server reports it, the live wait shows too: PostgreSQL wait events, MySQL processlist state, SQL Server wait types — with the blocking session and a link to Sessions & locks. Long runs that finish in another tab announce themselves.',
      after: 'Runs above 2 s are marked slow in History (with a Slow only filter) and the status pill. Runs of the same normalized query are compared: the 6th run of this one took 27.4 s against a median of 8.1 s, so it is flagged “3.4× slower than usual”. Expand an entry for its run history, Explain and Open in console. All local — nothing extra runs on the server.',
      settings: 'Settings › Performance (new): the pre-run warning and its threshold, when “Still running” appears and whether to poll wait events, the slow mark and regression factor, stricter production thresholds — and per data source: warning, live wait and insights on or off.'
    };
    const out = { scenes, caption: captions[sc], tree: this.pTree({ compact: true, sel: sc === 'insights' ? 'prod' : null }), prod: false, isIns: false, isConsole: false, hasPill: false, drawer: false, isSettings: false, palette: false, prodDlg: false, dsMenu: false,
      capTabs: this.capTabsOf([['Console 1', 'payments', '#FF1A3C']], 0), capControls: true, capIdle: true, capRunning: false, capDim: 1,
      pvL1: '', pv1: [], pvL2: '', pv2: [], pvL3: '', pv3: [], toast: st.toast, toastIc: st.toastIc || '#6ee08f', lines: [], guard: false, resGrid: false, resWait: false, still: false, plan: false, anno: '',
      pillDot: '#30d158', pillStat: 'Ready', pillMeta: 'PostgreSQL 18.1 · payments', pillChips: [],
      insIc: '', insIbg: '', insTitle: '', insSub: '', hasRange: false, ranges: [], updLabel: '', refresh: () => {}, insNav: [], insFoot: '', blocks: [],
      gBg: '', gRing: '', gIc: '', gTitle: '', gWhy: '', gMeta: '', gCanLimit: false, gRun: () => {}, gExplain: () => {}, gLimit: () => {}, gClose: () => {},
      rCols: '1fr', rHead: [], rRows: [], waitText: '', stRing: '', stSpin: '', stTitle: '', stTime: '', stTimeFg: '', stSource: '', stTag: '', stTagFg: '', stTagBg: '', stWait: '', stWaitSub: '', stLock: false, stExplain: () => {}, stNote: '',
      planInfo: '', planRows: [], planHint: '', hist: [], toggleSlow: () => {}, slowBg: '', slowFg: '', cmpTitle: '', cmpBars: [], cmpMed: '0px', cmpMedLabel: '', cmpNote: '', cmpExplain: () => {},
      closeProd: () => {}, explainProd: () => {}, palItems: [], menuItems: [], stNav: [], stRows: [], stSrc: [], stSrcNote: '', resetSettings: () => {} };
    if (sc === 'insights') {
      this.insights(out);
      out.pvL1 = 'Data source'; out.pv1 = this.chips([['pg', 'PostgreSQL'], ['my', 'MySQL'], ['ms', 'SQL Server'], ['lite', 'SQLite']], st.eng, (v) => this.setState({ eng: v, qsel: 0, range: v === 'ms' ? '1h' : 'reset', toast: '' }));
      out.pvL2 = 'State'; out.pv2 = this.chips([['ready', 'Ready'], ['loading', 'Loading'], ['setup', 'Not set up'], ['denied', 'No permission']], st.ist, (v) => this.setState({ ist: v, sec: 'top', toast: '' }));
      out.pvL3 = 'Opened from'; out.pv3 = this.chips([['tab', '—'], ['menu', 'Menu'], ['palette', '⌘K']], st.opened, (v) => this.setState({ opened: v }));
      out.dsMenu = st.opened === 'menu';
      out.menuItems = [['Disconnect'], ['Reconnect', '⌥⌘R'], ['New console'], ['Run SQL file…'], ['Sessions & locks'], ['Performance insights', '', true], ['Refresh'], [], ['Edit…'], ['Color & icon…'], [], ['Copy name'], ['Delete']].map(m => ({ sep: m.length === 0, item: m.length > 0, label: m[0] || '', key: m[1] || '', isNew: !!m[2], bg: m[2] ? 'rgba(255,26,60,.22)' : 'transparent', fg: m[0] === 'Delete' ? '#ff7088' : '#f2f2f5' }));
      out.palette = st.opened === 'palette';
      out.palItems = [['◔', 'Performance insights of Payment Production', '', true], ['◔', 'Performance insights…', 'pick a data source'], ['⌁', 'Explain plan', '⌥⌘E'], ['▤', 'Sessions & locks of Payment Production', '']].map(p => ({ ic: p[0], label: p[1], key: p[2], bg: p[3] ? 'rgba(255,255,255,.12)' : 'transparent' }));
    }
    if (sc === 'before') this.before(out);
    if (sc === 'running') this.running(out);
    if (sc === 'after') this.after(out);
    if (sc === 'settings') this.settings(out);
    return out;
  }
}'''

build('DataTrip — performance insights & slow query detection', MAIN, JS, '/home/claude/canvas/project/Performance.dc.html', MENU)
