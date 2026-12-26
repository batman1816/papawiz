"""Reads Cambridge grade threshold tables. Every number is tied to the grade whose header it stands under."""
import re, glob, json, subprocess, sys, html, concurrent.futures as cf
SER={'June':'May/Jun','November':'Oct/Nov','March':'Feb/Mar'}
GR=['A*','A','B','C','D','E','F','G']
def lines(f):
    x=subprocess.run(['pdftotext','-bbox',f,'-'],capture_output=True).stdout.decode('utf8','replace'); out=[]
    for pi,pg in enumerate(x.split('<page ')[1:]):
        W=[(float(a),float(b),float(c),float(d),html.unescape(t)) for a,b,c,d,t in re.findall(r'<word xMin="([\d.-]+)" yMin="([\d.-]+)" xMax="([\d.-]+)" yMax="([\d.-]+)">(.*?)</word>',pg)]
        W.sort(key=lambda w:((w[1]+w[3])/2,w[0])); L=[]
        for w in W:
            y=(w[1]+w[3])/2
            if L and abs(L[-1][0]-y)<3.2: L[-1][1].append(w)
            else: L.append([y,[w]])
        out+= [(pi,y,sorted(ws)) for y,ws in L]
    return out
DASH=re.compile(r'^[–—-]$'); NUM=re.compile(r'^\d{1,4}$')
def cx(w): return (w[0]+w[2])/2
def row(cells,head,where,bad):
    """cells: words after the max mark; head: [(grade,x)]."""
    if len(cells)!=len(head): bad.append((where,'cells %d of %d'%(len(cells),len(head)),' '.join(c[4] for c in cells))); return None
    g=[]
    for c,(name,x) in zip(cells,head):
        near=min(head,key=lambda h:abs(h[1]-cx(c)))[0]
        if near!=name: bad.append((where,'column',name,near,c[4])); return None
        if NUM.match(c[4]): g.append([name,int(c[4])])
    return g
def read(f):
    L=lines(f); txt='\n'.join(' '.join(w[4] for w in ws) for _,_,ws in L); bad=[]; papers=[]; combos=[]
    m=re.search(r'Syllabus (\d{4})\b.{0,160}?in\s+the\s+(June|March|November)\s+(20\d\d)',txt,re.S|re.I)
    if not m: return f,None,[],[],[(f,'no syllabus line',txt[:200])]
    code,ser,yr=m[1],SER[m[2]],m[3]
    t=re.search(r'thresholds\s*[–-]\s*(\w+)\s+(20\d\d)',txt)
    if t and (t[1],t[2])!=(m[2],m[3]): bad.append((f,'title and text disagree',m[0],t[0]))
    u=set(re.findall(r'\((\d{4})\)',txt)); 
    if u and u!={code}: bad.append((f,'other syllabus code in file',code,sorted(u)))
    n=[' '.join(w[4] for w in ws) for _,_,ws in L]
    head=None; mode=None; style=None; pend=None; pre=[]
    COMP=re.compile(r'^\d{1,2}(/\d{1,2})?,?$')
    for i,(pi,y,ws) in enumerate(L):
        T=[w[4] for w in ws]; s=n[i]
        ws=[w for w in ws if w[4]!='™']; T=[w[4] for w in ws]
        if not T: continue
        gs=[(w[4].upper(),cx(w)) for w in ws if w[4].upper() in GR]
        if len(gs)>=5 and [g for g,_ in gs]==[g for g in GR if g in [x for x,_ in gs]]:
            around=' '.join(n[max(0,i-5):i+5]); head=gs; pend=None; pre=[]
            if re.search(r'raw|available',' '.join(n[max(0,i-3):i+3]),re.I) and not re.search(r'Combination',around): mode='comp'
            else: mode='opt'; style='new' if re.search(r'weighted',around) and not re.search('Option',around) else 'max' if re.search(r'mark after',around) else 'nomax'
            continue
        if T[0]=='Component' and len(T)>2 and re.match(r'^\d{1,2}$',T[1]):
            if mode!='comp' or not head: bad.append((f,'component outside table',s)); continue
            if not NUM.match(T[2]): bad.append((f,'no max',s)); continue
            if code=='0500' and len(ws)==8: continue   # speaking and listening: graded 1 to 5 on its own, not a paper
            r=row(ws[3:],head,f+' '+s,bad)
            if r is not None: papers.append([T[1],int(T[2]),r,s])
            continue
        if mode!='opt': continue
        if all(COMP.match(x) for x in T) and len(T)<len(head):
            if pend and pend[2][-1].endswith(','): pend[2]+=T
            elif not pend or not pend[2][-1].endswith(','): pre+=T
            continue
        k=len(head); cells=ws[-k:]; rest=ws[:-k]
        if len(ws)>k and all(NUM.match(c[4]) or DASH.match(c[4]) for c in cells):
            R=[w[4] for w in rest]; opt=''
            if style!='new' and R:
                opt=R.pop(0)
                if R and re.match(r'^\([A-Z0-9]{2,5}\)$',R[0]): opt=R.pop(0)[1:-1]
                if DASH.match(opt): opt=''
                elif not re.match(r'^[A-Z0-9]{1,5}$',opt): bad.append((f,'odd option code',s)); continue
            mx=None
            if style=='max': mx=R.pop(0) if R else ''
            elif style=='new': mx=R.pop() if R else ''
            if mx is not None and not NUM.match(mx or ''): bad.append((f,'no max in option',s)); continue
            if pre: R=pre+R; pre=[]
            if not R or not all(COMP.match(x) for x in R): bad.append((f,'odd components',s)); pend=None; continue
            r=row(cells,head,f+' '+s,bad)
            if r is None: continue
            pend=[opt,int(mx) if mx else None,R,r,s]; combos.append(pend)
        elif sum(bool(re.search(r'\d',x)) for x in T)>2 and not re.search(r'customer|©|info@',s,re.I): bad.append((f,'unread line',s))
    if pre: bad.append((f,'left over components',pre))
    out=[]; one=re.search(r'maximum total mark for this syllabus, after weighting has been applied, is (\d+)(?: for A\s+Level, (\d+) for\s+A2-\s*only\s+A\s+Level,? and (\d+) for AS Level)?\s*\.',txt); two=re.search(r'after weighting has been applied, is (\d+) for the Extended option\s+and (\d+) for the Core option',txt)
    def printed(cs,r):
        if two: return int(two[1]) if any(c[0] in '24' for c in cs) else int(two[2])
        if not one: return None
        if not one[2]: return int(one[1])
        if r[0][0]!='A*': return int(one[3])
        return int(one[1]) if any(c[0]=='1' for c in cs) else int(one[2])
    for o,mx,cs,r,s in combos:
        if cs[-1].endswith(','): bad.append((f,'components cut off',s,cs)); continue
        if any(not c.endswith(',') for c in cs[:-1]): bad.append((f,'comma missing between components',s,cs)); continue
        cs=[c.rstrip(',') for c in cs]; out.append([o,mx if mx else printed(cs,r) if r else None,cs,r,s])
    return f,(code,yr,ser),papers,out,bad
if __name__=='__main__':
    F=sorted(glob.glob('pdf/cie/*.pdf')); P=[];C=[];B=[]; seen={}; carried=nomax=0
    with cf.ProcessPoolExecutor(2) as ex:
        for f,k,p,c,b in ex.map(read,F,chunksize=8):
            B+=b
            if not k: continue
            if k in seen: B.append((f,'same syllabus and session as',seen[k]))
            seen[k]=f; key='|'.join(k)
            if not p: B.append((f,'no papers'))
            if not c: B.append((f,'no options'))
            if any(x[1] is None for x in c) : B.append((f,'max nowhere'))
            for comp,mx,g,s in p: P.append({'key':key+'|'+comp[0]+'|'+comp[1:],'max':mx,'grades':g,'file':f})
            known={x[0] for x in p}
            for o,mx,cs,g,s in c:
                if not set(cs)<=known: carried+=1; continue   # carry-forward of marks from an earlier session: not a set of papers a student sits now
                if mx is None: nomax+=1; continue             # Cambridge did not print the maximum: leave out, never work it out ourselves
                C.append({'key':key,'option':o,'papers':cs,'max':mx,'grades':g,'file':f})
    for r in P+C:
        v=[m for _,m in r['grades']]
        if not v or any(a<=b for a,b in zip(v,v[1:])) or (r['max'] and v[0]>r['max']): B.append((r['file'],'grades not going down or empty',r['key'],r.get('option'),r['max'],r['grades']))
    for n,x in (('cie_paper',P),('cie_combined',C)): open(f'out/{n}.jsonl','w').write('\n'.join(json.dumps(r) for r in x))
    print(len(F),'files',len(P),'papers',len(C),'options','carried forward',carried,'without a printed maximum',nomax,'|',len(B),'problems')
    for b in B[:40]: print(b)
    Y={}
    for r in P: y=r['key'].split('|'); Y[(y[1],y[2])]=Y.get((y[1],y[2]),0)+1
    print(sorted(Y.items()))
