from kit import *

TREE_MENU = '''<sc-if value="{{ctxOpen}}" hint-placeholder-val="{{false}}">
<div role="menu" aria-label="{{ctxName}} actions" style="position:absolute;left:46px;top:{{ctxTop}};z-index:9;width:226px;padding:6px;''' + POP + ''';font-size:12.5px">
<div style="padding:3px 10px 5px;font-size:11px;color:#8e8e96">{{ctxKind}} · {{ctxName}}</div>
<sc-for list="{{ctxItems}}" as="i" hint-placeholder-count="9">
<sc-if value="{{i.sep}}" hint-placeholder-val="{{false}}"><div style="height:1px;margin:5px 8px;background:rgba(255,255,255,.1)"></div></sc-if>
<sc-if value="{{i.item}}" hint-placeholder-val="{{true}}"><button role="menuitem" class="hov" onClick="{{i.go}}" style="width:100%;display:flex;align-items:center;gap:8px;height:28px;padding:0 10px;border:0;border-radius:7px;text-align:left;background:{{i.bg}};color:{{i.fg}};font-weight:{{i.w}}"><span style="flex:1">{{i.label}}</span><span style="color:#8e8e96;font-size:11.5px">{{i.key}}</span></button></sc-if>
</sc-for>
</div>
</sc-if>
'''

LINE = '''<div class="mono" style="display:flex;align-items:flex-start;min-height:{{lh}};line-height:{{lh}};font-size:12px;white-space:{{ws}};word-break:break-all">'''

VALUE = '''<sc-if value="{{isValue}}" hint-placeholder-val="{{true}}">
<div class="mono" style="padding:8px 0;font-size:13px;line-height:22px;border-bottom:1px solid rgba(255,255,255,.07)">
<sc-for list="{{code}}" as="ln" hint-placeholder-count="3"><div style="display:flex;white-space:pre"><span style="width:44px;text-align:right;padding-right:16px;box-sizing:border-box;color:#4a4a52;font-size:12px">{{ln.n}}</span>''' + SEGS + '''</div></sc-for>
</div>
<div style="height:42px;flex-shrink:0;display:flex;align-items:center;gap:8px;padding:0 12px;border-bottom:1px solid rgba(255,255,255,.06)">
<span style="height:26px;padding:0 12px;border-radius:999px;background:rgba(255,255,255,.12);display:flex;align-items:center;font-size:12px;font-weight:600">events</span>
<span style="font-size:12px;color:#8e8e96">12 of 200 rows · 41 ms</span>
<span title="Single table with a primary key: cells can be edited" style="height:20px;padding:0 8px;border-radius:999px;display:flex;align-items:center;font-size:11px;color:#6ee08f;background:rgba(48,209,88,.14)">✎ editable</span>
<div style="flex:1"></div>
<span style="font-size:11.5px;color:#6e6e76">double-click a cell or</span>
<button class="pill" onClick="{{toggleOpen}}" style="''' + BTN + ''';background:{{openBtnBg}}">Open value <span style="color:#a6a6ae;margin-left:4px">⇧↵</span></button>
</div>
<div style="flex:1;min-height:0;display:flex">
<div style="flex:1;min-width:0;display:flex;flex-direction:column">
<div class="mono" style="flex:1;min-height:0;overflow:hidden;font-size:12.5px">
<div style="display:grid;grid-template-columns:{{cols}};height:30px;background:rgba(40,40,46,.9);box-shadow:inset 0 -1px 0 rgba(255,255,255,.1)">
<span style="display:flex;align-items:center;justify-content:flex-end;padding-right:10px;color:#4a4a52">#</span>
<sc-for list="{{heads}}" as="h" hint-placeholder-count="4"><span style="display:flex;align-items:center;gap:6px;padding:0 10px;font-family:Inter,sans-serif;font-size:12px;font-weight:600;color:#e8e8ec;box-shadow:inset 1px 0 0 rgba(255,255,255,.06)">{{h.name}}<span style="font-family:JetBrains Mono,monospace;font-weight:400;font-size:10.5px;color:#6e6e76">{{h.type}}</span></span></sc-for>
</div>
<sc-for list="{{rows}}" as="r" hint-placeholder-count="12">
<div style="display:grid;grid-template-columns:{{cols}};height:28px;box-shadow:inset 0 -1px 0 rgba(255,255,255,.05);background:{{r.bg}}">
<span style="display:flex;align-items:center;justify-content:flex-end;padding-right:10px;color:#5a5a62;font-size:11.5px">{{r.n}}</span>
<span style="display:flex;align-items:center;padding:0 10px;color:#ffc56b;box-shadow:inset 1px 0 0 rgba(255,255,255,.06)">{{r.id}}</span>
<span style="display:flex;align-items:center;padding:0 10px;color:#e8e8ec;box-shadow:inset 1px 0 0 rgba(255,255,255,.06)">{{r.kind}}</span>
<button onClick="{{r.pick}}" onDoubleClick="{{r.open}}" title="Double-click to open the value" style="display:block;min-width:0;border:0;text-align:left;padding:0 10px;font:inherit;font-size:12.5px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;background:{{r.cellBg}};color:{{r.cellFg}};box-shadow:{{r.cellRing}}">{{r.payload}}</button>
<span style="display:flex;align-items:center;padding:0 10px;color:#8fd9a8;box-shadow:inset 1px 0 0 rgba(255,255,255,.06);white-space:nowrap;overflow:hidden">{{r.at}}</span>
</div>
</sc-for>
</div>
<sc-if value="{{pending}}" hint-placeholder-val="{{false}}">
<div style="height:40px;flex-shrink:0;display:flex;align-items:center;gap:10px;padding:0 12px;background:rgba(255,159,10,.1);border-top:1px solid rgba(255,159,10,.25);font-size:12px"><span style="width:8px;height:8px;border-radius:50%;background:#ff9f0a"></span><span style="flex:1">1 pending change · <span class="mono">payload</span> of row id {{selId}}</span><button class="pill" onClick="{{revert}}" style="''' + BTN + ''';height:26px">Revert</button><button onClick="{{submit}}" style="''' + BTN_PRI + ''';height:26px">Submit ⇧⌘↵</button></div>
</sc-if>
<sc-if value="{{toast}}" hint-placeholder-val="{{false}}">
<div class="mono" style="height:34px;flex-shrink:0;display:flex;align-items:center;gap:8px;padding:0 12px;border-top:1px solid rgba(255,255,255,.06);font-size:11.5px;color:#6ee08f">✓ {{toast}}</div>
</sc-if>
</div>

<sc-if value="{{open}}" hint-placeholder-val="{{true}}">
<aside aria-label="Value viewer" style="width:452px;flex-shrink:0;display:flex;flex-direction:column;border-left:1px solid rgba(255,255,255,.08);background:rgba(30,29,36,.72);box-shadow:-12px 0 30px rgba(0,0,0,.25)">
<div style="height:44px;flex-shrink:0;display:flex;align-items:center;gap:8px;padding:0 10px 0 14px;border-bottom:1px solid rgba(255,255,255,.06)">
<span style="font-weight:600">payload</span><span class="mono" style="font-size:11px;color:#8e8e96">jsonb · row {{selN}} · id {{selId}}</span><div style="flex:1"></div>
<sc-if value="{{notEditing}}" hint-placeholder-val="{{true}}">
<button class="pill" onClick="{{copy}}" style="''' + BTN + ''';height:26px">{{copyLabel}}</button>
<button class="pill" onClick="{{startEdit}}" style="''' + BTN + ''';height:26px">✎ Edit</button>
</sc-if>
<button aria-label="Close value viewer" class="pill" onClick="{{close}}" style="width:26px;height:26px;border:0;border-radius:999px;background:transparent;color:#a6a6ae">✕</button>
</div>
<div style="height:40px;flex-shrink:0;display:flex;align-items:center;gap:8px;padding:0 12px;border-bottom:1px solid rgba(255,255,255,.06)">
''' + SEGCTL('modes', 'View as') + '''
<button role="switch" aria-checked="{{wrap}}" onClick="{{toggleWrap}}" style="display:flex;align-items:center;gap:6px;height:26px;padding:0 6px;border:0;background:transparent;color:#c8c8ce;font-size:11.5px">''' + SW('wrapSw') + '''Wrap</button>
<sc-if value="{{isJson}}" hint-placeholder-val="{{true}}"><button class="pill" onClick="{{foldAll}}" style="''' + BTN + ''';height:24px;padding:0 9px;font-size:11px">{{foldLabel}}</button></sc-if>
<div style="flex:1"></div><span style="font-size:11px;color:#8e8e96">{{sizeInfo}}</span>
</div>
<div style="flex:1;min-height:0;overflow:auto;padding:8px 0">
<sc-if value="{{showJson}}" hint-placeholder-val="{{true}}">
<sc-for list="{{jlines}}" as="ln" hint-placeholder-count="16">''' + LINE + '''<span style="width:34px;flex-shrink:0;text-align:right;padding-right:6px;box-sizing:border-box;color:#4a4a52;font-size:11px">{{ln.n}}</span><span style="width:14px;flex-shrink:0;display:flex;justify-content:center"><sc-if value="{{ln.canFold}}" hint-placeholder-val="{{false}}"><button aria-label="{{ln.foldTip}}" onClick="{{ln.toggle}}" style="width:14px;height:16px;padding:0;border:0;background:transparent;color:#8e8e96;font-size:9px">{{ln.fold}}</button></sc-if></span><span style="width:{{ln.ind}};flex-shrink:0"></span><span style="flex:1;min-width:0">''' + SEGS + '''</span></div></sc-for>
</sc-if>
<sc-if value="{{showText}}" hint-placeholder-val="{{false}}">
<div class="mono" style="padding:0 14px;font-size:12.5px;line-height:19px;color:#ececf0;white-space:{{ws}};word-break:break-all">{{rawText}}</div>
</sc-if>
<sc-if value="{{showHex}}" hint-placeholder-val="{{false}}">
<div class="mono" style="padding:0 12px;font-size:11.5px;line-height:18px">
<sc-for list="{{hex}}" as="h" hint-placeholder-count="12"><div style="display:flex;gap:12px;white-space:pre"><span style="color:#55555d">{{h.off}}</span><span style="color:#d8d8de">{{h.hex}}</span><span style="color:#8fd9a8">{{h.asc}}</span></div></sc-for>
<div style="margin-top:8px;font-family:Inter,sans-serif;font-size:11.5px;color:#8e8e96">{{hexMore}} Hex is the default view for bytea / BLOB / varbinary columns.</div>
</div>
</sc-if>
<sc-if value="{{editing}}" hint-placeholder-val="{{false}}">
<div style="height:100%;padding:0 10px;box-sizing:border-box"><textarea aria-label="Edit payload" value="{{draft}}" onInput="{{onDraft}}" spellcheck="false" style="width:100%;height:100%;box-sizing:border-box;resize:none;padding:10px 12px;border:0;border-radius:10px;outline:0;background:rgba(0,0,0,.3);box-shadow:inset 0 0 0 1.5px {{draftRing}};color:#ececf0;font-family:JetBrains Mono,monospace;font-size:12.5px;line-height:19px"></textarea></div>
</sc-if>
</div>
<sc-if value="{{editing}}" hint-placeholder-val="{{false}}">
<div style="height:48px;flex-shrink:0;display:flex;align-items:center;gap:8px;padding:0 12px;border-top:1px solid rgba(255,255,255,.06)">
<span style="flex:1;font-size:11.5px;color:{{validFg}}">{{validMsg}}</span>
<button class="pill" onClick="{{cancelEdit}}" style="''' + BTN + '''">Cancel</button>
<button onClick="{{saveEdit}}" style="''' + BTN_PRI + ''';opacity:{{saveOp}}">Save to grid</button>
</div>
</sc-if>
</aside>
</sc-if>
</div>
</sc-if>
'''

DDL = '''<sc-if value="{{isDdl}}" hint-placeholder-val="{{false}}">
<div style="height:46px;flex-shrink:0;display:flex;align-items:center;gap:6px;padding:0 10px;border-bottom:1px solid rgba(255,255,255,.06)">
<button class="pill" onClick="{{toConsole}}" style="height:30px;padding:0 12px;border:0;border-radius:999px;display:flex;align-items:center;gap:7px;font-size:12.5px;background:{{consoleBg}};color:#f2f2f5"><span style="color:#a6a6ae;font-size:12px">›_</span>console · shop</button>
<sc-for list="{{tabs}}" as="t" hint-placeholder-count="2"><span style="height:30px;padding:0 6px 0 12px;border-radius:999px;display:flex;align-items:center;gap:6px;font-size:12.5px;background:{{t.bg}}"><button onClick="{{t.go}}" style="border:0;background:transparent;color:#f2f2f5;padding:0;display:flex;align-items:center;gap:7px;font-size:12.5px"><span style="width:15px;height:15px;border-radius:4px;display:flex;align-items:center;justify-content:center;font-size:8px;font-weight:700;color:#fff;background:{{t.ibg}}">{{t.ic}}</span>{{t.label}}</button><span style="height:17px;padding:0 6px;border-radius:999px;display:flex;align-items:center;font-size:10px;color:#a6a6ae;background:rgba(255,255,255,.08)">read-only</span><button aria-label="Close tab" onClick="{{t.close}}" style="width:20px;height:20px;border:0;border-radius:50%;background:transparent;color:#8e8e96;font-size:10px">✕</button></span></sc-for>
<div style="flex:1"></div>
</div>

<sc-if value="{{hasDdl}}" hint-placeholder-val="{{true}}">
<div style="height:44px;flex-shrink:0;display:flex;align-items:center;gap:10px;padding:0 12px;border-bottom:1px solid rgba(255,255,255,.06)">
<span class="mono" style="font-size:12px;color:#c8c8ce">{{ddlPath}}</span>
<span style="font-size:11.5px;color:#8e8e96">{{ddlKind}}</span>
<div style="flex:1"></div>
<sc-for list="{{opts}}" as="o" hint-placeholder-count="3"><button role="checkbox" aria-checked="{{o.on}}" onClick="{{o.toggle}}" style="display:flex;align-items:center;gap:6px;height:26px;padding:0 4px;border:0;background:transparent;color:{{o.fg}};font-size:12px">''' + CHK('o.c') + '''{{o.label}}</button></sc-for>
<button class="pill" onClick="{{copyDdl}}" style="''' + BTN + '''">{{copyDdlLabel}}</button>
<button onClick="{{openInConsole}}" style="''' + BTN_PRI + '''">Open in console</button>
</div>
<div style="flex:1;min-height:0;overflow:auto;padding:10px 0">
<sc-for list="{{ddl}}" as="ln" hint-placeholder-count="18"><div class="mono" style="display:flex;height:21px;align-items:center;font-size:13px;white-space:pre"><span style="width:44px;flex-shrink:0;text-align:right;padding-right:14px;box-sizing:border-box;color:#4a4a52;font-size:11.5px">{{ln.n}}</span>''' + SEGS + '''</div></sc-for>
</div>
<div style="height:32px;flex-shrink:0;display:flex;align-items:center;gap:12px;padding:0 14px;font-size:11.5px;color:#8e8e96;border-top:1px solid rgba(255,255,255,.06)"><span>{{ddlFoot}}</span><div style="flex:1"></div><span style="color:#6ee08f">{{ddlToast}}</span><span>⌥⌘D from any table, view or routine</span></div>
</sc-if>

<sc-if value="{{noDdl}}" hint-placeholder-val="{{false}}">
<div style="flex:1;min-height:0;padding:10px 0">
<sc-for list="{{consoleLines}}" as="ln" hint-placeholder-count="4"><div class="mono" style="display:flex;height:23px;align-items:center;font-size:13px;white-space:pre"><span style="width:44px;flex-shrink:0;text-align:right;padding-right:14px;box-sizing:border-box;color:#4a4a52;font-size:11.5px">{{ln.n}}</span>''' + SEGS + '''</div></sc-for>
</div>
</sc-if>

<div style="height:44px;flex-shrink:0;display:flex;align-items:center;gap:8px;padding:0 14px;border-top:1px solid rgba(255,255,255,.06);font-size:12px;color:#8e8e96">Right-click in the explorer:
<sc-for list="{{tryOn}}" as="t" hint-placeholder-count="3"><button class="pill" onClick="{{t.go}}" style="''' + BTN + ''';height:26px;background:{{t.bg}}"><span style="color:{{t.ic}};margin-right:6px">{{t.glyph}}</span>{{t.label}}</button></sc-for>
</div>
</sc-if>
'''

MAIN = section_open('Cell value viewer + Show DDL', 2) + VALUE + DDL + SECTION_CLOSE

JS = r'''class Component extends DCLogic {
  constructor(p) { super(p); this.state = { scene: 'value', sel: 2, open: true, mode: 'json', wrap: true, folded: { '$.meta': true, '$.items.0': true, '$.items.1': true }, editing: false, draft: '', edits: {}, pending: false, copied: false, toast: '',
    ctx: 'orders', menu: true, tabs: [], active: '', idx: true, cmt: true, qual: true, ddlCopied: false, ddlToast: '' }; }
''' + JS_HELPERS + JS_KIT + r'''
  tree2(sel) {
    const t = [];
    const row = (d, o) => t.push(Object.assign({ chev: '', meta: '', mc: '#6e6e76', ic: '', ibg: 'transparent', ls: '' }, o, { indent: d * 12, style: 'display:flex;align-items:center;height:22px;padding:0 8px;border-radius:7px;font-size:12.5px;' + (sel && o.label === sel ? 'background:rgba(255,255,255,.12);box-shadow:inset 0 0 0 1px rgba(255,255,255,.14);' : '') }));
    const grp = (n, c) => row(0, { chev: '▾', label: n, meta: c, ls: 'color:#9a9aa2;font-weight:600;font-size:11px;text-transform:uppercase;letter-spacing:.05em' });
    const fol = (d, n, c) => row(d, { chev: '▾', label: n, meta: c, ls: 'color:#a6a6ae' });
    grp('Production', '3');
    row(1, { chev: '▾', ic: 'PG', ibg: '#8e44c4', label: 'Prod PG', meta: '● connected', mc: '#6ee08f' });
    row(2, { chev: '▾', label: 'shop', ls: 'color:#d8d8de' });
    row(3, { chev: '▾', label: 'public', ls: 'color:#d8d8de' });
    fol(4, 'tables', '4');
    ['customers', 'events', 'order_items', 'orders'].forEach(n => row(5, { ic: 'T', ibg: '#3b5b9a', label: n }));
    fol(4, 'views', '1');
    row(5, { ic: 'V', ibg: '#2f7d6d', label: 'v_daily_revenue' });
    fol(4, 'routines', '1');
    row(5, { ic: 'ƒ', ibg: '#7a4bb0', label: 'fn_order_total', meta: '(bigint)' });
    row(2, { chev: '▸', label: 'analytics', ls: 'color:#d8d8de' });
    row(1, { chev: '▸', ic: 'MY', ibg: '#c4701f', label: 'Payments', meta: 'Prod', mc: '#ff7088' });
    grp('Staging', '2');
    row(1, { chev: '▸', ic: 'MY', ibg: '#c4701f', label: 'Stage MySQL', meta: 'Stage', mc: '#ffb340' });
    row(1, { chev: '▸', ic: 'RD', ibg: '#d82c20', label: 'Stage Redis', meta: 'Stage', mc: '#ffb340' });
    grp('Local', '1');
    row(1, { chev: '▸', ic: 'SQ', ibg: '#2a9d4a', label: 'Local sandbox' });
    return t;
  }
  payload(i) {
    const kinds = ['order.paid', 'order.created', 'order.paid', 'order.shipped', 'order.created', 'order.paid', 'order.refunded', 'order.created', 'order.paid', 'order.shipped', 'order.created', 'order.paid'];
    const emails = ['m.rossi@example.com', 'j.okafor@example.com', 'a.lindqvist@example.com', 'k.tanaka@example.com'];
    const cities = ['Milan', 'Lagos', 'Uppsala', 'Osaka'];
    return { event: kinds[i], order_id: 48224 - i, customer: { id: 1040 + (i * 7) % 23, email: emails[i % 4], tier: ['gold', 'silver', 'bronze'][i % 3] },
      items: [{ sku: 'CUE-ASH-58', qty: 1, price: 189 }, { sku: 'CHALK-BLU-12', qty: 2, price: 6.5 }].slice(0, 1 + ((i + 1) % 2)),
      shipping: { method: i % 2 ? 'standard' : 'express', city: cities[i % 4] }, gift_wrap: i % 3 === 0, coupon: i % 4 === 1 ? 'WINTER10' : null,
      meta: { source: 'web', ip_country: 'IT', ua: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_6) AppleWebKit/605.1.15' } };
  }
  pp(v, key, path, depth, comma, out, folded) {
    const P = '#a6a6ae'; const cm = comma ? [{ t: ',', c: P }] : [];
    const kseg = key !== null ? [{ t: JSON.stringify(key), c: '#8fb4ff' }, { t: ': ', c: P }] : [];
    if (v === null || typeof v !== 'object') {
      const c = v === null ? '#6e6e76' : typeof v === 'string' ? '#8fd9a8' : typeof v === 'number' ? '#ffc56b' : '#c99bff';
      out.push({ depth, path: '', segs: kseg.concat([{ t: JSON.stringify(v), c }], cm) }); return;
    }
    const arr = Array.isArray(v); const ks = arr ? v.map((_, i) => i) : Object.keys(v); const o = arr ? '[' : '{', cl = arr ? ']' : '}';
    if (folded[path]) { out.push({ depth, path, folded: true, segs: kseg.concat([{ t: o, c: P }, { t: ' … ', c: '#8e8e96', bg: 'rgba(255,255,255,.08)' }, { t: cl, c: P }], cm, [{ t: '   ' + ks.length + (arr ? ' items' : ' keys'), c: '#55555d' }]) }); return; }
    out.push({ depth, path, folded: false, segs: kseg.concat([{ t: o, c: P }]) });
    ks.forEach((k, j) => this.pp(v[k], arr ? null : k, path + '.' + k, depth + 1, j < ks.length - 1, out, folded));
    out.push({ depth, path: '', segs: [{ t: cl, c: P }].concat(cm) });
  }
  ddlSrc(obj) {
    if (obj === 'v_daily_revenue') return [
      ['-- shop.public.v_daily_revenue · view · Prod PG', ''],
      ['CREATE OR REPLACE VIEW public.v_daily_revenue AS', ''],
      ['SELECT date_trunc(\'day\', o.created_at)::date AS day,', ''],
      ['       count(*)                               AS orders,', ''],
      ['       sum(o.total)                           AS revenue', ''],
      ['FROM public.orders o', ''],
      ['WHERE o.status IN (\'paid\', \'shipped\')', ''],
      ['GROUP BY 1;', ''], ['', ''],
      ['COMMENT ON VIEW public.v_daily_revenue IS \'Paid revenue per day, used by the finance dashboard\';', 'cmt'], ['', 'cmt'],
      ['GRANT SELECT ON public.v_daily_revenue TO reporting;', 'grant']];
    if (obj === 'fn_order_total') return [
      ['-- shop.public.fn_order_total(bigint) · function · Prod PG', ''],
      ['CREATE OR REPLACE FUNCTION public.fn_order_total(p_order_id bigint)', ''],
      ['    RETURNS numeric', ''],
      ['    LANGUAGE sql', ''],
      ['    STABLE', ''],
      ['AS $$', ''],
      ['  SELECT coalesce(sum(i.qty * i.price), 0)', ''],
      ['  FROM public.order_items i', ''],
      ['  WHERE i.order_id = p_order_id;', ''],
      ['$$;', ''], ['', ''],
      ['COMMENT ON FUNCTION public.fn_order_total(bigint) IS \'Sum of line items for one order\';', 'cmt'], ['', 'cmt'],
      ['GRANT EXECUTE ON FUNCTION public.fn_order_total(bigint) TO reporting;', 'grant']];
    return [
      ['-- shop.public.orders · table · Prod PG', ''],
      ['CREATE TABLE public.orders (', ''],
      ['    id           bigint GENERATED ALWAYS AS IDENTITY,', ''],
      ['    customer_id  bigint        NOT NULL,', ''],
      ['    status       text          NOT NULL DEFAULT \'pending\',', ''],
      ['    total        numeric(12,2) NOT NULL DEFAULT 0,', ''],
      ['    currency     char(3)       NOT NULL DEFAULT \'EUR\',', ''],
      ['    created_at   timestamptz   NOT NULL DEFAULT now(),', ''],
      ['    paid_at      timestamptz,', ''],
      ['    CONSTRAINT orders_pkey PRIMARY KEY (id),', ''],
      ['    CONSTRAINT orders_customer_fk FOREIGN KEY (customer_id) REFERENCES public.customers (id),', ''],
      ['    CONSTRAINT orders_status_chk CHECK (status IN (\'pending\', \'paid\', \'shipped\', \'cancelled\'))', ''],
      [');', ''], ['', 'idx'],
      ['CREATE INDEX orders_customer_idx ON public.orders USING btree (customer_id);', 'idx'],
      ['CREATE INDEX orders_created_idx ON public.orders USING btree (created_at DESC);', 'idx'], ['', 'cmt'],
      ['COMMENT ON TABLE public.orders IS \'One row per checkout\';', 'cmt'],
      ['COMMENT ON COLUMN public.orders.total IS \'Gross amount incl. VAT\';', 'cmt'], ['', 'grant'],
      ['GRANT SELECT ON public.orders TO reporting;', 'grant']];
  }
  renderVals() {
    const st = this.state;
    const scenes = this.sceneBar([['value', 'Cell value viewer'], ['ddl', 'Show DDL']]);
    const captions = {
      value: 'Double-click a long cell, press ⇧↵ or use Open value: a viewer docks right of the grid and follows the selected cell. JSON is formatted with folding and colors; Text, Hex (default for bytea/BLOB), wrap, size and Copy. On editable results, Edit validates as you type and Save puts the value in the grid as a pending edit, submitted like any cell edit.',
      ddl: 'Right-click a table, view or routine in the explorer → Show DDL (⌥⌘D). A read-only tab shows the full CREATE statement: columns, constraints, indexes, comments and grants (each can be hidden), syntax-highlighted. Views and functions show their source. Copy it, or Open in console to edit and run a changed version. Try the three objects below.'
    };
    const tabsOpen = st.tabs.length > 0;
    const out = { scenes, caption: captions[st.scene], isValue: st.scene === 'value', isDdl: st.scene === 'ddl' };

    // ---------- value viewer ----------
    const code = ['SELECT id, kind, payload, created_at', 'FROM shop.public.events', "WHERE kind LIKE 'order.%' ORDER BY id DESC;"].map((l, i) => ({ n: i + 1, segs: this.hl(l) }));
    const cur = (i) => st.edits[i] !== undefined ? st.edits[i] : this.payload(i);
    const rows = [];
    for (let i = 0; i < 12; i++) {
      const sel = i === st.sel; const edited = st.edits[i] !== undefined && st.pending && sel;
      const p = JSON.stringify(cur(i));
      rows.push({ n: i + 1, id: 90421 - i, kind: this.payload(i).event, payload: p.length > 70 ? p.slice(0, 70) + '…' : p, at: '2026-11-27 09:' + String(58 - i * 3).padStart(2, '0') + ':' + String((i * 17) % 60).padStart(2, '0'),
        bg: sel ? 'rgba(120,140,190,.14)' : 'transparent', cellBg: edited ? 'rgba(255,159,10,.16)' : sel ? 'rgba(255,26,60,.12)' : 'transparent', cellFg: edited ? '#ffc56b' : '#d8d8de',
        cellRing: sel ? 'inset 0 0 0 1.5px #FF1A3C' : 'inset 1px 0 0 rgba(255,255,255,.06)',
        pick: () => this.setState({ sel: i, editing: false, copied: false, toast: '' }), open: () => this.setState({ sel: i, open: true, editing: false, copied: false }) });
    }
    const v = cur(st.sel); const mini = JSON.stringify(v);
    const jl = []; this.pp(v, null, '$', 0, false, jl, st.folded);
    const jlines = jl.map((l, i) => ({ n: i + 1, ind: (l.depth * 16) + 'px', canFold: !!l.path, fold: l.folded ? '▸' : '▾', foldTip: l.folded ? 'Unfold' : 'Fold',
      toggle: () => { const f = Object.assign({}, st.folded); if (f[l.path]) delete f[l.path]; else f[l.path] = true; this.setState({ folded: f }); },
      segs: l.segs.map(s => Object.assign({ bg: 'transparent', ring: 'none' }, s)) }));
    const anyFolded = Object.keys(st.folded).length > 0;
    const hex = [];
    for (let o = 0; o < Math.min(mini.length, 16 * 20); o += 16) {
      const ch = mini.slice(o, o + 16).split('');
      hex.push({ off: o.toString(16).padStart(8, '0'), hex: ch.map(c => c.charCodeAt(0).toString(16).padStart(2, '0')).join(' ').padEnd(47, ' '), asc: ch.join('') });
    }
    let valid = true, vmsg = '✓ Valid JSON';
    if (st.editing) { try { JSON.parse(st.draft); } catch (e) { valid = false; vmsg = '✕ ' + e.message.replace(/^JSON\.parse: /, ''); } }
    const pretty = JSON.stringify(v, null, 2);
    const modes = this.seg([['text', 'Text'], ['json', 'JSON'], ['hex', 'Hex']], st.mode, (m) => this.setState({ mode: m, copied: false }));
    Object.assign(out, {
      tree: this.tree2(st.scene === 'value' ? 'events' : (st.menu ? st.ctx : (st.active || st.ctx))), code, rows,
      cols: st.open ? '38px 64px 116px minmax(0,1fr) 170px' : '40px 80px 140px minmax(0,1fr) 170px',
      heads: [{ name: 'id', type: 'bigint' }, { name: 'kind', type: 'text' }, { name: 'payload', type: 'jsonb' }, { name: 'created_at', type: 'timestamptz' }],
      open: st.open, toggleOpen: () => this.setState({ open: !st.open, editing: false }), openBtnBg: st.open ? 'rgba(255,255,255,.2)' : 'rgba(118,118,128,.24)',
      close: () => this.setState({ open: false, editing: false }), selN: st.sel + 1, selId: 90421 - st.sel,
      notEditing: !st.editing, editing: st.editing, modes, isJson: st.mode === 'json' && !st.editing,
      showJson: st.mode === 'json' && !st.editing, showText: st.mode === 'text' && !st.editing, showHex: st.mode === 'hex' && !st.editing,
      wrap: st.wrap, wrapSw: this.sw(st.wrap), toggleWrap: () => this.setState({ wrap: !st.wrap }), ws: st.wrap ? 'pre-wrap' : 'pre', lh: '18px',
      jlines, foldLabel: anyFolded ? 'Unfold all' : 'Fold all', foldAll: () => { if (anyFolded) this.setState({ folded: {} }); else { const f = {}; Object.keys(v).forEach(k => { if (v[k] && typeof v[k] === 'object') f['$.' + k] = true; }); this.setState({ folded: f }); } },
      rawText: mini, hex, hexMore: mini.length > 320 ? '… ' + (mini.length - 320) + ' more bytes.' : '',
      sizeInfo: (st.mode === 'hex' ? mini.length + ' bytes' : (mini.length / 1024).toFixed(2) + ' KB') + (st.mode === 'json' ? ' · ' + pretty.split('\n').length + ' lines' : st.mode === 'text' ? ' · 1 line' : ''),
      copyLabel: st.copied ? 'Copied ✓' : 'Copy', copy: () => this.setState({ copied: true }),
      startEdit: () => this.setState({ editing: true, draft: pretty, copied: false }), draft: st.draft, onDraft: (e) => this.setState({ draft: e.target.value }),
      draftRing: valid ? 'rgba(255,255,255,.1)' : 'rgba(255,69,58,.7)', validMsg: vmsg, validFg: valid ? '#6ee08f' : '#ff8f87', saveOp: valid ? 1 : 0.4,
      cancelEdit: () => this.setState({ editing: false }),
      saveEdit: () => { if (!st.editing || !valid) return; const e = Object.assign({}, st.edits); e[st.sel] = JSON.parse(st.draft); this.setState({ edits: e, editing: false, pending: true, toast: '' }); },
      pending: st.pending, toast: st.toast,
      revert: () => { const e = Object.assign({}, st.edits); delete e[st.sel]; this.setState({ edits: e, pending: false }); },
      submit: () => this.setState({ pending: false, toast: 'UPDATE shop.public.events SET payload = $1 WHERE id = ' + (90421 - st.sel) + ' · 1 row · 12 ms' })
    });

    // ---------- DDL ----------
    const objs = { orders: { kind: 'Table', ic: 'T', ibg: '#3b5b9a', glyph: '▦', gc: '#8fb4ff', idx: 8 }, v_daily_revenue: { kind: 'View', ic: 'V', ibg: '#2f7d6d', glyph: '◫', gc: '#6ee0c0', idx: 10 }, fn_order_total: { kind: 'Function', ic: 'ƒ', ibg: '#7a4bb0', glyph: 'ƒ', gc: '#d9a6ff', idx: 12 } };
    const showDdl = () => { const tabs = st.tabs.indexOf(st.ctx) >= 0 ? st.tabs : st.tabs.concat([st.ctx]); this.setState({ tabs, active: st.ctx, menu: false, ddlCopied: false, ddlToast: '' }); };
    const ci = (label, key, go, hot) => ({ item: true, sep: false, label, key: key || '', go: go || (() => this.setState({ menu: false })), bg: hot ? 'rgba(255,26,60,.2)' : 'transparent', fg: hot ? '#fff' : '#f2f2f5', w: hot ? 600 : 400 });
    const sep = { sep: true, item: false };
    const o = objs[st.ctx];
    const ctxItems = (st.ctx === 'orders' ? [ci('Open data', '⌘↓'), ci('New console here', '⇧⌘N')] : st.ctx === 'v_daily_revenue' ? [ci('Open data', '⌘↓')] : [ci('Run function…', '')])
      .concat([ci('Copy qualified name', '⇧⌘C'), sep, ci('Show DDL', '⌥⌘D', showDdl, true), ci('Generate SQL', '▸'), sep])
      .concat(st.ctx === 'orders' ? [ci('Design table…', ''), ci('Import data…', '')] : [ci('Edit source in console', '')])
      .concat([sep, ci('Refresh', '⌘R')]);
    const act = st.active && st.tabs.indexOf(st.active) >= 0 ? st.active : '';
    const src = this.ddlSrc(act || 'orders').filter(l => (l[1] !== 'idx' || st.idx) && (l[1] !== 'cmt' || st.cmt) && (l[1] !== 'grant' || st.grant !== false))
      .map(l => st.qual ? l[0] : l[0].replace(/public\./g, ''));
    const ddl = src.map((l, i) => ({ n: i + 1, segs: this.hl(l) }));
    const isTable = act === 'orders';
    const mk = (k, label, on, enabled) => ({ label, on, c: this.chk(on), fg: enabled ? '#c8c8ce' : '#55555d', toggle: () => { if (enabled) this.setState({ [k]: !on }); } });
    const opts = [mk('idx', 'Indexes', st.idx, isTable), mk('cmt', 'Comments', st.cmt, true), mk('qual', 'Schema-qualified', st.qual, true)];
    Object.assign(out, {
      ctxOpen: st.scene === 'ddl' && st.menu, ctxTop: ((o.idx + 1) * 22 + 2) + 'px', ctxName: st.ctx, ctxKind: o.kind, ctxItems,
      consoleBg: act ? 'transparent' : 'rgba(255,255,255,.13)', toConsole: () => this.setState({ active: '', menu: false }),
      tabs: st.tabs.map(t => ({ label: t + ' — DDL', ic: objs[t].ic, ibg: objs[t].ibg, bg: t === act ? 'rgba(255,255,255,.13)' : 'transparent',
        go: () => this.setState({ active: t, menu: false, ddlCopied: false, ddlToast: '' }),
        close: () => { const tabs = st.tabs.filter(x => x !== t); this.setState({ tabs, active: t === act ? (tabs[tabs.length - 1] || '') : act }); } })),
      hasDdl: !!act, noDdl: !act, ddl, opts,
      ddlPath: act ? 'shop.public.' + act + (act === 'fn_order_total' ? '(bigint)' : '') : '', ddlKind: act ? objs[act].kind + ' · Prod PG' : '',
      copyDdlLabel: st.ddlCopied ? 'Copied ✓' : 'Copy', copyDdl: () => this.setState({ ddlCopied: true }),
      openInConsole: () => this.setState({ ddlToast: '✓ Opened in a new console on Prod PG · shop (not run)' }), ddlToast: st.ddlToast,
      ddlFoot: act ? 'Read from the catalog · ' + src.length + ' lines · 14:02' : '',
      consoleLines: ['-- Right-click a table, view or function in the explorer', '-- and choose Show DDL (⌥⌘D).', 'SELECT * FROM shop.public.orders LIMIT 100;'].map((l, i) => ({ n: i + 1, segs: this.hl(l) })),
      tryOn: Object.keys(objs).map(k => ({ label: k, glyph: objs[k].glyph, ic: objs[k].gc, bg: st.menu && st.ctx === k ? 'rgba(255,255,255,.2)' : 'rgba(118,118,128,.24)', go: () => this.setState({ ctx: k, menu: true }) }))
    });
    return out;
  }
}'''

build('DataTrip — cell value viewer and Show DDL', MAIN, JS, '/home/claude/canvas/project/ValueDdl.dc.html', TREE_MENU)
