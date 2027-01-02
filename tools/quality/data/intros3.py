import json,re,collections,sys
sys.path[:0]=['/home/user/papawiz/tools/quality','/home/user/papawiz/tools/ingest','/tmp/claude-0/s/711542353282/scratchpad/lostink']
from concurrent.futures import ProcessPoolExecutor
import pypdfium2 as pdfium, redraw, lost_ink
from intros2 import rest
P='/tmp/claude-0/s/711542353282/scratchpad/'; FOLD=[P+'sorting/pdf',P+'collect/mirror']
def one(job):
    path,rows=job; redraw.LINES.clear(); doc=pdfium.PdfDocument(path); out=[]; cam='/CAIE/' in rows[0][4]
    for r in rows:
        pno,box,src=r[2][0]
        if src: continue
        L=[q for q in redraw.lines_on(doc,pno) if 55<q[1] and q[3]<=box[1]+3 and q[0]<560 and q[2]>45]
        ends=[k for k,q in enumerate(L) if redraw.PEARSON.search(q[4]) or (cam and redraw.MARK.search(q[4]))]
        L=L[ends[-1]+1:] if ends else L
        # not what another question shows, unless it stands behind that question's printed total
        def taken(q):
            for o in rows:
                if o is r: continue
                for p,b,s in o[2]:
                    if p==pno and not s and q[1]>=b[1]-2 and q[3]<=b[3]+2:
                        if cam: return True
                        # Pearson: only if the other question has not ended before this page part
                        full=[z for z in redraw.lines_on(doc,pno) if (m:=redraw.PEARSON.search(z[4])) and m[1]==str(o[6])]
                        ended=any(z[3]<=q[1]+2 for z in full) or any(any((m:=redraw.PEARSON.search(z[4])) and m[1]==str(o[6]) for z in redraw.lines_on(doc,pp)) for pp,bb,ss in o[2] if pp<pno)
                        if not ended: return True
            return False
        L=[q for q in L if not taken(q)]
        t=' '.join(q[4] for q in L); w=rest(t)
        if len(re.findall(r'[A-Za-z]{3,}',w))>=4: out.append([r[0],pno,round(min(q[1] for q in L)),round(box[1]),w,r[5],r[4].rsplit('/',1)[1],r[6],cam,r[4].split('/')[-4] if not cam else '',t])
    doc.close(); return out
if __name__=='__main__':
    rows=json.load(open(P+'lostink/rows.json')); known={x[0] for x in json.load(open(P+'lostink/intros.json'))}; papers={r[4] for r in rows if r[0] in known}; by=collections.defaultdict(list)
    for r in rows:
        if r[4] in papers: by[r[4]].append(r)
    jobs=[(p,rs) for u,rs in by.items() if (p:=lost_ink.find(u,FOLD))]
    with ProcessPoolExecutor(3) as pool: out=[x for o in pool.map(one,jobs,chunksize=8) for x in o]
    json.dump(out,open(P+'lostink/intros3.json','w')); print(len(out),collections.Counter((x[5],x[8]) for x in out))
