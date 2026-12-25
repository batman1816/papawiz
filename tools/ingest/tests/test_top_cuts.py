import io
import os
import sys
import tempfile
import types
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import numpy as np  # noqa: E402

import crop  # noqa: E402
import fix_top_cuts as fix  # noqa: E402
import segment  # noqa: E402
from pdfmodel import Line, Page, Word  # noqa: E402

LINE = (100, 112)                 # the line with the question number; its usual top edge is 98.5
TOP = 98.5


class Drawn:
    """A renderer whose page is a list of black boxes in points."""

    def __init__(self, *boxes):
        self.boxes = boxes

    def page(self, index, dpi, crisp):
        s = dpi / 72.0
        a = np.full((int(800 * s), int(600 * s)), 255, dtype=np.uint8)
        for x0, t, x1, b in self.boxes:
            a[int(round(t * s)):max(int(round(t * s)) + 1, int(round(b * s))),
              int(round(x0 * s)):max(int(round(x0 * s)) + 1, int(round(x1 * s)))] = 0
        return a


PAGE = types.SimpleNamespace(index=0, crop_offset=(0.0, 0.0), graphics=[])
TEXT = (60, 102, 200, 111)        # "Show that", then a formula beside it
BAR = (210, 106, 240, 106.7)


def rise(*boxes, floor=20.0):
    return crop.rise_above(Drawn(*boxes), PAGE, 55, 560, TOP, LINE[1], floor)


class RiseAbove(unittest.TestCase):
    def test_plain_line_keeps_its_top(self):
        self.assertEqual(rise(TEXT), (TOP, None))

    def test_line_of_the_question_before_is_left_out(self):
        self.assertEqual(rise(TEXT, (60, 80, 300, 90)), (TOP, None))

    def test_numerator(self):
        top, why = rise(TEXT, BAR, (215, 96, 235, 104.5))
        self.assertIsNone(why)
        self.assertAlmostEqual(top, 93, delta=0.6)

    def test_numerator_with_a_power(self):
        top, why = rise(TEXT, BAR, (215, 96, 230, 104.5), (231, 91, 234, 97))
        self.assertIsNone(why)
        self.assertAlmostEqual(top, 88, delta=0.6)

    def test_everything_between_the_brackets_of_a_matrix(self):
        top, why = rise(TEXT, (210, 85, 211, 125), (260, 85, 261, 125), (230, 87, 236, 95), (230, 116, 236, 124))
        self.assertIsNone(why)
        self.assertAlmostEqual(top, 82, delta=0.6)

    def test_never_reaches_into_the_line_before(self):
        top, why = rise(TEXT, BAR, (215, 96, 235, 104.5), (60, 83, 300, 93.2))
        self.assertIsNone(why)
        self.assertGreater(top, 93.2)

    def test_unsure_when_other_ink_stands_beside(self):
        self.assertEqual(rise(TEXT, BAR, (215, 92, 235, 104.5), (400, 88, 500, 94))[0], TOP)
        self.assertIsNotNone(rise(TEXT, BAR, (215, 92, 235, 104.5), (400, 90, 500, 95))[1])

    def test_unsure_when_too_tall_or_into_the_header(self):
        self.assertIsNotNone(rise(TEXT, (300, 20, 310, 104))[1])
        self.assertIsNotNone(rise(TEXT, (300, 80, 310, 104), floor=85.0)[1])

    def test_page_rule_is_not_a_bracket(self):
        self.assertEqual(rise(TEXT, (540, 30, 540.6, 780)), (TOP, None))


class Trim(unittest.TestCase):
    def trim(self, *boxes):
        return crop.trim_vertical(PAGE, 55, 100, 560, 400, Drawn(*boxes), [])

    def test_upright_hairline_is_followed_up(self):
        self.assertAlmostEqual(self.trim((300, 150, 300.4, 250), (300, 200, 350, 250))[0], 147, delta=1)

    def test_page_rule_is_not(self):
        self.assertAlmostEqual(self.trim((540, 30, 540.4, 780), (300, 200, 350, 250))[0], 197, delta=1)


def line(text, x0, top, x1=None, size=12):
    x1 = x1 or x0 + 6 * len(text)
    return Line([Word(text, x0, x1, top, top + size, "Times", size, False, False)], top, top + size, x0, x1)


def page(*lines):
    return Page(1, 595, 842, [w for ln in lines for w in ln.words], list(lines), [], [], (0, 0), (595, 842))


class Body(unittest.TestCase):
    def test_page_number(self):
        body, noise = segment.page_body(page(line("4", 295, 38), line("Work", 50, 62)))
        self.assertEqual((len(noise), body[1]), (1, 52))

    def test_lone_numerator_or_power_is_not_a_page_number(self):
        for top in (49, 58):
            body, noise = segment.page_body(page(line("1", 295, top), line("Given", 50, 62)))
            self.assertEqual((noise, body[1]), ([], 18))


class ForeignText(unittest.TestCase):
    def test_marks_and_sentences(self):
        pg = page(line("[3]", 500, 80), line("x", 200, 88))
        self.assertEqual(segment.foreign_text(pg, 50, 560, 75, 98), "[3]")
        self.assertIsNone(segment.foreign_text(pg, 50, 560, 88, 98))


def crop_pdf(boxes, top):
    seg = dict(page=PAGE, x0=55, top=top, x1=560, bottom=300, noise=[])
    return crop.encode_segments(Drawn(*boxes), [seg], {})[0]


class Merge(unittest.TestCase):
    STEP = 8 * 72 / crop.G4_DPI

    def test_only_the_strip_on_top_is_new(self):
        old, first = crop_pdf([TEXT, BAR], TOP), crop_pdf([TEXT, BAR], TOP - self.STEP)
        new, why = fix.merge(old, first, 1)
        self.assertIsNone(why)
        a, b = fix._first_image(old), fix._first_image(new)
        self.assertEqual(b.shape[0] - a.shape[0], 8)
        self.assertTrue((b[8:] == a).all())

    def test_refused_when_the_rest_differs(self):
        self.assertIsNone(fix.merge(crop_pdf([TEXT, BAR], TOP), crop_pdf([(60, 150, 200, 160)], TOP - self.STEP), 1)[0])


class FakeStore:
    def __init__(self, rows, files):
        self.rows, self.files, self.stop_before_change = rows, files, False

    def rpc(self, name, args):
        return {"storage_bytes": 1000, "database_bytes": 1}

    def upload(self, bucket, path, data, mime):
        self.files[path] = data


class FakeBank(fix.Bank):
    def __init__(self, rows):
        self.sb = FakeStore(rows, {})

    def change(self, asset_id, was_path, values):
        if self.sb.stop_before_change:
            raise KeyboardInterrupt
        row = self.sb.rows[asset_id]
        if row["storage_path"] != was_path:
            return False
        row.update(values)
        return True


class ApplyAndUndo(unittest.TestCase):
    def setUp(self):
        d = self.dir = tempfile.mkdtemp()
        self.a = types.SimpleNamespace(new_dir=d, changes=os.path.join(d, "changes.jsonl"))
        data = b"new crop"
        with open(os.path.join(d, "A.pdf"), "wb") as f:
            f.write(data)
        self.old = {"storage_path": "qa/old.pdf", "bbox": [1, 2, 3, 4], "width": 3, "height": 2, "sha256": "x", "meta": {}}
        import hashlib
        self.rep = {"fixes": [{"id": "A", "paper": "p", "question": "1", "status": "approved", "old": dict(self.old),
                               "new": {"bbox": [1, 1, 3, 4], "width": 3, "height": 3, "meta": {"bytes": len(data)},
                                       "sha256": hashlib.sha256(data).hexdigest()}}]}
        self.bank = FakeBank({"A": dict(self.old)})
        self.log = lambda *x: None

    def test_new_path_then_undo(self):
        self.assertEqual(fix.apply(self.a, self.bank, self.rep, self.log), 0)
        row = self.bank.sb.rows["A"]
        self.assertNotEqual(row["storage_path"], "qa/old.pdf")
        self.assertIn(row["storage_path"], self.bank.sb.files)
        fix.apply(self.a, self.bank, self.rep, self.log)           # a second run has nothing to do
        self.assertEqual(len(self.bank.sb.files), 1)
        fix.undo(self.a, self.bank, self.log)
        self.assertEqual(self.bank.sb.rows["A"], self.old)

    def test_stopped_between_upload_and_change(self):
        self.bank.sb.stop_before_change = True
        with self.assertRaises(KeyboardInterrupt):
            fix.apply(self.a, self.bank, self.rep, self.log)
        self.bank.sb.stop_before_change = False
        fix.apply(self.a, self.bank, self.rep, self.log)
        self.assertEqual(list(self.bank.sb.files), [self.bank.sb.rows["A"]["storage_path"]])

    def test_stops_at_the_storage_limit(self):
        self.bank.sb.rpc = lambda *x: {"storage_bytes": fix.ingest.STORAGE_LIMIT, "database_bytes": 1}
        self.assertEqual(fix.apply(self.a, self.bank, self.rep, self.log), 2)
        self.assertEqual(self.bank.sb.rows["A"], self.old)


if __name__ == "__main__":
    unittest.main()
