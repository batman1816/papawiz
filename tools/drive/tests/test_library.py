"""The upload against door.gs itself on a pretend Drive (fake_drive.cjs), where every fourth answer gets lost.
    PY -I -m unittest discover -s tools/drive/tests"""
import contextlib
import hashlib
import io
import json
import os
import subprocess
import sys
import tempfile
import unittest
import urllib.request
from unittest import mock

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [os.path.dirname(HERE), os.path.join(HERE, "..", "..", "ingest")]

import door  # noqa: E402
import library  # noqa: E402
import pack  # noqa: E402

PORT = 38911
KEY = "test key"


class Upload(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.mkdtemp()
        self.server = subprocess.Popen(["node", f"{HERE}/fake_drive.cjs", str(PORT), hashlib.sha256(KEY.encode()).hexdigest(), "0.25"], stdout=subprocess.PIPE, text=True)
        self.assertEqual(self.server.stdout.readline().strip(), "ready")
        self.patches = [mock.patch.object(library, "WORK", self.dir), mock.patch.object(library, "MIRROR", self.dir + "/mirror"), mock.patch.object(pack, "WORK", self.dir),
                        mock.patch.object(door.Door, "__init__", lambda d: d.__dict__.update(url=f"http://127.0.0.1:{PORT}/exec", key=KEY)),
                        mock.patch.object(door.time, "sleep", lambda s: None), mock.patch.dict(os.environ, {"NO_PROXY": "127.0.0.1", "no_proxy": "127.0.0.1"})]
        for p in self.patches:
            p.start()

    def tearDown(self):
        for p in self.patches:
            p.stop()
        self.server.kill()
        self.server.wait()
        self.server.stdout.close()

    def there(self):
        opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
        with opener.open(f"http://127.0.0.1:{PORT}/all") as r:
            return json.load(r)

    def test_every_paper_arrives_once_even_when_answers_get_lost(self):
        rows, want = [], {}
        for i in range(120):
            data = b"%PDF-" + bytes([i]) * (1000 + 20000 * (i % 7))
            path = f"CAIE/IGCSE/Physics (0625)/{i}.pdf"
            os.makedirs(os.path.dirname(f"{self.dir}/mirror/{path}"), exist_ok=True)
            with open(f"{self.dir}/mirror/{path}", "wb") as f:
                f.write(data)
            name = f"0625_s{i % 20:02d}_qp_{i}.pdf"
            want[name] = hashlib.sha256(data).hexdigest()
            rows.append({"path": path, "folder": f"Cambridge IGCSE/{'Physics (0625)' if i % 2 else 'Biology (0610)'}", "name": name, "code": "0625", "year": 2020, "series": "May/Jun",
                         "kind": "question_paper", "paper": "1", "variant": None, "size": len(data)})
        library.save("sorted.json", rows)
        with contextlib.redirect_stdout(io.StringIO()):
            library.cmd_upload()
            library.cmd_upload()          # nothing left to do, nothing twice
        files = self.there()
        self.assertEqual({f["name"]: f["sha"] for f in files}, want)
        self.assertEqual(len(files), 120)
        self.assertEqual(len(library.uploaded()), 120)
        self.assertEqual({f["folder"] for f in files}, {"Physics (0625)", "Biology (0610)"})

    def test_packs(self):
        os.makedirs(self.dir + "/packs")
        packs = []
        for i in range(8):
            with open(f"{self.dir}/packs/0625-{i:03d}.zip", "wb") as f:
                f.write(bytes([i]) * 5000)
            packs.append({"name": f"0625-{i:03d}.zip", "bytes": 5000, "sha256": "", "drive_ids": [], "checked": False, "pictures": []})
        pack.save("packs.json", packs)
        with contextlib.redirect_stdout(io.StringIO()):
            pack.cmd_upload()
        self.assertEqual(len(self.there()), 8)
        self.assertTrue(all(len(p["drive_ids"]) == 1 for p in pack.load("packs.json")))

    def test_a_wrong_key_stops_at_once(self):
        d = door.Door()
        d.key = "something else"
        with self.assertRaisesRegex(door.DoorError, "wrong key"):
            d.info()


if __name__ == "__main__":
    unittest.main()
