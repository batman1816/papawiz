"""Tests for ms_crops.py. They need PyMuPDF (the importer's second interpreter, see the README) and are skipped without it.
  python -I -m unittest discover -s tools/ingest/tests -p 'test_ms_crops.py'   (run from the repo root)"""
import json
import os
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
try:
    import pymupdf
    import ms_crops as M
except ImportError:                                 # pragma: no cover
    pymupdf = None


def table_page(doc, rows, header=True, top=60.0, stamp=False, cols=(50, 110, 330, 380, 540)):
    """Draws a ruled mark-scheme table. rows: [(label, answer, marks, guidance, height)]."""
    page = doc.new_page(width=595, height=842)
    y = top
    ys = [y]
    if header:
        for x, t in zip(cols[:-1], ("Question", "Answer", "Marks", "Guidance")):
            page.insert_text((x + 4, y + 15), t, fontsize=9, fontname="hebo")
        y += 22
        ys.append(y)
    for lab, ans, mk, gd, h in rows:
        page.insert_text((cols[0] + 4, y + 13), lab, fontsize=9)
        page.insert_text((cols[1] + 4, y + 13), ans, fontsize=9)
        page.insert_text((cols[2] + 4, y + 13), mk, fontsize=9)
        page.insert_text((cols[3] + 4, y + 13), gd, fontsize=9)
        y += h
        ys.append(y)
    for yy in ys:
        page.draw_line((cols[0], yy), (cols[-1], yy), width=0.5)
    for x in cols:
        page.draw_line((x, ys[0]), (x, ys[-1]), width=0.5)
    if stamp:
        page.insert_text((20, 800), "https://xtremepape.rs/", fontsize=8)
    return page


@unittest.skipIf(pymupdf is None, "PyMuPDF is not installed")
class Labels(unittest.TestCase):
    def test_parse_label(self):
        self.assertEqual(M.parse_label("2(b)(i)"), (2, "(b)(i)", True))
        self.assertEqual(M.parse_label("2 (b) (i)"), (2, "(b)(i)", True))
        self.assertEqual(M.parse_label("(ii)"), (None, "(ii)", True))
        self.assertEqual(M.parse_label("12"), (12, "", True))
        self.assertEqual(M.parse_label(""), (None, "", True))
        self.assertEqual(M.parse_label("1(b)cont."), (1, "(b)", True))
        self.assertFalse(M.parse_label("Level1")[2])

    def test_resolve_part_roman_after_letter(self):
        self.assertEqual(M._resolve_part("(ii)", "(d)"), ("(d)(ii)", "(d)"))
        self.assertEqual(M._resolve_part("(e)", "(d)"), ("(e)", "(e)"))
        self.assertEqual(M._resolve_part("(i)", "(h)"), ("(i)", "(i)"))          # letter i after h

    def test_group_marks_prefers_totals_over_credit_tokens(self):
        self.assertEqual(M.group_marks([(2, False)], [(1, False), (1, False)]), 2)
        self.assertEqual(M.group_marks([(2, True)], [(1, False), (1, False)]), 2)        # "(2)" total under M1 A1
        self.assertEqual(M.group_marks([], [(1, False), (2, False)]), 3)
        self.assertEqual(M.group_marks([(2, False), (3, True)], []), 2)                    # bracketed = alternative


@unittest.skipIf(pymupdf is None, "PyMuPDF is not installed")
class Tables(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.mkdtemp()
        doc = pymupdf.open()
        table_page(doc, [("1(a)", "answer one a", "2", "guide A", 40), ("1(b)(i)", "answer one bi", "M1", "x", 30),
                         ("", "second line of bi", "A1", "", 30), ("1(b)(ii)", "answer one bii", "3", "", 40),
                         ("2", "answer two", "4", "", 450)], stamp=True)
        # page 2: continues question 2 without a label, header repeated, then question 3
        table_page(doc, [("", "answer two continued", "", "", 40), ("3(a)", "answer three", "1", "", 30),
                         ("(b)", "answer three b", "2", "", 30), ("Total 3 marks", "", "", "", 0.01)])
        self.path = os.path.join(self.tmp, "ms.pdf")
        doc.save(self.path)
        self.qs, self.info = M.parse_doc(self.path)

    def test_questions_and_parts(self):
        self.assertEqual(sorted(self.qs), [1, 2, 3])
        self.assertEqual(self.qs[1].groups(), [("(a)", 2), ("(b)(i)", 2), ("(b)(ii)", 3)])
        self.assertEqual(self.qs[3].groups(), [("(a)", 1), ("(b)", 2)])

    def test_continued_row_goes_to_previous_question_on_a_new_page(self):
        pages = [sg.block.page for sg in self.qs[2].segs]
        self.assertEqual(pages, [0, 1])

    def test_verify_accepts_matching_and_rejects_wrong(self):
        good = {"total_marks": 7, "question_parts": [{"display_label": "1(a)", "marks": 2}, {"display_label": "1(b)", "marks": None},
                                                     {"display_label": "1(b)(i)", "marks": 2}, {"display_label": "1(b)(ii)", "marks": 3}]}
        self.assertTrue(M.verify(self.qs[1], good)[0])
        bad_total = dict(good, total_marks=8)
        self.assertIn("marks differ", M.verify(self.qs[1], bad_total)[1])
        bad_labels = {"total_marks": 7, "question_parts": [{"display_label": "1(a)", "marks": 4}, {"display_label": "1(c)", "marks": 3}]}
        self.assertFalse(M.verify(self.qs[1], bad_labels)[0])
        self.assertFalse(M.verify(self.qs[1], {"total_marks": None, "question_parts": []})[0])

    def test_crop_is_small_valid_and_contains_only_the_question(self):
        q = self.qs[1]
        rects = [M.seg_rect(s) for s in q.segs]
        data = M.make_pdf(pymupdf.open(self.path), q, rects)
        out = pymupdf.open(stream=data)
        self.assertEqual(len(out), len(q.segs))
        text = out[0].get_text()
        self.assertIn("answer one a", text)
        self.assertIn("answer one bii", text)
        self.assertNotIn("answer two", text)                  # the next question is gone
        self.assertNotIn("Question", text)                    # header row removed
        self.assertNotIn("xtremepape", text)                  # stamp removed
        self.assertNotIn("1(a)", text)                        # question-number column removed
        self.assertAlmostEqual(out[0].rect.width, rects[0][2] - rects[0][0], delta=0.1)
        self.assertAlmostEqual(out[0].rect.height, rects[0][3] - rects[0][1], delta=0.1)
        self.assertLess(len(data), 20000)

    def test_meta_matches_the_contract(self):
        q = self.qs[1]
        rects = [M.seg_rect(s) for s in q.segs]
        meta = M.build_meta(q, "cambridge", "sans", rects)
        self.assertEqual(meta["v"], 1)
        self.assertEqual(meta["headers"], ["Answer", "Marks", "Guidance"])
        self.assertEqual(len(meta["cols"]), 4)                          # 3 columns -> 4 vertical rules
        self.assertAlmostEqual(meta["cols"][0], M.PAD, delta=0.01)
        rows = meta["segments"][0]["rows"]
        self.assertEqual([r["label"] for r in rows], ["(a)", "(b)(i)", "", "(b)(ii)"])
        self.assertTrue(all(a["y1"] <= b["y0"] + 0.01 for a, b in zip(rows, rows[1:])))
        self.assertLessEqual(rows[-1]["y1"], meta["segments"][0]["h"])
        json.dumps(meta)

    def test_two_page_question_has_one_segment_per_page(self):
        q = self.qs[2]
        rects = [M.seg_rect(s) for s in q.segs]
        meta = M.build_meta(q, "edexcel", "serif", rects)
        self.assertEqual(len(meta["segments"]), 2)
        self.assertEqual(meta["segments"][0]["rows"][0]["label"], "")
        self.assertEqual(meta["segments"][1]["rows"][0]["label"], "")      # continues
        data = M.make_pdf(pymupdf.open(self.path), q, rects)
        self.assertEqual(len(pymupdf.open(stream=data)), 2)


@unittest.skipIf(pymupdf is None, "PyMuPDF is not installed")
class Guards(unittest.TestCase):
    def test_not_a_question_table_is_ignored(self):
        doc = pymupdf.open()
        # no "Marks" header: an acronym table with numbered rows must not become question 1
        page = doc.new_page(width=595, height=842)
        cols = (50, 110, 330, 540)
        for i, yy in enumerate((60, 90, 120, 150)):
            page.draw_line((50, yy), (540, yy), width=0.5)
            if i < 3:
                page.insert_text((54, yy + 14), str(i + 1), fontsize=9)
                page.insert_text((114, yy + 14), "General principle text", fontsize=9)
        for x in cols:
            page.draw_line((x, 60), (x, 150), width=0.5)
        with tempfile.TemporaryDirectory() as d:
            p = os.path.join(d, "x.pdf")
            doc.save(p)
            qs, info = M.parse_doc(p)
        self.assertEqual(qs, {})

    def test_upload_refuses_until_the_asset_kind_exists(self):
        class FakeDb:
            uploads = 0

            def __init__(self, *a):
                pass

            def enum_ready(self):
                return False

        old = M.Db
        M.Db = FakeDb
        try:
            with tempfile.TemporaryDirectory() as d:
                man, st = os.path.join(d, "m.json"), os.path.join(d, "s.jsonl")
                open(man, "w").write("[]")
                open(st, "w").write("")
                rc = M.main(["run", "--manifest", man, "--ingest-state", st, "--state", os.path.join(d, "ms.jsonl"),
                             "--pdf-dir", os.path.join(d, "pdf")])
            self.assertEqual(rc, 3)
        finally:
            M.Db = old

    def test_enum_probe_reads_the_database_error(self):
        class R:
            def __init__(self, code, text):
                self.status_code, self.text = code, text

        d = M.Db.__new__(M.Db)
        d.get = lambda path, extra=None: R(400, '{"code":"22P02","message":"invalid input value for enum asset_kind"}')
        self.assertFalse(d.enum_ready())
        d.get = lambda path, extra=None: R(200, "[]")
        self.assertTrue(d.enum_ready())
        d.get = lambda path, extra=None: R(500, "boom")
        with self.assertRaises(RuntimeError):
            d.enum_ready()

    def _fake(self, fail_attach=False):
        class Sb:
            def __init__(s):
                s.up, s.deleted = [], []

            def upload(s, bucket, path, data, mime):
                s.up.append(path)

            def delete_objects(s, bucket, paths):
                s.deleted += paths

        class Fdb:
            def __init__(s):
                s.sb, s.rows, s.gone = Sb(), [], []

            def attach(s, rows):
                if fail_attach:
                    raise RuntimeError("insert failed")
                s.rows += rows

            def delete_assets(s, ids):
                s.gone += ids
        return Fdb()

    def _acc(self, with_old=False):
        db_q = {"id": "q-1", "question_number": "3", "question_assets": (
            [{"id": "old-1", "kind": M.KIND, "storage_path": "qa/old/ms.pdf"}] if with_old else [])}
        meta = {"v": 1, "layout": "cambridge", "font": "sans", "headers": ["Answer"], "cols": [0.5, 100],
                "segments": [{"w": 100.5, "h": 50.5, "rows": []}]}
        return [{"db": db_q, "pdf": b"%PDF-fake", "meta": meta, "rects": [(10, 20, 110, 70)], "page": 4, "why": "ok", "q": None}]

    def test_upload_attaches_rows_of_the_right_shape(self):
        fdb = self._fake()
        assets = M.upload_accepted(fdb, self._acc(with_old=True), "doc-1")
        row = fdb.rows[0]
        self.assertEqual((row["kind"], row["mime_type"], row["question_id"], row["source_document_id"]), ("mark_scheme_crop", "application/pdf", "q-1", "doc-1"))
        self.assertTrue(row["storage_path"].startswith("qa/") and row["storage_path"].endswith("/ms.pdf"))
        self.assertEqual(len(row["sha256"]), 64)
        self.assertEqual(row["bbox"], [10, 20, 110, 70])
        self.assertEqual((fdb.gone, fdb.sb.deleted), (["old-1"], ["qa/old/ms.pdf"]))
        self.assertEqual(assets[0]["path"], row["storage_path"])

    def test_failed_insert_removes_uploaded_files_and_keeps_old_rows(self):
        fdb = self._fake(fail_attach=True)
        with self.assertRaises(RuntimeError):
            M.upload_accepted(fdb, self._acc(with_old=True), None)
        self.assertEqual(fdb.sb.deleted, fdb.sb.up)         # the new file is gone again
        self.assertEqual(fdb.gone, [])                      # the old row was not touched

    def test_compensation_marks_count_only_when_asked(self):
        words = [M.Word(105, 5, 115, 15, "C1")]
        blk = M.Block(0, 0, 0, 120, 20, [0, 50, 100, 120], [],
                      marks_col=(100, 120), geo=M.PageGeo(0, 600, 800, [], [], [], words))
        row = M.Row(0, 20)
        self.assertEqual(M.row_mark_tokens(blk, row), ([], []))
        self.assertEqual(M.row_mark_tokens(blk, row, True), ([], [(1, False)]))

    def test_a_table_inside_the_answer_cell_is_not_columns(self):
        self.assertEqual(M._drop_nested_cols([50, 113, 120, 489, 496, 546]), [50, 113, 496, 546])
        self.assertEqual(M._drop_nested_cols([62, 122, 428, 473, 479, 519, 731, 774, 780]), [62, 122, 428, 473, 780])
        self.assertEqual(M._drop_nested_cols([50, 113, 496, 546]), [50, 113, 496, 546])
        self.assertEqual(M._drop_nested_cols([50, 113, 120, 489, 546]), [50, 113, 120, 489, 546])     # one side only: kept

    def test_reason_classes_group_numbers(self):
        self.assertEqual(M.reason_class("marks differ (scheme 7, question 3)"), "marks differ")
        self.assertEqual(M.reason_class("crop too large (900 KB)"), "crop too large")


if __name__ == "__main__":
    unittest.main()
