# -*- coding: utf-8 -*-
"""
平面图 -> 墙体/洞口/房间 自动提取
==================================
输入：平面图 + 尺寸链数字（config.json）
输出：每层的墙线（带洞口）、房间多边形、比例尺（像素坐标）

方法：
  1. 墙体掩膜：低饱和 + 中等亮度；2x2 开运算去掉门弧线/门扇线/尺寸线
  2. 尺寸链刻度自动检测 -> 像素/米（跨链一致性投票，尺寸链数字为权威值）
  3. 游程分解 -> 墙体矩形（以首条游程为基准分组，避免漂移）
  4. 矩形按厚度带聚类成"墙线"；沿墙线做覆盖剖面 -> 实墙段 + 洞口
  5. 洞口分类：墙厚内有平行细线=窗；两侧有弧线=门；其余=洞口
  6. 楼板区域连通域（洞口填实后）-> 房间多边形，按标签位置归属
"""
import json, os
import numpy as np
from PIL import Image
from scipy import ndimage
from itertools import combinations

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)


def _resolve(p):
    """图片路径：相对仓库根目录"""
    return p if os.path.isabs(p) else os.path.join(ROOT, p)


# ------------------------------------------------------------------ 基础
def load(path):
    a = np.asarray(Image.open(path).convert('RGB')).astype(np.int32)
    lum = 0.299 * a[:, :, 0] + 0.587 * a[:, :, 1] + 0.114 * a[:, :, 2]
    sat = a.max(axis=2) - a.min(axis=2)
    return a, lum, sat


def runs_of(v, minlen=1):
    out, s = [], None
    for i, x in enumerate(list(v) + [False]):
        if x and s is None:
            s = i
        elif not x and s is not None:
            if i - s >= minlen:
                out.append((s, i - 1))
            s = None
    return out


def groups(idx, gap=1):
    if not idx:
        return []
    out, cur = [], [idx[0]]
    for i in idx[1:]:
        if i - cur[-1] <= gap:
            cur.append(i)
        else:
            out.append(cur)
            cur = [i]
    out.append(cur)
    return out


# ------------------------------------------------------------------ 1 掩膜
def wall_mask(lum, sat):
    return (sat < 100) & (lum > 95) & (lum < 170)


def clean_mask(m, min_area=60):
    """2x2 开运算去掉 1px 细线；再剔除小连通域（文字笔画、噪点）"""
    m = ndimage.binary_opening(m, np.ones((2, 2), bool))
    lab, n = ndimage.label(m)
    if n:
        sizes = ndimage.sum(m, lab, range(1, n + 1))
        m = np.isin(lab, [i + 1 for i, s in enumerate(sizes) if s >= min_area])
    return m


def plan_bbox(mask):
    lab, n = ndimage.label(mask)
    if n == 0:
        return None
    sizes = ndimage.sum(mask, lab, range(1, n + 1))
    keep = np.isin(lab, [i + 1 for i, s in enumerate(sizes) if s > 60])
    ys, xs = np.nonzero(keep)
    return int(xs.min()), int(ys.min()), int(xs.max()), int(ys.max())


# ------------------------------------------------------------------ 2 尺寸链
def detect_chain_lines(lum, bbox):
    ink = lum < 225
    H, W = lum.shape
    x0, y0, x1, y1 = bbox
    out = {}
    for name, ys in (('top', range(max(0, y0 - 60), max(1, y0 - 6))),
                     ('bottom', range(min(H - 2, y1 + 6), min(H, y1 + 60)))):
        best = None
        for y in ys:
            rr = runs_of(ink[y, max(0, x0 - 40):min(W, x1 + 40)],
                         minlen=max(20, int(0.45 * (x1 - x0))))
            if rr:
                L = max(e - s + 1 for s, e in rr)
                if best is None or L > best[1]:
                    best = (y, L)
        if best:
            out[name] = ('h', best[0])
    for name, xs in (('left', range(max(0, x0 - 60), max(1, x0 - 6))),
                     ('right', range(min(W - 2, x1 + 6), min(W, x1 + 60)))):
        best = None
        for x in xs:
            rr = runs_of(ink[max(0, y0 - 40):min(H, y1 + 40), x],
                         minlen=max(20, int(0.45 * (y1 - y0))))
            if rr:
                L = max(e - s + 1 for s, e in rr)
                if best is None or L > best[1]:
                    best = (x, L)
        if best:
            out[name] = ('v', best[0])
    return out


def chain_ticks(ink, orient, pos, lo, hi):
    if orient == 'h':
        cnt = ink[pos - 4:pos + 5, lo:hi].sum(axis=0)
        idx = [lo + i for i, c in enumerate(cnt) if c >= 4]
    else:
        cnt = ink[lo:hi, pos - 4:pos + 5].sum(axis=1)
        idx = [lo + i for i, c in enumerate(cnt) if c >= 4]
    return [sum(g) / len(g) for g in groups(idx, gap=2) if len(g) <= 3]


def chain_candidates(ticks, nums, err_max=0.10):
    need = len(nums) + 1
    out = []
    for comb in combinations(ticks, need):
        segs = [comb[i + 1] - comb[i] for i in range(len(nums))]
        if min(segs) <= 0:
            continue
        scale = sum(segs) / sum(nums)
        err = max(abs(segs[i] / scale - nums[i]) for i in range(len(nums)))
        if err <= err_max:
            out.append((err, comb, scale))
    return out


def consensus_scale(cands_by_chain, tol=0.05):
    allc = [(k, c) for k, lst in cands_by_chain.items() for c in lst]
    if not allc:
        return None
    best = None
    for k, c in allc:
        votes = {k2 for k2, c2 in allc if abs(c2[2] - c[2]) / c[2] <= tol}
        score = (len(votes), -c[0])
        if best is None or score > best[0]:
            best = (score, c[2])
    return best[1]


def extract_scale(lum, bbox, chains_cfg):
    ink = lum < 225
    H, W = lum.shape
    x0, y0, x1, y1 = bbox
    lines = detect_chain_lines(lum, bbox)
    raw = {}
    for name, cfg in chains_cfg.items():
        if name not in lines:
            continue
        orient, pos = lines[name]
        if orient == 'h':
            ticks = chain_ticks(ink, 'h', pos, max(0, x0 - 40), min(W, x1 + 40))
        else:
            ticks = chain_ticks(ink, 'v', pos, max(0, y0 - 40), min(H, y1 + 40))
        c = chain_candidates(ticks, cfg['nums'])
        if c:
            raw[name] = c
    res = {}
    for names in (('top', 'bottom'), ('left', 'right')):
        sub = {k: v for k, v in raw.items() if k in names}
        if not sub:
            continue
        sc = consensus_scale(sub)
        for k, lst in sub.items():
            best = min(lst, key=lambda c: (abs(c[2] - sc) / sc, c[0]))
            res[k] = dict(ticks=list(best[1]), scale=best[2], err=best[0],
                          nums=chains_cfg[k]['nums'], orient=lines[k][0], line=lines[k][1])
    return res


# ------------------------------------------------------------------ 3 墙体矩形
def rects_from_runs(mask, min_len=6, axis=0):
    m = mask if axis == 0 else mask.T
    H, W = m.shape
    runs = []
    for y in range(H):
        for (s, e) in runs_of(m[y], min_len):
            runs.append((y, s, e))
    runs.sort()
    used = [False] * len(runs)
    out = []
    for i, (y, s, e) in enumerate(runs):
        if used[i]:
            continue
        grp = [(y, s, e)]
        used[i] = True
        yy = y + 1
        while True:
            cands = [j for j, (y2, s2, e2) in enumerate(runs)
                     if (not used[j]) and y2 == yy and abs(s2 - s) <= 3 and abs(e2 - e) <= 3]
            if not cands:
                break
            j = cands[0]
            used[j] = True
            grp.append(runs[j])
            yy += 1
        y1, y2 = grp[0][0], grp[-1][0]
        x1 = min(g[1] for g in grp)
        x2 = max(g[2] for g in grp)
        out.append((x1, y1, x2, y2) if axis == 0 else (y1, x1, y2, x2))
    return out


def refine_edge(profile, inside_first=True):
    n = len(profile)
    if n < 4:
        return None
    inner = np.median(profile[:2]) if inside_first else np.median(profile[-2:])
    outer = np.median(profile[-3:]) if inside_first else np.median(profile[:3])
    thr = (inner + outer) / 2
    seq = profile if inside_first else profile[::-1]
    for i in range(1, n):
        a, b = seq[i - 1], seq[i]
        if (a - thr) * (b - thr) <= 0 and a != b:
            t = (thr - a) / (b - a)
            pos = (i - 1) + t
            return pos if inside_first else (n - 1) - pos
    return None


def refine_profile_edge(lum, fixed_lo, fixed_hi, edge, axis, max_shift=2.0):
    """axis='x'：沿 x 方向跨边缘取剖面（固定 y 范围 fixed_lo..fixed_hi）"""
    prof = []
    for d in range(-3, 4):
        p = int(round(edge + d))
        if axis == 'x':
            ok = 0 <= p < lum.shape[1] and 0 <= fixed_lo <= fixed_hi < lum.shape[0]
            prof.append(lum[fixed_lo:fixed_hi + 1, p].mean() if ok else 255.0)
        else:
            ok = 0 <= p < lum.shape[0] and 0 <= fixed_lo <= fixed_hi < lum.shape[1]
            prof.append(lum[p, fixed_lo:fixed_hi + 1].mean() if ok else 255.0)
    p = refine_edge(np.array(prof), inside_first=True)
    if p is None:
        return edge
    cand = edge - 3 + p
    return cand if abs(cand - edge) <= max_shift else edge


def snap(val, ticks, tol=1.6):
    if not ticks:
        return val, False
    t = min(ticks, key=lambda v: abs(v - val))
    return (t, True) if abs(t - val) <= tol else (val, False)


# ------------------------------------------------------------------ 4 墙线 + 洞口
def build_lines(walls, scale, sy=None):
    """把墙体矩形按厚度带聚类成墙线；沿墙线方向大间隙(>3.6m)处拆分"""
    lines = []
    for orient in ('h', 'v'):
        ws = [w for w in walls if w['orient'] == orient]
        ws.sort(key=lambda w: (w['rect'][1] + w['rect'][3]) / 2 if orient == 'h'
                 else (w['rect'][0] + w['rect'][2]) / 2)
        groups_ = []
        for w in ws:
            b0, b1 = (w['rect'][1], w['rect'][3]) if orient == 'h' else (w['rect'][0], w['rect'][2])
            placed = False
            for g in groups_:
                # 厚度带必须几乎一致（|Δ|<=1.5px），避免把相邻墙体或垂直墙横截面并进来
                if abs(b0 - g['b0']) <= 1.5 and abs(b1 - g['b1']) <= 1.5:
                    g['walls'].append(w)
                    g['b0'], g['b1'] = min(g['b0'], b0), max(g['b1'], b1)
                    placed = True
                    break
            if not placed:
                groups_.append(dict(b0=b0, b1=b1, walls=[w]))
        for g in groups_:
            ws2 = sorted(g['walls'], key=lambda w: w['rect'][0] if orient == 'h' else w['rect'][1])
            cur = [ws2[0]]
            for w in ws2[1:]:
                prev = cur[-1]
                pe = prev['rect'][2] if orient == 'h' else prev['rect'][3]
                cs = w['rect'][0] if orient == 'h' else w['rect'][1]
                if (cs - pe) / (sy if orient == "v" and sy else scale) > 3.6:
                    lines.append(dict(orient=orient, b0=g['b0'], b1=g['b1'], walls=cur))
                    cur = [w]
                else:
                    cur.append(w)
            lines.append(dict(orient=orient, b0=g['b0'], b1=g['b1'], walls=cur))
    return lines


def _covered_by(a0, a1, b0, b1, rects, axis):
    """该墙线段是否被垂直方向的墙体矩形覆盖（>=70%）"""
    area = max(1.0, (a1 - a0 + 1) * (b1 - b0 + 1))
    ov = 0.0
    for (x1, y1, x2, y2) in rects:
        if axis == 'h':
            ix = max(0.0, min(a1, x2) - max(a0, x1) + 1)
            iy = max(0.0, min(b1, y2) - max(b0, y1) + 1)
        else:
            ix = max(0.0, min(b1, x2) - max(b0, x1) + 1)
            iy = max(0.0, min(a1, y2) - max(a0, y1) + 1)
        ov += ix * iy
    return ov / area >= 0.7


def line_geometry(line, mask, lum, raw, scale, xt, yt, perp_rects):
    """沿墙线做覆盖剖面 -> 实墙段（剔除垂直墙横截面）+ 洞口（像素）"""
    orient = line['orient']
    b0, b1 = int(round(line['b0'])), int(round(line['b1']))
    a_lo = min(w['rect'][0] if orient == 'h' else w['rect'][1] for w in line['walls'])
    a_hi = max(w['rect'][2] if orient == 'h' else w['rect'][3] for w in line['walls'])
    a_lo, a_hi = int(round(a_lo)), int(round(a_hi))
    if a_hi - a_lo < 3:
        return None
    if orient == 'h':
        prof = mask[b0:b1 + 1, a_lo:a_hi + 1].mean(axis=0)
    else:
        prof = mask[a_lo:a_hi + 1, b0:b1 + 1].mean(axis=1)
    solid = prof >= 0.6
    runs = runs_of(solid, 3)
    if not runs:
        return None
    bounds = []
    for (s, e) in runs:
        sa, ea = a_lo + s, a_lo + e
        cross = _covered_by(sa, ea, b0, b1, perp_rects, orient)
        bounds.append((sa, ea, cross))
    # 洞口：相邻段之间的缺口
    ops = []
    for i in range(len(bounds) - 1):
        g0, g1 = bounds[i][1], bounds[i + 1][0]
        w_m = (g1 - g0) / scale
        if w_m < 0.05 or w_m > 3.6:
            continue
        kind = classify_gap(lum, raw, g0, g1, b0, b1, orient)
        # 两侧都是垂直墙的横截面 -> 房间内部净空，不是洞口
        if bounds[i][2] and bounds[i + 1][2]:
            continue
        # 无图例的宽缺口（>1.3m）视为两段独立墙之间的净空
        if kind == 'open' and w_m > 1.3:
            continue
        ops.append(dict(a0=float(g0), a1=float(g1), width_m=round(w_m, 3), kind=kind))
    # 实墙段：非横截面
    segs = []
    for (sa, ea, cross) in bounds:
        if cross:
            continue
        if orient == 'h':
            sa = refine_profile_edge(lum, b0, b1, sa, 'x')
            ea = refine_profile_edge(lum, b0, b1, ea, 'x')
            sa, _ = snap(sa, xt)
            ea, _ = snap(ea, xt)
        else:
            sa = refine_profile_edge(lum, b0, b1, sa, 'y')
            ea = refine_profile_edge(lum, b0, b1, ea, 'y')
            sa, _ = snap(sa, yt)
            ea, _ = snap(ea, yt)
        segs.append([float(sa), float(ea)])
    if not segs:
        return None
    ref = segs[0]
    r0, r1 = int(ref[0]) + 1, int(ref[1]) - 1
    if r1 <= r0:
        r0, r1 = int(ref[0]), int(ref[1])
    if orient == 'h':
        nb0 = refine_profile_edge(lum, r0, r1, b0, 'y')
        nb1 = refine_profile_edge(lum, r0, r1, b1, 'y')
        c, _ = snap((nb0 + nb1) / 2, yt)
    else:
        nb0 = refine_profile_edge(lum, r0, r1, b0, 'x')
        nb1 = refine_profile_edge(lum, r0, r1, b1, 'x')
        c, _ = snap((nb0 + nb1) / 2, xt)
    half = (nb1 - nb0) / 2
    return dict(orient=orient, b0=float(c - half), b1=float(c + half), segs=segs, openings=ops)


def propagate_openings(lines):
    """同一道墙被游程分解拆成相邻两条墙线时，把洞口传播到相邻线（保证门洞贯穿整厚）"""
    for i, ln in enumerate(lines):
        for o in list(ln['openings']):
            for j, other in enumerate(lines):
                if i == j or other['orient'] != ln['orient']:
                    continue
                if abs(other['b0'] - ln['b0']) > 4 or abs(other['b1'] - ln['b1']) > 4:
                    continue
                lo = other['segs'][0][0]
                hi = other['segs'][-1][1]
                if lo <= o['a0'] + 1 and hi >= o['a1'] - 1:
                    if not any(abs(x['a0'] - o['a0']) < 2 for x in other['openings']):
                        other['openings'].append(dict(o, propagated=True))
    return lines


def classify_gap(lum, raw, a0, a1, b0, b1, orient):
    """窗：墙厚内白色 + 中线细线；门：两侧有弧线；其余：洞口"""
    a0i, a1i, b0i, b1i = int(round(a0)), int(round(a1)), int(round(b0)), int(round(b1))
    w = max(1, a1i - a0i)
    if orient == 'h':
        reg = lum[b0i:b1i + 1, a0i:a1i + 1]
        near = raw[max(0, b0i - w - 3):b1i + w + 4, max(0, a0i - 3):a1i + 4]
    else:
        reg = lum[a0i:a1i + 1, b0i:b1i + 1]
        near = raw[max(0, a0i - 3):a1i + 4, max(0, b0i - w - 3):b1i + w + 4]
    if reg.size == 0:
        return 'open'
    mid = reg[reg.shape[0] // 2] if orient == 'h' else reg[:, reg.shape[1] // 2]
    par = float((mid < 200).mean()) if mid.size else 0.0
    white = float(np.median(reg)) > 205
    if par > 0.55 and white:
        return 'window'
    if near.sum() > 0.06 * (w + 1) ** 2:
        return 'door'
    return 'open'


def extract_walls(lum, sat, chains, bbox, scale, sy=None):
    m = clean_mask(wall_mask(lum, sat))
    x0, y0, x1, y1 = bbox
    m[:, :x0] = False
    m[:, x1 + 1:] = False
    m[:y0] = False
    m[y1 + 1:] = False
    raw = wall_mask(lum, sat)
    hs = [(a, b, c, d) for (a, b, c, d) in rects_from_runs(m, 6, 0)
          if 2 <= (d - b + 1) <= 14 and (c - a + 1) >= 6]
    vs = [(a, b, c, d) for (a, b, c, d) in rects_from_runs(m, 6, 1)
          if 2 <= (c - a + 1) <= 14 and (d - b + 1) >= 6]
    walls = [dict(rect=list(r), orient='h') for r in hs] + \
            [dict(rect=list(r), orient='v') for r in vs]
    xt = [t for k in ('top', 'bottom') if k in chains for t in chains[k]['ticks']]
    yt = [t for k in ('left', 'right') if k in chains for t in chains[k]['ticks']]
    out = []
    for ln in build_lines(walls, scale, sy):
        perp = vs if ln['orient'] == 'h' else hs
        g = line_geometry(ln, m, lum, raw, (sy or scale) if ln["orient"]=="v" else scale, xt, yt, perp)
        if g:
            out.append(g)
    return propagate_openings(out)


# ------------------------------------------------------------------ 5 房间
def trace_polygon(reg):
    import cv2
    cnts, _ = cv2.findContours(reg.astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    if not cnts:
        return None
    c = max(cnts, key=cv2.contourArea)
    ys, xs = np.nonzero(reg)
    bx = (int(xs.min()), int(ys.min()), int(xs.max()), int(ys.max()))
    if reg.sum() / float((bx[2] - bx[0] + 1) * (bx[3] - bx[1] + 1)) > 0.93:
        return [(bx[0], bx[1]), (bx[2], bx[1]), (bx[2], bx[3]), (bx[0], bx[3])]
    ap = cv2.approxPolyDP(c, 3.0, True)
    pts = [(int(p[0][0]), int(p[0][1])) for p in ap]
    return pts if len(pts) >= 3 else None


def extract_rooms(lum, sat, lines, bbox, rooms_cfg, scale, splits=None, sy=None):
    """洞口填实 -> 楼板区域；按标签位置做测地 Voronoi（墙为屏障）划分房间"""
    x0, y0, x1, y1 = bbox
    sep = clean_mask(wall_mask(lum, sat)).copy()
    sep[:, :x0] = False
    sep[:, x1 + 1:] = False
    sep[:y0] = False
    sep[y1 + 1:] = False
    for ln in lines:
        b0, b1 = int(round(ln['b0'])), int(round(ln['b1']))
        for o in ln['openings']:
            a0, a1 = int(round(o['a0'])), int(round(o['a1']))
            if ln['orient'] == 'h':
                sep[b0:b1 + 1, a0:a1 + 1] = True
            else:
                sep[a0:a1 + 1, b0:b1 + 1] = True
    for (xa, ya, xb, yb) in (splits or []):
        if xa == xb:
            sep[min(ya, yb):max(ya, yb) + 1, xa:xa + 1] = True
        else:
            sep[ya:ya + 1, min(xa, xb):max(xa, xb) + 1] = True
    floor = (lum < 240) & (~sep)
    floor[:, :x0] = False
    floor[:, x1 + 1:] = False
    floor[:y0] = False
    floor[y1 + 1:] = False
    floor = ndimage.binary_closing(floor, np.ones((2, 2), bool))
    # 测地 Voronoi：从标签位置同时泛洪，墙为屏障
    H, W = floor.shape
    lab = np.zeros((H, W), np.int32)
    from collections import deque
    q = deque()
    for i, rc in enumerate(rooms_cfg, start=1):
        px, py = rc['label_px']
        if not (0 <= py < H and 0 <= px < W and floor[py, px]):
            best = None
            for r in range(1, 15):
                for dy in range(-r, r + 1):
                    for dx in range(-r, r + 1):
                        yy, xx = py + dy, px + dx
                        if 0 <= yy < H and 0 <= xx < W and floor[yy, xx]:
                            d = dy * dy + dx * dx
                            if best is None or d < best[0]:
                                best = (d, yy, xx)
                if best:
                    break
            if best:
                py, px = best[1], best[2]
        if 0 <= py < H and 0 <= px < W and floor[py, px] and lab[py, px] == 0:
            lab[py, px] = i
            q.append((py, px))
    while q:
        y, x = q.popleft()
        v = lab[y, x]
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            yy, xx = y + dy, x + dx
            if 0 <= yy < H and 0 <= xx < W and floor[yy, xx] and lab[yy, xx] == 0:
                lab[yy, xx] = v
                q.append((yy, xx))
    out = []
    for i, rc in enumerate(rooms_cfg, start=1):
        reg = (lab == i)
        poly = rc.get('poly_px')
        px_area = float(reg.sum()) / (scale * (sy or scale)) if reg.any() else None
        if poly is None and reg.any():
            poly = trace_polygon(reg)
        out.append(dict(name=rc['name'], area=rc.get('area'), poly=poly,
                        px_area=px_area, inferred=rc.get('inferred', False)))
    return out, lab


# ------------------------------------------------------------------ 主流程
def process_level(lv):
    a, lum, sat = load(_resolve(lv['image']))
    bbox = plan_bbox(clean_mask(wall_mask(lum, sat)))
    chains = extract_scale(lum, bbox, lv['chains'])
    sx = chains['top']['scale'] if 'top' in chains else chains['bottom']['scale']
    sy = chains['left']['scale'] if 'left' in chains else chains['right']['scale']
    lines = extract_walls(lum, sat, chains, bbox, sx, sy)
    rooms, lab = extract_rooms(lum, sat, lines, bbox, lv['rooms'], sx, lv.get('splits'), sy=sy)
    return dict(lum=lum, sat=sat, bbox=bbox, chains=chains, sx=sx, sy=sy,
                lines=lines, rooms=rooms)


if __name__ == '__main__':
    cfg = json.load(open(os.path.join(HERE, 'config.json')))
    for lv in cfg['levels']:
        r = process_level(lv)
        print('==== %s  bbox=%s  sx=%.2f sy=%.2f  墙线=%d' %
              (lv['id'], r['bbox'], r['sx'], r['sy'], len(r['lines'])))
        for k, c in r['chains'].items():
            print('   chain %-6s scale=%.2f err=%.3f' % (k, c['scale'], c['err']))
        nop = sum(len(l['openings']) for l in r['lines'])
        print('   洞口=%d  实墙段=%d' % (nop, sum(len(l['segs']) for l in r['lines'])))
        for l in r['lines']:
            for o in l['openings']:
                print('     %s %-6s %.2fm' % (l['orient'], o['kind'], o['width_m']))
        for rm in r['rooms']:
            print('     room %-6s label=%s  poly=%s  量测=%s' %
                  (rm['name'], rm['area'], 'None' if rm['poly'] is None else len(rm['poly']),
                   'None' if rm['px_area'] is None else round(rm['px_area'], 1)))
