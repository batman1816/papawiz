import sys, json
from PIL import Image
out=[]
for f in sys.argv[1:]:
    im=Image.open(f).convert('RGB'); w,h=im.size; px=im.load()
    pts=[(x,y) for y in range(h) for x in range(w) if px[x,y][0]>200 and px[x,y][1]<120 and px[x,y][2]<120]
    xs=[p[0] for p in pts]; ys=[p[1] for p in pts]
    out.append([round(v,3) for v in (min(xs)/w,min(ys)/h,(max(xs)+1-min(xs))/w,(max(ys)+1-min(ys))/h)] if pts else [0,0,0,0])
print(json.dumps(out))
