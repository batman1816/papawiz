"""Cheap unit tests: python3 -I -m unittest discover -s tools/ingest/tests  (run from the repo root)."""
import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
import difficulty  # noqa: E402
import ocr  # noqa: E402


class Difficulty(unittest.TestCase):
    def spread(self, marks, shift=0.0):
        return [s for s, _ in difficulty.rank(marks, shift)]

    def test_every_paper_has_easy_and_hard(self):
        for n in (3, 5, 10, 25, 40):
            for sh in (-0.1, 0.0, 0.08, 0.18):
                got = self.spread([2] * n, sh)       # MCQ-like: equal marks, position only
                self.assertIn("easy", got)
                self.assertIn("hard", got)
                self.assertIn("medium", got)

    def test_extended_paper_still_has_easy(self):
        got = self.spread([1, 2, 2, 3, 4, 5, 6, 8, 10, 12], difficulty.shift_for("extended"))
        self.assertGreaterEqual(got.count("easy"), 2)

    def test_order_and_edge_cases(self):
        self.assertEqual(difficulty.rank([]), [])
        self.assertEqual(difficulty.rank([4])[0][0], "medium")
        sc = [s for _, s in difficulty.rank([1, 2, 3, 4, 5, 6])]
        self.assertEqual(sc, sorted(sc))
        self.assertEqual(difficulty.rank([1, 9])[0][0], "easy")
        self.assertEqual(difficulty.rank([1, 9])[1][0], "hard")


class Garbled(unittest.TestCase):
    def test_scrambled_katakana(self):
        self.assertTrue(ocr.is_garbled(["\uff7a\uff7b\uff7c\uff7d" * 6, "\uff86\uff87\uff88" * 6]))

    def test_cid(self):
        self.assertTrue(ocr.is_garbled(["(cid:44)(cid:1)(cid:1)(cid:9)" * 4]))

    def test_normal_text(self):
        words = "Calculate the mass of box A and the mass of box B [3]".split()
        self.assertFalse(ocr.is_garbled(words))

    def test_ascii_gibberish_long_page(self):
        self.assertTrue(ocr.is_garbled(["xqz%d" % i for i in range(80)]))


if __name__ == "__main__":
    unittest.main()
