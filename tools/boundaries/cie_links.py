"""Collects the grade threshold PDFs of our Cambridge syllabuses from Cambridge's own session pages."""
import re, json, subprocess, concurrent.futures as cf, html
R='https://www.cambridgeinternational.org'
CODES=set('0417 0450 0452 0455 0478 0500 0580 0606 0610 0620 0625 8291 9084 9609 9618 9700 9701 9702 9706 9708 9709 9990 1123 2210 2281 3204 4024 4037 5014 5054 5070 5090 7094 7115 7707'.split())
def get(u):
    r=subprocess.run(['curl','-s','-L','--max-time','40','--retry','2','-w','\n%{http_code}',u],capture_output=True); t=r.stdout.decode('utf8','replace'); b,c=t.rsplit('\n',1); return c,b
pages=set()
for n in ('cie_igcse','cie_o','cie_al'):
    s=open(f'pages/{n}.html',encoding='utf8',errors='replace').read()
    pages|=set(re.findall(r'href="(/programmes-and-qualifications/[^"]*grade-threshold-tables/[a-z0-9-]+)/?"',s))
out=[]; bad=[]
def one(p):
    c,s=get(R+p+'/'); L=[]
    for h,x in re.findall(r'<a[^>]+href="([^"]+\.pdf)"[^>]*>(.*?)</a>',s,re.S|re.I):
        t=html.unescape(re.sub(r'\s+',' ',re.sub('<[^>]+>','',x))).strip(); L.append((p,h,t))
    return c,p,L
with cf.ThreadPoolExecutor(4) as ex:
    for c,p,L in ex.map(one,sorted(pages)):
        mine=[l for l in L if (m:=re.search(r'\b(\d{4})\b',l[2])) and any(k in CODES for k in re.findall(r'\b\d{4}\b',l[2])) or any(k in CODES for k in re.findall(r'(?<!\d)\d{4}(?!\d)',l[1]))]
        print(c,p.split('grade-threshold-tables/')[0].split('/')[-2],p.split('/')[-1],len(L),len(mine)); out+=mine
json.dump(out,open('cie_links.json','w'),indent=0); print(len(out)); print(out[:3])
