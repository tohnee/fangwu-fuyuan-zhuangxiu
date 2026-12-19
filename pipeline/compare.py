"""比较楼面上方 1 m 的实墙截面，玻璃不计入。全程只读。"""

from shapely.geometry import box
from shapely.ops import unary_union
import plan2model as model


def section(level):
    solids = []
    for i, w in enumerate(level["walls"]):
        wall = box(*w["rect"])
        for o in level["openings"]:
            if o["wall"] != i:
                continue
            rect = w["rect"].copy()
            axis = int(o["axis"] == "y")
            rect[axis], rect[axis + 2] = o["span"]
            wall = wall.difference(box(*rect))
        if w["h"] > 1:
            solids.append(wall)
    return unary_union(solids)


if __name__ == "__main__":
    ext = [model.E.process_level(l) for l in model.CFG["levels"]]
    results = [model.build_model(m, ext)[0]["levels"] for m in ("curated", "auto", "merge")]
    for ref, auto, merge in zip(*results):
        c = section(ref)
        for tag, l in [("auto", auto), ("merge", merge)]:
            a = section(l)
            hit = a.intersection(c).area
            print(
                f"{l['id']} {tag} 相对人工版 覆盖参考 {hit / c.area:.2%} "
                f"自身被覆盖 {hit / a.area:.2%} IoU {hit / a.union(c).area:.2%}"
            )
