import json
from pathlib import Path
import sys
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "pipeline"))
import plan2model as model


class Walls(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.levels = model.CFG["levels"]
        cls.ext = [model.E.process_level(l) for l in cls.levels]
        cls.frames = model.align(cls.ext, model.level_frames(cls.ext))

    def test_every_auto_gap_has_a_containing_host(self):
        for l, e in zip(self.levels, self.ext):
            walls, ops = model.walls_from_lines(e, self.frames[l["id"]], l)
            self.assertEqual(len(ops), sum(len(line["openings"]) for line in e["lines"]))
            for o in ops:
                a = int(o["axis"] == "y")
                r = walls[o["wall"]]["rect"]
                self.assertLessEqual(r[a], o["span"][0], (l["id"], o, r))
                self.assertLessEqual(o["span"][1], r[a + 2], (l["id"], o, r))

    def test_only_connect_segments_across_declared_gap(self):
        e = dict(
            lines=[
                dict(
                    orient="h",
                    b0=0,
                    b1=1,
                    segs=[[1, 3], [5, 7], [20, 24]],
                    openings=[dict(a0=3, a1=5, kind="door")],
                )
            ]
        )
        walls, ops = model.walls_from_lines(e, model.Frame(1, 1, 0, 1), {})
        self.assertEqual([w["rect"] for w in walls], [[1, 0, 7, 1], [20, 0, 24, 1]])
        self.assertEqual(ops[0]["wall"], 0)

    def test_merge_preserves_reviewed_opening_position_and_type(self):
        for l, e in zip(self.levels, self.ext):
            f = self.frames[l["id"]]
            walls, ops, report = model.walls_from_merge(e, f, l)
            refs, expected = model.walls_from_curated(e, f, l)

            def locations(ws, os):
                return sorted((o["axis"], o["kind"], o["span"], ws[o["wall"]]["rect"]) for o in os)

            self.assertEqual(locations(walls, ops), locations(refs, expected), l["id"])

    def test_parallel_doors_remain_distinct_and_unconfirmed_gaps_are_auditable(self):
        e = dict(
            lines=[
                dict(
                    orient="h",
                    b0=b,
                    b1=b + 1,
                    segs=[[0, 3], [4, 8]],
                    openings=[dict(a0=3, a1=4, kind="door")],
                )
                for b in [0, 3, 6]
            ]
        )
        l = dict(walls_px=[([0, 8, b, b + 1], [["x", 1, 2, "door"]]) for b in [0, 3]])
        w, o, info = model.walls_from_merge(e, model.Frame(1, 1, 0, 10), l)
        self.assertEqual(len(o), 2)
        self.assertEqual(sorted(w[x["wall"]]["rect"][1] for x in o), [6, 9])
        self.assertEqual(info.get("candidates"), 3)

    def test_plain_wall_uses_nearby_measured_edges(self):
        e = dict(lines=[dict(orient="h", b0=0, b1=2, segs=[[0, 99]], openings=[])])
        w, _, _ = model.walls_from_merge(
            e, model.Frame(25, 25, 0, 2), dict(walls_px=[([0, 100, 0, 2], [])])
        )
        self.assertEqual(w[0]["rect"], [0, 0, 3.96, 0.08])
        self.assertEqual(w[0].get("source"), "auto-matched")


from shapely.geometry import box, Polygon
from shapely.ops import unary_union
import subprocess
import tempfile
import shutil


class Generated(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        tmp = tempfile.TemporaryDirectory()
        cls.addClassCleanup(tmp.cleanup)
        cls.root = Path(tmp.name)
        shutil.copytree(ROOT / "pipeline", cls.root / "pipeline")
        (cls.root / "plans").symlink_to(ROOT / "plans")
        (cls.root / "viewer").mkdir()
        subprocess.run(
            [sys.executable, "pipeline/plan2model.py"],
            cwd=cls.root,
            check=True,
            capture_output=True,
        )
        cls.g = json.loads((cls.root / "viewer/geom.json").read_text())
        cls.lv = cls.g["levels"]

    def test_directed_steps_span_each_run(self):
        for l in self.lv:
            for s in l["stairs"]:
                if s["kind"] != "flight":
                    continue
                steps = s.get("steps", [])
                self.assertEqual(len(steps), s["n"] - 1)
                x = s["x_from"]
                for step in steps:
                    self.assertAlmostEqual(step["xa"], x)
                    x = step["xb"]
                    self.assertGreaterEqual(abs(x - step["xa"]), 0.22)
                    self.assertGreaterEqual(step["bottom_to"], step["bottom_from"])
                self.assertAlmostEqual(x, s["x_to"])
                self.assertAlmostEqual(steps[-1]["top"], s["z1"] - 0.2)

    def test_slab_clears_both_flights_and_landing(self):
        for l, u in zip(self.lv, self.lv[1:]):
            holes = unary_union([box(*r) for r in u["holes"]])
            self.assertTrue(Polygon(u["slab"]).covers(holes))
            for s in l["stairs"]:
                a, b = (s["x1"], s["x2"]) if s["kind"] == "landing" else (s["x_from"], s["x_to"])
                footprint = box(a, s["y1"], b, s["y2"])
                self.assertLess(footprint.difference(holes).area, 1e-6)

    def test_successive_scissor_flights_do_not_meet_head_on(self):
        for l, u in zip(self.lv, self.lv[1:-1]):
            last = l["stairs"][-1]
            first = next(s for s in u["stairs"] if s["kind"] == "flight")
            self.assertTrue(last["y2"] <= first["y1"] or first["y2"] <= last["y1"])

    def test_short_core_rejected(self):
        with self.assertRaises(ValueError):
            model.build_stairs(dict(x1=2, x2=3, y1=14, y2=16))

    def test_room_faces_respect_slabs_and_voids(self):
        for l in self.lv:
            surface = unary_union([Polygon(l["slab"])] + [Polygon(e["poly"]) for e in l["extra"]])
            allowed = surface.difference(unary_union([box(*h) for h in l["holes"]]))
            for r in l["rooms"]:
                pieces = r.get("faces", [dict(poly=r["poly"], holes=[])])
                face = unary_union([Polygon(p["poly"], p["holes"]) for p in pieces])
                self.assertLess(face.difference(allowed).area, 1e-7)
                self.assertAlmostEqual(face.area, r.get("floor_area", face.area), places=2)

    def test_no_stair_double_count_in_corridor(self):
        l = self.lv[3]
        landing, hall = l["rooms"][4:6]
        a, b = Polygon(landing["poly"]), Polygon(hall["poly"])
        self.assertLess(a.intersection(b).area, 1e-6)
        self.assertAlmostEqual(hall["area"], 15.4, places=1)

    def test_inference_and_ids_survive_export(self):
        rooms = [r for l in self.lv for r in l["rooms"]]
        self.assertTrue(rooms[-1]["inferred"])
        self.assertEqual(len(set(r.get("id") for r in rooms)), 28)

    def test_storage_divider_tracks_visible_line_and_separate_access(self):
        l = self.lv[3]
        for r in l["rooms"][2:4]:
            self.assertLess(abs(r["area"] - r["label_area"]), 1)
            self.assertTrue(r["inferred"])
            a, b, c, d = Polygon(r["poly"]).bounds
            self.assertTrue(
                any(
                    o["axis"] == "y"
                    and b <= o["span"][0] < o["span"][1] <= d
                    and abs(l["walls"][o["wall"]]["rect"][2] - a) < 0.05
                    for o in l["openings"]
                )
            )

    def test_vertical_gap_and_room_pixels_use_separate_scales(self):
        for l in model.CFG["levels"]:
            e = model.E.process_level(l)
            for line in e["lines"]:
                for o in line["openings"]:
                    self.assertAlmostEqual(
                        o["width_m"],
                        (o["a1"] - o["a0"]) / e["sx" if line["orient"] == "h" else "sy"],
                        delta=0.00051,
                    )

    def test_automatic_room_area_uses_pixel_area(self):
        import numpy as np

        lum = np.ones((10, 10)) * 200
        rooms, lab = model.E.extract_rooms(
            lum, np.zeros_like(lum), [], (0, 0, 9, 9), [dict(name="room", label_px=[5, 5])], 2
        )
        self.assertEqual(rooms[0]["px_area"], (lab == 1).sum() / 4)
        try:
            rooms, lab = model.E.extract_rooms(
                lum,
                np.zeros_like(lum),
                [],
                (0, 0, 9, 9),
                [dict(name="room", label_px=[5, 5])],
                2,
                sy=4,
            )
        except TypeError:
            self.fail("cannot express 2 x 4 pixels per square metre")
        self.assertAlmostEqual(rooms[0]["px_area"], (lab == 1).sum() / 8)

    def test_auto_excludes_degenerate_boxes(self):
        for l in self.lv:
            for w in l["extraction"]["detected_walls"]:
                self.assertGreater(box(*w["rect"]).area, 0)

    def test_collision_between_window_or_door_and_second_wall(self):
        for l in self.lv:
            for o in l["openings"]:
                j = o["wall"]
                r = list(l["walls"][j]["rect"])
                a = int(o["axis"] == "y")
                r[a], r[a + 2] = o["span"]
                for i, w in enumerate(l["walls"]):
                    if i != j:
                        self.assertLess(
                            box(*r).intersection(box(*w["rect"])).area, 1e-7, (l["id"], o, i)
                        )

    def test_collision_between_stair_footprint_and_walls(self):
        for l in self.lv:
            with self.subTest(l["id"]):
                for s in l["stairs"]:
                    a, b = (
                        (s["x1"], s["x2"]) if s["kind"] == "landing" else (s["x_from"], s["x_to"])
                    )
                    p = box(a, s["y1"], b, s["y2"])
                    for i, w in enumerate(l["walls"]):
                        self.assertLess(p.intersection(box(*w["rect"])).area, 1e-7, (l["id"], i))


class Measurements(unittest.TestCase):
    def test_pixel_boundary_includes_supported_edges_on_both_axes(self):
        import numpy as np

        for horizontal in [True, False]:
            image = np.full((50, 50), 255)
            image[10:16, 5:45] = 135
            image[9, 14] = 135
            if not horizontal:
                image = image.T
            e = dict(lum=image, sat=np.zeros_like(image), lines=[])
            rect = [5, 44, 11, 14] if horizontal else [11, 14, 5, 44]
            w, _, _ = model.walls_from_merge(
                e, model.Frame(25, 25, 0, 50), dict(walls_px=[(rect, [])])
            )
            want = [0.2, 1.38, 1.76, 1.62] if horizontal else [0.38, 0.24, 0.62, 1.8]
            self.assertEqual(w[0]["rect"], want)


class Balcony(unittest.TestCase):
    def test_balcony_and_basement_follow_distinct_facade_depths(self):
        # B1 image probes at x=262 (balcony side) and x=500 (basement side).
        # South railing band occupies rows 507..514. The two sides of the
        # sliding door end at different exterior edges.
        from shapely.geometry import Point

        l = model.build_model()[0]["levels"][1]
        f = model.Frame(**l["frame"])
        slab = Polygon(l["slab"])
        walls = unary_union([box(*w["rect"]) for w in l["walls"]])
        for x, y in [(262, 513), (305, 511), (262, 440), (500, 448), (259, 380)]:
            with self.subTest(x=x, y=y):
                self.assertTrue(slab.covers(Point(*f.pt(x, y))))
                self.assertTrue(walls.covers(Point(*f.pt(x, y))))
        for x, y in [(262, 447), (305, 505), (305, 276)]:
            with self.subTest(x=x, y=y):
                self.assertFalse(walls.covers(Point(*f.pt(x, y))))

    def test_matched_wall_cannot_obstruct_a_reviewed_opening(self):
        e = dict(lines=[dict(orient="v", b0=0, b1=3, segs=[[0, 60]], openings=[])])
        l = dict(walls_px=[([0, 2, 0, 60], []), ([0, 80, 15, 20], [["x", 2, 30, "window"]])])
        walls, _, _ = model.walls_from_merge(e, model.Frame(25, 25, 0, 60), l)
        self.assertLessEqual(walls[0]["rect"][2], 0.08)
