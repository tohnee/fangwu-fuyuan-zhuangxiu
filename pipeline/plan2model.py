# -*- coding: utf-8 -*-
"""
平面图 -> 立体模型 总装
========================
读取 extract.py 的提取结果（墙线/洞口/房间/比例），做层间对齐，
按房产行业规范生成楼梯与楼板，输出 geom.json（统一坐标系，米）。

用法：
  python3 plan2model.py                # 自动提取墙体
  python3 plan2model.py --walls curated  # 使用 config 中的人工量测墙体
"""
import argparse
from pathlib import Path
import json, os, sys, math
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)


def _resolve(p):
    """图片路径：相对仓库根目录"""
    return p if os.path.isabs(p) else os.path.join(ROOT, p)
sys.path.insert(0, HERE)
import extract as E
from levels import by_level

CFG = json.load(open(os.path.join(HERE, 'config.json')))
STD = CFG['meta']['standards']
F2F = STD['floor_to_floor']          # 层高 2.80m（GB 50096-2011 5.5.1）
SLAB = STD['slab_t']                 # 现浇楼板 0.12m
WALL_H = F2F - SLAB                  # 净高 2.68m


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
    for lv, r in zip(CFG['levels'], ext):
        ch = r['chains']
        ox = ch['top']['ticks'][0] if 'top' in ch else ch['bottom']['ticks'][0]
        oy = ch['left']['ticks'][-1] if 'left' in ch else ch['right']['ticks'][-1]
        frames[lv['id']] = Frame(r['sx'], r['sy'], ox, oy)
    return frames


# ------------------------------------------------------------------ 对齐
def west_wall_outer(r):
    """最左侧纵向墙线的外皮（像素）"""
    vs = [l for l in r['lines'] if l['orient'] == 'v']
    return min(l['b0'] for l in vs)


def stair_core(r, lv):
    """楼梯间（各"楼梯"房间的并集）像素外接框，取自 config 的人工房间多边形"""
    xs, ys = [], []
    for rc in lv.get('rooms_px', []):
        if rc['name'] == '楼梯':
            for (x, y) in rc['poly_px']:
                xs.append(x)
                ys.append(y)
    if not xs:
        return None
    return min(xs), min(ys), max(xs), max(ys)


def align(ext, frames):
    """以 1 层为基准：西外墙外皮对齐（X），楼梯间南/北缘对齐（Y）"""
    byid = {lv['id']: r for lv, r in zip(CFG['levels'], ext)}
    ref = byid['F1']
    ref_lv = [l for l in CFG['levels'] if l['id'] == 'F1'][0]
    fr = frames['F1']
    ref_west = fr.pt(west_wall_outer(ref), 0)[0]
    core = stair_core(ref, ref_lv)
    ref_south = fr.pt(0, core[3])[1]     # 楼梯间南缘（像素 y 最大）
    ref_north = fr.pt(0, core[1])[1]
    for lv, r in zip(CFG['levels'], ext):
        f = frames[lv['id']]
        w = f.pt(west_wall_outer(r), 0)[0]
        c = stair_core(r, lv)
        mode = lv.get('align', 'core_south')
        if c is None:
            dy = 0.0
        elif mode == 'core_north':
            dy = ref_north - f.pt(0, c[1])[1]
        else:
            dy = ref_south - f.pt(0, c[3])[1]
        f.dx = ref_west - w
        f.dy = dy
    return frames


# ------------------------------------------------------------------ 墙体 -> 几何
def walls_from_lines(r, f, lv):
    """把墙线（带洞口）转成墙体矩形 + 洞口列表"""
    walls, openings = [], []
    for ln in r['lines']:
        b0, b1 = ln['b0'], ln['b1']
        for (a0, a1) in ln['segs']:
            if ln['orient'] == 'h':
                rc = f.rect(a0, b0, a1, b1)
            else:
                rc = f.rect(b0, a0, b1, a1)
            walls.append(dict(rect=[round(v, 3) for v in rc], low=False, h=WALL_H))
        for o in ln['openings']:
            if ln['orient'] == 'h':
                sp = [f.pt(o['a0'], 0)[0], f.pt(o['a1'], 0)[0]]
            else:
                sp = [f.pt(0, o['a0'])[1], f.pt(0, o['a1'])[1]]
            openings.append(dict(wall=len(walls) - 1, axis='x' if ln['orient'] == 'h' else 'y',
                                 span=[round(min(sp), 3), round(max(sp), 3)], kind=o['kind']))
    return walls, openings


def _rect_cov(rect, others):
    """rect 被 others 覆盖的面积比例"""
    a, b, c, d = rect
    area = max(1e-6, (c - a) * (d - b))
    ov = 0.0
    for (a2, b2, c2, d2) in others:
        ix = max(0.0, min(c, c2) - max(a, a2))
        iy = max(0.0, min(d, d2) - max(b, b2))
        ov += ix * iy
    return min(1.0, ov / area)


def walls_from_merge(r, f, lv):
    """自动提取为主，人工量测补齐自动漏掉的薄墙/栏板"""
    aw, ao = walls_from_lines(r, f, lv)
    cw, co = walls_from_curated(r, f, lv)
    auto_rects = [w['rect'] for w in aw]
    kept, remap = [], {}
    for i, w in enumerate(cw):
        if _rect_cov(w['rect'], auto_rects) < 0.6:
            remap[i] = len(aw) + len(kept)
            kept.append(w)
    walls = aw + kept
    ops = list(ao)
    for o in co:
        if o['wall'] in remap:
            ops.append(dict(o, wall=remap[o['wall']]))
            continue
        # 人工洞口若自动没检出，则挂到覆盖该位置的那片墙上
        a0, a1 = o['span']
        for wi, w in enumerate(walls):
            x1, y1, x2, y2 = w['rect']
            if o['axis'] == 'x':
                ok = (x1 - 0.05 <= a0 and a1 <= x2 + 0.05) and \
                     (y1 - 0.12 <= (y1 + y2) / 2 <= y2 + 0.12)
            else:
                ok = (y1 - 0.05 <= a0 and a1 <= y2 + 0.05) and \
                     (x1 - 0.12 <= (x1 + x2) / 2 <= x2 + 0.12)
            if not ok:
                continue
            if any(abs(p['span'][0] - a0) < 0.2 and p['axis'] == o['axis'] for p in ops):
                break
            ops.append(dict(o, wall=wi))
            break
    return walls, ops, dict(auto=len(aw), curated_added=len(kept))


def mark_low(walls, f, lv):
    """按 config 的 low_px（栏板、花园栏、楼梯隔墙）把墙体标记为低矮墙"""
    lows = []
    for (x1, x2, y1, y2) in lv.get('low_px', []):
        a = f.pt(x1, y1)
        b = f.pt(x2, y2)
        lows.append([min(a[0], b[0]), min(a[1], b[1]), max(a[0], b[0]), max(a[1], b[1])])
    for w in walls:
        a, b, c, d = w['rect']
        area = max(1e-6, (c - a) * (d - b))
        for (a2, b2, c2, d2) in lows:
            ix = max(0.0, min(c, c2) - max(a, a2))
            iy = max(0.0, min(d, d2) - max(b, b2))
            if ix * iy / area >= 0.5:
                w['low'] = True
                w['h'] = STD['fence_h']
                break
    return walls


def walls_from_curated(r, f, lv):
    """使用 config 中的人工量测墙体（像素矩形 + 洞口）"""
    walls, openings = [], []
    for i, (rect, ops) in enumerate(lv.get('walls_px', [])):
        x1, x2, y1, y2 = rect          # config 中为 [x1,x2,y1,y2]
        rc = f.rect(x1, y1, x2, y2)
        low = i in set(lv.get('low_walls', []))
        walls.append(dict(rect=[round(v, 3) for v in rc], low=low,
                          h=STD['fence_h'] if low else WALL_H))
        for (axis, a, b, kind) in ops:
            if axis == 'x':
                sp = [f.pt(a, 0)[0], f.pt(b, 0)[0]]
            else:
                sp = [f.pt(0, a)[1], f.pt(0, b)[1]]
            openings.append(dict(wall=i, axis=axis,
                                 span=[round(min(sp), 3), round(max(sp), 3)], kind=kind))
    return walls, openings


# ------------------------------------------------------------------ 楼梯（规范）
def build_stairs(core):
    """按 GB 50096-2011 5.8.2 套内楼梯：踏步宽>=0.22m、高<=0.20m、梯段净宽>=0.90m
    梯井 = core（X 1.94..4.03，Y 14.40..16.40），平台在西侧"""
    x1, y1, x2, y2 = core['x1'], core['y1'], core['x2'], core['y2']
    land_w = STD['stair']['landing_w']
    fl_w = STD['stair']['flight_w']
    run = (x2 - x1) - land_w                 # 梯段可用进深
    rise = F2F / 2                           # 每跑升高
    n = max(2, int(math.ceil(rise / STD['stair']['riser_max'])))
    tread = run / (n - 1)
    half = (y2 - y1 - 0.1) / 2               # 扣除两跑之间 0.1m 隔墙
    ya, yb = y1, y1 + half                   # 南跑
    yc, yd = y2 - half, y2                   # 北跑
    lx1, lx2 = x1, x1 + land_w
    fx1, fx2 = lx2, x2
    out = {}
    out['B2'] = [dict(kind='flight', x_from=x1 + 0.27, x_to=5.18, y1=ya, y2=yb,
                      z0=CFG['levels'][0]['floor'], z1=CFG['levels'][1]['floor'],
                      n=int(math.ceil(F2F / STD['stair']['riser_max'])))]
    out['B1'] = [dict(kind='landing', x1=lx1, y1=y1, x2=lx2, y2=y2, z=CFG['levels'][1]['floor'] + rise, t=0.15),
                 dict(kind='flight', x_from=fx2, x_to=fx1, y1=yc, y2=yd,
                      z0=CFG['levels'][1]['floor'], z1=CFG['levels'][1]['floor'] + rise, n=n),
                 dict(kind='flight', x_from=fx1, x_to=fx2, y1=ya, y2=yb,
                      z0=CFG['levels'][1]['floor'] + rise, z1=CFG['levels'][2]['floor'], n=n)]
    out['F1'] = [dict(kind='landing', x1=lx1, y1=y1, x2=lx2, y2=y2, z=CFG['levels'][2]['floor'] + rise, t=0.15),
                 dict(kind='flight', x_from=fx2, x_to=fx1, y1=ya, y2=yb,
                      z0=CFG['levels'][2]['floor'], z1=CFG['levels'][2]['floor'] + rise, n=n),
                 dict(kind='flight', x_from=fx1, x_to=fx2, y1=yc, y2=yd,
                      z0=CFG['levels'][2]['floor'] + rise, z1=CFG['levels'][3]['floor'], n=n)]
    out['F2'] = []
    info = dict(n=n, riser=round(rise / n, 4), tread=round(tread, 4),
                flight_w=round(half, 3), landing_w=land_w, run=round(run, 3))
    return out, info


# ------------------------------------------------------------------ 主流程
def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--walls', choices=('merge', 'auto', 'curated'), default='merge')
    parser.add_argument('--output', type=Path, help='只写入指定的几何 JSON')
    args = parser.parse_args()
    mode = args.walls
    by_level(CFG['levels'])
    ext = [E.process_level(lv, include_rooms=False) for lv in CFG['levels']]
    frames = level_frames(ext)
    align(ext, frames)

    out = dict(levels=[], meta=dict(
        unit='m', frame='X 东 / Y 北 / Z 上；原点 = 1 层花园西南角',
        heights={lv['id']: lv['floor'] for lv in CFG['levels']},
        assumption='层高按 GB 50096-2011 取 2.80m（净高 2.68m），楼板 0.12m；'
                   '楼梯按套内楼梯规范：踏步宽≥0.22m、高≤0.20m、梯段净宽≥0.90m',
        standards=STD,
        wall_source=mode))

    report = []
    for lv, r in zip(CFG['levels'], ext):
        f = frames[lv['id']]
        if mode == 'curated':
            walls, openings = walls_from_curated(r, f, lv)
            src = dict(auto=0, curated_added=len(walls))
        elif mode == 'auto':
            walls, openings = walls_from_lines(r, f, lv)
            src = dict(auto=len(walls), curated_added=0)
        else:
            walls, openings, src = walls_from_merge(r, f, lv)
        mark_low(walls, f, lv)
        rooms = []
        for rc in lv.get('rooms_px', []):
            pts = [f.pt(x, y) for (x, y) in rc['poly_px']]
            area = poly_area(pts)
            cx = sum(p[0] for p in pts) / len(pts)
            cy = sum(p[1] for p in pts) / len(pts)
            rooms.append(dict(name=rc['name'], label_area=rc.get('area'),
                              poly=[[round(a, 3), round(b, 3)] for a, b in pts],
                              area=round(area, 2), center=[round(cx, 3), round(cy, 3)],
                              inferred=rc.get('inferred', False)))
        slab = lv.get('slab_px')
        if slab:
            slab_pts = [f.pt(x, y) for (x, y) in slab]
        else:
            slab_pts = outline_from_rooms(rooms, walls)
        extra = [dict(kind=k, poly=[[round(v, 3) for v in f.pt(x, y)] for (x, y) in pts])
                 for (k, pts) in lv.get('extra_px', [])]
        out['levels'].append(dict(
            id=lv['id'], name=lv['name'], floor=lv['floor'], wall_h=WALL_H, slab_t=SLAB,
            note=lv['note'], walls=walls, openings=openings, rooms=rooms,
            slab=[[round(a, 3), round(b, 3)] for a, b in slab_pts],
            holes=[], extra=extra, stairs=[], scale=[round(r['sx'], 3), round(r['sy'], 3)],
            frame=dict(ox=f.ox, oy=f.oy, sx=f.sx, sy=f.sy, dx=round(f.dx, 3), dy=round(f.dy, 3))))
        report.append((lv['id'], len(walls), len(openings), len(rooms), src))

    core = dict(x1=1.94, x2=4.23, y1=14.40, y2=16.40)
    stairs, sinfo = build_stairs(core)
    for lv in out['levels']:
        lv['stairs'] = stairs[lv['id']]
        lv['stair_core'] = core
        # 楼板洞口：到达本层的梯段足迹
        holes = []
        for other in out['levels']:
            if other['id'] == lv['id']:
                continue
            for st in other['stairs']:
                if st['kind'] == 'flight' and abs(st['z1'] - lv['floor']) < 1e-6:
                    xa, xb = min(st['x_from'], st['x_to']), max(st['x_from'], st['x_to'])
                    holes.append([round(xa, 3), round(st['y1'], 3),
                                  round(xb, 3), round(st['y2'], 3)])
        lv['holes'] = holes
    out['meta']['stair'] = sinfo
    out['meta']['plans'] = {lv['id']: dict(sx=lv['frame']['sx'], sy=lv['frame']['sy'],
                                           ox=lv['frame']['ox'], oy=lv['frame']['oy'],
                                           dx=lv['frame']['dx'], dy=lv['frame']['dy'])
                            for lv in out['levels']}

    outputs = [args.output] if args.output else [Path(HERE) / 'geom.json']
    if args.output is None and (Path(ROOT) / 'viewer').is_dir():
        outputs.append(Path(ROOT) / 'viewer' / 'geom.json')
    for path in outputs:
        with path.open('w', encoding='utf-8') as stream:
            json.dump(out, stream, ensure_ascii=False, indent=1)
    print('墙体来源: %s' % out['meta']['wall_source'])
    for (i, nw, no, nr, src) in report:
        print('  %-3s 墙体 %3d（自动 %d + 人工补 %d）  洞口 %3d  房间 %2d' %
              (i, nw, src['auto'], src['curated_added'], no, nr))
    print('楼梯: 每跑 %d 踏步, 踏步高 %.3fm, 踏步宽 %.3fm, 梯段宽 %.2fm, 平台 %.2fm' %
          (sinfo['n'], sinfo['riser'], sinfo['tread'], sinfo['flight_w'], sinfo['landing_w']))


def poly_area(p):
    s = 0
    for i in range(len(p)):
        x1, y1 = p[i]
        x2, y2 = p[(i + 1) % len(p)]
        s += x1 * y2 - x2 * y1
    return abs(s) / 2


def outline_from_rooms(rooms, walls):
    """楼板外轮廓：所有房间多边形 + 墙体的并集外接多边形（取凸包近似 -> 轴对齐外接框的并集）"""
    xs, ys = [], []
    for rm in rooms:
        for (x, y) in rm['poly']:
            xs.append(x)
            ys.append(y)
    for w in walls:
        x1, y1, x2, y2 = w['rect']
        xs += [x1, x2]
        ys += [y1, y2]
    return [(min(xs), min(ys)), (max(xs), min(ys)), (max(xs), max(ys)), (min(xs), max(ys))]


if __name__ == '__main__':
    main()
