from common import *
MAIN = '''<section style="flex:1;min-width:0;position:relative;z-index:1;display:flex;flex-direction:column;border-radius:20px;background:linear-gradient(160deg,rgba(28,26,34,.58),rgba(20,20,26,.66));backdrop-filter:blur(28px) saturate(175%);overflow:hidden;box-shadow:inset 0 1px 0 rgba(255,255,255,.06),inset 0 0 0 .5px rgba(255,255,255,.06)">
<div style="padding:20px 24px 0;display:flex;align-items:center;gap:10px">
<span style="font-size:15px;font-weight:600">Result grid: borders and pagination</span><div style="flex:1"></div>
<div style="display:flex;padding:3px;border-radius:999px;background:rgba(118,118,128,.2)">
<sc-for list="{{scenes}}" as="s" hint-placeholder-count="3"><button class="pill" onClick="{{s.go}}" style="height:28px;padding:0 12px;border:0;border-radius:999px;font-size:12px;background:{{s.bg}};color:{{s.fg}};font-weight:{{s.w}}">{{s.label}}</button></sc-for>
</div>
</div>
<p style="margin:8px 24px 0;color:#a6a6ae;max-width:880px;line-height:20px;min-height:40px">{{caption}}</p>

<div style="flex:1;min-height:0;margin:12px 16px 16px;display:flex;flex-direction:column;border-radius:16px;background:rgba(0,0,0,.2);box-shadow:inset 0 0 0 1px rgba(255,255,255,.05);overflow:hidden">
<div class="mono" style="padding:10px 0 8px;font-size:13.5px;line-height:23px;border-bottom:1px solid rgba(255,255,255,.07)">
<sc-for list="{{code}}" as="ln" hint-placeholder-count="3"><div style="display:flex;white-space:pre"><span style="width:44px;text-align:right;padding-right:16px;box-sizing:border-box;color:#4a4a52;font-size:12px">{{ln.n}}</span><sc-for list="{{ln.segs}}" as="s" hint-placeholder-count="4"><span style="color:{{s.c}}">{{s.t}}</span></sc-for></div></sc-for>
</div>

<div style="height:44px;flex-shrink:0;display:flex;align-items:center;gap:8px;padding:0 12px;border-bottom:1px solid rgba(255,255,255,.06)">
<span style="height:28px;padding:0 12px;border-radius:999px;background:rgba(255,255,255,.12);display:flex;align-items:center;font-size:12px;font-weight:600">orders</span>
<label style="display:flex;align-items:center;gap:6px;height:28px;width:200px;padding:0 10px;border-radius:999px;background:rgba(118,118,128,.2);font-size:12px"><span style="color:#ff7088;font-weight:600" class="mono">WHERE</span><input aria-label="WHERE" class="mono" placeholder="status = 'paid'" style="border:0;background:transparent;outline:0;font-size:12px;width:100%;color:#f2f2f5"></label>
<label style="display:flex;align-items:center;gap:6px;height:28px;width:170px;padding:0 10px;border-radius:999px;background:rgba(118,118,128,.2);font-size:12px"><span style="color:#ff7088;font-weight:600" class="mono">ORDER BY</span><input aria-label="ORDER BY" class="mono" placeholder="id DESC" style="border:0;background:transparent;outline:0;font-size:12px;width:100%;color:#f2f2f5"></label>
<div style="flex:1"></div>

<div style="display:flex;align-items:center;gap:2px;height:30px;padding:0 3px;border-radius:999px;background:rgba(118,118,128,.2)">
<button aria-label="First page" class="pill" onClick="{{first}}" style="width:28px;height:24px;border:0;border-radius:999px;background:transparent;color:{{prevFg}};font-size:11px">|◀</button>
<button aria-label="Previous page" class="pill" onClick="{{prev}}" style="width:28px;height:24px;border:0;border-radius:999px;background:transparent;color:{{prevFg}};font-size:11px">◀</button>
<span style="padding:0 8px;font-size:12px;white-space:nowrap"><b style="font-weight:600">{{range}}</b><span style="color:#a6a6ae"> of {{total}}</span></span>
<sc-if value="{{unknown}}" hint-placeholder-val="{{false}}"><button class="pill" onClick="{{countRows}}" style="height:24px;padding:0 9px;border:0;border-radius:999px;background:rgba(255,26,60,.18);color:#ff9aab;font-size:11.5px">Count rows</button></sc-if>
<button aria-label="Next page" class="pill" onClick="{{next}}" style="width:28px;height:24px;border:0;border-radius:999px;background:transparent;color:{{nextFg}};font-size:11px">▶</button>
<button aria-label="Last page" class="pill" onClick="{{last}}" style="width:28px;height:24px;border:0;border-radius:999px;background:transparent;color:{{nextFg}};font-size:11px">▶|</button>
</div>
<div style="position:relative">
<button class="pill" onClick="{{togglePs}}" style="height:30px;padding:0 12px;border:0;border-radius:999px;background:rgba(118,118,128,.24);color:#f2f2f5;font-size:12px">{{psLabel}} / page ▾</button>
<sc-if value="{{psOpen}}" hint-placeholder-val="{{false}}">
<div role="menu" aria-label="Page size" style="position:absolute;right:0;top:36px;z-index:8;width:150px;padding:6px;border-radius:12px;background:rgba(48,48,54,.95);box-shadow:inset 0 1px 0 rgba(255,255,255,.12),0 18px 50px rgba(0,0,0,.55)">
<sc-for list="{{psOpts}}" as="o" hint-placeholder-count="4"><button role="menuitemradio" class="hov" onClick="{{o.pick}}" style="width:100%;display:flex;gap:8px;height:28px;padding:0 8px;border:0;border-radius:8px;text-align:left;align-items:center;background:transparent;color:#f2f2f5;font-size:12.5px"><span style="width:12px;color:#FF1A3C">{{o.check}}</span>{{o.name}}</button></sc-for>
</div>
</sc-if>
</div>
<button class="pill" aria-label="Refresh" style="width:30px;height:30px;border:0;border-radius:999px;background:rgba(118,118,128,.24);color:#f2f2f5">⟳</button>
<button class="pill" style="height:30px;padding:0 12px;border:0;border-radius:999px;background:rgba(118,118,128,.24);color:#f2f2f5;font-size:12px">Export…</button>
</div>

<div class="mono" style="flex:1;min-height:0;overflow:hidden;font-size:12.5px;position:relative">
<div style="display:grid;grid-template-columns:{{cols}};height:30px;align-items:stretch;background:rgba(40,40,46,.9);box-shadow:inset 0 -1px 0 {{headLine}}">
<span style="display:flex;align-items:center;justify-content:flex-end;padding-right:10px;color:#4a4a52;box-shadow:{{vline}}">#</span>
<sc-for list="{{headers}}" as="h" hint-placeholder-count="7"><span style="display:flex;align-items:center;gap:6px;padding:0 10px;font-family:Inter,sans-serif;font-size:12px;font-weight:600;color:#e8e8ec;box-shadow:{{h.vl}}">{{h.name}}<span style="font-family:JetBrains Mono,monospace;font-weight:400;font-size:10.5px;color:#6e6e76">{{h.type}}</span></span></sc-for>
</div>
<sc-for list="{{rows}}" as="r" hint-placeholder-count="14">
<div style="display:grid;grid-template-columns:{{cols}};height:28px;align-items:stretch;box-shadow:inset 0 -1px 0 {{rowLine}};background:{{r.bg}}">
<span style="display:flex;align-items:center;justify-content:flex-end;padding-right:10px;color:#5a5a62;font-size:11.5px;box-shadow:{{vline}}">{{r.n}}</span>
<sc-for list="{{r.cells}}" as="c" hint-placeholder-count="7"><span style="display:flex;align-items:center;padding:0 10px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;color:{{c.fg}};justify-content:{{c.j}};box-shadow:{{c.vl}}">{{c.v}}</span></sc-for>
</div>
</sc-for>
</div>
<div style="height:32px;flex-shrink:0;display:flex;align-items:center;gap:14px;padding:0 14px;font-size:11.5px;color:#8e8e96;border-top:1px solid rgba(255,255,255,.06)"><span>{{footer}}</span><div style="flex:1"></div><sc-if value="{{types}}" hint-placeholder-val="{{true}}"><span class="mono" style="display:flex;gap:10px;font-size:11px"><span style="color:#ffc56b">number</span><span style="color:#8fd9a8">date/time</span><span style="color:#c99bff">boolean</span><span style="color:#8fb4ff">key</span><span style="color:#e8e8ec">text</span><span style="color:#6e6e76">NULL</span></span></sc-if><span>Page {{page}} of {{pages}}</span></div>
</div>
</section>
'''
JS = '''class Component extends DCLogic {
  constructor(p) { super(p); this.state = { scene: 'borders', page: 1, ps: 500, borders: true, types: true, unknown: false, psOpen: false, sel: 3 }; }
''' + JS_HELPERS + '''
  renderVals() {
    const st = this.state;
    const TH = ''' + DT_THEME + ''';
    const sceneList = [['borders', 'Borders on'], ['plain', 'Borders off'], ['mono', 'Type colors off'], ['unknown', 'Total unknown']];
    const scenes = sceneList.map(s => ({ label: s[1], bg: st.scene === s[0] ? 'rgba(255,255,255,.16)' : 'transparent', fg: st.scene === s[0] ? '#fff' : '#a6a6ae', w: st.scene === s[0] ? 600 : 500, go: () => this.setState({ scene: s[0], borders: s[0] !== 'plain', types: s[0] !== 'mono', unknown: s[0] === 'unknown', page: 1 }) }));
    const captions = {
      borders: 'Hairline borders between rows and columns, a sticky header with a firmer bottom line and a row-number gutter, so wide results stay readable. The pager sits in the result toolbar: first, previous, the range, next, last, and the page size. Try ◀ ▶ and the page-size menu. Values are colored by type: numbers, dates, booleans, keys, text, NULL.',
      mono: 'Type colors off: every value in the text color, NULL still dimmed. Both switches live in Settings › Results grid.',
      plain: 'The same grid with borders off (Settings › Results grid). Row lines only, closer to today’s look.',
      unknown: 'When the total isn’t known yet, the range reads “of 500+”. Count rows runs COUNT(*) in the background, or turn on “Count total rows” in Settings to always show it.'
    };
    const total = 12431; const ps = st.ps === 0 ? total : st.ps;
    const pages = Math.ceil(total / ps); const page = Math.min(st.page, pages);
    const from = (page - 1) * ps + 1; const to = Math.min(page * ps, total);
    const fmt = (n) => n.toLocaleString('en-US');
    const vl = st.borders ? 'inset -1px 0 0 rgba(255,255,255,.07)' : 'none';
    const headers = [['id', 'int8'], ['user_id', 'int8'], ['status', 'text'], ['total', 'numeric'], ['is_gift', 'bool'], ['country', 'text'], ['created_at', 'timestamptz']].map(h => ({ name: h[0], type: h[1], vl: vl }));
    const statuses = ['paid', 'paid', 'refunded', 'paid', 'pending', 'paid', 'cancelled'];
    const countries = ['DE', 'NL', 'FR', 'SE', 'ES', 'IT', 'PL', 'AT'];
    const rows = [];
    for (let i = 0; i < 15; i++) {
      const n = from + i; if (n > to) break;
      const id = 60000 - n; const s = statuses[n % 7];
      const tot = ((n * 7919) % 40000) / 100 + 5;
      const day = 25 - (Math.floor(n / 40) % 25); const hh = String((n * 7) % 24).padStart(2, '0'); const mm = String((n * 13) % 60).padStart(2, '0');
      const cells = [[String(id), '#e8e8ec', 'flex-end'], [String(1000 + (n * 37) % 9000), '#8fb4ff', 'flex-end'], [s, s === 'refunded' || s === 'cancelled' ? '#ff8f87' : (s === 'pending' ? '#ffc56b' : '#e8e8ec'), 'flex-start'], [tot.toFixed(2), '#ffc56b', 'flex-end'], [n % 6 === 2 ? 'true' : 'false', '#c99bff', 'flex-start'], [n % 9 === 4 ? 'NULL' : countries[n % 8], n % 9 === 4 ? '#6e6e76' : '#e8e8ec', 'flex-start'], ['2026-11-' + String(day).padStart(2, '0') + ' ' + hh + ':' + mm, '#8fd9a8', 'flex-start']].map(c => ({ v: c[0], fg: st.types || c[0] === 'NULL' ? c[1] : '#e8e8ec', j: c[2], vl: vl }));
      rows.push({ n: fmt(n), cells: cells, bg: i === st.sel ? 'rgba(255,26,60,.13)' : 'transparent' });
    }
    const go = (p) => () => this.setState({ page: Math.max(1, Math.min(pages, p)) });
    const unknownNow = st.unknown;
    const code = ['SELECT *', 'FROM shop.public.orders', 'ORDER BY id DESC;'].map((l, i) => ({ n: i + 1, segs: this.dtHl(l, TH) }));
    return {
      scenes, caption: captions[st.scene], tree: this.dtTree(), code,
      cols: '64px 96px 96px 110px 104px 92px 92px minmax(0,1fr)',
      headLine: st.borders ? 'rgba(255,255,255,.16)' : 'rgba(255,255,255,.1)', rowLine: st.borders ? 'rgba(255,255,255,.06)' : 'rgba(255,255,255,.035)', vline: vl,
      headers, rows,
      range: fmt(from) + '–' + fmt(to), total: unknownNow ? fmt(to) + '+' : fmt(total), unknown: unknownNow, countRows: () => this.setState({ unknown: false, scene: 'borders' }),
      first: go(1), prev: go(page - 1), next: go(page + 1), last: go(unknownNow ? page + 1 : pages),
      prevFg: page > 1 ? '#f2f2f5' : '#5a5a62', nextFg: page < pages ? '#f2f2f5' : '#5a5a62',
      psLabel: st.ps === 0 ? 'All' : fmt(st.ps), psOpen: st.psOpen, togglePs: () => this.setState({ psOpen: !st.psOpen }),
      psOpts: [[100, '100'], [500, '500'], [1000, '1,000'], [0, 'All (careful)']].map(o => ({ name: o[1], check: st.ps === o[0] ? '✓' : '', pick: () => this.setState({ ps: o[0], page: 1, psOpen: false }) })),
      footer: unknownNow ? 'Fetched ' + fmt(to - from + 1) + ' rows in 41 ms · more available' : 'Fetched ' + fmt(to - from + 1) + ' rows in 41 ms · ' + fmt(total) + ' total',
      types: st.types, page: String(page), pages: unknownNow ? '?' : fmt(pages)
    };
  }
}'''
out = HEAD.format(title='DataTrip — result grid borders and pagination', css='') + SIDEBAR.replace('{sidebar_extra}', '') + MAIN + TAIL.format(props='{"$preview":{"width":1440,"height":900}}', js=JS)
open('/home/claude/canvas/project/ResultsGrid.dc.html', 'w').write(out)
print(len(out))
