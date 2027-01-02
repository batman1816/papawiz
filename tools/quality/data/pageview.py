"""pageview.py <out.png> paper:page[:y0:y1] ... : parts of original pages side by side"""
import json,sys
sys.path[:0]=['/home/user/papawiz/tools/quality','/home/user/papawiz/tools/ingest']
import pypdfium2 as pdfium, lost_ink
from PIL import Image, ImageDraw
P='/tmp/claude-0/s/711542353282/scratchpad/'; R=json.load(open(P+'lostink/rows.json')); ims=[]
for a in sys.argv[2:]:
    k=a.split(':'); u=next(r[4] for r in R if k[0] in r[4]); d=pdfium.PdfDocument(lost_ink.find(u,[P+'sorting/pdf',P+'collect/mirror'])); z=1.35
    im=d[int(k[1])-1].render(scale=z).to_pil().convert('RGB')
    if len(k)>3: im=im.crop((0,int(float(k[2])*z),im.width,int(float(k[3])*z)))
    ImageDraw.Draw(im).text((4,2),a,fill=(200,0,0)); ims.append(im)
W=sum(i.width+8 for i in ims); H=max(i.height for i in ims); s=Image.new('RGB',(W,H),(255,170,170)); x=0
for i in ims: s.paste(i,(x,0)); x+=i.width+8
s.save(sys.argv[1]); print(s.size)
