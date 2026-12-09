from kit import *

SB = SIDEBAR.replace('<div class="tr" style="{{n.style}}">', '<div class="tr" onClick="{{n.click}}" style="{{n.style}}">') \
            .replace('font-weight:700;color:#fff;background:{{n.ibg}}', 'font-weight:700;color:{{n.ifg}};background:{{n.ibg}}')
assert SB != SIDEBAR


def SEGN(h, label):
    return SEGCTL(h, label).replace('font-size:11.5px;background', 'font-size:11.5px;white-space:nowrap;background')


INP = 'height:32px;padding:0 12px;border:0;border-radius:999px;background:rgba(118,118,128,.24);color:#f2f2f5;font:inherit;font-size:12.5px;outline:none;min-width:0'
LAB = 'display:flex;flex-direction:column;gap:6px;min-width:0'
LABT = 'padding-left:2px;color:#9a9aa2;font-size:12px;font-weight:600'
PB = 'height:28px;padding:0 12px;border:0;border-radius:999px;background:rgba(118,118,128,.24);color:#f2f2f5;font-size:12px;white-space:nowrap'
ICONB = 'width:32px;height:32px;border:0;border-radius:999px;display:flex;align-items:center;justify-content:center;color:#c8c8ce'
BOOKMARK = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M6 3h12v18l-6-4.5L6 21z"/></svg>'
CLOCK = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>'
MENU = 'padding:6px;border-radius:12px;background:rgba(48,48,54,.97);box-shadow:inset 0 1px 0 rgba(255,255,255,.12),0 18px 50px rgba(0,0,0,.55)'
ITEM = 'width:100%;display:flex;gap:8px;height:28px;padding:0 10px;border:0;border-radius:8px;text-align:left;align-items:center;color:#f2f2f5;font-size:12.5px;background:transparent'

HEADER = '''<section style="flex:1;min-width:0;position:relative;z-index:1;display:flex;flex-direction:column;border-radius:20px;background:linear-gradient(160deg,rgba(28,26,34,.58),rgba(20,20,26,.66));backdrop-filter:blur(28px) saturate(175%);overflow:hidden;box-shadow:inset 0 1px 0 rgba(255,255,255,.06),inset 0 0 0 .5px rgba(255,255,255,.06)">
<div style="padding:20px 24px 0;display:flex;align-items:center;gap:10px">
<span style="font-size:15px;font-weight:600">Saved queries &amp; quick charts</span><div style="flex:1"></div>
<div style="display:flex;padding:3px;border-radius:999px;background:rgba(118,118,128,.2)">
<sc-for list="{{scenes}}" as="s" hint-placeholder-count="5"><button class="pill" onClick="{{s.go}}" style="height:28px;padding:0 12px;border:0;border-radius:999px;font-size:12px;background:{{s.bg}};color:{{s.fg}};font-weight:{{s.w}}">{{s.label}}</button></sc-for>
</div>
</div>
<div style="display:flex;align-items:flex-start;gap:18px;margin:8px 24px 0">
<p style="flex:1;margin:0;color:#a6a6ae;line-height:20px;min-height:40px">{{caption}}</p>
<div style="flex-shrink:0;display:flex;flex-direction:column;align-items:flex-end;gap:6px">
<sc-for list="{{toggles}}" as="tg" hint-placeholder-count="2"><div style="display:flex;align-items:center;gap:8px"><span style="font-size:11px;color:#6e6e76">{{tg.label}}</span>''' + SEGN('tg.opts', 'Demo state') + '''</div></sc-for>
</div>
</div>
<div style="flex:1;min-height:0;margin:12px 16px 16px;position:relative;display:flex;flex-direction:column;border-radius:16px;background:rgba(0,0,0,.2);box-shadow:inset 0 0 0 1px rgba(255,255,255,.05);overflow:hidden">
<div style="height:46px;flex-shrink:0;display:flex;align-items:center;gap:6px;padding:0 10px;border-bottom:1px solid rgba(255,255,255,.06)">
<sc-for list="{{tabs}}" as="t" hint-placeholder-count="2"><span style="display:flex;align-items:center;gap:7px;height:30px;padding:0 12px;border-radius:999px;background:{{t.bg}};color:{{t.fg}};font-size:12.5px;font-weight:{{t.w}};white-space:nowrap"><span style="font-size:11px;color:{{t.icFg}}">{{t.ic}}</span>{{t.label}}</span></sc-for>
<div style="width:1px;height:20px;background:rgba(255,255,255,.1);margin:0 4px"></div>
<span style="display:flex;align-items:center;gap:6px;font-size:12.5px;white-space:nowrap"><span style="width:15px;height:15px;border-radius:4px;background:#3b6fd8;display:flex;align-items:center;justify-content:center;font-size:7px;font-weight:700">PG</span>Payment Production<span style="color:#55555d">›</span>public</span>
<div style="flex:1"></div>
<button style="height:30px;padding:0 13px;border:0;border-radius:999px;background:#FF1A3C;color:#fff;font-weight:600;box-shadow:0 4px 16px rgba(255,26,60,.35);white-space:nowrap">▶ Run <span style="opacity:.75;margin-left:3px">⌘↵</span></button>
<button aria-label="Query history" title="Query history (⇧⌘H)" class="hov" style="''' + ICONB + ''';background:transparent">''' + CLOCK + '''</button>
<button aria-label="Saved queries" aria-pressed="{{libOpen}}" title="Saved queries (⇧⌘L)" onClick="{{toggleLib}}" class="hov" style="''' + ICONB + ''';background:{{libBtnBg}};color:{{libBtnFg}}">''' + BOOKMARK + '''</button>
</div>
'''

EDITOR = '''<div style="flex-shrink:0;padding:8px 0;border-bottom:1px solid rgba(255,255,255,.07);opacity:{{edOp}}">
<sc-for list="{{lines}}" as="ln" hint-placeholder-count="8"><div class="mono" style="display:flex;align-items:center;height:21px;font-size:12.5px;white-space:pre;background:{{ln.bg}}"><span style="width:22px;flex-shrink:0;text-align:center;color:#6ee08f;font-size:10px">{{ln.run}}</span><span style="width:30px;flex-shrink:0;text-align:right;padding-right:14px;box-sizing:border-box;color:#4a4a52;font-size:11px">{{ln.n}}</span>''' + SEGS + '''</div></sc-for>
</div>
'''

# ------------------------------------------------------------------ Save query dialog
SAVE = '''<sc-if value="{{isSave}}" hint-placeholder-val="{{true}}">
<div style="flex:1;display:flex;align-items:center;justify-content:center;color:#6e6e76;font-size:12.5px">Run a statement to see results here</div>
<div style="position:absolute;inset:46px 0 0 0;background:rgba(6,6,10,.4)"></div>
<div role="dialog" aria-modal="true" aria-label="Save query" style="position:absolute;right:18px;top:58px;bottom:14px;width:560px;display:flex;flex-direction:column;border-radius:22px;background:rgba(40,40,46,.94);box-shadow:inset 0 1px 0 rgba(255,255,255,.1),inset 0 0 0 .5px rgba(255,255,255,.08),0 24px 70px rgba(0,0,0,.55)">
<div style="flex-shrink:0;display:flex;align-items:center;gap:10px;padding:16px 14px 6px 20px"><span style="color:#ff7088">''' + BOOKMARK + '''</span><span style="font-size:16px;font-weight:700">Save query</span><span style="font-size:11.5px;color:#8e8e96">⌥⌘S</span><div style="flex:1"></div><button aria-label="Close" style="width:28px;height:28px;border:0;border-radius:50%;background:transparent;color:#9a9aa2">✕</button></div>
<div style="flex:1;min-height:0;overflow:auto;padding:6px 20px 12px"><div style="display:flex;flex-direction:column;gap:12px">
<div style="display:flex;align-items:center;gap:10px"><span style="''' + LABT + '''">Save</span>''' + SEGN('whatOpts', 'What to save') + '''</div>
<div style="display:flex;gap:10px"><label style="''' + LAB + ''';flex:1.3"><span style="''' + LABT + '''">Name</span><input aria-label="Name" value="{{qName}}" onInput="{{setName}}" style="''' + INP + ''';box-shadow:{{nameRing}}"></label><label style="''' + LAB + ''';flex:1"><span style="''' + LABT + '''">Folder</span><span style="''' + INP + ''';display:flex;align-items:center;gap:6px">Finance / Refunds<div style="flex:1"></div><span style="color:#6e6e76;font-size:9px">▾</span></span></label></div>
<sc-if value="{{dupName}}" hint-placeholder-val="{{false}}"><div role="alert" style="margin-top:-4px;display:flex;align-items:center;gap:8px;font-size:12px;color:#ffc56b">“{{qName}}” already exists in Finance / Refunds.<button class="pill" onClick="{{replaceDup}}" style="''' + PB + ''';height:22px;font-size:11.5px">Replace it</button><button class="pill" onClick="{{renameDup}}" style="''' + PB + ''';height:22px;font-size:11.5px">Use “{{qName}} (2)”</button></div></sc-if>
<div style="''' + LAB + '''"><span style="''' + LABT + '''">Runs on</span>''' + SEGN('scopeOpts', 'Data source scope') + '''<span style="font-size:11.5px;color:{{scopeNoteFg}};line-height:16px">{{scopeNote}}</span></div>
<label style="''' + LAB + '''"><span style="''' + LABT + '''">Description</span><input aria-label="Description" value="Refund count and amount per reason and day, for the finance weekly." style="''' + INP + '''"></label>
<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap"><span style="''' + LABT + ''';margin-right:4px">Tags</span><sc-for list="{{tags}}" as="t" hint-placeholder-count="2"><span style="height:24px;padding:0 4px 0 10px;border-radius:999px;display:flex;align-items:center;gap:4px;font-size:12px;background:rgba(255,255,255,.08)">{{t.name}}<button aria-label="Remove tag" onClick="{{t.rm}}" style="width:18px;height:18px;border:0;border-radius:50%;background:transparent;color:#8e8e96;font-size:10px">✕</button></span></sc-for><button class="pill" onClick="{{addTag}}" style="''' + PB + ''';height:24px;font-size:11.5px">+ Tag</button></div>
<div style="display:flex;flex-direction:column;gap:6px;padding:10px 12px;border-radius:14px;background:rgba(255,255,255,.04)">
<div style="display:flex;align-items:center;gap:8px"><span style="font-size:12.5px;font-weight:600">Parameters</span><span style="font-size:11.5px;color:#8e8e96">{{paramCount}} found in the SQL · same as the console’s parameter popover</span></div>
<sc-for list="{{params}}" as="p" hint-placeholder-count="3"><div style="display:grid;grid-template-columns:110px 130px minmax(0,1fr);align-items:center;gap:8px"><span class="mono" style="font-size:12px;color:#ff9aab">{{p.label}}</span><span style="font-size:11px;color:#8e8e96">{{p.hint}}</span><label style="display:flex;align-items:center;gap:6px;height:28px;padding:0 10px;border-radius:9px;background:rgba(0,0,0,.3)"><span style="font-size:11px;color:#6e6e76">default</span><input aria-label="{{p.label}} default" class="mono" value="{{p.def}}" style="border:0;outline:0;background:transparent;width:100%;font-size:12px;color:#e8e8ec"></label></div></sc-for>
<button role="checkbox" aria-checked="{{askEvery}}" onClick="{{toggleAsk}}" style="display:flex;align-items:center;gap:8px;margin-top:4px;border:0;background:transparent;padding:0;color:#e8e8ec;font-size:12px">''' + CHK('askChk') + '''Ask for values on every run<span style="color:#8e8e96">{{askNote}}</span></button>
</div>
</div></div>
<div style="flex-shrink:0;display:flex;align-items:center;gap:8px;padding:12px 20px 16px;border-top:1px solid rgba(255,255,255,.06)"><div style="flex:1;display:flex;gap:8px;align-items:flex-start;font-size:11px;line-height:15px;color:#a6a6ae"><span style="width:16px;height:16px;flex-shrink:0;border-radius:50%;background:rgba(91,141,239,.18);color:#8fb4ff;font-weight:700;display:flex;align-items:center;justify-content:center;font-size:10px">i</span><span><b style="color:#e8e8ec">Not a snippet:</b> snippets are templates you expand with Tab. This is a whole query you run again.</span></div><button class="pill" style="height:32px;padding:0 14px;border:0;border-radius:999px;background:transparent;color:#f2f2f5">Cancel</button><button onClick="{{doSave}}" style="height:32px;padding:0 18px;border:0;border-radius:999px;background:#FF1A3C;color:#fff;font-weight:600">{{saveBtn}}</button></div>
</div>
</sc-if>
'''

# ------------------------------------------------------------------ Library drawer
LIB = '''<sc-if value="{{isLib}}" hint-placeholder-val="{{false}}">
<div style="flex:1;display:flex;align-items:center;justify-content:center;padding-right:390px;color:#6e6e76;font-size:12.5px">Results of Console 1</div>
<aside aria-label="Saved queries" style="position:absolute;right:10px;top:56px;bottom:10px;width:384px;display:flex;flex-direction:column;border-radius:18px;background:rgba(40,40,46,.86);backdrop-filter:blur(30px);box-shadow:inset 0 1px 0 rgba(255,255,255,.1),inset 0 0 0 .5px rgba(255,255,255,.07),0 18px 50px rgba(0,0,0,.5)">
<div style="flex-shrink:0;display:flex;align-items:center;gap:8px;padding:12px 10px 8px 16px"><span style="color:#c8c8ce">''' + BOOKMARK + '''</span><span style="font-weight:600;font-size:13.5px">Saved queries</span><span style="font-size:11.5px;color:#8e8e96">{{libCount}}</span><div style="flex:1"></div><button class="pill" onClick="{{goFiles}}" style="''' + PB + ''';height:26px;font-size:11.5px">Import…</button><button class="pill" onClick="{{goFiles}}" style="''' + PB + ''';height:26px;font-size:11.5px">Export…</button><button aria-label="Close" style="width:26px;height:26px;border:0;border-radius:50%;background:transparent;color:#9a9aa2">✕</button></div>
<div style="flex-shrink:0;display:flex;gap:6px;padding:0 12px 8px"><label style="flex:1;display:flex;align-items:center;gap:6px;height:30px;padding:0 12px;border-radius:999px;background:rgba(118,118,128,.24);color:#9a9aa2"><span style="font-size:11px">⌕</span><input aria-label="Search saved queries" placeholder="Search name, tag, SQL" value="{{q}}" onInput="{{setQ}}" style="border:0;background:transparent;outline:0;font:inherit;font-size:12px;width:100%;color:#f2f2f5"></label><button class="pill" onClick="{{cycleScope}}" title="Which queries to list" style="''' + PB + ''';height:30px;font-size:11.5px">{{scopeChip}} ▾</button></div>
<div style="flex:1;min-height:0;overflow:auto;padding:0 6px 8px;position:relative">
<sc-for list="{{libRows}}" as="r" hint-placeholder-count="14">
<sc-if value="{{r.isHead}}" hint-placeholder-val="{{false}}"><div style="display:flex;align-items:center;gap:6px;height:26px;padding:6px 10px 0;color:#8e8e96;font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:.05em">{{r.label}}<div style="flex:1"></div><span style="font-weight:500;text-transform:none;letter-spacing:0">{{r.meta}}</span></div></sc-if>
<sc-if value="{{r.isItem}}" hint-placeholder-val="{{true}}"><div class="tr" onClick="{{r.pick}}" onDoubleClick="{{r.run}}" title="{{r.tip}}" style="display:flex;align-items:center;gap:7px;height:28px;padding:0 8px 0 {{r.pad}};border-radius:8px;font-size:12.5px;cursor:pointer;opacity:{{r.op}};background:{{r.bg}};box-shadow:{{r.ring}}"><span style="width:10px;color:#6e6e76;font-size:8px">{{r.chev}}</span><span style="width:14px;color:{{r.icFg}};font-size:11px;text-align:center">{{r.ic}}</span><span style="flex:0 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">{{r.label}}</span><span style="color:#ffc56b;font-size:11px">{{r.star}}</span><sc-if value="{{r.chart}}" hint-placeholder-val="{{false}}"><span title="Saved with a chart" style="display:flex"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#8fb4ff" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M5 20V11M11 20V5M17 20v-6"/></svg></span></sc-if><div style="flex:1"></div><span style="font-size:10.5px;color:{{r.scopeFg}};white-space:nowrap">{{r.scope}}</span><span style="font-size:10.5px;color:#6e6e76;white-space:nowrap;min-width:{{r.metaW}};text-align:right">{{r.meta}}</span></div></sc-if>
<sc-if value="{{r.isCard}}" hint-placeholder-val="{{false}}">
<div style="margin:2px 4px 6px 24px;padding:10px 12px;border-radius:12px;background:rgba(0,0,0,.25);box-shadow:inset 0 0 0 1px rgba(255,255,255,.06);display:flex;flex-direction:column;gap:7px;font-size:11.5px">
<div style="color:#c8c8ce;line-height:16px">{{card.desc}}</div>
<div class="mono" style="padding:6px 8px;border-radius:8px;background:rgba(0,0,0,.3);font-size:11px;line-height:16px;white-space:pre;overflow:hidden"><sc-for list="{{card.sql}}" as="ln" hint-placeholder-count="3"><div>''' + SEGS + '''</div></sc-for></div>
<div style="display:flex;gap:5px;flex-wrap:wrap"><sc-for list="{{card.params}}" as="p" hint-placeholder-count="3"><span class="mono" style="height:20px;padding:0 7px;border-radius:999px;display:flex;align-items:center;font-size:10.5px;color:#ff9aab;background:rgba(255,26,60,.12)">{{p}}</span></sc-for></div>
<div style="color:#8e8e96">{{card.last}}</div>
<div style="display:flex;gap:6px;position:relative"><button onClick="{{card.run}}" style="height:26px;padding:0 12px;border:0;border-radius:999px;background:#FF1A3C;color:#fff;font-weight:600;font-size:12px">▶ Run…</button><button class="pill" onClick="{{card.open}}" style="''' + PB + ''';height:26px">Open in console</button><div style="flex:1"></div><button class="pill" aria-label="More" onClick="{{card.more}}" style="''' + PB + ''';height:26px;width:30px;padding:0">⋯</button>
<sc-if value="{{menuOpen}}" hint-placeholder-val="{{false}}"><div role="menu" style="position:absolute;right:0;bottom:32px;z-index:5;width:210px;''' + MENU + '''"><sc-for list="{{menu}}" as="m" hint-placeholder-count="8"><sc-if value="{{m.sep}}" hint-placeholder-val="{{false}}"><div style="height:1px;margin:4px 6px;background:rgba(255,255,255,.08)"></div></sc-if><sc-if value="{{m.item}}" hint-placeholder-val="{{true}}"><button role="menuitem" class="hov" onClick="{{m.go}}" style="''' + ITEM + ''';color:{{m.fg}}">{{m.label}}<div style="flex:1"></div><span style="color:#7c7c84;font-size:11px">{{m.hint}}</span></button></sc-if></sc-for></div></sc-if>
</div>
</div>
</sc-if>
</sc-for>
<sc-if value="{{libEmpty}}" hint-placeholder-val="{{false}}"><div style="padding:40px 24px;display:flex;flex-direction:column;align-items:center;gap:8px;text-align:center"><span style="width:34px;height:34px;border-radius:50%;background:rgba(118,118,128,.24);display:flex;align-items:center;justify-content:center;color:#c8c8ce">''' + BOOKMARK + '''</span><div style="font-weight:600">{{libEmptyTitle}}</div><div style="font-size:12px;color:#a6a6ae;line-height:18px">{{libEmptySub}}</div></div></sc-if>
</div>
<sc-if value="{{libToast}}" hint-placeholder-val="{{false}}"><div role="status" style="margin:0 10px 10px;display:flex;align-items:center;gap:8px;padding:8px 12px;border-radius:12px;background:rgba(60,60,68,.95);font-size:12px">{{libToast}}<div style="flex:1"></div><button onClick="{{undo}}" style="border:0;background:none;color:#ff7088;font-weight:600">Undo</button></div></sc-if>
</aside>
</sc-if>
'''

# ------------------------------------------------------------------ Run: parameter prompt / ⌘K palette / result
RUN = '''<sc-if value="{{isRun}}" hint-placeholder-val="{{false}}">
<div style="flex:1;min-height:0;position:relative;display:flex;flex-direction:column">
<sc-if value="{{runDone}}" hint-placeholder-val="{{false}}">
<div style="height:38px;flex-shrink:0;display:flex;align-items:center;gap:8px;padding:0 12px;border-bottom:1px solid rgba(255,255,255,.06);font-size:12px"><span style="height:24px;padding:0 10px;border-radius:999px;background:rgba(255,255,255,.12);display:flex;align-items:center;font-weight:600">refunds</span><span style="color:#8e8e96">8 rows · 21 ms</span><sc-for list="{{usedChips}}" as="u" hint-placeholder-count="3"><span class="mono" style="height:22px;padding:0 8px;border-radius:999px;display:flex;align-items:center;font-size:11px;color:#ff9aab;background:rgba(255,26,60,.12)">{{u}}</span></sc-for></div>
<div class="mono" style="font-size:12.5px">
<div style="display:grid;grid-template-columns:44px 170px 120px 110px 130px;height:30px;background:rgba(40,40,46,.9);box-shadow:inset 0 -1px 0 rgba(255,255,255,.1)"><span></span><sc-for list="{{resHead}}" as="h" hint-placeholder-count="4"><span style="display:flex;align-items:center;gap:6px;padding:0 10px;font-family:Inter,sans-serif;font-size:12px;font-weight:600;box-shadow:inset 1px 0 0 rgba(255,255,255,.06)">{{h.n}}<span class="mono" style="font-weight:400;font-size:10.5px;color:#6e6e76">{{h.t}}</span></span></sc-for></div>
<sc-for list="{{resRows}}" as="r" hint-placeholder-count="8"><div style="display:grid;grid-template-columns:44px 170px 120px 110px 130px;height:27px;box-shadow:inset 0 -1px 0 rgba(255,255,255,.05)"><span style="display:flex;align-items:center;justify-content:flex-end;padding-right:10px;color:#5a5a62;font-size:11.5px">{{r.n}}</span><sc-for list="{{r.c}}" as="c" hint-placeholder-count="4"><span style="display:flex;align-items:center;padding:0 10px;justify-content:{{c.j}};color:{{c.fg}}">{{c.v}}</span></sc-for></div></sc-for>
</div>
</sc-if>
<sc-if value="{{runPrompt}}" hint-placeholder-val="{{true}}">
<div role="dialog" aria-label="Run saved query" style="position:absolute;left:52px;top:-4px;width:640px;padding:14px 16px;display:flex;flex-direction:column;gap:10px;''' + POP + '''">
<div style="position:absolute;left:28px;top:-6px;width:12px;height:12px;transform:rotate(45deg);background:rgba(44,43,50,.97);box-shadow:-1px -1px 0 rgba(255,255,255,.08)"></div>
<div style="display:flex;align-items:center;gap:8px"><span style="font-weight:600;font-size:13.5px">Run “Refunds per reason”</span><span style="font-size:11.5px;color:#8e8e96">saved query · 3 parameters</span><div style="flex:1"></div><button aria-label="Close" onClick="{{closePrompt}}" style="width:24px;height:24px;border:0;border-radius:50%;background:transparent;color:#a6a6ae">✕</button></div>
<div style="display:flex;align-items:center;gap:10px;padding-bottom:8px;border-bottom:1px solid rgba(255,255,255,.07)"><span style="width:200px;font-size:12px;color:#c8c8ce">Data source <span style="color:#6e6e76;font-size:11px">· any PostgreSQL</span></span><button class="pill" onClick="{{cycleSrc}}" style="''' + PB + ''';display:flex;align-items:center;gap:6px"><span style="width:14px;height:14px;border-radius:4px;background:#3b6fd8;display:flex;align-items:center;justify-content:center;font-size:6.5px;font-weight:700">PG</span>{{runSrc}} <span style="color:#6e6e76;font-size:9px">▾</span></button><span style="font-size:11.5px;color:{{runSrcFg}}">{{runSrcNote}}</span></div>
<sc-for list="{{runParams}}" as="p" hint-placeholder-count="3">
<div style="display:flex;align-items:center;gap:10px">
<div style="width:200px;flex-shrink:0;display:flex;flex-direction:column;gap:1px"><span class="mono" style="font-size:12.5px;color:#ff9aab">{{p.label}}</span><span style="font-size:10.5px;color:#6e6e76">{{p.hint}}</span></div>
''' + SEGCTL('p.types', 'Type') + '''
<label style="flex:1;min-width:0;display:flex;align-items:center;height:30px;padding:0 10px;border-radius:9px;background:rgba(0,0,0,.3)"><input aria-label="{{p.label}} value" class="mono" value="{{p.value}}" style="border:0;outline:0;background:transparent;width:100%;font-size:12.5px;color:#e8e8ec"><span style="font-size:10.5px;color:#6e6e76;white-space:nowrap">{{p.tag}}</span></label>
<span class="mono" style="height:26px;padding:0 9px;border-radius:999px;display:flex;align-items:center;font-size:11px;background:rgba(118,118,128,.2);color:#8e8e96">NULL</span>
</div>
</sc-for>
<div style="display:flex;align-items:center;gap:10px;margin-top:2px;padding-top:10px;border-top:1px solid rgba(255,255,255,.07)">
<button role="checkbox" aria-checked="{{saveDefaults}}" onClick="{{toggleDefaults}}" style="display:flex;align-items:center;gap:7px;border:0;background:transparent;padding:0;color:#c8c8ce;font-size:12px">''' + CHK('defChk') + '''Make these the query’s defaults</button>
<div style="flex:1"></div>
<span style="font-size:11.5px;color:#8e8e96">Opens in a new console tab</span>
<button class="pill" onClick="{{closePrompt}}" style="''' + BTN + '''">Cancel <span style="opacity:.6;margin-left:3px">Esc</span></button>
<button onClick="{{doRun}}" style="''' + BTN_PRI + '''">Run <span style="opacity:.75;margin-left:3px">⌘↵</span></button>
</div>
</div>
</sc-if>
<sc-if value="{{palette}}" hint-placeholder-val="{{false}}">
<div style="position:absolute;inset:0;background:rgba(6,6,10,.35)"></div>
<div role="dialog" aria-label="Command palette" style="position:absolute;left:50%;top:6px;transform:translateX(-50%);width:600px;display:flex;flex-direction:column;border-radius:18px;''' + POP + '''">
<div style="display:flex;align-items:center;gap:10px;height:48px;padding:0 16px;border-bottom:1px solid rgba(255,255,255,.07)"><span style="color:#8e8e96">⌕</span><input aria-label="Command" value="{{pq}}" onInput="{{setPq}}" style="flex:1;border:0;outline:0;background:transparent;font:inherit;font-size:14px;color:#f2f2f5"><span style="font-size:11px;color:#6e6e76">⌘K</span></div>
<div style="padding:6px">
<sc-for list="{{pal}}" as="g" hint-placeholder-count="2"><div style="padding:8px 10px 4px;font-size:11px;font-weight:600;color:#8e8e96;text-transform:uppercase;letter-spacing:.05em">{{g.name}}</div><sc-for list="{{g.items}}" as="it" hint-placeholder-count="3"><div onMouseEnter="{{it.hover}}" style="display:flex;align-items:center;gap:10px;height:36px;padding:0 10px;border-radius:10px;background:{{it.bg}};opacity:{{it.op}}"><span style="width:18px;text-align:center;color:{{it.icFg}}">{{it.ic}}</span><span style="font-size:13px">{{it.label}}</span><span style="font-size:11.5px;color:#8e8e96;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">{{it.detail}}</span><div style="flex:1"></div><span style="font-size:11px;color:#7c7c84;white-space:nowrap">{{it.hint}}</span></div></sc-for></sc-for>
</div>
<div style="display:flex;gap:14px;padding:8px 16px 10px;border-top:1px solid rgba(255,255,255,.07);font-size:11px;color:#7c7c84"><span>↵ run (asks for parameters)</span><span>⌥↵ open in console</span><span>⌘↵ run with defaults</span><div style="flex:1"></div><span>{{palCount}}</span></div>
</div>
</sc-if>
</div>
</sc-if>
'''

# ------------------------------------------------------------------ Import / export
FILES = '''<sc-if value="{{isFiles}}" hint-placeholder-val="{{false}}">
<div style="flex:1;min-height:0;display:flex;gap:14px;padding:14px">
<div style="flex:1;min-width:0;display:flex;flex-direction:column;border-radius:14px;background:rgba(0,0,0,.22);box-shadow:inset 0 0 0 1px rgba(255,255,255,.06);overflow:hidden">
<div style="height:40px;flex-shrink:0;display:flex;align-items:center;gap:8px;padding:0 12px;border-bottom:1px solid rgba(255,255,255,.06);font-size:12px"><b style="font-weight:600">Export</b><span class="mono" style="color:#a6a6ae;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0">refunds-per-reason.sql</span><div style="flex:1"></div>''' + SEGN('expOpts', 'Export what') + '''</div>
<div class="mono" style="flex:1;min-height:0;overflow:auto;padding:10px 0;font-size:12px;line-height:19px">
<sc-for list="{{fileLines}}" as="ln" hint-placeholder-count="18"><div style="display:flex;white-space:pre"><span style="width:36px;flex-shrink:0;text-align:right;padding-right:12px;box-sizing:border-box;color:#4a4a52;font-size:11px">{{ln.n}}</span>''' + SEGS + '''</div></sc-for>
</div>
<div style="flex-shrink:0;padding:9px 12px;border-top:1px solid rgba(255,255,255,.06);font-size:11.5px;line-height:17px;color:#8e8e96">{{expNote}}</div>
</div>
<div role="dialog" aria-label="Import saved queries" style="width:430px;flex-shrink:0;display:flex;flex-direction:column;gap:10px;padding:16px 18px;border-radius:18px;''' + POP + '''">
<div style="display:flex;align-items:center;gap:8px"><span style="font-size:15px;font-weight:600">Import saved queries</span><div style="flex:1"></div><button aria-label="Close" style="width:26px;height:26px;border:0;border-radius:50%;background:transparent;color:#9a9aa2">✕</button></div>
<div style="display:flex;align-items:center;gap:8px;font-size:12px"><span style="color:#8e8e96">From</span><span class="mono" style="''' + PB + ''';display:flex;align-items:center;height:26px">~/team-queries/finance</span><span style="color:#8e8e96">{{impSummary}}</span></div>
<div style="display:flex;align-items:center;gap:8px;font-size:12px"><span style="color:#8e8e96">Into folder</span><span style="''' + PB + ''';display:flex;align-items:center;height:26px">Finance ▾</span></div>
<div style="display:flex;flex-direction:column;gap:4px;padding:6px;border-radius:14px;background:rgba(255,255,255,.04)">
<sc-for list="{{impRows}}" as="f" hint-placeholder-count="5"><div style="display:flex;flex-direction:column;gap:4px;padding:7px 8px;border-radius:10px;background:{{f.bg}}"><div style="display:flex;align-items:center;gap:8px"><span style="''' + 'width:15px;height:15px;flex-shrink:0;border-radius:4px;display:inline-flex;align-items:center;justify-content:center;font-size:10px;font-weight:700;color:#fff;background:{{f.box}};box-shadow:{{f.ring}}' + '''" onClick="{{f.toggle}}">{{f.mark}}</span><span class="mono" style="font-size:12px;flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">{{f.file}}</span><span style="font-size:11px;color:{{f.stFg}};white-space:nowrap">{{f.status}}</span></div><sc-if value="{{f.sub}}" hint-placeholder-val="{{false}}"><div style="padding-left:23px;font-size:11px;color:#8e8e96;line-height:15px">{{f.sub}}</div></sc-if><sc-if value="{{f.conflict}}" hint-placeholder-val="{{false}}"><div style="padding-left:23px">''' + SEGN('f.res', 'On conflict') + '''</div></sc-if></div></sc-for>
</div>
<div style="font-size:11.5px;color:#8e8e96;line-height:17px">Plain .sql files without the header import too: the file name becomes the name, :params are detected, scope is “this data source”.</div>
<div style="margin-top:auto;display:flex;gap:8px;justify-content:flex-end"><button class="pill" style="''' + BTN + ''';height:32px">Cancel</button><button onClick="{{doImport}}" style="''' + BTN_PRI + ''';height:32px">{{impBtn}}</button></div>
</div>
</div>
</sc-if>
'''

# ------------------------------------------------------------------ Chart
CHART = '''<sc-if value="{{isChart}}" hint-placeholder-val="{{false}}">
<div style="flex:1;min-height:0;position:relative;display:flex">
<div style="flex:1;min-width:0;position:relative;display:flex;flex-direction:column;padding:12px 16px 0">
<sc-if value="{{showChart}}" hint-placeholder-val="{{true}}">
<div style="display:flex;align-items:baseline;gap:10px;height:24px"><span style="font-size:13.5px;font-weight:600">{{cTitle}}</span><span style="font-size:11.5px;color:#8e8e96">{{cSub}}</span></div>
<sc-if value="{{cBanner}}" hint-placeholder-val="{{false}}"><div style="margin-top:4px;padding:6px 10px;border-radius:10px;background:rgba(255,159,10,.1);font-size:11.5px;color:#ffc56b">{{cBanner}}</div></sc-if>
<div style="display:flex;gap:14px;align-items:center;height:22px;margin-top:2px"><sc-for list="{{legend}}" as="l" hint-placeholder-count="3"><span style="display:flex;align-items:center;gap:6px;font-size:11.5px;color:#c8c8ce"><span style="width:10px;height:10px;border-radius:3px;background:{{l.c}}"></span>{{l.name}}</span></sc-for></div>
<div style="position:relative;width:720px;height:330px;margin-top:4px;opacity:{{cOp}}">
<svg width="720" height="330" viewBox="0 0 720 330" role="img" aria-label="{{cTitle}}" style="position:absolute;left:0;top:0;overflow:visible">
<path d="{{gridD}}" stroke="rgba(255,255,255,.07)" stroke-width="1" fill="none"/>
<path d="{{baseD}}" stroke="rgba(255,255,255,.22)" stroke-width="1" fill="none"/>
<path d="{{s0.d}}" fill="{{s0.fill}}" fill-opacity="{{s0.fo}}" stroke="{{s0.stroke}}" stroke-width="{{s0.sw}}" stroke-linejoin="round" stroke-linecap="round"/>
<path d="{{s1.d}}" fill="{{s1.fill}}" fill-opacity="{{s1.fo}}" stroke="{{s1.stroke}}" stroke-width="{{s1.sw}}" stroke-linejoin="round" stroke-linecap="round"/>
<path d="{{s2.d}}" fill="{{s2.fill}}" fill-opacity="{{s2.fo}}" stroke="{{s2.stroke}}" stroke-width="{{s2.sw}}" stroke-linejoin="round" stroke-linecap="round"/>
<path d="{{s3.d}}" fill="{{s3.fill}}" fill-opacity="{{s3.fo}}" stroke="{{s3.stroke}}" stroke-width="{{s3.sw}}" stroke-linejoin="round" stroke-linecap="round"/>
<path d="{{s4.d}}" fill="{{s4.fill}}" fill-opacity="{{s4.fo}}" stroke="{{s4.stroke}}" stroke-width="{{s4.sw}}" stroke-linejoin="round" stroke-linecap="round"/>
<path d="{{s5.d}}" fill="{{s5.fill}}" fill-opacity="{{s5.fo}}" stroke="{{s5.stroke}}" stroke-width="{{s5.sw}}" stroke-linejoin="round" stroke-linecap="round"/>
<path d="{{s6.d}}" fill="{{s6.fill}}" fill-opacity="{{s6.fo}}" stroke="{{s6.stroke}}" stroke-width="{{s6.sw}}" stroke-linejoin="round" stroke-linecap="round"/>
<path d="{{hoverD}}" stroke="rgba(255,255,255,.35)" stroke-width="1" fill="none" stroke-dasharray="3 3"/>
<path d="{{dotsD}}" fill="#18171d" stroke="{{dotsC}}" stroke-width="2"/>
</svg>
<sc-for list="{{labels}}" as="t" hint-placeholder-count="12"><span style="position:absolute;left:{{t.x}}px;top:{{t.y}}px;width:{{t.w}}px;transform:{{t.tf}};text-align:{{t.al}};font-size:{{t.fs}};font-weight:{{t.fw}};color:{{t.c}};white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-variant-numeric:tabular-nums;pointer-events:none">{{t.t}}</span></sc-for>
<sc-for list="{{hits}}" as="h" hint-placeholder-count="10"><span onMouseEnter="{{h.on}}" style="position:absolute;left:{{h.x}}px;top:{{h.y}}px;width:{{h.w}}px;height:{{h.h}}px"></span></sc-for>
<sc-if value="{{tip}}" hint-placeholder-val="{{false}}"><div role="tooltip" style="position:absolute;left:{{tip.x}}px;top:{{tip.y}}px;min-width:150px;padding:8px 10px;border-radius:10px;background:rgba(48,48,54,.96);box-shadow:inset 0 1px 0 rgba(255,255,255,.1),0 10px 30px rgba(0,0,0,.5);font-size:11.5px;pointer-events:none;z-index:3"><div style="font-weight:600;margin-bottom:4px">{{tip.title}}</div><sc-for list="{{tip.rows}}" as="r" hint-placeholder-count="2"><div style="display:flex;align-items:center;gap:6px;height:17px"><span style="width:8px;height:8px;border-radius:2px;background:{{r.c}}"></span><span style="color:#c8c8ce">{{r.name}}</span><div style="flex:1;min-width:12px"></div><span style="font-variant-numeric:tabular-nums">{{r.v}}</span></div></sc-for></div></sc-if>
<sc-if value="{{isNumber}}" hint-placeholder-val="{{false}}"><div style="position:absolute;left:150px;top:50px;width:420px;height:200px;border-radius:22px;background:rgba(40,40,46,.55);box-shadow:inset 0 1px 0 rgba(255,255,255,.08);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px"><span style="font-size:12.5px;color:#a6a6ae">{{num.label}}</span><span style="font-size:46px;font-weight:600;letter-spacing:-.02em;font-variant-numeric:tabular-nums">{{num.value}}</span><span style="font-size:12px;color:#8e8e96">{{num.sub}}</span></div></sc-if>
<sc-if value="{{cRunning}}" hint-placeholder-val="{{false}}"><div role="status" style="position:absolute;left:50%;top:40%;transform:translateX(-50%);display:flex;align-items:center;gap:8px;padding:8px 14px;border-radius:999px;background:rgba(48,48,54,.95);font-size:12px"><span style="width:12px;height:12px;border-radius:50%;border:2px solid rgba(255,255,255,.2);border-top-color:#fff"></span>Running… the chart updates when rows arrive</div></sc-if>
</div>
</sc-if>
<sc-if value="{{showGrid}}" hint-placeholder-val="{{false}}">
<div class="mono" style="font-size:12px;margin:-12px -16px 0">
<div style="display:grid;grid-template-columns:{{gridCols}};height:30px;background:rgba(40,40,46,.9);box-shadow:inset 0 -1px 0 rgba(255,255,255,.1)"><span></span><sc-for list="{{gHead}}" as="h" hint-placeholder-count="4"><span style="display:flex;align-items:center;gap:6px;padding:0 10px;font-family:Inter,sans-serif;font-size:12px;font-weight:600;box-shadow:inset 1px 0 0 rgba(255,255,255,.06)">{{h.n}}<span class="mono" style="font-weight:400;font-size:10.5px;color:#6e6e76">{{h.t}}</span></span></sc-for></div>
<sc-for list="{{gRows}}" as="r" hint-placeholder-count="12"><div style="display:grid;grid-template-columns:{{gridCols}};height:26px;box-shadow:inset 0 -1px 0 rgba(255,255,255,.05)"><span style="display:flex;align-items:center;justify-content:flex-end;padding-right:10px;color:#5a5a62;font-size:11px">{{r.n}}</span><sc-for list="{{r.c}}" as="c" hint-placeholder-count="4"><span style="display:flex;align-items:center;padding:0 10px;justify-content:{{c.j}};color:{{c.fg}};white-space:nowrap;overflow:hidden">{{c.v}}</span></sc-for></div></sc-for>
</div>
</sc-if>
<sc-if value="{{cEmpty}}" hint-placeholder-val="{{false}}"><div style="flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;padding-bottom:60px;text-align:center"><span style="width:34px;height:34px;border-radius:50%;background:rgba(118,118,128,.24);display:flex;align-items:center;justify-content:center;color:#c8c8ce">▁▃▅</span><div style="font-weight:600">{{cEmptyTitle}}</div><div style="font-size:12px;color:#a6a6ae;max-width:420px;line-height:18px">{{cEmptySub}}</div></div></sc-if>
<div style="position:absolute;left:12px;right:12px;bottom:12px;display:flex;justify-content:center;z-index:4">
<div role="toolbar" aria-label="Result" style="display:flex;align-items:center;gap:12px;height:40px;padding:0 8px 0 16px;border-radius:999px;background:rgba(48,48,54,.78);backdrop-filter:blur(24px);box-shadow:inset 0 1px 0 rgba(255,255,255,.12),inset 0 0 0 .5px rgba(255,255,255,.08),0 8px 28px rgba(0,0,0,.5);white-space:nowrap">
<span style="display:flex;align-items:center;gap:6px;font-weight:600"><span style="width:7px;height:7px;border-radius:50%;background:{{dotC}}"></span>{{rowStat}}</span>
<span style="color:#9a9aa2">{{rowMeta}}</span>
''' + SEGN('viewOpts', 'Result view') + '''
<div style="position:relative"><button class="pill" onClick="{{toggleCopy}}" style="''' + PB + '''">Copy ▾</button>
<sc-if value="{{copyOpen}}" hint-placeholder-val="{{false}}"><div role="menu" style="position:absolute;bottom:36px;left:-40px;width:250px;''' + MENU + '''">
<sc-for list="{{copyItems}}" as="m" hint-placeholder-count="4"><button role="menuitem" class="hov" onClick="{{m.go}}" style="''' + ITEM + '''">{{m.label}}<div style="flex:1"></div><span style="color:#7c7c84;font-size:11px">{{m.hint}}</span></button></sc-for>
<div style="height:1px;margin:4px 6px;background:rgba(255,255,255,.08)"></div>
<div style="display:flex;align-items:center;gap:8px;padding:4px 10px 6px;font-size:11.5px;color:#a6a6ae">Background''' + SEGN('bgOpts', 'Image background') + '''</div>
<div style="padding:0 10px 6px;font-size:11px;color:#7c7c84;line-height:15px">{{bgNote}}</div>
</div></sc-if></div>
<button class="pill" style="''' + PB + '''">Export…</button>
<button onClick="{{saveChart}}" style="''' + PB + ''';background:{{saveBg}};color:{{saveFg}};font-weight:600">{{saveLabel}}</button>
</div>
</div>
<sc-if value="{{chartToast}}" hint-placeholder-val="{{false}}"><div role="status" style="position:absolute;left:50%;bottom:62px;transform:translateX(-50%);z-index:5;display:flex;align-items:center;gap:8px;padding:9px 14px;border-radius:999px;background:rgba(60,60,68,.96);box-shadow:0 10px 30px rgba(0,0,0,.5);font-size:12px;white-space:nowrap"><span style="color:#6ee08f">✓</span>{{chartToast}}</div></sc-if>
</div>
<aside aria-label="Chart settings" style="width:252px;flex-shrink:0;display:flex;flex-direction:column;gap:9px;padding:10px 14px;border-left:1px solid rgba(255,255,255,.06);background:rgba(255,255,255,.02);overflow:hidden">
<div style="display:flex;flex-direction:column;gap:6px"><span style="''' + LABT + '''">Chart</span><div style="display:grid;grid-template-columns:repeat(3,1fr);gap:4px"><button onClick="{{tb.bar.go}}" title="{{tb.bar.tip}}" aria-pressed="{{tb.bar.on}}" style="position:relative;height:38px;border:0;border-radius:10px;display:flex;align-items:center;justify-content:center;gap:6px;background:{{tb.bar.bg}};box-shadow:{{tb.bar.ring}};color:{{tb.bar.fg}};opacity:{{tb.bar.op}};font-size:12px"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 20V11M11 20V5M17 20v-6M3 20h18"/></svg>{{tb.bar.label}}<span style="position:absolute;top:2px;right:6px;font-size:9px;font-weight:600;color:#ff9aab">{{tb.bar.auto}}</span></button><button onClick="{{tb.line.go}}" title="{{tb.line.tip}}" aria-pressed="{{tb.line.on}}" style="position:relative;height:38px;border:0;border-radius:10px;display:flex;align-items:center;justify-content:center;gap:6px;background:{{tb.line.bg}};box-shadow:{{tb.line.ring}};color:{{tb.line.fg}};opacity:{{tb.line.op}};font-size:12px"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 17l5-6 4 3 6-8 3 3"/></svg>{{tb.line.label}}<span style="position:absolute;top:2px;right:6px;font-size:9px;font-weight:600;color:#ff9aab">{{tb.line.auto}}</span></button><button onClick="{{tb.area.go}}" title="{{tb.area.tip}}" aria-pressed="{{tb.area.on}}" style="position:relative;height:38px;border:0;border-radius:10px;display:flex;align-items:center;justify-content:center;gap:6px;background:{{tb.area.bg}};box-shadow:{{tb.area.ring}};color:{{tb.area.fg}};opacity:{{tb.area.op}};font-size:12px"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 20v-6l5-5 4 3 8-7v15z" fill="currentColor" fill-opacity=".35"/></svg>{{tb.area.label}}<span style="position:absolute;top:2px;right:6px;font-size:9px;font-weight:600;color:#ff9aab">{{tb.area.auto}}</span></button><button onClick="{{tb.pie.go}}" title="{{tb.pie.tip}}" aria-pressed="{{tb.pie.on}}" style="position:relative;height:38px;border:0;border-radius:10px;display:flex;align-items:center;justify-content:center;gap:6px;background:{{tb.pie.bg}};box-shadow:{{tb.pie.ring}};color:{{tb.pie.fg}};opacity:{{tb.pie.op}};font-size:12px"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="8"/><path d="M12 4v8h8"/></svg>{{tb.pie.label}}<span style="position:absolute;top:2px;right:6px;font-size:9px;font-weight:600;color:#ff9aab">{{tb.pie.auto}}</span></button><button onClick="{{tb.scatter.go}}" title="{{tb.scatter.tip}}" aria-pressed="{{tb.scatter.on}}" style="position:relative;height:38px;border:0;border-radius:10px;display:flex;align-items:center;justify-content:center;gap:6px;background:{{tb.scatter.bg}};box-shadow:{{tb.scatter.ring}};color:{{tb.scatter.fg}};opacity:{{tb.scatter.op}};font-size:12px"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="6" cy="16" r="1.8" fill="currentColor"/><circle cx="10" cy="11" r="1.8" fill="currentColor"/><circle cx="15" cy="13" r="1.8" fill="currentColor"/><circle cx="18" cy="6" r="1.8" fill="currentColor"/></svg>{{tb.scatter.label}}<span style="position:absolute;top:2px;right:6px;font-size:9px;font-weight:600;color:#ff9aab">{{tb.scatter.auto}}</span></button><button onClick="{{tb.number.go}}" title="{{tb.number.tip}}" aria-pressed="{{tb.number.on}}" style="position:relative;height:38px;border:0;border-radius:10px;display:flex;align-items:center;justify-content:center;gap:6px;background:{{tb.number.bg}};box-shadow:{{tb.number.ring}};color:{{tb.number.fg}};opacity:{{tb.number.op}};font-size:12px"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 4L7 20M17 4l-2 16M4 9h16M3 15h16"/></svg>{{tb.number.label}}<span style="position:absolute;top:2px;right:6px;font-size:9px;font-weight:600;color:#ff9aab">{{tb.number.auto}}</span></button></div><span style="font-size:11px;color:#8e8e96;line-height:15px">{{autoNote}}</span></div>
<sc-for list="{{fields}}" as="f" hint-placeholder-count="6"><div style="display:flex;flex-direction:column;gap:5px;opacity:{{f.op}}"><span style="display:flex;align-items:center;gap:6px;''' + LABT + '''">{{f.label}}<span style="font-weight:500;color:#6e6e76;font-size:11px">{{f.note}}</span></span><sc-if value="{{f.isPick}}" hint-placeholder-val="{{true}}"><button class="pill" onClick="{{f.go}}" style="''' + PB + ''';display:flex;align-items:center;gap:6px;text-align:left"><span style="overflow:hidden;text-overflow:ellipsis">{{f.value}}</span><span class="mono" style="font-size:10.5px;color:#6e6e76">{{f.type}}</span><div style="flex:1"></div><span style="color:#6e6e76;font-size:9px">▾</span></button></sc-if><sc-if value="{{f.isSeg}}" hint-placeholder-val="{{false}}">''' + SEGN('f.opts', 'Option') + '''</sc-if></div></sc-for>
</aside>
</div>
</sc-if>
'''

MAIN = HEADER + EDITOR + SAVE + LIB + RUN + FILES + CHART + SECTION_CLOSE

JS = r'''class Component extends DCLogic {
  constructor(p) {
    super(p);
    this.state = {
      scene: 'save',
      // save
      what: 'stmt', name: 'Refunds per reason', scope: 'engine', tags: ['refunds', 'finance'], ask: true, dup: 'new', saved: false,
      // library
      q: '', libScope: 'all', libState: 'normal', selKey: 'fav:rpr', menu: false, deleted: [], toast: '', toastUndo: false,
      // run
      runFrom: 'lib', runStep: 'prompt', runSrc: 0, saveDefaults: false, pq: 'run ref', palSel: 0,
      // files
      exp: 'one', imp: [true, true, false, true, false], res: 'both', imported: false,
      // chart
      ds: 'daily', type: '', view: 'chart', x: '', y: '', agg: '', series: '', bucket: 'auto', sort: '', topN: 8, nulls: 'show',
      cstate: 'ready', copyOpen: false, bg: 'dark', hover: -1, chartSaved: false, copied: ''
    };
  }
/*JS_KIT*/
  // ================================================================ shared data
  refundSql() {
    return ['-- Refunds per reason since a date', 'SELECT r.reason, count(*) AS refunds, sum(r.amount) AS amount', 'FROM refunds r', 'WHERE r.created_at >= :from_date', '  AND r.status = :status', 'GROUP BY r.reason', 'ORDER BY refunds DESC', 'LIMIT :max_rows;'];
  }
  library() {
    return [
      { id: 'rpr', name: 'Refunds per reason', folder: 'Finance/Refunds', scope: 'engine', star: true, chart: true, params: [':from_date', ':status', ':max_rows'], last: '2 h ago', lastFull: 'Last run 2 h ago on Payment Production · 8 rows · 21 ms', tags: 'refunds finance', desc: 'Refund count and amount per reason and day, for the finance weekly.', sql: this.refundSql().slice(1, 4) },
      { id: 'rrm', name: 'Refund rate by payment method', folder: 'Finance/Refunds', scope: 'source', chart: true, params: [':from_date'], last: 'yesterday', lastFull: 'Last run yesterday · 3 rows', tags: 'refunds', desc: 'Refunded ÷ captured per method.', sql: ['SELECT p.method, count(r.id)::numeric / count(p.id) AS rate', 'FROM payments p LEFT JOIN refunds r ON r.payment_id = p.id', 'WHERE p.captured_at >= :from_date'] },
      { id: 'drv', name: 'Daily revenue (EUR)', folder: 'Finance', scope: 'source', star: true, chart: true, params: [], last: '09:12', lastFull: 'Last run today 09:12 · 31 rows', tags: 'finance revenue', desc: 'Captured minus refunded, per day, last 31 days.', sql: ["SELECT date_trunc('day', captured_at) AS day, sum(amount) AS revenue", 'FROM payments', "WHERE currency = 'EUR' AND captured_at >= now() - interval '31 days'"] },
      { id: 'fpl', name: 'Failed payments, last 24 h', folder: 'Payments', scope: 'engine', star: true, params: [], last: '10 min ago', lastFull: 'Last run 10 min ago on Beta Payments · 17 rows', tags: 'payments ops', desc: 'Every failed payment with the gateway error.', sql: ['SELECT id, method, amount, error_code, created_at', 'FROM payments', "WHERE status = 'failed' AND created_at > now() - interval '24 hours'"] },
      { id: 'pbs', name: 'Payments by status', folder: 'Payments', scope: 'any', chart: true, params: [], last: '3 d ago', lastFull: 'Last run 3 days ago · 5 rows', tags: 'payments', desc: 'Count per status. Plain SQL: runs on every engine.', sql: ['SELECT status, count(*) AS payments', 'FROM payments', 'GROUP BY status'] },
      { id: 'dup', name: 'Duplicate captures check', folder: 'Payments', scope: 'source', params: [':day'], last: 'last week', lastFull: 'Last run 6 days ago · 0 rows', tags: 'payments ops', desc: 'Same card, amount and order captured twice within a minute.', sql: ['SELECT order_id, amount, count(*)', 'FROM payments WHERE captured_at::date = :day', 'GROUP BY 1, 2 HAVING count(*) > 1'] },
      { id: 'rec', name: 'Settlement reconciliation', folder: 'Payments', scope: 'other', params: [':batch_id'], last: 'Mon', lastFull: 'Last run Monday on Payments (MySQL)', tags: 'payments', desc: 'Matches settlement lines to payments. MySQL only.', sql: ['SELECT s.line_id, p.id FROM settlement_lines s', 'LEFT JOIN payments p ON p.psp_ref = s.psp_ref', 'WHERE s.batch_id = :batch_id'] },
      { id: 'ovd', name: 'Overdue invoices', folder: 'Invoices', scope: 'engine', params: [':days'], last: 'Mon', lastFull: 'Last run Monday · 42 rows', tags: 'invoices', desc: 'Open invoices past due by more than :days days.', sql: ['SELECT id, customer_id, total, due_date', 'FROM invoices', "WHERE status = 'open' AND due_date < current_date - :days"] },
      { id: 'iag', name: 'Invoice aging buckets', folder: 'Invoices', scope: 'engine', chart: true, params: [], last: '2 weeks', lastFull: 'Last run 2 weeks ago · 4 rows', tags: 'invoices finance', desc: '0–30 / 31–60 / 61–90 / 90+ days.', sql: ['SELECT CASE … END AS bucket, sum(total)', 'FROM invoices WHERE status = \'open\'', 'GROUP BY 1'] }
    ];
  }
  scopeLabel(s) { return s === 'source' ? 'this source' : s === 'engine' ? 'any PG' : s === 'any' ? 'any source' : 'Payments MySQL'; }
  tree() {
    const st = this.state, t = [];
    const row = (d, o) => t.push(Object.assign({ chev: '', meta: '', mc: '#6e6e76', ic: '', ibg: 'transparent', ifg: '#8e8e96', ls: '', click: null }, o, { indent: d * 12, style: 'display:flex;align-items:center;height:22px;padding:0 8px;border-radius:7px;font-size:12.5px;cursor:pointer;' + (o.sel ? 'background:rgba(255,255,255,.12);box-shadow:inset 0 0 0 1px rgba(255,255,255,.14);' : '') }));
    const grp = (n, c) => row(0, { chev: '▾', label: n, meta: c, ls: 'color:#9a9aa2;font-weight:600;font-size:11px;text-transform:uppercase;letter-spacing:.05em' });
    grp('Production', '2');
    row(1, { chev: '▾', ic: 'PG', ibg: '#3b6fd8', ifg: '#fff', label: 'Payment Production', meta: '● connected', mc: '#6ee08f' });
    row(2, { chev: '▾', ic: '◫', label: 'public', ls: 'color:#d8d8de' });
    [['payments', '1.9M'], ['refunds', '48k'], ['invoices', '310k'], ['customers', '92k']].forEach(x => row(3, { ic: '▦', label: x[0], meta: x[1], sel: x[0] === 'refunds' }));
    row(1, { chev: '▸', ic: 'KF', ibg: '#5b5bd6', ifg: '#fff', label: 'Payment Events', meta: 'Prod', mc: '#ff7088' });
    grp('Beta', '2');
    row(1, { chev: '▸', ic: 'PG', ibg: '#3b6fd8', ifg: '#fff', label: 'Beta Payments', meta: 'Beta', mc: '#ffb340' });
    row(1, { chev: '▸', ic: 'KF', ibg: '#5b5bd6', ifg: '#fff', label: 'Beta Kafka', meta: 'Beta', mc: '#ffb340' });
    grp('Other', '2');
    row(1, { chev: '▸', ic: 'MY', ibg: '#c4701f', ifg: '#fff', label: 'Payments (MySQL)', meta: '' });
    row(1, { chev: '▸', ic: 'SQ', ibg: '#2a9d4a', ifg: '#fff', label: 'Local sandbox' });
    return t;
  }
  // ================================================================ chart data
  rnd(i) { const x = Math.sin(i * 12.9898 + 78.233) * 43758.5453; return x - Math.floor(x); }
  datasets() {
    const days = [];
    for (let d = 0; d < 30; d++) days.push(new Date(Date.UTC(2026, 10, 8 + d)));
    const iso = (dt) => dt.toISOString().slice(0, 10);
    const daily = [];
    const M = [['card', 34, 61], ['sepa', 14, 118], ['paypal', 9, 47]];
    days.forEach((dt, d) => {
      const dow = dt.getUTCDay();
      const peak = d === 19 ? 2.3 : d === 22 ? 1.9 : d === 20 || d === 21 ? 1.5 : 1;
      M.forEach((m, j) => {
        const n = Math.round((m[1] * (dow === 0 || dow === 6 ? 0.7 : 1) * peak) * (0.8 + 0.4 * this.rnd(d * 3 + j)));
        const amt = Math.round(n * m[2] * (0.85 + 0.3 * this.rnd(d * 7 + j + 100)) * 100) / 100;
        daily.push([iso(dt), m[0], n, amt]);
      });
      if (d === 5 || d === 17) daily.push([iso(dt), null, 2, 96.4]);
    });
    const reasons = [['customer_request', 412, 23880.1], ['duplicate', 233, 9120.55], ['item_not_received', 198, 15402.8], ['damaged_item', 141, 8890.0], ['wrong_size', 122, 6650.4], ['fraud', 87, 12011.9], ['late_delivery', 64, 3310.2], ['price_adjustment', 41, 820.0], ['subscription_cancel', 33, 1188.0], ['chargeback', 21, 2730.65], ['goodwill', 12, 240.0], ['other', 9, 455.5], [null, 3, 87.0]];
    const status = [['captured', 8412], ['authorized', 1204], ['failed', 611], ['refunded', 388], ['disputed', 42]];
    const scatter = [];
    for (let i = 0; i < 90; i++) {
      const m = i % 3 === 0 ? 'card' : i % 3 === 1 ? 'sepa' : 'paypal';
      const amount = Math.round((8 + Math.pow(this.rnd(i + 300), 1.8) * 420) * 100) / 100;
      const fee = m === 'card' ? amount * 0.014 + 0.25 : m === 'sepa' ? 0.35 + this.rnd(i) * 0.05 : amount * 0.029 + 0.35;
      scatter.push(['pay_' + (9100 + i), m, amount, Math.round(fee * 100) / 100]);
    }
    return {
      daily: { label: 'Refunds per day', sql: ["SELECT date_trunc('day', r.created_at) AS day, p.method,", '       count(*) AS refunds, sum(r.amount) AS amount', 'FROM refunds r JOIN payments p ON p.id = r.payment_id', "WHERE r.created_at >= date '2026-11-08' GROUP BY 1, 2;"], cols: [['day', 'date', 'date'], ['method', 'text', 'cat'], ['refunds', 'int8', 'num'], ['amount', 'numeric', 'num']], rows: daily, ms: 38 },
      reason: { label: 'Refunds by reason', sql: ['SELECT r.reason, count(*) AS refunds, sum(r.amount) AS amount', 'FROM refunds r', "WHERE r.created_at >= date '2026-11-08'", 'GROUP BY r.reason;'], cols: [['reason', 'text', 'cat'], ['refunds', 'int8', 'num'], ['amount', 'numeric', 'num']], rows: reasons, ms: 21 },
      status: { label: 'Payments by status', sql: ['SELECT status, count(*) AS payments', 'FROM payments', "WHERE created_at >= date '2026-12-01'", 'GROUP BY status;'], cols: [['status', 'text', 'cat'], ['payments', 'int8', 'num']], rows: status, ms: 64 },
      fees: { label: 'Amount vs fee', sql: ['SELECT id, method, amount, fee', 'FROM payments', "WHERE captured_at >= date '2026-12-01'", 'ORDER BY captured_at DESC;'], cols: [['id', 'text', 'id'], ['method', 'text', 'cat'], ['amount', 'numeric', 'num'], ['fee', 'numeric', 'num']], rows: scatter, ms: 12, total: 8214 },
      today: { label: 'Refunded today', sql: ['SELECT sum(amount) AS refunded_today', 'FROM refunds', 'WHERE created_at >= current_date;', ''], cols: [['refunded_today', 'numeric', 'num']], rows: [[18420.5]], ms: 9 }
    };
  }
  // auto suggestion from column types (the rule set shown in the caption)
  suggest(ds) {
    const c = ds.cols, nums = c.filter(x => x[2] === 'num'), date = c.find(x => x[2] === 'date'), cat = c.find(x => x[2] === 'cat');
    if (ds.rows.length === 1 && nums.length === 1 && c.length === 1) return { type: 'number', x: '', y: nums[0][0], series: '' };
    if (date && nums.length) return { type: 'line', x: date[0], y: nums[nums.length - 1][0], series: '' };
    if (nums.length >= 2 && ds.rows.length > 30) return { type: 'scatter', x: nums[0][0], y: nums[1][0], series: cat ? cat[0] : '' };
    if (cat && nums.length) return { type: 'bar', x: cat[0], y: nums[0][0], series: '' };
    return { type: 'bar', x: c[0][0], y: '', series: '' };
  }
  cfg() {
    const st = this.state;
    let ds = this.datasets()[st.ds];
    if (st.cstate === 'nonum') { const R = this.datasets().reason; const rows = []; R.rows.forEach(r => { for (let i = 0; i < r[1]; i++) rows.push([r[0]]); }); ds = { label: 'Refund reasons', sql: R.sql, cols: [['reason', 'text', 'cat']], rows, ms: 33 }; }
    const sg = this.suggest(ds);
    const nums = ds.cols.filter(k => k[2] === 'num').map(k => k[0]);
    let type = st.type || sg.type;
    if ((type === 'scatter' && nums.length < 2) || (type === 'number' && !nums.length)) type = sg.type;
    let x = st.x || sg.x, y = st.y || sg.y;
    const kindOf = (n) => (ds.cols.find(k => k[0] === n) || [])[2];
    if (type === 'scatter') { if (kindOf(x) !== 'num') x = nums[0]; if (kindOf(y) !== 'num' || y === x) y = nums.find(n => n !== x) || nums[0]; }
    else if (type === 'number') { if (kindOf(y) !== 'num') y = nums[0] || ''; }
    else { if (!kindOf(x) || (type === 'bar' || type === 'pie') && kindOf(x) === 'num') x = (ds.cols.find(k => k[2] === 'date' || k[2] === 'cat') || ds.cols[0])[0]; if (y && kindOf(y) !== 'num') y = nums[0] || ''; }
    let series = st.series === '-' ? '' : (st.series || sg.series);
    if (series === x || (series && !ds.cols.some(k => k[0] === series))) series = '';
    const agg = st.agg || 'sum';
    const xCol = ds.cols.find(c => c[0] === x);
    const sort = st.sort || (xCol && xCol[2] === 'cat' ? 'desc' : 'x');
    return { ds, sg, type, x, y, series, agg, sort, xCol, yCol: ds.cols.find(c => c[0] === y) };
  }
  bucketOf(isoDay, b) {
    const d = new Date(isoDay + 'T00:00:00Z');
    if (b === 'week') { const k = (d.getUTCDay() + 6) % 7; d.setUTCDate(d.getUTCDate() - k); return d.toISOString().slice(0, 10); }
    if (b === 'month') return isoDay.slice(0, 7);
    return isoDay;
  }
  fmtDay(key, b) {
    const MO = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    if (b === 'month') return MO[Number(key.slice(5, 7)) - 1] + ' ' + key.slice(0, 4);
    const s = MO[Number(key.slice(5, 7)) - 1] + ' ' + Number(key.slice(8, 10));
    return b === 'week' ? 'wk of ' + s : s;
  }
  fmtNum(v, money) {
    if (v === null || v === undefined || isNaN(v)) return '—';
    if (money) return '€' + v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return Math.round(v) === v ? v.toLocaleString('en-US') : v.toLocaleString('en-US', { maximumFractionDigits: 2 });
  }
  short(v) {
    const a = Math.abs(v);
    if (a >= 1e6) return (v / 1e6).toFixed(1).replace(/\.0$/, '') + 'M';
    if (a >= 1e3) return (v / 1e3).toFixed(a >= 1e4 ? 0 : 1).replace(/\.0$/, '') + 'k';
    return Math.round(v * 100) / 100 + '';
  }
  ticks(max) {
    if (max <= 0) return [0, 1];
    const raw = max / 4, p = Math.pow(10, Math.floor(Math.log10(raw))), n = raw / p;
    const step = (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p;
    const out = []; for (let v = 0; v <= max + step * 0.001; v += step) out.push(Math.round(v * 1e6) / 1e6);
    if (out[out.length - 1] < max) out.push(out[out.length - 1] + step);
    return out;
  }
  // aggregate rows → { cats:[key], label(key), series:[{name, color, vals:[]}], nullRows }
  aggregate(c) {
    const st = this.state, ds = c.ds;
    const ix = (n) => ds.cols.findIndex(k => k[0] === n);
    const xi = ix(c.x), yi = c.y ? ix(c.y) : -1, si = c.series ? ix(c.series) : -1;
    const isDate = c.xCol && c.xCol[2] === 'date';
    const b = isDate ? (st.bucket === 'auto' ? 'day' : st.bucket) : '';
    const groups = new Map(), sNames = [];
    let nullRows = 0;
    for (const r of ds.rows) {
      let xk = r[xi];
      let sk = si >= 0 ? r[si] : '';
      if (xk === null || (si >= 0 && sk === null)) { nullRows++; if (st.nulls === 'skip') continue; }
      if (xk === null) xk = '(null)';
      if (sk === null) sk = '(null)';
      if (isDate) xk = this.bucketOf(xk, b);
      if (!groups.has(xk)) groups.set(xk, new Map());
      const g = groups.get(xk);
      if (!g.has(sk)) g.set(sk, []);
      if (sNames.indexOf(sk) < 0) sNames.push(sk);
      g.get(sk).push(yi >= 0 ? r[yi] : 1);
    }
    const A = (arr) => { const a = arr.filter(v => v !== null); if (!a.length) return 0; const agg = c.yCol ? c.agg : 'count'; if (agg === 'count') return arr.length; if (agg === 'avg') return a.reduce((p, q) => p + q, 0) / a.length; if (agg === 'min') return Math.min.apply(null, a); if (agg === 'max') return Math.max.apply(null, a); return a.reduce((p, q) => p + q, 0); };
    let cats = Array.from(groups.keys());
    const tot = (k) => sNames.reduce((p, s) => p + (groups.get(k).has(s) ? A(groups.get(k).get(s)) : 0), 0);
    if (isDate) cats.sort();
    else if (c.sort === 'desc') cats.sort((a, b2) => tot(b2) - tot(a));
    else if (c.sort === 'asc') cats.sort((a, b2) => tot(a) - tot(b2));
    else cats.sort();
    // (null) always last; top-N with an Others bucket for categories
    if (cats.indexOf('(null)') >= 0) cats = cats.filter(k => k !== '(null)').concat(['(null)']);
    let others = 0, otherCats = [];
    const top = c.type === 'pie' ? Math.min(st.topN || 99, 5) : st.topN;
    if (!isDate && top && cats.length > top + 1) { otherCats = cats.slice(top).filter(k => k !== '(null)'); cats = cats.slice(0, top).concat(['Others'], cats.indexOf('(null)') >= top ? ['(null)'] : []); }
    const PAL = ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b'];
    sNames.sort((a, b2) => (a === '(null)') - (b2 === '(null)'));
    const series = sNames.map((s, i) => ({ name: c.series ? s : (c.yCol ? c.agg + '(' + c.y + ')' : 'count'), color: s === '(null)' ? '#8e8e96' : PAL[i % 5], vals: cats.map(k => {
      if (k === 'Others') return otherCats.reduce((p, oc) => p + (groups.get(oc).has(s) ? A(groups.get(oc).get(s)) : 0), 0);
      return groups.get(k) && groups.get(k).has(s) ? A(groups.get(k).get(s)) : 0;
    }) }));
    return { cats, label: (k) => isDate ? this.fmtDay(k, b) : k, series, nullRows, otherN: otherCats.length, bucket: b, isDate };
  }
  layout(c) {
    const st = this.state, W = 720, H = 330;
    const out = { gridD: '', baseD: '', slots: [], labels: [], hits: [], legend: [], tip: false, hoverD: '', dotsD: '', dotsC: 'transparent', number: null, banner: '' };
    const money = c.y === 'amount' || c.y === 'refunded_today' || c.y === 'fee';
    const L = (o) => out.labels.push(Object.assign({ w: 60, tf: 'none', al: 'left', fs: '11px', fw: 400, c: '#9a9aa2' }, o));
    const slot = (d, fill, fo, stroke, sw) => out.slots.push({ d, fill: fill || 'none', fo: fo === undefined ? 1 : fo, stroke: stroke || 'none', sw: sw || 0 });
    const ds = c.ds;
    if (c.type === 'number') {
      const yi = ds.cols.findIndex(k => k[0] === c.y);
      const v = ds.rows.reduce((p, r) => p + (r[yi] || 0), 0);
      out.number = { label: c.y + (ds.rows.length > 1 ? ' · sum of ' + ds.rows.length + ' rows' : ''), value: this.fmtNum(v, money), sub: ds.rows.length === 1 ? '1 row × 1 column → shown as a number' : 'Sum over all loaded rows' };
      return out;
    }
    if (c.type === 'scatter') {
      const xi = ds.cols.findIndex(k => k[0] === c.x), yi = ds.cols.findIndex(k => k[0] === c.y), si = c.series ? ds.cols.findIndex(k => k[0] === c.series) : -1;
      const x0 = 56, x1 = W - 16, y0 = 12, y1 = H - 34;
      const xt = this.ticks(Math.max.apply(null, ds.rows.map(r => r[xi]))), yt = this.ticks(Math.max.apply(null, ds.rows.map(r => r[yi])));
      const X = (v) => x0 + (v / xt[xt.length - 1]) * (x1 - x0), Y = (v) => y1 - (v / yt[yt.length - 1]) * (y1 - y0);
      yt.forEach(v => { out.gridD += 'M' + x0 + ' ' + Y(v) + 'H' + x1; L({ x: 0, y: Y(v) - 8, w: x0 - 8, al: 'right', t: (money ? '€' : '') + this.short(v) }); });
      const xMoney = c.x === 'amount' || c.x === 'fee';
      xt.forEach(v => L({ x: X(v) - 30, y: y1 + 8, al: 'center', t: (xMoney ? '€' : '') + this.short(v) }));
      out.baseD = 'M' + x0 + ' ' + y1 + 'H' + x1 + 'M' + x0 + ' ' + y0 + 'V' + y1;
      L({ x: x1 - 200, y: y1 + 20, w: 200, al: 'right', t: c.x + ' →', c: '#6e6e76' });
      L({ x: x0 + 6, y: y0 - 2, w: 200, t: '↑ ' + c.y, c: '#6e6e76' });
      const names = si >= 0 ? Array.from(new Set(ds.rows.map(r => r[si]))) : [''];
      const PAL = ['#338ced', '#e76624', '#00a888'];
      names.forEach((n, i) => {
        let d = '';
        ds.rows.forEach((r, j) => { if (si >= 0 && r[si] !== n) return; const cx = X(r[xi]), cy = Y(r[yi]); d += 'M' + (cx - 4.5).toFixed(1) + ' ' + cy.toFixed(1) + 'a4.5 4.5 0 1 0 9 0a4.5 4.5 0 1 0 -9 0Z'; });
        slot(d, PAL[i], 0.9, '#18171d', 1.5);
        if (si >= 0) out.legend.push({ name: n, c: PAL[i] });
      });
      ds.rows.forEach((r, j) => { if (j % 2) return; out.hits.push({ x: X(r[xi]) - 6, y: Y(r[yi]) - 6, w: 12, h: 12, on: () => this.setState({ hover: j }) }); });
      if (st.hover >= 0 && st.hover < ds.rows.length) {
        const r = ds.rows[st.hover];
        out.dotsD = 'M' + (X(r[xi]) - 5) + ' ' + Y(r[yi]) + 'a5 5 0 1 0 10 0a5 5 0 1 0 -10 0'; out.dotsC = '#f2f2f5';
        const tc = PAL[Math.max(0, names.indexOf(r[1]))];
        out.tip = { x: Math.min(X(r[xi]) + 12, W - 170), y: Math.max(Y(r[yi]) - 60, 0), title: r[0] + ' · ' + r[1], rows: [{ name: 'amount', v: this.fmtNum(r[2], true), c: tc }, { name: 'fee', v: this.fmtNum(r[3], true), c: tc }] };
      }
      if (ds.total) out.banner = 'Charted from the ' + ds.rows.length + ' rows loaded so far, of 8,214. Load all to chart everything (up to 50,000 rows), or aggregate in SQL.';
      return out;
    }
    const ag = this.aggregate(c);
    if (ag.nullRows && st.nulls === 'show') out.banner = ag.nullRows + ' row' + (ag.nullRows === 1 ? '' : 's') + ' with NULL ' + (c.xCol && c.xCol[0] === c.x && !c.series ? c.x : c.series || c.x) + ' shown as “(null)”.';
    if (ag.nullRows && st.nulls === 'skip') out.banner = ag.nullRows + ' row' + (ag.nullRows === 1 ? '' : 's') + ' with NULL skipped.';
    if (ag.otherN) out.banner = (out.banner ? out.banner + ' ' : '') + 'Others = ' + ag.otherN + ' smaller categories.';
    const n = ag.cats.length;
    if (ag.series.length > 1) ag.series.forEach(s => out.legend.push({ name: s.name, c: s.color }));
    if (c.type === 'pie') {
      const vals = ag.cats.map((k, i) => ag.series.reduce((p, s) => p + s.vals[i], 0));
      const total = vals.reduce((p, q) => p + q, 0) || 1;
      const PAL = ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b'];
      const cx = 200, cy = 160, R = 140, r0 = 78;
      let a = -Math.PI / 2;
      const pt = (rad, ang) => (cx + rad * Math.cos(ang)).toFixed(1) + ' ' + (cy + rad * Math.sin(ang)).toFixed(1);
      ag.cats.forEach((k, i) => {
        const sweep = (vals[i] / total) * Math.PI * 2, a2 = a + sweep, big = sweep > Math.PI ? 1 : 0;
        const col = k === 'Others' || k === '(null)' ? '#6e6e76' : PAL[i % 5];
        slot('M' + pt(R, a) + 'A' + R + ' ' + R + ' 0 ' + big + ' 1 ' + pt(R, a2) + 'L' + pt(r0, a2) + 'A' + r0 + ' ' + r0 + ' 0 ' + big + ' 0 ' + pt(r0, a) + 'Z', col, 1, '#18171d', 2);
        const ly = 70 + i * 30;
        L({ x: 400, y: ly, w: 16, t: '■', c: col, fs: '13px' });
        L({ x: 420, y: ly, w: 150, t: ag.label(k), c: '#e8e8ec', fs: '12.5px' });
        L({ x: 570, y: ly, w: 70, al: 'right', t: this.short(vals[i]), c: '#e8e8ec', fs: '12.5px' });
        L({ x: 640, y: ly, w: 60, al: 'right', t: Math.round(vals[i] / total * 1000) / 10 + '%', c: '#9a9aa2', fs: '12.5px' });
        out.hits.push({ x: 400, y: ly - 4, w: 300, h: 26, on: () => this.setState({ hover: i }) });
        a = a2;
      });
      L({ x: cx - 70, y: cy - 18, w: 140, al: 'center', t: this.short(total), c: '#f2f2f5', fs: '22px', fw: 600 });
      L({ x: cx - 70, y: cy + 10, w: 140, al: 'center', t: 'total ' + (c.y || 'rows'), c: '#9a9aa2' });
      if (st.hover >= 0 && st.hover < n) out.tip = { x: 420, y: 70 + n * 30 + 10, title: ag.label(ag.cats[st.hover]), rows: [{ name: c.y || 'count', v: this.fmtNum(vals[st.hover], money), c: '#338ced' }] };
      return out;
    }
    // bar / line / area
    const horiz = c.type === 'bar' && !ag.isDate && (n > 6 || ag.cats.some(k => String(ag.label(k)).length > 10));
    const stacked = c.type === 'bar' || c.type === 'area';
    const totals = ag.cats.map((k, i) => stacked ? ag.series.reduce((p, s) => p + s.vals[i], 0) : Math.max.apply(null, ag.series.map(s => s.vals[i])));
    const yt = this.ticks(Math.max.apply(null, totals.concat([0])));
    const top = yt[yt.length - 1] || 1;
    const lab = (v) => (money ? '€' : '') + this.short(v);
    if (horiz) {
      const x0 = 150, x1 = W - 56, y0 = 4, y1 = H - 26, rowH = (y1 - y0) / n, bh = Math.min(22, rowH - 6);
      const X = (v) => x0 + (v / top) * (x1 - x0);
      yt.forEach(v => { out.gridD += 'M' + X(v) + ' ' + y0 + 'V' + y1; L({ x: X(v) - 30, y: y1 + 6, al: 'center', t: lab(v) }); });
      out.baseD = 'M' + x0 + ' ' + y0 + 'V' + y1;
      const ds2 = ag.series.map(() => '');
      ag.cats.forEach((k, i) => {
        const yc = y0 + rowH * i + (rowH - bh) / 2;
        let acc = 0;
        ag.series.forEach((s, j) => {
          const v = s.vals[i]; if (!v) return;
          const a = X(acc), b = X(acc + v) - (j < ag.series.length - 1 ? 2 : 0), r = Math.min(4, (b - a) / 2);
          ds2[j] += 'M' + a + ' ' + yc + 'H' + (b - r) + 'a' + r + ' ' + r + ' 0 0 1 ' + r + ' ' + r + 'V' + (yc + bh - r) + 'a' + r + ' ' + r + ' 0 0 1 ' + (-r) + ' ' + r + 'H' + a + 'Z';
          acc += v;
        });
        const grey = k === 'Others' || k === '(null)';
        L({ x: 0, y: yc + bh / 2 - 8, w: x0 - 10, al: 'right', t: ag.label(k), c: grey ? '#8e8e96' : '#c8c8ce', fs: '11.5px' });
        L({ x: X(totals[i]) + 6, y: yc + bh / 2 - 8, w: 70, t: lab(totals[i]), c: '#e8e8ec', fs: '11px' });
        out.hits.push({ x: 0, y: y0 + rowH * i, w: W, h: rowH, on: () => this.setState({ hover: i }) });
      });
      ds2.forEach((d, j) => slot(d, ag.series[j].color, 1));
      // grey the Others / (null) bars: extra slot drawn over them
      let gd = '';
      ag.cats.forEach((k, i) => { if (k !== 'Others' && k !== '(null)') return; const yc = y0 + rowH * i + (rowH - bh) / 2, a = x0, b = X(totals[i]), r = Math.min(4, (b - a) / 2); gd += 'M' + a + ' ' + yc + 'H' + (b - r) + 'a' + r + ' ' + r + ' 0 0 1 ' + r + ' ' + r + 'V' + (yc + bh - r) + 'a' + r + ' ' + r + ' 0 0 1 ' + (-r) + ' ' + r + 'H' + a + 'Z'; });
      slot(gd, '#6e6e76', 1);
      if (st.hover >= 0 && st.hover < n) out.tip = { x: Math.min(X(totals[st.hover]) + 60, W - 170), y: y0 + rowH * st.hover, title: ag.label(ag.cats[st.hover]), rows: ag.series.map(s => ({ name: s.name, v: this.fmtNum(s.vals[st.hover], money), c: s.color })) };
      return out;
    }
    const x0 = 60, x1 = W - (ag.series.length > 1 && c.type === 'line' ? 70 : 16), y0 = 10, y1 = H - 34;
    const Y = (v) => y1 - (v / top) * (y1 - y0);
    yt.forEach(v => { out.gridD += 'M' + x0 + ' ' + Y(v) + 'H' + x1; L({ x: 0, y: Y(v) - 8, w: x0 - 8, al: 'right', t: lab(v) }); });
    out.baseD = 'M' + x0 + ' ' + y1 + 'H' + x1;
    const band = (x1 - x0) / n;
    const XC = (i) => c.type === 'bar' ? x0 + band * i + band / 2 : x0 + (n === 1 ? (x1 - x0) / 2 : (x1 - x0) * i / (n - 1));
    const every = Math.max(1, Math.ceil(n / 8));
    ag.cats.forEach((k, i) => { if (i % every && i !== n - 1) return; if (i === n - 1 && i % every && (n - 1) % every < every / 2) return; L({ x: XC(i) - 40, y: y1 + 8, w: 80, al: 'center', t: ag.label(k), c: k === 'Others' || k === '(null)' ? '#8e8e96' : '#9a9aa2' }); });
    if (c.type === 'bar') {
      const bw = Math.min(48, band * 0.62);
      const ds2 = ag.series.map(() => '');
      let gd = '';
      ag.cats.forEach((k, i) => {
        let acc = 0;
        ag.series.forEach((s, j) => {
          const v = s.vals[i]; if (!v) return;
          const xl = XC(i) - bw / 2, yb = Y(acc) - (acc ? 2 : 0), yt2 = Y(acc + v), r = Math.min(4, bw / 2, (yb - yt2) / 2);
          const d = 'M' + xl + ' ' + yb + 'V' + (yt2 + r) + 'a' + r + ' ' + r + ' 0 0 1 ' + r + ' ' + (-r) + 'H' + (xl + bw - r) + 'a' + r + ' ' + r + ' 0 0 1 ' + r + ' ' + r + 'V' + yb + 'Z';
          if (k === 'Others' || k === '(null)') gd += d; else ds2[j] += d;
          acc += v;
        });
        if (n <= 12) L({ x: XC(i) - 40, y: Y(totals[i]) - 18, w: 80, al: 'center', t: lab(totals[i]), c: '#e8e8ec', fs: '11px' });
        out.hits.push({ x: XC(i) - band / 2, y: y0, w: band, h: y1 - y0, on: () => this.setState({ hover: i }) });
      });
      ds2.forEach((d, j) => slot(d, ag.series[j].color, 1));
      slot(gd, '#6e6e76', 1);
    } else {
      let below = ag.cats.map(() => 0);
      ag.series.forEach((s, j) => {
        const base = below.slice();
        const top2 = s.vals.map((v, i) => (c.type === 'area' ? base[i] : 0) + v);
        const line = top2.map((v, i) => (i ? 'L' : 'M') + XC(i).toFixed(1) + ' ' + Y(v).toFixed(1)).join('');
        if (c.type === 'area') {
          const back = base.map((v, i) => 'L' + XC(n - 1 - i).toFixed(1) + ' ' + Y(base[n - 1 - i]).toFixed(1)).join('');
          slot(line + back + 'Z', s.color, ag.series.length > 1 ? 0.55 : 0.22, s.color, 2);
          below = top2;
        } else slot(line, 'none', 1, s.color, 2);
        if (ag.series.length > 1 && c.type === 'line') L({ x: x1 + 6, y: Y(top2[n - 1]) - 8, w: 64, t: s.name, c: '#c8c8ce', fs: '11px' });
      });
      ag.cats.forEach((k, i) => out.hits.push({ x: XC(i) - (x1 - x0) / (2 * Math.max(1, n - 1)), y: y0, w: (x1 - x0) / Math.max(1, n - 1), h: y1 - y0, on: () => this.setState({ hover: i }) }));
      if (st.hover >= 0 && st.hover < n) {
        out.hoverD = 'M' + XC(st.hover) + ' ' + y0 + 'V' + y1;
        let acc = 0;
        ag.series.forEach(s => { acc = (c.type === 'area' ? acc : 0) + s.vals[st.hover]; out.dotsD += 'M' + (XC(st.hover) - 4) + ' ' + Y(acc) + 'a4 4 0 1 0 8 0a4 4 0 1 0 -8 0'; });
        out.dotsC = ag.series.length === 1 ? ag.series[0].color : '#f2f2f5';
      }
    }
    if (st.hover >= 0 && st.hover < n) {
      const tx = XC(st.hover) + 14;
      out.tip = { x: tx > W - 180 ? XC(st.hover) - 184 : tx, y: 20, title: ag.label(ag.cats[st.hover]), rows: ag.series.map(s => ({ name: s.name, v: this.fmtNum(s.vals[st.hover], money), c: s.color })).concat(ag.series.length > 1 ? [{ name: 'total', v: this.fmtNum(ag.series.reduce((p, s) => p + s.vals[st.hover], 0), money), c: 'transparent' }] : []) };
    }
    return out;
  }
  // ================================================================ render
  renderVals() {
    const st = this.state;
    const scenes = this.sceneBar([['save', 'Save query'], ['lib', 'Library'], ['run', 'Run & ⌘K'], ['files', 'Import / export'], ['chart', 'Quick chart']], () => ({ menu: false, copyOpen: false, hover: -1, toast: '', chartSaved: false }));
    const captions = {
      save: '⌥⌘S saves the statement at the cursor (or the whole console) as a named query: folder, where it may run, description, tags. Its :parameters are found with the same scanner as the parameter popover and get defaults. Snippets stay what they are, templates typed with Tab; a saved query is a whole query you run again.',
      lib: 'The bookmark button (⇧⌘L) opens the library beside the console, like History: search over names, tags and SQL; Favourites, Recently run, then folders. A row shows where it may run, a ★ for favourites and a small chart mark when a chart is saved with it. Click for details, double-click to run, ⋯ for edit, rename, duplicate, move, export, delete (with Undo).',
      run: 'Run asks only for what it needs: the data source when the query may run on several, and its parameters, prefilled with the defaults. The result opens in a new console tab named after the query. ⌘K finds saved queries too: “run ref” lists them with folder and scope; ↵ runs, ⌥↵ opens in a console.',
      files: 'Export writes plain .sql files whose header is SQL comments (name, folder, scope, tags, parameters with defaults, chart), so they run anywhere and diff well in git. Import reads a folder: new, changed and identical files are told apart, name conflicts ask Replace / Keep both / Skip, and header-less .sql files come in with sensible defaults.',
      chart: 'Chart in the result toolbar turns the loaded rows into a chart picked from the column types: date + number → line, text + number → bars (top 8 + Others), two numbers → scatter, one value → a big number. Change X / Y / series, aggregation, date bucket, sort, top N, NULL handling. Copy as PNG or SVG, export the data, save the chart with the query.'
    };
    const out = { scenes, caption: captions[st.scene], tree: this.tree(), isSave: st.scene === 'save', isLib: st.scene === 'lib', isRun: st.scene === 'run', isFiles: st.scene === 'files', isChart: st.scene === 'chart' };
    const tog = (label, opts, cur, key, extra) => ({ label, opts: this.seg(opts, cur, v => this.setState(Object.assign({ [key]: v }, extra || {}))) });
    const fromSaved = st.scene === 'run' && st.runStep === 'done';
    out.tabs = [
      { ic: '›_', icFg: '#a6a6ae', label: fromSaved ? 'Refunds per reason' : st.scene === 'chart' ? this.datasets()[st.ds].label : 'Console 1', bg: 'rgba(255,255,255,.13)', fg: '#f2f2f5', w: 600 },
      { ic: '›_', icFg: '#a6a6ae', label: fromSaved ? 'Console 1' : 'Console 2', bg: 'transparent', fg: '#a6a6ae', w: 500 }
    ];
    out.libOpen = st.scene === 'lib' ? 'true' : 'false';
    out.libBtnBg = st.scene === 'lib' ? 'rgba(255,255,255,.16)' : 'transparent'; out.libBtnFg = st.scene === 'lib' ? '#fff' : '#c8c8ce';
    out.toggleLib = () => this.setState({ scene: st.scene === 'lib' ? 'save' : 'lib', menu: false });
    // editor
    let src = this.refundSql(), runLine = 1, hlFrom = 1, hlTo = 7;
    if (st.scene === 'chart') { src = st.cstate === 'nonum' ? ['SELECT r.reason', 'FROM refunds r', "WHERE r.created_at >= date '2026-11-08';", ''] : this.datasets()[st.ds].sql; runLine = 0; hlFrom = 0; hlTo = 3; }
    if (st.scene === 'save' && st.what === 'console') { hlFrom = 0; hlTo = 7; }
    out.lines = src.map((l, i) => ({ n: i + 1, run: i === runLine ? '▶' : '', bg: i >= hlFrom && i <= hlTo && st.scene === 'save' ? 'rgba(255,26,60,.06)' : 'transparent', segs: this.hl(l, true) }));
    out.edOp = st.scene === 'files' ? 0.5 : 1;
    if (st.scene === 'files') out.lines = out.lines.slice(0, 3);

    // ---------------------------------------------------------- save
    out.whatOpts = this.seg([['stmt', 'Statement at cursor · lines 2–8'], ['console', 'Whole console']], st.what, v => this.setState({ what: v }));
    const dup = st.dup === 'dup' && !st.saved;
    out.qName = st.name; out.setName = (e) => this.setState({ name: e && e.target ? e.target.value : st.name });
    out.dupName = dup; out.nameRing = dup ? 'inset 0 0 0 1.5px rgba(255,159,10,.8)' : 'none';
    out.replaceDup = () => this.setState({ dup: 'new', saved: true });
    out.renameDup = () => this.setState({ dup: 'new', name: st.name + ' (2)' });
    out.scopeOpts = this.seg([['source', 'Payment Production'], ['engine', 'Any PostgreSQL source'], ['any', 'Any data source']], st.scope, v => this.setState({ scope: v }));
    out.scopeNote = st.scope === 'source' ? 'Only offered on Payment Production; runs there from anywhere.' : st.scope === 'engine' ? 'Runs on the console’s source when it is PostgreSQL, otherwise you pick one (Payment Production, Beta Payments).' : 'Careful: :from_date compares a timestamp and LIMIT is not valid on SQL Server. DataTrip can’t check other engines for you.';
    out.scopeNoteFg = st.scope === 'any' ? '#ffc56b' : '#8e8e96';
    out.tags = st.tags.map((t, i) => ({ name: t, rm: () => this.setState({ tags: st.tags.filter((x, j) => j !== i) }) }));
    out.addTag = () => this.setState({ tags: st.tags.concat(['weekly']) });
    out.params = [{ label: ':from_date', hint: 'refunds.created_at · date', def: 'today − 30 days' }, { label: ':status', hint: 'refunds.status · text', def: 'refunded' }, { label: ':max_rows', hint: 'LIMIT · number', def: '500' }];
    out.paramCount = st.what === 'console' ? '3 (+1 in other statements)' : '3';
    out.askEvery = st.ask ? 'true' : 'false'; out.askChk = this.chk(st.ask); out.toggleAsk = () => this.setState({ ask: !st.ask });
    out.askNote = st.ask ? '· prefilled with the defaults' : '· runs straight away with the defaults';
    out.saveBtn = st.saved ? 'Saved ✓' : dup ? 'Replace' : 'Save';
    out.doSave = () => this.setState({ saved: true, dup: 'new' });

    // ---------------------------------------------------------- library
    const lib = this.library().filter(x => st.deleted.indexOf(x.id) < 0);
    const runsHere = (x) => x.scope !== 'other';
    const visible = lib.filter(x => st.libScope === 'all' || runsHere(x));
    const q = (st.q || '').trim().toLowerCase();
    const rows = [];
    const item = (sec, x, pad, showFolder) => {
      const key = sec + ':' + x.id, sel = st.selKey === key;
      rows.push({ isHead: false, isItem: true, isCard: false, label: x.name, chev: '', ic: '≡', icFg: runsHere(x) ? '#a6a6ae' : '#55555d', pad, star: x.star ? '★' : '', chart: x.chart ? '◔' : '', scope: showFolder ? x.folder.replace('/', ' / ') : this.scopeLabel(x.scope), scopeFg: x.scope === 'other' ? '#ffb340' : '#6e6e76', meta: showFolder ? '' : x.last, metaW: showFolder ? '0' : '56px', op: runsHere(x) ? 1 : 0.55, bg: sel ? 'rgba(255,255,255,.12)' : 'transparent', ring: sel ? 'inset 0 0 0 1px rgba(255,255,255,.14)' : 'none', tip: runsHere(x) ? x.name + ' — ' + x.desc : 'Saved for Payments (MySQL): can’t run on Payment Production', pick: () => this.setState({ selKey: sel ? '' : key, menu: false }), run: () => this.setState({ scene: 'run', runFrom: 'lib', runStep: 'prompt' }) });
      if (sel) rows.push({ isHead: false, isItem: false, isCard: true });
    };
    const head = (label, meta) => rows.push({ isHead: true, isItem: false, isCard: false, label, meta: meta || '' });
    const folder = (name, n, open, pad) => rows.push({ isHead: false, isItem: true, isCard: false, label: name, chev: open ? '▾' : '▸', ic: '▢', icFg: '#8e8e96', pad, star: '', chart: '', scope: '', scopeFg: '#6e6e76', meta: String(n), metaW: '20px', op: 1, bg: 'transparent', ring: 'none', tip: name, pick: null, run: null });
    const empty = st.libState === 'empty';
    if (!empty && q) {
      const hitsQ = visible.filter(x => (x.name + ' ' + x.tags + ' ' + x.desc + ' ' + x.sql.join(' ')).toLowerCase().indexOf(q) >= 0);
      if (hitsQ.length) { head('Results', hitsQ.length + ' of ' + lib.length); hitsQ.forEach(x => item('s', x, '4px', true)); }
    } else if (!empty) {
      head('Favourites', '');
      visible.filter(x => x.star).forEach(x => item('fav', x, '4px'));
      head('Recently run', '');
      ['fpl', 'drv', 'rpr'].map(id => visible.find(x => x.id === id)).filter(Boolean).forEach(x => item('rec', x, '4px'));
      head('Folders', st.libScope === 'all' ? 'all sources' : 'runs here');
      const inF = (f) => visible.filter(x => x.folder === f);
      folder('Finance', inF('Finance').length + inF('Finance/Refunds').length, true, '4px');
      folder('Refunds', inF('Finance/Refunds').length, true, '20px');
      inF('Finance/Refunds').forEach(x => item('f', x, '36px'));
      inF('Finance').forEach(x => item('f', x, '20px'));
      folder('Payments', inF('Payments').length, true, '4px');
      inF('Payments').forEach(x => item('f', x, '20px'));
      folder('Invoices', inF('Invoices').length, false, '4px');
    }
    out.libRows = rows;
    out.libEmpty = empty || (q && !rows.length);
    out.libEmptyTitle = empty ? 'No saved queries yet' : 'Nothing matches “' + st.q + '”';
    out.libEmptySub = empty ? 'Put the cursor in a statement and press ⌥⌘S, or import a folder of .sql files.' : 'Search looks at names, tags, descriptions and SQL' + (st.libScope === 'all' ? '.' : ' of queries that run here. Try “All sources”.');
    out.libCount = empty ? '' : String(lib.length);
    out.q = st.q; out.setQ = (e) => this.setState({ q: e && e.target ? e.target.value : '' });
    out.scopeChip = st.libScope === 'all' ? 'All sources' : 'Runs here';
    out.cycleScope = () => this.setState({ libScope: st.libScope === 'all' ? 'here' : 'all' });
    const selId = (st.selKey || '').split(':')[1];
    const cur = lib.find(x => x.id === selId) || lib[0];
    out.card = { desc: cur.desc, sql: cur.sql.map(l => ({ segs: this.hl(l, true) })), params: cur.params.length ? cur.params : ['no parameters'], last: cur.lastFull, run: () => this.setState({ scene: 'run', runFrom: 'lib', runStep: 'prompt' }), open: () => this.setState({ toast: 'Opened “' + cur.name + '” in Console 3. Edits stay in the console until you save (⌥⌘S).', toastUndo: false }), more: () => this.setState({ menu: !st.menu }) };
    out.menuOpen = st.menu;
    const mi = (label, hint, go, fg) => ({ item: true, sep: false, label, hint: hint || '', go: go || (() => this.setState({ menu: false })), fg: fg || '#f2f2f5' });
    out.menu = [mi('Run…', '↵'), mi('Run with defaults', '⌘↵'), mi('Open in console', '⌥↵'), { sep: true, item: false }, mi('Edit…', '', () => this.setState({ scene: 'save', menu: false, saved: false })), mi('Rename', 'F2'), mi('Duplicate', '⌘D'), mi('Move to folder…'), mi('Export as .sql…', '', () => this.setState({ scene: 'files', menu: false })), { sep: true, item: false }, mi('Delete', '⌫', () => this.setState({ deleted: st.deleted.concat([cur.id]), menu: false, selKey: '', toast: 'Deleted “' + cur.name + '”' + (cur.chart ? ' and its chart' : ''), toastUndo: true }), '#ff8f87')];
    out.libToast = st.toast; out.undo = () => this.setState({ deleted: [], toast: '' });
    out.goFiles = () => this.setState({ scene: 'files' });

    // ---------------------------------------------------------- run
    out.runPrompt = st.runFrom === 'lib' && st.runStep === 'prompt';
    out.runDone = st.runStep === 'done';
    out.palette = st.runFrom === 'palette' && st.runStep === 'prompt';
    const srcs = [['Payment Production', '#8e8e96', 'the console’s source'], ['Beta Payments', '#8e8e96', ''], ['Local sandbox', '#ffc56b', 'SQLite — not PostgreSQL, can’t run here']];
    const rs = srcs[st.runSrc % 3];
    out.runSrc = rs[0]; out.runSrcFg = rs[1]; out.runSrcNote = rs[2];
    out.cycleSrc = () => this.setState({ runSrc: st.runSrc === 0 ? 1 : 0 });
    const ty = (cur2) => this.seg([['text', 'text'], ['number', 'number'], ['date', 'date']], cur2, () => {});
    out.runParams = [{ label: ':from_date', hint: 'refunds.created_at · timestamptz', types: ty('date'), value: '2026-11-08', tag: 'today − 30d' }, { label: ':status', hint: 'refunds.status · text', types: ty('text'), value: 'refunded', tag: 'default' }, { label: ':max_rows', hint: 'LIMIT · number', types: ty('number'), value: '500', tag: 'default' }];
    out.saveDefaults = st.saveDefaults ? 'true' : 'false'; out.defChk = this.chk(st.saveDefaults); out.toggleDefaults = () => this.setState({ saveDefaults: !st.saveDefaults });
    out.closePrompt = () => this.setState({ scene: 'lib' });
    out.doRun = () => this.setState({ runStep: 'done' });
    out.usedChips = [':from_date = 2026-11-08', ":status = 'refunded'", ':max_rows = 500'];
    out.resHead = [{ n: 'reason', t: 'text' }, { n: 'refunds', t: 'int8' }, { n: 'amount', t: 'numeric' }, { n: 'share', t: 'numeric' }];
    const R = this.datasets().reason.rows.slice(0, 8);
    out.resRows = R.map((r, i) => ({ n: i + 1, c: [{ v: r[0], j: 'flex-start', fg: '#e8e8ec' }, { v: r[1], j: 'flex-end', fg: '#ffc56b' }, { v: r[2].toFixed(2), j: 'flex-end', fg: '#ffc56b' }, { v: (r[1] / 1376 * 100).toFixed(1) + '%', j: 'flex-end', fg: '#ffc56b' }] }));
    const pq = (st.pq || '').toLowerCase().replace(/^run\s*/, '');
    const pi = lib.filter(x => !pq || x.name.toLowerCase().indexOf(pq) >= 0 || x.tags.indexOf(pq) >= 0).slice(0, 5);
    let k = 0;
    const palItem = (ic, icFg, label, detail, hint, op) => { const idx = k++; return { ic, icFg, label, detail, hint, op: op || 1, bg: idx === st.palSel ? 'rgba(255,255,255,.1)' : 'transparent', hover: () => this.setState({ palSel: idx }) }; };
    out.pal = [];
    if (pi.length) out.pal.push({ name: 'Saved queries', items: pi.map(x => palItem('≡', x.star ? '#ffc56b' : '#a6a6ae', x.name, x.folder.replace('/', ' / ') + ' · ' + this.scopeLabel(x.scope) + (x.params.length ? ' · ' + x.params.length + ' param' + (x.params.length > 1 ? 's' : '') : ''), runsHere(x) ? (x.params.length ? '↵ run…' : '↵ run') : 'other source', runsHere(x) ? 1 : 0.5)) });
    out.pal.push({ name: 'Actions', items: [palItem('▶', '#a6a6ae', 'Run saved query…', '', ''), palItem('⌑', '#a6a6ae', 'Save query…', '', '⌥⌘S'), palItem('⌑', '#a6a6ae', 'Show saved queries', '', '⇧⌘L')] });
    out.palCount = pi.length + ' saved quer' + (pi.length === 1 ? 'y' : 'ies');
    out.pq = st.pq; out.setPq = (e) => this.setState({ pq: e && e.target ? e.target.value : '', palSel: 0 });

    // ---------------------------------------------------------- files
    const hdr = (t) => ({ segs: [{ t, c: '#8fb4ff', bg: 'transparent', ring: 'none' }] });
    const file = [
      '-- @datatrip saved-query 1', '-- name: Refunds per reason', '-- folder: Finance/Refunds', '-- runs-on: postgresql', '-- description: Refund count and amount per reason and day, for the finance weekly.', '-- tags: refunds, finance',
      '-- param :from_date date default=today-30d', "-- param :status text default='refunded'", '-- param :max_rows number default=500', '-- chart: {"type":"bar","x":"reason","y":"refunds","agg":"sum","sort":"desc","top":8}', '-- @end', ''
    ];
    out.fileLines = file.map((l, i) => Object.assign({ n: i + 1 }, i < 11 ? { segs: [{ t: l.slice(0, 3), c: '#6e6e76', bg: 'transparent', ring: 'none' }, { t: l.slice(3), c: i === 0 || i === 10 ? '#d9a6ff' : '#9a9aa2', bg: 'transparent', ring: 'none' }] } : { segs: [] }))
      .concat(this.refundSql().slice(1).map((l, i) => ({ n: 13 + i, segs: this.hl(l, true) })));
    out.expOpts = this.seg([['one', 'This query'], ['folder', 'Folder Finance · 3'], ['all', 'All · 9']], st.exp, v => this.setState({ exp: v }));
    out.expNote = st.exp === 'one' ? 'One file. The header is only comments: the file runs as is in psql or any SQL tool, and DataTrip reads the header back on import.' : st.exp === 'folder' ? 'Writes Finance/ with Refunds/ inside: 3 .sql files, one per query, file names from the query names.' : 'Writes one folder per library folder, 9 .sql files. Charts and favourites travel in the header; run history does not.';
    const imp = [
      ['refunds-per-reason.sql', 'name exists', '#ffc56b', 'Same name in Finance / Refunds, different SQL (LIMIT changed).', true],
      ['chargeback-ratio.sql', 'new · 2 params · chart', '#6ee08f', '', false],
      ['daily-revenue.sql', 'identical · skipped', '#8e8e96', '', false],
      ['adhoc-refund-check.sql', 'new · plain SQL', '#6ee08f', 'No header: named “adhoc refund check”, runs on this data source, :since detected.', false],
      ['notes.sql', 'no statement', '#ff8f87', 'Only comments, nothing to save.', false]
    ];
    out.impRows = imp.map((f, i) => { const on = st.imp[i] && i !== 4 && i !== 2; const c = this.chk(on); return { file: f[0], status: f[1], stFg: f[2], sub: f[3], conflict: f[4] && on, res: this.seg([['replace', 'Replace'], ['both', 'Keep both'], ['skip', 'Skip']], st.res, v => this.setState({ res: v })), box: c.box, ring: c.ring, mark: c.mark, bg: on ? 'rgba(255,255,255,.04)' : 'transparent', toggle: () => { if (i === 4 || i === 2) return; const a = st.imp.slice(); a[i] = !a[i]; this.setState({ imp: a }); } }; });
    const nImp = imp.filter((f, i) => st.imp[i] && i !== 4 && i !== 2).length;
    out.impSummary = '5 files';
    out.impBtn = st.imported ? 'Imported ✓' : 'Import ' + nImp;
    out.doImport = () => this.setState({ imported: true });

    // ---------------------------------------------------------- chart
    const c = this.cfg();
    const lay = this.layout(c);
    const cs = st.cstate;
    out.showChart = st.view === 'chart' && (cs === 'ready' || cs === 'running' || cs === 'nonum');
    out.showGrid = st.view === 'grid' && cs !== 'empty';
    out.cEmpty = st.view === 'chart' && cs === 'empty' || (st.view === 'grid' && cs === 'empty');
    out.cEmptyTitle = 'No rows to chart';
    out.cEmptySub = 'The statement returned 0 rows. The chart settings are kept and the chart comes back when a run returns rows.';
    out.cRunning = cs === 'running'; out.cOp = cs === 'running' ? 0.35 : 1;
    const yName = c.yCol ? c.agg + '(' + c.y + ')' : 'count(*)';
    out.cTitle = c.type === 'number' ? c.y : c.type === 'scatter' ? c.y + ' vs ' + c.x : yName + ' by ' + (c.xCol && c.xCol[2] === 'date' ? (st.bucket === 'auto' ? 'day' : st.bucket) : c.x) + (c.series ? ', per ' + c.series : '');
    out.cSub = 'Payment Production · ' + c.ds.rows.length.toLocaleString('en-US') + (c.ds.rows.length === 1 ? ' row' : ' rows') + ' · ran 14:06';
    out.cBanner = cs === 'nonum' ? 'No numeric column in this result, so Y counts rows per ' + c.x + '.' : lay.banner;
    if (cs === 'nonum') { out.cTitle = 'count(*) by ' + c.x; }
    out.legend = lay.legend;
    out.gridD = lay.gridD; out.baseD = lay.baseD;
    const noSlot = { d: '', fill: 'none', fo: 0, stroke: 'none', sw: 0 };
    for (let i = 0; i < 7; i++) out['s' + i] = lay.slots[i] || noSlot;
    out.labels = lay.labels; out.hits = lay.hits; out.tip = lay.tip; out.hoverD = lay.hoverD; out.dotsD = lay.dotsD; out.dotsC = lay.dotsC;
    out.isNumber = !!lay.number; out.num = lay.number || { label: '', value: '', sub: '' };
    out.dotC = cs === 'running' ? '#FF1A3C' : '#30d158';
    out.rowStat = cs === 'running' ? 'Running…' : cs === 'empty' ? '0 rows' : c.ds.rows.length.toLocaleString('en-US') + (c.ds.rows.length === 1 ? ' row' : ' rows');
    out.rowMeta = cs === 'running' ? '' : c.ds.total ? 'of 8,214 · ' + c.ds.ms + ' ms' : c.ds.ms + ' ms';
    out.viewOpts = this.seg([['grid', 'Grid'], ['chart', 'Chart']], st.view, v => this.setState({ view: v, copyOpen: false }));
    out.toggleCopy = () => this.setState({ copyOpen: !st.copyOpen });
    out.copyOpen = st.copyOpen;
    out.copyItems = [['Copy chart as PNG', '2× · 1440×660'], ['Copy chart as SVG', 'vector'], ['Copy chart data', 'TSV · ' + (c.type === 'scatter' ? c.ds.rows.length : this.aggregate(c).cats.length) + ' rows'], ['Save image…', 'PNG / SVG']].map(x => ({ label: x[0], hint: x[1], go: () => this.setState({ copyOpen: false, chartSaved: false, copied: x[0].replace('Copy chart as ', '').replace('Copy chart ', '') }) }));
    out.bgOpts = this.seg([['dark', 'Dark'], ['light', 'Light'], ['none', 'None']], st.bg, v => this.setState({ bg: v }));
    out.bgNote = st.bg === 'dark' ? 'As on screen.' : st.bg === 'light' ? 'White background with the light steps of the same palette, for docs and slides.' : 'Transparent PNG / SVG; text stays light, so use it on dark slides.';
    const savedTo = st.ds === 'reason' ? 'Refunds per reason' : '';
    out.saveLabel = st.chartSaved ? 'Saved ✓' : savedTo ? 'Save chart with “' + savedTo + '”' : 'Save query with chart…';
    out.saveBg = st.chartSaved ? 'rgba(48,209,88,.16)' : 'rgba(255,26,60,.18)'; out.saveFg = st.chartSaved ? '#6ee08f' : '#ff9aab';
    out.saveChart = () => { if (savedTo) this.setState({ chartSaved: true, copied: '' }); else this.setState({ scene: 'save', saved: false, name: this.datasets()[st.ds].label }); };
    out.chartToast = st.chartSaved ? 'Chart saved with “Refunds per reason”: it opens as this chart the next time it runs' : st.copied ? 'Copied ' + st.copied + (st.copied === 'data' ? '' : ' · ' + (st.bg === 'light' ? 'light' : st.bg === 'none' ? 'transparent' : 'dark') + ' background') : '';
    const TY = [['bar', '▮▮', 'Bar'], ['line', '╱╲', 'Line'], ['area', '◢', 'Area'], ['pie', '◔', 'Pie'], ['scatter', '⁘', 'Scatter'], ['number', '#', 'Number']];
    const isDate = c.xCol && c.xCol[2] === 'date';
    const nCats = c.type !== 'scatter' && c.type !== 'number' ? this.aggregate(c).cats.length : 0;
    const single = c.ds.rows.length === 1 && c.ds.cols.length === 1;
    const why = (t) => {
      if (single && t !== 'number') return 'One value: a chart of one mark says less than the number.';
      if (t === 'line' || t === 'area') return isDate || (c.xCol && c.xCol[2] === 'num') ? '' : 'X is a category: lines would imply an order. Use bars.';
      if (t === 'pie') return c.series ? 'Pie shows one series. Remove the split.' : isDate ? 'Time goes on an axis, not in slices.' : '';
      if (t === 'number') return '';
      if (t === 'scatter') return c.ds.cols.filter(x => x[2] === 'num').length >= 2 ? '' : 'Needs two numeric columns.';
      return '';
    };
    out.tb = {};
    TY.forEach(t => { const no = why(t[0]); const on = c.type === t[0]; out.tb[t[0]] = { label: t[2], auto: c.sg.type === t[0] ? 'auto' : '', on: on ? 'true' : 'false', tip: no || t[2], op: no ? 0.35 : 1, bg: on ? 'rgba(255,255,255,.16)' : 'rgba(118,118,128,.14)', ring: on ? 'inset 0 0 0 1px rgba(255,255,255,.2)' : 'none', fg: on ? '#fff' : '#c8c8ce', go: () => { if (!no) this.setState({ type: t[0] === c.sg.type ? '' : t[0], hover: -1, x: t[0] === 'scatter' || c.type === 'scatter' ? '' : st.x, y: t[0] === 'scatter' || c.type === 'scatter' ? '' : st.y }); } }; });
    out.autoNote = st.type ? 'Picked by you · the “auto” type goes back' : 'Suggested from the columns: ' + (c.type === 'line' ? 'a date and numbers' : c.type === 'bar' ? (c.yCol ? 'text and a number' : 'text only, so rows are counted') : c.type === 'scatter' ? 'two numbers' : 'a single value');
    const colsOf = (kind) => c.ds.cols.filter(x => kind.indexOf(x[2]) >= 0);
    const cyc = (list, cur2, key) => () => { const names = list.map(x => x[0]); const i = names.indexOf(cur2); this.setState({ [key]: names[(i + 1) % names.length], hover: -1 }); };
    const F = [];
    const typeOf = (n) => { const col = c.ds.cols.find(x => x[0] === n); return col ? col[1] : ''; };
    if (c.type === 'number') {
      F.push({ label: 'Value', note: '', isPick: true, isSeg: false, value: c.y, type: typeOf(c.y), go: () => {}, op: 1 });
      F.push({ label: 'Format', note: 'from the column', isPick: true, isSeg: false, value: 'Currency · EUR', type: '', go: () => {}, op: 1 });
    } else if (c.type === 'scatter') {
      F.push({ label: 'X', note: 'numeric', isPick: true, isSeg: false, value: c.x, type: typeOf(c.x), go: cyc(colsOf('num'), c.x, 'x'), op: 1 });
      F.push({ label: 'Y', note: 'numeric', isPick: true, isSeg: false, value: c.y, type: typeOf(c.y), go: cyc(colsOf('num'), c.y, 'y'), op: 1 });
      F.push({ label: 'Color by', note: '≤ 3 values', isPick: true, isSeg: false, value: c.series || 'none', type: c.series ? typeOf(c.series) : '', go: () => this.setState({ series: c.series ? '-' : 'method' }), op: 1 });
    } else {
      const xs = c.ds.cols.filter(x => x[2] !== 'num' || c.type !== 'bar');
      F.push({ label: 'X', note: isDate ? 'date' : 'category', isPick: true, isSeg: false, value: c.x, type: typeOf(c.x), go: cyc(xs.filter(x => x[2] !== 'id'), c.x, 'x'), op: 1 });
      if (isDate) F.push({ label: 'Bucket', note: 'auto = day for 30 days', isPick: false, isSeg: true, opts: this.seg([['auto', 'Auto'], ['day', 'Day'], ['week', 'Week'], ['month', 'Month']], st.bucket, v => this.setState({ bucket: v, hover: -1 })), op: 1 });
      F.push({ label: 'Y', note: cs === 'nonum' ? 'no numeric column → count' : 'combined per X with', isPick: true, isSeg: cs !== 'nonum', value: cs === 'nonum' ? 'count(*)' : c.y, type: cs === 'nonum' ? '' : typeOf(c.y), go: cyc(colsOf('num'), c.y, 'y'), opts: this.seg([['sum', 'Sum'], ['avg', 'Avg'], ['count', 'Count'], ['max', 'Max']], c.agg, v => this.setState({ agg: v, hover: -1 })), op: 1 });
      if (c.type !== 'pie') F.push({ label: c.type === 'bar' ? 'Stack by' : c.type === 'area' ? 'Stack by' : 'Series', note: c.ds.cols.some(x => x[2] === 'cat' && x[0] !== c.x) ? '' : 'no other text column', isPick: true, isSeg: false, value: c.series || 'none', type: c.series ? typeOf(c.series) : '', go: () => this.setState({ series: c.series ? '-' : (c.ds.cols.find(x => x[2] === 'cat' && x[0] !== c.x) || [''])[0] || '-', hover: -1 }), op: c.ds.cols.some(x => x[2] === 'cat' && x[0] !== c.x) ? 1 : 0.45 });
      if (!isDate) F.push({ label: 'Sort', note: '', isPick: false, isSeg: true, opts: this.seg([['desc', 'Largest first'], ['asc', 'Smallest'], ['x', 'A–Z']], c.sort, v => this.setState({ sort: v, hover: -1 })), op: 1 });
      if (!isDate) F.push({ label: 'Show', note: c.type === 'pie' ? 'pie: at most 5 + Others' : nCats + ' bars', isPick: false, isSeg: true, opts: this.seg([[5, 'Top 5'], [8, 'Top 8'], [0, 'All']], st.topN, v => this.setState({ topN: v, hover: -1 })), op: 1 });
      F.push({ label: 'NULL values', note: '', isPick: false, isSeg: true, opts: this.seg([['show', 'As (null)'], ['skip', 'Skip']], st.nulls, v => this.setState({ nulls: v, hover: -1 })), op: 1 });
    }
    out.fields = F;
    // grid view of the result
    const gc = c.ds.cols;
    out.gridCols = '44px ' + gc.map(x => x[2] === 'num' ? '120px' : '160px').join(' ');
    out.gHead = gc.map(x => ({ n: x[0], t: x[1] }));
    out.gRows = c.ds.rows.slice(0, 12).map((r, i) => ({ n: i + 1, c: r.map((v, j) => ({ v: v === null ? 'NULL' : gc[j][2] === 'num' ? (gc[j][0] === 'amount' || gc[j][0] === 'fee' || gc[j][0] === 'refunded_today' ? Number(v).toFixed(2) : v) : v, j: gc[j][2] === 'num' ? 'flex-end' : 'flex-start', fg: v === null ? '#6e6e76' : gc[j][2] === 'num' ? '#ffc56b' : gc[j][2] === 'date' ? '#8fd9a8' : '#e8e8ec' })) }));

    // ---------------------------------------------------------- demo toggles
    const T = {
      save: [tog('Name', [['new', 'New'], ['dup', 'Already taken']], st.dup, 'dup', { saved: false }), tog('Save', [['stmt', 'Statement'], ['console', 'Console']], st.what, 'what')],
      lib: [tog('Library', [['normal', 'Normal'], ['empty', 'Empty']], st.libState, 'libState', { q: '', toast: '' }), tog('Search', [['', 'None'], ['refund', '“refund”'], ['xyz', 'No match']], st.q, 'q', { selKey: '' })],
      run: [tog('From', [['lib', 'Library'], ['palette', '⌘K']], st.runFrom, 'runFrom', { runStep: 'prompt' }), tog('Step', [['prompt', 'Ask'], ['done', 'Result']], st.runStep, 'runStep')],
      files: [tog('Import', [['', 'Ready'], ['x', 'Done']], st.imported ? 'x' : '', 'imported', {})],
      chart: [tog('Result', [['daily', 'Per day'], ['reason', 'By reason'], ['status', 'By status'], ['fees', 'Amount vs fee'], ['today', 'One value']], st.ds, 'ds', { type: '', x: '', y: '', series: '', agg: '', sort: '', hover: -1, chartSaved: false, copied: '', bucket: 'auto', topN: 8 }), tog('State', [['ready', 'Ready'], ['running', 'Running'], ['empty', '0 rows'], ['nonum', 'No numbers']], st.cstate, 'cstate', { hover: -1 })]
    };
    out.toggles = T[st.scene];
    if (st.scene === 'files') out.toggles = [{ label: 'Import', opts: this.seg([['ready', 'Ready'], ['done', 'Done']], st.imported ? 'done' : 'ready', v => this.setState({ imported: v === 'done' })) }];
    // "No numbers": the by-reason result without its numeric columns → count(*)
    if (st.scene === 'chart' && cs === 'nonum') out.cSub = 'Payment Production · SELECT reason FROM refunds · 1,376 rows';
    return out;
  }
}
'''

html = HEAD.format(title='DataTrip — saved queries and quick charts', css='') + SB.replace('{sidebar_extra}', '') + MAIN + TAIL.format(props='{"$preview":{"width":1440,"height":900}}', js=JS.replace('/*JS_KIT*/', JS_KIT))
open('/home/claude/canvas/project/SavedCharts.dc.html', 'w').write(html)
print('/home/claude/canvas/project/SavedCharts.dc.html', len(html))
