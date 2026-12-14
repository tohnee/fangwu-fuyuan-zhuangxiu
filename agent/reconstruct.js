import { room } from "./model.js";

// A run contains one centre line plus the stroke width in scan pixels.
// Prefer substantial strokes if thick walls dominate. With uniform thin
// line art the threshold falls to one pixel.
function structuralRuns(runs) {
  const byWidth = [...runs].sort((a, b) => a.thickness - b.thickness);
  const length = (r) => r.end - r.start;
  let middle = byWidth.reduce((n, r) => n + length(r), 0) / 2;
  const typical =
    byWidth.find((r) => (middle -= length(r)) <= 0)?.thickness || 1;
  const minimum = Math.max(1, Math.round(typical * 0.56));
  return runs.filter((r) => r.thickness >= minimum);
}

function align(runs, size, tolerance) {
  const bands = [];
  for (const r of runs.sort((a, b) => a.pos - b.pos)) {
    let line = bands.at(-1);
    if (!line || r.pos - line.first > Math.max(1.6 / size, tolerance)) {
      line = { first: r.pos, pos: r.pos, spans: [] };
      bands.push(line);
    }
    line.pos = (line.first + r.pos) / 2;
    line.spans.push([r.start, r.end]);
  }
  return bands;
}

function segments(lines, cross, vertical, aspect, snapDistance) {
  const result = [];
  const perWidth = vertical ? 1 / aspect : 1;
  for (const { pos, spans } of lines) {
    const joints = cross.filter((l) =>
      l.spans.some(
        ([a, b]) => pos >= a - snapDistance && pos <= b + snapDistance,
      ),
    );
    const snap = (t) => {
      let best = t,
        distance = snapDistance;
      for (const l of joints) {
        const d = Math.abs(t - l.pos);
        if (d <= distance) {
          distance = d;
          best = l.pos;
        }
      }
      return best;
    };
    const push = (a, b, gap = false) => {
      const w = vertical
        ? { x1: pos, y1: a, x2: pos, y2: b }
        : { x1: a, y1: pos, x2: b, y2: pos };
      result.push({ ...w, kind: "wall", gap, vertical });
    };
    const merged = [];
    for (const [start, end] of spans.sort((a, b) => a[0] - b[0])) {
      const a = snap(start),
        b = snap(end),
        last = merged.at(-1);
      if (b - a <= 0.001) continue;
      if (last && (a - last[1]) * perWidth <= 0.023)
        last[1] = Math.max(last[1], b);
      else merged.push([a, b]);
    }
    for (const [i, [a, b]] of merged.entries()) {
      const previous = merged[i - 1]?.[1];
      // Do not bridge the space between two independent closed outlines.
      if (
        i &&
        (a - previous) * perWidth <= 0.26 &&
        ![a, previous].every((t) => joints.some((l) => l.pos === t))
      )
        push(previous, a, true);
      push(a, b);
    }
  }
  return result;
}

// Compressed rectilinear grid. Every boundary is an actual wall axis, so
// there is no raster inset, and an L room needs no floor across its notch.
function enclosed(walls, aspect) {
  const axis = (vertical) =>
    [
      ...new Set([
        0,
        1,
        ...walls.flatMap((w) => (vertical ? [w.x1, w.x2] : [w.y1, w.y2])),
      ]),
    ].sort((a, b) => a - b);
  const xs = axis(true),
    ys = axis(false),
    nx = xs.length - 1,
    ny = ys.length - 1;
  const blocked = new Uint8Array(nx * ny),
    labels = new Int32Array(nx * ny);
  const firstCells = new Map();
  for (const w of walls) {
    const v = w.vertical,
      across = v ? xs : ys,
      along = v ? ys : xs;
    const col = across.indexOf(v ? w.x1 : w.y1),
      lo = v ? w.y1 : w.x1,
      hi = v ? w.y2 : w.x2;
    for (let j = 0; j < along.length - 1; j++) {
      if (along[j] < lo || along[j + 1] > hi) continue;
      const after = v ? j * nx + col : col * nx + j,
        before = after - (v ? 1 : nx);
      blocked[after] |= v ? 1 : 4;
      blocked[before] |= v ? 2 : 8;
      if (w.gap && !firstCells.has(w)) firstCells.set(w, [before, after]);
    }
  }
  const rooms = [],
    accepted = new Set();
  let id = 0;
  for (let seed = 0; seed < labels.length; seed++) {
    if (labels[seed]) continue;
    const cells = [seed];
    labels[seed] = ++id;
    let exterior = false,
      area = 0;
    const visit = (i) => {
      if (!labels[i]) {
        labels[i] = id;
        cells.push(i);
      }
    };
    for (let k = 0; k < cells.length; k++) {
      const i = cells[k],
        x = i % nx,
        y = Math.floor(i / nx),
        edges = blocked[i];
      if (!x || !y || x === nx - 1 || y === ny - 1) exterior = true;
      area += (xs[x + 1] - xs[x]) * (ys[y + 1] - ys[y]);
      if (x && !(edges & 1)) visit(i - 1);
      if (x < nx - 1 && !(edges & 2)) visit(i + 1);
      if (y && !(edges & 4)) visit(i - nx);
      if (y < ny - 1 && !(edges & 8)) visit(i + nx);
    }
    if (exterior || area < 0.007) continue;
    const parts = [],
      prev = new Map();
    cells.sort((a, b) => a - b);
    for (let k = 0; k < cells.length; k++) {
      const l = cells[k] % nx,
        y = Math.floor(cells[k] / nx);
      while (cells[k + 1] === cells[k] + 1) k++;
      const r = (cells[k] % nx) + 1,
        key = l * nx + r;
      const prior = prev.get(key);
      if (prior?.end === y) {
        prior.part.h = ys[y + 1] - prior.part.y;
        prior.end++;
      } else {
        const part = {
          x: xs[l],
          y: ys[y],
          w: xs[r] - xs[l],
          h: ys[y + 1] - ys[y],
        };
        parts.push(part);
        prev.set(key, { part, end: y + 1 });
      }
    }
    if (parts.length > 64) continue;
    const x = Math.min(...parts.map((s) => s.x)),
      y = Math.min(...parts.map((s) => s.y));
    const width = Math.max(...parts.map((s) => s.x + s.w)) - x;
    const height = Math.max(...parts.map((s) => s.y + s.h)) - y;
    if (Math.min(width, height) < 0.015) continue;
    const r = room("房间 " + (rooms.length + 1), x, y, width, height);
    if (parts.length > 1) r.parts = parts;
    rooms.push(r);
    accepted.add(id);
  }
  const output = [];
  for (const w of walls) {
    const { gap, vertical, ...wall } = w;
    if (gap) {
      const [a, b] = (firstCells.get(w) || []).map((i) => labels[i]);
      if (a === b || (!accepted.has(a) && !accepted.has(b))) continue;
      const length = vertical ? (w.y2 - w.y1) / aspect : w.x2 - w.x1;
      const internal = accepted.has(a) && accepted.has(b);
      wall.kind = !internal && length > 0.135 ? "window" : "door";
      wall.inferred = true;
    }
    output.push(wall);
  }
  if (rooms.length > 60 || output.length > 800)
    throw RangeError("图面线条过密，请裁剪到单层或使用视觉模型识别");
  return { walls: output, rooms };
}

export function reconstruct(runs, width, height, cleaned = false) {
  const keep = cleaned ? runs : structuralRuns(runs);
  const tolerance = cleaned ? 0.012 : 0.009,
    snapDistance = cleaned ? 0.02 : 0.016;
  if (keep.length > 1200) throw RangeError("图面线条过密，请先裁剪到单层");
  const h = align(
    keep.filter((r) => !r.vertical),
    height,
    tolerance,
  );
  const v = align(
    keep.filter((r) => r.vertical),
    width,
    tolerance,
  );
  const aspect = width / height;
  return enclosed(
    [
      ...segments(h, v, false, aspect, snapDistance),
      ...segments(v, h, true, aspect, snapDistance),
    ],
    aspect,
  );
}
