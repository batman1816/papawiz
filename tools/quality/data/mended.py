import json,sys
sys.path[:0]=['/home/user/papawiz/tools/quality','/home/user/papawiz/tools/drive','/home/user/papawiz/tools/ingest']
import pypdfium2 as pdfium, lost_ink
from PIL import Image, ImageDraw, ImageFont
W=sys.argv[1]; d=[r for r in json.load(open(W+'/drawn.json')) if 'error' not in r]; R={r[0]:r for r in json.load(open(W+'/rows.json'))}; PL={r['id']:r for r in json.load(open(W+'/plan.json'))}
if len(sys.argv)>3: d=d[int(sys.argv[3]):int(sys.argv[4])]
C,w,h=6,375,430; f=ImageFont.load_default(size=12); sheet=Image.new('RGB',(C*w,-(-len(d)//C)*h),'white'); g=ImageDraw.Draw(sheet)
for k,r in enumerate(d):
    pdf=pdfium.PdfDocument(f"{W}/new/{r['asset']}.pdf"); ims=[]
    for j in range(len(pdf)):
        a,dpi=lost_ink.raster(pdf[j]); im=Image.fromarray(a).convert('L'); ims.append(im.resize((int(im.width*72/dpi*1.0),max(1,int(im.height*72/dpi*1.0))),Image.LANCZOS))
    W0=max(i.width for i in ims); t=Image.new('RGB',(W0,sum(i.height+4 for i in ims)),(255,170,170)); y=0
    for i in ims: t.paste(i.convert('RGB'),(0,y)); y+=i.height+4
    t.thumbnail((w-6,h-20)); x,yy=(k%C)*w,(k//C)*h; sheet.paste(t,(x+3,yy+17)); p=PL[r['id']]; q=R[r['id']]
    g.text((x+3,yy+2),f"{k+1}. {q[4].rsplit('/',1)[1][-26:]} q{q[6]} {q[5][:4]} {'add ' if p['add'] else ''}{'cut ' if p['cut'] else ''}{'drop ' if p['drop'] else ''}{'before' if p['before'] else ''}",fill=(0,0,180),font=f); g.rectangle((x,yy,x+w-1,yy+h-1),outline=(150,)*3)
sheet.save(sys.argv[2]); print(sheet.size,len(d))
