from common import *
def inp(label, val, w='', mono=False, ph=''):
    cls = ' class="mono"' if mono else ''
    return f'''<label style="display:flex;flex-direction:column;gap:6px;font-size:12px;color:#a6a6ae;{w}">{label}<input{cls} value="{val}" placeholder="{ph}" style="height:34px;padding:0 14px;border:0;border-radius:999px;background:rgba(118,118,128,.24);color:#f2f2f5;outline:0;font-size:13px"></label>'''
MAIN = '''<section style="flex:1;min-width:0;position:relative;z-index:1;border-radius:20px;background:linear-gradient(160deg,rgba(28,26,34,.58),rgba(20,20,26,.66));overflow:hidden"></section>
<div style="position:absolute;inset:0;z-index:5;background:rgba(6,6,10,.5);display:flex;align-items:center;justify-content:center;gap:24px">
<div style="width:300px;display:flex;flex-direction:column;gap:12px;align-self:center">
<div style="font-size:15px;font-weight:600">Redis Sentinel</div>
<div style="color:#c8c8ce;line-height:20px;font-size:12.5px">{{caption}}</div>
<div style="display:flex;flex-direction:column;gap:6px"><sc-for list="{{scenes}}" as="s" hint-placeholder-count="3"><button class="pill" onClick="{{s.go}}" style="height:30px;padding:0 12px;border:0;border-radius:999px;text-align:left;font-size:12px;background:{{s.bg}};color:{{s.fg}};font-weight:{{s.w}}">{{s.label}}</button></sc-for></div>
</div>
<div role="dialog" aria-label="New connection" style="width:580px;height:800px;display:flex;flex-direction:column;border-radius:24px;background:rgba(34,33,40,.96);box-shadow:inset 0 1px 0 rgba(255,255,255,.1),inset 0 0 0 .5px rgba(255,255,255,.08),0 30px 90px rgba(0,0,0,.6)">
<div style="display:flex;align-items:center;gap:10px;padding:20px 22px 12px"><span style="width:28px;height:28px;border-radius:8px;background:#d82c20;color:#fff;font-size:10px;font-weight:700;display:flex;align-items:center;justify-content:center">RD</span><span style="font-size:17px;font-weight:700">New connection</span><div style="flex:1"></div><span style="color:#8e8e96">✕</span></div>
<div class="scroll" style="flex:1;min-height:0;overflow-y:auto;padding:0 22px 12px;display:flex;flex-direction:column;gap:14px">
<div style="display:flex;flex-direction:column;gap:6px;font-size:12px;color:#a6a6ae">Driver<div style="display:flex;padding:3px;border-radius:999px;background:rgba(118,118,128,.2);font-size:12.5px">
<sc-for list="{{drivers}}" as="d" hint-placeholder-count="6"><span style="flex:1;height:28px;border-radius:999px;display:flex;align-items:center;justify-content:center;gap:6px;background:{{d.bg}};color:{{d.fg}};font-weight:{{d.w}}"><span style="width:18px;height:18px;border-radius:5px;font-size:7.5px;font-weight:700;color:#fff;display:flex;align-items:center;justify-content:center;background:{{d.c}}">{{d.ic}}</span>{{d.name}}</span></sc-for></div></div>
<div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px">''' + inp('Name', 'Redis Prod') + inp('Folder', 'Production') + '''</div>
<div style="display:flex;flex-direction:column;gap:6px;font-size:12px;color:#a6a6ae">Mode<div style="display:flex;padding:3px;border-radius:999px;background:rgba(118,118,128,.2);align-self:flex-start"><sc-for list="{{modes}}" as="m" hint-placeholder-count="2"><button onClick="{{m.pick}}" style="height:28px;padding:0 18px;border:0;border-radius:999px;font-size:12.5px;background:{{m.bg}};color:{{m.fg}};font-weight:{{m.w}}">{{m.name}}</button></sc-for></div></div>

<sc-if value="{{standalone}}" hint-placeholder-val="{{false}}">
<div style="display:grid;grid-template-columns:minmax(0,1fr) 110px;gap:12px">''' + inp('Host', 'redis.internal.example', mono=True) + inp('Port', '6379', mono=True) + '''</div>
</sc-if>

<sc-if value="{{sentinel}}" hint-placeholder-val="{{true}}">
<div style="display:flex;flex-direction:column;gap:6px;font-size:12px;color:#a6a6ae">Sentinel nodes <span style="color:#6e6e76">· host:port, default port 26379 · paste a comma-separated list</span>
<div style="display:flex;flex-wrap:wrap;gap:6px;padding:6px;border-radius:18px;background:rgba(118,118,128,.24)">
<sc-for list="{{nodes}}" as="n" hint-placeholder-count="3"><span class="mono" style="height:26px;padding:0 6px 0 11px;border-radius:999px;display:flex;align-items:center;gap:6px;background:rgba(255,255,255,.1);color:#f2f2f5;font-size:12px"><span style="width:6px;height:6px;border-radius:50%;background:{{n.dot}}"></span>{{n.addr}}<button aria-label="Remove {{n.addr}}" onClick="{{n.remove}}" style="width:18px;height:18px;border:0;border-radius:50%;background:transparent;color:#8e8e96;font-size:10px">✕</button></span></sc-for>
<input class="mono" aria-label="Add sentinel" placeholder="add host:port ↵" style="flex:1;min-width:140px;height:26px;border:0;background:transparent;outline:0;color:#f2f2f5;font-size:12px;padding:0 6px">
</div></div>
<div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px">''' + inp('Master name', 'mymaster', mono=True) + '''<div style="display:flex;flex-direction:column;gap:6px;font-size:12px;color:#a6a6ae">Read from<div style="display:flex;padding:3px;border-radius:999px;background:rgba(118,118,128,.2)"><sc-for list="{{readFrom}}" as="r" hint-placeholder-count="2"><button onClick="{{r.pick}}" style="flex:1;height:28px;border:0;border-radius:999px;font-size:12.5px;background:{{r.bg}};color:{{r.fg}}">{{r.name}}</button></sc-for></div></div></div>
<div style="display:flex;align-items:center;gap:10px;font-size:12.5px"><button aria-label="Sentinels need their own password" onClick="{{toggleSentAuth}}" style="width:38px;height:22px;border:0;border-radius:999px;padding:3px;display:flex;justify-content:{{saJ}};background:{{saBg}}"><span style="width:16px;height:16px;border-radius:50%;background:#fff"></span></button>Sentinels need their own password <span style="color:#8e8e96;font-size:11.5px">(sentinel requirepass)</span></div>
<sc-if value="{{sentAuth}}" hint-placeholder-val="{{false}}"><div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px">''' + inp('Sentinel username (optional)', '', ph='default') + inp('Sentinel password', '••••••••') + '''</div></sc-if>
</sc-if>

<div style="height:1px;background:rgba(255,255,255,.07)"></div>
<div style="font-size:12px;font-weight:600;color:#a6a6ae">{{authTitle}}</div>
<div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr)) 96px;gap:12px">''' + inp('Username (ACL, optional)', '', ph='default') + inp('Password', '••••••••••') + inp('Database', '14', mono=True) + '''</div>
<div style="display:flex;gap:16px;font-size:12.5px;color:#d8d8de;flex-wrap:wrap"><span style="display:flex;align-items:center;gap:8px"><span style="width:16px;height:16px;border-radius:4px;background:rgba(118,118,128,.4)"></span>Use TLS</span><span style="display:flex;align-items:center;gap:8px"><span style="width:16px;height:16px;border-radius:4px;background:#FF1A3C;color:#fff;font-size:11px;display:flex;align-items:center;justify-content:center">✓</span>Read-only connection</span><span style="color:#8e8e96">Password from: Keychain ▾ (or a Vault profile)</span></div>
<div style="display:flex;align-items:center;gap:10px;height:40px;padding:0 14px;border-radius:14px;background:rgba(255,255,255,.04);font-size:12.5px"><span style="color:#8e8e96">›</span><span style="flex:1">SSH tunnel</span><span style="font-size:11px;color:#a6a6ae">{{sshNote}}</span></div>

<sc-if value="{{tested}}" hint-placeholder-val="{{false}}">
<div style="display:flex;flex-direction:column;gap:6px;padding:12px 14px;border-radius:14px;background:{{testBg}};font-size:12.5px;line-height:18px">
<sc-for list="{{testLines}}" as="t" hint-placeholder-count="3"><div style="display:flex;gap:8px"><span style="width:14px;color:{{t.c}}">{{t.g}}</span><span class="mono" style="font-size:12px">{{t.text}}</span></div></sc-for>
</div>
</sc-if>
</div>
<div style="display:flex;align-items:center;gap:10px;padding:14px 22px;border-top:1px solid rgba(255,255,255,.07)"><button onClick="{{test}}" class="pill" style="height:34px;padding:0 16px;border:0;border-radius:999px;background:rgba(118,118,128,.24);color:#f2f2f5;font-size:12.5px">⚡ Test connection</button><div style="flex:1"></div><span style="font-size:12.5px;color:#f2f2f5;padding:0 10px">Cancel</span><button style="height:34px;padding:0 18px;border:0;border-radius:999px;background:#FF1A3C;color:#fff;font-weight:600">Save</button></div>
</div>
</div>
'''
JS = '''class Component extends DCLogic {
  constructor(p) { super(p); this.state = { scene: 'sentinel', mode: 'sentinel', read: 'master', sentAuth: false, nodes: ['10.0.40.11:26379', '10.0.40.12:26379', '10.0.40.13:26379'], tested: false, fail: false }; }
''' + JS_HELPERS + '''
  renderVals() {
    const st = this.state;
    const sceneList = [['sentinel', 'Sentinel setup'], ['test', 'Test: found the master'], ['fail', 'Test: one sentinel down'], ['standalone', 'Standalone (today)']];
    const scenes = sceneList.map(s => ({ label: s[1], bg: st.scene === s[0] ? 'rgba(255,255,255,.16)' : 'rgba(118,118,128,.14)', fg: st.scene === s[0] ? '#fff' : '#c8c8ce', w: st.scene === s[0] ? 600 : 500, go: () => this.setState({ scene: s[0], mode: s[0] === 'standalone' ? 'standalone' : 'sentinel', tested: s[0] === 'test' || s[0] === 'fail', fail: s[0] === 'fail' }) }));
    const captions = {
      sentinel: 'Redis gets a Mode switch. Sentinel asks the sentinels which server is the current master (and replicas), then connects to it, and follows a failover automatically. List the sentinels and the master name your team uses (often “mymaster”).',
      test: 'Test connection shows which sentinel answered, where the master is right now and that the password works.',
      fail: 'One sentinel being down is fine: DataTrip tries the next. You still see which one failed.',
      standalone: 'Standalone stays exactly as today: one host and port.'
    };
    const drivers = [['PG', 'PostgreSQL', '#8e44c4'], ['MY', 'MySQL', '#c4701f'], ['SQ', 'SQLite', '#2a9d4a'], ['MS', 'SQL Server', '#8f3fb5'], ['RD', 'Redis', '#d82c20'], ['KF', 'Kafka', '#5e5ce6']].map(d => ({ ic: d[0], name: d[1], c: d[2], bg: d[1] === 'Redis' ? 'rgba(255,255,255,.16)' : 'transparent', fg: d[1] === 'Redis' ? '#fff' : '#a6a6ae', w: d[1] === 'Redis' ? 600 : 500 }));
    const modes = [['standalone', 'Standalone'], ['sentinel', 'Sentinel']].map(m => ({ name: m[1], pick: () => this.setState({ mode: m[0], tested: false }), bg: st.mode === m[0] ? 'rgba(255,255,255,.16)' : 'transparent', fg: st.mode === m[0] ? '#fff' : '#a6a6ae', w: st.mode === m[0] ? 600 : 500 }));
    const readFrom = [['master', 'Master'], ['replica', 'Replica']].map(m => ({ name: m[1], pick: () => this.setState({ read: m[0] }), bg: st.read === m[0] ? 'rgba(255,255,255,.16)' : 'transparent', fg: st.read === m[0] ? '#fff' : '#a6a6ae' }));
    const nodes = st.nodes.map((a, i) => ({ addr: a, dot: st.tested ? (st.fail && i === 0 ? '#ff453a' : '#30d158') : '#6e6e76', remove: () => this.setState({ nodes: st.nodes.filter(x => x !== a) }) }));
    const testLines = st.fail
      ? [['✕', '#ff8f87', '10.0.40.11:26379 — connection refused, trying next'], ['✓', '#6ee08f', '10.0.40.12:26379 answered: master “mymaster” is 10.0.40.21:6379'], ['✓', '#6ee08f', 'Connected to master · role master · 2 replicas · PING 5 ms']]
      : [['✓', '#6ee08f', '10.0.40.11:26379 answered: master “mymaster” is 10.0.40.21:6379'], ['✓', '#6ee08f', 'Replicas: 10.0.40.22:6379, 10.0.40.23:6379'], ['✓', '#6ee08f', 'Connected to master · AUTH ok · db 14 · PING 4 ms']];
    return {
      scenes, caption: captions[st.scene], tree: this.dtTree(), drivers, modes, readFrom, nodes,
      standalone: st.mode === 'standalone', sentinel: st.mode === 'sentinel', sentAuth: st.sentAuth && st.mode === 'sentinel',
      toggleSentAuth: () => this.setState({ sentAuth: !st.sentAuth }), saJ: st.sentAuth ? 'flex-end' : 'flex-start', saBg: st.sentAuth ? '#30d158' : 'rgba(118,118,128,.4)',
      authTitle: st.mode === 'sentinel' ? 'Master authentication' : 'Authentication',
      sshNote: st.mode === 'sentinel' ? 'tunnels the sentinels and the master they report' : 'optional',
      tested: st.tested, test: () => this.setState({ tested: true }), testBg: st.fail ? 'rgba(255,159,10,.1)' : 'rgba(48,209,88,.1)',
      testLines: testLines.map(t => ({ g: t[0], c: t[1], text: t[2] }))
    };
  }
}'''
out = HEAD.format(title='DataTrip — Redis Sentinel connection', css='.scroll{scrollbar-width:thin;scrollbar-color:rgba(255,255,255,.16) transparent}') + SIDEBAR.replace('{sidebar_extra}', '') + MAIN + TAIL.format(props='{"$preview":{"width":1440,"height":900}}', js=JS)
open('/home/claude/canvas/project/RedisSentinel.dc.html', 'w').write(out)
print(len(out))
