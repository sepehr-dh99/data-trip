from common import *
MAIN = '''<section style="flex:1;min-width:0;position:relative;z-index:1;display:flex;flex-direction:column;border-radius:20px;background:linear-gradient(160deg,rgba(28,26,34,.58),rgba(20,20,26,.66));overflow:hidden;box-shadow:inset 0 1px 0 rgba(255,255,255,.06),inset 0 0 0 .5px rgba(255,255,255,.06)">
<div style="height:44px;display:flex;align-items:center;gap:6px;padding:0 12px">
<span style="height:28px;padding:0 12px;border-radius:999px;background:rgba(255,255,255,.12);display:flex;align-items:center;font-size:12px">orders · shop <span style="margin-left:6px;font-size:10px;color:#ff7088">Prod PG</span></span>
<span style="height:28px;padding:0 12px;border-radius:999px;display:flex;align-items:center;font-size:12px;color:#9a9aa2">users · shop <span style="margin-left:6px;font-size:10px;color:#ffb340">Stage MySQL</span></span>
</div>
<div class="mono" style="padding:14px 22px;font-size:13px;line-height:23px;color:#6e6e76;white-space:pre">SELECT o.id, o.total, o.created_at
FROM shop.public.orders o
WHERE o.status = 'paid'
ORDER BY o.created_at DESC;</div>
</section>

<div style="position:absolute;inset:0;z-index:5;background:rgba(6,6,10,.5);display:flex;align-items:center;justify-content:center">
<div role="dialog" aria-label="Settings" style="width:1060px;height:760px;display:flex;border-radius:24px;overflow:hidden;background:rgba(34,33,40,.9);backdrop-filter:blur(30px) saturate(150%);box-shadow:inset 0 1px 0 rgba(255,255,255,.1),inset 0 0 0 .5px rgba(255,255,255,.08),0 30px 90px rgba(0,0,0,.6)">

<nav style="width:228px;flex-shrink:0;padding:18px 12px;display:flex;flex-direction:column;gap:3px;background:rgba(0,0,0,.16);border-right:1px solid rgba(255,255,255,.06)">
<div style="padding:0 10px 12px;font-size:17px;font-weight:700">Settings</div>
<label style="display:flex;align-items:center;gap:6px;height:30px;margin:0 2px 10px;padding:0 10px;border-radius:999px;background:rgba(118,118,128,.24);color:#9a9aa2"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg><input aria-label="Search settings" placeholder="Search settings" style="border:0;background:transparent;outline:0;font:inherit;font-size:12px;width:100%;color:#f2f2f5"></label>
<sc-for list="{{cats}}" as="c" hint-placeholder-count="6">
<button class="hov" onClick="{{c.go}}" style="display:flex;align-items:center;gap:10px;height:36px;padding:0 10px;border:0;border-radius:10px;text-align:left;font-size:13px;background:{{c.bg}};color:{{c.fg}};font-weight:{{c.w}}"><span style="width:22px;height:22px;border-radius:7px;display:flex;align-items:center;justify-content:center;font-size:11px;font-weight:700;color:#fff;background:{{c.ibg}}">{{c.ic}}</span>{{c.label}}</button>
</sc-for>
<div style="flex:1"></div>
<div style="padding:0 10px;font-size:11px;color:#8e8e96;line-height:16px">Changes apply instantly and are saved to settings.json.</div>
</nav>

<div style="flex:1;min-width:0;display:flex;flex-direction:column">
<div style="height:60px;flex-shrink:0;display:flex;align-items:center;padding:0 28px;gap:12px;border-bottom:1px solid rgba(255,255,255,.06)">
<span style="font-size:16px;font-weight:600">{{catTitle}}</span><span style="color:#8e8e96;font-size:12px">{{catSub}}</span>
<div style="flex:1"></div>
<button class="pill" style="height:28px;padding:0 12px;border:0;border-radius:999px;background:rgba(118,118,128,.24);color:#d8d8de;font-size:12px">Reset section</button>
<button aria-label="Close settings" class="pill" style="width:28px;height:28px;border:0;border-radius:999px;background:rgba(118,118,128,.24);color:#d8d8de">✕</button>
</div>
<div style="flex:1;min-height:0;overflow:hidden;padding:20px 28px;display:flex;flex-direction:column;gap:16px">

<sc-if value="{{isEditor}}" hint-placeholder-val="{{true}}">
<div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px">
<div style="display:flex;flex-direction:column;gap:8px"><span style="font-size:12px;color:#a6a6ae">Font</span>
<div style="display:flex;flex-wrap:wrap;gap:6px"><sc-for list="{{fonts}}" as="f" hint-placeholder-count="5"><button class="pill" onClick="{{f.pick}}" style="height:28px;padding:0 12px;border:0;border-radius:999px;font-size:12px;background:{{f.bg}};color:{{f.fg}};box-shadow:{{f.ring}};font-family:{{f.css}}">{{f.name}}</button></sc-for></div></div>
<div style="display:flex;gap:22px">
<div style="display:flex;flex-direction:column;gap:8px"><span style="font-size:12px;color:#a6a6ae">Size</span>
<div style="display:flex;align-items:center;height:30px;border-radius:999px;background:rgba(118,118,128,.24)"><button aria-label="Smaller" onClick="{{smaller}}" style="width:32px;height:30px;border:0;background:transparent;color:#f2f2f5;font-size:15px">−</button><span style="width:44px;text-align:center;font-weight:600">{{size}} px</span><button aria-label="Larger" onClick="{{larger}}" style="width:32px;height:30px;border:0;background:transparent;color:#f2f2f5;font-size:15px">+</button></div></div>
<div style="display:flex;flex-direction:column;gap:8px"><span style="font-size:12px;color:#a6a6ae">Line height</span>
<div style="display:flex;padding:3px;border-radius:999px;background:rgba(118,118,128,.2)"><sc-for list="{{lhs}}" as="l" hint-placeholder-count="3"><button onClick="{{l.pick}}" style="height:24px;padding:0 11px;border:0;border-radius:999px;font-size:12px;background:{{l.bg}};color:{{l.fg}}">{{l.name}}</button></sc-for></div></div>
<div style="display:flex;flex-direction:column;gap:8px"><span style="font-size:12px;color:#a6a6ae">Ligatures</span>
<button aria-label="Ligatures" onClick="{{toggleLig}}" style="width:44px;height:26px;border:0;border-radius:999px;padding:3px;display:flex;justify-content:{{ligJustify}};background:{{ligBg}}"><span style="width:20px;height:20px;border-radius:50%;background:#fff"></span></button></div>
</div>
</div>

<div style="flex:1;min-height:0;display:grid;grid-template-columns:380px minmax(0,1fr);gap:18px">
<div class="scroll" style="display:flex;flex-direction:column;gap:8px;min-height:0;overflow-y:auto;padding-right:4px">
<span style="font-size:12px;color:#a6a6ae">Text colors <span style="color:#6e6e76">· {{themeCount}} presets · background stays the app’s glass</span></span>
<div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:2px">
<sc-for list="{{themes}}" as="t" hint-placeholder-count="6">
<button class="hov" onClick="{{t.pick}}" title="{{t.name}}" style="display:flex;align-items:center;gap:7px;height:28px;padding:0 8px;min-width:0;border:0;border-radius:10px;text-align:left;background:{{t.bg}};box-shadow:{{t.ring}};color:#e8e8ec;font-size:12.5px;font-weight:{{t.w}}"><span style="display:flex;gap:2px;flex-shrink:0"><span style="width:8px;height:12px;border-radius:2px;background:{{t.kw}}"></span><span style="width:8px;height:12px;border-radius:2px;background:{{t.st}}"></span><span style="width:8px;height:12px;border-radius:2px;background:{{t.nu}}"></span><span style="width:8px;height:12px;border-radius:2px;background:{{t.ty}}"></span></span><span style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12px">{{t.name}}</span></button>
</sc-for>
</div>
<div style="display:flex;align-items:center;margin-top:6px"><span style="font-size:12px;color:#a6a6ae">Customize each color</span><div style="flex:1"></div><button onClick="{{resetTokens}}" style="height:22px;padding:0 8px;border:0;border-radius:999px;background:transparent;color:#ff9aab;font-size:11.5px">{{resetLabel}}</button></div>
<div style="display:flex;flex-direction:column;gap:3px">
<sc-for list="{{tokens}}" as="k" hint-placeholder-count="7">
<div style="display:flex;align-items:center;gap:8px;height:26px;flex-shrink:0;padding:0 4px 0 10px;border-radius:9px;background:{{k.bg}}">
<button aria-label="Edit {{k.name}} color" onClick="{{k.open}}" style="width:18px;height:18px;border:0;border-radius:5px;padding:0;background:{{k.c}};box-shadow:inset 0 0 0 1px rgba(255,255,255,.2)"></button>
<span style="width:92px;font-size:12px;color:#d8d8de">{{k.name}}</span>
<sc-if value="{{k.isOpen}}" hint-placeholder-val="{{false}}"><span style="display:flex;gap:4px"><sc-for list="{{k.swatches}}" as="w" hint-placeholder-count="8"><button aria-label="{{w.c}}" onClick="{{w.pick}}" style="width:16px;height:16px;border:0;border-radius:50%;padding:0;background:{{w.c}};box-shadow:{{w.ring}}"></button></sc-for></span></sc-if>
<sc-if value="{{k.closed}}" hint-placeholder-val="{{true}}"><span class="mono" style="font-size:11px;color:#8e8e96">{{k.c}}</span><span style="font-size:10.5px;color:#ff7088">{{k.custom}}</span></sc-if>
</div>
</sc-for>
</div>
</div>
<div style="display:flex;flex-direction:column;gap:8px;min-height:0"><span style="font-size:12px;color:#a6a6ae">Preview</span>
<div style="flex:1;min-height:0;border-radius:14px;padding:10px 0;overflow:hidden;background:rgba(10,10,14,.5);box-shadow:inset 0 0 0 1px rgba(255,255,255,.07)">
<sc-for list="{{pvLines}}" as="ln" hint-placeholder-count="7">
<div style="display:flex;white-space:pre;font-family:{{pvFont}};font-size:{{pvSize}};line-height:{{pvLh}}"><span style="width:40px;flex-shrink:0;text-align:right;padding-right:12px;box-sizing:border-box;color:#4a4a52">{{ln.n}}</span><sc-for list="{{ln.segs}}" as="s" hint-placeholder-count="4"><span style="color:{{s.c}}">{{s.t}}</span></sc-for></div>
</sc-for>
</div></div>
</div>
</sc-if>

<sc-if value="{{isAppearance}}" hint-placeholder-val="{{false}}">
{appearance}
</sc-if>
<sc-if value="{{isResults}}" hint-placeholder-val="{{false}}">
{results}
</sc-if>
<sc-if value="{{isTabs}}" hint-placeholder-val="{{false}}">
{tabs}
</sc-if>
<sc-if value="{{isKeymap}}" hint-placeholder-val="{{false}}">
{keymap}
</sc-if>
<sc-if value="{{isData}}" hint-placeholder-val="{{false}}">
{data}
</sc-if>

</div>
</div>
</div>
</div>
'''

def row(label, sub, control):
    return f'''<div style="display:flex;align-items:center;gap:16px;min-height:52px;padding:8px 16px;border-radius:14px;background:rgba(255,255,255,.04)"><div style="flex:1;min-width:0"><div style="font-size:13px">{label}</div><div style="font-size:11.5px;color:#8e8e96;margin-top:2px">{sub}</div></div>{control}</div>'''

def seg(listname):
    return f'''<div style="display:flex;padding:3px;border-radius:999px;background:rgba(118,118,128,.2)"><sc-for list="{{{{{listname}}}}}" as="o" hint-placeholder-count="3"><button onClick="{{{{o.pick}}}}" style="height:26px;padding:0 12px;border:0;border-radius:999px;font-size:12px;background:{{{{o.bg}}}};color:{{{{o.fg}}}};font-weight:{{{{o.w}}}}">{{{{o.name}}}}</button></sc-for></div>'''

def switch(name):
    return f'''<button aria-label="toggle" onClick="{{{{{name}.toggle}}}}" style="width:44px;height:26px;flex-shrink:0;border:0;border-radius:999px;padding:3px;display:flex;justify-content:{{{{{name}.j}}}};background:{{{{{name}.bg}}}}"><span style="width:20px;height:20px;border-radius:50%;background:#fff"></span></button>'''

def field(val, w=160, mono=False):
    cls = ' class="mono"' if mono else ''
    return f'''<input{cls} aria-label="value" value="{val}" style="width:{w}px;height:30px;padding:0 12px;box-sizing:border-box;border:0;border-radius:999px;background:rgba(118,118,128,.24);color:#f2f2f5;outline:0;font-size:12px">'''

appearance = '<div style="display:flex;flex-direction:column;gap:8px">' + ''.join([
  row('Accent color', 'Buttons, selection, caret and focus rings', '<div style="display:flex;gap:8px"><sc-for list="{{accents}}" as="a" hint-placeholder-count="6"><button aria-label="{{a.name}}" onClick="{{a.pick}}" style="width:24px;height:24px;border:0;border-radius:50%;background:{{a.c}};box-shadow:{{a.ring}}"></button></sc-for></div>'),
  row('Ambient glow', 'Strength of the soft color behind the glass', '<input aria-label="Ambient glow" type="range" min="0" max="100" value="55" style="width:180px;accent-color:#FF1A3C">'),
  row('Interface size', 'Sidebar, tabs and menus', seg('uiSizes')),
  row('Reduce transparency', 'Solid panels instead of glass (faster on older GPUs)', switch('swReduce')),
  row('Tree density', 'Row height in the database explorer', seg('density')),
]) + '</div>'

results = '<div style="display:flex;flex-direction:column;gap:8px">' + ''.join([
  row('Page size', 'Rows fetched per page; use the pager to load the next page', seg('pageSizes')),
  row('Grid borders', 'Hairlines between rows and columns', switch('swBorders')),
  row('Color values by type', 'Numbers, dates, text, booleans, keys and NULL each get their own color', '<div style="display:flex;align-items:center;gap:10px"><span class="mono" style="font-size:11px"><span style="color:#ffc56b">42.5</span> <span style="color:#8fd9a8">2026-11-26</span> <span style="color:#e8e8ec">text</span> <span style="color:#c99bff">true</span> <span style="color:#8fb4ff">#1037</span> <span style="color:#6e6e76">NULL</span></span>' + switch('swTypes') + '</div>'),
  row('Count total rows', 'Runs COUNT(*) in the background so the pager shows “of 12,431”', switch('swCount')),
  row('NULL is shown as', 'Text for NULL cells (dimmed)', field('NULL', 120, True)),
  row('Date & time format', 'Used in cells and exports', field('yyyy-MM-dd HH:mm:ss', 200, True)),
  row('Max column width', 'Longer values are truncated; open a cell to see all', field('320 px', 100)),
]) + '</div>'

tabs = '<div style="display:flex;flex-direction:column;gap:8px">' + ''.join([
  row('Tab placement', 'Where console tabs live', seg('placements')),
  row('Sort tabs', 'Manual keeps the order you drag them into', seg('sorts')),
  row('Group vertical tabs by data source', 'Only when tabs are on the left or right', switch('swGroup')),
]) + '''<div style="display:flex;flex-direction:column;gap:6px;padding:12px 16px;border-radius:14px;background:rgba(255,255,255,.04)"><div style="font-size:13px">Tab names</div><div style="font-size:11.5px;color:#8e8e96;margin-bottom:6px">How new consoles are titled. Rename any tab with a double-click.</div>
<sc-for list="{{namings}}" as="nm" hint-placeholder-count="3"><button onClick="{{nm.pick}}" style="display:flex;align-items:center;gap:12px;height:40px;padding:0 12px;border:0;border-radius:10px;text-align:left;background:{{nm.bg}};color:#f2f2f5"><span style="width:14px;height:14px;border-radius:50%;box-sizing:border-box;border:{{nm.dot}}"></span><span style="width:210px;font-size:12.5px">{{nm.name}}</span><span style="height:24px;padding:0 10px;border-radius:999px;background:rgba(255,255,255,.1);display:flex;align-items:center;gap:6px;font-size:12px">{{nm.ex}}<span style="font-size:10px;color:#ff7088">{{nm.src}}</span></span></button></sc-for></div>
</div>'''

keymap = '''<div style="display:flex;align-items:center;gap:12px"><span style="font-size:12px;color:#a6a6ae">Preset</span>''' + seg('presets') + '''<div style="flex:1"></div><span style="font-size:11.5px;color:#8e8e96">Click a shortcut, then press the new keys</span></div>
<div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px 16px">
<sc-for list="{{keys}}" as="k" hint-placeholder-count="14"><div style="display:flex;align-items:center;height:38px;padding:0 6px 0 14px;border-radius:10px;background:rgba(255,255,255,.04)"><span style="flex:1;font-size:12.5px">{{k.name}}</span><button class="pill mono" style="height:26px;padding:0 10px;border:0;border-radius:8px;background:rgba(118,118,128,.24);color:#f2f2f5;font-size:12px">{{k.key}}</button></div></sc-for>
</div>'''

data = '<div style="display:flex;flex-direction:column;gap:8px">' + ''.join([
  row('Keep query history for', 'Searchable from the History panel', seg('keepFor')),
  row('Restore consoles on launch', 'Reopen tabs with their text and undo history', switch('swRestore')),
  row('Confirm risky statements', 'Ask before UPDATE or DELETE without WHERE, DROP, TRUNCATE', switch('swConfirm')),
  row('Auto-reconnect', 'Reconnect silently when a connection drops or Vault credentials expire', switch('swAuto')),
  row('Query history', '2,318 queries · 4.1 MB', '<button class="pill" style="height:30px;padding:0 14px;border:0;border-radius:999px;background:rgba(255,69,58,.16);color:#ff8f87;font-size:12px">Clear history…</button>'),
]) + '</div>'

MAINF = MAIN.replace('{appearance}', appearance).replace('{results}', results).replace('{tabs}', tabs).replace('{keymap}', keymap).replace('{data}', data)

JS = '''class Component extends DCLogic {
  constructor(p) { super(p); this.state = { cat: 'editor', font: 'jb', size: 13, lh: 'normal', lig: true, theme: 'datatrip', accent: '#FF1A3C', ui: 'm', density: 'compact', page: '500', borders: true, types: true, count: true, ov: {}, edit: null, place: 'top', sort: 'manual', group: true, naming: 'table', preset: 'datatrip', keep: '90', restore: true, confirm: true, auto: true, reduce: false }; }
''' + JS_HELPERS + '''
  hlTyped(src, th) {
    const segs = this.dtHl(src, th);
    for (let i = 0; i < segs.length; i++) { if (/^(COUNT|SUM|now)$/i.test(segs[i].t)) segs[i] = { t: segs[i].t, c: th.type }; }
    return segs;
  }
  renderVals() {
    const st = this.state; const set = (o) => () => this.setState(o);
    const opt = (list, key) => list.map(o => ({ name: o[1], pick: set({ [key]: o[0] }), bg: st[key] === o[0] ? 'rgba(255,255,255,.16)' : 'transparent', fg: st[key] === o[0] ? '#fff' : '#a6a6ae', w: st[key] === o[0] ? 600 : 500 }));
    const sw = (key) => ({ toggle: set({ [key]: !st[key] }), j: st[key] ? 'flex-end' : 'flex-start', bg: st[key] ? '#30d158' : 'rgba(118,118,128,.4)' });
    const catList = [['editor', 'Editor', 'Ed', '#ff3b5c', 'Font, size and color theme for SQL consoles'], ['appearance', 'Appearance', 'Ap', '#5e5ce6', 'Accent, glass and density'], ['results', 'Results grid', 'Rs', '#0a84ff', 'Paging, borders and value display'], ['tabs', 'Console tabs', 'Tb', '#ff9f0a', 'Placement, sorting and names'], ['keymap', 'Keymap', 'Km', '#30b0c7', 'Keyboard shortcuts'], ['data', 'Data & history', 'Dh', '#34c759', 'History, safety and reconnects']];
    const cur = catList.find(c => c[0] === st.cat);
    const cats = catList.map(c => ({ label: c[1], ic: c[2], ibg: c[3], go: set({ cat: c[0] }), bg: st.cat === c[0] ? 'rgba(255,255,255,.12)' : 'transparent', fg: st.cat === c[0] ? '#fff' : '#c8c8ce', w: st.cat === c[0] ? 600 : 500 }));
    const fontList = [['jb', 'JetBrains Mono', "'JetBrains Mono',monospace"], ['sf', 'SF Mono / Menlo', "ui-monospace,Menlo,monospace"], ['fira', 'Fira Code', "'Fira Code',monospace"], ['cas', 'Cascadia Code', "'Cascadia Code',Consolas,monospace"], ['sys', 'System monospace', 'monospace']];
    const fonts = fontList.map(f => ({ name: f[1], css: f[2], pick: set({ font: f[0] }), bg: st.font === f[0] ? 'rgba(255,26,60,.2)' : 'rgba(118,118,128,.24)', fg: st.font === f[0] ? '#fff' : '#d8d8de', ring: st.font === f[0] ? 'inset 0 0 0 1px rgba(255,26,60,.8)' : 'none' }));
    const TH = {
      datatrip: { type: '#8fb4ff', name: 'DataTrip Dark', bg: 'rgba(10,10,14,.55)', text: '#ececf0', keyword: '#ff7088', string: '#8fd9a8', number: '#ffc56b', comment: '#6e6e76', punct: '#a6a6ae', gutter: '#4a4a52', tag: 'Default' },
      darcula: { type: '#ffc66d', name: 'Darcula', bg: '#2b2b2b', text: '#a9b7c6', keyword: '#cc7832', string: '#6a8759', number: '#6897bb', comment: '#808080', punct: '#a9b7c6', gutter: '#606366', tag: 'DataGrip-like' },
      onedark: { type: '#61afef', name: 'One Dark', bg: '#282c34', text: '#abb2bf', keyword: '#c678dd', string: '#98c379', number: '#d19a66', comment: '#7f848e', punct: '#abb2bf', gutter: '#4b5263', tag: '' },
      github: { type: '#d2a8ff', name: 'GitHub Dark', bg: '#0d1117', text: '#e6edf3', keyword: '#ff7b72', string: '#a5d6ff', number: '#79c0ff', comment: '#8b949e', punct: '#e6edf3', gutter: '#6e7681', tag: '' },
      solar: { type: '#268bd2', name: 'Solarized Dark', bg: '#002b36', text: '#93a1a1', keyword: '#859900', string: '#2aa198', number: '#d33682', comment: '#657b83', punct: '#93a1a1', gutter: '#586e75', tag: '' },
      monokai: { type: '#66d9ef', name: 'Monokai', bg: '#272822', text: '#f8f8f2', keyword: '#f92672', string: '#e6db74', number: '#ae81ff', comment: '#75715e', punct: '#f8f8f2', gutter: '#75715e', tag: '' },
      vscode: { type: '#dcdcaa', name: 'VS Code Dark+', text: '#d4d4d4', keyword: '#569cd6', string: '#ce9178', number: '#b5cea8', comment: '#6a9955', punct: '#d4d4d4', tag: '' },
      dracula: { type: '#8be9fd', name: 'Dracula', text: '#f8f8f2', keyword: '#ff79c6', string: '#f1fa8c', number: '#bd93f9', comment: '#6272a4', punct: '#f8f8f2', tag: '' },
      nord: { type: '#88c0d0', name: 'Nord', text: '#d8dee9', keyword: '#81a1c1', string: '#a3be8c', number: '#b48ead', comment: '#7b88a1', punct: '#eceff4', tag: '' },
      gruvbox: { type: '#fabd2f', name: 'Gruvbox Dark', text: '#ebdbb2', keyword: '#fb4934', string: '#b8bb26', number: '#d3869b', comment: '#928374', punct: '#ebdbb2', tag: '' },
      tokyo: { type: '#7aa2f7', name: 'Tokyo Night', text: '#c0caf5', keyword: '#bb9af7', string: '#9ece6a', number: '#ff9e64', comment: '#636da6', punct: '#89ddff', tag: '' },
      catppuccin: { type: '#89b4fa', name: 'Catppuccin Mocha', text: '#cdd6f4', keyword: '#cba6f7', string: '#a6e3a1', number: '#fab387', comment: '#7f849c', punct: '#94e2d5', tag: '' },
      nightowl: { type: '#82aaff', name: 'Night Owl', text: '#d6deeb', keyword: '#c792ea', string: '#ecc48d', number: '#f78c6c', comment: '#7a8c8c', punct: '#7fdbca', tag: '' },
      palenight: { type: '#82aaff', name: 'Material Palenight', text: '#a6accd', keyword: '#c792ea', string: '#c3e88d', number: '#f78c6c', comment: '#7a80a8', punct: '#89ddff', tag: '' },
      ayu: { type: '#ffd173', name: 'Ayu Mirage', text: '#cccac2', keyword: '#ffad66', string: '#d5ff80', number: '#dfbfff', comment: '#7a8494', punct: '#f29e74', tag: '' },
      rosepine: { type: '#9ccfd8', name: 'Rosé Pine', text: '#e0def4', keyword: '#3e8fb0', string: '#f6c177', number: '#ebbcba', comment: '#7a7690', punct: '#908caa', tag: '' },
      xcode: { type: '#5dd8ff', name: 'Xcode Dark', text: '#dfdfe0', keyword: '#ff7ab2', string: '#ff8170', number: '#d9c97c', comment: '#7f8c98', punct: '#dfdfe0', tag: '' },
      synthwave: { type: '#fede5d', name: 'SynthWave ’84', text: '#f0eff1', keyword: '#fede5d', string: '#ff8b39', number: '#f97e72', comment: '#848bbd', punct: '#36f9f6', tag: '' },
      cobalt: { type: '#ffc600', name: 'Cobalt2', text: '#ffffff', keyword: '#ff9d00', string: '#a5ff90', number: '#ff628c', comment: '#0088ff', punct: '#e1efff', tag: '' },
      highcontrast: { type: '#4fc1ff', name: 'High Contrast', text: '#ffffff', keyword: '#ff9d3b', string: '#9fff8f', number: '#ffe066', comment: '#9ea7b0', punct: '#ffffff', tag: '' },
    };
    const base = TH[st.theme];
    const ov = st.ov || {};
    const th = Object.assign({}, base, ov);
    const themes = Object.keys(TH).map(k => { const t = TH[k]; return { name: t.name + (t.tag === 'Default' ? ' (default)' : ''), tag: t.tag, ty: t.type, kw: t.keyword, tx: t.text, cm: t.comment, nu: t.number, st: t.string, pick: () => this.setState({ theme: k, ov: {}, edit: null }), bg: st.theme === k ? 'rgba(255,255,255,.1)' : 'transparent', ring: st.theme === k ? 'inset 0 0 0 1px rgba(255,26,60,.8)' : 'none', w: st.theme === k ? 600 : 500 }; });
    const PAL = ['#ff7088', '#ff9f0a', '#ffd60a', '#8fd9a8', '#40c8e0', '#8fb4ff', '#c99bff', '#ececf0', '#a6a6ae', '#6e6e76'];
    const tokens = [['keyword', 'Keywords'], ['text', 'Identifiers'], ['string', 'Strings'], ['number', 'Numbers & dates'], ['comment', 'Comments'], ['punct', 'Operators'], ['type', 'Functions & types']].map(t => ({ name: t[1], c: th[t[0]], custom: ov[t[0]] ? 'custom' : '', isOpen: st.edit === t[0], closed: st.edit !== t[0], bg: st.edit === t[0] ? 'rgba(255,255,255,.07)' : 'transparent', open: () => this.setState({ edit: st.edit === t[0] ? null : t[0] }), swatches: PAL.map(c => ({ c, ring: th[t[0]] === c ? '0 0 0 2px #222128,0 0 0 3.5px #fff' : 'none', pick: () => this.setState({ ov: Object.assign({}, ov, { [t[0]]: c }), edit: null }) })) }));
    const src = ['-- Revenue by country, last 30 days', 'SELECT u.country,', "       COUNT(*)     AS orders,", '       SUM(o.total) AS revenue', 'FROM shop.public.orders o', 'JOIN shop.public.users u ON u.id = o.user_id', "WHERE o.status = 'paid' AND o.created_at > now() - INTERVAL '30 days'", 'GROUP BY u.country', 'ORDER BY revenue DESC', 'LIMIT 20;'];
    const pvLines = src.map((l, i) => ({ n: i + 1, segs: this.hlTyped(l, th) }));
    const lhMap = { tight: 1.45, normal: 1.7, loose: 1.95 };
    return {
      cats, catTitle: cur[1], catSub: cur[4],
      isEditor: st.cat === 'editor', isAppearance: st.cat === 'appearance', isResults: st.cat === 'results', isTabs: st.cat === 'tabs', isKeymap: st.cat === 'keymap', isData: st.cat === 'data',
      fonts, size: st.size, smaller: () => this.setState({ size: Math.max(11, st.size - 1) }), larger: () => this.setState({ size: Math.min(20, st.size + 1) }),
      lhs: opt([['tight', 'Tight'], ['normal', 'Normal'], ['loose', 'Loose']], 'lh'),
      toggleLig: set({ lig: !st.lig }), ligJustify: st.lig ? 'flex-end' : 'flex-start', ligBg: st.lig ? '#30d158' : 'rgba(118,118,128,.4)',
      themeCount: String(themes.length), themes, tokens, resetTokens: () => this.setState({ ov: {}, edit: null }), resetLabel: Object.keys(ov).length ? 'Reset ' + Object.keys(ov).length + ' custom' : '', pvLines, pvFont: fontList.find(f => f[0] === st.font)[2], pvSize: st.size + 'px', pvLh: Math.round(st.size * lhMap[st.lh]) + 'px',
      accents: ['#FF1A3C', '#FF9F0A', '#30D158', '#0A84FF', '#BF5AF2', '#8E8E93'].map(c => ({ name: 'Accent ' + c, c, pick: set({ accent: c }), ring: st.accent === c ? '0 0 0 2px #111114,0 0 0 4px ' + c : 'none' })),
      uiSizes: opt([['s', 'Small'], ['m', 'Medium'], ['l', 'Large']], 'ui'), density: opt([['compact', 'Compact'], ['comfortable', 'Comfortable']], 'density'),
      swReduce: sw('reduce'), swBorders: sw('borders'), swTypes: sw('types'), swCount: sw('count'), swGroup: sw('group'), swRestore: sw('restore'), swConfirm: sw('confirm'), swAuto: sw('auto'),
      pageSizes: opt([['100', '100'], ['500', '500'], ['1000', '1,000'], ['custom', 'Custom…']], 'page'),
      placements: opt([['top', 'Top'], ['left', 'Left'], ['right', 'Right']], 'place'),
      sorts: opt([['manual', 'Manual'], ['name', 'Name'], ['recent', 'Recently used']], 'sort'),
      namings: [['table', 'table · database  [source]', 'orders · shop', 'Prod PG'], ['source', 'source / database', 'Prod PG / shop', ''], ['classic', 'Console N (classic)', 'Console 3', '']].map(n => ({ name: n[1], ex: n[2], src: n[3], pick: set({ naming: n[0] }), bg: st.naming === n[0] ? 'rgba(255,255,255,.08)' : 'transparent', dot: st.naming === n[0] ? '4px solid #FF1A3C' : '1.5px solid #6e6e76' })),
      presets: opt([['datatrip', 'DataTrip'], ['datagrip', 'DataGrip'], ['vscode', 'VS Code']], 'preset'),
      keys: [['Run statement', '⌘ ↵'], ['Run all', '⇧ ⌘ ↵'], ['Cancel query', '⌘ .'], ['New console', '⌘ T'], ['Close tab', '⌘ W'], ['Reopen closed tab', '⇧ ⌘ T'], ['Format SQL', '⌥ ⌘ L'], ['Toggle comment', '⌘ /'], ['Find in console', '⌘ F'], ['Undo / Redo', '⌘ Z  ·  ⇧ ⌘ Z'], ['Reconnect data source', '⌥ ⌘ R'], ['Command palette', '⌘ K'], ['Next / previous tab', '⌃ ⇥  ·  ⌃ ⇧ ⇥'], ['Settings', '⌘ ,']].map(k => ({ name: k[0], key: k[1] })),
      keepFor: opt([['30', '30 days'], ['90', '90 days'], ['365', '1 year'], ['forever', 'Forever']], 'keep'),
      tree: this.dtTree()
    };
  }
}'''

out = HEAD.format(title='DataTrip — Settings window', css='.scroll{scrollbar-width:thin;scrollbar-color:rgba(255,255,255,.16) transparent}') + SIDEBAR.replace('{sidebar_extra}', '') + MAINF + TAIL.format(props='{"$preview":{"width":1440,"height":900}}', js=JS)
open('/home/claude/canvas/project/Settings.dc.html', 'w').write(out)
print(len(out))
