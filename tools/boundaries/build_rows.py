"""out/*.jsonl → out/rows.jsonl, exactly as public.grade_boundaries wants them. Checks the same rules as the table does."""
import json, re, collections, sys, hashlib
R=lambda f:[json.loads(l) for l in open(f) if l.strip()]
KEY=re.compile(r'^[A-Z0-9]{2,12}\|(19|20)\d{2}\|(Jan|Feb/Mar|May/Jun|Oct/Nov)(\|[A-Z0-9][A-Z0-9./()-]{0,11}\|[A-Z0-9./()-]{0,6})?$')
rows={}; other=0
def add(scope,to,opt,papers,mx,grades,file):
    g=[{'grade':a.upper(),'min':b} for a,b in grades]; m=[x['min'] for x in g]
    assert KEY.match(to) and (to.count('|')==4)==(scope=='paper'),to
    assert re.match(r'^[A-Z0-9]{0,8}$',opt),(to,opt)
    assert g and all(a>b for a,b in zip(m,m[1:])) and mx>=m[0] and m[-1]>0 and len({x['grade'] for x in g})==len(g) and 'U' not in [x['grade'] for x in g],(to,g)
    r={'scope':scope,'applies_to':to,'option_code':opt,'papers':papers,'max_mark':mx,'grades':g}
    if (to,opt) in rows: assert rows[(to,opt)][0]==r,('two different tables for one place',rows[(to,opt)][0],r); return
    rows[(to,opt)]=(r,file)
P=R('out/cie_paper.jsonl')+R('out/edx_paper.jsonl')
have={r['key'] for r in P}
for r in P:
    add('paper',r['key'],'',None,r['max'],r['grades'],r['file'])
    c,y,s,p,v=r['key'].split('|')
    if p=='0':                                   # component 01: also found when a file is simply called "paper 1"
        k=f'{c}|{y}|{s}|{v}|'
        if k not in have and not any(h.startswith(f'{c}|{y}|{s}|{v}|') for h in have): add('paper',k,'',None,r['max'],r['grades'],r['file']); other+=1
def own(papers):
    """Boards that print no option code get one of ours. It always starts with 0, no board code does, and students never see it."""
    if not papers: return ''
    n=int(hashlib.sha1('+'.join(papers).encode()).hexdigest(),16); t=''
    for _ in range(7): n,d=divmod(n,36); t+='0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ'[d]
    return '0'+t
seen={}; dup=0; cols=collections.Counter()
for r in R('out/cie_combined.jsonl')+R('out/edx_combined.jsonl'):
    ps=r['papers']; k=(r['key'],tuple(sorted(ps))); v=(r['max'],[tuple(g) for g in r['grades']])
    if k in seen: assert seen[k]==v,('same papers, other numbers',k,seen[k],v); dup+=1; continue
    seen[k]=v; o=r.get('option') or ''
    if o.startswith('0'): sys.exit(('board code starts with 0',r))
    add('combined',r['key'],o or own(ps),ps or None,r['max'],r['grades'],r['file'])
open('out/rows.jsonl','w').write('\n'.join(json.dumps(r) for r,_ in rows.values()))
n=collections.Counter(r['scope'] for r,_ in rows.values()); print(dict(n),'extra names',other,'same papers twice',dup)
t=collections.Counter()
for r,_ in rows.values():
    if r['scope']=='combined':
        for p in r['papers'] or ['*']: t[(r['applies_to'],p)]+=1
print('most tables on one paper',t.most_common(5)); print('longest list of papers',max((len(r['papers'] or []) for r,_ in rows.values())))
print([ (r['applies_to'],r['option_code'],r['papers']) for r,_ in rows.values() if r['scope']=='combined' and len(r['option_code'])>4][:6])
