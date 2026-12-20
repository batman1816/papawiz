"""Difficulty heuristic v2: ranks questions *within one paper* (position + marks percentiles), so every
paper with 3+ questions yields an easy / medium / hard spread. Pure functions, no I/O."""
from __future__ import annotations

VERSION = "heuristic v2 (within-paper rank of position and marks)"


def shift_for(tier: str | None, a2: bool = False) -> float:
    """Moves the easy/hard cut-offs: core/foundation papers get more easy, extended/higher and A2 more hard."""
    s = 0.0
    if tier in ("core", "foundation"):
        s = -0.10
    elif tier in ("extended", "higher"):
        s = 0.08
    return s + (0.10 if a2 else 0.0)


def rank(marks: list, shift: float = 0.0) -> list:
    """marks: per-question marks in paper order -> [(slug, score)] in the same order.
    Composite = 0.6 * position + 0.4 * marks-rank (ties by position); the percentile of the composite
    gives the band: easy below ~30%, hard above ~70%, both cut-offs moved by `shift` (clamped to 20-40% / 60-80%)."""
    n = len(marks)
    if n == 0:
        return []
    if n == 1:
        return [("medium", 0.5)]
    sm = sorted(marks)
    comp = []
    for i, m in enumerate(marks):
        lo = sm.index(m)
        mrank = (lo + (sm.count(m) - 1) / 2) / (n - 1)
        comp.append((0.6 * i / (n - 1) + 0.4 * mrank, i))
    order = sorted(range(n), key=lambda i: comp[i])
    pct = [0.0] * n
    for r, i in enumerate(order):
        pct[i] = (r + 0.5) / n
    easy_cut = min(0.40, max(0.20, 0.30 - shift))
    hard_cut = min(0.80, max(0.60, 0.70 - shift))
    out = []
    for p in pct:
        slug = "easy" if p < easy_cut else ("hard" if p >= hard_cut else "medium")
        out.append((slug, round(min(1.0, max(0.0, 0.05 + 0.9 * p + shift / 2)), 3)))
    return out
