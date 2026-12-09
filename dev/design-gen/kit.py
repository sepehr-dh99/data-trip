# Shared scaffolding for boards T–W (ValueDdl, ParamsExplain, ImportDesign, OpsSafety).
from common import HEAD, SIDEBAR, TAIL, JS_HELPERS, DT_THEME


def section_open(title, pills=4):
    return '''<section style="flex:1;min-width:0;position:relative;z-index:1;display:flex;flex-direction:column;border-radius:20px;background:linear-gradient(160deg,rgba(28,26,34,.58),rgba(20,20,26,.66));backdrop-filter:blur(28px) saturate(175%);overflow:hidden;box-shadow:inset 0 1px 0 rgba(255,255,255,.06),inset 0 0 0 .5px rgba(255,255,255,.06)">
<div style="padding:20px 24px 0;display:flex;align-items:center;gap:10px">
<span style="font-size:15px;font-weight:600">''' + title + '''</span><div style="flex:1"></div>
<div style="display:flex;padding:3px;border-radius:999px;background:rgba(118,118,128,.2)">
<sc-for list="{{scenes}}" as="s" hint-placeholder-count="''' + str(pills) + '''"><button class="pill" onClick="{{s.go}}" style="height:28px;padding:0 12px;border:0;border-radius:999px;font-size:12px;background:{{s.bg}};color:{{s.fg}};font-weight:{{s.w}}">{{s.label}}</button></sc-for>
</div>
</div>
<p style="margin:8px 24px 0;color:#a6a6ae;max-width:960px;line-height:20px;min-height:40px">{{caption}}</p>
<div style="flex:1;min-height:0;margin:12px 16px 16px;position:relative;display:flex;flex-direction:column;border-radius:16px;background:rgba(0,0,0,.2);box-shadow:inset 0 0 0 1px rgba(255,255,255,.05);overflow:hidden">
'''


SECTION_CLOSE = '''</div>
</section>
'''

# A line of highlighted code: list `segs` with t / c / bg / ring.
SEGS = '<sc-for list="{{ln.segs}}" as="s" hint-placeholder-count="4"><span style="color:{{s.c}};background:{{s.bg}};box-shadow:{{s.ring}};border-radius:4px">{{s.t}}</span></sc-for>'

JS_KIT = r'''
  sceneBar(list, extra) {
    const st = this.state;
    return list.map(s => ({ label: s[1], bg: st.scene === s[0] ? 'rgba(255,255,255,.16)' : 'transparent', fg: st.scene === s[0] ? '#fff' : '#a6a6ae', w: st.scene === s[0] ? 600 : 500, go: () => this.setState(Object.assign({ scene: s[0] }, extra ? extra(s[0]) : {})) }));
  }
  hl(src, params) {
    const KW = /^(SELECT|FROM|WHERE|JOIN|LEFT|INNER|ON|AND|OR|ORDER|BY|GROUP|LIMIT|AS|DESC|ASC|INSERT|INTO|VALUES|UPDATE|SET|WITH|IN|NOT|NULL|IS|HAVING|DISTINCT|INTERVAL|BETWEEN|CREATE|TABLE|INDEX|CONSTRAINT|PRIMARY|KEY|FOREIGN|REFERENCES|CHECK|DEFAULT|COMMENT|USING|GENERATED|ALWAYS|IDENTITY|VIEW|FUNCTION|RETURNS|LANGUAGE|STABLE|REPLACE|ALTER|ADD|COLUMN|DROP|TRUNCATE|DELETE|BEGIN|COMMIT|ROLLBACK|EXPLAIN|ANALYZE|BUFFERS|TYPE|UNIQUE|CASCADE|RENAME|TO|IF|EXISTS|CONFLICT|DO|NOTHING|AUTO_INCREMENT|ENGINE|AUTOINCREMENT|COLLATE|TRUE|FALSE|ONLY|LIKE|LANGUAGE|SECURITY|DEFINER|RETURN|RETURNING|EXECUTE|OWNER|GRANT|ALL|PRIVILEGES|TRANSACTION)$/i;
    const TY = /^(bigint|integer|int|smallint|numeric|decimal|text|varchar|char|boolean|bool|date|timestamptz|timestamp|datetime|datetime2|jsonb|json|uuid|bytea|real|blob|nvarchar|bit|tinyint|uniqueidentifier|varbinary|sql|plpgsql|btree)$/i;
    const FN = /^(now|count|sum|avg|min|max|date_trunc|coalesce|lower|upper)$/i;
    const out = []; const re = /(--.*$)|('(?:[^']|'')*')|(\$\$)|(:[A-Za-z_][A-Za-z0-9_]*|\?|\$\d+)|(\b\d+(?:\.\d+)?\b)|([A-Za-z_][A-Za-z0-9_]*)|(\s+)|(.)/g; let m;
    while ((m = re.exec(src))) {
      let c = '#ececf0', bg = 'transparent', ring = 'none';
      if (m[1]) c = '#6e6e76'; else if (m[2]) c = '#8fd9a8'; else if (m[3]) c = '#a6a6ae';
      else if (m[4]) { if (params) { c = '#ff9aab'; bg = 'rgba(255,26,60,.18)'; ring = 'inset 0 0 0 1px rgba(255,26,60,.45)'; } else c = '#a6a6ae'; }
      else if (m[5]) c = '#ffc56b';
      else if (m[6] && KW.test(m[6])) c = '#ff7088'; else if (m[6] && TY.test(m[6])) c = '#8fb4ff'; else if (m[6] && FN.test(m[6])) c = '#d9a6ff';
      else if (m[8]) c = '#a6a6ae';
      out.push({ t: m[0], c: c, bg: bg, ring: ring });
    }
    return out;
  }
  chk(on) { return on ? { box: '#FF1A3C', mark: '✓', ring: 'none' } : { box: 'transparent', mark: '', ring: 'inset 0 0 0 1.5px rgba(255,255,255,.3)' }; }
  sw(on) { return { track: on ? '#FF1A3C' : 'rgba(118,118,128,.4)', knob: on ? '16px' : '2px' }; }
  seg(opts, cur, pick) { return opts.map(o => ({ label: o[1], pick: () => pick(o[0]), bg: cur === o[0] ? 'rgba(255,255,255,.18)' : 'transparent', fg: cur === o[0] ? '#fff' : '#a6a6ae', w: cur === o[0] ? 600 : 500 })); }
'''


def build(title, main, js, outfile, sidebar_extra=''):
    out = HEAD.format(title=title, css='') + SIDEBAR.replace('{sidebar_extra}', sidebar_extra) + main + TAIL.format(props='{"$preview":{"width":1440,"height":900}}', js=js)
    open(outfile, 'w').write(out)
    print(outfile, len(out))


def CHK(h):
    """Checkbox square bound to a chk() object at hole path h."""
    return ('<span aria-hidden="true" style="width:15px;height:15px;flex-shrink:0;border-radius:4px;display:inline-flex;align-items:center;justify-content:center;font-size:10px;font-weight:700;color:#fff;background:{{' + h + '.box}};box-shadow:{{' + h + '.ring}}">{{' + h + '.mark}}</span>')


def SW(h):
    """Switch track bound to a sw() object at hole path h."""
    return ('<span aria-hidden="true" style="position:relative;width:32px;height:18px;flex-shrink:0;border-radius:999px;background:{{' + h + '.track}}"><span style="position:absolute;top:2px;left:{{' + h + '.knob}};width:14px;height:14px;border-radius:50%;background:#fff;box-shadow:0 1px 3px rgba(0,0,0,.4)"></span></span>')


def SEGCTL(listhole, label):
    return ('<div role="radiogroup" aria-label="' + label + '" style="display:flex;padding:2px;border-radius:999px;background:rgba(118,118,128,.22)"><sc-for list="{{' + listhole + '}}" as="o" hint-placeholder-count="3"><button role="radio" class="pill" onClick="{{o.pick}}" style="height:24px;padding:0 10px;border:0;border-radius:999px;font-size:11.5px;background:{{o.bg}};color:{{o.fg}};font-weight:{{o.w}}">{{o.label}}</button></sc-for></div>')


BTN = 'height:28px;padding:0 12px;border:0;border-radius:999px;background:rgba(118,118,128,.24);color:#f2f2f5;font-size:12px'
BTN_PRI = 'height:28px;padding:0 14px;border:0;border-radius:999px;background:#FF1A3C;color:#fff;font-weight:600;font-size:12px'
POP = 'border-radius:14px;background:rgba(44,43,50,.97);box-shadow:inset 0 1px 0 rgba(255,255,255,.12),inset 0 0 0 .5px rgba(255,255,255,.08),0 24px 70px rgba(0,0,0,.55)'
