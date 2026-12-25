import os
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import booklets  # noqa: E402
import build  # noqa: E402


def job(syllabus, year, series, paper, variant=None, level="IAL"):
    return dict(board="Edexcel", level=level, syllabus=syllabus, year=year, series=series, paper_number=paper,
                variant=variant, ins=None, key=f"{syllabus}/{year}/{series}/{paper}/{variant or '-'}")


JOBS = [job("YBS11", 2024, "Jan", "WBS11"), job("YBS11", 2024, "May/Jun", "WBS11"),
        job("4EA1", 2024, "May/Jun", "1", level="IGCSE"), job("4EA1", 2024, "May/Jun", "1", "R", level="IGCSE")]
STATE = {j["key"]: {"status": "skipped", "reason": "needs a separate source/resource booklet"} for j in JOBS}


class Names(unittest.TestCase):
    def test_forgiving(self):
        for name, want in (("WBS11 January 2024", ("WBS11", 2024, "Jan", None)),
                           ("wbs11_jan2024_source booklet", ("WBS11", 2024, "Jan", None)),
                           ("wbs11-01-sb-20240110", ("WBS11", 2024, "Jan", None)),
                           ("4EA1 01R May 2024", ("4EA1", 2024, "May/Jun", "1R")),
                           ("4ea1-paper-2 June-2023", ("4EA1", 2023, "May/Jun", "2")),
                           ("4EB1_01 October November 2022", ("4EB1", 2022, "Oct/Nov", "1"))):
            f = booklets.parse_name(name + ".pdf")
            self.assertEqual((f.get("code"), f.get("year"), f.get("series"), f.get("paper")), want, name)

    def test_folders_fill_gaps_and_nothing_is_guessed(self):
        f = booklets.parse_name(os.path.join("WBS11", "2024", "January.pdf"))
        self.assertEqual((f["code"], f["year"], f["series"]), ("WBS11", 2024, "Jan"))
        self.assertNotIn("series", booklets.parse_name("WBS11 markets 2024.pdf"))
        self.assertNotIn("paper", booklets.parse_name("4EA1 May 2024.pdf"))


class Match(unittest.TestCase):
    def test_folder(self):
        with tempfile.TemporaryDirectory() as d:
            for n, body in (("WBS11 January 2024.pdf", "a"), ("4EA1 01R May 2024.pdf", "b"),
                            ("WBS11 May 2024.pdf", "c"), ("WBS11 June 2024.pdf", "d"), ("notes.pdf", "e")):
                with open(os.path.join(d, n), "w") as f:
                    f.write(body)
            m, un, lack = booklets.match(d, JOBS, STATE)
        self.assertEqual(sorted(m), ["4EA1/2024/May/Jun/1/R", "YBS11/2024/Jan/WBS11/-"])
        self.assertEqual(len(un), 3)      # two different files for one paper, one unreadable name
        self.assertEqual(sorted(j["key"] for j in lack), ["4EA1/2024/May/Jun/1/-", "YBS11/2024/May/Jun/WBS11/-"])


class Users(unittest.TestCase):
    def test_who_gets_the_booklet(self):
        t = ["Which one is a free good?", "(Extract A, line 9) Define", "From lines 4-6, select two words."]
        self.assertEqual(build.booklet_users("YEC11", t), [False, True, True])
        self.assertEqual(build.booklet_users("YBS11", t), [True, True, True])
        self.assertEqual(build.booklet_users("YEC11", ["Explain.", "Discuss."]), [True, True])


if __name__ == "__main__":
    unittest.main()
