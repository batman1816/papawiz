import json, collections
R=lambda f:[json.loads(l) for l in open(f) if l.strip()]
def norm(g,k): return tuple((a.upper(),int(b)) for a,b in g if not (int(b)==0 and k.startswith(('4PM1','4MB1'))))
A={r['key']:(r['max'],norm(r['grades'],r['key'])) for f in ('cie','edx') for r in R(f'out/{f}_paper.jsonl')}
Bs={r['key']:(r['max'],norm(r['grades'],r['key'])) for r in R('second/paper.jsonl')}
same=sum(A[k]==Bs[k] for k in A if k in Bs); diff=[(k,A[k],Bs[k]) for k in A if k in Bs and A[k]!=Bs[k]]
print('papers: mine',len(A),'second',len(Bs),'same',same,'different',len(diff))
for d in diff[:12]: print('  ',d)
print(' only mine',[k for k in A if k not in Bs][:12]); print(' only second',[k for k in Bs if k not in A][:30])
def cset(rows):
    D=collections.defaultdict(set)
    for r in rows: D[(r['key'],tuple(sorted(r['papers'])))].add((r['max'],norm(r['grades'],r['key'])))
    return D
C=cset([r for f in ('cie','edx') for r in R(f'out/{f}_combined.jsonl')]); D=cset(R('second/combined.jsonl'))
s=sum(C[k]==D.get(k) for k in C); print('combined sets: mine',len(C),'second',len(D),'same',s)
for k in C:
    if C[k]!=D.get(k): print('  diff',k,C[k],D.get(k))
miss=[k for k in D if k not in C]; print(' only second',len(miss),collections.Counter('7x/8x/9x carried' if any(p[:1] in '789' for p in k[1]) else 'other' for k in miss)); print([k for k in miss if not any(p[:1] in '789' for p in k[1])][:40])
