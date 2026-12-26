import json, os, subprocess, concurrent.futures as cf
R='https://www.cambridgeinternational.org'
def one(l):
    f='pdf/cie/'+l[1].split('/')[-1]
    if not os.path.exists(f) or os.path.getsize(f)<5000:
        subprocess.run(['curl','-s','-L','--max-time','60','--retry','3','--retry-delay','2','-o',f,R+l[1]])
    ok=os.path.exists(f) and open(f,'rb').read(5)==b'%PDF-'; return ok,f
L=json.load(open('cie_links.json')); bad=[]
with cf.ThreadPoolExecutor(4) as ex:
    for i,(ok,f) in enumerate(ex.map(one,L)):
        if not ok: bad.append(f)
        if i%50==49: print(i+1,flush=True)
print('done',len(L),'bad',bad)
