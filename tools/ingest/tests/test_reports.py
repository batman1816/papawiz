"""PY -I -m unittest discover -s tools/ingest/tests   (made-up lines in the layouts of the real reports)"""
import json
import os
import sys
import tempfile
import unittest
from unittest import mock

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import reports  # noqa: E402
from sbclient import Supabase, SupabaseError  # noqa: E402

FILL = "Many candidates did well here and the examiners were pleased with the working that was shown."


def page(*rows, p=0):
    """(page, x0, top, bold, text) from "text" (body), "*text" (bold) or ("text", x0)."""
    out = []
    for i, r in enumerate(rows):
        text, x = r if isinstance(r, tuple) else (r, 57)
        out.append((p, x, 80 + 12 * i, 1.0 if text.startswith("*") else 0.0, text.lstrip("*")))
    return out


def texts(lines):
    return {q: [(label, text) for label, text in rows] for q, rows in reports.split(lines).items()}


NAME = {"code": None, "year": None, "series": None, "paper": None, "variant": None}


class Splitting(unittest.TestCase):
    def test_edexcel_headings_carry_the_parts(self):
        got = texts(page("*Introduction", "General words about the paper.", "*Question 1 (c)(i)", FILL, "*Question 2a", FILL, "*Question 2 (b)", "Units were lost.", "*Question 10:", FILL,
                         "*Paper Summary", "Learn your formulas."))
        self.assertEqual(got, {"1": [("(c)(i)", FILL)], "2": [("(a)", FILL), ("(b)", "Units were lost.")], "10": [("", FILL)]})

    def test_cambridge_parts_stand_at_the_margin(self):
        got = texts(page("*Comments on specific questions", "*Question 1", "(a) (i) " + FILL, "(ii) Signs were wrong.", "(b) " + FILL, "This was also seen in part", "(c) of the same question."))
        self.assertEqual([label for label, _ in got["1"]], ["(a)(i)", "(a)(ii)", "(b)"])
        self.assertTrue(got["1"][2][1].endswith("in part (c) of the same question."))

    def test_a_sentence_about_questions_is_no_heading(self):
        got = texts(page("*General comments", "*Questions 6(c) and 7(b) proved to be the most challenging.", "Question 3 was done well by nearly all of the candidates in this session.", "*Question 4", FILL))
        self.assertEqual(list(got), ["4"])

    def test_two_questions_in_one_heading(self):
        self.assertEqual(list(texts(page("*Questions 3 and 5", FILL))), ["3", "5"])
        self.assertEqual(list(texts(page("*Questions 3 to 5", FILL))), ["3", "4", "5"])

    def test_leaves_out_formula_pieces_and_comments_on_pictures(self):
        got = texts(page("*Question 1", FILL, "2 1 = +", "x", ("This response scored 2 marks because of the", 110), "Units were lost."))
        self.assertEqual(got["1"], [("", FILL + " Units were lost.")])


class Shortening(unittest.TestCase):
    def test_short_stays_whole(self):
        self.assertEqual(reports.shorten([["(a)", "All good. Some forgot units."], ["", "Fine."]]), "(a) All good. Some forgot units.\nFine.")

    def test_long_keeps_mistakes_and_every_part(self):
        dull = "The question was seen by candidates across the range. " * 40
        note = reports.shorten([["(a)", dull + "A common error was to forget the minus sign."], ["(b)", dull + "Candidates should show their working."]])
        self.assertLessEqual(len(note), reports.NOTE_MAX)
        self.assertIn("forget the minus sign", note)
        self.assertIn("show their working", note)
        self.assertEqual([ln[:3] for ln in note.split("\n")], ["(a)", "(b)"])

    def test_a_sentence_with_a_broken_formula_goes(self):
        self.assertEqual(reports.shorten([["", "They used s i n = here. Many forgot the units. It was 2 ."]]), "Many forgot the units.")

    def test_its_own_number_goes(self):
        lines = page("*Question 2", "Almost all wrote the formula in Q02(b)(ii) but Question 5(a) was harder for them.")
        self.assertEqual(reports._notes("K", lines)[0]["note"], "Almost all wrote the formula in part (b)(ii) but Question 5(a) was harder for them.")


class WholeReports(unittest.TestCase):
    def read(self, lines, head="", **name):
        class Pdf:
            pages = [mock.Mock(width=600)]

            def __enter__(self):
                return self

            def __exit__(self, *a):
                return False
        Pdf.pages[0].crop.return_value.extract_text.return_value = head
        with mock.patch.object(reports, "lines_of", return_value=lines), mock.patch.dict(sys.modules, pdfplumber=mock.Mock(open=lambda p: Pdf())):
            return reports.read_report("x.pdf", {**NAME, **name})

    def test_cambridge_report_covers_every_variant(self):
        lines = page("*Paper 0625/12", "*Question 3", FILL, "*Paper 0625/42", "*Question 1", FILL, "*Question 2", FILL) + page("*Paper 0625/02", "*Question 1", FILL, p=9)
        notes, problem = self.read(lines, "0625 Physics June 2024", code="0625", year=2024, series="May/Jun")
        self.assertIsNone(problem)
        self.assertEqual([(n["paper_key"], n["question"]) for n in notes],
                         [("0625|2024|May/Jun|1|2", "3"), ("0625|2024|May/Jun|4|2", "1"), ("0625|2024|May/Jun|4|2", "2"), ("0625|2024|May/Jun|2|", "1")])

    def test_name_and_report_must_agree(self):
        lines = page("*Paper 0625/12", "*Question 3", FILL)
        self.assertEqual(self.read(lines, "0625 Physics June 2024", code="0625", year=2023, series="May/Jun"), ([], "the name says 2023, the report itself 2024"))
        edexcel = page("Publications Code 4PH1_1P_2306_ER", "*Question 1", FILL)
        self.assertEqual(self.read(edexcel, code="4CH1", year=2023, series="May/Jun", paper="1P")[1], "the name says 4CH1, the report itself 4PH1")

    def test_edexcel_code_fills_what_the_name_leaves_out(self):
        for code, key in (("4PH1_1P_2306_ER", "4PH1|2023|May/Jun|1P|"), ("4MA1_1H_ER_2311", "4MA1|2023|Oct/Nov|1H|"), ("4MA1_1HR_2406_ER", "4MA1|2024|May/Jun|1H|R")):
            notes, problem = self.read(page(f"Publications Code {code}", "*Question 1", FILL))
            self.assertEqual((problem, [n["paper_key"] for n in notes]), (None, [key]), code)
        unit = page("Publications Code WMA11_01_2401_ER", "*Question 1", FILL)
        self.assertEqual(self.read(unit)[1], "no clear subject")       # the unit alone doesn't say our code
        self.assertEqual(self.read(unit, code="YMA01")[0][0]["paper_key"], "YMA01|2024|Jan|WMA11|")

    def test_a_subject_we_do_not_have(self):
        lines = page("*Question 1", FILL)
        self.assertEqual(self.read(lines, code="4BN1", year=2024, series="May/Jun", paper="1"), ([], "4BN1 is not one of our subjects"))
        self.assertEqual(self.read(page("Publications Code 4BN1_01_2406_ER") + lines), ([], "4BN1 is not one of our subjects"))
        self.assertEqual(self.read(lines, code="4BA0", year=2024, series="May/Jun", paper="1")[0][0]["paper_key"], "4BA0|2024|May/Jun|1|")

    def test_nothing_to_read(self):
        self.assertEqual(self.read([]), ([], "no text in it (a scan?)"))
        self.assertEqual(self.read(page("Some words only."), code="4PH1", year=2023, series="Jan", paper="1P"), ([], "no question headings found"))


class Uploading(unittest.TestCase):
    NOTE = {"paper_key": "0625|2024|May/Jun|4|2", "question": "1", "note": "n", "source": "0625_s24_er.pdf"}

    def test_refuses_without_the_table(self):
        sb = mock.Mock(spec=Supabase)
        sb.select.side_effect = SupabaseError(404, "no table", "/")
        with self.assertRaises(SystemExit):
            reports.upload(sb, [self.NOTE])
        sb.upsert.assert_not_called()

    def test_writes_in_parts(self):
        sb = mock.Mock(spec=Supabase)
        self.assertEqual(reports.upload(sb, [{**self.NOTE, "extra": 1}] * 501), 501)
        self.assertEqual([len(c.args[1]) for c in sb.upsert.call_args_list], [500, 1])
        self.assertEqual(sb.upsert.call_args_list[0].args[1][0], self.NOTE)


class Folder(unittest.TestCase):
    def test_reads_reports_only_and_names_the_rest(self):
        with tempfile.TemporaryDirectory() as d:
            os.makedirs(f"{d}/Modular")
            for n in ("4ph1-1p-pef-20230824.pdf", "4ph1-1p-pef-20230824 (1).pdf", "4ph1-1p-que-20230524.pdf", "Modular/4wm1-1h-pef-20240824.pdf", "broken/4ch1-1c-pef-20230824.pdf"):
                os.makedirs(os.path.dirname(f"{d}/{n}"), exist_ok=True)
                open(f"{d}/{n}", "w").close()

            def fake(path, name):
                if "4ch1" in path:
                    raise ValueError("not a PDF")
                return [{"paper_key": "4PH1|2023|May/Jun|1P|", "question": "1", "note": "forgot units"}], None
            said = []
            with mock.patch.object(reports, "read_report", fake):
                r = reports.extract(d, d, out=said.append)
        self.assertEqual(len(r["notes"]), 1)
        self.assertIn(r["notes"][0]["source"], ("4ph1-1p-pef-20230824.pdf", "4ph1-1p-pef-20230824 (1).pdf"))
        self.assertEqual({p.split("/", 1)[1]: why for p, why in r["problems"]}, {"Modular/4wm1-1h-pef-20240824.pdf": "another specification (modular)", "broken/4ch1-1c-pef-20230824.pdf": "ValueError: not a PDF"})
        json.dumps(r)


if __name__ == "__main__":
    unittest.main()
