from common import *
MAIN = '''<section style="flex:1;min-width:0;position:relative;z-index:1;display:flex;flex-direction:column;border-radius:20px;background:linear-gradient(160deg,rgba(28,26,34,.58),rgba(20,20,26,.66));backdrop-filter:blur(28px) saturate(175%);overflow:hidden;box-shadow:inset 0 1px 0 rgba(255,255,255,.06),inset 0 0 0 .5px rgba(255,255,255,.06)">
<div style="padding:20px 24px 0;display:flex;align-items:center;gap:10px">
<span style="font-size:15px;font-weight:600">In-app updates</span><div style="flex:1"></div>
<div style="display:flex;padding:3px;border-radius:999px;background:rgba(118,118,128,.2)">
<sc-for list="{{scenes}}" as="s" hint-placeholder-count="4"><button class="pill" onClick="{{s.go}}" style="height:28px;padding:0 12px;border:0;border-radius:999px;font-size:12px;background:{{s.bg}};color:{{s.fg}};font-weight:{{s.w}}">{{s.label}}</button></sc-for>
</div>
</div>
<p style="margin:8px 24px 0;color:#a6a6ae;max-width:900px;line-height:20px;min-height:40px">{{caption}}</p>
<div style="flex:1;min-height:0;margin:12px 16px 16px;position:relative;border-radius:16px;background:rgba(0,0,0,.2);box-shadow:inset 0 0 0 1px rgba(255,255,255,.05);overflow:hidden">
<div style="height:46px;display:flex;align-items:center;gap:6px;padding:0 10px;border-bottom:1px solid rgba(255,255,255,.06)"><span style="height:30px;padding:0 12px;border-radius:999px;background:rgba(255,255,255,.13);display:flex;align-items:center;gap:7px;font-size:12.5px">orders · shop<span style="height:17px;padding:0 6px;border-radius:999px;display:flex;align-items:center;font-size:10px;font-weight:600;color:#ff7088;background:rgba(255,26,60,.16)">Prod PG</span></span></div>
<div class="mono" style="padding:14px 22px;font-size:13px;line-height:23px;color:#6e6e76;white-space:pre">SELECT o.id, o.total, o.created_at
FROM shop.public.orders o
WHERE o.status = 'paid'
ORDER BY o.created_at DESC;</div>

<sc-if value="{{showCard}}" hint-placeholder-val="{{true}}">
<div role="status" style="position:absolute;right:18px;bottom:18px;width:380px;padding:16px;border-radius:18px;background:rgba(44,43,50,.96);box-shadow:inset 0 1px 0 rgba(255,255,255,.12),inset 0 0 0 .5px rgba(255,255,255,.08),0 20px 60px rgba(0,0,0,.55);display:flex;flex-direction:column;gap:10px">
<div style="display:flex;align-items:center;gap:10px"><svg width="26" height="26" viewBox="0 0 64 64" fill="none" aria-hidden="true"><path d="M14.95 52.23V6.98H31.75A22.62 22.62 0 0 1 36.46 51.74" stroke="#FF1A3C" stroke-width="9.6" stroke-linecap="round" stroke-linejoin="round"/><circle cx="14.95" cy="52.23" r="6.8" stroke="#FF1A3C" stroke-width="5.7"/></svg><div style="flex:1"><div style="font-weight:600">{{cardTitle}}</div><div style="font-size:11.5px;color:#a6a6ae">{{cardSub}}</div></div><button aria-label="Dismiss" onClick="{{later}}" style="width:24px;height:24px;border:0;border-radius:50%;background:transparent;color:#8e8e96">✕</button></div>
<sc-if value="{{isAvail}}" hint-placeholder-val="{{true}}">
<ul style="margin:0;padding-left:18px;font-size:12px;color:#d8d8de;line-height:18px"><li>Cross-source queries as source.database.table</li><li>OpenCode as an AI provider</li><li>Fixes for closing tabs in the side rail</li></ul>
<div style="display:flex;gap:8px"><button onClick="{{download}}" style="height:32px;padding:0 16px;border:0;border-radius:999px;background:#FF1A3C;color:#fff;font-weight:600;font-size:12.5px">Update now</button><button class="pill" onClick="{{later}}" style="height:32px;padding:0 14px;border:0;border-radius:999px;background:rgba(118,118,128,.24);color:#f2f2f5;font-size:12.5px">Later</button><div style="flex:1"></div><span style="align-self:center;font-size:11.5px;color:#ff9aab">Full release notes ↗</span></div>
</sc-if>
<sc-if value="{{isDown}}" hint-placeholder-val="{{false}}">
<div style="height:6px;border-radius:999px;background:rgba(255,255,255,.1);overflow:hidden"><div style="width:{{pct}};height:100%;border-radius:999px;background:#FF1A3C"></div></div>
<div style="display:flex;font-size:11.5px;color:#a6a6ae"><span>{{progress}}</span><div style="flex:1"></div><button onClick="{{finish}}" style="border:0;background:transparent;color:#ff9aab;font-size:11.5px">Demo: finish →</button></div>
</sc-if>
<sc-if value="{{isReady}}" hint-placeholder-val="{{false}}">
<div style="font-size:12px;color:#d8d8de;line-height:18px">Your tabs and their SQL come back after the restart. A running query or an open transaction is asked about first.</div>
<div style="display:flex;gap:8px"><button style="height:32px;padding:0 16px;border:0;border-radius:999px;background:#FF1A3C;color:#fff;font-weight:600;font-size:12.5px">Restart DataTrip</button><button class="pill" onClick="{{later}}" style="height:32px;padding:0 14px;border:0;border-radius:999px;background:rgba(118,118,128,.24);color:#f2f2f5;font-size:12.5px">On next launch</button></div>
</sc-if>
</div>
</sc-if>

<sc-if value="{{isSettings}}" hint-placeholder-val="{{false}}">
<div style="position:absolute;inset:0;background:rgba(6,6,10,.5);display:flex;align-items:center;justify-content:center">
<div role="dialog" aria-label="Settings — Updates" style="width:700px;padding:22px 26px;border-radius:22px;display:flex;flex-direction:column;gap:12px;background:rgba(34,33,40,.95);box-shadow:inset 0 1px 0 rgba(255,255,255,.1),0 30px 90px rgba(0,0,0,.6)">
<div style="font-size:16px;font-weight:600">Settings › Updates</div>
<div style="display:flex;align-items:center;gap:14px;padding:14px 16px;border-radius:14px;background:rgba(255,255,255,.05)"><div style="flex:1"><div style="font-size:13px">DataTrip 0.4.1</div><div style="font-size:11.5px;color:#8e8e96;margin-top:2px">{{checkLine}}</div></div><button onClick="{{check}}" style="height:32px;padding:0 14px;border:0;border-radius:999px;background:rgba(118,118,128,.3);color:#f2f2f5;font-size:12.5px">{{checkBtn}}</button></div>
<sc-for list="{{rows}}" as="r" hint-placeholder-count="3"><div style="display:flex;align-items:center;gap:14px;min-height:46px;padding:6px 16px;border-radius:12px;background:rgba(255,255,255,.04)"><div style="flex:1"><div style="font-size:13px">{{r.name}}</div><div style="font-size:11.5px;color:#8e8e96;margin-top:2px">{{r.sub}}</div></div><button aria-label="{{r.name}}" onClick="{{r.toggle}}" style="width:44px;height:26px;border:0;border-radius:999px;padding:3px;display:flex;justify-content:{{r.j}};background:{{r.bg}}"><span style="width:20px;height:20px;border-radius:50%;background:#fff"></span></button></div></sc-for>
<div style="font-size:11.5px;color:#8e8e96;line-height:17px">Updates come from the project’s GitHub releases and are verified with DataTrip’s signing key before they are installed. Also in Help › Check for updates… and the ⌘K palette.</div>
</div>
</div>
</sc-if>
</div>
</section>
'''
JS = '''class Component extends DCLogic {
  constructor(p) { super(p); this.state = { scene: 'avail', pct: 38, checked: 'idle', auto: true, bg: false, pre: false }; }
''' + JS_HELPERS + '''
  renderVals() {
    const st = this.state;
    const sceneList = [['avail', 'Update available'], ['down', 'Downloading'], ['ready', 'Ready to restart'], ['settings', 'Settings › Updates']];
    const scenes = sceneList.map(s => ({ label: s[1], bg: st.scene === s[0] ? 'rgba(255,255,255,.16)' : 'transparent', fg: st.scene === s[0] ? '#fff' : '#a6a6ae', w: st.scene === s[0] ? 600 : 500, go: () => this.setState({ scene: s[0] }) }));
    const captions = {
      avail: 'On launch (and once a day while open) DataTrip checks GitHub for a newer release. If there is one, a small card in the corner shows the version and what is new. Nothing installs without you.',
      down: 'Update now downloads in the background; you keep working. The download is verified with DataTrip’s signing key.',
      ready: 'When it is ready: Restart now, or let it install on the next launch. Tabs and their SQL are restored after the restart.',
      settings: 'Settings › Updates: current version, Check for updates, and whether to check automatically, download in the background, or include pre-releases.'
    };
    const titles = { avail: ['DataTrip 0.4.2 is available', 'You have 0.4.1 · released today'], down: ['Downloading DataTrip 0.4.2…', 'You can keep working'], ready: ['DataTrip 0.4.2 is ready', 'Restart to finish updating'] };
    const t = titles[st.scene] || titles.avail;
    const sw = (k) => ({ toggle: () => this.setState({ [k]: !st[k] }), j: st[k] ? 'flex-end' : 'flex-start', bg: st[k] ? '#30d158' : 'rgba(118,118,128,.4)' });
    return {
      scenes, caption: captions[st.scene], tree: this.dtTree(),
      showCard: st.scene !== 'settings', isAvail: st.scene === 'avail', isDown: st.scene === 'down', isReady: st.scene === 'ready', isSettings: st.scene === 'settings',
      cardTitle: t[0], cardSub: t[1], pct: st.pct + '%', progress: st.pct + '% · ' + (32.1 * st.pct / 100).toFixed(1) + ' / 32.1 MB',
      download: () => this.setState({ scene: 'down' }), finish: () => this.setState({ scene: 'ready' }), later: () => this.setState({ scene: 'settings' }),
      check: () => this.setState({ checked: st.checked === 'idle' ? 'checking' : 'found' }),
      checkBtn: st.checked === 'checking' ? 'Checking…' : 'Check for updates',
      checkLine: st.checked === 'found' ? '0.4.2 is available — the card shows it' : (st.checked === 'checking' ? 'Checking GitHub releases…' : 'Last checked today 09:12 · you’re up to date'),
      rows: [
        Object.assign({ name: 'Check for updates automatically', sub: 'On launch and once a day while DataTrip is open' }, sw('auto')),
        Object.assign({ name: 'Download updates in the background', sub: 'Then only a restart is needed; off = ask first' }, sw('bg')),
        Object.assign({ name: 'Include pre-releases', sub: 'Get beta versions before they are final' }, sw('pre'))
      ]
    };
  }
}'''
out = HEAD.format(title='DataTrip — in-app updates', css='') + SIDEBAR.replace('{sidebar_extra}', '') + MAIN + TAIL.format(props='{"$preview":{"width":1440,"height":900}}', js=JS)
open('/home/claude/canvas/project/Updates.dc.html', 'w').write(out)
print(len(out))
