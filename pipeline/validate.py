# -*- coding: utf-8 -*-
"""校验：把模型墙体反算回原图像素，统计与原图墙体掩膜的重合度"""
import json, os, sys
from levels import aligned
import numpy as np
from PIL import Image
from scipy import ndimage

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)


def _resolve(p):
    """图片路径：相对仓库根目录"""
    return p if os.path.isabs(p) else os.path.join(ROOT, p)
CFG = json.load(open(os.path.join(HERE, 'config.json')))
G = json.load(open(os.path.join(HERE, 'geom.json')))

for lv, gl in aligned(CFG['levels'], G['levels']):
    a = np.asarray(Image.open(_resolve(lv['image'])).convert('RGB')).astype(np.int32)
    lum = 0.299 * a[:, :, 0] + 0.587 * a[:, :, 1] + 0.114 * a[:, :, 2]
    sat = a.max(axis=2) - a.min(axis=2)
    wall = (sat < 100) & (lum > 95) & (lum < 170)
    wall_d = ndimage.binary_dilation(wall, np.ones((3, 3), bool))
    f = gl['frame']
    tot = hit = 0
    rows = []
    ops = {o['wall'] for o in gl['openings']}
    for i, w in enumerate(gl['walls']):
        x1, y1, x2, y2 = w['rect']
        px1 = (x1 - f['dx']) * f['sx'] + f['ox']
        px2 = (x2 - f['dx']) * f['sx'] + f['ox']
        py1 = f['oy'] - (y2 - f['dy']) * f['sy']
        py2 = f['oy'] - (y1 - f['dy']) * f['sy']
        px1, px2 = int(round(min(px1, px2))), int(round(max(px1, px2)))
        py1, py2 = int(round(min(py1, py2))), int(round(max(py1, py2)))
        sub = wall_d[max(0, py1):py2 + 1, max(0, px1):px2 + 1]
        if sub.size == 0:
            continue
        rows.append((float(sub.mean()), (px1, py1, px2, py2), i in ops))
        tot += sub.size
        hit += sub.sum()
    solid = [r for r in rows if not r[2]]
    print('%-3s 墙片像素加权命中 %.1f%% | 无洞口墙片平均命中 %.1f%% (n=%d) | 最差 3 片 %s' % (
        lv['id'], 100 * hit / max(1, tot),
        100 * sum(r[0] for r in solid) / max(1, len(solid)), len(solid),
        [(round(v, 2), rect, op) for v, rect, op in sorted(rows)[:3]]))
