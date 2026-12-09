from common import *
MAIN = '''<section style="flex:1;min-width:0;position:relative;z-index:1;display:flex;flex-direction:column;border-radius:20px;background:linear-gradient(160deg,rgba(28,26,34,.58),rgba(20,20,26,.66));backdrop-filter:blur(28px) saturate(175%);overflow:hidden;box-shadow:inset 0 1px 0 rgba(255,255,255,.06),inset 0 0 0 .5px rgba(255,255,255,.06)">
<div style="padding:20px 24px 0;display:flex;align-items:center;gap:10px">
<span style="font-size:15px;font-weight:600">AI in consoles (Codex)</span><div style="flex:1"></div>
<div style="display:flex;padding:3px;border-radius:999px;background:rgba(118,118,128,.2)">
<sc-for list="{{scenes}}" as="s" hint-placeholder-count="4"><button class="pill" onClick="{{s.go}}" style="height:28px;padding:0 12px;border:0;border-radius:999px;font-size:12px;background:{{s.bg}};color:{{s.fg}};font-weight:{{s.w}}">{{s.label}}</button></sc-for>
</div>
</div>
<p style="margin:8px 24px 0;color:#a6a6ae;max-width:900px;line-height:20px;min-height:40px">{{caption}}</p>
<div style="flex:1;min-height:0;margin:12px 16px 16px;position:relative;display:flex;flex-direction:column;border-radius:16px;background:rgba(0,0,0,.2);box-shadow:inset 0 0 0 1px rgba(255,255,255,.05);overflow:hidden">
<div style="height:46px;flex-shrink:0;display:flex;align-items:center;gap:6px;padding:0 10px;border-bottom:1px solid rgba(255,255,255,.06)">
<span style="height:30px;padding:0 12px;border-radius:999px;background:rgba(255,255,255,.13);display:flex;align-items:center;gap:7px;font-size:12.5px">console · shop<span style="height:17px;padding:0 6px;border-radius:999px;display:flex;align-items:center;font-size:10px;font-weight:600;color:#ff7088;background:rgba(255,26,60,.16)">Prod PG</span></span>
<div style="flex:1"></div>
<button class="pill" onClick="{{goAsk}}" style="height:30px;padding:0 12px;border:0;border-radius:999px;background:rgba(191,90,242,.18);color:#e2c2ff;font-size:12px;font-weight:600">✦ Ask AI  <span style="font-weight:400;color:#b79ad6">⌘I</span></button>
</div>
<div style="flex:1;min-height:0;padding:10px 0;position:relative">
<sc-for list="{{lines}}" as="ln" hint-placeholder-count="10">
<div class="mono" style="display:flex;align-items:center;height:23px;font-size:13.5px;white-space:pre;background:{{ln.bg}}">
<span style="width:40px;flex-shrink:0;text-align:right;color:#4a4a52;font-size:12px">{{ln.n}}</span>
<span style="width:24px;flex-shrink:0;text-align:center;color:{{ln.mc}};font-size:12px">{{ln.mark}}</span>
<span style="text-decoration:{{ln.strike}};opacity:{{ln.op}}"><sc-for list="{{ln.segs}}" as="s" hint-placeholder-count="4"><span style="color:{{s.c}}">{{s.t}}</span></sc-for></span>
</div>
</sc-for>

<sc-if value="{{isAsk}}" hint-placeholder-val="{{false}}">
<div style="position:absolute;left:64px;top:{{askTop}};width:640px;padding:12px;border-radius:14px;background:rgba(44,40,52,.97);box-shadow:inset 0 0 0 1px rgba(191,90,242,.45),0 18px 50px rgba(0,0,0,.55)">
<div style="display:flex;align-items:center;gap:10px"><span style="color:#d9a6ff;font-size:15px">✦</span><input aria-label="Describe the query" value="revenue per country for the last 30 days, paid orders only, top 10" style="flex:1;height:32px;border:0;background:transparent;outline:0;font:inherit;font-size:13.5px;color:#f2f2f5"><button onClick="{{goPreview}}" style="height:30px;padding:0 14px;border:0;border-radius:999px;background:#FF1A3C;color:#fff;font-size:12px;font-weight:600">Generate ↵</button></div>
<div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:8px;font-size:11.5px">
<span style="height:22px;padding:0 9px;border-radius:999px;display:flex;align-items:center;gap:5px;background:rgba(255,255,255,.08)"><span style="width:6px;height:6px;border-radius:50%;background:#FF1A3C"></span>Prod PG · shop</span>
<span style="height:22px;padding:0 9px;border-radius:999px;display:flex;align-items:center;background:rgba(255,255,255,.08)">Tables: orders, users <span style="color:#8e8e96;margin-left:4px">(picked from your question)</span></span>
<span style="height:22px;padding:0 9px;border-radius:999px;display:flex;align-items:center;background:rgba(48,209,88,.12);color:#8fe0a6">Schema only · no row data</span>
<div style="flex:1"></div>
<span style="height:22px;padding:0 9px;border-radius:999px;display:flex;align-items:center;background:rgba(191,90,242,.14);color:#e2c2ff">Codex · ChatGPT sign-in</span>
</div>
</div>
</sc-if>

<sc-if value="{{showBar}}" hint-placeholder-val="{{false}}">
<div style="position:absolute;left:64px;top:{{barTop}};display:flex;align-items:center;gap:6px;padding:5px 6px 5px 12px;border-radius:999px;background:rgba(44,40,52,.97);box-shadow:inset 0 0 0 1px rgba(191,90,242,.4),0 14px 40px rgba(0,0,0,.5);font-size:12px">
<span style="color:#d9a6ff">✦</span><span style="color:#c8c8ce">{{barText}}</span>
<button onClick="{{accept}}" style="height:26px;padding:0 12px;border:0;border-radius:999px;background:#FF1A3C;color:#fff;font-weight:600">Accept ⇥</button>
<button class="pill" onClick="{{reject}}" style="height:26px;padding:0 12px;border:0;border-radius:999px;background:rgba(118,118,128,.24);color:#f2f2f5">Reject esc</button>
<button class="pill" onClick="{{goAsk}}" style="height:26px;padding:0 12px;border:0;border-radius:999px;background:rgba(118,118,128,.24);color:#f2f2f5">Refine…</button>
<button class="pill" style="height:26px;padding:0 12px;border:0;border-radius:999px;background:rgba(118,118,128,.24);color:#f2f2f5">Explain</button>
</div>
</sc-if>
<sc-if value="{{accepted}}" hint-placeholder-val="{{false}}">
<div role="status" style="position:absolute;right:16px;top:12px;height:30px;padding:0 12px;border-radius:999px;display:flex;align-items:center;gap:8px;background:rgba(48,48,54,.95);font-size:12px"><span style="color:#6ee08f">✓</span>Inserted — nothing runs until you press ⌘↵</div>
</sc-if>
</div>

<sc-if value="{{isFix}}" hint-placeholder-val="{{false}}">
<div style="height:150px;flex-shrink:0;border-top:1px solid rgba(255,255,255,.07);padding:14px 16px;display:flex;flex-direction:column;gap:10px">
<div style="display:flex;align-items:center;gap:10px"><span style="width:22px;height:22px;border-radius:50%;background:rgba(255,69,58,.18);color:#ff8f87;display:flex;align-items:center;justify-content:center;font-weight:700">!</span><span class="mono" style="color:#ff8f87;font-size:12.5px">ERROR: column u.contry does not exist</span><span class="mono" style="color:#8e8e96;font-size:12px">HINT: Perhaps you meant "u.country".</span></div>
<div style="display:flex;gap:8px"><button onClick="{{goFixPreview}}" style="height:30px;padding:0 14px;border:0;border-radius:999px;background:rgba(191,90,242,.2);color:#e2c2ff;font-size:12px;font-weight:600">✦ Fix with AI</button><button class="pill" style="height:30px;padding:0 14px;border:0;border-radius:999px;background:rgba(118,118,128,.24);color:#f2f2f5;font-size:12px">Copy error</button></div>
<div style="font-size:11.5px;color:#8e8e96">Sends the statement, the error and the schema of the tables it uses. The fix shows as a diff you accept or reject.</div>
</div>
</sc-if>
</div>

<sc-if value="{{isSettings}}" hint-placeholder-val="{{false}}">
<div style="position:absolute;inset:0;z-index:5;background:rgba(6,6,10,.5);display:flex;align-items:center;justify-content:center">
<div role="dialog" aria-label="Settings — AI" style="width:760px;padding:22px 26px;border-radius:22px;display:flex;flex-direction:column;gap:14px;background:rgba(34,33,40,.95);box-shadow:inset 0 1px 0 rgba(255,255,255,.1),0 30px 90px rgba(0,0,0,.6)">
<div style="display:flex;align-items:center;gap:10px"><span style="font-size:16px;font-weight:600">Settings › AI assistant</span><div style="flex:1"></div><button aria-label="Close" onClick="{{goAsk}}" class="pill" style="width:28px;height:28px;border:0;border-radius:999px;background:rgba(118,118,128,.24);color:#d8d8de">✕</button></div>
<div style="font-size:12px;color:#a6a6ae">Provider</div>
<div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px">
<sc-for list="{{providers}}" as="p" hint-placeholder-count="4"><button onClick="{{p.pick}}" style="display:flex;flex-direction:column;align-items:flex-start;gap:3px;padding:12px 14px;border:0;border-radius:14px;text-align:left;background:{{p.bg}};box-shadow:{{p.ring}};color:#f2f2f5"><span style="display:flex;align-items:center;gap:8px;width:100%;font-weight:600;font-size:13px">{{p.name}}<span style="flex:1"></span><span style="font-size:11px;font-weight:500;color:{{p.sc}}">{{p.status}}</span></span><span style="font-size:11.5px;color:#a6a6ae;line-height:16px">{{p.sub}}</span></button></sc-for>
</div>
<div style="display:flex;flex-direction:column;gap:6px">
<sc-for list="{{rows}}" as="r" hint-placeholder-count="3"><div style="display:flex;align-items:center;gap:14px;min-height:46px;padding:6px 14px;border-radius:12px;background:rgba(255,255,255,.04)"><div style="flex:1"><div style="font-size:13px">{{r.name}}</div><div style="font-size:11.5px;color:#8e8e96;margin-top:2px">{{r.sub}}</div></div><button aria-label="{{r.name}}" onClick="{{r.toggle}}" style="width:44px;height:26px;border:0;border-radius:999px;padding:3px;display:flex;justify-content:{{r.j}};background:{{r.bg}}"><span style="width:20px;height:20px;border-radius:50%;background:#fff"></span></button></div></sc-for>
</div>
</div>
</div>
</sc-if>
</section>
'''
JS = '''class Component extends DCLogic {
  constructor(p) { super(p); this.state = { scene: 'ask', accepted: false, fixed: false, provider: 'codex', samples: false, prodBlock: true, autoTables: true }; }
''' + JS_HELPERS + '''
  renderVals() {
    const st = this.state; const TH = ''' + DT_THEME + ''';
    const sceneList = [['ask', 'Ask ⌘I'], ['preview', 'Generated SQL'], ['fix', 'Fix an error'], ['settings', 'AI settings']];
    const scenes = sceneList.map(s => ({ label: s[1], bg: st.scene === s[0] ? 'rgba(255,255,255,.16)' : 'transparent', fg: st.scene === s[0] ? '#fff' : '#a6a6ae', w: st.scene === s[0] ? 600 : 500, go: () => this.setState({ scene: s[0], accepted: false, fixed: false }) }));
    const captions = {
      ask: 'Press ⌘I (or ✦ Ask AI) and describe the query in words. DataTrip sends your question plus the schema of the relevant tables (names and types, never rows) to Codex, using the Codex CLI you are already signed in to with ChatGPT — no API key.',
      preview: 'The answer appears as a highlighted insertion in the editor, never executed by itself. Accept with Tab, reject with Esc, Refine to ask for a change, Explain for a short description.',
      fix: 'When a query fails, “Fix with AI” sends the statement, the error and the schema of the tables it uses, and shows the fix as a diff.',
      settings: 'Pick the provider. Codex CLI is detected on your PATH and uses your ChatGPT sign-in; Claude Code works the same way; or use an API key or a local Ollama model. You control what is sent.'
    };
    const base = ['-- Paid orders this week', 'SELECT o.id, o.total, o.created_at', 'FROM shop.public.orders o', "WHERE o.status = 'paid';", ''];
    const gen = ['-- Revenue per country, last 30 days, paid orders (top 10)', 'SELECT u.country, SUM(o.total) AS revenue, COUNT(*) AS orders', 'FROM shop.public.orders o', 'JOIN shop.public.users u ON u.id = o.user_id', "WHERE o.status = 'paid'", "  AND o.created_at >= now() - INTERVAL '30 days'", 'GROUP BY u.country', 'ORDER BY revenue DESC', 'LIMIT 10;'];
    let lines = [];
    const L = (t, o) => lines.push(Object.assign({ n: lines.length + 1, segs: this.dtHl(t, TH), bg: 'transparent', mark: '', mc: '#6e6e76', strike: 'none', op: '1' }, o || {}));
    if (st.scene === 'fix') {
      ['SELECT u.contry, SUM(o.total) AS revenue', 'FROM shop.public.orders o', 'JOIN shop.public.users u ON u.id = o.user_id', 'GROUP BY u.contry;'].forEach((t, i) => {
        if (st.fixed && (i === 0 || i === 3)) { L(t, { bg: 'rgba(255,69,58,.12)', mark: '−', mc: '#ff8f87', strike: 'line-through', op: '.6' }); L(t.replace('contry', 'country'), { bg: 'rgba(48,209,88,.12)', mark: '+', mc: '#6ee08f' }); }
        else L(t);
      });
    } else {
      base.forEach(t => L(t));
      if (st.scene === 'preview' || st.accepted) gen.forEach(t => L(t, st.accepted ? {} : { bg: 'rgba(191,90,242,.10)', mark: '+', mc: '#d9a6ff' }));
    }
    const prov = [['codex', 'Codex CLI', '● Signed in', '#6ee08f', 'Found /opt/homebrew/bin/codex · uses your ChatGPT sign-in, no API key'], ['claude', 'Claude Code CLI', 'Not found', '#8e8e96', 'Uses the claude command and your Claude sign-in if installed'], ['openai', 'API key', 'Not set', '#8e8e96', 'OpenAI-compatible endpoint + key, stored in the keychain'], ['ollama', 'Ollama (local)', 'Not running', '#8e8e96', 'Runs on this computer; nothing leaves your machine']];
    const providers = prov.map(p => ({ name: p[1], status: p[2], sc: p[3], sub: p[4], pick: () => this.setState({ provider: p[0] }), bg: st.provider === p[0] ? 'rgba(255,255,255,.08)' : 'rgba(255,255,255,.04)', ring: st.provider === p[0] ? 'inset 0 0 0 1.5px #FF1A3C' : 'inset 0 0 0 1px rgba(255,255,255,.06)' }));
    const sw = (k) => ({ toggle: () => this.setState({ [k]: !st[k] }), j: st[k] ? 'flex-end' : 'flex-start', bg: st[k] ? '#30d158' : 'rgba(118,118,128,.4)' });
    const rows = [
      Object.assign({ name: 'Pick tables from my question', sub: 'Sends only the tables your question is about (plus their foreign keys), not the whole database' }, sw('autoTables')),
      Object.assign({ name: 'Include 20 sample rows', sub: 'Helps with values like status codes. Off by default; never for data sources marked read-only or Prod' }, sw('samples')),
      Object.assign({ name: 'Block AI for production data sources', sub: 'Prod-tagged data sources get no AI help at all' }, sw('prodBlock'))
    ];
    const n = lines.length;
    return {
      scenes, caption: captions[st.scene], tree: this.dtTree(), lines,
      isAsk: st.scene === 'ask', isFix: st.scene === 'fix', isSettings: st.scene === 'settings',
      askTop: (5 * 23 + 14) + 'px', showBar: (st.scene === 'preview' && !st.accepted) || (st.scene === 'fix' && st.fixed), barTop: (n * 23 + 18) + 'px',
      barText: st.scene === 'fix' ? 'Fixed column name contry → country' : 'Codex · 2.1 s · used 2 tables',
      accept: () => this.setState({ accepted: true, scene: st.scene === 'fix' ? 'fix' : 'preview', fixed: false }), reject: () => this.setState({ scene: 'ask', accepted: false, fixed: false }),
      accepted: st.accepted, goAsk: () => this.setState({ scene: 'ask', accepted: false }), goPreview: () => this.setState({ scene: 'preview', accepted: false }), goFixPreview: () => this.setState({ fixed: true }),
      providers, rows
    };
  }
}'''
out = HEAD.format(title='DataTrip — AI assistant (Codex) in consoles', css='') + SIDEBAR.replace('{sidebar_extra}', '') + MAIN + TAIL.format(props='{"$preview":{"width":1440,"height":900}}', js=JS)
open('/home/claude/canvas/project/AiAssist.dc.html', 'w').write(out)
print(len(out))
