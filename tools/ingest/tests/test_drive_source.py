import contextlib
import io
import json
import os
import sys
import tempfile
import unittest
from unittest import mock

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import build  # noqa: E402
import drive_source as ds  # noqa: E402
import fetch  # noqa: E402
import ingest  # noqa: E402
import sbclient  # noqa: E402


def index_job(code, year, series, paper, variant, board="Cambridge", level="IGCSE", subject="Physics"):
    row = {"filename": "index.pdf", "url": "https://papers.xtremepape.rs/x.pdf"}
    return dict(board=board, level=level, subject=subject, syllabus=code, year=year, series=series, month=6, paper_number=paper,
                variant=variant, component_code="x", qp=dict(row), ms=dict(row), ins=None, key=f"{code}/{year}/{series}/{paper}/{variant or '-'}")


def f(name, code, year, series, kind, paper, variant=None, other=False, path=None):
    return dict(id="id-" + (path or name), name=name, path=path or name, code=code, year=year, series=series, kind=kind, paper=paper,
                variant=variant, otherSpec=other)


def listing(*files, others=()):
    return {"drive": True, "name": "papers", "complete": True, "others": list(others), "files": list(files)}


S = "May/Jun"
INDEX = [index_job("0625", 2023, S, "4", "2"), index_job("4PH1", 2023, S, "1P", None, board="Edexcel")]


class Jobs(unittest.TestCase):
    def test_the_drive_file_comes_first_and_the_index_stays_as_fallback(self):
        jobs, rep = ds.jobs_from(listing(f("0625_s23_qp_42.pdf", "0625", 2023, S, "question_paper", "4", "2")), INDEX)
        self.assertEqual([j["key"] for j in jobs], ["0625/2023/May/Jun/4/2"])
        self.assertIn("drive.usercontent.google.com/download?id=id-0625_s23_qp_42.pdf", jobs[0]["qp"]["url"])
        self.assertEqual(jobs[0]["qp"]["fallback"]["filename"], "index.pdf")
        self.assertEqual(jobs[0]["ms"]["filename"], "index.pdf")
        self.assertNotIn("drive", INDEX[0]["qp"])           # the index's own jobs stay as they are
        self.assertEqual(rep["papers"], 1)

    def test_a_new_paper(self):
        jobs, _ = ds.jobs_from(listing(f("a.pdf", "YPH11", 2025, "Oct/Nov", "question_paper", "WPH11"),
                                       f("b.pdf", "YPH11", 2025, "Oct/Nov", "mark_scheme", "WPH11"),
                                       f("c.pdf", "YPH11", 2025, "Oct/Nov", "insert", "WPH11")), INDEX)
        j = jobs[0]
        self.assertEqual((j["key"], j["board"], j["level"], j["subject"], j["month"], j["component_code"]),
                         ("YPH11/2025/Oct/Nov/WPH11/-", "Edexcel", "IAL", "Physics", 11, "WPH11"))
        self.assertEqual((j["qp"]["filename"], j["ms"]["filename"], j["ins"]["booklet"]), ("a.pdf", "b.pdf", True))

    def test_the_course_before_ours_stays_out_of_the_bank(self):
        jobs, rep = ds.jobs_from(listing(f("4PH0 1P June 2015 QP.pdf", "4PH1", 2015, S, "question_paper", "1P", "4PH0"),
                                         f("WPH01 June 2018 QP.pdf", "YPH11", 2018, S, "question_paper", "WPH01"),
                                         f("WFM01 June 2018 QP.pdf", "YMA01", 2018, S, "question_paper", "WFM01")), INDEX)
        self.assertEqual([j["key"] for j in jobs], ["YMA01/2018/May/Jun/WFM01/-"])
        self.assertEqual({why for _, why in rep["left_out"]}, {"the course before this one"})

    def test_one_variant_per_cambridge_paper(self):
        files = [f(f"0625_s2{y}_qp_4{v}.pdf", "0625", 2020 + y, S, "question_paper", "4", v) for y in (3, 4) for v in "123"]
        jobs, rep = ds.jobs_from(listing(*files), INDEX)
        self.assertEqual([j["key"] for j in jobs], ["0625/2024/May/Jun/4/2", "0625/2023/May/Jun/4/2"])
        self.assertEqual(len(rep["left_out"]), 4)
        self.assertEqual(len(ds.jobs_from(listing(*files), INDEX, all_variants=True)[0]), 6)
        only3 = f("0625_s24_qp_43.pdf", "0625", 2024, S, "question_paper", "4", "3")
        self.assertEqual(ds.jobs_from(listing(only3), INDEX)[0][0]["variant"], "3")

    def test_what_cannot_be_used_is_reported(self):
        jobs, rep = ds.jobs_from(listing(
            f("scan.pdf", None, 2023, None, "question_paper", "1"),
            f("4WM1H.pdf", None, 2025, S, "question_paper", "1H", other=True),
            f("0999.pdf", "0999", 2023, S, "question_paper", "1"),
            f("0625_s24_ms_42.pdf", "0625", 2024, S, "mark_scheme", "4", "2"),
            f("er.pdf", "0625", 2023, S, "examiner_report", None),
            f("0417_s23_qp_21.pdf", "0417", 2023, S, "question_paper", "2", "1"), others=["x.zip"]),
            INDEX + [index_job("0417", 2023, S, "1", "2")])
        self.assertEqual(jobs, [])
        self.assertEqual(rep["unread"], [("scan.pdf", "no clear subject, session"), ("0999.pdf", "0999 is not one of our subjects")])
        self.assertEqual((rep["other_spec"], rep["no_question_paper"], rep["not_pdf"]), (["4WM1H.pdf"], ["0625_s24_ms_42.pdf"], ["x.zip"]))
        self.assertEqual(rep["not_for_questions"], {"examiner_report": 1})
        self.assertEqual(rep["left_out"][0][1], "computer practical (source files)")

    def test_copies(self):
        a = f("0625_s23_qp_42.pdf", "0625", 2023, S, "question_paper", "4", "2")
        b = f("0625_s23_qp_42 (1).pdf", "0625", 2023, S, "question_paper", "4", "2")
        c = f("Physics Paper 42 June 2023.pdf", "0625", 2023, S, "question_paper", "4", "2")
        jobs, rep = ds.jobs_from(listing(c, b, a), INDEX)
        self.assertEqual(jobs[0]["qp"]["filename"], "0625_s23_qp_42.pdf")
        self.assertEqual((rep["copies"], len(rep["two_files"])), (["0625_s23_qp_42 (1).pdf"], 1))


def question(n, marks, text, scheme=True):
    return {"question_number": str(n), "content_hash": build.norm_hash(text), "status": "approved", "assets": [],
            "parts": [{"marks": marks, "content": build.content(text)}], "mark_schemes": [{}] if scheme else []}


def in_bank(n, marks, text, scheme=True):
    return {"question_number": str(n), "total_marks": marks, "content_hash": build.norm_hash(text), "search_text": text, "mark_schemes": [{}] if scheme else []}


TEXT = "A stone falls from a cliff that is 45 metres high. Calculate its speed when it reaches the ground."


class SameContent(unittest.TestCase):
    def test_differs(self):
        new = {"questions": [question(1, 4, TEXT), question(2, 3, "Define power.")]}
        old = [in_bank(1, 4, TEXT), in_bank(2, 3, "Define power.")]
        self.assertIsNone(ds.differs(old, new))
        self.assertIsNone(ds.differs([in_bank(1, 4, TEXT.replace("reaches", "reach es")), old[1]], new))       # a watermark or a space
        self.assertIn("1 questions in the bank, 2", ds.differs(old[:1], new))
        self.assertIn("marks for question 2", ds.differs([old[0], in_bank(2, 5, "Define power.")], new))
        self.assertIn("text in question 1", ds.differs([in_bank(1, 4, "Name three metals and give one use of each of them."), old[1]], new))
        self.assertIn("no mark scheme for question 2", ds.differs([old[0], in_bank(2, 3, "Define power.", scheme=False)], new))


class FakeBank:
    """Stands in for sbclient.Supabase: one paper in the bank, and a note of everything that is written."""
    papers: dict = {}
    written: list = []

    def __init__(self, *_):
        pass

    def rpc(self, name, args=None, method="POST"):
        if name == "catalog":
            return [{"code": "0625", "versions": [{"id": "v"}]}]
        if name == "ingest_paper":
            FakeBank.written.append(args["p"]["paper"])
            return {"exam_paper_id": "new"}
        return {"storage_bytes": 0, "database_bytes": 0}

    def select(self, table, params):
        if table == "exam_papers":
            return [{"id": "old", "variant": "2"}] if params["paper_number"] == "eq.4" else []
        return FakeBank.papers[params["exam_paper_id"].removeprefix("eq.")]

    def upload(self, *_):
        raise AssertionError("nothing to upload in this test")

    delete_objects = upload


def fake_build(job, qp, ms, ins, fetched):
    with open(qp) as fh:
        text = fh.read()
    return {"status": "ok", "crops": [], "stats": {"questions": 1, "approved": 1, "needs_review": 0, "crop_bytes": 0},
            "payload": {"paper": job["key"], "questions": [question(1, 4, text, scheme=bool(ms))]}}


class Run(unittest.TestCase):
    def run_it(self, d, *extra, source=True):
        FakeBank.written = []
        args = ["run", *(["--source", f"{d}/papers"] if source else []), "--manifest", f"{d}/m.json", "--state", f"{d}/state.jsonl", "--pdf-dir", f"{d}/pdf",
                "--log-dir", f"{d}/logs", "--catalog", f"{d}/cat.json", "--workers", "1", *extra]
        out = io.StringIO()
        with mock.patch.object(sbclient, "Supabase", FakeBank), mock.patch.object(build, "build_paper", fake_build), contextlib.redirect_stdout(out):
            self.assertEqual(ingest.main(args), 0)
        return FakeBank.written, out.getvalue()

    def test_skips_what_is_there_and_takes_what_is_new(self):
        with tempfile.TemporaryDirectory() as d:
            os.makedirs(f"{d}/papers")
            rows = [{"board": "Cambridge", "level": "IGCSE", "subject": "Physics", "code": "0625", "year": 2023, "session": "May/Jun",
                     "paper": "4", "variant": "2", "kind": "qp", "url": "https://papers.xtremepape.rs/x.pdf", "size": 1, "filename": "0625_s23_qp_42.pdf"}]
            with open(f"{d}/m.json", "w") as fh:
                json.dump(rows, fh)
            for n in ("0625_s23_qp_42", "0625_s23_qp_62"):
                with open(f"{d}/papers/{n}.pdf", "w") as fh:
                    fh.write(TEXT)

            FakeBank.papers = {"old": [in_bank(1, 4, TEXT)]}
            written, log = self.run_it(d)
            self.assertEqual(written, ["0625/2023/May/Jun/6/2"])
            self.assertIn("same already in the bank", log)
            self.assertEqual(self.run_it(d)[0], [])                       # nothing changed, so nothing is done
            self.assertIn("start: 0 jobs", self.run_it(d)[1])

            FakeBank.papers = {"old": [in_bank(1, 4, "Name three metals and give one use of each of them.")]}
            written, log = self.run_it(d, "--redo", "--only", "0625/2023/May/Jun/4")
            self.assertEqual(written, [])
            self.assertIn("not changed: other text in question 1", log)
            self.assertEqual(self.run_it(d, "--replace")[0], ["0625/2023/May/Jun/4/2"])
            self.assertTrue(os.path.exists(f"{d}/papers/0625_s23_qp_42.pdf"))     # the owner's files stay

            # the index, with a state file that doesn't know the paper: it is in the bank, so its questions stay
            os.remove(f"{d}/state.jsonl")

            def get(self, url, attempts=8):
                with open(f"{d}/x.pdf", "w") as fh:
                    fh.write(TEXT)
                return fh.name
            with mock.patch.object(fetch.Fetcher, "get", get):
                self.assertEqual(self.run_it(d, source=False)[0], [])
                self.assertIn("start: 0 jobs", self.run_it(d, source=False)[1])
                self.assertEqual(self.run_it(d, "--redo", source=False)[0], ["0625/2023/May/Jun/4/2"])


class Download(unittest.TestCase):
    def test_only_google_may_answer_for_drive(self):
        class Answer:
            status_code, headers = 200, {"content-type": "application/pdf"}

            def __init__(self, url):
                self.url = url

            def iter_content(self, _):
                return [b"%PDF-1.7 x %%EOF"]

            def close(self):
                pass
        with tempfile.TemporaryDirectory() as d:
            fe = fetch.Fetcher(d, log=lambda *x: None)
            with mock.patch.object(fe.s, "get", lambda url, **_: Answer("https://doc-1.googleusercontent.com/x")):
                self.assertTrue(os.path.exists(fe.get(ds.DOWNLOAD.format("abc"))))
            with mock.patch.object(fe.s, "get", lambda url, **_: Answer("https://google.com.evil.example/x")):
                self.assertRaises(fetch.FetchError, fe.get, ds.DOWNLOAD.format("def"))
            self.assertRaises(fetch.FetchError, fe.get, "https://evil.example/x.pdf")


if __name__ == "__main__":
    unittest.main()
