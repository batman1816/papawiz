"""venv/python -I sheet.py <pick.json: [[id, caption]]> <out.png> <live.json or raw folder> [cols] [cell w] [cell h]"""
import glob, json, os, sys
sys.path[:0] = ['/home/user/papawiz/tools/quality', '/home/user/papawiz/tools/ingest']
import pypdfium2 as pdfium
from PIL import Image, ImageDraw, ImageFont
from dump import load_rows
import lost_ink
pick = json.load(open(sys.argv[1])); src = sys.argv[3]; C, W, H = (int(v) for v in (sys.argv[4:7] or (6, 370, 400)))
R = {r['id']: r for r in load_rows([src] if src.endswith('.json') else [f for f in glob.glob(src + '/*') if os.path.isfile(f) and 'docs' not in f])}
f = ImageFont.load_default(size=12); sheet = Image.new('RGB', (C * W, -(-len(pick) // C) * H), 'white'); g = ImageDraw.Draw(sheet)
for k, (i, cap) in enumerate(pick):
    r = R[i]; p = f"{lost_ink.PICS}/{r['crop'][0].split('/')[1].split('.')[0]}"; pdf = pdfium.PdfDocument(open(p, 'rb').read()); ims = []
    for j in range(len(pdf)):
        a, dpi = lost_ink.raster(pdf[j]); im = Image.fromarray(a).convert('L'); z = 100 / dpi; ims.append(im.resize((max(1, int(im.width * z)), max(1, int(im.height * z))), Image.LANCZOS))
    t = Image.new('RGB', (max(i.width for i in ims), sum(i.height + 5 for i in ims)), (255, 170, 170)); y = 0
    for im in ims: t.paste(im.convert('RGB'), (0, y)); y += im.height + 5
    t.thumbnail((W - 6, H - 20)); x, yy = (k % C) * W, (k // C) * H; sheet.paste(t, (x + 3, yy + 17))
    g.text((x + 3, yy + 2), f"{k + 1}. {r['code']} {r['yr']} {str(r['ser'])[:3]} {r['pn']}{r['var'] or ''} q{r['n']} [{r['m']}] {cap}"[:62], fill=(0, 0, 180), font=f); g.rectangle((x, yy, x + W - 1, yy + H - 1), outline=(150,) * 3)
sheet.save(sys.argv[2]); print(sheet.size, len(pick))
