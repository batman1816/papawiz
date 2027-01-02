"""Tests for the second mark scheme reader (ms_regions.py): every layout rule once as it should work and once where it must refuse.
  python -I -m unittest discover -s tools/ingest/tests -p 'test_ms_*.py'   (run from the repo root; needs PyMuPDF)"""
import os
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
try:
    import pymupdf
    import ms_crops as M
    import ms_regions as R
except ImportError:                                 # pragma: no cover
    pymupdf = None

COLS = (40, 100, 420, 500)                          # label | scheme | marks
HEAD = (18, ("Question", "Scheme", "Marks"))


def table(page, top, rows, cols=COLS):
    """Draws a ruled table. rows: [(height, cells) or (height, cells, own column borders)]; a row with one cell runs across the
    whole width. A cell is a text or a list of lines. -> y of its lower border."""
    y = top
    page.draw_line((cols[0], y), (cols[-1], y), width=0.5)
    for row in rows:
        h, cells = row[0], row[1]
        xs = row[2] if len(row) > 2 else ((cols[0], cols[-1]) if len(cells) == 1 else cols)
        for x0, cell in zip(xs, cells):
            for i, line in enumerate(cell if isinstance(cell, list) else [cell]):
                if line:
                    page.insert_text((x0 + 4, y + 11 + i * 14), line, fontsize=8)
        y += h
        for x in xs:
            page.draw_line((x, y - h), (x, y), width=0.5)
        page.draw_line((cols[0], y), (cols[-1], y), width=0.5)
    return y


def question(n, total, **parts):
    """A question as the database gives it. parts: a=3, b_ii=2 -> "(a)", "(b)(ii)"."""
    return {"id": f"id-{n}", "question_number": str(n), "total_marks": total, "status": "approved", "primary_type_id": "t",
            "question_parts": [{"display_label": str(n) + "".join(f"({x})" for x in k.split("_")), "marks": v, "sort_order": i}
                               for i, (k, v) in enumerate(parts.items())], "question_assets": []}


@unittest.skipIf(pymupdf is None, "PyMuPDF is not installed")
class Case(unittest.TestCase):
    def setUp(self):
        self.doc = pymupdf.open()
        self.dir = tempfile.TemporaryDirectory()

    def tearDown(self):
        self.dir.cleanup()

    def page(self, w=595, h=842):
        return self.doc.new_page(width=w, height=h)

    def cut(self, *questions, board="Edexcel"):
        path = os.path.join(self.dir.name, "ms.pdf")
        self.doc.save(path)
        res = M.process_paper(path, list(questions), board, {"t": "calculation"})
        return ({a["db"]["question_number"]: a for a in res["accepted"]}, {d["question_number"]: why for d, why in res["skipped"]})

    def text(self, acc):
        return " ".join(p.get_text() for p in pymupdf.open(stream=acc["pdf"]))


class Labels(unittest.TestCase):
    def test_another_way_is_never_a_question_number(self):
        self.assertEqual(R.parse_label("Way 2"), (None, "", True, ""))
        self.assertEqual(R.parse_label("ALT 1"), (None, "", True, ""))
        self.assertEqual(R.parse_label("Way 1"), (None, "", False, ""))             # the first way is the scheme itself
        self.assertEqual(R.parse_label("(b)(i) Alt 1"), (None, "(b)(i)", True, ""))
        self.assertEqual(R.parse_label("5c alt"), (5, "(c)", True, ""))

    def test_printed_forms(self):
        for text, want in {"1. (a)": (1, "(a)"), "2 .(a)": (2, "(a)"), "2 a": (2, "(a)"), "c (ii)": (None, "(c)(ii)"), "*5(c)": (5, "(c)"),
                           "Q07(a)(i)": (7, "(a)(i)"), "6(b) cont.": (6, "(b)")}.items():
            self.assertEqual(R.parse_label(text)[:2], want, text)
        self.assertNotEqual(R.parse_label("a1M1:")[3], "")                             # a note's credit, not understood as a label

    def test_part_paths(self):
        self.assertEqual(R.resolve("(ii)", "(d)(i)"), "(d)(ii)")
        self.assertEqual(R.resolve("(b)", "(i)(a)"), "(i)(b)")
        self.assertEqual(R.resolve("(ii)", "(i)"), "(ii)")
        self.assertEqual(R.resolve("(i)", "(h)"), "(i)")                               # the letter i

    def test_printed_totals(self):
        self.assertEqual(R.read_total("Total for Question 3 = 12 marks", False), (12, 3, True))
        self.assertEqual(R.read_total("Total 13 marks", False), (13, None, True))
        self.assertEqual(R.read_total("Total for question 34", False), (34, None, False))  # question 34 or 34 marks: not sure
        self.assertEqual(R.read_total("(5 marks)", False)[0], None)                     # inside the scheme's text
        self.assertEqual(R.read_total("(5 marks)", True)[0], 5)
        self.assertEqual(R.read_total("Total for paper = 80 marks", False)[0], None)

    def test_question_numbers_only_go_up(self):
        self.assertEqual([q for _, q in R._rising([(0, 1), (1, 2), (2, 2), (3, 9), (4, 3), (5, 1), (6, 4)])], [1, 2, 2, 3, 4])


class PrintedTotal(Case):
    """A question ends at its printed total; the rows may add up to more because other methods are listed."""

    def setUp(self):
        super().setUp()
        p = self.page()
        y = table(p, 60, [HEAD, (40, ("1(a)", "main way", ["M1", "A1", "(2)"])), (40, ("Way 2", "second way", ["M1", "A1", "(2)"])),
                          (30, ("(b)", "answer one b", ["B1", "(1)"])), (16, ("(3 marks)",)), (60, ("Notes: how to give M1",))])
        table(p, y + 20, [HEAD, (40, ("2", "answer two", ["M1", "A1"])), (16, ("", "", "Total 2"))])

    def test_cut_up_to_the_total(self):
        acc, skip = self.cut(question(1, 3, a=2, b=1), question(2, 2))
        self.assertEqual(sorted(acc), ["1", "2"], skip)
        text = self.text(acc["1"])
        self.assertIn("second way", text)
        self.assertIn("answer one b", text)
        self.assertNotIn("Notes", text)                                   # what follows the total is not the scheme
        self.assertNotIn("answer two", text)
        self.assertNotIn("1(a)", text)                                    # the label column is PapaWiz's own
        self.assertEqual([r["label"] for r in acc["1"]["meta"]["segments"][0]["rows"]], ["(a)", "(a)(alt)", "(b)"][:1] + ["(alt)", "(b)"])
        self.assertEqual(acc["1"]["meta"]["headers"], ["Scheme", "Marks"])

    def test_every_contradiction_is_refused(self):
        for wrong in (question(1, 4, a=2, b=2), question(1, 3, a=1, b=2), question(1, 3, a=2, c=1), question(1, 3, a=1, b=1, c=1)):
            acc, skip = self.cut(wrong, question(2, 2))
            self.assertNotIn("1", acc, skip)

    def test_scheme_of_another_paper(self):
        self.doc = pymupdf.open()
        p = self.page()
        y = 60
        for n, t in ((1, 3), (2, 4), (3, 5), (4, 6)):
            y = table(p, y, [HEAD, (30, (str(n), "x", "M1")), (16, ("", "", f"Total {t}"))]) + 10
        acc, skip = self.cut(question(1, 3), question(2, 9), question(3, 9), question(4, 9))
        self.assertEqual(acc, {})
        self.assertIn("another paper", skip["1"])


class Tables(Case):
    def test_a_small_table_per_part_with_other_columns(self):
        p = self.page()
        y = table(p, 60, [(18, ("Question", "Answer", "Additional guidance", "Mark")), (40, ("1(a)", "answer a", "accept a", "(2)"))],
                  (40, 100, 300, 460, 500))
        table(p, y + 15, [(18, ("Question", "Answer", "Mark")), (40, ("1(b)", "answer b", "(1)"))])
        q = self.page()
        table(q, 60, [(18, ("Question", "Answer", "Mark")), (40, ("2", "answer two", "(4)"))])
        acc, skip = self.cut(question(1, 3, a=2, b=1), question(2, 4))
        self.assertEqual(sorted(acc), ["1", "2"], skip)
        meta = acc["1"]["meta"]
        self.assertEqual(meta["headers"], ["Mark scheme"])               # no single heading fits both tables ...
        self.assertIn("Additional guidance", self.text(acc["1"]))        # ... so each brings the board's own along
        self.assertEqual(len(meta["segments"]), 1)
        self.assertEqual([r["label"] for r in meta["segments"][0]["rows"]], ["(a)", "(b)"])
        out = pymupdf.open(stream=acc["1"]["pdf"])
        self.assertAlmostEqual(out[0].rect.width, meta["segments"][0]["w"], delta=0.1)
        self.assertAlmostEqual(out[0].rect.height, meta["segments"][0]["h"], delta=0.2)
        self.assertLess(len(acc["1"]["pdf"]), 20000)

    def test_part_letters_in_a_second_column(self):
        p = self.page()
        cols = (40, 65, 100, 420, 500)
        y = table(p, 60, [(18, ("Question", "Working", "Mark"), (40, 100, 420, 500)), (30, ("1", "(a)", "work a", "2")), (30, ("", "(b)", "work b", "1")),
                          (16, ("Total 3 marks",))], cols)
        table(p, y + 15, [(30, ("2", "", "work two", "2")), (16, ("Total 2 marks",))], cols)
        acc, skip = self.cut(question(1, 3, a=2, b=1), question(2, 2))
        self.assertEqual(sorted(acc), ["1", "2"], skip)
        self.assertNotIn("(a)", self.text(acc["1"]))

    def test_table_without_a_header_row(self):
        p = self.page()
        y = table(p, 60, [(30, ("1", "work one", "M1")), (16, ("", "", "Total 1 marks"))])
        table(p, y + 15, [(30, ("2", "work two", "M1")), (16, ("", "", "Total 1 marks"))])
        acc, skip = self.cut(question(1, 1), question(2, 1))
        self.assertEqual(sorted(acc), ["1", "2"], skip)
        self.assertEqual(acc["1"]["meta"]["headers"], ["Mark scheme"])    # no column names are made up

    def test_numbers_in_the_text_are_no_questions(self):
        p = self.page()
        y = table(p, 60, [HEAD, (60, ("1", "values below", ["M1", "A1"])), (16, ("", "", "Total 2"))])
        y = table(p, y + 20, [(16, ("2", "4.1", "3.0")), (16, ("3", "9.2", "1.0"))], (60, 120, 300, 380))      # a table of values in the notes
        table(p, y + 20, [HEAD, (30, ("2", "answer two", "B1")), (16, ("", "", "Total 1"))])
        acc, skip = self.cut(question(1, 2), question(2, 1))
        self.assertEqual(sorted(acc), ["1", "2"], skip)
        self.assertIn("answer two", self.text(acc["2"]))
        self.assertNotIn("4.1", self.text(acc["2"]))


class Strips(Case):
    def test_a_line_across_the_label_column_is_shown_whole(self):
        p = self.page()
        table(p, 60, [HEAD, (30, ("1(a)", "work", "(2)")), (16, ("Correct answers score full marks",)), (30, ("(b)", "more", "(1)")), (16, ("", "", "Total 3"))])
        acc, skip = self.cut(question(1, 3, a=2, b=1))
        self.assertIn("1", acc, skip)
        text = self.text(acc["1"])
        self.assertIn("Correct answers score full marks", text)              # it begins left of the label column's border
        self.assertEqual(len({round(pg.rect.width, 1) for pg in pymupdf.open(stream=acc["1"]["pdf"])}), 1)


class Essays(Case):
    def essay(self, top, levels_as_tables=False):
        p = self.page()
        y = table(p, 60, [(18, ("Question", "Indicative content")), (60, ("1", "what an answer may say"))], (40, 100, 500))
        cols = (40, 90, 140, 500)
        rows = [(30, (f"Level {i}", f"{2 * i - 1}-{2 * i}" if i < 3 else f"5-{top}", f"descriptor {i}")) for i in (1, 2, 3)]
        y = table(p, y + 15, [(18, ("Level", "Mark", "Descriptor"))] + ([] if levels_as_tables else rows), cols)
        if levels_as_tables:
            for i, (h, cells) in enumerate(rows):
                y = table(p, y + 3, [(h, (str(i + 1),) + cells[1:])], cols)
        table(p, y + 15, [(18, ("Question", "Indicative content")), (40, ("2", "second essay"))], (40, 100, 500))

    def test_the_top_level_is_the_essays_mark(self):
        for apart in (False, True):                                      # the levels as one table, or every level in a box of its own
            self.doc = pymupdf.open()
            self.essay(6, apart)
            acc, skip = self.cut(question(1, 6), question(2, 6))
            self.assertEqual(list(acc), ["1"], skip)
            text = self.text(acc["1"])
            self.assertIn("what an answer may say", text)
            self.assertIn("descriptor 3", text)
            self.assertNotIn("second essay", text)
            self.assertEqual(len({round(pg.rect.width, 1) for pg in pymupdf.open(stream=acc["1"]["pdf"])}), 1)

    def test_other_levels_are_refused(self):
        self.essay(8)
        acc, skip = self.cut(question(1, 6), question(2, 6))
        self.assertEqual(acc, {})

    def test_band_numbers_are_no_questions(self):
        p = self.page()
        y = table(p, 60, [(18, ("BAND", "MARKS", "DESCRIPTORS"))], (40, 90, 140, 500))
        for i, r in enumerate(("10-12", "7-9", "4-6", "0-3")):
            y = table(p, y + 3, [(30, (str(i + 1), r, "text"))], (40, 90, 140, 500))
        acc, _ = self.cut(question(1, 12), question(2, 9))
        self.assertEqual(acc, {})


class Judge(Case):
    def test_parts_joined_in_the_database(self):
        p = self.page()
        table(p, 60, [HEAD, (30, ("1(a)", "x", "(2)")), (30, ("(b)", "x", "(3)")), (30, ("*(c)", "x", "(6)"))])
        self.assertIn("1", self.cut(question(1, 11, a=2, b=9))[0])              # (b) = (b) + the starred (c)
        self.assertEqual(self.cut(question(1, 11, a=5, b=6))[0], {})            # would need (a) + (b), and (b) = (c)

    def test_credits_and_plain_marks_in_one_column(self):
        p = self.page()
        table(p, 60, [HEAD, (30, ("1(a)", "x", "M1")), (20, ("", "x", "2")), (20, ("", "x", "A1")), (30, ("1(b)", "x", "3"))])
        self.assertIn("1", self.cut(question(1, 7, a=4, b=3), board="Cambridge")[0])
        self.assertEqual(self.cut(question(1, 7, a=3, b=4), board="Cambridge")[0], {})

    def test_marks_split_over_assessment_objectives(self):
        p = self.page()
        table(p, 60, [HEAD, (30, ("1(a)", "x", "10")), (20, ("", "AO1", "2")), (20, ("", "AO2", "8")), (30, ("1(b)", "x", "5"))])
        self.assertIn("1", self.cut(question(1, 15, a=10, b=5), board="Cambridge")[0])

    def test_first_reader_goes_first(self):
        p = self.page()
        table(p, 60, [HEAD, (30, ("1(a)", "x", "(2)")), (30, ("(b)", "y", "(1)"))])
        acc, _ = self.cut(question(1, 3, a=2, b=1))
        self.assertIsNotNone(acc["1"]["q"])                                   # the old way still does what it did
        self.assertFalse(acc["1"]["why"].startswith("region"))


class Cleaning(Case):
    def test_letters_that_claim_to_be_giants_are_not_wiped(self):
        import struct
        font = bytearray(pymupdf.Font("cjk").buffer)                        # a real TrueType font, its heights set as in Cambria Math
        tables = {bytes(font[12 + 16 * i:16 + 16 * i]): struct.unpack(">I", font[20 + 16 * i:24 + 16 * i])[0] for i in range(struct.unpack(">H", font[4:6])[0])}
        em = struct.unpack(">H", font[tables[b"head"] + 18:tables[b"head"] + 20])[0]
        font[tables[b"hhea"] + 4:tables[b"hhea"] + 8] = struct.pack(">hh", 5 * em, -5 * em)
        p = self.page()
        y = table(p, 60, [HEAD, (40, ("1", "", "B1")), (16, ("", "", "Total 1"))])
        p.insert_font(fontname="giant", fontbuffer=bytes(font))
        p.insert_text((110, 92), "first line", fontsize=9, fontname="giant")
        table(p, y + 10, [HEAD, (30, ("2", "other", "B1")), (16, ("", "", "Total 1"))])
        acc, skip = self.cut(question(1, 1), question(2, 1))
        self.assertIn("first line", self.text(acc["1"]), skip)
        self.assertNotIn("other", self.text(acc["1"]))

    def test_stroked_letters_keep_their_pen(self):
        p = self.page()
        y = table(p, 60, [HEAD, (60, ("1", "answer", "B1")), (16, ("", "", "Total 1"))])
        table(p, y + 20, [HEAD, (30, ("2", "other", "B1")), (16, ("", "", "Total 1"))])
        p.draw_line((10, 700), (20, 700), width=9)                          # a thick pen further down the page
        x = p.get_contents()[-1]
        name = p.insert_font("helv")
        self.assertTrue(name)
        self.doc.update_stream(x, self.doc.xref_stream(x) + b"\n9 w 0 0 m 5 5 l S 0.3 w q BT /helv 20 Tf 1 0 0 1 200 720 Tm 2 Tr (OO) Tj ET Q")
        acc, skip = self.cut(question(1, 1), question(2, 1))
        pens = [s["linewidth"] for pg in pymupdf.open(stream=acc["1"]["pdf"]) for s in pg.get_texttrace() if s["type"] == 1]
        self.assertTrue(pens, skip)
        self.assertLess(max(pens), 0.5)

    def test_a_cut_photo_does_not_blow_up(self):
        import random
        rnd = random.Random(1)
        pm = pymupdf.Pixmap(pymupdf.csRGB, 400, 400, bytes(min(255, max(0, 128 + int(rnd.gauss(0, 30)))) for _ in range(400 * 400 * 3)), False)
        jpg = pm.tobytes("jpeg", jpg_quality=60)
        p = self.page()
        table(p, 60, [HEAD, (200, ("1", "", "B1")), (16, ("", "", "Total 1"))])
        p.insert_image(pymupdf.Rect(110, 200, 410, 420), stream=jpg, keep_proportion=False)      # reaches below the question
        acc, skip = self.cut(question(1, 1))
        self.assertIn("1", acc, skip)
        self.assertLess(len(acc["1"]["pdf"]), 1.6 * len(jpg) + 15000)


if __name__ == "__main__":
    unittest.main()
