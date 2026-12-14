# Board AF · Explorer tree — deeper tree readability (indent guides, per-kind icons, sticky ancestors, collapse / reveal),
# calmer table click behaviour (select / expand / open are three different gestures) and data source Duplicate / Export / Import.
# "Today" states mirror src/ui/explorer.ts (rowEl, tableSpec, connMenu) and src/styles/glass.css (.node-row, .sidebar.compact).
import re
from paykit import *   # MENU_BG, CARD (and kit: HEAD, TAIL, JS_KIT, BTN, BTN_PRI, POP, CHK, SW, SEGCTL)

OUT = '/private/tmp/claude-501/-Users-sepehr-Desktop-tech-data-trip/fb0408d7-845d-4e5d-80d3-07a38c2872a5/scratchpad/canvas/project/SourceTree.dc.html'

# ---------------------------------------------------------------------------------------------- icons (src/ui/dom.ts ICONS)
ICON_SRC = {
    'database': '<ellipse cx="12" cy="6" rx="7" ry="3"/><path d="M5 6v6c0 1.7 3.1 3 7 3s7-1.3 7-3V6"/><path d="M5 12v6c0 1.7 3.1 3 7 3s7-1.3 7-3v-6"/>',
    'table': '<rect x="4" y="5" width="16" height="14" rx="2.5"/><path d="M4 10h16M10 10v9"/>',
    'view': '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.8"/>',
    'matview': '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><path d="M9.6 12h4.8M12 9.6v4.8"/>',
    'key': '<circle cx="8" cy="12" r="3.5"/><path d="M11.5 12H21M17 12v3M20 12v2"/>',
    'schema': '<path d="M12 4l8.5 4.5L12 13 3.5 8.5z"/><path d="M3.5 12.5L12 17l8.5-4.5M3.5 16.5L12 21l8.5-4.5"/>',
    'folder': '<path d="M3.5 7.5a2 2 0 012-2H10l2 2.5h6.5a2 2 0 012 2v7.5a2 2 0 01-2 2h-13a2 2 0 01-2-2z"/>',
    'func': '<path d="M15 4.8c-2.4-.9-3.8.4-4.2 2.7l-1.3 9c-.4 2.3-1.8 3.6-4.2 2.7M7 11.2h8"/>',
    'proc': '<rect x="4" y="4.5" width="16" height="15" rx="3.5"/><path d="M10.3 9.2l4.4 2.8-4.4 2.8z"/>',
    'seq': '<path d="M9.5 4L8 20M16 4l-1.5 16M4.5 9h15M4 15h15"/>',
    'column': '<path d="M12 4.5l7.5 7.5-7.5 7.5L4.5 12z"/>',
    'fk': '<path d="M4.5 12h11M11.5 7.5l4.5 4.5-4.5 4.5M19.5 5v14"/>',
    'index': '<path d="M4.5 6.5h15M4.5 12h10M4.5 17.5h6M17 14.5l3 3-3 3"/>',
    'topic': '<path d="M4 8c2-2 3-2 5 0s3 2 5 0 3-2 6 0M4 12.5c2-2 3-2 5 0s3 2 5 0 3-2 6 0M4 17c2-2 3-2 5 0s3 2 5 0 3-2 6 0"/>',
    'group': '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="3.6"/>',
    'braces': '<path d="M8 4c-2 0-2.5 1-2.5 3v2c0 1.6-.8 3-2.5 3 1.7 0 2.5 1.4 2.5 3v2c0 2 .5 3 2.5 3M16 4c2 0 2.5 1 2.5 3v2c0 1.6.8 3 2.5 3-1.7 0-2.5 1.4-2.5 3v2c0 2-.5 3-2.5 3"/>',
    'terminal': '<rect x="3.5" y="4.5" width="17" height="15" rx="3"/><path d="M7.5 10l3 2.5-3 2.5M13 15h4"/>',
    'plug': '<path d="M9 3v5M15 3v5M6.5 8h11v3a5.5 5.5 0 01-11 0zM12 16.5V21"/>',
    'unplug': '<path d="M9 3v4M15 3v4M6.5 7.5h11v3.5a5.5 5.5 0 01-11 0zM12 16.5V21M4 4l16 16"/>',
    'refresh': '<path d="M20 11a8 8 0 00-14.5-4M4 5v3.5h3.5"/><path d="M4 13a8 8 0 0014.5 4M20 19v-3.5h-3.5"/>',
    'pencil': '<path d="M4 20l4-1L19 8a2.1 2.1 0 00-3-3L5 16z"/>',
    'copy': '<rect x="8.5" y="8.5" width="11" height="11" rx="2.5"/><path d="M15.5 8.5V6a2 2 0 00-2-2H6a2 2 0 00-2 2v7.5a2 2 0 002 2h2.5"/>',
    'trash': '<path d="M5 7h14M10 7V4.5h4V7M7 7l1 12.5h8L17 7M10.5 11v5M13.5 11v5"/>',
    'up': '<path d="M12 19V5M6 11l6-6 6 6"/>',
    'down': '<path d="M12 5v14M6 13l6 6 6-6"/>',
    'download': '<path d="M12 4v11M7.5 10.5L12 15l4.5-4.5M5 19.5h14"/>',
    'upload': '<path d="M12 15V4M7.5 8.5L12 4l4.5 4.5M5 19.5h14"/>',
    'search': '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>',
    'plus': '<path d="M12 5v14M5 12h14"/>',
    'x': '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>',
    'check': '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    'layers': '<path d="M12 4l8.5 4.5L12 13 3.5 8.5z"/><path d="M3.5 12.5L12 17l8.5-4.5"/>',
    'server': '<rect x="4" y="4.5" width="16" height="6" rx="2"/><rect x="4" y="13.5" width="16" height="6" rx="2"/><path d="M8 7.5h.01M8 16.5h.01"/>',
    'palette': '<circle cx="12" cy="12" r="8.5"/><path d="M12 3.5a8.5 8.5 0 010 17z"/>',
    'sort': '<path d="M12 6v12M8 10l4-4 4 4"/>',
    'lock': '<path d="M6 11h12v9H6zM8 11V8a4 4 0 0 1 8 0v3"/>',
    'collapse': '<path d="M7 5l5 4 5-4M7 19l5-4 5 4"/>',
    'locate': '<circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="1.6"/><path d="M12 2.5v3.5M12 18v3.5M2.5 12H6M18 12h3.5"/>',
    'file': '<path d="M6 3.5h8l4 4V20.5H6z"/><path d="M14 3.5v4h4"/>',
    'clock': '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
    'sliders': '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
}


def _n(x):
    return ('%g' % x)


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


IC = {k: to_d(v) for k, v in ICON_SRC.items()}
import json
IC_JSON = json.dumps(IC)


# ---------------------------------------------------------------------------------------------- templates
def H(p, f):
    return '{{' + p + '.' + f + '}}'


def ROW_INNER(p):
    """One explorer row, bound to a row object at hole path p (see rowObj() in the script)."""
    return (
        '<div class="tr" onClick="' + H(p, 'pick') + '" onDoubleClick="' + H(p, 'dbl') + '" title="' + H(p, 'tip') + '" style="position:relative;display:flex;align-items:center;flex-shrink:0;height:' + H(p, 'h') + 'px;margin:0 6px;padding:0 8px;border-radius:' + H(p, 'rad') + 'px;font-size:12.5px;white-space:nowrap;background:' + H(p, 'bg') + ';box-shadow:' + H(p, 'ring') + '">'
        '<sc-for list="' + H(p, 'guides') + '" as="gd" hint-placeholder-count="3"><span style="position:absolute;left:{{gd.x}}px;top:0;bottom:0;width:1px;background:{{gd.c}}"></span></sc-for>'
        '<span style="width:' + H(p, 'ind') + 'px;flex-shrink:0"></span>'
        '<span onClick="' + H(p, 'tw') + '" style="width:12px;height:' + H(p, 'h') + 'px;flex-shrink:0;display:flex;align-items:center;justify-content:center;cursor:' + H(p, 'twCur') + '"><sc-if value="' + H(p, 'chev') + '" hint-placeholder-val="{{true}}"><svg width="' + H(p, 'cz') + '" height="' + H(p, 'cz') + '" viewBox="0 0 24 24" fill="' + H(p, 'cf') + '" stroke="' + H(p, 'cs') + '" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="transform:rotate(' + H(p, 'rot') + 'deg);transition:transform .15s"><path d="' + H(p, 'cd') + '"/></svg></sc-if></span>'
        '<sc-if value="' + H(p, 'isBadge') + '" hint-placeholder-val="{{false}}"><span style="position:relative;width:16px;height:16px;border-radius:4px;flex-shrink:0;margin:0 7px 0 2px;display:flex;align-items:center;justify-content:center;font-size:7.5px;font-weight:700;color:#fff;background:' + H(p, 'bbg') + '">' + H(p, 'badge') + '<span style="position:absolute;right:-2px;bottom:-2px;width:6px;height:6px;border-radius:50%;background:' + H(p, 'bdot') + ';box-shadow:0 0 0 1.5px #2a2a2f"></span></span></sc-if>'
        '<sc-if value="' + H(p, 'isIcon') + '" hint-placeholder-val="{{true}}"><svg width="' + H(p, 'isz') + '" height="' + H(p, 'isz') + '" viewBox="0 0 24 24" fill="none" stroke="' + H(p, 'ic') + '" stroke-width="' + H(p, 'isw') + '" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="flex-shrink:0;margin:0 7px 0 2px;opacity:' + H(p, 'iop') + '"><path d="' + H(p, 'd') + '"/></svg></sc-if>'
        '<span style="flex:0 1 auto;min-width:2.5em;overflow:hidden;text-overflow:ellipsis;color:' + H(p, 'lc') + ';font-weight:' + H(p, 'lw') + ';font-size:' + H(p, 'lsz') + 'px;text-transform:' + H(p, 'lcase') + ';letter-spacing:' + H(p, 'lsp') + ';font-style:' + H(p, 'lst') + '">' + H(p, 'label') + '</span>'
        '<sc-if value="' + H(p, 'hasTag') + '" hint-placeholder-val="{{false}}"><span style="flex-shrink:0;margin-left:6px;height:14px;padding:0 5px;border-radius:5px;display:inline-flex;align-items:center;font-size:9px;font-weight:700;letter-spacing:.03em;color:' + H(p, 'tagC') + ';background:' + H(p, 'tagBg') + '">' + H(p, 'tag') + '</span></sc-if>'
        '<span style="flex:1 100 auto;min-width:0;text-align:right;padding-left:8px;overflow:hidden;text-overflow:ellipsis;color:' + H(p, 'mc') + ';font-size:' + H(p, 'msz') + 'px;font-family:' + H(p, 'mf') + ';font-variant-numeric:tabular-nums">' + H(p, 'meta') + '</span>'
        '<sc-if value="' + H(p, 'hasCnt') + '" hint-placeholder-val="{{false}}"><span style="flex-shrink:0;margin-left:8px;min-width:18px;height:16px;padding:0 6px;border-radius:999px;display:inline-flex;align-items:center;justify-content:center;background:rgba(255,255,255,.07);color:#9a9aa2;font-size:10.5px;font-variant-numeric:tabular-nums">' + H(p, 'cnt') + '</span></sc-if>'
        '</div>'
    )


def ROWS(listhole, p='n'):
    return '<sc-for list="{{' + listhole + '}}" as="' + p + '" hint-placeholder-count="24">' + ROW_INNER(p) + '</sc-for>'


GLASS = 'background:rgba(40,40,46,.48);box-shadow:inset 0 1px 0 rgba(255,255,255,.1),inset 0 0 0 .5px rgba(255,255,255,.07)'
ICOBTN = 'width:28px;height:28px;flex-shrink:0;border:0;border-radius:999px;background:rgba(118,118,128,.24);color:#f2f2f5;display:flex;align-items:center;justify-content:center;padding:0'


def PANE(name, width):
    """Explorer panel: label strip, filter row (+ optional icon buttons), rows, optional pinned ancestors, optional hint."""
    s = ('<div style="width:' + str(width) + 'px;flex-shrink:0;position:relative;display:flex;flex-direction:column;border-radius:16px;' + GLASS + '">'
         '<div style="height:30px;flex-shrink:0;display:flex;align-items:center;gap:8px;padding:0 12px"><span style="height:18px;padding:0 8px;border-radius:999px;display:inline-flex;align-items:center;font-size:10.5px;font-weight:700;letter-spacing:.05em;text-transform:uppercase;color:{{' + name + '.tagFg}};background:{{' + name + '.tagBg}}">{{' + name + '.tag}}</span><span style="font-size:11.5px;color:#8e8e96">{{' + name + '.sub}}</span></div>'
         '<div style="display:flex;gap:6px;padding:0 10px 8px"><label style="flex:1;min-width:0;display:flex;align-items:center;gap:6px;height:28px;padding:0 10px;border-radius:999px;background:rgba(118,118,128,.24);color:#9a9aa2"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg><span style="font-size:12px">Filter</span></label>'
         '<sc-for list="{{' + name + '.btns}}" as="b" hint-placeholder-count="3"><button title="{{b.tip}}" aria-label="{{b.tip}}" onClick="{{b.go}}" style="' + ICOBTN + ';background:{{b.bg}}"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="{{b.c}}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="{{b.d}}"/></svg></button></sc-for></div>'
         '<div style="flex:1;min-height:0;position:relative;overflow:hidden;padding:0 0 6px">'
         + ROWS(name + '.rows') +
         '<sc-if value="{{' + name + '.hasSticky}}" hint-placeholder-val="{{false}}"><div style="position:absolute;left:0;right:0;top:0;z-index:3;padding:2px 0 4px;background:rgba(38,37,44,.97);box-shadow:0 1px 0 rgba(255,255,255,.1),0 10px 18px rgba(0,0,0,.35)">' + ROWS(name + '.sticky', 'st') + '</div></sc-if>'
         '<sc-if value="{{' + name + '.hint}}" hint-placeholder-val="{{false}}"><div role="note" style="position:absolute;left:14px;right:14px;bottom:12px;z-index:4;padding:8px 12px;border-radius:12px;background:rgba(66,50,22,.97);box-shadow:inset 0 0 0 1px rgba(255,159,10,.45);color:#ffc56b;font-size:12px;line-height:17px">{{' + name + '.hint}}</div></sc-if>'
         '</div>'
         '</div>')
    return s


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
<span style="margin-left:6px">{{pvLabel1}}</span><div style="display:flex;gap:4px"><sc-for list="{{pv1}}" as="o" hint-placeholder-count="3"><button class="pill" onClick="{{o.pick}}" style="height:24px;padding:0 9px;border:0;border-radius:999px;font-size:11px;background:{{o.bg}};color:{{o.fg}};font-weight:{{o.w}}">{{o.label}}</button></sc-for></div>
<span style="margin-left:10px">{{pvLabel2}}</span><div style="display:flex;gap:4px"><sc-for list="{{pv2}}" as="o" hint-placeholder-count="3"><button class="pill" onClick="{{o.pick}}" style="height:24px;padding:0 9px;border:0;border-radius:999px;font-size:11px;background:{{o.bg}};color:{{o.fg}};font-weight:{{o.w}}">{{o.label}}</button></sc-for></div>
<div style="flex:1"></div><sc-if value="{{pvAction}}" hint-placeholder-val="{{false}}"><button class="pill" onClick="{{pvDo}}" style="height:24px;padding:0 10px;border:0;border-radius:999px;font-size:11px;background:rgba(118,118,128,.24);color:#f2f2f5">{{pvAction}}</button></sc-if></div></sc-if>
'''


CLOSE = '</div>\n</section>\n'

NOTE_ITEMS = '''<sc-for list="{{NOTES}}" as="q" hint-placeholder-count="6"><div style="display:flex;gap:10px;align-items:flex-start"><span style="width:20px;height:20px;flex-shrink:0;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:11px;font-weight:700;color:#fff;background:{{q.bg}}">{{q.n}}</span><div style="min-width:0"><div style="font-size:12.5px;font-weight:600;color:#f2f2f5">{{q.title}}</div><div style="font-size:12px;line-height:17px;color:#a6a6ae;margin-top:2px">{{q.text}}</div></div></div></sc-for>'''


def NOTES(hole, title, width=None):
    w = ('width:' + str(width) + 'px;flex-shrink:0;') if width else 'flex:1;'
    return ('<div style="' + w + 'min-width:0;display:flex;flex-direction:column;gap:12px;padding:16px 18px;border-radius:16px;background:rgba(255,255,255,.03);box-shadow:inset 0 0 0 1px rgba(255,255,255,.05);overflow:hidden">'
            '<div style="font-size:11px;font-weight:600;letter-spacing:.06em;text-transform:uppercase;color:#8e8e96">' + title + '</div>'
            + NOTE_ITEMS.replace('NOTES', hole) + '</div>')


# ---- dialog bits
DLG = 'border-radius:22px;background:rgba(34,33,40,.96);box-shadow:inset 0 1px 0 rgba(255,255,255,.1),inset 0 0 0 .5px rgba(255,255,255,.08),0 30px 90px rgba(0,0,0,.6)'
INPUT = 'height:32px;padding:0 12px;border:0;border-radius:999px;background:rgba(118,118,128,.24);color:#f2f2f5;font:inherit;font-size:12.5px;outline:none;min-width:0'
LABEL = 'display:flex;flex-direction:column;gap:6px;min-width:0'
LABT = 'padding-left:2px;color:#9a9aa2;font-size:12px;font-weight:600'
SECT = 'font-size:11px;font-weight:600;letter-spacing:.06em;text-transform:uppercase;color:#8e8e96'
CARDBG = 'border-radius:14px;background:rgba(255,255,255,.04);box-shadow:inset 0 0 0 1px rgba(255,255,255,.05)'
MITEM = 'width:100%;display:flex;align-items:center;gap:9px;height:30px;padding:0 10px;border:0;border-radius:9px;text-align:left;font-size:12.5px;white-space:nowrap'


def RADIO(h):
    return '<span aria-hidden="true" style="width:16px;height:16px;flex-shrink:0;border-radius:50%;margin-top:1px;box-shadow:inset 0 0 0 1.5px {{' + h + '.rc}};display:flex;align-items:center;justify-content:center"><span style="width:8px;height:8px;border-radius:50%;background:{{' + h + '.rd}}"></span></span>'


TREE_SCENE = ('<sc-if value="{{isTree}}" hint-placeholder-val="{{true}}"><div style="flex:1;min-height:0;display:flex;gap:14px;padding:14px">'
              + PANE('paneA', 410) + PANE('paneB', 410) + NOTES('notesTree', 'What changes, and why', None) + '</div></sc-if>\n')

# kinds legend: groups -> items -> row + description
KINDS_SCENE = ('''<sc-if value="{{isKinds}}" hint-placeholder-val="{{false}}"><div style="flex:1;min-height:0;display:flex;gap:14px;padding:14px">
<div style="flex:1.15;min-width:0;display:flex;flex-direction:column;gap:14px;padding:14px 8px 10px;border-radius:16px;''' + GLASS + ''';overflow:hidden">
<sc-for list="{{legendA}}" as="g" hint-placeholder-count="2"><div><div style="padding:0 14px 4px;''' + SECT + '''">{{g.head}}</div>
<sc-for list="{{g.items}}" as="l" hint-placeholder-count="6"><div style="display:flex;align-items:center;gap:6px;min-height:32px">
<div style="width:300px;flex-shrink:0">''' + ROW_INNER('l.row') + '''</div>
<div style="flex:1;min-width:0;padding-right:10px;font-size:11.5px;line-height:15px;color:#9a9aa2">{{l.desc}}</div></div></sc-for></div></sc-for>
</div>
<div style="flex:1;min-width:0;display:flex;flex-direction:column;gap:14px;padding:14px 8px 10px;border-radius:16px;''' + GLASS + ''';overflow:hidden">
<sc-for list="{{legendB}}" as="g" hint-placeholder-count="2"><div><div style="padding:0 14px 4px;''' + SECT + '''">{{g.head}}</div>
<sc-for list="{{g.items}}" as="l" hint-placeholder-count="6"><div style="display:flex;align-items:center;gap:6px;min-height:32px">
<div style="width:280px;flex-shrink:0">''' + ROW_INNER('l.row') + '''</div>
<div style="flex:1;min-width:0;padding-right:10px;font-size:11.5px;line-height:15px;color:#9a9aa2">{{l.desc}}</div></div></sc-for></div></sc-for>
<div style="margin:2px 10px 0;padding:10px 12px;border-radius:12px;background:rgba(255,255,255,.04);font-size:11.5px;line-height:17px;color:#a6a6ae">Never colour alone: every kind also has its own shape, so the tree still reads in a grey-scale screenshot or with colour-blindness. Icons rest at 80% opacity and go to 100% on hover and selection; names stay the brightest thing in the row.</div>
</div></div></sc-if>
''')

STICKY_SCENE = ('<sc-if value="{{isSticky}}" hint-placeholder-val="{{false}}"><div style="flex:1;min-height:0;display:flex;gap:14px;padding:14px">'
                + PANE('paneC', 410) + PANE('paneD', 410) + NOTES('notesSticky', 'How the pinned header behaves', None) + '</div></sc-if>\n')

CLICK_SCENE = '''<sc-if value="{{isClick}}" hint-placeholder-val="{{false}}"><div style="flex:1;min-height:0;display:flex;gap:14px;padding:14px">
<div style="width:380px;flex-shrink:0;display:flex;flex-direction:column;gap:10px">
''' + PANE('paneE', 380).replace('<div style="width:380px;flex-shrink:0;position:relative;', '<div style="width:380px;flex:1;min-height:0;position:relative;') + '''
<div style="display:flex;gap:6px;flex-wrap:wrap"><sc-for list="{{keys}}" as="k" hint-placeholder-count="4"><button class="pill" onClick="{{k.go}}" style="height:26px;padding:0 10px;border:0;border-radius:999px;background:rgba(118,118,128,.24);color:#f2f2f5;font-size:12px"><span style="color:#8e8e96;margin-right:5px">key</span>{{k.label}}</button></sc-for></div>
</div>
<div style="flex:1;min-width:0;display:flex;flex-direction:column;gap:12px">
<sc-for list="{{lanes}}" as="ln" hint-placeholder-count="2"><div style="flex:1;min-height:0;display:flex;flex-direction:column;gap:8px;padding:12px 14px;border-radius:16px;background:rgba(255,255,255,.03);box-shadow:inset 0 0 0 1px {{ln.rim}}">
<div style="display:flex;align-items:center;gap:8px"><span style="height:18px;padding:0 8px;border-radius:999px;display:inline-flex;align-items:center;font-size:10.5px;font-weight:700;letter-spacing:.05em;text-transform:uppercase;color:{{ln.tagFg}};background:{{ln.tagBg}}">{{ln.tag}}</span><span style="font-size:12px;color:#c8c8ce">{{ln.title}}</span></div>
<div style="flex:1;min-height:0;display:flex;gap:10px">
<sc-for list="{{ln.frames}}" as="f" hint-placeholder-count="3"><div style="flex:1;min-width:0;display:flex;flex-direction:column;gap:5px"><div style="display:flex;align-items:baseline;gap:6px"><span class="mono" style="font-size:11px;color:#ffc56b">{{f.t}}</span><span style="font-size:11.5px;font-weight:600;color:#f2f2f5">{{f.ev}}</span></div>
<div style="height:{{f.boxH}}px;position:relative;overflow:hidden;border-radius:10px;background:rgba(40,40,46,.55);box-shadow:inset 0 0 0 1px rgba(255,255,255,.06);padding:3px 0">''' + ROWS('f.rows', 'r') + '''<sc-if value="{{f.console}}" hint-placeholder-val="{{false}}"><div style="position:absolute;left:8px;right:8px;bottom:6px;height:20px;display:flex;align-items:center;gap:6px;padding:0 8px;border-radius:999px;background:rgba(255,255,255,.12);font-size:11px;color:#f2f2f5;white-space:nowrap;overflow:hidden"><span style="width:6px;height:6px;border-radius:50%;background:#30d158"></span>{{f.console}}</div></sc-if></div>
<div style="font-size:11.5px;line-height:16px;color:{{f.nc}}">{{f.note}}</div></div></sc-for>
</div></div></sc-for>
</div>
<div style="width:300px;flex-shrink:0;display:flex;flex-direction:column;gap:12px">
<div style="display:flex;align-items:center;gap:8px;padding:10px 12px;border-radius:14px;background:rgba(255,255,255,.04);box-shadow:inset 0 0 0 1px rgba(255,255,255,.05)"><span style="font-size:12px;color:#9a9aa2">Behaviour</span><div style="flex:1"></div><div role="radiogroup" aria-label="Behaviour" style="display:flex;padding:2px;border-radius:999px;background:rgba(118,118,128,.22)"><sc-for list="{{modeOpts}}" as="o" hint-placeholder-count="2"><button role="radio" class="pill" onClick="{{o.pick}}" style="height:24px;padding:0 10px;border:0;border-radius:999px;font-size:11.5px;background:{{o.bg}};color:{{o.fg}};font-weight:{{o.w}}">{{o.label}}</button></sc-for></div></div>
<div style="flex:1;min-height:0;display:flex;flex-direction:column;border-radius:14px;background:rgba(0,0,0,.28);box-shadow:inset 0 0 0 1px rgba(255,255,255,.06);overflow:hidden">
<div style="display:flex;align-items:center;gap:8px;padding:10px 12px 6px"><span style="''' + SECT + '''">Event log</span><div style="flex:1"></div><span style="font-size:11px;color:#8e8e96">Console opened {{opens}}×</span><button class="pill" onClick="{{clearLog}}" style="height:20px;padding:0 8px;border:0;border-radius:999px;background:rgba(118,118,128,.24);color:#c8c8ce;font-size:10.5px">Clear</button></div>
<div style="flex:1;min-height:0;overflow:hidden;padding:0 12px 10px;display:flex;flex-direction:column;gap:4px">
<sc-if value="{{logEmpty}}" hint-placeholder-val="{{true}}"><div style="font-size:12px;line-height:17px;color:#6e6e76;padding-top:6px">Click, double-click or use the chevron on a table in the tree. Switch Behaviour to compare. The “click #2” line is the second half of a double-click.</div></sc-if>
<sc-for list="{{log}}" as="e" hint-placeholder-count="8"><div style="display:flex;gap:8px;font-size:11.5px;line-height:15px"><span class="mono" style="width:44px;flex-shrink:0;color:#6e6e76;text-align:right">{{e.t}}</span><span style="flex:1;min-width:0;color:{{e.c}}">{{e.text}}</span></div></sc-for>
</div></div></div>
</div></sc-if>
'''

MENU_SCENE = ('''<sc-if value="{{isMenu}}" hint-placeholder-val="{{false}}"><div style="flex:1;min-height:0;display:flex;gap:14px;padding:14px">
<div style="position:relative;flex-shrink:0;width:480px;display:flex">''' + PANE('paneM', 480).replace('<div style="width:480px;flex-shrink:0;position:relative;', '<div style="width:480px;flex:1;position:relative;') + '''
<div role="menu" aria-label="Data source" style="position:absolute;left:{{menuX}}px;top:{{menuY}}px;z-index:9;width:{{menuW}}px;padding:5px;border-radius:14px;background:rgba(52,52,58,.97);box-shadow:inset 0 1px 0 rgba(255,255,255,.12),inset 0 0 0 .5px rgba(255,255,255,.08),0 20px 50px rgba(0,0,0,.55)">
<sc-for list="{{menu}}" as="m" hint-placeholder-count="18">
<sc-if value="{{m.sep}}" hint-placeholder-val="{{false}}"><div style="height:1px;margin:5px 8px;background:rgba(255,255,255,.1)"></div></sc-if>
<sc-if value="{{m.item}}" hint-placeholder-val="{{true}}"><button role="menuitem" class="hov" onClick="{{m.go}}" style="''' + MITEM + ''';background:{{m.bg}};color:{{m.fg}};opacity:{{m.op}}"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="{{m.ic}}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="{{m.d}}"/></svg><span style="flex:1">{{m.label}}</span><sc-if value="{{m.isNew}}" hint-placeholder-val="{{false}}"><span style="height:15px;padding:0 5px;border-radius:5px;display:inline-flex;align-items:center;font-size:9px;font-weight:700;letter-spacing:.04em;color:#ff9aab;background:rgba(255,26,60,.2)">NEW</span></sc-if><span style="color:#8e8e96;font-size:12px;margin-left:10px">{{m.hint}}</span></button></sc-if>
</sc-for></div>
</div>
''' + NOTES('notesMenu', 'Where the new actions live', None) + '''
<div style="width:250px;flex-shrink:0;display:flex;flex-direction:column;gap:6px;padding:14px 12px;border-radius:16px;background:rgba(255,255,255,.03);box-shadow:inset 0 0 0 1px rgba(255,255,255,.05);overflow:hidden"><div style="padding:0 6px 4px;''' + SECT + '''">Today’s menu</div>
<sc-for list="{{menuToday}}" as="m" hint-placeholder-count="14"><sc-if value="{{m.sep}}" hint-placeholder-val="{{false}}"><div style="height:1px;margin:2px 6px;background:rgba(255,255,255,.08)"></div></sc-if><sc-if value="{{m.item}}" hint-placeholder-val="{{true}}"><div style="display:flex;align-items:center;height:20px;padding:0 6px;font-size:11.5px;color:{{m.fg}};opacity:{{m.op}}"><span style="flex:1">{{m.label}}</span><span style="color:#6e6e76;font-size:10.5px">{{m.hint}}</span></div></sc-if></sc-for>
<div style="margin-top:6px;padding:8px 8px;font-size:11.5px;line-height:16px;color:#ffc56b">No way to copy a data source or share one with a colleague: today you retype it, or go through DataGrip.</div></div>
</div></sc-if>
''')

DUP_SCENE = ('''<sc-if value="{{isDup}}" hint-placeholder-val="{{false}}"><div style="flex:1;min-height:0;display:flex;gap:14px;padding:14px">
<div style="position:relative;flex-shrink:0;width:330px;display:flex">''' + PANE('paneN', 330).replace('<div style="width:330px;flex-shrink:0;position:relative;', '<div style="width:330px;flex:1;position:relative;') + '''</div>
<div style="flex:1;min-width:0;position:relative;display:flex;align-items:center;justify-content:center;border-radius:16px;background:rgba(6,6,10,.4)">
<sc-if value="{{dupDialog}}" hint-placeholder-val="{{true}}"><div role="dialog" aria-label="Duplicate data source" style="width:700px;max-height:96%;overflow:hidden;padding:20px 24px 18px;display:flex;flex-direction:column;gap:12px;''' + DLG + '''">
<div><div style="font-size:16px;font-weight:600">Duplicate data source</div><div style="font-size:12px;color:#8e8e96;margin-top:2px">{{dupFrom}}</div></div>
<div style="display:flex;gap:12px"><label style="''' + LABEL + ''';flex:1.4"><span style="''' + LABT + '''">Name</span><input aria-label="Name" value="{{dupName}}" onInput="{{setDupName}}" style="''' + INPUT + '''"></label><label style="''' + LABEL + ''';flex:1"><span style="''' + LABT + '''">Folder</span><span style="''' + INPUT + ''';display:flex;align-items:center;gap:6px">{{dupFolder}}<div style="flex:1"></div><span style="color:#6e6e76;font-size:9px">▾</span></span></label></div>
<div style="''' + CARDBG + ''';padding:10px 14px;display:flex;flex-direction:column;gap:5px">
<div style="''' + SECT + ''';margin-bottom:2px">Copied as it is</div>
<sc-for list="{{dupCopied}}" as="r" hint-placeholder-count="5"><div style="display:flex;gap:9px;font-size:12px;line-height:16px;color:#d8d8de"><span style="width:14px;flex-shrink:0;color:{{r.c}}">{{r.mark}}</span><span style="flex:1;min-width:0">{{r.text}}<span style="color:#8e8e96">{{r.more}}</span></span></div></sc-for>
</div>
<div style="display:flex;flex-direction:column;gap:8px">
<div style="''' + SECT + '''">Credentials</div>
<sc-for list="{{dupCreds}}" as="r" hint-placeholder-count="2"><button class="hov" onClick="{{r.pick}}" style="display:flex;gap:10px;align-items:flex-start;width:100%;padding:8px 10px;border:0;border-radius:12px;text-align:left;color:#f2f2f5;background:{{r.bg}}">''' + RADIO('r') + '''<span style="flex:1;min-width:0"><span style="display:block;font-size:12.5px;font-weight:600">{{r.title}}<span style="margin-left:8px;font-size:10.5px;font-weight:600;color:#6ee08f">{{r.badge}}</span></span><span style="display:block;font-size:11.5px;line-height:16px;color:#9a9aa2;margin-top:2px">{{r.text}}</span></span></button></sc-for>
<sc-if value="{{dupInfo}}" hint-placeholder-val="{{false}}"><div style="display:flex;gap:10px;padding:10px 12px;border-radius:12px;background:{{dupInfoBg}};font-size:12px;line-height:17px;color:{{dupInfoFg}}"><span style="font-weight:700">{{dupInfoIc}}</span><span style="flex:1">{{dupInfo}}</span></div></sc-if>
</div>
<div style="display:flex;align-items:center;gap:10px;margin-top:2px">
<button role="checkbox" aria-checked="{{openEdit.on}}" onClick="{{toggleOpenEdit}}" style="display:flex;align-items:center;gap:8px;border:0;background:transparent;padding:0;color:#d8d8de;font-size:12px">''' + CHK('openEdit') + '''Open “Edit data source” next, to change the host or database</button>
<div style="flex:1"></div><button class="pill" onClick="{{dupCancel}}" style="''' + BTN + '''">Cancel</button><button onClick="{{dupGo}}" style="''' + BTN_PRI + ''';height:32px;padding:0 18px">Duplicate</button></div>
</div></sc-if>
<sc-if value="{{dupDone}}" hint-placeholder-val="{{false}}"><div role="status" style="width:520px;padding:16px 18px;display:flex;flex-direction:column;gap:10px;''' + DLG + '''">
<div style="display:flex;align-items:center;gap:10px"><span style="width:22px;height:22px;border-radius:50%;display:flex;align-items:center;justify-content:center;background:rgba(48,209,88,.18);color:#6ee08f;font-weight:700">✓</span><div style="font-size:14px;font-weight:600">Duplicated as “{{dupName}}”</div></div>
<div style="font-size:12.5px;line-height:18px;color:#c8c8ce">{{dupResult}}</div>
<div style="display:flex;gap:8px"><button class="pill" onClick="{{dupAgain}}" style="''' + BTN + '''">Back to the dialog</button><div style="flex:1"></div><span style="align-self:center;font-size:11.5px;color:#8e8e96">{{dupNext}}</span></div>
</div></sc-if>
</div>
</div></sc-if>
''')

# ---- export / import
EXPORT_SCENE = ('''<sc-if value="{{isExport}}" hint-placeholder-val="{{false}}"><div style="flex:1;min-height:0;display:flex;align-items:stretch;padding:14px">
<div role="dialog" aria-label="Export data sources" style="flex:1;min-width:0;display:flex;flex-direction:column;overflow:hidden;''' + DLG + '''">
<div style="display:flex;align-items:center;gap:10px;padding:16px 22px 10px"><span style="font-size:16px;font-weight:600">Export data sources</span><span style="font-size:12px;color:#8e8e96">{{exSub}}</span></div>
<div style="flex:1;min-height:0;display:flex;gap:16px;padding:0 22px">
<div style="width:330px;flex-shrink:0;display:flex;flex-direction:column;gap:8px;min-height:0">
<div style="display:flex;align-items:center"><span style="''' + SECT + '''">Data sources</span><div style="flex:1"></div><button class="pill" onClick="{{exAll}}" style="height:22px;padding:0 9px;border:0;border-radius:999px;background:rgba(118,118,128,.24);color:#c8c8ce;font-size:11px">{{exAllLabel}}</button></div>
<div style="''' + CARDBG + ''';padding:6px;flex:1;min-height:0;overflow:hidden;display:flex;flex-direction:column;gap:1px">
<sc-for list="{{exList}}" as="s" hint-placeholder-count="9">
<sc-if value="{{s.isHead}}" hint-placeholder-val="{{false}}"><div style="padding:7px 8px 3px;font-size:10.5px;font-weight:600;letter-spacing:.06em;text-transform:uppercase;color:#8e8e96">{{s.label}}</div></sc-if>
<sc-if value="{{s.isItem}}" hint-placeholder-val="{{true}}"><button class="hov" role="checkbox" aria-checked="{{s.on}}" onClick="{{s.go}}" style="display:flex;align-items:center;gap:9px;height:28px;padding:0 8px;border:0;border-radius:8px;background:transparent;color:#f2f2f5;text-align:left;font-size:12.5px"><span aria-hidden="true" style="width:15px;height:15px;flex-shrink:0;border-radius:4px;display:inline-flex;align-items:center;justify-content:center;font-size:10px;font-weight:700;color:#fff;background:{{s.box}};box-shadow:{{s.ring}}">{{s.mark}}</span><span style="width:16px;height:16px;border-radius:4px;flex-shrink:0;display:flex;align-items:center;justify-content:center;font-size:7.5px;font-weight:700;color:#fff;background:{{s.bbg}}">{{s.badge}}</span><span style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis">{{s.label}}</span><span style="font-size:11px;color:#6e6e76">{{s.meta}}</span></button></sc-if>
</sc-for></div>
</div>
<div style="width:380px;flex-shrink:0;display:flex;flex-direction:column;gap:8px;min-height:0">
<div style="''' + SECT + '''">What goes into the file</div>
<div style="''' + CARDBG + ''';padding:8px 10px;display:flex;flex-direction:column;gap:2px">
<sc-for list="{{exInc}}" as="r" hint-placeholder-count="5"><button class="hov" role="checkbox" aria-checked="{{r.on}}" onClick="{{r.go}}" style="display:flex;align-items:flex-start;gap:9px;padding:5px 4px;border:0;border-radius:8px;background:transparent;color:#f2f2f5;text-align:left;opacity:{{r.op}}"><span aria-hidden="true" style="width:15px;height:15px;margin-top:1px;flex-shrink:0;border-radius:4px;display:inline-flex;align-items:center;justify-content:center;font-size:10px;font-weight:700;color:#fff;background:{{r.box}};box-shadow:{{r.ring}}">{{r.mark}}</span><span style="flex:1;min-width:0"><span style="display:block;font-size:12.5px">{{r.title}}</span><span style="display:block;font-size:11.5px;line-height:15px;color:#8e8e96">{{r.text}}</span></span></button></sc-for>
</div>
<div style="''' + SECT + ''';margin-top:4px">Passwords</div>
<div style="padding:10px 12px;border-radius:14px;background:{{pwBg}};box-shadow:inset 0 0 0 1px {{pwRim}};display:flex;flex-direction:column;gap:7px">
<button class="hov" role="checkbox" aria-checked="{{pwOn}}" onClick="{{togglePw}}" style="display:flex;align-items:flex-start;gap:9px;padding:0;border:0;background:transparent;color:#f2f2f5;text-align:left;opacity:{{pwOp}}"><span aria-hidden="true" style="width:15px;height:15px;margin-top:1px;flex-shrink:0;border-radius:4px;display:inline-flex;align-items:center;justify-content:center;font-size:10px;font-weight:700;color:#fff;background:{{pwBox}};box-shadow:{{pwRing}}">{{pwMark}}</span><span style="flex:1;min-width:0"><span style="display:block;font-size:12.5px">Include saved passwords<span style="margin-left:8px;font-size:10.5px;font-weight:600;color:{{pwTagFg}}">{{pwTag}}</span></span><span style="display:block;font-size:11.5px;line-height:15px;color:#9a9aa2">{{pwText}}</span></span></button>
<sc-if value="{{pwOn}}" hint-placeholder-val="{{false}}"><div style="display:flex;gap:8px;padding-left:24px"><span style="''' + INPUT + ''';flex:1;display:flex;align-items:center;color:#c8c8ce">Passphrase  ••••••••••••</span><span style="''' + INPUT + ''';flex:1;display:flex;align-items:center;color:#c8c8ce">Repeat  ••••••••••••</span></div><div style="padding-left:24px;font-size:11.5px;line-height:15px;color:#ffc56b">Passwords are encrypted with this passphrase (Argon2id + AES-256-GCM). DataTrip never writes a password as plain text, and cannot recover the passphrase.</div></sc-if>
</div>
</div>
<div style="flex:1;min-width:0;display:flex;flex-direction:column;gap:8px;min-height:0">
<div style="display:flex;align-items:center"><span style="''' + SECT + '''">File preview</span><div style="flex:1"></div><span class="mono" style="font-size:11px;color:#8e8e96">{{exFile}}</span></div>
<div class="mono" style="flex:1;min-height:0;overflow:hidden;padding:10px 12px;border-radius:14px;background:rgba(0,0,0,.34);box-shadow:inset 0 0 0 1px rgba(255,255,255,.06);font-size:11.5px;line-height:17px;white-space:pre">
<sc-for list="{{exJson}}" as="l" hint-placeholder-count="26"><div style="color:{{l.c}};background:{{l.bg}};border-radius:4px;margin:0 -4px;padding:0 4px">{{l.t}}</div></sc-for></div>
</div>
</div>
<div style="display:flex;align-items:center;gap:10px;padding:12px 22px 16px"><span style="font-size:12px;color:#a6a6ae">{{exSummary}}</span><div style="flex:1"></div><span style="font-size:11.5px;color:#8e8e96">{{exWhere}}</span><button class="pill" style="''' + BTN + '''">Cancel</button><button style="''' + BTN_PRI + ''';height:32px;padding:0 18px;opacity:{{exGoOp}}">{{exGo}}</button></div>
</div></div></sc-if>
''')

IMPORT_SCENE = ('''<sc-if value="{{isImport}}" hint-placeholder-val="{{false}}"><div style="flex:1;min-height:0;display:flex;gap:14px;padding:14px">
<div role="dialog" aria-label="Import data sources" style="flex:1;min-width:0;display:flex;flex-direction:column;overflow:hidden;''' + DLG + '''">
<div style="display:flex;align-items:center;gap:10px;padding:16px 22px 10px"><span style="font-size:16px;font-weight:600">Import data sources</span>
<div role="tablist" style="display:flex;padding:2px;border-radius:999px;background:rgba(118,118,128,.22);margin-left:8px"><sc-for list="{{imTabs}}" as="o" hint-placeholder-count="2"><button role="tab" class="pill" onClick="{{o.pick}}" style="height:24px;padding:0 12px;border:0;border-radius:999px;font-size:11.5px;background:{{o.bg}};color:{{o.fg}};font-weight:{{o.w}}">{{o.label}}</button></sc-for></div></div>
<div style="margin:0 22px;display:flex;align-items:center;gap:10px;padding:9px 12px;border-radius:14px;background:rgba(255,255,255,.04);box-shadow:inset 0 0 0 1px rgba(255,255,255,.05)"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#8fb4ff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="{{imFileD}}"/></svg><div style="flex:1;min-width:0"><div class="mono" style="font-size:12px">{{imFile}}</div><div style="font-size:11.5px;color:#8e8e96">{{imFileSub}}</div></div><button class="pill" style="''' + BTN + '''">{{imChoose}}</button></div>
<sc-if value="{{imPass}}" hint-placeholder-val="{{false}}"><div style="margin:8px 22px 0;display:flex;align-items:center;gap:10px"><span style="font-size:12px;color:#c8c8ce">This file has encrypted passwords. Passphrase</span><span style="''' + INPUT + ''';width:200px;display:flex;align-items:center;color:#c8c8ce">••••••••••••</span><span style="font-size:11.5px;color:#6ee08f">✓ Accepted — {{imPassN}} passwords will be saved</span></div></sc-if>
<div style="flex:1;min-height:0;margin:12px 22px 0;display:flex;flex-direction:column;gap:6px">
<div style="display:flex;align-items:center;gap:10px;padding:0 14px;font-size:10.5px;font-weight:600;letter-spacing:.06em;text-transform:uppercase;color:#8e8e96"><span style="width:15px"></span><span style="width:16px"></span><span style="width:160px">Data source</span><span style="width:172px">Host</span><span style="width:196px">Status</span><span style="width:190px">If it exists</span><span style="width:120px">Password</span></div>
<div style="flex:1;min-height:0;overflow:hidden;display:flex;flex-direction:column;gap:2px;padding:6px;border-radius:14px;background:rgba(255,255,255,.03);box-shadow:inset 0 0 0 1px rgba(255,255,255,.05)">
<sc-for list="{{imRows}}" as="r" hint-placeholder-count="5"><div style="display:flex;align-items:center;gap:10px;height:34px;padding:0 8px;border-radius:9px;font-size:12.5px;opacity:{{r.op}}"><span aria-hidden="true" style="width:15px;height:15px;flex-shrink:0;border-radius:4px;display:inline-flex;align-items:center;justify-content:center;font-size:10px;font-weight:700;color:#fff;background:{{r.box}};box-shadow:{{r.ring}}">{{r.mark}}</span><span style="width:16px;height:16px;border-radius:4px;flex-shrink:0;display:flex;align-items:center;justify-content:center;font-size:7.5px;font-weight:700;color:#fff;background:{{r.bbg}}">{{r.badge}}</span><span style="width:160px;flex-shrink:0;min-width:0;overflow:hidden;white-space:nowrap;display:flex;align-items:center;gap:6px">{{r.label}}<sc-if value="{{r.prod}}" hint-placeholder-val="{{false}}"><span style="height:14px;padding:0 5px;border-radius:5px;display:inline-flex;align-items:center;font-size:9px;font-weight:700;color:#ff7088;background:rgba(255,26,60,.16)">PROD</span></sc-if></span><span class="mono" style="width:172px;flex-shrink:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:11px;color:#8e8e96">{{r.host}}</span><span style="width:196px;flex-shrink:0;min-width:0"><span style="display:inline-flex;align-items:center;height:20px;padding:0 8px;border-radius:999px;font-size:11px;font-weight:600;color:{{r.sFg}};background:{{r.sBg}};max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">{{r.status}}</span></span>
<span style="width:190px;flex-shrink:0;display:flex;padding:2px;border-radius:999px;background:rgba(118,118,128,.18);opacity:{{r.aop}}"><sc-for list="{{r.act}}" as="o" hint-placeholder-count="3"><button class="pill" onClick="{{o.pick}}" style="flex:1;height:22px;padding:0;border:0;border-radius:999px;font-size:11px;background:{{o.bg}};color:{{o.fg}};font-weight:{{o.w}}">{{o.label}}</button></sc-for></span><span style="width:120px;flex-shrink:0;font-size:11.5px;color:{{r.pwC}};white-space:nowrap;overflow:hidden;text-overflow:ellipsis">{{r.pw}}</span></div></sc-for>
</div></div>
<div style="display:flex;align-items:center;gap:12px;padding:12px 22px 16px"><span style="font-size:12px;color:#c8c8ce">Folders</span><div role="radiogroup" aria-label="Folders" style="display:flex;padding:2px;border-radius:999px;background:rgba(118,118,128,.22)"><sc-for list="{{imFolders}}" as="o" hint-placeholder-count="2"><button role="radio" class="pill" onClick="{{o.pick}}" style="height:24px;padding:0 10px;border:0;border-radius:999px;font-size:11.5px;white-space:nowrap;background:{{o.bg}};color:{{o.fg}};font-weight:{{o.w}}">{{o.label}}</button></sc-for></div><span style="font-size:11.5px;color:#8e8e96">{{imSummary}}</span><div style="flex:1"></div><button class="pill" style="''' + BTN + '''">Cancel</button><button style="''' + BTN_PRI + ''';height:32px;padding:0 18px;white-space:nowrap">{{imGo}}</button></div>
</div>
''' + NOTES('notesImport', 'Import rules', 316) + '''</div></sc-if>
''')

Q_SCENE = '''<sc-if value="{{isQ}}" hint-placeholder-val="{{false}}"><div style="flex:1;min-height:0;display:flex;gap:14px;padding:14px">
<sc-for list="{{qCols}}" as="c" hint-placeholder-count="2"><div style="flex:1;min-width:0;display:flex;flex-direction:column;gap:8px">
<sc-for list="{{c.items}}" as="q" hint-placeholder-count="5"><div style="display:flex;gap:10px;padding:8px 14px;border-radius:14px;background:rgba(255,255,255,.04);box-shadow:inset 0 0 0 1px rgba(255,255,255,.05)"><span style="width:22px;height:22px;flex-shrink:0;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:11.5px;font-weight:700;color:#fff;background:#FF1A3C">{{q.n}}</span><div style="min-width:0"><div style="font-size:12.5px;font-weight:600;line-height:17px">{{q.q}}</div><div style="font-size:12px;line-height:17px;color:#a6a6ae;margin-top:3px">{{q.opts}}</div><div style="font-size:12px;line-height:17px;color:#6ee08f;margin-top:3px"><b style="font-weight:600">Recommended:</b> {{q.rec}}</div></div></div></sc-for>
</div></sc-for>
</div></sc-if>
'''

MAIN = (OPEN('AF · Explorer tree', 9) + TREE_SCENE + KINDS_SCENE + STICKY_SCENE + CLICK_SCENE + MENU_SCENE + DUP_SCENE + EXPORT_SCENE + IMPORT_SCENE + Q_SCENE + CLOSE)

# ---------------------------------------------------------------------------------------------- script
JS_TREE = r'''
  initial() {
    return { scene: 'tree', scroll: 'A', menuKind: 'source', auth: 'pw', pwMode: 'ask', dupName: 'Payment Production copy', dupStage: 'form', openEdit: true,
      exSel: [true, true, true, false, true, false], exInc: { folders: true, scope: true, prod: true, tun: true }, exPw: false, where: 'desktop', policy: false,
      imTab: 'dt', imEnc: false, imAct: { 1: 'skip', 2: 'both' }, imFolders: 'keep', tick: 0 };
  }
  ic(n) { if (!this._ic) this._ic = __IC__; return this._ic[n] || ''; }
  chips(list, cur, pick) {
    return list.map(o => ({ label: o[1], pick: () => pick(o[0]), bg: cur === o[0] ? 'rgba(255,255,255,.18)' : 'rgba(118,118,128,.16)', fg: cur === o[0] ? '#fff' : '#a6a6ae', w: cur === o[0] ? 600 : 500 }));
  }
  bump() { this.setState({ tick: (this.state.tick || 0) + 1 }); }

  // ------------------------------------------------------------------ tree model (what the explorer's RowSpec tree holds)
  payCols() { return [['id', 'bigint', 'pk'], ['checkout_id', 'bigint', 'fk'], ['customer_id', 'bigint', 'fk,null'], ['amount', 'numeric(12,2)', ''], ['currency', 'char(3)', ''], ['captured_at', 'timestamptz', 'null']]; }
  tbl(mode, o) {
    const kids = [];
    if (o.cols) {
      const cn = o.cols.map(c => ({ k: 'col', label: c[0], type: c[1], pk: /pk/.test(c[2]), fk: /fk/.test(c[2]), nul: /null/.test(c[2]) }));
      if (mode === 'before') {
        kids.push({ k: 'group', g: 'cols', label: 'Columns', n: cn.length, open: true, kids: cn });
        kids.push({ k: 'group', g: 'keys', label: 'Keys', n: 1, kids: [{ k: 'idx', label: 'payments_pkey', meta: 'id' }] });
      } else cn.forEach(c => kids.push(c));
      if (o.fks) kids.push({ k: 'group', g: 'fks', label: 'Foreign keys', n: 2, kids: [{ k: 'fk', label: 'payments_checkout_id_fkey', meta: '→ checkouts(id)' }, { k: 'fk', label: 'payments_customer_id_fkey', meta: '→ customers(id)' }] });
      kids.push({ k: 'group', g: 'idx', label: 'Indexes', n: 4, open: !!o.idxOpen, kids: [{ k: 'idx', label: 'payments_pkey', meta: 'id', x: 'PK' }, { k: 'idx', label: 'payments_checkout_id_idx', meta: 'checkout_id' }, { k: 'idx', label: 'payments_customer_id_idx', meta: 'customer_id' }, { k: 'idx', label: 'payments_captured_at_idx', meta: 'captured_at' }] });
    }
    return { k: 'table', label: o.name, rows: o.rows, open: !!o.cols, exp: true, kids };
  }
  model(mode, full) {
    const t = (name, rows, o) => this.tbl(mode, Object.assign({ name, rows }, o || {}));
    const pay = t('payments', '~83M', { cols: this.payCols(), fks: full, idxOpen: full });
    const tables = full ? [t('checkouts', '~64M'), t('customers', '~9.8M'), t('disputes', '~118k'), t('merchants', '~18k'), t('payment_events', '~310M'), pay, t('refunds', '~2.1M')] : [pay, t('refunds', '~2.1M')];
    const schemaKids = [{ k: 'group', g: 'tables', label: 'Tables', n: 7, open: true, kids: tables }, { k: 'group', g: 'views', label: 'Views', n: 2, exp: true, kids: [] }, { k: 'group', g: 'routines', label: 'Routines', n: 4, exp: true, kids: [] }];
    const pg = { k: 'source', label: 'Payment Production', eng: 'PG', ver: 'PostgreSQL 18.1', prod: true, st: 'ok', open: true, kids: [
      { k: 'db', label: 'payments', cur: true, open: true, kids: [{ k: 'schema', label: 'public', open: true, kids: schemaKids }].concat(full ? [{ k: 'schema', label: 'billing', exp: true, kids: [] }] : []) }
    ].concat(full ? [{ k: 'db', label: 'analytics', exp: true, kids: [] }] : []) };
    const myTables = full ? [{ k: 'table', label: 'orders', rows: '~410k', exp: true, kids: [] }, { k: 'table', label: 'order_items', rows: '~1.2M', exp: true, kids: [] }, { k: 'table', label: 'products', rows: '~8.4k', exp: true, kids: [] }, { k: 'table', label: 'customers', rows: '~91k', exp: true, kids: [] }] : [];
    const my = { k: 'source', label: 'Beta Payments', eng: 'MY', ver: 'MySQL 8.4', st: 'ok', open: true, kids: [{ k: 'db', label: 'beta_shop', open: true, kids: [{ k: 'group', g: 'tables', label: 'Tables', n: 12, open: full, exp: true, kids: myTables }] }] };
    const topics = [{ k: 'topic', label: 'payments.captured', meta: '12 partitions' }].concat(full ? [{ k: 'topic', label: 'payments.refunded', meta: '6 partitions' }, { k: 'topic', label: 'payments.disputed', meta: '3 partitions' }] : []);
    const kf = { k: 'source', label: 'Events', eng: 'KF', ver: 'Kafka 3.7', st: 'ok', open: true, kids: [{ k: 'group', g: 'topics', label: 'Topics', n: 24, open: true, kids: topics }].concat(full ? [{ k: 'group', g: 'cgroups', label: 'Consumer groups', n: 6, exp: true, kids: [] }] : []) };
    const roots = [{ k: 'folder', label: 'Production', n: 2, open: true, kids: [pg, my] }, { k: 'folder', label: 'Streaming', n: 1, open: true, kids: [kf] }];
    if (full) roots.push({ k: 'folder', label: 'Staging', n: 2, open: true, kids: [{ k: 'source', label: 'Payment Stage', eng: 'PG', ver: 'PostgreSQL 18.1', st: 'idle', exp: true, kids: [] }, { k: 'source', label: 'Reporting', eng: 'MS', ver: 'SQL Server 2022', st: 'idle', exp: true, kids: [] }] });
    return roots;
  }
  srcModel(extra) {
    const s = (label, eng, ver, o) => Object.assign({ k: 'source', label, eng, ver, st: 'ok', exp: true, kids: [] }, o || {});
    const prodKids = [s('Payment Production', 'PG', 'PostgreSQL 18.1', { prod: true })];
    if (extra && extra.copy) prodKids.push(s('Payment Production copy', 'PG', 'PostgreSQL 18.1', { prod: true, fresh: true, st: 'idle' }));
    prodKids.push(s('Beta Payments', 'MY', 'MySQL 8.4'));
    return [{ k: 'folder', label: 'Production', n: prodKids.length, open: true, kids: prodKids },
      { k: 'folder', label: 'Staging', n: 2, open: true, kids: [s('Payment Stage', 'PG', 'PostgreSQL 18.1', { st: 'idle' }), s('Reporting', 'MS', 'SQL Server 2022', { st: 'idle' })] },
      { k: 'folder', label: 'Streaming', n: 1, open: true, kids: [s('Events', 'KF', 'Kafka 3.7')] },
      { k: 'folder', label: 'Local', n: 1, open: true, kids: [s('local.sqlite', 'SQ', 'SQLite 3.46', { st: 'idle' })] }];
  }
  flat(nodes, depth, pkey, out, anc) {
    nodes.forEach(n => {
      const key = pkey + '/' + n.label;
      out.push({ n, depth, key, anc });
      if (n.open && n.kids && n.kids.length) this.flat(n.kids, depth + 1, key, out, anc.concat([n]));
    });
    return out;
  }
  find(flat, label) { return flat.findIndex(f => f.n.label === label); }
  activeRun(flat, selKey) {
    const si = flat.findIndex(f => f.key === selKey);
    if (si < 0) return null;
    const d = flat[si].depth;
    if (d === 0) return null;
    let a = si; while (a > 0 && flat[a].depth >= d) a--;
    let b = si; while (b + 1 < flat.length && flat[b + 1].depth > d - 1) b++;
    return { lvl: d - 1, a, b };
  }

  // ------------------------------------------------------------------ one row (before = today's CSS, after = proposal)
  blank() {
    return { h: 22, rad: 7, ind: 0, guides: [], chev: false, rot: 0, cz: 9, cf: 'none', cs: '#6e6e76', cd: 'M9.5 6l6 6-6 6', isBadge: false, badge: '', bbg: '', bdot: '', isIcon: false, d: '', ic: '#8e8e96', isz: 14, isw: 1.8, iop: 1,
      label: '', lst: 'normal', lc: '#e8e8ec', lw: 400, lsz: 12.5, lcase: 'none', lsp: 'normal', hasTag: false, tag: '', tagC: '', tagBg: '', meta: '', mc: '#6e6e76', msz: 11, mf: 'inherit', hasCnt: false, cnt: '',
      bg: 'transparent', ring: 'none', tip: '', pick: () => {}, dbl: () => {}, tw: () => {}, twCur: 'default' };
  }
  gIcon(g) { return { tables: 'table', views: 'view', routines: 'func', cols: 'column', keys: 'key', fks: 'fk', idx: 'index', topics: 'topic', cgroups: 'group' }[g] || 'folder'; }
  gTint(g) { return { tables: '#8fb4ff', views: '#6ee0d0', routines: '#ffb36b', cols: '#a6a6ae', keys: '#ffc56b', fks: '#8fb4ff', idx: '#c8c8ce', topics: '#8fd9a8', cgroups: '#d9a6ff' }[g] || '#a6a6ae'; }
  badgeBg(e) { return { PG: '#8e44c4', MY: '#c4701f', KF: '#3a3a44', MS: '#2a6fdb', SQ: '#2a9d4a', RD: '#d82c20' }[e] || '#3a3a44'; }
  rowObj(f, o) {
    const n = f.n, k = n.k, after = o.mode === 'after', r = this.blank();
    const sel = o.selKey === f.key || (o.multi && o.multi.indexOf(f.key) >= 0);
    r.ind = f.depth * 12;
    r.chev = !!(n.exp || (n.kids && n.kids.length)); r.rot = n.open ? 90 : 0;
    r.label = n.label;
    if (o.h) r.h = o.h;
    if (sel) { r.bg = 'rgba(255,255,255,.12)'; r.ring = 'inset 0 1px 0 rgba(255,255,255,.08)'; r.lw = 600; }
    if (n.fresh) { r.bg = 'rgba(255,26,60,.14)'; r.ring = 'inset 0 0 0 1px rgba(255,26,60,.45)'; }
    const icon = (name, col, sz) => { r.isIcon = true; r.d = this.ic(name); r.ic = col; r.isz = sz || 14; };
    if (o.hover) r.bg = 'rgba(255,255,255,.06)';
    if (k === 'note') {
      r.chev = false; r.lst = 'italic'; r.lsz = 11.5; r.lc = n.err ? '#ff8f87' : '#6e6e76'; r.ind = f.depth * 12 + 16;
      if (after && !o.noGuides) for (let i = 0; i < f.depth; i++) r.guides.push({ x: 14 + i * 12, c: 'rgba(255,255,255,.1)' });
      return r;
    }
    if (!after) {
      // today: .node-row in .sidebar.compact — grey icons, filled caret, no guides, meta = counts / types
      r.cd = 'M8 4.8l10.8 7.2L8 19.2z'; r.cf = '#6e6e76'; r.cs = 'none'; r.cz = 8;
      const gray = '#8e8e96';
      if (k === 'folder') { icon('folder', gray, 13); r.meta = String(n.n); }
      else if (k === 'source') { r.isBadge = true; r.badge = n.eng; r.bbg = this.badgeBg(n.eng); r.bdot = n.st === 'ok' ? '#30d158' : '#55555d'; if (n.prod) { r.hasTag = true; r.tag = 'PROD'; r.tagC = '#ff7088'; r.tagBg = 'rgba(255,26,60,.16)'; } }
      else if (k === 'db') { icon('database', '#9a9aa2', 13); if (n.cur) { r.lc = '#f2f2f5'; if (!sel) r.lw = 500; } }
      else if (k === 'schema') icon('schema', '#9a9aa2', 13);
      else if (k === 'group') { icon(this.gIcon(n.g), '#9a9aa2', 13); r.lc = '#a6a6ae'; r.meta = String(n.n); }
      else if (k === 'table') icon('table', gray, 13);
      else if (k === 'col') { icon(n.pk ? 'key' : 'column', n.pk ? '#ffc56b' : gray, 13); r.lc = '#a6a6ae'; r.meta = n.type + (n.nul ? '?' : ''); r.msz = 10.5; r.mf = 'JetBrains Mono,ui-monospace,monospace'; }
      else if (k === 'idx' || k === 'fk') { icon(k === 'fk' ? 'fk' : 'index', gray, 13); r.lc = '#a6a6ae'; r.meta = n.meta; r.msz = 10.5; r.mf = 'JetBrains Mono,ui-monospace,monospace'; if (n.x) { r.hasTag = true; r.tag = 'PK'; r.tagC = '#9a9aa2'; r.tagBg = 'rgba(118,118,128,.24)'; } }
      else if (k === 'topic') { icon('topic', gray, 13); r.lc = '#a6a6ae'; r.meta = n.meta; }
      if (sel) r.lc = '#fff';
      return r;
    }
    // proposal: guides, one shape + tint per kind, count pills, muted estimates
    const bright = 'rgba(255,255,255,.3)', dim = 'rgba(255,255,255,.1)';
    if (!o.noGuides) for (let i = 0; i < f.depth; i++) r.guides.push({ x: 14 + i * 12, c: o.act && o.act.lvl === i && o.i > o.act.a && o.i <= o.act.b ? bright : dim });
    r.cd = 'M9.5 6l6 6-6 6'; r.cs = '#8e8e96'; r.cz = 9; r.twCur = r.chev ? 'pointer' : 'default';
    r.iop = sel ? 1 : 0.85;
    if (k === 'folder') {
      r.lc = '#8e8e96'; r.lw = 600; r.lsz = 10.5; r.lcase = 'uppercase'; r.lsp = '.07em'; r.hasCnt = true; r.cnt = String(n.n);
      if (f.depth === 0 && o.i > 0) r.ring = (sel ? r.ring + ',' : '') + 'inset 0 1px 0 rgba(255,255,255,.07)';
    } else if (k === 'source') {
      r.isBadge = true; r.badge = n.eng; r.bbg = this.badgeBg(n.eng); r.bdot = n.st === 'ok' ? '#30d158' : '#6e6e76'; r.lc = '#f2f2f5'; r.lw = 600;
      r.meta = n.ver; r.msz = 10.5;
      if (n.prod) { r.hasTag = true; r.tag = 'PROD'; r.tagC = '#ff7088'; r.tagBg = 'rgba(255,26,60,.16)'; }
      if (n.fresh) { r.hasTag = true; r.tag = 'NEW'; r.tagC = '#ff9aab'; r.tagBg = 'rgba(255,26,60,.22)'; }
    } else if (k === 'db') {
      icon('database', '#b9a2ff'); r.lc = n.cur ? '#f2f2f5' : '#d8d8de'; if (n.cur) { r.meta = '● console'; r.mc = '#ff7088'; r.msz = 10.5; }
    } else if (k === 'schema') { icon('schema', '#7fd1c9'); r.lc = '#d8d8de'; }
    else if (k === 'group') { icon(this.gIcon(n.g), this.gTint(n.g), 13); r.lc = '#a6a6ae'; r.lw = 600; r.lsz = 11.5; r.hasCnt = true; r.cnt = String(n.n); }
    else if (k === 'table') { icon('table', '#8fb4ff'); r.meta = n.rows || ''; }
    else if (k === 'col') {
      icon(n.pk ? 'key' : n.fk ? 'fk' : 'column', n.pk ? '#ffc56b' : n.fk ? '#8fb4ff' : '#6e6e76', n.pk || n.fk ? 14 : 11);
      r.lc = n.pk ? '#f2f2f5' : n.fk ? '#d3e0ff' : '#c8c8ce'; r.lsz = 12; r.meta = n.type + (n.nul ? ' ?' : ''); r.msz = 10.5; r.mf = 'JetBrains Mono,ui-monospace,monospace';
      r.tip = n.label + ' ' + n.type + (n.nul ? ' · nullable' : ' · NOT NULL') + (n.pk ? ' · primary key' : '') + (n.fk ? ' · foreign key → ' + (n.label === 'checkout_id' ? 'checkouts.id' : 'customers.id') : '');
    } else if (k === 'idx' || k === 'fk') {
      icon(k === 'fk' ? 'fk' : 'index', k === 'fk' ? '#8fb4ff' : '#c8c8ce', 13); r.lc = '#c8c8ce'; r.lsz = 12; r.meta = n.meta; r.msz = 10.5; r.mf = 'JetBrains Mono,ui-monospace,monospace';
      if (n.x) { r.hasTag = true; r.tag = n.x; r.tagC = '#ffc56b'; r.tagBg = 'rgba(255,197,107,.16)'; }
    } else if (k === 'topic') { icon('topic', '#8fd9a8'); r.meta = n.meta; }
    if (sel) r.lc = '#fff';
    return r;
  }
  rows(mode, flat, selKey, o) {
    o = o || {};
    const act = mode === 'after' ? this.activeRun(flat, selKey) : null;
    return flat.map((f, i) => this.rowObj(f, Object.assign({ mode, selKey, act, i }, o)));
  }
  pane(kind, sub, btns, extra) {
    const today = kind === 'today';
    return Object.assign({ tag: today ? 'Today' : 'Proposed', tagFg: today ? '#c8c8ce' : '#ff9aab', tagBg: today ? 'rgba(255,255,255,.1)' : 'rgba(255,26,60,.2)', sub, btns, rows: [], hasSticky: false, sticky: [], hint: '' }, extra || {});
  }
  btnsOf(after) {
    const none = () => {};
    const plus = { tip: 'New data source', d: this.ic('plus'), c: '#f2f2f5', bg: 'rgba(118,118,128,.24)', go: none };
    if (!after) return [plus];
    return [{ tip: 'Collapse all', d: this.ic('collapse'), c: '#c8c8ce', bg: 'transparent', go: none }, { tip: 'Reveal active console in the tree', d: this.ic('locate'), c: '#c8c8ce', bg: 'transparent', go: none }, plus];
  }
  blankPane() { return this.pane('after', '', [], { tag: '', tagFg: '#fff', tagBg: 'transparent' }); }

  // ------------------------------------------------------------------ sticky ancestors
  stickyOf(flat, topIdx, selKey) {
    const f = flat[topIdx];
    const chain = []; let want = f.depth - 1;
    for (let i = topIdx - 1; i >= 0 && want >= 0; i--) if (flat[i].depth === want) { chain.unshift(flat[i]); want--; }
    const real = chain.filter(c => c.n.k !== 'folder');
    const mk = (c) => { const r = this.rowObj(c, { mode: 'after', selKey, noGuides: true, i: 0 }); r.tip = 'Scroll to ' + c.n.label; return r; };
    if (real.length <= 3) return real.map(mk);
    const mid = real.slice(1, real.length - 1);
    const path = this.blank();
    path.h = 20; path.rad = 0; path.ind = (real[1].depth) * 12 + 14; path.label = mid.map(m => m.n.label).join('  ›  '); path.lc = '#8e8e96'; path.lsz = 11.5; path.tip = mid.map(m => m.n.label).join(' › ');
    return [mk(real[0]), path, mk(real[real.length - 1])];
  }

  // ------------------------------------------------------------------ renderVals
  renderVals() {
    const st = this.state, sc = st.scene, self = this, none = () => {};
    const scenes = this.sceneBar([['tree', 'Tree'], ['kinds', 'Kinds & markers'], ['sticky', 'Deep trees'], ['click', 'Click behaviour'], ['menu', 'Source menu'], ['dup', 'Duplicate'], ['export', 'Export'], ['import', 'Import'], ['q', 'Open questions']], () => ({}));
    const caps = {
      tree: 'Today the tree is one flat grey: every icon looks alike, nothing marks how deep a row is, and the eye has to count 12 px steps. Proposal: faint indent guides, one icon shape and tint per kind, group headers with count pills, muted types and row estimates, and one level less (columns sit directly under the table). Rows stay 22 px, so virtualization, density and drag-and-drop are untouched. Questions 1 and 2.',
      kinds: 'Shape first, colour second: every kind has its own glyph and a restrained tint. On columns a key is the primary key, an arrow is a foreign key (target in the tooltip) and a trailing ? is nullable. Row estimates reuse the catalog stats the editor hover already loads; they are hidden for views and while loading. Question 3.',
      sticky: 'Deep trees lose their context: scrolled down to a column you cannot tell the table, the database, or whether this is PROD. The pinned header keeps at most three rows (data source, the path as one muted line, nearest parent). Click a pinned row to scroll back to it; its chevron collapses it. The two new header buttons are Collapse all and Reveal (selects the table or column of the active console). Questions 4 and 5.',
      click: 'Try it. Today a click expands, the second click of a double-click is ignored and the dblclick handler collapses the row before opening data, so the table opens and shuts within about 150 ms (explorer.ts tableSpec: onClick toggles, onDbl deletes the expanded key; Enter toggles too). Proposed: click selects, chevron or → expands, double-click or ↵ opens data and never touches expansion. Questions 6 to 8.',
      menu: 'Right-click a data source: Duplicate… sits right under Edit…, and Export… gets a group of its own. The same Export action is on a folder (all sources in it) and on a multi-selection. Import is in the File menu, on the bottom toolbar button next to “Import from DataGrip” and in ⌘K. Pick a menu with Preview.',
      dup: 'Duplicate copies settings, never secrets unless you ask. The default is “Ask me for the password”: nothing is read from the keychain, and the first connect asks. Copying the password is an explicit second choice. A copy of a PROD source stays PROD. Vault and SSH references are reused, not duplicated. Questions 9 and 10.',
      export: 'Export writes one readable JSON file. Passwords are left out unless you opt in; if you do, they are encrypted with a passphrase, never written as plain text. On the hosted web build the browser downloads the file and password export needs an admin policy. Questions 11 and 12.',
      import: 'Import reads that file (or DataGrip’s) and sorts every data source before anything is written: new, identical, or same name with different settings. Nothing connects and nothing runs during import. Question 13.',
      q: 'Open questions for the owner. Every question has a recommended answer; reply with the numbers you want changed.'
    };
    const where = st.where;
    const out = { scenes, caption: caps[sc], hasPv: false, pvLabel1: '', pv1: [], pvLabel2: '', pv2: [], pvAction: '', pvDo: none,
      isTree: sc === 'tree', isKinds: sc === 'kinds', isSticky: sc === 'sticky', isClick: sc === 'click', isMenu: sc === 'menu', isDup: sc === 'dup', isExport: sc === 'export', isImport: sc === 'import', isQ: sc === 'q',
      paneA: this.blankPane(), paneB: this.blankPane(), paneC: this.blankPane(), paneD: this.blankPane(), paneE: this.blankPane(), paneM: this.blankPane(), paneN: this.blankPane(),
      notesTree: [], notesSticky: [], notesMenu: [], notesImport: [], legendA: [], legendB: [],
      keys: [], lanes: [], modeOpts: [], opens: 0, clearLog: none, logEmpty: true, log: [],
      menuX: 0, menuY: 0, menuW: 280, menu: [], menuToday: [],
      dupDialog: false, dupDone: false, dupFrom: '', dupName: '', setDupName: none, dupFolder: '', dupCopied: [], dupCreds: [], dupInfo: '', dupInfoBg: '', dupInfoFg: '', dupInfoIc: '', openEdit: this.chk(true), toggleOpenEdit: none, dupCancel: none, dupGo: none, dupResult: '', dupAgain: none, dupNext: '',
      exSub: '', exAll: none, exAllLabel: '', exList: [], exInc: [], pwBg: '', pwRim: '', pwOn: false, togglePw: none, pwOp: 1, pwBox: '', pwRing: '', pwMark: '', pwTag: '', pwTagFg: '', pwText: '', exFile: '', exJson: [], exSummary: '', exWhere: '', exGo: '', exGoOp: 1,
      imTabs: [], imFileD: '', imFile: '', imFileSub: '', imChoose: '', imPass: false, imPassN: 0, imRows: [], imFolders: [], imSummary: '', imGo: '', qCols: [] };
    const whereChips = () => this.chips([['desktop', 'Desktop'], ['web', 'Hosted web']], where, v => this.setState({ where: v }));
    if (sc === 'tree') this.renderTree(out);
    if (sc === 'kinds') this.renderKinds(out);
    if (sc === 'sticky') this.renderSticky(out);
    if (sc === 'click') this.renderClick(out);
    if (sc === 'menu') this.renderMenu(out, whereChips);
    if (sc === 'dup') this.renderDup(out, whereChips);
    if (sc === 'export') this.renderExport(out, whereChips);
    if (sc === 'import') this.renderImport(out, whereChips);
    if (sc === 'q') this.renderQ(out);
    return out;
  }

  // ------------------------------------------------------------------ scene 1
  renderTree(out) {
    const fb = this.flat(this.model('before', false), 0, '', [], []), fa = this.flat(this.model('after', false), 0, '', [], []);
    const sel = '/Production/Payment Production/payments/public/Tables/payments';
    const selB = sel;
    out.paneA = this.pane('today', fb.length + ' rows · compact 22 px', this.btnsOf(false), { rows: this.rows('before', fb, selB) });
    out.paneB = this.pane('after', fa.length + ' rows · compact 22 px', this.btnsOf(true), { rows: this.rows('after', fa, sel) });
    const c = '#FF1A3C';
    out.notesTree = [
      { n: 1, bg: c, title: 'Indent guides', text: 'One hairline per ancestor level (a repeating gradient on the existing .indent span, no extra DOM). The guide of the selected row’s parent brightens, so you can see where its siblings end.' },
      { n: 2, bg: c, title: 'One shape and tint per kind', text: 'Database, schema, table, view, routine, topic and column no longer share the same grey. Columns show PK (key), FK (arrow) and nullable (?) at a glance.' },
      { n: 3, bg: c, title: 'Group headers with counts', text: 'Tables, Views, Routines, Indexes: bolder label and a count pill instead of loose grey digits. User folders become small caps with a hairline above, so data sources are clearly separated.' },
      { n: 4, bg: c, title: 'Names win, facts are muted', text: 'Types stay mono and quiet, row estimates (~83M) sit at the right edge in tabular figures, versions go grey behind the data source. Names truncate last, as today.' },
      { n: 5, bg: c, title: 'One level less', text: 'The Columns and Keys folders go: columns are the table’s children and the key icon marks the PK. Foreign keys and Indexes stay as collapsed groups. That is two rows less per open table (23 rows here instead of 25).' },
      { n: 6, bg: c, title: 'Collapse all, Reveal', text: 'Two small buttons beside Filter (⌄⌃ and ◎). Deep trees get a pinned header too; see “Deep trees”.' }
    ];
  }

  // ------------------------------------------------------------------ scene 2
  renderKinds(out) {
    const mk = (n, depth, extra) => { const f = { n, depth, key: 'k' + n.label }; return this.rowObj(f, Object.assign({ mode: 'after', noGuides: true, i: 0 }, extra || {})); };
    const src = mk({ k: 'source', label: 'Payment Production', eng: 'PG', ver: 'PostgreSQL 18.1', prod: true, st: 'ok', open: true, kids: [1] }, 0);
    const src2 = mk({ k: 'source', label: 'Events', eng: 'KF', ver: 'Kafka 3.7', st: 'idle', exp: true, kids: [] }, 0);
    const it = (row, desc) => ({ row, desc });
    out.legendA = [
      { head: 'Containers', items: [
        it(mk({ k: 'folder', label: 'Production', n: 2, open: true, kids: [1] }, 0), 'User folder: small caps, hairline above, count of data sources.'),
        it(src, 'Engine badge with a status dot (green connected, amber connecting, red failed, grey idle). PROD tag stays.'),
        it(mk({ k: 'db', label: 'payments', cur: true, open: true, kids: [1] }, 1), 'Database, violet cylinder. The console’s database is brighter and says ● console.'),
        it(mk({ k: 'schema', label: 'public', open: true, kids: [1] }, 2), 'Schema, teal layers. Skipped when a source has a single schema, as today.') ] },
      { head: 'Group headers', items: [
        it(mk({ k: 'group', g: 'tables', label: 'Tables', n: 7, open: true, kids: [1] }, 3), 'Count pill, not a loose digit.'),
        it(mk({ k: 'group', g: 'views', label: 'Views', n: 2, exp: true, kids: [] }, 3), 'Eye, teal. Materialized views add a plus inside the eye.'),
        it(mk({ k: 'group', g: 'routines', label: 'Routines', n: 4, exp: true, kids: [] }, 3), 'Function mark, orange. Procedures use the boxed play mark.'),
        it(mk({ k: 'group', g: 'idx', label: 'Indexes', n: 4, exp: true, kids: [] }, 4), 'Grey; Foreign keys use the arrow in blue.') ] },
      { head: 'Density (Settings › Appearance)', items: [
        it(mk({ k: 'table', label: 'payments', rows: '~83M', exp: true, kids: [] }, 0), 'Compact, 22 px: the default, and what this board draws.'),
        it(mk({ k: 'table', label: 'payments', rows: '~83M', exp: true, kids: [] }, 0, { h: 32 }), 'Comfortable, 32 px: same marks and guides, more air. Guides and pills scale with the row.') ] }
    ];
    out.legendB = [
      { head: 'Objects', items: [
        it(mk({ k: 'table', label: 'payments', rows: '~83M', exp: true, kids: [] }, 0), 'Table, blue grid; the estimate is right-aligned and muted.'),
        it(mk({ k: 'col', label: 'id', type: 'bigint', pk: true }, 0), 'Primary key: amber key, bright name.'),
        it(mk({ k: 'col', label: 'checkout_id', type: 'bigint', fk: true }, 0), 'Foreign key: blue arrow; target in the tooltip.'),
        it(mk({ k: 'col', label: 'customer_id', type: 'bigint', fk: true, nul: true }, 0), 'Nullable: a dim ? after the type.'),
        it(mk({ k: 'col', label: 'amount', type: 'numeric(12,2)' }, 0), 'Plain column: small grey diamond.'),
        it(mk({ k: 'idx', label: 'payments_pkey', meta: 'id', x: 'PK' }, 0), 'Index with its columns; PK / unique tag.'),
        it(mk({ k: 'topic', label: 'payments.captured', meta: '12 partitions' }, 0), 'Kafka topic: waves, green.') ] },
      { head: 'Row states', items: [
        it(mk({ k: 'table', label: 'refunds', rows: '~2.1M', exp: true, kids: [] }, 0), 'Rest.'),
        it(mk({ k: 'table', label: 'refunds', rows: '~2.1M', exp: true, kids: [] }, 0, { hover: true }), 'Hover: faint fill; the node actions (new console, disconnect) appear on data sources, as today.'),
        it(mk({ k: 'table', label: 'refunds', rows: '~2.1M', exp: true, kids: [] }, 0, { selKey: 'krefunds' }), 'Selected: raised fill, white name, full-strength icon.'),
        it(mk({ k: 'note', label: 'Loading tables…' }, 0), 'Notes stay italic and muted.'),
        it(mk({ k: 'note', label: 'Couldn’t reach the server · Retry', err: true }, 0), 'Errors in red, with the Retry link as today.') ] }
    ];
  }

  // ------------------------------------------------------------------ scene 3
  renderSticky(out) {
    const st = this.state;
    const pos = { A: ['captured_at', 'Scrolled into the columns of payments'], B: ['payments_customer_id_idx', 'Scrolled into the indexes'], C: ['order_items', 'Scrolled into another data source'] }[st.scroll];
    out.hasPv = true;
    out.pvLabel1 = 'Scroll position'; out.pv1 = this.chips([['A', 'In columns'], ['B', 'In indexes'], ['C', 'Another source']], st.scroll, v => this.setState({ scroll: v }));
    const fb = this.flat(this.model('before', true), 0, '', [], []), fa = this.flat(this.model('after', true), 0, '', [], []);
    const ib = this.find(fb, pos[0]), ia = this.find(fa, pos[0]);
    const rowsB = this.rows('before', fb, '').slice(ib, ib + 24);
    const rowsA = this.rows('after', fa, '').slice(ia, ia + 24);
    out.paneC = this.pane('today', pos[1], this.btnsOf(false), { rows: rowsB, hint: 'Which table are these columns of? Which data source: PROD or Beta? You scroll back up to find out.' });
    const sticky = this.stickyOf(fa, ia, '');
    out.paneD = this.pane('after', pos[1], this.btnsOf(true), { rows: rowsA, hasSticky: true, sticky });
    out.notesSticky = [
      { n: 1, bg: '#FF1A3C', title: 'At most three rows', text: 'The data source (so PROD is never out of sight), the path database › schema › group as one muted line (middle-ellipsised when long), and the nearest parent. Three or fewer ancestors are pinned as they are, without the path line.' },
      { n: 2, bg: '#FF1A3C', title: 'Pushed out, not popped', text: 'When the next sibling reaches the pinned parent, it slides it up and out (like iOS section headers), so the header never jumps.' },
      { n: 3, bg: '#FF1A3C', title: 'Still clickable', text: 'Click a pinned row to scroll that ancestor to the top and select it. Its chevron collapses it and keeps it in view. ↑ / ↓ keep working on the rows underneath.' },
      { n: 4, bg: '#FF1A3C', title: 'Collapse all', text: 'Folds everything to the data source rows. Connections stay connected; nothing is disconnected or reloaded.' },
      { n: 5, bg: '#FF1A3C', title: 'Reveal', text: 'Expands the path to the active console’s database, schema and table and scrolls it to the middle (the existing revealKey()). Disabled when the console has no table.' },
      { n: 6, bg: '#FF1A3C', title: 'Built from what exists', text: 'The tree already knows the flat list and each row’s depth; the pinned rows are computed from the row at scrollTop and rendered with the same rowEl().' }
    ];
  }

  // ------------------------------------------------------------------ scene 4 (interactive)
  simModel() {
    const S = this.sim, ex = (k) => !!S.exp[k];
    const mk = (name, rows, cols) => { const key = '/s/Tables/' + name; return { k: 'table', label: name, rows, exp: true, open: ex(key), kids: cols.map(c => ({ k: 'col', label: c[0], type: c[1], pk: c[2] === 'pk', fk: c[2] === 'fk', nul: c[2] === 'null' })) }; };
    const tabs = [mk('checkouts', '~64M', [['id', 'bigint', 'pk'], ['customer_id', 'bigint', 'fk'], ['total', 'numeric', '']]), mk('payments', '~83M', [['id', 'bigint', 'pk'], ['checkout_id', 'bigint', 'fk'], ['customer_id', 'bigint', 'null'], ['amount', 'numeric(12,2)', '']]), mk('refunds', '~2.1M', [['id', 'bigint', 'pk'], ['payment_id', 'bigint', 'fk'], ['amount', 'numeric(12,2)', '']])];
    const g = { k: 'group', g: 'tables', label: 'Tables', n: 7, open: S.exp['/s/Tables'] !== false, kids: tabs };
    return [{ k: 'source', label: 'Payment Production', eng: 'PG', ver: 'PostgreSQL 18.1', prod: true, st: 'ok', open: S.exp['/s'] !== false, kids: [g] }];
  }
  logEv(text, c) {
    const S = this.sim, now = Date.now();
    if (!S.log.length || now - S.lastEv > 1500) S.t0 = now;
    S.lastEv = now;
    S.log.unshift({ t: (now - S.t0) + ' ms', text, c });
    if (S.log.length > 9) S.log.length = 9;
  }
  simToggle(key) { const S = this.sim; const cur = S.exp[key] === undefined ? (key === '/s' || key === '/s/Tables') : S.exp[key]; S.exp[key] = !cur; return S.exp[key]; }
  simPick(f) {
    const S = this.sim, now = Date.now();
    const second = !!S.last && S.last.key === f.key && now - S.last.t < 450;
    S.last = { key: f.key, t: now }; S.sel = f.key;
    const isTable = f.n.k === 'table';
    if (S.mode === 'today') {
      if (second) this.logEv('click #2 → ignored (ev.detail > 1)', '#8e8e96');
      else if (f.n.exp || (f.n.kids && f.n.kids.length)) { const on = this.simToggle(f.key); this.logEv('click → select + toggle: ' + (on ? 'expanded, ' + (f.n.kids.length || 3) + ' rows appear' : 'collapsed'), '#ffc56b'); }
      else this.logEv('click → select', '#c8c8ce');
    } else if (isTable) {
      this.logEv(second ? 'click #2 → select only (nothing moves)' : 'click → selected only. Rows do not move.', '#6ee08f');
    } else if (second) this.logEv('click #2 → ignored, so a double-click does not bounce a folder', '#8e8e96');
    else if (f.n.exp || (f.n.kids && f.n.kids.length)) { const on = this.simToggle(f.key); this.logEv('click → ' + (on ? 'expanded' : 'collapsed') + ' (containers keep click-to-toggle)', '#c8c8ce'); }
    this.bump();
  }
  simDbl(f) {
    const S = this.sim;
    if (f.n.k !== 'table') { this.logEv('dblclick → no extra action on a container', '#8e8e96'); this.bump(); return; }
    S.opens += 1;
    if (S.mode === 'today') { S.exp[f.key] = false; this.logEv('dblclick → expanded.delete(key), then open data: the row collapses again', '#ff7088'); }
    else this.logEv('dblclick → open data. Expansion is left as it was', '#6ee08f');
    this.bump();
  }
  simTw(f, e) {
    if (e && e.stopPropagation) e.stopPropagation();
    if (this.sim.mode === 'today') { this.simPick(f); return; }
    this.sim.sel = f.key;
    const on = this.simToggle(f.key);
    this.logEv('chevron → ' + (on ? 'expanded in place' : 'collapsed in place'), '#6ee08f');
    this.bump();
  }
  renderClick(out) {
    const S = this.sim;
    const flat = this.flat(this.simModel(), 0, '', [], []);
    // keys: /Payment Production, /Payment Production/Tables, /Payment Production/Tables/payments …  (sim.exp uses the short forms below)
    const short = (key) => key.replace('/Payment Production/Tables', '/s/Tables').replace('/Payment Production', '/s');
    flat.forEach(f => { f.key = short(f.key); });
    const rows = this.rows('after', flat, S.sel);
    rows.forEach((r, i) => { const f = flat[i]; r.pick = () => this.simPick(f); r.dbl = () => this.simDbl(f); r.tw = (e) => this.simTw(f, e); r.tip = f.n.k === 'table' ? (S.mode === 'today' ? 'Click: expand · double-click: open data' : 'Click: select · double-click or ↵: open data · chevron or →: expand') : r.tip; });
    out.paneE = this.pane('after', S.mode === 'today' ? 'behaving like today' : 'behaving as proposed', this.btnsOf(true), { rows, tag: 'Try it', tagFg: '#ffc56b', tagBg: 'rgba(255,159,10,.16)' });
    out.opens = S.opens;
    out.modeOpts = [['today', 'Today'], ['new', 'Proposed']].map(o => ({ label: o[1], pick: () => { S.mode = o[0]; S.exp = {}; S.sel = ''; S.log = []; S.last = null; this.bump(); }, bg: S.mode === o[0] ? 'rgba(255,255,255,.18)' : 'transparent', fg: S.mode === o[0] ? '#fff' : '#a6a6ae', w: S.mode === o[0] ? 600 : 500 }));
    out.log = S.log; out.logEmpty = !S.log.length;
    out.clearLog = () => { S.log = []; S.last = null; this.bump(); };
    const cur = () => flat.find(f => f.key === S.sel);
    const keyGo = (label, fn) => ({ label, go: () => { fn(); this.bump(); } });
    out.keys = [
      keyGo('↵ Enter', () => { const f = cur(); if (!f) return; if (S.mode === 'today') { if (f.n.exp || (f.n.kids && f.n.kids.length)) this.simToggle(f.key); this.logEv('↵ → same code path as a click: toggles the row (does not open data)', '#ffc56b'); } else if (f.n.k === 'table') { S.opens += 1; this.logEv('↵ → open data (tables, views, topics, keys); containers toggle', '#6ee08f'); } else { this.simToggle(f.key); this.logEv('↵ → toggle container', '#c8c8ce'); } }),
      keyGo('→', () => { const f = cur(); if (!f) return; const open = !!f.n.open; if (!open && (f.n.exp || (f.n.kids && f.n.kids.length))) { this.simToggle(f.key); this.logEv('→ expand', '#c8c8ce'); } else if (open && S.mode === 'new') { const i = flat.indexOf(f); if (flat[i + 1]) { S.sel = flat[i + 1].key; this.logEv('→ already open: select first child', '#6ee08f'); } } }),
      keyGo('←', () => { const f = cur(); if (!f) return; if (f.n.open) { this.simToggle(f.key); this.logEv('← collapse', '#c8c8ce'); } else if (S.mode === 'new') { const i = flat.indexOf(f); for (let j = i - 1; j >= 0; j--) if (flat[j].depth < f.depth) { S.sel = flat[j].key; this.logEv('← not open: select the parent', '#6ee08f'); break; } } }),
    ];
    // static timelines (what happens to the tree over time)
    const colsP = [['id', 'bigint', 'pk'], ['checkout_id', 'bigint', 'fk'], ['customer_id', 'bigint', ''], ['amount', 'numeric', '']];
    const rowsFor = (mode, openPay, selPay) => {
      const list = [{ n: { k: 'group', g: 'tables', label: 'Tables', n: 7, open: true, kids: [1] }, depth: 0, key: 'fT' }, { n: { k: 'table', label: 'payments', rows: '~83M', exp: true, open: openPay, kids: [] }, depth: 1, key: 'fpay' }];
      if (openPay) colsP.forEach(c => list.push({ n: { k: 'col', label: c[0], type: c[1], pk: c[2] === 'pk', fk: c[2] === 'fk' }, depth: 2, key: 'fc' + c[0] }));
      list.push({ n: { k: 'table', label: 'refunds', rows: '~2.1M', exp: true, open: false, kids: [] }, depth: 1, key: 'fref' });
      if (!openPay) list.push({ n: { k: 'table', label: 'checkouts', rows: '~64M', exp: true, open: false, kids: [] }, depth: 1, key: 'fchk' });
      return this.rows(mode, list, selPay ? 'fpay' : '', { h: 20, noGuides: true });
    };
    const grn = '#6ee08f', amb = '#ffc56b', gry = '#9a9aa2';
    out.lanes = [
      { tag: 'Today', tagFg: '#c8c8ce', tagBg: 'rgba(255,255,255,.1)', rim: 'rgba(255,255,255,.05)', title: 'one double-click on “payments”', frames: [
        { t: '0 ms', ev: 'click', rows: rowsFor('before', true, true), boxH: 176, console: '', note: 'The row expands and everything below it moves down.', nc: amb },
        { t: '≈ 120 ms', ev: 'click #2 + dblclick', rows: rowsFor('before', false, true), boxH: 176, console: 'payments · data', note: 'The second click is ignored; dblclick collapses the row again and opens the console.', nc: amb },
        { t: 'settled', ev: 'result', rows: rowsFor('before', false, true), boxH: 176, console: 'payments · data', note: 'The table flashed open and shut. To read its columns you click once more, slowly.', nc: gry }] },
      { tag: 'Proposed', tagFg: '#ff9aab', tagBg: 'rgba(255,26,60,.2)', rim: 'rgba(255,26,60,.3)', title: 'the same gestures', frames: [
        { t: '0 ms', ev: 'click', rows: rowsFor('after', false, true), boxH: 176, console: '', note: 'Selects only. Nothing moves, so a double-click lands on a steady target.', nc: grn },
        { t: '≈ 120 ms', ev: 'double-click or ↵', rows: rowsFor('after', false, true), boxH: 176, console: 'payments · data', note: 'Opens data in a console. Expansion is exactly as it was.', nc: grn },
        { t: 'any time', ev: 'chevron or →', rows: rowsFor('after', true, true), boxH: 176, console: '', note: 'Expands in place (120 ms chevron turn). ← collapses; ← on a closed row selects its parent.', nc: grn }] }
    ];
  }

  // ------------------------------------------------------------------ scene 5
  menuItems(kind) {
    const it = (label, ic, o) => Object.assign({ item: true, sep: false, label, d: this.ic(ic), ic: '#9a9aa2', hint: '', bg: 'transparent', fg: '#f2f2f5', op: 1, isNew: false, go: () => {} }, o || {});
    const sep = () => Object.assign(it('', 'x'), { item: false, sep: true });
    const nw = (label, ic, hint) => it(label, ic, { isNew: true, hint: hint || '', bg: 'rgba(255,255,255,.08)', ic: '#ff9aab' });
    if (kind === 'folder') return [it('Color & icon…', 'palette'), sep(), it('Move up', 'up', { hint: '⌥↑' }), it('Move down', 'down', { hint: '⌥↓' }), it('Sort folder A–Z', 'sort'), sep(), it('Rename…', 'pencil'), nw('Export folder “Production”…', 'upload'), it('Use Vault profile', 'key', { hint: '▸' }), sep(), it('Ungroup', 'x')];
    if (kind === 'multi') return [it('3 data sources selected', 'server', { op: .45 }), it('New cross-source console (3 sources)', 'layers'), it('Query Payment Production, Beta Payments and Events together', 'layers', { op: .45 }), sep(), nw('Export 3 data sources…', 'upload'), sep(), it('Reconnect all', 'refresh'), it('Disconnect all', 'unplug'), sep(), it('Clear selection', 'x')];
    return [it('Disconnect', 'unplug'), it('Reconnect', 'refresh', { hint: '⌘R' }), it('New console', 'terminal'), it('Run SQL file…', 'terminal'), it('Sessions & locks', 'server'), it('Performance insights', 'clock'), it('Refresh', 'refresh'), sep(),
      it('Edit…', 'pencil'), nw('Duplicate…', 'copy'), it('Color & icon…', 'palette'), sep(), nw('Export data source…', 'upload'), sep(),
      it('Move up', 'up', { hint: '⌥↑' }), it('Move down', 'down', { hint: '⌥↓' }), it('Move to folder', 'folder', { hint: '▸' }), it('Copy name', 'copy'), sep(), it('Delete', 'trash', { fg: '#ff7088', ic: '#ff7088' })];
  }
  renderMenu(out, whereChips) {
    const st = this.state, k = st.menuKind;
    out.hasPv = true;
    out.pvLabel1 = 'Right-click on'; out.pv1 = this.chips([['source', 'A data source'], ['folder', 'A folder'], ['multi', '3 selected (⌘-click)']], k, v => this.setState({ menuKind: v }));
    const flat = this.flat(this.srcModel(), 0, '', [], []);
    const key = k === 'folder' ? '/Production' : '/Production/Payment Production';
    const multi = k === 'multi' ? ['/Production/Payment Production', '/Production/Beta Payments', '/Streaming/Events'] : null;
    out.paneM = this.pane('after', 'sources only (all collapsed)', this.btnsOf(true), { rows: this.rows('after', flat, k === 'multi' ? '' : key, { multi }) });
    out.menu = this.menuItems(k);
    const today = this.menuItems(k).filter(m => !m.isNew); out.menuToday = today.filter((m, i) => !(m.sep && (i === 0 || today[i - 1].sep || i === today.length - 1)));
    out.menuX = 196; out.menuY = 12; out.menuW = k === 'multi' ? 340 : 290;
    const c = '#FF1A3C';
    out.notesMenu = [
      { n: 1, bg: c, title: 'Duplicate…', text: 'Under Edit…, because it starts the same way: a form with the source’s settings. It always opens a small dialog (name, folder, how to treat credentials); there is no silent one-click copy. No default shortcut; assignable in Settings › Keymap.' },
      { n: 2, bg: c, title: 'Export…', text: 'Its own group, between the edit actions and Move. “Export data source…” on one source, “Export folder…” on a folder, “Export N data sources…” on a ⌘-click selection. Each opens the same dialog with those sources pre-ticked.' },
      { n: 3, bg: c, title: 'Import', text: 'File › Import data sources ▸ From DataTrip file… / From DataGrip… (the present “Import from DataGrip…” moves under it). The bottom-toolbar download button opens the same two choices. ⌘K lists “Import data sources”, “Export data sources” and “Duplicate data source”.' },
      { n: 4, bg: c, title: 'Not in the menu', text: 'Passwords, tokens and keys are never listed as menu actions. Whether they travel is decided inside the dialog, once, in words.' }
    ];
  }

  // ------------------------------------------------------------------ scene 6
  renderDup(out, whereChips) {
    const st = this.state, auth = st.auth, web = st.where === 'web', done = st.dupStage === 'done';
    out.hasPv = true;
    out.pvLabel1 = 'Source'; out.pv1 = this.chips([['pw', 'PostgreSQL · password'], ['vault', 'PostgreSQL · Vault'], ['kafka', 'Kafka · SASL'], ['sqlite', 'SQLite · file']], auth, v => this.setState({ auth: v, dupName: this.dupBase(v) + ' copy', dupStage: 'form' }));
    out.pvLabel2 = 'Where'; out.pv2 = whereChips();
    out.pvAction = 'Reset'; out.pvDo = () => this.setState({ dupStage: 'form', pwMode: 'ask', openEdit: true, dupName: this.dupBase(auth) + ' copy' });
    const flat = this.flat(this.srcModel({ copy: done }), 0, '', [], []);
    out.paneN = this.pane('after', done ? 'copy added next to the original' : 'sources only', this.btnsOf(true), { rows: this.rows('after', flat, done ? '/Production/Payment Production copy' : '/Production/Payment Production') });
    const store = web ? 'the encrypted store on the server (tied to your account)' : 'the OS keychain';
    const info = {
      pw: { from: 'Payment Production · PostgreSQL 18.1 · pay-prod.eu-west.internal:5432', folder: 'Production' },
      vault: { from: 'Payment Stage · PostgreSQL 18.1 · pay-stage.eu-west.internal:5432 · signs in through Vault', folder: 'Staging' },
      kafka: { from: 'Events · Kafka 3.7 · kb-1.eu-west.internal:9093, kb-2.eu-west.internal:9093 · SASL/SCRAM', folder: 'Streaming' },
      sqlite: { from: 'local.sqlite · SQLite 3.46 · /Users/ada/data/local.sqlite', folder: 'Local' }
    }[auth];
    out.dupDialog = !done; out.dupDone = done;
    out.dupFrom = info.from; out.dupFolder = info.folder; out.dupName = st.dupName;
    out.setDupName = (e) => this.setState({ dupName: e && e.target ? e.target.value : st.dupName });
    const ok = '#6ee08f';
    const rows = [];
    if (auth === 'sqlite') rows.push({ mark: '✓', c: ok, text: 'File path', more: ' — the same /Users/ada/data/local.sqlite' });
    else if (auth === 'kafka') rows.push({ mark: '✓', c: ok, text: 'Connection', more: ' — bootstrap servers, SASL mechanism and user, TLS mode and certificate file paths; schema registry URL' });
    else rows.push({ mark: '✓', c: ok, text: 'Connection', more: ' — host, port, database, user, SSL / TLS mode and certificate file paths' });
    if (auth === 'vault') rows.push({ mark: '✓', c: ok, text: 'Vault', more: ' — profile “prod-vault” and secret path database/creds/readonly (a reference, not a secret)' });
    if (auth === 'pw' || auth === 'vault') rows.push({ mark: '✓', c: ok, text: 'SSH tunnel', more: ' — “bastion-eu” is a shared configuration: the copy uses it, nothing is duplicated' });
    rows.push({ mark: '✓', c: ok, text: 'Look and place', more: ' — color, icon, folder' + (auth === 'sqlite' ? '' : ', read-only') });
    if (auth !== 'sqlite') rows.push({ mark: '✓', c: ok, text: 'Visible databases', more: ' — which databases and schemas the explorer shows' });
    if (auth === 'pw') rows.push({ mark: '✓', c: '#ff7088', text: 'Production safeguards', more: ' — PROD tag, confirm writes, type the name to DROP stay on. A copy of Production is Production.' });
    rows.push({ mark: '–', c: '#6e6e76', text: 'Not copied', more: ' — open tabs, query history, saved queries and the cached schema stay with the original' });
    out.dupCopied = rows;
    const ask = st.pwMode === 'ask';
    const opt = (v, title, text, badge) => ({ title, text, badge, bg: st.pwMode === v ? 'rgba(255,255,255,.07)' : 'transparent', rc: st.pwMode === v ? '#FF1A3C' : 'rgba(255,255,255,.35)', rd: st.pwMode === v ? '#FF1A3C' : 'transparent', pick: () => this.setState({ pwMode: v }) });
    const what = auth === 'kafka' ? 'The saved SASL password and schema registry password' : 'The saved password';
    if (auth === 'pw' || auth === 'kafka') {
      out.dupCreds = [opt('ask', 'Ask me for the password', 'The copy is saved without a password. The first connect asks for it and offers to remember it in ' + store + '. Nothing is read from there now.', 'recommended'),
        opt('copy', 'Copy the saved password' + (auth === 'kafka' ? 's' : ''), what + (auth === 'kafka' ? ' of the original are ' : ' of the original is ') + (web ? 'copied inside the server’s encrypted store' : 'read from the keychain (macOS asks you to allow it) and saved as a separate entry for the copy') + '. The two are independent afterwards: changing one does not change the other.', '')];
      out.dupInfo = '';
    } else if (auth === 'vault') {
      out.dupCreds = []; out.dupInfo = 'This data source signs in through Vault: no password is stored in it, so there is nothing to copy. The copy asks Vault for credentials the same way.'; out.dupInfoBg = 'rgba(255,255,255,.04)'; out.dupInfoFg = '#c8c8ce'; out.dupInfoIc = 'i';
    } else {
      out.dupCreds = []; out.dupInfo = 'SQLite has no credentials. The copy points to the same file, so both entries open the same database; change the path in Edit if you meant a second file.'; out.dupInfoBg = 'rgba(255,159,10,.12)'; out.dupInfoFg = '#ffc56b'; out.dupInfoIc = '!';
    }
    if ((auth === 'pw' || auth === 'kafka') && !ask) { out.dupInfo = 'This copies a secret. It is shown here once, and never happens by default.'; out.dupInfoBg = 'rgba(255,159,10,.12)'; out.dupInfoFg = '#ffc56b'; out.dupInfoIc = '!'; }
    out.openEdit = this.chk(st.openEdit); out.openEdit.on = st.openEdit;
    out.toggleOpenEdit = () => this.setState({ openEdit: !st.openEdit });
    out.dupCancel = () => this.setState({ scene: 'menu' });
    out.dupGo = () => this.setState({ dupStage: 'done' });
    out.dupAgain = () => this.setState({ dupStage: 'form' });
    out.dupResult = auth === 'pw' || auth === 'kafka' ? (ask ? 'The copy has no saved password. DataTrip asks for it the first time you connect, and offers to remember it in ' + store + '. It is marked PROD like the original.' : 'The saved password was copied to a separate entry in ' + store + (web ? '.' : ' (macOS asked once to allow it).') + ' Changing one later does not change the other. It is marked PROD like the original.')
      : auth === 'vault' ? 'The copy signs in through Vault profile “prod-vault” like the original. Nothing secret was copied or stored.' : 'Both entries point at /Users/ada/data/local.sqlite. Nothing was copied but the settings.';
    out.dupNext = st.openEdit ? 'Opening “Edit data source” so you can change the host or database…' : 'Selected in the explorer, not connected.';
  }
  dupBase(a) { return { pw: 'Payment Production', vault: 'Payment Stage', kafka: 'Events', sqlite: 'local' }[a]; }

  // ------------------------------------------------------------------ scene 7
  exData() {
    return [['Production', 'Payment Production', 'PG', '#8e44c4', 'PROD'], ['Production', 'Beta Payments', 'MY', '#c4701f', 'MySQL'], ['Staging', 'Payment Stage', 'PG', '#8e44c4', 'Vault'], ['Staging', 'Reporting', 'MS', '#2a6fdb', 'SQL Server'], ['Streaming', 'Events', 'KF', '#3a3a44', 'Kafka'], ['Local', 'local.sqlite', 'SQ', '#2a9d4a', 'file']];
  }
  renderExport(out, whereChips) {
    const st = this.state, web = st.where === 'web', data = this.exData(), sel = st.exSel, inc = st.exInc;
    out.hasPv = true;
    out.pvLabel1 = 'Where'; out.pv1 = whereChips();
    out.pvLabel2 = web ? 'Admin policy' : ''; out.pv2 = web ? this.chips([[false, 'Password export off'], [true, 'Password export allowed']], st.policy, v => this.setState({ policy: v, exPw: v ? st.exPw : false })) : [];
    out.pvAction = 'Reset'; out.pvDo = () => { const i = this.initial(); this.setState({ exSel: i.exSel, exInc: i.exInc, exPw: false, policy: false }); };
    const n = sel.filter(x => x).length;
    out.exSub = n + ' of ' + data.length + ' selected';
    out.exAllLabel = n === data.length ? 'None' : 'All';
    out.exAll = () => this.setState({ exSel: data.map(() => n !== data.length) });
    const list = []; let last = '';
    data.forEach((d, i) => { if (d[0] !== last) { list.push({ isHead: true, isItem: false, label: d[0], badge: '', bbg: '', meta: '', on: false, box: '', mark: '', ring: '', go: () => {} }); last = d[0]; } const on = sel[i]; list.push({ isHead: false, isItem: true, label: d[1], badge: d[2], bbg: d[3], meta: d[4], on, box: on ? '#FF1A3C' : 'transparent', mark: on ? '✓' : '', ring: on ? 'none' : 'inset 0 0 0 1.5px rgba(255,255,255,.3)', go: () => { const x = sel.slice(); x[i] = !x[i]; this.setState({ exSel: x }); } }); });
    out.exList = list;
    const ck = (on, locked) => ({ on, op: locked ? 0.6 : 1, box: on ? '#FF1A3C' : 'transparent', mark: on ? '✓' : '', ring: on ? 'none' : 'inset 0 0 0 1.5px rgba(255,255,255,.3)' });
    const tg = (k) => () => { const x = Object.assign({}, inc); x[k] = !x[k]; this.setState({ exInc: x }); };
    out.exInc = [
      Object.assign({ title: 'Connection settings', text: 'Host, port, database, user, SSL / TLS and options. Always included.', go: () => {} }, ck(true, true)),
      Object.assign({ title: 'Folders, order, colours and icons', text: 'So the tree looks the same after import.', go: tg('folders') }, ck(inc.folders)),
      Object.assign({ title: 'Visible databases', text: 'Which databases and schemas the explorer shows.', go: tg('scope') }, ck(inc.scope)),
      Object.assign({ title: 'Production safeguards', text: 'PROD tag, write confirmation, type-the-name-to-DROP.', go: tg('prod') }, ck(inc.prod)),
      Object.assign({ title: 'SSH and Vault configurations they use', text: 'Hosts, secret paths and key file locations only. Never tokens, private keys or passwords.', go: tg('tun') }, ck(inc.tun))
    ];
    const locked = web && !st.policy, pwOn = st.exPw && !locked;
    out.pwOn = pwOn; out.pwOp = locked ? 0.55 : 1;
    out.pwBg = pwOn ? 'rgba(255,159,10,.1)' : 'rgba(255,255,255,.04)'; out.pwRim = pwOn ? 'rgba(255,159,10,.4)' : 'rgba(255,255,255,.05)';
    out.pwBox = pwOn ? '#FF1A3C' : 'transparent'; out.pwMark = pwOn ? '✓' : ''; out.pwRing = pwOn ? 'none' : 'inset 0 0 0 1.5px rgba(255,255,255,.3)';
    out.pwTag = locked ? '🔒 turned off by your admin' : 'off by default'; out.pwTagFg = locked ? '#ffc56b' : '#8e8e96';
    out.pwText = locked ? 'This server does not allow exporting saved passwords. The file will contain none. Ask an administrator (Admin › Policies › Password export) if you need them.' : (web ? 'Copies each saved password out of the server’s encrypted store into the file, encrypted again with your passphrase. Leave off to share the file freely, for example in git or chat.' : 'Reads each saved password from the OS keychain (macOS asks once) and stores it encrypted in the file. Leave off to share the file freely, for example in git or chat.');
    out.togglePw = () => { if (!locked) this.setState({ exPw: !st.exPw }); };
    // preview
    const first = sel.findIndex(x => x);
    const L = []; const add = (t, c, bg) => L.push({ t, c: c || '#c8c8ce', bg: bg || 'transparent' });
    add('{'); add('  "format": "datatrip.data-sources",', '#8fb4ff'); add('  "version": 1,', '#8fb4ff'); add('  "exportedBy": "DataTrip 0.26.0",', '#8fb4ff');
    if (pwOn) add('  "encryption": { "kdf": "argon2id", "cipher": "aes-256-gcm" },', '#ffc56b', 'rgba(255,159,10,.12)');
    if (inc.folders) add('  "folders": [{ "name": "Production", "color": "#ff453a" }],');
    if (inc.tun) { add('  "sshProfiles": [{ "name": "bastion-eu",'); add('    "host": "bastion.eu.example.net", "user": "dt",'); add('    "keyFile": "~/.ssh/id_ed25519" }],'); }
    add('  "dataSources": [');
    if (first < 0) add('    // nothing selected', '#6e6e76');
    else {
      const d = data[first];
      add('    {'); add('      "name": "' + d[1] + '",'); add('      "driver": "' + (d[2] === 'PG' ? 'postgres' : d[2] === 'MY' ? 'mysql' : d[2] === 'KF' ? 'kafka' : d[2] === 'MS' ? 'mssql' : 'sqlite') + '",');
      add('      "host": "' + (d[2] === 'PG' ? 'pay-prod.eu-west.internal' : d[2] === 'KF' ? 'kb-1.eu-west.internal:9093' : 'db.eu-west.internal') + '",'); add('      "port": ' + (d[2] === 'PG' ? 5432 : d[2] === 'MY' ? 3306 : 9093) + ',');
      add('      "database": "payments",'); add('      "username": "readonly",'); add('      "sslMode": "verify-full",');
      if (inc.folders) add('      "folder": "' + d[0] + '",');
      if (inc.scope) add('      "scope": { "databases": ["payments"] },');
      if (inc.prod && d[2] === 'PG') add('      "production": { "enabled": true, "confirmWrites": true },');
      if (inc.tun) add('      "sshProfile": "bastion-eu",');
      if (pwOn) add('      "passwordEnc": "dt1.aes256gcm:9f3c1e…b7d2"', '#ffc56b', 'rgba(255,159,10,.12)');
      else add('      "password": null', '#6ee08f', 'rgba(48,209,88,.1)');
      add('    }' + (n > 1 ? ',' : ''));
      if (n > 1) add('    // … ' + (n - 1) + ' more', '#6e6e76');
    }
    add('  ]'); add('}');
    out.exJson = L;
    out.exFile = 'datasources-2026-12-15.datatrip-sources.json';
    const kb = (0.5 + n * 0.45 + (inc.tun ? 0.3 : 0) + (pwOn ? n * 0.2 : 0)).toFixed(1);
    out.exSummary = n + ' data source' + (n === 1 ? '' : 's') + ' · ' + (pwOn ? n + ' passwords, encrypted' : 'no passwords') + ' · about ' + kb + ' kB';
    out.exWhere = web ? 'Your browser downloads the file; the server keeps no copy.' : 'Saved with the system file dialog.';
    out.exGo = web ? 'Download' : 'Save file…'; out.exGoOp = n ? 1 : 0.4;
  }

  // ------------------------------------------------------------------ scene 8
  renderImport(out, whereChips) {
    const st = this.state, web = st.where === 'web', enc = st.imEnc, dg = st.imTab === 'dg', act = st.imAct;
    out.hasPv = true;
    out.pvLabel1 = 'File'; out.pv1 = this.chips([[false, 'No passwords'], [true, 'Encrypted passwords']], enc, v => this.setState({ imEnc: v }));
    out.pvLabel2 = 'Where'; out.pv2 = whereChips();
    out.pvAction = 'Reset'; out.pvDo = () => this.setState({ imAct: { 1: 'skip', 2: 'both' }, imEnc: false, imFolders: 'keep' });
    out.imTabs = this.chips([['dt', 'DataTrip file'], ['dg', 'DataGrip']], st.imTab, v => this.setState({ imTab: v }));
    out.imFileD = this.ic('file');
    out.imFile = dg ? (web ? 'dataSources.xml  (uploaded in the browser)' : '~/Library/Application Support/JetBrains/DataGrip2025.3/options/dataSources.xml') : 'datasources-2026-12-15.datatrip-sources.json';
    out.imFileSub = dg ? '4 data sources found · DataGrip keeps passwords in its own keychain, so none are imported' : '4 data sources · exported by DataTrip 0.26.0 on 15 Dec 2026 · ' + (enc ? 'passwords encrypted' : 'no passwords');
    out.imChoose = web ? 'Choose file… (browser)' : 'Choose file…';
    out.imPass = enc && !dg; out.imPassN = 3;
    const rows = [
      { label: 'Payment Production', badge: 'PG', bbg: '#8e44c4', prod: true, host: 'pay-prod.eu-west.internal:5432', status: 'New', k: 'new' },
      { label: 'Beta Payments', badge: 'MY', bbg: '#c4701f', prod: false, host: 'beta-db.eu-west.internal:3306', status: 'Already here · same settings', k: 'same' },
      { label: 'Payment Stage', badge: 'PG', bbg: '#8e44c4', prod: false, host: 'pay-stage-2.eu-west.internal:5432', status: 'Same name · different host', k: 'diff' },
      { label: 'Events', badge: 'KF', bbg: '#3a3a44', prod: false, host: 'kb-1.eu-west.internal:9093', status: 'New · adds SSH “bastion-eu”', k: 'new' }
    ];
    const sFor = { new: ['#6ee08f', 'rgba(48,209,88,.14)'], same: ['#a6a6ae', 'rgba(255,255,255,.08)'], diff: ['#ffc56b', 'rgba(255,159,10,.16)'] };
    let add = 0, skip = 0, both = 0, rep = 0;
    out.imRows = rows.map((r, i) => {
      const conflict = r.k !== 'new';
      const cur = conflict ? (act[i] || (r.k === 'same' ? 'skip' : 'both')) : 'add';
      if (cur === 'add') add++; else if (cur === 'skip') skip++; else if (cur === 'both') both++; else rep++;
      const opts = conflict ? [['skip', 'Skip'], ['both', 'Keep both'], ['rep', 'Replace']] : [['add', 'Add']];
      return { label: r.label, badge: r.badge, bbg: r.bbg, prod: r.prod, host: r.host, status: r.status, sFg: sFor[r.k][0], sBg: sFor[r.k][1],
        op: cur === 'skip' ? 0.55 : 1, box: cur === 'skip' ? 'transparent' : '#FF1A3C', mark: cur === 'skip' ? '' : '✓', ring: cur === 'skip' ? 'inset 0 0 0 1.5px rgba(255,255,255,.3)' : 'none', aop: 1,
        act: opts.map(o => ({ label: o[1], pick: () => { const a = Object.assign({}, act); a[i] = o[0]; this.setState({ imAct: a }); }, bg: cur === o[0] ? 'rgba(255,255,255,.2)' : 'transparent', fg: cur === o[0] ? '#fff' : '#a6a6ae', w: cur === o[0] ? 600 : 500 })),
        pw: enc && !dg ? 'in file · encrypted' : 'asks on connect', pwC: enc && !dg ? '#ffc56b' : '#8e8e96' };
    });
    out.imFolders = this.chips([['keep', 'Keep folders from the file'], ['one', 'Put all in “Imported”']], st.imFolders, v => this.setState({ imFolders: v }));
    out.imSummary = add + ' to add' + (both ? ' · ' + both + ' kept alongside' : '') + (rep ? ' · ' + rep + ' replaced' : '') + (skip ? ' · ' + skip + ' skipped' : '');
    out.imGo = 'Import ' + (add + both + rep) + ' data source' + (add + both + rep === 1 ? '' : 's');
    const c = '#FF1A3C';
    out.notesImport = [
      { n: 1, bg: c, title: 'Nothing connects, nothing runs', text: 'Import only writes configuration. Imported sources are idle until you connect.' },
      { n: 2, bg: c, title: 'Identical = Skip', text: 'Same name and same host, port, database and user is treated as already imported. It is skipped by default, so importing twice is harmless.' },
      { n: 3, bg: c, title: 'Same name, other settings = Keep both', text: 'The newcomer is saved as “Payment Stage (imported)”. Replace is never the default, and asks again when the target is a PROD source.' },
      { n: 4, bg: c, title: 'Safeguards survive', text: 'PROD flags in the file are kept as they are; import never strips them silently.' },
      { n: 5, bg: c, title: 'SSH and Vault by name', text: 'A configuration the file needs is added only if no configuration of that name exists. If one does and differs, the row says so instead of overwriting it.' },
      { n: 6, bg: c, title: 'Passwords', text: 'None in the file: the first connect asks and offers to remember. Encrypted: ask for the passphrase here and save them to ' + (web ? 'the server’s encrypted store (if the admin policy allows)' : 'the OS keychain') + '.' },
      { n: 7, bg: c, title: 'Hosted web', text: 'The file is read in the browser; the server receives only the rows you confirm.' }
    ];
  }

  // ------------------------------------------------------------------ scene 9
  renderQ(out) {
    const Q = [
      ['Remove the Columns and Keys folders under a table?', 'Columns become the table’s direct children; the key icon marks the PK; Foreign keys and Indexes stay as collapsed groups. Saves two rows and one level per open table.', 'Yes.'],
      ['Per-kind tints: new colour tokens?', 'Add --k-db, --k-schema, --k-table, --k-view, --k-routine, --k-topic, or stay monochrome and rely on shape alone.', 'Tints at 85% opacity at rest, shapes always distinct, defined as tokens so themes can override them.'],
      ['Row estimates (~83M) in the tree?', 'Only when the catalog stats are already loaded (the editor hover loads them); hidden for views and while loading; never runs a query of its own.', 'Yes, as drawn.'],
      ['Pinned ancestor header: always on, how many rows?', 'Three rows (source, path, nearest parent), only the source row, or a setting.', 'Always on, three rows, no setting; it appears only once the first ancestor has scrolled out.'],
      ['Collapse all / Reveal: shortcuts?', 'Buttons beside Filter plus ⌘K entries, with or without default shortcuts.', 'Buttons and ⌘K entries, no default shortcuts (assignable in Keymap).'],
      ['Table click: which gesture does what?', 'A  click selects, chevron or → expands, double-click or ↵ opens data.  B  smallest fix: click still expands, double-click opens and leaves it expanded.  C  click opens a preview tab.', 'A. Selecting must never move the tree under the pointer, and ↵ should do what double-click does.'],
      ['Containers (folder, source, database, schema, group): keep click-to-toggle?', 'Keep it (the second click of a double-click is ignored, so nothing bounces), or make every row select-only like DataGrip.', 'Keep click-to-toggle; only openable rows (table, view, topic, key) become select-only.'],
      ['Enter on a table: open data (new) or toggle (today)?', 'Today ↵ shares the click code path and toggles. Opening data matches double-click.', 'Open data for tables, views, topics and keys; toggle for containers.'],
      ['Duplicate: what happens to the password?', 'Ask me, copy the saved one on request, or always copy.', 'Default “Ask me”; copying is an explicit second choice, never the default, never silent.'],
      ['Duplicate of a PROD source: still PROD?', 'Keep the PROD flag and safeguards (and say so), or reset to a normal source.', 'Keep. Dropping it silently would let a copy bypass write confirmations.'],
      ['Export: format and what is left out?', 'One readable JSON file (.datatrip-sources.json, versioned); no passwords, tokens or private keys by default; SSH and Vault as hosts and paths only.', 'Yes: a plain file you can diff and keep in git.'],
      ['Export: may passwords ever be included?', 'Never, or opt-in encrypted with a passphrase (Argon2id + AES-256-GCM); hosted web needs an admin policy.', 'Opt-in and encrypted on desktop; off by default and policy-gated on the hosted web build.'],
      ['Import conflicts: defaults?', 'Identical → Skip; same name, other settings → Keep both (renamed “(imported)”); Replace only when chosen, confirmed for PROD.', 'As drawn.']
    ];
    const cols = [[], []];
    Q.forEach((q, i) => cols[i < 6 ? 0 : 1].push({ n: i + 1, q: q[0], opts: q[1], rec: q[2] }));
    out.qCols = cols.map(c => ({ items: c }));
  }
'''


JS = ('class Component extends DCLogic {\n  constructor(p) { super(p); this.state = this.initial(); this.sim = { mode: "today", exp: {}, sel: "", log: [], opens: 0, last: null, t0: 0 }; }\n'
      + JS_KIT + JS_TREE.replace('__IC__', IC_JSON) + '\n}')

out = HEAD.format(title='DataTrip — AF · Explorer tree', css='') + MAIN + TAIL.format(props='{"$preview":{"width":1440,"height":900}}', js=JS)
import os
os.makedirs(os.path.dirname(OUT), exist_ok=True)
open(OUT, 'w', encoding='utf-8').write(out)
print(OUT, len(out))
