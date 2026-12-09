from paykit import *

def PREVIEW2():
    return ('<div style="height:38px;flex-shrink:0;display:flex;align-items:center;gap:8px;padding:0 12px;border-bottom:1px dashed rgba(255,255,255,.1);font-size:11px;color:#6e6e76;overflow:hidden;white-space:nowrap"><span style="font-weight:600;letter-spacing:.06em;text-transform:uppercase;font-size:10px">Preview</span>'
            '<span style="margin-left:6px">{{pvLabel1}}</span><div style="display:flex;gap:4px"><sc-for list="{{pv1}}" as="o" hint-placeholder-count="3"><button class="pill" onClick="{{o.pick}}" style="height:24px;padding:0 9px;border:0;border-radius:999px;font-size:11px;background:{{o.bg}};color:{{o.fg}};font-weight:{{o.w}}">{{o.label}}</button></sc-for></div>'
            '<span style="margin-left:10px">{{pvLabel2}}</span><div style="display:flex;gap:4px"><sc-for list="{{pv2}}" as="o" hint-placeholder-count="3"><button class="pill" onClick="{{o.pick}}" style="height:24px;padding:0 9px;border:0;border-radius:999px;font-size:11px;background:{{o.bg}};color:{{o.fg}};font-weight:{{o.w}}">{{o.label}}</button></sc-for></div>'
            '<div style="flex:1"></div><sc-if value="{{pvAction}}" hint-placeholder-val="{{false}}"><button class="pill" onClick="{{pvDo}}" style="height:24px;padding:0 10px;border:0;border-radius:999px;font-size:11px;background:rgba(118,118,128,.24);color:#f2f2f5">{{pvAction}}</button></sc-if></div>')

POPUP = '''<sc-if value="{{popOpen}}" hint-placeholder-val="{{true}}">
<div style="position:absolute;left:{{popX}};top:{{popY}};z-index:8;display:flex;align-items:flex-start;gap:6px">
<div role="listbox" aria-label="Completions" style="width:{{popW}};padding:4px;''' + MENU_BG + '''">
<sc-for list="{{pop}}" as="it" hint-placeholder-count="8">
<sc-if value="{{it.head}}" hint-placeholder-val="{{false}}"><div style="display:flex;align-items:center;gap:6px;height:22px;padding:4px 10px 0;font-size:10.5px;font-weight:600;letter-spacing:.05em;text-transform:uppercase;color:#8e8e96">{{it.head}}<div style="flex:1"></div><span style="text-transform:none;letter-spacing:0;font-weight:500;color:#6e6e76">{{it.headNote}}</span></div></sc-if>
<sc-if value="{{it.item}}" hint-placeholder-val="{{true}}"><button role="option" onClick="{{it.pick}}" onMouseEnter="{{it.hover}}" class="mono" style="display:flex;align-items:center;gap:8px;width:100%;height:25px;padding:0 10px;border:0;border-radius:8px;background:{{it.bg}};color:#ececf0;text-align:left;font-size:12.5px;white-space:nowrap">
<sc-if value="{{it.key}}" hint-placeholder-val="{{false}}"><span style="height:15px;padding:0 4px;border-radius:4px;display:flex;align-items:center;font:600 9.5px Inter,sans-serif;color:{{it.keyFg}};background:{{it.keyBg}}">{{it.key}}</span></sc-if>
<span style="overflow:hidden;text-overflow:ellipsis"><span>{{it.pre}}</span><span style="color:#ff7088">{{it.m}}</span><span>{{it.l}}</span><span style="color:#a6a6ae">{{it.x}}</span></span>
<div style="flex:1"></div>
<span style="color:{{it.dc}};font-size:11.5px">{{it.d}}</span>
</button></sc-if>
</sc-for>
<div style="display:flex;gap:12px;height:24px;align-items:center;padding:2px 10px 0;margin-top:3px;border-top:1px solid rgba(255,255,255,.07);font-size:11px;color:#6e6e76">{{popFoot}}</div>
</div>
<sc-if value="{{infoOpen}}" hint-placeholder-val="{{true}}">
<div role="note" style="width:268px;padding:10px 12px;display:flex;flex-direction:column;gap:5px;''' + MENU_BG + ''';font-size:12px;line-height:17px">
<div class="mono" style="font-weight:600;font-size:12px;color:#f2f2f5">{{infoTitle}}</div>
<sc-for list="{{infoRows}}" as="r" hint-placeholder-count="3"><div style="display:flex;gap:8px"><span style="width:62px;flex-shrink:0;color:#8e8e96">{{r.k}}</span><span class="mono" style="color:{{r.c}};font-size:11.5px">{{r.v}}</span></div></sc-for>
<sc-if value="{{infoComment}}" hint-placeholder-val="{{true}}"><div style="color:#c8c8ce;padding-top:4px;border-top:1px solid rgba(255,255,255,.07)">{{infoComment}}</div></sc-if>
</div>
</sc-if>
</div>
</sc-if>
'''

PROBCARD = '''<sc-if value="{{pcOpen}}" hint-placeholder-val="{{false}}">
<div role="dialog" aria-label="Problem" style="position:absolute;left:{{pcX}};top:{{pcY}};transform:{{pcT}};z-index:9;width:420px;''' + CARD + ''';overflow:hidden">
<div style="display:flex;gap:9px;padding:11px 12px 8px">
<span style="width:18px;height:18px;flex-shrink:0;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:10px;font-weight:700;color:{{pcIcFg}};background:{{pcIcBg}}">{{pcIc}}</span>
<div style="flex:1;min-width:0"><div style="font-weight:600;font-size:12.5px;line-height:18px">{{pcMsg}}</div><div style="font-size:11.5px;color:#a6a6ae;line-height:17px;margin-top:2px">{{pcMore}}</div><div style="font-size:10.5px;color:#6e6e76;margin-top:4px">{{pcInsp}}</div></div>
</div>
<div role="menu" aria-label="Quick fixes" style="padding:4px 6px 6px;border-top:1px solid rgba(255,255,255,.07)">
<div style="height:22px;display:flex;align-items:center;padding:0 8px;font-size:10.5px;font-weight:600;letter-spacing:.05em;text-transform:uppercase;color:#8e8e96">Quick fixes<div style="flex:1"></div><span style="text-transform:none;letter-spacing:0;font-weight:500">⌥↵</span></div>
<sc-for list="{{pcFixes}}" as="f" hint-placeholder-count="2"><button role="menuitem" class="hov" onClick="{{f.go}}" style="width:100%;display:flex;align-items:center;gap:8px;height:28px;padding:0 8px;border:0;border-radius:8px;text-align:left;font-size:12.5px;color:#f2f2f5;background:{{f.bg}}"><span style="width:14px;color:#ffc56b">{{f.ic}}</span>{{f.label}}<div style="flex:1"></div><span style="font-size:11px;color:#7c7c84">{{f.key}}</span></button></sc-for>
<div style="height:1px;margin:4px 8px;background:rgba(255,255,255,.07)"></div>
<button role="menuitem" class="hov" onClick="{{pcOff}}" style="width:100%;display:flex;align-items:center;gap:8px;height:28px;padding:0 8px;border:0;border-radius:8px;text-align:left;font-size:12.5px;color:#a6a6ae;background:transparent"><span style="width:14px">⊘</span>{{pcOffLabel}}</button>
</div>
</div>
</sc-if>
'''

HOVERCARD = '''<sc-if value="{{hcOpen}}" hint-placeholder-val="{{false}}">
<div role="tooltip" style="position:absolute;left:{{hcX}};top:{{hcY}};z-index:9;width:440px;''' + CARD + ''';overflow:hidden">
<div style="display:flex;align-items:center;gap:9px;padding:11px 12px 6px">
<span style="width:20px;height:20px;border-radius:5px;display:flex;align-items:center;justify-content:center;font-size:10px;font-weight:700;color:{{hcIcFg}};background:{{hcIcBg}}">{{hcIc}}</span>
<span class="mono" style="font-weight:600;font-size:12.5px">{{hcTitle}}</span><span style="font-size:11.5px;color:#8e8e96">{{hcKind}}</span>
</div>
<sc-if value="{{hcComment}}" hint-placeholder-val="{{true}}"><div style="padding:0 12px 8px 41px;font-size:12px;color:#c8c8ce;line-height:17px">{{hcComment}}</div></sc-if>
<div style="padding:6px 12px 10px 41px;display:flex;flex-direction:column;gap:3px;border-top:1px solid rgba(255,255,255,.06)">
<sc-for list="{{hcRows}}" as="r" hint-placeholder-count="5"><div style="display:flex;gap:10px;font-size:12px;line-height:18px"><span style="width:96px;flex-shrink:0;color:#8e8e96">{{r.k}}</span><span style="color:{{r.c}}">{{r.v}}</span></div></sc-for>
</div>
<div style="display:flex;gap:6px;padding:8px 12px;border-top:1px solid rgba(255,255,255,.07);background:rgba(255,255,255,.02)">
<sc-for list="{{hcActions}}" as="a" hint-placeholder-count="3"><button class="pill" onClick="{{a.go}}" style="height:26px;padding:0 10px;border:0;border-radius:999px;background:rgba(118,118,128,.24);color:#f2f2f5;font-size:12px">{{a.label}} <span style="color:#8e8e96;margin-left:3px">{{a.key}}</span></button></sc-for>
</div>
</div>
</sc-if>
'''

PROBLIST = '''<sc-if value="{{plOpen}}" hint-placeholder-val="{{false}}">
<div role="dialog" aria-label="Problems" style="position:absolute;left:50%;margin-left:-280px;bottom:62px;z-index:9;width:560px;''' + CARD + ''';overflow:hidden">
<div style="display:flex;align-items:center;gap:8px;padding:10px 12px 8px"><b style="font-size:13px">Problems</b><span style="font-size:11.5px;color:#8e8e96">{{plSub}}</span><div style="flex:1"></div><button class="pill" onClick="{{goSettings}}" style="height:24px;padding:0 10px;border:0;border-radius:999px;background:rgba(118,118,128,.24);color:#f2f2f5;font-size:11.5px">Configure…</button><button aria-label="Close" onClick="{{closeList}}" style="width:24px;height:24px;border:0;border-radius:50%;background:transparent;color:#8e8e96">✕</button></div>
<div style="padding:0 6px 6px">
<sc-for list="{{plRows}}" as="p" hint-placeholder-count="6"><button class="hov" onClick="{{p.go}}" style="width:100%;display:flex;align-items:center;gap:9px;height:28px;padding:0 8px;border:0;border-radius:8px;text-align:left;font-size:12.5px;color:#e8e8ec;background:{{p.bg}}"><span style="width:16px;height:16px;flex-shrink:0;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:9px;font-weight:700;color:{{p.icFg}};background:{{p.icBg}}">{{p.ic}}</span><span style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">{{p.msg}}</span><span style="font-size:11px;color:#7c7c84">{{p.where}}</span></button></sc-for>
<sc-if value="{{plEmpty}}" hint-placeholder-val="{{false}}"><div style="padding:14px 8px;color:#8e8e96;font-size:12.5px;text-align:center">No problems — every inspection passes.</div></sc-if>
</div>
</div>
</sc-if>
'''

SETTINGS = '''<sc-if value="{{isSettings}}" hint-placeholder-val="{{false}}">
<div style="position:absolute;inset:0;z-index:12;background:rgba(6,6,10,.5);display:flex;align-items:center;justify-content:center">
<div role="dialog" aria-label="Settings" style="width:940px;height:590px;display:flex;border-radius:22px;overflow:hidden;background:rgba(34,33,40,.94);box-shadow:inset 0 1px 0 rgba(255,255,255,.1),inset 0 0 0 .5px rgba(255,255,255,.08),0 30px 90px rgba(0,0,0,.6)">
<nav style="width:196px;flex-shrink:0;padding:16px 10px;display:flex;flex-direction:column;gap:2px;background:rgba(0,0,0,.16);border-right:1px solid rgba(255,255,255,.06)">
<div style="padding:0 10px 10px;font-size:16px;font-weight:700">Settings</div>
<sc-for list="{{stNav}}" as="c" hint-placeholder-count="8"><div style="display:flex;align-items:center;gap:9px;height:30px;padding:0 9px;border-radius:9px;font-size:12.5px;background:{{c.bg}};color:{{c.fg}};font-weight:{{c.w}}"><span style="width:20px;height:20px;border-radius:6px;display:flex;align-items:center;justify-content:center;font-size:10px;font-weight:700;color:#fff;background:{{c.ibg}}">{{c.ic}}</span>{{c.label}}<sc-if value="{{c.isNew}}" hint-placeholder-val="{{false}}"><span style="margin-left:auto;font-size:9.5px;font-weight:700;color:#ff9aab">NEW</span></sc-if></div></sc-for>
</nav>
<div style="flex:1;min-width:0;display:flex;flex-direction:column">
<div style="height:54px;flex-shrink:0;display:flex;align-items:center;gap:12px;padding:0 24px;border-bottom:1px solid rgba(255,255,255,.06)"><span style="font-size:15px;font-weight:600">Code insight</span><span style="color:#8e8e96;font-size:12px">Completion and inspections in SQL consoles</span><div style="flex:1"></div><button class="pill" onClick="{{resetSettings}}" style="''' + BTN + '''">Reset section</button></div>
<div style="flex:1;min-height:0;overflow:hidden;padding:12px 24px;display:flex;flex-direction:column;gap:8px">
<div style="font-size:11px;font-weight:600;letter-spacing:.05em;text-transform:uppercase;color:#8e8e96">Completion</div>
<sc-for list="{{stComp}}" as="r" hint-placeholder-count="3"><button role="switch" aria-checked="{{r.on}}" onClick="{{r.go}}" style="display:flex;align-items:center;gap:12px;border:0;background:transparent;padding:0;text-align:left;color:#f2f2f5"><span style="flex:1;min-width:0"><span style="display:block;font-size:12.5px">{{r.title}}</span><span style="display:block;font-size:11.5px;color:#8e8e96">{{r.desc}}</span></span>''' + SW('r') + '''</button></sc-for>
<div style="display:flex;align-items:center;gap:12px"><span style="flex:1;font-size:12.5px">Table aliases<span style="display:block;font-size:11.5px;color:#8e8e96">{{aliasDesc}}</span></span>''' + SEGCTL('stAlias', 'Table aliases') + '''</div>
<div style="display:flex;align-items:center;gap:8px;margin-top:2px"><span style="font-size:11px;font-weight:600;letter-spacing:.05em;text-transform:uppercase;color:#8e8e96">Inspections</span><span style="font-size:11.5px;color:#6e6e76">run locally on the loaded schema · nothing is sent to the server</span></div>
<div style="border-radius:12px;background:rgba(255,255,255,.03);box-shadow:inset 0 0 0 1px rgba(255,255,255,.05);overflow:hidden">
<sc-for list="{{stInsp}}" as="r" hint-placeholder-count="7"><div style="display:flex;align-items:center;gap:12px;height:31px;padding:0 12px;box-shadow:inset 0 -1px 0 rgba(255,255,255,.04);opacity:{{r.op}}">
<button role="switch" aria-checked="{{r.on}}" aria-label="{{r.name}}" onClick="{{r.go}}" style="border:0;background:transparent;padding:0;display:flex">''' + SW('r') + '''</button>
<span style="flex:1;min-width:0;font-size:12.5px">{{r.name}}<span style="margin-left:8px;font-size:11px;color:#7c7c84">{{r.note}}</span></span>
''' + SEGCTL('r.sev', 'Severity') + '''
</div></sc-for>
</div>
<div style="display:flex;align-items:center;gap:12px"><span style="flex:1;font-size:12.5px">“SELECT * on a large table” starts at<span style="display:block;font-size:11.5px;color:#8e8e96">Planner row estimate from the catalog (no query is run). Also used to rank JOIN suggestions.</span></span>''' + SEGCTL('stStar', 'Large table threshold') + '''</div>
</div>
</div>
</div>
</div>
</sc-if>
'''

STAGE = PREVIEW2() + '''
<div style="flex:1;min-height:0;position:relative;display:flex;flex-direction:column;padding-top:56px">
''' + CAPSULE + PRODBAR + '''
<div style="position:relative;z-index:5;flex-shrink:0;height:{{edH}};padding:6px 0 0">
<sc-if value="{{ddlHead}}" hint-placeholder-val="{{false}}"><div style="height:30px;display:flex;align-items:center;gap:8px;padding:0 14px;margin:-6px 0 4px;font-size:12px;color:#a6a6ae;border-bottom:1px solid rgba(255,255,255,.06)"><b style="color:#f2f2f5;font-weight:600">DDL</b>{{ddlHead}}<div style="flex:1"></div><span class="pill" style="height:22px;padding:0 9px;border-radius:999px;background:rgba(118,118,128,.24);display:flex;align-items:center;font-size:11.5px;color:#f2f2f5">Copy</span></div></sc-if>
<sc-for list="{{lines}}" as="ln" hint-placeholder-count="10">''' + LINE + '''</sc-for>
<sc-for list="{{ticks}}" as="k" hint-placeholder-count="4"><span style="position:absolute;right:6px;top:{{k.y}};width:8px;height:3px;border-radius:2px;background:{{k.c}}"></span></sc-for>
''' + POPUP + PROBCARD + HOVERCARD + '''
</div>
<div style="flex:1;min-height:0;position:relative;border-top:1px solid rgba(255,255,255,.06);display:flex;align-items:flex-start;justify-content:center;padding-top:44px;color:#6e6e76;font-size:12.5px">{{resText}}</div>
''' + PILL + PROBLIST + '''
<sc-if value="{{toast}}" hint-placeholder-val="{{false}}"><div role="status" style="position:absolute;right:16px;bottom:66px;z-index:10;max-width:420px;display:flex;gap:10px;align-items:flex-start;padding:11px 16px 11px 13px;border-radius:16px;background:rgba(48,48,54,.95);box-shadow:inset 0 1px 0 rgba(255,255,255,.12),0 16px 40px rgba(0,0,0,.4);font-size:12.5px;line-height:18px"><span style="color:#6ee08f;font-weight:700">✓</span><span style="flex:1">{{toast}}</span></div></sc-if>
''' + SETTINGS + '''
</div>
'''

MAIN = section_open('Smarter SQL editor', 5) + STAGE + SECTION_CLOSE

JS = r'''class Component extends DCLogic {
  constructor(p) { super(p); this.state = this.initial(); }
  initial() {
    return { scene: 'join', jv: 'a', alias: 'init', jsel: 0, jdone: -1, cv: 'p', csel: 0, psel: 'amb', fixed: {}, plist: false, toast: '', hv: 'table', go: 'explorer',
      insp: { unknown: true, ambiguous: true, nowhere: true, star: true, nulleq: true, groupby: true, unused: true },
      sev: { unknown: 'error', ambiguous: 'error', nowhere: 'warn', star: 'weak', nulleq: 'warn', groupby: 'error', unused: 'weak' },
      comp: { fk: true, types: true, qualify: true }, star: '1m' };
  }
''' + JS_HELPERS + JS_KIT + PAY_JS + r'''
  // ------------------------------------------------------------------ schema (what introspection + table stats give)
  rowsOf(t) { return { payments: '83.2M', refunds: '2.1M', checkouts: '64.0M', customers: '9.8M', disputes: '118k', merchants: '18k', payment_events: '310M', 'billing.invoices': '12.0M', 'billing.invoice_lines': '47.3M', 'billing.tax_rates': '212' }[t] || ''; }
  cols(t) {
    const C = {
      payments: [['id', 'bigint', false, 'identity', 'PK', '', 'Payment id.'], ['checkout_id', 'bigint', false, '', 'FK', 'checkouts.id', 'Checkout session that created this payment.'], ['customer_id', 'bigint', true, '', 'FK', 'customers.id', 'Paying customer; NULL for guest checkouts.'], ['amount', 'numeric(12,2)', false, '', '', '', 'Charged amount, in currency.'], ['currency', 'char(3)', false, "'EUR'", '', '', 'ISO 4217 code.'], ['status', 'payment_status', false, "'pending'", '', '', 'pending → authorized → captured | failed'], ['method', 'text', false, '', '', '', 'card, wallet, sepa_debit, …'], ['psp_reference', 'text', true, '', '', '', 'Reference from the payment provider.'], ['created_at', 'timestamptz', false, 'now()', '', '', ''], ['captured_at', 'timestamptz', true, '', '', '', 'Set when the provider confirms capture.']],
      refunds: [['id', 'bigint', false, 'identity', 'PK', '', ''], ['payment_id', 'bigint', false, '', 'FK', 'payments.id', 'Payment this refund belongs to.'], ['amount', 'numeric(12,2)', false, '', '', '', 'Refunded amount, at most the payment amount.'], ['reason', 'text', true, '', '', '', 'Free text from support or the merchant.'], ['status', 'refund_status', false, "'requested'", '', '', ''], ['created_at', 'timestamptz', false, 'now()', '', '', '']]
    };
    return C[t] || [];
  }
  fks() {
    return [['refunds', 'payment_id', 'payments', 'id', 'refunds_payment_id_fkey', 'n'], ['payment_events', 'payment_id', 'payments', 'id', 'payment_events_payment_id_fkey', 'n'], ['disputes', 'payment_id', 'payments', 'id', 'disputes_payment_id_fkey', '1'],
      ['payments', 'checkout_id', 'checkouts', 'id', 'payments_checkout_id_fkey', 'n'], ['payments', 'customer_id', 'customers', 'id', 'payments_customer_id_fkey', 'n'], ['checkouts', 'customer_id', 'customers', 'id', 'checkouts_customer_id_fkey', 'n'],
      ['checkouts', 'merchant_id', 'merchants', 'id', 'checkouts_merchant_id_fkey', 'n'], ['billing.invoices', 'checkout_id', 'checkouts', 'id', 'invoices_checkout_id_fkey', '1']];
  }
  aliasFor(name, taken, style) {
    const base = name.split('.').pop();
    if (style === 'none') return '';
    const words = base.split('_');
    let a = style === 'first' ? base[0] : words.map(w => w[0]).join('');
    if (!taken.includes(a)) return a;
    for (let n = 2; n <= base.length; n++) { const b = base.slice(0, n); if (!taken.includes(b)) return b; }
    return a + '2';
  }
  // ------------------------------------------------------------------ scene 1: JOIN completion
  joinModel() {
    const st = this.state, v = st.jv;
    const from = v === 'b' ? [['payments', 'p'], ['checkouts', 'c']] : [['payments', 'p']];
    const typed = v === 'c' ? 'ref' : '';
    const kw = v === 'c' ? 'LEFT JOIN ' : 'JOIN ';
    const taken = from.map(f => f[1]);
    const inFrom = from.map(f => f[0]);
    const rel = [];
    const seen = {};
    for (const [t, ta] of from.slice().reverse()) {
      for (const fk of this.fks()) {
        let other = null, on = null, dir = '';
        if (fk[0] === t && !inFrom.includes(fk[2])) { other = fk[2]; dir = 'out'; }
        else if (fk[2] === t && !inFrom.includes(fk[0])) { other = fk[0]; dir = 'in'; }
        if (!other) continue;
        const a = this.aliasFor(other, taken, st.alias);
        const ref = a || other.split('.').pop();
        on = dir === 'out' ? ref + '.' + fk[3] + ' = ' + ta + '.' + fk[1] : ref + '.' + fk[1] + ' = ' + ta + '.' + fk[3];
        const key = other + '|' + on;
        if (seen[key]) continue; seen[key] = 1;
        const card = dir === 'in' ? (fk[5] === '1' ? 'one ' + t + ' row → at most one ' + other + ' row' : 'one ' + t.replace(/s$/, '') + ' → many ' + other) : 'many ' + t + ' → one ' + other.replace(/s$/, '');
        rel.push({ name: other, alias: a, on, fk: fk[4], path: fk[0] + '.' + fk[1] + ' → ' + fk[2] + '.' + fk[3], card, via: ta });
      }
    }
    const all = ['checkouts', 'customers', 'disputes', 'merchants', 'payment_events', 'refunds', 'billing.invoices', 'billing.invoice_lines', 'billing.tax_rates'];
    const relNames = rel.map(r => r.name);
    const others = all.filter(n => !inFrom.includes(n) && !relNames.includes(n)).map(n => ({ name: n, alias: this.aliasFor(n, taken, st.alias), on: '', other: true }));
    const match = (n) => !typed || n.split('.').pop().startsWith(typed);
    return { from, kw, typed, rel: st.comp.fk ? rel.filter(r => match(r.name)) : [], others: (st.comp.fk ? others : others.concat(rel.map(r => ({ name: r.name, alias: r.alias, on: '', other: true })))).filter(o => match(o.name)) };
  }
  // ------------------------------------------------------------------ scene 3: inspections
  baseLines() {
    return ['-- Refunds by currency and method, last 7 days', 'SELECT p.currency, p.method, sum(r.amount) AS refunded', 'FROM payments p', 'JOIN refunds r ON r.payment_id = p.id', "WHERE status = 'succeeded' AND r.reason = NULL", "  AND r.created_at > now() - interval '7 days'", 'GROUP BY p.currency;', '', 'SELECT * FROM payment_events ev ORDER BY created_at DESC;', '', "SELECT c.id, c.totl FROM checkouts c WHERE c.created_at >= '2026-12-01';", '', "UPDATE refund SET status = 'failed';"];
  }
  probDefs() {
    return [
      { id: 'groupby', insp: 'groupby', line: 1, find: 'p.method', msg: 'p.method must appear in GROUP BY or be used in an aggregate', more: 'PostgreSQL would reject it. Columns of a grouped primary key are fine, so GROUP BY p.id would also allow it.', fixes: [['Add p.method to GROUP BY', 6, 'GROUP BY p.currency;', 'GROUP BY p.currency, p.method;'], ['Wrap in max(p.method)', 1, 'p.method,', 'max(p.method) AS method,']] },
      { id: 'amb', insp: 'ambiguous', line: 4, find: 'status', msg: 'Column reference “status” is ambiguous', more: 'Both payments.status (payment_status) and refunds.status (refund_status) match.', fixes: [['Qualify as r.status — refunds', 4, 'WHERE status', 'WHERE r.status'], ['Qualify as p.status — payments', 4, 'WHERE status', 'WHERE p.status']] },
      { id: 'null', insp: 'nulleq', line: 4, find: 'r.reason = NULL', msg: 'Comparison with NULL is never true', more: '= NULL yields NULL, so this filter drops every row.', fixes: [['Replace with r.reason IS NULL', 4, 'r.reason = NULL', 'r.reason IS NULL']] },
      { id: 'star', insp: 'star', line: 8, find: '*', msg: 'SELECT * on payment_events (~310M rows) without LIMIT', more: 'Row estimate from the catalog (pg_class.reltuples, analyzed 3 h ago). Tables under the threshold are never flagged.', fixes: [['Add LIMIT 500', 8, 'DESC;', 'DESC LIMIT 500;'], ['Expand * into its 6 columns', 8, 'SELECT *', 'SELECT id, payment_id, type, payload, source, created_at']] },
      { id: 'alias', insp: 'unused', line: 8, find: ' ev', msg: 'Alias ev is never used', more: 'Nothing in the statement refers to ev.', fixes: [['Remove alias ev', 8, ' ev ORDER', ' ORDER']] },
      { id: 'col', insp: 'unknown', line: 10, find: 'c.totl', msg: 'Unknown column “totl” in checkouts', more: 'Did you mean total (numeric)? Checked against the schema loaded 2 min ago.', fixes: [['Change to c.total', 10, 'c.totl', 'c.total'], ['Refresh schema of payments', -1]] },
      { id: 'tbl', insp: 'unknown', line: 12, find: 'refund', msg: 'Unknown table “refund”', more: 'Did you mean refunds (public)? A table created a moment ago shows up after Refresh schema.', fixes: [['Change to refunds', 12, 'UPDATE refund ', 'UPDATE refunds '], ['Refresh schema of payments', -1]] },
      { id: 'nowhere', insp: 'nowhere', line: 12, find: 'UPDATE', msg: 'UPDATE without WHERE changes every row', more: 'refunds has ~2.1M rows. Running it still asks first: Confirm risky statements, and always on production.', fixes: [['Add WHERE id = :id', 12, "'failed';", "'failed' WHERE id = :id;"]] }
    ];
  }
  inspState() {
    const st = this.state;
    const lines = this.baseLines();
    for (const p of this.probDefs()) {
      const f = st.fixed[p.id];
      if (f === undefined) continue;
      const fx = p.fixes[f];
      if (fx[1] >= 0) lines[fx[1]] = lines[fx[1]].replace(fx[2], fx[3]);
    }
    const probs = this.probDefs().filter(p => st.fixed[p.id] === undefined && st.insp[p.insp] && lines[p.line].includes(p.find)).map(p => Object.assign({}, p, { sev: p.insp === 'unused' ? 'unused' : st.sev[p.insp], a: lines[p.line].indexOf(p.find), b: lines[p.line].indexOf(p.find) + p.find.length }));
    return { lines, probs };
  }
  sevLook(s) {
    if (s === 'error') return { td: 'underline wavy #ff453a', ic: '✕', icFg: '#fff', icBg: '#ff453a', tick: '#ff453a', name: 'Error' };
    if (s === 'warn') return { td: 'underline wavy #ff9f0a', ic: '!', icFg: '#1a1a1e', icBg: '#ff9f0a', tick: '#ff9f0a', name: 'Warning' };
    if (s === 'unused') return { td: 'none', op: 0.42, ic: '·', icFg: '#fff', icBg: '#6e6e76', tick: '#8e8e96', name: 'Hint' };
    return { td: 'underline dotted #a6a6ae', ic: 'i', icFg: '#fff', icBg: '#6e6e76', tick: '#8e8e96', name: 'Hint' };
  }
  inspName(k) { return { unknown: 'Unknown table or column', ambiguous: 'Ambiguous column', nowhere: 'UPDATE / DELETE without WHERE', star: 'SELECT * on a large table', nulleq: 'Comparison with NULL', groupby: 'Column missing from GROUP BY', unused: 'Unused alias' }[k]; }
  // ------------------------------------------------------------------ render
  hd(head, note) { return { head, headNote: note || '', item: false, key: '', keyFg: '', keyBg: 'transparent', pre: '', m: '', l: '', x: '', d: '', dc: '', bg: 'transparent', pick: () => {}, hover: () => {} }; }
  pos(line, col, w, maxLeft) { return { x: Math.min(maxLeft || 600, 56 + Math.round(col * 7.8)) + 'px', y: (6 + (line + 1) * 22 + 3) + 'px' }; }
  renderVals() {
    const st = this.state;
    const sc = st.scene;
    const scenes = this.sceneBar([['join', 'JOIN completion'], ['cols', 'Columns & names'], ['inspect', 'Inspections'], ['nav', 'Go to & hover'], ['settings', 'Settings']], () => ({ plist: false, toast: '' }));
    const captions = {
      join: 'After JOIN, completion first offers tables linked by a foreign key to any table already in FROM, with an alias and the ON condition filled in (one item per key path, so customers appears once via payments and once via checkouts). Then every other table, ranked by name. Aliases are initials and never clash with ones in use (customers → cu when c is taken). Tables outside the search_path are inserted schema-qualified. Pick an item to insert it.',
      cols: 'After alias. completion lists that table’s columns with type, PK / FK markers and nullability; the side panel adds default, FK target and the column comment. A bare column name that exists in several joined tables is offered qualified (p.amount, r.amount). Tables in other schemas come schema-qualified; cross-source names (payment_stage.payments.refunds) work as today, with the same details.',
      inspect: 'Inspections run as you type on the cached schema (no server round-trip): errors are red, warnings amber, hints dotted or faded. Click an underline for the message and quick fixes (⌥↵ at the caret). The problem count sits in the status pill; click it for the list. Running is never blocked — the server has the last word, and risky writes still ask as today.',
      nav: 'Hover a table or column for what the catalog knows: estimated rows, size and last analyze, comment, keys and indexes; for columns type, nullability, default and FK target. ⌘-click (F12; ⌘B in the DataGrip keymap) goes to the declaration: it reveals the object in the explorer, or opens its DDL — a setting. Aliases resolve to their table.',
      settings: 'A new Settings section, Code insight. Completion: FK-based JOIN suggestions, column details, qualifying ambiguous names, alias style. Inspections: each one on/off with its severity. Changes apply instantly — switch an inspection off here and its underlines disappear from the Inspections scene.'
    };
    const out = { scenes, caption: captions[sc], prod: true, edH: '300px', capControls: true, capIdle: true, capRunning: false, capDim: 1,
      capTabs: this.capTabsOf([['Console 1', 'payments', '#FF1A3C'], ['refunds report', 'payments']], 0),
      pv1: [], pv2: [], pvLabel1: '', pvLabel2: '', pvAction: '', pvDo: () => {}, ticks: [], popOpen: false, infoOpen: false, pop: [], pcOpen: false, hcOpen: false, plOpen: false, toast: st.toast, isSettings: false, ddlHead: '',
      resText: 'Results appear here', pillDot: '#30d158', pillStat: 'Ready', pillMeta: 'PostgreSQL 18.1 · payments', pillChips: [], tree: this.pTree({}),
      popX: '0px', popY: '0px', popW: '520px', popFoot: '', infoTitle: '', infoRows: [], infoComment: '', pcX: '0px', pcY: '0px', pcT: 'none', pcIc: '', pcIcFg: '#fff', pcIcBg: '#555', pcMsg: '', pcMore: '', pcInsp: '', pcFixes: [], pcOff: () => {}, pcOffLabel: '',
      stNav: [], stComp: [], stInsp: [], stAlias: [], stStar: [], aliasDesc: '', resetSettings: () => {}, hcX: '0px', hcY: '0px', hcIc: '', hcIcFg: '#fff', hcIcBg: '#555', hcTitle: '', hcKind: '', hcComment: '', hcRows: [], hcActions: [], plSub: '', plRows: [], plEmpty: false, closeList: () => this.setState({ plist: false }), goSettings: () => this.setState({ scene: 'settings', plist: false }) };

    if (sc === 'join') this.renderJoin(out);
    if (sc === 'cols') this.renderCols(out);
    if (sc === 'inspect') this.renderInspect(out);
    if (sc === 'nav') this.renderNav(out);
    if (sc === 'settings') { this.renderInspect(out); out.pcOpen = false; out.plOpen = false; this.renderSettings(out); }
    return out;
  }
  renderJoin(out) {
    const st = this.state, m = this.joinModel();
    const b = st.jv === 'b';
    const src = ['-- Refunded payments by method', b ? 'SELECT p.id, p.amount, c.total' : 'SELECT p.id, p.amount, p.method', 'FROM payments p'];
    if (b) src.push('JOIN checkouts c ON c.id = p.checkout_id');
    const items = [];
    const push = (x, i) => items.push(x);
    m.rel.forEach(r => push(r)); m.others.forEach(o => push(o));
    const sel = Math.min(st.jsel, Math.max(0, items.length - 1));
    const ins = (x) => x.name + (x.alias ? ' ' + x.alias : '') + (x.on ? ' ON ' + x.on : ' ON ');
    const doneItem = st.jdone >= 0 ? items[st.jdone] : null;
    src.push(m.kw + (doneItem ? ins(doneItem) : m.typed));
    const last = src.length - 1;
    out.lines = this.lineRows(src, { runs: [1], active: src.map((x, i) => i).filter(i => i >= 1), caret: last });
    out.pv1 = this.chips([['a', 'JOIN after FROM payments p'], ['b', 'Second JOIN (alias clash)'], ['c', 'LEFT JOIN ref…']], st.jv, (v) => this.setState({ jv: v, jsel: 0, jdone: -1 }));
    out.pvLabel1 = 'Typed'; out.pvLabel2 = 'Alias style';
    out.pv2 = this.chips([['init', 'Initials'], ['first', 'First letters'], ['none', 'No alias']], st.alias, (v) => this.setState({ alias: v, jdone: -1 }));
    if (doneItem) { out.pvAction = 'Type again'; out.pvDo = () => this.setState({ jdone: -1 }); }
    if (!doneItem) {
      const rows = [];
      const mk = (x, i) => {
        const nm = x.name; const tail = nm.split('.').pop();
        const pre = nm.length - tail.length;
        const mLen = m.typed ? m.typed.length : 0;
        return { head: '', headNote: '', item: true, key: '', keyFg: '', keyBg: 'transparent', pre: mLen ? nm.slice(0, pre) : '', m: mLen ? nm.slice(pre, pre + mLen) : '', l: mLen ? nm.slice(pre + mLen) : nm, x: (x.alias ? ' ' + x.alias : '') + (x.on ? ' ON ' + x.on : ''), d: (this.rowsOf(nm) ? '~' + this.rowsOf(nm) + ' rows' : ''), dc: '#7c7c84', bg: i === sel ? 'rgba(255,255,255,.12)' : 'transparent', pick: () => this.setState({ jdone: i }), hover: () => this.setState({ jsel: i }) };
      };
      let i = 0;
      if (m.rel.length) { rows.push(this.hd('Related by foreign key', 'with ON')); m.rel.forEach(r => rows.push(mk(r, i++))); }
      if (m.others.length) { rows.push(this.hd('Other tables', 'by name')); m.others.slice(0, m.rel.length > 4 ? 3 : 5).forEach(o => rows.push(mk(o, i++))); }
      out.pop = rows.map(r => Object.assign(this.hd(''), r));
      const p = this.pos(last, m.kw.length + m.typed.length, 0, 400);
      Object.assign(out, { popOpen: true, popX: p.x, popY: p.y, popW: '470px', popFoot: '↵ insert   ⇥ insert, caret after ON   ⌃Space all tables' });
      const cur = items[sel];
      if (cur) {
        out.infoOpen = true;
        if (cur.on) {
          out.infoTitle = cur.fk;
          out.infoRows = [{ k: 'Key', v: cur.path, c: '#8fb4ff' }, { k: 'Joins', v: cur.card, c: '#e8e8ec' }, { k: 'Rows', v: '~' + this.rowsOf(cur.name) + ' (estimate)', c: '#ffc56b' }];
          out.infoComment = 'Inserts: ' + m.kw + ins(cur);
        } else {
          out.infoTitle = cur.name;
          out.infoRows = [{ k: 'Key', v: 'no foreign key to ' + m.from.map(f => f[0]).join(' or '), c: '#a6a6ae' }, { k: 'Rows', v: '~' + this.rowsOf(cur.name) + ' (estimate)', c: '#ffc56b' }];
          out.infoComment = 'Inserts ' + cur.name + (cur.alias ? ' ' + cur.alias : '') + ' ON and leaves the condition to you; column completion then suggests matching names.';
        }
      }
      if (!items.length) { out.pop = [this.hd('No table matches “' + m.typed + '”')]; out.infoOpen = false; }
    } else {
      out.toast = '';
      out.resText = 'Inserted from ' + (doneItem.on ? doneItem.fk + ' — caret after the condition' : 'the table list — write the ON condition');
    }
  }
  renderCols(out) {
    const st = this.state, v = st.cv;
    out.pvLabel1 = 'Typed';
    out.pv1 = this.chips([['p', 'p.'], ['r', 'r.'], ['amb', 'WHERE … amo'], ['schema', 'FROM bill'], ['fed', 'FROM payment_stage.']], v, (x) => this.setState({ cv: x, csel: 0 }));
    let src, line, col, items = [], title = '';
    const base = ['-- Refunds of the last 7 days', 'SELECT p.', 'FROM payments p', 'JOIN refunds r ON r.payment_id = p.id', "WHERE r.created_at > now() - interval '7 days';"];
    const colItems = (t, alias) => this.cols(t).map(c => ({ name: c[0], m: '', key: st.comp.types ? c[4] : '', type: c[1], nullable: c[2], def: c[3], ref: c[5], comment: c[6], table: t, alias }));
    if (v === 'p' || v === 'r') {
      src = base.slice(); src[1] = 'SELECT ' + v + '.'; line = 1; col = src[1].length;
      items = colItems(v === 'p' ? 'payments' : 'refunds', v);
    } else if (v === 'amb') {
      src = base.slice(); src[1] = 'SELECT p.id, r.amount AS refunded'; src[4] = "WHERE r.created_at > now() - interval '7 days' AND amo"; line = 4; col = src[4].length - 3;
      const pa = colItems('payments', 'p').find(c => c.name === 'amount'); const ra = colItems('refunds', 'r').find(c => c.name === 'amount');
      items = st.comp.qualify ? [Object.assign({}, pa, { label: 'p.amount' }), Object.assign({}, ra, { label: 'r.amount' })] : [Object.assign({}, pa, { label: 'amount', amb: true })];
    } else if (v === 'schema') {
      src = ['-- Invoices issued this month', 'SELECT i.number, i.total, i.issued_at', 'FROM bill']; line = 2; col = 5;
      items = [{ label: 'billing.invoices', kind: 'table', rows: '12.0M', comment: 'One invoice per completed checkout.', sch: true }, { label: 'billing.invoice_lines', kind: 'table', rows: '47.3M', comment: '', sch: true }, { label: 'billing.tax_rates', kind: 'table', rows: '212', comment: 'VAT rates per country.', sch: true }, { label: 'billing', kind: 'schema', rows: '', comment: '' }];
    } else {
      src = ['-- Compare refunds between production and stage', 'SELECT count(*)', 'FROM payment_stage.']; line = 2; col = src[2].length;
      items = [{ label: 'payments', kind: 'database', rows: '', size: '38 GB', comment: '', fed: true }, { label: 'ledger', kind: 'database', rows: '', size: '6.1 GB', comment: '', fed: true }, { label: 'postgres', kind: 'database', rows: '', size: '8 MB', comment: '', fed: true }];
    }
    const typedLen = v === 'amb' ? 3 : v === 'schema' ? 4 : 0;
    out.lines = this.lineRows(src, { runs: [1], active: src.map((x, i) => i).filter(i => i >= 1), caret: line });
    const sel = Math.min(st.csel, items.length - 1);
    out.pop = items.map((it, i) => {
      const label = it.label || it.name;
      const isCol = !!it.type;
      const keyBg = it.key === 'PK' ? 'rgba(255,197,107,.22)' : (it.key === 'FK' ? 'rgba(143,180,255,.2)' : 'transparent');
      const keyFg = it.key === 'PK' ? '#ffc56b' : '#8fb4ff';
      let pPart = '', mPart = '', lPart = label;
      if (typedLen) { const at = label.lastIndexOf('.') + 1; const tail = label.slice(at); if (tail.startsWith(v === 'amb' ? 'amo' : 'bill')) { pPart = label.slice(0, at); mPart = label.slice(at, at + typedLen); lPart = label.slice(at + typedLen); } else if (label.startsWith('bill')) { mPart = label.slice(0, 4); lPart = label.slice(4); } }
      return { head: '', headNote: '', item: true, key: isCol ? it.key : (it.kind === 'table' ? '' : ''), keyFg, keyBg, pre: pPart, m: mPart, l: lPart, x: isCol && it.ref && st.comp.types ? '  → ' + it.ref : '',
        d: isCol ? (st.comp.types ? it.type + (it.nullable ? ' · null' : '') : '') : (it.kind + (it.rows ? ' · ~' + it.rows + ' rows' : '') + (it.size ? ' · ' + it.size : '')), dc: isCol ? '#8fb4ff' : '#7c7c84',
        bg: i === sel ? 'rgba(255,255,255,.12)' : 'transparent', pick: () => this.setState({ csel: i }), hover: () => this.setState({ csel: i }) };
    });
    if (v === 'fed') out.pop.unshift(this.hd('Payment Stage · PostgreSQL 18.1', 'attached as payment_stage'));
    if (v === 'schema') out.pop.unshift(this.hd('Not on the search_path', 'inserted with schema'));
    if (v === 'amb') out.pop.unshift(this.hd(st.comp.qualify ? 'In 2 joined tables — qualified' : 'Ambiguous (qualifying is off)'));
    if (v === 'p' || v === 'r') out.pop.unshift(this.hd((v === 'p' ? 'p = payments' : 'r = refunds') + ' · ' + items.length + ' columns'));
    out.pop = out.pop.map(r => Object.assign(this.hd(''), r));
    const pw = v === 'p' || v === 'r' ? 400 : (v === 'amb' ? 320 : 430);
    const p = this.pos(line, col, 0, 1004 - pw - 306);
    Object.assign(out, { popOpen: true, popX: p.x, popY: p.y, popW: pw + 'px', popFoot: '↵ insert   ↑↓ move   ⌃Space more' });
    const cur = items[sel];
    out.infoOpen = !!cur;
    if (cur && cur.type) {
      out.infoTitle = cur.table + '.' + cur.name;
      out.infoRows = [{ k: 'Type', v: cur.type, c: '#8fb4ff' }, { k: 'Null', v: cur.nullable ? 'nullable' : 'NOT NULL', c: '#e8e8ec' }, { k: 'Default', v: cur.def || '—', c: '#ffc56b' }];
      if (cur.key === 'PK') out.infoRows.push({ k: 'Key', v: 'primary key', c: '#ffc56b' });
      if (cur.ref) out.infoRows.push({ k: 'FK', v: '→ ' + cur.ref, c: '#8fb4ff' });
      out.infoComment = cur.comment || '';
    } else if (cur) {
      out.infoTitle = cur.fed ? 'payment_stage.' + cur.label : cur.label;
      out.infoRows = cur.fed ? [{ k: 'Source', v: 'Payment Stage', c: '#e8e8ec' }, { k: 'Size', v: cur.size, c: '#ffc56b' }, { k: 'Next', v: '.public.refunds …', c: '#a6a6ae' }] : (cur.kind === 'table' ? [{ k: 'Rows', v: '~' + cur.rows + ' (estimate)', c: '#ffc56b' }, { k: 'Schema', v: 'billing (not on search_path)', c: '#e8e8ec' }] : [{ k: 'Tables', v: '3', c: '#e8e8ec' }]);
      out.infoComment = cur.fed ? 'Cross-source name: source.database.table. Runs through the existing cross-source engine.' : (cur.comment || '');
    }
  }
  renderInspect(out) {
    const st = this.state, m = this.inspState();
    const deco = {};
    const selP = m.probs.find(p => p.id === st.psel) || null;
    for (const p of m.probs) {
      const look = this.sevLook(p.sev);
      (deco[p.line] = deco[p.line] || []).push({ a: p.a, b: p.b, td: look.td, op: look.op, cur: 'pointer', bg: selP && selP.id === p.id ? 'rgba(255,255,255,.09)' : undefined, click: () => this.setState({ psel: p.id, plist: false, toast: '' }) });
    }
    const stmtOf = (l) => l <= 6 ? [1, 2, 3, 4, 5, 6] : [l];
    const active = selP ? stmtOf(selP.line) : [];
    out.lines = this.lineRows(m.lines, { runs: [1, 8, 10, 12], active, deco });
    out.ticks = m.probs.map(p => ({ y: (6 + p.line * 22 + 9) + 'px', c: this.sevLook(p.sev).tick }));
    const cnt = { error: 0, warn: 0, weak: 0 };
    m.probs.forEach(p => { cnt[p.sev === 'unused' ? 'weak' : p.sev] += 1; });
    out.pillStat = 'Ready'; out.pillMeta = 'PostgreSQL 18.1 · payments';
    out.pillChips = [];
    const openList = () => this.setState({ plist: !st.plist });
    if (cnt.error) out.pillChips.push({ label: '✕ ' + cnt.error, bg: 'rgba(255,69,58,.18)', fg: '#ff8f87', go: openList });
    if (cnt.warn) out.pillChips.push({ label: '! ' + cnt.warn, bg: 'rgba(255,159,10,.18)', fg: '#ffc56b', go: openList });
    if (cnt.weak) out.pillChips.push({ label: 'i ' + cnt.weak, bg: 'rgba(142,142,150,.2)', fg: '#c8c8ce', go: openList });
    if (!m.probs.length) out.pillChips.push({ label: '✓ No problems', bg: 'rgba(48,209,88,.14)', fg: '#6ee08f', go: openList });
    out.pvLabel1 = 'Fixed'; out.pv1 = [{ label: Object.keys(st.fixed).length + ' of 8', pick: () => {}, bg: 'rgba(118,118,128,.16)', fg: '#a6a6ae', w: 500 }];
    out.pvLabel2 = 'Problem list'; out.pv2 = this.chips([[true, 'Open'], [false, 'Closed']], st.plist, (v) => this.setState({ plist: v }));
    out.pvAction = 'Reset text'; out.pvDo = () => this.setState({ fixed: {}, psel: 'amb', toast: '' });
    if (selP && !st.plist) {
      const look = this.sevLook(selP.sev);
      const p = this.pos(selP.line, selP.a, 0, 560);
      const above = selP.line >= 8;
      Object.assign(out, { pcOpen: true, pcX: p.x, pcY: above ? (6 + selP.line * 22 - 3) + 'px' : p.y, pcT: above ? 'translateY(-100%)' : 'none', pcIc: look.ic, pcIcFg: look.icFg, pcIcBg: look.icBg, pcMsg: selP.msg, pcMore: selP.more || '', pcInsp: look.name + ' · ' + this.inspName(selP.insp),
        pcFixes: selP.fixes.map((f, i) => ({ label: f[0], ic: f[1] < 0 ? '⟳' : '✎', key: i === 0 ? '⌥⇧↵' : '', bg: i === 0 ? 'rgba(255,255,255,.1)' : 'transparent', go: () => {
          if (f[1] < 0) { this.setState({ toast: 'Schema of payments refreshed — still no “' + (selP.id === 'tbl' ? 'refund' : 'totl') + '”, so the warning stays.' }); return; }
          const fx = Object.assign({}, st.fixed); fx[selP.id] = i;
          const left = this.probDefs().filter(q => fx[q.id] === undefined && st.insp[q.insp]).map(q => q.id);
          this.setState({ fixed: fx, psel: left.find(id => id !== selP.id) || '', toast: 'Applied: ' + f[0] });
        } })),
        pcOffLabel: 'Turn off “' + this.inspName(selP.insp) + '”', pcOff: () => { const ins = Object.assign({}, st.insp); ins[selP.insp] = false; this.setState({ insp: ins, toast: '“' + this.inspName(selP.insp) + '” turned off · Settings › Code insight' }); } });
    }
    out.plOpen = st.plist;
    out.plSub = m.probs.length + ' in this console · schema of payments loaded 2 min ago';
    out.plRows = m.probs.slice().sort((x, y) => x.line - y.line).map(p => { const lk = this.sevLook(p.sev); return { ic: lk.ic, icFg: lk.icFg, icBg: lk.icBg, msg: p.msg, where: 'line ' + (p.line + 1), bg: p.id === st.psel ? 'rgba(255,255,255,.08)' : 'transparent', go: () => this.setState({ psel: p.id, plist: false }) }; });
    out.plEmpty = !m.probs.length;
    out.resText = 'Results appear here';
  }
  renderNav(out) {
    const st = this.state, hv = st.hv;
    const src = ['-- Refunds of one payment', 'SELECT r.id, r.amount, r.reason, r.created_at', 'FROM payments p', 'JOIN refunds r ON r.payment_id = p.id', "WHERE p.psp_reference = 'pi_3QX8hL2eZvKYlo2C';"];
    out.pvLabel1 = 'Pointer'; out.pv1 = this.chips([['table', 'Hover table'], ['col', 'Hover column'], ['alias', 'Hover alias'], ['click', '⌘-click table']], hv, (v) => this.setState({ hv: v, toast: '' }));
    out.pvLabel2 = '⌘-click goes to'; out.pv2 = this.chips([['explorer', 'Explorer'], ['ddl', 'DDL']], st.go, (v) => this.setState({ go: v, toast: '' }));
    const L3 = src[3];
    const tA = L3.indexOf('refunds'), cA = L3.indexOf('r.payment_id'), aA = L3.indexOf(' r ') + 1;
    const deco = {};
    const showDdl = hv === 'click' && st.go === 'ddl';
    if (hv === 'table') deco[3] = [{ a: tA, b: tA + 7, bg: 'rgba(255,255,255,.1)' }];
    if (hv === 'col') deco[3] = [{ a: cA, b: cA + 12, bg: 'rgba(255,255,255,.1)' }];
    if (hv === 'alias') deco[3] = [{ a: aA, b: aA + 1, bg: 'rgba(255,255,255,.1)' }];
    if (hv === 'click') deco[3] = [{ a: tA, b: tA + 7, c: '#ff9aab', td: 'underline solid #ff7088', cur: 'pointer' }];
    out.lines = this.lineRows(src, { runs: [1], active: [1, 2, 3, 4], deco });
    const card = (x) => Object.assign(out, { hcOpen: true }, x);
    const goExplorer = () => this.setState({ hv: 'click', go: 'explorer' });
    const goDdl = () => this.setState({ hv: 'click', go: 'ddl' });
    if (hv === 'table') {
      const p = this.pos(3, tA, 0, 520);
      card({ hcX: p.x, hcY: p.y, hcIc: '▦', hcIcFg: '#8fb4ff', hcIcBg: 'rgba(143,180,255,.18)', hcTitle: 'public.refunds', hcKind: 'table · Payment Production › payments', hcComment: 'Refunds issued against captured payments. One payment can have many refunds.',
        hcRows: [{ k: 'Rows', v: '~2.1M — estimate, analyzed 35 min ago', c: '#ffc56b' }, { k: 'Size', v: '640 MB with indexes · table 412 MB', c: '#e8e8ec' }, { k: 'Primary key', v: 'id', c: '#e8e8ec' }, { k: 'Foreign keys', v: 'payment_id → payments.id', c: '#8fb4ff' }, { k: 'Indexes', v: 'refunds_pkey, refunds_payment_id_idx, refunds_created_at_idx', c: '#c8c8ce' }],
        hcActions: [{ label: 'Go to declaration', key: '⌘-click', go: goExplorer }, { label: 'Show DDL', key: '⌥⌘D', go: goDdl }, { label: 'Open data', key: '', go: () => {} }] });
    }
    if (hv === 'col') {
      const p = this.pos(3, cA, 0, 520);
      card({ hcX: p.x, hcY: p.y, hcIc: 'FK', hcIcFg: '#8fb4ff', hcIcBg: 'rgba(143,180,255,.18)', hcTitle: 'refunds.payment_id', hcKind: 'column · r = public.refunds', hcComment: 'Payment this refund belongs to.',
        hcRows: [{ k: 'Type', v: 'bigint', c: '#8fb4ff' }, { k: 'Nullable', v: 'NOT NULL', c: '#e8e8ec' }, { k: 'Default', v: '—', c: '#8e8e96' }, { k: 'Foreign key', v: '→ payments.id  (refunds_payment_id_fkey)', c: '#8fb4ff' }, { k: 'Indexed by', v: 'refunds_payment_id_idx (payment_id)', c: '#c8c8ce' }],
        hcActions: [{ label: 'Go to payments.id', key: '', go: () => {} }, { label: 'Go to column', key: '⌘-click', go: goExplorer }] });
    }
    if (hv === 'alias') {
      const p = this.pos(3, aA, 0, 520);
      card({ hcX: p.x, hcY: p.y, hcIc: 'r', hcIcFg: '#ececf0', hcIcBg: 'rgba(255,255,255,.12)', hcTitle: 'r', hcKind: 'alias of public.refunds · line 4', hcComment: '',
        hcRows: [{ k: 'Used', v: '5 times in this statement', c: '#e8e8ec' }, { k: 'Rows', v: '~2.1M (estimate)', c: '#ffc56b' }],
        hcActions: [{ label: 'Go to refunds', key: '⌘-click', go: goExplorer }, { label: 'Rename alias', key: '⇧F6', go: () => {} }] });
    }
    if (hv === 'click' && !showDdl) {
      const cols = this.cols('refunds').map(c => [c[0], c[1], c[4]]);
      out.tree = this.pTree({ sel: 'refunds', open: 'refunds', cols });
      out.toast = 'Revealed refunds in the explorer — Payment Production › payments › public. Show DDL with ⌥⌘D.';
    }
    if (showDdl) {
      out.capTabs = this.capTabsOf([['Console 1', 'payments', '#FF1A3C'], ['refunds', 'DDL', '#8fb4ff']], 1);
      out.capControls = false;
      out.ddlHead = 'public.refunds · Payment Production › payments · read-only';
      const ddl = ['CREATE TABLE public.refunds (', '  id bigint GENERATED ALWAYS AS IDENTITY,', '  payment_id bigint NOT NULL,', '  amount numeric(12,2) NOT NULL,', '  reason text,', "  status refund_status NOT NULL DEFAULT 'requested',", '  created_at timestamptz NOT NULL DEFAULT now(),', '  CONSTRAINT refunds_pkey PRIMARY KEY (id),', '  CONSTRAINT refunds_payment_id_fkey FOREIGN KEY (payment_id) REFERENCES public.payments (id)', ');'];
      out.lines = this.lineRows(ddl, { active: [0] });
      out.lines.forEach(l => { l.run = ''; });
      out.tree = this.pTree({ sel: 'refunds' });
      out.toast = '';
      out.resText = 'Indexes and comments follow below the table in the DDL tab (as Show DDL today).';
      out.pillStat = 'DDL'; out.pillMeta = 'from pg_catalog · 12 ms';
    }
  }
  renderSettings(out) {
    const st = this.state;
    out.isSettings = true;
    out.stNav = [['Ed', '#ff3b5c', 'Editor'], ['Ci', '#30d158', 'Code insight', true], ['Ap', '#5e5ce6', 'Appearance'], ['Rs', '#0a84ff', 'Results grid'], ['Cn', '#ff6b3d', 'Console'], ['Km', '#30b0c7', 'Keymap'], ['Dh', '#34c759', 'Data & history'], ['AI', '#bf5af2', 'AI assistant']].map(x => ({ ic: x[0], ibg: x[1], label: x[2], isNew: !!x[3], bg: x[3] ? 'rgba(255,255,255,.12)' : 'transparent', fg: x[3] ? '#fff' : '#c8c8ce', w: x[3] ? 600 : 400 }));
    const comp = [['fk', 'Suggest JOINs from foreign keys', 'Related tables first, with alias and ON condition'], ['types', 'Show column types and keys', 'Type, PK / FK and nullability in the list; details beside it'], ['qualify', 'Qualify ambiguous columns', 'A name found in several joined tables is inserted as alias.column']];
    out.stComp = comp.map(c => ({ title: c[1], desc: c[2], on: st.comp[c[0]] ? 'true' : 'false', track: this.sw(st.comp[c[0]]).track, knob: this.sw(st.comp[c[0]]).knob, go: () => { const x = Object.assign({}, st.comp); x[c[0]] = !x[c[0]]; this.setState({ comp: x }); } }));
    out.stAlias = this.seg([['init', 'Initials · pe'], ['first', 'First letters · p'], ['none', 'None']], st.alias, (v) => this.setState({ alias: v }));
    out.aliasDesc = 'Never reuses an alias already in the statement';
    const notes = { unknown: 'with “did you mean”', ambiguous: '', nowhere: 'run still asks first', star: 'uses row estimates', nulleq: '= NULL, <> NULL', groupby: 'engine rules; off for SQLite', unused: 'shown faded' };
    out.stInsp = Object.keys(st.insp).map(k => ({ name: this.inspName(k), note: notes[k], on: st.insp[k] ? 'true' : 'false', track: this.sw(st.insp[k]).track, knob: this.sw(st.insp[k]).knob, op: st.insp[k] ? 1 : 0.55,
      go: () => { const x = Object.assign({}, st.insp); x[k] = !x[k]; this.setState({ insp: x }); },
      sev: this.seg([['error', 'Error'], ['warn', 'Warning'], ['weak', 'Hint']], st.sev[k], (v) => { const x = Object.assign({}, st.sev); x[k] = v; this.setState({ sev: x }); }) }));
    out.stStar = this.seg([['100k', '100k rows'], ['1m', '1M rows'], ['10m', '10M rows']], st.star, (v) => this.setState({ star: v }));
    out.resetSettings = () => { const i = this.initial(); this.setState({ insp: i.insp, sev: i.sev, comp: i.comp, star: i.star, alias: i.alias }); };
    out.pvLabel1 = 'Opened from'; out.pv1 = [{ label: 'Problems › Configure…', pick: () => {}, bg: 'rgba(118,118,128,.16)', fg: '#a6a6ae', w: 500 }];
    out.pvLabel2 = ''; out.pv2 = []; out.pvAction = '';
  }
}'''

build('DataTrip — smarter SQL editor', MAIN, JS, '/home/claude/canvas/project/SmartEditor.dc.html', '')
