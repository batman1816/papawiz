import json, re, os, subprocess, urllib.parse, concurrent.futures as cf
R='https://qualifications.pearson.com'; L={}
for q in ('InternationalGCSE','InternationalAdvancedLevel'):
    for i,t in json.load(open(f'edx_{q}.json')):
        m=re.search(r'(January|June|October|November)\s*(20\d\d)',t)
        if not m or not 2021<=int(m[2])<=2026 or not re.search(r'International (GCSE|A Level)',t,re.I) or 'Modular' in t: continue
        kind='ial' if re.search('A Level',t,re.I) else 'ig_notional' if re.search('Notional',t,re.I) else 'ig'
        L[f'{kind}_{m[2]}_{m[1][:3]}.pdf']=(i,' '.join(t.split()))
def one(x):
    f,(i,t)=x; p='pdf/edx/'+f
    if not os.path.exists(p): subprocess.run(['curl','-s','-L','--max-time','60','--retry','3','-o',p,R+urllib.parse.quote(i)])
    return f,t,os.path.getsize(p),open(p,'rb').read(5)==b'%PDF-'
with cf.ThreadPoolExecutor(4) as ex:
    for r in sorted(ex.map(one,sorted(L.items()))): print(*r)
json.dump(L,open('edx_sources.json','w'),indent=0)
