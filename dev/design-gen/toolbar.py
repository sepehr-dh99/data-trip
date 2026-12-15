# Board AG · Console toolbar — the capsule above a console (tabs · breadcrumb · run controls · history) wraps onto two lines
# when the data source / database name is long. Today's states mirror src/styles/glass.css (.capsule, .crumb*, .cap-btn*)
# and src/ui/app.ts (fitCapsule: adds .stacked). Widths below are MEASURED from the real CSS in headless Chrome
# (natural width with short names: 1539 px).
import re
import json
from paykit import *   # MENU_BG, CARD (and kit: HEAD, TAIL, JS_KIT, BTN, BTN_PRI, POP)

OUT = '/private/tmp/claude-501/-Users-sepehr-Desktop-tech-data-trip/fb0408d7-845d-4e5d-80d3-07a38c2872a5/scratchpad/canvas/project/Toolbar.dc.html'

ICON_SRC = {
    'database': '<ellipse cx="12" cy="6" rx="7" ry="3"/><path d="M5 6v6c0 1.7 3.1 3 7 3s7-1.3 7-3V6"/><path d="M5 12v6c0 1.7 3.1 3 7 3s7-1.3 7-3v-6"/>',
    'schema': '<path d="M12 4l8.5 4.5L12 13 3.5 8.5z"/><path d="M3.5 12.5L12 17l8.5-4.5M3.5 16.5L12 21l8.5-4.5"/>',
    'search': '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>',
    'layers': '<path d="M12 4l8.5 4.5L12 13 3.5 8.5z"/><path d="M3.5 12.5L12 17l8.5-4.5"/>',
    'clock': '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
    'bookmark': '<path d="M6 3h12v18l-6-4.5L6 21z"/>',
    'playAll': '<path d="M4.5 6l6.5 6-6.5 6M12.5 6l6.5 6-6.5 6"/>',
    'run': '<path d="M6 4l14 8-14 8z"/>',
    'dots': '<circle cx="6" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="18" cy="12" r="1.4"/>',
    'file': '<path d="M6 3.5h8l4 4V20.5H6z"/><path d="M14 3.5v4h4"/>',
    'terminal': '<rect x="3.5" y="4.5" width="17" height="15" rx="3"/><path d="M7.5 10l3 2.5-3 2.5M13 15h4"/>',
    'chart': '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
    'sparkle': '<path d="M12 3.5l1.9 5.1 5.1 1.9-5.1 1.9L12 17.5l-1.9-5.1L5 10.5l5.1-1.9z"/>',
    'tabs': '<rect x="3.5" y="5" width="17" height="14" rx="3"/><path d="M3.5 10h17M9 5v5"/>',
    'commit': '<circle cx="12" cy="12" r="3.6"/><path d="M3.5 12h4.9M15.6 12h4.9"/>',
}


def _n(x):
    return '%g' % x


def to_d(markup):
    d = []
    for m in re.finditer(r'<(path|rect|circle|ellipse)\b([^>]*?)/?>', markup):
        tag = m.group(1)
        a = dict(re.findall(r'([\w-]+)="([^"]*)"', m.group(2)))
        if tag == 'path':
            d.append(a['d'])
        elif tag == 'circle':
            cx, cy, r = float(a['cx']), float(a['cy']), float(a['r'])
            d.append('M%s %sa%s %s 0 1 0 %s 0a%s %s 0 1 0 %s 0' % (_n(cx - r), _n(cy), _n(r), _n(r), _n(2 * r), _n(r), _n(r), _n(-2 * r)))
        elif tag == 'ellipse':
            cx, cy, rx, ry = float(a['cx']), float(a['cy']), float(a['rx']), float(a['ry'])
            d.append('M%s %sa%s %s 0 1 0 %s 0a%s %s 0 1 0 %s 0' % (_n(cx - rx), _n(cy), _n(rx), _n(ry), _n(2 * rx), _n(rx), _n(ry), _n(-2 * rx)))
        else:
            x, y, w, h = float(a['x']), float(a['y']), float(a['width']), float(a['height'])
            r = float(a.get('rx', 0))
            d.append('M%s %sH%sa%s %s 0 0 1 %s %sV%sa%s %s 0 0 1 %s %sH%sa%s %s 0 0 1 %s %sV%sa%s %s 0 0 1 %s %sZ' % (
                _n(x + r), _n(y), _n(x + w - r), _n(r), _n(r), _n(r), _n(r), _n(y + h - r), _n(r), _n(r), _n(-r), _n(r),
                _n(x + r), _n(r), _n(r), _n(-r), _n(-r), _n(y + r), _n(r), _n(r), _n(r), _n(-r)))
    return ''.join(d)


IC_JSON = json.dumps({k: to_d(v) for k, v in ICON_SRC.items()})

SECT = 'font-size:11px;font-weight:600;letter-spacing:.06em;text-transform:uppercase;color:#8e8e96'


def OPEN(title, pills):
    return '''<section style="flex:1;min-width:0;position:relative;z-index:1;display:flex;flex-direction:column;border-radius:20px;background:linear-gradient(160deg,rgba(28,26,34,.58),rgba(20,20,26,.66));backdrop-filter:blur(28px) saturate(175%);overflow:hidden;box-shadow:inset 0 1px 0 rgba(255,255,255,.06),inset 0 0 0 .5px rgba(255,255,255,.06)">
<div style="padding:20px 24px 0;display:flex;align-items:center;gap:10px">
<span style="font-size:15px;font-weight:600">''' + title + '''</span><div style="flex:1"></div>
<div style="display:flex;padding:3px;border-radius:999px;background:rgba(118,118,128,.2)">
<sc-for list="{{scenes}}" as="s" hint-placeholder-count="''' + str(pills) + '''"><button class="pill" onClick="{{s.go}}" style="height:28px;padding:0 12px;border:0;border-radius:999px;font-size:12px;background:{{s.bg}};color:{{s.fg}};font-weight:{{s.w}};white-space:nowrap">{{s.label}}</button></sc-for>
</div>
</div>
<p style="margin:8px 24px 0;color:#a6a6ae;max-width:1240px;line-height:20px;min-height:40px">{{caption}}</p>
<div style="flex:1;min-height:0;margin:12px 16px 16px;position:relative;display:flex;flex-direction:column;border-radius:16px;background:rgba(0,0,0,.2);box-shadow:inset 0 0 0 1px rgba(255,255,255,.05);overflow:hidden">
<sc-if value="{{hasPv}}" hint-placeholder-val="{{true}}"><div style="height:38px;flex-shrink:0;display:flex;align-items:center;gap:8px;padding:0 12px;border-bottom:1px dashed rgba(255,255,255,.1);font-size:11px;color:#6e6e76;overflow:hidden;white-space:nowrap"><span style="font-weight:600;letter-spacing:.06em;text-transform:uppercase;font-size:10px">Preview</span>
<span style="margin-left:6px">{{pvLabel1}}</span><div style="display:flex;gap:4px"><sc-for list="{{pv1}}" as="o" hint-placeholder-count="4"><button class="pill" onClick="{{o.pick}}" style="height:24px;padding:0 9px;border:0;border-radius:999px;font-size:11px;background:{{o.bg}};color:{{o.fg}};font-weight:{{o.w}}">{{o.label}}</button></sc-for></div>
<span style="margin-left:10px">{{pvLabel2}}</span><div style="display:flex;gap:4px"><sc-for list="{{pv2}}" as="o" hint-placeholder-count="3"><button class="pill" onClick="{{o.pick}}" style="height:24px;padding:0 9px;border:0;border-radius:999px;font-size:11px;background:{{o.bg}};color:{{o.fg}};font-weight:{{o.w}}">{{o.label}}</button></sc-for></div>
<div style="flex:1"></div></div></sc-if>
'''


CLOSE = '</div>\n</section>\n'

# one element of the capsule (tab, crumb, button, switch …), every size explicit (px) so the board is deterministic
ELEMENT = ('<div onMouseEnter="{{e.enter}}" onMouseLeave="{{e.leave}}" style="position:relative;flex:none;width:{{e.w}}px;height:{{e.h}}px;display:flex;align-items:center;justify-content:{{e.jc}};gap:{{e.gap}}px;padding:0 {{e.pad}}px;box-sizing:border-box;border-radius:999px;background:{{e.bg}};box-shadow:{{e.ring}};color:{{e.fg}};font-weight:{{e.fw}};font-size:{{e.fs}}px;white-space:nowrap;overflow:hidden">'
           '<sc-if value="{{e.dot}}" hint-placeholder-val="{{false}}"><span style="width:7px;height:7px;flex-shrink:0;border-radius:50%;background:{{e.dot}}"></span></sc-if>'
           '<sc-if value="{{e.badge}}" hint-placeholder-val="{{false}}"><span style="width:15px;height:15px;flex-shrink:0;border-radius:4px;display:flex;align-items:center;justify-content:center;font-size:7px;font-weight:700;color:#fff;background:{{e.bbg}}">{{e.badge}}</span></sc-if>'
           '<sc-if value="{{e.isIco}}" hint-placeholder-val="{{false}}"><svg width="{{e.isz}}" height="{{e.isz}}" viewBox="0 0 24 24" fill="{{e.ifill}}" stroke="{{e.ic}}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="flex-shrink:0"><path d="{{e.d}}"/></svg></sc-if>'
           '<sc-if value="{{e.text}}" hint-placeholder-val="{{true}}"><span style="flex:{{e.tfx}};min-width:0;overflow:hidden;text-overflow:ellipsis;color:{{e.tc}};font-family:{{e.tf}}">{{e.text}}</span></sc-if>'
           '<sc-if value="{{e.sub}}" hint-placeholder-val="{{false}}"><span style="width:{{e.subW}}px;flex-shrink:0;height:17px;padding:0 6px;box-sizing:border-box;border-radius:999px;display:inline-flex;align-items:center;background:{{e.subBg}};color:{{e.subFg}};font-size:10px;font-weight:600;overflow:hidden"><span style="overflow:hidden;text-overflow:ellipsis">{{e.sub}}</span></span></sc-if>'
           '<sc-if value="{{e.kbd}}" hint-placeholder-val="{{false}}"><span style="color:#b79ad6;font-weight:400">{{e.kbd}}</span></sc-if>'
           '<sc-if value="{{e.caret}}" hint-placeholder-val="{{false}}"><span style="width:{{e.cw}}px;flex-shrink:0;font-size:9px;line-height:1;color:#6e6e76;overflow:visible">▾</span></sc-if>'
           '<sc-if value="{{e.lab}}" hint-placeholder-val="{{false}}"><span style="font-size:12px;font-weight:400;color:#8e8e96">{{e.lab}}</span></sc-if>'
           '<sc-if value="{{e.hasSeg}}" hint-placeholder-val="{{false}}"><span style="display:flex;gap:2px;padding:2px;border-radius:999px;background:rgba(118,118,128,.24)"><sc-for list="{{e.segs}}" as="sg" hint-placeholder-count="2"><span style="height:26px;padding:0 10px;box-sizing:border-box;border-radius:999px;display:inline-flex;align-items:center;font-size:12px;font-weight:{{sg.w}};background:{{sg.bg}};color:{{sg.fg}};box-shadow:{{sg.ring}}">{{sg.t}}</span></sc-for></span></sc-if>'
           '</div>')

PANELS = '''<sc-for list="{{panels}}" as="pn" hint-placeholder-count="2">
<div style="display:flex;flex-direction:column;gap:6px;min-width:0">
<div style="display:flex;align-items:center;gap:8px"><span style="height:18px;padding:0 8px;border-radius:999px;display:inline-flex;align-items:center;font-size:10.5px;font-weight:700;letter-spacing:.05em;text-transform:uppercase;color:{{pn.tagFg}};background:{{pn.tagBg}}">{{pn.tag}}</span><span style="font-size:12px;color:#c8c8ce">{{pn.label}}</span><div style="flex:1"></div><span class="mono" style="font-size:11px;color:#8e8e96">{{pn.meta}}</span></div>
<div style="position:relative;width:{{pn.ow}}px;height:{{pn.oh}}px">
<div style="position:absolute;left:0;top:0;width:{{pn.w}}px;height:{{pn.h}}px;transform:scale({{pn.s}});transform-origin:0 0;border-radius:20px;background:linear-gradient(160deg,rgba(34,32,42,.9),rgba(24,24,30,.94));box-shadow:inset 0 1px 0 rgba(255,255,255,.06),inset 0 0 0 .5px rgba(255,255,255,.06)">
<div style="position:absolute;left:16px;right:16px;top:12px;display:flex;justify-content:center">
<div style="position:relative;width:{{pn.cw}}px;display:flex;flex-wrap:{{pn.wrap}};align-items:center;justify-content:center;gap:6px;row-gap:4px;padding:6px;box-sizing:border-box;border-radius:{{pn.rad}}px;background:rgba(58,58,66,.92);box-shadow:inset 0 1px 0 rgba(255,255,255,.12),inset 0 0 0 .5px rgba(255,255,255,.08),0 8px 28px rgba(0,0,0,.35)">
<sc-for list="{{pn.groups}}" as="g" hint-placeholder-count="7"><div style="order:{{g.order}};flex:{{g.flex}};width:{{g.gw}};min-width:0;display:flex;align-items:center;justify-content:{{g.jc}};gap:{{g.gap}}px;overflow:{{g.ov}}"><sc-for list="{{g.items}}" as="e" hint-placeholder-count="5">''' + ELEMENT + '''</sc-for></div></sc-for>
<sc-if value="{{pn.tipOpen}}" hint-placeholder-val="{{false}}"><div role="tooltip" style="position:absolute;left:{{pn.tipX}}px;top:{{pn.tipY}}px;z-index:20;width:{{pn.tipW}}px;padding:10px 12px;border-radius:12px;background:#2c2b32;box-shadow:inset 0 1px 0 rgba(255,255,255,.12),inset 0 0 0 .5px rgba(255,255,255,.08),0 18px 50px rgba(0,0,0,.55);font-size:12px;line-height:17px;white-space:normal">
<div style="font-size:10.5px;font-weight:600;letter-spacing:.05em;text-transform:uppercase;color:#8e8e96">{{pn.tipKind}}</div>
<div style="font-size:13px;font-weight:600;word-break:break-all;margin-top:2px">{{pn.tipName}}</div>
<sc-for list="{{pn.tipRows}}" as="r" hint-placeholder-count="3"><div style="display:flex;gap:8px;margin-top:3px"><span style="width:64px;flex-shrink:0;color:#8e8e96">{{r.k}}</span><span style="color:{{r.c}};word-break:break-all">{{r.v}}</span></div></sc-for>
<div style="margin-top:6px;padding-top:6px;border-top:1px solid rgba(255,255,255,.08);color:#8e8e96">{{pn.tipHint}}</div></div></sc-if>
<sc-if value="{{pn.menuOpen}}" hint-placeholder-val="{{false}}"><div role="menu" style="position:absolute;left:{{pn.menuX}}px;top:{{pn.menuY}}px;z-index:20;width:250px;padding:5px;border-radius:14px;background:rgba(52,52,58,.98);box-shadow:inset 0 1px 0 rgba(255,255,255,.12),inset 0 0 0 .5px rgba(255,255,255,.08),0 20px 50px rgba(0,0,0,.55)">
<sc-for list="{{pn.menu}}" as="m" hint-placeholder-count="6"><sc-if value="{{m.sep}}" hint-placeholder-val="{{false}}"><div style="height:1px;margin:5px 8px;background:rgba(255,255,255,.1)"></div></sc-if><sc-if value="{{m.item}}" hint-placeholder-val="{{true}}"><div style="display:flex;align-items:center;gap:9px;height:30px;padding:0 10px;border-radius:9px;font-size:12.5px;white-space:nowrap"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#9a9aa2" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="{{m.d}}"/></svg><span style="flex:1">{{m.label}}</span><span style="color:#8e8e96;font-size:12px">{{m.hint}}</span></div></sc-if></sc-for></div></sc-if>
</div></div>
<sc-if value="{{pn.hasEd}}" hint-placeholder-val="{{false}}"><div style="position:absolute;left:0;right:0;top:{{pn.edTop}}px">
<div style="position:absolute;left:0;right:0;top:-1px;height:0;border-top:1px dashed {{pn.markC}}"></div>
<div style="position:absolute;right:16px;top:-9px;height:16px;padding:0 8px;border-radius:999px;display:flex;align-items:center;font-size:11px;font-weight:600;background:{{pn.markBg}};color:{{pn.markC}}">{{pn.mark}}</div>
<div class="mono" style="padding:8px 0 0 24px;font-size:12.5px;line-height:22px;color:#55555d;white-space:pre">{{pn.code}}</div></div></sc-if>
</div></div>
<div style="font-size:12px;line-height:17px;color:{{pn.nc}};min-height:17px">{{pn.note}}</div>
</div>
</sc-for>'''

TRUNC = '''<div style="display:flex;flex-direction:column;gap:10px;padding:14px 16px;border-radius:16px;background:rgba(255,255,255,.03);box-shadow:inset 0 0 0 1px rgba(255,255,255,.05)">
<div style="''' + SECT + '''">End or middle? Same width budget, two data sources that differ only at the end</div>
<div style="display:flex;gap:10px;font-size:11px;color:#8e8e96"><span style="width:150px"></span><span style="width:260px">End ellipsis (today)</span><span style="width:260px">Middle ellipsis (proposed)</span><span style="flex:1">Reads as</span></div>
<sc-for list="{{trunc}}" as="t" hint-placeholder-count="3"><div style="display:flex;align-items:center;gap:10px"><span style="width:150px;font-size:11.5px;color:#a6a6ae">{{t.label}}</span>
<span style="width:260px;display:flex;flex-direction:column;gap:4px"><sc-for list="{{t.end}}" as="x" hint-placeholder-count="2"><span style="height:24px;padding:0 10px;border-radius:999px;display:flex;align-items:center;background:rgba(255,255,255,.07);font-size:12.5px;white-space:nowrap;overflow:hidden">{{x.t}}</span></sc-for></span>
<span style="width:260px;display:flex;flex-direction:column;gap:4px"><sc-for list="{{t.mid}}" as="x" hint-placeholder-count="2"><span style="height:24px;padding:0 10px;border-radius:999px;display:flex;align-items:center;background:rgba(255,255,255,.07);font-size:12.5px;white-space:nowrap;overflow:hidden">{{x.a}}<span style="color:#6e6e76">…</span><span style="color:#ff9aab;font-weight:600">{{x.b}}</span></span></sc-for></span>
<span style="flex:1;font-size:11.5px;line-height:16px;color:{{t.nc}}">{{t.note}}</span></div></sc-for>
</div>'''

SPLIT = '''<div style="flex:1;min-height:0;display:flex;gap:16px;padding:14px">
<div style="flex:1;min-width:0;display:flex;flex-direction:column;gap:{{panelGap}}px;overflow:hidden">''' + PANELS + '''
<sc-if value="{{hasList}}" hint-placeholder-val="{{false}}"><div style="display:grid;grid-template-columns:1fr 1fr;column-gap:28px;row-gap:3px;padding:12px 16px;border-radius:14px;background:rgba(255,255,255,.03);box-shadow:inset 0 0 0 1px rgba(255,255,255,.05)">
<div style="grid-column:1 / span 2;margin-bottom:4px;''' + SECT + '''">{{listTitle}}</div>
<sc-for list="{{list}}" as="q" hint-placeholder-count="14"><div style="display:flex;gap:8px;align-items:center;font-size:12px;line-height:18px;color:#d8d8de"><span style="width:18px;height:18px;flex-shrink:0;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:10.5px;font-weight:700;color:#fff;background:{{q.bg}}">{{q.n}}</span><span style="min-width:0">{{q.title}}</span></div></sc-for></div></sc-if>
</div>
<sc-if value="{{hasSide}}" hint-placeholder-val="{{false}}"><div style="width:{{sideW}}px;flex-shrink:0;display:flex;flex-direction:column;gap:12px;padding:16px 18px;border-radius:16px;background:rgba(255,255,255,.03);box-shadow:inset 0 0 0 1px rgba(255,255,255,.05);overflow:hidden">
<div style="''' + SECT + '''">{{sideTitle}}</div>
<sc-for list="{{side}}" as="q" hint-placeholder-count="6"><div style="display:flex;gap:10px;align-items:flex-start"><span style="width:20px;height:20px;flex-shrink:0;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:11px;font-weight:700;color:#fff;background:{{q.bg}}">{{q.n}}</span><div style="min-width:0"><div style="font-size:12.5px;font-weight:600;color:#f2f2f5">{{q.title}}</div><div style="font-size:12px;line-height:17px;color:#a6a6ae;margin-top:2px">{{q.text}}</div></div></div></sc-for></div></sc-if>
</div>'''

TRUNC_SCENE = '''<sc-if value="{{isTrunc}}" hint-placeholder-val="{{false}}"><div style="flex:1;min-height:0;display:flex;flex-direction:column;gap:14px;padding:14px">
<div style="display:flex;flex-direction:column;gap:6px;min-height:0">''' + PANELS + '''</div>''' + TRUNC + '''</div></sc-if>'''

Q_SCENE = '''<sc-if value="{{isQ}}" hint-placeholder-val="{{false}}"><div style="flex:1;min-height:0;display:flex;gap:14px;padding:14px">
<sc-for list="{{qCols}}" as="c" hint-placeholder-count="2"><div style="flex:1;min-width:0;display:flex;flex-direction:column;gap:10px">
<sc-for list="{{c.items}}" as="q" hint-placeholder-count="4"><div style="display:flex;gap:10px;padding:12px 14px;border-radius:14px;background:rgba(255,255,255,.04);box-shadow:inset 0 0 0 1px rgba(255,255,255,.05)"><span style="width:22px;height:22px;flex-shrink:0;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:11.5px;font-weight:700;color:#fff;background:#FF1A3C">{{q.n}}</span><div style="min-width:0"><div style="font-size:12.5px;font-weight:600;line-height:17px">{{q.q}}</div><div style="font-size:12px;line-height:17px;color:#a6a6ae;margin-top:3px">{{q.opts}}</div><div style="font-size:12px;line-height:17px;color:#6ee08f;margin-top:3px"><b style="font-weight:600">Recommended:</b> {{q.rec}}</div></div></div></sc-for>
</div></sc-for></div></sc-if>
'''

MAIN = (OPEN('AG · Console toolbar', 6)
        + '<sc-if value="{{isSplit}}" hint-placeholder-val="{{true}}">' + SPLIT + '</sc-if>\n'
        + TRUNC_SCENE + '\n' + Q_SCENE + CLOSE)

JS = r'''class Component extends DCLogic {
  constructor(p) { super(p); this.state = this.initial(); }
  initial() { return { scene: 'today', width: 1720, nwidth: 1296, tip: 'src', tipPanel: 0, ntip: 'src' }; }
  ic(n) { if (!this._ic) this._ic = __IC__; return this._ic[n] || ''; }
''' + r'''
  // ------------------------------------------------------------------ text width (Inter-like, calibrated against Chrome: 'Payment Production' 13px/500 = 125 px)
  tw(t, px, w) {
    const M = { a: .56, b: .6, c: .56, d: .6, e: .57, f: .35, g: .6, h: .58, i: .25, j: .25, k: .53, l: .25, m: .87, n: .58, o: .6, p: .6, q: .6, r: .37, s: .53, t: .35, u: .58, v: .53, w: .8, x: .52, y: .53, z: .5,
      A: .69, B: .65, C: .72, D: .74, E: .6, F: .57, G: .75, H: .75, I: .28, J: .5, K: .65, L: .55, M: .9, N: .75, O: .78, P: .62, Q: .78, R: .66, S: .64, T: .6, U: .73, V: .67, W: .96, X: .65, Y: .64, Z: .62,
      ' ': .28, '.': .27, ',': .27, '-': .4, '_': .55, '…': .9, '›': .3, ':': .27, '/': .4, '(': .35, ')': .35, '·': .27 };
    let s = 0;
    for (const ch of String(t)) s += M[ch] !== undefined ? M[ch] : /[0-9]/.test(ch) ? .62 : .6;
    return s * px * (w >= 600 ? 1.03 : w <= 400 ? .985 : 1) * 1.02;
  }
  fit(t, maxPx, px, mode) {
    if (this.tw(t, px, 500) <= maxPx) return { a: t, b: '', cut: false };
    for (let n = t.length - 1; n >= 3; n--) {
      const a = Math.ceil((n - 1) * 0.55), b = n - 1 - a;
      const cand = mode === 'mid' ? t.slice(0, a) + '…' + t.slice(t.length - b) : t.slice(0, n) + '…';
      if (this.tw(cand, px, 500) <= maxPx) return mode === 'mid' ? { a: t.slice(0, a), b: t.slice(t.length - b), cut: true, t: cand } : { a: cand, b: '', cut: true, t: cand };
    }
    return { a: '…', b: '', cut: true, t: '…' };
  }
  names(kind) {
    return kind === 'long'
      ? { src: 'asia32-payments-cluster-eu-west-1', db: 'payments_reporting_2026_archive', sch: 'billing_reconciliation', ver: 'PostgreSQL 18.1', host: 'asia32-pay.eu-west-1.rds.example.net:5432' }
      : { src: 'Payment Production', db: 'payments', sch: 'public', ver: 'PostgreSQL 18.1', host: 'pay-prod.eu-west.internal:5432' };
  }

  // ------------------------------------------------------------------ elements
  el(o) {
    return Object.assign({ w: 32, h: 32, jc: 'center', gap: 6, pad: 0, bg: 'transparent', ring: 'none', fg: '#f2f2f5', fw: 500, fs: 13, dot: '', badge: '', bbg: '', isIco: false, ifill: 'none', d: '', ic: '#9a9aa2', isz: 15, text: '', tc: 'inherit', tf: 'inherit', tfx: '0 0 auto', cw: 4.4,
      sub: '', subW: 0, subBg: '', subFg: '', kbd: '', caret: false, lab: '', hasSeg: false, segs: [], key: '', enter: () => {}, leave: () => {} }, o);
  }
  icoEl(name, o) { return this.el(Object.assign({ isIco: true, d: this.ic(name) }, o || {})); }
  // ------------------------------------------------------------------ the capsule model (state -> widths), measured values from the real CSS
  state0(names, mode) {
    const cap = mode === 'today' ? 170 : 200;
    const nat = (t) => Math.min(this.tw(t, 13, 500), cap);
    return { mode, cap, lab: { src: nat(names.src), db: nat(names.db), sch: nat(names.sch) }, full: { src: this.tw(names.src, 13, 500), db: this.tw(names.db, 13, 500), sch: this.tw(names.sch, 13, 500) },
      titleW: this.tw('Console 1', 13, 600), badgeW: Math.min(this.tw(names.src, 10, 600) + 12, 96), tabs: 3, more: false, hiddenTabs: 0, moreChip: true,
      resLab: true, segShort: false, goto: 'text', kbd: true, explain: 'text', file: 'text', ai: 'text', fold: { res: false, fed: false, tx: false, expl: false, all: false }, crumb: 'full', sepOn: true, histOn: true };
  }
  widths(S) {
    const tabAct = 12 + 7 + 7 + S.titleW + (S.badgeW > 0 ? 7 + S.badgeW : 0) + 12;
    const tabIn = 10 + this.tw('refunds', 13, 400) + 10, tabIn2 = 10 + this.tw('orders', 13, 400) + 10;
    const moreW = 70;
    let tabsW = tabAct + (S.tabs > 1 ? 2 + tabIn + 2 + tabIn2 : 0) + (S.more ? 2 + moreW : 0);
    const c = { src: 49.4 + S.lab.src, db: 46.5 + S.lab.db, sch: 46.5 + S.lab.sch, go: S.goto === 'text' ? 80.2 : 30, sep: 5.7 };
    let crumbsW;
    if (S.crumb === 'single') crumbsW = 46.5 + S.lab.db;
    else if (S.crumb === 'noschema') crumbsW = c.src + c.sep + c.db + 2 + c.go;
    else crumbsW = c.src + c.sep + c.db + c.sep + c.sch + c.go + 5;
    if (S.crumb === 'noschema') crumbsW += 2;
    const act = [];
    const fl = S.fold;
    act.push(S.file === 'text' ? 53.2 : 32);
    act.push(S.ai === 'text' ? (S.kbd ? 102.4 : 79) : 32);
    act.push(68.6);
    if (!fl.all) act.push(32);
    if (!fl.expl) act.push(S.explain === 'text' ? 68.5 : 32);
    if (!fl.fed) act.push(32);
    if (!fl.tx) act.push(62.1);
    if (!fl.res) act.push(S.resLab ? 229.4 : (S.segShort ? 114.4 : 182));
    const anyFold = fl.res || fl.fed || fl.tx || fl.expl || fl.all;
    if (anyFold) act.push(32);
    const actionsW = act.reduce((a, b) => a + b, 0) + 6 * (act.length - 1);
    const hist = S.histOn ? 32 + 6 + 32 : 0;
    const kids = 3 + (S.sepOn ? 2 : 0) + (S.histOn ? 2 : 0);
    const total = 12 + tabsW + (S.sepOn ? 2 : 0) + crumbsW + actionsW + hist + 6 * (kids - 1);
    return { tabAct, tabIn, tabIn2, moreW, tabsW, crumbsW, actionsW, total, c, hist };
  }
  total(S) { return this.widths(S).total; }
  fitLabels(S, W, minPx) {
    for (let g = 0; g < 400 && this.total(S) > W; g++) {
      const k = ['src', 'db', 'sch'].sort((a, b) => S.lab[b] - S.lab[a])[0];
      if (S.lab[k] <= minPx) break;
      S.lab[k] = Math.max(minPx, S.lab[k] - Math.min(4, this.total(S) - W));
    }
  }
  fitTab(S, W, minTitle, minBadge) {
    for (let g = 0; g < 200 && this.total(S) > W; g++) {
      if (S.titleW > minTitle) S.titleW = Math.max(minTitle, S.titleW - 4);
      else if (S.badgeW > minBadge) { S.badgeW = Math.max(minBadge, S.badgeW - 4); if (S.badgeW < 30 && minBadge < 30) S.badgeW = 0; }
      else break;
    }
  }
  steps() {
    return [
      ['“Results” label goes; “Under statements” → “Under”', (S) => { S.resLab = false; S.segShort = true; }, 'drop'],
      ['“File ▾” and “Go to…” become icons; the ⌘I hint hides', (S) => { S.goto = 'icon'; S.file = 'icon'; S.kbd = false; }, 'drop'],
      ['Other tabs move behind “+N more ▾”', (S) => { S.tabs = 1; S.more = true; S.hiddenTabs = 2; }, 'drop'],
      ['Explain becomes an icon', (S) => { S.explain = 'icon'; }, 'drop'],
      ['Results switch folds into ⋯', (S) => { S.fold.res = true; }, 'fold'],
      ['Sources and Transaction mode fold into ⋯', (S) => { S.fold.fed = true; S.fold.tx = true; }, 'fold'],
      ['Names shrink (middle first) down to 11 characters; tab title and badge shrink', (S, W) => { this.fitLabels(S, W, 84); this.fitTab(S, W, 100, 70); }, 'shrink'],
      ['Explain and Run all fold into ⋯', (S) => { S.fold.expl = true; S.fold.all = true; }, 'fold'],
      ['Ask AI becomes an icon', (S) => { S.ai = 'icon'; S.kbd = false; }, 'drop'],
      ['“+N more” folds into ⋯ (All tabs ▸)', (S) => { S.more = false; }, 'fold'],
      ['Schema crumb folds into the database tooltip', (S) => { S.crumb = 'noschema'; }, 'last'],
      ['Names shrink to 6 characters; tab title to 64 px', (S, W) => { this.fitLabels(S, W, 48); this.fitTab(S, W, 64, 0); }, 'shrink'],
      ['Breadcrumb becomes one pill: badge + database', (S) => { S.crumb = 'single'; S.lab.db = Math.max(70, Math.min(S.lab.db, 120)); }, 'last']
    ];
  }
  plan(W, names) {
    let S = this.state0(names, 'new');
    let applied = 0; const ST = this.steps(); const done = [];
    for (let i = 0; i < ST.length; i++) {
      if (this.total(S) <= W) break;
      const before = this.total(S), snap = JSON.stringify(S);
      ST[i][1](S, W);
      if (this.total(S) >= before - 0.5) { S = JSON.parse(snap); continue; }   // a step that gains nothing is skipped
      applied++; done.push(i + 1);
    }
    return { S, applied, done, total: this.total(S), natural: this.total(this.state0(names, 'new')) };
  }
  // ------------------------------------------------------------------ build the groups (explicit px)
  mkTab(S, names, tip) {
    const w = this.widths(S);
    const title = this.tw('Console 1', 13, 600);
    const act = this.el({ key: 'tab', w: Math.min(w.tabAct, 220 + 0), h: 32, jc: 'flex-start', gap: 7, pad: 12, bg: 'rgba(255,255,255,.12)', ring: 'inset 0 1px 0 rgba(255,255,255,.08)', fw: 600, dot: '#30d158', text: 'Console 1', sub: S.badgeW >= 30 ? names.src : '', subW: S.badgeW, subBg: 'rgba(200,160,255,.16)', subFg: '#c8a0ff' });
    act.w = w.tabAct;
    const list = [act];
    if (S.tabs > 1) { list.push(this.el({ key: 'tab2', w: w.tabIn, h: 32, pad: 10, fg: '#9a9aa2', fw: 400, text: 'refunds' })); list.push(this.el({ key: 'tab3', w: w.tabIn2, h: 32, pad: 10, fg: '#9a9aa2', fw: 400, text: 'orders' })); }
    if (S.more) list.push(this.el({ key: 'more', w: w.moreW, h: 28, pad: 10, bg: 'rgba(118,118,128,.24)', fs: 12, fw: 400, text: '+' + (S.hiddenTabs || 1) + ' more ▾' }));
    return list;
  }
  mkCrumbs(S, names, mode) {
    const mid = mode !== 'today';
    const lab = (key, full, w) => {
      if (mid && key !== 'sch') { const r = this.fit(full, w, 13, 'mid'); return { text: r.cut ? r.t : full, cut: r.cut }; }
      return { text: full, cut: this.tw(full, 13, 500) > w };
    };
    const out = [];
    const sep = () => this.el({ w: 5.7, h: 30, fg: '#55555d', fs: 13, text: '›', key: '' });
    const src = lab('src', names.src, S.lab.src), db = lab('db', names.db, S.lab.db), sch = lab('sch', names.sch, S.lab.sch);
    const crumb = (o) => this.el(Object.assign({ h: 30, jc: 'flex-start', gap: 6, pad: 8, fw: 500, caret: true, tfx: '0 1 auto' }, o));
    if (S.crumb === 'single') {
      out.push(crumb({ key: 'db', w: 46.5 + S.lab.db, isIco: true, d: this.ic('database'), isz: 12, ic: '#b9a2ff', text: db.text, badge: '' }));
      out[0].cut = db.cut; return out;
    }
    out.push(Object.assign(crumb({ key: 'src', w: 49.4 + S.lab.src, badge: 'PG', bbg: '#8e44c4', text: src.text }), { cut: src.cut }));
    out.push(sep());
    out.push(Object.assign(crumb({ key: 'db', w: 46.5 + S.lab.db, isIco: true, d: this.ic('database'), isz: 12, ic: '#9a9aa2', text: db.text }), { cut: db.cut }));
    if (S.crumb === 'full') { out.push(sep()); out.push(Object.assign(crumb({ key: 'sch', w: 46.5 + S.lab.sch, isIco: true, d: this.ic('schema'), isz: 12, ic: '#9a9aa2', text: sch.text }), { cut: sch.cut })); }
    out.push(crumb({ key: 'go', w: S.goto === 'text' ? 80.2 : 30, isIco: true, d: this.ic('search'), isz: 12, ic: '#9a9aa2', fw: 400, fg: '#9a9aa2', caret: false, text: S.goto === 'text' ? 'Go to…' : '' }));
    return out;
  }
  mkActions(S) {
    const fl = S.fold, out = [];
    out.push(S.file === 'text' ? this.el({ key: 'file', w: 53.2, bg: 'rgba(118,118,128,.24)', fs: 12, text: 'File', caret: true, gap: 4, pad: 12 }) : this.icoEl('file', { key: 'file', w: 32, bg: 'rgba(118,118,128,.24)' }));
    if (S.ai === 'text') out.push(this.el({ key: 'ai', w: S.kbd ? 102.4 : 79, pad: 12, text: 'Ask AI', kbd: S.kbd ? '⌘I' : '', isIco: true, d: this.ic('sparkle'), isz: 10, ic: '#d9a6ff' }));
    else out.push(this.icoEl('sparkle', { key: 'ai', w: 32, ic: '#d9a6ff', isz: 16 }));
    out.push(this.el({ key: 'run', w: 68.6, pad: 14, bg: '#FF1A3C', fw: 600, fg: '#fff', ring: '0 4px 16px rgba(255,26,60,.35)', isIco: true, d: this.ic('run'), ifill: '#fff', ic: '#fff', isz: 10, text: 'Run' }));
    if (!fl.all) out.push(this.icoEl('playAll', { key: 'all', w: 32 }));
    if (!fl.expl) out.push(S.explain === 'text' ? this.el({ key: 'expl', w: 68.5, pad: 12, text: 'Explain' }) : this.icoEl('chart', { key: 'expl', w: 32 }));
    if (!fl.fed) out.push(this.icoEl('layers', { key: 'fed', w: 32 }));
    if (!fl.tx) out.push(this.el({ key: 'tx', w: 62.1, pad: 12, bg: 'rgba(118,118,128,.24)', text: 'Auto', caret: true, gap: 4 }));
    if (!fl.res) {
      const w = S.resLab ? 229.4 : (S.segShort ? 114.4 : 182);
      out.push(this.el({ key: 'res', w, h: 30, jc: 'flex-start', gap: 6, lab: S.resLab ? 'Results' : '', hasSeg: true,
        segs: [{ t: 'Panel', w: 600, bg: 'rgba(255,255,255,.14)', fg: '#f2f2f5', ring: 'inset 0 1px 0 rgba(255,255,255,.08)' }, { t: S.segShort ? 'Under' : 'Under statements', w: 500, bg: 'transparent', fg: '#9a9aa2', ring: 'none' }] }));
    }
    if (fl.res || fl.fed || fl.tx || fl.expl || fl.all) out.push(this.icoEl('dots', { key: 'ovf', w: 32, ifill: '#c8c8ce', ic: '#c8c8ce', bg: 'rgba(255,255,255,.08)' }));
    return out;
  }
  group(items, o) { return Object.assign({ items, order: 0, flex: '0 0 auto', gw: 'auto', jc: 'flex-start', gap: 6, ov: 'visible' }, o || {}); }
  sepEl() { return this.el({ w: 1, h: 20, bg: 'rgba(255,255,255,.1)', key: '' }); }
  mkIcons(S) { return [this.icoEl('clock', { key: 'hist', w: 32, isz: 16, ic: '#9a9aa2' }), this.icoEl('bookmark', { key: 'saved', w: 32, isz: 16, ic: '#9a9aa2' })]; }
  // x offset of every element (for tooltips)
  place(groups, padLeft) {
    let x = padLeft; const pos = {};
    groups.forEach(g => { g.items.forEach(e => { if (e.key) pos[e.key] = { x, w: e.w }; x += e.w + g.gap; }); x += 6 - g.gap; });
    return pos;
  }
''' + r'''
  // ------------------------------------------------------------------ panels
  panel(o) {
    // o: label, tag, W (sheet width px), names, mode ('today'|'new'), scale, ed (bool), note, nc, tip (key), menu (bool), tipId
    const names = o.names, W = o.W, mode = o.mode, sc = o.scale || 1;
    const avail = W - 32;           // cap-wrap left/right 16
    let S, applied = 0, natural = 0, stacked = false, groups, cw, ch = 44;
    if (mode === 'today') {
      S = this.state0(names, 'today'); const w = this.widths(S); natural = w.total;
      stacked = natural > avail;
      if (!stacked) {
        cw = natural;
        groups = [this.group(this.mkTab(S, names), { gap: 2 }), this.group([this.sepEl()]), this.group(this.mkCrumbs(S, names, 'today'), { gap: 1 }), this.group([this.sepEl()]), this.group(this.mkActions(S)), this.group(this.mkIcons(S))];
      } else {
        cw = avail; ch = 78;
        const inner = avail - 12;
        const act = this.group(this.mkActions(S), { order: 2 }), icons = this.group(this.mkIcons(S), { order: 3 });
        const rest = Math.max(0, inner - w.actionsW - 64 - 18);
        const crumbsW = w.crumbsW; const k = this.mkCrumbs(S, names, 'today');
        if (crumbsW > inner) {   // labels ellipsise at the end in the second row
          const S2 = this.state0(names, 'today'); this.fitLabels(S2, inner + (this.total(S2) - 12 - w.crumbsW) , 40);
        }
        groups = [this.group(this.mkTab(S, names), { order: 1, gw: rest + 'px', flex: '1 1 0', gap: 2, ov: 'hidden' }), act, icons, this.group(k, { order: 4, flex: '1 0 100%', jc: 'center', gap: 1, gw: inner + 'px' })];
      }
    } else {
      const p = this.plan(W - 32, names); S = p.S; applied = p.applied; natural = p.natural;
      const wd = this.widths(S);
      cw = Math.min(avail, wd.total);
      groups = [this.group(this.mkTab(S, names), { gap: 2 })];
      if (S.sepOn) groups.push(this.group([this.sepEl()]));
      groups.push(this.group(this.mkCrumbs(S, names, 'new'), { gap: 1 }));
      if (S.sepOn) groups.push(this.group([this.sepEl()]));
      groups.push(this.group(this.mkActions(S)));
      groups.push(this.group(this.mkIcons(S)));
    }
    const pos = this.place(groups, 6);
    const edTop = stacked ? 102 : 64;
    const h = o.ed ? edTop + 22 * 3 + 22 : (stacked ? 96 : 62);
    const menuH = (o.menu && pos.ovf) ? 205 : 0;
    const pn = { label: o.label, tag: o.tag, tagFg: o.tagFg || '#c8c8ce', tagBg: o.tagBg || 'rgba(255,255,255,.1)', meta: o.meta !== undefined ? o.meta : ('sheet ' + W + ' px · natural ' + Math.round(natural) + ' px' + (applied ? ' · ' + applied + ' step' + (applied > 1 ? 's' : '') + ' applied' : '')),
      s: sc, w: W, h, ow: Math.round(W * sc), oh: Math.round((h + menuH + (o.reserve || 0)) * sc), cw, wrap: stacked ? 'wrap' : 'nowrap', rad: stacked ? 24 : 999, groups,
      tipOpen: false, tipX: 0, tipY: 0, tipW: 320, tipKind: '', tipName: '', tipRows: [], tipHint: '', menuOpen: false, menuX: 0, menuY: 0, menu: [],
      hasEd: !!o.ed, edTop, mark: stacked ? 'editor starts at 102 px · jumped +38 px' : 'editor starts at 64 px', markC: stacked ? '#ffc56b' : '#8e8e96', markBg: stacked ? 'rgba(255,159,10,.16)' : 'rgba(255,255,255,.06)',
      code: 'SELECT o.id, o.total, o.created_at\nFROM orders o\nWHERE o.status = \'paid\';', note: o.note || '', nc: o.nc || '#a6a6ae' };
    if (o.tip && pos[o.tip] && mode !== 'today') this.tipOf(pn, o.tip, pos[o.tip], names, S, cw, ch);
    if (o.menu && pos.ovf) {
      pn.menuOpen = true; pn.menuX = Math.min(cw + 16 - 250 - 2, Math.max(8, 16 + (avail - cw) / 2 + pos.ovf.x + pos.ovf.w - 250)); pn.menuY = 12 + ch + 8 - 12;
      const it = (label, ic, hint) => ({ item: true, sep: false, label, d: this.ic(ic), hint: hint || '' });
      const sp = { item: false, sep: true, label: '', d: '', hint: '' };
      const fl = S.fold; const items = [];
      if (S.more === false && S.tabs <= 1 && o.menuTabs) items.push(it('All tabs', 'tabs', '▸'), sp);
      if (fl.res) items.push(it('Results: Panel', 'tabs', '▸'));
      if (fl.fed) items.push(it('Sources…', 'layers'));
      if (fl.tx) items.push(it('Transaction: Auto', 'commit', '▸'));
      if (fl.expl) items.push(it('Explain plan', 'clock', '⌥⌘E'));
      if (fl.all) items.push(it('Run all statements', 'playAll', '⇧⌘↵'));
      pn.menu = items;
    }
    return pn;
  }
  tipOf(pn, key, p, names, S, cw, ch) {
    const g = '#6ee08f', gry = '#c8c8ce';
    const rows = {
      src: ['Data source', names.src, [{ k: 'Engine', v: names.ver, c: gry }, { k: 'Host', v: names.host, c: gry }, { k: 'Status', v: '● connected', c: g }], 'Click to switch data source'],
      db: ['Database', names.db, [{ k: 'On', v: names.src, c: gry }, { k: 'Schema', v: names.sch, c: gry }], 'Click to switch database'],
      sch: ['Schema', names.sch, [{ k: 'In', v: names.db, c: gry }], 'Click to switch schema'],
      tab: ['Console tab', 'Console 1', [{ k: 'Source', v: names.src, c: gry }, { k: 'Database', v: names.db, c: gry }], 'Double-click to rename'],
      go: ['Go to…', 'Table, view or routine', [], 'Search the schema of ' + names.db]
    }[key] || null;
    if (!rows) return;
    pn.tipOpen = true; pn.tipKind = rows[0]; pn.tipName = rows[1]; pn.tipRows = rows[2]; pn.tipHint = rows[3];
    pn.tipW = 330; pn.tipX = Math.max(0, Math.min(p.x - 6, cw - 330)); pn.tipY = ch + 6;
  }
  tipFor(pi, key) { return { enter: () => this.setState({ tipPanel: pi, tip: key }), leave: () => this.setState({ tip: '' }) }; }
  wire(pn, pi) { pn.groups.forEach(g => g.items.forEach(e => { if (e.key) { const t = this.tipFor(pi, e.key); e.enter = t.enter; e.leave = t.leave; } })); return pn; }
''' + r'''
  renderVals() {
    const st = this.state, sc = st.scene;
    const scenes = this.sceneBar([['today', 'Today'], ['after', 'Proposed'], ['order', 'What shrinks first'], ['trunc', 'Truncation & hover'], ['narrow', 'Narrow window'], ['q', 'Open questions']], () => ({}));
    const caps = {
      today: 'Today the capsule is one pill only when everything fits: with short names and three tabs it needs about 1,610 px (measured from the real CSS), so on a 1440 px screen (sheet ≈ 1,090 px) it is already stacked, and it only fits in a very wide window (1,720 px sheet, shown at 75%). A long data source or database name makes it wider still; app.ts then adds .stacked, the breadcrumb drops to a second row and the console below is pushed down by 38 px (padding-top 64 → 102), so the editor jumps. Below about 810 px the last icon wraps onto a third row.',
      after: 'One line, always. The capsule never wraps; long names are cut in the middle at 200 px, and when the line is still too long things give way in a fixed order (next tab), with the full name one hover away. Pick a sheet width to see it; hover any part of the capsule.',
      order: 'The order is by how little is lost: labels and hints that only repeat what an icon says go first, then rarely used controls (Results switch, Sources, Transaction mode) fold into ⋯, then names shorten, and the breadcrumb collapses last. Run, the data source and database, the active tab, history and saved queries never go. Shown with long names at four sheet widths; one function lays out every width, and a step that would gain nothing (hiding a single tab) is skipped.',
      trunc: 'Names that differ only at the end (eu-west-1 / eu-west-2, …_archive / …_staging) look identical when cut at the end. Middle ellipsis keeps both ends, so the part that tells them apart survives. Tab titles and notes stay end-ellipsis (they are free text, the start matters). The full name appears in a tooltip after 400 ms, on keyboard focus, and in the switcher that a click opens.',
      narrow: 'At the narrow end Ask AI becomes an icon, “+N more” and the remaining controls fold into ⋯ (it also lists All tabs), and the breadcrumb ends as one pill. The desktop window is at least 900 px wide (a sheet of about 590 px with the sidebar open); the web build can be narrower, so 520 px is drawn too. The ⋯ menu is open on the 590 px one.',
      q: 'Open questions for the owner. Every question has a recommended answer; reply with the numbers you want changed.'
    };
    const out = { scenes, caption: caps[sc], hasPv: false, pvLabel1: '', pv1: [], pvLabel2: '', pv2: [], isSplit: false, isTrunc: false, isQ: sc === 'q',
      panels: [], panelGap: 14, hasSide: false, sideW: 0, sideTitle: '', side: [], hasList: false, listTitle: '', list: [], trunc: [], qCols: [] };
    const long = this.names('long'), short = this.names('short');
    const chipsW = (key, list) => this.chips(list.map(x => [x, x + ' px']), st[key], v => this.setState({ [key]: v }));
    const grey = { tag: 'Today', tagFg: '#c8c8ce', tagBg: 'rgba(255,255,255,.1)' }, red = { tag: 'Proposed', tagFg: '#ff9aab', tagBg: 'rgba(255,26,60,.2)' };
    const tipK = (pi) => (st.tipPanel === pi && st.tip) ? st.tip : '';
    if (sc === 'today') {
      out.isSplit = true; out.hasPv = true;
      out.pvLabel1 = 'Sheet width'; out.pv1 = chipsW('width', [1720, 1520, 1296, 1084, 900]);
      const W = st.width, sc1 = Math.min(1, 1296 / W);
      const a = this.panel(Object.assign({ label: 'short names: Payment Production › payments › public', W, names: short, mode: 'today', scale: sc1, ed: true }, grey));
      const b = this.panel(Object.assign({ label: 'long names: asia32-payments-cluster-eu-west-1 › payments_reporting_2026_archive › billing_reconciliation', W, names: long, mode: 'today', scale: sc1, ed: true }, grey));
      a.note = a.wrap === 'wrap' ? 'Stacked already, even with short names: the line needs about 1,610 px and only ' + (W - 32) + ' px are available inside the capsule margins.' : 'Fits on one line.';
      b.note = b.wrap === 'wrap' ? 'The breadcrumb falls to a second row; the console is pushed down 38 px.'  : 'Fits on one line.';
      b.nc = b.wrap === 'wrap' ? '#ffc56b' : '#a6a6ae'; a.nc = a.wrap === 'wrap' ? '#ffc56b' : '#a6a6ae';
      out.panels = [a, b]; out.panelGap = 10;
    }
    if (sc === 'after') {
      out.isSplit = true; out.hasPv = true;
      out.pvLabel1 = 'Sheet width'; out.pv1 = chipsW('nwidth', [1520, 1296, 1084, 900, 760, 590]);
      const W = st.nwidth, sc1 = Math.min(1, 1296 / W);
      const a = this.wire(this.panel(Object.assign({ label: 'short names', W, names: short, mode: 'new', scale: sc1, ed: true, tip: tipK(0), note: '' }, red)), 0);
      const b = this.wire(this.panel(Object.assign({ label: 'long names', W, names: long, mode: 'new', scale: sc1, ed: true, tip: tipK(1) }, red)), 1);
      a.mark = 'editor starts at 64 px · never moves'; b.mark = 'editor starts at 64 px · never moves'; a.markC = b.markC = '#6ee08f'; a.markBg = b.markBg = 'rgba(48,209,88,.14)';
      a.note = 'Hover a part of the capsule: the full text and where it lives.';
      b.note = 'Same single line; long names are shortened in the middle.';
      out.panels = [a, b]; out.panelGap = 10;
    }
    if (sc === 'order') {
      out.isSplit = true; out.hasList = true; out.listTitle = 'In this order, until it fits   (blue shrinks · amber drops labels · red folds into ⋯ · purple last resort)';
      const ST = this.steps(); const colOf = { drop: '#c78a12', fold: '#FF1A3C', shrink: '#4f7dff', last: '#8e44c4' }; const col = (i) => colOf[ST[i][2]];
      out.list = ST.map((s2, i) => ({ n: i + 1, bg: col(i), title: s2[0] }));
      const ws = [1296, 1084, 900, 760];
      out.panels = ws.map((W) => this.panel(Object.assign({ label: 'long names', W, names: long, mode: 'new', scale: Math.min(1, 1240 / W), ed: false, note: '' }, red)));
      out.panelGap = 6;
    }
    if (sc === 'trunc') {
      out.isTrunc = true;
      out.panels = [this.wire(this.panel(Object.assign({ label: 'hover target pinned with Preview', W: 1296, names: long, mode: 'new', scale: 1, ed: false, reserve: 150, tip: st.ntip }, red)), 0)];
      out.hasPv = true; out.pvLabel1 = 'Hover'; out.pv1 = this.chips([['src', 'Data source'], ['db', 'Database'], ['sch', 'Schema'], ['tab', 'Tab'], ['go', 'Go to…'], ['', 'none']], st.ntip, v => this.setState({ ntip: v }));
      const mid = (t, px) => { const r = this.fit(t, px, 12.5, 'mid'); return r.cut ? { a: r.a, b: r.b } : { a: t, b: '' }; };
      const end = (t, px) => this.fit(t, px, 12.5, 'end').a;
      const rowsOf = (label, a, b, px, note, nc) => ({ label, end: [{ t: end(a, px) }, { t: end(b, px) }], mid: [mid(a, px), mid(b, px)], note, nc });
      out.trunc = [
        rowsOf('Data source (170 px)', 'asia32-payments-cluster-eu-west-1', 'asia32-payments-cluster-eu-west-2', 170, 'Middle: you can tell -1 from -2. End: the two pills are identical.', '#6ee08f'),
        rowsOf('Database (150 px)', 'payments_reporting_2026_archive', 'payments_reporting_2026_staging', 150, 'The suffix is the point (archive / staging).', '#6ee08f'),
        rowsOf('Schema (110 px)', 'billing_reconciliation', 'billing_reporting', 110, 'Schemas stay end-ellipsis: the start carries the meaning.', '#a6a6ae')];
    }
    if (sc === 'narrow') {
      out.isSplit = true; out.hasSide = true; out.sideW = 400; out.sideTitle = 'What narrow means';
      const ws = [760, 590, 520];
      out.panels = ws.map((W, i) => this.wire(this.panel(Object.assign({ label: 'long names', W, names: long, mode: 'new', scale: 1, ed: false, menu: i === 1, menuTabs: true, tip: '' }, red)), i));
      out.panels.forEach(p => { p.note = ''; });
      out.panelGap = 10;
      out.side = [
        { n: 1, bg: '#FF1A3C', title: 'Never folded', text: 'Run, Ask AI (icon at the smallest), the active tab, the data source and database, History and Saved queries.' },
        { n: 2, bg: '#FF1A3C', title: '⋯ is one menu', text: 'Folded controls keep their label, value and shortcut (Results: Panel ▸, Transaction: Auto ▸, Explain plan ⌥⌘E, Run all ⇧⌘↵). Nothing is lost, it is one click further.' },
        { n: 3, bg: '#FF1A3C', title: 'Breadcrumb as one pill', text: 'At the narrowest the source, database and schema collapse to a badge plus the database name. The tooltip and the switcher still show all three.' },
        { n: 4, bg: '#FF1A3C', title: 'No second row, ever', text: 'The .stacked class and the +38 px shift of the console go away. The capsule is 44 px at every width and the editor stays put.' },
        { n: 5, bg: '#FF1A3C', title: 'Same function at every width', text: 'The layout is computed from the measured width of each part, in the order of “What shrinks first”. It runs where fitCapsule() runs today and replaces it.' }
      ];
    }
    if (sc === 'q') this.renderQ(out);
    return out;
  }
  renderQ(out) {
    const Q = [
      ['Never wrap: remove the stacked second row entirely?', 'Keep stacking below some width, or remove it and use ⋯ instead (the console then never shifts by 38 px).', 'Remove it. One 44 px line at every width.'],
      ['Which names get middle ellipsis?', 'Data source and database names (they differ at the end: eu-west-1 / -2, _archive / _staging); schema, tab titles and notes stay end-ellipsis. Or end everywhere.', 'Middle for data source and database; end for schema and free text.'],
      ['Order in which things give way', 'As drawn: labels become icons, tabs hide, rarely used controls fold into ⋯, then names shorten, then the breadcrumb collapses. Or shorten names before folding any control.', 'As drawn. Never fold Run, the data source and database, history, saved queries.'],
      ['Results switch (Panel | Under statements) in the capsule at all?', 'It is changed rarely; it could live in ⋯ (and Settings › Appearance) at every width.', 'Keep it visible while there is room, but it is the first control to fold.'],
      ['Tooltip: custom card or the native title?', 'Native is instant and plain; a card shows engine, host, status and the full path, and also opens on keyboard focus.', 'Custom card after 400 ms and on focus; keep the native title as the fallback.'],
      ['Label cap: 170 px today', 'Keep 170 px per label, or raise it so most names show in full.', 'Raise to 200 px (about 27 characters); anything longer is cut in the middle.'],
      ['Data source badge inside every tab (96 px today)', 'Keep it (it tells consoles on different servers apart), hide it first when tabs get tight, or drop it.', 'Keep, end-ellipsis; it is the first part of a tab to disappear when space runs out.'],
      ['Do tabs give up space before the breadcrumb?', 'Other tabs hide behind “+N more ▾” early (step 3), before any control folds, or only after names are shortened.', 'Early: the breadcrumb says where you are, other tabs are one click away.']
    ];
    const cols = [[], []];
    Q.forEach((q, i) => cols[i < 4 ? 0 : 1].push({ n: i + 1, q: q[0], opts: q[1], rec: q[2] }));
    out.qCols = cols.map(c => ({ items: c }));
  }
}'''

JS = JS.replace('__IC__', IC_JSON)
JS = JS.replace("this.state = this.initial(); }", "this.state = this.initial(); }\n" + JS_KIT, 1)
JS = JS.replace("  ic(n) {", "  chips(list, cur, pick) {\n    return list.map(o => ({ label: o[1], pick: () => pick(o[0]), bg: cur === o[0] ? 'rgba(255,255,255,.18)' : 'rgba(118,118,128,.16)', fg: cur === o[0] ? '#fff' : '#a6a6ae', w: cur === o[0] ? 600 : 500 }));\n  }\n  ic(n) {", 1)

out = HEAD.format(title='DataTrip — AG · Console toolbar', css='') + MAIN + TAIL.format(props='{"$preview":{"width":1440,"height":900}}', js=JS)
import os
os.makedirs(os.path.dirname(OUT), exist_ok=True)
open(OUT, 'w', encoding='utf-8').write(out)
print(OUT, len(out))
