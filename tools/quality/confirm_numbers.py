"""Is the question number printed beside each picture's first line in the source PDF? Writes <work>/numbers.json: id -> the number or null.
    PY -I tools/quality/confirm_numbers.py"""
import collections, glob, json, os, re, sys
from concurrent.futures import ProcessPoolExecutor
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, os.path.join(HERE, '..', 'ingest')]
import pypdfium2 as pdfium
from dump import load_docs, load_rows
from fetch import Fetcher
S = '/tmp/claude-0/s/711542353282/scratchpad/sorting'
files = [f for f in glob.glob(S + '/raw/*') if os.path.isfile(f)]
rows = load_rows([f for f in files if 'docs' not in f]); docs = load_docs(files)
by = collections.defaultdict(list)
for r in rows:
    if r['crop']: by[r['src']].append(r)
F = Fetcher(S + '/pdf', log=lambda *x: None)

def one(src):
    out = {}
    try:
        path = F.path_for(docs[src][0])
        if not os.path.exists(path): return {r['id']: 'no file' for r in by[src]}
        doc = pdfium.PdfDocument(path)
        for r in by[src]:
            s = next((s for s in r['crop'][1] if not s[2]), None)
            if not s: out[r['id']] = None; continue
            page = doc[s[0] - 1]; top_edge = page.get_mediabox()[3]; x0, top, x1, bottom = s[1]; tp = page.get_textpage()
            best = None
            for up, down in ((4, 16), (8, 22), (14, 30)):   # the number stands on the first line, a little higher or lower
                t = tp.get_text_bounded(left=0, bottom=top_edge - (top + down), right=x0 + 16, top=top_edge - (top - up))
                t = re.sub(r'\*[^*]*\*|[A-Z]?\d{4,}[A-Z]?\d*', ' ', t)
                n = [m[1] for ln in t.splitlines() if (m := re.match(r'\s*([0-9]{1,2})(?![0-9]|\.[0-9])', ln))]
                if n: best = n[0].lstrip('0') or '0'; break
            out[r['id']] = best; tp.close()
        doc.close()
    except Exception as e: return {**{r['id']: 'error ' + type(e).__name__ for r in by[src]}, **out}
    return out

if __name__ == '__main__':
    res = {}
    with ProcessPoolExecutor(2) as pool:
        for o in pool.map(one, list(by), chunksize=20): res.update(o)
    json.dump(res, open(S + '/numbers.json', 'w'))
    R = {r['id']: r for r in rows}; c = collections.Counter()
    for i, v in res.items():
        r = R[i]; c[(r['board'].split()[0], 'same' if v == r['n'] else 'none' if v is None else 'problem' if not str(v).isdigit() else 'other')] += 1
    print(c)
