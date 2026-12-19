"""检查几何约束，另报墙截面与清理后像素掩膜的一致性。"""

import json
import sys
from itertools import combinations
from pathlib import Path
import numpy as np
from shapely import contains_xy
from shapely.geometry import Polygon, box
from shapely.ops import unary_union
import plan2model as model
from compare import section


def require(condition, reason):
    if not condition:
        raise ValueError(reason)


def validate(g):
    levels = g["levels"]
    cfg = model.CFG["levels"]
    mode = g["meta"]["wall_source"]
    require(mode in ("merge", "auto", "curated"), "未知墙模式")
    require([l["id"] for l in levels] == [l["id"] for l in cfg], "楼层缺失或顺序错误")
    for i, (lv, src) in enumerate(zip(levels, cfg)):
        name = lv["id"]
        require(lv["floor"] == src["floor"], name + " 楼面标高不符")
        walls, ops = lv["walls"], lv["openings"]
        f = lv["frame"]
        require(walls and all(box(*w["rect"]).area > 0 for w in walls), name + " 无效墙")
        if mode != "auto":
            ref, expected = model.walls_from_curated({}, model.Frame(**f), src)
            require(len(walls) == len(ref) and ops == expected, name + " 人工墙或洞口不符")
            for o in ops:
                j = o["wall"]
                require(walls[j]["rect"] == ref[j]["rect"], name + " 宿主偏移")
        solid = section(lv) if mode != "auto" else None
        for o in ops:
            j = o["wall"]
            require(0 <= j < len(walls), name + " 洞口索引错误")
            a = int(o["axis"] == "y")
            r = walls[j]["rect"]
            lo, hi = o["span"]
            require(
                walls[j]["axis"] == o["axis"] and r[a] <= lo < hi <= r[a + 2], name + " 洞口越界"
            )

            if solid is not None:
                aperture = r.copy()
                aperture[a], aperture[a + 2] = lo, hi
                require(solid.intersection(box(*aperture)).area < 1e-7, name + " 洞口被遮挡")

        rooms = lv["rooms"]
        require(len(rooms) == len(src["rooms_px"]), name + " 房间数量不符")
        regions = [Polygon(r["poly"]) for r in rooms]
        for a, b in combinations(regions, 2):
            require(a.intersection(b).area < 1e-6, name + " 分区重叠")
        slab = Polygon(lv["slab"])
        holes = unary_union([box(*h) for h in lv["holes"]])
        require(slab.covers(holes) or holes.is_empty, name + " 井口超出主板")
        surface = unary_union([slab] + [Polygon(e["poly"]) for e in lv["extra"]]).difference(holes)
        for r, reg in zip(rooms, regions):
            face = unary_union([Polygon(p["poly"], p["holes"]) for p in r["faces"]])
            require(
                face.symmetric_difference(reg.intersection(surface)).area < 1e-6
                and abs(reg.area - r["area"]) <= 0.00501
                and abs(face.area - r["floor_area"]) <= 0.00051,
                name + " 房间面或面积错误",
            )

        stairs = lv["stairs"]
        require(len(stairs) == [1, 3, 3, 0][i], name + " 楼梯构件数量错误")
        if i:
            footprints = levels[i - 1]["stairs"]
            for s in footprints:
                a, b = (s["x1"], s["x2"]) if s["kind"] == "landing" else (s["x_from"], s["x_to"])
                require(holes.covers(box(a, s["y1"], b, s["y2"])), name + " 板底遮挡楼梯")
        if stairs:
            flights = [s for s in stairs if s["kind"] == "flight"]
            require(
                flights[0]["z0"] == lv["floor"] and flights[-1]["z1"] == levels[i + 1]["floor"],
                name + " 起止标高不连续",
            )
            if len(stairs) == 3:
                platform, first, last = stairs
                require(
                    platform["z"] == first["z1"] == last["z0"]
                    and first["x_to"] == platform["x2"] == last["x_from"],
                    name + " 中间平台断开",
                )
        for s in stairs:
            a, b = (s["x1"], s["x2"]) if s["kind"] == "landing" else (s["x_from"], s["x_to"])
            if solid is not None:
                require(
                    solid.intersection(box(a, s["y1"], b, s["y2"])).area < 1e-7,
                    name + " 梯段与墙冲突",
                )
            if s["kind"] != "flight":
                continue
            steps = s["steps"]
            require(len(steps) == s["n"] - 1, name + " 踏面丢失")
            x = s["x_from"]
            for j, t in enumerate(steps, 1):
                require(
                    abs(t["xa"] - x) < 1e-6
                    and abs(t["xb"] - x) >= 0.22 - 1e-6
                    and abs(t["top"] - s["z0"] - j * s["riser"]) < 1e-6,
                    name + " 踏面断裂或尺寸错误",
                )
                x = t["xb"]
            require(abs(x - s["x_to"]) < 1e-6, name + " 梯段未闭合")
            if s["y2"] - s["y1"] < model.STD["stair"]["flight_w"] - 1e-6:
                print(name, "警告：推定净宽不足配置值，需复尺")
        _, lum, sat = model.E.load(model._resolve(src["image"]))
        mask = model.E.clean_mask(model.E.wall_mask(lum, sat))
        y, x = np.ogrid[: mask.shape[0], : mask.shape[1]]
        pred = contains_xy(
            section(lv), (x - f["ox"]) / f["sx"] + f["dx"], (f["oy"] - y) / f["sy"] + f["dy"]
        )
        hit = (mask & pred).sum()
        print(
            f"{name} 墙掩膜 P={hit / max(1, pred.sum()):.2%} R={hit / max(1, mask.sum()):.2%} "
            f"IoU={hit / max(1, (mask | pred).sum()):.2%}"
        )


if __name__ == "__main__":
    try:
        validate(json.loads(Path(__file__).with_name("geom.json").read_text()))
    except (KeyError, IndexError, ValueError, TypeError, OSError) as exc:
        sys.exit(f"校验失败：{exc}")
