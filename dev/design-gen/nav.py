from common import *
SB = SIDEBAR
# replace sidebar filter row "+" with "+" new connection only, and add footer
SB = SB.replace('''<button aria-label="New data source" style="width:28px;height:28px;border:0;border-radius:999px;background:rgba(118,118,128,.24);color:#f2f2f5;font-size:15px">+</button>''','''<button aria-label="New connection" title="New connection" class="pill" style="width:28px;height:28px;border:0;border-radius:999px;background:rgba(118,118,128,.24);color:#f2f2f5;font-size:15px">+</button>''')
FOOT = '''<div style="height:48px;flex-shrink:0;display:flex;align-items:center;gap:4px;padding:0 10px;border-top:1px solid rgba(255,255,255,.07)">
<sc-for list="{{foot}}" as="f" hint-placeholder-count="5"><button class="hov" aria-label="{{f.name}}" title="{{f.name}} {{f.key}}" onClick="{{f.go}}" style="width:34px;height:34px;border:0;border-radius:10px;display:flex;align-items:center;justify-content:center;background:{{f.bg}};color:{{f.fg}}"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="{{f.d}}"/></svg></button></sc-for>
<div style="flex:1"></div>
<button class="hov" onClick="{{openPalette}}" style="height:30px;padding:0 10px;border:0;border-radius:999px;background:rgba(118,118,128,.2);color:#a6a6ae;font-size:11.5px">⌘K</button>
</div>'''
SB = SB.replace('{sidebar_extra}\n</div>\n</aside>', '{sidebar_extra}\n</div>\n' + FOOT + '\n</aside>')
TIP = '''<sc-if value="{{footTip}}" hint-placeholder-val="{{false}}"><div style="position:absolute;left:8px;bottom:6px;z-index:9;padding:7px 10px;border-radius:9px;background:rgba(48,48,54,.96);box-shadow:0 10px 30px rgba(0,0,0,.5),inset 0 0 0 .5px rgba(255,255,255,.1);font-size:11.5px;line-height:17px;max-width:250px">{{footTipText}}</div></sc-if>'''
SB = SB.replace('{sidebar_extra}', TIP)

MAIN = '''<section style="flex:1;min-width:0;position:relative;z-index:1;display:flex;flex-direction:column;border-radius:20px;background:linear-gradient(160deg,rgba(28,26,34,.58),rgba(20,20,26,.66));backdrop-filter:blur(28px) saturate(175%);overflow:hidden;box-shadow:inset 0 1px 0 rgba(255,255,255,.06),inset 0 0 0 .5px rgba(255,255,255,.06)">
<div style="padding:20px 24px 0;display:flex;align-items:center;gap:10px">
<span style="font-size:15px;font-weight:600">Where things live</span><div style="flex:1"></div>
<div style="display:flex;padding:3px;border-radius:999px;background:rgba(118,118,128,.2)">
<sc-for list="{{scenes}}" as="s" hint-placeholder-count="3"><button class="pill" onClick="{{s.go}}" style="height:28px;padding:0 12px;border:0;border-radius:999px;font-size:12px;background:{{s.bg}};color:{{s.fg}};font-weight:{{s.w}}">{{s.label}}</button></sc-for>
</div>
</div>
<p style="margin:8px 24px 0;color:#a6a6ae;max-width:900px;line-height:20px;min-height:40px">{{caption}}</p>

<div style="flex:1;min-height:0;margin:12px 16px 16px;position:relative;border-radius:16px;background:rgba(0,0,0,.2);box-shadow:inset 0 0 0 1px rgba(255,255,255,.05);overflow:hidden">

<sc-if value="{{isMenu}}" hint-placeholder-val="{{false}}">
<div style="height:30px;display:flex;align-items:center;gap:2px;padding:0 10px;background:rgba(40,40,46,.92);border-bottom:1px solid rgba(255,255,255,.07);font-size:12.5px">
<span style="font-weight:700;padding:0 8px"></span>
<sc-for list="{{menus}}" as="m" hint-placeholder-count="7"><button onClick="{{m.go}}" style="height:22px;padding:0 9px;border:0;border-radius:6px;background:{{m.bg}};color:#f2f2f5;font-weight:{{m.w}}">{{m.name}}</button></sc-for>
</div>
<div role="menu" aria-label="{{menuTitle}}" style="position:absolute;left:{{menuLeft}};top:32px;width:280px;padding:6px;border-radius:10px;background:rgba(48,48,54,.97);box-shadow:inset 0 1px 0 rgba(255,255,255,.12),0 18px 50px rgba(0,0,0,.55);font-size:12.5px">
<sc-for list="{{menuItems}}" as="i" hint-placeholder-count="8">
<sc-if value="{{i.sep}}" hint-placeholder-val="{{false}}"><div style="height:1px;margin:5px 8px;background:rgba(255,255,255,.1)"></div></sc-if>
<sc-if value="{{i.item}}" hint-placeholder-val="{{true}}"><div class="hov" style="display:flex;align-items:center;height:26px;padding:0 10px;border-radius:6px;color:{{i.fg}}"><span style="width:16px;color:#FF1A3C">{{i.check}}</span><span style="flex:1">{{i.label}}</span><span style="color:#8e8e96">{{i.key}}</span></div></sc-if>
</sc-for>
</div>
<div style="position:absolute;right:20px;bottom:18px;width:340px;padding:12px 14px;border-radius:12px;background:rgba(255,255,255,.05);font-size:12px;line-height:18px;color:#c8c8ce">On macOS this is the real menu bar at the top of the screen. On Windows and Linux the same menus open from the ☰ button at the left of the tab bar.</div>
</sc-if>

<sc-if value="{{notMenu}}" hint-placeholder-val="{{true}}">
<div style="height:46px;display:flex;align-items:center;gap:6px;padding:0 10px;border-bottom:1px solid rgba(255,255,255,.06)">
<span style="height:30px;padding:0 12px;border-radius:999px;background:rgba(255,255,255,.13);display:flex;align-items:center;gap:7px;font-size:12.5px">orders · shop<span style="height:17px;padding:0 6px;border-radius:999px;display:flex;align-items:center;font-size:10px;font-weight:600;color:#ff7088;background:rgba(255,26,60,.16)">Prod PG</span></span>
<span style="height:30px;padding:0 12px;border-radius:999px;display:flex;align-items:center;gap:7px;font-size:12.5px;color:#a6a6ae">users · shop<span style="height:17px;padding:0 6px;border-radius:999px;display:flex;align-items:center;font-size:10px;font-weight:600;color:#ffc56b;background:rgba(255,159,10,.16)">Stage MySQL</span></span>
</div>
<div class="mono" style="padding:14px 22px;font-size:13px;line-height:23px;color:#6e6e76;white-space:pre">SELECT o.id, o.total, o.created_at
FROM shop.public.orders o
WHERE o.status = 'paid'
ORDER BY o.created_at DESC;</div>
</sc-if>

<sc-if value="{{isPalette}}" hint-placeholder-val="{{false}}">
<div style="position:absolute;inset:0;background:rgba(6,6,10,.35);display:flex;justify-content:center;padding-top:40px">
<div role="dialog" aria-label="Command palette" style="width:560px;height:max-content;border-radius:16px;background:rgba(40,40,46,.96);box-shadow:inset 0 1px 0 rgba(255,255,255,.12),0 30px 80px rgba(0,0,0,.6);overflow:hidden">
<label style="display:flex;align-items:center;gap:10px;height:48px;padding:0 16px;border-bottom:1px solid rgba(255,255,255,.08)"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#9a9aa2" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg><input aria-label="Search commands" placeholder="Type a command, table or data source…" onInput="{{pq}}" style="flex:1;border:0;background:transparent;outline:0;font:inherit;font-size:14px;color:#f2f2f5"></label>
<div style="padding:6px">
<sc-for list="{{palette}}" as="g" hint-placeholder-count="3">
<div style="padding:6px 10px 2px;font-size:10.5px;font-weight:600;color:#8e8e96;text-transform:uppercase;letter-spacing:.05em">{{g.name}}</div>
<sc-for list="{{g.items}}" as="i" hint-placeholder-count="3"><div style="display:flex;align-items:center;gap:10px;height:32px;padding:0 10px;border-radius:8px;background:{{i.bg}};font-size:13px"><span style="width:18px;text-align:center;color:#a6a6ae">{{i.ic}}</span><span style="flex:1">{{i.label}}</span><span style="color:#8e8e96;font-size:11.5px">{{i.key}}</span></div></sc-for>
</sc-for>
</div>
<div style="height:30px;display:flex;align-items:center;gap:14px;padding:0 14px;border-top:1px solid rgba(255,255,255,.07);font-size:11px;color:#8e8e96"><span>↑↓ move</span><span>↵ run</span><span>esc close</span><div style="flex:1"></div><span>Every action, with its shortcut</span></div>
</div>
</div>
</sc-if>
</div>
</section>
'''
JS = '''class Component extends DCLogic {
  constructor(p) { super(p); this.state = { scene: 'sidebar', foot: 'settings', menu: 'view', q: '' }; }
''' + JS_HELPERS + '''
  renderVals() {
    const st = this.state;
    const sceneList = [['sidebar', 'Sidebar toolbar'], ['palette', 'Command palette ⌘K'], ['menu', 'App menu']];
    const scenes = sceneList.map(s => ({ label: s[1], bg: st.scene === s[0] ? 'rgba(255,255,255,.16)' : 'transparent', fg: st.scene === s[0] ? '#fff' : '#a6a6ae', w: st.scene === s[0] ? 600 : 500, go: () => this.setState({ scene: s[0] }) }));
    const captions = {
      sidebar: 'The + next to the filter only adds a connection. Everything that is not a data source moves to a toolbar at the bottom of the sidebar: Settings, Vault profiles, SSH configurations, Query history and Import. Hover an icon for its name and shortcut.',
      palette: '⌘K opens a command palette with every action (and its shortcut), plus your data sources, tables and open tabs. Nothing has to be found in a menu any more.',
      menu: 'A real app menu: DataTrip › Settings… (⌘,) where macOS users expect it, File for connections and consoles, View for tabs, sidebar and density, Console for run/format/transactions. Click the menu titles.'
    };
    const F = [
      ['settings', 'Settings', '⌘,', 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z', 'Settings ⌘, — editor, themes, keymap, results, tabs'],
      ['vault', 'Vault profiles', '', 'M15 7a4 4 0 1 1-3.9 4.9L3 20v-3h3v-3h3l1.1-1.1A4 4 0 0 1 15 7Z M16.5 10.5h.01', 'Vault profiles — tokens, OIDC sign-in, which data sources use them'],
      ['ssh', 'SSH configurations', '', 'M4 5h16v6H4z M4 13h16v6H4z M8 8h.01 M8 16h.01', 'SSH configurations — jump hosts and keys'],
      ['history', 'Query history', '⇧⌘H', 'M3 12a9 9 0 1 0 3-6.7L3 8 M3 3v5h5 M12 7v5l3 2', 'Query history ⇧⌘H — every statement you ran, searchable'],
      ['import', 'Import from DataGrip', '', 'M12 3v12 M7 10l5 5 5-5 M5 21h14', 'Import data sources from DataGrip']
    ];
    const foot = F.map(f => ({ name: f[1], key: f[2], d: f[3], go: () => this.setState({ foot: f[0] }), bg: st.foot === f[0] ? 'rgba(255,255,255,.12)' : 'transparent', fg: st.foot === f[0] ? '#fff' : '#a6a6ae' }));
    const cur = F.find(f => f[0] === st.foot);
    const M = {
      datatrip: [['About DataTrip', ''], ['sep'], ['Settings…', '⌘,'], ['Keyboard shortcuts…', ''], ['sep'], ['Hide DataTrip', '⌘H'], ['Quit DataTrip', '⌘Q']],
      file: [['New connection…', '⇧⌘N'], ['New console', '⌘N'], ['New cross-source console', ''], ['sep'], ['Import from DataGrip…', ''], ['Vault profiles…', ''], ['SSH configurations…', ''], ['sep'], ['Reopen closed tab', '⇧⌘T'], ['Close tab', '⌘W']],
      edit: [['Undo', '⌘Z'], ['Redo', '⇧⌘Z'], ['sep'], ['Cut', '⌘X'], ['Copy', '⌘C'], ['Paste', '⌘V'], ['Select all', '⌘A'], ['sep'], ['Find…', '⌘F']],
      view: [['Tabs on top', '', true], ['Tabs on the left', ''], ['Tabs on the right', ''], ['sep'], ['Show sidebar', '⌘B', true], ['Compact explorer', '', true], ['sep'], ['Query history', '⇧⌘H'], ['Command palette…', '⌘K'], ['sep'], ['Zoom in', '⌘+'], ['Zoom out', '⌘−']],
      console: [['Run statement', '⌘↵'], ['Run all', '⇧⌘↵'], ['Cancel query', '⌘.'], ['sep'], ['Format SQL', '⌥⌘L'], ['Ask AI…', '⌘I'], ['sep'], ['Attach source…', ''], ['Commit', '⌥⌘C'], ['Rollback', '⌥⌘Z'], ['sep'], ['Reconnect data source', '⌥⌘R']],
      window: [['Minimize', '⌘M'], ['Zoom', ''], ['sep'], ['Next tab', '⌃⇥'], ['Previous tab', '⌃⇧⇥'], ['Jump to tab…', '⌘P']],
      help: [['DataTrip help', ''], ['Cross-source queries guide', ''], ['Report a problem…', ''], ['Check for updates…', '']]
    };
    const names = { datatrip: 'DataTrip', file: 'File', edit: 'Edit', view: 'View', console: 'Console', window: 'Window', help: 'Help' };
    const left = { datatrip: '24px', file: '104px', edit: '146px', view: '186px', console: '228px', window: '296px', help: '366px' };
    const menus = Object.keys(M).map(k => ({ name: names[k], go: () => this.setState({ menu: k }), bg: st.menu === k ? 'rgba(255,255,255,.16)' : 'transparent', w: k === 'datatrip' ? 700 : 500 }));
    const menuItems = M[st.menu].map(i => i[0] === 'sep' ? { sep: true, item: false } : { sep: false, item: true, label: i[0], key: i[1], check: i[2] ? '✓' : '', fg: '#f2f2f5' });
    const P = [
      { name: 'Actions', items: [['⚙', 'Settings', '⌘,'], ['▶', 'Run statement', '⌘↵'], ['✦', 'Ask AI to write a query', '⌘I'], ['⇄', 'New cross-source console', ''], ['↻', 'Reconnect Prod PG', '⌥⌘R'], ['⌥', 'Format SQL', '⌥⌘L']] },
      { name: 'Data sources', items: [['●', 'Prod PG', 'PostgreSQL'], ['●', 'Stage MySQL', 'MySQL']] },
      { name: 'Tables', items: [['▦', 'orders — shop.public · Prod PG', ''], ['▦', 'users — shop · Stage MySQL', '']] }
    ];
    const q = (st.q || '').toLowerCase();
    const palette = P.map(g => ({ name: g.name, items: g.items.filter(i => !q || i[1].toLowerCase().indexOf(q) >= 0).map((i, n) => ({ ic: i[0], label: i[1], key: i[2], bg: n === 0 && g.name === 'Actions' ? 'rgba(255,26,60,.16)' : 'transparent' })) })).filter(g => g.items.length);
    return {
      scenes, caption: captions[st.scene], tree: this.dtTree(), foot, footTip: st.scene === 'sidebar', footTipText: cur[4],
      isMenu: st.scene === 'menu', notMenu: st.scene !== 'menu', isPalette: st.scene === 'palette', openPalette: () => this.setState({ scene: 'palette' }),
      menus, menuItems, menuTitle: names[st.menu], menuLeft: left[st.menu], palette, pq: (e) => this.setState({ q: e.target.value || '' })
    };
  }
}'''
out = HEAD.format(title='DataTrip — where settings and tools live', css='') + SB + MAIN + TAIL.format(props='{"$preview":{"width":1440,"height":900}}', js=JS)
open('/home/claude/canvas/project/Navigation.dc.html', 'w').write(out)
print(len(out))
