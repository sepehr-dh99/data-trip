from kit import *


def SEGN(h, label):
    return SEGCTL(h, label).replace('font-size:11.5px;background', 'font-size:11.5px;white-space:nowrap;background')


# Kafka explorer rows: clickable, glyph color per row (same row anatomy as the app sidebar / board F).
KSIDEBAR = SIDEBAR.replace('<div class="tr" style="{{n.style}}">', '<div class="tr" onClick="{{n.click}}" title="{{n.tip}}" style="{{n.style}}">') \
                  .replace('font-weight:700;color:#fff;background:{{n.ibg}}', 'font-weight:700;color:{{n.ifg}};background:{{n.ibg}}')
assert KSIDEBAR != SIDEBAR

INP = 'height:34px;padding:0 14px;border:0;border-radius:999px;background:rgba(118,118,128,.24);color:#f2f2f5;font:inherit;font-size:12.5px;outline:none'
LAB = 'display:flex;flex-direction:column;gap:7px;min-width:0'
LABT = 'padding-left:2px;color:#9a9aa2;font-size:12px;font-weight:600'
CHIP = 'height:22px;padding:0 9px;border-radius:999px;background:rgba(118,118,128,.24);display:inline-flex;align-items:center;font-size:11.5px;color:#c8c8ce;white-space:nowrap'
PILLBTN = 'height:28px;padding:0 12px;border:0;border-radius:999px;background:rgba(118,118,128,.24);color:#f2f2f5;font-size:12px;white-space:nowrap'
SEC = 'padding:12px 16px 6px;color:#8e8e96;font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:.05em'
BADGE = '<span style="height:18px;padding:0 7px;border-radius:999px;display:inline-flex;align-items:center;flex-shrink:0;font-family:Inter,sans-serif;font-size:10.5px;font-weight:600;white-space:nowrap;color:{{B.fg}};background:{{B.bg}}">{{B.t}}</span>'


def badge(h):
    return BADGE.replace('{{B.', '{{' + h + '.')


HEADER = '''<section style="flex:1;min-width:0;position:relative;z-index:1;display:flex;flex-direction:column;border-radius:20px;background:linear-gradient(160deg,rgba(28,26,34,.58),rgba(20,20,26,.66));backdrop-filter:blur(28px) saturate(175%);overflow:hidden;box-shadow:inset 0 1px 0 rgba(255,255,255,.06),inset 0 0 0 .5px rgba(255,255,255,.06)">
<div style="padding:20px 24px 0;display:flex;align-items:center;gap:10px">
<span style="font-size:15px;font-weight:600">Kafka Schema Registry</span><div style="flex:1"></div>
<div style="display:flex;padding:3px;border-radius:999px;background:rgba(118,118,128,.2)">
<sc-for list="{{scenes}}" as="s" hint-placeholder-count="4"><button class="pill" onClick="{{s.go}}" style="height:28px;padding:0 12px;border:0;border-radius:999px;font-size:12px;background:{{s.bg}};color:{{s.fg}};font-weight:{{s.w}}">{{s.label}}</button></sc-for>
</div>
</div>
<div style="display:flex;align-items:flex-start;gap:18px;margin:8px 24px 0">
<p style="flex:1;margin:0;color:#a6a6ae;line-height:20px;min-height:40px">{{caption}}</p>
<div style="flex-shrink:0;display:flex;flex-direction:column;align-items:flex-end;gap:6px">
<sc-for list="{{toggles}}" as="tg" hint-placeholder-count="2"><div style="display:flex;align-items:center;gap:8px"><span style="font-size:11px;color:#6e6e76">{{tg.label}}</span>''' + SEGCTL('tg.opts', 'Demo state') + '''</div></sc-for>
</div>
</div>
<div style="flex:1;min-height:0;margin:12px 16px 16px;position:relative;display:flex;flex-direction:column;border-radius:16px;background:rgba(0,0,0,.2);box-shadow:inset 0 0 0 1px rgba(255,255,255,.05);overflow:hidden">
'''

# ------------------------------------------------------------------ scene 1: connection dialog
CONN = '''<sc-if value="{{isConn}}" hint-placeholder-val="{{true}}">
<div style="position:absolute;inset:0;background:rgba(6,6,10,.42);display:flex;align-items:center;justify-content:center;gap:18px;padding:12px">
<div role="dialog" aria-modal="true" aria-label="Edit connection" style="width:590px;height:100%;max-height:640px;display:flex;flex-direction:column;overflow:hidden;border-radius:22px;background:rgba(40,40,46,.92);backdrop-filter:blur(30px) saturate(150%);box-shadow:inset 0 1px 0 rgba(255,255,255,.1),inset 0 0 0 .5px rgba(255,255,255,.08),0 24px 70px rgba(0,0,0,.55)">
<div style="flex-shrink:0;display:flex;align-items:center;gap:10px;padding:18px 14px 8px 22px"><span style="width:22px;height:22px;border-radius:6px;background:#5b5bd6;display:flex;align-items:center;justify-content:center;font-size:9px;font-weight:700">KF</span><span style="font-size:16px;font-weight:700;letter-spacing:-.01em">Edit connection</span><span style="font-size:12px;color:#8e8e96">Beta Kafka</span><div style="flex:1"></div><button aria-label="Close" style="width:28px;height:28px;border:0;border-radius:50%;background:transparent;color:#9a9aa2;font-size:15px">✕</button></div>
<div style="flex:1;min-height:0;overflow:auto;position:relative;padding:8px 22px 16px;box-shadow:inset 0 10px 10px -10px rgba(0,0,0,.6)"><div style="display:flex;flex-direction:column;gap:12px">
<label style="''' + LAB + '''"><span style="''' + LABT + '''">Bootstrap servers</span><input class="mono" aria-label="Bootstrap servers" value="kafka-beta-1.pay.internal:9093,kafka-beta-2.pay.internal:9093" style="''' + INP + '''"></label>
<div style="display:flex;align-items:center;gap:8px;height:36px;padding:0 14px;border-radius:14px;background:rgba(255,255,255,.035);color:#a6a6ae;font-size:12.5px;font-weight:600"><span style="color:#6e6e76;font-size:10px">▸</span>Security · SASL_SSL · SCRAM-SHA-512 · TLS with CA<div style="flex:1"></div><span style="font-weight:500;color:#8e8e96">svc-datatrip</span></div>
<div style="padding:0 14px;border-radius:14px;background:rgba(255,255,255,.035)">
<div style="display:flex;align-items:center;gap:7px;height:38px;color:#e8e8ec;font-size:12.5px;font-weight:600"><span style="color:#8e8e96;font-size:10px">▾</span>Schema Registry<span title="Decode Avro / Protobuf / JSON Schema messages" style="width:15px;height:15px;border-radius:50%;background:rgba(118,118,128,.3);color:#a6a6ae;font-size:10px;display:inline-flex;align-items:center;justify-content:center">?</span><div style="flex:1"></div><span style="font-weight:500;font-size:12px;color:{{regStateFg}}">{{regState}}</span></div>
<div style="display:flex;flex-direction:column;gap:12px;padding:2px 0 14px">
<button role="switch" aria-checked="{{regOn}}" onClick="{{toggleReg}}" style="display:flex;align-items:center;gap:10px;border:0;background:transparent;padding:0;color:#f2f2f5;text-align:left">''' + SW('regSw') + '''<span style="display:flex;flex-direction:column;gap:2px"><span style="font-size:13px;font-weight:600">Use a schema registry for this cluster</span><span style="font-size:11.5px;color:#8e8e96">Decode keys and values when reading, encode when producing</span></span></button>
<sc-if value="{{regOn}}" hint-placeholder-val="{{true}}">
<div style="display:flex;gap:12px"><label style="''' + LAB + ''';flex:none"><span style="''' + LABT + '''">Registry API</span>''' + SEGCTL('apiOpts', 'Registry API') + '''</label>
<label style="''' + LAB + ''';flex:1"><span style="''' + LABT + '''">URL</span><input class="mono" aria-label="Registry URL" value="{{regUrl}}" style="''' + INP + '''"></label></div>
<sc-if value="{{isApicurio}}" hint-placeholder-val="{{false}}"><div style="margin-top:-6px;font-size:11.5px;color:#8e8e96;line-height:16px">Read through Apicurio’s Confluent-compatible API. Messages written by Apicurio serializers (8-byte global id, or the id in headers) are recognised too.</div></sc-if>
<label style="''' + LAB + '''"><span style="''' + LABT + '''">Authentication</span>''' + SEGCTL('authOpts', 'Registry authentication') + '''</label>
<sc-if value="{{isBasic}}" hint-placeholder-val="{{true}}">
<div style="display:flex;gap:12px"><label style="''' + LAB + ''';flex:1"><span style="''' + LABT + '''">User</span><input class="mono" aria-label="Registry user" value="{{regUser}}" style="''' + INP + '''"></label><label style="''' + LAB + ''';flex:1"><span style="''' + LABT + '''">Password</span><input type="password" aria-label="Registry password" value="registry-secret" style="''' + INP + '''"></label></div>
<button role="checkbox" aria-checked="{{sameSasl}}" onClick="{{toggleSame}}" style="display:flex;align-items:center;gap:9px;margin-top:-4px;border:0;background:transparent;padding:0;color:#e8e8ec;font-size:12.5px">''' + CHK('sameChk') + '''Same user and password as Kafka SASL</button>
</sc-if>
<sc-if value="{{isBearer}}" hint-placeholder-val="{{false}}">
<label style="''' + LAB + '''"><span style="''' + LABT + '''">Token</span><input type="password" aria-label="Bearer token" value="eyJhbGciOiJSUzI1NiJ9.token" style="''' + INP + '''"></label>
<div style="margin-top:-6px;font-size:11.5px;color:#8e8e96">Sent as <span class="mono">Authorization: Bearer …</span> · kept in the system keychain like passwords</div>
</sc-if>
<button role="checkbox" aria-checked="{{brokerCa}}" onClick="{{toggleCa}}" style="display:flex;align-items:center;gap:9px;border:0;background:transparent;padding:0;color:#e8e8ec;font-size:12.5px">''' + CHK('caChk') + '''Trust the brokers’ CA certificate<span class="mono" style="color:#8e8e96;font-size:11.5px">~/certs/beta-ca.pem</span></button>
<div style="display:flex;align-items:flex-start;gap:10px">
<button class="pill" onClick="{{testReg}}" style="''' + PILLBTN + ''';height:32px;flex-shrink:0">⚡ Test registry</button>
<sc-if value="{{hasTest}}" hint-placeholder-val="{{true}}"><div role="status" style="flex:1;min-width:0;display:flex;align-items:flex-start;gap:8px;padding:7px 12px;border-radius:12px;font-size:12px;line-height:17px;background:{{testBg}};color:{{testFg}}"><span style="font-weight:700">{{testIcon}}</span><span>{{testText}}</span></div></sc-if>
</div>
</sc-if>
</div>
</div>
<div style="display:flex;align-items:center;gap:8px;height:36px;padding:0 14px;border-radius:14px;background:rgba(255,255,255,.035);color:#a6a6ae;font-size:12.5px;font-weight:600"><span style="color:#6e6e76;font-size:10px">▸</span>Production safety<div style="flex:1"></div><span style="font-weight:500;color:#8e8e96">Off</span></div>
</div></div>
<div style="flex-shrink:0;display:flex;align-items:center;gap:8px;padding:12px 22px 18px;border-top:1px solid rgba(255,255,255,.06)"><button class="pill" style="''' + PILLBTN + ''';height:34px">🔌 Test connection</button><div style="flex:1"></div><button class="pill" style="height:34px;padding:0 14px;border:0;border-radius:999px;background:transparent;color:#f2f2f5">Cancel</button><button style="height:34px;padding:0 18px;border:0;border-radius:999px;background:#FF1A3C;color:#fff;font-weight:600;box-shadow:0 4px 16px rgba(255,26,60,.35)">Save</button></div>
</div>

<aside aria-label="Wire format" style="width:330px;flex-shrink:0;align-self:center;display:flex;flex-direction:column;gap:12px;padding:16px 18px;border-radius:18px;background:rgba(40,40,46,.72);box-shadow:inset 0 1px 0 rgba(255,255,255,.08),0 16px 40px rgba(0,0,0,.4);font-size:12px;line-height:17px;color:#c8c8ce">
<div style="font-size:13px;font-weight:600;color:#f2f2f5">How a registry message is recognised</div>
<sc-for list="{{wire}}" as="w" hint-placeholder-count="4"><div style="display:flex;flex-direction:column;gap:6px"><span style="font-weight:600;color:#e8e8ec">{{w.title}}</span><div style="display:flex;gap:3px"><sc-for list="{{w.parts}}" as="p" hint-placeholder-count="3"><span style="flex:{{p.flex}};min-width:0;display:flex;flex-direction:column;gap:2px;padding:5px 7px;border-radius:7px;background:{{p.bg}}"><span class="mono" style="font-size:11px;color:#f2f2f5;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">{{p.bytes}}</span><span style="font-size:10px;color:#a6a6ae;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">{{p.what}}</span></span></sc-for></div></div></sc-for>
<div style="color:#8e8e96">Anything else (no 0x00 first byte) is shown as today: text, JSON or hex. Each schema id is fetched once (<span class="mono">GET /schemas/ids/{id}</span>) and cached for the session.</div>
</aside>
</div>
</sc-if>
'''

# ------------------------------------------------------------------ top bar (tabs) shared by browse / messages / produce
TOPBAR = '''<sc-if value="{{notConn}}" hint-placeholder-val="{{false}}">
<div style="height:46px;flex-shrink:0;display:flex;align-items:center;gap:6px;padding:0 10px;border-bottom:1px solid rgba(255,255,255,.06)">
<sc-for list="{{tabs}}" as="t" hint-placeholder-count="2"><button onClick="{{t.go}}" style="display:flex;align-items:center;gap:7px;height:30px;padding:0 12px;border:0;border-radius:999px;background:{{t.bg}};color:{{t.fg}};font-size:12.5px;font-weight:{{t.w}}"><span style="font-size:11px;color:#9a9aa2">{{t.ic}}</span><span class="mono">{{t.label}}</span></button></sc-for>
<div style="width:1px;height:20px;background:rgba(255,255,255,.1);margin:0 4px"></div>
<span style="display:flex;align-items:center;gap:6px;font-size:12.5px"><span style="width:15px;height:15px;border-radius:4px;background:#5b5bd6;display:flex;align-items:center;justify-content:center;font-size:7px;font-weight:700">KF</span>{{srcName}}</span>
<div style="flex:1"></div>
<sc-if value="{{isMsgs}}" hint-placeholder-val="{{false}}"><button style="display:flex;align-items:center;gap:7px;height:30px;padding:0 12px;border:0;border-radius:999px;background:transparent;color:#a6a6ae;font-weight:600"><span style="width:7px;height:7px;border-radius:50%;background:#6e6e76"></span>Follow</button></sc-if>
<sc-if value="{{showProduceBtn}}" hint-placeholder-val="{{false}}"><button onClick="{{goProduce}}" style="display:flex;align-items:center;gap:6px;height:30px;padding:0 13px;border:0;border-radius:999px;background:#FF1A3C;color:#fff;font-weight:600;box-shadow:0 4px 16px rgba(255,26,60,.35)">＋ Produce</button></sc-if>
</div>
</sc-if>
'''

# ------------------------------------------------------------------ scene 2: browse subjects
BROWSE = '''<sc-if value="{{isBrowse}}" hint-placeholder-val="{{false}}">
<sc-if value="{{brOk}}" hint-placeholder-val="{{true}}">
<div style="padding:12px 18px 0;display:flex;align-items:center;gap:8px;flex-wrap:wrap">
<span class="mono" style="font-size:16px;font-weight:600">{{subj.name}}</span>''' + badge('subj.fmt') + '''
<span style="''' + CHIP + '''">{{subj.nver}}</span><span style="''' + CHIP + '''">{{subj.latest}}</span>
<span title="{{subj.compatTip}}" style="''' + CHIP + ''';gap:5px">compatibility <b style="color:#f2f2f5;font-weight:600">{{subj.compat}}</b><span style="color:#8e8e96">{{subj.compatFrom}}</span></span>
<div style="flex:1"></div>
<button class="pill" onClick="{{openTopic}}" style="''' + PILLBTN + '''">≋ Open topic</button>
<button class="pill" onClick="{{copySchema}}" style="''' + PILLBTN + '''">{{copyLabel}}</button>
</div>
<div style="flex:1;min-height:0;display:flex;gap:12px;padding:12px 12px 12px 18px">
<div role="listbox" aria-label="Versions" style="width:200px;flex-shrink:0;display:flex;flex-direction:column;gap:2px;padding:6px;border-radius:14px;background:rgba(40,40,46,.5);overflow:hidden">
<div style="padding:4px 8px 6px;color:#8e8e96;font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:.05em">Versions</div>
<sc-for list="{{versions}}" as="v" hint-placeholder-count="7"><button role="option" aria-selected="{{v.on}}" onClick="{{v.pick}}" style="display:flex;align-items:center;gap:8px;height:30px;padding:0 10px;border:0;border-radius:9px;text-align:left;font-size:12.5px;color:#e8e8ec;background:{{v.bg}};box-shadow:{{v.ring}}"><b style="font-weight:600;width:26px">{{v.v}}</b><span class="mono" style="font-size:11px;color:#8e8e96">id {{v.id}}</span><div style="flex:1"></div><span style="font-size:10.5px;color:{{v.tagFg}}">{{v.tag}}</span></button></sc-for>
<div style="margin-top:auto;padding:8px;font-size:11px;line-height:15px;color:#6e6e76">The registry keeps no dates for versions, only numbers and ids.</div>
</div>
<div style="flex:1;min-width:0;display:flex;flex-direction:column;border-radius:14px;background:rgba(0,0,0,.22);box-shadow:inset 0 0 0 1px rgba(255,255,255,.05);overflow:hidden">
<div style="height:42px;flex-shrink:0;display:flex;align-items:center;gap:10px;padding:0 12px;border-bottom:1px solid rgba(255,255,255,.06)">
''' + SEGCTL('viewOpts', 'Schema view') + '''
<span style="font-size:12px;color:#a6a6ae">{{viewInfo}}</span>
<div style="flex:1"></div>
<sc-if value="{{isDiff}}" hint-placeholder-val="{{false}}"><span style="font-size:12px;color:{{diffSumFg}}">{{diffSum}}</span></sc-if>
<span style="font-size:11.5px;color:#6e6e76">{{langLabel}}</span>
</div>
<div class="mono" style="flex:1;min-height:0;overflow:auto;padding:8px 0;font-size:12.5px;line-height:20px">
<sc-for list="{{code}}" as="ln" hint-placeholder-count="18"><div style="display:flex;white-space:pre;background:{{ln.bg}}"><span style="width:22px;flex-shrink:0;text-align:center;color:{{ln.mfg}}">{{ln.mark}}</span><span style="width:34px;flex-shrink:0;text-align:right;padding-right:14px;box-sizing:border-box;color:#4a4a52;font-size:11.5px">{{ln.n}}</span><sc-for list="{{ln.segs}}" as="s" hint-placeholder-count="5"><span style="color:{{s.c}}">{{s.t}}</span></sc-for></div></sc-for>
</div>
<div style="flex-shrink:0;display:flex;align-items:center;gap:14px;padding:8px 14px;border-top:1px solid rgba(255,255,255,.06);font-size:11.5px;color:#8e8e96"><span>Used by <span class="mono" style="color:#c8c8ce">{{subj.usedBy}}</span></span><span>References <span class="mono" style="color:#c8c8ce">{{subj.refs}}</span></span><div style="flex:1"></div><span>Read-only here · no register / delete</span></div>
</div>
</div>
</sc-if>
<sc-if value="{{brMsg}}" hint-placeholder-val="{{false}}">
<div style="flex:1;display:flex;align-items:center;justify-content:center">
<div role="{{brRole}}" style="width:460px;display:flex;flex-direction:column;align-items:center;gap:8px;text-align:center">
<sc-if value="{{brSpin}}" hint-placeholder-val="{{false}}"><span aria-hidden="true" style="width:20px;height:20px;border-radius:50%;border:2px solid rgba(255,255,255,.15);border-top-color:#f2f2f5"></span></sc-if>
<sc-if value="{{brIcon}}" hint-placeholder-val="{{true}}"><span aria-hidden="true" style="width:34px;height:34px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-weight:700;background:{{brIconBg}};color:{{brIconFg}}">{{brIcon}}</span></sc-if>
<div style="font-size:14px;font-weight:600">{{brTitle}}</div>
<div style="font-size:12.5px;color:#a6a6ae;line-height:19px">{{brSub}}</div>
<sc-if value="{{brErr}}" hint-placeholder-val="{{false}}"><div class="mono" style="max-width:100%;padding:8px 12px;border-radius:10px;background:rgba(255,69,58,.12);color:#ff8f87;font-size:11.5px;line-height:17px;text-align:left">{{brErr}}</div></sc-if>
<div style="display:flex;gap:8px;margin-top:4px"><sc-for list="{{brBtns}}" as="b" hint-placeholder-count="2"><button class="pill" onClick="{{b.go}}" style="''' + PILLBTN + ''';background:{{b.bg}};color:{{b.fg}};font-weight:{{b.w}}">{{b.label}}</button></sc-for></div>
</div>
</div>
</sc-if>
</sc-if>
'''

# ------------------------------------------------------------------ scene 3: messages (topic tab with decoding)
MSGS = '''<sc-if value="{{isMsgs}}" hint-placeholder-val="{{false}}">
<div style="padding:10px 18px 0;display:flex;align-items:center;gap:8px;flex-wrap:wrap">
<span class="mono" style="font-size:16px;font-weight:600">payment-confirmed</span>
<span style="''' + CHIP + '''">12 partitions</span><span style="''' + CHIP + '''">RF 3</span><span style="''' + CHIP + '''">2,481,906 messages</span><span style="''' + CHIP + '''">retention 7d · delete</span>
<button class="pill" onClick="{{goBrowse}}" title="Open the subject" style="''' + CHIP + ''';border:0;gap:5px;background:rgba(91,141,239,.16);color:#8fb4ff">value · Avro · payment-confirmed-value ›</button>
<span style="''' + CHIP + '''">key · string</span>
</div>
<div style="padding:10px 18px 8px;display:flex;align-items:center;gap:8px">
<div style="display:flex;padding:3px;border-radius:999px;background:rgba(118,118,128,.2)"><span style="height:26px;padding:0 12px;border-radius:999px;display:flex;align-items:center;font-size:12px;font-weight:600;background:rgba(255,255,255,.16)">Latest</span><span style="height:26px;padding:0 12px;display:flex;align-items:center;font-size:12px;color:#9a9aa2">Earliest</span><span style="height:26px;padding:0 10px;display:flex;align-items:center;font-size:12px;color:#9a9aa2">Timestamp</span><span style="height:26px;padding:0 10px;display:flex;align-items:center;font-size:12px;color:#9a9aa2">Offset</span></div>
<span style="''' + PILLBTN + ''';display:flex;align-items:center;height:32px">Partition: All ▾</span>
<label style="display:flex;align-items:center;gap:6px;width:120px;height:32px;padding:0 12px;border-radius:999px;background:rgba(118,118,128,.24);color:#9a9aa2;font-size:12px">value<input aria-label="Value contains" value="EUR" style="border:0;background:transparent;outline:0;font:inherit;width:100%;color:#f2f2f5"></label>
<div style="width:1px;height:20px;background:rgba(255,255,255,.1)"></div>
<span style="font-size:12px;color:#8e8e96">Show</span>''' + SEGN('decodeOpts', 'Value display') + '''
<button role="switch" aria-checked="{{asCols}}" onClick="{{toggleCols}}" style="display:flex;align-items:center;gap:7px;height:28px;padding:0 6px;border:0;background:transparent;color:#e8e8ec;font-size:12px;white-space:nowrap;opacity:{{colsOp}}">''' + SW('colsSw') + '''Fields as columns</button>
<div style="flex:1"></div><span style="color:#8e8e96;font-size:12px;white-space:nowrap">{{status}}</span>
</div>
<sc-if value="{{banner}}" hint-placeholder-val="{{false}}"><div role="alert" style="margin:0 18px 8px;display:flex;align-items:center;gap:10px;padding:8px 12px;border-radius:12px;background:rgba(255,159,10,.12);box-shadow:inset 0 0 0 1px rgba(255,159,10,.25);font-size:12px;color:#ffc56b"><b>!</b><span style="flex:1;color:#e8e8ec">{{banner}}</span><button class="pill" onClick="{{retry}}" style="''' + PILLBTN + ''';height:24px">Retry</button><button class="pill" onClick="{{goConn}}" style="''' + PILLBTN + ''';height:24px">Edit connection…</button></div></sc-if>
<div style="flex:1;min-height:0;display:flex;gap:12px;padding:0 12px 12px 18px">
<div style="flex:1;min-width:0;overflow:hidden;font-variant-numeric:tabular-nums">
<div style="display:grid;grid-template-columns:{{gcols}};column-gap:8px;height:30px;align-items:center;color:#8e8e96;font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:.04em"><sc-for list="{{gheads}}" as="g" hint-placeholder-count="6"><span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-align:{{g.al}};text-transform:{{g.tt}};color:{{g.fg}}">{{g.t}}</span></sc-for></div>
<sc-for list="{{msgs}}" as="m" hint-placeholder-count="11">
<div class="tr" onClick="{{m.pick}}" style="display:grid;grid-template-columns:{{gcols}};column-gap:8px;height:32px;align-items:center;border-radius:9px;cursor:pointer;background:{{m.bg}};box-shadow:{{m.ring}};font-size:12.5px;color:#e8e8ec">
<span class="mono" style="color:#a6a6ae">{{m.p}}</span><span class="mono">{{m.o}}</span><span style="color:#a6a6ae;white-space:nowrap">{{m.t}}</span><span class="mono" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:{{m.kfg}}">{{m.k}}</span>
<sc-for list="{{m.cells}}" as="c" hint-placeholder-count="2"><span class="mono" style="grid-column:{{c.span}};display:flex;align-items:center;gap:7px;min-width:0;overflow:hidden;white-space:nowrap;justify-content:{{c.j}};color:{{c.fg}}"><sc-if value="{{c.hasBadge}}" hint-placeholder-val="{{true}}">''' + badge('c.b') + '''</sc-if><span style="overflow:hidden;text-overflow:ellipsis">{{c.v}}</span></span></sc-for>
</div>
</sc-for>
</div>
<aside aria-label="Message detail" style="width:350px;flex-shrink:0;border-radius:16px;background:rgba(40,40,46,.55);box-shadow:inset 0 1px 0 rgba(255,255,255,.08),inset 0 0 0 .5px rgba(255,255,255,.07);display:flex;flex-direction:column;overflow:hidden">
<div style="padding:12px 14px 8px;display:flex;align-items:center;gap:8px"><span style="font-weight:600">Message</span><span class="mono" style="color:#8e8e96;font-size:12px">p{{cur.p}} · #{{cur.o}}</span><div style="flex:1"></div><button class="pill" style="''' + PILLBTN + ''';height:26px">Copy</button><button class="pill" onClick="{{resend}}" style="''' + PILLBTN + ''';height:26px">Resend…</button></div>
<div style="padding:0 14px;display:grid;grid-template-columns:78px minmax(0,1fr);row-gap:5px;font-size:12px"><span style="color:#8e8e96">Timestamp</span><span>{{cur.tfull}}</span><span style="color:#8e8e96">Key</span><span class="mono">{{cur.k}}</span><span style="color:#8e8e96">Size</span><span>{{cur.size}}</span><span style="color:#8e8e96">Schema</span><span style="display:flex;gap:6px;align-items:center;min-width:0"><span class="mono" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:{{cur.schemaFg}}">{{cur.schema}}</span><sc-if value="{{cur.canOpen}}" hint-placeholder-val="{{true}}"><button onClick="{{goBrowse}}" style="border:0;background:none;padding:0;color:#ff7088;font-weight:600;font-size:12px;white-space:nowrap">Open ›</button></sc-if></span></div>
<sc-if value="{{cur.hasWire}}" hint-placeholder-val="{{true}}"><div style="display:flex;gap:3px;margin:10px 14px 0"><sc-for list="{{cur.wire}}" as="p" hint-placeholder-count="3"><span style="flex:{{p.flex}};min-width:0;display:flex;flex-direction:column;gap:1px;padding:4px 7px;border-radius:7px;background:{{p.bg}}"><span class="mono" style="font-size:10.5px;color:#f2f2f5;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">{{p.bytes}}</span><span style="font-size:10px;color:#a6a6ae;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">{{p.what}}</span></span></sc-for></div></sc-if>
<sc-if value="{{cur.reason}}" hint-placeholder-val="{{false}}"><div role="note" style="margin:10px 14px 0;padding:8px 10px;border-radius:10px;font-size:11.5px;line-height:16px;background:{{cur.reasonBg}};color:{{cur.reasonFg}}">{{cur.reason}}</div></sc-if>
<div style="''' + SEC + ''';display:flex;align-items:center;padding-top:10px">{{cur.valHead}}<div style="flex:1"></div><sc-if value="{{cur.hasToggle}}" hint-placeholder-val="{{true}}">''' + SEGCTL('detailOpts', 'Value view') + '''</sc-if></div>
<pre class="mono" style="margin:0 12px 12px;flex:1;min-height:0;overflow:hidden;padding:10px 12px;border-radius:12px;background:rgba(0,0,0,.25);font-size:11.5px;line-height:18px;white-space:pre"><sc-for list="{{cur.lines}}" as="ln" hint-placeholder-count="10"><div><sc-for list="{{ln}}" as="s" hint-placeholder-count="4"><span style="color:{{s.c}}">{{s.t}}</span></sc-for></div></sc-for></pre>
</aside>
</div>
</sc-if>
'''

# ------------------------------------------------------------------ scene 4: produce with schema
PRODUCE = '''<sc-if value="{{isProduce}}" hint-placeholder-val="{{false}}">
<div style="flex:1;position:relative">
<div style="position:absolute;inset:0;background:rgba(6,6,10,.42);display:flex;align-items:center;justify-content:center">
<div role="dialog" aria-modal="true" aria-label="Produce message" style="width:620px;display:flex;flex-direction:column;border-radius:22px;background:rgba(38,38,44,.94);box-shadow:inset 0 1px 0 rgba(255,255,255,.12),inset 0 0 0 .5px rgba(255,255,255,.09),0 30px 80px rgba(0,0,0,.6)">
<div style="display:flex;align-items:center;gap:10px;padding:16px 20px 6px"><span style="font-size:16px;font-weight:600">Produce message</span><span class="mono" style="color:#8e8e96">→ payment-confirmed</span><span style="height:18px;padding:0 7px;border-radius:999px;display:flex;align-items:center;font-size:10px;font-weight:700;color:{{srcChipFg}};background:{{srcChipBg}}">{{srcName}}</span><div style="flex:1"></div><button aria-label="Close" style="border:0;background:transparent;color:#9a9aa2;font-size:18px">×</button></div>
<div style="display:grid;grid-template-columns:1fr 120px;gap:10px;padding:6px 20px">
<label style="display:flex;flex-direction:column;gap:5px;font-size:12px;color:#9a9aa2">Key · plain text<input class="mono" aria-label="Key" value="pay_92a0" style="''' + INP + '''"></label>
<label style="display:flex;flex-direction:column;gap:5px;font-size:12px;color:#9a9aa2">Partition<input aria-label="Partition" value="auto" style="''' + INP + '''"></label>
</div>
<div style="display:flex;align-items:center;gap:8px;padding:4px 20px 0;font-size:12px;color:#9a9aa2">Headers<span style="color:#6e6e76">none</span><button class="pill" style="''' + PILLBTN + ''';height:24px;font-size:11.5px">+ Header</button></div>
<div style="display:flex;align-items:center;gap:8px;padding:10px 20px 0;font-size:12px;color:#9a9aa2">Value''' + SEGCTL('valModeOpts', 'Value mode') + '''<div style="flex:1"></div><span style="color:{{hintFg}}">{{hint}}</span></div>
<sc-if value="{{useSchema}}" hint-placeholder-val="{{true}}">
<div style="display:flex;align-items:center;gap:8px;padding:8px 20px 0">
<span class="mono" style="''' + PILLBTN + ''';display:flex;align-items:center;gap:6px;height:30px">payment-confirmed-value <span style="color:#6e6e76;font-size:9px">▾</span></span>
<span style="''' + PILLBTN + ''';display:flex;align-items:center;gap:6px;height:30px">v7 · latest <span style="color:#6e6e76;font-size:9px">▾</span></span>
<span style="height:20px;padding:0 8px;border-radius:999px;display:inline-flex;align-items:center;font-size:11px;font-weight:600;color:#8fb4ff;background:rgba(91,141,239,.16)">Avro · id 1043</span>
<div style="flex:1"></div>
<button class="pill" onClick="{{insertTpl}}" style="''' + PILLBTN + ''';height:28px">Insert template</button>
</div>
</sc-if>
<div class="mono" style="margin:8px 20px 0;padding:8px 0;border-radius:14px;background:rgba(0,0,0,.28);font-size:12px;line-height:20px">
<sc-for list="{{ed}}" as="ln" hint-placeholder-count="9"><div style="display:flex;white-space:pre;background:{{ln.bg}}"><span style="width:18px;flex-shrink:0;text-align:center;color:#ff8f87;font-size:10px">{{ln.mark}}</span><span style="width:24px;flex-shrink:0;text-align:right;padding-right:10px;color:#4a4a52;font-size:11px">{{ln.n}}</span><sc-for list="{{ln.segs}}" as="s" hint-placeholder-count="4"><span style="color:{{s.c}};text-decoration:{{s.u}};text-decoration-color:#ff453a;text-underline-offset:3px">{{s.t}}</span></sc-for></div><sc-if value="{{ln.err}}" hint-placeholder-val="{{false}}"><div style="padding:1px 12px 3px 52px;font-family:Inter,sans-serif;font-size:11.5px;color:#ff8f87;white-space:normal">{{ln.err}}</div></sc-if></sc-for>
</div>
<sc-if value="{{useSchema}}" hint-placeholder-val="{{true}}"><div style="margin:8px 20px 0;font-size:11.5px;line-height:17px;color:#8e8e96">{{encNote}}</div></sc-if>
<sc-if value="{{sendErr}}" hint-placeholder-val="{{false}}"><div role="alert" style="margin:8px 20px 0;font-size:12px;color:#ff8f87">{{sendErr}}</div></sc-if>
<div style="display:flex;align-items:center;gap:8px;padding:14px 20px 18px"><label style="display:flex;align-items:center;gap:7px;font-size:12px;color:#c8c8ce"><input type="checkbox" style="accent-color:#FF1A3C;margin:0">Keep open after send</label><div style="flex:1"></div><button style="height:34px;padding:0 14px;border:0;border-radius:999px;background:transparent;color:#f2f2f5">Cancel</button><button onClick="{{send}}" style="height:34px;padding:0 18px;border:0;border-radius:999px;background:{{sendBg}};color:{{sendFg}};font-weight:600">➤ Send</button></div>
</div>
</div>
<sc-if value="{{confirm}}" hint-placeholder-val="{{false}}">
<div style="position:absolute;inset:0;background:rgba(6,6,10,.5);display:flex;align-items:center;justify-content:center">
<div role="alertdialog" aria-label="Produce on production" style="width:480px;padding:18px 20px;display:flex;flex-direction:column;gap:10px;''' + POP + ''';border-radius:18px;box-shadow:inset 0 0 0 1px rgba(255,69,58,.5),0 24px 70px rgba(0,0,0,.6)">
<div style="display:flex;align-items:center;gap:10px"><span style="width:26px;height:26px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-weight:700;background:#ff453a;color:#fff">!</span><span style="font-size:15px;font-weight:600">Produce to payment-confirmed on production?</span></div>
<div style="display:grid;grid-template-columns:110px minmax(0,1fr);row-gap:6px;font-size:12.5px"><sc-for list="{{cRows}}" as="r" hint-placeholder-count="5"><span style="color:#8e8e96">{{r.k}}</span><span class="mono" style="color:{{r.fg}};font-size:12px">{{r.v}}</span></sc-for></div>
<div class="mono" style="padding:8px 10px;border-radius:10px;background:rgba(0,0,0,.3);font-size:11.5px;line-height:17px;color:#d8d8de;white-space:pre-wrap">produce payment-confirmed key=pay_92a0 value=&lt;Avro, schema id 1043, 64 B&gt;</div>
<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:2px"><button class="pill" onClick="{{cCancel}}" style="''' + PILLBTN + ''';height:32px;padding:0 14px">Cancel</button><button onClick="{{cSend}}" style="height:32px;padding:0 16px;border:0;border-radius:999px;background:#ff453a;color:#fff;font-weight:600;font-size:12.5px">Send</button></div>
</div>
</div>
</sc-if>
<sc-if value="{{sentToast}}" hint-placeholder-val="{{false}}"><div role="status" style="position:absolute;left:50%;bottom:18px;transform:translateX(-50%);display:flex;align-items:center;gap:8px;padding:10px 16px;border-radius:999px;background:rgba(48,48,54,.92);box-shadow:inset 0 1px 0 rgba(255,255,255,.1),0 10px 30px rgba(0,0,0,.5);font-size:12.5px"><span style="color:#6ee08f">✓</span>{{sentToast}}</div></sc-if>
</div>
</sc-if>
'''

MAIN = HEADER + CONN + TOPBAR + BROWSE + MSGS + PRODUCE + SECTION_CLOSE

JS = r'''class Component extends DCLogic {
  constructor(p) {
    super(p);
    this.state = { scene: 'conn', api: 'confluent', auth: 'basic', regOn: true, sameSasl: false, brokerCa: true, test: 'ok',
      subj: 'payment-confirmed-value', ver: 7, view: 'schema', brState: 'ok', copied: false,
      reg: 'ok', decode: 'decoded', asCols: false, sel: 0, dview: 'decoded',
      valid: 'errors', valMode: 'schema', src: 'beta', confirm: false, sent: '', sendErr: '' };
  }
''' + JS_KIT + r'''
  // ---------------------------------------------------------------- syntax tint (JSON / Avro / JSON Schema / proto)
  tint(line, lang) {
    const out = []; let m;
    if (lang === 'proto') {
      const KW = /^(syntax|package|import|message|enum|repeated|optional|oneof|map|reserved|option)$/;
      const TY = /^(string|int32|int64|uint32|uint64|bool|double|float|bytes|google\.protobuf\.Timestamp)$/;
      const re = /(\/\/.*$)|("(?:[^"\\]|\\.)*")|(\b\d+\b)|([A-Za-z_][A-Za-z0-9_.]*)|(\s+)|(.)/g;
      while ((m = re.exec(line))) {
        let c = '#ececf0';
        if (m[1]) c = '#6e6e76'; else if (m[2]) c = '#8fd9a8'; else if (m[3]) c = '#ffc56b';
        else if (m[4] && KW.test(m[4])) c = '#ff7088'; else if (m[4] && TY.test(m[4])) c = '#8fb4ff'; else if (m[6]) c = '#a6a6ae';
        out.push({ t: m[0], c, u: 'none' });
      }
      return out;
    }
    const re = /("(?:[^"\\]|\\.)*")(?=\s*:)|("(?:[^"\\]|\\.)*")|(-?\d+(?:\.\d+)?)|(true|false|null)|(\s+)|(.)/g;
    while ((m = re.exec(line))) {
      let c = '#ececf0';
      if (m[1]) c = '#8fb4ff'; else if (m[2]) c = '#8fd9a8'; else if (m[3]) c = '#ffc56b'; else if (m[4]) c = '#ff7088'; else if (m[6]) c = '#a6a6ae';
      out.push({ t: m[0], c, u: 'none' });
    }
    return out;
  }
  // line diff (LCS) → [{op:' '|'+'|'-', t}]
  diff(a, b) {
    const n = a.length, k = b.length, L = [];
    for (let i = 0; i <= n; i++) { L.push(new Array(k + 1).fill(0)); }
    for (let i = n - 1; i >= 0; i--) for (let j = k - 1; j >= 0; j--) L[i][j] = a[i] === b[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
    const out = []; let i = 0, j = 0;
    while (i < n && j < k) {
      if (a[i] === b[j]) { out.push({ op: ' ', t: a[i] }); i++; j++; }
      else if (L[i + 1][j] >= L[i][j + 1]) { out.push({ op: '-', t: a[i] }); i++; }
      else { out.push({ op: '+', t: b[j] }); j++; }
    }
    while (i < n) out.push({ op: '-', t: a[i++] });
    while (j < k) out.push({ op: '+', t: b[j++] });
    return out;
  }
  // ---------------------------------------------------------------- registry data
  subjects() {
    const avroBase = (withRisk, doc) => [
      '{',
      '  "type": "record",',
      '  "name": "PaymentConfirmed",',
      '  "namespace": "pay.events",',
      '  "doc": "' + doc + '",',
      '  "fields": [',
      '    { "name": "payment_id", "type": "string" },',
      '    { "name": "order_id", "type": "string" },',
      '    { "name": "amount",',
      '      "type": { "type": "bytes", "logicalType": "decimal", "precision": 12, "scale": 2 } },',
      '    { "name": "currency",',
      '      "type": { "type": "enum", "name": "Currency", "symbols": ["EUR", "USD", "GBP"] } },',
      '    { "name": "method", "type": "string" },',
      '    { "name": "confirmed_at",',
      withRisk ? '      "type": { "type": "long", "logicalType": "timestamp-millis" } },' : '      "type": { "type": "long", "logicalType": "timestamp-millis" } }',
    ].concat(withRisk ? ['    { "name": "risk_score", "type": ["null", "double"], "default": null }'] : []).concat(['  ]', '}']);
    const proto = (v3) => ['syntax = "proto3";', 'package pay.events;', '', 'import "google/protobuf/timestamp.proto";', '', 'message RefundEvent {', '  string refund_id = 1;', '  string payment_id = 2;', '  int64 amount_minor = 3;   // cents', '  string currency = 4;', '  Reason reason = 5;', '  google.protobuf.Timestamp created_at = 6;']
      .concat(v3 ? ['  string requested_by = 7;'] : []).concat(['', '  enum Reason {', '    REASON_UNSPECIFIED = 0;', '    CUSTOMER_REQUEST = 1;', '    DUPLICATE = 2;', '    FRAUD = 3;'], v3 ? ['    CHARGEBACK = 4;'] : [], ['  }', '}']);
    const js = (v12) => ['{', '  "$schema": "https://json-schema.org/draft/2020-12/schema",', '  "title": "CheckoutCreated",', '  "type": "object",', '  "required": ["checkout_id", "cart_total", "currency"],', '  "properties": {', '    "checkout_id": { "type": "string", "format": "uuid" },', '    "customer_id": { "type": ["string", "null"] },', '    "cart_total": { "type": "number", "minimum": 0 },', '    "currency": { "enum": ["EUR", "USD", "GBP"] },', v12 ? '    "items": { "type": "integer", "minimum": 1 },' : '    "items": { "type": "integer", "minimum": 1 }']
      .concat(v12 ? ['    "channel": { "enum": ["web", "ios", "android"] }'] : []).concat(['  },', '  "additionalProperties": false', '}']);
    const inv = ['{', '  "type": "record",', '  "name": "InvoiceIssued",', '  "namespace": "billing.events",', '  "fields": [', '    { "name": "invoice_id", "type": "string" },', '    { "name": "customer_id", "type": "string" },', '    { "name": "total", "type": { "type": "bytes", "logicalType": "decimal", "precision": 12, "scale": 2 } },', '    { "name": "due_date", "type": { "type": "int", "logicalType": "date" } }', '  ]', '}'];
    return {
      'payment-confirmed-value': { fmt: 'Avro', lang: 'json', n: 7, ids: [612, 640, 701, 788, 912, 988, 1043], compat: 'BACKWARD', from: 'subject', topic: 'payment-confirmed (value)', refs: 'none',
        latest: avroBase(true, 'Emitted once a payment is captured.'), prev: avroBase(false, 'Emitted when a payment is captured.') },
      'payment-confirmed-key': { fmt: 'Avro', lang: 'json', n: 1, ids: [611], compat: 'BACKWARD', from: 'global', topic: 'payment-confirmed (key) · unused, keys are plain strings', refs: 'none', latest: ['"string"'], prev: ['"string"'] },
      'refund-events-value': { fmt: 'Protobuf', lang: 'proto', n: 3, ids: [705, 866, 1012], compat: 'FULL', from: 'subject', topic: 'refund-events (value)', refs: 'google/protobuf/timestamp.proto', latest: proto(true), prev: proto(false) },
      'checkout-created-value': { fmt: 'JSON Schema', lang: 'json', n: 12, ids: [300, 344, 380, 412, 455, 497, 530, 602, 655, 742, 871, 1101], compat: 'BACKWARD_TRANSITIVE', from: 'subject', topic: 'checkout-created (value)', refs: 'none', latest: js(true), prev: js(false) },
      'invoice-issued-value': { fmt: 'Avro', lang: 'json', n: 2, ids: [520, 777], compat: 'BACKWARD', from: 'global', topic: 'invoice-issued (value)', refs: 'none', latest: inv, prev: inv.filter(l => l.indexOf('due_date') < 0).map(l => l.replace('"scale": 2 } },', '"scale": 2 } }')) }
    };
  }
  fmtBadge(fmt) {
    if (fmt === 'Avro') return { t: 'Avro', fg: '#8fb4ff', bg: 'rgba(91,141,239,.16)' };
    if (fmt === 'Protobuf') return { t: 'Protobuf', fg: '#8fd9a8', bg: 'rgba(48,209,88,.14)' };
    return { t: 'JSON Schema', fg: '#ffc56b', bg: 'rgba(255,159,10,.15)' };
  }
  // ---------------------------------------------------------------- explorer
  ktree() {
    const st = this.state, t = [];
    const go = (patch) => () => this.setState(Object.assign({ copied: false, confirm: false, sent: '', sendErr: '' }, patch));
    const row = (d, o) => t.push(Object.assign({ chev: '', meta: '', mc: '#6e6e76', ic: '', ibg: 'transparent', ifg: '#8e8e96', ls: '', click: null, tip: '' }, o, { indent: d * 12, style: 'display:flex;align-items:center;height:22px;padding:0 8px;border-radius:7px;font-size:12.5px;cursor:pointer;' + (o.sel ? 'background:rgba(255,255,255,.12);box-shadow:inset 0 0 0 1px rgba(255,255,255,.14);' : '') }));
    const grp = (n, c) => row(0, { chev: '▾', label: n, meta: c, ls: 'color:#9a9aa2;font-weight:600;font-size:11px;text-transform:uppercase;letter-spacing:.05em' });
    const browse = st.scene === 'browse';
    grp('Streaming', '2');
    row(1, { chev: '▾', ic: 'KF', ibg: '#5b5bd6', ifg: '#fff', label: 'Beta Kafka', meta: '● 3 brokers', mc: '#6ee08f', click: go({ scene: 'conn' }), tip: 'Edit connection' });
    row(2, { chev: browse ? '▸' : '▾', ic: '≋', label: 'Topics', meta: '24' });
    if (!browse) {
      [['checkout-created', '6p'], ['invoice-issued', '3p'], ['payment-confirmed', '12p'], ['payment-failed', '6p'], ['refund-events', '6p']].forEach(x => row(3, { ic: '≋', label: x[0], meta: x[1], sel: x[0] === 'payment-confirmed', click: x[0] === 'payment-confirmed' ? go({ scene: 'msgs' }) : null }));
      row(3, { label: '+ 19 more…', ls: 'color:#8e8e96' });
    }
    const subs = this.subjects();
    const bs = st.brState;
    const schemaMeta = !st.regOn || bs === 'none' ? 'not set up' : bs === 'down' ? 'unreachable' : bs === 'loading' ? 'loading…' : bs === 'empty' ? '0' : '9 subjects';
    row(2, { chev: browse ? '▾' : '▸', ic: '{}', label: 'Schemas', meta: schemaMeta, mc: bs === 'down' ? '#ff8f87' : '#6e6e76', click: go({ scene: 'browse' }), tip: 'Subjects in the schema registry' });
    if (browse) {
      if (!st.regOn || bs === 'none') row(3, { label: 'Set up schema registry…', ls: 'color:#ff7088;font-weight:600', click: go({ scene: 'conn', regOn: true, brState: 'ok' }) });
      else if (bs === 'down') row(3, { label: 'Couldn’t reach the registry · Retry', ls: 'color:#ff8f87', click: go({ brState: 'ok' }) });
      else if (bs === 'loading') row(3, { label: 'Loading subjects…', ls: 'color:#8e8e96' });
      else if (bs === 'empty') row(3, { label: 'No subjects yet', ls: 'color:#8e8e96' });
      else {
        Object.keys(subs).sort().forEach(k => {
          const s = subs[k], b = this.fmtBadge(s.fmt);
          row(3, { ic: s.fmt === 'Avro' ? 'AV' : s.fmt === 'Protobuf' ? 'PB' : 'JS', ibg: b.bg, ifg: b.fg, label: k, meta: 'v' + s.n, sel: st.subj === k, click: go({ subj: k, ver: s.n, view: 'schema' }), tip: k + ' — ' + s.fmt + ' · ' + s.n + ' versions' });
        });
        row(3, { label: '+ 4 more…', ls: 'color:#8e8e96' });
      }
    }
    row(2, { chev: '▸', ic: '◎', label: 'Consumer groups', meta: '8' });
    row(2, { chev: '▸', ic: '▤', label: 'Brokers', meta: '3' });
    row(1, { chev: '▸', ic: 'KF', ibg: '#5b5bd6', ifg: '#fff', label: 'Local Redpanda' });
    grp('Production', '2');
    row(1, { chev: '▸', ic: 'PG', ibg: '#3b6fd8', ifg: '#fff', label: 'Payment Production', meta: 'Prod', mc: '#ff7088' });
    row(1, { chev: '▸', ic: 'KF', ibg: '#5b5bd6', ifg: '#fff', label: 'Payment Events', meta: 'Prod', mc: '#ff7088' });
    return t;
  }
  // ---------------------------------------------------------------- messages
  messages() {
    const v7 = (pid, oid, amt, cur, meth, at, risk) => ({ payment_id: pid, order_id: oid, amount: amt, currency: cur, method: meth, confirmed_at: at, risk_score: risk });
    return [
      { p: 7, o: '48,213', t: '14:02:11.204', k: 'pay_91f2', kind: 'ok', ver: 7, v: v7('pay_91f2', 'ord_88213', '129.90', 'EUR', 'card', '2026-12-08T14:02:11.198Z', 0.12), size: '71 B', hex: '00 00 00 04 13 10 70 61 79 5f 39 31 66 32 12 6f' },
      { p: 3, o: '51,077', t: '14:02:10.871', k: 'pay_91f1', kind: 'ok', ver: 7, v: v7('pay_91f1', 'ord_88212', '42.00', 'EUR', 'sepa', '2026-12-08T14:02:10.866Z', null), size: '63 B', hex: '00 00 00 04 13 10 70 61 79 5f 39 31 66 31 12 6f' },
      { p: 11, o: '47,902', t: '14:02:09.533', k: 'pay_91ee', kind: 'ok', ver: 6, v: { payment_id: 'pay_91ee', order_id: 'ord_88207', amount: '310.15', currency: 'EUR', method: 'card', confirmed_at: '2026-12-08T14:02:09.530Z' }, size: '61 B', hex: '00 00 00 03 dc 10 70 61 79 5f 39 31 65 65 12 6f' },
      { p: 0, o: '50,318', t: '14:02:08.020', k: 'pay_91ec', kind: 'unknown', size: '74 B', hex: '00 00 00 08 a2 10 70 61 79 5f 39 31 65 63 12 6f' },
      { p: 5, o: '49,640', t: '14:02:07.418', k: 'pay_91eb', kind: 'ok', ver: 7, v: v7('pay_91eb', 'ord_88203', '18.40', 'EUR', 'paypal', '2026-12-08T14:02:07.411Z', 0.71), size: '71 B', hex: '00 00 00 04 13 10 70 61 79 5f 39 31 65 62 12 6f' },
      { p: 9, o: '48,955', t: '14:02:06.902', k: 'pay_91e9', kind: 'plain', size: '138 B', json: { payment_id: 'pay_91e9', order_id: 'ord_88201', amount: 77.0, currency: 'EUR', source: 'backfill-script' } },
      { p: 2, o: '50,002', t: '14:02:05.115', k: 'pay_91e8', kind: 'ok', ver: 7, v: v7('pay_91e8', 'ord_88199', '64.90', 'EUR', 'card', '2026-12-08T14:02:05.109Z', 0.05), size: '71 B', hex: '00 00 00 04 13 10 70 61 79 5f 39 31 65 38 12 6f' },
      { p: 1, o: '49,771', t: '14:02:04.660', k: 'pay_91e2', kind: 'tomb', size: '0 B' },
      { p: 6, o: '48,409', t: '14:02:03.297', k: 'pay_91e0', kind: 'bad', size: '41 B', hex: '00 00 00 04 13 10 70 61 79 5f 39 31 65 30 12 6f' },
      { p: 4, o: '51,236', t: '14:02:02.844', k: 'pay_91df', kind: 'ok', ver: 7, v: v7('pay_91df', 'ord_88194', '99.99', 'EUR', 'card', '2026-12-08T14:02:02.840Z', 0.33), size: '71 B', hex: '00 00 00 04 13 10 70 61 79 5f 39 31 64 66 12 6f' },
      { p: 8, o: '47,388', t: '14:02:01.512', k: 'pay_91dc', kind: 'ok', ver: 7, v: v7('pay_91dc', 'ord_88190', '245.80', 'EUR', 'card', '2026-12-08T14:02:01.507Z', 0.18), size: '72 B', hex: '00 00 00 04 13 10 70 61 79 5f 39 31 64 63 12 6f' }
    ];
  }
  // How a message shows, given registry state and the Decoded / Raw choice.
  shown(m) {
    const st = this.state;
    const raw = st.decode === 'raw';
    const down = st.reg === 'down';
    const B = (t, tone) => ({ t, fg: tone === 'ok' ? '#8fb4ff' : tone === 'warn' ? '#ffc56b' : tone === 'bad' ? '#ff8f87' : '#a6a6ae', bg: tone === 'ok' ? 'rgba(91,141,239,.16)' : tone === 'warn' ? 'rgba(255,159,10,.15)' : tone === 'bad' ? 'rgba(255,69,58,.14)' : 'rgba(142,142,150,.18)' });
    if (m.kind === 'tomb') return { state: 'tomb', badge: null, text: '∅ tombstone', fg: '#6e6e76' };
    if (m.kind === 'plain') return { state: 'plain', badge: B('JSON', 'muted'), text: JSON.stringify(m.json), fg: '#c8c8ce' };
    const hexText = '0x' + m.hex.replace(/ /g, '') + '…';
    if (raw) return { state: 'raw', badge: B('raw', 'muted'), text: hexText, fg: '#a6a6ae' };
    if (m.kind === 'unknown') return { state: 'unknown', badge: B('raw · id 2210?', 'warn'), text: hexText, fg: '#a6a6ae' };
    if (down) return { state: 'down', badge: B('raw · registry offline', 'warn'), text: hexText, fg: '#a6a6ae' };
    if (m.kind === 'bad') return { state: 'bad', badge: B('raw · decode error', 'bad'), text: hexText, fg: '#a6a6ae' };
    return { state: 'ok', badge: B('Avro · v' + m.ver, 'ok'), text: JSON.stringify(m.v), fg: '#c8c8ce' };
  }
  jsonLines(obj) { return JSON.stringify(obj, null, 2).split('\n').map(l => this.tint(l, 'json')); }
  hexLines(hex, n) {
    const bytes = hex.split(' ');
    while (bytes.length < n) bytes.push(((bytes.length * 37 + 11) % 256).toString(16).padStart(2, '0'));
    const out = [];
    for (let i = 0; i < n; i += 8) {
      const chunk = bytes.slice(i, i + 8);
      const ascii = chunk.map(b => { const c = parseInt(b, 16); return c >= 32 && c < 127 ? String.fromCharCode(c) : '.'; }).join('');
      out.push([{ t: i.toString(16).padStart(4, '0') + '  ', c: '#55555d' }, { t: chunk.join(' ').padEnd(24, ' '), c: i === 0 ? '#ffc56b' : '#d8d8de' }, { t: ' |' + ascii + '|', c: '#6e6e76' }]);
    }
    return out;
  }
  wireParts(id, idHex, body, what) {
    return [
      { bytes: '00', what: 'magic', flex: '0 0 52px', bg: 'rgba(255,26,60,.18)' },
      { bytes: idHex, what: 'schema id ' + id, flex: '0 0 104px', bg: 'rgba(255,159,10,.16)' },
      { bytes: body, what: what, flex: '1', bg: 'rgba(91,141,239,.16)' }
    ];
  }
  // ---------------------------------------------------------------- produce editor
  editorLines() {
    const st = this.state;
    const plain = st.valMode === 'plain';
    const bad = st.valid === 'errors' && !plain;
    const L = bad ? [
      ['{', 'order_id is required (string, no default)'],
      ['  "payment_id": "pay_92a0",', ''],
      ['  "amount": "54.105",', 'amount: decimal(12,2) allows 2 decimal places — got 3'],
      ['  "currency": "EURO",', 'currency: "EURO" is not one of EUR, USD, GBP'],
      ['  "method": "card",', ''],
      ['  "confirmed_at": "2026-12-08T14:20:00Z",', ''],
      ['  "risk_score": null', ''],
      ['}', '']
    ] : st.valid === 'tpl' && !plain ? [
      ['{', ''], ['  "payment_id": "",', ''], ['  "order_id": "",', ''], ['  "amount": "0.00",', ''], ['  "currency": "EUR",', ''], ['  "method": "",', ''], ['  "confirmed_at": "2026-12-08T14:20:00Z",', ''], ['  "risk_score": null', ''], ['}', '']
    ] : [
      ['{', ''], ['  "payment_id": "pay_92a0",', ''], ['  "order_id": "ord_88240",', ''], ['  "amount": "54.10",', ''], ['  "currency": "EUR",', ''], ['  "method": "card",', ''], ['  "confirmed_at": "2026-12-08T14:20:00Z",', ''], ['  "risk_score": null', ''], ['}', '']
    ];
    return L.map((x, i) => {
      const segs = this.tint(x[0], 'json');
      if (x[1] && i > 0 && i < L.length - 1) segs.forEach(s => { if (s.c === '#8fd9a8') s.u = 'underline wavy'; });
      return { n: i + 1, segs, err: x[1], mark: x[1] ? '●' : '', bg: x[1] ? 'rgba(255,69,58,.08)' : 'transparent' };
    });
  }
  renderVals() {
    const st = this.state;
    const scenes = this.sceneBar([['conn', 'Connection'], ['browse', 'Browse schemas'], ['msgs', 'Messages'], ['produce', 'Produce']], () => ({ confirm: false, sent: '', sendErr: '', copied: false }));
    const captions = {
      conn: 'Kafka data sources get a Schema Registry section: URL, Confluent or Apicurio API, no auth / basic / bearer token (secrets in the keychain), TLS. Test registry calls the registry itself and reports version, subject count and global compatibility, or a precise error. Off by default; turning it on only changes how bytes are shown.',
      browse: 'The Kafka explorer gains a Schemas node with one row per subject (topic-value / topic-key), its format and latest version. A subject opens in a tab: versions with their schema ids, the compatibility level and where it comes from, the schema (Avro JSON, Protobuf, JSON Schema) and a diff against the previous version. Read-only.',
      msgs: 'Messages that start with the magic byte are decoded with their schema into JSON, with a small “Avro · v7” badge. When decoding is impossible the row stays raw (hex) and says why: unknown schema id, registry offline, bytes not matching. Fields as columns spreads top-level fields into grid columns. Raw shows the bytes as stored.',
      produce: '“Use schema” picks a subject and version, checks the JSON against the schema as you type (inline errors, Send stays off) and encodes it to the wire format: magic byte, schema id, Avro / Protobuf / JSON body. Plain JSON is accepted: unions and logical types need no Avro wrappers. Production sources still confirm first.'
    };
    const out = { scenes, caption: captions[st.scene], tree: this.ktree(), isConn: st.scene === 'conn', notConn: st.scene !== 'conn', isBrowse: st.scene === 'browse', isMsgs: st.scene === 'msgs', isProduce: st.scene === 'produce' };
    const tog = (label, opts, cur, key, extra) => ({ label, opts: this.seg(opts, cur, v => this.setState(Object.assign({ [key]: v, sent: '', confirm: false, sendErr: '' }, extra || {}))) });
    const subs = this.subjects();
    // ---------- connection
    out.regOn = st.regOn; out.regSw = this.sw(st.regOn); out.toggleReg = () => this.setState({ regOn: !st.regOn });
    out.regState = st.regOn ? 'On · ' + (st.api === 'apicurio' ? 'Apicurio' : 'Confluent API') : 'Off';
    out.regStateFg = st.regOn ? '#6ee08f' : '#8e8e96';
    out.apiOpts = this.seg([['confluent', 'Confluent'], ['apicurio', 'Apicurio']], st.api, v => this.setState({ api: v }));
    out.isApicurio = st.api === 'apicurio';
    out.regUrl = st.api === 'apicurio' ? 'https://registry.beta.pay.internal/apis/ccompat/v7' : 'https://schema-registry.beta.pay.internal:8081';
    out.authOpts = this.seg([['none', 'None'], ['basic', 'Basic'], ['bearer', 'Bearer token']], st.auth, v => this.setState({ auth: v }));
    out.isBasic = st.auth === 'basic'; out.isBearer = st.auth === 'bearer';
    out.sameSasl = st.sameSasl; out.sameChk = this.chk(st.sameSasl); out.toggleSame = () => this.setState({ sameSasl: !st.sameSasl });
    out.regUser = st.sameSasl ? 'svc-datatrip (from SASL)' : 'sr-reader';
    out.brokerCa = st.brokerCa; out.caChk = this.chk(st.brokerCa); out.toggleCa = () => this.setState({ brokerCa: !st.brokerCa });
    const tests = {
      busy: ['…', 'Contacting the registry…', 'rgba(255,255,255,.05)', '#9a9aa2'],
      ok: ['✓', (st.api === 'apicurio' ? 'Apicurio Registry 2.6 (ccompat v7)' : 'Confluent Schema Registry 7.6') + ' · 13 subjects · BACKWARD', 'rgba(48,209,88,.14)', '#6ee08f'],
      auth: ['✕', '401 Unauthorized — the registry rejected sr-reader. Check the user and password (they are separate from Kafka SASL unless ticked).', 'rgba(255,69,58,.13)', '#ff8f87'],
      down: ['✕', 'Couldn’t reach schema-registry.beta.pay.internal:8081 — connect timeout after 5 s. Brokers are fine; is the registry behind another VPN?', 'rgba(255,69,58,.13)', '#ff8f87'],
      notreg: ['!', 'The URL answered with an HTML page (404), not the registry API. For Apicurio use …/apis/ccompat/v7.', 'rgba(255,159,10,.15)', '#ffc56b']
    };
    const tr = tests[st.test];
    out.hasTest = !!tr; out.testIcon = tr ? tr[0] : ''; out.testText = tr ? tr[1] : ''; out.testBg = tr ? tr[2] : 'transparent'; out.testFg = tr ? tr[3] : '#fff';
    out.testReg = () => this.setState({ test: 'ok' });
    out.wire = [
      { title: 'Avro (Confluent)', parts: this.wireParts(1043, '00 00 04 13', '10 70 61 79 …', 'Avro binary') },
      { title: 'Protobuf', parts: [{ bytes: '00', what: 'magic', flex: '0 0 40px', bg: 'rgba(255,26,60,.18)' }, { bytes: '00 00 03 f4', what: 'schema id 1012', flex: '0 0 92px', bg: 'rgba(255,159,10,.16)' }, { bytes: '00', what: 'msg index', flex: '0 0 58px', bg: 'rgba(175,130,255,.18)' }, { bytes: '0a 08 72 …', what: 'protobuf', flex: '1', bg: 'rgba(48,209,88,.14)' }] },
      { title: 'JSON Schema', parts: this.wireParts(1101, '00 00 04 4d', '7b 22 63 68 …', 'UTF-8 JSON') },
      { title: 'Apicurio serializer (default)', parts: [{ bytes: '00', what: 'magic', flex: '0 0 40px', bg: 'rgba(255,26,60,.18)' }, { bytes: '00 00 00 00 00 00 05 2c', what: '8-byte global id', flex: '0 0 150px', bg: 'rgba(255,159,10,.16)' }, { bytes: '…', what: 'body', flex: '1', bg: 'rgba(91,141,239,.16)' }] }
    ];
    // ---------- browse
    const s = subs[st.subj] || subs['payment-confirmed-value'];
    const ver = Math.min(st.ver || s.n, s.n);
    const bs = !st.regOn ? 'none' : st.brState;
    out.brOk = bs === 'ok'; out.brMsg = bs !== 'ok';
    out.subj = { name: st.subj, fmt: this.fmtBadge(s.fmt), nver: s.n + (s.n === 1 ? ' version' : ' versions'), latest: 'latest v' + s.n + ' · id ' + s.ids[s.n - 1], compat: s.compat, compatFrom: s.from === 'subject' ? '· set on subject' : '· global default', compatTip: 'GET /config/' + st.subj + (s.from === 'subject' ? ' (subject override)' : ' → falls back to /config'), usedBy: s.topic, refs: s.refs };
    out.versions = s.ids.map((id, i) => i + 1).reverse().map(v => ({ v: 'v' + v, id: s.ids[v - 1], on: v === ver ? 'true' : 'false', tag: v === s.n ? 'latest' : (v === ver - 1 && st.view === 'diff' ? 'base' : ''), tagFg: v === s.n ? '#6ee08f' : '#ffc56b', bg: v === ver ? 'rgba(255,255,255,.12)' : (v === ver - 1 && st.view === 'diff' ? 'rgba(255,159,10,.08)' : 'transparent'), ring: v === ver ? 'inset 0 0 0 1px rgba(255,255,255,.14)' : 'none', pick: () => this.setState({ ver: v }) })).slice(0, 8);
    const textOf = (v) => v === s.n ? s.latest : s.prev;
    const canDiff = ver > 1;
    const view = canDiff ? st.view : 'schema';
    out.viewOpts = this.seg(canDiff ? [['schema', 'Schema'], ['diff', 'Diff with v' + (ver - 1)]] : [['schema', 'Schema']], view, v => this.setState({ view: v }));
    out.isDiff = view === 'diff';
    out.langLabel = s.fmt === 'Avro' ? 'Avro schema (JSON)' : s.fmt === 'Protobuf' ? '.proto' : 'JSON Schema 2020-12';
    if (view === 'diff') {
      const d = this.diff(textOf(ver - 1), textOf(ver));
      const add = d.filter(x => x.op === '+').length, del = d.filter(x => x.op === '-').length;
      let n = 0;
      out.code = d.map(x => { if (x.op !== '-') n++; return { mark: x.op === ' ' ? '' : x.op, mfg: x.op === '+' ? '#6ee08f' : '#ff8f87', n: x.op === '-' ? '' : n, bg: x.op === '+' ? 'rgba(48,209,88,.10)' : x.op === '-' ? 'rgba(255,69,58,.10)' : 'transparent', segs: this.tint(x.t, s.lang) }; });
      out.viewInfo = 'v' + (ver - 1) + ' (id ' + s.ids[ver - 2] + ') → v' + ver + ' (id ' + s.ids[ver - 1] + ')';
      out.diffSum = add || del ? '+' + add + ' −' + del + ' lines · registered under ' + s.compat : 'no text change';
      out.diffSumFg = '#a6a6ae';
    } else {
      out.code = textOf(ver).map((l, i) => ({ mark: '', mfg: '#6e6e76', n: i + 1, bg: 'transparent', segs: this.tint(l, s.lang) }));
      out.viewInfo = 'v' + ver + ' · schema id ' + s.ids[ver - 1];
      out.diffSum = ''; out.diffSumFg = '#a6a6ae';
    }
    out.copyLabel = st.copied ? 'Copied ✓' : 'Copy schema'; out.copySchema = () => this.setState({ copied: true });
    out.openTopic = () => this.setState({ scene: 'msgs' });
    const brBtn = (label, go, pri) => ({ label, go, bg: pri ? '#FF1A3C' : 'rgba(118,118,128,.24)', fg: '#fff', w: pri ? 600 : 500 });
    const msgs = {
      loading: ['', '', 'Reading subjects from the registry…', 'GET /subjects on schema-registry.beta.pay.internal:8081', '', [], true, 'status'],
      down: ['!', 'rgba(255,69,58,.16)', 'Couldn’t reach the schema registry', 'Topics, messages and consumer groups still work; registry-encoded messages show raw until it answers.', 'GET https://schema-registry.beta.pay.internal:8081/subjects\nconnect timeout after 5 s', [brBtn('Retry', () => this.setState({ brState: 'ok' }), true), brBtn('Edit connection…', () => this.setState({ scene: 'conn' }))], false, 'alert'],
      none: ['{}', 'rgba(118,118,128,.24)', 'No schema registry for Beta Kafka', 'Add the registry URL to decode Avro, Protobuf and JSON Schema messages and browse their subjects here.', '', [brBtn('Set up schema registry…', () => this.setState({ scene: 'conn', regOn: true, brState: 'ok' }), true)], false, 'status'],
      empty: ['{}', 'rgba(118,118,128,.24)', 'The registry has no subjects yet', 'Producers register a subject the first time they write with a schema (topic-value / topic-key).', '', [], false, 'status']
    };
    const bm = msgs[bs] || msgs.loading;
    out.brIcon = bm[0]; out.brIconBg = bm[1]; out.brIconFg = bs === 'down' ? '#ff8f87' : '#c8c8ce'; out.brTitle = bm[2]; out.brSub = bm[3]; out.brErr = bm[4]; out.brBtns = bm[5]; out.brSpin = bm[6]; out.brRole = bm[7];
    // ---------- tabs
    const tab = (ic, label, on, go) => ({ ic, label, go, bg: on ? 'rgba(255,255,255,.13)' : 'transparent', fg: on ? '#f2f2f5' : '#a6a6ae', w: on ? 600 : 500 });
    out.tabs = [tab('≋', 'payment-confirmed', st.scene !== 'browse', () => this.setState({ scene: 'msgs' })), tab('{}', st.subj, st.scene === 'browse', () => this.setState({ scene: 'browse' }))];
    out.srcName = st.scene === 'produce' && st.src === 'prod' ? 'Payment Events' : 'Beta Kafka';
    out.showProduceBtn = st.scene === 'msgs';
    out.goProduce = () => this.setState({ scene: 'produce', confirm: false, sent: '' });
    out.goBrowse = () => this.setState({ scene: 'browse', subj: 'payment-confirmed-value', ver: 7, view: 'schema' });
    out.goConn = () => this.setState({ scene: 'conn' });
    // ---------- messages
    const M = this.messages();
    const sel = Math.min(st.sel, M.length - 1);
    const raw = st.decode === 'raw';
    const cols = st.asCols && !raw;
    out.decodeOpts = this.seg([['decoded', 'Decoded'], ['raw', 'Raw bytes']], st.decode, v => this.setState({ decode: v }));
    out.asCols = st.asCols ? 'true' : 'false'; out.colsSw = this.sw(st.asCols && !raw); out.colsOp = raw ? 0.45 : 1;
    out.toggleCols = () => { if (!raw) this.setState({ asCols: !st.asCols }); };
    out.status = raw ? '11 shown' : (st.reg === 'down' ? '0' : '7') + ' of 11 decoded';
    out.banner = st.reg === 'down' && !raw ? 'Schema registry unreachable (connect timeout after 5 s). Messages with uncached schema ids are shown raw.' : '';
    out.retry = () => this.setState({ reg: 'ok' });
    out.gcols = cols ? '34px 62px 88px 70px 64px 46px 58px 52px minmax(0,1fr)' : '34px 62px 88px 70px minmax(0,1fr) 34px';
    const H = (t, al, mono) => ({ t, al: al || 'left', tt: mono ? 'none' : 'uppercase', fg: mono ? '#8fb4ff' : '#8e8e96' });
    out.gheads = cols ? [H('part'), H('offset'), H('time'), H('key'), H('amount', 'right', 1), H('currency', 'left', 1), H('method', 'left', 1), H('risk', 'right', 1), H('order_id', 'left', 1)] : [H('part'), H('offset'), H('time'), H('key'), H('value'), H('hdrs', 'right')];
    out.msgs = M.map((m, i) => {
      const sh = this.shown(m);
      let cells;
      if (cols && sh.state === 'ok') {
        const v = m.v;
        const c = (val, j, fg) => ({ v: val, span: 'auto', j: j || 'flex-start', fg: fg || '#e8e8ec', hasBadge: false, b: null });
        cells = [c(v.amount, 'flex-end', '#ffc56b'), c(v.currency), c(v.method), c(v.risk_score === undefined ? '—' : v.risk_score === null ? 'null' : String(v.risk_score), 'flex-end', v.risk_score == null ? '#6e6e76' : '#ffc56b'), c(v.order_id, 'flex-start', '#c8c8ce')];
      } else {
        cells = [{ v: sh.text, span: cols ? '5 / -1' : 'auto', j: 'flex-start', fg: sh.fg, hasBadge: !!sh.badge, b: sh.badge }];
        if (!cols) cells.push({ v: m.kind === 'plain' ? '1' : '2', span: 'auto', j: 'flex-end', fg: '#8e8e96', hasBadge: false, b: null });
      }
      return { p: m.p, o: m.o, t: m.t, k: m.k, kfg: '#e8e8ec', cells, bg: i === sel ? 'rgba(255,26,60,.10)' : 'transparent', ring: i === sel ? 'inset 0 0 0 1px rgba(255,26,60,.35)' : 'none', pick: () => this.setState({ sel: i, dview: 'decoded' }) };
    });
    const m = M[sel], sh = this.shown(m);
    const idOf = m.kind === 'unknown' ? 2210 : m.ver === 6 ? 988 : 1043;
    const idHex = idOf === 2210 ? '00 00 08 a2' : idOf === 988 ? '00 00 03 dc' : '00 00 04 13';
    const cur = { p: m.p, o: m.o, k: m.k, tfull: '2026-12-08 ' + m.t + ' UTC+1', size: 'key 8 B · value ' + m.size, canOpen: false, hasWire: false, wire: [], reason: '', reasonBg: 'transparent', reasonFg: '#fff', hasToggle: false, schemaFg: '#e8e8ec' };
    const rs = (t, tone) => { cur.reason = t; cur.reasonBg = tone === 'bad' ? 'rgba(255,69,58,.12)' : tone === 'warn' ? 'rgba(255,159,10,.12)' : 'rgba(255,255,255,.05)'; cur.reasonFg = tone === 'bad' ? '#ff8f87' : tone === 'warn' ? '#ffc56b' : '#a6a6ae'; };
    if (m.kind === 'tomb') { cur.schema = '—'; cur.valHead = 'Value · null'; cur.lines = [[{ t: 'null — a tombstone (no value)', c: '#6e6e76' }]]; }
    else if (m.kind === 'plain') { cur.schema = 'none · no magic byte'; cur.schemaFg = '#8e8e96'; cur.valHead = 'Value · JSON'; rs('Not registry-encoded: the first byte is “{”, not 0x00, so the value is shown as JSON text, as before.', 'muted'); cur.lines = this.jsonLines(m.json); }
    else {
      cur.hasWire = true;
      const decodable = sh.state === 'ok' || (raw && m.kind === 'ok' && st.reg !== 'down');
      cur.schema = m.kind === 'unknown' ? 'id 2210 · not in registry' : 'payment-confirmed-value v' + (m.ver || 7);
      cur.schemaFg = m.kind === 'unknown' ? '#ffc56b' : '#e8e8ec';
      cur.canOpen = m.kind !== 'unknown';
      cur.wire = this.wireParts(idOf, idHex, m.size.replace(' B', '') - 5 + ' bytes', m.kind === 'unknown' ? 'unknown format' : 'Avro body');
      if (sh.state === 'unknown') rs('Schema id 2210 isn’t in the registry: deleted, or written against another registry. Showing the bytes.', 'warn');
      if (sh.state === 'down') rs('The registry didn’t answer and schema id ' + idOf + ' isn’t cached yet. Showing the bytes. Retry decodes in place.', 'warn');
      if (sh.state === 'bad') rs('These 41 bytes don’t match schema id 1043 (payment-confirmed-value v7): Avro decoding stopped at byte 36, unexpected end of data.', 'bad');
      const showDecoded = decodable && st.dview === 'decoded' && !raw;
      cur.hasToggle = decodable && !raw;
      cur.valHead = showDecoded ? 'Value · Avro → JSON' : 'Value · bytes';
      cur.lines = showDecoded ? this.jsonLines(m.v) : this.hexLines(m.hex, Number(m.size.replace(' B', '')));
      if (!showDecoded && cur.lines.length > 9) cur.lines = cur.lines.slice(0, 9).concat([[{ t: '…', c: '#6e6e76' }]]);
    }
    out.cur = cur;
    out.detailOpts = this.seg([['decoded', 'Decoded'], ['hex', 'Hex']], st.dview, v => this.setState({ dview: v }));
    out.resend = () => this.setState({ scene: 'produce', valid: 'ok', valMode: 'schema' });
    // ---------- produce
    const plain = st.valMode === 'plain';
    out.valModeOpts = this.seg([['plain', 'Plain'], ['schema', 'Use schema']], st.valMode, v => this.setState({ valMode: v, sendErr: '' }));
    out.useSchema = !plain;
    out.ed = this.editorLines();
    const errs = out.ed.filter(l => l.err).length;
    out.hint = plain ? (st.valid === 'errors' ? 'not JSON — will be sent as text' : '✓ valid JSON · sent as text, no schema id') : errs ? errs + ' problems · fix them to send' : '✓ valid against payment-confirmed-value v7';
    out.hintFg = !plain && errs ? '#ff8f87' : '#6ee08f';
    if (plain && st.valid === 'errors') out.hintFg = '#9a9aa2';
    out.encNote = errs ? 'Encodes to the Confluent wire format once valid.' : 'Sent as 00 · 00 00 04 13 (schema id 1043) · Avro binary, 64 bytes. “amount” is encoded as decimal(12,2); “confirmed_at” as timestamp-millis; null picks the null branch of risk_score.';
    const canSend = plain || !errs;
    out.sendBg = canSend ? '#FF1A3C' : 'rgba(118,118,128,.24)'; out.sendFg = canSend ? '#fff' : '#8e8e96';
    out.sendErr = st.sendErr;
    out.insertTpl = () => this.setState({ valid: 'tpl' });
    const isProd = st.src === 'prod';
    out.srcChipFg = isProd ? '#fff' : '#c8c8ce'; out.srcChipBg = isProd ? '#ff453a' : 'rgba(118,118,128,.3)';
    if (st.scene === 'produce') out.srcName = isProd ? 'Payment Events · PROD' : 'Beta Kafka';
    out.send = () => { if (!canSend) return this.setState({ sendErr: 'Fix the ' + errs + ' problems first — nothing was sent.' }); if (isProd) return this.setState({ confirm: true, sendErr: '' }); this.setState({ sent: 'Sent to p4 @ 51,237 · Avro, schema id 1043', sendErr: '' }); };
    out.confirm = st.confirm;
    out.cRows = [{ k: 'Data source', v: 'Payment Events', fg: '#ff7088' }, { k: 'Action', v: 'Produce message', fg: '#e8e8ec' }, { k: 'Topic', v: 'payment-confirmed', fg: '#e8e8ec' }, { k: 'Partition', v: 'auto', fg: '#e8e8ec' }, { k: 'Schema', v: 'payment-confirmed-value v7 · id 1043', fg: '#8fb4ff' }];
    out.cCancel = () => this.setState({ confirm: false });
    out.cSend = () => this.setState({ confirm: false, sent: 'Sent to p9 @ 1,204,388 · Avro, schema id 1043' });
    out.sentToast = st.sent;
    // ---------- demo toggles per scene
    const T = {
      conn: [tog('Test result', [['busy', 'Testing'], ['ok', 'OK'], ['auth', '401'], ['down', 'Timeout'], ['notreg', 'Not a registry']], st.test, 'test')],
      browse: [tog('Registry', [['ok', 'Loaded'], ['loading', 'Loading'], ['empty', 'No subjects'], ['down', 'Unreachable'], ['none', 'Not set up']], bs, 'brState', { regOn: true })],
      msgs: [tog('Registry', [['ok', 'Reachable'], ['down', 'Unreachable']], st.reg, 'reg')],
      produce: [tog('JSON', [['ok', 'Valid'], ['errors', 'With errors']], st.valid === 'tpl' ? 'ok' : st.valid, 'valid'), tog('Data source', [['beta', 'Beta Kafka'], ['prod', 'Production']], st.src, 'src')]
    };
    out.toggles = T[st.scene];
    return out;
  }
}'''

js = JS
html = HEAD.format(title='DataTrip — Kafka Schema Registry', css='') + KSIDEBAR.replace('{sidebar_extra}', '') + MAIN + TAIL.format(props='{"$preview":{"width":1440,"height":900}}', js=js)
open('/home/claude/canvas/project/SchemaRegistry.dc.html', 'w').write(html)
print('/home/claude/canvas/project/SchemaRegistry.dc.html', len(html))
