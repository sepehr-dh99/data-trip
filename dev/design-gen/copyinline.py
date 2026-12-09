from common import *

BTN_P = 'height:32px;padding:0 15px;border:0;border-radius:999px;background:#FF1A3C;color:#fff;font-weight:600;font-size:12.5px'
BTN_S = 'height:32px;padding:0 14px;border:0;border-radius:999px;background:rgba(118,118,128,.26);color:#f2f2f5;font-size:12.5px'
MENU = 'padding:6px;border-radius:12px;background:rgba(48,48,54,.97);box-shadow:inset 0 1px 0 rgba(255,255,255,.12),0 18px 50px rgba(0,0,0,.55)'
ITEM = 'width:100%;display:flex;gap:8px;height:28px;padding:0 10px;border:0;border-radius:8px;text-align:left;align-items:center;color:#f2f2f5;font-size:12.5px'
GRIDROW = 'display:grid;grid-template-columns:{{cols}};height:28px;align-items:stretch;box-shadow:inset 0 -1px 0 rgba(255,255,255,.05)'

MAIN = '''<section style="flex:1;min-width:0;position:relative;z-index:1;display:flex;flex-direction:column;border-radius:20px;background:linear-gradient(160deg,rgba(28,26,34,.58),rgba(20,20,26,.66));backdrop-filter:blur(28px) saturate(175%);overflow:hidden;box-shadow:inset 0 1px 0 rgba(255,255,255,.06),inset 0 0 0 .5px rgba(255,255,255,.06)">
<div style="padding:20px 24px 0;display:flex;align-items:center;gap:10px">
<span style="font-size:15px;font-weight:600">Copy as, results under statements, unsaved files</span><div style="flex:1"></div>
<div style="display:flex;padding:3px;border-radius:999px;background:rgba(118,118,128,.2)">
<sc-for list="{{scenes}}" as="s" hint-placeholder-count="3"><button class="pill" onClick="{{s.go}}" style="height:28px;padding:0 12px;border:0;border-radius:999px;font-size:12px;background:{{s.bg}};color:{{s.fg}};font-weight:{{s.w}}">{{s.label}}</button></sc-for>
</div>
</div>
<p style="margin:8px 24px 0;color:#a6a6ae;max-width:1000px;line-height:20px;min-height:40px">{{caption}}</p>

<sc-if value="{{isCopy}}" hint-placeholder-val="{{true}}">
<div style="flex:1;min-height:0;margin:12px 16px 16px;display:flex;flex-direction:column;border-radius:16px;background:rgba(0,0,0,.2);box-shadow:inset 0 0 0 1px rgba(255,255,255,.05);overflow:hidden;position:relative">
<div style="height:44px;flex-shrink:0;display:flex;align-items:center;gap:8px;padding:0 12px;border-bottom:1px solid rgba(255,255,255,.06)">
<span style="height:28px;padding:0 12px;border-radius:999px;background:rgba(255,255,255,.12);display:flex;align-items:center;font-size:12px;font-weight:600">orders</span>
<span style="font-size:12px;color:#8e8e96">Selection:</span>
<div style="display:flex;padding:3px;border-radius:999px;background:rgba(118,118,128,.2)">
<sc-for list="{{selModes}}" as="m" hint-placeholder-count="3"><button class="pill" onClick="{{m.go}}" style="height:24px;padding:0 10px;border:0;border-radius:999px;font-size:11.5px;background:{{m.bg}};color:{{m.fg}}">{{m.label}}</button></sc-for>
</div>
<div style="flex:1"></div>
<div style="position:relative">
<button class="pill" onClick="{{toggleDefault}}" style="height:30px;padding:0 12px;border:0;border-radius:999px;background:rgba(118,118,128,.24);color:#f2f2f5;font-size:12px">⌘C copies as: <b style="font-weight:600">{{defaultName}}</b> ▾</button>
<sc-if value="{{defaultOpen}}" hint-placeholder-val="{{false}}">
<div role="menu" aria-label="Default copy format" style="position:absolute;right:0;top:36px;z-index:9;width:210px;''' + MENU + '''">
<sc-for list="{{defaultOpts}}" as="o" hint-placeholder-count="9"><button role="menuitemradio" class="hov" onClick="{{o.pick}}" style="''' + ITEM + ''';background:transparent"><span style="width:12px;color:#FF1A3C">{{o.check}}</span>{{o.name}}</button></sc-for>
</div>
</sc-if>
</div>
<button class="pill" style="height:30px;padding:0 12px;border:0;border-radius:999px;background:rgba(118,118,128,.24);color:#f2f2f5;font-size:12px">Export…</button>
</div>
<div class="mono" style="flex:1;min-height:0;overflow:hidden;font-size:12.5px;position:relative" onContextMenu="{{openMenu}}">
<div style="''' + GRIDROW + ''';height:30px;background:rgba(40,40,46,.9)">
<span style="display:flex;align-items:center;justify-content:flex-end;padding-right:10px;color:#4a4a52">#</span>
<sc-for list="{{headers}}" as="h" hint-placeholder-count="6"><span style="display:flex;align-items:center;gap:6px;padding:0 10px;font-family:Inter,sans-serif;font-size:12px;font-weight:600;color:{{h.fg}};background:{{h.bg}}">{{h.name}}<span style="font-family:JetBrains Mono,monospace;font-weight:400;font-size:10.5px;color:#6e6e76">{{h.type}}</span></span></sc-for>
</div>
<sc-for list="{{rows}}" as="r" hint-placeholder-count="9">
<div style="''' + GRIDROW + '''">
<span style="display:flex;align-items:center;justify-content:flex-end;padding-right:10px;color:{{r.nfg}};font-size:11.5px;background:{{r.nbg}}">{{r.n}}</span>
<sc-for list="{{r.cells}}" as="c" hint-placeholder-count="6"><span style="display:flex;align-items:center;padding:0 10px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;color:{{c.fg}};justify-content:{{c.j}};background:{{c.bg}};box-shadow:{{c.ring}}">{{c.v}}</span></sc-for>
</div>
</sc-for>

<sc-if value="{{menuOpen}}" hint-placeholder-val="{{true}}">
<div role="menu" aria-label="Cell menu" style="position:absolute;left:{{menuX}};top:{{menuY}};z-index:8;width:230px;font-family:Inter,sans-serif;''' + MENU + '''">
<div class="hov" style="''' + ITEM + '''">Copy<div style="flex:1"></div><span style="color:#7c7c84;font-size:11.5px">⌘C</span></div>
<div class="hov" style="''' + ITEM + '''">Copy with column names<div style="flex:1"></div><span style="color:#7c7c84;font-size:11.5px">⇧⌘C</span></div>
<div style="''' + ITEM + ''';background:rgba(255,255,255,.1)">Copy as<div style="flex:1"></div><span style="color:#a6a6ae">›</span></div>
<div style="height:1px;margin:5px 6px;background:rgba(255,255,255,.08)"></div>
<div class="hov" style="''' + ITEM + '''">Open value<div style="flex:1"></div><span style="color:#7c7c84;font-size:11.5px">⇧↵</span></div>
<div class="hov" style="''' + ITEM + '''">Filter by this value</div>
<div style="position:absolute;left:226px;top:62px;width:236px;''' + MENU + '''">
<sc-for list="{{extractors}}" as="x" hint-placeholder-count="9"><button role="menuitem" onMouseEnter="{{x.hover}}" onClick="{{x.pick}}" style="''' + ITEM + ''';background:{{x.bg}}"><span style="width:12px;color:#FF1A3C">{{x.check}}</span>{{x.name}}<div style="flex:1"></div><span style="color:#7c7c84;font-size:11px">{{x.hint}}</span></button></sc-for>
</div>
</div>
</sc-if>
</div>
<div style="flex-shrink:0;border-top:1px solid rgba(255,255,255,.07);background:rgba(18,18,22,.6)">
<div style="height:34px;display:flex;align-items:center;gap:10px;padding:0 14px;font-size:12px"><b style="font-weight:600">Preview · {{previewName}}</b><span style="color:#8e8e96">{{previewMeta}}</span><div style="flex:1"></div>
<sc-if value="{{hasTableOpt}}" hint-placeholder-val="{{false}}"><span style="color:#a6a6ae">Table</span><span class="mono" style="height:24px;padding:0 10px;border-radius:8px;background:rgba(118,118,128,.2);display:flex;align-items:center;font-size:11.5px">public.orders</span></sc-if>
<button onClick="{{copyNow}}" style="height:26px;padding:0 12px;border:0;border-radius:999px;background:#FF1A3C;color:#fff;font-weight:600;font-size:12px">{{copyLabel}}</button></div>
<pre class="mono" style="margin:0;padding:4px 14px 12px;font-size:12px;line-height:19px;color:#e8e8ec;white-space:pre;max-height:132px;overflow:auto">{{previewText}}</pre>
</div>
</div>
</sc-if>

<sc-if value="{{isInline}}" hint-placeholder-val="{{false}}">
<div style="flex:1;min-height:0;margin:12px 16px 16px;display:flex;flex-direction:column;border-radius:16px;background:rgba(0,0,0,.2);box-shadow:inset 0 0 0 1px rgba(255,255,255,.05);overflow:hidden">
<div style="height:44px;flex-shrink:0;display:flex;align-items:center;gap:8px;padding:0 12px;border-bottom:1px solid rgba(255,255,255,.06)">
<span style="height:30px;padding:0 12px;border-radius:999px;background:rgba(255,255,255,.13);display:flex;align-items:center;font-size:12.5px">Console 1</span><div style="flex:1"></div>
<span style="font-size:12px;color:#8e8e96">Results</span>
<div style="display:flex;padding:3px;border-radius:999px;background:rgba(118,118,128,.2)">
<sc-for list="{{placeModes}}" as="m" hint-placeholder-count="2"><button class="pill" onClick="{{m.go}}" style="height:26px;padding:0 11px;border:0;border-radius:999px;font-size:12px;background:{{m.bg}};color:{{m.fg}}">{{m.label}}</button></sc-for>
</div>
</div>
<div class="mono" style="flex:1;min-height:0;overflow:auto;padding:10px 0;font-size:13px;line-height:23px">
<sc-for list="{{blocks}}" as="b" hint-placeholder-count="3">
<sc-for list="{{b.lines}}" as="ln" hint-placeholder-count="2"><div style="display:flex;white-space:pre"><span style="width:26px;text-align:center;color:{{ln.runFg}};font-size:11px">{{ln.run}}</span><span style="width:30px;text-align:right;padding-right:14px;color:#4a4a52;font-size:12px">{{ln.n}}</span><sc-for list="{{ln.segs}}" as="s" hint-placeholder-count="4"><span style="color:{{s.c}}">{{s.t}}</span></sc-for></div></sc-for>
<sc-if value="{{b.show}}" hint-placeholder-val="{{true}}">
<div style="margin:6px 18px 12px 70px;border-radius:12px;background:rgba(14,14,18,.65);box-shadow:inset 0 0 0 1px {{b.ring}};overflow:hidden;font-size:12px">
<div style="height:32px;display:flex;align-items:center;gap:10px;padding:0 8px 0 12px;font-family:Inter,sans-serif;border-bottom:{{b.headLine}}">
<button aria-label="Collapse" onClick="{{b.toggle}}" style="width:22px;height:22px;border:0;border-radius:6px;background:transparent;color:#a6a6ae;font-size:10px">{{b.chev}}</button>
<b style="font-weight:600;color:{{b.titleFg}}">{{b.title}}</b><span style="color:#8e8e96">{{b.meta}}</span><div style="flex:1"></div>
<sc-if value="{{b.ok}}" hint-placeholder-val="{{true}}"><button class="pill" style="height:24px;padding:0 10px;border:0;border-radius:999px;background:rgba(118,118,128,.24);color:#f2f2f5;font-size:11.5px">Open in results ⤢</button></sc-if>
<button aria-label="Close result" onClick="{{b.close}}" style="width:24px;height:24px;border:0;border-radius:50%;background:transparent;color:#8e8e96">✕</button>
</div>
<sc-if value="{{b.open}}" hint-placeholder-val="{{true}}">
<sc-if value="{{b.ok}}" hint-placeholder-val="{{true}}">
<div style="display:grid;grid-template-columns:{{b.cols}};height:26px;align-items:center;background:rgba(40,40,46,.7);font-family:Inter,sans-serif;font-weight:600;font-size:11.5px;color:#e8e8ec"><sc-for list="{{b.head}}" as="h" hint-placeholder-count="4"><span style="padding:0 10px">{{h}}</span></sc-for></div>
<sc-for list="{{b.rows}}" as="r" hint-placeholder-count="3"><div style="display:grid;grid-template-columns:{{b.cols}};height:25px;align-items:center;box-shadow:inset 0 -1px 0 rgba(255,255,255,.04)"><sc-for list="{{r}}" as="c" hint-placeholder-count="4"><span style="padding:0 10px;color:{{c.fg}};white-space:nowrap;overflow:hidden;text-overflow:ellipsis">{{c.v}}</span></sc-for></div></sc-for>
<div style="height:26px;display:flex;align-items:center;padding:0 12px;color:#8e8e96;font-family:Inter,sans-serif;font-size:11.5px">{{b.foot}}</div>
</sc-if>
<sc-if value="{{b.err}}" hint-placeholder-val="{{false}}"><div style="padding:8px 12px 10px;color:#ff9aab;line-height:18px">{{b.errText}}</div></sc-if>
</sc-if>
</div>
</sc-if>
</sc-for>
</div>
<sc-if value="{{panelMode}}" hint-placeholder-val="{{false}}"><div style="height:150px;flex-shrink:0;border-top:1px solid rgba(255,255,255,.07);display:flex;align-items:center;justify-content:center;color:#8e8e96;font-size:12.5px">Result panel (as today): tabs “orders”, “customers”, “Error”</div></sc-if>
</div>
</sc-if>

<sc-if value="{{isUnsaved}}" hint-placeholder-val="{{false}}">
<div style="flex:1;min-height:0;margin:12px 16px 16px;position:relative;border-radius:16px;background:rgba(0,0,0,.2);box-shadow:inset 0 0 0 1px rgba(255,255,255,.05);overflow:hidden">
<div style="position:absolute;top:14px;left:16px;display:flex;gap:6px;z-index:3">
<sc-for list="{{exitModes}}" as="m" hint-placeholder-count="3"><button class="pill" onClick="{{m.go}}" style="height:26px;padding:0 11px;border:0;border-radius:999px;font-size:11.5px;background:{{m.bg}};color:{{m.fg}}">{{m.label}}</button></sc-for>
</div>
<div style="position:absolute;inset:0;background:rgba(6,6,10,.5);display:flex;align-items:center;justify-content:center">
<div role="dialog" aria-modal="true" aria-label="Unsaved files" style="width:540px;padding:22px 24px;border-radius:22px;display:flex;flex-direction:column;gap:12px;background:rgba(34,33,40,.96);box-shadow:inset 0 1px 0 rgba(255,255,255,.1),0 30px 90px rgba(0,0,0,.6)">
<div style="font-size:16px;font-weight:600">{{exitTitle}}</div>
<div style="font-size:12.5px;color:#c8c8d0;line-height:19px">{{exitSub}}</div>
<div style="display:flex;flex-direction:column;gap:4px;padding:6px;border-radius:14px;background:rgba(255,255,255,.04)">
<sc-for list="{{files}}" as="f" hint-placeholder-count="3"><label style="display:flex;align-items:center;gap:10px;height:40px;padding:0 10px;border-radius:10px"><span onClick="{{f.toggle}}" role="checkbox" aria-checked="{{f.on}}" style="width:16px;height:16px;border-radius:5px;background:{{f.boxBg}};box-shadow:inset 0 0 0 1.5px {{f.boxRing}};color:#fff;font-size:11px;display:flex;align-items:center;justify-content:center">{{f.mark}}</span><span style="flex:1;min-width:0"><span style="display:block;font-size:12.5px">{{f.name}}</span><span style="display:block;font-size:11px;color:#8e8e96">{{f.where}}</span></span><span style="font-size:11px;color:#ffb340">{{f.state}}</span></label></sc-for>
</div>
<div style="font-size:11.5px;color:#8e8e96;line-height:17px">{{exitNote}}</div>
<div style="display:flex;gap:8px;align-items:center"><button class="pill" style="''' + BTN_S + '''">Cancel</button><div style="flex:1"></div><button class="pill" style="''' + BTN_S + ''';color:#ff9aab">{{discardLabel}}</button><button style="''' + BTN_P + '''">{{saveLabel}}</button></div>
</div>
</div>
</div>
</sc-if>
</section>
'''

JS = r'''class Component extends DCLogic {
  constructor(p) { super(p); this.state = { scene: 'copy', sel: 'col', ext: 'where', hover: null, def: 'tsv', defOpen: false, menu: true, copied: false, place: 'under', open: [true, true, true], closed: [false, false, false], exit: 'quit', files: [true, true, false] }; }
''' + JS_HELPERS + r'''
  data() {
    return {
      cols: [['id', 'int8'], ['customer', 'text'], ['status', 'text'], ['total', 'numeric'], ['currency', 'text'], ['created_at', 'timestamptz']],
      rows: [
        [1040, 'Rana Karimi', 'paid', 184.50, 'EUR', '2026-11-28 09:12'],
        [1041, 'Ali Moradi', 'refunded', 42.00, 'EUR', '2026-11-28 09:40'],
        [1042, 'Sara Ahmadi', 'paid', 310.00, 'USD', '2026-11-28 10:02'],
        [1043, 'Omid Rezaei', 'pending', 76.25, 'EUR', '2026-11-28 10:15'],
        [1044, "Niloufar O'Neil", 'paid', 129.90, 'GBP', '2026-11-28 10:31'],
        [1045, 'Reza Hosseini', 'cancelled', 18.00, 'EUR', '2026-11-28 11:03'],
        [1046, 'Mina Jafari', 'paid', 455.00, 'USD', '2026-11-28 11:20'],
        [1047, 'Kian Tehrani', 'paid', 61.40, 'EUR', '2026-11-28 11:47'],
        [1048, 'Leila Navabi', 'pending', 99.99, 'EUR', '2026-11-28 12:05']
      ]
    };
  }
  selection() {
    const s = this.state.sel;
    if (s === 'row') return { rows: [2], cols: [0, 1, 2, 3, 4, 5] };
    if (s === 'col') return { rows: [1, 2, 3, 4], cols: [0] };
    return { rows: [1, 2, 3], cols: [0, 2] };
  }
  lit(v, type) { if (v === null) return 'NULL'; if (type === 'int8' || type === 'numeric') return String(v); return "'" + String(v).replace(/'/g, "''") + "'"; }
  extract(kind) {
    const d = this.data(), sel = this.selection();
    const names = sel.cols.map(c => d.cols[c][0]);
    const vals = sel.rows.map(r => sel.cols.map(c => d.rows[r][c]));
    const lits = sel.rows.map(r => sel.cols.map(c => this.lit(d.rows[r][c], d.cols[c][1])));
    const q = (v) => /[",\n]/.test(String(v)) ? '"' + String(v).replace(/"/g, '""') + '"' : String(v);
    switch (kind) {
      case 'tsv': return vals.map(r => r.join('\t')).join('\n');
      case 'csv': return [names.join(','), ...vals.map(r => r.map(q).join(','))].join('\n');
      case 'json': return '[\n' + vals.map(r => '  {' + r.map((v, i) => JSON.stringify(names[i]) + ': ' + JSON.stringify(v)).join(', ') + '}').join(',\n') + '\n]';
      case 'md': return '| ' + names.join(' | ') + ' |\n|' + names.map(() => ' --- |').join('') + '\n' + vals.map(r => '| ' + r.join(' | ') + ' |').join('\n');
      case 'insert': return lits.map(r => 'INSERT INTO public.orders (' + names.join(', ') + ') VALUES (' + r.join(', ') + ');').join('\n');
      case 'update': {
        const set = sel.cols.filter(c => c !== 0);
        if (!set.length) return '-- Select at least one column besides the key (id) to build UPDATE statements.';
        return sel.rows.map(r => 'UPDATE public.orders SET ' + set.map(c => d.cols[c][0] + ' = ' + this.lit(d.rows[r][c], d.cols[c][1])).join(', ') + ' WHERE id = ' + d.rows[r][0] + ';').join('\n');
      }
      case 'where': {
        if (names.length === 1) return lits.length === 1 ? 'WHERE ' + names[0] + ' = ' + lits[0][0] : 'WHERE ' + names[0] + ' IN (' + lits.map(r => r[0]).join(', ') + ')';
        const conj = (r) => r.map((v, i) => names[i] + ' = ' + v).join(' AND ');
        return lits.length === 1 ? 'WHERE ' + conj(lits[0]) : 'WHERE ' + lits.map(r => '(' + conj(r) + ')').join('\n   OR ');
      }
      case 'in': return '(' + lits.map(r => r.length === 1 ? r[0] : '(' + r.join(', ') + ')').join(', ') + ')';
      case 'html': return '<table>\n  <tr>' + names.map(n => '<th>' + n + '</th>').join('') + '</tr>\n' + vals.map(r => '  <tr>' + r.map(v => '<td>' + v + '</td>').join('') + '</tr>').join('\n') + '\n</table>';
    }
    return '';
  }
  renderVals() {
    const st = this.state, d = this.data(), sel = this.selection();
    const list = [['copy', 'Copy as'], ['inline', 'Results under statements'], ['unsaved', 'Unsaved files']];
    const on = (k) => st.scene === k;
    const scenes = list.map(s => ({ label: s[1], bg: on(s[0]) ? 'rgba(255,255,255,.16)' : 'transparent', fg: on(s[0]) ? '#fff' : '#a6a6ae', w: on(s[0]) ? 600 : 500, go: () => this.setState({ scene: s[0] }) }));
    const captions = {
      copy: 'Right-click a selection → Copy as… turns exactly the selected cells into TSV, CSV, JSON, Markdown, SQL INSERT/UPDATE, a WHERE clause, an IN list or HTML. The preview shows what lands on the clipboard. The toolbar chip picks what plain ⌘C produces (TSV by default, as today). Selection highlights only the selected cells, never whole rows — the row number turns red for rows that take part.',
      inline: 'Per console: Results “Panel” (today) or “Under statements”. In the second mode each run statement gets its own compact result right below it in the editor: first rows, count and time, Open in results for the full grid, collapse ▾ and close ✕. Errors show in place too. The default for new consoles lives in Settings › Console. Editing a statement fades its old result until it runs again.',
      unsaved: 'When SQL files bound to consoles have unsaved changes, quitting DataTrip (⌘Q or closing the window) or signing out on the web asks first. Pick which files to save; Cancel keeps the app open. Untitled consoles are not listed: they come back with the workspace. Closing a browser tab can only show the browser’s own “Leave site?” prompt.'
    };
    const ext = [['tsv', 'Tab-separated', ''], ['csv', 'CSV', ''], ['json', 'JSON', ''], ['md', 'Markdown table', ''], ['insert', 'SQL INSERT', ''], ['update', 'SQL UPDATE', 'needs key'], ['where', 'WHERE clause', ''], ['in', 'IN list', ''], ['html', 'HTML table', '']];
    const shown = st.hover || st.ext;
    const extName = (k) => ext.find(e => e[0] === k)[1];
    const inSel = (r, c) => sel.rows.includes(r) && sel.cols.includes(c);
    const rows = d.rows.map((row, r) => ({
      n: r + 1, nfg: sel.rows.includes(r) ? '#ff7088' : '#5a5a62', nbg: sel.rows.includes(r) ? 'rgba(255,26,60,.08)' : 'transparent',
      cells: row.map((v, c) => ({ v: c === 3 ? Number(v).toFixed(2) : v, fg: c === 0 ? '#8fb4ff' : (c === 3 ? '#ffc56b' : (c === 5 ? '#8fd9a8' : '#e8e8ec')), j: c === 3 ? 'flex-end' : 'flex-start', bg: inSel(r, c) ? 'rgba(255,26,60,.2)' : 'transparent', ring: inSel(r, c) ? 'inset 0 0 0 1px rgba(255,26,60,.45)' : 'none' }))
    }));
    const headers = d.cols.map((h, c) => ({ name: h[0], type: h[1], fg: sel.cols.includes(c) && st.sel !== 'row' ? '#ff9aab' : '#e8e8ec', bg: sel.cols.includes(c) && st.sel === 'col' ? 'rgba(255,26,60,.1)' : 'transparent' }));
    const selModes = [['row', '1 row'], ['col', '4 rows × id'], ['range', '3 rows × 2 columns']].map(m => ({ label: m[1], bg: st.sel === m[0] ? 'rgba(255,255,255,.16)' : 'transparent', fg: st.sel === m[0] ? '#fff' : '#a6a6ae', go: () => this.setState({ sel: m[0], copied: false }) }));
    const text = this.extract(shown);
    // inline scene
    const kw = '#ff7088', id = '#e8e8ec', str = '#8fd9a8', num = '#ffc56b', com = '#6e6e76';
    const b = (lines, res) => ({ lines, res });
    const src = [
      b([[['SELECT', kw], [' id, customer, total ', id], ['FROM', kw], [' orders', id]], [['WHERE', kw], [' status = ', id], ["'paid'", str], [' ', id], ['ORDER BY', kw], [' total ', id], ['DESC', kw], [' ', id], ['LIMIT', kw], [' ', id], ['3', num], [';', id]]], { title: 'orders', meta: '3 rows · 14 ms', head: ['id', 'customer', 'total'], cols: '70px 1fr 100px', rows: [[1046, 'Mina Jafari', '455.00'], [1042, 'Sara Ahmadi', '310.00'], [1040, 'Rana Karimi', '184.50']], foot: 'All 3 rows shown' }),
      b([[['SELECT', kw], [' currency, ', id], ['count', kw], ['(*) ', id], ['FROM', kw], [' orders ', id], ['GROUP BY', kw], [' 1;', id]]], { title: 'orders', meta: '3 rows · 9 ms', head: ['currency', 'count'], cols: '120px 1fr', rows: [['EUR', 5], ['USD', 2], ['GBP', 1]], foot: 'All 3 rows shown' }),
      b([[['UPDATE', kw], [' orders ', id], ['SET', kw], [' statuss = ', id], ["'paid'", str], [' ', id], ['WHERE', kw], [' id = ', id], ['1043', num], [';', id]]], { err: 'column "statuss" of relation "orders" does not exist · line 1, col 20  — Did you mean "status"?' })
    ];
    let n = 0;
    const under = st.place === 'under';
    const blocks = src.map((blk, i) => {
      const lines = blk.lines.map((segs, j) => { n += 1; return { n, run: j === 0 ? '▶' : '', runFg: j === 0 ? (blk.res.err ? '#ff7088' : '#30d158') : 'transparent', segs: segs.map(s => ({ t: s[0], c: s[1] })) }; });
      n += 1;
      const ok = !blk.res.err;
      const open = st.open[i];
      return {
        lines: lines.concat([{ n, run: '', runFg: 'transparent', segs: [{ t: '', c: id }] }]),
        show: under && !st.closed[i], ok, err: !ok, open,
        ring: ok ? 'rgba(255,255,255,.07)' : 'rgba(255,26,60,.3)', headLine: open ? '1px solid rgba(255,255,255,.06)' : '0',
        chev: open ? '▾' : '▸', title: ok ? blk.res.title : 'Error', titleFg: ok ? '#f2f2f5' : '#ff7088', meta: ok ? blk.res.meta : 'after 6 ms',
        cols: blk.res.cols || '1fr', head: blk.res.head || [], rows: (blk.res.rows || []).map(r => r.map(v => ({ v, fg: typeof v === 'number' ? '#8fb4ff' : (/^\d+\.\d\d$/.test(String(v)) ? '#ffc56b' : '#e8e8ec') }))),
        foot: blk.res.foot || '', errText: blk.res.err || '',
        toggle: () => { const o = st.open.slice(); o[i] = !o[i]; this.setState({ open: o }); },
        close: () => { const c = st.closed.slice(); c[i] = true; this.setState({ closed: c }); }
      };
    });
    const placeModes = [['panel', 'Panel'], ['under', 'Under statements']].map(m => ({ label: m[1], bg: st.place === m[0] ? 'rgba(255,255,255,.16)' : 'transparent', fg: st.place === m[0] ? '#fff' : '#a6a6ae', go: () => this.setState({ place: m[0], closed: [false, false, false] }) }));
    // unsaved scene
    const ex = st.exit;
    const fileList = [['orders-report.sql', 'Console 1 · ~/Desktop/reports', '3 lines changed'], ['cleanup.sql', 'Console 4 · ~/scripts', 'modified'], ['migrate-currency.sql', 'Console 6 · ~/scripts', 'new, never saved']];
    const files = fileList.map((f, i) => ({ name: f[0], where: ex === 'web' ? f[1].replace(/ · .*/, ' · in this browser') : f[1], state: f[2], on: st.files[i] ? 'true' : 'false', mark: st.files[i] ? '✓' : '', boxBg: st.files[i] ? '#FF1A3C' : 'transparent', boxRing: st.files[i] ? '#FF1A3C' : 'rgba(255,255,255,.3)', toggle: () => { const a = st.files.slice(); a[i] = !a[i]; this.setState({ files: a }); } }));
    const count = st.files.filter(Boolean).length;
    const exitModes = [['quit', 'Quit (desktop)'], ['window', 'Close window (desktop)'], ['web', 'Sign out (web)']].map(m => ({ label: m[1], bg: ex === m[0] ? 'rgba(255,255,255,.18)' : 'rgba(118,118,128,.2)', fg: ex === m[0] ? '#fff' : '#a6a6ae', go: () => this.setState({ exit: m[0] }) }));
    const verb = ex === 'web' ? 'sign out' : (ex === 'window' ? 'close' : 'quit');
    return {
      scenes, caption: captions[st.scene], tree: this.dtTree('shop'),
      isCopy: on('copy'), isInline: on('inline'), isUnsaved: on('unsaved'),
      selModes, headers, rows, cols: '46px 80px 1.4fr 1fr 100px 90px 1.3fr',
      menuOpen: st.menu, menuX: '260px', menuY: '96px', openMenu: () => this.setState({ menu: !st.menu }),
      extractors: ext.map(e => ({ name: e[1], hint: e[2], check: st.ext === e[0] ? '✓' : '', bg: shown === e[0] ? 'rgba(255,255,255,.1)' : 'transparent', hover: () => this.setState({ hover: e[0] }), pick: () => this.setState({ ext: e[0], hover: null, copied: false }) })),
      previewName: extName(shown), previewMeta: sel.rows.length + (sel.rows.length === 1 ? ' row' : ' rows') + ' × ' + sel.cols.length + (sel.cols.length === 1 ? ' column' : ' columns'),
      previewText: text, hasTableOpt: shown === 'insert' || shown === 'update',
      copyLabel: st.copied ? 'Copied ✓' : 'Copy', copyNow: () => this.setState({ copied: true }),
      defaultName: extName(st.def), defaultOpen: st.defOpen, toggleDefault: () => this.setState({ defOpen: !st.defOpen }),
      defaultOpts: ext.filter(e => e[0] !== 'update').map(e => ({ name: e[1], check: st.def === e[0] ? '✓' : '', pick: () => this.setState({ def: e[0], defOpen: false }) })),
      placeModes, blocks, panelMode: st.place === 'panel',
      exitModes, files,
      exitTitle: ex === 'web' ? 'Sign out with unsaved files?' : (ex === 'window' ? 'Close DataTrip with unsaved files?' : 'Quit DataTrip with unsaved files?'),
      exitSub: '3 SQL files have changes that aren’t saved to disk. Choose which to save before you ' + verb + '.',
      exitNote: ex === 'web' ? 'Files saved by download go to your Downloads folder. Unsaved changes are lost after you sign out.' : 'Your open consoles and their text come back next time either way; only the files on disk are affected.',
      discardLabel: ex === 'web' ? 'Sign out without saving' : 'Don’t save',
      saveLabel: count === 0 ? (ex === 'web' ? 'Sign out' : (ex === 'window' ? 'Close' : 'Quit')) : ('Save ' + count + ' and ' + verb)
    };
  }
}'''
out = HEAD.format(title='DataTrip — copy as, inline results, unsaved files', css='') + SIDEBAR.replace('{sidebar_extra}', '') + MAIN + TAIL.format(props='{"$preview":{"width":1440,"height":900}}', js=JS)
open('/home/claude/canvas/project/CopyInline.dc.html', 'w').write(out)
print(len(out))
