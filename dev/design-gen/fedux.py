from common import *
MENU = '''<sc-if value="{{isExplorer}}" hint-placeholder-val="{{true}}">
<div role="menu" aria-label="2 data sources" style="position:absolute;left:120px;top:178px;z-index:20;width:270px;padding:6px;border-radius:14px;background:rgba(48,48,54,.95);box-shadow:inset 0 1px 0 rgba(255,255,255,.12),0 18px 50px rgba(0,0,0,.55);font-size:12.5px">
<div style="padding:4px 10px 6px;font-size:11px;color:#8e8e96">2 data sources selected</div>
<button role="menuitem" onClick="{{goStart}}" style="width:100%;display:flex;align-items:center;gap:9px;height:32px;padding:0 10px;border:0;border-radius:8px;text-align:left;background:rgba(255,26,60,.2);color:#fff"><span style="width:16px;color:#ff7088">⇄</span><span style="flex:1;font-weight:600">New cross-source console</span></button>
<div style="padding:2px 10px 6px 35px;font-size:11px;color:#a6a6ae;line-height:15px">Query Prod PG and Stage MySQL together in one SQL statement</div>
<div style="height:1px;margin:4px 8px;background:rgba(255,255,255,.1)"></div>
<div class="hov" style="display:flex;align-items:center;gap:9px;height:30px;padding:0 10px;border-radius:8px"><span style="width:16px;color:#a6a6ae">↻</span>Reconnect both</div>
<div class="hov" style="display:flex;align-items:center;gap:9px;height:30px;padding:0 10px;border-radius:8px"><span style="width:16px;color:#a6a6ae">○</span>Disconnect both</div>
<div class="hov" style="display:flex;align-items:center;gap:9px;height:30px;padding:0 10px;border-radius:8px"><span style="width:16px;color:#a6a6ae">◐</span>Color &amp; icon…</div>
</div>
</sc-if>
<sc-if value="{{isDrag}}" hint-placeholder-val="{{false}}">
<div style="position:absolute;left:150px;top:{{ghostTop}};z-index:20;height:26px;padding:0 10px;border-radius:8px;display:flex;align-items:center;gap:7px;background:rgba(255,159,10,.25);box-shadow:0 10px 30px rgba(0,0,0,.5),inset 0 0 0 1px rgba(255,159,10,.6);font-size:12.5px;transform:rotate(-2deg)">▦ users<span style="font-size:10.5px;color:#ffc56b">Stage MySQL</span></div>
</sc-if>'''

MAIN = '''<section style="flex:1;min-width:0;position:relative;z-index:1;display:flex;flex-direction:column;border-radius:20px;background:linear-gradient(160deg,rgba(28,26,34,.58),rgba(20,20,26,.66));backdrop-filter:blur(28px) saturate(175%);overflow:hidden;box-shadow:inset 0 1px 0 rgba(255,255,255,.06),inset 0 0 0 .5px rgba(255,255,255,.06)">
<div style="padding:20px 24px 0;display:flex;align-items:center;gap:10px">
<span style="font-size:15px;font-weight:600">Cross-source queries, made obvious</span><div style="flex:1"></div>
<div style="display:flex;padding:3px;border-radius:999px;background:rgba(118,118,128,.2)">
<sc-for list="{{scenes}}" as="s" hint-placeholder-count="4"><button class="pill" onClick="{{s.go}}" style="height:28px;padding:0 12px;border:0;border-radius:999px;font-size:12px;background:{{s.bg}};color:{{s.fg}};font-weight:{{s.w}}">{{s.label}}</button></sc-for>
</div>
</div>
<p style="margin:8px 24px 0;color:#a6a6ae;max-width:900px;line-height:20px;min-height:40px">{{caption}}</p>
<div style="flex:1;min-height:0;margin:12px 16px 16px;position:relative;display:flex;flex-direction:column;border-radius:16px;background:rgba(0,0,0,.2);box-shadow:{{paneRing}};overflow:hidden">
<div style="height:46px;flex-shrink:0;display:flex;align-items:center;gap:6px;padding:0 10px;border-bottom:1px solid rgba(255,255,255,.06)">
<span style="height:30px;padding:0 12px;border-radius:999px;background:rgba(255,255,255,.13);display:flex;align-items:center;gap:7px;font-size:12.5px">{{tabName}}<span style="height:17px;padding:0 6px;border-radius:999px;display:flex;align-items:center;font-size:10px;font-weight:600;color:{{tabBadgeC}};background:{{tabBadgeBg}}">{{tabBadge}}</span></span>
</div>
<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;padding:8px 12px;border-bottom:1px solid rgba(255,255,255,.06)">
<span style="font-size:11px;font-weight:600;color:#8e8e96;text-transform:uppercase;letter-spacing:.05em;margin-right:4px">Sources</span>
<sc-for list="{{chips}}" as="a" hint-placeholder-count="2"><span style="display:flex;align-items:center;gap:6px;height:26px;padding:0 10px;border-radius:999px;background:{{a.soft}};font-size:12px;box-shadow:{{a.ring}}"><span style="width:7px;height:7px;border-radius:50%;background:{{a.dot}}"></span><b class="mono" style="font-weight:500">{{a.alias}}</b><span style="color:#a6a6ae">{{a.name}}</span></span></sc-for>
<button class="pill" style="height:26px;padding:0 10px;border:0;border-radius:999px;background:rgba(118,118,128,.24);color:#f2f2f5;font-size:12px">+ Attach source</button>
<button class="pill" onClick="{{goStart}}" style="height:26px;padding:0 10px;border:0;border-radius:999px;background:transparent;color:#ff9aab;font-size:12px">How does this work?</button>
</div>
<div style="flex:1;min-height:0;position:relative;padding:10px 0">
<sc-for list="{{lines}}" as="ln" hint-placeholder-count="6">
<div class="mono" style="display:flex;align-items:center;height:23px;font-size:13.5px;white-space:pre;background:{{ln.bg}}"><span style="width:44px;flex-shrink:0;text-align:right;padding-right:14px;box-sizing:border-box;color:#4a4a52;font-size:12px">{{ln.n}}</span><sc-for list="{{ln.segs}}" as="s" hint-placeholder-count="4"><span style="color:{{s.c}};text-decoration:{{s.u}}">{{s.t}}</span></sc-for></div>
</sc-for>

<sc-if value="{{showGuide}}" hint-placeholder-val="{{false}}">
<div style="position:absolute;left:60px;top:{{guideTop}};width:620px;padding:18px 20px;border-radius:16px;background:rgba(40,40,46,.92);box-shadow:inset 0 1px 0 rgba(255,255,255,.1),inset 0 0 0 .5px rgba(255,255,255,.08)">
<div style="font-size:14px;font-weight:600;margin-bottom:10px">Query across data sources</div>
<div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px">
<sc-for list="{{steps}}" as="t" hint-placeholder-count="3"><div style="padding:10px 12px;border-radius:12px;background:rgba(255,255,255,.05)"><div style="width:20px;height:20px;border-radius:50%;background:rgba(255,26,60,.2);color:#ff9aab;font-size:11px;font-weight:700;display:flex;align-items:center;justify-content:center;margin-bottom:6px">{{t.n}}</div><div style="font-size:12.5px;font-weight:600">{{t.title}}</div><div style="font-size:11.5px;color:#a6a6ae;line-height:16px;margin-top:3px">{{t.sub}}</div></div></sc-for>
</div>
<div style="display:flex;align-items:center;gap:10px;margin-top:12px"><button onClick="{{insertExample}}" style="height:32px;padding:0 14px;border:0;border-radius:999px;background:#FF1A3C;color:#fff;font-size:12px;font-weight:600">Insert an example query</button><span style="font-size:11.5px;color:#8e8e96">Uses real tables from your attached sources. Runs as SQLite SQL in DataTrip.</span></div>
</div>
</sc-if>

<sc-if value="{{isComplete}}" hint-placeholder-val="{{false}}">
<div style="position:absolute;left:300px;top:60px;width:330px;padding:5px;border-radius:12px;background:rgba(48,48,54,.97);box-shadow:inset 0 1px 0 rgba(255,255,255,.12),0 18px 50px rgba(0,0,0,.55);font-size:12.5px">
<sc-for list="{{completions}}" as="c" hint-placeholder-count="5"><div style="display:flex;align-items:center;gap:8px;height:26px;padding:0 8px;border-radius:7px;background:{{c.bg}}"><span style="width:16px;color:{{c.ic}};font-size:11px">{{c.glyph}}</span><span class="mono" style="flex:1">{{c.label}}</span><span style="color:#8e8e96;font-size:11px">{{c.meta}}</span></div></sc-for>
</div>
<div style="position:absolute;left:105px;top:142px;width:420px;padding:10px 12px;border-radius:12px;background:rgba(48,48,54,.97);box-shadow:inset 0 0 0 1px rgba(255,159,10,.45),0 18px 50px rgba(0,0,0,.55);font-size:12px;line-height:17px">
<div><b class="mono" style="font-weight:500">payments</b> isn’t attached to this console.</div>
<div style="display:flex;gap:8px;margin-top:8px"><button onClick="{{attachPayments}}" style="height:28px;padding:0 12px;border:0;border-radius:999px;background:#FF1A3C;color:#fff;font-weight:600">Attach Payments (MySQL) as payments</button><button class="pill" style="height:28px;padding:0 12px;border:0;border-radius:999px;background:rgba(118,118,128,.24);color:#f2f2f5">Choose source…</button></div>
</div>
</sc-if>

<sc-if value="{{isDrag}}" hint-placeholder-val="{{false}}">
<div style="position:absolute;inset:8px;border-radius:12px;border:2px dashed rgba(255,159,10,.7);background:rgba(255,159,10,.06);display:flex;align-items:center;justify-content:center"><div style="padding:14px 18px;border-radius:14px;background:rgba(40,40,46,.95);font-size:13px;line-height:20px;text-align:center;max-width:420px">Drop to attach <b>Stage MySQL</b> as <b class="mono" style="font-weight:500">stage_mysql</b><br><span style="color:#a6a6ae">and insert </span><span class="mono" style="color:#ffc56b">stage_mysql.shop.users</span><br><button onClick="{{drop}}" style="margin-top:10px;height:30px;padding:0 14px;border:0;border-radius:999px;background:#FF1A3C;color:#fff;font-size:12px;font-weight:600">Demo: drop it</button></div></div>
</sc-if>
</div>
</div>
</section>
'''
JS = '''class Component extends DCLogic {
  constructor(p) { super(p); this.state = { scene: 'explorer', example: false, payAttached: false, dropped: false }; }
''' + JS_HELPERS + '''
  renderVals() {
    const st = this.state; const TH = ''' + DT_THEME + ''';
    const sceneList = [['explorer', 'Start from explorer'], ['start', 'Guide & example'], ['complete', 'Autocomplete & quick fix'], ['drag', 'Drag a table in']];
    const scenes = sceneList.map(s => ({ label: s[1], bg: st.scene === s[0] ? 'rgba(255,255,255,.16)' : 'transparent', fg: st.scene === s[0] ? '#fff' : '#a6a6ae', w: st.scene === s[0] ? 600 : 500, go: () => this.setState({ scene: s[0], example: false, payAttached: false, dropped: false }) }));
    const captions = {
      explorer: 'Select two or more data sources in the explorer (⌘-click), right-click → New cross-source console. Also in File › New cross-source console and the ⌘K palette. Click the menu item.',
      start: 'A new cross-source console explains itself: three short steps and “Insert an example query”, built from real tables of the attached sources. The card disappears once you type; “How does this work?” brings it back.',
      complete: 'Typing an alias completes its schemas and tables (stage_mysql.shop.…). Using a source that is not attached underlines it and offers a one-click attach.',
      drag: 'Drag any table from the explorer into a console of another data source: the source is attached automatically and alias.schema.table is inserted. Works for any number of sources.'
    };
    const PG = { alias: 'prod_pg', name: 'Prod PG', dot: '#FF1A3C', soft: 'rgba(255,26,60,.14)', ring: 'none' };
    const MY = { alias: 'stage_mysql', name: 'Stage MySQL', dot: '#ff9f0a', soft: 'rgba(255,159,10,.14)', ring: 'none' };
    const PAY = { alias: 'payments', name: 'Payments', dot: '#c4701f', soft: 'rgba(196,112,31,.2)', ring: 'inset 0 0 0 1px rgba(255,159,10,.6)' };
    let chips = [PG, MY];
    if (st.scene === 'complete' && st.payAttached) chips = [PG, MY, PAY];
    if (st.scene === 'drag') chips = st.dropped ? [PG, Object.assign({}, MY, { ring: 'inset 0 0 0 1px rgba(255,159,10,.6)' })] : [PG];
    let src = [];
    if (st.scene === 'start' || st.scene === 'explorer') src = st.example ? ['-- Example: big Prod orders with customer details from Stage', 'SELECT o.id, o.total, u.email, u.country', 'FROM prod_pg.public.orders o', 'JOIN stage_mysql.shop.users u ON u.id = o.user_id', 'WHERE o.total > 250', 'ORDER BY o.total DESC', 'LIMIT 100;'] : [''];
    if (st.scene === 'complete') src = ['SELECT o.id, u.email, t.amount', 'FROM prod_pg.public.orders o', 'JOIN stage_mysql.shop.', 'JOIN payments.billing.transactions t ON t.order_id = o.id'];
    if (st.scene === 'drag') src = st.dropped ? ['SELECT *', 'FROM shop.public.orders o', 'JOIN stage_mysql.shop.users u ON u.id = o.user_id'] : ['SELECT *', 'FROM shop.public.orders o', 'JOIN '];
    const lines = src.map((l, i) => { const segs = this.dtHl(l, TH).map(s => Object.assign(s, { u: 'none' })); if (st.scene === 'complete' && i === 3 && !st.payAttached) segs.forEach(s => { if (s.t === 'payments') s.u = 'underline wavy #ff9f0a'; }); return { n: i + 1, segs, bg: 'transparent' }; });
    const isX = st.scene === 'explorer';
    const tree = this.dtTree().map(r => (isX && (r.label === 'Prod PG' || r.label === 'Stage MySQL')) ? Object.assign({}, r, { style: r.style + 'background:rgba(255,255,255,.12);box-shadow:inset 0 0 0 1px rgba(255,255,255,.14);' }) : r);
    const ghostRow = tree.findIndex(r => r.label === 'Stage MySQL');
    return {
      scenes, caption: captions[st.scene], tree, lines, chips,
      isExplorer: isX, isComplete: st.scene === 'complete', isDrag: st.scene === 'drag' && !st.dropped, ghostTop: (ghostRow * 22 + 20) + 'px',
      paneRing: st.scene === 'drag' && !st.dropped ? 'inset 0 0 0 1px rgba(255,159,10,.4)' : 'inset 0 0 0 1px rgba(255,255,255,.05)',
      showGuide: (st.scene === 'start' || st.scene === 'explorer') && !st.example, guideTop: '40px',
      tabName: st.scene === 'drag' ? 'orders · shop' : 'cross-source', tabBadge: st.scene === 'drag' ? 'Prod PG' : (chips.length + ' sources'), tabBadgeC: st.scene === 'drag' ? '#ff7088' : '#d9a6ff', tabBadgeBg: st.scene === 'drag' ? 'rgba(255,26,60,.16)' : 'rgba(191,90,242,.16)',
      steps: [{ n: '1', title: 'Attach sources', sub: 'Each one gets a short alias, shown above. Add more with + Attach source.' }, { n: '2', title: 'Write alias.schema.table', sub: 'e.g. prod_pg.public.orders JOIN stage_mysql.shop.users.' }, { n: '3', title: 'Run (⌘↵)', sub: 'Filters run on each source; the join runs in DataTrip. Results are read-only.' }],
      insertExample: () => this.setState({ example: true }), goStart: () => this.setState({ scene: 'start', example: false }),
      completions: [['▦', 'users', 'table · 48,120 rows', '#ffc56b'], ['▦', 'addresses', 'table', '#ffc56b'], ['▦', 'sessions', 'table', '#ffc56b'], ['▦', 'audit_log', 'table', '#ffc56b'], ['◫', 'active_users', 'view', '#8fb4ff']].map((c, i) => ({ glyph: c[0], label: c[1], meta: c[2], ic: c[3], bg: i === 0 ? 'rgba(255,26,60,.18)' : 'transparent' })),
      attachPayments: () => this.setState({ payAttached: true }), drop: () => this.setState({ dropped: true })
    };
  }
}'''
out = HEAD.format(title='DataTrip — making cross-source queries easy to find', css='') + SIDEBAR.replace('{sidebar_extra}', MENU) + MAIN + TAIL.format(props='{"$preview":{"width":1440,"height":900}}', js=JS)
open('/home/claude/canvas/project/CrossSourceUX.dc.html', 'w').write(out)
print(len(out))
