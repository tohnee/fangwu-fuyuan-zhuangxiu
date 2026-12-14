// The drawing spans one normalised unit on each axis, even on portrait plans.
export function calibratedWidth(aspect, start, end, metres) {
  const fraction = Math.hypot(end.x - start.x, (end.y - start.y) / aspect);
  if (!Number.isFinite(metres) || metres <= 0)
    throw Error("请填写实际长度（米）");
  if (fraction < 0.01) throw Error("标定两点太近，请选一段更长的已知尺寸");
  const width = metres / fraction;
  if (width < 1 || width > 100)
    throw Error("换算后的图幅宽超出 1–100 米，请核对两点与单位");
  return Math.round(width * 1000) / 1000;
}

function projection(wall, point, box) {
  const dx = (wall.x2 - wall.x1) * box.w;
  const dy = (wall.y2 - wall.y1) * box.h;
  const x = (point.x - wall.x1) * box.w;
  const y = (point.y - wall.y1) * box.h;
  const t = (x * dx + y * dy) / (dx * dx + dy * dy);
  return {
    t,
    offset: Math.hypot(x - t * dx, y - t * dy),
    length: Math.hypot(dx, dy),
  };
}

function part(wall, from, to, kind) {
  const dx = wall.x2 - wall.x1,
    dy = wall.y2 - wall.y1;
  return {
    x1: wall.x1 + from * dx,
    y1: wall.y1 + from * dy,
    x2: wall.x1 + to * dx,
    y2: wall.y1 + to * dy,
    kind,
  };
}

// A door on a wall replaces the corresponding interval. A door across a
// previously empty gap is still a valid free-standing segment.
export function drawSegment(walls, kind, start, end, box) {
  if (Math.hypot((end.x - start.x) * box.w, (end.y - start.y) * box.h) < 3)
    throw Error("两点太近，请重新选择线段两端");
  const matches = [];
  for (const wall of walls) {
    const a = projection(wall, start, box),
      b = projection(wall, end, box);
    const from = Math.min(a.t, b.t),
      to = Math.max(a.t, b.t);
    const distance = Math.max(a.offset, b.offset);
    if (distance > 7 || (to - from) * a.length < 2) continue;
    const overlap = (Math.min(1, to) - Math.max(0, from)) * a.length;
    if (overlap < 1.5) continue;
    const inside = from * a.length >= -4 && (to - 1) * a.length <= 4;
    matches.push({
      wall,
      from: Math.max(0, from),
      to: Math.min(1, to),
      inside,
      distance,
    });
  }
  if (!matches.length) {
    walls.push({ kind, x1: start.x, y1: start.y, x2: end.x, y2: end.y });
    return;
  }
  const { wall, from, to, inside } = matches.sort(
    (a, b) => a.distance - b.distance,
  )[0];
  if (!inside || wall.kind !== "wall" || kind === "wall")
    throw Error(
      "线段与已有墙或门窗重叠。请在同一实墙段上开洞，或在空隙中绘制。",
    );
  const length = Math.hypot(wall.x2 - wall.x1, wall.y2 - wall.y1);
  const left = from * length > 0.001 ? from : 0;
  const right = (1 - to) * length > 0.001 ? to : 1;
  const parts = [part(wall, left, right, kind)];
  if (left > 0) parts.unshift(part(wall, 0, left, "wall"));
  if (right < 1) parts.push(part(wall, right, 1, "wall"));
  walls.splice(walls.indexOf(wall), 1, ...parts);
}

// Clip a single wall face against the selected finish zones. Positions
// use metres along the wall relative to its midpoint. Distant rooms and
// adjacent rectangles with the same finish do not split the mesh.
export function faceSpans(zones, x, z, ux, uz, length, offset, base) {
  const x0 = x - offset * uz,
    z0 = z + offset * ux,
    limit = length / 2;
  const marks = new Set([-limit, limit]),
    clips = [];
  function clip(start, dir, lo, hi) {
    if (Math.abs(dir) < 1e-9)
      return start >= lo && start <= hi ? [-limit, limit] : null;
    const a = (lo - start) / dir,
      b = (hi - start) / dir;
    return [Math.min(a, b), Math.max(a, b)];
  }
  for (const r of zones) {
    const a = clip(x0, ux, r.left, r.right),
      b = clip(z0, uz, r.top, r.bottom);
    if (!a || !b) continue;
    const lo = Math.max(-limit, a[0], b[0]),
      hi = Math.min(limit, a[1], b[1]);
    if (hi - lo < 0.001) continue;
    marks.add(lo);
    marks.add(hi);
    clips.push({ lo, hi, style: r.style });
  }
  const breaks = [...marks].sort((a, b) => a - b);
  const result = [];
  for (let i = 1; i < breaks.length; i++) {
    const lo = breaks[i - 1],
      hi = breaks[i],
      mid = (lo + hi) / 2;
    const style = clips.find((c) => mid >= c.lo && mid <= c.hi)?.style ?? base;
    if (result.at(-1)?.style === style) result.at(-1).hi = hi;
    else result.push({ lo, hi, style });
  }
  return result;
}
