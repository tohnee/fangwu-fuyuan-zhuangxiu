# -*- coding: utf-8 -*-
"""自动提取墙体 vs 人工量测墙体：两套墙体的互相覆盖率（独立方法交叉验证）"""
import json, os, subprocess, sys
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
STEP = 0.02


def load(tag):
    subprocess.run([sys.executable, 'plan2model.py', '--walls', tag], cwd=HERE,
                   capture_output=True, text=True)
    return json.load(open(os.path.join(HERE, 'geom.json')))


def bbox(walls):
    xs = [w['rect'][0] for w in walls] + [w['rect'][2] for w in walls]
    ys = [w['rect'][1] for w in walls] + [w['rect'][3] for w in walls]
    return min(xs) - 0.2, max(xs) + 0.2, min(ys) - 0.2, max(ys) + 0.2


def raster(walls, bb):
    x0, x1, y0, y1 = bb
    W, H = int((x1 - x0) / STEP), int((y1 - y0) / STEP)
    m = np.zeros((H, W), bool)
    for w in walls:
        a, b, c, d = w['rect']
        i0, i1 = int((a - x0) / STEP), int((c - x0) / STEP) + 1
        j0, j1 = int((b - y0) / STEP), int((d - y0) / STEP) + 1
        m[max(0, j0):j1, max(0, i0):i1] = True
    return m


A = load('auto')
C = load('curated')
print('%-3s %8s %8s %12s %12s' % ('层', '自动m²', '人工m²', '人工被覆盖', '自动被覆盖'))
for la, lc in zip(A['levels'], C['levels']):
    b1, b2 = bbox(la['walls']), bbox(lc['walls'])
    bb = (min(b1[0], b2[0]), max(b1[1], b2[1]), min(b1[2], b2[2]), max(b1[3], b2[3]))
    ma = raster(la['walls'], bb)
    mc = raster(lc['walls'], bb)
    inter = (ma & mc).sum()
    print('%-3s %8.1f %8.1f %11.1f%% %11.1f%%' % (
        la['id'], ma.sum() * STEP * STEP, mc.sum() * STEP * STEP,
        100 * inter / max(1, mc.sum()), 100 * inter / max(1, ma.sum())))
