HEAD = '''<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>{title}</title>
<script src="./support.js"></script>
</head>
<body>
<x-dc>
<helmet>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500&family=Fira+Code:wght@400;500&display=swap" rel="stylesheet">
<style>
body{{margin:0;background:#0a0a0c}}
button{{font:inherit;cursor:pointer}}
.tr:hover{{background:rgba(255,255,255,.06)}}
.pill:hover{{background:rgba(255,255,255,.16)!important}}
.hov:hover{{background:rgba(255,255,255,.08)!important}}
.mono{{font-family:'JetBrains Mono',ui-monospace,monospace}}
input::placeholder{{color:#7c7c84}}
{css}
</style>
</helmet>
<div style="width:1440px;height:900px;box-sizing:border-box;padding:28px;background:radial-gradient(1100px 700px at 15% 0%,#2a2230,#0c0c10);font-family:Inter,system-ui,sans-serif;font-size:13px;color:#f2f2f5">
<div style="position:relative;width:100%;height:100%;display:flex;gap:12px;padding:12px;box-sizing:border-box;border-radius:24px;overflow:hidden;background:#111114;box-shadow:0 30px 90px rgba(0,0,0,.6),0 0 0 1px rgba(255,255,255,.07)">
<div aria-hidden="true" style="position:absolute;inset:0;pointer-events:none;z-index:0">
<div style="position:absolute;left:-140px;top:-160px;width:620px;height:560px;border-radius:50%;background:radial-gradient(closest-side,rgba(255,26,60,.55),transparent);filter:blur(40px);opacity:.55"></div>
<div style="position:absolute;right:-180px;bottom:-200px;width:760px;height:620px;border-radius:50%;background:radial-gradient(closest-side,rgba(94,72,255,.5),transparent);filter:blur(50px);opacity:.55"></div>
<div style="position:absolute;left:30%;top:22%;width:720px;height:460px;border-radius:50%;background:radial-gradient(closest-side,rgba(94,72,255,.5),transparent);filter:blur(70px);opacity:.38"></div>
</div>
'''

SIDEBAR = '''<aside style="position:relative;z-index:1;width:288px;flex-shrink:0;display:flex;flex-direction:column;border-radius:20px;background:rgba(40,40,46,.48);backdrop-filter:blur(30px) saturate(150%);box-shadow:inset 0 1px 0 rgba(255,255,255,.10),inset 0 0 0 .5px rgba(255,255,255,.07),0 10px 30px rgba(0,0,0,.35)">
<div style="height:40px;display:flex;align-items:center;gap:8px;padding:0 14px"><span style="width:12px;height:12px;border-radius:50%;background:#ff5f57"></span><span style="width:12px;height:12px;border-radius:50%;background:#febc2e"></span><span style="width:12px;height:12px;border-radius:50%;background:#28c840"></span><div style="flex:1"></div><svg width="18" height="18" viewBox="0 0 64 64" fill="none" aria-hidden="true"><path d="M14.95 52.23V6.98H31.75A22.62 22.62 0 0 1 36.46 51.74" stroke="#FF1A3C" stroke-width="9.6" stroke-linecap="round" stroke-linejoin="round"/><circle cx="14.95" cy="52.23" r="6.8" stroke="#FF1A3C" stroke-width="5.7"/></svg></div>
<div style="display:flex;gap:6px;padding:0 10px 10px"><label style="flex:1;display:flex;align-items:center;gap:6px;height:28px;padding:0 10px;border-radius:999px;background:rgba(118,118,128,.24);color:#9a9aa2"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg><input aria-label="Filter" placeholder="Filter" style="border:0;background:transparent;outline:0;font:inherit;font-size:12px;width:100%;color:#f2f2f5"></label><button aria-label="New data source" style="width:28px;height:28px;border:0;border-radius:999px;background:rgba(118,118,128,.24);color:#f2f2f5;font-size:15px">+</button></div>
<div style="flex:1;min-height:0;overflow:hidden;padding:0 6px;position:relative">
<sc-for list="{{tree}}" as="n" hint-placeholder-count="14">
<div class="tr" style="{{n.style}}"><span style="width:{{n.indent}}px;flex-shrink:0"></span><span style="width:12px;flex-shrink:0;color:#6e6e76;font-size:8px;text-align:center">{{n.chev}}</span><span style="width:16px;height:16px;border-radius:4px;flex-shrink:0;margin:0 7px 0 2px;display:flex;align-items:center;justify-content:center;font-size:7.5px;font-weight:700;color:#fff;background:{{n.ibg}}">{{n.ic}}</span><span style="flex:0 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;{{n.ls}}">{{n.label}}</span><span style="flex:1 1 auto;text-align:right;font-size:10.5px;padding-left:8px;color:{{n.mc}}">{{n.meta}}</span></div>
</sc-for>
{sidebar_extra}
</div>
</aside>
'''

TAIL = '''</div>
</div>
</x-dc>
<script type="text/x-dc" data-dc-script data-props='{props}'>
{js}
</script>
</body>
</html>
'''

# Shared JS helpers (classic JS, defined at top level of the script before the class)
JS_HELPERS = r'''
  dtTree(sel) {
    const t = [];
    const row = (d, o) => t.push(Object.assign({ chev: '', meta: '', mc: '#6e6e76', ic: '', ibg: 'transparent', ls: '' }, o, { indent: d * 12, style: 'display:flex;align-items:center;height:22px;padding:0 8px;border-radius:7px;font-size:12.5px;' + (sel && o.label === sel ? 'background:rgba(255,255,255,.12);box-shadow:inset 0 0 0 1px rgba(255,255,255,.14);' : '') }));
    const grp = (n, c) => row(0, { chev: '▾', label: n, meta: c, ls: 'color:#9a9aa2;font-weight:600;font-size:11px;text-transform:uppercase;letter-spacing:.05em' });
    grp('Production', '3');
    row(1, { chev: '▾', ic: 'PG', ibg: '#8e44c4', label: 'Prod PG', meta: this.connMeta ? this.connMeta() : '● connected', mc: '#6ee08f' });
    row(2, { chev: '▸', label: 'shop', ls: 'color:#d8d8de' });
    row(2, { chev: '▸', label: 'analytics', ls: 'color:#d8d8de' });
    row(1, { chev: '▸', ic: 'MY', ibg: '#c4701f', label: 'Payments', meta: 'Prod', mc: '#ff7088' });
    row(1, { chev: '▸', ic: 'KF', ibg: '#3a3a44', label: 'Events', meta: 'Kafka', mc: '#8e8e96' });
    grp('Staging', '2');
    row(1, { chev: '▸', ic: 'MY', ibg: '#c4701f', label: 'Stage MySQL', meta: 'Stage', mc: '#ffb340' });
    row(1, { chev: '▸', ic: 'RD', ibg: '#d82c20', label: 'Stage Redis', meta: 'Stage', mc: '#ffb340' });
    grp('Local', '1');
    row(1, { chev: '▸', ic: 'SQ', ibg: '#2a9d4a', label: 'Local sandbox' });
    return t;
  }
  dtHl(src, th) {
    const KW = /^(SELECT|FROM|WHERE|JOIN|LEFT|INNER|ON|AND|OR|ORDER|BY|GROUP|LIMIT|AS|COUNT|SUM|DESC|ASC|INSERT|INTO|VALUES|UPDATE|SET|WITH|IN|NOT|NULL|IS|HAVING|DISTINCT|INTERVAL|NOW|BETWEEN)$/i;
    const out = []; const re = /(--.*$)|('(?:[^']|'')*')|(\b\d+(?:\.\d+)?\b)|([A-Za-z_][A-Za-z0-9_]*)|(\s+)|(.)/g; let m;
    while ((m = re.exec(src))) {
      let c = th.text;
      if (m[1]) c = th.comment; else if (m[2]) c = th.string; else if (m[3]) c = th.number;
      else if (m[4] && KW.test(m[4])) c = th.keyword; else if (m[6]) c = th.punct;
      out.push({ t: m[0], c: c });
    }
    return out;
  }
'''
DT_THEME = "{ text: '#ececf0', keyword: '#ff7088', string: '#8fd9a8', number: '#ffc56b', comment: '#6e6e76', type: '#8fb4ff', punct: '#a6a6ae' }"
