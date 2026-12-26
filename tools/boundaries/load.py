"""Puts rows.jsonl into public.grade_boundaries as the importer account. Safe to run again: the same place is overwritten.
   load.py <env.sh> <secrets.env> <rows.jsonl> <folder of tools/ingest>"""
import sys, json, time
sys.path.insert(0,sys.argv[4]); from sbclient import Supabase
sb=Supabase(sys.argv[1],sys.argv[2]); rows=[json.loads(l) for l in open(sys.argv[3])]
t=time.time()
for i in range(0,len(rows),400):
    r=sb.http.post(f'{sb.url}/rest/v1/grade_boundaries?on_conflict=applies_to,option_code',data=json.dumps(rows[i:i+400]),
        headers={'Authorization':'Bearer '+sb.token(),'Content-Type':'application/json','Prefer':'resolution=merge-duplicates,return=minimal'},timeout=60)
    if r.status_code>=300: sys.exit((i,r.status_code,r.text[:400]))
    if i==0: print('first 400 ok',round(time.time()-t,1),'s',flush=True)
print('done',len(rows),round(time.time()-t,1),'s')
