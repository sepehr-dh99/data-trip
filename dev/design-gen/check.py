import sys,re
from html.parser import HTMLParser
VOID={'meta','link','input','br','img','hr','path','circle','rect','line','polyline','polygon'}
class P(HTMLParser):
    def __init__(s): super().__init__(); s.st=[]; s.err=[]
    def handle_starttag(s,t,a):
        if t not in VOID: s.st.append((t,s.getpos()))
        for k,v in a:
            if v and '{{' in v:
                for h in re.findall(r'\{\{(.*?)\}\}',v):
                    if not re.fullmatch(r'\s*[\w$.]+\s*',h): s.err.append(('bad hole',h,s.getpos()))
    def handle_startendtag(s,t,a): pass
    def handle_endtag(s,t):
        if t in VOID: return
        if not s.st or s.st[-1][0]!=t: s.err.append(('mismatch',t,s.getpos(),s.st[-1] if s.st else None)); 
        else: s.st.pop()
for f in sys.argv[1:]:
    src=open(f).read()
    body=src.split('<script type="text/x-dc"')[0]
    p=P(); p.feed(body)
    for h in re.findall(r'\{\{(.*?)\}\}',body):
        if not re.fullmatch(r'\s*[\w$.]+\s*',h): p.err.append(('bad hole text',h))
    print(f, 'errors:',p.err[:8], 'open:',[x for x in p.st if x[0] not in ('html','body')][:5])
