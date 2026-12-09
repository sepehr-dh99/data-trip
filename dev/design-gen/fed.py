from common import *
MAIN = '''<section style="flex:1;min-width:0;position:relative;z-index:1;display:flex;flex-direction:column;border-radius:20px;background:linear-gradient(160deg,rgba(28,26,34,.58),rgba(20,20,26,.66));backdrop-filter:blur(28px) saturate(175%);overflow:hidden;box-shadow:inset 0 1px 0 rgba(255,255,255,.06),inset 0 0 0 .5px rgba(255,255,255,.06)">
<div style="padding:20px 24px 0;display:flex;align-items:center;gap:10px"><span style="font-size:15px;font-weight:600">Cross-source queries · Vault OIDC sign-in</span></div>
<p style="margin:8px 24px 0;color:#a6a6ae;max-width:900px;line-height:20px">Left: one console can query several data sources. Attach them as short aliases and use alias.schema.table in SQL; DataTrip pushes filters down to each source, pulls only the rows it needs and joins them locally. Right: a Vault profile can sign in with OIDC in your browser instead of pasting tokens.</p>
<div style="flex:1;min-height:0;display:flex;gap:12px;margin:14px 16px 16px">

<div style="flex:1;min-width:0;display:flex;flex-direction:column;border-radius:16px;background:rgba(0,0,0,.2);box-shadow:inset 0 0 0 1px rgba(255,255,255,.05);overflow:hidden">
<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;padding:10px 12px;border-bottom:1px solid rgba(255,255,255,.06)">
<span style="font-size:11px;font-weight:600;color:#8e8e96;text-transform:uppercase;letter-spacing:.05em;margin-right:4px">Sources</span>
<sc-for list="{{attached}}" as="a" hint-placeholder-count="2"><span style="display:flex;align-items:center;gap:6px;height:26px;padding:0 6px 0 10px;border-radius:999px;background:{{a.soft}};font-size:12px"><span style="width:7px;height:7px;border-radius:50%;background:{{a.dot}}"></span><b class="mono" style="font-weight:500">{{a.alias}}</b><span style="color:#a6a6ae">{{a.name}}</span><button aria-label="Detach {{a.name}}" onClick="{{a.detach}}" style="width:18px;height:18px;border:0;border-radius:50%;background:transparent;color:#8e8e96;font-size:10px">✕</button></span></sc-for>
<sc-if value="{{canAttach}}" hint-placeholder-val="{{true}}"><button class="pill" onClick="{{attach}}" style="height:26px;padding:0 10px;border:0;border-radius:999px;background:rgba(118,118,128,.24);color:#f2f2f5;font-size:12px">+ Attach source</button></sc-if>
<div style="flex:1"></div>
<button onClick="{{run}}" style="height:28px;padding:0 14px;border:0;border-radius:999px;background:#FF1A3C;color:#fff;font-size:12px;font-weight:600;box-shadow:0 4px 16px rgba(255,26,60,.35)">▶ Run</button>
</div>
<div class="mono" style="padding:8px 0;font-size:13px;line-height:22px;border-bottom:1px solid rgba(255,255,255,.06)">
<sc-for list="{{code}}" as="ln" hint-placeholder-count="7"><div style="display:flex;white-space:pre"><span style="width:40px;text-align:right;padding-right:14px;box-sizing:border-box;color:#4a4a52;font-size:12px">{{ln.n}}</span><sc-for list="{{ln.segs}}" as="s" hint-placeholder-count="4"><span style="color:{{s.c}}">{{s.t}}</span></sc-for></div></sc-for>
</div>
<sc-if value="{{ran}}" hint-placeholder-val="{{true}}">
<div style="padding:10px 12px;display:flex;flex-direction:column;gap:6px;border-bottom:1px solid rgba(255,255,255,.06)">
<div style="font-size:11px;font-weight:600;color:#8e8e96;text-transform:uppercase;letter-spacing:.05em">How it ran</div>
<sc-for list="{{plan}}" as="p" hint-placeholder-count="3"><div style="display:flex;align-items:center;gap:8px;height:26px;font-size:12px"><span style="width:7px;height:7px;border-radius:50%;background:{{p.dot}};flex-shrink:0"></span><span style="width:96px;flex-shrink:0;color:#d8d8de">{{p.src}}</span><span class="mono" style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#a6a6ae;font-size:11.5px">{{p.sql}}</span><span style="color:#f2f2f5;white-space:nowrap">{{p.rows}}</span><span style="width:56px;text-align:right;color:#8e8e96">{{p.ms}}</span></div></sc-for>
</div>
<div class="mono" style="flex:1;min-height:0;overflow:hidden;font-size:12px">
<div style="display:grid;grid-template-columns:44px 80px 80px minmax(0,1fr) 70px;height:28px;align-items:center;background:rgba(40,40,46,.9);box-shadow:inset 0 -1px 0 rgba(255,255,255,.14)"><span style="text-align:right;padding-right:10px;color:#4a4a52">#</span><sc-for list="{{hdr}}" as="h" hint-placeholder-count="4"><span style="padding:0 10px;font-family:Inter,sans-serif;font-weight:600;color:#e8e8ec;box-shadow:inset 1px 0 0 rgba(255,255,255,.07);height:28px;display:flex;align-items:center;gap:6px">{{h.name}}<span style="width:6px;height:6px;border-radius:50%;background:{{h.dot}}"></span></span></sc-for></div>
<sc-for list="{{rows}}" as="r" hint-placeholder-count="6"><div style="display:grid;grid-template-columns:44px 80px 80px minmax(0,1fr) 70px;height:27px;align-items:center;box-shadow:inset 0 -1px 0 rgba(255,255,255,.06)"><span style="text-align:right;padding-right:10px;color:#5a5a62">{{r.n}}</span><sc-for list="{{r.c}}" as="v" hint-placeholder-count="4"><span style="padding:0 10px;color:#e8e8ec;box-shadow:inset 1px 0 0 rgba(255,255,255,.07);height:27px;display:flex;align-items:center;overflow:hidden;white-space:nowrap">{{v}}</span></sc-for></div></sc-for>
</div>
<div style="height:32px;display:flex;align-items:center;padding:0 12px;font-size:11.5px;color:#a6a6ae;border-top:1px solid rgba(255,255,255,.06)">{{footer}}</div>
</sc-if>
<sc-if value="{{notRan}}" hint-placeholder-val="{{false}}"><div style="flex:1;display:flex;align-items:center;justify-content:center;color:#8e8e96;font-size:12.5px">Run the query to see how each source is used</div></sc-if>
</div>

<div style="width:420px;flex-shrink:0;display:flex;flex-direction:column;gap:12px;padding:16px;border-radius:16px;background:rgba(38,38,44,.8);box-shadow:inset 0 1px 0 rgba(255,255,255,.1),inset 0 0 0 .5px rgba(255,255,255,.08),0 20px 50px rgba(0,0,0,.45)">
<div style="display:flex;align-items:center;gap:8px"><span style="width:9px;height:9px;border-radius:50%;background:#FF1A3C"></span><span style="font-size:14px;font-weight:600">Prod Vault</span><div style="flex:1"></div><span style="height:22px;padding:0 9px;border-radius:999px;display:flex;align-items:center;font-size:11px;font-weight:600;background:{{badgeBg}};color:{{badgeFg}}">{{badge}}</span></div>
<label style="display:flex;flex-direction:column;gap:5px;font-size:12px;color:#a6a6ae">Address<input class="mono" value="https://vault.example.internal:8200" style="height:32px;padding:0 12px;border:0;border-radius:999px;background:rgba(118,118,128,.24);color:#f2f2f5;outline:0;font-size:12px"></label>
<div style="display:flex;flex-direction:column;gap:6px"><span style="font-size:12px;color:#a6a6ae">Sign-in method</span>
<div style="display:flex;padding:3px;border-radius:999px;background:rgba(118,118,128,.2);align-self:flex-start"><sc-for list="{{methods}}" as="m" hint-placeholder-count="3"><button onClick="{{m.pick}}" style="height:28px;padding:0 14px;border:0;border-radius:999px;font-size:12px;background:{{m.bg}};color:{{m.fg}};font-weight:{{m.w}}">{{m.name}}</button></sc-for></div></div>

<sc-if value="{{isToken}}" hint-placeholder-val="{{false}}">
<label style="display:flex;align-items:center;gap:8px;height:40px;padding:0 8px 0 14px;border-radius:14px;background:rgba(0,0,0,.28);box-shadow:inset 0 0 0 1px rgba(255,255,255,.1)"><input class="mono" aria-label="Vault token" placeholder="Paste token (hvs.…)" style="flex:1;border:0;background:transparent;outline:0;color:#f2f2f5;font-size:12px"></label>
<div style="font-size:11.5px;color:#8e8e96;line-height:17px">Unchanged from today: paste a token, it is checked and saved to the Keychain.</div>
</sc-if>
<sc-if value="{{isFile}}" hint-placeholder-val="{{false}}">
<label style="display:flex;flex-direction:column;gap:5px;font-size:12px;color:#a6a6ae">Token file<input class="mono" value="~/.vault-token" style="height:32px;padding:0 12px;border:0;border-radius:999px;background:rgba(118,118,128,.24);color:#f2f2f5;outline:0;font-size:12px"></label>
</sc-if>

<sc-if value="{{isOidc}}" hint-placeholder-val="{{true}}">
<div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px">
<label style="display:flex;flex-direction:column;gap:5px;font-size:12px;color:#a6a6ae">Mount path<input class="mono" value="oidc" style="height:32px;padding:0 12px;border:0;border-radius:999px;background:rgba(118,118,128,.24);color:#f2f2f5;outline:0;font-size:12px"></label>
<label style="display:flex;flex-direction:column;gap:5px;font-size:12px;color:#a6a6ae">Role (optional)<input class="mono" placeholder="default role" style="height:32px;padding:0 12px;border:0;border-radius:999px;background:rgba(118,118,128,.24);color:#f2f2f5;outline:0;font-size:12px"></label>
</div>
<div style="font-size:11.5px;color:#8e8e96;line-height:17px">Redirect URI <span class="mono" style="color:#d8d8de">http://localhost:8250/oidc/callback</span> must be in the role’s allowed_redirect_uris (same as the vault CLI).</div>

<div style="flex:1;min-height:0;display:flex;flex-direction:column;gap:10px;padding:14px;border-radius:14px;background:rgba(0,0,0,.24)">
<sc-if value="{{sIdle}}" hint-placeholder-val="{{true}}">
<button onClick="{{signIn}}" style="height:38px;border:0;border-radius:999px;background:#FF1A3C;color:#fff;font-weight:600;box-shadow:0 4px 16px rgba(255,26,60,.35)">Sign in with browser</button>
<div style="font-size:11.5px;color:#a6a6ae;line-height:17px;text-align:center">Opens your browser at your company sign-in page. No token to copy.</div>
</sc-if>
<sc-if value="{{sWaiting}}" hint-placeholder-val="{{false}}">
<div style="display:flex;align-items:center;gap:12px"><span aria-hidden="true" style="width:22px;height:22px;border-radius:50%;box-sizing:border-box;border:3px solid rgba(255,255,255,.15);border-top-color:#FF1A3C"></span><div><div style="font-weight:600">Waiting for browser sign-in…</div><div style="font-size:11.5px;color:#a6a6ae">Finish signing in in the browser tab that just opened.</div></div></div>
<div style="display:flex;gap:8px"><button class="pill" onClick="{{cancel}}" style="height:30px;padding:0 14px;border:0;border-radius:999px;background:rgba(118,118,128,.24);color:#f2f2f5;font-size:12px">Cancel</button><button class="pill" style="height:30px;padding:0 14px;border:0;border-radius:999px;background:rgba(118,118,128,.24);color:#f2f2f5;font-size:12px">Copy sign-in link</button><div style="flex:1"></div><button onClick="{{finish}}" style="height:30px;padding:0 10px;border:0;border-radius:999px;background:transparent;color:#ff9aab;font-size:11.5px">Demo: finish in browser →</button></div>
</sc-if>
<sc-if value="{{sSigned}}" hint-placeholder-val="{{false}}">
<div style="display:flex;align-items:center;gap:12px"><span aria-hidden="true" style="width:26px;height:26px;border-radius:50%;background:rgba(48,209,88,.18);color:#6ee08f;display:flex;align-items:center;justify-content:center;font-weight:700">✓</span><div><div style="font-weight:600">Signed in as you@company.example</div><div style="font-size:11.5px;color:#a6a6ae">Policies: db-read, db-write-stage</div></div></div>
<div style="display:flex;align-items:center;gap:8px;font-size:12px;color:#d8d8de"><span style="width:7px;height:7px;border-radius:50%;background:#30d158"></span>Token valid for 7h 52m · renewed automatically while DataTrip is open</div>
<div style="display:flex;gap:8px"><button class="pill" onClick="{{signOut}}" style="height:30px;padding:0 14px;border:0;border-radius:999px;background:rgba(118,118,128,.24);color:#f2f2f5;font-size:12px">Sign out</button><div style="flex:1"></div><button onClick="{{expire}}" style="height:30px;padding:0 10px;border:0;border-radius:999px;background:transparent;color:#ff9aab;font-size:11.5px">Demo: let it expire →</button></div>
</sc-if>
<sc-if value="{{sExpired}}" hint-placeholder-val="{{false}}">
<div style="display:flex;align-items:center;gap:12px"><span aria-hidden="true" style="width:26px;height:26px;border-radius:50%;background:rgba(255,69,58,.18);color:#ff8f87;display:flex;align-items:center;justify-content:center;font-weight:700">!</span><div><div style="font-weight:600">Session expired 12 min ago</div><div style="font-size:11.5px;color:#a6a6ae">Queries on Prod PG and Payments wait for you to sign in, then retry.</div></div></div>
<button onClick="{{signIn}}" style="height:36px;border:0;border-radius:999px;background:#FF1A3C;color:#fff;font-weight:600">Sign in again</button>
</sc-if>
</div>
</sc-if>

<div style="display:flex;flex-direction:column;gap:6px"><span style="font-size:12px;color:#a6a6ae">Used by</span>
<div style="display:flex;gap:6px;flex-wrap:wrap"><span style="height:24px;padding:0 10px;border-radius:999px;background:rgba(255,255,255,.08);display:flex;align-items:center;font-size:12px">Prod PG</span><span style="height:24px;padding:0 10px;border-radius:999px;background:rgba(255,255,255,.08);display:flex;align-items:center;font-size:12px">Payments</span></div></div>
</div>
</div>
</section>
'''
JS = '''class Component extends DCLogic {
  constructor(p) { super(p); this.state = { method: 'oidc', step: 'idle', ran: true, third: false }; }
''' + JS_HELPERS + '''
  renderVals() {
    const st = this.state;
    const TH = ''' + DT_THEME + ''';
    const src = ['-- Big orders from Prod with customer data from Stage', 'SELECT o.id, o.total, u.email, u.country', 'FROM prod_pg.public.orders o', 'JOIN stage_mysql.shop.users u ON u.id = o.user_id', "WHERE o.created_at > '2026-11-01' AND o.total > 250", 'ORDER BY o.total DESC', 'LIMIT 100;'];
    const code = src.map((l, i) => ({ n: i + 1, segs: this.dtHl(l, TH) }));
    const all = [
      { key: 'pg', alias: 'prod_pg', name: 'Prod PG', dot: '#FF1A3C', soft: 'rgba(255,26,60,.14)' },
      { key: 'my', alias: 'stage_mysql', name: 'Stage MySQL', dot: '#ff9f0a', soft: 'rgba(255,159,10,.14)' },
      { key: 'pay', alias: 'payments', name: 'Payments', dot: '#c4701f', soft: 'rgba(196,112,31,.18)' }
    ];
    const attached = all.filter(a => a.key !== 'pay' || st.third).map(a => Object.assign({}, a, { detach: a.key === 'pay' ? () => this.setState({ third: false }) : () => {} }));
    const methods = [['token', 'Paste token'], ['oidc', 'OIDC'], ['file', 'Token file']].map(m => ({ name: m[1], pick: () => this.setState({ method: m[0] }), bg: st.method === m[0] ? 'rgba(255,255,255,.16)' : 'transparent', fg: st.method === m[0] ? '#fff' : '#a6a6ae', w: st.method === m[0] ? 600 : 500 }));
    const B = { idle: ['Not signed in', 'rgba(142,142,150,.18)', '#c8c8ce'], waiting: ['Signing in…', 'rgba(91,141,239,.16)', '#8fb4ff'], signed: ['Valid · 7h 52m', 'rgba(48,209,88,.14)', '#6ee08f'], expired: ['Expired', 'rgba(255,69,58,.16)', '#ff8f87'] };
    const b = st.method === 'oidc' ? B[st.step] : ['Valid · 2h 14m', 'rgba(48,209,88,.14)', '#6ee08f'];
    const go = (s) => () => this.setState({ step: s });
    return {
      tree: this.dtTree(), code, attached, canAttach: !st.third, attach: () => this.setState({ third: true }),
      run: () => this.setState({ ran: true }), ran: st.ran, notRan: !st.ran,
      plan: [
        { src: 'Prod PG', dot: '#FF1A3C', sql: "SELECT id, total, user_id FROM public.orders WHERE created_at > '2026-11-01' AND total > 250", rows: '1,204 rows', ms: '310 ms' },
        { src: 'Stage MySQL', dot: '#ff9f0a', sql: 'SELECT id, email, country FROM shop.users WHERE id IN (… 1,180 ids)', rows: '87 rows', ms: '140 ms' },
        { src: 'DataTrip', dot: '#8e8e96', sql: 'join · sort by total · limit 100 (in memory)', rows: '87 rows', ms: '12 ms' }
      ],
      hdr: [['id', '#FF1A3C'], ['total', '#FF1A3C'], ['email', '#ff9f0a'], ['country', '#ff9f0a']].map(h => ({ name: h[0], dot: h[1] })),
      rows: [['59211', '1,940.00', 'm.berg@example.com', 'SE'], ['58730', '1,212.50', 'l.moreau@example.com', 'FR'], ['59874', '988.00', 'a.novak@example.com', 'PL'], ['58102', '874.30', 'j.devries@example.com', 'NL'], ['59563', '702.15', 'k.schmidt@example.com', 'DE'], ['58977', '655.00', 's.rossi@example.com', 'IT']].map((r, i) => ({ n: i + 1, c: r })),
      footer: '87 rows · pulled 1,204 from Prod PG and 87 from Stage MySQL · 0.46 s · read-only',
      methods, isToken: st.method === 'token', isFile: st.method === 'file', isOidc: st.method === 'oidc',
      badge: b[0], badgeBg: b[1], badgeFg: b[2],
      sIdle: st.step === 'idle', sWaiting: st.step === 'waiting', sSigned: st.step === 'signed', sExpired: st.step === 'expired',
      signIn: go('waiting'), cancel: go('idle'), finish: go('signed'), signOut: go('idle'), expire: go('expired')
    };
  }
}'''
out = HEAD.format(title='DataTrip — cross-source queries and Vault OIDC sign-in', css='') + SIDEBAR.replace('{sidebar_extra}', '') + MAIN + TAIL.format(props='{"$preview":{"width":1440,"height":900}}', js=JS)
open('/home/claude/canvas/project/CrossSourceOidc.dc.html', 'w').write(out)
print(len(out))
