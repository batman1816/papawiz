"""tops.py <pick.json: [[id, caption]]> <out.png> <live.json or raw folder> <points of height> [cols] : the top of each question's first piece"""
import glob, json, os, sys
sys.path[:0] = ['/home/user/papawiz/tools/quality', '/home/user/papawiz/tools/ingest']
import pypdfium2 as pdfium
from PIL import Image, ImageDraw, ImageFont
from dump import load_rows
import lost_ink
pick = json.load(open(sys.argv[1])); src = sys.argv[3]; pts = float(sys.argv[4]); C = int(sys.argv[5]) if len(sys.argv) > 5 else 6; W = 2250 // C; z = (W - 8) / 500; H = int(pts * z) + 20
R = {r['id']: r for r in load_rows([src] if src.endswith('.json') else [f for f in glob.glob(src + '/*') if os.path.isfile(f) and 'docs' not in f])}
f = ImageFont.load_default(size=12); sheet = Image.new('RGB', (C * W, -(-len(pick) // C) * H), 'white'); g = ImageDraw.Draw(sheet)
for k, (i, cap) in enumerate(pick):
    r = R[i]; pdf = pdfium.PdfDocument(open(f"{lost_ink.PICS}/{r['crop'][0].split('/')[1].split('.')[0]}", 'rb').read())
    a, dpi = lost_ink.raster(pdf[0]); im = Image.fromarray(a[:int(pts * dpi / 72)]).convert('L'); im = im.resize((max(1, int(im.width * 72 / dpi * z)), max(1, int(im.height * 72 / dpi * z))), Image.LANCZOS)
    x, y = (k % C) * W, (k // C) * H; sheet.paste(im.convert('RGB'), (x + 3, y + 17))
    g.text((x + 3, y + 2), f"{k + 1}. {r['code']} {r['yr']} {str(r['ser'])[:3]} {r['pn']}{r['var'] or ''} q{r['n']} [{r['m']}] {cap}"[:int(W / 6.3)], fill=(0, 0, 180), font=f); g.rectangle((x, y, x + W - 1, y + H - 1), outline=(150,) * 3)
sheet.save(sys.argv[2]); print(sheet.size, len(pick))
