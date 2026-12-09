from common import *
MAIN = '''<section style="flex:1;min-width:0;position:relative;z-index:1;display:flex;flex-direction:column;border-radius:20px;background:linear-gradient(160deg,rgba(28,26,34,.58),rgba(20,20,26,.66));backdrop-filter:blur(28px) saturate(175%);overflow:hidden;box-shadow:inset 0 1px 0 rgba(255,255,255,.06),inset 0 0 0 .5px rgba(255,255,255,.06)">
<div style="padding:20px 24px 0;display:flex;align-items:center;gap:10px">
<span style="font-size:15px;font-weight:600">Help inside the app</span><div style="flex:1"></div>
<div style="display:flex;padding:3px;border-radius:999px;background:rgba(118,118,128,.2)">
<sc-for list="{{scenes}}" as="s" hint-placeholder-count="4"><button class="pill" onClick="{{s.go}}" style="height:28px;padding:0 12px;border:0;border-radius:999px;font-size:12px;background:{{s.bg}};color:{{s.fg}};font-weight:{{s.w}}">{{s.label}}</button></sc-for>
</div>
</div>
<p style="margin:8px 24px 0;color:#a6a6ae;max-width:900px;line-height:20px;min-height:40px">{{caption}}</p>
<div style="flex:1;min-height:0;margin:12px 16px 16px;position:relative;border-radius:16px;background:rgba(0,0,0,.2);box-shadow:inset 0 0 0 1px rgba(255,255,255,.05);overflow:hidden">

<sc-if value="{{isCenter}}" hint-placeholder-val="{{true}}">
<div style="position:absolute;inset:0;display:flex">
<nav style="width:250px;flex-shrink:0;padding:14px 10px;display:flex;flex-direction:column;gap:2px;background:rgba(255,255,255,.03);border-right:1px solid rgba(255,255,255,.06)">
<label style="display:flex;align-items:center;gap:6px;height:30px;margin:0 2px 10px;padding:0 10px;border-radius:999px;background:rgba(118,118,128,.24);color:#9a9aa2"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg><input aria-label="Search help" placeholder="Search help" value="{{q}}" onInput="{{search}}" style="border:0;background:transparent;outline:0;font:inherit;font-size:12px;width:100%;color:#f2f2f5"></label>
<sc-for list="{{topics}}" as="t" hint-placeholder-count="10"><button class="hov" onClick="{{t.go}}" style="display:flex;align-items:center;gap:9px;height:30px;padding:0 10px;border:0;border-radius:9px;text-align:left;font-size:12.5px;background:{{t.bg}};color:{{t.fg}};font-weight:{{t.w}}"><span style="width:18px;text-align:center;color:{{t.ic}}">{{t.glyph}}</span>{{t.name}}</button></sc-for>
</nav>
<article style="flex:1;min-width:0;padding:22px 30px;overflow:hidden;display:flex;flex-direction:column;gap:12px;max-width:760px">
<div style="font-size:11.5px;color:#8e8e96">{{crumb}}</div>
<h2 style="margin:0;font-size:22px">{{title}}</h2>
<p style="margin:0;color:#c8c8ce;line-height:21px">{{lead}}</p>
<sc-for list="{{steps}}" as="s" hint-placeholder-count="3"><div style="display:flex;gap:12px"><span style="width:22px;height:22px;flex-shrink:0;border-radius:50%;background:rgba(255,26,60,.2);color:#ff9aab;font-size:11.5px;font-weight:700;display:flex;align-items:center;justify-content:center">{{s.n}}</span><div style="line-height:21px;color:#e8e8ec">{{s.text}}</div></div></sc-for>
<div class="mono" style="padding:12px 14px;border-radius:12px;background:rgba(0,0,0,.3);font-size:12.5px;line-height:21px;white-space:pre;color:#ececf0"><sc-for list="{{code}}" as="ln" hint-placeholder-count="3"><div><sc-for list="{{ln.segs}}" as="s" hint-placeholder-count="3"><span style="color:{{s.c}}">{{s.t}}</span></sc-for></div></sc-for></div>
<div style="display:flex;gap:8px"><button style="height:32px;padding:0 14px;border:0;border-radius:999px;background:#FF1A3C;color:#fff;font-weight:600;font-size:12.5px">{{tryLabel}}</button><button class="pill" style="height:32px;padding:0 14px;border:0;border-radius:999px;background:rgba(118,118,128,.24);color:#f2f2f5;font-size:12.5px">Copy example</button></div>
<div style="margin-top:auto;display:flex;gap:8px;flex-wrap:wrap;font-size:12px;color:#8e8e96">Related: <sc-for list="{{related}}" as="r" hint-placeholder-count="3"><span style="color:#ff9aab">{{r}}</span></sc-for></div>
</article>
</div>
</sc-if>

<sc-if value="{{isTour}}" hint-placeholder-val="{{false}}">
<div style="position:absolute;inset:0;background:rgba(6,6,10,.4)"></div>
<div style="position:absolute;left:{{tourX}};top:{{tourY}};width:330px;padding:16px;border-radius:16px;background:rgba(44,43,50,.97);box-shadow:inset 0 0 0 1px rgba(255,26,60,.5),0 20px 60px rgba(0,0,0,.6);display:flex;flex-direction:column;gap:8px">
<div style="font-size:11px;color:#8e8e96">Step {{tourN}} of 4</div>
<div style="font-weight:600;font-size:14px">{{tourTitle}}</div>
<div style="font-size:12.5px;color:#c8c8ce;line-height:19px">{{tourText}}</div>
<div style="display:flex;gap:8px;margin-top:4px"><button onClick="{{next}}" style="height:30px;padding:0 14px;border:0;border-radius:999px;background:#FF1A3C;color:#fff;font-weight:600;font-size:12px">{{nextLabel}}</button><button class="pill" onClick="{{skip}}" style="height:30px;padding:0 12px;border:0;border-radius:999px;background:rgba(118,118,128,.24);color:#f2f2f5;font-size:12px">Skip tour</button></div>
</div>
</sc-if>

<sc-if value="{{isError}}" hint-placeholder-val="{{false}}">
<div style="position:absolute;inset:0;padding:16px;display:flex;flex-direction:column;gap:12px">
<div style="padding:14px 16px;border-radius:14px;background:rgba(255,69,58,.08);box-shadow:inset 0 0 0 1px rgba(255,69,58,.25);display:flex;flex-direction:column;gap:8px">
<div style="display:flex;align-items:center;gap:10px"><span style="width:22px;height:22px;border-radius:50%;background:rgba(255,69,58,.18);color:#ff8f87;display:flex;align-items:center;justify-content:center;font-weight:700">!</span><span class="mono" style="color:#ff8f87;font-size:12.5px">Could not connect to Kafka: BrokerTransportFailure … kafka-cluster-headless.ops:9092 (host name not found)</span></div>
<div style="display:flex;gap:8px"><button onClick="{{openArticle}}" style="height:28px;padding:0 12px;border:0;border-radius:999px;background:rgba(255,255,255,.14);color:#fff;font-size:12px">? What does this mean</button><button class="pill" style="height:28px;padding:0 12px;border:0;border-radius:999px;background:rgba(118,118,128,.24);color:#f2f2f5;font-size:12px">Copy error</button></div>
</div>
<sc-if value="{{showArticle}}" hint-placeholder-val="{{false}}">
<div style="align-self:flex-end;width:520px;padding:18px 20px;border-radius:16px;background:rgba(40,40,46,.97);box-shadow:inset 0 1px 0 rgba(255,255,255,.12),0 20px 60px rgba(0,0,0,.55);display:flex;flex-direction:column;gap:8px;font-size:12.5px;line-height:19px;color:#d8d8de">
<div style="font-size:11px;color:#8e8e96">Help › Troubleshooting › Kafka</div>
<div style="font-weight:600;font-size:15px;color:#fff">“host name not found” for a Kafka broker</div>
<div>The address is a name that only exists inside a Kubernetes cluster (here <span class="mono">*.ops</span>), so your computer can’t look it up — even on VPN.</div>
<div><b>Fix:</b> ask your infrastructure team for bootstrap servers reachable over VPN (often IP:port like <span class="mono">172.25.1.70:9092</span>), and use those. If topics list but messages don’t load, the brokers advertise internal names: ask for an external listener.</div>
<div style="color:#ff9aab">Open the full article ↗ · Related: Kafka connections, VPN and SSH</div>
</div>
</sc-if>
<div style="display:flex;align-items:center;gap:8px;font-size:12px;color:#8e8e96;margin-top:auto">Also: a small <span style="width:18px;height:18px;border-radius:50%;background:rgba(255,255,255,.12);display:inline-flex;align-items:center;justify-content:center;color:#d8d8de">?</span> next to dialog fields (e.g. “Master name”, “Security protocol”) shows a one-line explanation with a link to the article.</div>
</div>
</sc-if>
</div>
</section>
'''
JS = '''class Component extends DCLogic {
  constructor(p) { super(p); this.state = { scene: 'center', topic: 'cross', q: '', tour: 1, article: false }; }
''' + JS_HELPERS + '''
  renderVals() {
    const st = this.state; const TH = ''' + DT_THEME + ''';
    const sceneList = [['center', 'Help center (F1)'], ['tour', 'Welcome tour'], ['error', 'Help from an error']];
    const scenes = sceneList.map(s => ({ label: s[1], bg: st.scene === s[0] ? 'rgba(255,255,255,.16)' : 'transparent', fg: st.scene === s[0] ? '#fff' : '#a6a6ae', w: st.scene === s[0] ? 600 : 500, go: () => this.setState({ scene: s[0], tour: 1, article: false }) }));
    const captions = {
      center: 'F1 (or ? in the sidebar toolbar, Help menu, ⌘K) opens a searchable help center inside the app — works offline. Short task-based articles with examples you can try or copy. Click topics or search.',
      tour: 'On first launch (and from Help › Welcome tour), four short steps point at the real controls. Skippable, never shown again once done.',
      error: 'Errors DataTrip knows get a “What does this mean?” button that opens the matching troubleshooting article right there. Dialog fields get small ? hints.'
    };
    const T = [
      ['start', '★', '#ffd60a', 'Getting started'], ['connect', '◎', '#40c8e0', 'Connect to a database'], ['console', '›_', '#a6a6ae', 'Consoles & running SQL'], ['results', '▦', '#8fb4ff', 'Results, editing & export'],
      ['files', '▤', '#a6a6ae', 'SQL files'], ['cross', '⇄', '#ff7088', 'Cross-source queries'], ['ai', '✦', '#d9a6ff', 'AI assistant'], ['vault', '⚿', '#ffc56b', 'Vault, SSH & OIDC'],
      ['kafka', 'K', '#bf5af2', 'Kafka & Redis'], ['keys', '⌘', '#a6a6ae', 'Keyboard shortcuts'], ['trouble', '!', '#ff8f87', 'Troubleshooting']
    ];
    const q = (st.q || '').toLowerCase();
    const topics = T.filter(t => !q || t[3].toLowerCase().indexOf(q) >= 0 || (q.length > 2 && t[0] === 'cross' && 'join source database'.indexOf(q) >= 0)).map(t => ({ name: t[3], glyph: t[1], ic: t[2], go: () => this.setState({ topic: t[0] }), bg: st.topic === t[0] ? 'rgba(255,255,255,.12)' : 'transparent', fg: st.topic === t[0] ? '#fff' : '#c8c8ce', w: st.topic === t[0] ? 600 : 500 }));
    const A = {
      cross: { crumb: 'Help › Queries', title: 'Query several data sources at once', lead: 'Join tables that live on different servers — Postgres with MySQL, prod with stage — in one SELECT. DataTrip fetches the rows it needs from each and joins them on your computer.', steps: ['Write the data source name, then the database, then the table: asia32.postgres.orders. The name is the one in the explorer, in lowercase with _ for spaces.', 'Use it in FROM and JOIN like any table, from any SQL console.', 'Run with ⌘↵. “How it ran” shows what each server returned. Results are read-only.'], code: ['SELECT o.id, o.total, u.email', 'FROM asia32.postgres.orders o', 'JOIN stage_mysql.shop.users u ON u.id = o.user_id;'], tryLabel: 'Try it in a new console', related: ['Consoles & running SQL', 'Troubleshooting'] },
      start: { crumb: 'Help', title: 'Getting started', lead: 'DataTrip is a database IDE: connect, explore, query and edit data on PostgreSQL, MySQL, SQLite, SQL Server, Redis and Kafka.', steps: ['Click + in the explorer to add a connection (or import them from DataGrip).', 'Open a console with ⌘N and write SQL; ⌘↵ runs the statement under the cursor.', 'Press ⌘K any time to find any action, table or tab.'], code: ['SELECT * FROM orders LIMIT 10;'], tryLabel: 'Add a connection', related: ['Connect to a database', 'Keyboard shortcuts'] }
    };
    const a = A[st.topic] || Object.assign({}, A.start, { title: T.find(t => t[0] === st.topic)[3], crumb: 'Help' });
    const tourSteps = [
      ['Your data sources', 'Everything you connect to lives here. Right-click one for consoles, reconnect, colors and more.', '330px', '90px'],
      ['Run what you wrote', 'Each statement gets a ▶ in the gutter. ⌘↵ runs the one under the cursor.', '360px', '220px'],
      ['Find anything', '⌘K opens the command palette: actions, tables, tabs — with their shortcuts.', '520px', '40px'],
      ['Help is one key away', 'F1 opens this help. Errors also link to an explanation.', '600px', '300px']
    ];
    const ts = tourSteps[Math.min(st.tour, 4) - 1];
    return {
      scenes, caption: captions[st.scene], tree: this.dtTree(),
      isCenter: st.scene === 'center', isTour: st.scene === 'tour' && st.tour <= 4, isError: st.scene === 'error',
      q: st.q, search: (e) => this.setState({ q: e.target.value || '' }), topics,
      crumb: a.crumb, title: a.title, lead: a.lead, steps: a.steps.map((s, i) => ({ n: String(i + 1), text: s })), code: a.code.map(l => ({ segs: this.dtHl(l, TH) })), tryLabel: a.tryLabel, related: a.related,
      tourN: String(st.tour), tourTitle: ts[0], tourText: ts[1], tourX: ts[2], tourY: ts[3], nextLabel: st.tour >= 4 ? 'Done' : 'Next', next: () => this.setState({ tour: st.tour + 1 }), skip: () => this.setState({ tour: 5 }),
      showArticle: st.article, openArticle: () => this.setState({ article: true })
    };
  }
}'''
out = HEAD.format(title='DataTrip — help inside the app', css='') + SIDEBAR.replace('{sidebar_extra}', '') + MAIN + TAIL.format(props='{"$preview":{"width":1440,"height":900}}', js=JS)
open('/home/claude/canvas/project/HelpCenter.dc.html', 'w').write(out)
print(len(out))
