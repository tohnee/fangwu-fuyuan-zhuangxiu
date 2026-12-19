import base64
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]


class Viewer(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        tmp = tempfile.TemporaryDirectory()
        cls.addClassCleanup(tmp.cleanup)
        cls.root = Path(tmp.name)
        shutil.copytree(
            ROOT / "viewer", cls.root / "viewer", ignore=shutil.ignore_patterns("node_modules")
        )
        (cls.root / "viewer/node_modules").symlink_to(ROOT / "viewer/node_modules")
        shutil.copytree(ROOT / "plans", cls.root / "plans")
        shutil.copytree(ROOT / "pipeline", cls.root / "pipeline")
        (cls.root / "viewer/plans.json").write_text("{}")
        result = subprocess.run(
            [sys.executable, "viewer/build.py"], cwd=cls.root, capture_output=True, text=True
        )
        if result.returncode:
            raise RuntimeError(result.stderr + result.stdout)
        cls.html = next((cls.root / "dist").glob("*.html"))
        cls.p = sync_playwright().start()
        cls.addClassCleanup(cls.p.stop)
        cls.browser = cls.p.chromium.launch(
            args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader"]
        )
        cls.addClassCleanup(cls.browser.close)

    def page(self, query=""):
        pg = self.browser.new_page(offline=True, viewport={"width": 1600, "height": 1000})
        self.addCleanup(pg.close)
        pg.goto(self.html.as_uri() + "?" + query)
        pg.wait_for_function("window.__ready===true", timeout=10000)
        pg.evaluate("window.__paused=true; window.renderOnce()")
        return pg

    def test_rebuild_embeds_current_jpegs(self):
        data = json.loads((self.root / "viewer/plans.json").read_text())
        for name in ["B2", "B1", "F1", "F2"]:
            self.assertIn(name, data)
            self.assertEqual(
                base64.b64decode(data[name].split(",")[1]),
                (self.root / f"plans/{name}.jpg").read_bytes(),
            )

    def test_hidden_labels_are_not_click_targets(self):
        pg = self.page()
        pg.wait_for_timeout(400)
        self.assertEqual(
            pg.evaluate("""[...document.querySelectorAll('.lb')].filter(e=>{
        const s=getComputedStyle(e);return e.style.opacity==='0'&&s.pointerEvents!=='none'&&s.display!=='none'}).length"""),
            0,
        )

    def test_reset_restores_info_and_controls(self):
        pg = self.page("sel=F1:6&plan=1&tint=0&cut=1&labels=0")
        pg.click("#reset")
        self.assertNotIn("餐厅", pg.locator("#info").inner_text())
        self.assertFalse(pg.is_checked("#t-plan"))
        self.assertTrue(pg.is_checked("#t-labels"))
        self.assertTrue(pg.is_checked("#t-tint"))

    def test_terrace_and_stairs_disclose_assumptions(self):
        pg = self.page("sel=F2:9")
        self.assertIn("推定", pg.locator("#info").inner_text())
        self.assertIn("复尺", pg.locator("#left").inner_text())
        self.assertIn("扣洞", pg.locator("#info").inner_text())

    def test_shot_works_outside_repository(self):
        r = subprocess.run(
            [sys.executable, str(self.root / "viewer/shot.py"), "01_overview"],
            cwd=self.root.parent,
            text=True,
            capture_output=True,
            timeout=60,
        )
        self.assertEqual(r.returncode, 0, r.stderr[-500:])
        self.assertTrue((self.root / "docs/01_overview.png").is_file())

    def test_clipped_ground_is_not_pickable(self):
        pg = self.page("levels=F1&view=top&labels=0&cut=1&cutDir=x&cutPos=0.02")
        pg.mouse.click(800, 500)
        self.assertNotIn("图面标注\n", pg.locator("#info").inner_text())
        self.assertEqual(pg.locator("#info table").count(), 0)

    def test_overlay_metadata_matches_current_image_size(self):
        g = json.loads((self.root / "viewer/geom.json").read_text())
        for f in g["meta"]["plans"].values():
            self.assertEqual((f.get("width"), f.get("height")), (800, 600))
