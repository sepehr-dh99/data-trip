# Shared scaffolding for boards AB (SmartEditor) and AC (Performance): the owner's payment data sources in the
# explorer, a faithful console sheet (floating capsule, gutter ▶, CodeMirror-style lines, floating status pill) and
# the "Preview" strip of board-only toggles.
from kit import *  # HEAD, SIDEBAR, TAIL, JS_HELPERS, JS_KIT, CHK, SW, SEGCTL, BTN, BTN_PRI, POP

MENU_BG = 'border-radius:12px;background:#2f2f35;box-shadow:inset 0 1px 0 rgba(255,255,255,.12),inset 0 0 0 .5px rgba(255,255,255,.08),0 16px 40px rgba(0,0,0,.45)'
CARD = 'border-radius:14px;background:#2c2b32;box-shadow:inset 0 1px 0 rgba(255,255,255,.12),inset 0 0 0 .5px rgba(255,255,255,.08),0 18px 50px rgba(0,0,0,.55)'

# Board-only toggles (not part of the app UI): a dashed strip at the top of the stage.
def PREVIEW(groups):
    """groups: list of (label, listhole)."""
    out = '<div style="height:38px;flex-shrink:0;display:flex;align-items:center;gap:8px;padding:0 12px;border-bottom:1px dashed rgba(255,255,255,.1);font-size:11px;color:#6e6e76;overflow:hidden;white-space:nowrap"><span style="font-weight:600;letter-spacing:.06em;text-transform:uppercase;font-size:10px">Preview</span>'
    for label, hole in groups:
        out += ('<span style="margin-left:6px">' + label + '</span><div style="display:flex;gap:4px"><sc-for list="{{' + hole + '}}" as="o" hint-placeholder-count="3"><button class="pill" onClick="{{o.pick}}" style="height:24px;padding:0 9px;border:0;border-radius:999px;font-size:11px;background:{{o.bg}};color:{{o.fg}};font-weight:{{o.w}}">{{o.label}}</button></sc-for></div>')
    return out + '</div>'


# The floating capsule: tabs | controls (Ask AI, Run / Cancel, Run all, Explain, Sources, Tx, Results).
CAPSULE = '''<div style="position:absolute;top:10px;left:12px;right:12px;z-index:6;display:flex;justify-content:center;pointer-events:none">
<div style="pointer-events:auto;min-width:0;max-width:100%;display:flex;align-items:center;gap:6px;padding:6px;border-radius:999px;background:rgba(48,48,54,.72);backdrop-filter:blur(24px) saturate(160%);box-shadow:inset 0 1px 0 rgba(255,255,255,.12),inset 0 0 0 .5px rgba(255,255,255,.08),0 8px 28px rgba(0,0,0,.45);white-space:nowrap">
<sc-for list="{{capTabs}}" as="t" hint-placeholder-count="2"><span style="display:flex;align-items:center;gap:7px;height:32px;padding:0 12px;border-radius:999px;background:{{t.bg}};box-shadow:{{t.rim}};color:{{t.fg}};font-weight:{{t.w}};font-size:13px"><span style="width:7px;height:7px;border-radius:50%;background:{{t.dot}}"></span>{{t.name}}<span style="color:#8e8e96;font-weight:400;font-size:12px">{{t.db}}</span></span></sc-for>
<sc-if value="{{capControls}}" hint-placeholder-val="{{true}}">
<span style="width:1px;height:20px;background:rgba(255,255,255,.1)"></span>
<span style="display:inline-flex;align-items:center;gap:6px;height:32px;padding:0 12px;border-radius:999px;color:#f2f2f5;font-weight:500"><span style="color:#ff7088">✦</span>Ask AI</span>
<sc-if value="{{capIdle}}" hint-placeholder-val="{{true}}"><span style="display:inline-flex;align-items:center;gap:6px;height:32px;padding:0 14px;border-radius:999px;background:#FF1A3C;color:#fff;font-weight:600;box-shadow:0 4px 16px rgba(255,26,60,.35)"><span style="font-size:9px">▶</span>Run</span></sc-if>
<sc-if value="{{capRunning}}" hint-placeholder-val="{{false}}"><span style="display:inline-flex;align-items:center;gap:6px;height:32px;padding:0 14px 0 12px;border-radius:999px;background:rgba(255,255,255,.12);box-shadow:inset 0 1px 0 rgba(255,255,255,.08);color:#f2f2f5;font-weight:600"><span style="width:9px;height:9px;border-radius:2px;background:#ff7088"></span>Cancel</span></sc-if>
<span title="Run all" style="display:inline-flex;align-items:center;justify-content:center;width:32px;height:32px;border-radius:999px;color:#c8c8d0;font-size:11px;opacity:{{capDim}}">▶▶</span>
<span style="display:inline-flex;align-items:center;height:32px;padding:0 12px;border-radius:999px;color:#f2f2f5;font-weight:500;opacity:{{capDim}}">Explain</span>
<span title="Sources" style="display:inline-flex;align-items:center;justify-content:center;width:32px;height:32px;border-radius:999px;color:#c8c8d0">◫</span>
<span style="display:inline-flex;align-items:center;gap:4px;height:32px;padding:0 12px;border-radius:999px;background:rgba(118,118,128,.24);color:#f2f2f5;font-weight:500">Auto <span style="font-size:11px">▾</span></span>
</sc-if>
</div>
</div>
'''

PRODBAR = '''<sc-if value="{{prod}}" hint-placeholder-val="{{true}}"><div style="flex-shrink:0;height:24px;display:flex;align-items:center;gap:8px;margin:0 12px 4px;padding:0 12px;border-radius:8px;background:rgba(255,26,60,.18);box-shadow:inset 0 0 0 1px rgba(255,26,60,.4);font-size:10.5px;font-weight:700;letter-spacing:.08em;color:#fff"><span style="width:6px;height:6px;border-radius:50%;background:#FF1A3C"></span>PRODUCTION · Payment Production<div style="flex:1"></div><span style="font-weight:500;letter-spacing:0;font-size:11px;opacity:.85">writes ask for confirmation</span></div></sc-if>
'''

# One editor line. ln: bg, run, runFg, n, segs[] (t, c, td, bg, op, cur, ring), plus an optional caret.
LINE = ('<div class="mono" style="display:flex;align-items:center;height:22px;font-size:13px;white-space:pre;background:{{ln.bg}}">'
        '<span style="width:22px;flex-shrink:0;text-align:center;color:{{ln.runFg}};font-size:9px">{{ln.run}}</span>'
        '<span style="width:34px;flex-shrink:0;text-align:right;padding-right:14px;box-sizing:border-box;color:#4a4a52;font-size:11.5px">{{ln.n}}</span>'
        '<sc-for list="{{ln.segs}}" as="s" hint-placeholder-count="6"><span onClick="{{s.click}}" onMouseEnter="{{s.hover}}" style="color:{{s.c}};text-decoration:{{s.td}};text-underline-offset:3px;text-decoration-skip-ink:none;background:{{s.bg}};opacity:{{s.op}};cursor:{{s.cur}};box-shadow:{{s.ring}};border-radius:3px">{{s.t}}</span></sc-for>'
        '<sc-if value="{{ln.caret}}" hint-placeholder-val="{{false}}"><span style="display:inline-block;width:2px;height:16px;background:#FF1A3C;margin-left:1px"></span></sc-if>'
        '</div>')

PILL = '''<div style="position:absolute;left:16px;right:16px;bottom:14px;z-index:4;display:flex;justify-content:center;pointer-events:none">
<div style="pointer-events:auto;display:flex;align-items:center;gap:14px;height:40px;padding:0 10px 0 18px;border-radius:999px;background:rgba(48,48,54,.72);backdrop-filter:blur(24px) saturate(160%);box-shadow:inset 0 1px 0 rgba(255,255,255,.12),inset 0 0 0 .5px rgba(255,255,255,.08),0 8px 28px rgba(0,0,0,.5);white-space:nowrap">
<span style="display:flex;align-items:center;gap:6px;font-weight:600"><span style="width:7px;height:7px;border-radius:50%;background:{{pillDot}}"></span>{{pillStat}}</span>
<span style="color:#9a9aa2">{{pillMeta}}</span>
<sc-for list="{{pillChips}}" as="c" hint-placeholder-count="2"><button class="pill" onClick="{{c.go}}" style="height:24px;padding:0 10px;border:0;border-radius:999px;display:inline-flex;align-items:center;gap:6px;font-size:12px;font-weight:600;background:{{c.bg}};color:{{c.fg}}">{{c.label}}</button></sc-for>
</div>
</div>
'''

# JS: the explorer tree with the owner's data sources, a preview-chip builder and the capsule tabs.
PAY_JS = r'''
  pTree(o) {
    o = o || {};
    const t = [];
    const sel = o.sel || null;
    const row = (d, x) => t.push(Object.assign({ chev: '', meta: '', mc: '#6e6e76', ic: '', ibg: 'transparent', ls: '' }, x, { indent: d * 12, style: 'display:flex;align-items:center;height:22px;padding:0 8px;border-radius:7px;font-size:12.5px;' + (sel && x.key === sel ? 'background:rgba(255,255,255,.12);box-shadow:inset 0 0 0 1px rgba(255,255,255,.14);' : (x.flash ? 'background:rgba(255,26,60,.16);box-shadow:inset 0 0 0 1px rgba(255,26,60,.45);' : '')) }));
    const grp = (n, c) => row(0, { chev: '▾', label: n, meta: c, ls: 'color:#9a9aa2;font-weight:600;font-size:11px;text-transform:uppercase;letter-spacing:.05em' });
    const tbl = (d, name, meta) => row(d, { key: name, chev: o.open === name ? '▾' : '▸', ic: '▦', ibg: 'rgba(143,180,255,.22)', label: name, meta: meta || '', flash: o.flash === name, ls: 'color:#e8e8ec' });
    grp('Production', '2');
    row(1, { key: 'prod', chev: '▾', ic: 'PG', ibg: '#8e44c4', label: 'Payment Production', meta: 'PROD', mc: '#ff7088', ls: 'font-weight:600' });
    if (o.compact) {
      row(2, { chev: '▸', label: 'payments', ls: 'color:#d8d8de' });
    } else {
      row(2, { chev: '▾', label: 'payments', meta: '42 GB', ls: 'color:#d8d8de' });
      row(3, { chev: '▾', label: 'public', ls: 'color:#d8d8de' });
      row(4, { chev: '▾', label: 'Tables', meta: '7', ls: 'color:#a6a6ae' });
      const tables = [['checkouts'], ['customers'], ['disputes'], ['merchants'], ['payment_events'], ['payments'], ['refunds']];
      for (const x of tables) {
        tbl(5, x[0]);
        if (o.open === x[0]) {
          for (const c of (o.cols || [])) row(6, { key: x[0] + '.' + c[0], ic: c[2] ? c[2] : '', ibg: c[2] === 'PK' ? 'rgba(255,197,107,.3)' : (c[2] === 'FK' ? 'rgba(143,180,255,.3)' : 'transparent'), label: c[0], meta: c[1], ls: 'color:#c8c8ce;font-size:12px' });
        }
      }
      row(3, { chev: '▸', label: 'billing', ls: 'color:#d8d8de' });
    }
    row(1, { key: 'beta', chev: '▸', ic: 'MY', ibg: '#c4701f', label: 'beta', meta: 'MySQL 8.4', mc: '#8e8e96' });
    grp('Staging', '2');
    row(1, { key: 'stage', chev: '▸', ic: 'PG', ibg: '#8e44c4', label: 'Payment Stage', meta: 'Stage', mc: '#ffb340' });
    row(1, { key: 'reporting', chev: '▸', ic: 'MS', ibg: '#2a6fdb', label: 'Reporting', meta: 'SQL Server', mc: '#8e8e96' });
    grp('Local', '1');
    row(1, { key: 'local', chev: '▸', ic: 'SQ', ibg: '#2a9d4a', label: 'local.sqlite' });
    return t;
  }
  chips(list, cur, pick) {
    return list.map(o => ({ label: o[1], pick: () => pick(o[0]), bg: cur === o[0] ? 'rgba(255,255,255,.18)' : 'rgba(118,118,128,.16)', fg: cur === o[0] ? '#fff' : '#a6a6ae', w: cur === o[0] ? 600 : 500 }));
  }
  capTabsOf(list, active) {
    return list.map((x, i) => ({ name: x[0], db: x[1] || '', dot: i === active ? (x[2] || '#30d158') : 'transparent', bg: i === active ? 'rgba(255,255,255,.12)' : 'transparent', rim: i === active ? 'inset 0 1px 0 rgba(255,255,255,.08)' : 'none', fg: i === active ? '#f2f2f5' : '#9a9aa2', w: i === active ? 600 : 400 }));
  }
  lineRows(src, opts) {
    opts = opts || {};
    return src.map((l, i) => ({ n: i + 1, run: (opts.runs || []).includes(i) ? '▶' : '', runFg: (opts.active || []).includes(i) ? '#FF1A3C' : '#6e6e76', bg: (opts.active || []).includes(i) ? 'rgba(255,255,255,.035)' : 'transparent', caret: opts.caret === i, segs: this.segs(l, (opts.deco || {})[i]) }));
  }
  segs(src, deco) {
    // deco: list of { a, b, td, bg, op, cur, ring, click, hover } ranges by character offset
    const toks = this.hl(src, false);
    let off = 0;
    return toks.map(tk => {
      const a = off, b = off + tk.t.length; off = b;
      const s = { t: tk.t, c: tk.c, td: 'none', bg: 'transparent', op: 1, cur: 'text', ring: 'none', click: () => {}, hover: () => {} };
      for (const d of (deco || [])) {
        if (a < d.b && b > d.a) {
          if (d.td) s.td = d.td; if (d.bg) s.bg = d.bg; if (d.op !== undefined) s.op = d.op; if (d.cur) s.cur = d.cur;
          if (d.c) s.c = d.c; if (d.ring) s.ring = d.ring; if (d.click) s.click = d.click; if (d.hover) s.hover = d.hover;
        }
      }
      return s;
    });
  }
'''
