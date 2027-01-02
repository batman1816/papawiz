"""A rule thinner than a pixel must not vanish from a question's picture."""
import os
import sys
import unittest

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import crop  # noqa: E402


class Hairlines(unittest.TestCase):
    def test_a_line_only_the_soft_drawing_has_is_kept(self):
        sharp, soft = np.full((40, 60), 255, np.uint8), np.full((40, 60), 255, np.uint8)
        soft[20, 5:55], soft[21, 5:55] = 150, 170
        black = np.array(crop.binarize(crop.keep_hairlines(sharp, soft)).convert("L")) == 0
        self.assertTrue(black[20, 8:52].all())
        self.assertFalse(black[30].any())

    def test_soft_edges_of_letters_add_nothing(self):
        sharp, soft = np.full((40, 60), 255, np.uint8), np.full((40, 60), 255, np.uint8)
        sharp[10:20, 10:14] = soft[10:20, 10:14] = 0
        soft[9:21, 9] = soft[9:21, 14] = 120                  # the gray rim of a smooth letter
        np.testing.assert_array_equal(crop.keep_hairlines(sharp, soft), sharp)


if __name__ == "__main__":
    unittest.main()
