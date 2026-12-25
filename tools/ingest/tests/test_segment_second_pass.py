import os
import sys
import unittest
from unittest import mock

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import segment  # noqa: E402


class SecondPass(unittest.TestCase):
    def layout(self, n):
        return mock.Mock(questions=list(range(n)))

    def test_not_run_when_the_first_pass_finds_questions(self):
        with mock.patch.object(segment, "_analyse", return_value=self.layout(1)) as run:
            segment.analyse([], "Cambridge")
        self.assertEqual(run.call_count, 1)

    def test_run_when_it_finds_none(self):
        second = self.layout(3)
        with mock.patch.object(segment, "_analyse", side_effect=[self.layout(0), second]):
            self.assertIs(segment.analyse([], "Cambridge"), second)

    def test_font_subset_tag_is_not_a_barcode_font(self):
        self.assertTrue(segment.BARCODE_FONT.search("EANIBY+ArialMT"))
        self.assertFalse(segment.BARCODE_FONT.search(segment.SUBSET_TAG.sub("", "EANIBY+ArialMT")))

    def test_question_heading(self):
        self.assertTrue(segment.QHEADING.match("Question 2"))
        self.assertFalse(segment.QHEADING.match("Question 2 continued"))


if __name__ == "__main__":
    unittest.main()
