"""Mark-scheme parser: per-question compact text, marks and (for MCQ papers) answer keys.

Mark schemes are ruled tables ("Question | Answer | Marks | ..."). Column bounds come from the
vertical table rules when present, else from the header words. Rows without a question id belong
to the row above. Marks are the numbers (or M1/A1/B1 style tokens) in the Marks column; Edexcel's
"Total for Question N = M marks" lines, when present, are taken as the question total.
"""
from __future__ import annotations

import re
from dataclasses import dataclass, field

from pdfmodel import Page
from segment import is_noise_line

ID_RE = re.compile(r"^Q?(\d{1,2})((?:\([a-z]{1,5}\))*)$|^((?:\([a-z]{1,5}\))+)$", re.I)
ID_TOKEN = re.compile(r"^(Q?\d{1,2}(\([a-z]{1,5}\))*|\([a-z]{1,5}\)(\([a-z]{1,5}\))*|[a-z]{1,4}|\d{1,2}\.)$", re.I)
MARK_TOKEN = re.compile(r"^\(?(?:d?M|DM|A|B|C|E|P|SC)?(\d{1,2})\)?(?:ft|FT|f|cao|oe|dep|\*)?$")
STRICT_MARK = re.compile(r"^(?:d?M|DM|A|B)(\d)(?:ft|FT|\*)?$")
TOTAL_RE = re.compile(r"total\s+for\s+question\s+(\d{1,2})\s*(?:=|is)\s*(\d{1,3})\s*marks?", re.I)
HEADER_Q = re.compile(r"^(question|qu\.?|q)$", re.I)
HEADER_M = re.compile(r"^marks?$", re.I)
MAX_TEXT = 2000


@dataclass
class MSQuestion:
    number: int
    marks: int = 0
    total: int | None = None
    key: str | None = None
    page: int = 1
    rows: list = field(default_factory=list)      # (id, text, marks)

    @property
    def scheme_marks(self) -> int:
        return self.total if self.total is not None else self.marks

    def compact(self) -> str:
        out, used = [], 0
        for rid, text, m in self.rows:
            s = (f"{rid} " if rid else "") + text + (f" [{m}]" if m else "")
            s = re.sub(r"\s+", " ", s).strip()
            if not s:
                continue
            if used + len(s) + 1 > MAX_TEXT:
                out.append("…")
                break
            out.append(s)
            used += len(s) + 1
        return "\n".join(out)


def _vrules(pg: Page) -> list:
    xs = sorted(g[0] for g in pg.graphics
                if g[4] in ("line", "rect", "curve") and g[2] - g[0] < 3 and g[3] - g[1] > 12)
    out = []
    for x in xs:
        if not out or x - out[-1] > 4:
            out.append(x)
    return out


def _header(pg: Page):
    """Returns (bottom, q_word, marks_word, answer_x0) or None."""
    for ln in pg.lines:
        qw = [w for w in ln.words if HEADER_Q.match(w.text)]
        if not qw or qw[0].x0 > pg.width * 0.3:
            continue
        near = [w for l2 in pg.lines if abs(l2.top - ln.top) <= 14 for w in l2.words]
        near.sort(key=lambda w: w.x0)
        mw = None
        for i, w in enumerate(near):
            if HEADER_M.match(w.text) and not (i > 0 and near[i - 1].text.lower() in ("partial", "max", "total")):
                mw = w
                break
        if mw is None:
            continue
        others = [w for w in near if w.x0 > qw[0].x1 + 2 and w is not mw and w.text.lower() not in ("number", "no.", "no")]
        ans_x0 = min((w.x0 for w in others), default=mw.x0)
        bottom = max(w.bottom for w in near)
        return bottom, qw[0], mw, ans_x0
    return None


def _columns(pg: Page, hdr):
    bottom, qw, mw, ans_x0 = hdr
    rules = _vrules(pg)
    qcx = (qw.x0 + qw.x1) / 2
    mcx = (mw.x0 + mw.x1) / 2
    if len(rules) >= 3:
        def col(cx):
            for a, b in zip(rules, rules[1:]):
                if a - 1 <= cx <= b + 1:
                    return (a, b)
            return None
        idc, mc = col(qcx), col(mcx)
        if not (mc and mw.x0 >= mc[0] - 1 and mw.x1 <= mc[1] + 1):
            mc = None                       # header straddles rules: rules do not match columns
        if idc and mc and idc != mc:
            return idc, mc
        if idc and idc[1] < mw.x0:
            return idc, (mw.x0 - 15, mw.x1 + 15)
    return (0.0, ans_x0 - 3), (mw.x0 - 15, mw.x1 + 15)


def parse(pages: list) -> dict:
    """pages: pdfmodel pages of a mark scheme -> {question number: MSQuestion}."""
    out: dict = {}
    cols = None
    cur = None
    grp = [None, 0, 0, 0]    # [question, plain numbers, M1/A1/B1 tokens, C1 tokens] of a row group
    loose = not any(_header(pg) for pg in pages)
    for pg in pages:
        hdr = None if loose else _header(pg)
        start_y = 0.0
        if hdr:
            cols = _columns(pg, hdr)
            start_y = hdr[0] + 1
        elif loose:
            cols = ((0.0, pg.width * 0.17), (pg.width * 0.70, pg.width))
        elif cols is None:
            continue
        idc, mc = cols
        for ln in pg.lines:
            if ln.top < start_y or is_noise_line(ln):
                continue
            if ln.top < pg.height * 0.06 or ln.top > pg.height * 0.94:
                continue
            text = ln.text
            mt = TOTAL_RE.search(text)
            if mt:
                n, t = int(mt.group(1)), int(mt.group(2))
                q = out.setdefault(n, MSQuestion(n, page=pg.index + 1))
                q.total = t
                continue
            ids, marks, body = [], 0, []
            plain = lettered = comp = 0
            for w in ln.words:
                cx = (w.x0 + w.x1) / 2
                if idc[0] - 2 <= w.x0 and cx <= idc[1] and ID_TOKEN.match(w.text) and not body:
                    ids.append(w.text)
                    continue
                if mc[0] <= cx <= mc[1]:
                    m = (STRICT_MARK if loose else MARK_TOKEN).match(w.text)
                    if m:
                        marks += int(m.group(1))
                        if w.text.strip("()").isdigit():
                            plain += int(m.group(1))
                        elif w.text.startswith("C"):
                            comp += int(m.group(1))
                        else:
                            lettered += int(m.group(1))
                        continue
                body.append(w.text)
            rid = "".join(ids)
            mid = ID_RE.match(rid) if rid else None
            if mid and mid.group(1):
                n = int(mid.group(1))
                if 1 <= n <= 60:
                    cur = out.setdefault(n, MSQuestion(n, page=pg.index + 1))
            elif rid and not mid:
                body.insert(0, rid)
                rid = ""
            if cur is None:
                continue
            if rid:
                _close_group(grp)
                grp = [cur, 0, 0, 0]
            elif grp[0] is not cur:
                _close_group(grp)
                grp = [cur, 0, 0, 0]
            grp[1] += plain
            grp[2] += lettered
            grp[3] += comp
            btxt = " ".join(body)
            if cur.key is None and body and re.fullmatch(r"[A-D]", body[0]):
                cur.key = body[0]
            if rid or btxt or marks:
                if not rid and cur.rows and not marks and cur.rows[-1][2] == 0:
                    pid, ptxt, pm = cur.rows[-1]
                    cur.rows[-1] = (pid, (ptxt + " " + btxt).strip(), pm)
                else:
                    cur.rows.append((rid, btxt, marks))
    _close_group(grp)
    return out


def _close_group(grp) -> None:
    """A part's marks: the plain numbers in the Marks column when there are any (Cambridge
    prints the part total and lists C1/M1 credit lines below it); else the M1/A1/B1 tokens
    (C1 compensation marks only count when nothing else is given)."""
    q, plain, lettered, comp = grp
    if q is not None:
        q.marks += plain if plain else (lettered if lettered else comp)
        grp[1] = grp[2] = grp[3] = 0
