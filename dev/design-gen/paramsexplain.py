from kit import *

TOP = '''<div style="height:46px;flex-shrink:0;display:flex;align-items:center;gap:8px;padding:0 10px;border-bottom:1px solid rgba(255,255,255,.06)">
<span style="height:30px;padding:0 12px;border-radius:999px;background:rgba(255,255,255,.13);display:flex;align-items:center;gap:7px;font-size:12.5px"><span style="color:#a6a6ae;font-size:12px">›_</span>console · shop<span style="height:17px;padding:0 6px;border-radius:999px;display:flex;align-items:center;font-size:10px;font-weight:600;color:#ff7088;background:rgba(255,26,60,.16)">Prod PG</span></span>
<div style="flex:1"></div>
<sc-if value="{{isParams}}" hint-placeholder-val="{{true}}"><span style="font-size:11.5px;color:#8e8e96">Parameter style</span>''' + SEGCTL('styles', 'Parameter style') + '''</sc-if>
<sc-if value="{{isExplain}}" hint-placeholder-val="{{false}}">
<button role="switch" aria-checked="{{analyze}}" onClick="{{toggleAnalyze}}" style="display:flex;align-items:center;gap:7px;height:28px;padding:0 8px;border:0;background:transparent;color:#e8e8ec;font-size:12px">''' + SW('anSw') + '''ANALYZE</button>
<button role="switch" aria-checked="{{buffers}}" onClick="{{toggleBuffers}}" style="display:flex;align-items:center;gap:7px;height:28px;padding:0 8px;border:0;background:transparent;color:{{bufFg}};font-size:12px">''' + SW('bufSw') + '''BUFFERS</button>
<button class="pill" onClick="{{explain}}" style="''' + BTN + ''';background:rgba(255,26,60,.18);color:#ff9aab;font-weight:600">Explain <span style="opacity:.7;margin-left:4px">⌥⌘E</span></button>
</sc-if>
<button onClick="{{run}}" style="''' + BTN_PRI + '''">▶ Run <span style="opacity:.75;margin-left:4px">⌘↵</span></button>
</div>
'''

EDITOR = '''<div style="flex-shrink:0;position:relative;padding:10px 0;border-bottom:1px solid rgba(255,255,255,.07)">
<sc-for list="{{lines}}" as="ln" hint-placeholder-count="7"><div class="mono" style="display:flex;align-items:center;height:22px;font-size:13px;white-space:pre;background:{{ln.bg}}"><span style="width:22px;flex-shrink:0;text-align:center;color:#6ee08f;font-size:10px">{{ln.run}}</span><span style="width:30px;flex-shrink:0;text-align:right;padding-right:14px;box-sizing:border-box;color:#4a4a52;font-size:11.5px">{{ln.n}}</span>''' + SEGS + '''</div></sc-for>
</div>
'''

PARAMS = '''<sc-if value="{{isParams}}" hint-placeholder-val="{{true}}">
<div style="flex:1;min-height:0;position:relative;display:flex;flex-direction:column">
<sc-if value="{{ran}}" hint-placeholder-val="{{false}}">
<div style="height:40px;flex-shrink:0;display:flex;align-items:center;gap:8px;padding:0 12px;border-bottom:1px solid rgba(255,255,255,.06);font-size:12px">
<span style="height:26px;padding:0 12px;border-radius:999px;background:rgba(255,255,255,.12);display:flex;align-items:center;font-weight:600">orders</span>
<span style="color:#8e8e96">{{resInfo}}</span>
<sc-for list="{{usedChips}}" as="u" hint-placeholder-count="3"><span class="mono" style="height:22px;padding:0 8px;border-radius:999px;display:flex;align-items:center;font-size:11px;color:#ff9aab;background:rgba(255,26,60,.12)">{{u}}</span></sc-for>
<div style="flex:1"></div>
<button class="pill" onClick="{{reopen}}" style="''' + BTN + ''';height:26px">Edit parameters</button>
</div>
<sc-if value="{{nullHint}}" hint-placeholder-val="{{false}}"><div style="padding:8px 14px;font-size:12px;color:#ffc56b;background:rgba(255,159,10,.1);border-bottom:1px solid rgba(255,159,10,.2)">{{nullHint}}</div></sc-if>
<div class="mono" style="font-size:12.5px">
<div style="display:grid;grid-template-columns:44px 110px 120px 110px minmax(0,1fr);height:30px;background:rgba(40,40,46,.9);box-shadow:inset 0 -1px 0 rgba(255,255,255,.1)"><span></span><sc-for list="{{resHeads}}" as="h" hint-placeholder-count="4"><span style="display:flex;align-items:center;padding:0 10px;font-family:Inter,sans-serif;font-size:12px;font-weight:600;box-shadow:inset 1px 0 0 rgba(255,255,255,.06)">{{h}}</span></sc-for></div>
<sc-for list="{{resRows}}" as="r" hint-placeholder-count="3"><div style="display:grid;grid-template-columns:44px 110px 120px 110px minmax(0,1fr);height:28px;box-shadow:inset 0 -1px 0 rgba(255,255,255,.05)"><span style="display:flex;align-items:center;justify-content:flex-end;padding-right:10px;color:#5a5a62;font-size:11.5px">{{r.n}}</span><span style="display:flex;align-items:center;padding:0 10px;color:#ffc56b">{{r.id}}</span><span style="display:flex;align-items:center;padding:0 10px">{{r.status}}</span><span style="display:flex;align-items:center;justify-content:flex-end;padding:0 10px;color:#ffc56b">{{r.total}}</span><span style="display:flex;align-items:center;padding:0 10px;color:#8fd9a8">{{r.at}}</span></div></sc-for>
</div>
</sc-if>
<sc-if value="{{notRan}}" hint-placeholder-val="{{true}}"><div style="padding:18px;color:#6e6e76;font-size:12.5px;text-align:right">Results appear here</div></sc-if>

<sc-if value="{{pop}}" hint-placeholder-val="{{true}}">
<div role="dialog" aria-label="Query parameters" style="position:absolute;left:52px;top:-6px;width:660px;padding:14px 16px;display:flex;flex-direction:column;gap:10px;''' + POP + '''">
<div style="position:absolute;left:28px;top:-6px;width:12px;height:12px;transform:rotate(45deg);background:rgba(44,43,50,.97);box-shadow:-1px -1px 0 rgba(255,255,255,.08)"></div>
<div style="display:flex;align-items:center;gap:8px"><span style="font-weight:600;font-size:13.5px">Run with parameters</span><span style="font-size:11.5px;color:#8e8e96">{{popSub}}</span><div style="flex:1"></div><button aria-label="Close" onClick="{{closePop}}" style="width:24px;height:24px;border:0;border-radius:50%;background:transparent;color:#a6a6ae">✕</button></div>
<sc-for list="{{params}}" as="p" hint-placeholder-count="3">
<div style="display:flex;align-items:center;gap:10px">
<div style="width:200px;flex-shrink:0;display:flex;flex-direction:column;gap:1px"><span class="mono" style="font-size:12.5px;color:#ff9aab">{{p.label}}</span><span style="font-size:10.5px;color:#6e6e76">{{p.hint}}</span></div>
''' + SEGCTL('p.types', 'Type') + '''
<label style="flex:1;min-width:0;display:flex;align-items:center;height:30px;padding:0 10px;border-radius:9px;background:rgba(0,0,0,.3);box-shadow:{{p.ring}}"><input aria-label="{{p.label}} value" class="mono" value="{{p.value}}" onInput="{{p.set}}" placeholder="{{p.ph}}" disabled="{{p.isNull}}" style="border:0;outline:0;background:transparent;width:100%;font-size:12.5px;color:{{p.fg}}"></label>
<button aria-pressed="{{p.isNull}}" onClick="{{p.toggleNull}}" class="mono" style="height:26px;padding:0 9px;border:0;border-radius:999px;font-size:11px;background:{{p.nullBg}};color:{{p.nullFg}}">NULL</button>
</div>
<sc-if value="{{p.err}}" hint-placeholder-val="{{false}}"><div style="margin:-6px 0 0 210px;font-size:11px;color:#ff8f87">{{p.err}}</div></sc-if>
</sc-for>
<div style="display:flex;align-items:center;gap:10px;margin-top:2px;padding-top:10px;border-top:1px solid rgba(255,255,255,.07)">
<button role="checkbox" aria-checked="{{remember}}" onClick="{{toggleRemember}}" style="display:flex;align-items:center;gap:7px;border:0;background:transparent;padding:0;color:#c8c8ce;font-size:12px">''' + CHK('remChk') + '''Remember values for this console</button>
<span style="font-size:11px;color:#6e6e76">{{remNote}}</span>
<div style="flex:1"></div>
<button class="pill" onClick="{{closePop}}" style="''' + BTN + '''">Cancel <span style="opacity:.6;margin-left:3px">Esc</span></button>
<button onClick="{{doRun}}" style="''' + BTN_PRI + ''';opacity:{{runOp}}">Run <span style="opacity:.75;margin-left:3px">⌘↵</span></button>
</div>
</div>
</sc-if>
</div>
</sc-if>
'''

EXPLAIN = '''<sc-if value="{{isExplain}}" hint-placeholder-val="{{false}}">
<sc-if value="{{analyze}}" hint-placeholder-val="{{true}}">
<div style="flex-shrink:0;display:flex;align-items:center;gap:10px;padding:8px 14px;background:rgba(255,159,10,.1);border-bottom:1px solid rgba(255,159,10,.22);font-size:12px"><span style="color:#ffc56b;font-weight:700">!</span><span style="flex:1;color:#e8e8ec"><b>ANALYZE executes the statement</b> to measure it. This one is a SELECT, so it only reads. For UPDATE / DELETE / INSERT DataTrip asks first and runs it inside BEGIN … ROLLBACK (triggers still fire, locks are still taken).</span></div>
</sc-if>
<div style="height:42px;flex-shrink:0;display:flex;align-items:center;gap:10px;padding:0 12px;border-bottom:1px solid rgba(255,255,255,.06);font-size:12px">
<span style="height:26px;padding:0 12px;border-radius:999px;background:rgba(255,255,255,.12);display:flex;align-items:center;font-weight:600">Plan</span>
<span style="color:#8e8e96">{{planInfo}}</span>
<div style="flex:1"></div>
''' + SEGCTL('views', 'Plan view') + '''
<button class="pill" onClick="{{copyPlan}}" style="''' + BTN + ''';height:26px">{{copyLabel}}</button>
</div>
<div style="flex-shrink:0;display:flex;align-items:center;gap:10px;padding:8px 14px;background:rgba(255,26,60,.08);border-bottom:1px solid rgba(255,26,60,.18);font-size:12px"><span style="width:18px;height:18px;border-radius:50%;background:rgba(255,26,60,.25);color:#ff9aab;display:flex;align-items:center;justify-content:center;font-size:10px;font-weight:700">i</span><span style="flex:1;color:#e8e8ec">{{hint}}</span><button class="pill" onClick="{{copyIdx}}" style="''' + BTN + ''';height:24px;font-size:11.5px">{{idxLabel}}</button></div>

<sc-if value="{{isTree}}" hint-placeholder-val="{{true}}">
<div style="flex:1;min-height:0;overflow:hidden;display:flex;flex-direction:column">
<div style="display:grid;grid-template-columns:minmax(0,1fr) 200px 220px 150px;height:28px;flex-shrink:0;align-items:center;font-size:11px;font-weight:600;color:#8e8e96;text-transform:uppercase;letter-spacing:.04em;background:rgba(40,40,46,.6);box-shadow:inset 0 -1px 0 rgba(255,255,255,.08)"><span style="padding-left:14px">Node</span><span style="padding:0 10px">Rows est → actual</span><span style="padding:0 10px">{{timeHead}}</span><span style="padding:0 10px">Cost</span></div>
<sc-for list="{{nodes}}" as="nd" hint-placeholder-count="7">
<button onClick="{{nd.pick}}" style="display:grid;grid-template-columns:minmax(0,1fr) 200px 220px 150px;align-items:center;height:38px;width:100%;padding:0;border:0;text-align:left;font:inherit;color:#f2f2f5;background:{{nd.bg}};box-shadow:{{nd.ring}}">
<span style="display:flex;align-items:center;min-width:0;padding-left:14px"><span style="width:{{nd.ind}};flex-shrink:0"></span><span style="color:#55555d;margin-right:6px;font-size:11px">{{nd.arrow}}</span><span style="display:flex;flex-direction:column;min-width:0"><span style="display:flex;align-items:center;gap:6px;font-size:12.5px;font-weight:600;white-space:nowrap"><span style="overflow:hidden;text-overflow:ellipsis">{{nd.name}}</span><sc-if value="{{nd.slow}}" hint-placeholder-val="{{false}}"><span style="height:16px;padding:0 6px;border-radius:999px;display:flex;align-items:center;font-size:10px;color:#fff;background:#FF1A3C">{{nd.slowLabel}}</span></sc-if></span><span class="mono" style="font-size:10.5px;color:#8e8e96;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">{{nd.det}}</span></span></span>
<span class="mono" style="padding:0 10px;font-size:11.5px;display:flex;align-items:center;gap:6px;white-space:nowrap"><span style="color:#a6a6ae">{{nd.est}}</span><span style="color:#55555d">→</span><span style="color:#e8e8ec">{{nd.act}}</span><sc-if value="{{nd.off}}" hint-placeholder-val="{{false}}"><span style="font-size:10px;color:#ffc56b;font-family:Inter,sans-serif">{{nd.off}}</span></sc-if></span>
<span style="padding:0 10px;display:flex;align-items:center;gap:8px"><span style="flex:1;height:8px;border-radius:999px;background:rgba(255,255,255,.07);overflow:hidden"><span style="display:block;height:100%;width:{{nd.barW}};border-radius:999px;background:{{nd.barC}}"></span></span><span class="mono" style="width:76px;text-align:right;font-size:11.5px;color:{{nd.tFg}}">{{nd.t}}</span></span>
<span class="mono" style="padding:0 10px;font-size:11px;color:#8e8e96">{{nd.cost}}</span>
</button>
</sc-for>
<div style="margin-top:auto;flex-shrink:0;padding:10px 14px;border-top:1px solid rgba(255,255,255,.07);display:flex;flex-direction:column;gap:4px;font-size:12px;background:rgba(255,255,255,.02)">
<div style="display:flex;gap:10px;align-items:center"><b>{{selName}}</b><span style="color:#8e8e96">{{selStats}}</span></div>
<div class="mono" style="font-size:11.5px;color:#c8c8ce;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">{{selDet}}</div>
</div>
</div>
</sc-if>
<sc-if value="{{raw}}" hint-placeholder-val="{{false}}">
<div class="mono" style="flex:1;min-height:0;overflow:auto;padding:10px 14px;font-size:12px;line-height:19px;white-space:pre;color:#d8d8de"><sc-for list="{{rawLines}}" as="r" hint-placeholder-count="10"><div style="color:{{r.c}}">{{r.t}}</div></sc-for></div>
</sc-if>
</sc-if>
'''

MAIN = section_open('Query parameters + Explain plan', 2) + TOP + EDITOR + PARAMS + EXPLAIN + SECTION_CLOSE

JS = r'''class Component extends DCLogic {
  constructor(p) { super(p); this.state = { scene: 'params', style: 'named', pop: true, ran: false, remember: true,
    vals: { customer_id: '1042', from_date: '2026-11-01', status: 'paid' }, types: { customer_id: 'number', from_date: 'date', status: 'text' }, nulls: {},
    analyze: true, buffers: false, view: 'tree', selNode: 4, copied: false, idxCopied: false, explainedAt: '14:06:12' }; }
''' + JS_HELPERS + JS_KIT + r'''
  renderVals() {
    const st = this.state;
    const scenes = this.sceneBar([['params', 'Query parameters'], ['explain', 'Explain plan']]);
    const captions = {
      params: 'Running a statement with :name, ? or $1 parameters opens a compact popover under it: one field per parameter, a type hint (inferred from the column it is compared to), a NULL toggle, and values remembered per console. Parameter tokens are highlighted in the editor. Values are sent as bind parameters, never pasted into the SQL. Try invalid input, NULL, or another parameter style.',
      explain: 'Explain ⌥⌘E shows the plan as a tree in the result area: rows estimated vs actual, self time bars, cost; the slowest node is marked and a hint suggests a fix. ANALYZE (with a warning, since it runs the statement) adds real timings; BUFFERS adds I/O. Raw shows PostgreSQL’s text plan. Click a node for its details.'
    };
    const P = ['customer_id', 'from_date', 'status'];
    const tok = (i) => st.style === 'named' ? ':' + P[i] : st.style === 'q' ? '?' : '$' + (i + 1);
    const isP = st.scene === 'params';
    const src = isP ? ['-- Orders of one customer since a date', 'SELECT o.id, o.status, o.total, o.created_at', 'FROM shop.public.orders o', 'WHERE o.customer_id = ' + tok(0), '  AND o.created_at >= ' + tok(1), '  AND o.status = ' + tok(2), 'ORDER BY o.created_at DESC;']
      : ['-- Top gold customers by spend, last 30 days', 'SELECT c.email, sum(o.total) AS spent', 'FROM shop.public.orders o', 'JOIN shop.public.customers c ON c.id = o.customer_id', "WHERE o.created_at >= now() - interval '30 days' AND c.tier = 'gold'", 'GROUP BY c.email ORDER BY spent DESC LIMIT 20;'];
    const lines = src.map((l, i) => ({ n: i + 1, run: i === 1 ? '▶' : '', bg: i >= 1 ? 'rgba(255,255,255,.025)' : 'transparent', segs: this.hl(l, isP) }));
    const out = { scenes, caption: captions[st.scene], tree: this.dtTree('shop'), isParams: isP, isExplain: !isP, lines };
    out.styles = this.seg([['named', ':name'], ['q', '?'], ['num', '$1']], st.style, (s) => this.setState({ style: s }));

    // ---------- parameters ----------
    const hints = { customer_id: 'orders.customer_id · bigint', from_date: 'orders.created_at · timestamptz', status: 'orders.status · text' };
    let ok = true;
    const params = P.map((k, i) => {
      const ty = st.types[k]; const isNull = !!st.nulls[k]; const v = st.vals[k] || '';
      let err = '';
      if (!isNull) {
        if (v === '') err = 'Enter a value or choose NULL';
        else if (ty === 'number' && !/^-?\d+(\.\d+)?$/.test(v)) err = 'Not a number — the column is bigint';
        else if (ty === 'date' && !/^\d{4}-\d{2}-\d{2}( \d{2}:\d{2}(:\d{2})?)?$/.test(v)) err = 'Use YYYY-MM-DD (time optional)';
      }
      if (err) ok = false;
      return { label: st.style === 'named' ? ':' + k : st.style === 'q' ? '? #' + (i + 1) : '$' + (i + 1), hint: st.style === 'named' ? hints[k] : hints[k].split(' · ')[0].replace('orders', 'o') + ' · ' + hints[k].split(' · ')[1],
        types: this.seg([['text', 'text'], ['number', 'number'], ['date', 'date']], ty, (t) => { const ts = Object.assign({}, st.types); ts[k] = t; this.setState({ types: ts }); }),
        value: isNull ? '' : v, ph: isNull ? 'NULL' : ty === 'date' ? 'YYYY-MM-DD' : ty === 'number' ? '0' : 'text', isNull, fg: '#ececf0',
        set: (e) => { const vs = Object.assign({}, st.vals); vs[k] = e.target.value; this.setState({ vals: vs }); },
        toggleNull: () => { const ns = Object.assign({}, st.nulls); ns[k] = !isNull; this.setState({ nulls: ns }); },
        nullBg: isNull ? 'rgba(255,255,255,.2)' : 'rgba(118,118,128,.2)', nullFg: isNull ? '#fff' : '#8e8e96',
        ring: err ? 'inset 0 0 0 1.5px rgba(255,69,58,.75)' : 'inset 0 0 0 1px rgba(255,255,255,.1)', err };
    });
    const show = (k) => st.nulls[k] ? 'NULL' : st.types[k] === 'number' ? st.vals[k] : "'" + st.vals[k] + "'";
    const data = [[48222, 'paid', 201.00, '2026-11-26 18:02'], [48170, 'shipped', 64.50, '2026-11-20 09:41'], [48101, 'paid', 12.99, '2026-11-14 21:15'], [47990, 'cancelled', 189.00, '2026-11-03 11:20'], [47712, 'paid', 33.40, '2026-10-28 16:05'], [47530, 'paid', 19.00, '2026-10-12 08:30']];
    const anyNull = P.some(k => st.nulls[k]);
    const res = anyNull || st.vals.customer_id !== '1042' ? [] : data.filter(r => r[3] >= st.vals.from_date && r[1] === st.vals.status);
    Object.assign(out, {
      pop: isP && st.pop, ran: isP && st.ran, notRan: isP && !st.ran && !st.pop, params,
      popSub: 'statement on lines 2–7 · ' + (st.style === 'named' ? 'named' : st.style === 'q' ? 'positional ?' : 'numbered $n') + ' parameters',
      remember: st.remember, remChk: this.chk(st.remember), toggleRemember: () => this.setState({ remember: !st.remember }), remNote: st.remember ? 'last used 10 min ago' : '',
      runOp: ok ? 1 : 0.4, doRun: () => { if (ok) this.setState({ pop: false, ran: true }); },
      run: () => isP ? this.setState({ pop: true }) : this.setState({ explainedAt: '14:07:40' }),
      closePop: () => this.setState({ pop: false }), reopen: () => this.setState({ pop: true }),
      resInfo: res.length + ' rows · 18 ms', usedChips: P.map((k, i) => (st.style === 'named' ? ':' + k : st.style === 'q' ? '?' + (i + 1) : '$' + (i + 1)) + ' = ' + show(k)),
      nullHint: anyNull ? 'A comparison with NULL is never true, so no rows match. To find missing values write  o.status IS NULL  instead.' : '',
      resHeads: ['id', 'status', 'total', 'created_at'],
      resRows: res.map((r, i) => ({ n: i + 1, id: r[0], status: r[1], total: r[2].toFixed(2), at: r[3] }))
    });

    // ---------- explain ----------
    const N = [
      { d: 0, name: 'Limit', det: '', est: 20, act: 20, self: 0.1, total: 412.8, c0: 48210.55, c1: 48210.60, extra: [] },
      { d: 1, name: 'Sort', det: 'Sort Key: (sum(o.total)) DESC · top-N heapsort · Memory: 27kB', est: 200, act: 20, self: 3.6, total: 412.7, c0: 48210.55, c1: 48211.05, extra: ['Sort Key: (sum(o.total)) DESC', 'Sort Method: top-N heapsort  Memory: 27kB'] },
      { d: 2, name: 'HashAggregate', det: 'Group Key: c.email · Batches: 1 · Memory: 1 553kB', est: 200, act: 7961, self: 13.5, total: 409.1, c0: 47960.10, c1: 47962.10, extra: ['Group Key: c.email', 'Batches: 1  Memory Usage: 1553kB'] },
      { d: 3, name: 'Hash Join', det: 'Hash Cond: (o.customer_id = c.id)', est: 30950, act: 32214, self: 14.2, total: 395.6, c0: 1902.20, c1: 47805.35, extra: ['Hash Cond: (o.customer_id = c.id)'] },
      { d: 4, name: 'Seq Scan on orders o', det: "Filter: (created_at >= (now() - '30 days'::interval)) · Rows Removed by Filter: 1 168 402", est: 31200, act: 32214, self: 371.2, total: 371.2, c0: 0.00, c1: 45120.40, extra: ["Filter: (created_at >= (now() - '30 days'::interval))", 'Rows Removed by Filter: 1168402'], buf: 'Buffers: shared hit 2 114 read 18 902' },
      { d: 4, name: 'Hash', det: 'Buckets: 16384 · Memory: 1 012kB', est: 12900, act: 13120, self: 2.4, total: 10.2, c0: 1741.00, c1: 1741.00, extra: ['Buckets: 16384  Batches: 1  Memory Usage: 1012kB'] },
      { d: 5, name: 'Index Scan using customers_tier_idx on customers c', det: "Index Cond: (tier = 'gold')", est: 12900, act: 13120, self: 7.8, total: 7.8, c0: 0.42, c1: 1741.00, extra: ["Index Cond: (tier = 'gold'::text)"], buf: 'Buffers: shared hit 3 410' }
    ];
    const an = st.analyze;
    const selfCost = N.map((n, i) => { const kids = N.filter((m, j) => j > i && m.d === n.d + 1 && N.slice(i + 1, j).every(x => x.d > n.d)); return Math.max(0, n.c1 - kids.reduce((a, k) => a + k.c1, 0)); });
    const totalCost = selfCost.reduce((a, b) => a + b, 0);
    const metric = N.map((n, i) => an ? n.self / 412.8 : selfCost[i] / totalCost);
    const slow = metric.indexOf(Math.max.apply(null, metric));
    const fmtN = (x) => x.toLocaleString('en-US').replace(/,/g, ' ');
    const nodes = N.map((n, i) => {
      const ratio = an ? Math.max(n.est, n.act) / Math.max(1, Math.min(n.est, n.act)) : 1;
      return { name: n.name, det: n.det, ind: (n.d * 16) + 'px', arrow: n.d ? '└' : '', est: fmtN(n.est), act: an ? fmtN(n.act) : '—', off: ratio >= 20 ? '×' + Math.round(ratio) + (n.act > n.est ? ' under' : ' over') : '',
        barW: Math.max(1.5, metric[i] * 100).toFixed(1) + '%', barC: i === slow ? '#FF1A3C' : metric[i] > 0.02 ? '#ff9f0a' : 'rgba(255,255,255,.35)',
        t: an ? n.self.toFixed(1) + ' ms' : (metric[i] * 100).toFixed(1) + '%', tFg: i === slow ? '#ff9aab' : '#c8c8ce', cost: n.c0.toFixed(2) + '..' + n.c1.toFixed(2),
        slow: i === slow, slowLabel: an ? 'slowest · ' + Math.round(metric[i] * 100) + '%' : 'most expensive',
        bg: st.selNode === i ? 'rgba(255,255,255,.07)' : i === slow ? 'rgba(255,26,60,.07)' : 'transparent',
        ring: st.selNode === i ? 'inset 3px 0 0 #FF1A3C' : 'inset 0 -1px 0 rgba(255,255,255,.04)', pick: () => this.setState({ selNode: i }) };
    });
    const sn = N[st.selNode];
    const raw = [];
    N.forEach((n, i) => {
      const pre = n.d === 0 ? '' : ' '.repeat((n.d - 1) * 6 + 2) + '->  ';
      const ind = ' '.repeat(n.d === 0 ? 2 : (n.d - 1) * 6 + 8);
      raw.push({ t: pre + n.name + '  (cost=' + n.c0.toFixed(2) + '..' + n.c1.toFixed(2) + ' rows=' + n.est + ' width=40)' + (an ? ' (actual time=' + (n.d >= 4 ? 0.021 : n.total * 0.97).toFixed(3) + '..' + n.total.toFixed(3) + ' rows=' + n.act + ' loops=1)' : ''), c: i === slow ? '#ff9aab' : '#ececf0' });
      n.extra.forEach(x => { if (an || x.indexOf('Removed') < 0 && x.indexOf('Memory') < 0) raw.push({ t: ind + x, c: '#a6a6ae' }); });
      if (an && st.buffers && n.buf) raw.push({ t: ind + n.buf.replace(/(\d) (\d)/g, '$1$2'), c: '#8fb4ff' });
    });
    raw.push({ t: 'Planning Time: 1.912 ms', c: '#8e8e96' });
    if (an) raw.push({ t: 'Execution Time: 412.873 ms', c: '#8e8e96' });
    Object.assign(out, {
      analyze: an, anSw: this.sw(an), toggleAnalyze: () => this.setState({ analyze: !an, buffers: an ? false : st.buffers }),
      buffers: st.buffers, bufSw: this.sw(st.buffers), bufFg: an ? '#e8e8ec' : '#55555d', toggleBuffers: () => { if (an) this.setState({ buffers: !st.buffers }); },
      explain: () => this.setState({ explainedAt: '14:07:40', view: 'tree' }),
      planInfo: (an ? 'EXPLAIN ANALYZE' + (st.buffers ? ', BUFFERS' : '') + ' · 412.8 ms execution · 1.9 ms planning' : 'EXPLAIN · estimates only, not executed') + ' · ' + st.explainedAt,
      views: this.seg([['tree', 'Tree'], ['raw', 'Raw']], st.view, (v) => this.setState({ view: v })),
      copyLabel: st.copied ? 'Copied ✓' : 'Copy plan', copyPlan: () => this.setState({ copied: true }),
      hint: an ? 'Seq Scan on orders reads 1.2M rows to keep 32 214 (97% removed by the filter) and takes 90% of the time — an index on orders (created_at) could help.' : 'Seq Scan on orders is the most expensive step (est. 1.2M rows scanned) — an index on orders (created_at) could help. Turn on ANALYZE for real timings.',
      idxLabel: st.idxCopied ? 'Copied ✓' : 'Copy CREATE INDEX', copyIdx: () => this.setState({ idxCopied: true }),
      isTree: !isP && st.view === 'tree', raw: !isP && st.view === 'raw', timeHead: an ? 'Self time' : 'Share of cost', nodes,
      selName: sn.name, selStats: an ? 'est ' + fmtN(sn.est) + ' rows · actual ' + fmtN(sn.act) + ' · self ' + sn.self + ' ms · total ' + sn.total + ' ms · loops 1' : 'est ' + fmtN(sn.est) + ' rows · cost ' + sn.c0.toFixed(2) + '..' + sn.c1.toFixed(2),
      selDet: (sn.extra.join('   ') || 'No extra details') + (an && st.buffers && sn.buf ? '   ' + sn.buf : ''),
      rawLines: raw
    });
    return out;
  }
}'''

build('DataTrip — query parameters and explain plan', MAIN, JS, '/home/claude/canvas/project/ParamsExplain.dc.html')
