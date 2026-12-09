from common import *
SCROLL_CSS = '.scroll{scrollbar-width:thin;scrollbar-color:rgba(255,255,255,.16) transparent}\n.scroll::-webkit-scrollbar{width:10px}\n.scroll::-webkit-scrollbar-track{background:transparent}\n.scroll::-webkit-scrollbar-thumb{background:rgba(255,255,255,.16);border-radius:999px;border:3px solid transparent;background-clip:padding-box}\n.scroll::-webkit-scrollbar-thumb:hover{background-color:rgba(255,255,255,.28)}'
MENU = '''<sc-if value="{{menuOpen}}" hint-placeholder-val="{{false}}">
<div role="menu" aria-label="Prod PG" style="position:absolute;left:118px;top:36px;z-index:20;width:236px;padding:6px;border-radius:14px;background:rgba(48,48,54,.92);backdrop-filter:blur(24px) saturate(160%);box-shadow:inset 0 1px 0 rgba(255,255,255,.12),inset 0 0 0 .5px rgba(255,255,255,.08),0 18px 50px rgba(0,0,0,.55);font-size:12.5px">
<sc-for list="{{menuItems}}" as="m" hint-placeholder-count="10">
<sc-if value="{{m.sep}}" hint-placeholder-val="{{false}}"><div style="height:1px;margin:5px 8px;background:rgba(255,255,255,.1)"></div></sc-if>
<sc-if value="{{m.item}}" hint-placeholder-val="{{true}}"><button role="menuitem" class="hov" onClick="{{m.act}}" style="width:100%;display:flex;align-items:center;gap:9px;height:30px;padding:0 10px;border:0;border-radius:8px;text-align:left;background:{{m.bg}};color:{{m.fg}}"><span style="width:16px;display:flex;justify-content:center;color:{{m.ic}}">{{m.glyph}}</span><span style="flex:1">{{m.label}}</span><span style="color:#8e8e96;font-size:11.5px">{{m.key}}</span></button></sc-if>
</sc-for>
</div>
</sc-if>'''

MAIN = '''<section style="flex:1;min-width:0;position:relative;z-index:1;display:flex;flex-direction:column;border-radius:20px;background:linear-gradient(160deg,rgba(28,26,34,.58),rgba(20,20,26,.66));backdrop-filter:blur(28px) saturate(175%);overflow:hidden;box-shadow:inset 0 1px 0 rgba(255,255,255,.06),inset 0 0 0 .5px rgba(255,255,255,.06)">
<div style="padding:20px 24px 0;display:flex;align-items:center;gap:10px">
<span style="font-size:15px;font-weight:600">Run buttons, tab names, vertical tabs, Reconnect</span><div style="flex:1"></div>
<div style="display:flex;padding:3px;border-radius:999px;background:rgba(118,118,128,.2)">
<sc-for list="{{scenes}}" as="s" hint-placeholder-count="4"><button class="pill" onClick="{{s.go}}" style="height:28px;padding:0 12px;border:0;border-radius:999px;font-size:12px;background:{{s.bg}};color:{{s.fg}};font-weight:{{s.w}}">{{s.label}}</button></sc-for>
</div>
</div>
<p style="margin:8px 24px 0;color:#a6a6ae;max-width:860px;line-height:20px;min-height:40px">{{caption}}</p>

<div style="flex:1;min-height:0;margin:12px 16px 16px;display:flex;flex-direction:{{rowDir}};gap:0;border-radius:16px;background:rgba(0,0,0,.2);box-shadow:inset 0 0 0 1px rgba(255,255,255,.05);overflow:hidden;position:relative">

<sc-if value="{{vertical}}" hint-placeholder-val="{{true}}">
<div style="width:248px;flex-shrink:0;display:flex;flex-direction:column;background:rgba(255,255,255,.03);box-shadow:{{railEdge}};min-height:0">
<div style="display:flex;align-items:center;gap:6px;padding:10px 10px 6px"><span style="font-size:12px;font-weight:600;flex:1">{{tabCount}} consoles</span>
<div role="group" aria-label="Tab placement" style="display:flex;padding:2px;border-radius:999px;background:rgba(118,118,128,.2)"><sc-for list="{{placeOpts}}" as="o" hint-placeholder-count="3"><button aria-label="Tabs {{o.name}}" title="Tabs {{o.name}}" onClick="{{o.pick}}" style="width:26px;height:22px;border:0;border-radius:999px;padding:0;display:flex;align-items:center;justify-content:center;background:{{o.bg}}"><svg width="14" height="12" viewBox="0 0 14 12" fill="none" aria-hidden="true"><rect x=".75" y=".75" width="12.5" height="10.5" rx="2" stroke="{{o.fg}}" stroke-width="1.2"/><rect x="{{o.rx}}" y="{{o.ry}}" width="{{o.rw}}" height="{{o.rh}}" rx="1" fill="{{o.fg}}"/></svg></button></sc-for></div>
<button class="pill" aria-label="New console" style="width:24px;height:24px;border:0;border-radius:999px;background:rgba(118,118,128,.24);color:#d8d8de">+</button></div>
<label style="display:flex;align-items:center;gap:6px;height:28px;margin:0 10px 8px;padding:0 10px;border-radius:999px;background:rgba(118,118,128,.2);color:#9a9aa2"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg><input aria-label="Filter tabs" placeholder="Filter tabs   ⌘P" onInput="{{filter}}" style="border:0;background:transparent;outline:0;font:inherit;font-size:12px;width:100%;color:#f2f2f5"></label>
<div style="display:flex;gap:6px;padding:0 10px 8px;position:relative">
<button class="pill" onClick="{{openGroup}}" style="flex:1;height:26px;padding:0 10px;border:0;border-radius:999px;background:{{groupBtn}};color:#d8d8de;font-size:11.5px;text-align:left;white-space:nowrap">Group: <b style="font-weight:600;color:#fff">{{groupLabel}}</b> ▾</button>
<button class="pill" onClick="{{openSort}}" style="flex:1;height:26px;padding:0 10px;border:0;border-radius:999px;background:{{sortBtn}};color:#d8d8de;font-size:11.5px;text-align:left;white-space:nowrap">Sort: <b style="font-weight:600;color:#fff">{{sortLabel}}</b> ▾</button>
<sc-if value="{{railMenuOpen}}" hint-placeholder-val="{{false}}">
<div role="menu" aria-label="{{railMenuTitle}}" style="position:absolute;left:10px;right:10px;top:30px;z-index:9;padding:6px;border-radius:12px;background:rgba(48,48,54,.96);box-shadow:inset 0 1px 0 rgba(255,255,255,.12),0 18px 50px rgba(0,0,0,.55)">
<div style="padding:2px 8px 4px;font-size:11px;color:#8e8e96">{{railMenuTitle}}</div>
<sc-for list="{{railMenuItems}}" as="o" hint-placeholder-count="5"><button role="menuitemradio" class="hov" onClick="{{o.pick}}" style="width:100%;display:flex;align-items:center;gap:8px;height:28px;padding:0 8px;border:0;border-radius:8px;text-align:left;background:transparent;color:#f2f2f5;font-size:12.5px"><span style="width:12px;color:#FF1A3C">{{o.check}}</span><span style="flex:1">{{o.name}}</span><span style="font-size:11px;color:#8e8e96">{{o.hint}}</span></button></sc-for>
</div>
</sc-if>
</div>
<div class="scroll" style="flex:1;min-height:0;overflow-y:auto;padding:0 2px 8px 6px">
<sc-if value="{{hasPinned}}" hint-placeholder-val="{{true}}">
<div style="display:flex;align-items:center;gap:6px;height:22px;padding:0 8px;font-size:10.5px;font-weight:600;color:#8e8e96;text-transform:uppercase;letter-spacing:.05em">Pinned</div>
<sc-for list="{{pinned}}" as="t" hint-placeholder-count="2"><button class="hov" onClick="{{t.pick}}" title="{{t.full}}" style="width:100%;display:flex;align-items:center;gap:8px;height:26px;padding:0 8px;border:0;border-radius:8px;text-align:left;font-size:12.5px;background:{{t.bg}};color:{{t.fg}}"><span style="width:7px;height:7px;border-radius:50%;flex-shrink:0;background:{{t.dot}}"></span><span style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">{{t.name}}</span><span style="font-size:10px;color:#8e8e96">📌</span></button></sc-for>
</sc-if>
<sc-for list="{{vgroups}}" as="g" hint-placeholder-count="5">
<sc-if value="{{g.show}}" hint-placeholder-val="{{true}}"><button class="hov" onClick="{{g.toggle}}" style="width:100%;display:flex;align-items:center;gap:7px;height:26px;padding:0 8px;margin-top:6px;border:0;border-radius:8px;background:transparent;text-align:left;font-size:11px;font-weight:600;color:#a6a6ae"><span style="width:10px;font-size:8px;color:#6e6e76">{{g.chev}}</span><span style="width:8px;height:8px;border-radius:50%;background:{{g.col}}"></span><span style="flex:1">{{g.src}}</span><span style="color:#6e6e76;font-weight:500">{{g.count}}</span></button></sc-if>
<sc-for list="{{g.items}}" as="t" hint-placeholder-count="3"><button class="hov" onClick="{{t.pick}}" title="{{t.full}}" style="width:100%;display:flex;align-items:center;gap:8px;height:26px;padding:0 8px 0 {{g.pad}};border:0;border-radius:8px;text-align:left;font-size:12.5px;background:{{t.bg}};color:{{t.fg}}"><span style="width:7px;height:7px;border-radius:50%;flex-shrink:0;background:{{t.dot}};opacity:{{g.dotOp}}"></span><span style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">{{t.name}}</span><span style="font-size:10px;color:{{t.dirtyC}}">{{t.dirty}}</span><span aria-hidden="true" style="font-size:11px;color:#6e6e76;opacity:{{t.handle}}">⠿</span></button></sc-for>
</sc-for>
<sc-if value="{{isCustom}}" hint-placeholder-val="{{false}}"><button class="hov" style="width:100%;display:flex;align-items:center;gap:7px;height:28px;padding:0 8px;margin-top:6px;border:0;border-radius:8px;background:transparent;text-align:left;font-size:12px;color:#ff9aab">+ New group…</button></sc-if>
<sc-if value="{{noMatch}}" hint-placeholder-val="{{false}}"><div style="padding:16px 8px;color:#8e8e96;font-size:12px;text-align:center">No tab matches</div></sc-if>
</div>
<div style="height:34px;flex-shrink:0;display:flex;align-items:center;gap:8px;padding:0 12px;border-top:1px solid rgba(255,255,255,.06);font-size:11px;color:#8e8e96"><span>{{railHint}}</span><div style="flex:1"></div><span>⌘P jump</span></div>
</div>
</sc-if>

<div style="flex:1;min-width:0;display:flex;flex-direction:column;position:relative">
<sc-if value="{{horizontal}}" hint-placeholder-val="{{true}}">
<div style="height:46px;flex-shrink:0;display:flex;align-items:center;gap:4px;padding:0 10px;border-bottom:1px solid rgba(255,255,255,.06)">
<sc-for list="{{htabs}}" as="t" hint-placeholder-count="5"><button class="hov" onClick="{{t.pick}}" title="{{t.full}}" style="display:flex;align-items:center;gap:7px;height:30px;padding:0 10px 0 12px;border:0;border-radius:999px;font-size:12.5px;white-space:nowrap;background:{{t.bg}};color:{{t.fg}}">{{t.name}}<span style="height:17px;padding:0 6px;border-radius:999px;display:flex;align-items:center;font-size:10px;font-weight:600;color:{{t.col}};background:{{t.soft}}">{{t.src}}</span><span style="color:#6e6e76;font-size:11px">✕</span></button></sc-for>
<button class="pill" onClick="{{toggleAll}}" style="height:28px;padding:0 10px;border:0;border-radius:999px;background:{{allBtn}};color:#f2f2f5;font-size:12px;white-space:nowrap">+{{hiddenCount}} more ▾</button>
<div style="flex:1"></div>
<div role="group" aria-label="Tab placement" style="display:flex;padding:2px;border-radius:999px;background:rgba(118,118,128,.2)"><sc-for list="{{placeOpts}}" as="o" hint-placeholder-count="3"><button aria-label="Tabs {{o.name}}" title="Tabs {{o.name}}" onClick="{{o.pick}}" style="width:26px;height:22px;border:0;border-radius:999px;padding:0;display:flex;align-items:center;justify-content:center;background:{{o.bg}}"><svg width="14" height="12" viewBox="0 0 14 12" fill="none" aria-hidden="true"><rect x=".75" y=".75" width="12.5" height="10.5" rx="2" stroke="{{o.fg}}" stroke-width="1.2"/><rect x="{{o.rx}}" y="{{o.ry}}" width="{{o.rw}}" height="{{o.rh}}" rx="1" fill="{{o.fg}}"/></svg></button></sc-for></div>
<button class="pill" aria-label="New console" style="width:28px;height:28px;border:0;border-radius:999px;background:rgba(118,118,128,.24);color:#d8d8de">+</button>
<button class="pill" aria-label="Tab options" onClick="{{toggleTabMenu}}" style="width:28px;height:28px;border:0;border-radius:999px;background:{{tabMenuBtn}};color:#d8d8de">⋯</button>
</div>
<sc-if value="{{showTip}}" hint-placeholder-val="{{false}}">
<div style="position:absolute;left:14px;top:50px;z-index:6;padding:7px 10px;border-radius:9px;background:rgba(48,48,54,.95);box-shadow:0 10px 30px rgba(0,0,0,.5),inset 0 0 0 .5px rgba(255,255,255,.1);font-size:11.5px;line-height:17px"><div style="font-weight:600">{{tipTitle}}</div><div style="color:#a6a6ae">{{tipSub}}</div></div>
</sc-if>
<sc-if value="{{allOpen}}" hint-placeholder-val="{{false}}">
<div role="dialog" aria-label="All tabs" style="position:absolute;right:50px;top:44px;z-index:7;width:320px;max-height:430px;display:flex;flex-direction:column;padding:8px;border-radius:14px;background:rgba(48,48,54,.95);box-shadow:inset 0 1px 0 rgba(255,255,255,.12),0 18px 50px rgba(0,0,0,.55)">
<label style="display:flex;align-items:center;gap:6px;height:30px;padding:0 10px;margin-bottom:6px;border-radius:999px;background:rgba(118,118,128,.24);color:#9a9aa2"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg><input aria-label="Search all tabs" placeholder="Search {{tabCount}} tabs" onInput="{{filter}}" style="border:0;background:transparent;outline:0;font:inherit;font-size:12px;width:100%;color:#f2f2f5"></label>
<div class="scroll" style="flex:1;min-height:0;overflow-y:auto">
<sc-for list="{{vgroups}}" as="g" hint-placeholder-count="4">
<div style="display:flex;align-items:center;gap:7px;height:24px;padding:0 8px;font-size:11px;font-weight:600;color:#a6a6ae"><span style="width:8px;height:8px;border-radius:50%;background:{{g.col}}"></span>{{g.src}}<span style="color:#6e6e76;font-weight:500">{{g.count}}</span></div>
<sc-for list="{{g.items}}" as="t" hint-placeholder-count="3"><button class="hov" onClick="{{t.pick}}" style="width:100%;display:flex;align-items:center;height:26px;padding:0 8px 0 23px;border:0;border-radius:8px;text-align:left;font-size:12.5px;background:{{t.bg}};color:{{t.fg}}">{{t.name}}</button></sc-for>
</sc-for>
</div>
</div>
</sc-if>
<sc-if value="{{tabMenuOpen}}" hint-placeholder-val="{{false}}">
<div role="menu" aria-label="Tab options" style="position:absolute;right:10px;top:44px;z-index:7;width:240px;padding:8px;border-radius:14px;background:rgba(48,48,54,.94);box-shadow:inset 0 1px 0 rgba(255,255,255,.12),0 18px 50px rgba(0,0,0,.55);font-size:12.5px;display:flex;flex-direction:column;gap:4px">
<div style="padding:2px 8px;font-size:11px;color:#8e8e96">Sort tabs</div>
<sc-for list="{{sortOpts}}" as="o" hint-placeholder-count="3"><button role="menuitemradio" class="hov" onClick="{{o.pick}}" style="display:flex;align-items:center;gap:8px;height:28px;padding:0 8px;border:0;border-radius:8px;text-align:left;background:transparent;color:#f2f2f5"><span style="width:14px;color:#FF1A3C">{{o.check}}</span>{{o.name}}</button></sc-for>
<div style="height:1px;margin:4px 6px;background:rgba(255,255,255,.1)"></div>
<div style="padding:2px 8px;font-size:11px;color:#8e8e96">Tab placement</div>
<div style="display:flex;padding:3px;margin:0 6px;border-radius:999px;background:rgba(118,118,128,.2)"><sc-for list="{{placeOpts}}" as="o" hint-placeholder-count="3"><button onClick="{{o.pick}}" style="flex:1;height:24px;border:0;border-radius:999px;font-size:12px;background:{{o.bg}};color:{{o.fg}}">{{o.name}}</button></sc-for></div>
<div style="height:1px;margin:4px 6px;background:rgba(255,255,255,.1)"></div>
<button role="menuitem" class="hov" style="height:28px;padding:0 8px 0 30px;border:0;border-radius:8px;text-align:left;background:transparent;color:#f2f2f5">Close other tabs</button>
<button role="menuitem" class="hov" style="height:28px;padding:0 8px 0 30px;border:0;border-radius:8px;text-align:left;background:transparent;color:#f2f2f5">Rename tab…</button>
</div>
</sc-if>
</sc-if>

<div style="flex:1;min-height:0;padding:10px 0;position:relative">
<sc-for list="{{lines}}" as="ln" hint-placeholder-count="12">
<div class="mono" style="display:flex;align-items:center;height:23px;font-size:13.5px;white-space:pre;background:{{ln.bg}}">
<span style="width:34px;flex-shrink:0;text-align:right;color:#4a4a52;font-size:12px">{{ln.n}}</span>
<span style="width:30px;flex-shrink:0;display:flex;justify-content:center">
<sc-if value="{{ln.hasRun}}" hint-placeholder-val="{{false}}"><button aria-label="{{ln.runLabel}}" onClick="{{ln.run}}" style="width:20px;height:20px;border:0;border-radius:6px;padding:0;display:flex;align-items:center;justify-content:center;background:{{ln.runBg}}"><svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M2 1.2v7.6L8.6 5z" fill="{{ln.runFill}}"/></svg></button></sc-if>
</span>
<span style="padding-left:4px"><sc-for list="{{ln.segs}}" as="s" hint-placeholder-count="4"><span style="color:{{s.c}}">{{s.t}}</span></sc-for></span>
<sc-if value="{{ln.tip}}" hint-placeholder-val="{{false}}"><span style="margin-left:14px;height:20px;padding:0 8px;border-radius:6px;display:flex;align-items:center;font-family:Inter,sans-serif;font-size:11px;color:#d8d8de;background:rgba(48,48,54,.95);box-shadow:inset 0 0 0 .5px rgba(255,255,255,.12)">Run statement  ⌘↵   ·   ⌥-click: run in a new result tab</span></sc-if>
</div>
</sc-for>
</div>

<div style="height:188px;flex-shrink:0;border-top:1px solid rgba(255,255,255,.07);display:flex;flex-direction:column">
<div style="height:36px;display:flex;align-items:center;gap:10px;padding:0 14px;font-size:12px"><span style="color:{{resColor}};font-weight:600">{{resTitle}}</span><span style="color:#8e8e96">{{resSub}}</span></div>
<div class="mono" style="flex:1;overflow:hidden;font-size:12px">
<div style="display:grid;grid-template-columns:48px repeat(3,minmax(0,1fr));height:26px;align-items:center;color:#a6a6ae;border-bottom:1px solid rgba(255,255,255,.08)"><span style="text-align:right;padding-right:10px;color:#4a4a52">#</span><sc-for list="{{resCols}}" as="c" hint-placeholder-count="3"><span style="padding:0 10px;font-family:Inter,sans-serif;font-weight:600">{{c}}</span></sc-for></div>
<sc-for list="{{resRows}}" as="r" hint-placeholder-count="4"><div style="display:grid;grid-template-columns:48px repeat(3,minmax(0,1fr));height:26px;align-items:center;border-bottom:1px solid rgba(255,255,255,.04)"><span style="text-align:right;padding-right:10px;color:#4a4a52">{{r.n}}</span><sc-for list="{{r.cells}}" as="v" hint-placeholder-count="3"><span style="padding:0 10px;color:#e8e8ec">{{v}}</span></sc-for></div></sc-for>
</div>
</div>
</div>
</div>
</section>
<sc-if value="{{toast}}" hint-placeholder-val="{{false}}">
<div role="status" style="position:absolute;right:28px;bottom:28px;z-index:30;display:flex;align-items:center;gap:10px;height:40px;padding:0 16px;border-radius:999px;background:rgba(48,48,54,.94);box-shadow:inset 0 1px 0 rgba(255,255,255,.12),0 14px 40px rgba(0,0,0,.5);font-size:12.5px"><span style="width:8px;height:8px;border-radius:50%;background:#30d158"></span>Reconnected to <b>Prod PG</b><span style="color:#8e8e96">182 ms · 2 consoles kept their sessions</span></div>
</sc-if>
'''

JS = '''class Component extends DCLogic {
  constructor(p) { super(p); this.state = { scene: 'vertical', group: 'source', railMenu: null, cur: 1, ran: 0, sort: 'manual', place: 'left', active: 2, tabMenu: false, reconnected: false, q: '', allOpen: false, collapsed: { 'Payments': true, 'Local sandbox': true, 'Ungrouped': true, 'Tables': false } }; }
''' + JS_HELPERS + '''
  connMeta() { return this.state && this.state.reconnected ? '● reconnected' : '● connected'; }
  renderVals() {
    const st = this.state;
    const TH = ''' + DT_THEME + ''';
    const sceneList = [['vertical', 'Vertical tabs · 31 open'], ['names', 'Top tabs · 31 open'], ['run', 'Run buttons'], ['reconnect', 'Reconnect']];
    const scenes = sceneList.map(s => ({ label: s[1], bg: st.scene === s[0] ? 'rgba(255,255,255,.16)' : 'transparent', fg: st.scene === s[0] ? '#fff' : '#a6a6ae', w: st.scene === s[0] ? 600 : 500, go: () => this.setState({ scene: s[0], tabMenu: false, allOpen: s[0] === 'names', q: '', place: s[0] === 'names' ? 'top' : (s[0] === 'vertical' ? 'left' : st.place), reconnected: false }) }));
    const captions = {
      run: 'Every statement gets a ▶ in the gutter on its first line, like DataGrip. The statement under the caret is softly highlighted and its ▶ turns red. Click any ▶ to run just that statement; ⌥-click opens the result in a new tab.',
      names: 'If you keep tabs on top, only the ones that fit are shown; “+25 more” opens a searchable list of every tab, grouped by data source. The ⋯ menu sorts tabs and switches placement to the left or right rail.',
      vertical: 'Tabs stay on top by default; the placement switch (top · left · right) moves them into a side rail, recommended for many tabs (this one has 31). A scrolling rail beside the editor: pinned tabs on top, then one collapsible group per data source with its color and count. Group by data source, database, kind or your own groups (try Group › My groups); sort manually by dragging, A–Z or by recent use. The filter (⌘P) jumps to any tab.',
      reconnect: 'Right-click a data source: Reconnect drops the connection and opens a fresh one (new Vault credentials, new SSH tunnel) without closing your consoles. Click it in the menu.'
    };
    const SRC = {
      'Prod PG': { col: '#ff7088', soft: 'rgba(255,26,60,.16)', dot: '#FF1A3C', db: 'shop', names: ['orders', 'users', 'payments', 'refunds', 'invoices', 'products', 'carts', 'coupons', 'shipments', 'reviews', 'console · analytics', 'console · reports'] },
      'Stage MySQL': { col: '#ffc56b', soft: 'rgba(255,159,10,.16)', dot: '#ff9f0a', db: 'shop', names: ['users', 'orders', 'addresses', 'sessions', 'audit_log', 'console · migrations'] },
      'Payments': { col: '#ffb27a', soft: 'rgba(196,112,31,.2)', dot: '#c4701f', db: 'billing', names: ['transactions', 'payouts', 'chargebacks', 'ledger'] },
      'Stage Redis': { col: '#7fdcec', soft: 'rgba(64,200,224,.15)', dot: '#40C8E0', db: 'db0', names: ['sessions', 'rate-limits', 'cache:product:*'] },
      'Events': { col: '#d9a6ff', soft: 'rgba(191,90,242,.16)', dot: '#BF5AF2', db: 'kafka', names: ['checkout-events', 'payment-events', 'order-status', 'dlq.checkout'] },
      'Local sandbox': { col: '#8fd9a8', soft: 'rgba(48,209,88,.14)', dot: '#30d158', db: 'main', names: ['scratch', 'imports'] }
    };
    const T = []; let id = 1;
    Object.keys(SRC).forEach(src => { const m = SRC[src]; m.names.forEach((n, i) => { const isConsole = n.indexOf('console') === 0 || m.db === 'kafka' || m.db === 'db0'; T.push({ id: id, name: isConsole ? n : n + ' · ' + m.db, src: src, col: m.col, soft: m.soft, dot: m.dot, full: (isConsole ? n : m.db + '.' + n) + ' — ' + src, rec: (id * 7) % 31, pinned: id === 1 || id === 11, dirty: id % 5 === 0 }); id++; }); });
    const q = (st.q || '').toLowerCase();
    let sorted = T.filter(t => !q || (t.name + ' ' + t.src).toLowerCase().indexOf(q) >= 0);
    if (st.sort === 'name') sorted = sorted.slice().sort((a, b) => a.name.localeCompare(b.name));
    if (st.sort === 'recent') sorted = sorted.slice().sort((a, b) => a.rec - b.rec);
    const mk = (t) => Object.assign({}, t, { handle: st.sort === 'manual' && st.active === t.id ? '1' : '0', pick: () => this.setState({ active: t.id, allOpen: false }), bg: st.active === t.id ? 'rgba(255,255,255,.13)' : 'transparent', fg: st.active === t.id ? '#fff' : '#c8c8ce', dirty: t.dirty ? '●' : '', dirtyC: '#ffc56b' });
    const vis = 4;
    const htabs = sorted.slice(0, vis).map(mk);
    const collapsed = st.collapsed || {};
    const kindOf = (t) => t.name.indexOf('console') === 0 ? 'Consoles' : (t.src === 'Events' ? 'Kafka topics' : (t.src === 'Stage Redis' ? 'Redis keys' : 'Tables'));
    const CUSTOM = { 'Refund bug #482': { col: '#FF1A3C', ids: [4, 13, 21, 26] }, 'Daily checks': { col: '#30d158', ids: [11, 12, 5, 27] } };
    const customOf = (t) => { for (const k in CUSTOM) if (CUSTOM[k].ids.indexOf(t.id) >= 0) return k; return 'Ungrouped'; };
    const keyFns = { source: (t) => t.src, database: (t) => t.src + ' / ' + SRC[t.src].db, kind: kindOf, custom: customOf, none: () => '' };
    const groupColor = (k) => st.group === 'custom' ? (CUSTOM[k] ? CUSTOM[k].col : '#6e6e76') : (st.group === 'kind' ? '#8e8e96' : SRC[k.split(' / ')[0]] ? SRC[k.split(' / ')[0]].dot : '#8e8e96');
    const keyOf = keyFns[st.group];
    const groupsOrder = [];
    const rest = sorted.filter(t => !t.pinned || q);
    rest.forEach(t => { const k = keyOf(t); if (groupsOrder.indexOf(k) < 0) groupsOrder.push(k); });
    if (st.group === 'custom') groupsOrder.sort((x, y) => (x === 'Ungrouped') - (y === 'Ungrouped'));
    const flat = st.group === 'none';
    const vgroups = groupsOrder.map(k => { const all = rest.filter(t => keyOf(t) === k); const open = flat || !collapsed[k] || !!q; return { show: !flat, src: k, col: groupColor(k), count: String(all.length), chev: open ? '▾' : '▸', pad: flat ? '10px' : '22px', dotOp: st.group === 'source' || st.group === 'database' ? '0' : '1', toggle: () => this.setState({ collapsed: Object.assign({}, collapsed, { [k]: open }) }), items: open ? all.map(mk) : [] }; });
    const pinned = q ? [] : T.filter(t => t.pinned).map(mk);
    const vertical = st.place === 'left' || st.place === 'right';
    const sortNames = { manual: 'Manual', name: 'A–Z', recent: 'Recent' };
    const groupNames = { source: 'Data source', database: 'Database', kind: 'Kind', custom: 'My groups', none: 'None' };
    const nextSort = { manual: 'name', name: 'recent', recent: 'manual' };
    const src = ['-- Paid orders this week', 'SELECT o.id, o.total, o.created_at', 'FROM shop.public.orders o', "WHERE o.status = 'paid'", "  AND o.created_at > now() - INTERVAL '7 days';", '', 'SELECT COUNT(*) FROM shop.public.users;', '', 'UPDATE shop.public.orders', "   SET status = 'refunded'", ' WHERE id = 48213;'];
    const stmts = [{ start: 1, from: 0, to: 4 }, { start: 6, from: 6, to: 6 }, { start: 8, from: 8, to: 10 }];
    const lines = src.map((l, i) => {
      const si = stmts.findIndex(s => i >= s.from && i <= s.to);
      const startOf = stmts.findIndex(s => s.start === i);
      const isCur = si === st.cur - 1;
      return { n: i + 1, segs: this.dtHl(l, TH), bg: isCur ? 'rgba(255,255,255,.045)' : 'transparent', hasRun: startOf >= 0, runLabel: 'Run statement ' + (startOf + 1), runBg: startOf === st.cur - 1 ? 'rgba(255,26,60,.2)' : 'transparent', runFill: startOf === st.cur - 1 ? '#FF1A3C' : '#6e6e76', run: () => this.setState({ cur: startOf + 1, ran: startOf + 1 }), tip: st.scene === 'run' && startOf >= 0 && startOf === st.cur - 1 };
    });
    let resTitle = 'No result yet', resSub = 'Click a ▶ in the gutter', resColor = '#a6a6ae', resCols = ['id', 'total', 'created_at'], resRows = [];
    if (st.ran === 1 || st.ran === 0) { resTitle = st.ran ? 'Statement 1' : 'orders · shop'; resSub = '48 rows · 23 ms'; resColor = '#f2f2f5'; resRows = [['48213', '129.90', '2026-11-25 18:42'], ['48207', '64.00', '2026-11-25 17:10'], ['48199', '310.45', '2026-11-25 15:03'], ['48190', '22.50', '2026-11-25 11:37']]; }
    if (st.ran === 2) { resTitle = 'Statement 2'; resSub = '1 row · 9 ms'; resColor = '#f2f2f5'; resCols = ['count', '', '']; resRows = [['12431', '', '']]; }
    if (st.ran === 3) { resTitle = 'Statement 3'; resSub = '1 row updated · 14 ms · auto-commit'; resColor = '#6ee08f'; resCols = ['', '', '']; resRows = []; }
    const menuItems = [
      ['item', '○', 'Disconnect', '', '#a6a6ae'], ['item', '↻', 'Reconnect', '⌥⌘R', '#FF1A3C'], ['item', '⟳', 'Refresh schema', '⌘R', '#a6a6ae'], ['sep'],
      ['item', '+', 'New console', '⌘T', '#a6a6ae'], ['item', '◎', 'Choose databases…', '', '#a6a6ae'], ['sep'],
      ['item', '✎', 'Edit data source…', '⌘I', '#a6a6ae'], ['item', '◐', 'Color & icon…', '', '#a6a6ae'], ['item', '⎘', 'Duplicate', '', '#a6a6ae'], ['sep'], ['item', '⌫', 'Remove', '', '#ff8f87']
    ].map(m => m[0] === 'sep' ? { sep: true, item: false } : { sep: false, item: true, glyph: m[1], label: m[2], key: m[3], ic: m[4], fg: m[2] === 'Remove' ? '#ff8f87' : '#f2f2f5', bg: m[2] === 'Reconnect' ? 'rgba(255,26,60,.18)' : 'transparent', act: m[2] === 'Reconnect' ? () => this.setState({ reconnected: true }) : () => {} });
    const first = htabs[0];
    return {
      scenes, caption: captions[st.scene], tree: this.dtTree(st.scene === 'reconnect' ? 'Prod PG' : null),
      menuOpen: st.scene === 'reconnect' && !st.reconnected, menuItems, toast: st.scene === 'reconnect' && st.reconnected,
      vertical, horizontal: !vertical, rowDir: st.place === 'right' ? 'row-reverse' : 'row', railEdge: st.place === 'right' ? 'inset 1px 0 0 rgba(255,255,255,.06)' : 'inset -1px 0 0 rgba(255,255,255,.06)',
      vgroups, htabs, pinned, hasPinned: pinned.length > 0, noMatch: sorted.length === 0, tabCount: String(T.length), hiddenCount: String(Math.max(0, sorted.length - vis)), filter: (e) => this.setState({ q: e.target.value || '' }), allOpen: st.allOpen && !vertical, toggleAll: () => this.setState({ allOpen: !st.allOpen, tabMenu: false }), allBtn: st.allOpen ? 'rgba(255,255,255,.2)' : 'rgba(118,118,128,.24)', sortLabel: sortNames[st.sort], groupLabel: groupNames[st.group], isCustom: st.group === 'custom',
      openGroup: () => this.setState({ railMenu: st.railMenu === 'group' ? null : 'group' }), openSort: () => this.setState({ railMenu: st.railMenu === 'sort' ? null : 'sort' }),
      groupBtn: st.railMenu === 'group' ? 'rgba(255,255,255,.2)' : 'rgba(118,118,128,.24)', sortBtn: st.railMenu === 'sort' ? 'rgba(255,255,255,.2)' : 'rgba(118,118,128,.24)',
      railMenuOpen: !!st.railMenu, railMenuTitle: st.railMenu === 'sort' ? 'Sort tabs' : 'Group tabs by',
      railMenuItems: st.railMenu === 'sort'
        ? [['manual', 'Manual', 'drag ⠿'], ['name', 'Name A–Z', ''], ['recent', 'Recently used', '⌃⇥']].map(o => ({ name: o[1], hint: o[2], check: st.sort === o[0] ? '✓' : '', pick: () => this.setState({ sort: o[0], railMenu: null }) }))
        : [['source', 'Data source', ''], ['database', 'Database', ''], ['kind', 'Kind', 'tables · consoles · topics'], ['custom', 'My groups', 'drag tabs in'], ['none', 'None', 'flat list']].map(o => ({ name: o[1], hint: o[2], check: st.group === o[0] ? '✓' : '', pick: () => this.setState({ group: o[0], railMenu: null }) })),
      railHint: st.sort === 'manual' ? (st.group === 'custom' ? 'Drag ⠿ to reorder or into a group' : 'Drag ⠿ to reorder') : 'Sorted ' + (st.sort === 'name' ? 'A–Z' : 'by recent use'),
      showTip: false, tipTitle: first.full, tipSub: 'Double-click to rename · drag to reorder',
      tabMenuOpen: st.tabMenu && !vertical, toggleTabMenu: () => this.setState({ tabMenu: !st.tabMenu, allOpen: false }), tabMenuBtn: st.tabMenu ? 'rgba(255,255,255,.2)' : 'rgba(118,118,128,.24)',
      sortOpts: [['manual', 'Manual (drag to reorder)'], ['name', 'By name'], ['recent', 'Recently used']].map(o => ({ name: o[1], check: st.sort === o[0] ? '✓' : '', pick: () => this.setState({ sort: o[0] }) })),
      placeOpts: [['top', 'on top', [2.5, 2.5, 9, 2]], ['left', 'on the left', [2.5, 2.5, 3, 7]], ['right', 'on the right', [8.5, 2.5, 3, 7]]].map(o => ({ name: o[1], rx: o[2][0], ry: o[2][1], rw: o[2][2], rh: o[2][3], bg: st.place === o[0] ? 'rgba(255,255,255,.18)' : 'transparent', fg: st.place === o[0] ? '#fff' : '#8e8e96', pick: () => this.setState({ place: o[0], tabMenu: false, allOpen: false, railMenu: null }) })),
      lines, resTitle, resSub, resColor, resCols, resRows: resRows.map((r, i) => ({ n: i + 1, cells: r }))
    };
  }
}'''
out = HEAD.format(title='DataTrip — run buttons, tab names, vertical tabs, reconnect', css=SCROLL_CSS) + SIDEBAR.replace('{sidebar_extra}', MENU) + MAIN + TAIL.format(props='{"$preview":{"width":1440,"height":900}}', js=JS)
open('/home/claude/canvas/project/ConsoleUX.dc.html', 'w').write(out)
print(len(out))
