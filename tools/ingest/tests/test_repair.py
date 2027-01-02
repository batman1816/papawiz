"""The rules added for badly cut papers, and what repair.py changes (no PDFs, no database)."""
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import ocr  # noqa: E402
import repair  # noqa: E402
import segment  # noqa: E402
from pdfmodel import Line, Page, Word, group_lines  # noqa: E402


def word(text, x0, top, x1=None, font="f"):
    return Word(text, x0, x1 or x0 + 6 * len(text), top, top + 10, font, 10.0, False, False)


def page(words=(), side=()):
    return Page(1, 600, 800, list(words), group_lines(list(words)), list(side), [], (0, 0), (600, 800))


class Decoding(unittest.TestCase):
    def test_codes_are_learnt_from_where_the_words_lie(self):
        chars = [(("f", c), 10 + 6 * i, 100, 16 + 6 * i, 110) for i, c in enumerate("XYZ")]
        votes = {}
        ocr.vote(chars, [("two", 10, 100, 28, 110)], votes)
        self.assertEqual(ocr.table(votes), {("f", "X"): "t", ("f", "Y"): "w", ("f", "Z"): "o"})

    def test_a_word_of_another_length_gives_no_vote(self):
        votes = {}
        ocr.vote([(("f", "X"), 10, 100, 16, 110)], [("two", 10, 100, 28, 110)], votes)
        self.assertEqual(votes, {})

    def test_an_unclear_code_is_left_out(self):
        self.assertEqual(ocr.table({("f", "X"): {"a": 1, "b": 1}}), {})


class Marks(unittest.TestCase):
    def question(self, marks, total=None, labels=()):
        start = segment.QStart(1, 1, word("1", 40, 100), Line([word("1", 40, 100)], 100, 110, 40, 46))
        q = segment.Question(1, start)
        q.marks = [(1, 200 + i, m) for i, m in enumerate(marks)]
        q.explicit_total = total
        q.labels = [(1, 150 + i, 60, f"({x})") for i, x in enumerate(labels)]
        return q

    def test_the_printed_total_wins_over_too_few_marks(self):
        parts, problem = segment.build_parts(self.question([2, 5], total=20, labels="ab"), False)
        self.assertEqual([p.marks for p in parts], [20])
        self.assertTrue(problem)

    def test_marks_that_add_up_are_kept_by_part(self):
        q = self.question([2, 5], total=7, labels="ab")
        q.labels = [(1, 150, 60, "(a)"), (1, 300, 60, "(b)")]
        q.marks = [(1, 200, 2), (1, 400, 5)]
        parts, problem = segment.build_parts(q, False)
        self.assertEqual(([p.marks for p in parts], problem), ([2, 5], None))

    def test_marks_printed_once_after_a_list_of_choices(self):
        qs = []
        for n, marks in ((1, []), (2, []), (3, []), (4, [40])):
            q = self.question(marks)
            q.number = n
            q.start.page = 1 if n == 1 else 2
            qs.append(q)
        qs[0].section_mark = 40
        layout = segment.Layout("Cambridge", [], {}, set(), {}, {"total_marks": 80, "answer_n": 2}, qs)
        segment._choice_marks(layout)
        self.assertEqual([q.section_mark for q in qs], [40, 40, 40, None])

    def test_marks_told_in_words(self):
        for text, n in (("You are advised to write. Total marks for this section: 30", 30),
                        ("marks for accurate use of language and relevant content: 30.", 30)):
            self.assertEqual(int(segment.SECTION_MARKS.search(text).group(1)), n)


class Gaps(unittest.TestCase):
    def start(self, value, top, x0=50):
        w = word(str(value), x0, top)
        return segment.QStart(1, value, w, Line([w], top, top + 10, x0, x0 + 6))

    def test_a_number_in_the_same_column_fills_its_gap(self):
        one, two, three = self.start(1, 100), self.start(2, 200), self.start(3, 300)
        gaps, warnings = [(1, 3)], ["numbering gap between 1 and 3"]
        inside_a_list = self.start(2, 150, x0=90)
        got = segment._fill_gaps([one, three], [one, inside_a_list, two, three], gaps, warnings)
        self.assertEqual(got, [one, two, three])
        self.assertEqual((gaps, warnings), ([], []))


class Pages(unittest.TestCase):
    TURNED = [word(t, 250 + 20 * i, 300, x1=260 + 20 * i) for i, t in enumerate("Total paid Date Details Travel Office Ledger [10]".split())]

    def test_a_page_printed_sideways_is_part_of_the_question(self):
        pg = page([word("3", 297, 40)], side=self.TURNED)
        body, noise = segment.page_body(pg)
        self.assertFalse(segment.is_blank_page(pg, body))
        self.assertFalse([b for b in noise if 240 < b[0] < 420 and b[1] > 100], "its text must not be whited out")

    def test_margin_text_alone_is_still_a_blank_page(self):
        pg = page([word("3", 297, 40)], side=[word("MARGIN", 580, 300 + 40 * i) for i in range(12)])
        self.assertTrue(segment.is_blank_page(pg, segment.page_body(pg)[0]))

    def test_only_margin_text_is_whited_out_not_rotated_labels(self):
        label = word("frequency", 150, 300)                     # the y axis of a graph
        margin = word("MARGIN", 580, 300)
        warning = word("AREA", 80, 500)                         # a wide margin: central, but still the warning
        pg = page([word("What is shown?", 60, 100)], side=[label, margin, warning])
        _, noise = segment.page_body(pg)
        white = {(b[0] + 1, b[1] + 1) for b in noise}
        self.assertNotIn((label.x0, label.top), white)
        self.assertIn((margin.x0, margin.top), white)
        self.assertIn((warning.x0, warning.top), white)

    def test_statistical_tables_are_not_questions(self):
        words = [word("Critical", 60, 60), word("values", 120, 60), word("level", 60, 80), word("of", 100, 80),
                 word("significance", 120, 80)]
        for i in range(1, 31):
            words += [word(str(i), 70, 100 + 20 * i), word("1.64", 140, 100 + 20 * i), word("2.71", 200, 100 + 20 * i)]
        self.assertTrue(segment.is_table_page(page(words)))
        self.assertFalse(segment.is_table_page(page(words + [word("[2]", 520, 700)])))


# ---------------------------------------------------------------- repair.compare

def segs(top, bottom, pg=2):
    return [{"page": pg, "bbox": [40, top, 560, bottom]}]


def new_q(n, marks, top, bottom, text="what is it", status="approved"):
    return {"question_number": str(n), "status": status, "content_hash": "h", "provenance": {},
            "assets": [{"meta": {"segments": segs(top, bottom)}}],
            "parts": [{"display_label": str(n), "marks": marks,
                       "content": {"blocks": [{"inlines": [{"text": text}]}]}}]}


def old_q(n, marks, top, bottom, used=False, text="what is it", status="needs_review"):
    return {"id": f"id{n}", "n": str(n), "marks": marks, "status": status, "updated_at": "t", "used": used, "text": text,
            "parts": [{"label": str(n), "marks": marks}], "segments": segs(top, bottom)}


def run(old, new, total, decoded=False):
    payload = {"questions": new, "paper": {"total_marks": total}, "report": {"paper_checks": ["ok"]}}
    changes, notes, trust = repair.compare({"questions": old}, payload, decoded)
    return [(c["action"], c["n"]) for c in changes], notes, trust


class Compare(unittest.TestCase):
    NEW = [new_q(1, 2, 60, 200), new_q(2, 3, 200, 400), new_q(3, 5, 400, 700)]

    def test_a_right_paper_is_not_touched(self):
        old = [old_q(1, 2, 60, 200), old_q(2, 3, 200, 400), old_q(3, 5, 400, 700)]
        self.assertEqual(run(old, self.NEW, 10)[0], [])

    def test_a_missing_question_is_added_and_the_joined_one_replaced(self):
        old = [old_q(1, 5, 60, 400), old_q(3, 5, 400, 700)]
        self.assertEqual(run(old, self.NEW, 10)[0], [("replace", "1"), ("add", "2")])

    def test_missing_marks_change_marks_only(self):
        old = [old_q(1, 0, 60, 200), old_q(2, 3, 200, 400), old_q(3, 5, 400, 700)]
        self.assertEqual(run(old, self.NEW, 10)[0], [("marks", "1")])

    def test_a_question_in_a_saved_paper_only_gets_marks(self):
        old = [old_q(1, 5, 60, 400, used=True), old_q(2, 0, 200, 400, used=True), old_q(3, 5, 400, 700)]
        changes, notes, _ = run(old, self.NEW, 10)
        self.assertEqual(changes, [("marks", "2")])
        self.assertIn("saved paper", notes[0])

    def test_a_new_reading_with_gaps_changes_nothing_else(self):
        old = [old_q(1, 2, 60, 200), old_q(3, 5, 400, 700)]
        changes, _, trust = run(old, [self.NEW[0], self.NEW[2]], 10)
        self.assertEqual((changes, trust), ([], "no"))

    def test_never_fewer_questions(self):
        old = [old_q(n, 2, 60 * n, 60 * n + 50) for n in range(1, 5)]
        self.assertEqual(run(old, self.NEW, 10)[::2], ([], "no"))

    def test_rows_read_as_questions_are_retired(self):
        old = [old_q(n, 0, 60 + 10 * n, 70 + 10 * n) for n in range(1, 6)]
        self.assertEqual(run(old, self.NEW, 10)[0][-2:], [("retire", "4"), ("retire", "5")])

    def test_unreadable_text_is_replaced_only_for_decoded_papers(self):
        old = [old_q(1, 2, 60, 200, text="wh%t 1s ! t"), old_q(2, 3, 200, 400), old_q(3, 5, 400, 700)]
        self.assertEqual(run(old, self.NEW, 10, decoded=True)[0], [("text", "1")])
        self.assertEqual(run(old, self.NEW, 10)[0], [])


if __name__ == "__main__":
    unittest.main()
