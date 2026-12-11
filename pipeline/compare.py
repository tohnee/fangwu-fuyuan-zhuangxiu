# -*- coding: utf-8 -*-
"""自动提取墙体 vs 人工量测墙体：两套墙体的互相覆盖率（独立方法交叉验证）"""
import json, os, subprocess, sys
from pathlib import Path
from tempfile import TemporaryDirectory
import numpy as np
from levels import aligned

HERE = os.path.dirname(os.path.abspath(__file__))
STEP = 0.02


def load(tag):
    with TemporaryDirectory() as tmp:
        path = Path(tmp) / f'{tag}.json'
        subprocess.run([sys.executable, 'plan2model.py', '--walls', tag, '--output', str(path)],
                       cwd=HERE, check=True, stdout=subprocess.DEVNULL)
        with path.open(encoding='utf-8') as stream:
            model = json.load(stream)
        if model['meta']['wall_source'] != tag:
            raise ValueError(f'墙体来源不符: {tag}')
        return model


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


def main():
    auto = load('auto')
    curated = load('curated')
    with (Path(HERE) / 'config.json').open(encoding='utf-8') as stream:
        expected = json.load(stream)['levels']
    aligned(expected, auto['levels'])
    pairs = aligned(auto['levels'], curated['levels'])
    print('层 自动墙m² 人工墙m² 交集/人工墙 交集/自动墙')
    for la, lc in pairs:
        walls = la['walls'] + lc['walls']
        if walls:
            bb = bbox(walls)
            ma, mc = raster(la['walls'], bb), raster(lc['walls'], bb)
            na, nc, inter = ma.sum(), mc.sum(), (ma & mc).sum()
        else:
            na = nc = inter = 0
        def percent(total):
            return f'{100 * inter / total:.1f}%' if total else '—'
        print(f"{la['id']:3} {na * STEP**2:8.1f} {nc * STEP**2:8.1f} "
              f"{percent(nc):>12} {percent(na):>12}")


if __name__ == '__main__':
    main()
