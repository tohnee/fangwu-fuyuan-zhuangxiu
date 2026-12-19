# -*- coding: utf-8 -*-
"""
平面图 -> 立体模型 总装
========================
读取 extract.py 的提取结果（墙线/洞口/房间/比例），做层间对齐，
按配置假设生成楼梯与楼板，输出 geom.json（统一坐标系，米）。

用法：
  python3 plan2model.py                # 校对墙网与图像边缘合并
  python3 plan2model.py --walls curated  # 使用 config 中的人工量测墙体
"""

import argparse, json, os, sys, math
from shapely.geometry import Polygon, box
from shapely.ops import unary_union

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)


def _resolve(p):
    """图片路径：相对仓库根目录"""
    return p if os.path.isabs(p) else os.path.join(ROOT, p)


sys.path.insert(0, HERE)
import extract as E

CFG = json.load(open(os.path.join(HERE, "config.json")))
STD = CFG["meta"]["standards"]
F2F = STD["floor_to_floor"]  # 层高 2.80m（GB 50096-2011 5.5.1）
SLAB = STD["slab_t"]  # 现浇楼板 0.12m
WALL_H = F2F - SLAB  # 净高 2.68m


# ------------------------------------------------------------------ 坐标系
class Frame:
    """单层像素 -> 统一坐标（米）。x=0 取上尺寸链首刻度，y=0 取左尺寸链末刻度"""

    def __init__(self, sx, sy, ox, oy, dx=0.0, dy=0.0):
        self.sx, self.sy, self.ox, self.oy, self.dx, self.dy = sx, sy, ox, oy, dx, dy

    def pt(self, px, py):
        return ((px - self.ox) / self.sx + self.dx, (self.oy - py) / self.sy + self.dy)

    def rect(self, x1, y1, x2, y2):
        a = self.pt(x1, y1)
        b = self.pt(x2, y2)
        return [min(a[0], b[0]), min(a[1], b[1]), max(a[0], b[0]), max(a[1], b[1])]


def level_frames(ext):
    """每层自己的坐标系（未对齐）"""
    frames = {}
    for lv, r in zip(CFG["levels"], ext):
        ch = r["chains"]
        ox = ch["top"]["ticks"][0] if "top" in ch else ch["bottom"]["ticks"][0]
        oy = ch["left"]["ticks"][-1] if "left" in ch else ch["right"]["ticks"][-1]
        frames[lv["id"]] = Frame(r["sx"], r["sy"], ox, oy)
    return frames


# ------------------------------------------------------------------ 对齐
def west_wall_outer(r):
    """最左侧纵向墙线的外皮（像素）"""
    vs = [l for l in r["lines"] if l["orient"] == "v"]
    return min(l["b0"] for l in vs)


def stair_core(r, lv):
    """楼梯间（各"楼梯"房间的并集）像素外接框，取自 config 的人工房间多边形"""
    xs, ys = [], []
    for rc in lv.get("rooms_px", []):
        if rc["name"] == "楼梯":
            for x, y in rc["poly_px"]:
                xs.append(x)
                ys.append(y)
    if not xs:
        return None
    return min(xs), min(ys), max(xs), max(ys)


def align(ext, frames):
    """以 1 层为基准：西外墙外皮对齐（X），楼梯间南/北缘对齐（Y）"""
    byid = {lv["id"]: r for lv, r in zip(CFG["levels"], ext)}
    ref = byid["F1"]
    ref_lv = [l for l in CFG["levels"] if l["id"] == "F1"][0]
    fr = frames["F1"]
    ref_west = fr.pt(west_wall_outer(ref), 0)[0]
    core = stair_core(ref, ref_lv)
    ref_south = fr.pt(0, core[3])[1]  # 楼梯间南缘（像素 y 最大）
    ref_north = fr.pt(0, core[1])[1]
    for lv, r in zip(CFG["levels"], ext):
        f = frames[lv["id"]]
        w = f.pt(west_wall_outer(r), 0)[0]
        c = stair_core(r, lv)
        mode = lv.get("align", "core_south")
        if c is None:
            dy = 0.0
        elif mode == "core_north":
            dy = ref_north - f.pt(0, c[1])[1]
        else:
            dy = ref_south - f.pt(0, c[3])[1]
        f.dx = ref_west - w
        f.dy = dy
    return frames


# ------------------------------------------------------------------ 墙体 -> 几何
def walls_from_lines(r, f, lv):
    """只跨越有洞口证据的间隙。墙的长轴沿用图像检测方向。"""
    walls, openings = [], []
    for line in r["lines"]:
        horiz = line["orient"] == "h"
        axis = "x" if horiz else "y"
        b, d = line["b0"], line["b1"]
        parts = [(a, c, None) for a, c in line["segs"]]
        parts += [(o["a0"], o["a1"], o) for o in line["openings"]]
        groups = []
        for a, c, op in sorted(parts, key=lambda v: v[0]):
            # 允许提取阶段的边缘精修误差，但不跨越未分类的净空。
            if not groups or a > groups[-1][1] + (1.6 if op or groups[-1][2] else 0):
                groups.append([a, c, []])
            group = groups[-1]
            group[1] = max(c, group[1])
            if op:
                group[2].append(op)
        for a, c, ops in groups:
            rect = f.rect(a, b, c, d) if horiz else f.rect(b, a, d, c)
            rect = [round(v, 3) for v in rect]
            if rect[0] == rect[2] or rect[1] == rect[3]:
                continue
            walls.append(dict(rect=rect, axis=axis, low=False, h=WALL_H, source="auto"))
            for op in ops:
                span = [f.pt(v, 0)[0] if horiz else f.pt(0, v)[1] for v in (op["a0"], op["a1"])]
                openings.append(
                    dict(
                        wall=len(walls) - 1,
                        axis=axis,
                        source="auto",
                        span=sorted(round(v, 3) for v in span),
                        kind=op["kind"],
                    )
                )
    return walls, openings


def protected_regions(walls, ops, lv):

    protected = []
    for op in ops:
        rect = walls[op["wall"]]["rect"].copy()
        a = int(op["axis"] == "y")
        rect[a], rect[a + 2] = op["span"]
        protected.append(box(*rect))
    opts = STD["stair"]
    if lv.get("id") == "B2":
        b = opts["basement"]
        protected.append(box(b["x_from"], b["y1"], b["x_to"], b["y2"]))
    elif lv.get("id") in ("B1", "F1"):
        b = opts["core"]
        protected.append(box(b["x1"], b["y1"], b["x2"], b["y2"]))
    return unary_union(protected)


def refine_plain_edges(walls, fixed, mask, f, lv, keep_clear):
    """仅补连续且有多数像素支持的墙厚边缘，保护门窗、梯井和沿墙端点。"""
    count = 0
    for i, w in enumerate(walls):
        if i in fixed or w["low"] or w["inferred"]:
            continue
        x1, x2, y1, y2 = lv["walls_px"][i][0]
        horizontal = w["axis"] == "x"
        image = mask if horizontal else mask.T
        start, end, lo, hi = (x1, x2, y1, y2) if horizontal else (y1, y2, x1, x2)
        if end - start < 10:
            continue
        support = image[:, start : end + 1].mean(axis=1)
        if support[lo : hi + 1].mean() < 0.5:
            continue
        for edge, direction in [(lo, -1), (hi, 1)]:
            for delta in range(3):
                pixel = edge + direction * delta
                if not 0 <= pixel < len(support) or support[pixel] < 0.65:
                    break
                boundary = pixel + direction * 0.5
                coord = f.pt(0, boundary)[1] if horizontal else f.pt(boundary, 0)[0]
                index = (1 if horizontal else 0) + (2 if (direction < 0) == horizontal else 0)
                rect = w["rect"].copy()
                if (coord - rect[index]) * (1 if index >= 2 else -1) <= 0:
                    continue
                rect[index] = round(coord, 3)
                if keep_clear.intersection(box(*rect)).area > 1e-7:
                    break
                if w.get("refined") is None:
                    count += 1
                w.update(rect=rect, refined="mask")
    return count


def walls_from_merge(r, f, lv):
    """本户型以校对墙网为拓扑。无洞口且唯一匹配时用实测边缘。"""
    auto, gaps = walls_from_lines(r, f, lv)
    walls, ops = walls_from_curated(r, f, lv)
    if not walls:
        return auto, gaps, dict(auto=len(auto), curated_added=0, candidates=len(gaps))
    used = {o["wall"] for o in gaps}
    fixed = {o["wall"] for o in ops}
    keep_clear = protected_regions(walls, ops, lv)
    matched = 0
    for i, w in enumerate(walls):
        if i in fixed or w["low"]:
            continue
        choices = [
            j
            for j, c in enumerate(auto)
            if j not in used
            and c["axis"] == w["axis"]
            and keep_clear.intersection(box(*c["rect"])).area < 1e-7
            and max(abs(a - b) for a, b in zip(c["rect"], w["rect"])) <= 0.05
        ]
        if len(choices) == 1:
            j = choices[0]
            used.add(j)
            w.update(rect=auto[j]["rect"], source="auto-matched")
            matched += 1
    refined = 0
    if "lum" in r:
        refined = refine_plain_edges(
            walls, fixed, E.clean_mask(E.wall_mask(r["lum"], r["sat"])), f, lv, keep_clear
        )
    return (
        walls,
        ops,
        dict(
            auto=matched,
            refined=refined,
            curated_added=len(walls) - matched,
            candidates=len(gaps),
            detected_walls=auto,
            detected_openings=gaps,
        ),
    )


def mark_low(walls, f, lv):
    """按 config 的 low_px（栏板、花园栏、楼梯隔墙）把墙体标记为低矮墙"""
    lows = []
    for x1, x2, y1, y2 in lv.get("low_px", []):
        a = f.pt(x1, y1)
        b = f.pt(x2, y2)
        lows.append([min(a[0], b[0]), min(a[1], b[1]), max(a[0], b[0]), max(a[1], b[1])])
    for w in walls:
        a, b, c, d = w["rect"]
        area = max(1e-6, (c - a) * (d - b))
        for a2, b2, c2, d2 in lows:
            ix = max(0.0, min(c, c2) - max(a, a2))
            iy = max(0.0, min(d, d2) - max(b, b2))
            if ix * iy / area >= 0.5:
                w["low"] = True
                w["h"] = STD["fence_h"]
                break
    return walls


def walls_from_curated(r, f, lv):
    """使用 config 中的人工量测墙体（像素矩形 + 洞口）"""
    walls, openings = [], []
    for i, (rect, ops) in enumerate(lv.get("walls_px", [])):
        x1, x2, y1, y2 = rect  # config 中为 [x1,x2,y1,y2]
        rc = f.rect(x1, y1, x2, y2)
        low = i in set(lv.get("low_walls", []))
        axis = ops[0][0] if ops else ("x" if rc[2] - rc[0] >= rc[3] - rc[1] else "y")
        walls.append(
            dict(
                rect=[round(v, 3) for v in rc],
                low=low,
                axis=axis,
                source="curated",
                inferred=i in lv.get("inferred_walls", []),
                h=STD["fence_h"] if low else WALL_H,
            )
        )
        for axis, a, b, kind in ops:
            if axis == "x":
                sp = [f.pt(a, 0)[0], f.pt(b, 0)[0]]
            else:
                sp = [f.pt(0, a)[1], f.pt(0, b)[1]]
            openings.append(
                dict(
                    wall=i,
                    axis=axis,
                    source="curated",
                    span=[round(min(sp), 3), round(max(sp), 3)],
                    kind=kind,
                )
            )
    return walls, openings


# ------------------------------------------------------------------ 楼梯（规范）
def flight(x_from, x_to, y1, y2, z0, z1):
    opts = STD["stair"]
    n = max(2, math.ceil((z1 - z0) / opts["riser_max"] - 1e-9))
    rise = (z1 - z0) / n
    dx = (x_to - x_from) / (n - 1)
    if abs(dx) < opts["tread_min"] - 1e-9 or rise <= 0 or y2 <= y1:
        raise ValueError("梯段尺寸不足，需复核井口及层高")
    steps = []
    for i in range(n - 1):
        steps.append(
            dict(
                xa=x_from + i * dx,
                xb=x_from + (i + 1) * dx,
                bottom_from=max(z0, z0 + i * rise - 0.22),
                bottom_to=max(z0, z0 + (i + 1) * rise - 0.22),
                top=z0 + (i + 1) * rise,
            )
        )
    return dict(
        kind="flight",
        x_from=x_from,
        x_to=x_to,
        y1=y1,
        y2=y2,
        z0=z0,
        z1=z1,
        n=n,
        tread=abs(dx),
        riser=rise,
        steps=steps,
    )


def build_stairs(core):
    """按配置推定，所有标高均取自上下楼面。梯段端点和底面标高同向。"""
    opts = STD["stair"]
    levels = CFG["levels"]
    left, right = core["x1"], core["x2"]
    south, north = core["y1"], core["y2"]
    turn = left + opts["landing_w"]
    width = round((north - south - 0.10) / 2, 6)
    if width < opts["flight_w"]:
        raise ValueError("双跑梯段宽度不足")
    out = {l["id"]: [] for l in levels}
    for lower, upper in zip(levels, levels[1:]):
        lo, hi = lower["floor"], upper["floor"]
        mid = (lo + hi) / 2
        if lower["id"] == "B2":
            out["B2"] = [flight(**opts["basement"], z0=lo, z1=hi)]
        else:
            out[lower["id"]] = [
                dict(kind="landing", x1=left, x2=turn, y1=south, y2=north, z=mid, t=0.15),
                flight(right, turn, north - width, north, lo, mid),
                flight(turn, right, south, south + width, mid, hi),
            ]
    return out, dict(inferred=True, core=core, note=opts["note"])


def stair_holes(stairs):
    if not stairs:
        return []
    xs, ys = [], []
    for s in stairs:
        xs.extend([s["x1"], s["x2"]] if s["kind"] == "landing" else [s["x_from"], s["x_to"]])
        ys.extend([s["y1"], s["y2"]])
    return [[min(xs), min(ys), max(xs), max(ys)]]


# ------------------------------------------------------------------ 主流程
def build_model(mode="merge", ext=None):
    if mode not in ("merge", "auto", "curated"):
        raise ValueError("未知墙模式")
    if ext is None:
        ext = [E.process_level(lv) for lv in CFG["levels"]]
    frames = level_frames(ext)
    align(ext, frames)

    out = dict(
        levels=[],
        meta=dict(
            unit="m",
            frame="X 东 / Y 北 / Z 上；原点 = 1 层花园西南角",
            heights={lv["id"]: lv["floor"] for lv in CFG["levels"]},
            assumption="层高、楼板、楼梯均为推定，B2 梯宽及出入口待现场核实。",
            standards=STD,
            wall_source=mode,
        ),
    )

    report = []
    for lv, r in zip(CFG["levels"], ext):
        f = frames[lv["id"]]
        if mode == "curated":
            walls, openings = walls_from_curated(r, f, lv)
            src = dict(auto=0, curated_added=len(walls))
        elif mode == "auto":
            walls, openings = walls_from_lines(r, f, lv)
            src = dict(auto=len(walls), curated_added=0)
        else:
            walls, openings, src = walls_from_merge(r, f, lv)
        mark_low(walls, f, lv)
        rooms = []
        for i, rc in enumerate(lv.get("rooms_px", [])):
            pts = [[round(v, 3) for v in f.pt(x, y)] for x, y in rc["poly_px"]]
            region = Polygon(pts)
            inferred = rc.get("inferred", False) or any(
                label.get("inferred")
                and label["name"] == rc["name"]
                and label.get("area") == rc.get("area")
                for label in lv["rooms"]
            )
            rooms.append(
                dict(
                    id=f"{lv['id']}-{i}",
                    name=rc["name"],
                    label_area=rc.get("area"),
                    poly=pts,
                    area=round(region.area, 2),
                    inferred=inferred,
                    source="inferred" if inferred else "rooms_px",
                )
            )
        slab = lv.get("slab_px")
        if slab:
            slab_pts = [f.pt(x, y) for (x, y) in slab]
        else:
            slab_pts = outline_from_rooms(rooms, walls)
        extra = [
            dict(kind=k, poly=[[round(v, 3) for v in f.pt(x, y)] for (x, y) in pts])
            for (k, pts) in lv.get("extra_px", [])
        ]
        out["levels"].append(
            dict(
                id=lv["id"],
                name=lv["name"],
                floor=lv["floor"],
                wall_h=WALL_H,
                slab_t=SLAB,
                note=lv["note"],
                extraction=src,
                walls=walls,
                openings=openings,
                rooms=rooms,
                slab=[[round(a, 3), round(b, 3)] for a, b in slab_pts],
                holes=[],
                extra=extra,
                stairs=[],
                scale=[round(r["sx"], 3), round(r["sy"], 3)],
                frame=dict(ox=f.ox, oy=f.oy, sx=f.sx, sy=f.sy, dx=f.dx, dy=f.dy),
            )
        )
        report.append((lv["id"], len(walls), len(openings), len(rooms), src))

    core = STD["stair"]["core"]
    stairs, sinfo = build_stairs(core)
    below = []
    for lv in out["levels"]:
        lv["stairs"] = stairs[lv["id"]]
        lv["stair_core"] = core
        lv["holes"] = stair_holes(below)
        add_room_faces(lv)
        below = lv["stairs"]
    out["meta"]["stair"] = sinfo
    out["meta"]["plans"] = {
        lv["id"]: dict(
            width=r["lum"].shape[1],
            height=r["lum"].shape[0],
            sx=lv["frame"]["sx"],
            sy=lv["frame"]["sy"],
            ox=lv["frame"]["ox"],
            oy=lv["frame"]["oy"],
            dx=lv["frame"]["dx"],
            dy=lv["frame"]["dy"],
        )
        for lv, r in zip(out["levels"], ext)
    }

    return out, report


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--walls", choices=["auto", "merge", "curated"], default="merge")
    out, report = build_model(parser.parse_args().walls)
    json.dump(out, open(os.path.join(HERE, "geom.json"), "w"), ensure_ascii=False, indent=1)
    vdir = os.path.join(ROOT, "viewer")
    if os.path.isdir(vdir):
        json.dump(out, open(os.path.join(vdir, "geom.json"), "w"), ensure_ascii=False, indent=1)
    print("墙体来源: %s" % out["meta"]["wall_source"])
    for i, nw, no, nr, src in report:
        print(
            "  %-3s 墙体 %3d（自动匹配 %d + 配置 %d）  洞口 %3d  房间 %2d"
            % (i, nw, src["auto"], src["curated_added"], no, nr)
        )
    for level, items in ((l["id"], l["stairs"]) for l in out["levels"]):
        for st in items:
            if st["kind"] == "flight":
                print(
                    f"{level} 推定楼梯 {st['n']} 级，踏面 {st['tread']:.4f} m，宽 {st['y2'] - st['y1']:.2f} m"
                )


def add_room_faces(lv):
    # 标注比较用平面分区面积，渲染和拾取用扣除楼梯洞后的楼面。
    surface = unary_union([Polygon(lv["slab"])] + [Polygon(e["poly"]) for e in lv["extra"]])
    surface = surface.difference(unary_union([box(*r) for r in lv["holes"]]))
    for room in lv["rooms"]:
        region = Polygon(room["poly"])
        face = region.intersection(surface)
        parts = list(face.geoms) if hasattr(face, "geoms") else [face]
        room["faces"] = [
            dict(
                poly=list(p.exterior.coords)[:-1], holes=[list(h.coords)[:-1] for h in p.interiors]
            )
            for p in parts
            if p.area > 1e-8
        ]
        room["floor_area"] = round(face.area, 3)
        anchor = (face if face.area else region).representative_point()
        room["center"] = [round(anchor.x, 3), round(anchor.y, 3)]


def outline_from_rooms(rooms, walls):
    """楼板外轮廓：所有房间多边形 + 墙体的并集外接多边形（取凸包近似 -> 轴对齐外接框的并集）"""
    xs, ys = [], []
    for rm in rooms:
        for x, y in rm["poly"]:
            xs.append(x)
            ys.append(y)
    for w in walls:
        x1, y1, x2, y2 = w["rect"]
        xs += [x1, x2]
        ys += [y1, y2]
    return [(min(xs), min(ys)), (max(xs), min(ys)), (max(xs), max(ys)), (min(xs), max(ys))]


if __name__ == "__main__":
    main()
