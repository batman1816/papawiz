"""Shared text normalisation for the topic tools: maths/science-aware tokens, a light
suffix-stripping stemmer and stop words (English function words, exam command words and
syllabus boilerplate). Pure standard library."""
import re
import unicodedata

# Symbols that carry topic signal in maths/science questions -> plain words.
SYMBOLS = [
    ("∫", " integral "), ("√", " root "), ("∛", " root "), ("π", " pi "), ("Σ", " sum "), ("∑", " sum "),
    ("θ", " theta angle "), ("°", " degrees "), ("%", " percent "), ("€", " money "), ("$", " money "),
    ("£", " money "), ("৳", " money "), ("∞", " infinity "), ("≤", " inequality "), ("≥", " inequality "),
    ("<", " inequality "), (">", " inequality "), ("≠", " "), ("∪", " union set "), ("∩", " intersection set "),
    ("∈", " element set "), ("∉", " element set "), ("⊂", " subset set "), ("⊆", " subset set "),
    ("∅", " empty set "), ("ξ", " universal set "), ("Ω", " ohm "), ("λ", " wavelength lambda "), ("μ", " micro "),
    ("Δ", " change delta "), ("→", " arrow "), ("⇌", " equilibrium reversible "), ("⟶", " arrow "),
    ("×", " times "), ("÷", " divide "), ("±", " plus minus "), ("∝", " proportional "), ("ℝ", " real "),
    ("∠", " angle "), ("△", " triangle "), ("∆", " change delta "), ("∂", " partial "), ("ω", " omega "),
    ("α", " alpha "), ("β", " beta "), ("γ", " gamma "), ("σ", " sigma "), ("ρ", " density rho "),
]
RE_DYDX = re.compile(r'\b(d\s*[a-z]\s*/\s*d\s*[a-z]|d2y\s*/\s*dx2|f\s*[\'’]\s*\(\s*x\s*\))')
RE_TRIG = re.compile(r'\b(sin|cos|tan|sec|cosec|cot|arcsin|arccos|arctan)(?=\b|[\dθxyA-HP-W(])')
RE_LOG = re.compile(r'\b(ln|log|lg)(?=\b|[\d(_xy])')
RE_POW = re.compile(r'(?<=[A-Za-z\d)])\s*(\^|\*\*)\s*\(?-?\d|[²³⁴⁵⁶⁷⁸⁹ⁿ]')
RE_WORD = re.compile(r"[a-z][a-z'’\-]*[a-z]|[a-z]")

STOP = set("""
a about above according across after again against all also although always am among an and another any are
around as at be because been before being below between both but by can cannot could did do does doing done down
during each either else enough etc even ever every few for from further given gives giving had has have having he
her here hers him his how however i if in into is it its itself just least less let like made make many may me
might more most much must my near need needs neither never no nor not now of off often on once one only onto or
other others otherwise our out over own per perhaps quite rather same several shall she should since so some such
than that the their them themselves then there therefore these they this those though through thus to together
too toward towards under until up upon us use used uses using very via was we well were what whatever when where
whether which while who whom whose why will with within without would yet you your
describe description state stating explain explanation define definition calculate calculation determine identify
identification show shown outline discuss evaluate evaluation assess assessment analyse analysis compare comparison
suggest recall recognise recognize understand understanding know knowledge demonstrate interpret interpretation
apply application candidate candidates learner learners student students should able including include includes
included e.g eg i.e ie example examples simple basic relevant appropriate following follow form forms way ways
term terms concept concepts idea ideas work working find question questions answer answers mark marks total
part parts write give note notes figure fig diagram table space below above line lines page turn over blank
syllabus paper papers core supplement extended content topic topics level section sections unit units also
continued continue meant qualitatively quantitatively everyday context contexts situation situations sometimes known
""".split())

_SUFFIXES = [
    ("ization", "iz"), ("isation", "iz"), ("izations", "iz"), ("isations", "iz"), ("ations", "at"),
    ("ation", "at"), ("ises", "iz"), ("izes", "iz"), ("ise", "iz"), ("ize", "iz"), ("iveness", "ive"),
    ("fulness", "ful"), ("ousness", "ous"), ("ically", "ic"), ("ality", "al"), ("ivity", "ive"),
    ("ies", "y"), ("sses", "ss"), ("xes", "x"), ("ches", "ch"), ("shes", "sh"), ("ing", ""), ("ed", ""),
    ("ly", ""), ("es", "e"), ("s", ""),
]
_KEEP = {"is", "as", "has", "was", "gas", "bus", "plus", "minus", "lens", "focus", "nucleus", "radius",
         "virus", "stimulus", "calculus", "hypothesis", "analysis", "axis", "basis", "thesis", "emphasis",
         "osmosis", "mitosis", "meiosis", "photosynthesis", "synthesis", "homeostasis", "this", "physics",
         "economics", "statistics", "mathematics", "politics", "genetics", "kinetics", "dynamics",
         "mechanics", "news", "series", "species", "status", "bias", "census", "chaos", "process",
         "glucose", "sucrose", "lactose", "fructose", "cellulose", "speed", "need", "seed", "feed", "bleed",
         "red", "bed", "shed", "breed", "weed", "reed", "thing", "string", "ring", "king", "wing", "spring",
         "sing", "bring", "sibling", "nothing", "anything", "everything", "ceiling", "duckling", "evening",
         "morning", "pudding", "only", "fly", "apply", "supply", "reply", "family", "italy", "july", "early",
         "rely", "ally", "belly", "jelly", "anomaly", "assembly", "monopoly", "oligopoly", "ply", "poly",
         "atlas", "canvas", "alias", "gross", "loss", "less", "mass", "pass", "class", "glass", "grass",
         "stress", "press", "business", "access", "success", "address", "progress", "excess", "boss"}


def stem(w):
    if len(w) <= 3 or w in _KEEP:
        return w
    if w.endswith("es") and w[:-2] in _KEEP:
        return w[:-2]  # lenses -> lens, gases -> gas
    base = w
    for suf, rep in _SUFFIXES:
        if w.endswith(suf) and len(w) - len(suf) >= 3:
            base = w[: -len(suf)] + rep
            if suf in ("ing", "ed") and len(base) >= 3 and base[-1] == base[-2] and base[-1] not in "lsz":
                base = base[:-1]  # running -> run, stopped -> stop
            break
    if len(base) > 4 and base.endswith("e"):
        base = base[:-1]  # measure / measuring -> measur, force / forces -> forc
    return base


def normalise(text):
    t = RE_POW.sub(" power ", text or "")  # before NFKC, which turns superscripts into digits
    t = unicodedata.normalize("NFKC", t)
    t = t.replace("\u2212", "-").replace("\u2013", "-").replace("\u2014", "-")
    for sym, word in SYMBOLS:
        t = t.replace(sym, word)
    t = RE_TRIG.sub(lambda m: " trigonometry " + m.group(1).lower() + " ", t)
    t = RE_LOG.sub(lambda m: " logarithm " + m.group(1).lower() + " ", t)
    t = t.lower()
    t = RE_DYDX.sub(" derivative differentiate ", t)
    return t


def surface_tokens(text):
    """Lower-case words in reading order (no stemming)."""
    out = []
    for w in RE_WORD.findall(normalise(text)):
        w = w.strip("'’-").replace("’", "'")
        if w.endswith("'s"):
            w = w[:-2]
        if w:
            out.append(w)
    return out


def tokens(text, stemmed=True):
    return [stem(w) for w in surface_tokens(text)] if stemmed else surface_tokens(text)


STOP = {stem(w) for w in STOP} | STOP
