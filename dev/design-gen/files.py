from common import *
MAIN = '''<section style="flex:1;min-width:0;position:relative;z-index:1;display:flex;flex-direction:column;border-radius:20px;background:linear-gradient(160deg,rgba(28,26,34,.58),rgba(20,20,26,.66));backdrop-filter:blur(28px) saturate(175%);overflow:hidden;box-shadow:inset 0 1px 0 rgba(255,255,255,.06),inset 0 0 0 .5px rgba(255,255,255,.06)">
<div style="padding:20px 24px 0;display:flex;align-items:center;gap:10px">
<span style="font-size:15px;font-weight:600">SQL files</span><div style="flex:1"></div>
<div style="display:flex;padding:3px;border-radius:999px;background:rgba(118,118,128,.2)">
<sc-for list="{{scenes}}" as="s" hint-placeholder-count="4"><button class="pill" onClick="{{s.go}}" style="height:28px;padding:0 12px;border:0;border-radius:999px;font-size:12px;background:{{s.bg}};color:{{s.fg}};font-weight:{{s.w}}">{{s.label}}</button></sc-for>
</div>
</div>
<p style="margin:8px 24px 0;color:#a6a6ae;max-width:900px;line-height:20px;min-height:40px">{{caption}}</p>
<div style="flex:1;min-height:0;margin:12px 16px 16px;position:relative;display:flex;flex-direction:column;border-radius:16px;background:rgba(0,0,0,.2);box-shadow:inset 0 0 0 1px rgba(255,255,255,.05);overflow:hidden">
<div style="height:46px;flex-shrink:0;display:flex;align-items:center;gap:6px;padding:0 10px;border-bottom:1px solid rgba(255,255,255,.06)">
<span title="{{tabTip}}" style="height:30px;padding:0 12px;border-radius:999px;background:rgba(255,255,255,.13);display:flex;align-items:center;gap:7px;font-size:12.5px"><span style="color:#a6a6ae;font-size:12px">{{tabIcon}}</span>{{tabName}}<span style="height:17px;padding:0 6px;border-radius:999px;display:flex;align-items:center;font-size:10px;font-weight:600;color:#ff7088;background:rgba(255,26,60,.16)">Prod PG</span><span style="color:#ffc56b;font-size:10px">{{dirty}}</span></span>
<div style="flex:1"></div>
<div style="position:relative"><button class="pill" onClick="{{toggleMenu}}" style="height:30px;padding:0 12px;border:0;border-radius:999px;background:{{menuBtn}};color:#f2f2f5;font-size:12px">File ▾</button>
<sc-if value="{{menuOpen}}" hint-placeholder-val="{{false}}">
<div role="menu" aria-label="File" style="position:absolute;right:0;top:36px;z-index:9;width:290px;padding:6px;border-radius:12px;background:rgba(48,48,54,.97);box-shadow:inset 0 1px 0 rgba(255,255,255,.12),0 18px 50px rgba(0,0,0,.55);font-size:12.5px">
<sc-for list="{{fileMenu}}" as="i" hint-placeholder-count="9">
<sc-if value="{{i.sep}}" hint-placeholder-val="{{false}}"><div style="height:1px;margin:5px 8px;background:rgba(255,255,255,.1)"></div></sc-if>
<sc-if value="{{i.head}}" hint-placeholder-val="{{false}}"><div style="padding:4px 10px 2px;font-size:11px;color:#8e8e96">{{i.label}}</div></sc-if>
<sc-if value="{{i.item}}" hint-placeholder-val="{{true}}"><button role="menuitem" class="hov" onClick="{{i.go}}" style="width:100%;display:flex;align-items:center;gap:8px;height:28px;padding:0 10px;border:0;border-radius:7px;background:transparent;color:#f2f2f5;text-align:left"><span style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">{{i.label}}</span><span style="color:#8e8e96;font-size:11.5px">{{i.key}}</span></button></sc-if>
</sc-for>
</div>
</sc-if></div>
</div>

<sc-if value="{{banner}}" hint-placeholder-val="{{false}}">
<div style="display:flex;align-items:center;gap:10px;padding:8px 14px;background:rgba(255,159,10,.12);border-bottom:1px solid rgba(255,159,10,.25);font-size:12.5px"><span style="color:#ffc56b">!</span><span style="flex:1"><b>monthly_report.sql</b> changed on disk since you opened it.</span><button onClick="{{reload}}" style="height:26px;padding:0 12px;border:0;border-radius:999px;background:rgba(255,255,255,.16);color:#fff;font-size:12px">Reload from disk</button><button class="pill" onClick="{{keep}}" style="height:26px;padding:0 12px;border:0;border-radius:999px;background:rgba(118,118,128,.24);color:#f2f2f5;font-size:12px">Keep mine</button><button class="pill" style="height:26px;padding:0 12px;border:0;border-radius:999px;background:transparent;color:#ff9aab;font-size:12px">Compare</button></div>
</sc-if>

<div style="flex:1;min-height:0;padding:10px 0;position:relative">
<sc-for list="{{lines}}" as="ln" hint-placeholder-count="8">
<div class="mono" style="display:flex;align-items:center;height:23px;font-size:13.5px;white-space:pre"><span style="width:44px;flex-shrink:0;text-align:right;padding-right:14px;box-sizing:border-box;color:#4a4a52;font-size:12px">{{ln.n}}</span><sc-for list="{{ln.segs}}" as="s" hint-placeholder-count="4"><span style="color:{{s.c}}">{{s.t}}</span></sc-for></div>
</sc-for>

<sc-if value="{{isOpen}}" hint-placeholder-val="{{false}}">
<div style="position:absolute;inset:0;background:rgba(6,6,10,.45);display:flex;align-items:center;justify-content:center">
<div role="dialog" aria-label="Open SQL file" style="width:520px;padding:20px 22px;border-radius:20px;display:flex;flex-direction:column;gap:12px;background:rgba(40,40,46,.97);box-shadow:inset 0 1px 0 rgba(255,255,255,.12),0 30px 80px rgba(0,0,0,.6)">
<div style="font-size:15px;font-weight:600">Open monthly_report.sql</div>
<div class="mono" style="font-size:11.5px;color:#8e8e96">~/work/reports/monthly_report.sql · 4.2 KB · 6 statements</div>
<div style="font-size:12px;color:#a6a6ae">Run it against</div>
<div style="display:flex;flex-direction:column;gap:4px">
<sc-for list="{{targets}}" as="t" hint-placeholder-count="3"><button onClick="{{t.pick}}" style="display:flex;align-items:center;gap:10px;height:36px;padding:0 12px;border:0;border-radius:10px;text-align:left;background:{{t.bg}};box-shadow:{{t.ring}};color:#f2f2f5;font-size:12.5px"><span style="width:8px;height:8px;border-radius:50%;background:{{t.dot}}"></span><span style="flex:1">{{t.name}}</span><span style="font-size:11px;color:#8e8e96">{{t.note}}</span></button></sc-for>
</div>
<label style="display:flex;align-items:center;gap:8px;font-size:12px;color:#c8c8ce"><span style="width:16px;height:16px;border-radius:4px;background:#FF1A3C;color:#fff;font-size:11px;display:flex;align-items:center;justify-content:center">✓</span>Remember for this file</label>
<div style="display:flex;gap:8px;justify-content:flex-end"><button class="pill" onClick="{{closeOpen}}" style="height:32px;padding:0 14px;border:0;border-radius:999px;background:rgba(118,118,128,.24);color:#f2f2f5;font-size:12.5px">Cancel</button><button onClick="{{doOpen}}" style="height:32px;padding:0 16px;border:0;border-radius:999px;background:#FF1A3C;color:#fff;font-weight:600;font-size:12.5px">Open in a console</button></div>
</div>
</div>
</sc-if>
</div>

<sc-if value="{{isRun}}" hint-placeholder-val="{{false}}">
<div style="height:230px;flex-shrink:0;border-top:1px solid rgba(255,255,255,.07);padding:12px 16px;display:flex;flex-direction:column;gap:10px">
<div style="display:flex;align-items:center;gap:10px"><span style="font-weight:600">Running seed_shop.sql on Stage MySQL · shop</span><span style="color:#8e8e96;font-size:12px">12.4 MB · 18,240 statements</span><div style="flex:1"></div><button class="pill" style="height:28px;padding:0 12px;border:0;border-radius:999px;background:rgba(255,69,58,.18);color:#ff8f87;font-size:12px">Stop</button></div>
<div style="height:6px;border-radius:999px;background:rgba(255,255,255,.1);overflow:hidden"><div style="width:{{runPct}};height:100%;background:#FF1A3C;border-radius:999px"></div></div>
<div style="display:flex;gap:18px;font-size:12px;color:#c8c8ce"><span>{{runDone}}</span><span style="color:#6ee08f">✓ {{runOk}} ok</span><span style="color:#ff8f87">✕ 2 failed</span><span style="color:#8e8e96">1 min 12 s · about 40 s left</span></div>
<div class="mono" style="flex:1;min-height:0;overflow:hidden;padding:8px 10px;border-radius:10px;background:rgba(0,0,0,.25);font-size:11.5px;line-height:18px;color:#c8c8ce"><div><span style="color:#ff8f87">✕ line 4 812</span> INSERT INTO users … — Duplicate entry '1042' for key 'PRIMARY'</div><div><span style="color:#ff8f87">✕ line 9 377</span> INSERT INTO orders … — Cannot add or update a child row (foreign key)</div><div style="color:#8e8e96">Options: ☐ stop on first error · ☑ one transaction per 500 statements · ☐ run in a single transaction</div></div>
</div>
</sc-if>
</div>
</section>
'''
JS = '''class Component extends DCLogic {
  constructor(p) { super(p); this.state = { scene: 'save', saved: false, menu: true, target: 'pg', opened: false, reloaded: false, pct: 62 }; }
''' + JS_HELPERS + '''
  renderVals() {
    const st = this.state; const TH = ''' + DT_THEME + ''';
    const sceneList = [['save', 'Save console as .sql'], ['open', 'Open a .sql file'], ['run', 'Run a SQL file'], ['changed', 'Changed on disk']];
    const scenes = sceneList.map(s => ({ label: s[1], bg: st.scene === s[0] ? 'rgba(255,255,255,.16)' : 'transparent', fg: st.scene === s[0] ? '#fff' : '#a6a6ae', w: st.scene === s[0] ? 600 : 500, go: () => this.setState({ scene: s[0], menu: s[0] === 'save', saved: false, opened: false, reloaded: false }) }));
    const captions = {
      save: 'File ▾ in the console (and the app menu / ⌘K): Save ⌘S, Save as… ⇧⌘S, Export the console (or just the selection) as a .sql file. After saving, the tab is named after the file, shows ● for unsaved changes, and ⌘S writes back to it. Click “Save as…”.',
      open: 'Open ⌘O (or drag a .sql file onto the window): DataTrip asks which data source and database to use — remembered per file — and opens it in a console. Recent files are in File ▾ and ⌘K.',
      run: 'Run a SQL file… on a data source executes a whole script (seed data, a dump) without loading it into the editor: progress, failures with line numbers, stop on first error or keep going, optional transactions. Good for files of any size.',
      changed: 'A file edited outside DataTrip (git pull, another editor) shows a banner: reload from disk, keep your version, or compare both.'
    };
    const src = st.scene === 'run' ? ['-- seed_shop.sql (not loaded into the editor: it is 12 MB)', ''] : ['-- Monthly revenue report', 'SELECT date_trunc(\\'month\\', o.created_at) AS month,', '       SUM(o.total) AS revenue', 'FROM shop.public.orders o', "WHERE o.status = 'paid'", 'GROUP BY 1', 'ORDER BY 1 DESC;'];
    const lines = src.map((l, i) => ({ n: i + 1, segs: this.dtHl(l, TH) }));
    const isFile = (st.scene === 'save' && st.saved) || st.scene === 'changed' || (st.scene === 'open' && st.opened);
    const k = (lbl, key, go) => ({ item: true, sep: false, head: false, label: lbl, key: key || '', go: go || (() => {}) });
    const fileMenu = [k('Save', '⌘S', () => this.setState({ saved: true, menu: false })), k('Save as…', '⇧⌘S', () => this.setState({ saved: true, menu: false })), k('Export selection as .sql…', ''), { sep: true, item: false, head: false }, k('Open SQL file…', '⌘O', () => this.setState({ scene: 'open', menu: false })), k('Run SQL file on a data source…', '', () => this.setState({ scene: 'run', menu: false })), { sep: true, item: false, head: false }, { head: true, sep: false, item: false, label: 'Recent files' }, k('monthly_report.sql — ~/work/reports', ''), k('fix_orders_2026_11.sql — ~/work/tickets', '')];
    const targets = [['pg', 'Prod PG · shop', '#FF1A3C', 'last used with this file'], ['my', 'Stage MySQL · shop', '#ff9f0a', ''], ['none', 'Choose later', '#6e6e76', 'open without a data source']].map(t => ({ name: t[1], dot: t[2], note: t[3], pick: () => this.setState({ target: t[0] }), bg: st.target === t[0] ? 'rgba(255,255,255,.1)' : 'rgba(255,255,255,.04)', ring: st.target === t[0] ? 'inset 0 0 0 1.5px #FF1A3C' : 'none' }));
    const done = Math.round(18240 * st.pct / 100);
    return {
      scenes, caption: captions[st.scene], tree: this.dtTree(), lines,
      tabIcon: isFile ? '▤' : '›_', tabName: isFile ? 'monthly_report.sql' : 'console · shop', tabTip: isFile ? '~/work/reports/monthly_report.sql — Prod PG' : 'console · shop — Prod PG',
      dirty: st.scene === 'changed' && !st.reloaded ? '●' : '',
      menuOpen: st.scene === 'save' && st.menu, toggleMenu: () => this.setState({ menu: !st.menu }), menuBtn: st.menu ? 'rgba(255,255,255,.2)' : 'rgba(118,118,128,.24)', fileMenu,
      isOpen: st.scene === 'open' && !st.opened, targets, closeOpen: () => this.setState({ scene: 'save', menu: false }), doOpen: () => this.setState({ opened: true }),
      isRun: st.scene === 'run', runPct: st.pct + '%', runDone: done.toLocaleString('en-US') + ' / 18,240 statements', runOk: (done - 2).toLocaleString('en-US'),
      banner: st.scene === 'changed' && !st.reloaded, reload: () => this.setState({ reloaded: true }), keep: () => this.setState({ reloaded: true })
    };
  }
}'''
out = HEAD.format(title='DataTrip — SQL files: save, open, export, run', css='') + SIDEBAR.replace('{sidebar_extra}', '') + MAIN + TAIL.format(props='{"$preview":{"width":1440,"height":900}}', js=JS)
open('/home/claude/canvas/project/SqlFiles.dc.html', 'w').write(out)
print(len(out))
