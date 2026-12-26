"""Reads Pearson's lists. Every number is tied to the grade whose header it stands under, because many cells are empty."""
import re, glob, json, os, sys, collections
sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
from parse_cie import lines, cx, NUM
SER={'Jan':'Jan','Jun':'May/Jun','Oct':'Oct/Nov','Nov':'Oct/Nov'}
UNIT={'AC':'YAC11','BI':'YBI11','BS':'YBS11','CH':'YCH11','EC':'YEC11','FR':'YFR01','IT':'YIT11','LA':'YLA11','MA':'YMA01','FM':'YMA01','ME':'YMA01','ST':'YMA01','DM':'YMA01','PH':'YPH11','PS':'YPS01','SP':'YSP01'}
IG=set('4BA0 4AC1 4BI1 4BN1 4BS1 4CH1 4CM1 4EA1 4EB1 4EC1 4ET1 4HB1 4IT1 4MA1 4MB1 4PH1 4PM1'.split())
B=[]
def under(cells,head,where):
    """number → nearest header; every number needs its own column, and must stand close to it."""
    g={}
    gap=min(abs(a[1]-b[1]) for a,b in zip(head,head[1:]))
    for c in cells:
        n,x=min(head,key=lambda h:abs(h[1]-cx(c)))
        if abs(x-cx(c))>gap*0.5 or n in g: B.append((where,'number not under a header',c[4],n,round(abs(x-cx(c)),1),round(gap,1))); return None
        g[n]=int(c[4])
    return g
def paper(raw):
    m=re.match(r'^0?([1-9])([A-QS-Z]?)(R?)$',raw); return (m[1]+m[2],m[3]) if m else None
P={}; C={}; Z=collections.defaultdict(list)
def put(D,k,v,f):
    z=[n for n,m in v[1] if m==0]   # Pearson prints 0 under grades this exam does not have (4PM1 stops at 3)
    if z:
        if D is not None and z!=[n for n,_ in v[1]][-len(z):]: B.append((f,'0 in the middle',k,v))
        Z[k[0][:4] if isinstance(k,tuple) else k[:4]].append(tuple(z)); v=(v[0],tuple(x for x in v[1] if x[1]!=0))
    if k in D and D[k][0]!=v: B.append((f,'listed twice, not the same',k,D[k][0],v))
    D.setdefault(k,(v,f))
def title(txt,f,mon,yr):
    m={'Jan':'January','Jun':'June','Oct':'October','Nov':'November'}[mon]
    if not re.search(m+r'\s+'+yr,txt[:400]): B.append((f,'title says something else',txt[:120]))
for f in sorted(glob.glob('pdf/edx/*.pdf')):
    kind,yr,mon=re.match(r'pdf/edx/(ial|ig_notional|ig)_(\d{4})_(\w{3})\.pdf',f).groups(); ses=f'{yr}|{SER[mon]}'
    L=lines(f); n=[' '.join(w[4] for w in ws) for _,_,ws in L]; title('\n'.join(n),f,mon,yr); head=None; last=None; before=(len(P),len(C))
    for i,(pi,y,ws) in enumerate(L):
        ws=[w if not re.match(r'^[A-Za-z]{3,}Raw$',w[4]) else (*w[:4],'Raw') for w in ws]; T=[w[4] for w in ws]; s=n[i]
        if 'Max' in T and 'Mark' in T:
            h=[(w[4],cx(w)) for w in ws[T.index('Mark')+1:]]; names=[a for a,_ in h]
            if kind=='ial': head=[(a.upper(),x) for a,x in h if re.match(r'^(a\*|[a-eu])$',a,re.I)]; assert len(head)==len(h) or B.append((f,'odd header',s)) or True
            elif names[:1]==['9'] and names[-1].upper()=='U': head=h
            elif names[:1]==['99']: head=None       # double award
            else:
                if not all(re.match(r'^(a\*|[a-gu])$',a,re.I) for a in names): B.append((f,'odd header',s))
            continue
        if kind=='ial':
            m=re.match(r'^W([A-Z]{2})(\d{2})$',T[0])
            if T[0]=='YLA1' and 'Raw' in T:      # law is not split in units: both papers together
                j=T.index('Raw'); g=under(ws[j+2:],head,f+' '+s)
                if g and g.pop('U',0)==0: put(C,(f'YLA11|{ses}',()),(int(T[j+1]),tuple(g.items())),f)
                continue
            if m and m[1] in UNIT and 'Raw' not in T: B.append((f,'unit without Raw',s))
            if m and m[1] in UNIT and 'Raw' in T:
                j=T.index('Raw'); t=' '.join(T[1:j]) or n[i-1]; u='W'+m[1]+m[2]   # a long title runs over the lines above and below
                if j==1 and not re.match(r'^Unit \d[A-Z]?:',t): B.append((f,'no title',s,t)); continue
                v=re.match(r'^(?:Unit )?[A-Z]{0,2}\d ?([A-Z])?:',t); var=(v and v[1]) or ''
                e=re.search(r'\d([RAU])$',t)
                if e: var=e[1]
                if not NUM.match(T[j+1]): B.append((f,'no max',s)); continue
                g=under(ws[j+2:],head,f+' '+s)
                if g is None: continue
                if g.pop('U',0)!=0: B.append((f,'U is not 0',s))
                put(P,f'{UNIT[m[1]]}|{ses}|{u}|{var}',(int(T[j+1]),tuple(g.items())),f)
            continue
        if last and T[0] not in ('Paper','Paper(s)'):
            if kind=='ig': put(C,(f'{last[0]}|{ses}',()),last[1:3],f)      # no papers printed: the only entry for this subject
            else: B.append((f,'row without paper',last[3]))
            last=None
        if re.match(r'^4[A-Z]{2}\d$',T[0]):
            if T[0] not in IG: continue
            k='Raw' if kind=='ig_notional' else 'Subject'
            if '#N/A' in T: continue      # leftovers of the board's own spreadsheet at the end of Nov 2023
            if k not in T: B.append((f,'no '+k,s)); continue
            if head is None: B.append((f,'no header',s)); continue
            j=len(T)-1-T[::-1].index(k)
            g=under(ws[j+2:],head,f+' '+s)
            if g is None: continue
            if g.pop('U',0)!=0: B.append((f,'U is not 0',s))
            last=[T[0],int(T[j+1]),tuple(g.items()),s]; continue
        if T[0] in ('Paper','Paper(s)') and last:
            code,mx,g,row=last; last=None; ps=[paper(x.rstrip(',')) for x in T[1:]]
            if None in ps or not ps: B.append((f,'odd paper',s,row)); continue
            if kind=='ig_notional':
                if len(ps)!=1: B.append((f,'more than one paper',s)); continue
                put(P,f'{code}|{ses}|{ps[0][0]}|{ps[0][1]}',(mx,g),f)
            else: put(C,(f'{code}|{ses}',tuple(a+b for a,b in ps)),(mx,g),f)
    print(f,'papers',len(P)-before[0],'combined',len(C)-before[1])
for k,(v,f) in list(P.items())+list(C.items()):
    m=[x for _,x in v[1]]
    if not m or any(a<=b for a,b in zip(m,m[1:])) or m[0]>v[0]: B.append((f,'not going down',k,v))
for (key,ps) in C:
    if not ps and sum(k==key for k,_ in C)>1: B.append(('no papers but more entries',key))
    for x in ps:
        q=key+'|'+(x[:-1]+'|R' if x.endswith('R') else x+'|')
        if q not in P: B.append(('combined paper is not in the per paper list',key,x))
open('out/edx_paper.jsonl','w').write('\n'.join(json.dumps({'key':k,'max':v[0],'grades':[list(x) for x in v[1]],'file':f}) for k,(v,f) in P.items()))
open('out/edx_combined.jsonl','w').write('\n'.join(json.dumps({'key':k[0],'option':'','papers':list(k[1]),'max':v[0],'grades':[list(x) for x in v[1]],'file':f}) for k,(v,f) in C.items()))
print({k:collections.Counter(v) for k,v in Z.items()}); print(collections.Counter(k.split('|')[-1] for k in P)); print(len(P),len(C),'|',len(B),'problems'); [print(str(b)[:330]) for b in B[:45]]
