import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]


class Checks(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        tmp = tempfile.TemporaryDirectory()
        cls.addClassCleanup(tmp.cleanup)
        cls.root = Path(tmp.name)
        shutil.copytree(ROOT / "pipeline", cls.root / "pipeline")
        (cls.root / "plans").symlink_to(ROOT / "plans")
        (cls.root / "viewer").mkdir()
        cls.target = cls.root / "pipeline/geom.json"
        cls.viewer = cls.root / "viewer/geom.json"
        subprocess.run(
            [sys.executable, "pipeline/plan2model.py"],
            cwd=cls.root,
            check=True,
            capture_output=True,
        )
        cls.original = cls.target.read_bytes()

    def setUp(self):
        self.target.write_bytes(self.original)
        self.viewer.write_bytes(self.original)

    def run_script(self, name, *args):
        return subprocess.run(
            [sys.executable, "pipeline/" + name + ".py", *args],
            cwd=self.root,
            text=True,
            capture_output=True,
        )

    def test_compare_is_read_only(self):
        result = self.run_script("compare")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(self.viewer.read_bytes() == self.original, True)
        self.assertEqual(self.target.read_bytes() == self.original, True)

    def test_compare_does_not_reuse_stale_model(self):
        config = self.root / "pipeline/config.json"
        original = config.read_bytes()
        self.addCleanup(config.write_bytes, original)
        config.write_text("{")
        self.assertNotEqual(self.run_script("compare").returncode, 0)

    def test_bad_mode_not_silently_merged(self):
        self.assertNotEqual(self.run_script("plan2model", "--walls", "typo").returncode, 0)

    def test_validation_rejects_structural_corruption(self):
        for key in [
            "stairs",
            "holes",
            "rooms",
            "openings",
            "walls",
            "span",
            "step",
            "floor",
            "overlap",
            "host",
        ]:
            with self.subTest(key):
                g = json.loads(self.original)
                l = g["levels"][1]
                if key == "span":
                    l["openings"][0]["span"] = [0.11, 0.22]
                elif key == "host":
                    l["openings"][0]["wall"] = 0
                elif key == "step":
                    l["stairs"][1]["steps"][0]["xb"] += 0.1
                elif key == "floor":
                    l["rooms"][2]["faces"] = [dict(poly=l["rooms"][2]["poly"], holes=[])]
                elif key == "overlap":
                    l["rooms"][2]["poly"] = l["rooms"][0]["poly"]
                else:
                    l[key] = []
                self.target.write_text(json.dumps(g))
                r = self.run_script("validate")
                self.assertNotEqual(r.returncode, 0)
                self.assertNotIn("Traceback", r.stderr)

    def test_good_model_reports_two_way_metric(self):
        r = self.run_script("validate")
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertIn("IoU", r.stdout)

    def test_misplaced_wall_and_stair_are_rejected(self):
        for kind in ["blocked", "landing", "shift", "floor_z", "stair_top", "clearance"]:
            with self.subTest(kind):
                g = json.loads(self.original)
                l = g["levels"][1]
                if kind == "blocked":
                    l["walls"][0]["rect"] = l["walls"][l["openings"][0]["wall"]]["rect"]
                elif kind == "landing":
                    l["stairs"][0]["z"] += 1
                elif kind == "shift":
                    l["stairs"][1]["x_from"] += 0.4
                elif kind == "floor_z":
                    l["floor"] = 0.123
                elif kind == "stair_top":
                    l["stairs"][1]["z1"] += 1
                elif kind == "clearance":
                    l["walls"][0]["rect"] = [3, 15.75, 3.3, 16]
                self.target.write_text(json.dumps(g))
                r = self.run_script("validate")
                self.assertNotEqual(r.returncode, 0)
                self.assertNotIn("Traceback", r.stderr)
