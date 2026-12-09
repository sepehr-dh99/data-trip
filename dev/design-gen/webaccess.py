from common import *
import re

# Web build: the macOS traffic lights are replaced by the app menu button.
WEB_SIDEBAR = re.sub(r'<span style="width:12px;height:12px;border-radius:50%;background:#ff5f57"></span><span style="width:12px;height:12px;border-radius:50%;background:#febc2e"></span><span style="width:12px;height:12px;border-radius:50%;background:#28c840"></span>',
                     '<button aria-label="Menu" style="width:28px;height:28px;border:0;border-radius:8px;background:transparent;color:#c8c8d0;font-size:15px">☰</button>', SIDEBAR)

ACCOUNT = '''<div style="position:absolute;left:8px;right:8px;bottom:8px">
<sc-if value="{{menuOpen}}" hint-placeholder-val="{{false}}">
<div role="menu" style="position:absolute;left:0;right:0;bottom:52px;padding:6px;border-radius:14px;background:rgba(44,43,50,.97);box-shadow:inset 0 1px 0 rgba(255,255,255,.1),0 16px 40px rgba(0,0,0,.5)">
<div style="padding:8px 10px 10px;border-bottom:1px solid rgba(255,255,255,.07);margin-bottom:4px"><div style="font-weight:600">hesam</div><div style="font-size:11.5px;color:#8e8e96;margin-top:2px">{{acctSub}}</div></div>
<div class="hov" style="height:30px;display:flex;align-items:center;padding:0 10px;border-radius:8px">Help &amp; shortcuts<div style="flex:1"></div><span style="color:#7c7c84;font-size:11.5px">F1</span></div>
<div class="hov" style="height:30px;display:flex;align-items:center;padding:0 10px;border-radius:8px">Settings<div style="flex:1"></div><span style="color:#7c7c84;font-size:11.5px">Alt ,</span></div>
<div class="hov" onClick="{{signOut}}" style="height:30px;display:flex;align-items:center;padding:0 10px;border-radius:8px;color:#ff7088">Sign out</div>
</div>
</sc-if>
<button onClick="{{toggleMenu}}" class="hov" style="width:100%;height:44px;border:0;border-radius:12px;background:rgba(255,255,255,.05);display:flex;align-items:center;gap:10px;padding:0 10px;color:#f2f2f5;text-align:left">
<span style="width:26px;height:26px;border-radius:50%;background:linear-gradient(135deg,#FF1A3C,#5e48ff);display:flex;align-items:center;justify-content:center;font-weight:700;font-size:12px">H</span>
<span style="flex:1;min-width:0"><span style="display:block;font-size:12.5px;font-weight:600">hesam</span><span style="display:block;font-size:11px;color:#8e8e96">{{acctShort}}</span></span><span style="color:#8e8e96;font-size:10px">▴</span></button>
</div>'''

BTN_P = 'height:34px;padding:0 16px;border:0;border-radius:999px;background:#FF1A3C;color:#fff;font-weight:600;font-size:12.5px'
BTN_S = 'height:34px;padding:0 14px;border:0;border-radius:999px;background:rgba(118,118,128,.26);color:#f2f2f5;font-size:12.5px'
DIALOG = 'width:520px;padding:22px 24px;border-radius:22px;display:flex;flex-direction:column;gap:12px;background:rgba(34,33,40,.96);box-shadow:inset 0 1px 0 rgba(255,255,255,.1),0 30px 90px rgba(0,0,0,.6)'
CARD = 'width:390px;padding:16px;border-radius:18px;background:rgba(44,43,50,.96);box-shadow:inset 0 1px 0 rgba(255,255,255,.12),inset 0 0 0 .5px rgba(255,255,255,.08),0 20px 60px rgba(0,0,0,.55);display:flex;flex-direction:column;gap:10px'
LOGO = '<svg width="{s}" height="{s}" viewBox="0 0 64 64" fill="none" aria-hidden="true"><path d="M14.95 52.23V6.98H31.75A22.62 22.62 0 0 1 36.46 51.74" stroke="#FF1A3C" stroke-width="9.6" stroke-linecap="round" stroke-linejoin="round"/><circle cx="14.95" cy="52.23" r="6.8" stroke="#FF1A3C" stroke-width="5.7"/></svg>'
INPUT = 'height:38px;padding:0 14px;border:0;border-radius:12px;background:rgba(118,118,128,.2);color:#f2f2f5;font:inherit;font-size:13px;outline:none;box-shadow:inset 0 0 0 1px rgba(255,255,255,.06)'

MAIN = '''<section style="flex:1;min-width:0;position:relative;z-index:1;display:flex;flex-direction:column;border-radius:20px;background:linear-gradient(160deg,rgba(28,26,34,.58),rgba(20,20,26,.66));backdrop-filter:blur(28px) saturate(175%);overflow:hidden;box-shadow:inset 0 1px 0 rgba(255,255,255,.06),inset 0 0 0 .5px rgba(255,255,255,.06)">
<div style="padding:20px 24px 0;display:flex;align-items:center;gap:10px">
<span style="font-size:15px;font-weight:600">Web access</span><div style="flex:1"></div>
<div style="display:flex;padding:3px;border-radius:999px;background:rgba(118,118,128,.2)">
<sc-for list="{{scenes}}" as="s" hint-placeholder-count="7"><button class="pill" onClick="{{s.go}}" style="height:28px;padding:0 11px;border:0;border-radius:999px;font-size:12px;background:{{s.bg}};color:{{s.fg}};font-weight:{{s.w}}">{{s.label}}</button></sc-for>
</div>
</div>
<p style="margin:8px 24px 0;color:#a6a6ae;max-width:980px;line-height:20px;min-height:40px">{{caption}}</p>
<div style="flex:1;min-height:0;margin:12px 16px 16px;position:relative;border-radius:16px;background:rgba(0,0,0,.2);box-shadow:inset 0 0 0 1px rgba(255,255,255,.05);overflow:hidden">
<div style="height:46px;display:flex;align-items:center;gap:6px;padding:0 10px;border-bottom:1px solid rgba(255,255,255,.06)"><span style="height:30px;padding:0 12px;border-radius:999px;background:rgba(255,255,255,.13);display:flex;align-items:center;gap:7px;font-size:12.5px">orders-report.sql<span style="width:7px;height:7px;border-radius:50%;background:{{dirtyDot}}"></span></span><span style="height:30px;padding:0 12px;border-radius:999px;display:flex;align-items:center;font-size:12.5px;color:#a6a6ae">Console 2</span></div>

<sc-if value="{{isAccess}}" hint-placeholder-val="{{false}}">
<div role="status" style="display:flex;align-items:center;gap:12px;margin:10px 12px 0;padding:10px 14px;border-radius:14px;background:rgba(255,179,64,.1);box-shadow:inset 0 0 0 1px rgba(255,179,64,.25)">
<span aria-hidden="true" style="font-size:15px">🔒</span>
<div style="flex:1;font-size:12.5px;line-height:18px"><b>{{accessTitle}}</b><div style="color:#c8c8d0">{{accessSub}}</div></div>
<sc-if value="{{accessPending}}" hint-placeholder-val="{{true}}"><button onClick="{{grant}}" style="''' + BTN_P + '''">Grant access</button><button class="pill" onClick="{{notNow}}" style="''' + BTN_S + '''">Not now</button></sc-if>
</div>
</sc-if>

<div class="mono" style="padding:14px 22px;font-size:13px;line-height:23px;color:#6e6e76;white-space:pre">SELECT o.id, o.total, o.created_at
FROM public.orders o
WHERE o.status = 'paid'
ORDER BY o.created_at DESC;</div>

<sc-if value="{{isSaveFail}}" hint-placeholder-val="{{false}}">
<div role="alert" style="position:absolute;right:18px;bottom:18px;''' + CARD + '''">
<div style="display:flex;align-items:center;gap:10px"><span style="width:26px;height:26px;border-radius:50%;background:rgba(255,26,60,.16);color:#ff7088;display:flex;align-items:center;justify-content:center;font-weight:700">!</span><div style="flex:1"><div style="font-weight:600">{{failTitle}}</div><div style="font-size:11.5px;color:#a6a6ae">{{failSub}}</div></div><button aria-label="Dismiss" onClick="{{dismissFail}}" style="width:24px;height:24px;border:0;border-radius:50%;background:transparent;color:#8e8e96">✕</button></div>
<div style="font-size:12px;color:#d8d8de;line-height:18px">Your consoles are still open here. Keep this tab open until saving works again — closing it now loses the changes since the last save.</div>
<div style="display:flex;gap:8px"><button onClick="{{retry}}" style="''' + BTN_P + '''">Retry now</button><button class="pill" onClick="{{dismissFail}}" style="''' + BTN_S + '''">Dismiss</button></div>
</div>
</sc-if>

<sc-if value="{{isDialog}}" hint-placeholder-val="{{false}}">
<div style="position:absolute;inset:0;background:rgba(6,6,10,.5);display:flex;align-items:center;justify-content:center">
<sc-if value="{{isConsent}}" hint-placeholder-val="{{true}}">
<div role="dialog" aria-label="Preview on the server" style="''' + DIALOG + '''">
<div style="font-size:16px;font-weight:600">Preview this file on the server?</div>
<div style="display:flex;align-items:center;gap:12px;padding:12px 14px;border-radius:14px;background:rgba(255,255,255,.05)"><span style="width:34px;height:34px;border-radius:9px;background:rgba(48,209,88,.16);color:#6ee08f;display:flex;align-items:center;justify-content:center;font-size:10.5px;font-weight:700">CSV</span><div style="flex:1"><div>orders-2026-11.csv</div><div style="font-size:11.5px;color:#8e8e96">12.4 MB · on this computer</div></div></div>
<div style="font-size:12.5px;color:#d8d8de;line-height:19px">This browser can’t read the file in place, so DataTrip needs to upload it to read the first rows. It goes into your private workspace on the server and is deleted when the import finishes or you cancel.</div>
<div style="display:flex;gap:8px;justify-content:flex-end"><button class="pill" onClick="{{closeDialog}}" style="''' + BTN_S + '''">Cancel</button><button onClick="{{closeDialog}}" style="''' + BTN_P + '''">Upload and preview</button></div>
</div>
</sc-if>
<sc-if value="{{isSaveAs}}" hint-placeholder-val="{{false}}">
<div role="dialog" aria-label="Save as SQL file" style="''' + DIALOG + '''">
<div style="font-size:16px;font-weight:600">Save console as SQL file</div>
<label style="display:flex;flex-direction:column;gap:6px;font-size:12px;color:#a6a6ae">File name<input value="orders-report.sql" style="''' + INPUT + '''"></label>
<div style="display:flex;padding:3px;border-radius:999px;background:rgba(118,118,128,.2);align-self:flex-start">
<sc-for list="{{saveModes}}" as="m" hint-placeholder-count="2"><button class="pill" onClick="{{m.go}}" style="height:28px;padding:0 12px;border:0;border-radius:999px;font-size:12px;background:{{m.bg}};color:{{m.fg}}">{{m.label}}</button></sc-for>
</div>
<div style="font-size:12.5px;color:#d8d8de;line-height:19px">{{saveNote}}</div>
<div style="display:flex;gap:8px;justify-content:flex-end"><button class="pill" onClick="{{closeDialog}}" style="''' + BTN_S + '''">Cancel</button><button onClick="{{closeDialog}}" style="''' + BTN_P + '''">{{saveBtn}}</button></div>
</div>
</sc-if>
<sc-if value="{{isDesktop}}" hint-placeholder-val="{{false}}">
<div role="dialog" aria-label="Export results" style="''' + DIALOG + '''">
<div style="font-size:16px;font-weight:600">Export results</div>
<div style="display:flex;gap:8px"><span style="height:30px;padding:0 12px;border-radius:999px;background:rgba(255,255,255,.14);display:flex;align-items:center;font-size:12.5px">CSV</span><span style="height:30px;padding:0 12px;border-radius:999px;display:flex;align-items:center;font-size:12.5px;color:#a6a6ae">JSON</span><span style="height:30px;padding:0 12px;border-radius:999px;display:flex;align-items:center;font-size:12.5px;color:#a6a6ae">SQL INSERT</span><span style="height:30px;padding:0 12px;border-radius:999px;display:flex;align-items:center;font-size:12.5px;color:#a6a6ae">Markdown</span></div>
<div style="font-size:12.5px;color:#a6a6ae">1,284 rows · 6 columns · header row on</div>
<div style="display:flex;gap:8px;justify-content:flex-end;align-items:center"><span style="font-size:11.5px;color:#8e8e96">{{busyNote}}</span><button class="pill" onClick="{{closeDialog}}" style="''' + BTN_S + '''">Cancel</button><button onClick="{{toggleBusy}}" style="{{exportBtnStyle}}">{{exportBtn}}</button></div>
</div>
</sc-if>
</div>
</sc-if>

<sc-if value="{{isDesktop}}" hint-placeholder-val="{{false}}">
<div style="position:absolute;right:18px;bottom:18px;display:flex;flex-direction:column;gap:8px;z-index:2">
<sc-for list="{{toasts}}" as="t" hint-placeholder-count="2"><div role="status" style="width:380px;padding:12px 14px;border-radius:14px;background:rgba(44,43,50,.97);box-shadow:inset 0 1px 0 rgba(255,255,255,.1),0 12px 36px rgba(0,0,0,.5);display:flex;gap:10px;align-items:flex-start"><span style="width:8px;height:8px;margin-top:6px;border-radius:50%;background:#ff7088;flex-shrink:0"></span><div style="flex:1;font-size:12.5px;line-height:18px"><b>{{t.title}}</b><div style="color:#c8c8d0">{{t.sub}}</div></div></div></sc-for>
</div>
</sc-if>
</div>

</section>
'''
SIGNIN = '''<sc-if value="{{isSignIn}}" hint-placeholder-val="{{true}}">
<div style="position:absolute;inset:0;z-index:5;border-radius:24px;display:flex;align-items:center;justify-content:center;background:radial-gradient(900px 600px at 30% 10%,rgba(255,26,60,.18),transparent),radial-gradient(900px 700px at 80% 100%,rgba(94,72,255,.22),transparent),#111114">
<div style="position:absolute;top:18px;right:20px;display:flex;gap:6px">
<sc-for list="{{signToggles}}" as="g" hint-placeholder-count="3"><button class="pill" onClick="{{g.go}}" style="height:26px;padding:0 10px;border:0;border-radius:999px;font-size:11.5px;background:{{g.bg}};color:{{g.fg}}">{{g.label}}</button></sc-for>
<button class="pill" onClick="{{backToApp}}" style="height:26px;padding:0 10px;border:0;border-radius:999px;font-size:11.5px;background:rgba(118,118,128,.26);color:#f2f2f5">Other scenes ↓</button>
</div>
<div style="width:380px;padding:30px 30px 24px;border-radius:26px;background:rgba(34,33,40,.82);backdrop-filter:blur(30px) saturate(160%);box-shadow:inset 0 1px 0 rgba(255,255,255,.1),inset 0 0 0 .5px rgba(255,255,255,.08),0 30px 90px rgba(0,0,0,.6);display:flex;flex-direction:column;gap:14px">
<div style="display:flex;align-items:center;gap:10px">''' + LOGO.format(s=30) + '''<div><div style="font-size:17px;font-weight:600">DataTrip</div><div style="font-size:11.5px;color:#8e8e96">Team instance</div></div></div>
<div style="font-size:20px;font-weight:600;margin-top:6px">Sign in</div>
<sc-if value="{{hasSso}}" hint-placeholder-val="{{true}}">
<button onClick="{{signIn}}" style="height:40px;border:0;border-radius:999px;background:#FF1A3C;color:#fff;font-weight:600;font-size:13px">Continue with single sign-on</button>
<div style="display:flex;align-items:center;gap:10px;color:#7c7c84;font-size:11.5px"><span style="flex:1;height:1px;background:rgba(255,255,255,.08)"></span>or with a DataTrip account<span style="flex:1;height:1px;background:rgba(255,255,255,.08)"></span></div>
</sc-if>
<input aria-label="Username" placeholder="Username" style="''' + INPUT + '''">
<input aria-label="Password" type="password" placeholder="Password" style="''' + INPUT + '''">
<sc-if value="{{hasError}}" hint-placeholder-val="{{false}}"><div role="alert" style="font-size:12px;color:#ff7088;line-height:17px">{{errorText}}</div></sc-if>
<button onClick="{{signIn}}" style="{{pwBtnStyle}}">Sign in</button>
<sc-if value="{{hasGuest}}" hint-placeholder-val="{{false}}">
<div style="padding-top:12px;border-top:1px solid rgba(255,255,255,.07);display:flex;flex-direction:column;gap:6px">
<button onClick="{{signIn}}" style="height:34px;border:0;border-radius:999px;background:transparent;color:#ff9aab;font-size:12.5px;box-shadow:inset 0 0 0 1px rgba(255,112,136,.35)">Continue as guest</button>
<div style="font-size:11.5px;color:#8e8e96;line-height:16px;text-align:center">Guest work is kept only until you sign out or stop using it for a while.</div>
</div>
</sc-if>
<div style="font-size:11.5px;color:#7c7c84;line-height:16px;text-align:center">Your connections, saved passwords and query history are private to your account.</div>
</div>
</div>
</sc-if>
'''

JS = '''class Component extends DCLogic {
  constructor(p) { super(p); this.state = { scene: 'signin', sso: true, guest: false, err: false, menu: true, granted: false, dismissed: false, saveMode: 'pick', busy: true }; }
''' + JS_HELPERS + '''
  renderVals() {
    const st = this.state;
    const list = [['signin', 'Sign-in'], ['account', 'Account'], ['access', 'File access'], ['consent', 'Upload consent'], ['saveas', 'Save as'], ['savefail', 'Save failed'], ['desktop', 'Desktop changes']];
    const on = (k) => st.scene === k;
    const scenes = list.map(s => ({ label: s[1], bg: on(s[0]) ? 'rgba(255,255,255,.16)' : 'transparent', fg: on(s[0]) ? '#fff' : '#a6a6ae', w: on(s[0]) ? 600 : 500, go: () => this.setState({ scene: s[0], menu: true, granted: false, dismissed: false }) }));
    const captions = {
      signin: 'Web only. The first screen of a hosted instance. It shows only the sign-in methods the admin turned on: single sign-on, DataTrip accounts, and guest access (off unless enabled). Errors appear under the fields; repeated failures show when you can try again. Use the chips to see each combination.',
      account: 'Web only. In the browser there is no app menu bar, so the ☰ button replaces the window buttons and your account sits at the bottom of the sidebar. Sign out lives here and in ⌘K. Browser-reserved shortcuts move to Alt (Alt W closes a console, Alt N opens one, Alt Shift T reopens).',
      access: 'Web only. After a page reload the browser asks again before DataTrip may write to a file you opened. Instead of failing silently, this strip appears above that console; your text is kept either way. Grant access is a click, so the browser allows the permission prompt.',
      consent: 'Web only. Replaces the browser’s plain confirm box. Shown only when the browser can’t preview a file locally (the in-browser preview covers most files), before anything is uploaded.',
      saveas: 'Web only. Replaces the browser’s prompt box for Save as. Browsers that support it let you pick a folder and keep saving to the same file; others download a copy each time — the dialog says which.',
      savefail: 'Web only. Replaces the plain button that appeared when the workspace couldn’t be saved to the server. It retries on its own; this card says what is at risk and how to avoid losing work.',
      desktop: 'Desktop (also web). Three small changes from the merged work: Export shows a busy state while the save dialog is open, and two failure toasts — when the saved workspace can’t be restored and when a dialog fails to load.'
    };
    const tg = (k, label) => ({ label: (st[k] ? '✓ ' : '') + label, bg: st[k] ? 'rgba(255,255,255,.18)' : 'rgba(118,118,128,.2)', fg: st[k] ? '#fff' : '#a6a6ae', go: () => this.setState({ [k]: !st[k] }) });
    const pwPrimary = !st.sso;
    const modes = [['pick', 'Choose a folder'], ['download', 'Download']];
    return {
      scenes, caption: captions[st.scene], tree: this.dtTree('shop'),
      isSignIn: on('signin'), hasSso: st.sso, hasGuest: st.guest, hasError: st.err,
      errorText: 'Wrong username or password. 2 tries left before a 1-minute wait.',
      pwBtnStyle: pwPrimary ? ''' + repr(BTN_P.replace('height:34px', 'height:40px')) + ''' : ''' + repr(BTN_S.replace('height:34px', 'height:40px')) + ''',
      signToggles: [tg('sso', 'Single sign-on'), tg('guest', 'Guest allowed'), tg('err', 'Show error')],
      signIn: () => this.setState({ scene: 'account' }), backToApp: () => this.setState({ scene: 'account' }),
      menuOpen: on('account') && st.menu, toggleMenu: () => this.setState({ menu: !st.menu }), signOut: () => this.setState({ scene: 'signin' }),
      acctSub: 'Signed in with single sign-on · private workspace', acctShort: 'Single sign-on',
      isAccess: on('access') && !st.dismissed, accessPending: !st.granted,
      accessTitle: st.granted ? 'Access granted' : 'Allow DataTrip to keep saving orders-report.sql',
      accessSub: st.granted ? 'Saving goes to the same file again; changes on disk are checked as before.' : 'The browser needs your OK again after the page reloaded. Your text here is safe either way.',
      grant: () => this.setState({ granted: true }), notNow: () => this.setState({ dismissed: true }),
      dirtyDot: on('access') ? '#ffb340' : 'transparent',
      isSaveFail: on('savefail') && !st.dismissed, failTitle: 'Couldn’t save your workspace', failSub: 'Retrying every 10 seconds · last saved 2 min ago',
      retry: () => this.setState({ dismissed: true }), dismissFail: () => this.setState({ dismissed: true }),
      isDialog: on('consent') || on('saveas') || on('desktop'), isConsent: on('consent'), isSaveAs: on('saveas'), isDesktop: on('desktop'),
      closeDialog: () => this.setState({ scene: 'account' }),
      saveModes: modes.map(m => ({ label: m[1], bg: st.saveMode === m[0] ? 'rgba(255,255,255,.16)' : 'transparent', fg: st.saveMode === m[0] ? '#fff' : '#a6a6ae', go: () => this.setState({ saveMode: m[0] }) })),
      saveNote: st.saveMode === 'pick' ? 'Your browser asks where to save. Later saves go to the same file, and DataTrip checks whether it changed on disk first.' : 'This browser can’t keep a file open, so each save downloads a new copy to your Downloads folder.',
      saveBtn: st.saveMode === 'pick' ? 'Choose location…' : 'Download',
      busyNote: st.busy ? 'Waiting for the save dialog…' : '',
      exportBtn: st.busy ? 'Exporting…' : 'Export',
      exportBtnStyle: st.busy ? ''' + repr(BTN_P + ';opacity:.55') + ''' : ''' + repr(BTN_P) + ''',
      toggleBusy: () => this.setState({ busy: !st.busy }),
      toasts: [
        { title: 'Couldn’t restore your workspace', sub: 'Your saved tabs are untouched. Restart DataTrip to try again.' },
        { title: 'Couldn’t open Table designer', sub: 'Part of the app failed to load. Try again.' }
      ]
    };
  }
}'''
out = HEAD.format(title='DataTrip — web access', css='') + WEB_SIDEBAR.replace('{sidebar_extra}', ACCOUNT) + MAIN + SIGNIN + TAIL.format(props='{"$preview":{"width":1440,"height":900}}', js=JS)
open('/home/claude/canvas/project/WebAccess.dc.html', 'w').write(out)
print(len(out))
